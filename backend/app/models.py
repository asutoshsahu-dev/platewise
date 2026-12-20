"""SQLAlchemy ORM models matching PlateWise Blueprint Section 4."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    event,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base, UTCDateTime, get_utc_now

VALID_ROLES = ("student", "manager")
VALID_MEAL_TYPES = ("breakfast", "lunch", "snacks", "dinner")
VALID_DAY_TAGS = ("normal", "exam_week", "holiday")
VALID_PREFERENCE_STATUSES = ("eating", "skipped")
VALID_TX_TYPES = (
    "opt_out_credit",
    "opt_in_reversal",
    "guest_pass_debit",
    "guest_pass_refund",
    "walkin_penalty",
)
VALID_GUEST_PASS_STATUSES = ("active", "used", "cancelled")
VALID_CHECKIN_TYPES = ("student", "guest", "emergency_walkin")


class ImmutableLedgerError(RuntimeError):
    """Raised if application code attempts to mutate or delete a credit_ledger row."""


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('student', 'manager')", name="ck_users_role"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    email: Mapped[str] = mapped_column(String(150), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    hostel_block: Mapped[str | None] = mapped_column(String(30), nullable=True)
    room_no: Mapped[str | None] = mapped_column(String(20), nullable=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=get_utc_now)

    preferences: Mapped[list[MealPreference]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    ledger_entries: Mapped[list[CreditLedger]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class Meal(Base):
    __tablename__ = "meals"
    __table_args__ = (
        UniqueConstraint("meal_date", "meal_type", name="uq_meals_date_type"),
        CheckConstraint(
            "meal_type IN ('breakfast', 'lunch', 'snacks', 'dinner')",
            name="ck_meals_type",
        ),
        CheckConstraint("credit_value_paise > 0", name="ck_meals_credit_positive"),
        CheckConstraint("guest_price_paise > 0", name="ck_meals_guest_price_positive"),
        CheckConstraint(
            "day_tag IN ('normal', 'exam_week', 'holiday')",
            name="ck_meals_day_tag",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    meal_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    meal_type: Mapped[str] = mapped_column(String(20), nullable=False)
    menu_items: Mapped[str] = mapped_column(Text, nullable=False)
    starts_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    ends_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    cutoff_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    credit_value_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    guest_price_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    day_tag: Mapped[str] = mapped_column(String(20), nullable=False, default="normal")


class MealPreference(Base):
    __tablename__ = "meal_preferences"
    __table_args__ = (
        UniqueConstraint("user_id", "meal_id", name="uq_meal_preferences_user_meal"),
        CheckConstraint("status IN ('eating', 'skipped')", name="ck_meal_preferences_status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    meal_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("meals.id", ondelete="CASCADE"), nullable=False, index=True
    )
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=get_utc_now)

    user: Mapped[User] = relationship(back_populates="preferences")


class CreditLedger(Base):
    """Append-only wallet ledger storing all amounts in integer paise."""

    __tablename__ = "credit_ledger"
    __table_args__ = (
        CheckConstraint("delta_paise != 0", name="ck_credit_ledger_nonzero_delta"),
        CheckConstraint(
            "tx_type IN ('opt_out_credit', 'opt_in_reversal', 'guest_pass_debit', "
            "'guest_pass_refund', 'walkin_penalty')",
            name="ck_credit_ledger_tx_type",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    meal_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("meals.id", ondelete="SET NULL"), nullable=True, index=True
    )
    delta_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    tx_type: Mapped[str] = mapped_column(String(30), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=get_utc_now)

    user: Mapped[User] = relationship(back_populates="ledger_entries")


@event.listens_for(CreditLedger, "before_update")
def _forbid_ledger_update(_mapper: Any, _connection: Any, _target: CreditLedger) -> None:
    raise ImmutableLedgerError("credit_ledger is append-only; rows cannot be updated.")


@event.listens_for(CreditLedger, "before_delete")
def _forbid_ledger_delete(_mapper: Any, _connection: Any, _target: CreditLedger) -> None:
    raise ImmutableLedgerError("credit_ledger is append-only; rows cannot be deleted.")


class GuestPass(Base):
    __tablename__ = "guest_passes"
    __table_args__ = (
        CheckConstraint(
            "status IN ('active', 'used', 'cancelled')",
            name="ck_guest_passes_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    host_user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    meal_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("meals.id", ondelete="CASCADE"), nullable=False, index=True
    )
    guest_name: Mapped[str] = mapped_column(String(100), nullable=False)
    pass_code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=get_utc_now)
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class MealCheckin(Base):
    __tablename__ = "meal_checkins"
    __table_args__ = (
        UniqueConstraint("meal_id", "user_id", name="uq_meal_checkins_meal_user"),
        UniqueConstraint("guest_pass_id", name="uq_meal_checkins_guest_pass"),
        CheckConstraint(
            "checkin_type IN ('student', 'guest', 'emergency_walkin')",
            name="ck_meal_checkins_type",
        ),
        CheckConstraint(
            "(checkin_type IN ('student', 'emergency_walkin') "
            "AND user_id IS NOT NULL AND guest_pass_id IS NULL) OR "
            "(checkin_type = 'guest' AND guest_pass_id IS NOT NULL AND user_id IS NULL)",
            name="ck_meal_checkins_subject",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    meal_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("meals.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True
    )
    guest_pass_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("guest_passes.id", ondelete="CASCADE"), nullable=True
    )
    checkin_type: Mapped[str] = mapped_column(String(20), nullable=False)
    checked_in_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=get_utc_now)


class WasteLog(Base):
    __tablename__ = "waste_logs"
    __table_args__ = (
        CheckConstraint("cooked_kg >= 0", name="ck_waste_logs_cooked_nonneg"),
        CheckConstraint("leftover_kg >= 0", name="ck_waste_logs_leftover_nonneg"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    meal_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("meals.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    cooked_kg: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    leftover_kg: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    logged_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=get_utc_now)
