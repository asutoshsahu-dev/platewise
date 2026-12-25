"""Regression tests for Phases 0-5 refactor, security guards, and workflow upgrades."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.auth import hash_password
from app.database import create_db_engine, get_db, get_utc_now, init_db
from app.main import create_app
from app.models import CanteenTransaction, Complaint, Meal, User


def _make_env(tmp_path: Path):
    db_file = tmp_path / "refactor.db"
    engine = create_db_engine(f"sqlite:///{db_file.as_posix()}")
    init_db(engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    # 2026-12-22 18:45 IST (13:15 UTC) — right inside 6-10 PM IST poll window
    now_box = [datetime(2026, 12, 22, 13, 15, 0, tzinfo=timezone.utc)]
    app = create_app()

    def override_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    def override_now():
        return now_box[0]

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_utc_now] = override_now

    with SessionLocal() as db:
        mgr = User(
            student_id="MGR-2026-001",
            name="Mess Manager",
            email="mgr@platewise.edu",
            password_hash=hash_password("Manager@123"),
            role="manager",
            must_change_password=False,
        )
        stu = User(
            student_id="BCA-2516",
            name="Hostel Student",
            email="stu@platewise.edu",
            password_hash=hash_password("Student@123"),
            role="student",
            hostel_block="Block A",
            room_no="101",
            must_change_password=False,
            created_at=now_box[0],
        )
        ds = User(
            student_id="DS-2026-009",
            name="Day Scholar",
            email="ds@platewise.edu",
            password_hash=hash_password("DayScholar@123"),
            role="day_scholar",
            canteen_balance_paise=10000,
            must_change_password=False,
            created_at=now_box[0],
        )
        db.add_all([mgr, stu, ds])
        db.flush()

        # Past meal from before student's created_at (should NOT count as a missed meal)
        old_meal = Meal(
            meal_date=now_box[0].date(),
            meal_type="breakfast",
            menu_items="Idli",
            starts_at=now_box[0] - timedelta(hours=11),
            ends_at=now_box[0] - timedelta(hours=9),
            cutoff_at=now_box[0] - timedelta(hours=20),
            credit_value_paise=3000,
            guest_price_paise=4500,
        )
        # Active meal for frozen QR scan test
        active_meal = Meal(
            meal_date=now_box[0].date(),
            meal_type="dinner",
            menu_items="Khichdi",
            starts_at=now_box[0] + timedelta(hours=1),
            ends_at=now_box[0] + timedelta(hours=3),
            cutoff_at=now_box[0] - timedelta(hours=2),
            credit_value_paise=4500,
            guest_price_paise=6000,
        )
        db.add_all([old_meal, active_meal])
        db.commit()
        ids = {
            "mgr": mgr.id,
            "stu": stu.id,
            "ds": ds.id,
            "old_meal": old_meal.id,
            "active_meal": active_meal.id,
        }

    return TestClient(app), SessionLocal, ids, now_box, engine


def _login(client: TestClient, email: str, password: str, role: str) -> str:
    r = client.post(
        "/api/auth/login",
        json={"email": email, "password": password, "expected_role": role},
    )
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _hdr(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_menu_presets_and_flex_poll_lifecycle(tmp_path: Path) -> None:
    client, _sl, _ids, now_box, engine = _make_env(tmp_path)
    try:
        mgr_tok = _login(client, "mgr@platewise.edu", "Manager@123", "manager")
        stu_tok = _login(client, "stu@platewise.edu", "Student@123", "student")
        ds_tok = _login(client, "ds@platewise.edu", "DayScholar@123", "day_scholar")

        # Day Scholar strictly blocked from dish polls
        assert client.get("/api/polls?scope=all", headers=_hdr(ds_tok)).status_code == 403

        # Apply full-week Regular Odisha preset (7 days * 4 slots = 28 slots)
        target = (now_box[0].date() + timedelta(days=2)).isoformat()
        week_resp = client.post(
            "/api/manager/meals/apply-preset",
            json={"mode": "normal", "scope": "week", "target_date": target},
            headers=_hdr(mgr_tok),
        )
        assert week_resp.status_code == 200, week_resp.text
        assert len(week_resp.json()) == 28
        assert any(m["is_poll_slot"] for m in week_resp.json())

        # Apply single-day Festive Special preset (neutral tag, no religion bias)
        fest_resp = client.post(
            "/api/manager/meals/apply-preset",
            json={"mode": "festive_special", "scope": "day", "target_date": target},
            headers=_hdr(mgr_tok),
        )
        assert fest_resp.status_code == 200, fest_resp.text
        assert all(m["day_tag"] == "festive_special" for m in fest_resp.json())

        # Create flex-slot poll 3 days ahead with auto_apply_winner=False
        poll_date = (now_box[0].date() + timedelta(days=3)).isoformat()
        opens = (now_box[0] - timedelta(hours=1)).isoformat()
        closes = (now_box[0] + timedelta(hours=23)).isoformat()
        created = client.post(
            "/api/manager/polls",
            json={
                "meal_date": poll_date,
                "meal_type": "snacks",
                "title": "Midweek Special Snack",
                "opens_at": opens,
                "closes_at": closes,
                "is_flex_slot": True,
                "auto_apply_winner": False,
                "options": [
                    {"label": "Grilled Paneer Sandwich", "diet_tag": "veg"},
                    {"label": "Egg Roll", "diet_tag": "egg"},
                ],
            },
            headers=_hdr(mgr_tok),
        )
        assert created.status_code == 201, created.text
        poll = created.json()
        assert poll["status"] == "open"
        assert poll["is_flex_slot"] is True
        assert poll["auto_apply_winner"] is False
        assert poll["applied_to_menu"] is False
        assert poll["options"][0]["diet_tag"] == "veg"

        # Update title before close
        upd = client.patch(
            f"/api/manager/polls/{poll['id']}",
            json={"title": "Wednesday Special Snack"},
            headers=_hdr(mgr_tok),
        )
        assert upd.status_code == 200, upd.text
        assert upd.json()["title"] == "Wednesday Special Snack"

        # Student casts vote while poll is open
        opt_id = poll["options"][0]["id"]
        voted = client.post(
            f"/api/polls/{poll['id']}/vote",
            json={"option_id": opt_id},
            headers=_hdr(stu_tok),
        )
        assert voted.status_code == 200, voted.text
        assert voted.json()["my_option_id"] == opt_id

        # Manager closes early -> closed_early True, applied_to_menu still False
        closed = client.post(
            f"/api/manager/polls/{poll['id']}/close",
            json={},
            headers=_hdr(mgr_tok),
        )
        assert closed.status_code == 200, closed.text
        c_data = closed.json()
        assert c_data["status"] == "closed"
        assert c_data["closed_early"] is True
        assert c_data["applied_to_menu"] is False

        # Explicit apply winner -> marks applied_to_menu True
        applied = client.post(
            f"/api/manager/polls/{poll['id']}/apply-winner",
            headers=_hdr(mgr_tok),
        )
        assert applied.status_code == 200, applied.text
        polls_after = client.get("/api/polls?scope=all", headers=_hdr(mgr_tok)).json()
        found = next(p for p in polls_after if p["id"] == poll["id"])
        assert found["applied_to_menu"] is True

        # Delete poll
        deleted = client.delete(f"/api/manager/polls/{poll['id']}", headers=_hdr(mgr_tok))
        assert deleted.status_code == 200, deleted.text
    finally:
        engine.dispose()


def test_day_scholar_topup_approval_and_security_guards(tmp_path: Path) -> None:
    client, SessionLocal, ids, _now_box, engine = _make_env(tmp_path)
    try:
        mgr_tok = _login(client, "mgr@platewise.edu", "Manager@123", "manager")
        stu_tok = _login(client, "stu@platewise.edu", "Student@123", "student")
        ds_tok = _login(client, "ds@platewise.edu", "DayScholar@123", "day_scholar")

        # 1. Day Scholar submits UTR top-up request -> Manager approves -> credits canteen balance
        req = client.post(
            "/api/wallet/topups",
            json={"amount_paise": 25000, "payment_method": "upi", "reference_note": "435612349876"},
            headers=_hdr(ds_tok),
        )
        assert req.status_code == 201, req.text
        topup_id = req.json()["id"]
        assert req.json()["student_code"] == "DS-2026-009"
        assert req.json()["student_role"] == "day_scholar"

        rev = client.post(
            f"/api/manager/wallet/topups/{topup_id}/review",
            json={"decision": "approve"},
            headers=_hdr(mgr_tok),
        )
        assert rev.status_code == 200, rev.text
        assert rev.json()["status"] == "approved"
        assert rev.json()["reviewed_by_label"] == "MGR-2026-001"

        with SessionLocal() as db:
            ds_row = db.get(User, ids["ds"])
            assert ds_row is not None and ds_row.canteen_balance_paise == 35000
            txs = db.execute(
                select(CanteenTransaction).where(
                    CanteenTransaction.user_id == ids["ds"],
                    CanteenTransaction.tx_type == "topup",
                )
            ).scalars().all()
            assert len(txs) == 1
            assert txs[0].delta_paise == 25000

        # 2. No-show counter excludes meals before user.created_at
        wallet = client.get("/api/wallet", headers=_hdr(stu_tok))
        assert wallet.status_code == 200
        assert wallet.json()["no_show_count_this_month"] == 0

        # 3. Non-manager cannot modify name / hostel_block / room_no via PATCH /api/auth/me
        ro_patch = client.patch(
            "/api/auth/me",
            json={"name": "Fake Name", "hostel_block": "Block Z", "room_no": "999"},
            headers=_hdr(stu_tok),
        )
        assert ro_patch.status_code == 200, ro_patch.text
        assert ro_patch.json()["name"] == "Hostel Student"
        assert ro_patch.json()["hostel_block"] == "Block A"
        assert ro_patch.json()["room_no"] == "101"

        # Phone remains editable for students
        ok_patch = client.patch(
            "/api/auth/me",
            json={"phone": "9876543210"},
            headers=_hdr(stu_tok),
        )
        assert ok_patch.status_code == 200, ok_patch.text
        assert ok_patch.json()["phone"] == "9876543210"

        # 4. Manager operational settings sync via /api/manager/complaints/contacts
        ops = client.patch(
            "/api/manager/complaints/contacts",
            json={
                "mess_name": "North Wing Mess",
                "default_pickup_gate": "Gate 2 Side Ramp",
                "notify_7day_escalations": False,
            },
            headers=_hdr(mgr_tok),
        )
        assert ops.status_code == 200, ops.text
        assert ops.json()["mess_name"] == "North Wing Mess"
        assert ops.json()["default_pickup_gate"] == "Gate 2 Side Ramp"
        assert ops.json()["notify_7day_escalations"] is False

        # 5. Frozen Hostel Student blocked at QR scanner
        freeze = client.patch(
            f"/api/manager/users/{ids['stu']}",
            json={"canteen_frozen": True},
            headers=_hdr(mgr_tok),
        )
        assert freeze.status_code == 200, freeze.text
        scan = client.post(
            "/api/manager/checkin/verify",
            json={"meal_id": ids["active_meal"], "qr_payload": "BCA-2516"},
            headers=_hdr(mgr_tok),
        )
        assert scan.status_code == 400, scan.text
        assert "PASS_FROZEN" in scan.json()["detail"]

        # Old token was revoked immediately upon freeze (security fix C3).
        assert client.get("/api/auth/me", headers=_hdr(stu_tok)).status_code == 401
        fresh_login = client.post(
            "/api/auth/login",
            json={"email": "stu@platewise.edu", "password": "Student@123"},
        )
        assert fresh_login.status_code == 200, fresh_login.text
        stu_tok = fresh_login.json()["access_token"]

        # 6. Manager cannot mark complaint resolved
        comp = client.post(
            "/api/complaints",
            json={
                "category": "food_quality",
                "severity": "high",
                "title": "Cold dal served",
                "description": "Dal was lukewarm during dinner serving hours.",
            },
            headers=_hdr(stu_tok),
        )
        assert comp.status_code == 201, comp.text
        comp_id = comp.json()["id"]
        bad_resolve = client.post(
            f"/api/manager/complaints/{comp_id}/respond",
            json={"status": "resolved", "manager_response": "Trying to close it myself"},
            headers=_hdr(mgr_tok),
        )
        assert bad_resolve.status_code == 422

        # 7. Logout-all revokes existing JWT immediately
        logout_all = client.post("/api/auth/logout-all", headers=_hdr(stu_tok))
        assert logout_all.status_code == 200, logout_all.text
        assert client.get("/api/auth/me", headers=_hdr(stu_tok)).status_code == 401
    finally:
        engine.dispose()
