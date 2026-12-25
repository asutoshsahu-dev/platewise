"""Tests for safe fresh-start reset script and ID-or-Email login."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import sessionmaker

from app.auth import hash_password
from app.database import create_db_engine, get_db, init_db
from app.main import create_app
from app.models import (
    CanteenTransaction,
    Complaint,
    CreditLedger,
    Notification,
    SpecialMealRequest,
    User,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
RESET_SCRIPT = REPO_ROOT / "scripts" / "reset_demo.py"


def test_reset_demo_dry_run_yes_and_id_login(tmp_path: Path) -> None:
    db_file = tmp_path / "demo_reset.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    eng = create_db_engine(db_url)
    init_db(eng)
    SessionLocal = sessionmaker(bind=eng, autoflush=False, autocommit=False)
    with SessionLocal() as db:
        old_user = User(
            student_id="BCA-2516",
            name="Old Test User",
            email="old@test.local",
            password_hash=hash_password("OldPass@123"),
            role="student",
            canteen_balance_paise=0,
        )
        db.add(old_user)
        db.flush()
        db.add(
            CreditLedger(
                user_id=old_user.id,
                delta_paise=12300,
                tx_type="wallet_topup",
                note="old topup",
            )
        )
        db.add(
            Complaint(
                student_id=old_user.id,
                category="hygiene",
                severity="normal",
                title="Old complaint #1",
                description="Should be wiped.",
            )
        )
        db.add(
            SpecialMealRequest(
                student_id=old_user.id,
                dish_name="Biriyani",
                meal_date=old_user.created_at.date(),
                meal_type="lunch",
                status="pending_approval",
            )
        )
        db.add(
            Notification(
                user_id=old_user.id,
                notif_type="info",
                title="Old alert",
                message="Should disappear",
            )
        )
        db.add(
            CanteenTransaction(
                user_id=old_user.id,
                delta_paise=5000,
                balance_after_paise=5000,
                tx_type="topup",
                note="old canteen tx",
            )
        )
        db.commit()
    eng.dispose()

    # 1. Dry run must NOT modify existing rows
    dry = subprocess.run(
        [sys.executable, str(RESET_SCRIPT), "--database-url", db_url],
        capture_output=True,
        text=True,
        check=True,
    )
    assert "DRY RUN ONLY" in dry.stdout
    eng_check = create_db_engine(db_url)
    with eng_check.connect() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM users")).scalar_one() == 1
        assert conn.execute(text("SELECT COUNT(*) FROM complaints")).scalar_one() == 1
    eng_check.dispose()

    # 2. Explicit --yes resets everything, restarts sequence at 1, and seeds 4 clean accounts
    run_yes = subprocess.run(
        [sys.executable, str(RESET_SCRIPT), "--database-url", db_url, "--yes"],
        capture_output=True,
        text=True,
        check=True,
    )
    assert "Reset & verification COMPLETE" in run_yes.stdout

    eng2 = create_db_engine(db_url)
    Session2 = sessionmaker(bind=eng2, autoflush=False, autocommit=False)
    app = create_app()

    def override_db():
        db = Session2()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_db
    client = TestClient(app)

    try:
        # 3. Login by ID (case-insensitive + trimmed) AND email for all 3 accounts
        r_hs_id = client.post(
            "/api/auth/login",
            json={"identifier": "  hs-demo-01  ", "password": "Hostel@123", "expected_role": "student"},
        )
        assert r_hs_id.status_code == 200, r_hs_id.text
        hs_tok = r_hs_id.json()["access_token"]
        assert r_hs_id.json()["user"]["student_id"] == "HS-DEMO-01"
        assert r_hs_id.json()["user"]["must_change_password"] is False

        r_hs_email = client.post(
            "/api/auth/login",
            json={"email": "HOSTEL@PLATEWISE.DEMO", "password": "Hostel@123"},
        )
        assert r_hs_email.status_code == 200

        r_ds = client.post(
            "/api/auth/login",
            json={"identifier": "DS-DEMO-01", "password": "Scholar@123", "expected_role": "day_scholar"},
        )
        assert r_ds.status_code == 200, r_ds.text
        ds_tok = r_ds.json()["access_token"]
        assert r_ds.json()["user"]["canteen_balance_paise"] == 50000

        r_mgr = client.post(
            "/api/auth/login",
            json={"identifier": "mgr-demo-01", "password": "Manager@123", "expected_role": "manager"},
        )
        assert r_mgr.status_code == 200, r_mgr.text
        mgr_tok = r_mgr.json()["access_token"]

        r_dean = client.post(
            "/api/auth/login",
            json={"identifier": "dean-demo-01", "password": "Dean@123", "expected_role": "dean"},
        )
        assert r_dean.status_code == 200, r_dean.text
        dean_tok = r_dean.json()["access_token"]
        assert r_dean.json()["user"]["student_id"] == "DEAN-DEMO-01"
        assert r_dean.json()["user"]["must_change_password"] is False
        assert client.get("/api/executive/overview?range=monthly", headers={"Authorization": f"Bearer {dean_tok}"}).status_code == 200
        assert client.get("/api/manager/users", headers={"Authorization": f"Bearer {dean_tok}"}).status_code == 403

        # Bad password gives clean message
        r_bad = client.post(
            "/api/auth/login",
            json={"identifier": "HS-DEMO-01", "password": "wrong"},
        )
        assert r_bad.status_code == 401
        assert "Invalid ID/email or password" in r_bad.json()["detail"]

        # Role mismatch still returns 403
        r_mismatch = client.post(
            "/api/auth/login",
            json={"identifier": "DS-DEMO-01", "password": "Scholar@123", "expected_role": "manager"},
        )
        assert r_mismatch.status_code == 403

        # Clean ₹500.00 wallet and 0 missed meals / 0 topup requests / 0 canteen tx
        w_res = client.get("/api/wallet", headers={"Authorization": f"Bearer {hs_tok}"})
        assert w_res.status_code == 200
        assert w_res.json()["balance_paise"] == 50000
        assert w_res.json()["no_show_count_this_month"] == 0
        assert client.get("/api/wallet/topups", headers={"Authorization": f"Bearer {hs_tok}"}).json() == []

        c_res = client.get("/api/canteen/pass", headers={"Authorization": f"Bearer {ds_tok}"})
        assert c_res.status_code == 200
        assert c_res.json()["balance_paise"] == 50000
        assert c_res.json()["shared_passes"] == []
        assert c_res.json()["transactions"] == []

        # Route guard check: Day Scholar blocked from Hostel meals & Manager prep
        assert client.get("/api/meals/upcoming", headers={"Authorization": f"Bearer {ds_tok}"}).status_code == 403
        assert client.get("/api/manager/today-prep", headers={"Authorization": f"Bearer {ds_tok}"}).status_code == 403

        # Fresh complaint starts strictly at ID #1 (sequence reset)
        new_c = client.post(
            "/api/complaints",
            headers={"Authorization": f"Bearer {hs_tok}"},
            json={
                "category": "food_quality",
                "severity": "normal",
                "title": "Fresh ticket #1 test",
                "description": "Verifying sequence reset to #1.",
            },
        )
        assert new_c.status_code == 201, new_c.text
        assert new_c.json()["id"] == 1

        # Manager sees strictly 4 accounts
        mgr_users = client.get("/api/manager/users", headers={"Authorization": f"Bearer {mgr_tok}"})
        assert mgr_users.status_code == 200
        assert sorted(u["student_id"] for u in mgr_users.json()) == ["DEAN-DEMO-01", "DS-DEMO-01", "HS-DEMO-01", "MGR-DEMO-01"]
    finally:
        app.dependency_overrides.clear()
        eng2.dispose()
