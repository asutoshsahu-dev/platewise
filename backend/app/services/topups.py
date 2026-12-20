"""Wallet balance top-up service (manager-verified requests + demo-only sandbox top-up)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import CreditLedger, User, WalletTopupRequest
from .ledger import (
    ForbiddenError,
    InvalidStateError,
    NotFoundError,
    acquire_user_write_lock,
    get_user_balance_paise,
)
from .notifications import notify_role, notify_user


@dataclass(frozen=True)
class TopupView:
    topup: WalletTopupRequest
    student_name: str
    balance_paise: int | None = None


def _rupees_text(paise: int) -> str:
    return f"₹{paise // 100}.{paise % 100:02d}"


def create_topup_request(
    db: Session,
    student_id: int,
    amount_paise: int,
    payment_method: str,
    reference_note: str | None = None,
    now_utc: datetime | None = None,
) -> TopupView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        student = db.get(User, student_id)
        if student is None:
            raise NotFoundError("Student not found.")

        topup = WalletTopupRequest(
            student_id=student_id,
            amount_paise=amount_paise,
            payment_method=payment_method,
            reference_note=reference_note.strip() if reference_note and reference_note.strip() else None,
            status="pending",
            created_at=effective_now,
        )
        db.add(topup)
        db.flush()

        notify_role(
            db,
            role="manager",
            notif_type="wallet_topup_requested",
            title=f"Wallet Top-Up Request: {_rupees_text(amount_paise)}",
            message=(
                f"{student.name} requested {_rupees_text(amount_paise)} via "
                f"{payment_method.replace('_', ' ').upper()}"
                f"{f' (Ref: {topup.reference_note})' if topup.reference_note else ''}."
            ),
            related_id=topup.id,
            now_utc=effective_now,
        )
        db.commit()
        db.refresh(topup)
        return TopupView(topup=topup, student_name=student.name)
    except Exception:
        db.rollback()
        raise


def instant_demo_topup(
    db: Session,
    student_id: int,
    amount_paise: int,
    now_utc: datetime | None = None,
) -> TopupView:
    """Credit a demo sandbox wallet instantly; strictly forbidden for non-demo accounts."""
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        student = acquire_user_write_lock(db, student_id)
        if not student.is_demo:
            raise ForbiddenError(
                "Instant top-up is only available for demo accounts. Submit a top-up request for manager verification."
            )

        topup = WalletTopupRequest(
            student_id=student_id,
            amount_paise=amount_paise,
            payment_method="demo_sandbox",
            reference_note="Instant demo sandbox credit (no real money)",
            status="approved",
            created_at=effective_now,
            reviewed_at=effective_now,
        )
        db.add(topup)
        db.flush()

        db.add(
            CreditLedger(
                user_id=student_id,
                meal_id=None,
                delta_paise=amount_paise,
                tx_type="wallet_topup",
                note=f"Demo sandbox top-up #{topup.id}",
                created_at=effective_now,
            )
        )
        db.flush()
        new_balance = get_user_balance_paise(db, student_id)
        db.commit()
        db.refresh(topup)
        return TopupView(topup=topup, student_name=student.name, balance_paise=new_balance)
    except Exception:
        db.rollback()
        raise


def list_topups(db: Session, viewer: User) -> list[TopupView]:
    stmt = select(WalletTopupRequest, User.name).join(
        User, User.id == WalletTopupRequest.student_id
    )
    if viewer.role != "manager":
        stmt = stmt.where(WalletTopupRequest.student_id == viewer.id)
    stmt = stmt.order_by(WalletTopupRequest.created_at.desc(), WalletTopupRequest.id.desc())
    rows = db.execute(stmt).all()
    return [TopupView(topup=t, student_name=name) for t, name in rows]


def cancel_topup_request(
    db: Session,
    student_id: int,
    topup_id: int,
    now_utc: datetime | None = None,
) -> TopupView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        student = acquire_user_write_lock(db, student_id)
        topup = db.get(WalletTopupRequest, topup_id)
        if topup is None:
            raise NotFoundError("Top-up request not found.")
        if topup.student_id != student_id:
            raise ForbiddenError("You can only cancel your own top-up requests.")
        if topup.status != "pending":
            raise InvalidStateError(f"Cannot cancel top-up with status '{topup.status}'.")

        topup.status = "cancelled"
        topup.reviewed_at = effective_now
        db.commit()
        db.refresh(topup)
        return TopupView(topup=topup, student_name=student.name)
    except Exception:
        db.rollback()
        raise


def review_topup_request(
    db: Session,
    manager_id: int,
    topup_id: int,
    decision: str,
    reason: str | None = None,
    now_utc: datetime | None = None,
) -> TopupView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        prelim = db.get(WalletTopupRequest, topup_id)
        if prelim is None:
            raise NotFoundError("Top-up request not found.")
        student = acquire_user_write_lock(db, prelim.student_id)
        topup_stmt = select(WalletTopupRequest).where(WalletTopupRequest.id == topup_id)
        bind = db.get_bind()
        if bind is not None and bind.dialect.name == "postgresql":
            topup_stmt = topup_stmt.with_for_update()
        topup = db.execute(topup_stmt).scalar_one_or_none()
        if topup is None:
            raise NotFoundError("Top-up request not found.")
        if topup.status != "pending":
            raise InvalidStateError(f"Top-up request is already '{topup.status}'.")

        topup.reviewed_by = manager_id
        topup.reviewed_at = effective_now
        if decision == "approve":
            topup.status = "approved"
            db.add(
                CreditLedger(
                    user_id=topup.student_id,
                    meal_id=None,
                    delta_paise=topup.amount_paise,
                    tx_type="wallet_topup",
                    note=(
                        f"Wallet top-up #{topup.id} "
                        f"({topup.payment_method.replace('_', ' ').upper()})"
                    ),
                    created_at=effective_now,
                )
            )
            notify_user(
                db,
                user_id=topup.student_id,
                notif_type="wallet_topup_approved",
                title=f"Balance Added: {_rupees_text(topup.amount_paise)}",
                message="Your wallet top-up was verified and credited to your ledger.",
                related_id=topup.id,
                now_utc=effective_now,
            )
        elif decision == "reject":
            cleaned = (reason or "").strip()
            if not cleaned:
                raise InvalidStateError("Rejection reason is required.")
            topup.status = "rejected"
            topup.rejection_reason = cleaned
            notify_user(
                db,
                user_id=topup.student_id,
                notif_type="wallet_topup_rejected",
                title="Wallet Top-Up Declined",
                message=f"Reason: {cleaned}",
                related_id=topup.id,
                now_utc=effective_now,
            )
        else:
            raise InvalidStateError(f"Unsupported review decision: {decision}")

        db.flush()
        new_balance = get_user_balance_paise(db, topup.student_id)
        db.commit()
        db.refresh(topup)
        return TopupView(topup=topup, student_name=student.name, balance_paise=new_balance)
    except Exception:
        db.rollback()
        raise
