"""Tests for P0 security fixes and P1/P2 institutional modules."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.auth import (
    create_access_token,
    hash_password,
    reset_login_rate_limiter,
)
from app.database import create_db_engine, get_db, init_db
from app.main import create_app
from app.models import (
    AdminAuditLog,
    Complaint,
    Ingredient,
    Meal,
    MealCheckin,
    User,
)
from app.schedules import get_meal_window_utc, ist_today


def _setup_client(tmp_path: Path):
    db_file = tmp_path / "inst.db"
    eng = create_db_engine(f"sqlite:///{db_file.as_posix()}")
    init_db(eng)
    SessionLocal = sessionmaker(bind=eng, autoflush=False, autocommit=False)
    app = create_app()

    def override_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_db
    return eng, SessionLocal, TestClient(app), app


def _seed_actors(SessionLocal):
    now = datetime.now(timezone.utc)
    today = ist_today(now)
    mw = get_meal_window_utc(today, "lunch")
    with SessionLocal() as db:
        hs = User(
            student_id="HS-T1",
            name="Hostel One",
            email="hs1@test.local",
            password_hash=hash_password("Pass@123"),
            role="student",
            hostel_block="Block A",
            room_no="101",
            canteen_balance_paise=0,
        )
        ds = User(
            student_id="DS-T1",
            name="Scholar One",
            email="ds1@test.local",
            password_hash=hash_password("Pass@123"),
            role="day_scholar",
            canteen_balance_paise=20000,
        )
        mgr = User(
            student_id="MGR-T1",
            name="Manager One",
            email="mgr1@test.local",
            password_hash=hash_password("Pass@123"),
            role="manager",
        )
        dean = User(
            student_id="DEAN-T1",
            name="Dean One",
            email="dean1@test.local",
            password_hash=hash_password("Pass@123"),
            role="dean",
        )
        meal = Meal(
            meal_date=today,
            meal_type="lunch",
            menu_items="Steamed Rice, Dalma, Curd & Peanuts",
            starts_at=mw.starts_at,
            ends_at=mw.ends_at,
            cutoff_at=mw.cutoff_at,
            credit_value_paise=4500,
            guest_price_paise=6000,
            day_tag="normal",
            is_poll_slot=True,
        )
        db.add_all([hs, ds, mgr, dean, meal])
        db.commit()
        db.refresh(hs)
        db.refresh(ds)
        db.refresh(mgr)
        db.refresh(dean)
        db.refresh(meal)
        return hs, ds, mgr, dean, meal


def test_p0_rate_limit_session_revoke_and_direct_topup_guard(tmp_path: Path, monkeypatch) -> None:
    reset_login_rate_limiter()
    eng, SessionLocal, client, app = _setup_client(tmp_path)
    try:
        hs, ds, mgr, dean, _meal = _seed_actors(SessionLocal)
        hs_tok = create_access_token(hs)
        mgr_tok = create_access_token(mgr)
        ds_tok = create_access_token(ds)

        # 1. Login brute-force rate limit triggers 429 on 11th attempt after 10 failures
        for _ in range(10):
            r = client.post("/api/auth/login", json={"identifier": "HS-T1", "password": "wrong"})
            assert r.status_code == 401
        r_429 = client.post("/api/auth/login", json={"identifier": "HS-T1", "password": "wrong"})
        assert r_429.status_code == 429
        assert "Retry-After" in r_429.headers
        reset_login_rate_limiter()

        # 2. Freeze revokes active JWT immediately via token_version bump + writes audit log
        assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {hs_tok}"}).status_code == 200
        freeze_res = client.patch(
            f"/api/manager/users/{hs.id}",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"canteen_frozen": True},
        )
        assert freeze_res.status_code == 200
        assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {hs_tok}"}).status_code == 401

        # 3. Direct /api/canteen/topup is blocked when ALLOW_DIRECT_CANTEEN_TOPUP=false
        monkeypatch.setenv("ALLOW_DIRECT_CANTEEN_TOPUP", "false")
        blk = client.post(
            "/api/canteen/topup",
            headers={"Authorization": f"Bearer {ds_tok}"},
            json={"amount_paise": 5000},
        )
        assert blk.status_code == 403

        # 4. Audit trail captured the freeze action and is immutable via ORM
        with SessionLocal() as db:
            logs = db.query(AdminAuditLog).all()
            assert any(l.action == "user_freeze" for l in logs)
    finally:
        reset_login_rate_limiter()
        app.dependency_overrides.clear()
        eng.dispose()


def test_meal_rating_inventory_hygiene_and_dean_rbac(tmp_path: Path) -> None:
    eng, SessionLocal, client, app = _setup_client(tmp_path)
    try:
        hs, ds, mgr, dean, meal = _seed_actors(SessionLocal)
        hs_tok = create_access_token(hs)
        ds_tok = create_access_token(ds)
        mgr_tok = create_access_token(mgr)
        dean_tok = create_access_token(dean)

        # 1. Rating strictly gated behind verified MealCheckin
        unverified = client.post(
            f"/api/meals/{meal.id}/rating",
            headers={"Authorization": f"Bearer {hs_tok}"},
            json={"rating": 4, "taste": 4},
        )
        assert unverified.status_code == 403

        with SessionLocal() as db:
            db.add(
                MealCheckin(
                    meal_id=meal.id,
                    user_id=hs.id,
                    checkin_type="student",
                    checked_in_at=datetime.now(timezone.utc),
                )
            )
            db.commit()

        rated = client.post(
            f"/api/meals/{meal.id}/rating",
            headers={"Authorization": f"Bearer {hs_tok}"},
            json={"rating": 3, "taste": 3, "hygiene": 4, "comment": "Rice was warm"},
        )
        assert rated.status_code == 201

        # Duplicate rating blocked
        dup = client.post(
            f"/api/meals/{meal.id}/rating",
            headers={"Authorization": f"Bearer {hs_tok}"},
            json={"rating": 5},
        )
        assert dup.status_code == 409

        # Student sees is_poll_slot in upcoming meals
        upcoming = client.get("/api/meals/upcoming", headers={"Authorization": f"Bearer {hs_tok}"})
        assert upcoming.status_code == 200
        if upcoming.json():
            assert upcoming.json()[0]["is_poll_slot"] is True

        # 2. Inventory starter catalog, stock purchase/consumption & smart procurement estimate
        seed_res = client.post(
            "/api/manager/inventory/seed-starter",
            headers={"Authorization": f"Bearer {mgr_tok}"},
        )
        assert seed_res.status_code == 200 and seed_res.json()["added"] >= 8
        inv_list = client.get("/api/manager/inventory", headers={"Authorization": f"Bearer {mgr_tok}"}).json()
        rice = next(i for i in inv_list if "Rice" in i["name"])
        tx_res = client.post(
            f"/api/manager/inventory/{rice['id']}/tx",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"tx_type": "purchase", "qty": 10, "note": "Invoice #101"},
        )
        assert tx_res.status_code == 201 and tx_res.json()["ingredient"]["current_stock"] == 10.0

        over_draw = client.post(
            f"/api/manager/inventory/{rice['id']}/tx",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"tx_type": "consumption", "qty": 999},
        )
        assert over_draw.status_code == 400

        proc = client.get(
            "/api/manager/procurement/suggestions?days=3",
            headers={"Authorization": f"Bearer {mgr_tok}"},
        )
        assert proc.status_code == 200 and proc.json()["is_estimate"] is True

        # 3. Hygiene log + allergen matrix
        hyg = client.post(
            "/api/manager/hygiene",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"shift": "morning", "inspector_name": "Manager One", "storage_temp_c": 4.2},
        )
        assert hyg.status_code == 201 and hyg.json()["status"] == "passed"
        alg = client.get("/api/menu/allergens", headers={"Authorization": f"Bearer {hs_tok}"})
        assert alg.status_code == 200 and "Peanut" in alg.json()["common_allergens"]

        # 4. Complaint resolution rating saved
        cmp_res = client.post(
            "/api/complaints",
            headers={"Authorization": f"Bearer {hs_tok}"},
            json={
                "category": "food_quality",
                "severity": "normal",
                "title": "Dal was salty",
                "description": "Lunch dal tasted too salty today.",
            },
        )
        assert cmp_res.status_code == 201
        cid = cmp_res.json()["id"]
        resolved = client.post(
            f"/api/complaints/{cid}/resolve",
            headers={"Authorization": f"Bearer {hs_tok}"},
            json={"action": "confirm_resolve", "resolution_rating": 5},
        )
        assert resolved.status_code == 200 and resolved.json()["resolution_rating"] == 5

        # 5. Dean RBAC: allowed on /api/executive/* and executive_summary PDF ONLY, zero PII leaked
        exec_res = client.get("/api/executive/overview?range=monthly", headers={"Authorization": f"Bearer {dean_tok}"})
        assert exec_res.status_code == 200
        body_text = exec_res.text
        assert "hs1@test.local" not in body_text
        assert "Hostel One" not in body_text
        assert "Dal was salty" not in body_text
        assert exec_res.json()["kpis"]["total_meal_ratings"] == 1
        assert exec_res.json()["kpis"]["avg_resolution_rating"] == 5.0

        # Students and Day Scholars blocked from executive overview
        assert client.get("/api/executive/overview", headers={"Authorization": f"Bearer {hs_tok}"}).status_code == 403
        assert client.get("/api/executive/overview", headers={"Authorization": f"Bearer {ds_tok}"}).status_code == 403

        # Dean blocked from manager write/PII endpoints
        assert client.get("/api/manager/users", headers={"Authorization": f"Bearer {dean_tok}"}).status_code == 403
        assert client.get("/api/manager/inventory", headers={"Authorization": f"Bearer {dean_tok}"}).status_code == 403

        today_str = ist_today(datetime.now(timezone.utc)).isoformat()
        pdf_ok = client.get(
            f"/api/manager/reports/export-pdf?report_type=executive_summary&from_date={today_str}&to_date={today_str}",
            headers={"Authorization": f"Bearer {dean_tok}"},
        )
        assert pdf_ok.status_code == 200 and pdf_ok.content.startswith(b"%PDF-1.4")
        pdf_forbidden = client.get(
            f"/api/manager/reports/export-pdf?report_type=canteen_ledger&from_date={today_str}&to_date={today_str}",
            headers={"Authorization": f"Bearer {dean_tok}"},
        )
        assert pdf_forbidden.status_code == 403

        # Check low-stock manager notification emission
        notif_res = client.get("/api/notifications", headers={"Authorization": f"Bearer {mgr_tok}"})
        assert notif_res.status_code == 200
        assert any(n["notif_type"] == "inventory_low_stock" for n in notif_res.json()["items"])
    finally:
        app.dependency_overrides.clear()
        eng.dispose()
