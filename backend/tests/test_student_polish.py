"""Focused regression tests for Hostel Student Polish & Upgrade contracts."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.auth import create_access_token, hash_password
from app.database import create_db_engine, get_db, get_utc_now, init_db
from app.main import app
from app.models import CreditLedger, Meal, Notification, User
from app.schedules import get_meal_window_utc


def _make_client(tmp_path: Path, now_dt: datetime):
    eng = create_db_engine(f"sqlite:///{tmp_path / 'student_polish.db'}")
    init_db(eng)
    session_local = sessionmaker(bind=eng, autoflush=False, autocommit=False, expire_on_commit=False)

    def override_db():
        db = session_local()
        try:
            yield db
        finally:
            db.close()

    clock = {"now": now_dt}
    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_utc_now] = lambda: clock["now"]
    return TestClient(app), session_local, eng, clock


def test_student_polish_weekly_menu_guest_range_notifications_and_diet_sync(tmp_path: Path) -> None:
    # 2026-12-22 08:40 IST (03:10 UTC) -> Lunch cutoff is 09:00 IST (20m left!)
    now_utc = datetime(2026, 12, 22, 3, 10, tzinfo=timezone.utc)
    client, session_local, eng, clock = _make_client(tmp_path, now_utc)
    try:
        with session_local() as db:
            student = User(
                name="Asutosh Sahu",
                email="stu@pw.test",
                student_id="BCA-2516",
                password_hash=hash_password("pass1234"),
                role="student",
                diet_preference="veg",
            )
            ds = User(
                name="Day Scholar",
                email="ds@pw.test",
                password_hash=hash_password("pass1234"),
                role="day_scholar",
            )
            mgr = User(
                name="Mess Manager",
                email="mgr@pw.test",
                password_hash=hash_password("pass1234"),
                role="manager",
            )
            db.add_all([student, ds, mgr])
            db.flush()
            # Top up student wallet with ₹200
            db.add(
                CreditLedger(
                    user_id=student.id,
                    delta_paise=20000,
                    tx_type="wallet_topup",
                    note="Test funding",
                )
            )
            today = date(2026, 12, 22)
            mw_lunch = get_meal_window_utc(today, "lunch")
            lunch = Meal(
                meal_date=today,
                meal_type="lunch",
                menu_items="Rajma Masala, Jeera Rice",
                starts_at=mw_lunch.starts_at,
                ends_at=mw_lunch.ends_at,
                cutoff_at=mw_lunch.cutoff_at,
                credit_value_paise=mw_lunch.credit_value_paise,
                guest_price_paise=mw_lunch.guest_price_paise,
                day_tag="normal",
            )
            db.add(lunch)
            db.commit()
            stu_tok = create_access_token(student, now_utc)
            ds_tok = create_access_token(ds, now_utc)
            mgr_tok = create_access_token(mgr, now_utc)
            lunch_id = lunch.id

        # 1. Weekly menu routine + Day Scholar blocked + Festive dinner != lunch
        r_ds = client.get("/api/menu/weekly", headers={"Authorization": f"Bearer {ds_tok}"})
        assert r_ds.status_code == 403
        r_wm = client.get("/api/menu/weekly", headers={"Authorization": f"Bearer {stu_tok}"})
        assert r_wm.status_code == 200
        wm = r_wm.json()
        assert len(wm["regular"]) == 7
        assert wm["festive_special"]["lunch"]["menu_items"] != wm["festive_special"]["dinner"]["menu_items"]
        assert "Veg Pulao + Paneer Butter Masala" not in wm["festive_special"]["dinner"]["menu_items"]

        # 2. Guest pass date-range issuance (2 days x ₹60 x 1 = ₹120; balance ₹200 -> ₹80)
        r_gp = client.post(
            "/api/guest-passes/range",
            headers={"Authorization": f"Bearer {stu_tok}"},
            json={
                "meal_type": "lunch",
                "from_date": "2026-12-22",
                "to_date": "2026-12-23",
                "guest_name": "Rohan Verma",
                "quantity": 1,
            },
        )
        assert r_gp.status_code == 201, r_gp.text
        gp_data = r_gp.json()
        assert gp_data["count"] == 2
        assert gp_data["total_charged_paise"] == 12000
        assert gp_data["balance_paise"] == 8000

        # Insufficient balance rejected cleanly (needs ₹120, has ₹80)
        r_fail = client.post(
            "/api/guest-passes/range",
            headers={"Authorization": f"Bearer {stu_tok}"},
            json={
                "meal_type": "lunch",
                "from_date": "2026-12-24",
                "to_date": "2026-12-25",
                "guest_name": "Rohan Verma",
                "quantity": 1,
            },
        )
        assert r_fail.status_code == 400

        # 3. Cutoff reminder has no "IST IST", uses default-Eating copy, expires after cutoff, and clears
        r_notif = client.get("/api/notifications", headers={"Authorization": f"Bearer {stu_tok}"})
        assert r_notif.status_code == 200
        items = r_notif.json()["items"]
        assert len(items) == 1
        assert "IST IST" not in items[0]["message"]
        assert "Skip window closes" in items[0]["title"]
        assert items[0]["is_expired"] is False

        # Advance past 09:00 IST cutoff -> notification marked is_expired=True
        clock["now"] = datetime(2026, 12, 22, 4, 0, tzinfo=timezone.utc)
        r_notif_exp = client.get("/api/notifications", headers={"Authorization": f"Bearer {stu_tok}"})
        assert r_notif_exp.status_code == 200
        assert r_notif_exp.json()["items"][0]["is_expired"] is True

        r_clr = client.delete("/api/notifications", headers={"Authorization": f"Bearer {stu_tok}"})
        assert r_clr.status_code == 200
        assert r_clr.json()["deleted"] == 1
        r_empty = client.get("/api/notifications", headers={"Authorization": f"Bearer {stu_tok}"})
        assert r_empty.json()["items"] == []

        # 4. Immediate dietary preference sync to Manager today-prep and prep-summary
        r_patch = client.patch(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {stu_tok}"},
            json={"diet_preference": "eggetarian"},
        )
        assert r_patch.status_code == 200
        assert r_patch.json()["diet_preference"] == "eggetarian"

        r_tp = client.get("/api/manager/today-prep", headers={"Authorization": f"Bearer {mgr_tok}"})
        assert r_tp.status_code == 200
        lunch_slot = next(s for s in r_tp.json() if s["meal_id"] == lunch_id)
        assert lunch_slot["dietary_counts"]["eggetarian"] == 1
        assert lunch_slot["dietary_counts"]["veg"] == 0

        r_ps = client.get(
            f"/api/manager/prep-summary?meal_id={lunch_id}",
            headers={"Authorization": f"Bearer {mgr_tok}"},
        )
        assert r_ps.status_code == 200
        assert r_ps.json()["dietary_counts"]["eggetarian"] == 1
    finally:
        app.dependency_overrides.clear()
        eng.dispose()
