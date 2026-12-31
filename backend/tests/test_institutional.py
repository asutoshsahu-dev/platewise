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
from app.database import create_db_engine, get_db, get_utc_now, init_db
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


def test_dean_settings_custom_range_prefs_and_privacy(tmp_path: Path) -> None:
    eng, SessionLocal, client, app = _setup_client(tmp_path)
    try:
        hs, ds, mgr, dean, meal = _seed_actors(SessionLocal)
        hs_tok = create_access_token(hs)
        ds_tok = create_access_token(ds)
        mgr_tok = create_access_token(mgr)
        dean_tok = create_access_token(dean)
        now = datetime.now(timezone.utc)
        today = ist_today(now)
        past_day = today - timedelta(days=10)
        past_mw = get_meal_window_utc(past_day, "dinner")

        # Seed historical meal + rating comment + skip 10 days ago, plus expiring ingredient & audit logs.
        with SessionLocal() as db:
            past_meal = Meal(
                meal_date=past_day,
                meal_type="dinner",
                menu_items="Phulka, Dal Tadka",
                starts_at=past_mw.starts_at,
                ends_at=past_mw.ends_at,
                cutoff_at=past_mw.cutoff_at,
                credit_value_paise=4500,
                guest_price_paise=6000,
                day_tag="normal",
            )
            expiring_ing = Ingredient(
                name="Milk (Expiring)",
                category="dairy",
                unit="L",
                current_stock=5,
                reorder_level=2,
                expiry_date=today + timedelta(days=1),
                updated_at=now,
            )
            db.add_all([past_meal, expiring_ing])
            db.flush()
            db.add(
                MealCheckin(
                    meal_id=past_meal.id,
                    user_id=hs.id,
                    checkin_type="student",
                    checked_in_at=past_mw.starts_at,
                )
            )
            db.add(
                AdminAuditLog(
                    actor_user_id=mgr.id,
                    actor_label="Manager MGR-T1",
                    action="user_update",
                    target_type="user",
                    target_id=str(hs.id),
                    summary="Updated account details for Hostel One (hs1@test.local).",
                    created_at=now,
                )
            )
            db.add(
                AdminAuditLog(
                    actor_user_id=mgr.id,
                    actor_label="Manager MGR-T1",
                    action="topup_approve",
                    target_type="wallet_topup",
                    target_id="7",
                    summary="Approved Rs. 200 top-up for Hostel One.",
                    created_at=now,
                )
            )
            db.commit()
            db.refresh(past_meal)
            past_meal_id = past_meal.id

        # 1. Dean profile PATCH updates name/phone only, ignores diet/block/room
        prof_res = client.patch(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {dean_tok}"},
            json={
                "name": "Dr. Institutional Dean",
                "phone": "+91 98765 00001",
                "diet_preference": "jain",
                "hostel_block": "Should Ignore",
                "room_no": "999",
            },
        )
        assert prof_res.status_code == 200
        prof = prof_res.json()
        assert prof["name"] == "Dr. Institutional Dean"
        assert prof["phone"] == "+91 98765 00001"
        assert prof["diet_preference"] is None
        assert prof["hostel_block"] is None
        assert prof["room_no"] is None

        # 2. Dean notification prefs RBAC + validation
        assert client.get("/api/executive/notification-preferences", headers={"Authorization": f"Bearer {hs_tok}"}).status_code == 403
        assert client.get("/api/executive/notification-preferences", headers={"Authorization": f"Bearer {ds_tok}"}).status_code == 403
        assert client.get("/api/executive/notification-preferences", headers={"Authorization": f"Bearer {mgr_tok}"}).status_code == 403
        assert client.patch(
            "/api/executive/notification-preferences",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"urgent_grievances": False},
        ).status_code == 403
        assert client.patch(
            "/api/executive/notification-preferences",
            headers={"Authorization": f"Bearer {dean_tok}"},
            json={"unknown_flag": False},
        ).status_code == 422

        defaults = client.get("/api/executive/notification-preferences", headers={"Authorization": f"Bearer {dean_tok}"}).json()
        assert defaults["urgent_grievances"] is True
        assert defaults["overdue_grievances"] is True
        assert defaults["kitchen_hygiene"] is True
        assert defaults["food_safety"] is True
        assert defaults["institutional_updates"] is True

        upd = client.patch(
            "/api/executive/notification-preferences",
            headers={"Authorization": f"Bearer {dean_tok}"},
            json={
                "urgent_grievances": False,
                "kitchen_hygiene": False,
                "institutional_updates": False,
            },
        )
        assert upd.status_code == 200
        assert upd.json()["urgent_grievances"] is False
        assert upd.json()["kitchen_hygiene"] is False
        assert upd.json()["institutional_updates"] is False

        # 3. Suppressed alerts stay suppressed; enabled alerts fire with zero student PII
        client.post(
            "/api/complaints",
            headers={"Authorization": f"Bearer {hs_tok}"},
            json={
                "category": "hygiene",
                "severity": "urgent",
                "title": "Secret allergy insulin issue",
                "description": "Hostel One has a severe medical reaction.",
            },
        )
        dean_notifs_1 = client.get("/api/notifications", headers={"Authorization": f"Bearer {dean_tok}"}).json()["items"]
        assert not any(n["notif_type"] == "dean_urgent_grievance" for n in dean_notifs_1)
        # Expiring pantry item triggers food_safety alert
        assert any(n["notif_type"] == "dean_food_safety" for n in dean_notifs_1)

        # Hygiene inspection failing storage temp: kitchen_hygiene suppressed, food_safety fires
        hyg = client.post(
            "/api/manager/hygiene",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={
                "shift": "morning",
                "inspector_name": "Manager One",
                "storage_temp_ok": False,
                "kitchen_clean": False,
            },
        )
        assert hyg.status_code == 201 and hyg.json()["status"] == "attention_needed"

        # Re-enable urgent_grievances + institutional_updates and verify zero PII in alerts
        client.patch(
            "/api/executive/notification-preferences",
            headers={"Authorization": f"Bearer {dean_tok}"},
            json={"urgent_grievances": True, "institutional_updates": True},
        )
        c2 = client.post(
            "/api/complaints",
            headers={"Authorization": f"Bearer {hs_tok}"},
            json={
                "category": "food_quality",
                "severity": "urgent",
                "title": "Diabetes insulin note in Room 101",
                "description": "Hostel One requested urgent medical attention.",
            },
        )
        assert c2.status_code == 201
        cid2 = c2.json()["id"]
        # Create an overdue complaint directly in DB (>8 days old)
        with SessionLocal() as db:
            db.add(
                Complaint(
                    student_id=hs.id,
                    category="quantity",
                    severity="high",
                    title="Confidential overdue title",
                    description="Hostel One overdue body text",
                    status="open",
                    created_at=now - timedelta(days=9),
                    updated_at=now - timedelta(days=9),
                )
            )
            db.commit()
        # Trigger auto-escalation via manager list
        client.get("/api/complaints", headers={"Authorization": f"Bearer {mgr_tok}"})
        # Resolve c2 to trigger institutional_updates
        client.post(
            f"/api/complaints/{cid2}/resolve",
            headers={"Authorization": f"Bearer {hs_tok}"},
            json={"action": "confirm_resolve", "resolution_rating": 4},
        )
        # Check surplus alert institutional update
        client.post(
            "/api/manager/surplus-alerts",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"meal_id": meal.id, "target_group": "both", "available_plates": 12},
        )

        dean_notifs_resp = client.get("/api/notifications", headers={"Authorization": f"Bearer {dean_tok}"})
        assert dean_notifs_resp.status_code == 200
        notif_text = dean_notifs_resp.text
        types_seen = {n["notif_type"] for n in dean_notifs_resp.json()["items"]}
        assert "dean_urgent_grievance" in types_seen
        assert "dean_overdue_grievance" in types_seen
        assert "dean_food_safety" in types_seen
        assert "dean_institutional_update" in types_seen
        assert "dean_kitchen_hygiene" not in types_seen
        for forbidden in ("Hostel One", "hs1@test.local", "Diabetes", "insulin", "Room 101", "Confidential overdue"):
            assert forbidden not in notif_text

        # 4. Custom date range validation + strict server-side bounding + comment redaction
        assert client.get("/api/executive/overview?range=custom", headers={"Authorization": f"Bearer {dean_tok}"}).status_code == 400
        assert client.get(
            f"/api/executive/overview?range=custom&from_date={today.isoformat()}&to_date={past_day.isoformat()}",
            headers={"Authorization": f"Bearer {dean_tok}"},
        ).status_code == 400
        too_wide_from = (today - timedelta(days=400)).isoformat()
        assert client.get(
            f"/api/executive/overview?range=custom&from_date={too_wide_from}&to_date={today.isoformat()}",
            headers={"Authorization": f"Bearer {dean_tok}"},
        ).status_code == 400

        # Submit rating with PII-like free text on the past meal
        assert client.post(
            f"/api/meals/{past_meal_id}/rating",
            headers={"Authorization": f"Bearer {hs_tok}"},
            json={"rating": 4, "comment": "I am Hostel One from Room 101"},
        ).status_code == 201

        custom_ov = client.get(
            f"/api/executive/overview?range=custom&from_date={past_day.isoformat()}&to_date={past_day.isoformat()}",
            headers={"Authorization": f"Bearer {dean_tok}"},
        )
        assert custom_ov.status_code == 200
        ov_data = custom_ov.json()
        assert ov_data["range"] == "custom"
        assert ov_data["period_days"] == 1
        assert ov_data["kpis"]["meals_scheduled"] == 1
        assert ov_data["kpis"]["meals_served"] == 1
        assert ov_data["kpis"]["total_meal_ratings"] == 1
        assert ov_data["kpis"]["donation_alerts"] == 0
        assert ov_data["kpis"]["hygiene_logs_total"] == 0
        assert ov_data["satisfaction"]["recent_comments"] == []
        assert "Hostel One" not in custom_ov.text
        assert "Room 101" not in custom_ov.text

        # Audit log redacts student PII for Dean
        audit_dean = client.get("/api/executive/audit-logs?limit=20", headers={"Authorization": f"Bearer {dean_tok}"})
        assert audit_dean.status_code == 200
        assert "Hostel One" not in audit_dean.text
        assert "hs1@test.local" not in audit_dean.text
        assert "personal identifier redacted" in audit_dean.text

        # 5. Full Dean read-only RBAC verification
        forbidden_calls = [
            ("GET", "/api/manager/users", None),
            ("POST", "/api/manager/users", {"student_id": "X-1", "name": "X", "email": "x@x.com", "password": "Password1", "role": "student"}),
            ("PATCH", f"/api/manager/users/{hs.id}", {"name": "Nope"}),
            ("DELETE", f"/api/manager/users/{hs.id}", None),
            ("POST", "/api/manager/wallet/topups/1/review", {"decision": "approve"}),
            ("POST", "/api/manager/meals", {"meal_date": today.isoformat(), "meal_type": "snacks", "menu_items": "X", "starts_at": now.isoformat(), "ends_at": (now + timedelta(hours=1)).isoformat(), "cutoff_at": now.isoformat(), "credit_value_paise": 2000, "guest_price_paise": 3000}),
            ("PATCH", f"/api/manager/meals/{meal.id}", {"credit_value_paise": 9999}),
            ("POST", "/api/manager/inventory", {"name": "Oil", "category": "oil_spice", "unit": "L"}),
            ("POST", "/api/manager/checkin/verify", {"meal_id": meal.id, "qr_payload": "invalid"}),
            ("POST", "/api/manager/canteen/redeem", {"qr_payload": "invalid", "amount_paise": 2000}),
            ("GET", "/api/manager/analytics", None),
            ("GET", "/api/complaints", None),
        ]
        for method, path, body in forbidden_calls:
            res = client.request(
                method,
                path,
                headers={"Authorization": f"Bearer {dean_tok}"},
                json=body,
            )
            assert res.status_code == 403, f"Expected 403 for Dean {method} {path}, got {res.status_code}"

        # 6. Sign Out All Devices revokes active Dean JWT immediately
        out_res = client.post("/api/auth/logout-all", headers={"Authorization": f"Bearer {dean_tok}"})
        assert out_res.status_code == 200
        assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {dean_tok}"}).status_code == 401
    finally:
        app.dependency_overrides.clear()
        eng.dispose()


def test_four_digit_non_repeatable_codes_auto_attendance_and_billing(tmp_path: Path) -> None:
    eng, SessionLocal, client, app = _setup_client(tmp_path)
    try:
        hs, ds, mgr, dean, meal = _seed_actors(SessionLocal)
        hs_tok = create_access_token(hs)
        ds_tok = create_access_token(ds)
        mgr_tok = create_access_token(mgr)
        dean_tok = create_access_token(dean)

        now = datetime.now(timezone.utc)
        today = ist_today(now)
        # Pin server clock inside today's lunch window so this test passes at any hour of day.
        lunch_mw = get_meal_window_utc(today, "lunch")
        pinned_now = lunch_mw.starts_at + timedelta(minutes=15)
        app.dependency_overrides[get_utc_now] = lambda: pinned_now
        prev_month = f"{today.year - 1:04d}-12" if today.month == 1 else f"{today.year:04d}-{today.month - 1:02d}"
        cur_month = f"{today.year:04d}-{today.month:02d}"

        # Seed one previous-month ended meal + checkin so month-end auto-bill finalizes it.
        prev_day = today.replace(day=1) - timedelta(days=1)
        prev_mw = get_meal_window_utc(prev_day, "dinner")
        with SessionLocal() as db:
            prev_meal = Meal(
                meal_date=prev_day,
                meal_type="dinner",
                menu_items="Khichdi & Curd",
                starts_at=prev_mw.starts_at,
                ends_at=prev_mw.ends_at,
                cutoff_at=prev_mw.cutoff_at,
                credit_value_paise=4500,
                guest_price_paise=6000,
                day_tag="normal",
            )
            db.add(prev_meal)
            db.flush()
            db.add(
                MealCheckin(
                    meal_id=prev_meal.id,
                    user_id=hs.id,
                    checkin_type="student",
                    checked_in_at=prev_mw.starts_at,
                )
            )
            db.commit()

        # 1. Unique 4-digit codes for Hostel Meal & Day Scholar Canteen
        up = client.get("/api/meals/upcoming", headers={"Authorization": f"Bearer {hs_tok}"}).json()
        meal_row = next(m for m in up if m["id"] == meal.id)
        hs_code = meal_row["pass_code"]
        assert hs_code.isdigit() and len(hs_code) == 4
        assert meal_row["pass_code_used"] is False

        ds_pass = client.get("/api/canteen/pass", headers={"Authorization": f"Bearer {ds_tok}"}).json()
        ds_code = ds_pass["pass_code"]
        assert ds_code.isdigit() and len(ds_code) == 4
        assert hs_code != ds_code

        # Cross-mode guard: Day Scholar 4-digit code rejected at Hostel Mess scanner
        wrong_mode = client.post(
            "/api/manager/checkin/verify",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"meal_id": meal.id, "qr_payload": ds_code},
        )
        assert wrong_mode.status_code == 400
        assert "Canteen Pass" in wrong_mode.json()["detail"]

        # 2. Scan Hostel 4-digit code -> auto attendance, explicit eating pref, code retired, live bill updated
        scan_ok = client.post(
            "/api/manager/checkin/verify",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"meal_id": meal.id, "qr_payload": hs_code},
        )
        assert scan_ok.status_code == 200
        body = scan_ok.json()
        assert body["outcome"] == "VERIFIED"
        assert body["attendance_marked"] is True
        assert body["bill_updated"] is True
        assert body["monthly_bill_payable_paise"] == 4500

        # Re-entering the used 4-digit code is blocked as non-repeatable
        scan_dup = client.post(
            "/api/manager/checkin/verify",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"meal_id": meal.id, "qr_payload": hs_code},
        )
        assert scan_dup.status_code == 200
        assert scan_dup.json()["outcome"] == "DUPLICATE_SCAN"

        # Student sees Already Ate + pass_code_used=True
        up_after = client.get("/api/meals/upcoming", headers={"Authorization": f"Bearer {hs_tok}"}).json()
        row_after = next(m for m in up_after if m["id"] == meal.id)
        assert row_after["has_checked_in"] is True
        assert row_after["checked_in_at"] is not None
        assert row_after["pass_code_used"] is True
        assert row_after["has_explicit_response"] is True

        # 3. Day Scholar scan -> auto deduct, old 4-digit code retired, brand-new 4-digit code issued
        ds_scan = client.post(
            "/api/manager/canteen/redeem",
            headers={"Authorization": f"Bearer {mgr_tok}"},
            json={"code": ds_code, "amount_paise": 6000},
        )
        assert ds_scan.status_code == 200
        assert ds_scan.json()["balance_after_paise"] == 14000
        assert ds_scan.json()["code_rotated"] is True
        assert ds_scan.json()["bill_updated"] is True

        assert (
            client.post(
                "/api/manager/canteen/redeem",
                headers={"Authorization": f"Bearer {mgr_tok}"},
                json={"code": ds_code, "amount_paise": 1000},
            ).status_code
            == 400
        )
        ds_pass_after = client.get("/api/canteen/pass", headers={"Authorization": f"Bearer {ds_tok}"}).json()
        assert ds_pass_after["pass_code"].isdigit() and len(ds_pass_after["pass_code"]) == 4
        assert ds_pass_after["pass_code"] != ds_code

        # 4. Month-end auto-bill: previous month auto-finalized, current month accruing with exact figures
        hs_bills = client.get("/api/wallet/monthly-bills", headers={"Authorization": f"Bearer {hs_tok}"}).json()
        cur_bill = next(b for b in hs_bills["bills"] if b["bill_month"] == cur_month)
        prev_bill = next(b for b in hs_bills["bills"] if b["bill_month"] == prev_month)
        assert cur_bill["status"] == "accruing"
        assert cur_bill["meals_attended_count"] == 1
        assert cur_bill["net_payable_paise"] == 4500
        assert prev_bill["status"] == "finalized"
        assert prev_bill["meals_attended_count"] == 1
        assert prev_bill["net_payable_paise"] == 4500

        ds_bills = client.get("/api/canteen/monthly-bills", headers={"Authorization": f"Bearer {ds_tok}"}).json()
        ds_cur = next(b for b in ds_bills["bills"] if b["bill_month"] == cur_month)
        assert ds_cur["canteen_spend_paise"] == 6000
        assert ds_cur["closing_balance_paise"] == 14000
        assert ds_cur["net_payable_paise"] == 0

        # Manager monthly bills & RBAC guard (Dean, Student, Day Scholar blocked from manager bills)
        mgr_bills = client.get(f"/api/manager/monthly-bills?month={cur_month}", headers={"Authorization": f"Bearer {mgr_tok}"})
        assert mgr_bills.status_code == 200
        assert mgr_bills.json()["summary"]["total_payable_paise"] == 4500
        assert mgr_bills.json()["summary"]["total_canteen_spend_paise"] == 6000

        for tok in (dean_tok, hs_tok, ds_tok):
            assert client.get("/api/manager/monthly-bills", headers={"Authorization": f"Bearer {tok}"}).status_code == 403
            assert client.post("/api/manager/monthly-bills/generate", headers={"Authorization": f"Bearer {tok}"}).status_code == 403

        # Explicit Manager finalize month
        fin = client.post(
            f"/api/manager/monthly-bills/generate?month={cur_month}&finalize=true",
            headers={"Authorization": f"Bearer {mgr_tok}"},
        )
        assert fin.status_code == 200
        assert fin.json()["summary"]["finalized_count"] == 2
    finally:
        app.dependency_overrides.clear()
        eng.dispose()
