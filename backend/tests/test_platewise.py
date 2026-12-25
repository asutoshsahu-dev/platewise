"""Comprehensive pytest suite covering PlateWise Blueprint Section 7 & edge cases."""

from __future__ import annotations

from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.auth import create_access_token, create_meal_qr_token, hash_password
from app.database import Base, create_db_engine, get_db, get_utc_now
from app.main import create_app
from app.models import (
    CanteenSharedPass,
    CanteenTransaction,
    Complaint,
    ComplaintEscalationLog,
    CreditLedger,
    GuestPass,
    ImmutableLedgerError,
    Meal,
    MealCheckin,
    MealConfirmationNudge,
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
    hostel_block: str | None = None,
    room_no: str | None = None,
    phone: str | None = None,
    student_id: str | None = None,
    canteen_balance_paise: int = 0,
) -> tuple[str, int]:
    """Create a test user directly in the isolated test DB (public self-signup is disabled)."""
    db_gen = client.app.dependency_overrides[get_db]()  # type: ignore[union-attr]
    db: Session = next(db_gen)
    try:
        user = User(
            student_id=student_id,
            name=name,
            email=email.strip().lower(),
            password_hash=hash_password(password),
            role=role,
            hostel_block=hostel_block,
            room_no=room_no,
            phone=phone,
            canteen_balance_paise=canteen_balance_paise,
            created_at=client.app.dependency_overrides[get_utc_now](),  # type: ignore[union-attr]
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        return create_access_token(user), user.id
    finally:
        db.close()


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
    """Verify demo login removed, duplicate email, RBAC guards, waste logging, and analytics."""
    client: TestClient = env["client"]  # type: ignore[assignment]

    # Demo login endpoint must be completely removed.
    assert client.post("/api/auth/demo", json={"role": "student"}).status_code == 404
    assert client.post("/api/auth/demo", json={"role": "manager"}).status_code == 404

    stu_token, _ = _register(
        client, "stu@platewise.test", role="student", password="ValidPassword1", student_id="HS-RBAC-1"
    )
    mgr_token, _ = _register(
        client, "mgr@platewise.test", role="manager", password="ValidPassword1", student_id="MGR-RBAC-1"
    )
    stu_login = client.post(
        "/api/auth/login",
        json={"email": "stu@platewise.test", "password": "ValidPassword1", "expected_role": "student"},
    )
    assert stu_login.status_code == 200
    assert "is_demo" not in stu_login.json()["user"]

    # Public self-signup is disabled (403); manager duplicate email provisioning returns 409.
    assert (
        client.post(
            "/api/auth/register",
            json={"name": "Blocked", "email": "blocked@platewise.test", "password": "ValidPassword1"},
        ).status_code
        == 403
    )
    _register(client, "dup@platewise.test", role="student", password="ValidPassword1", student_id="HS-DUP-1")
    dup = client.post(
        "/api/manager/users",
        headers=_auth_header(mgr_token),
        json={
            "student_id": "HS-DUP-2",
            "name": "Dup",
            "email": "DUP@platewise.test",
            "password": "ValidPassword1",
            "role": "student",
        },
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

    stu_login = client.post(
        "/api/auth/login",
        json={"email": "student@hostel.edu", "password": "Student@123", "expected_role": "student"},
    ).json()
    mgr_login = client.post(
        "/api/auth/login",
        json={"email": "manager@hostel.edu", "password": "Manager@123", "expected_role": "manager"},
    ).json()
    stu_headers = _auth_header(stu_login["access_token"])
    mgr_headers = _auth_header(mgr_login["access_token"])

    passes = client.get("/api/guest-passes", headers=stu_headers)
    assert passes.status_code == 200
    assert len(passes.json()) == 1
    assert passes.json()[0]["guest_name"] == "Rohan Verma"

    # Default manager meal list returns 7-day window (28 meals); scope=all returns all 84.
    meals = client.get("/api/manager/meals", headers=mgr_headers)
    assert meals.status_code == 200
    assert len(meals.json()) == 28

    all_meals = client.get("/api/manager/meals?scope=all", headers=mgr_headers)
    assert all_meals.status_code == 200
    assert len(all_meals.json()) == 84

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


def test_register_confirm_password_validation(env: dict[str, object]) -> None:
    """Public /api/auth/register is disabled (403); only Managers/Admins can provision accounts."""
    client: TestClient = env["client"]  # type: ignore[assignment]

    blocked = client.post(
        "/api/auth/register",
        json={
            "name": "Self Signup User",
            "email": "selfsignup@platewise.test",
            "password": "Password123",
            "confirm_password": "Password123",
            "role": "student",
        },
    )
    assert blocked.status_code == 403


def test_daily_meal_polls_notifications_and_tie_handling(env: dict[str, object]) -> None:
    """Verify poll creation notifications, single-vote updates, cutoff, tie-break, and winner sync."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    s1_token, _ = _register(client, "s1@platewise.test", role="student", name="Student 1")
    s2_token, _ = _register(client, "s2@platewise.test", role="student", name="Student 2")

    # Dish Choice Polls open 1 day before (18:00–22:00 IST = 12:30–16:30 UTC).
    # Create tomorrow's (2026-12-21) dinner meal and open its poll window by setting clock to 19:00 IST.
    meal = _create_meal(
        client,
        mgr_token,
        meal_date="2026-12-21",
        meal_type="dinner",
        menu_items="Old Default Menu",
        starts_at="2026-12-21T14:30:00Z",
        ends_at="2026-12-21T16:30:00Z",
        cutoff_at="2026-12-21T11:00:00Z",
    )
    closes_at = datetime(2026, 12, 20, 16, 30, 0, tzinfo=timezone.utc)
    clock.set(datetime(2026, 12, 20, 13, 30, 0, tzinfo=timezone.utc))  # 19:00 IST

    created = client.post(
        "/api/manager/polls",
        headers=_auth_header(mgr_token),
        json={
            "meal_date": "2026-12-21",
            "meal_type": "dinner",
            "title": "Pick tomorrow's dinner",
            "options": ["Rajma Chawal", "Chole Bhature", "Paneer Pulao"],
        },
    )
    assert created.status_code == 201, created.text
    poll = created.json()
    assert poll["opens_at"] == "2026-12-20T12:30:00Z"
    assert poll["closes_at"] == "2026-12-20T16:30:00Z"
    assert poll["duration_hours"] == 4.0
    assert poll["window_state"] == "open"
    opts = poll["options"]
    assert len(opts) == 3

    # Duplicate poll for same date/meal_type rejected.
    dup = client.post(
        "/api/manager/polls",
        headers=_auth_header(mgr_token),
        json={
            "meal_date": "2026-12-21",
            "meal_type": "dinner",
            "title": "Duplicate dinner poll",
            "options": ["A", "B"],
        },
    )
    assert dup.status_code == 409

    # Both students receive poll_opened notification.
    n1 = client.get("/api/notifications", headers=_auth_header(s1_token)).json()
    n2 = client.get("/api/notifications", headers=_auth_header(s2_token)).json()
    assert n1["unread_count"] == 1 and n1["items"][0]["notif_type"] == "poll_opened"
    assert n2["unread_count"] == 1 and n2["items"][0]["notif_type"] == "poll_opened"

    # Cross-user notification mark-read blocked.
    assert (
        client.post(
            f"/api/notifications/{n1['items'][0]['id']}/read",
            headers=_auth_header(s2_token),
        ).status_code
        == 403
    )

    # Student 1 votes option 0, then changes to option 1 -> total stays 1 (no double vote).
    v1 = client.post(
        f"/api/polls/{poll['id']}/vote",
        headers=_auth_header(s1_token),
        json={"option_id": opts[0]["id"]},
    )
    assert v1.status_code == 200 and v1.json()["total_votes"] == 1
    v1_change = client.post(
        f"/api/polls/{poll['id']}/vote",
        headers=_auth_header(s1_token),
        json={"option_id": opts[1]["id"]},
    )
    assert v1_change.status_code == 200
    assert v1_change.json()["total_votes"] == 1
    assert v1_change.json()["my_option_id"] == opts[1]["id"]

    # Student 2 votes option 2 -> 1-1 tie.
    client.post(
        f"/api/polls/{poll['id']}/vote",
        headers=_auth_header(s2_token),
        json={"option_id": opts[2]["id"]},
    )

    # Closing a tie without explicit winner returns 409.
    assert (
        client.post(
            f"/api/manager/polls/{poll['id']}/close",
            headers=_auth_header(mgr_token),
            json={},
        ).status_code
        == 409
    )

    # Voting after closes_at returns 403.
    clock.set(closes_at)
    assert (
        client.post(
            f"/api/polls/{poll['id']}/vote",
            headers=_auth_header(s1_token),
            json={"option_id": opts[0]["id"]},
        ).status_code
        == 403
    )

    # Close with explicit tie-breaker (option 2: Paneer Pulao) -> updates meal menu + notifies students.
    closed = client.post(
        f"/api/manager/polls/{poll['id']}/close",
        headers=_auth_header(mgr_token),
        json={"winning_option_id": opts[2]["id"]},
    )
    assert closed.status_code == 200
    assert closed.json()["status"] == "closed"
    assert closed.json()["winning_label"] == "Paneer Pulao"

    meals = client.get("/api/manager/meals", headers=_auth_header(mgr_token)).json()
    updated_meal = next(m for m in meals if m["id"] == meal["id"])
    assert updated_meal["menu_items"] == "Paneer Pulao"

    n1_after = client.get("/api/notifications", headers=_auth_header(s1_token)).json()
    assert n1_after["items"][0]["notif_type"] == "poll_closed"
    assert "Paneer Pulao" in n1_after["items"][0]["message"]


def test_special_requests_accept_pay_prepare_and_refund_with_reason(
    env: dict[str, object],
) -> None:
    """Verify approval-before-payment, ledger guard, prepare path, and not-prepared refund reason."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student", name="Student")
    other_token, _ = _register(client, "other@platewise.test", role="student", name="Other")

    # Give student 9000 paise by skipping two future meals.
    m1 = _create_meal(client, mgr_token, meal_date="2026-12-21", meal_type="lunch", starts_at="2026-12-21T07:00:00Z", ends_at="2026-12-21T09:00:00Z", cutoff_at="2026-12-21T05:00:00Z", credit_value_paise=4500)
    m2 = _create_meal(client, mgr_token, meal_date="2026-12-21", meal_type="dinner", starts_at="2026-12-21T14:00:00Z", ends_at="2026-12-21T16:00:00Z", cutoff_at="2026-12-21T12:00:00Z", credit_value_paise=4500)
    client.post(f"/api/meals/{m1['id']}/preference", headers=_auth_header(stu_token), json={"status": "skipped"})
    client.post(f"/api/meals/{m2['id']}/preference", headers=_auth_header(stu_token), json={"status": "skipped"})

    # 1. Submit special request -> pending_approval, manager notified.
    req_resp = client.post(
        "/api/special-requests",
        headers=_auth_header(stu_token),
        json={"dish_name": "Paneer Roll", "meal_date": "2026-12-21", "meal_type": "snacks", "notes": "Less oil"},
    )
    assert req_resp.status_code == 201
    req_id = req_resp.json()["id"]
    assert req_resp.json()["status"] == "pending_approval"
    assert client.get("/api/notifications", headers=_auth_header(mgr_token)).json()["unread_count"] == 1

    # Cannot pay before manager accepts.
    assert client.post(f"/api/special-requests/{req_id}/pay", headers=_auth_header(stu_token)).status_code == 400

    # Reject requires reason (422).
    assert (
        client.post(
            f"/api/manager/special-requests/{req_id}/decision",
            headers=_auth_header(mgr_token),
            json={"decision": "reject", "reason": "  "},
        ).status_code
        == 422
    )

    # Manager accepts with price 8000 paise (₹80.00).
    accepted = client.post(
        f"/api/manager/special-requests/{req_id}/decision",
        headers=_auth_header(mgr_token),
        json={"decision": "accept", "price_paise": 8000, "manager_note": "Confirmed!"},
    )
    assert accepted.status_code == 200
    assert accepted.json()["status"] == "awaiting_payment"
    assert accepted.json()["price_rupees"] == "80.00"

    # Other student cannot pay or cancel.
    assert client.post(f"/api/special-requests/{req_id}/pay", headers=_auth_header(other_token)).status_code == 403
    assert client.post(f"/api/special-requests/{req_id}/cancel", headers=_auth_header(other_token)).status_code == 403

    # Insufficient credits guard (other_token can't even pay; create second request priced above balance).
    expensive = client.post(
        "/api/special-requests",
        headers=_auth_header(stu_token),
        json={"dish_name": "Royal Thali", "meal_date": "2026-12-22", "meal_type": "dinner"},
    ).json()
    client.post(
        f"/api/manager/special-requests/{expensive['id']}/decision",
        headers=_auth_header(mgr_token),
        json={"decision": "accept", "price_paise": 15000},
    )
    too_exp = client.post(f"/api/special-requests/{expensive['id']}/pay", headers=_auth_header(stu_token))
    assert too_exp.status_code == 400 and "Insufficient Credits" in too_exp.json()["detail"]

    # Student pays ₹80.00 for Paneer Roll -> balance drops 9000 -> 1000.
    paid = client.post(f"/api/special-requests/{req_id}/pay", headers=_auth_header(stu_token))
    assert paid.status_code == 200 and paid.json()["status"] == "paid"
    assert client.get("/api/wallet", headers=_auth_header(stu_token)).json()["balance_paise"] == 1000

    # Double-pay rejected.
    assert client.post(f"/api/special-requests/{req_id}/pay", headers=_auth_header(stu_token)).status_code == 400

    # Not prepared WITHOUT reason fails (422).
    assert (
        client.post(
            f"/api/manager/special-requests/{req_id}/fulfill",
            headers=_auth_header(mgr_token),
            json={"action": "not_prepared", "reason": ""},
        ).status_code
        == 422
    )

    # Mark not prepared WITH reason -> full refund (+8000 -> balance back to 9000) + student notified!
    refunded = client.post(
        f"/api/manager/special-requests/{req_id}/fulfill",
        headers=_auth_header(mgr_token),
        json={"action": "not_prepared", "reason": "Fresh paneer ran out before cooking"},
    )
    assert refunded.status_code == 200
    assert refunded.json()["status"] == "refunded"
    assert refunded.json()["not_prepared_reason"] == "Fresh paneer ran out before cooking"

    wallet = client.get("/api/wallet", headers=_auth_header(stu_token)).json()
    assert wallet["balance_paise"] == 9000
    assert wallet["transactions"][0]["tx_type"] == "special_request_refund"
    assert wallet["transactions"][0]["delta_paise"] == 8000

    # Double refund rejected.
    assert (
        client.post(
            f"/api/manager/special-requests/{req_id}/fulfill",
            headers=_auth_header(mgr_token),
            json={"action": "not_prepared", "reason": "Retry"},
        ).status_code
        == 400
    )

    stu_notifs = client.get("/api/notifications", headers=_auth_header(stu_token)).json()
    assert stu_notifs["items"][0]["notif_type"] == "special_request_refunded"
    assert "Fresh paneer ran out before cooking" in stu_notifs["items"][0]["message"]
    assert "₹80.00" in stu_notifs["items"][0]["message"]

    # Reject path works cleanly with reason.
    declined_req = client.post(
        "/api/special-requests",
        headers=_auth_header(stu_token),
        json={"dish_name": "Sushi Platter", "meal_date": "2026-12-23", "meal_type": "dinner"},
    ).json()
    rejected = client.post(
        f"/api/manager/special-requests/{declined_req['id']}/decision",
        headers=_auth_header(mgr_token),
        json={"decision": "reject", "reason": "Raw fish unavailable in hostel mess"},
    )
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "rejected"
    assert rejected.json()["rejection_reason"] == "Raw fish unavailable in hostel mess"


def test_complaints_chief_warden_and_odisha_fscw_escalation(env: dict[str, object]) -> None:
    """Verify Warden contact config, FS&CW Odisha portal link, SLA flag, and escalation guards."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student", name="Student")
    other_token, _ = _register(client, "other@platewise.test", role="student", name="Other")

    # Default contacts point to FS&CW Odisha portal.
    defaults = client.get("/api/complaints/contacts", headers=_auth_header(stu_token)).json()
    assert defaults["portal_url"] == "https://food.odisha.gov.in"
    assert "Odisha" in defaults["portal_name"]

    # Student cannot modify Chief Warden contacts.
    assert (
        client.patch(
            "/api/manager/complaints/contacts",
            headers=_auth_header(stu_token),
            json={"chief_warden_phone": "+91 90000 00000"},
        ).status_code
        == 403
    )

    # Validation rejects insecure http:// portal URL and invalid email/phone.
    assert (
        client.patch(
            "/api/manager/complaints/contacts",
            headers=_auth_header(mgr_token),
            json={"portal_url": "http://food.odisha.gov.in"},
        ).status_code
        == 422
    )
    assert (
        client.patch(
            "/api/manager/complaints/contacts",
            headers=_auth_header(mgr_token),
            json={"chief_warden_email": "not-an-email"},
        ).status_code
        == 422
    )

    # Manager saves Chief Warden contact details.
    updated_contacts = client.patch(
        "/api/manager/complaints/contacts",
        headers=_auth_header(mgr_token),
        json={
            "chief_warden_name": "Dr. Chief Warden",
            "chief_warden_phone": "+91 98765 00000",
            "chief_warden_email": "warden@example.edu",
            "escalation_hours": 24,
        },
    )
    assert updated_contacts.status_code == 200
    assert updated_contacts.json()["chief_warden_email"] == "warden@example.edu"

    # Student files complaint.
    created = client.post(
        "/api/complaints",
        headers=_auth_header(stu_token),
        json={
            "category": "hygiene",
            "severity": "high",
            "title": "Water cooler unclean",
            "description": "Dining hall cooler has not been cleaned since yesterday morning.",
        },
    )
    assert created.status_code == 201
    cid = created.json()["id"]
    assert created.json()["escalation_recommended"] is False
    assert client.get("/api/notifications", headers=_auth_header(mgr_token)).json()["unread_count"] == 1

    # Advance clock 25 hours -> escalation_recommended becomes True.
    clock.set(clock.now() + timedelta(hours=25))
    listed = client.get("/api/complaints", headers=_auth_header(stu_token)).json()
    assert listed[0]["hours_open"] == 25
    assert listed[0]["escalation_recommended"] is True

    # Other student cannot escalate or see this complaint.
    assert client.get("/api/complaints", headers=_auth_header(other_token)).json() == []
    assert (
        client.post(
            f"/api/complaints/{cid}/escalate",
            headers=_auth_header(other_token),
            json={"target": "warden"},
        ).status_code
        == 403
    )

    # Escalate to Chief Warden, then FS&CW Odisha; cannot downgrade back to Warden.
    esc_w = client.post(
        f"/api/complaints/{cid}/escalate",
        headers=_auth_header(stu_token),
        json={"target": "warden", "note": "Called office, still pending"},
    )
    assert esc_w.status_code == 200 and esc_w.json()["status"] == "escalated_warden"

    esc_f = client.post(
        f"/api/complaints/{cid}/escalate",
        headers=_auth_header(stu_token),
        json={"target": "fscw", "note": "Filing on Odisha FS&CW portal"},
    )
    assert esc_f.status_code == 200 and esc_f.json()["status"] == "escalated_fscw"

    assert (
        client.post(
            f"/api/complaints/{cid}/escalate",
            headers=_auth_header(stu_token),
            json={"target": "warden"},
        ).status_code
        == 400
    )

    # Manager CANNOT mark resolved (422) — only posts Action Taken; student confirms resolution.
    mgr_resolve_blocked = client.post(
        f"/api/manager/complaints/{cid}/respond",
        headers=_auth_header(mgr_token),
        json={"status": "resolved", "manager_response": "Trying to close directly."},
    )
    assert mgr_resolve_blocked.status_code == 422

    acted = client.post(
        f"/api/manager/complaints/{cid}/respond",
        headers=_auth_header(mgr_token),
        json={"status": "action_taken", "manager_response": "Cooler sanitized and filter replaced."},
    )
    # Escalation badge stays preserved until the student confirms resolution.
    assert acted.status_code == 200
    assert acted.json()["status"] == "escalated_fscw"
    assert acted.json()["manager_response"] == "Cooler sanitized and filter replaced."

    resolved = client.post(
        f"/api/complaints/{cid}/resolve",
        headers=_auth_header(stu_token),
        json={"action": "confirm_resolve"},
    )
    assert resolved.status_code == 200 and resolved.json()["status"] == "resolved"
    assert (
        client.post(
            f"/api/complaints/{cid}/escalate",
            headers=_auth_header(stu_token),
            json={"target": "fscw"},
        ).status_code
        == 400
    )
    mgr_notifs = client.get("/api/notifications", headers=_auth_header(mgr_token)).json()
    assert mgr_notifs["items"][0]["notif_type"] == "complaint_resolved"


def test_skip_reason_missed_meal_care_and_strict_charter(env: dict[str, object]) -> None:
    """Verify skip reasons, unwell alerts, shortage anti-abuse, compensation, and charter."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    sick_token, _ = _register(client, "sick@platewise.test", role="student", name="Sick Stu")
    eat_token, _ = _register(client, "eat@platewise.test", role="student", name="Eat Stu")

    charter = client.get("/api/welfare/charter")
    assert charter.status_code == 200
    assert len(charter.json()["rules"]) == 4
    assert "108" in charter.json()["emergency_ambulance_note"]
    assert "qualified doctor" in charter.json()["medical_disclaimer"].lower()

    m1 = _create_meal(client, mgr_token, meal_date="2026-12-21", meal_type="lunch", starts_at="2026-12-21T07:00:00Z", ends_at="2026-12-21T09:00:00Z", cutoff_at="2026-12-21T05:00:00Z", credit_value_paise=4500)
    m2 = _create_meal(client, mgr_token, meal_date="2026-12-21", meal_type="dinner", starts_at="2026-12-21T14:00:00Z", ends_at="2026-12-21T16:00:00Z", cutoff_at="2026-12-21T12:00:00Z", credit_value_paise=5000)

    # Skip with unwell_sick triggers manager wellbeing alert + persists reason.
    skip = client.post(
        f"/api/meals/{m1['id']}/preference",
        headers=_auth_header(sick_token),
        json={"status": "skipped", "skip_reason": "unwell_sick", "skip_note": "Mild fever"},
    )
    assert skip.status_code == 200
    assert skip.json()["skip_reason"] == "unwell_sick"
    assert skip.json()["skip_note"] == "Mild fever"
    assert skip.json()["balance_paise"] == 4500

    # Updating skip_reason idempotently does NOT double-credit.
    upd = client.post(
        f"/api/meals/{m1['id']}/preference",
        headers=_auth_header(sick_token),
        json={"status": "skipped", "skip_reason": "unwell_sick", "skip_note": "High fever now"},
    )
    assert upd.status_code == 200 and upd.json()["changed"] is False
    assert upd.json()["balance_paise"] == 4500
    assert upd.json()["skip_note"] == "High fever now"

    mgr_notifs = client.get("/api/notifications", headers=_auth_header(mgr_token)).json()
    assert mgr_notifs["items"][0]["notif_type"] == "student_unwell_skip"

    # Skipped student CANNOT claim food_shortage compensation for the meal they skipped.
    assert (
        client.post(
            "/api/care-requests",
            headers=_auth_header(sick_token),
            json={
                "meal_id": m1["id"],
                "request_kind": "food_shortage",
                "reason": "Trying to claim shortage on skipped meal.",
            },
        ).status_code
        == 400
    )

    # Sick student CAN still request sick_care_meal + infirmary referral.
    sick_req = client.post(
        "/api/care-requests",
        headers=_auth_header(sick_token),
        json={
            "meal_id": m1["id"],
            "request_kind": "sick_care_meal",
            "reason": "Down with fever; requesting plain khichdi and infirmary referral.",
            "needs_backup_food": True,
            "needs_medical_assistance": True,
        },
    )
    assert sick_req.status_code == 201 and sick_req.json()["needs_medical_assistance"] is True

    # Compliant 'eating' student who arrived and found food finished CAN claim food_shortage.
    shortage = client.post(
        "/api/care-requests",
        headers=_auth_header(eat_token),
        json={
            "meal_id": m2["id"],
            "request_kind": "food_shortage",
            "reason": "Stayed marked eating and arrived at 7:45 PM, but rice and dal ran out.",
        },
    )
    assert shortage.status_code == 201
    comp = client.post(
        f"/api/manager/care-requests/{shortage.json()['id']}/resolve",
        headers=_auth_header(mgr_token),
        json={"action": "compensate", "manager_response": "Confirmed shortage, credit issued."},
    )
    assert comp.status_code == 200
    assert comp.json()["status"] == "compensated"
    assert comp.json()["compensation_paise"] == 5000

    wallet = client.get("/api/wallet", headers=_auth_header(eat_token)).json()
    assert wallet["balance_paise"] == 5000
    assert wallet["transactions"][0]["tx_type"] == "missed_meal_compensation"

    # Second shortage compensation for same (student, meal) is blocked.
    dup_req = client.post(
        "/api/care-requests",
        headers=_auth_header(eat_token),
        json={
            "meal_id": m2["id"],
            "request_kind": "food_shortage",
            "reason": "Attempting duplicate compensation for the same dinner.",
        },
    ).json()
    assert (
        client.post(
            f"/api/manager/care-requests/{dup_req['id']}/resolve",
            headers=_auth_header(mgr_token),
            json={"action": "compensate", "manager_response": "Duplicate check"},
        ).status_code
        == 400
    )

    # Switching skipped -> eating clears skip_reason/skip_note.
    back = client.post(
        f"/api/meals/{m1['id']}/preference",
        headers=_auth_header(sick_token),
        json={"status": "eating"},
    )
    assert back.status_code == 200 and back.json()["skip_reason"] is None

    # Welfare summary aggregates correctly.
    summary = client.get("/api/manager/welfare/summary", headers=_auth_header(mgr_token)).json()
    assert summary["urgent_medical_requests"] == 1
    assert summary["total_compensated_paise"] == 5000


def test_medical_guide_and_emergency_doctor_contacts(env: dict[str, object]) -> None:
    """Verify 108/112/104 helplines, food-poisoning guide safety, and campus doctor updates."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student", name="Student")

    guide = client.get("/api/welfare/medical-guide")
    assert guide.status_code == 200
    body = guide.json()
    assert {line["number"] for line in body["helplines"]} == {"108", "112", "104"}
    assert len(body["red_flags"]) >= 4
    assert len(body["items"]) >= 5
    assert any("ORS" in item["basic_support"] for item in body["items"])
    assert "qualified doctor" in body["disclaimer"].lower()

    # Invalid doctor phone/email rejected.
    assert (
        client.patch(
            "/api/manager/complaints/contacts",
            headers=_auth_header(mgr_token),
            json={"campus_doctor_email": "bad-email"},
        ).status_code
        == 422
    )
    assert (
        client.patch(
            "/api/manager/complaints/contacts",
            headers=_auth_header(mgr_token),
            json={"campus_doctor_phone": "abc"},
        ).status_code
        == 422
    )

    # Manager configures campus emergency doctor & infirmary location.
    updated = client.patch(
        "/api/manager/complaints/contacts",
        headers=_auth_header(mgr_token),
        json={
            "campus_doctor_name": "Dr. Health Officer",
            "campus_doctor_phone": "+91 90000 11111",
            "campus_doctor_email": "doctor@example.edu",
            "infirmary_location": "Ground Floor, Hostel Block A",
        },
    )
    assert updated.status_code == 200
    fetched = client.get("/api/complaints/contacts", headers=_auth_header(stu_token)).json()
    assert fetched["campus_doctor_name"] == "Dr. Health Officer"
    assert fetched["campus_doctor_phone"] == "+91 90000 11111"
    assert fetched["campus_doctor_email"] == "doctor@example.edu"
    assert fetched["infirmary_location"] == "Ground Floor, Hostel Block A"


def test_wallet_topup_requests_demo_guard_and_manager_approval(env: dict[str, object]) -> None:
    """Verify all accounts require manager verification, demo top-up removed, no double-credit."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student", name="Real Stu")
    other_token, _ = _register(client, "other@platewise.test", role="student", name="Other Stu")

    # Instant demo sandbox top-up endpoint must be completely removed.
    assert (
        client.post(
            "/api/wallet/topups/demo-instant",
            headers=_auth_header(stu_token),
            json={"amount_paise": 20000},
        ).status_code
        == 404
    )

    # Real student submits top-up request (balance stays 0 until manager verifies).
    req = client.post(
        "/api/wallet/topups",
        headers=_auth_header(stu_token),
        json={"amount_paise": 25000, "payment_method": "upi", "reference_note": "UTR12345"},
    )
    assert req.status_code == 201
    tid = req.json()["id"]
    assert req.json()["status"] == "pending"
    assert client.get("/api/wallet", headers=_auth_header(stu_token)).json()["balance_paise"] == 0
    assert client.get("/api/notifications", headers=_auth_header(mgr_token)).json()["unread_count"] == 1

    # Other student cannot cancel.
    assert (
        client.post(f"/api/wallet/topups/{tid}/cancel", headers=_auth_header(other_token)).status_code
        == 403
    )

    # Reject requires reason (422).
    assert (
        client.post(
            f"/api/manager/wallet/topups/{tid}/review",
            headers=_auth_header(mgr_token),
            json={"decision": "reject", "reason": "  "},
        ).status_code
        == 422
    )

    # Manager approves -> credits exact +25000 paise and notifies student.
    approved = client.post(
        f"/api/manager/wallet/topups/{tid}/review",
        headers=_auth_header(mgr_token),
        json={"decision": "approve"},
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "approved"
    assert approved.json()["balance_paise"] == 25000

    wallet = client.get("/api/wallet", headers=_auth_header(stu_token)).json()
    assert wallet["balance_paise"] == 25000
    assert wallet["transactions"][0]["tx_type"] == "wallet_topup"
    assert wallet["transactions"][0]["delta_paise"] == 25000
    assert client.get("/api/notifications", headers=_auth_header(stu_token)).json()["items"][0]["notif_type"] == "wallet_topup_approved"

    # Double-approve and post-approval cancel must fail.
    assert (
        client.post(
            f"/api/manager/wallet/topups/{tid}/review",
            headers=_auth_header(mgr_token),
            json={"decision": "approve"},
        ).status_code
        == 400
    )
    assert (
        client.post(f"/api/wallet/topups/{tid}/cancel", headers=_auth_header(stu_token)).status_code
        == 400
    )

    # Reject path leaves wallet untouched and notifies student with reason.
    req2 = client.post(
        "/api/wallet/topups",
        headers=_auth_header(stu_token),
        json={"amount_paise": 5000, "payment_method": "cash"},
    ).json()
    rej = client.post(
        f"/api/manager/wallet/topups/{req2['id']}/review",
        headers=_auth_header(mgr_token),
        json={"decision": "reject", "reason": "Cash receipt not received"},
    )
    assert rej.status_code == 200 and rej.json()["status"] == "rejected"
    assert client.get("/api/wallet", headers=_auth_header(stu_token)).json()["balance_paise"] == 25000


def test_account_profile_diet_preference_and_date_windows(
    env: dict[str, object],
) -> None:
    """Verify profile edits, optional diet_preference, password change, and 4/7-day meal windows."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(
        client, "stu@platewise.test", role="student", name="Initial Name", password="OldPassword1"
    )

    # Default diet_preference is None (optional — no sensitive personal data required).
    assert client.get("/api/auth/me", headers=_auth_header(stu_token)).json()["diet_preference"] is None

    # Profile update keeps name, block, and room read-only for students; diet_preference persists.
    me = client.patch(
        "/api/auth/me",
        headers=_auth_header(stu_token),
        json={
            "name": "Updated Student",
            "hostel_block": "Block C",
            "room_no": "305",
            "diet_preference": "jain",
        },
    )
    assert me.status_code == 200
    assert me.json()["name"] == "Initial Name"
    assert me.json()["hostel_block"] is None
    assert me.json()["room_no"] is None
    assert me.json()["diet_preference"] == "jain"
    assert client.get("/api/auth/me", headers=_auth_header(stu_token)).json()["name"] == "Initial Name"

    # Password change guards: wrong current (401), mismatch (422).
    assert (
        client.post(
            "/api/auth/change-password",
            headers=_auth_header(stu_token),
            json={
                "current_password": "WrongPassword",
                "new_password": "NewPassword1",
                "confirm_new_password": "NewPassword1",
            },
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/auth/change-password",
            headers=_auth_header(stu_token),
            json={
                "current_password": "OldPassword1",
                "new_password": "NewPassword1",
                "confirm_new_password": "NewPassword2",
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/auth/change-password",
            headers=_auth_header(stu_token),
            json={
                "current_password": "OldPassword1",
                "new_password": "NewPassword1",
                "confirm_new_password": "NewPassword1",
            },
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "stu@platewise.test", "password": "OldPassword1"},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "stu@platewise.test", "password": "NewPassword1"},
        ).status_code
        == 200
    )

    # Create meals across Day -1, 0, +3, +4, +6, +7 relative to clock.now() (2026-12-20).
    base_day = clock.now().date()
    for offset, day_tag, diet_opts in (
        (-1, "normal", None),
        (0, "normal", "Veg · Jain"),
        (3, "holiday", "Veg · Non-Veg · Eggetarian"),
        (4, "exam_week", "Veg · Jain"),
        (6, "holiday", "Veg · Eggetarian"),
        (7, "normal", None),
    ):
        d = base_day + timedelta(days=offset)
        resp = client.post(
            "/api/manager/meals",
            headers=_auth_header(mgr_token),
            json={
                "meal_date": d.isoformat(),
                "meal_type": "lunch",
                "menu_items": f"Meal {offset}",
                "starts_at": f"{d.isoformat()}T12:30:00Z",
                "ends_at": f"{d.isoformat()}T14:30:00Z",
                "cutoff_at": f"{d.isoformat()}T10:30:00Z",
                "credit_value_paise": 4500,
                "guest_price_paise": 6000,
                "day_tag": day_tag,
                "dietary_options": diet_opts,
            },
        )
        assert resp.status_code == 201, resp.text

    # Student sees STRICTLY Today + Next 3 days (offsets 0 and 3).
    stu_meals = client.get("/api/meals/upcoming", headers=_auth_header(stu_token)).json()
    assert [m["meal_date"] for m in stu_meals] == [
        base_day.isoformat(),
        (base_day + timedelta(days=3)).isoformat(),
    ]
    assert stu_meals[0]["dietary_options"] == "Veg · Jain"
    assert stu_meals[1]["day_tag"] == "holiday"
    assert "occasion_tag" not in stu_meals[0]

    # Manager default schedule sees STRICTLY 7 days (Today + next 6 days: offsets 0, 3, 4, 6).
    mgr_7 = client.get("/api/manager/meals", headers=_auth_header(mgr_token)).json()
    assert [m["meal_date"] for m in mgr_7] == [
        base_day.isoformat(),
        (base_day + timedelta(days=3)).isoformat(),
        (base_day + timedelta(days=4)).isoformat(),
        (base_day + timedelta(days=6)).isoformat(),
    ]
    # scope=all includes Day -1 and Day +7 too.
    mgr_all = client.get("/api/manager/meals?scope=all", headers=_auth_header(mgr_token)).json()
    assert len(mgr_all) == 6


def test_ist_standard_meal_and_poll_windows(env: dict[str, object]) -> None:
    """Verify IST timings, 4-day always-open opt-out, 1-day-before 4hr polls, and eating-only votes."""
    from app.schedules import IST, get_meal_window_utc, get_poll_window_utc
    from seed import seed_database

    client: TestClient = env["client"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]
    session_factory: sessionmaker[Session] = env["SessionLocal"]  # type: ignore[assignment]

    # 1. Public reference schedule returns all 4 slots with unified 4-hour 1-day-before poll window.
    sched = client.get("/api/schedules/standard")
    assert sched.status_code == 200
    by_type = {row["meal_type"]: row for row in sched.json()}
    assert list(by_type.keys()) == ["breakfast", "lunch", "snacks", "dinner"]
    for mt in ("breakfast", "lunch", "snacks", "dinner"):
        assert by_type[mt]["poll_duration_hours"] == 4.0
        assert by_type[mt]["poll_open_day_offset"] == -1
        assert by_type[mt]["poll_open_time"] == "18:00"
        assert by_type[mt]["poll_close_time"] == "22:00"

    # 2. Check weekday (Mon 2026-12-21) vs weekend (Sun 2026-12-20) Breakfast & all cutoffs.
    sun_bf = get_meal_window_utc(date(2026, 12, 20), "breakfast")
    assert sun_bf.starts_at.astimezone(IST).strftime("%H:%M") == "08:00"
    assert sun_bf.ends_at.astimezone(IST).strftime("%H:%M") == "10:00"
    assert sun_bf.cutoff_at.astimezone(IST).strftime("%Y-%m-%d %H:%M") == "2026-12-19 22:00"

    mon_bf = get_meal_window_utc(date(2026, 12, 21), "breakfast")
    assert mon_bf.starts_at.astimezone(IST).strftime("%H:%M") == "07:30"
    assert mon_bf.ends_at.astimezone(IST).strftime("%H:%M") == "09:30"
    assert mon_bf.cutoff_at.astimezone(IST).strftime("%Y-%m-%d %H:%M") == "2026-12-20 22:00"

    lunch = get_meal_window_utc(date(2026, 12, 20), "lunch")
    assert lunch.starts_at.astimezone(IST).strftime("%H:%M") == "12:30"
    assert lunch.ends_at.astimezone(IST).strftime("%H:%M") == "14:30"
    assert lunch.cutoff_at.astimezone(IST).strftime("%Y-%m-%d %H:%M") == "2026-12-20 09:00"

    snacks = get_meal_window_utc(date(2026, 12, 20), "snacks")
    assert snacks.starts_at.astimezone(IST).strftime("%H:%M") == "17:00"
    assert snacks.ends_at.astimezone(IST).strftime("%H:%M") == "18:00"
    assert snacks.cutoff_at.astimezone(IST).strftime("%Y-%m-%d %H:%M") == "2026-12-20 14:30"

    dinner = get_meal_window_utc(date(2026, 12, 20), "dinner")
    assert dinner.starts_at.astimezone(IST).strftime("%H:%M") == "20:00"
    assert dinner.ends_at.astimezone(IST).strftime("%H:%M") == "22:00"
    assert dinner.cutoff_at.astimezone(IST).strftime("%Y-%m-%d %H:%M") == "2026-12-20 16:30"

    # All 4 Dish Choice Polls for 2026-12-21 open 2026-12-20 18:00–22:00 IST (4 hrs).
    for mt in ("breakfast", "lunch", "snacks", "dinner"):
        pw = get_poll_window_utc(date(2026, 12, 21), mt)
        assert pw.poll_date == date(2026, 12, 20)
        assert pw.opens_at.astimezone(IST).strftime("%Y-%m-%d %H:%M") == "2026-12-20 18:00"
        assert pw.closes_at.astimezone(IST).strftime("%Y-%m-%d %H:%M") == "2026-12-20 22:00"
        assert pw.duration_hours == 4.0

    # 3. Manager & Student API enforcement at 2026-12-20 15:30 IST (10:00Z).
    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    stu_token, _ = _register(client, "stu@platewise.test", role="student", name="Student")
    skip_token, _ = _register(client, "skip@platewise.test", role="student", name="Skipper")

    # Reject same-day (2026-12-20), 2-days-ahead (2026-12-22), and custom off-window closes_at.
    for bad_payload in (
        {"meal_date": "2026-12-20", "meal_type": "lunch", "title": "Same day", "options": ["A", "B"]},
        {"meal_date": "2026-12-22", "meal_type": "dinner", "title": "Too far", "options": ["A", "B"]},
        {
            "meal_date": "2026-12-21",
            "meal_type": "dinner",
            "title": "Off window",
            "closes_at": "2026-12-20T23:00:00+05:30",
            "options": ["A", "B"],
        },
    ):
        assert (
            client.post("/api/manager/polls", headers=_auth_header(mgr_token), json=bad_payload).status_code
            == 400
        )

    # Create tomorrow's Breakfast meal AND day-after-tomorrow Breakfast meal -> both open for opt-out NOW.
    tom_bf = get_meal_window_utc(date(2026, 12, 21), "breakfast")
    parso_bf = get_meal_window_utc(date(2026, 12, 22), "breakfast")
    tom_meal = _create_meal(
        client,
        mgr_token,
        meal_date="2026-12-21",
        meal_type="breakfast",
        starts_at=tom_bf.starts_at.isoformat(),
        ends_at=tom_bf.ends_at.isoformat(),
        cutoff_at=tom_bf.cutoff_at.isoformat(),
        credit_value_paise=3000,
    )
    parso_meal = _create_meal(
        client,
        mgr_token,
        meal_date="2026-12-22",
        meal_type="breakfast",
        starts_at=parso_bf.starts_at.isoformat(),
        ends_at=parso_bf.ends_at.isoformat(),
        cutoff_at=parso_bf.cutoff_at.isoformat(),
        credit_value_paise=3000,
    )
    # Student can immediately skip day-after-tomorrow's Breakfast today (4-day opt-out always open).
    assert (
        client.post(
            f"/api/meals/{parso_meal['id']}/preference",
            headers=_auth_header(stu_token),
            json={"status": "skipped", "skip_reason": "going_home"},
        ).status_code
        == 200
    )

    # Skipper opts out of tomorrow's Breakfast -> blocked from voting in its Dish Choice Poll.
    assert (
        client.post(
            f"/api/meals/{tom_meal['id']}/preference",
            headers=_auth_header(skip_token),
            json={"status": "skipped", "skip_reason": "going_home"},
        ).status_code
        == 200
    )

    bf_pw = get_poll_window_utc(date(2026, 12, 21), "breakfast")
    bf_poll = client.post(
        "/api/manager/polls",
        headers=_auth_header(mgr_token),
        json={
            "meal_date": "2026-12-21",
            "meal_type": "breakfast",
            "title": "Tomorrow breakfast",
            "options": ["Masala Dosa", "Aloo Paratha"],
        },
    )
    assert bf_poll.status_code == 201, bf_poll.text
    bf_data = bf_poll.json()
    assert bf_data["window_state"] == "upcoming"
    assert bf_data["poll_date"] == "2026-12-20"
    bf_opt = bf_data["options"][0]["id"]

    # Skipper view flags is_user_skipping=True.
    skip_view = client.get("/api/polls", headers=_auth_header(skip_token)).json()[0]
    assert skip_view["is_user_skipping"] is True

    # Voting 1s before opens_at (17:59:59 IST) returns 403.
    clock.set(bf_pw.opens_at - timedelta(seconds=1))
    assert (
        client.post(
            f"/api/polls/{bf_data['id']}/vote",
            headers=_auth_header(stu_token),
            json={"option_id": bf_opt},
        ).status_code
        == 403
    )

    # Inside window (18:00:00 IST): eating student votes (200), skipping student blocked (403).
    clock.set(bf_pw.opens_at)
    assert (
        client.post(
            f"/api/polls/{bf_data['id']}/vote",
            headers=_auth_header(skip_token),
            json={"option_id": bf_opt},
        ).status_code
        == 403
    )
    vote_ok = client.post(
        f"/api/polls/{bf_data['id']}/vote",
        headers=_auth_header(stu_token),
        json={"option_id": bf_opt},
    )
    assert vote_ok.status_code == 200 and vote_ok.json()["total_votes"] == 1

    # Opting out AFTER voting automatically removes the student's open poll vote!
    skip_after = client.post(
        f"/api/meals/{tom_meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "skipped", "skip_reason": "eating_out"},
    )
    assert skip_after.status_code == 200
    assert skip_after.json()["removed_poll_votes"] == 1
    assert client.get("/api/polls", headers=_auth_header(stu_token)).json()[0]["total_votes"] == 0

    # Switching back to Eating before cutoff lets student vote again; voting at 22:00 IST returns 403.
    assert (
        client.post(
            f"/api/meals/{tom_meal['id']}/preference",
            headers=_auth_header(stu_token),
            json={"status": "eating"},
        ).status_code
        == 200
    )
    clock.set(bf_pw.closes_at - timedelta(seconds=1))
    assert (
        client.post(
            f"/api/polls/{bf_data['id']}/vote",
            headers=_auth_header(stu_token),
            json={"option_id": bf_opt},
        ).status_code
        == 200
    )
    clock.set(bf_pw.closes_at)
    assert (
        client.post(
            f"/api/polls/{bf_data['id']}/vote",
            headers=_auth_header(stu_token),
            json={"option_id": bf_opt},
        ).status_code
        == 403
    )

    # 4. Seed creates tomorrow's 4 Dish Choice Polls (all running 1 day before: 18:00–22:00 IST).
    clock.set(datetime(2026, 12, 20, 4, 0, 0, tzinfo=timezone.utc))  # 09:30 IST
    with session_factory() as db:
        seed_database(db, base_now=clock.now())
    today_polls = client.get("/api/polls", headers=_auth_header(stu_token)).json()
    assert [p["meal_type"] for p in today_polls] == ["breakfast", "lunch", "snacks", "dinner"]
    assert all(p["meal_date"] == "2026-12-21" for p in today_polls)
    assert all(p["poll_date"] == "2026-12-20" for p in today_polls)
    # Breakfast already hit 22:00 IST earlier in this test and was auto-approved!
    states = {p["meal_type"]: p["window_state"] for p in today_polls}
    assert states == {
        "breakfast": "finalized",
        "lunch": "upcoming",
        "snacks": "upcoming",
        "dinner": "upcoming",
    }
    assert today_polls[0]["auto_closed"] is True

    # Manager forecast defaults to 7 full days (28 meals).
    forecast = client.get("/api/manager/forecast?days=7", headers=_auth_header(mgr_token)).json()
    assert len(forecast) == 28


def test_no_show_rescue_transfers_surplus_buffer_and_nudge(env: dict[str, object]) -> None:
    """Verify meal transfer QR & block, last-30-min surplus alerts, no-show buffer, and nudge."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]
    session_factory: sessionmaker[Session] = env["SessionLocal"]  # type: ignore[assignment]

    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    s1_token, s1_id = _register(client, "sender@platewise.test", role="student", name="Aarav")
    s2_token, s2_id = _register(client, "friend@platewise.test", role="student", name="Rohan")

    # 1. Create today's lunch: cutoff 03:30Z (09:00 IST), serving 07:00Z–09:00Z (12:30–14:30 IST).
    meal = _create_meal(
        client,
        mgr_token,
        meal_date="2026-12-20",
        meal_type="lunch",
        menu_items="Rajma Chawal",
        starts_at="2026-12-20T07:00:00Z",
        ends_at="2026-12-20T09:00:00Z",
        cutoff_at="2026-12-20T03:30:00Z",
        credit_value_paise=4500,
    )

    # Before cutoff: transfer must be rejected with 400 (suggest skipping for refund).
    clock.set(datetime(2026, 12, 20, 3, 0, 0, tzinfo=timezone.utc))
    assert (
        client.post(
            "/api/transfers",
            headers=_auth_header(s1_token),
            json={"meal_id": meal["id"], "recipient_email": "friend@platewise.test"},
        ).status_code
        == 400
    )

    # During serving (08:00Z = 13:30 IST, 60 mins left): transfer works with zero wallet delta.
    clock.set(datetime(2026, 12, 20, 8, 0, 0, tzinfo=timezone.utc))
    assert (
        client.post(
            "/api/transfers",
            headers=_auth_header(s1_token),
            json={"meal_id": meal["id"], "recipient_email": "sender@platewise.test"},
        ).status_code
        == 400
    )
    tr_resp = client.post(
        "/api/transfers",
        headers=_auth_header(s1_token),
        json={
            "meal_id": meal["id"],
            "recipient_email": "friend@platewise.test",
            "purpose": "friend_eating",
            "note": "Enjoy my lunch!",
        },
    )
    assert tr_resp.status_code == 201, tr_resp.text
    tr = tr_resp.json()
    assert tr["transfer_code"].isdigit() and len(tr["transfer_code"]) == 4
    assert tr["status"] == "active"

    # Zero credit refund / zero fine on transfer.
    assert client.get("/api/wallet", headers=_auth_header(s1_token)).json()["balance_paise"] == 0
    # Recipient receives notification + transfer appears in /api/transfers.
    assert client.get("/api/notifications", headers=_auth_header(s2_token)).json()["unread_count"] == 1
    assert len(client.get("/api/transfers", headers=_auth_header(s2_token)).json()["received"]) == 1
    # Duplicate active transfer blocked (409).
    assert (
        client.post(
            "/api/transfers",
            headers=_auth_header(s1_token),
            json={"meal_id": meal["id"], "recipient_email": "friend@platewise.test"},
        ).status_code
        == 409
    )

    # Sender's original QR is BLOCKED while transfer is active!
    sender_qr = client.get("/api/meals/upcoming", headers=_auth_header(s1_token)).json()[0]["qr_token"]
    blocked = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal["id"], "qr_payload": sender_qr},
    )
    assert blocked.status_code == 200
    assert blocked.json()["outcome"] == "OPTED_OUT_BLOCK"
    assert "transferred" in blocked.json()["message"].lower()

    # Check-in with MT-... succeeds ONCE then returns DUPLICATE_SCAN.
    scan1 = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal["id"], "qr_payload": tr["transfer_code"]},
    )
    assert scan1.status_code == 200
    assert scan1.json()["outcome"] == "VERIFIED"
    assert scan1.json()["checkin_type"] == "transfer"
    scan2 = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal["id"], "qr_payload": tr["transfer_code"]},
    )
    assert scan2.json()["outcome"] == "DUPLICATE_SCAN"

    # Cannot cancel a used transfer (400).
    assert (
        client.post(
            f"/api/transfers/{tr['id']}/cancel",
            headers=_auth_header(s1_token),
        ).status_code
        == 400
    )

    # 2. Prep Board last-30-mins & Surplus Alert flow.
    prep_early = client.get(
        f"/api/manager/prep-summary?meal_id={meal['id']}", headers=_auth_header(mgr_token)
    ).json()
    assert prep_early["in_last_30_mins"] is False
    assert prep_early["used_transfers_count"] == 1
    assert prep_early["unclaimed_plates"] == 1  # 2 students, 1 transfer scanned

    clock.set(datetime(2026, 12, 20, 8, 40, 0, tzinfo=timezone.utc))  # 20 mins left
    prep_late = client.get(
        f"/api/manager/prep-summary?meal_id={meal['id']}", headers=_auth_header(mgr_token)
    ).json()
    assert prep_late["in_last_30_mins"] is True

    alert = client.post(
        "/api/manager/surplus-alerts",
        headers=_auth_header(mgr_token),
        json={
            "meal_id": meal["id"],
            "target_group": "ngo_volunteers",
            "available_plates": 1,
            "pickup_note": "Gate 2 pickup before 2:45 PM",
        },
    )
    assert alert.status_code == 201
    assert "Rajma Chawal" in alert.json()["share_message"]
    assert "Gate 2" in alert.json()["share_message"]
    upd = client.patch(
        f"/api/manager/surplus-alerts/{alert.json()['id']}",
        headers=_auth_header(mgr_token),
        json={"status": "distributed"},
    )
    assert upd.status_code == 200 and upd.json()["status"] == "distributed"

    # 3. Gentle No-Show Nudge after serving ends (09:05Z):
    # - Sender (s1) transferred & friend USED the pass -> 0 no-shows!
    # - Friend (s2) enrolled before the meal didn't scan their own meal -> 1 no-show (~0.3 kg food waste).
    with session_factory() as db:
        s2_user = db.get(User, s2_id)
        assert s2_user is not None
        s2_user.created_at = datetime(2026, 12, 1, 0, 0, 0, tzinfo=timezone.utc)
        db.commit()
    clock.set(datetime(2026, 12, 20, 9, 5, 0, tzinfo=timezone.utc))
    s1_nudge = client.get("/api/student/no-show-stats", headers=_auth_header(s1_token)).json()
    s2_nudge = client.get("/api/student/no-show-stats", headers=_auth_header(s2_token)).json()
    assert s1_nudge["no_show_count"] == 0 and s1_nudge["estimated_waste_kg"] == 0.0
    assert s2_nudge["no_show_count"] == 1 and s2_nudge["estimated_waste_kg"] == 0.3
    assert "no fine" in s2_nudge["nudge_message"].lower()
    s2_wallet = client.get("/api/wallet", headers=_auth_header(s2_token)).json()
    assert s2_wallet["no_show_count_this_month"] == 1
    assert s2_wallet["estimated_no_show_waste_kg"] == 0.3

    # 4. Smart No-Show Buffer on 10% historical no-shows (18/20 checked in last Friday).
    extra_ids = [_register(client, f"buf{i}@platewise.test", role="student")[1] for i in range(18)]
    all_stu_ids = [s1_id, s2_id, *extra_ids]  # 20 students total
    with session_factory() as db:
        past_fri = Meal(
            meal_date=date(2026, 12, 18),  # Friday
            meal_type="dinner",
            menu_items="Friday Special",
            starts_at=datetime(2026, 12, 18, 14, 30, tzinfo=timezone.utc),
            ends_at=datetime(2026, 12, 18, 16, 30, tzinfo=timezone.utc),
            cutoff_at=datetime(2026, 12, 18, 11, 0, tzinfo=timezone.utc),
            credit_value_paise=4500,
            guest_price_paise=6000,
        )
        db.add(past_fri)
        db.flush()
        for uid in all_stu_ids[:18]:
            db.add(
                MealCheckin(
                    meal_id=past_fri.id,
                    user_id=uid,
                    checkin_type="student",
                    checked_in_at=past_fri.starts_at,
                )
            )
        db.commit()

    _create_meal(
        client,
        mgr_token,
        meal_date="2026-12-25",  # Next Friday
        meal_type="dinner",
        starts_at="2026-12-25T14:30:00Z",
        ends_at="2026-12-25T16:30:00Z",
        cutoff_at="2026-12-25T11:00:00Z",
    )
    fc = client.get("/api/manager/forecast?days=7", headers=_auth_header(mgr_token)).json()
    next_fri = next(item for item in fc if item["meal_date"] == "2026-12-25")
    assert next_fri["historical_no_show_pct"] == 10.0
    assert next_fri["recommended_buffer_pct"] == 8.5
    assert next_fri["booked_baseline_plates"] == 20
    assert next_fri["safe_prep_plates"] == 18
    assert next_fri["plates_saved_by_buffer"] == 2
    assert "8.5% less" in next_fri["buffer_suggestion"]


def test_poll_auto_approve_and_server_time(env: dict[str, object]) -> None:
    """Verify real-time /api/time and automatic winner approval / tie alert after closes_at."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]

    # 1. Server time endpoint returns live UTC + IST today/tomorrow matching injected clock.
    clock.set(datetime(2026, 12, 20, 12, 30, 0, tzinfo=timezone.utc))  # 18:00 IST
    t_resp = client.get("/api/time")
    assert t_resp.status_code == 200
    assert t_resp.json()["today_ist"] == "2026-12-20"
    assert t_resp.json()["tomorrow_ist"] == "2026-12-21"
    assert "IST" in t_resp.json()["display_ist"]

    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    s1_token, _ = _register(client, "v1@platewise.test", role="student", name="Voter 1")
    s2_token, _ = _register(client, "v2@platewise.test", role="student", name="Voter 2")
    s3_token, _ = _register(client, "v3@platewise.test", role="student", name="Voter 3")

    # 2. Poll with clear 2-1 leader (tomorrow Breakfast) auto-approves right at closes_at (22:00 IST).
    bf_meal = _create_meal(
        client,
        mgr_token,
        meal_date="2026-12-21",
        meal_type="breakfast",
        menu_items="Old Breakfast",
        starts_at="2026-12-21T02:00:00Z",
        ends_at="2026-12-21T04:00:00Z",
        cutoff_at="2026-12-20T16:30:00Z",
    )
    bf_poll = client.post(
        "/api/manager/polls",
        headers=_auth_header(mgr_token),
        json={
            "meal_date": "2026-12-21",
            "meal_type": "breakfast",
            "title": "Breakfast Poll",
            "options": ["Poha", "Aloo Paratha"],
        },
    ).json()
    poha_id = bf_poll["options"][0]["id"]
    paratha_id = bf_poll["options"][1]["id"]
    client.post(f"/api/polls/{bf_poll['id']}/vote", headers=_auth_header(s1_token), json={"option_id": paratha_id})
    client.post(f"/api/polls/{bf_poll['id']}/vote", headers=_auth_header(s2_token), json={"option_id": paratha_id})
    client.post(f"/api/polls/{bf_poll['id']}/vote", headers=_auth_header(s3_token), json={"option_id": poha_id})

    # 3. Poll with exact 1-1 tie (tomorrow Lunch) stays open for manager tie-break and alerts once.
    ln_poll = client.post(
        "/api/manager/polls",
        headers=_auth_header(mgr_token),
        json={
            "meal_date": "2026-12-21",
            "meal_type": "lunch",
            "title": "Lunch Poll",
            "options": ["Rajma Chawal", "Chole Bhature"],
        },
    ).json()
    client.post(f"/api/polls/{ln_poll['id']}/vote", headers=_auth_header(s1_token), json={"option_id": ln_poll["options"][0]["id"]})
    client.post(f"/api/polls/{ln_poll['id']}/vote", headers=_auth_header(s2_token), json={"option_id": ln_poll["options"][1]["id"]})

    # Advance clock to exact closing time (22:00:00 IST = 16:30:00 UTC).
    clock.set(datetime(2026, 12, 20, 16, 30, 0, tzinfo=timezone.utc))
    polls_after = client.get("/api/polls", headers=_auth_header(s1_token)).json()
    by_type = {p["meal_type"]: p for p in polls_after}

    assert by_type["breakfast"]["status"] == "closed"
    assert by_type["breakfast"]["auto_closed"] is True
    assert by_type["breakfast"]["winning_label"] == "Aloo Paratha"
    assert by_type["breakfast"]["server_now"] == "2026-12-20T16:30:00Z"

    # Matching Breakfast meal menu automatically updated!
    meals = client.get("/api/manager/meals", headers=_auth_header(mgr_token)).json()
    updated_bf = next(m for m in meals if m["id"] == bf_meal["id"])
    assert updated_bf["menu_items"] == "Aloo Paratha"

    # Tied Lunch poll stays locked/open for manual tie-break; manager alerted once even on repeat reads.
    assert by_type["lunch"]["status"] == "open"
    assert by_type["lunch"]["has_tie"] is True
    assert by_type["lunch"]["window_state"] == "closed_time"
    client.get("/api/polls", headers=_auth_header(s2_token))
    mgr_notifs = client.get("/api/notifications", headers=_auth_header(mgr_token)).json()["items"]
    tie_notifs = [n for n in mgr_notifs if n["notif_type"] == "poll_tie_needs_review"]
    assert len(tie_notifs) == 1

    # Students received auto-closed winner notification.
    stu_notifs = client.get("/api/notifications", headers=_auth_header(s1_token)).json()["items"]
    assert any("Auto-approved winner: Aloo Paratha" in n["message"] for n in stu_notifs)


def test_today_prep_unresponsive_nudges_and_mark_response(env: dict[str, object]) -> None:
    """Verify today-prep separation, message/call nudges + 30m cooldown, and quick mark updates."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]
    session_factory: sessionmaker[Session] = env["SessionLocal"]  # type: ignore[assignment]

    # Set clock to 2026-12-20 13:30 IST (08:00 UTC) so Dinner (cutoff 16:30 IST = 11:00 UTC) is open.
    clock.set(datetime(2026, 12, 20, 8, 0, 0, tzinfo=timezone.utc))

    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    s1_token, s1_id = _register(
        client,
        "aarav@platewise.test",
        role="student",
        name="Aarav Sharma",
        hostel_block="Block A",
        room_no="101",
        phone="+91 98200 10001",
    )
    assert client.get("/api/auth/me", headers=_auth_header(s1_token)).json()["phone"] == "+91 98200 10001"

    s2_token, _ = _register(
        client,
        "diya@platewise.test",
        role="student",
        name="Diya Nair",
        hostel_block="Block B",
        room_no="202",
        phone="+91 98200 10002",
    )
    s3_token, s3_id = _register(
        client,
        "rohan@platewise.test",
        role="student",
        name="Rohan Verma",
        hostel_block="Block C",
        room_no="303",
        phone="+91 98200 10003",
    )
    # Fourth student stays unresponded until calling mark-response('skipped').
    s4_token, s4_id = _register(
        client,
        "meera@platewise.test",
        role="student",
        name="Meera Das",
        hostel_block="Block A",
        room_no="104",
        phone="+91 98200 10004",
    )

    # Create all 4 of today's meals (2026-12-20 IST).
    _create_meal(
        client, mgr_token, meal_date="2026-12-20", meal_type="breakfast",
        starts_at="2026-12-20T02:00:00Z", ends_at="2026-12-20T04:00:00Z", cutoff_at="2026-12-19T16:30:00Z",
    )
    _create_meal(
        client, mgr_token, meal_date="2026-12-20", meal_type="lunch",
        starts_at="2026-12-20T07:00:00Z", ends_at="2026-12-20T09:00:00Z", cutoff_at="2026-12-20T03:30:00Z",
    )
    _create_meal(
        client, mgr_token, meal_date="2026-12-20", meal_type="snacks",
        starts_at="2026-12-20T11:30:00Z", ends_at="2026-12-20T12:30:00Z", cutoff_at="2026-12-20T09:00:00Z",
    )
    dinner = _create_meal(
        client, mgr_token, meal_date="2026-12-20", meal_type="dinner",
        starts_at="2026-12-20T14:30:00Z", ends_at="2026-12-20T16:30:00Z", cutoff_at="2026-12-20T11:00:00Z",
        credit_value_paise=4500, guest_price_paise=6000,
    )
    dinner_id = dinner["id"]

    # Student 1 confirms Eating explicitly (zero ledger entry).
    e1 = client.post(
        f"/api/meals/{dinner_id}/preference",
        headers=_auth_header(s1_token),
        json={"status": "eating"},
    )
    assert e1.status_code == 200 and e1.json()["delta_paise"] == 0
    assert client.get("/api/wallet", headers=_auth_header(s1_token)).json()["transactions"] == []

    # Student 2 explicitly Skips Dinner (+4500 paise).
    sk2 = client.post(
        f"/api/meals/{dinner_id}/preference",
        headers=_auth_header(s2_token),
        json={"status": "skipped", "skip_reason": "eating_out"},
    )
    assert sk2.status_code == 200 and sk2.json()["delta_paise"] == 4500

    # Student 1 creates an active guest pass? Give s1 credits by skipping a future meal first.
    future = _create_meal(
        client, mgr_token, meal_date="2026-12-22", meal_type="dinner",
        starts_at="2026-12-22T14:30:00Z", ends_at="2026-12-22T16:30:00Z", cutoff_at="2026-12-22T11:00:00Z",
        credit_value_paise=6500,
    )
    client.post(f"/api/meals/{future['id']}/preference", headers=_auth_header(s1_token), json={"status": "skipped"})
    gp = client.post(
        "/api/guest-passes",
        headers=_auth_header(s1_token),
        json={"meal_id": dinner_id, "guest_name": "Guest Friend"},
    )
    assert gp.status_code == 201

    # 1. Verify today-prep separates confirmed_eating, confirmed_skipped, not_responded, guest passes.
    today_prep = client.get("/api/manager/today-prep", headers=_auth_header(mgr_token))
    assert today_prep.status_code == 200
    slots = today_prep.json()
    assert [s["meal_type"] for s in slots] == ["breakfast", "lunch", "snacks", "dinner"]
    din_slot = slots[3]
    assert din_slot["total_students"] == 4
    assert din_slot["confirmed_eating"] == 1
    assert din_slot["confirmed_skipped"] == 1
    assert din_slot["not_responded_count"] == 2
    assert din_slot["active_guest_passes"] == 1
    assert din_slot["plates_to_prepare"] == 2  # 1 confirmed eating + 1 active guest pass
    assert din_slot["is_locked"] is False

    # Student role blocked from manager endpoints.
    assert client.get("/api/manager/today-prep", headers=_auth_header(s1_token)).status_code == 403

    # Unresponsive list contains strictly s3 & s4 with phones.
    unresp = client.get(f"/api/manager/meals/{dinner_id}/unresponsive", headers=_auth_header(mgr_token))
    assert unresp.status_code == 200
    unresp_ids = {r["id"] for r in unresp.json()}
    assert unresp_ids == {s3_id, s4_id}
    assert all(r["phone"] and r["phone"].startswith("+91 98200") for r in unresp.json())

    # 2. Send a message nudge to s3 & a call nudge to s4 -> logged + student notifications + links.
    msg_nudge = client.post(
        f"/api/manager/meals/{dinner_id}/nudge",
        headers=_auth_header(mgr_token),
        json={"user_ids": [s3_id], "channel": "message"},
    )
    assert msg_nudge.status_code == 200, msg_nudge.text
    d3 = msg_nudge.json()["dispatches"][0]
    assert d3["tel_link"] == "tel:+919820010003"
    assert d3["sms_link"].startswith("sms:+919820010003?body=")
    assert d3["whatsapp_link"].startswith("https://wa.me/919820010003?text=")
    assert "Hi Rohan, please confirm if you're eating Dinner today before 4:30 PM IST" in d3["message_text"]

    call_nudge = client.post(
        f"/api/manager/meals/{dinner_id}/nudge",
        headers=_auth_header(mgr_token),
        json={"user_ids": [s4_id], "channel": "call"},
    )
    assert call_nudge.status_code == 200
    assert call_nudge.json()["dispatches"][0]["tel_link"] == "tel:+919820010004"

    # Both nudge rows persisted in meal_confirmation_nudges.
    with session_factory() as db:
        nudge_rows = db.execute(select(MealConfirmationNudge)).scalars().all()
        assert len(nudge_rows) == 2
        assert {(n.user_id, n.channel) for n in nudge_rows} == {(s3_id, "message"), (s4_id, "call")}

    # Student 3 received in-app notification & sees pending_nudge=True on upcoming meals.
    s3_notifs = client.get("/api/notifications", headers=_auth_header(s3_token)).json()
    assert s3_notifs["unread_count"] == 1
    assert s3_notifs["items"][0]["notif_type"] == "meal_confirmation_nudge"
    s3_upcoming = client.get("/api/meals/upcoming", headers=_auth_header(s3_token)).json()
    s3_din = next(m for m in s3_upcoming if m["id"] == dinner_id)
    assert s3_din["pending_nudge"] is True

    # 30-min anti-spam cooldown rejects re-nudging s3 right away (409).
    dup_nudge = client.post(
        f"/api/manager/meals/{dinner_id}/nudge",
        headers=_auth_header(mgr_token),
        json={"user_ids": [s3_id], "channel": "message"},
    )
    assert dup_nudge.status_code == 409

    # Advancing clock 31 minutes clears cooldown and allows nudging again.
    clock.set(datetime(2026, 12, 20, 8, 31, 0, tzinfo=timezone.utc))
    again = client.post(
        f"/api/manager/meals/{dinner_id}/nudge",
        headers=_auth_header(mgr_token),
        json={"user_ids": [s3_id], "channel": "message"},
    )
    assert again.status_code == 200 and again.json()["sent_count"] == 1

    # 3. Manager marks s3 as 'eating' after phone call -> headcount & plates_to_prepare jump immediately,
    # zero wallet ledger debit, and s3's unread nudge notification is marked read.
    mark_eat = client.post(
        f"/api/manager/meals/{dinner_id}/mark-response",
        headers=_auth_header(mgr_token),
        json={"user_id": s3_id, "status": "eating"},
    )
    assert mark_eat.status_code == 200
    assert mark_eat.json()["delta_paise"] == 0
    assert mark_eat.json()["prep_slot"]["confirmed_eating"] == 2
    assert mark_eat.json()["prep_slot"]["not_responded_count"] == 1
    assert mark_eat.json()["prep_slot"]["plates_to_prepare"] == 3  # 2 eating + 1 active guest pass
    s3_after = client.get("/api/notifications", headers=_auth_header(s3_token)).json()["items"]
    assert not any(
        n["notif_type"] == "meal_confirmation_nudge" and not n["is_read"] for n in s3_after
    )
    assert client.get("/api/wallet", headers=_auth_header(s3_token)).json()["transactions"] == []

    # Student 4 also received call follow-up notification; mark-response clears it.
    s4_after = client.get("/api/notifications", headers=_auth_header(s4_token)).json()["items"]
    assert sum(1 for n in s4_after if n["notif_type"] == "meal_confirmation_nudge" and not n["is_read"]) == 1

    # Manager marks s4 as 'skipped' before cutoff -> credits ₹45.00 to s4's ledger & empties pending!
    mark_skip = client.post(
        f"/api/manager/meals/{dinner_id}/mark-response",
        headers=_auth_header(mgr_token),
        json={"user_id": s4_id, "status": "skipped", "skip_reason": "going_home"},
    )
    assert mark_skip.status_code == 200
    assert mark_skip.json()["delta_paise"] == 4500
    assert mark_skip.json()["prep_slot"]["confirmed_skipped"] == 2
    assert mark_skip.json()["prep_slot"]["not_responded_count"] == 0
    assert mark_skip.json()["prep_slot"]["plates_to_prepare"] == 3
    assert client.get("/api/wallet", headers=_auth_header(s4_token)).json()["balance_paise"] == 4500
    s4_final = client.get("/api/notifications", headers=_auth_header(s4_token)).json()["items"]
    assert not any(
        n["notif_type"] == "meal_confirmation_nudge" and not n["is_read"] for n in s4_final
    )
    assert (
        client.get(f"/api/manager/meals/{dinner_id}/unresponsive", headers=_auth_header(mgr_token)).json()
        == []
    )

    # Cutoff enforcement: nudging or marking after cutoff returns 403.
    clock.set(datetime(2026, 12, 20, 11, 0, 0, tzinfo=timezone.utc))  # exact 4:30 PM IST cutoff
    assert (
        client.post(
            f"/api/manager/meals/{dinner_id}/mark-response",
            headers=_auth_header(mgr_token),
            json={"user_id": s3_id, "status": "skipped"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/manager/meals/{dinner_id}/nudge",
            headers=_auth_header(mgr_token),
            json={"user_ids": [s1_id], "channel": "message"},
        ).status_code
        == 403
    )


def test_sde4_audit_rbac_idor_qr_demo_indexes_and_utc(
    env: dict[str, object], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Prove /api/manager/* RBAC, IDOR guards, demo immutability, QR forgery, DB indexes, and UTC."""
    from sqlalchemy import inspect
    from sqlalchemy.exc import IntegrityError

    from app.services.checkin import DuplicateCheckinError, allow_emergency_walkin

    client: TestClient = env["client"]  # type: ignore[assignment]
    engine = env["engine"]
    app = env["app"]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]
    session_factory: sessionmaker[Session] = env["SessionLocal"]  # type: ignore[assignment]

    # 1. Verify required composite/lookup indexes exist in the database schema.
    inspector = inspect(engine)
    ledger_idx = {idx["name"]: tuple(idx["column_names"]) for idx in inspector.get_indexes("credit_ledger")}
    pref_idx = {idx["name"]: tuple(idx["column_names"]) for idx in inspector.get_indexes("meal_preferences")}
    checkin_idx = {tuple(idx["column_names"]) for idx in inspector.get_indexes("meal_checkins")}
    nudge_idx = {
        idx["name"]: tuple(idx["column_names"])
        for idx in inspector.get_indexes("meal_confirmation_nudges")
    }
    assert ledger_idx.get("ix_credit_ledger_user_created") == ("user_id", "created_at")
    assert pref_idx.get("ix_meal_preferences_meal_status") == ("meal_id", "status")
    assert ("meal_id",) in checkin_idx
    assert nudge_idx.get("ix_meal_confirmation_nudges_meal_user_created") == (
        "meal_id",
        "user_id",
        "created_at",
    )

    # 2. ALLOW_MANAGER_REGISTRATION=false blocks self-assigned manager accounts.
    monkeypatch.setenv("ALLOW_MANAGER_REGISTRATION", "false")
    blocked_mgr = client.post(
        "/api/auth/register",
        json={
            "name": "Evil Mgr",
            "email": "evilmgr@platewise.test",
            "password": "StrongPass123",
            "confirm_password": "StrongPass123",
            "role": "manager",
        },
    )
    assert blocked_mgr.status_code == 403
    monkeypatch.setenv("ALLOW_MANAGER_REGISTRATION", "true")

    mgr_token, _ = _register(client, "mgr@platewise.test", role="manager", name="Manager")
    s1_token, s1_id = _register(client, "s1@platewise.test", role="student", name="Alice")
    s2_token, s2_id = _register(client, "s2@platewise.test", role="student", name="Bob")

    # 3. Dynamically verify EVERY /api/manager/* route via OpenAPI rejects students (403) and anon (401).
    openapi_paths = app.openapi()["paths"]  # type: ignore[attr-defined]
    manager_ops = [
        (path, method.upper())
        for path, ops in openapi_paths.items()
        if path.startswith("/api/manager/")
        for method in ops
        if method.lower() in ("get", "post", "put", "patch", "delete")
    ]
    assert len(manager_ops) >= 20
    for path, method in manager_ops:
        url = path
        for param in ("{meal_id}", "{poll_id}", "{request_id}", "{complaint_id}", "{topup_id}", "{alert_id}"):
            url = url.replace(param, "1")
        anon_resp = client.request(method, url, json={} if method in ("POST", "PATCH", "PUT") else None)
        assert anon_resp.status_code == 401, f"{method} {path} allowed anon: {anon_resp.status_code}"
        stu_resp = client.request(
            method,
            url,
            headers=_auth_header(s1_token),
            json={} if method in ("POST", "PATCH", "PUT") else None,
        )
        assert stu_resp.status_code == 403, f"{method} {path} allowed student: {stu_resp.status_code}"

    # 4. Demo endpoints removed (404) & extra-field rejection (422 on injected role / is_demo).
    assert client.post("/api/auth/demo", json={"role": "student"}).status_code == 404
    assert (
        client.patch(
            "/api/auth/me",
            headers=_auth_header(s1_token),
            json={"role": "manager"},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/auth/register",
            json={
                "name": "Spoof User",
                "email": "spoof@platewise.test",
                "password": "StrongPass123",
                "role": "student",
                "is_demo": True,
            },
        ).status_code
        == 422
    )

    # 5. Cross-user IDOR rejection across all mutable student resources.
    clock.set(datetime(2026, 12, 20, 8, 0, 0, tzinfo=timezone.utc))
    meal = _create_meal(
        client,
        mgr_token,
        meal_date="2026-12-20",
        meal_type="dinner",
        starts_at="2026-12-20T14:30:00Z",
        ends_at="2026-12-20T16:30:00Z",
        cutoff_at="2026-12-20T11:00:00Z",
        credit_value_paise=7000,
        guest_price_paise=6000,
    )
    future = _create_meal(
        client,
        mgr_token,
        meal_date="2026-12-21",
        meal_type="dinner",
        starts_at="2026-12-21T14:30:00Z",
        ends_at="2026-12-21T16:30:00Z",
        cutoff_at="2026-12-21T11:00:00Z",
        credit_value_paise=7000,
    )
    client.post(f"/api/meals/{future['id']}/preference", headers=_auth_header(s1_token), json={"status": "skipped"})
    gp = client.post(
        "/api/guest-passes",
        headers=_auth_header(s1_token),
        json={"meal_id": meal["id"], "guest_name": "Alice Guest"},
    ).json()
    assert client.post(f"/api/guest-passes/{gp['id']}/cancel", headers=_auth_header(s2_token)).status_code == 403

    topup = client.post(
        "/api/wallet/topups",
        headers=_auth_header(s1_token),
        json={"amount_paise": 10000, "payment_method": "upi"},
    ).json()
    assert client.post(f"/api/wallet/topups/{topup['id']}/cancel", headers=_auth_header(s2_token)).status_code == 403
    assert client.post(
        "/api/wallet/topups/demo-instant",
        headers=_auth_header(s1_token),
        json={"amount_paise": 5000},
    ).status_code == 404

    sr = client.post(
        "/api/special-requests",
        headers=_auth_header(s1_token),
        json={"dish_name": "Pasta", "meal_date": "2026-12-21", "meal_type": "dinner"},
    ).json()
    assert client.post(f"/api/special-requests/{sr['id']}/cancel", headers=_auth_header(s2_token)).status_code == 403
    assert client.post(f"/api/special-requests/{sr['id']}/pay", headers=_auth_header(s2_token)).status_code == 403

    cmp_item = client.post(
        "/api/complaints",
        headers=_auth_header(s1_token),
        json={
            "category": "hygiene",
            "severity": "high",
            "title": "Water taste issue",
            "description": "Dining hall cooler water tasted metallic today.",
        },
    ).json()
    assert (
        client.post(
            f"/api/complaints/{cmp_item['id']}/escalate",
            headers=_auth_header(s2_token),
            json={"target": "warden"},
        ).status_code
        == 403
    )

    # 6. Forged, wrong-type, expired, and wrong-meal QR payloads rejected (400 INVALID_QR).
    valid_qr = create_meal_qr_token(s1_id, meal["id"], now_utc=clock.now())
    parts = valid_qr.split(".")
    forged_qr = f"{parts[0]}.{parts[1]}.tamperedsig"
    for bad_qr in (forged_qr, s1_token, "GP-DOESNOTEXIST", "MT-DOESNOTEXIST"):
        r = client.post(
            "/api/manager/checkin/verify",
            headers=_auth_header(mgr_token),
            json={"meal_id": meal["id"], "qr_payload": bad_qr},
        )
        assert r.status_code == 400 and "INVALID_QR" in r.json()["detail"]

    # Expired meal QR checked against authoritative clock returns 400 INVALID_QR.
    expired_qr = create_meal_qr_token(s1_id, meal["id"], now_utc=clock.now() - timedelta(hours=49))
    r_exp = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal["id"], "qr_payload": expired_qr},
    )
    assert r_exp.status_code == 400 and "INVALID_QR" in r_exp.json()["detail"]

    # Transfer pass + sender QR conflict check: once sender checks in, transfer pass is DUPLICATE_SCAN.
    clock.set(datetime(2026, 12, 20, 14, 35, 0, tzinfo=timezone.utc))
    tr = client.post(
        "/api/transfers",
        headers=_auth_header(s1_token),
        json={"meal_id": meal["id"], "recipient_email": "s2@platewise.test"},
    ).json()
    assert tr["transfer_code"].isdigit() and len(tr["transfer_code"]) == 4
    # Cross-student cancel on transfer rejected (403).
    assert client.post(f"/api/transfers/{tr['id']}/cancel", headers=_auth_header(s2_token)).status_code == 403
    # Verify transfer pass succeeds once, second scan returns DUPLICATE_SCAN.
    first_tr = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal["id"], "qr_payload": tr["transfer_code"]},
    )
    assert first_tr.status_code == 200 and first_tr.json()["outcome"] == "VERIFIED"
    dup_tr = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_token),
        json={"meal_id": meal["id"], "qr_payload": tr["transfer_code"]},
    )
    assert dup_tr.status_code == 200 and dup_tr.json()["outcome"] == "DUPLICATE_SCAN"

    # Simulated IntegrityError in allow_emergency_walkin maps cleanly to DuplicateCheckinError (not 500).
    clock.set(datetime(2026, 12, 21, 8, 0, 0, tzinfo=timezone.utc))
    client.post(f"/api/meals/{future['id']}/preference", headers=_auth_header(s2_token), json={"status": "skipped"})
    with session_factory() as db:
        orig_commit = db.commit

        def raise_integrity() -> None:
            raise IntegrityError("INSERT", {}, Exception("UNIQUE constraint failed"))

        db.commit = raise_integrity  # type: ignore[method-assign]
        with pytest.raises(DuplicateCheckinError):
            allow_emergency_walkin(db, future["id"], s2_id, now_utc=clock.now())
        db.commit = orig_commit  # type: ignore[method-assign]

    # 7. UTC hygiene check on API timestamps.
    t_now = client.get("/api/time").json()["now_utc"]
    assert t_now.endswith(("Z", "+00:00"))
    up_meal = client.get("/api/meals/upcoming", headers=_auth_header(s1_token)).json()[0]
    assert up_meal["cutoff_at"].endswith(("Z", "+00:00"))


def test_provisioning_day_scholar_canteen_sla_and_pdf_export(env: dict[str, object]) -> None:
    """Verify manager-only provisioning, Day Scholar Canteen QR Pass, SLA ownership, and PDF export."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    clock: MutableClock = env["clock"]  # type: ignore[assignment]
    session_factory: sessionmaker[Session] = env["SessionLocal"]  # type: ignore[assignment]

    # 1. Public self-signup disabled (403); Manager provisions Hostel Student & Day Scholar.
    assert (
        client.post(
            "/api/auth/register",
            json={"name": "Nope", "email": "nope@platewise.test", "password": "StrongPass123"},
        ).status_code
        == 403
    )

    mgr_token, _ = _register(client, "admin@platewise.test", role="manager", name="Admin Manager")
    hs_resp = client.post(
        "/api/manager/users",
        headers=_auth_header(mgr_token),
        json={
            "student_id": "HS-2026-101",
            "name": "Hostel Priya",
            "email": "priya.hs@platewise.test",
            "password": "StrongPass123",
            "role": "student",
            "hostel_block": "Block A",
            "room_no": "105",
        },
    )
    assert hs_resp.status_code == 201 and hs_resp.json()["student_id"] == "HS-2026-101"

    ds_resp = client.post(
        "/api/manager/users",
        headers=_auth_header(mgr_token),
        json={
            "student_id": "DS-2026-101",
            "name": "Day Scholar Raj",
            "email": "raj.ds@platewise.test",
            "password": "StrongPass123",
            "role": "day_scholar",
            "initial_canteen_balance_paise": 25000,
        },
    )
    assert ds_resp.status_code == 201 and ds_resp.json()["canteen_balance_paise"] == 25000

    # Duplicate student_id or email -> 409; non-manager cannot provision (403).
    assert (
        client.post(
            "/api/manager/users",
            headers=_auth_header(mgr_token),
            json={
                "student_id": "DS-2026-101",
                "name": "Dup ID",
                "email": "dupid@platewise.test",
                "password": "StrongPass123",
                "role": "day_scholar",
            },
        ).status_code
        == 409
    )

    # 2. Login expected_role mismatch returns 403; matching role succeeds.
    assert (
        client.post(
            "/api/auth/login",
            json={
                "email": "raj.ds@platewise.test",
                "password": "StrongPass123",
                "expected_role": "student",
            },
        ).status_code
        == 403
    )
    hs_token = client.post(
        "/api/auth/login",
        json={
            "email": "priya.hs@platewise.test",
            "password": "StrongPass123",
            "expected_role": "student",
        },
    ).json()["access_token"]
    ds_token = client.post(
        "/api/auth/login",
        json={
            "email": "raj.ds@platewise.test",
            "password": "StrongPass123",
            "expected_role": "day_scholar",
        },
    ).json()["access_token"]
    assert (
        client.post(
            "/api/manager/users",
            headers=_auth_header(hs_token),
            json={
                "student_id": "HS-BAD",
                "name": "Bad",
                "email": "bad@platewise.test",
                "password": "StrongPass123",
                "role": "student",
            },
        ).status_code
        == 403
    )

    # 3. Strict RBAC separation between Day Scholar and Hostel Student.
    # Note: /api/wallet/topups is intentionally open to Day Scholars for manager-verified UPI top-ups.
    for hostel_path in (
        "/api/meals/upcoming",
        "/api/wallet",
        "/api/polls",
        "/api/special-requests",
        "/api/complaints",
        "/api/complaints/contacts",
        "/api/care-requests",
    ):
        assert client.get(hostel_path, headers=_auth_header(ds_token)).status_code == 403, hostel_path
    assert client.get("/api/canteen/pass", headers=_auth_header(hs_token)).status_code == 403
    assert (
        client.post(
            "/api/canteen/topup",
            headers=_auth_header(hs_token),
            json={"amount_paise": 5000},
        ).status_code
        == 403
    )

    # 4. Day Scholar Canteen QR Pass: top-up, owner scan, rotate QR, freeze/unfreeze, share pass, revoke.
    ds_pass = client.get("/api/canteen/pass", headers=_auth_header(ds_token)).json()
    assert ds_pass["pass_status"] == "active" and ds_pass["balance_paise"] == 25000
    old_qr = ds_pass["qr_token"]

    topped = client.post(
        "/api/canteen/topup",
        headers=_auth_header(ds_token),
        json={"amount_paise": 10000},
    ).json()
    assert topped["balance_paise"] == 35000

    scan1 = client.post(
        "/api/manager/canteen/redeem",
        headers=_auth_header(mgr_token),
        json={"code": old_qr, "amount_paise": 6000, "note": "Thali"},
    )
    assert scan1.status_code == 200 and scan1.json()["balance_after_paise"] == 29000

    # Rotate QR invalidates old QR screenshot.
    rotated = client.post("/api/canteen/rotate-qr", headers=_auth_header(ds_token)).json()
    assert (
        client.post(
            "/api/manager/canteen/redeem",
            headers=_auth_header(mgr_token),
            json={"code": old_qr, "amount_paise": 2000},
        ).status_code
        == 400
    )

    # Freeze blocks scans until unfrozen.
    assert client.post("/api/canteen/freeze", headers=_auth_header(ds_token), json={"frozen": True}).json()["pass_status"] == "frozen"
    assert (
        client.post(
            "/api/manager/canteen/redeem",
            headers=_auth_header(mgr_token),
            json={"code": rotated["qr_token"], "amount_paise": 2000},
        ).status_code
        == 400
    )
    client.post("/api/canteen/freeze", headers=_auth_header(ds_token), json={"frozen": False})

    # Shared pass: cap check, single-use redemption, reuse rejection, revoke + IDOR rejection.
    sp = client.post(
        "/api/canteen/shares",
        headers=_auth_header(ds_token),
        json={"max_amount_paise": 10000, "expires_in_minutes": 60, "single_use": True, "recipient_label": "Friend"},
    ).json()
    assert sp["share_code"].isdigit() and len(sp["share_code"]) == 4
    assert (
        client.post(
            "/api/manager/canteen/redeem",
            headers=_auth_header(mgr_token),
            json={"code": sp["share_code"], "amount_paise": 15000},
        ).status_code
        == 402
    )
    used = client.post(
        "/api/manager/canteen/redeem",
        headers=_auth_header(mgr_token),
        json={"code": sp["share_code"], "amount_paise": 8000},
    )
    assert used.status_code == 200 and used.json()["balance_after_paise"] == 21000
    assert (
        client.post(
            "/api/manager/canteen/redeem",
            headers=_auth_header(mgr_token),
            json={"code": sp["share_code"], "amount_paise": 1000},
        ).status_code
        == 400
    )

    ds2_token, _ = _register(client, "other.ds@platewise.test", role="day_scholar", name="Other DS", canteen_balance_paise=10000)
    sp2 = client.post(
        "/api/canteen/shares",
        headers=_auth_header(ds_token),
        json={"max_amount_paise": 5000, "expires_in_minutes": 30, "single_use": True},
    ).json()
    assert client.post(f"/api/canteen/shares/{sp2['id']}/revoke", headers=_auth_header(ds2_token)).status_code == 403
    assert client.post(f"/api/canteen/shares/{sp2['id']}/revoke", headers=_auth_header(ds_token)).json()["status"] == "revoked"
    assert (
        client.post(
            "/api/manager/canteen/redeem",
            headers=_auth_header(mgr_token),
            json={"code": sp2["share_code"], "amount_paise": 1000},
        ).status_code
        == 400
    )

    # Expired shared pass rejected.
    with session_factory() as db:
        exp_sp = CanteenSharedPass(
            owner_user_id=ds_resp.json()["id"],
            share_code="CS-EXPIRED-TEST-0001",
            max_amount_paise=5000,
            spent_paise=0,
            single_use=True,
            expires_at=clock.now() - timedelta(minutes=5),
            status="active",
            created_at=clock.now() - timedelta(hours=1),
        )
        db.add(exp_sp)
        db.commit()
    assert (
        client.post(
            "/api/manager/canteen/redeem",
            headers=_auth_header(mgr_token),
            json={"code": "CS-EXPIRED-TEST-0001", "amount_paise": 1000},
        ).status_code
        == 400
    )

    # Concurrent double-spend guard on ₹100 balance (2 parallel ₹80 charges -> exactly 1 succeeds).
    ds2_qr = client.get("/api/canteen/pass", headers=_auth_header(ds2_token)).json()["qr_token"]

    def _charge() -> int:
        return client.post(
            "/api/manager/canteen/redeem",
            headers=_auth_header(mgr_token),
            json={"code": ds2_qr, "amount_paise": 8000},
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = list(pool.map(lambda _i: _charge(), range(2)))
    # Concurrent double-spend & replay guard: 1 succeeds (200) and auto-rotates the pass,
    # rejecting the duplicate concurrent scan with 400 (rotated) or 402 (insufficient funds).
    assert sorted(statuses) in ([200, 400], [200, 402])
    assert client.get("/api/canteen/pass", headers=_auth_header(ds2_token)).json()["balance_paise"] == 2000

    # Append-only CanteenTransaction immutability guard.
    with session_factory() as db:
        tx_row = db.execute(select(CanteenTransaction).limit(1)).scalar_one()
        tx_row.note = "tampered"
        with pytest.raises(ImmutableLedgerError):
            db.flush()
        db.rollback()

    # 5. Student-controlled issue resolution & 7-day SLA auto-escalation.
    other_hs_token, _ = _register(client, "other.hs@platewise.test", role="student", name="Other HS")
    c_new = client.post(
        "/api/complaints",
        headers=_auth_header(hs_token),
        json={
            "category": "hygiene",
            "severity": "high",
            "title": "Plate dryer broken",
            "description": "Dining hall plate dryer has been non-functional since morning.",
        },
    ).json()
    cid = c_new["id"]
    # Manager blocked from resolving directly (422), allowed action_taken (200).
    assert (
        client.post(
            f"/api/manager/complaints/{cid}/respond",
            headers=_auth_header(mgr_token),
            json={"status": "resolved", "manager_response": "Done"},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/manager/complaints/{cid}/respond",
            headers=_auth_header(mgr_token),
            json={"status": "action_taken", "manager_response": "Technician replaced heating coil."},
        ).json()["status"]
        == "action_taken"
    )
    # IDOR: another student cannot resolve someone else's issue (403).
    assert (
        client.post(
            f"/api/complaints/{cid}/resolve",
            headers=_auth_header(other_hs_token),
            json={"action": "confirm_resolve"},
        ).status_code
        == 403
    )
    # Follow-up reopens to open; confirm_resolve closes to resolved.
    fu = client.post(
        f"/api/complaints/{cid}/resolve",
        headers=_auth_header(hs_token),
        json={"action": "follow_up", "note": "Still slightly damp on rack 2"},
    )
    assert fu.status_code == 200 and fu.json()["status"] == "open"
    closed = client.post(
        f"/api/complaints/{cid}/resolve",
        headers=_auth_header(hs_token),
        json={"action": "confirm_resolve"},
    )
    assert closed.status_code == 200 and closed.json()["status"] == "resolved"

    # Overdue 7-day SLA auto-escalates and pins to top of manager queue.
    with session_factory() as db:
        old_c = Complaint(
            student_id=hs_resp.json()["id"],
            category="food_quality",
            severity="urgent",
            title="Stale breakfast bread",
            description="Bread served past expiry window eight days ago.",
            status="open",
            created_at=clock.now() - timedelta(days=8),
            updated_at=clock.now() - timedelta(days=8),
        )
        db.add(old_c)
        db.commit()
        old_cid = old_c.id

    mgr_list = client.get("/api/complaints", headers=_auth_header(mgr_token)).json()
    assert mgr_list[0]["id"] == old_cid
    assert mgr_list[0]["status"] == "escalated_overdue"
    assert mgr_list[0]["is_overdue"] is True
    assert len(mgr_list[0]["escalation_logs"]) == 1
    assert mgr_list[0]["escalation_logs"][0]["trigger_type"] == "auto_7day_sla"
    with session_factory() as db:
        assert (
            db.execute(
                select(ComplaintEscalationLog).where(ComplaintEscalationLog.complaint_id == old_cid)
            ).scalar_one()
            is not None
        )

    # 6. Manager PDF Export: RBAC, date validation, and valid PDF 1.4 bytes for all 3 report types.
    for non_mgr in (hs_token, ds_token):
        assert (
            client.get(
                "/api/manager/reports/export-pdf?report_type=meals_polls&from_date=2026-12-01&to_date=2026-12-20",
                headers=_auth_header(non_mgr),
            ).status_code
            == 403
        )
    assert (
        client.get(
            "/api/manager/reports/export-pdf?report_type=meals_polls&from_date=2026-12-25&to_date=2026-12-20",
            headers=_auth_header(mgr_token),
        ).status_code
        == 400
    )
    for rtype in ("meals_polls", "canteen_ledger", "issues_sla"):
        pdf_resp = client.get(
            f"/api/manager/reports/export-pdf?report_type={rtype}&from_date=2026-12-01&to_date=2026-12-20",
            headers=_auth_header(mgr_token),
        )
        assert pdf_resp.status_code == 200, f"{rtype}: {pdf_resp.text}"
        assert pdf_resp.headers["content-type"].startswith("application/pdf")
        assert pdf_resp.content.startswith(b"%PDF-1.4")
        assert b"%%EOF" in pdf_resp.content[-32:]


def test_manager_edit_reset_password_after_student_change_and_delete(
    env: dict[str, object],
) -> None:
    """Only managers can edit student details, override password even post-student change, and delete accounts."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    SessionLocal: sessionmaker[Session] = env["SessionLocal"]  # type: ignore[assignment]

    mgr_token, mgr_id = _register(
        client, "mgr-mgmt@platewise.test", role="manager", name="Chief Manager"
    )
    _, mgr2_id = _register(
        client, "mgr2-mgmt@platewise.test", role="manager", name="Second Manager"
    )
    stu_create = client.post(
        "/api/manager/users",
        headers=_auth_header(mgr_token),
        json={
            "student_id": "HS-9001",
            "name": "Original Student",
            "email": "orig.stu@platewise.test",
            "password": "InitPassword1",
            "role": "student",
            "hostel_block": "Block A",
            "room_no": "101",
            "phone": "+91 90000 11111",
            "diet_preference": "veg",
        },
    )
    assert stu_create.status_code == 201, stu_create.text
    stu_id = stu_create.json()["id"]

    other_create = client.post(
        "/api/manager/users",
        headers=_auth_header(mgr_token),
        json={
            "student_id": "DS-9002",
            "name": "Day Scholar User",
            "email": "ds.mgmt@platewise.test",
            "password": "DsPassword1",
            "role": "day_scholar",
            "initial_canteen_balance_paise": 25000,
        },
    )
    assert other_create.status_code == 201, other_create.text
    ds_id = other_create.json()["id"]

    stu_login = client.post(
        "/api/auth/login",
        json={"email": "orig.stu@platewise.test", "password": "InitPassword1"},
    )
    assert stu_login.status_code == 200
    stu_token = stu_login.json()["access_token"]

    ds_login = client.post(
        "/api/auth/login",
        json={"email": "ds.mgmt@platewise.test", "password": "DsPassword1"},
    )
    assert ds_login.status_code == 200
    ds_token = ds_login.json()["access_token"]

    # Create child data referencing the student (meal preference + credit_ledger row + complaint).
    meal = _create_meal(client, mgr_token, credit_value_paise=4500)
    skip_resp = client.post(
        f"/api/meals/{meal['id']}/preference",
        headers=_auth_header(stu_token),
        json={"status": "skipped", "skip_reason": "eating_out"},
    )
    assert skip_resp.status_code == 200 and skip_resp.json()["balance_paise"] == 4500

    cmp_resp = client.post(
        "/api/complaints",
        headers=_auth_header(stu_token),
        json={
            "category": "food_quality",
            "severity": "normal",
            "title": "Salt imbalance in dal",
            "description": "Dal served at lunch was too salty today.",
        },
    )
    assert cmp_resp.status_code == 201

    # RBAC: student and day scholar cannot edit, reset password, or delete anyone (including self).
    for caller_tok in (stu_token, ds_token):
        assert (
            client.patch(
                f"/api/manager/users/{stu_id}",
                headers=_auth_header(caller_tok),
                json={"name": "Hacked"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/manager/users/{stu_id}/reset-password",
                headers=_auth_header(caller_tok),
                json={"new_password": "HackedPassword1"},
            ).status_code
            == 403
        )
        assert (
            client.delete(
                f"/api/manager/users/{stu_id}",
                headers=_auth_header(caller_tok),
            ).status_code
            == 403
        )

    # Manager cannot edit/reset/delete self or another manager via this directory.
    assert (
        client.patch(
            f"/api/manager/users/{mgr_id}",
            headers=_auth_header(mgr_token),
            json={"name": "Renamed"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/manager/users/{mgr2_id}/reset-password",
            headers=_auth_header(mgr_token),
            json={"new_password": "ManagerReset1"},
        ).status_code
        == 403
    )
    assert (
        client.delete(f"/api/manager/users/{mgr_id}", headers=_auth_header(mgr_token)).status_code
        == 403
    )
    assert (
        client.delete(f"/api/manager/users/{mgr2_id}", headers=_auth_header(mgr_token)).status_code
        == 403
    )

    # Manager edits student details, clears optional field, and blocks duplicate email/ID.
    dup_email = client.patch(
        f"/api/manager/users/{stu_id}",
        headers=_auth_header(mgr_token),
        json={"email": "ds.mgmt@platewise.test"},
    )
    assert dup_email.status_code == 409

    upd_resp = client.patch(
        f"/api/manager/users/{stu_id}",
        headers=_auth_header(mgr_token),
        json={
            "student_id": "hs-9009",
            "name": "Updated Student",
            "email": "updated.stu@platewise.test",
            "hostel_block": "Block C",
            "room_no": "305",
            "phone": None,
            "diet_preference": "jain",
        },
    )
    assert upd_resp.status_code == 200, upd_resp.text
    upd = upd_resp.json()
    assert upd["student_id"] == "HS-9009"
    assert upd["name"] == "Updated Student"
    assert upd["email"] == "updated.stu@platewise.test"
    assert upd["hostel_block"] == "Block C"
    assert upd["room_no"] == "305"
    assert upd["phone"] is None
    assert upd["diet_preference"] == "jain"

    # Explicit null for required field fails with 422.
    assert (
        client.patch(
            f"/api/manager/users/{stu_id}",
            headers=_auth_header(mgr_token),
            json={"name": None},
        ).status_code
        == 422
    )

    # Student changes their own password first.
    self_pw = client.post(
        "/api/auth/change-password",
        headers=_auth_header(stu_token),
        json={
            "current_password": "InitPassword1",
            "new_password": "StudentChanged9",
            "confirm_new_password": "StudentChanged9",
        },
    )
    assert self_pw.status_code == 200
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "updated.stu@platewise.test", "password": "StudentChanged9"},
        ).status_code
        == 200
    )

    # Manager resets password unconditionally EVEN AFTER the student changed it.
    reset_resp = client.post(
        f"/api/manager/users/{stu_id}/reset-password",
        headers=_auth_header(mgr_token),
        json={
            "new_password": "ManagerOverride7",
            "confirm_new_password": "ManagerOverride7",
        },
    )
    assert reset_resp.status_code == 200, reset_resp.text

    # Old student-changed password no longer works; manager-set password works immediately.
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "updated.stu@platewise.test", "password": "StudentChanged9"},
        ).status_code
        == 401
    )
    new_stu_login = client.post(
        "/api/auth/login",
        json={"email": "updated.stu@platewise.test", "password": "ManagerOverride7"},
    )
    assert new_stu_login.status_code == 200
    # Old pre-reset token is immediately revoked (security fix C3).
    assert client.get("/api/notifications", headers=_auth_header(stu_token)).status_code == 401
    fresh_stu_token = new_stu_login.json()["access_token"]
    # Student received in-app notification without leaking password text.
    notifs = client.get("/api/notifications", headers=_auth_header(fresh_stu_token)).json()["items"]
    pw_notifs = [n for n in notifs if n["notif_type"] == "password_reset_by_manager"]
    assert len(pw_notifs) == 1
    assert "ManagerOverride7" not in pw_notifs[0]["message"]

    # Deleting student WITH positive balance is blocked (400) until balance is settled.
    del_stu_blocked = client.delete(f"/api/manager/users/{stu_id}", headers=_auth_header(mgr_token))
    assert del_stu_blocked.status_code == 400, del_stu_blocked.text
    with SessionLocal() as db:
        stu_bal = sum(
            db.execute(
                select(CreditLedger.delta_paise).where(CreditLedger.user_id == stu_id)
            ).scalars().all()
        )
        if stu_bal > 0:
            db.add(
                CreditLedger(
                    user_id=stu_id,
                    delta_paise=-stu_bal,
                    tx_type="guest_pass_debit",
                    note="Settlement before account deletion",
                )
            )
            db.commit()

    # Delete student WITH settled CreditLedger + Complaint + MealPreference rows.
    del_stu = client.delete(f"/api/manager/users/{stu_id}", headers=_auth_header(mgr_token))
    assert del_stu.status_code == 200, del_stu.text
    assert del_stu.json()["deleted_user_id"] == stu_id

    # Old student token and login immediately fail with 401; child rows cascaded cleanly.
    assert client.get("/api/auth/me", headers=_auth_header(stu_token)).status_code == 401
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "updated.stu@platewise.test", "password": "ManagerOverride7"},
        ).status_code
        == 401
    )
    with SessionLocal() as db:
        assert db.get(User, stu_id) is None
        assert db.execute(select(CreditLedger).where(CreditLedger.user_id == stu_id)).all() == []
        assert db.execute(select(Complaint).where(Complaint.student_id == stu_id)).all() == []

    # Deleting Day Scholar WITH positive canteen balance is blocked (400) until settled.
    del_ds_blocked = client.delete(f"/api/manager/users/{ds_id}", headers=_auth_header(mgr_token))
    assert del_ds_blocked.status_code == 400, del_ds_blocked.text
    with SessionLocal() as db:
        ds_row = db.get(User, ds_id)
        assert ds_row is not None
        ds_row.canteen_balance_paise = 0
        db.commit()

    # Delete Day Scholar WITH existing CanteenTransaction row.
    del_ds = client.delete(f"/api/manager/users/{ds_id}", headers=_auth_header(mgr_token))
    assert del_ds.status_code == 200, del_ds.text
    assert client.get("/api/auth/me", headers=_auth_header(ds_token)).status_code == 401
    with SessionLocal() as db:
        assert db.get(User, ds_id) is None
        assert (
            db.execute(
                select(CanteenTransaction).where(CanteenTransaction.user_id == ds_id)
            ).all()
            == []
        )

    # Deleting a missing user returns 404.
    assert client.delete(f"/api/manager/users/{stu_id}", headers=_auth_header(mgr_token)).status_code == 404


def test_prep_summary_includes_confirmed_and_unconfirmed_counts(env: dict[str, object]) -> None:
    """Prep summary exposes confirmed_eating_count, not_responded_count, and confirmed_plates_to_prepare."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    mgr_token, _ = _register(client, "mgr-prep@platewise.test", role="manager", name="Manager")
    s1_tok, _ = _register(client, "s1-prep@platewise.test", role="student", name="S1")
    s2_tok, _ = _register(client, "s2-prep@platewise.test", role="student", name="S2")
    _register(client, "s3-prep@platewise.test", role="student", name="S3")
    meal = _create_meal(client, mgr_token)

    assert client.post(f"/api/meals/{meal['id']}/preference", headers=_auth_header(s1_tok), json={"status": "eating"}).status_code == 200
    assert client.post(f"/api/meals/{meal['id']}/preference", headers=_auth_header(s2_tok), json={"status": "skipped"}).status_code == 200

    summary = client.get(
        f"/api/manager/prep-summary?meal_id={meal['id']}",
        headers=_auth_header(mgr_token),
    )
    assert summary.status_code == 200, summary.text
    data = summary.json()
    assert data["total_students"] == 3
    assert data["confirmed_eating_count"] == 1
    assert data["skipped_count"] == 1
    assert data["not_responded_count"] == 1
    assert data["confirmed_plates_to_prepare"] == 1
    assert data["plates_to_cook"] == 2
    assert data["confirmed_plates_to_prepare"] + data["not_responded_count"] == data["plates_to_cook"]


def test_short_pass_codes_and_manual_fallbacks(env: dict[str, object]) -> None:
    """Compact HMAC pass codes work for hostel & canteen QR/manual entry, and Student ID works at hostel counter only."""
    client: TestClient = env["client"]  # type: ignore[assignment]
    mgr_tok, _ = _register(client, "mgr-pc@platewise.test", role="manager", name="Manager")
    stu_tok, _ = _register(
        client,
        "stu-pc@platewise.test",
        role="student",
        name="Pass Student",
        student_id="HS-2026-777",
    )
    skip_tok, _ = _register(
        client,
        "skip-pc@platewise.test",
        role="student",
        name="Skip Student",
        student_id="HS-2026-778",
    )
    ds_tok, _ = _register(
        client,
        "ds-pc@platewise.test",
        role="day_scholar",
        name="Pass Scholar",
        student_id="DS-2026-779",
        canteen_balance_paise=20000,
    )

    m1 = _create_meal(client, mgr_tok, meal_date="2026-12-20", meal_type="lunch")
    m2 = _create_meal(
        client,
        mgr_tok,
        meal_date="2026-12-20",
        meal_type="dinner",
        starts_at="2026-12-20T14:30:00Z",
        ends_at="2026-12-20T16:30:00Z",
        cutoff_at="2026-12-20T11:30:00Z",
    )
    assert (
        client.post(
            f"/api/meals/{m1['id']}/preference",
            headers=_auth_header(skip_tok),
            json={"status": "skipped", "skip_reason": "fasting"},
        ).status_code
        == 200
    )

    # 1. Hostel Student receives unique 4-digit numeric pass_code (and retains JWT qr_token)
    upcoming = client.get("/api/meals/upcoming", headers=_auth_header(stu_tok)).json()
    m1_row = next(r for r in upcoming if r["id"] == m1["id"])
    m2_row = next(r for r in upcoming if r["id"] == m2["id"])
    assert m1_row["pass_code"].isdigit() and len(m1_row["pass_code"]) == 4
    assert m2_row["pass_code"].isdigit() and len(m2_row["pass_code"]) == 4
    assert m1_row["pass_code"] != m2_row["pass_code"]
    assert m1_row["qr_token"].count(".") == 2

    # Wrong-meal 4-digit code is rejected; nonexistent 4-digit code is rejected
    assert (
        client.post(
            "/api/manager/checkin/verify",
            headers=_auth_header(mgr_tok),
            json={"meal_id": m1["id"], "qr_payload": m2_row["pass_code"]},
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/manager/checkin/verify",
            headers=_auth_header(mgr_tok),
            json={"meal_id": m1["id"], "qr_payload": "PM-999-AAAAAA"},
        ).status_code
        == 400
    )

    # Space-separated 4-digit code verifies cleanly, auto-marks attendance, and blocks reuse
    messy_pm = f"{m1_row['pass_code'][:2]} {m1_row['pass_code'][2:]}"
    ok = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_tok),
        json={"meal_id": m1["id"], "qr_payload": messy_pm},
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["outcome"] == "VERIFIED" and ok.json()["allowed"] is True
    assert ok.json()["attendance_marked"] is True
    assert ok.json()["bill_updated"] is True

    dup = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_tok),
        json={"meal_id": m1["id"], "qr_payload": m1_row["pass_code"]},
    )
    assert dup.status_code == 200 and dup.json()["outcome"] == "DUPLICATE_SCAN"

    # Student ID fallback works at Hostel counter (including opted-out block!)
    ok_sid = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_tok),
        json={"meal_id": m2["id"], "qr_payload": "hs-2026-777"},
    )
    assert ok_sid.status_code == 200 and ok_sid.json()["outcome"] == "VERIFIED"

    blocked_sid = client.post(
        "/api/manager/checkin/verify",
        headers=_auth_header(mgr_tok),
        json={"meal_id": m1["id"], "qr_payload": "HS-2026-778"},
    )
    assert blocked_sid.status_code == 200 and blocked_sid.json()["outcome"] == "OPTED_OUT_BLOCK"

    # Garbage code still rejected
    assert (
        client.post(
            "/api/manager/checkin/verify",
            headers=_auth_header(mgr_tok),
            json={"meal_id": m1["id"], "qr_payload": "INVALID-999"},
        ).status_code
        == 400
    )

    # 2. Day Scholar Canteen 4-digit code works, auto-rotates after every scan, and raw DS- ID is blocked
    cp_view = client.get("/api/canteen/pass", headers=_auth_header(ds_tok)).json()
    old_cp = cp_view["pass_code"]
    assert old_cp.isdigit() and len(old_cp) == 4

    # Raw Student ID MUST NOT allow debiting canteen wallet
    assert (
        client.post(
            "/api/manager/canteen/redeem",
            headers=_auth_header(mgr_tok),
            json={"code": "DS-2026-779", "amount_paise": 5000},
        ).status_code
        == 400
    )

    # Space-separated 4-digit code charges cleanly, auto-rotates code, and updates bill
    chg = client.post(
        "/api/manager/canteen/redeem",
        headers=_auth_header(mgr_tok),
        json={"code": f"{old_cp[:2]} {old_cp[2:]}", "amount_paise": 5000},
    )
    assert chg.status_code == 200, chg.text
    assert chg.json()["balance_after_paise"] == 15000
    assert chg.json()["code_rotated"] is True
    assert chg.json()["bill_updated"] is True

    # Old 4-digit code is immediately retired and cannot be reused
    assert (
        client.post(
            "/api/manager/canteen/redeem",
            headers=_auth_header(mgr_tok),
            json={"code": old_cp, "amount_paise": 2000},
        ).status_code
        == 400
    )

    # Student fetches fresh auto-rotated 4-digit code (guaranteed different from old_cp)
    after_scan_view = client.get("/api/canteen/pass", headers=_auth_header(ds_tok)).json()
    mid_cp = after_scan_view["pass_code"]
    assert mid_cp.isdigit() and len(mid_cp) == 4 and mid_cp != old_cp

    # Manual Rotate QR also invalidates mid_cp and issues a fresh working 4-digit code
    rot = client.post("/api/canteen/rotate-qr", headers=_auth_header(ds_tok)).json()
    new_cp = rot["pass_code"]
    assert new_cp.isdigit() and len(new_cp) == 4 and new_cp not in (old_cp, mid_cp)
    assert (
        client.post(
            "/api/manager/canteen/redeem",
            headers=_auth_header(mgr_tok),
            json={"code": mid_cp, "amount_paise": 2000},
        ).status_code
        == 400
    )
    chg2 = client.post(
        "/api/manager/canteen/redeem",
        headers=_auth_header(mgr_tok),
        json={"code": new_cp, "amount_paise": 2000},
    )
    assert chg2.status_code == 200 and chg2.json()["balance_after_paise"] == 13000
