"""Database engine, session factory, and UTC-safe column helpers."""

from __future__ import annotations

import os
import time
from collections.abc import Generator
from datetime import datetime, timezone
from typing import Any

from fastapi import Depends
from sqlalchemy import DateTime, Engine, create_engine, event, func, inspect, select, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.types import TypeDecorator

DEFAULT_DATABASE_URL = "sqlite:///./platewise.db"


class Base(DeclarativeBase):
    """Declarative base for all PlateWise ORM models."""


class UTCDateTime(TypeDecorator[datetime]):
    """Store timestamps in UTC and always read back timezone-aware UTC datetimes.

    PostgreSQL stores native TIMESTAMPTZ values. SQLite strips tzinfo on readback,
    so this decorator guarantees `now_utc < meal.cutoff_at` never hits naive/aware
    comparison bugs or local-timezone drift.
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Any) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)

    def process_result_value(self, value: datetime | None, dialect: Any) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)


def ensure_utc(dt: datetime) -> datetime:
    """Normalize a datetime to timezone-aware UTC."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def utc_now_default() -> datetime:
    """Pure zero-arg UTC default factory for SQLAlchemy column defaults."""
    return datetime.now(timezone.utc)


_PG_CLOCK_TTL_SECONDS = 60.0
_pg_clock_cache: dict[str, tuple[float, float]] = {}


def get_db_utc_now(db: Session, *, force_fresh: bool = False) -> datetime:
    """Return authoritative UTC time from PostgreSQL NOW(), cached 60s to avoid per-GET round-trips."""
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        cache_key = str(bind.url)
        now_mono = time.monotonic()
        if not force_fresh:
            cached = _pg_clock_cache.get(cache_key)
            if cached is not None and (now_mono - cached[0]) < _PG_CLOCK_TTL_SECONDS:
                return datetime.fromtimestamp(time.time() + cached[1], tz=timezone.utc)
        db_now = ensure_utc(db.execute(select(func.now())).scalar_one())
        offset = db_now.timestamp() - time.time()
        _pg_clock_cache[cache_key] = (now_mono, offset)
        return db_now
    return datetime.now(timezone.utc)


def _normalize_database_url(database_url: str) -> str:
    """Normalize Postgres URLs to SQLAlchemy's psycopg v3 dialect."""
    normalized = database_url.strip()
    if normalized.startswith("postgres://"):
        return "postgresql+psycopg://" + normalized[len("postgres://") :]
    if normalized.startswith("postgresql://"):
        return "postgresql+psycopg://" + normalized[len("postgresql://") :]
    return normalized


def create_db_engine(database_url: str) -> Engine:
    """Create a configured SQLAlchemy engine for PostgreSQL or SQLite."""
    database_url = _normalize_database_url(database_url)
    is_sqlite = database_url.startswith("sqlite")
    is_psycopg = database_url.startswith("postgresql+psycopg")
    connect_args: dict[str, Any] = {}
    if is_sqlite:
        connect_args["check_same_thread"] = False
        connect_args["timeout"] = 30.0
        # Disable implicit pysqlite BEGIN so our listener can emit BEGIN IMMEDIATE,
        # ensuring write locks are acquired before read-modify-write ledger checks.
        connect_args["isolation_level"] = None
    elif is_psycopg:
        # Disable server-side prepared statements for PgBouncer transaction pooling (e.g. Neon),
        # and fail fast on stalled cold-start TCP handshakes instead of hanging past the UI timeout.
        connect_args["prepare_threshold"] = None
        connect_args["connect_timeout"] = 10

    engine_kwargs: dict[str, Any] = {
        "connect_args": connect_args,
        "pool_pre_ping": not is_sqlite,
        "future": True,
    }
    if not is_sqlite and os.getenv("VERCEL"):
        engine_kwargs["pool_size"] = 3
        engine_kwargs["max_overflow"] = 2
        engine_kwargs["pool_recycle"] = 180
        engine_kwargs["pool_timeout"] = 10

    engine = create_engine(database_url, **engine_kwargs)

    if is_sqlite:
        @event.listens_for(engine, "connect")
        def _set_sqlite_pragmas(dbapi_connection: Any, _connection_record: Any) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA busy_timeout=30000")
            if ":memory:" not in database_url and "mode=memory" not in database_url:
                cursor.execute("PRAGMA journal_mode=WAL")
            cursor.close()

        @event.listens_for(engine, "begin")
        def _sqlite_begin_immediate(conn: Any) -> None:
            conn.exec_driver_sql("BEGIN IMMEDIATE")

    return engine


DATABASE_URL = _normalize_database_url(
    os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL") or DEFAULT_DATABASE_URL
)
engine = create_db_engine(DATABASE_URL)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def _ensure_compat_columns(target_engine: Engine) -> None:
    """Idempotently add new nullable/defaulted columns on existing SQLite or Postgres DBs."""
    is_sqlite = target_engine.dialect.name == "sqlite"
    bool_false = "0" if is_sqlite else "FALSE"
    bool_true = "1" if is_sqlite else "TRUE"
    compat_specs = (
        ("users", "must_change_password", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
        ("users", "token_version", "INTEGER NOT NULL DEFAULT 1"),
        ("credit_ledger", "actor_label", "VARCHAR(60)"),
        ("credit_ledger", "previous_balance_paise", "INTEGER"),
        ("credit_ledger", "new_balance_paise", "INTEGER"),
        ("canteen_transactions", "previous_balance_paise", "INTEGER"),
        ("canteen_transactions", "actor_label", "VARCHAR(60)"),
        ("meals", "allergens", "VARCHAR(120)"),
        ("meals", "is_poll_slot", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
        ("surplus_alerts", "food_safety_checked", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
        ("surplus_alerts", "handover_note", "TEXT"),
        ("complaints", "resolution_rating", "INTEGER"),
        ("meal_polls", "auto_apply_winner", f"BOOLEAN NOT NULL DEFAULT {bool_true}"),
        ("meal_polls", "applied_to_menu", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
        ("meal_polls", "closed_early", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
        ("meal_polls", "poll_kind", "VARCHAR(20) NOT NULL DEFAULT 'slot'"),
        ("meal_polls", "is_flex_slot", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
        ("meal_poll_options", "diet_tag", "VARCHAR(20)"),
        ("escalation_settings", "mess_name", "VARCHAR(120) NOT NULL DEFAULT 'Main Hostel Mess'"),
        ("escalation_settings", "default_pickup_gate", "VARCHAR(160) NOT NULL DEFAULT 'Dining Hall Gate 1'"),
        ("escalation_settings", "notify_7day_escalations", f"BOOLEAN NOT NULL DEFAULT {bool_true}"),
        ("escalation_settings", "notify_new_complaints", f"BOOLEAN NOT NULL DEFAULT {bool_true}"),
        ("escalation_settings", "notify_topup_requests", f"BOOLEAN NOT NULL DEFAULT {bool_true}"),
    )
    with target_engine.begin() as conn:
        insp = inspect(conn)
        table_names = set(insp.get_table_names())
        for table, column, ddl in compat_specs:
            if table not in table_names:
                continue
            existing_cols = {c["name"] for c in insp.get_columns(table)}
            if column in existing_cols:
                continue
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))
        if not is_sqlite and "meals" in table_names:
            conn.execute(text("ALTER TABLE meals DROP CONSTRAINT IF EXISTS ck_meals_day_tag"))
            conn.execute(
                text(
                    "ALTER TABLE meals ADD CONSTRAINT ck_meals_day_tag "
                    "CHECK (day_tag IN ('normal', 'exam_week', 'festive_special', 'campus_special', 'holiday'))"
                )
            )
        if not is_sqlite and "users" in table_names:
            conn.execute(text("ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_users_role"))
            conn.execute(
                text(
                    "ALTER TABLE users ADD CONSTRAINT ck_users_role "
                    "CHECK (role IN ('student', 'day_scholar', 'manager', 'dean'))"
                )
            )


_REQUIRED_COMPAT_COLUMNS: tuple[tuple[str, str], ...] = (
    ("users", "must_change_password"),
    ("users", "token_version"),
    ("credit_ledger", "actor_label"),
    ("credit_ledger", "previous_balance_paise"),
    ("credit_ledger", "new_balance_paise"),
    ("canteen_transactions", "previous_balance_paise"),
    ("canteen_transactions", "actor_label"),
    ("meals", "allergens"),
    ("meals", "is_poll_slot"),
    ("surplus_alerts", "food_safety_checked"),
    ("surplus_alerts", "handover_note"),
    ("complaints", "resolution_rating"),
    ("meal_polls", "auto_apply_winner"),
    ("meal_polls", "applied_to_menu"),
    ("meal_polls", "closed_early"),
    ("meal_polls", "poll_kind"),
    ("meal_polls", "is_flex_slot"),
    ("meal_poll_options", "diet_tag"),
    ("escalation_settings", "mess_name"),
    ("escalation_settings", "default_pickup_gate"),
    ("escalation_settings", "notify_7day_escalations"),
    ("escalation_settings", "notify_new_complaints"),
    ("escalation_settings", "notify_topup_requests"),
)


_PERF_INDEX_DDL: tuple[tuple[str, str], ...] = (
    ("ix_users_role", 'CREATE INDEX IF NOT EXISTS ix_users_role ON "users" (role)'),
    ("ix_waste_logs_created", 'CREATE INDEX IF NOT EXISTS ix_waste_logs_created ON "waste_logs" (created_at)'),
    ("ix_meal_polls_status_date", 'CREATE INDEX IF NOT EXISTS ix_meal_polls_status_date ON "meal_polls" (status, meal_date)'),
    (
        "ix_special_requests_status_date",
        'CREATE INDEX IF NOT EXISTS ix_special_requests_status_date ON "special_requests" (status, meal_date)',
    ),
    (
        "ix_notifications_user_read_created",
        'CREATE INDEX IF NOT EXISTS ix_notifications_user_read_created ON "notifications" (user_id, is_read, created_at)',
    ),
    (
        "ix_complaints_status_created",
        'CREATE INDEX IF NOT EXISTS ix_complaints_status_created ON "complaints" (status, created_at)',
    ),
    (
        "ix_wallet_topups_status_created",
        'CREATE INDEX IF NOT EXISTS ix_wallet_topups_status_created ON "wallet_topups" (status, created_at)',
    ),
    (
        "ix_canteen_shared_status_expires",
        'CREATE INDEX IF NOT EXISTS ix_canteen_shared_status_expires ON "canteen_shared_passes" (status, expires_at)',
    ),
    (
        "ix_admin_audit_logs_created",
        'CREATE INDEX IF NOT EXISTS ix_admin_audit_logs_created ON "admin_audit_logs" (created_at)',
    ),
    (
        "ix_meal_ratings_created",
        'CREATE INDEX IF NOT EXISTS ix_meal_ratings_created ON "meal_ratings" (created_at)',
    ),
    (
        "ix_hygiene_logs_date",
        'CREATE INDEX IF NOT EXISTS ix_hygiene_logs_date ON "hygiene_logs" (log_date)',
    ),
)


def _ensure_perf_indexes(target_engine: Engine) -> None:
    """Idempotently create composite performance indexes on existing SQLite or Postgres DBs."""
    with target_engine.begin() as conn:
        existing_tables = set(inspect(conn).get_table_names())
        for idx_name, ddl in _PERF_INDEX_DDL:
            target_table = ddl.split(' ON "', 1)[1].split('"', 1)[0]
            if target_table not in existing_tables:
                continue
            conn.execute(text(ddl))


def _schema_is_current(target_engine: Engine) -> bool:
    """Single round-trip schema guard to avoid repeated metadata checks on cold serverless starts."""
    try:
        with target_engine.connect() as conn:
            if target_engine.dialect.name == "postgresql":
                rows = conn.execute(
                    text(
                        "SELECT table_name, column_name FROM information_schema.columns "
                        "WHERE table_schema = current_schema() AND table_name IN ("
                        "'users', 'credit_ledger', 'canteen_transactions', 'meals', "
                        "'surplus_alerts', 'complaints', 'meal_polls', 'meal_poll_options', "
                        "'escalation_settings', 'admin_audit_logs', 'meal_ratings', "
                        "'ingredients', 'inventory_transactions', 'hygiene_logs', "
                        "'dean_notification_preferences', 'issued_pass_codes', 'monthly_bills')"
                    )
                ).all()
                present = {(str(t), str(c)) for t, c in rows}
                if not all(pair in present for pair in _REQUIRED_COMPAT_COLUMNS):
                    return False
                present_tables = {t for t, _ in present}
                required_tables = {
                    "admin_audit_logs",
                    "meal_ratings",
                    "ingredients",
                    "inventory_transactions",
                    "hygiene_logs",
                    "dean_notification_preferences",
                    "issued_pass_codes",
                    "monthly_bills",
                }
                if not required_tables.issubset(present_tables):
                    return False
                idx_rows = conn.execute(
                    text(
                        "SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() "
                        "AND indexname = 'ix_hygiene_logs_date'"
                    )
                ).first()
                return idx_rows is not None
            conn.execute(text("SELECT must_change_password, token_version FROM users LIMIT 0"))
            conn.execute(
                text(
                    "SELECT actor_label, previous_balance_paise, new_balance_paise "
                    "FROM credit_ledger LIMIT 0"
                )
            )
            conn.execute(
                text("SELECT previous_balance_paise, actor_label FROM canteen_transactions LIMIT 0")
            )
            conn.execute(text("SELECT allergens, is_poll_slot FROM meals LIMIT 0"))
            conn.execute(text("SELECT food_safety_checked, handover_note FROM surplus_alerts LIMIT 0"))
            conn.execute(text("SELECT resolution_rating FROM complaints LIMIT 0"))
            conn.execute(text("SELECT id FROM admin_audit_logs LIMIT 0"))
            conn.execute(text("SELECT id FROM meal_ratings LIMIT 0"))
            conn.execute(text("SELECT id FROM ingredients LIMIT 0"))
            conn.execute(text("SELECT id FROM inventory_transactions LIMIT 0"))
            conn.execute(text("SELECT id FROM hygiene_logs LIMIT 0"))
            conn.execute(text("SELECT user_id FROM dean_notification_preferences LIMIT 0"))
            conn.execute(text("SELECT active_code FROM issued_pass_codes LIMIT 0"))
            conn.execute(text("SELECT bill_month FROM monthly_bills LIMIT 0"))
            conn.execute(
                text(
                    "SELECT auto_apply_winner, applied_to_menu, closed_early, poll_kind, is_flex_slot "
                    "FROM meal_polls LIMIT 0"
                )
            )
            conn.execute(text("SELECT diet_tag FROM meal_poll_options LIMIT 0"))
            conn.execute(
                text(
                    "SELECT mess_name, default_pickup_gate, notify_7day_escalations, "
                    "notify_new_complaints, notify_topup_requests FROM escalation_settings LIMIT 0"
                )
            )
            sqlite_idx = conn.execute(
                text(
                    "SELECT name FROM sqlite_master WHERE type='index' "
                    "AND name='ix_hygiene_logs_date'"
                )
            ).first()
            return sqlite_idx is not None
        return True
    except Exception:
        return False


def init_db(target_engine: Engine | None = None) -> None:
    """Create all tables defined on Base metadata and add compatible new columns."""
    # Import models so metadata is populated before create_all.
    from . import models  # noqa: F401

    eng = target_engine or engine
    if _schema_is_current(eng):
        return
    Base.metadata.create_all(bind=eng)
    _ensure_compat_columns(eng)
    _ensure_perf_indexes(eng)


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a database session with rollback safety."""
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def get_utc_now(db: Session = Depends(get_db)) -> datetime:
    """FastAPI dependency returning authoritative UTC time (DB NOW() on Postgres)."""
    return get_db_utc_now(db)
