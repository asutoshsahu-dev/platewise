"""Counter QR check-in verification, duplicate-scan guard, and emergency walk-in."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, timezone

import jwt
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..auth import decode_typed_token, verify_meal_pass_code
from .billing import current_ist_month, sync_user_monthly_bill
from .pass_codes import (
    deactivate_pass_code,
    lookup_pass_code,
    normalize_four_digit_code,
)
from ..database import ensure_utc
from ..models import (
    CreditLedger,
    GuestPass,
    Meal,
    MealCheckin,
    MealPreference,
    MealTransfer,
    User,
)
from ..schedules import format_ist_time
from .ledger import (
    InsufficientCreditsError,
    InvalidStateError,
    NotFoundError,
    acquire_user_write_lock,
    append_credit_ledger,
    format_actor_label,
    get_net_meal_opt_out_credit_paise,
    get_user_balance_paise,
)


class InvalidQRError(Exception):
    """Raised when a QR payload is malformed, tampered, cancelled, or for another meal."""


class DuplicateCheckinError(Exception):
    """Raised when attempting an emergency walk-in for an already checked-in student."""


@dataclass(frozen=True)
class CheckinResult:
    outcome: str
    allowed: bool
    message: str
    checkin_type: str | None = None
    subject_name: str | None = None
    subject_student_id: str | None = None
    user_id: int | None = None
    guest_pass_id: int | None = None
    checked_in_at: datetime | None = None
    opted_out_at: datetime | None = None
    attendance_marked: bool = False
    bill_updated: bool = False
    monthly_bill_payable_paise: int | None = None


@dataclass(frozen=True)
class EmergencyWalkinResult:
    checkin: MealCheckin
    penalty_paise: int
    balance_paise: int


def _verify_guest_pass_scan(
    db: Session, meal_id: int, pass_code: str, effective_now: datetime
) -> CheckinResult:
    cleaned = pass_code.strip()
    stmt = select(GuestPass).where(GuestPass.pass_code == cleaned)
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()
    guest_pass = db.execute(stmt).scalar_one_or_none()
    if guest_pass is None:
        # Case-insensitive fallback if a staff member typed the guest pass manually.
        ci_stmt = select(GuestPass).where(func.upper(GuestPass.pass_code) == cleaned.upper())
        if bind is not None and bind.dialect.name == "postgresql":
            ci_stmt = ci_stmt.with_for_update()
        ci_matches = db.execute(ci_stmt).scalars().all()
        if len(ci_matches) == 1:
            guest_pass = ci_matches[0]
    if guest_pass is None:
        raise InvalidQRError("INVALID_QR: Guest pass code not found.")

    if guest_pass.meal_id != meal_id:
        raise InvalidQRError("INVALID_QR: Guest pass is for a different meal.")

    if guest_pass.status == "cancelled":
        raise InvalidQRError("INVALID_QR: Guest pass was cancelled.")

    if guest_pass.status == "used":
        used_at = ensure_utc(guest_pass.used_at) if guest_pass.used_at else None
        at_str = format_ist_time(used_at) if used_at else "earlier"
        return CheckinResult(
            outcome="DUPLICATE_SCAN",
            allowed=False,
            message=f"Already scanned at {at_str}.",
            checkin_type="guest",
            subject_name=guest_pass.guest_name,
            subject_student_id=guest_pass.pass_code,
            guest_pass_id=guest_pass.id,
            checked_in_at=used_at,
        )

    guest_pass.status = "used"
    guest_pass.used_at = effective_now
    deactivate_pass_code(
        db,
        code=guest_pass.pass_code,
        pass_kind="guest_pass",
        ref_id=guest_pass.id,
        mark_used=True,
        now_utc=effective_now,
    )
    checkin = MealCheckin(
        meal_id=meal_id,
        user_id=None,
        guest_pass_id=guest_pass.id,
        checkin_type="guest",
        checked_in_at=effective_now,
    )
    db.add(checkin)
    host_user = db.get(User, guest_pass.host_user_id)
    payable_paise: int | None = None
    try:
        db.flush()
        if host_user is not None and host_user.role == "student":
            bill = sync_user_monthly_bill(
                db,
                host_user,
                current_ist_month(effective_now),
                effective_now,
                commit=False,
            )
            payable_paise = int(bill.net_payable_paise)
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.execute(
            select(MealCheckin).where(MealCheckin.guest_pass_id == guest_pass.id)
        ).scalar_one_or_none()
        return CheckinResult(
            outcome="DUPLICATE_SCAN",
            allowed=False,
            message="Guest pass was already scanned.",
            checkin_type="guest",
            subject_name=guest_pass.guest_name,
            guest_pass_id=guest_pass.id,
            checked_in_at=ensure_utc(existing.checked_in_at) if existing else None,
        )

    return CheckinResult(
        outcome="VERIFIED",
        allowed=True,
        message=f"Guest pass verified for {guest_pass.guest_name}. Attendance & bill updated.",
        checkin_type="guest",
        subject_name=guest_pass.guest_name,
        subject_student_id=guest_pass.pass_code,
        guest_pass_id=guest_pass.id,
        checked_in_at=effective_now,
        attendance_marked=True,
        bill_updated=payable_paise is not None,
        monthly_bill_payable_paise=payable_paise,
    )


def _verify_transfer_scan(
    db: Session, meal_id: int, transfer_code: str, effective_now: datetime
) -> CheckinResult:
    prelim = db.execute(
        select(MealTransfer).where(MealTransfer.transfer_code == transfer_code)
    ).scalar_one_or_none()
    if prelim is None:
        raise InvalidQRError("INVALID_QR: Transfer pass code not found.")

    # Always acquire sender's user row lock before locking MealTransfer so lock order
    # matches verify_checkin_qr (student QR) and cancel_meal_transfer — preventing
    # simultaneous student-QR + transfer-pass double-eat races on PostgreSQL.
    sender = acquire_user_write_lock(db, prelim.from_user_id)

    stmt = select(MealTransfer).where(MealTransfer.id == prelim.id)
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()
    transfer = db.execute(stmt).scalar_one_or_none()
    if transfer is None:
        raise InvalidQRError("INVALID_QR: Transfer pass code not found.")

    if transfer.meal_id != meal_id:
        raise InvalidQRError("INVALID_QR: Transfer pass is for a different meal.")

    if transfer.status == "cancelled":
        raise InvalidQRError("INVALID_QR: Meal transfer was cancelled by sender.")

    recipient = db.get(User, transfer.to_user_id)
    display_name = (
        f"{recipient.name} (via {sender.name})"
        if recipient is not None
        else "Transferred Guest"
    )

    if transfer.status == "used":
        used_at = ensure_utc(transfer.used_at) if transfer.used_at else None
        at_str = format_ist_time(used_at) if used_at else "earlier"
        return CheckinResult(
            outcome="DUPLICATE_SCAN",
            allowed=False,
            message=f"Already scanned at {at_str}.",
            checkin_type="transfer",
            subject_name=display_name,
            subject_student_id=recipient.student_id if recipient else None,
            user_id=transfer.to_user_id,
            checked_in_at=used_at,
        )

    sender_checkin = db.execute(
        select(MealCheckin).where(
            MealCheckin.meal_id == meal_id,
            MealCheckin.user_id == transfer.from_user_id,
        )
    ).scalar_one_or_none()
    if sender_checkin is not None:
        checked_at = ensure_utc(sender_checkin.checked_in_at)
        db.commit()
        return CheckinResult(
            outcome="DUPLICATE_SCAN",
            allowed=False,
            message="Sender already checked in for this meal.",
            checkin_type=sender_checkin.checkin_type,
            subject_name=display_name,
            user_id=transfer.from_user_id,
            checked_in_at=checked_at,
        )

    transfer.status = "used"
    transfer.used_at = effective_now
    deactivate_pass_code(
        db,
        code=transfer.transfer_code,
        pass_kind="meal_transfer",
        ref_id=transfer.id,
        mark_used=True,
        now_utc=effective_now,
    )
    deactivate_pass_code(
        db,
        pass_kind="meal_pass",
        user_id=transfer.from_user_id,
        meal_id=meal_id,
        mark_used=True,
        now_utc=effective_now,
    )
    sender_pref = db.execute(
        select(MealPreference).where(
            MealPreference.meal_id == meal_id,
            MealPreference.user_id == transfer.from_user_id,
        )
    ).scalar_one_or_none()
    if sender_pref is None:
        db.add(
            MealPreference(
                user_id=transfer.from_user_id,
                meal_id=meal_id,
                status="eating",
                updated_at=effective_now,
            )
        )
    checkin = MealCheckin(
        meal_id=meal_id,
        user_id=None,
        guest_pass_id=None,
        transfer_id=transfer.id,
        checkin_type="transfer",
        checked_in_at=effective_now,
    )
    db.add(checkin)
    payable_paise: int | None = None
    try:
        db.flush()
        if sender.role == "student":
            bill = sync_user_monthly_bill(
                db,
                sender,
                current_ist_month(effective_now),
                effective_now,
                commit=False,
            )
            payable_paise = int(bill.net_payable_paise)
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.execute(
            select(MealCheckin).where(MealCheckin.transfer_id == transfer.id)
        ).scalar_one_or_none()
        return CheckinResult(
            outcome="DUPLICATE_SCAN",
            allowed=False,
            message="Transferred meal pass was already scanned.",
            checkin_type="transfer",
            subject_name=display_name,
            user_id=transfer.to_user_id,
            checked_in_at=ensure_utc(existing.checked_in_at) if existing else None,
        )

    return CheckinResult(
        outcome="VERIFIED",
        allowed=True,
        message=f"Transferred meal verified for {display_name}. Attendance & bill updated.",
        checkin_type="transfer",
        subject_name=display_name,
        subject_student_id=recipient.student_id if recipient else None,
        user_id=transfer.to_user_id,
        checked_in_at=effective_now,
        attendance_marked=True,
        bill_updated=payable_paise is not None,
        monthly_bill_payable_paise=payable_paise,
    )


def verify_checkin_qr(
    db: Session,
    meal_id: int,
    qr_payload: str,
    now_utc: datetime | None = None,
) -> CheckinResult:
    """Validate a student meal QR (JWT or compact PM- pass code), guest pass, MT- transfer, or Student ID."""
    payload_str = qr_payload.strip()
    if not payload_str:
        raise InvalidQRError("INVALID_QR: QR payload cannot be empty.")

    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))

    meal = db.get(Meal, meal_id)
    if meal is None:
        raise NotFoundError("Meal not found.")

    normalized = re.sub(r"\s+", "", payload_str).upper()
    four_digit = normalize_four_digit_code(payload_str)

    token_user_id: int | None = None
    if four_digit is not None:
        code_row = lookup_pass_code(db, four_digit)
        if code_row is None:
            raise InvalidQRError("INVALID_QR: 4-digit pass code not found.")
        if code_row.pass_kind in ("canteen_pass", "canteen_share"):
            raise InvalidQRError(
                "INVALID_QR: This is a Day Scholar Canteen code — switch scanner to Canteen Pass mode."
            )
        if code_row.pass_kind == "guest_pass":
            return _verify_guest_pass_scan(db, meal_id, four_digit, effective_now)
        if code_row.pass_kind == "meal_transfer":
            return _verify_transfer_scan(db, meal_id, four_digit, effective_now)
        if code_row.meal_id is not None and int(code_row.meal_id) != meal_id:
            raise InvalidQRError("INVALID_QR: Pass code belongs to a different meal.")
        if not code_row.is_active or code_row.used_at is not None:
            at_str = format_ist_time(ensure_utc(code_row.used_at)) if code_row.used_at else "earlier"
            subject = db.get(User, code_row.user_id) if code_row.user_id else None
            return CheckinResult(
                outcome="DUPLICATE_SCAN",
                allowed=False,
                message=f"Already eaten / scanned at {at_str} — 4-digit code cannot be reused.",
                checkin_type="student",
                subject_name=subject.name if subject else None,
                subject_student_id=subject.student_id if subject else None,
                user_id=code_row.user_id,
                checked_in_at=ensure_utc(code_row.used_at) if code_row.used_at else None,
            )
        token_user_id = int(code_row.user_id) if code_row.user_id is not None else None
        if token_user_id is None:
            raise InvalidQRError("INVALID_QR: Pass code is missing student reference.")
    elif normalized.startswith("GP-"):
        return _verify_guest_pass_scan(db, meal_id, payload_str.strip(), effective_now)
    elif normalized.startswith("MT-"):
        return _verify_transfer_scan(db, meal_id, normalized, effective_now)
    elif normalized.startswith("PM"):
        verified_uid = verify_meal_pass_code(normalized, meal_id)
        if verified_uid is None:
            raise InvalidQRError(
                "INVALID_QR: Meal pass code is invalid or belongs to a different meal."
            )
        token_user_id = verified_uid
    elif "." in payload_str:
        try:
            decoded = decode_typed_token(payload_str, "meal_qr", now_utc=effective_now)
            token_user_id = int(decoded["sub"])
            token_meal_id = int(decoded["meal_id"])
        except (jwt.InvalidTokenError, KeyError, ValueError):
            raise InvalidQRError("INVALID_QR: Invalid or forged meal QR token.") from None
        if token_meal_id != meal_id:
            raise InvalidQRError("INVALID_QR: QR token does not match this meal.")
    else:
        # Manual fallback when a student's QR/phone is unavailable: look up by Student ID.
        matched_user = db.execute(
            select(User).where(func.upper(User.student_id) == normalized)
        ).scalar_one_or_none()
        if matched_user is None:
            raise InvalidQRError(
                "INVALID_QR: Code not recognized. Scan the QR or enter the 4-digit pass code or Student ID."
            )
        token_user_id = matched_user.id

    try:
        user = acquire_user_write_lock(db, token_user_id)
    except NotFoundError:
        raise InvalidQRError("INVALID_QR: Student account not found.") from None

    if user.role != "student":
        raise InvalidQRError("INVALID_QR: Meal QR belongs to a non-student account.")
    if user.canteen_frozen:
        raise InvalidQRError("PASS_FROZEN: This student account is frozen by the Mess Manager.")

    existing_checkin = db.execute(
        select(MealCheckin).where(
            MealCheckin.meal_id == meal_id,
            MealCheckin.user_id == token_user_id,
        )
    ).scalar_one_or_none()
    if existing_checkin is not None:
        checked_at = ensure_utc(existing_checkin.checked_in_at)
        db.commit()
        return CheckinResult(
            outcome="DUPLICATE_SCAN",
            allowed=False,
            message=f"Already scanned at {format_ist_time(checked_at)}.",
            checkin_type=existing_checkin.checkin_type,
            subject_name=user.name,
            subject_student_id=user.student_id,
            user_id=token_user_id,
            checked_in_at=checked_at,
        )

    pref = db.execute(
        select(MealPreference).where(
            MealPreference.meal_id == meal_id,
            MealPreference.user_id == token_user_id,
        )
    ).scalar_one_or_none()
    if pref is not None and pref.status == "skipped":
        opted_out_at = ensure_utc(pref.updated_at)
        db.commit()
        return CheckinResult(
            outcome="OPTED_OUT_BLOCK",
            allowed=False,
            message=f"Opted out at {format_ist_time(opted_out_at)} — cannot check in.",
            subject_name=user.name,
            subject_student_id=user.student_id,
            user_id=token_user_id,
            opted_out_at=opted_out_at,
        )

    outgoing_transfer = db.execute(
        select(MealTransfer).where(
            MealTransfer.meal_id == meal_id,
            MealTransfer.from_user_id == token_user_id,
            MealTransfer.status.in_(("active", "used")),
        )
    ).scalar_one_or_none()
    if outgoing_transfer is not None:
        recipient = db.get(User, outgoing_transfer.to_user_id)
        rec_name = recipient.name if recipient is not None else "a friend"
        db.commit()
        return CheckinResult(
            outcome="OPTED_OUT_BLOCK",
            allowed=False,
            message=(
                f"Meal transferred to {rec_name} ({outgoing_transfer.transfer_code}) — "
                "scan the transfer pass instead."
            ),
            subject_name=user.name,
            subject_student_id=user.student_id,
            user_id=token_user_id,
            opted_out_at=ensure_utc(outgoing_transfer.created_at),
        )

    # Auto-mark explicit eating attendance on scan so Prep Board & Monthly Bill stay synced.
    if pref is None:
        db.add(
            MealPreference(
                user_id=token_user_id,
                meal_id=meal_id,
                status="eating",
                updated_at=effective_now,
            )
        )
    deactivate_pass_code(
        db,
        pass_kind="meal_pass",
        user_id=token_user_id,
        meal_id=meal_id,
        mark_used=True,
        now_utc=effective_now,
    )
    checkin = MealCheckin(
        meal_id=meal_id,
        user_id=token_user_id,
        guest_pass_id=None,
        checkin_type="student",
        checked_in_at=effective_now,
    )
    db.add(checkin)
    payable_paise: int | None = None
    try:
        db.flush()
        bill = sync_user_monthly_bill(
            db,
            user,
            current_ist_month(effective_now),
            effective_now,
            commit=False,
        )
        payable_paise = int(bill.net_payable_paise)
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.execute(
            select(MealCheckin).where(
                MealCheckin.meal_id == meal_id,
                MealCheckin.user_id == token_user_id,
            )
        ).scalar_one_or_none()
        return CheckinResult(
            outcome="DUPLICATE_SCAN",
            allowed=False,
            message="Already checked in for this meal.",
            checkin_type=existing.checkin_type if existing else "student",
            subject_name=user.name,
            subject_student_id=user.student_id,
            user_id=token_user_id,
            checked_in_at=ensure_utc(existing.checked_in_at) if existing else None,
        )

    return CheckinResult(
        outcome="VERIFIED",
        allowed=True,
        message=f"Check-in verified for {user.name}. Attendance & bill updated.",
        checkin_type="student",
        subject_name=user.name,
        subject_student_id=user.student_id,
        user_id=token_user_id,
        checked_in_at=effective_now,
        attendance_marked=True,
        bill_updated=True,
        monthly_bill_payable_paise=payable_paise,
    )


def allow_emergency_walkin(
    db: Session,
    meal_id: int,
    user_id: int,
    now_utc: datetime | None = None,
) -> EmergencyWalkinResult:
    """Allow an opted-out student to eat by appending a walkin_penalty debit."""
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))

    try:
        user = acquire_user_write_lock(db, user_id)
        if user.role != "student":
            raise InvalidStateError("Emergency walk-in applies only to student accounts.")

        meal = db.get(Meal, meal_id)
        if meal is None:
            raise NotFoundError("Meal not found.")

        existing = db.execute(
            select(MealCheckin).where(
                MealCheckin.meal_id == meal_id,
                MealCheckin.user_id == user_id,
            )
        ).scalar_one_or_none()
        if existing is not None:
            raise DuplicateCheckinError("Student is already checked in for this meal.")

        pref = db.execute(
            select(MealPreference).where(
                MealPreference.meal_id == meal_id,
                MealPreference.user_id == user_id,
            )
        ).scalar_one_or_none()
        if pref is None or pref.status != "skipped":
            raise InvalidStateError("Student is not opted out for this meal.")

        net_credit = get_net_meal_opt_out_credit_paise(db, user_id, meal_id)
        penalty_paise = net_credit if net_credit > 0 else meal.credit_value_paise
        balance = get_user_balance_paise(db, user_id)
        if balance < penalty_paise:
            raise InsufficientCreditsError("Insufficient Credits")

        append_credit_ledger(
            db,
            user_id=user_id,
            meal_id=meal_id,
            delta_paise=-penalty_paise,
            tx_type="walkin_penalty",
            note=f"Emergency walk-in for {meal.meal_date} {meal.meal_type}",
            actor_label=format_actor_label(user),
            created_at=effective_now,
        )
        deactivate_pass_code(
            db,
            pass_kind="meal_pass",
            user_id=user_id,
            meal_id=meal_id,
            mark_used=True,
            now_utc=effective_now,
        )
        checkin = MealCheckin(
            meal_id=meal_id,
            user_id=user_id,
            guest_pass_id=None,
            checkin_type="emergency_walkin",
            checked_in_at=effective_now,
        )
        db.add(checkin)
        try:
            db.flush()
            sync_user_monthly_bill(
                db,
                user,
                current_ist_month(effective_now),
                effective_now,
                commit=False,
            )
            new_balance = get_user_balance_paise(db, user_id)
            db.commit()
        except IntegrityError:
            db.rollback()
            raise DuplicateCheckinError("Student is already checked in for this meal.") from None
        db.refresh(checkin)
        return EmergencyWalkinResult(
            checkin=checkin,
            penalty_paise=penalty_paise,
            balance_paise=new_balance,
        )
    except Exception:
        db.rollback()
        raise
