"""SQLAlchemy ORM models matching PlateWise Blueprint Section 4 + polls/requests/notifications."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    event,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base, UTCDateTime, utc_now_default

VALID_ROLES = ("student", "day_scholar", "manager", "dean")
VALID_DIET_PREFERENCES = ("veg", "non_veg", "eggetarian", "jain")
VALID_MEAL_TYPES = ("breakfast", "lunch", "snacks", "dinner")
VALID_DAY_TAGS = ("normal", "exam_week", "festive_special", "campus_special", "holiday")
VALID_PREFERENCE_STATUSES = ("eating", "skipped")
VALID_TX_TYPES = (
    "opt_out_credit",
    "opt_in_reversal",
    "guest_pass_debit",
    "guest_pass_refund",
    "walkin_penalty",
    "special_request_debit",
    "special_request_refund",
    "missed_meal_compensation",
    "wallet_topup",
)
VALID_TOPUP_METHODS = ("upi", "cash", "bank_transfer")
VALID_TOPUP_STATUSES = ("pending", "approved", "rejected", "cancelled")
VALID_SKIP_REASONS = (
    "going_home",
    "eating_out",
    "fasting",
    "unwell_sick",
    "exam_study",
    "late_class_lab",
    "menu_preference",
    "other",
)
VALID_CARE_REQUEST_KINDS = (
    "food_shortage",
    "late_arrival_valid",
    "sick_care_meal",
    "first_aid_referral",
)
VALID_CARE_REQUEST_STATUSES = (
    "pending",
    "approved_fulfilled",
    "compensated",
    "declined",
)
VALID_GUEST_PASS_STATUSES = ("active", "used", "cancelled")
VALID_CHECKIN_TYPES = ("student", "guest", "emergency_walkin")
VALID_POLL_STATUSES = ("open", "closed")
VALID_SPECIAL_REQUEST_STATUSES = (
    "pending_approval",
    "awaiting_payment",
    "paid",
    "preparing",
    "prepared",
    "rejected",
    "refunded",
    "cancelled",
)
VALID_COMPLAINT_CATEGORIES = (
    "hygiene",
    "food_quality",
    "quantity",
    "billing_refund",
    "staff_behavior",
    "other",
)
VALID_COMPLAINT_SEVERITIES = ("normal", "high", "urgent")
VALID_COMPLAINT_STATUSES = (
    "open",
    "in_review",
    "action_taken",
    "resolved",
    "escalated_overdue",
    "escalated_warden",
    "escalated_fscw",
)
VALID_CANTEEN_TX_TYPES = ("topup", "canteen_scan", "shared_scan", "refund")
VALID_SHARED_PASS_STATUSES = ("active", "used", "expired", "revoked")
VALID_ESCALATION_TRIGGERS = ("auto_7day_sla", "student_warden", "student_fscw")


class ImmutableLedgerError(RuntimeError):
    """Raised if application code attempts to mutate or delete a credit_ledger row."""


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('student', 'day_scholar', 'manager', 'dean')", name="ck_users_role"),
        CheckConstraint(
            "diet_preference IS NULL OR diet_preference IN ('veg', 'non_veg', 'eggetarian', 'jain')",
            name="ck_users_diet_pref",
        ),
        CheckConstraint("canteen_balance_paise >= 0", name="ck_users_canteen_balance_nonneg"),
        Index("ix_users_role", "role"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    student_id: Mapped[str | None] = mapped_column(String(40), unique=True, nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    email: Mapped[str] = mapped_column(String(150), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    hostel_block: Mapped[str | None] = mapped_column(String(30), nullable=True)
    room_no: Mapped[str | None] = mapped_column(String(20), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    diet_preference: Mapped[str | None] = mapped_column(String(20), nullable=True)
    canteen_balance_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    canteen_frozen: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    canteen_qr_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    must_change_password: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    token_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)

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
            "day_tag IN ('normal', 'exam_week', 'festive_special', 'campus_special', 'holiday')",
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
    dietary_options: Mapped[str | None] = mapped_column(String(120), nullable=True)
    allergens: Mapped[str | None] = mapped_column(String(120), nullable=True)
    is_poll_slot: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class MealPreference(Base):
    __tablename__ = "meal_preferences"
    __table_args__ = (
        UniqueConstraint("user_id", "meal_id", name="uq_meal_preferences_user_meal"),
        CheckConstraint("status IN ('eating', 'skipped')", name="ck_meal_preferences_status"),
        CheckConstraint(
            "skip_reason IS NULL OR skip_reason IN ("
            "'going_home', 'eating_out', 'fasting', 'unwell_sick', "
            "'exam_study', 'late_class_lab', 'menu_preference', 'other')",
            name="ck_meal_preferences_skip_reason",
        ),
        Index("ix_meal_preferences_meal_status", "meal_id", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    meal_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("meals.id", ondelete="CASCADE"), nullable=False, index=True
    )
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    skip_reason: Mapped[str | None] = mapped_column(String(30), nullable=True)
    skip_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)

    user: Mapped[User] = relationship(back_populates="preferences")


class CreditLedger(Base):
    """Append-only wallet ledger storing all amounts in integer paise."""

    __tablename__ = "credit_ledger"
    __table_args__ = (
        CheckConstraint("delta_paise != 0", name="ck_credit_ledger_nonzero_delta"),
        CheckConstraint(
            "tx_type IN ('opt_out_credit', 'opt_in_reversal', 'guest_pass_debit', "
            "'guest_pass_refund', 'walkin_penalty', 'special_request_debit', "
            "'special_request_refund', 'missed_meal_compensation', 'wallet_topup')",
            name="ck_credit_ledger_tx_type",
        ),
        Index("ix_credit_ledger_user_created", "user_id", "created_at"),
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
    actor_label: Mapped[str | None] = mapped_column(String(60), nullable=True)
    previous_balance_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    new_balance_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)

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
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class MealCheckin(Base):
    __tablename__ = "meal_checkins"
    __table_args__ = (
        UniqueConstraint("meal_id", "user_id", name="uq_meal_checkins_meal_user"),
        UniqueConstraint("guest_pass_id", name="uq_meal_checkins_guest_pass"),
        UniqueConstraint("transfer_id", name="uq_meal_checkins_transfer"),
        CheckConstraint(
            "checkin_type IN ('student', 'guest', 'emergency_walkin', 'transfer')",
            name="ck_meal_checkins_type",
        ),
        CheckConstraint(
            "(checkin_type IN ('student', 'emergency_walkin') "
            "AND user_id IS NOT NULL AND guest_pass_id IS NULL AND transfer_id IS NULL) OR "
            "(checkin_type = 'guest' AND guest_pass_id IS NOT NULL "
            "AND user_id IS NULL AND transfer_id IS NULL) OR "
            "(checkin_type = 'transfer' AND transfer_id IS NOT NULL "
            "AND user_id IS NULL AND guest_pass_id IS NULL)",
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
    transfer_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("meal_transfers.id", ondelete="CASCADE"), nullable=True
    )
    checkin_type: Mapped[str] = mapped_column(String(20), nullable=False)
    checked_in_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class MealTransfer(Base):
    """Post-cutoff no-refund meal QR transfer to a friend to prevent food waste."""

    __tablename__ = "meal_transfers"
    __table_args__ = (
        CheckConstraint(
            "purpose IN ('friend_eating', 'friend_guest')",
            name="ck_meal_transfers_purpose",
        ),
        CheckConstraint(
            "status IN ('active', 'used', 'cancelled')",
            name="ck_meal_transfers_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    meal_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("meals.id", ondelete="CASCADE"), nullable=False, index=True
    )
    from_user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    to_user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    transfer_code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    purpose: Mapped[str] = mapped_column(String(20), nullable=False, default="friend_eating")
    note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class SurplusAlert(Base):
    """Last-30-minute unclaimed-plate alert for hostel staff/guards or NGO rescue teams."""

    __tablename__ = "surplus_alerts"
    __table_args__ = (
        CheckConstraint(
            "target_group IN ('staff_guards', 'ngo_volunteers', 'both')",
            name="ck_surplus_alerts_target",
        ),
        CheckConstraint("available_plates > 0", name="ck_surplus_alerts_plates_pos"),
        CheckConstraint(
            "status IN ('alerted', 'claimed', 'distributed', 'expired')",
            name="ck_surplus_alerts_status",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    meal_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("meals.id", ondelete="CASCADE"), nullable=False, index=True
    )
    created_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    target_group: Mapped[str] = mapped_column(String(30), nullable=False)
    available_plates: Mapped[int] = mapped_column(Integer, nullable=False)
    contact_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    contact_phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    pickup_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    food_safety_checked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    handover_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="alerted")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class WasteLog(Base):
    __tablename__ = "waste_logs"
    __table_args__ = (
        CheckConstraint("cooked_kg >= 0", name="ck_waste_logs_cooked_nonneg"),
        CheckConstraint("leftover_kg >= 0", name="ck_waste_logs_leftover_nonneg"),
        Index("ix_waste_logs_created", "created_at"),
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
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class MealPoll(Base):
    """Daily multiple-choice menu poll created by managers for student voting."""

    __tablename__ = "meal_polls"
    __table_args__ = (
        UniqueConstraint("meal_date", "meal_type", name="uq_meal_polls_date_type"),
        CheckConstraint(
            "meal_type IN ('breakfast', 'lunch', 'snacks', 'dinner')",
            name="ck_meal_polls_type",
        ),
        CheckConstraint("status IN ('open', 'closed')", name="ck_meal_polls_status"),
        CheckConstraint("opens_at < closes_at", name="ck_meal_polls_window"),
        Index("ix_meal_polls_status_date", "status", "meal_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    meal_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    meal_type: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    created_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    opens_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    closes_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="open")
    winning_option_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    auto_closed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    auto_apply_winner: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    applied_to_menu: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    closed_early: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    poll_kind: Mapped[str] = mapped_column(String(20), nullable=False, default="slot")
    is_flex_slot: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)
    closed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)

    options: Mapped[list[MealPollOption]] = relationship(
        back_populates="poll",
        cascade="all, delete-orphan",
        order_by="MealPollOption.id",
    )


class MealPollOption(Base):
    __tablename__ = "meal_poll_options"
    __table_args__ = (
        UniqueConstraint("poll_id", "label", name="uq_meal_poll_options_poll_label"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    poll_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("meal_polls.id", ondelete="CASCADE"), nullable=False, index=True
    )
    label: Mapped[str] = mapped_column(String(150), nullable=False)
    diet_tag: Mapped[str | None] = mapped_column(String(20), nullable=True)

    poll: Mapped[MealPoll] = relationship(back_populates="options")


class MealPollVote(Base):
    __tablename__ = "meal_poll_votes"
    __table_args__ = (
        UniqueConstraint("poll_id", "user_id", name="uq_meal_poll_votes_poll_user"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    poll_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("meal_polls.id", ondelete="CASCADE"), nullable=False, index=True
    )
    option_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("meal_poll_options.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class SpecialMealRequest(Base):
    """Student custom dish request: approval -> wallet payment -> prepare or refund with reason."""

    __tablename__ = "special_requests"
    __table_args__ = (
        CheckConstraint(
            "meal_type IN ('breakfast', 'lunch', 'snacks', 'dinner')",
            name="ck_special_requests_meal_type",
        ),
        CheckConstraint(
            "status IN ('pending_approval', 'awaiting_payment', 'paid', 'preparing', "
            "'prepared', 'rejected', 'refunded', 'cancelled')",
            name="ck_special_requests_status",
        ),
        CheckConstraint(
            "price_paise IS NULL OR price_paise > 0",
            name="ck_special_requests_price_positive",
        ),
        Index("ix_special_requests_status_date", "status", "meal_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    student_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    dish_name: Mapped[str] = mapped_column(String(150), nullable=False)
    meal_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    meal_type: Mapped[str] = mapped_column(String(20), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="pending_approval"
    )
    price_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    manager_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    not_prepared_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)
    decided_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    paid_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    prepared_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    refunded_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class Notification(Base):
    """In-app notifications for polls, approvals, payments, preparation, and refunds."""

    __tablename__ = "notifications"
    __table_args__ = (
        Index("ix_notifications_user_read_created", "user_id", "is_read", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    notif_type: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    is_read: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    related_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class EscalationSettings(Base):
    """Singleton row storing Chief Warden contact details and FS&CW Odisha escalation portal."""

    __tablename__ = "escalation_settings"
    __table_args__ = (
        CheckConstraint("escalation_hours >= 1", name="ck_escalation_hours_positive"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    chief_warden_name: Mapped[str] = mapped_column(
        String(120), nullable=False, default="College Chief Warden"
    )
    chief_warden_phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    chief_warden_email: Mapped[str | None] = mapped_column(String(150), nullable=True)
    campus_doctor_name: Mapped[str] = mapped_column(
        String(120), nullable=False, default="Campus Emergency Doctor"
    )
    campus_doctor_phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    campus_doctor_email: Mapped[str | None] = mapped_column(String(150), nullable=True)
    infirmary_location: Mapped[str | None] = mapped_column(String(160), nullable=True)
    portal_name: Mapped[str] = mapped_column(
        String(200),
        nullable=False,
        default="Food Supplies & Consumer Welfare Department (FS&CW), Government of Odisha",
    )
    portal_url: Mapped[str] = mapped_column(
        String(300),
        nullable=False,
        default="https://food.odisha.gov.in",
    )
    escalation_hours: Mapped[int] = mapped_column(Integer, nullable=False, default=24)
    mess_name: Mapped[str] = mapped_column(String(120), nullable=False, default="Main Hostel Mess")
    default_pickup_gate: Mapped[str] = mapped_column(String(160), nullable=False, default="Dining Hall Gate 1")
    notify_7day_escalations: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    notify_new_complaints: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    notify_topup_requests: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class Complaint(Base):
    """Student mess complaint with Chief Warden & FS&CW Odisha escalation tracking."""

    __tablename__ = "complaints"
    __table_args__ = (
        CheckConstraint(
            "category IN ('hygiene', 'food_quality', 'quantity', "
            "'billing_refund', 'staff_behavior', 'other')",
            name="ck_complaints_category",
        ),
        CheckConstraint(
            "severity IN ('normal', 'high', 'urgent')",
            name="ck_complaints_severity",
        ),
        CheckConstraint(
            "status IN ('open', 'in_review', 'action_taken', 'resolved', "
            "'escalated_overdue', 'escalated_warden', 'escalated_fscw')",
            name="ck_complaints_status",
        ),
        Index("ix_complaints_status_created", "status", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    student_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    meal_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("meals.id", ondelete="SET NULL"), nullable=True
    )
    category: Mapped[str] = mapped_column(String(30), nullable=False)
    severity: Mapped[str] = mapped_column(String(20), nullable=False, default="normal")
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="open")
    manager_response: Mapped[str | None] = mapped_column(Text, nullable=True)
    escalation_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolution_rating: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)
    resolved_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    escalated_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class MissedMealCareRequest(Base):
    """Support request for compliant students who missed food or need sick-care/first-aid referral."""

    __tablename__ = "missed_meal_care_requests"
    __table_args__ = (
        CheckConstraint(
            "request_kind IN ('food_shortage', 'late_arrival_valid', "
            "'sick_care_meal', 'first_aid_referral')",
            name="ck_care_requests_kind",
        ),
        CheckConstraint(
            "status IN ('pending', 'approved_fulfilled', 'compensated', 'declined')",
            name="ck_care_requests_status",
        ),
        CheckConstraint(
            "compensation_paise IS NULL OR compensation_paise >= 0",
            name="ck_care_requests_comp_nonneg",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    student_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    meal_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("meals.id", ondelete="SET NULL"), nullable=True, index=True
    )
    request_kind: Mapped[str] = mapped_column(String(30), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    needs_backup_food: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    needs_medical_assistance: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="pending")
    manager_response: Mapped[str | None] = mapped_column(Text, nullable=True)
    compensation_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)
    resolved_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class WalletTopupRequest(Base):
    """Student wallet balance top-up request verified by manager before ledger credit."""

    __tablename__ = "wallet_topups"
    __table_args__ = (
        CheckConstraint("amount_paise > 0", name="ck_wallet_topups_amount_positive"),
        CheckConstraint(
            "payment_method IN ('upi', 'cash', 'bank_transfer')",
            name="ck_wallet_topups_method",
        ),
        CheckConstraint(
            "status IN ('pending', 'approved', 'rejected', 'cancelled')",
            name="ck_wallet_topups_status",
        ),
        Index("ix_wallet_topups_status_created", "status", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    student_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    payment_method: Mapped[str] = mapped_column(String(30), nullable=False)
    reference_note: Mapped[str | None] = mapped_column(String(160), nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)
    reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class MealConfirmationNudge(Base):
    """Tracks message/call confirmation attempts sent to unresponsive students."""

    __tablename__ = "meal_confirmation_nudges"
    __table_args__ = (
        CheckConstraint(
            "channel IN ('message', 'call')",
            name="ck_meal_confirmation_nudges_channel",
        ),
        Index(
            "ix_meal_confirmation_nudges_meal_user_created",
            "meal_id",
            "user_id",
            "created_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    meal_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("meals.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    channel: Mapped[str] = mapped_column(String(20), nullable=False)
    message_text: Mapped[str] = mapped_column(Text, nullable=False)
    sent_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class ComplaintEscalationLog(Base):
    """Audit trail for automatic 7-day SLA breaches and manual student escalations."""

    __tablename__ = "complaint_escalation_logs"
    __table_args__ = (
        CheckConstraint(
            "trigger_type IN ('auto_7day_sla', 'student_warden', 'student_fscw')",
            name="ck_complaint_esc_logs_trigger",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    complaint_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("complaints.id", ondelete="CASCADE"), nullable=False, index=True
    )
    trigger_type: Mapped[str] = mapped_column(String(30), nullable=False)
    previous_status: Mapped[str] = mapped_column(String(30), nullable=False)
    new_status: Mapped[str] = mapped_column(String(30), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class CanteenSharedPass(Base):
    """Time-limited, spending-limited, revocable shared QR pass for Day Scholars."""

    __tablename__ = "canteen_shared_passes"
    __table_args__ = (
        CheckConstraint("max_amount_paise > 0", name="ck_canteen_shared_max_pos"),
        CheckConstraint("spent_paise >= 0", name="ck_canteen_shared_spent_nonneg"),
        CheckConstraint("spent_paise <= max_amount_paise", name="ck_canteen_shared_spent_le_max"),
        CheckConstraint(
            "status IN ('active', 'used', 'expired', 'revoked')",
            name="ck_canteen_shared_status",
        ),
        Index("ix_canteen_shared_owner_status", "owner_user_id", "status"),
        Index("ix_canteen_shared_status_expires", "status", "expires_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    owner_user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    share_code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    recipient_label: Mapped[str | None] = mapped_column(String(100), nullable=True)
    max_amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    spent_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    single_use: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class CanteenTransaction(Base):
    """Immutable append-only ledger for Day Scholar Canteen QR Pass top-ups and scans."""

    __tablename__ = "canteen_transactions"
    __table_args__ = (
        CheckConstraint("delta_paise != 0", name="ck_canteen_tx_delta_nonzero"),
        CheckConstraint("balance_after_paise >= 0", name="ck_canteen_tx_balance_nonneg"),
        CheckConstraint(
            "tx_type IN ('topup', 'canteen_scan', 'shared_scan', 'refund')",
            name="ck_canteen_tx_type",
        ),
        Index("ix_canteen_tx_user_created", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    shared_pass_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("canteen_shared_passes.id", ondelete="SET NULL"), nullable=True
    )
    delta_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    previous_balance_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    balance_after_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    tx_type: Mapped[str] = mapped_column(String(30), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    actor_label: Mapped[str | None] = mapped_column(String(60), nullable=True)
    performed_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


@event.listens_for(CanteenTransaction, "before_update", propagate=True)
def _block_canteen_tx_update(_mapper: Any, _connection: Any, _target: Any) -> None:
    raise ImmutableLedgerError("canteen_transactions is append-only; UPDATE is forbidden.")


@event.listens_for(CanteenTransaction, "before_delete", propagate=True)
def _block_canteen_tx_delete(_mapper: Any, _connection: Any, _target: Any) -> None:
    raise ImmutableLedgerError("canteen_transactions is append-only; DELETE is forbidden.")


class AdminAuditLog(Base):
    """Append-only audit trail for administrative, financial, inventory, and hygiene actions."""

    __tablename__ = "admin_audit_logs"
    __table_args__ = (
        Index("ix_admin_audit_logs_created", "created_at"),
        Index("ix_admin_audit_logs_action", "action"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    actor_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    actor_label: Mapped[str] = mapped_column(String(80), nullable=False)
    action: Mapped[str] = mapped_column(String(60), nullable=False)
    target_type: Mapped[str] = mapped_column(String(40), nullable=False)
    target_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


@event.listens_for(AdminAuditLog, "before_update")
def _forbid_audit_update(_mapper: Any, _connection: Any, _target: AdminAuditLog) -> None:
    raise ImmutableLedgerError("admin_audit_logs is append-only; UPDATE is forbidden.")


@event.listens_for(AdminAuditLog, "before_delete")
def _forbid_audit_delete(_mapper: Any, _connection: Any, _target: AdminAuditLog) -> None:
    raise ImmutableLedgerError("admin_audit_logs is append-only; DELETE is forbidden.")


class MealRating(Base):
    """Post-check-in meal rating (1 per student per meal, anonymous in institutional views)."""

    __tablename__ = "meal_ratings"
    __table_args__ = (
        UniqueConstraint("user_id", "meal_id", name="uq_meal_ratings_user_meal"),
        CheckConstraint("rating >= 1 AND rating <= 5", name="ck_meal_ratings_overall"),
        Index("ix_meal_ratings_meal_id", "meal_id"),
        Index("ix_meal_ratings_created", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    meal_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("meals.id", ondelete="CASCADE"), nullable=False
    )
    rating: Mapped[int] = mapped_column(Integer, nullable=False)
    taste: Mapped[int | None] = mapped_column(Integer, nullable=True)
    quality: Mapped[int | None] = mapped_column(Integer, nullable=True)
    quantity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    temperature: Mapped[int | None] = mapped_column(Integer, nullable=True)
    hygiene: Mapped[int | None] = mapped_column(Integer, nullable=True)
    menu_preference: Mapped[int | None] = mapped_column(Integer, nullable=True)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class Ingredient(Base):
    """Kitchen pantry / ingredient master item linked to demand-driven procurement estimates."""

    __tablename__ = "ingredients"
    __table_args__ = (
        CheckConstraint("current_stock >= 0", name="ck_ingredients_stock_nonneg"),
        CheckConstraint("reorder_level >= 0", name="ck_ingredients_reorder_nonneg"),
        CheckConstraint(
            "category IN ('grain', 'dal_legume', 'vegetable', 'oil_spice', 'dairy', 'protein', 'other')",
            name="ck_ingredients_category",
        ),
        CheckConstraint("unit IN ('kg', 'L', 'pcs', 'dozen')", name="ck_ingredients_unit"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(24), nullable=False, default="other")
    unit: Mapped[str] = mapped_column(String(16), nullable=False, default="kg")
    current_stock: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    reorder_level: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("5.00"))
    per_plate_qty: Mapped[Decimal | None] = mapped_column(Numeric(8, 4), nullable=True)
    unit_cost_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    supplier_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    supplier_phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class InventoryTransaction(Base):
    """Append-only stock movement log for purchases, consumption, wastage, and adjustments."""

    __tablename__ = "inventory_transactions"
    __table_args__ = (
        CheckConstraint("delta_qty != 0", name="ck_inv_tx_delta_nonzero"),
        CheckConstraint(
            "tx_type IN ('purchase', 'consumption', 'wastage', 'adjustment')",
            name="ck_inv_tx_type",
        ),
        Index("ix_inv_tx_ingredient_created", "ingredient_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ingredient_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("ingredients.id", ondelete="CASCADE"), nullable=False, index=True
    )
    delta_qty: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    stock_after: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    tx_type: Mapped[str] = mapped_column(String(20), nullable=False)
    unit_cost_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    actor_label: Mapped[str] = mapped_column(String(80), nullable=False, default="Manager")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class HygieneLog(Base):
    """Daily kitchen food-safety, cleaning, storage temperature, and allergen inspection log."""

    __tablename__ = "hygiene_logs"
    __table_args__ = (
        CheckConstraint("shift IN ('morning', 'afternoon', 'evening')", name="ck_hygiene_shift"),
        CheckConstraint("status IN ('passed', 'attention_needed')", name="ck_hygiene_status"),
        Index("ix_hygiene_logs_date", "log_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    log_date: Mapped[date] = mapped_column(Date, nullable=False)
    shift: Mapped[str] = mapped_column(String(20), nullable=False, default="morning")
    inspector_name: Mapped[str] = mapped_column(String(100), nullable=False)
    kitchen_clean: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    water_tested: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    utensils_sanitized: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    staff_gloves_caps: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    storage_temp_ok: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    pest_control_ok: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    waste_segregated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    allergen_checked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    storage_temp_c: Mapped[Decimal | None] = mapped_column(Numeric(5, 1), nullable=True)
    prep_completed_at: Mapped[str | None] = mapped_column(String(40), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="passed")
    logged_by: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class DeanNotificationPreference(Base):
    """Per-user server-side alert preferences for Dean / Principal accounts."""

    __tablename__ = "dean_notification_preferences"

    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    urgent_grievances: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    overdue_grievances: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    kitchen_hygiene: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    food_safety: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    institutional_updates: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class IssuedPassCode(Base):
    """Tracks unique, non-repeatable 4-digit numeric pass codes across active passes."""

    __tablename__ = "issued_pass_codes"
    __table_args__ = (
        CheckConstraint(
            "pass_kind IN ('meal_pass', 'guest_pass', 'meal_transfer', 'canteen_pass', 'canteen_share')",
            name="ck_issued_pass_codes_kind",
        ),
        Index("ix_issued_pass_codes_code_created", "code", "created_at"),
        Index("ix_issued_pass_codes_lookup", "pass_kind", "user_id", "meal_id", "is_active"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(4), nullable=False, index=True)
    # Holds the 4-digit code while active and becomes NULL when used/revoked/rotated,
    # guaranteeing strict DB-level uniqueness among all active passes on both SQLite & PostgreSQL.
    active_code: Mapped[str | None] = mapped_column(String(4), unique=True, nullable=True)
    pass_kind: Mapped[str] = mapped_column(String(24), nullable=False)
    user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    meal_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("meals.id", ondelete="CASCADE"), nullable=True, index=True
    )
    ref_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, index=True)
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)


class MonthlyBill(Base):
    """Auto-updated monthly mess & canteen statement per student (finalized at month-end)."""

    __tablename__ = "monthly_bills"
    __table_args__ = (
        UniqueConstraint("user_id", "bill_month", name="uq_monthly_bills_user_month"),
        CheckConstraint("role_snapshot IN ('student', 'day_scholar')", name="ck_monthly_bills_role"),
        CheckConstraint("status IN ('accruing', 'finalized')", name="ck_monthly_bills_status"),
        Index("ix_monthly_bills_month_status", "bill_month", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    bill_month: Mapped[str] = mapped_column(String(7), nullable=False, index=True)
    role_snapshot: Mapped[str] = mapped_column(String(20), nullable=False)
    meals_scheduled_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    meals_attended_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    meals_skipped_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    meals_missed_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    gross_meal_charge_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attended_meal_value_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    skip_credits_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    guest_passes_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    special_requests_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    walkin_penalties_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    compensation_credits_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    topups_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    canteen_spend_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    net_payable_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    closing_balance_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="accruing")
    finalized_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utc_now_default)
