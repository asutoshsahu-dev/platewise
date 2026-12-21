"""Tests for bulk skip, forced password change flag, audit trail, apply-winner, CSV import, and cutoff reminders."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from app.auth import hash_password
from app.database import Base, create_db_engine, get_db, get_utc_now, init_db
from app.main import create_app
from app.models import Meal, MealPoll, MealPollOption, User
from sqlalchemy.orm import sessionmaker


def _make_env(tmp_path: Path):
    db_file = tmp_path / "upgrades.db"
    engine = create_db_engine(f"sqlite:///{db_file.as_posix()}")
    init_db(engine)
    # Call twice to confirm idempotency of _ensure_compat_columns
    init_db(engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    now_box = [datetime(2026, 12, 22, 6, 0, 0, tzinfo=timezone.utc)]  # 11:30 AM IST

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
            student_id="MGR-1",
            name="Mess Manager",
            email="mgr@test.edu",
            password_hash=hash_password("Manager@123"),
            role="manager",
            must_change_password=False,
        )
        stu = User(
            student_id="HS-100",
            name="Aarav Test",
            email="aarav@test.edu",
            password_hash=hash_password("Student@123"),
            role="student",
            must_change_password=False,
        )
        db.add_all([mgr, stu])
        db.flush()

        # Meal 1: cutoff in 20 mins (triggers 30-min reminder!)
        m1 = Meal(
            meal_date=now_box[0].date(),
            meal_type="snacks",
            menu_items="Samosa",
            starts_at=now_box[0] + timedelta(hours=3),
            ends_at=now_box[0] + timedelta(hours=4),
            cutoff_at=now_box[0] + timedelta(minutes=20),
            credit_value_paise=2000,
            guest_price_paise=3000,
        )
        # Meal 2: open later today
        m2 = Meal(
            meal_date=now_box[0].date(),
            meal_type="dinner",
            menu_items="Paneer Curry",
            starts_at=now_box[0] + timedelta(hours=5),
            ends_at=now_box[0] + timedelta(hours=7),
            cutoff_at=now_box[0] + timedelta(hours=2),
            credit_value_paise=4500,
            guest_price_paise=6000,
        )
        # Meal 3: already past cutoff
        m3 = Meal(
            meal_date=now_box[0].date(),
            meal_type="lunch",
            menu_items="Dal Rice",
            starts_at=now_box[0] + timedelta(hours=1),
            ends_at=now_box[0] + timedelta(hours=3),
            cutoff_at=now_box[0] - timedelta(minutes=10),
            credit_value_paise=4500,
            guest_price_paise=6000,
        )
        db.add_all([m1, m2, m3])
        db.flush()

        poll = MealPoll(
            meal_date=now_box[0].date(),
            meal_type="dinner",
            title="Dinner Vote",
            created_by=mgr.id,
            opens_at=now_box[0] - timedelta(hours=4),
            closes_at=now_box[0] - timedelta(hours=1),
            status="closed",
        )
        db.add(poll)
        db.flush()
        opt1 = MealPollOption(poll_id=poll.id, label="Kadhai Paneer & Butter Naan")
        opt2 = MealPollOption(poll_id=poll.id, label="Rajma Chawal")
        db.add_all([opt1, opt2])
        db.flush()
        poll.winning_option_id = opt1.id
        db.commit()

        ids = {"m1": m1.id, "m2": m2.id, "m3": m3.id, "poll": poll.id, "stu": stu.id}

    client = TestClient(app)
    return client, ids, engine


def _login(client: TestClient, email: str, password: str, role: str) -> str:
    r = client.post("/api/auth/login", json={"email": email, "password": password, "expected_role": role})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def test_upgrades_end_to_end(tmp_path: Path) -> None:
    client, ids, engine = _make_env(tmp_path)
    try:
        mgr_tok = _login(client, "mgr@test.edu", "Manager@123", "manager")
        stu_tok = _login(client, "aarav@test.edu", "Student@123", "student")

        # 1. Admin CSV Bulk Import + must_change_password enforcement flag
        csv_text = "\n".join([
            "student_id,name,role,phone,initial_password",
            "HS-201,Bina Das,student,9876543210,Init@123",
            "DS-202,Ravi Roy,day_scholar,9123456780,Init@123",
            "HS-201,Dup User,student,9999999999,Init@123",
            "HS-203,Bad Pw,student,9999999999,123",
        ])
        imp = client.post(
            "/api/manager/users/import-csv",
            json={"csv_text": csv_text},
            headers={"Authorization": f"Bearer {mgr_tok}"},
        )
        assert imp.status_code == 200, imp.text
        data = imp.json()
        assert data["created_count"] == 2
        assert data["skipped_count"] == 2
        assert all(u["must_change_password"] is True for u in data["created"])

        new_stu_login = client.post(
            "/api/auth/login",
            json={"email": "hs-201@platewise.edu", "password": "Init@123", "expected_role": "student"},
        )
        assert new_stu_login.status_code == 200
        assert new_stu_login.json()["user"]["must_change_password"] is True
        new_tok = new_stu_login.json()["access_token"]

        chpw = client.post(
            "/api/auth/change-password",
            json={
                "current_password": "Init@123",
                "new_password": "NewStrong@123",
                "confirm_new_password": "NewStrong@123",
            },
            headers={"Authorization": f"Bearer {new_tok}"},
        )
        assert chpw.status_code == 200, chpw.text
        assert chpw.json()["user"]["must_change_password"] is False

        # 2. 30-min cutoff notification reminder fires once (idempotent)
        notifs = client.get("/api/notifications", headers={"Authorization": f"Bearer {stu_tok}"})
        assert notifs.status_code == 200
        reminders = [n for n in notifs.json()["items"] if n["notif_type"] == "cutoff_reminder_30m"]
        assert len(reminders) == 1
        assert "closes in" in reminders[0]["title"].lower()

        # 3. Bulk skip skips m1 & m2, ignores locked m3, records immutable audit trail snapshots
        bulk = client.post(
            "/api/meals/bulk-skip",
            json={"meal_ids": [ids["m1"], ids["m2"], ids["m3"]], "skip_reason": "going_home"},
            headers={"Authorization": f"Bearer {stu_tok}"},
        )
        assert bulk.status_code == 200, bulk.text
        b = bulk.json()
        assert b["skipped_count"] == 2
        assert b["locked_count"] == 1
        assert b["total_credited_paise"] == 6500

        wallet = client.get("/api/wallet", headers={"Authorization": f"Bearer {stu_tok}"})
        assert wallet.status_code == 200
        txs = wallet.json()["transactions"]
        assert len(txs) == 2
        assert txs[0]["actor_label"] == "Student HS-100"
        assert txs[0]["previous_balance_paise"] is not None
        assert txs[0]["new_balance_paise"] - txs[0]["previous_balance_paise"] == txs[0]["delta_paise"]

        # 4. Apply Winner to Menu updates Meal.menu_items cleanly
        applied = client.post(
            f"/api/manager/polls/{ids['poll']}/apply-winner",
            headers={"Authorization": f"Bearer {mgr_tok}"},
        )
        assert applied.status_code == 200, applied.text
        assert applied.json()["menu_items"] == "Kadhai Paneer & Butter Naan"

        # 5. Check-in returns subject_student_id + "Already scanned at HH:MM" on duplicate
        scan1 = client.post(
            "/api/manager/checkin/verify",
            json={"meal_id": ids["m3"], "qr_payload": "HS-100"},
            headers={"Authorization": f"Bearer {mgr_tok}"},
        )
        assert scan1.status_code == 200
        assert scan1.json()["outcome"] == "VERIFIED"
        assert scan1.json()["subject_student_id"] == "HS-100"

        scan2 = client.post(
            "/api/manager/checkin/verify",
            json={"meal_id": ids["m3"], "qr_payload": "HS-100"},
            headers={"Authorization": f"Bearer {mgr_tok}"},
        )
        assert scan2.status_code == 200
        assert scan2.json()["outcome"] == "DUPLICATE_SCAN"
        assert "Already scanned at" in scan2.json()["message"]
    finally:
        engine.dispose()
