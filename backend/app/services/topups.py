"""Wallet & Canteen balance top-up service (manager-verified requests)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import CanteenTransaction, User, WalletTopupRequest
from .ledger import (
    ForbiddenError,
    InvalidStateError,
    NotFoundError,
    acquire_user_write_lock,
    append_credit_ledger,
    format_actor_label,
    get_user_balance_paise,
)
from .audit import record_audit_log
from .notifications import notify_role, notify_user


@dataclass(frozen=True)
class TopupView:
    topup: WalletTopupRequest
    student_name: str
    student_code: str | None = None
    student_role: str | None = None
    reviewed_by_label: str | None = None
    balance_paise: int | None = None


def _rupees_text(paise: int) -> str:
    if paise % 100 == 0:
        return f"₹{paise // 100}"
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
            raise NotFoundError("Account not found.")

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

        role_label = "Day Scholar" if student.role == "day_scholar" else "Hostel Student"
        notify_role(
            db,
            role="manager",
            notif_type="wallet_topup_requested",
            title=f"Top-Up Request: {_rupees_text(amount_paise)}",
            message=(
                f"{student.name} ({student.student_id or role_label}) requested "
                f"{_rupees_text(amount_paise)} via {payment_method.replace('_', ' ').upper()}"
                f"{f' (UTR: {topup.reference_note})' if topup.reference_note else ''}."
            ),
            related_id=topup.id,
            now_utc=effective_now,
        )
        db.commit()
        db.refresh(topup)
        return TopupView(
            topup=topup,
            student_name=student.name,
            student_code=student.student_id,
            student_role=student.role,
        )
    except Exception:
        db.rollback()
        raise


def list_topups(db: Session, viewer: User) -> list[TopupView]:
    stmt = select(WalletTopupRequest, User).join(
        User, User.id == WalletTopupRequest.student_id
    )
    if viewer.role != "manager":
        stmt = stmt.where(WalletTopupRequest.student_id == viewer.id)
    stmt = stmt.order_by(WalletTopupRequest.created_at.desc(), WalletTopupRequest.id.desc())
    rows = db.execute(stmt).all()

    reviewer_ids = {t.reviewed_by for t, _u in rows if t.reviewed_by is not None}
    reviewer_map: dict[int, str] = {}
    if reviewer_ids:
        reviewers = db.execute(select(User).where(User.id.in_(reviewer_ids))).scalars().all()
        for r in reviewers:
            reviewer_map[r.id] = r.student_id or r.name

    return [
        TopupView(
            topup=t,
            student_name=u.name,
            student_code=u.student_id,
            student_role=u.role,
            reviewed_by_label=reviewer_map.get(t.reviewed_by) if t.reviewed_by else None,
        )
        for t, u in rows
    ]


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
        return TopupView(
            topup=topup,
            student_name=student.name,
            student_code=student.student_id,
            student_role=student.role,
        )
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

        manager = db.get(User, manager_id)
        reviewer_label = (manager.student_id or manager.name) if manager else "Manager"
        topup.reviewed_by = manager_id
        topup.reviewed_at = effective_now

        if decision == "approve":
            topup.status = "approved"
            if student.role == "day_scholar":
                prev_bal = int(student.canteen_balance_paise or 0)
                new_bal = prev_bal + topup.amount_paise
                student.canteen_balance_paise = new_bal
                db.add(
                    CanteenTransaction(
                        user_id=student.id,
                        delta_paise=topup.amount_paise,
                        previous_balance_paise=prev_bal,
                        balance_after_paise=new_bal,
                        tx_type="topup",
                        note=(
                            f"Approved top-up #{topup.id}"
                            f"{f' · UTR {topup.reference_note}' if topup.reference_note else ''}"
                        ),
                        actor_label=format_actor_label(manager, fallback="Manager"),
                        performed_by=manager_id,
                        created_at=effective_now,
                    )
                )
                new_balance = new_bal
            else:
                append_credit_ledger(
                    db,
                    user_id=topup.student_id,
                    meal_id=None,
                    delta_paise=topup.amount_paise,
                    tx_type="wallet_topup",
                    note=(
                        f"Wallet top-up #{topup.id} "
                        f"({topup.payment_method.replace('_', ' ').upper()})"
                        f"{f' · UTR {topup.reference_note}' if topup.reference_note else ''}"
                    ),
                    actor_label=format_actor_label(manager, fallback="Manager"),
                    created_at=effective_now,
                )
                db.flush()
                new_balance = get_user_balance_paise(db, topup.student_id)

            notify_user(
                db,
                user_id=topup.student_id,
                notif_type="wallet_topup_approved",
                title=f"Balance Added: {_rupees_text(topup.amount_paise)}",
                message="Your top-up was verified and credited to your balance.",
                related_id=topup.id,
                now_utc=effective_now,
            )
        elif decision == "reject":
            cleaned = (reason or "").strip()
            if not cleaned:
                raise InvalidStateError("Rejection reason is required.")
            topup.status = "rejected"
            topup.rejection_reason = cleaned
            new_balance = (
                int(student.canteen_balance_paise or 0)
                if student.role == "day_scholar"
                else get_user_balance_paise(db, topup.student_id)
            )
            notify_user(
                db,
                user_id=topup.student_id,
                notif_type="wallet_topup_rejected",
                title="Top-Up Declined",
                message=f"Reason: {cleaned}",
                related_id=topup.id,
                now_utc=effective_now,
            )
        else:
            raise InvalidStateError(f"Unsupported review decision: {decision}")

        record_audit_log(
            db,
            actor=manager,
            action=f"topup_{decision}",
            target_type="wallet_topup",
            target_id=topup.id,
            summary=(
                f"{'Approved' if decision == 'approve' else 'Declined'} "
                f"{_rupees_text(topup.amount_paise)} top-up for {student.student_id or student.name}."
            ),
            now_utc=effective_now,
        )
        db.commit()
        db.refresh(topup)
        return TopupView(
            topup=topup,
            student_name=student.name,
            student_code=student.student_id,
            student_role=student.role,
            reviewed_by_label=reviewer_label,
            balance_paise=new_balance,
        )
    except Exception:
        db.rollback()
        raise
