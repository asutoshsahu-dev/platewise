"""Paid special meal requests: approval -> wallet payment -> prepare or refund with reason."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import CreditLedger, SpecialMealRequest, User
from .ledger import (
    ForbiddenError,
    InsufficientCreditsError,
    InvalidStateError,
    NotFoundError,
    acquire_user_write_lock,
    append_credit_ledger,
    format_actor_label,
    get_user_balance_paise,
)
from .notifications import notify_role, notify_user


@dataclass(frozen=True)
class SpecialRequestView:
    request: SpecialMealRequest
    student_name: str
    balance_paise: int | None = None


def _rupees_text(paise: int) -> str:
    return f"₹{paise // 100}.{paise % 100:02d}"


def _lock_request(db: Session, request_id: int) -> SpecialMealRequest:
    stmt = select(SpecialMealRequest).where(SpecialMealRequest.id == request_id)
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()
    req = db.execute(stmt).scalar_one_or_none()
    if req is None:
        raise NotFoundError("Special request not found.")
    return req


def create_special_request(
    db: Session,
    student_id: int,
    dish_name: str,
    meal_date: date,
    meal_type: str,
    notes: str | None = None,
    now_utc: datetime | None = None,
) -> SpecialRequestView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        student = db.get(User, student_id)
        if student is None:
            raise NotFoundError("Student not found.")

        req = SpecialMealRequest(
            student_id=student_id,
            dish_name=dish_name.strip(),
            meal_date=meal_date,
            meal_type=meal_type,
            notes=notes.strip() if notes and notes.strip() else None,
            status="pending_approval",
            created_at=effective_now,
            updated_at=effective_now,
        )
        db.add(req)
        db.flush()

        notify_role(
            db,
            role="manager",
            notif_type="special_request_created",
            title=f"New Special Request: {req.dish_name}",
            message=(
                f"{student.name} requested {req.dish_name} for "
                f"{req.meal_date.isoformat()} ({req.meal_type}). Review and set price."
            ),
            related_id=req.id,
            now_utc=effective_now,
        )
        db.commit()
        db.refresh(req)
        return SpecialRequestView(request=req, student_name=student.name)
    except Exception:
        db.rollback()
        raise


def list_special_requests(db: Session, viewer: User) -> list[SpecialRequestView]:
    stmt = select(SpecialMealRequest, User.name).join(
        User, User.id == SpecialMealRequest.student_id
    )
    if viewer.role != "manager":
        stmt = stmt.where(SpecialMealRequest.student_id == viewer.id)
    stmt = stmt.order_by(SpecialMealRequest.created_at.desc(), SpecialMealRequest.id.desc())
    rows = db.execute(stmt).all()
    return [SpecialRequestView(request=req, student_name=name) for req, name in rows]


def cancel_special_request(
    db: Session,
    student_id: int,
    request_id: int,
    now_utc: datetime | None = None,
) -> SpecialRequestView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        student = acquire_user_write_lock(db, student_id)
        req = _lock_request(db, request_id)
        if req.student_id != student_id:
            raise ForbiddenError("You can only cancel your own special requests.")
        if req.status not in ("pending_approval", "awaiting_payment"):
            raise InvalidStateError(
                f"Cannot cancel a request with status '{req.status}'."
            )
        req.status = "cancelled"
        req.updated_at = effective_now
        db.commit()
        db.refresh(req)
        return SpecialRequestView(request=req, student_name=student.name)
    except Exception:
        db.rollback()
        raise


def decide_special_request(
    db: Session,
    request_id: int,
    decision: str,
    price_paise: int | None = None,
    manager_note: str | None = None,
    reason: str | None = None,
    now_utc: datetime | None = None,
) -> SpecialRequestView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        req = _lock_request(db, request_id)
        student = db.get(User, req.student_id)
        student_name = student.name if student else "Student"

        if req.status != "pending_approval":
            raise InvalidStateError(
                f"Request cannot be decided from status '{req.status}'."
            )

        req.decided_at = effective_now
        req.updated_at = effective_now
        if decision == "accept":
            if price_paise is None or price_paise <= 0:
                raise InvalidStateError("A positive price is required to accept a request.")
            req.status = "awaiting_payment"
            req.price_paise = price_paise
            req.manager_note = manager_note.strip() if manager_note and manager_note.strip() else None
            notify_user(
                db,
                user_id=req.student_id,
                notif_type="special_request_accepted",
                title=f"Approved: {req.dish_name}",
                message=(
                    f"Manager accepted your request! Please pay {_rupees_text(price_paise)} "
                    f"from your wallet so the kitchen starts preparation."
                ),
                related_id=req.id,
                now_utc=effective_now,
            )
        elif decision == "reject":
            cleaned_reason = (reason or "").strip()
            if not cleaned_reason:
                raise InvalidStateError("Rejection reason is required.")
            req.status = "rejected"
            req.rejection_reason = cleaned_reason
            notify_user(
                db,
                user_id=req.student_id,
                notif_type="special_request_rejected",
                title=f"Declined: {req.dish_name}",
                message=f"Reason: {cleaned_reason}",
                related_id=req.id,
                now_utc=effective_now,
            )
        else:
            raise InvalidStateError(f"Unsupported decision: {decision}")

        db.commit()
        db.refresh(req)
        return SpecialRequestView(request=req, student_name=student_name)
    except Exception:
        db.rollback()
        raise


def pay_special_request(
    db: Session,
    student_id: int,
    request_id: int,
    now_utc: datetime | None = None,
) -> SpecialRequestView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        student = acquire_user_write_lock(db, student_id)
        req = _lock_request(db, request_id)
        if req.student_id != student_id:
            raise ForbiddenError("You can only pay for your own special requests.")
        if req.status != "awaiting_payment":
            raise InvalidStateError(
                f"Request is not awaiting payment (current status: '{req.status}')."
            )
        if req.price_paise is None or req.price_paise <= 0:
            raise InvalidStateError("No payment amount has been set for this request.")

        balance = get_user_balance_paise(db, student_id)
        if balance < req.price_paise:
            raise InsufficientCreditsError("Insufficient Credits")

        append_credit_ledger(
            db,
            user_id=student_id,
            meal_id=None,
            delta_paise=-req.price_paise,
            tx_type="special_request_debit",
            note=f"Special request #{req.id} for {req.dish_name}",
            actor_label=format_actor_label(student),
            created_at=effective_now,
        )
        req.status = "paid"
        req.paid_at = effective_now
        req.updated_at = effective_now
        if req.manager_note and "pay to confirm" in req.manager_note.lower():
            req.manager_note = "Payment received — queued for kitchen prep."

        notify_role(
            db,
            role="manager",
            notif_type="special_request_paid",
            title=f"Paid: {req.dish_name}",
            message=(
                f"{student.name} paid {_rupees_text(req.price_paise)} for {req.dish_name} "
                f"({req.meal_date.isoformat()} {req.meal_type}). Ready to prepare."
            ),
            related_id=req.id,
            now_utc=effective_now,
        )
        db.flush()
        new_balance = get_user_balance_paise(db, student_id)
        db.commit()
        db.refresh(req)
        return SpecialRequestView(
            request=req, student_name=student.name, balance_paise=new_balance
        )
    except Exception:
        db.rollback()
        raise


def fulfill_special_request(
    db: Session,
    request_id: int,
    action: str,
    reason: str | None = None,
    now_utc: datetime | None = None,
) -> SpecialRequestView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        # Read student_id first so we always lock user row consistently with pay_special_request.
        prelim = db.get(SpecialMealRequest, request_id)
        if prelim is None:
            raise NotFoundError("Special request not found.")
        student = acquire_user_write_lock(db, prelim.student_id)
        req = _lock_request(db, request_id)

        if req.status not in ("paid", "preparing"):
            raise InvalidStateError(
                f"Only paid requests can be prepared or refunded (current status: '{req.status}')."
            )

        if action == "preparing":
            req.status = "preparing"
            req.updated_at = effective_now
        elif action == "prepared":
            req.status = "prepared"
            req.prepared_at = effective_now
            req.updated_at = effective_now
            notify_user(
                db,
                user_id=req.student_id,
                notif_type="special_request_prepared",
                title=f"Ready: {req.dish_name}",
                message=(
                    f"Your special meal for {req.meal_date.isoformat()} ({req.meal_type}) "
                    f"has been prepared."
                ),
                related_id=req.id,
                now_utc=effective_now,
            )
        elif action == "not_prepared":
            cleaned_reason = (reason or "").strip()
            if not cleaned_reason:
                raise InvalidStateError(
                    "Please explain why the meal was not prepared before refunding."
                )
            debit = db.execute(
                select(CreditLedger).where(
                    CreditLedger.user_id == req.student_id,
                    CreditLedger.tx_type == "special_request_debit",
                    CreditLedger.note.like(f"Special request #{req.id} %"),
                )
            ).scalar_one_or_none()
            refund_paise = -debit.delta_paise if debit is not None else int(req.price_paise or 0)
            if refund_paise <= 0:
                raise InvalidStateError("No valid payment found to refund.")

            req.status = "refunded"
            req.not_prepared_reason = cleaned_reason
            req.refunded_at = effective_now
            req.updated_at = effective_now

            append_credit_ledger(
                db,
                user_id=req.student_id,
                meal_id=None,
                delta_paise=refund_paise,
                tx_type="special_request_refund",
                note=f"Refund special request #{req.id}: {cleaned_reason}",
                actor_label="System",
                created_at=effective_now,
            )
            notify_user(
                db,
                user_id=req.student_id,
                notif_type="special_request_refunded",
                title=f"Refunded: {req.dish_name}",
                message=(
                    f"Sorry, your meal could not be prepared — {cleaned_reason}. "
                    f"{_rupees_text(refund_paise)} has been refunded to your wallet."
                ),
                related_id=req.id,
                now_utc=effective_now,
            )
        else:
            raise InvalidStateError(f"Unsupported fulfillment action: {action}")

        db.flush()
        new_balance = get_user_balance_paise(db, req.student_id)
        db.commit()
        db.refresh(req)
        return SpecialRequestView(
            request=req, student_name=student.name, balance_paise=new_balance
        )
    except Exception:
        db.rollback()
        raise
