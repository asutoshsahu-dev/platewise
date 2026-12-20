"""ACID meal opt-out ledger, strict UTC cutoff checks, and guest pass transactions."""

from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from ..database import ensure_utc, get_db_utc_now
from ..models import (
    CreditLedger,
    GuestPass,
    Meal,
    MealCheckin,
    MealPoll,
    MealPollVote,
    MealPreference,
    Notification,
    User,
)
from .notifications import notify_role


class LedgerServiceError(Exception):
    """Base error for domain violations in the meal ledger service."""


class NotFoundError(LedgerServiceError):
    """Raised when a requested meal, user, or guest pass does not exist."""


class CutoffExpiredError(LedgerServiceError):
    """Raised when UTC_NOW >= meal.cutoff_at."""


class InsufficientCreditsError(LedgerServiceError):
    """Raised when a debit would drive the wallet balance below zero."""


class ForbiddenError(LedgerServiceError):
    """Raised when a user tries to modify another user's resource."""


class InvalidStateError(LedgerServiceError):
    """Raised when an operation is invalid for the current resource state."""


@dataclass(frozen=True)
class PreferenceUpdateResult:
    meal_id: int
    status: str
    previous_status: str
    skip_reason: str | None
    skip_note: str | None
    changed: bool
    delta_paise: int
    balance_paise: int
    updated_at: datetime
    removed_poll_votes: int = 0


@dataclass(frozen=True)
class GuestPassResult:
    guest_pass: GuestPass
    charged_paise: int
    refunded_paise: int
    balance_paise: int


def acquire_user_write_lock(db: Session, user_id: int) -> User:
    """Serialize all wallet/preference mutations for a user inside one DB transaction.

    On PostgreSQL this issues `SELECT ... FOR UPDATE` on the user row, blocking
    concurrent double-skip or double-spend requests for the same student. On SQLite,
    `BEGIN IMMEDIATE` (configured in `database.py`) acquires the database write lock
    before any reads happen in the transaction.
    """
    stmt = select(User).where(User.id == user_id)
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()
    user = db.execute(stmt).scalar_one_or_none()
    if user is None:
        raise NotFoundError("User not found.")
    return user


def ensure_before_cutoff(meal: Meal, now_utc: datetime) -> None:
    """Enforce strict `UTC_NOW < meal.cutoff_at` boundary check."""
    now_aware = ensure_utc(now_utc)
    cutoff_aware = ensure_utc(meal.cutoff_at)
    if not (now_aware < cutoff_aware):
        raise CutoffExpiredError(
            f"Meal cutoff passed at {cutoff_aware.isoformat()}; changes are locked."
        )


def get_user_balance_paise(db: Session, user_id: int) -> int:
    """Compute exact wallet balance strictly as SUM(delta_paise) from credit_ledger."""
    total = db.execute(
        select(func.coalesce(func.sum(CreditLedger.delta_paise), 0)).where(
            CreditLedger.user_id == user_id
        )
    ).scalar_one()
    return int(total)


def get_net_meal_opt_out_credit_paise(db: Session, user_id: int, meal_id: int) -> int:
    """Return net opt-out credits currently held by the user for a specific meal.

    Summing `opt_out_credit` and `opt_in_reversal` (plus `walkin_penalty` if any)
    guarantees an exact reversal even if `meal.credit_value_paise` was edited after
    the student opted out.
    """
    net_credit = db.execute(
        select(func.coalesce(func.sum(CreditLedger.delta_paise), 0)).where(
            CreditLedger.user_id == user_id,
            CreditLedger.meal_id == meal_id,
            CreditLedger.tx_type.in_(("opt_out_credit", "opt_in_reversal", "walkin_penalty")),
        )
    ).scalar_one()
    return int(net_credit)


def get_skipped_meals_count_for_month(
    db: Session, user_id: int, now_utc: datetime
) -> int:
    """Count distinct meals currently skipped by the user in the current UTC month."""
    now_aware = ensure_utc(now_utc)
    month_start = now_aware.date().replace(day=1)
    if month_start.month == 12:
        next_month_start = month_start.replace(year=month_start.year + 1, month=1)
    else:
        next_month_start = month_start.replace(month=month_start.month + 1)

    count = db.execute(
        select(func.count(MealPreference.id))
        .join(Meal, Meal.id == MealPreference.meal_id)
        .where(
            MealPreference.user_id == user_id,
            MealPreference.status == "skipped",
            Meal.meal_date >= month_start,
            Meal.meal_date < next_month_start,
        )
    ).scalar_one()
    return int(count)


def set_meal_preference(
    db: Session,
    user_id: int,
    meal_id: int,
    new_status: str,
    now_utc: datetime | None = None,
    skip_reason: str | None = None,
    skip_note: str | None = None,
) -> PreferenceUpdateResult:
    """Atomically toggle `eating` <-> `skipped` before cutoff and update credit_ledger.

    Guarantees:
    1. Strict UTC cutoff enforcement (`UTC_NOW < meal.cutoff_at`) checked first.
    2. Idempotency: setting the same status twice writes zero ledger rows.
    3. Reversal integrity: switching `skipped -> eating` appends an `opt_in_reversal`
       debit matching the exact credit granted for this meal.
    4. Non-negative wallet invariant: reversal fails if the credit was already spent.
    """
    if new_status not in ("eating", "skipped"):
        raise InvalidStateError(f"Unsupported preference status: {new_status}")

    effective_now = ensure_utc(now_utc) if now_utc is not None else get_db_utc_now(db)

    try:
        acquire_user_write_lock(db, user_id)

        meal = db.get(Meal, meal_id)
        if meal is None:
            raise NotFoundError("Meal not found.")

        ensure_before_cutoff(meal, effective_now)

        pref = db.execute(
            select(MealPreference).where(
                MealPreference.user_id == user_id,
                MealPreference.meal_id == meal_id,
            )
        ).scalar_one_or_none()
        previous_status = pref.status if pref is not None else "eating"

        # Idempotent no-op: do not double-credit or write redundant ledger entries.
        # Allow updating skip_reason/skip_note without writing any ledger row.
        # If the student had no explicit row yet and explicitly confirms "eating",
        # persist the explicit MealPreference row with zero ledger delta so the
        # manager's live prep board moves them from Not Responded -> Confirmed Eating.
        if previous_status == new_status:
            if new_status == "eating" and pref is None:
                pref = MealPreference(
                    user_id=user_id,
                    meal_id=meal_id,
                    status="eating",
                    updated_at=effective_now,
                )
                db.add(pref)
                db.flush()
            elif new_status == "skipped" and pref is not None and (
                skip_reason is not None or skip_note is not None
            ):
                if skip_reason is not None:
                    pref.skip_reason = skip_reason
                if skip_note is not None:
                    pref.skip_note = skip_note.strip() or None
                pref.updated_at = effective_now
                db.flush()
            db.execute(
                update(Notification)
                .where(
                    Notification.user_id == user_id,
                    Notification.notif_type == "meal_confirmation_nudge",
                    Notification.related_id == meal_id,
                    Notification.is_read.is_(False),
                )
                .values(is_read=True)
            )
            balance = get_user_balance_paise(db, user_id)
            updated_at = ensure_utc(pref.updated_at) if pref is not None else effective_now
            current_reason = pref.skip_reason if pref is not None else None
            current_note = pref.skip_note if pref is not None else None
            db.commit()
            return PreferenceUpdateResult(
                meal_id=meal_id,
                status=new_status,
                previous_status=previous_status,
                skip_reason=current_reason,
                skip_note=current_note,
                changed=False,
                delta_paise=0,
                balance_paise=balance,
                updated_at=updated_at,
            )

        existing_checkin = db.execute(
            select(MealCheckin.id).where(
                MealCheckin.meal_id == meal_id,
                MealCheckin.user_id == user_id,
            )
        ).scalar_one_or_none()
        if existing_checkin is not None:
            raise InvalidStateError(
                "Cannot change meal preference after checking in for this meal."
            )

        delta_paise = 0
        if previous_status == "eating" and new_status == "skipped":
            delta_paise = meal.credit_value_paise
            tx_type = "opt_out_credit"
            note = f"Opt-out credit for {meal.meal_date} {meal.meal_type}"
        else:
            # Switching skipped -> eating reverses the exact net credit for this meal.
            net_meal_credit = get_net_meal_opt_out_credit_paise(db, user_id, meal_id)
            reversal_paise = net_meal_credit if net_meal_credit > 0 else meal.credit_value_paise
            current_balance = get_user_balance_paise(db, user_id)
            if current_balance < reversal_paise:
                raise InsufficientCreditsError("Insufficient Credits")
            delta_paise = -reversal_paise
            tx_type = "opt_in_reversal"
            note = f"Opt-in reversal for {meal.meal_date} {meal.meal_type}"

        applied_reason = skip_reason if new_status == "skipped" else None
        applied_note = (
            skip_note.strip() or None
            if new_status == "skipped" and skip_note is not None
            else None
        )
        if pref is None:
            pref = MealPreference(
                user_id=user_id,
                meal_id=meal_id,
                status=new_status,
                skip_reason=applied_reason,
                skip_note=applied_note,
                updated_at=effective_now,
            )
            db.add(pref)
        else:
            pref.status = new_status
            pref.skip_reason = applied_reason
            pref.skip_note = applied_note
            pref.updated_at = effective_now

        db.add(
            CreditLedger(
                user_id=user_id,
                meal_id=meal_id,
                delta_paise=delta_paise,
                tx_type=tx_type,
                note=note,
                created_at=effective_now,
            )
        )
        if new_status == "skipped" and applied_reason == "unwell_sick":
            student = db.get(User, user_id)
            student_name = student.name if student else "A student"
            notify_role(
                db,
                role="manager",
                notif_type="student_unwell_skip",
                title=f"Wellbeing Check: {student_name} skipped {meal.meal_type.title()}",
                message=(
                    f"Reported feeling unwell for {meal.meal_date} {meal.meal_type}."
                    f"{f' Note: {applied_note}' if applied_note else ''} "
                    "Consider offering light sick-care food or infirmary referral."
                ),
                related_id=meal_id,
                now_utc=effective_now,
            )

        removed_poll_votes = 0
        if new_status == "skipped":
            open_poll_ids = (
                db.execute(
                    select(MealPoll.id).where(
                        MealPoll.meal_date == meal.meal_date,
                        MealPoll.meal_type == meal.meal_type,
                        MealPoll.status == "open",
                    )
                )
                .scalars()
                .all()
            )
            if open_poll_ids:
                res = db.execute(
                    delete(MealPollVote).where(
                        MealPollVote.user_id == user_id,
                        MealPollVote.poll_id.in_(open_poll_ids),
                    )
                )
                removed_poll_votes = int(res.rowcount or 0)

        db.execute(
            update(Notification)
            .where(
                Notification.user_id == user_id,
                Notification.notif_type == "meal_confirmation_nudge",
                Notification.related_id == meal_id,
                Notification.is_read.is_(False),
            )
            .values(is_read=True)
        )
        db.flush()
        new_balance = get_user_balance_paise(db, user_id)
        db.commit()
        return PreferenceUpdateResult(
            meal_id=meal_id,
            status=new_status,
            previous_status=previous_status,
            skip_reason=applied_reason,
            skip_note=applied_note,
            changed=True,
            delta_paise=delta_paise,
            balance_paise=new_balance,
            updated_at=effective_now,
            removed_poll_votes=removed_poll_votes,
        )
    except Exception:
        db.rollback()
        raise


def create_guest_pass(
    db: Session,
    host_user_id: int,
    meal_id: int,
    guest_name: str,
    now_utc: datetime | None = None,
) -> GuestPassResult:
    """Atomically verify balance >= guest_price_paise, debit ledger, and issue pass."""
    cleaned_name = guest_name.strip()
    if not cleaned_name:
        raise InvalidStateError("Guest name cannot be blank.")

    effective_now = ensure_utc(now_utc) if now_utc is not None else get_db_utc_now(db)

    try:
        acquire_user_write_lock(db, host_user_id)

        meal = db.get(Meal, meal_id)
        if meal is None:
            raise NotFoundError("Meal not found.")

        ensure_before_cutoff(meal, effective_now)

        balance = get_user_balance_paise(db, host_user_id)
        if balance < meal.guest_price_paise:
            raise InsufficientCreditsError("Insufficient Credits")

        guest_pass = GuestPass(
            host_user_id=host_user_id,
            meal_id=meal_id,
            guest_name=cleaned_name,
            pass_code=f"GP-{secrets.token_urlsafe(18)}",
            status="active",
            created_at=effective_now,
        )
        db.add(guest_pass)
        db.flush()

        db.add(
            CreditLedger(
                user_id=host_user_id,
                meal_id=meal_id,
                delta_paise=-meal.guest_price_paise,
                tx_type="guest_pass_debit",
                note=f"Guest pass #{guest_pass.id} for {cleaned_name}",
                created_at=effective_now,
            )
        )
        db.flush()
        new_balance = get_user_balance_paise(db, host_user_id)
        db.commit()
        db.refresh(guest_pass)
        return GuestPassResult(
            guest_pass=guest_pass,
            charged_paise=meal.guest_price_paise,
            refunded_paise=0,
            balance_paise=new_balance,
        )
    except Exception:
        db.rollback()
        raise


def cancel_guest_pass(
    db: Session,
    host_user_id: int,
    pass_id: int,
    now_utc: datetime | None = None,
) -> GuestPassResult:
    """Cancel an active guest pass before cutoff and append a matching ledger refund."""
    effective_now = ensure_utc(now_utc) if now_utc is not None else get_db_utc_now(db)

    try:
        acquire_user_write_lock(db, host_user_id)

        pass_stmt = select(GuestPass).where(GuestPass.id == pass_id)
        bind = db.get_bind()
        if bind is not None and bind.dialect.name == "postgresql":
            pass_stmt = pass_stmt.with_for_update()
        guest_pass = db.execute(pass_stmt).scalar_one_or_none()
        if guest_pass is None:
            raise NotFoundError("Guest pass not found.")

        if guest_pass.host_user_id != host_user_id:
            raise ForbiddenError("You can only cancel your own guest passes.")

        meal = db.get(Meal, guest_pass.meal_id)
        if meal is None:
            raise NotFoundError("Meal not found.")

        ensure_before_cutoff(meal, effective_now)

        if guest_pass.status != "active":
            raise InvalidStateError(f"Guest pass is already {guest_pass.status}.")

        debit_entry = db.execute(
            select(CreditLedger).where(
                CreditLedger.user_id == host_user_id,
                CreditLedger.meal_id == guest_pass.meal_id,
                CreditLedger.tx_type == "guest_pass_debit",
                CreditLedger.note.like(f"Guest pass #{guest_pass.id} %"),
            )
        ).scalar_one_or_none()
        refund_paise = -debit_entry.delta_paise if debit_entry is not None else meal.guest_price_paise

        guest_pass.status = "cancelled"
        db.add(
            CreditLedger(
                user_id=host_user_id,
                meal_id=guest_pass.meal_id,
                delta_paise=refund_paise,
                tx_type="guest_pass_refund",
                note=f"Refund guest pass #{guest_pass.id}",
                created_at=effective_now,
            )
        )
        db.flush()
        new_balance = get_user_balance_paise(db, host_user_id)
        db.commit()
        db.refresh(guest_pass)
        return GuestPassResult(
            guest_pass=guest_pass,
            charged_paise=0,
            refunded_paise=refund_paise,
            balance_paise=new_balance,
        )
    except Exception:
        db.rollback()
        raise
