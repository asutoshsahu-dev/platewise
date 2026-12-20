"""Comprehensive pytest suite covering PlateWise Blueprint Section 7 & edge cases."""

from __future__ import annotations

from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest
from app.auth import create_meal_qr_token, hash_password
from app.database import Base, create_db_engine, get_db, get_utc_now
from app.main import create_app
from app.models import (
    CreditLedger,
    GuestPass,
    ImmutableLedgerError,
    Meal,
    MealCheckin,
    User,
)
from app.schemas import format_paise_rupees
from app.services.checkin import verify_checkin_qr
from app.services.forecast import predict_turnout_rate
from app.services.ledger import (
    InsufficientCreditsError,
    create_guest_pass,
    get_user_balance_paise,
    set_meal_preference,
)
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker


class MutableClock:
    """Deterministic UTC clock for cutoff boundary testing without sleeping."""

    def __init__(self, initial: datetime) -> None:
        self.current = initial.astimezone(timezone.utc)

    def now(self) -> datetime:
        return self.current

    def set(self, dt: datetime) -> None:
        self.current = dt.astimezone(timezone.utc)


@pytest.fixture()
def env(tmp_path: Path) -> Generator[dict[str, object], None, None]:
    """Provide an isolated file-backed SQLite DB, app, TestClient, and controllable clock."""
    db_file = tmp_path / "test_platewise.db"
    engine = create_db_engine(f"sqlite:///{db_file}")
    Base.metadata.create_all(bind=engine)
    session_factory = sessionmaker(
        bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
    )

    clock = MutableClock(datetime(2026, 12, 20, 10, 0, 0, tzinfo=timezone.utc))
    app = create_app()

    def override_get_db() -> Generator[Session, None, None]:
        db = session_factory()
        try:
            yield db
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_utc_now] = clock.now

    # Use TestClient directly (without running global app lifespan init_db against default DB).
    client = TestClient(app)
    try:
        yield {
            "client": client,
            "engine": engine,
            "SessionLocal": session_factory,
            "clock": clock,
            "app": app,
        }
    finally:
        client.close()
        app.dependency_overrides.clear()
        engine.dispose()


def _auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _register(
    client: TestClient,
    email: str,
    role: str = "student",
    name: str = "Aarav Sharma",
    password: str = "StrongPass123",
) -> tuple[str, int]:
    resp = client.post(
        "/api/auth/register",
        json={"name": name, "email": email, "password": password, "role": role},
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    return body["access_token"], body["user"]["id"]


def _create_meal(
    client: TestClient,
    manager_token: str,
    *,
    meal_date: str = "2026-12-20",
    meal_type: str = "lunch",
    menu_items: str = "Dal Tadka, Rice, Roti",
    starts_at: str = "2026-12-20T12:30:00Z",
    ends_at: str = "2026-12-20T14:30:00Z",
    cutoff_at: str = "2026-12-20T10:10:00Z",
    credit_value_paise: int = 4500,
    guest_price_paise: int = 6000,
    day_tag: str = "normal",
) -> dict[str, object]:
    resp = client.post(
        "/api/manager/meals",
        headers=_auth_header(manager_token),
        json={
            "meal_date": meal_date,
            "meal_type": meal_type,
            "menu_items": menu_items,
            "starts_at": starts_at,
            "ends_at": ends_at,
            "cutoff_at": cutoff_at,
            "credit_value_paise": credit_value_paise,
            "guest_price_paise": guest_price_paise,
            "day_tag": day_tag,
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


# =====================================================================
# Section 7 Core Automated Tests (Blueprint Requirements #1 - #7)
# =====================================================================


def test_01_cutoff_success_grants_exact_credit(env: dict[str, object]) -> None:
    """Opting out 10 minutes before cutoff succeeds and writes exact credit_value_paise."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, stu_id = _register(client, "stu@platewise.test", role="student")

    cutoff = datetime(2026, 12, 20, 10, 10, 0, tzinfo=timezone.utc)
    meal = _create_meal(client, mgr_token, cutoff_at=cutoff.isoformat(), credit_value_paise=4500)

    # Exactly 10 minutes before cutoff.
    clock.set(cutoff - timedelta(minutes=10))
    resp = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "skipped"},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["status"] == "skipped"
    assert data["previous_status"] == "eating"
    assert data["changed"] is True
    assert data["delta_paise"] == 4500
    assert data["balance_paise"] == 4500
    assert data["balance_rupees"] == "45.00"

    wallet = client.get("/api/wallet", headers=_auth_header(stu_token)).json()
    assert wallet["user_id"] == stu_id
    assert wallet["balance_paise"] == 4500
    assert wallet["balance_rupees"] == "45.00"
    assert wallet["skipped_meals_this_month"] == 1
    assert len(wallet["transactions"]) == 1
    assert wallet["transactions"][0]["tx_type"] == "opt_out_credit"
    assert wallet["transactions"][0]["delta_paise"] == 4500
    assert wallet["transactions"][0]["meal_id"] == meal["id"]


def test_02_cutoff_rejection_one_second_after(env: dict[str, object]) -> None:
    """Opting out 1 second after cutoff returns 403 and leaves credit_ledger untouched."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student")

    cutoff = datetime(2026, 12, 20, 10, 10, 0, tzinfo=timezone.utc)
    meal = _create_meal(client, mgr_token, cutoff_at=cutoff.isoformat(), credit_value_paise=4500)

    clock.set(cutoff + timedelta(seconds=1))
    resp = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "skipped"},
    )
    assert resp.status_code == 403

    wallet = client.get("/api/wallet", headers=_auth_header(stu_token)).json()
    assert wallet["balance_paise"] == 0
    assert wallet["transactions"] == []
    assert wallet["skipped_meals_this_month"] == 0


def test_03_idempotency_no_double_credit(env: dict[str, object]) -> None:
    """Calling POST /preference {'status': 'skipped'} repeatedly never double-credits."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student")
    meal = _create_meal(client, mgr_token, credit_value_paise=4500)

    # Default 'eating' -> 'eating' is also a no-op with zero ledger rows.
    noop = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "eating"},
    )
    assert noop.status_code == 200
    assert noop.json()["changed"] is False
    assert noop.json()["delta_paise"] == 0

    first = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "skipped"},
    )
    second = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "skipped"},
    )
    third = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "skipped"},
    )

    assert first.status_code == second.status_code == third.status_code == 200
    assert first.json()["changed"] is True
    assert first.json()["delta_paise"] == 4500
    assert second.json()["changed"] is False
    assert second.json()["delta_paise"] == 0
    assert second.json()["balance_paise"] == 4500
    assert third.json()["changed"] is False
    assert third.json()["balance_paise"] == 4500

    wallet = client.get("/api/wallet", headers=_auth_header(stu_token)).json()
    assert wallet["balance_paise"] == 4500
    assert len(wallet["transactions"]) == 1


def test_04_reversal_before_cutoff_zeroes_balance(env: dict[str, object]) -> None:
    """Switching skipped -> eating before cutoff appends opt_in_reversal and nets to 0."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student")
    meal = _create_meal(client, mgr_token, credit_value_paise=4500)

    r1 = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "skipped"},
    )
    assert r1.status_code == 200
    assert r1.json()["balance_paise"] == 4500

    r2 = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "eating"},
    )
    assert r2.status_code == 200
    body = r2.json()
    assert body["status"] == "eating"
    assert body["previous_status"] == "skipped"
    assert body["changed"] is True
    assert body["delta_paise"] == -4500
    assert body["balance_paise"] == 0
    assert body["balance_rupees"] == "0.00"

    wallet = client.get("/api/wallet", headers=_auth_header(stu_token)).json()
    assert wallet["balance_paise"] == 0
    assert wallet["skipped_meals_this_month"] == 0
    assert [tx["tx_type"] for tx in wallet["transactions"]] == [
        "opt_in_reversal",
        "opt_out_credit",
    ]
    assert [tx["delta_paise"] for tx in wallet["transactions"]] == [-4500, 4500]


def test_05_wallet_non_negative_guard_for_guest_pass(env: dict[str, object]) -> None:
    """Creating a guest pass with balance < guest_price_paise fails with 400."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    session_factory: sessionmaker[Session] = env["SessionLocal"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student")
    meal = _create_meal(client, mgr_token, credit_value_paise=4500, guest_price_paise=6000)

    # Zero balance attempt.
    resp0 = client.post(
        "/api/guest-passes",
        headers=_auth_header(stu_token),
        json={"meal_id": meal["id"], "guest_name": "Rohan"},
    )
    assert resp0.status_code == 400
    assert "Insufficient Credits" in resp0.json()["detail"]

    # Partial balance (4500 < 6000) still rejected.
    client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "skipped"},
    )
    resp1 = client.post(
        "/api/guest-passes",
        headers=_auth_header(stu_token),
        json={"meal_id": meal["id"], "guest_name": "Rohan"},
    )
    assert resp1.status_code == 400
    assert "Insufficient Credits" in resp1.json()["detail"]

    with session_factory() as db:
        assert db.execute(select(GuestPass)).scalars().all() == []
    wallet = client.get("/api/wallet", headers=_auth_header(stu_token)).json()
    assert wallet["balance_paise"] == 4500


def test_06_counter_verification_rules(env: dict[str, object]) -> None:
    """Verify OPTED_OUT_BLOCK, VERIFIED, and DUPLICATE_SCAN outcomes."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    skipped_token, skipped_id = _register(client, "skip@platewise.test", role="student", name="Skip")
    valid_token, valid_id = _register(client, "eat@platewise.test", role="student", name="Eat")

    meal = _create_meal(client, mgr_token)
    meal_id = meal["id"]

    # Skip student opts out.
    assert (
        client.post(
            f"/api/meals/{meal_id}/preference",
            headers=_auth_header(skipped_token),
            json={"status": "skipped"},
        ).status_code
        == 200
    )

    skipped_qr = client.get("/api/meals/upcoming", headers=_auth_header(skipped_token)).json()[0][
        "qr_token"
    ]
    valid_qr = client.get("/api/meals/upcoming", headers=_auth_header(valid_token)).json()[0][
        "qr_token"
    ]

    # Opted-out student scan -> OPTED_OUT_BLOCK.
    blocked = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal_id, "qr_payload": skipped_qr},
    )
    assert blocked.status_code == 200
    assert blocked.json()["outcome"] == "OPTED_OUT_BLOCK"
    assert blocked.json()["allowed"] is False
    assert blocked.json()["user_id"] == skipped_id
    assert blocked.json()["opted_out_at"] is not None

    # Valid student first scan -> VERIFIED.
    first = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal_id, "qr_payload": valid_qr},
    )
    assert first.status_code == 200
    assert first.json()["outcome"] == "VERIFIED"
    assert first.json()["allowed"] is True
    assert first.json()["checkin_type"] == "student"
    assert first.json()["user_id"] == valid_id
    assert first.json()["checked_in_at"] is not None

    # Valid student second scan -> DUPLICATE_SCAN.
    second = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal_id, "qr_payload": valid_qr},
    )
    assert second.status_code == 200
    assert second.json()["outcome"] == "DUPLICATE_SCAN"
    assert second.json()["allowed"] is False
    assert second.json()["checked_in_at"] is not None


def test_07_forecaster_cold_start_safe_baseline(env: dict[str, object]) -> None:
    """Predicting with 0 historical rows returns 85% default baseline without ZeroDivisionError."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")

    # Even with zero students in DB.
    meal = _create_meal(
        client,
        mgr_token,
        meal_date="2026-12-20",
        meal_type="dinner",
        starts_at="2026-12-20T19:00:00Z",
        ends_at="2026-12-20T21:00:00Z",
        cutoff_at="2026-12-20T17:00:00Z",
    )
    resp_zero_students = client.get(
        "/api/manager/forecast?days=7", headers=_auth_header(mgr_token)
    )
    assert resp_zero_students.status_code == 200
    items = resp_zero_students.json()
    assert len(items) == 1
    assert items[0]["meal_id"] == meal["id"]
    assert items[0]["predicted_turnout_pct"] == 85.0
    assert items[0]["estimated_plates"] == 0
    assert items[0]["full_capacity"] == 0
    assert items[0]["history_count"] == 0
    assert items[0]["data_source"] == "default_baseline"

    # With 10 students and 0 historical rows -> 85% * 10 = 8 or 9 (Python round(8.5) == 8).
    for i in range(10):
        _register(client, f"s{i}@platewise.test", role="student", name=f"Student {i}")

    resp_cold = client.get("/api/manager/forecast?days=7", headers=_auth_header(mgr_token))
    assert resp_cold.status_code == 200
    item = resp_cold.json()[0]
    assert item["predicted_turnout_pct"] == 85.0
    assert item["full_capacity"] == 10
    assert item["estimated_plates"] == round(0.85 * 10)
    assert item["diff_vs_capacity"] == item["estimated_plates"] - 10
    assert item["data_source"] == "default_baseline"


# =====================================================================
# Additional Cutoff, Timezone, Ledger, Concurrency, Security & API Tests
# =====================================================================


def test_exact_cutoff_equality_and_microsecond_boundary(env: dict[str, object]) -> None:
    """UTC_NOW < cutoff_at is strict: -1us succeeds, == cutoff_at returns 403."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student")

    cutoff = datetime(2026, 12, 20, 10, 10, 0, tzinfo=timezone.utc)
    meal = _create_meal(client, mgr_token, cutoff_at=cutoff.isoformat())

    # Exact equality must be rejected.
    clock.set(cutoff)
    eq_resp = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "skipped"},
    )
    assert eq_resp.status_code == 403

    # 1 microsecond before cutoff must succeed.
    clock.set(cutoff - timedelta(microseconds=1))
    before_resp = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "skipped"},
    )
    assert before_resp.status_code == 200
    assert before_resp.json()["balance_paise"] == 4500

    # Even idempotent repeat or reversal after cutoff returns 403.
    clock.set(cutoff)
    repeat_after = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "skipped"},
    )
    reverse_after = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "eating"},
    )
    assert repeat_after.status_code == 403
    assert reverse_after.status_code == 403


def test_timezone_offset_normalization_ist_vs_utc(env: dict[str, object]) -> None:
    """IST (+05:30) meal cutoff is stored in UTC and compared accurately against UTC_NOW."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student")

    # Reject naive timestamps lacking timezone info.
    bad = client.post(
        "/api/manager/meals",
        headers=_auth_header(mgr_token),
        json={
            "meal_date": "2026-12-20",
            "meal_type": "lunch",
            "menu_items": "Pulao",
            "starts_at": "2026-12-20T18:00:00",
            "ends_at": "2026-12-20T20:00:00",
            "cutoff_at": "2026-12-20T16:00:00",
            "credit_value_paise": 4500,
            "guest_price_paise": 6000,
        },
    )
    assert bad.status_code == 422

    # 18:00 IST == 12:30 UTC.
    meal = _create_meal(
        client,
        mgr_token,
        starts_at="2026-12-20T19:00:00+05:30",
        ends_at="2026-12-20T21:00:00+05:30",
        cutoff_at="2026-12-20T18:00:00+05:30",
    )

    clock.set(datetime(2026, 12, 20, 12, 30, 0, tzinfo=timezone.utc))
    assert (
        client.post(
            f"/api/meals/{meal['id']}/preference",
            headers=_auth_header(stu_token),
            json={"status": "skipped"},
        ).status_code
        == 403
    )

    clock.set(datetime(2026, 12, 20, 12, 29, 59, tzinfo=timezone.utc))
    assert (
        client.post(
            f"/api/meals/{meal['id']}/preference",
            headers=_auth_header(stu_token),
            json={"status": "skipped"},
        ).status_code
        == 200
    )


def test_reversal_blocked_when_credit_already_spent(env: dict[str, object]) -> None:
    """Reversing skipped -> eating fails with 400 if doing so would drop balance below 0."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student")

    m1 = _create_meal(client, mgr_token, meal_type="lunch", credit_value_paise=4500, guest_price_paise=6000)
    m2 = _create_meal(
        client,
        mgr_token,
        meal_type="dinner",
        starts_at="2026-12-20T19:00:00Z",
        ends_at="2026-12-20T21:00:00Z",
        cutoff_at="2026-12-20T17:00:00Z",
        credit_value_paise=4500,
        guest_price_paise=6000,
    )

    # Skip both meals -> 9000 paise.
    client.post(f"/api/meals/{m1['id']}/preference", headers=_auth_header(stu_token), json={"status": "skipped"})
    client.post(f"/api/meals/{m2['id']}/preference", headers=_auth_header(stu_token), json={"status": "skipped"})

    # Spend 6000 on guest pass -> 3000 left.
    gp = client.post(
        "/api/guest-passes",
        headers=_auth_header(stu_token),
        json={"meal_id": m1["id"], "guest_name": "Kiran"},
    )
    assert gp.status_code == 201
    assert gp.json()["balance_paise"] == 3000

    # Reversing m1 (-4500) would push wallet to -1500 -> must reject!
    rev = client.post(
        f"/api/meals/{m1['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "eating"},
    )
    assert rev.status_code == 400
    assert "Insufficient Credits" in rev.json()["detail"]

    wallet = client.get("/api/wallet", headers=_auth_header(stu_token)).json()
    assert wallet["balance_paise"] == 3000
    assert wallet["skipped_meals_this_month"] == 2


def test_multi_toggle_and_meal_credit_value_change_immunity(env: dict[str, object]) -> None:
    """Reversal always reverses exact granted credit even if meal.credit_value_paise changes."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    session_factory: sessionmaker[Session] = env["SessionLocal"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student")
    meal = _create_meal(client, mgr_token, credit_value_paise=3333)

    # skip -> eat -> skip
    client.post(f"/api/meals/{meal['id']}/preference", headers=_auth_header(stu_token), json={"status": "skipped"})
    client.post(f"/api/meals/{meal['id']}/preference", headers=_auth_header(stu_token), json={"status": "eating"})
    client.post(f"/api/meals/{meal['id']}/preference", headers=_auth_header(stu_token), json={"status": "skipped"})

    # Mutate meal.credit_value_paise directly in DB.
    with session_factory() as db:
        db_meal = db.get(Meal, meal["id"])
        assert db_meal is not None
        db_meal.credit_value_paise = 9999
        db.commit()

    # Reversing must deduct 3333 (actual net granted), NOT 9999.
    rev = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "eating"},
    )
    assert rev.status_code == 200
    assert rev.json()["delta_paise"] == -3333
    assert rev.json()["balance_paise"] == 0
    assert format_paise_rupees(3333) == "33.33"


def test_credit_ledger_rows_are_immutable(env: dict[str, object]) -> None:
    """ORM updates and deletes on CreditLedger raise ImmutableLedgerError."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    session_factory: sessionmaker[Session] = env["SessionLocal"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student")
    meal = _create_meal(client, mgr_token)
    client.post(f"/api/meals/{meal['id']}/preference", headers=_auth_header(stu_token), json={"status": "skipped"})

    with session_factory() as db:
        row = db.execute(select(CreditLedger)).scalar_one()
        row.delta_paise = 999999
        with pytest.raises(ImmutableLedgerError):
            db.flush()
        db.rollback()

    with session_factory() as db:
        row = db.execute(select(CreditLedger)).scalar_one()
        db.delete(row)
        with pytest.raises(ImmutableLedgerError):
            db.flush()
        db.rollback()


def test_concurrent_double_skip_double_spend_and_double_scan(env: dict[str, object]) -> None:
    """Concurrent threads cannot double-credit, overdraw wallet, or double-scan a QR."""
    session_factory: sessionmaker[Session] = env["SessionLocal"]  # type: ignore[assignment]
    now = datetime(2026, 12, 20, 10, 0, 0, tzinfo=timezone.utc)

    with session_factory() as db:
        user = User(
            name="Race Student",
            email="race@platewise.test",
            password_hash=hash_password("RacePass123"),
            role="student",
        )
        m1 = Meal(
            meal_date=date(2026, 12, 20),
            meal_type="lunch",
            menu_items="Thali",
            starts_at=now + timedelta(hours=2),
            ends_at=now + timedelta(hours=4),
            cutoff_at=now + timedelta(hours=1),
            credit_value_paise=6000,
            guest_price_paise=6000,
        )
        m2 = Meal(
            meal_date=date(2026, 12, 20),
            meal_type="dinner",
            menu_items="Paneer",
            starts_at=now + timedelta(hours=6),
            ends_at=now + timedelta(hours=8),
            cutoff_at=now + timedelta(hours=5),
            credit_value_paise=6000,
            guest_price_paise=6000,
        )
        db.add_all([user, m1, m2])
        db.commit()
        user_id, m1_id, m2_id = user.id, m1.id, m2.id

    # 1. Six concurrent skip calls on m1 -> exactly one credit (+6000).
    def skip_task(_i: int) -> bool:
        with session_factory() as db:
            return set_meal_preference(db, user_id, m1_id, "skipped", now_utc=now).changed

    with ThreadPoolExecutor(max_workers=6) as pool:
        changes = list(pool.map(skip_task, range(6)))
    assert changes.count(True) == 1
    assert changes.count(False) == 5

    with session_factory() as db:
        assert get_user_balance_paise(db, user_id) == 6000
        assert len(db.execute(select(CreditLedger)).scalars().all()) == 1

    # 2. Five concurrent guest pass purchases (6000 each with 6000 balance) -> exactly one wins.
    def buy_pass(i: int) -> str:
        with session_factory() as db:
            try:
                create_guest_pass(db, user_id, m2_id, f"Guest {i}", now_utc=now)
                return "ok"
            except InsufficientCreditsError:
                return "insufficient"

    with ThreadPoolExecutor(max_workers=5) as pool:
        outcomes = list(pool.map(buy_pass, range(5)))
    assert outcomes.count("ok") == 1
    assert outcomes.count("insufficient") == 4

    with session_factory() as db:
        assert get_user_balance_paise(db, user_id) == 0
        assert len(db.execute(select(GuestPass)).scalars().all()) == 1

    # 3. Five concurrent QR scans for m2 (where student is eating) -> 1 VERIFIED, 4 DUPLICATE_SCAN.
    qr = create_meal_qr_token(user_id, m2_id)

    def scan_task(_i: int) -> str:
        with session_factory() as db:
            return verify_checkin_qr(db, m2_id, qr, now_utc=now).outcome

    with ThreadPoolExecutor(max_workers=5) as pool:
        scan_outcomes = list(pool.map(scan_task, range(5)))
    assert scan_outcomes.count("VERIFIED") == 1
    assert scan_outcomes.count("DUPLICATE_SCAN") == 4
    with session_factory() as db:
        assert len(db.execute(select(MealCheckin)).scalars().all()) == 1


def test_guest_pass_lifecycle_cancel_refund_and_scan(env: dict[str, object]) -> None:
    """Test guest pass purchase, prep summary count, cancel/refund, cutoff, ownership, and scan."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "host@platewise.test", role="student", name="Host")
    other_token, _ = _register(client, "other@platewise.test", role="student", name="Other")

    cutoff = datetime(2026, 12, 20, 10, 30, 0, tzinfo=timezone.utc)
    meal1 = _create_meal(client, mgr_token, meal_type="lunch", cutoff_at=cutoff.isoformat(), credit_value_paise=6000, guest_price_paise=6000)
    meal2 = _create_meal(
        client,
        mgr_token,
        meal_type="dinner",
        starts_at="2026-12-20T19:00:00Z",
        ends_at="2026-12-20T21:00:00Z",
        cutoff_at=cutoff.isoformat(),
        credit_value_paise=6000,
        guest_price_paise=6000,
    )

    # Earn 12000 paise by skipping both meals.
    client.post(f"/api/meals/{meal1['id']}/preference", headers=_auth_header(stu_token), json={"status": "skipped"})
    client.post(f"/api/meals/{meal2['id']}/preference", headers=_auth_header(stu_token), json={"status": "skipped"})

    gp1 = client.post(
        "/api/guest-passes",
        headers=_auth_header(stu_token),
        json={"meal_id": meal1["id"], "guest_name": "Rohan"},
    ).json()
    gp2 = client.post(
        "/api/guest-passes",
        headers=_auth_header(stu_token),
        json={"meal_id": meal2["id"], "guest_name": "Meera"},
    ).json()

    # Prep summary for meal1: 2 students total, 1 skipped, 1 eating, 1 active guest pass -> 2 plates.
    prep = client.get(
        f"/api/manager/prep-summary?meal_id={meal1['id']}",
        headers=_auth_header(mgr_token),
    ).json()
    assert prep["total_students"] == 2
    assert prep["skipped_count"] == 1
    assert prep["eating_count"] == 1
    assert prep["guest_passes_count"] == 1
    assert prep["plates_to_cook"] == 2

    # Another student cannot cancel host's pass.
    assert (
        client.post(
            f"/api/guest-passes/{gp1['id']}/cancel",
            headers=_auth_header(other_token),
        ).status_code
        == 403
    )

    # Host cancels gp1 before cutoff -> refunded 6000; double cancel rejected.
    cancelled = client.post(
        f"/api/guest-passes/{gp1['id']}/cancel",
        headers=_auth_header(stu_token),
    )
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"
    assert cancelled.json()["refunded_paise"] == 6000
    assert cancelled.json()["balance_paise"] == 6000

    assert (
        client.post(
            f"/api/guest-passes/{gp1['id']}/cancel",
            headers=_auth_header(stu_token),
        ).status_code
        == 400
    )

    # Scanning cancelled guest pass returns 400 INVALID_QR.
    assert (
        client.post(
            "/api/manager/checkin/verify",
            headers=_auth_header(mgr_token),
            json={"meal_id": meal1["id"], "qr_payload": gp1["pass_code"]},
        ).status_code
        == 400
    )

    # After cutoff, cancelling gp2 or buying a new guest pass returns 403.
    clock.set(cutoff)
    assert (
        client.post(
            f"/api/guest-passes/{gp2['id']}/cancel",
            headers=_auth_header(stu_token),
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/guest-passes",
            headers=_auth_header(stu_token),
            json={"meal_id": meal2["id"], "guest_name": "Late Guest"},
        ).status_code
        == 403
    )

    # Scanning active gp2 for wrong meal fails; right meal verifies once then DUPLICATE_SCAN.
    assert (
        client.post(
            "/api/manager/checkin/verify",
            headers=_auth_header(mgr_token),
            json={"meal_id": meal1["id"], "qr_payload": gp2["pass_code"]},
        ).status_code
        == 400
    )
    scan1 = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal2["id"], "qr_payload": gp2["pass_code"]},
    ).json()
    assert scan1["outcome"] == "VERIFIED"
    assert scan1["checkin_type"] == "guest"

    scan2 = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal2["id"], "qr_payload": gp2["pass_code"]},
    ).json()
    assert scan2["outcome"] == "DUPLICATE_SCAN"


def test_qr_security_and_emergency_walkin(env: dict[str, object]) -> None:
    """Reject auth-JWT-as-QR, tampered/wrong-meal QR, and verify emergency walk-in penalty."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, stu_id = _register(client, "stu@platewise.test", role="student")
    m1 = _create_meal(client, mgr_token, meal_type="lunch", credit_value_paise=4500, guest_price_paise=4500)
    m2 = _create_meal(
        client,
        mgr_token,
        meal_type="dinner",
        starts_at="2026-12-20T19:00:00Z",
        ends_at="2026-12-20T21:00:00Z",
        cutoff_at="2026-12-20T17:00:00Z",
        credit_value_paise=4500,
        guest_price_paise=4500,
    )

    # Auth access JWT must not pass as meal QR.
    assert (
        client.post(
            "/api/manager/checkin/verify",
            headers=_auth_header(mgr_token),
            json={"meal_id": m1["id"], "qr_payload": stu_token},
        ).status_code
        == 400
    )
    # Tampered token must fail.
    assert (
        client.post(
            "/api/manager/checkin/verify",
            headers=_auth_header(mgr_token),
            json={"meal_id": m1["id"], "qr_payload": "not.a.valid.jwt"},
        ).status_code
        == 400
    )
    # Wrong meal QR must fail.
    upcoming = client.get("/api/meals/upcoming", headers=_auth_header(stu_token)).json()
    m2_qr = next(m["qr_token"] for m in upcoming if m["id"] == m2["id"])
    assert (
        client.post(
            "/api/manager/checkin/verify",
            headers=_auth_header(mgr_token),
            json={"meal_id": m1["id"], "qr_payload": m2_qr},
        ).status_code
        == 400
    )

    # Student skips m1 (+4500) then manager allows emergency walk-in (-4500 -> balance 0).
    client.post(f"/api/meals/{m1['id']}/preference", headers=_auth_header(stu_token), json={"status": "skipped"})
    walkin = client.post(
        "/api/manager/checkin/emergency-walkin",
        headers=_auth_header(mgr_token),
        json={"meal_id": m1["id"], "user_id": stu_id},
    )
    assert walkin.status_code == 200
    assert walkin.json()["penalty_paise"] == 4500
    assert walkin.json()["balance_paise"] == 0

    # Duplicate emergency walk-in returns 409.
    assert (
        client.post(
            "/api/manager/checkin/emergency-walkin",
            headers=_auth_header(mgr_token),
            json={"meal_id": m1["id"], "user_id": stu_id},
        ).status_code
        == 409
    )

    # If student skips m2, spends credit on guest pass, emergency walk-in rejects with 400 (no negative balance).
    client.post(f"/api/meals/{m2['id']}/preference", headers=_auth_header(stu_token), json={"status": "skipped"})
    client.post("/api/guest-passes", headers=_auth_header(stu_token), json={"meal_id": m2["id"], "guest_name": "Friend"})
    assert (
        client.post(
            "/api/manager/checkin/emergency-walkin",
            headers=_auth_header(mgr_token),
            json={"meal_id": m2["id"], "user_id": stu_id},
        ).status_code
        == 400
    )


def test_wma_forecaster_math_and_day_tags(env: dict[str, object]) -> None:
    """Verify exact 4-week WMA weights, partial WMA renormalization, holiday/exam factors."""
    # Unit math checks.
    rate_cold, src_cold = predict_turnout_rate([], "normal")
    assert src_cold == "default_baseline"
    assert rate_cold == pytest.approx(0.85)

    rate_4w, src_4w = predict_turnout_rate([0.9, 0.8, 0.7, 0.6], "normal")
    assert src_4w == "wma_4week"
    assert rate_4w == pytest.approx(0.40 * 0.9 + 0.30 * 0.8 + 0.20 * 0.7 + 0.10 * 0.6)

    rate_2w, src_2w = predict_turnout_rate([0.9, 0.5], "normal")
    assert src_2w == "partial_wma"
    assert rate_2w == pytest.approx((0.40 * 0.9 + 0.30 * 0.5) / 0.70)

    rate_holiday, _ = predict_turnout_rate([0.8], "holiday")
    assert rate_holiday == pytest.approx(0.8 * 0.60)
    rate_exam, _ = predict_turnout_rate([0.8], "exam_week")
    assert rate_exam == pytest.approx(0.8 * 0.95)

    # Integration test via API with 4 historical Sundays (2026-12-20 is a Sunday).
    client: TestClient = env["client"]  # type: ignore[assignment]
    session_factory: sessionmaker[Session] = env["SessionLocal"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    student_ids = [_register(client, f"wma{i}@platewise.test", role="student")[1] for i in range(10)]

    target_date = date(2026, 12, 20)
    counts = [9, 8, 7, 6]  # W-1, W-2, W-3, W-4
    with session_factory() as db:
        for weeks_ago, checkins_count in enumerate(counts, start=1):
            past_date = target_date - timedelta(days=7 * weeks_ago)
            start_dt = datetime(past_date.year, past_date.month, past_date.day, 12, 30, tzinfo=timezone.utc)
            past_meal = Meal(
                meal_date=past_date,
                meal_type="lunch",
                menu_items="Sunday Biryani",
                starts_at=start_dt,
                ends_at=start_dt + timedelta(hours=2),
                cutoff_at=start_dt - timedelta(hours=2),
                credit_value_paise=4500,
                guest_price_paise=6000,
            )
            db.add(past_meal)
            db.flush()
            for uid in student_ids[:checkins_count]:
                db.add(
                    MealCheckin(
                        meal_id=past_meal.id,
                        user_id=uid,
                        checkin_type="student",
                        checked_in_at=start_dt,
                    )
                )
        db.commit()

    _create_meal(client, mgr_token, meal_date="2026-12-20", meal_type="lunch", day_tag="normal")
    forecast = client.get("/api/manager/forecast?days=7", headers=_auth_header(mgr_token)).json()
    assert len(forecast) == 1
    assert forecast[0]["data_source"] == "wma_4week"
    assert forecast[0]["history_count"] == 4
    expected_pct = round((0.40 * 0.9 + 0.30 * 0.8 + 0.20 * 0.7 + 0.10 * 0.6) * 100.0, 2)
    assert forecast[0]["predicted_turnout_pct"] == expected_pct
    assert forecast[0]["estimated_plates"] == 8


def test_auth_rbac_and_waste_analytics(env: dict[str, object]) -> None:
    """Verify demo login, duplicate email, RBAC guards, waste logging, and analytics."""
    client: TestClient = env["client"]  # type: ignore[assignment]

    demo_stu = client.post("/api/auth/demo", json={"role": "student"})
    demo_mgr = client.post("/api/auth/demo", json={"role": "manager"})
    assert demo_stu.status_code == 200 and demo_stu.json()["user"]["is_demo"] is True
    assert demo_mgr.status_code == 200 and demo_mgr.json()["user"]["is_demo"] is True
    # Demo login is idempotent (same user id on repeat).
    assert client.post("/api/auth/demo", json={"role": "student"}).json()["user"]["id"] == demo_stu.json()["user"]["id"]

    stu_token = demo_stu.json()["access_token"]
    mgr_token = demo_mgr.json()["access_token"]

    # Duplicate email registration returns 409; wrong password returns 401.
    _register(client, "dup@platewise.test", role="student", password="ValidPassword1")
    dup = client.post(
        "/api/auth/register",
        json={"name": "Dup", "email": "DUP@platewise.test", "password": "ValidPassword1"},
    )
    assert dup.status_code == 409
    assert client.post("/api/auth/login", json={"email": "dup@platewise.test", "password": "wrong"}).status_code == 401

    # RBAC: student blocked from manager endpoints; manager blocked from student wallet/preference.
    assert client.get("/api/manager/analytics", headers=_auth_header(stu_token)).status_code == 403
    assert client.get("/api/wallet", headers=_auth_header(mgr_token)).status_code == 403

    meal = _create_meal(client, mgr_token, menu_items="Karela Sabzi", credit_value_paise=4500)
    client.post(f"/api/meals/{meal['id']}/preference", headers=_auth_header(stu_token), json={"status": "skipped"})

    # Invalid waste log (leftover > cooked) -> 422.
    bad_waste = client.post(
        "/api/manager/waste",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal["id"], "cooked_kg": "10.00", "leftover_kg": "12.00"},
    )
    assert bad_waste.status_code == 422

    # Zero cooked_kg handled cleanly without division by zero.
    zero_waste = client.post(
        "/api/manager/waste",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal["id"], "cooked_kg": "0.00", "leftover_kg": "0.00", "notes": "Cancelled"},
    )
    assert zero_waste.status_code == 201
    # Duplicate waste log -> 409.
    assert (
        client.post(
            "/api/manager/waste",
            headers=_auth_header(mgr_token),
            json={"meal_id": meal["id"], "cooked_kg": "5.00", "leftover_kg": "1.00"},
        ).status_code
        == 409
    )

    analytics = client.get("/api/manager/analytics", headers=_auth_header(mgr_token)).json()
    assert analytics["waste_trend"][0]["waste_pct"] == 0.0
    assert analytics["total_rebates_paise"] == 4500
    assert analytics["total_rebates_rupees"] == "45.00"
    assert analytics["total_skipped_meals"] == 1
    assert analytics["estimated_food_saved_kg"] == 0.35
    assert analytics["top_skipped_meals"][0]["menu_items"] == "Karela Sabzi"


def test_preference_change_blocked_after_checkin(env: dict[str, object]) -> None:
    """Prevent opting out for credit or double-debiting reversal after already checking in."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, stu_id = _register(client, "eater@platewise.test", role="student", name="Eater")
    skip_token, skip_id = _register(client, "walker@platewise.test", role="student", name="Walker")

    # Meal with cutoff still in the future while serving check-in happens.
    meal = _create_meal(
        client,
        mgr_token,
        starts_at="2026-12-20T09:30:00Z",
        ends_at="2026-12-20T12:00:00Z",
        cutoff_at="2026-12-20T10:30:00Z",
        credit_value_paise=4500,
    )
    eater_qr = client.get("/api/meals/upcoming", headers=_auth_header(stu_token)).json()[0]["qr_token"]
    verify = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal["id"], "qr_payload": eater_qr},
    )
    assert verify.status_code == 200 and verify.json()["outcome"] == "VERIFIED"

    # Trying to opt out after eating must fail with 400 and grant no credit.
    late_skip = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "skipped"},
    )
    assert late_skip.status_code == 400
    assert client.get("/api/wallet", headers=_auth_header(stu_token)).json()["balance_paise"] == 0
    assert stu_id != skip_id

    # Emergency walk-in student cannot reverse to 'eating' and get double-debited.
    client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(skip_token),
        json={"status": "skipped"},
    )
    walkin = client.post(
        "/api/manager/checkin/emergency-walkin",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal["id"], "user_id": skip_id},
    )
    assert walkin.status_code == 200 and walkin.json()["balance_paise"] == 0
    rev_after_walkin = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(skip_token),
        json={"status": "eating"},
    )
    assert rev_after_walkin.status_code == 400
    assert client.get("/api/wallet", headers=_auth_header(skip_token)).json()["balance_paise"] == 0
    # Analytics net rebates reflect the walk-in penalty (0, not 4500).
    analytics = client.get("/api/manager/analytics", headers=_auth_header(mgr_token)).json()
    assert analytics["total_rebates_paise"] == 0


def test_ui_support_endpoints_and_seed_idempotency(env: dict[str, object]) -> None:
    """Verify guest pass listing, manager meal list/patch, subject_name, and seed script."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    session_factory: sessionmaker[Session] = env["SessionLocal"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]

    from seed import seed_database

    with session_factory() as db:
        seed_database(db, base_now=clock.now())
        first_meals = len(db.execute(select(Meal)).scalars().all())
        first_ledger = len(db.execute(select(CreditLedger)).scalars().all())
        # Running seed a second time must be idempotent.
        seed_database(db, base_now=clock.now())
        assert len(db.execute(select(Meal)).scalars().all()) == first_meals
        assert len(db.execute(select(CreditLedger)).scalars().all()) == first_ledger

    demo_stu = client.post("/api/auth/demo", json={"role": "student"}).json()
    demo_mgr = client.post("/api/auth/demo", json={"role": "manager"}).json()
    stu_headers = _auth_header(demo_stu["access_token"])
    mgr_headers = _auth_header(demo_mgr["access_token"])

    passes = client.get("/api/guest-passes", headers=stu_headers)
    assert passes.status_code == 200
    assert len(passes.json()) == 1
    assert passes.json()[0]["guest_name"] == "Rohan Verma"

    meals = client.get("/api/manager/meals", headers=mgr_headers)
    assert meals.status_code == 200
    assert len(meals.json()) == 84

    target_id = meals.json()[0]["id"]
    patched = client.patch(
        f"/api/manager/meals/{target_id}",
        headers=mgr_headers,
        json={"day_tag": "holiday", "menu_items": "Special Festive Thali"},
    )
    assert patched.status_code == 200
    assert patched.json()["day_tag"] == "holiday"
    assert patched.json()["menu_items"] == "Special Festive Thali"

    # Check subject_name is returned on guest pass verification.
    gp = passes.json()[0]
    verify = client.post(
        "/api/manager/checkin/verify",
        headers=mgr_headers,
        json={"meal_id": gp["meal_id"], "qr_payload": gp["pass_code"]},
    )
    assert verify.status_code == 200
    assert verify.json()["outcome"] == "VERIFIED"
    assert verify.json()["subject_name"] == "Rohan Verma"
