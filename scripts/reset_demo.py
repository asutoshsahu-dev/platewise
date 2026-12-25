#!/usr/bin/env python3
"""Safe, explicit, repeatable fresh-start reset & HR demo seed CLI for PlateWise.

Usage:
  Preview (dry-run, no writes):
    backend\\.venv\\Scripts\\python.exe scripts/reset_demo.py

  Execute against DATABASE_URL / POSTGRES_URL (or --database-url):
    backend\\.venv\\Scripts\\python.exe scripts/reset_demo.py --yes

Safety guarantees:
  - Never runs automatically on app startup or page load.
  - Requires explicit `--yes` flag before deleting or writing any rows.
  - Prints only dialect/host/database name (never passwords or full secret URLs).
  - Uses TRUNCATE ... RESTART IDENTITY CASCADE on PostgreSQL and DELETE +
    sqlite_sequence reset on SQLite so auto-increment ticket IDs restart at 1.
  - Preserves schema, constraints, indexes, menu presets, IST schedules, and rates.
"""

from __future__ import annotations

import argparse
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import inspect, select, text  # noqa: E402
from sqlalchemy.engine import Engine  # noqa: E402
from sqlalchemy.orm import Session, sessionmaker  # noqa: E402

from app.auth import hash_password  # noqa: E402
from app.database import (  # noqa: E402
    Base,
    DEFAULT_DATABASE_URL,
    _normalize_database_url,
    create_db_engine,
    init_db,
)
from app.menu_presets import get_preset_slot  # noqa: E402
from app.models import (  # noqa: E402
    CreditLedger,
    EscalationSettings,
    Meal,
    User,
)
from app.schedules import MEAL_SLOT_ORDER, get_meal_window_utc, ist_today  # noqa: E402

DEMO_ACCOUNTS = (
    {
        "student_id": "HS-DEMO-01",
        "email": "hostel@platewise.demo",
        "password": os.getenv("PLATEWISE_DEMO_HOSTEL_PASSWORD", "Hostel@123"),
        "name": "Demo Student",
        "role": "student",
        "hostel_block": "Block A",
        "room_no": "204",
        "phone": "+91 00000 00001",
        "diet_preference": "veg",
        "canteen_balance_paise": 0,
        "opening_wallet_paise": 50000,
    },
    {
        "student_id": "DS-DEMO-01",
        "email": "dayscholar@platewise.demo",
        "password": os.getenv("PLATEWISE_DEMO_SCHOLAR_PASSWORD", "Scholar@123"),
        "name": "Demo Scholar",
        "role": "day_scholar",
        "hostel_block": None,
        "room_no": None,
        "phone": "+91 00000 00002",
        "diet_preference": "veg",
        "canteen_balance_paise": 50000,
        "opening_wallet_paise": 0,
    },
    {
        "student_id": "MGR-DEMO-01",
        "email": "manager@platewise.demo",
        "password": os.getenv("PLATEWISE_DEMO_MANAGER_PASSWORD", "Manager@123"),
        "name": "Demo Manager",
        "role": "manager",
        "hostel_block": "Main Hostel Mess",
        "room_no": None,
        "phone": "+91 00000 00099",
        "diet_preference": None,
        "canteen_balance_paise": 0,
        "opening_wallet_paise": 0,
    },
    {
        "student_id": "DEAN-DEMO-01",
        "email": "dean@platewise.demo",
        "password": os.getenv("PLATEWISE_DEMO_DEAN_PASSWORD", "Dean@123"),
        "name": "Demo Dean",
        "role": "dean",
        "hostel_block": "Office of the Dean",
        "room_no": None,
        "phone": "+91 00000 00000",
        "diet_preference": None,
        "canteen_balance_paise": 0,
        "opening_wallet_paise": 0,
    },
)

TRANSACTIONAL_EMPTY_TABLES = (
    "meal_preferences",
    "guest_passes",
    "meal_checkins",
    "meal_transfers",
    "surplus_alerts",
    "waste_logs",
    "meal_polls",
    "meal_poll_options",
    "meal_poll_votes",
    "special_requests",
    "notifications",
    "complaints",
    "missed_meal_care_requests",
    "wallet_topups",
    "meal_confirmation_nudges",
    "complaint_escalation_logs",
    "canteen_shared_passes",
    "canteen_transactions",
)


def _load_env_file_if_present(env_path: Path) -> None:
    """Populate os.environ from a local dotenv file without overriding existing vars."""
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


def _describe_target(raw_url: str) -> str:
    """Return non-secret target summary (dialect + host/path only)."""
    normalized = _normalize_database_url(raw_url)
    if normalized.startswith("sqlite"):
        return normalized
    parsed = urlsplit(normalized)
    host = parsed.hostname or "unknown-host"
    db_name = parsed.path.lstrip("/") or "unknown-db"
    return f"{parsed.scheme}://{host}/{db_name}"


def _read_counts(eng: Engine) -> dict[str, int]:
    counts: dict[str, int] = {}
    with eng.connect() as conn:
        existing = set(inspect(conn).get_table_names())
        for table in Base.metadata.sorted_tables:
            if table.name not in existing:
                continue
            counts[table.name] = int(
                conn.execute(text(f'SELECT COUNT(*) FROM "{table.name}"')).scalar_one()
            )
    return counts


def _wipe_all_tables(eng: Engine) -> None:
    """Atomically clear every application table and reset ID sequences to 1."""
    table_names = [t.name for t in reversed(Base.metadata.sorted_tables)]
    with eng.begin() as conn:
        if eng.dialect.name == "postgresql":
            quoted = ", ".join(f'"{name}"' for name in table_names)
            conn.execute(text(f"TRUNCATE TABLE {quoted} RESTART IDENTITY CASCADE"))
        elif eng.dialect.name == "sqlite":
            conn.execute(text("PRAGMA foreign_keys = OFF"))
            try:
                for name in table_names:
                    conn.execute(text(f'DELETE FROM "{name}"'))
                has_seq = conn.execute(
                    text("SELECT name FROM sqlite_master WHERE type='table' AND name='sqlite_sequence'")
                ).first()
                if has_seq is not None:
                    conn.execute(text("DELETE FROM sqlite_sequence"))
            finally:
                conn.execute(text("PRAGMA foreign_keys = ON"))
        else:
            for name in table_names:
                conn.execute(text(f'DELETE FROM "{name}"'))


def _seed_demo_state(db: Session, now_utc: datetime) -> None:
    """Seed singleton settings, 3 HR demo accounts, and 7-day Odisha Regular Menu."""
    db.add(
        EscalationSettings(
            id=1,
            chief_warden_name="Chief Warden (Demo Placeholder)",
            chief_warden_phone="+91 00000 00000",
            chief_warden_email="warden-demo@example.invalid",
            campus_doctor_name="Campus Infirmary (Demo Placeholder)",
            campus_doctor_phone="+91 00000 00000",
            campus_doctor_email="infirmary-demo@example.invalid",
            infirmary_location="Demo Infirmary · Block B Ground Floor",
            portal_name="Food Supplies & Consumer Welfare Department (FS&CW), Government of Odisha",
            portal_url="https://food.odisha.gov.in",
            escalation_hours=24,
            mess_name="Main Hostel Mess",
            default_pickup_gate="Dining Hall Gate 1",
            notify_7day_escalations=True,
            notify_new_complaints=True,
            notify_topup_requests=True,
            updated_at=now_utc,
        )
    )

    existing_user_cols = {c["name"] for c in inspect(db.get_bind()).get_columns("users")}
    has_legacy_is_demo = "is_demo" in existing_user_cols

    for spec in DEMO_ACCOUNTS:
        if has_legacy_is_demo:
            # Older PlateWise databases may still carry a NOT NULL users.is_demo column.
            db.execute(
                text(
                    'INSERT INTO "users" ('
                    "student_id, name, email, password_hash, role, hostel_block, room_no, "
                    "phone, diet_preference, canteen_balance_paise, canteen_frozen, "
                    "canteen_qr_version, must_change_password, token_version, is_demo, created_at"
                    ") VALUES ("
                    ":student_id, :name, :email, :password_hash, :role, :hostel_block, :room_no, "
                    ":phone, :diet_preference, :canteen_balance_paise, :canteen_frozen, "
                    ":canteen_qr_version, :must_change_password, :token_version, :is_demo, :created_at"
                    ")"
                ),
                {
                    "student_id": spec["student_id"],
                    "name": spec["name"],
                    "email": spec["email"],
                    "password_hash": hash_password(spec["password"]),
                    "role": spec["role"],
                    "hostel_block": spec["hostel_block"],
                    "room_no": spec["room_no"],
                    "phone": spec["phone"],
                    "diet_preference": spec["diet_preference"],
                    "canteen_balance_paise": spec["canteen_balance_paise"],
                    "canteen_frozen": False,
                    "canteen_qr_version": 1,
                    "must_change_password": False,
                    "token_version": 1,
                    "is_demo": True,
                    "created_at": now_utc,
                },
            )
            user = db.execute(select(User).where(User.email == spec["email"])).scalar_one()
        else:
            user = User(
                student_id=spec["student_id"],
                name=spec["name"],
                email=spec["email"],
                password_hash=hash_password(spec["password"]),
                role=spec["role"],
                hostel_block=spec["hostel_block"],
                room_no=spec["room_no"],
                phone=spec["phone"],
                diet_preference=spec["diet_preference"],
                canteen_balance_paise=spec["canteen_balance_paise"],
                canteen_frozen=False,
                canteen_qr_version=1,
                must_change_password=False,
                token_version=1,
                created_at=now_utc,
            )
            db.add(user)
            db.flush()

        # Hostel Student balance is derived strictly from SUM(credit_ledger.delta_paise),
        # so seed a single opening balance entry (zero fake wallet_topups request rows).
        if spec["opening_wallet_paise"] > 0:
            db.add(
                CreditLedger(
                    user_id=user.id,
                    meal_id=None,
                    delta_paise=spec["opening_wallet_paise"],
                    tx_type="wallet_topup",
                    note="Opening demo balance",
                    actor_label="System",
                    previous_balance_paise=0,
                    new_balance_paise=spec["opening_wallet_paise"],
                    created_at=now_utc,
                )
            )

    # Seed clean upcoming 7-day Odisha Regular Menu (28 slots, zero logs/votes/skips).
    today = ist_today(now_utc)
    for offset in range(7):
        meal_day = today + timedelta(days=offset)
        for meal_type in MEAL_SLOT_ORDER:
            mw = get_meal_window_utc(meal_day, meal_type)
            preset = get_preset_slot(meal_day, meal_type, "normal")
            db.add(
                Meal(
                    meal_date=meal_day,
                    meal_type=meal_type,
                    menu_items=preset.menu_items,
                    starts_at=mw.starts_at,
                    ends_at=mw.ends_at,
                    cutoff_at=mw.cutoff_at,
                    credit_value_paise=mw.credit_value_paise,
                    guest_price_paise=mw.guest_price_paise,
                    day_tag="normal",
                    dietary_options=preset.dietary_options,
                    is_poll_slot=preset.is_poll_slot,
                )
            )


def _verify_clean_state(eng: Engine) -> dict[str, int]:
    counts = _read_counts(eng)
    assert counts.get("users") == 4, f"Expected 4 users, got {counts.get('users')}"
    assert counts.get("meals") == 28, f"Expected 28 upcoming menu slots, got {counts.get('meals')}"
    assert counts.get("escalation_settings") == 1, "Expected 1 escalation_settings row"
    assert counts.get("credit_ledger") == 1, f"Expected 1 opening ledger entry, got {counts.get('credit_ledger')}"
    for tbl in TRANSACTIONAL_EMPTY_TABLES:
        assert counts.get(tbl, 0) == 0, f"Expected 0 rows in {tbl}, got {counts.get(tbl)}"

    SessionCheck = sessionmaker(bind=eng, autoflush=False, autocommit=False)
    with SessionCheck() as db:
        hs = db.execute(select(User).where(User.student_id == "HS-DEMO-01")).scalar_one()
        ds = db.execute(select(User).where(User.student_id == "DS-DEMO-01")).scalar_one()
        mgr = db.execute(select(User).where(User.student_id == "MGR-DEMO-01")).scalar_one()
        dean = db.execute(select(User).where(User.student_id == "DEAN-DEMO-01")).scalar_one()
        assert hs.role == "student" and not hs.must_change_password and not hs.canteen_frozen
        assert ds.role == "day_scholar" and ds.canteen_balance_paise == 50000 and not ds.canteen_frozen
        assert mgr.role == "manager" and not mgr.must_change_password
        assert dean.role == "dean" and not dean.must_change_password and not dean.canteen_frozen
        hs_sum = db.execute(
            text('SELECT COALESCE(SUM(delta_paise), 0) FROM "credit_ledger" WHERE user_id = :uid'),
            {"uid": hs.id},
        ).scalar_one()
        assert int(hs_sum) == 50000, f"Expected HS-DEMO-01 balance 50000 paise, got {hs_sum}"
    return counts


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Reset PlateWise database to a clean HR/demo fresh start."
    )
    parser.add_argument(
        "--database-url",
        default=None,
        help="Explicit SQLAlchemy/Postgres/SQLite URL (overrides DATABASE_URL env var).",
    )
    parser.add_argument(
        "--env-file",
        default=None,
        help="Optional dotenv file to load DATABASE_URL/POSTGRES_URL from.",
    )
    parser.add_argument(
        "--yes",
        action="store_true",
        help="Required confirmation flag to execute destructive truncate & reseed.",
    )
    args = parser.parse_args()

    if args.env_file:
        _load_env_file_if_present(Path(args.env_file))

    raw_url = (
        args.database_url
        or os.getenv("DATABASE_URL")
        or os.getenv("POSTGRES_URL")
        or DEFAULT_DATABASE_URL
    )
    target = _describe_target(raw_url)
    print(f"Target database: {target}")

    eng = create_db_engine(raw_url)
    try:
        init_db(eng)
        before_counts = _read_counts(eng)
        non_empty = {k: v for k, v in before_counts.items() if v > 0}
        print(f"Current non-empty tables: {non_empty or '(all empty)'}")

        if not args.yes:
            print(
                "\nDRY RUN ONLY — no rows were modified.\n"
                "Re-run with `--yes` to truncate all tables, reset sequences to 1, "
                "and seed the 4 clean demo accounts + 7-day Odisha Regular Menu."
            )
            return 0

        now_utc = datetime.now(timezone.utc)
        _wipe_all_tables(eng)
        SessionLocal = sessionmaker(bind=eng, autoflush=False, autocommit=False, expire_on_commit=False)
        with SessionLocal() as db:
            _seed_demo_state(db, now_utc)
            db.commit()

        after_counts = _verify_clean_state(eng)
        kept = {k: v for k, v in after_counts.items() if v > 0}
        print(f"\nReset & verification COMPLETE. Non-empty tables: {kept}")
        print("Seeded accounts:")
        for spec in DEMO_ACCOUNTS:
            print(f"  - {spec['role']:11s} | {spec['student_id']} | {spec['email']}")
        return 0
    finally:
        eng.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
