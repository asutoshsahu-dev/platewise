"""Concurrency-safe Day Scholar Canteen QR Pass, wallet top-ups, and shared pass service."""

from __future__ import annotations

import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import jwt
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import (
    create_canteen_qr_token,
    decode_typed_token,
    parse_canteen_pass_code,
    verify_canteen_pass_code_tag,
)
from .billing import current_ist_month, sync_user_monthly_bill
from .pass_codes import (
    deactivate_pass_code,
    get_or_issue_canteen_pass_code,
    issue_unique_pass_code,
    lookup_pass_code,
    normalize_four_digit_code,
)
from ..database import ensure_utc
from ..models import CanteenSharedPass, CanteenTransaction, User
from .ledger import (
    ForbiddenError,
    InsufficientCreditsError,
    InvalidStateError,
    NotFoundError,
    acquire_user_write_lock,
    format_actor_label,
)
from .notifications import notify_user

LOW_BALANCE_THRESHOLD_PAISE = 5000  # ₹50.00


class InvalidCanteenQRError(Exception):
    """Raised when a Canteen QR Pass or shared CS- pass is invalid, expired, or revoked."""


@dataclass(frozen=True)
class CanteenPassView:
    user: User
    pass_status: str
    qr_token: str
    pass_code: str
    shared_passes: list[CanteenSharedPass]
    transactions: list[tuple[CanteenTransaction, str | None]]
    effective_now: datetime


@dataclass(frozen=True)
class CanteenRedeemView:
    tx: CanteenTransaction
    owner: User
    shared_pass: CanteenSharedPass | None
    message: str
    code_rotated: bool = False
    bill_updated: bool = False


def compute_pass_status(balance_paise: int, is_frozen: bool) -> str:
    if is_frozen:
        return "frozen"
    if balance_paise <= 0:
        return "empty"
    if balance_paise < LOW_BALANCE_THRESHOLD_PAISE:
        return "low_balance"
    return "active"


def _expire_stale_shares(db: Session, owner_user_id: int, effective_now: datetime) -> bool:
    stmt = select(CanteenSharedPass).where(
        CanteenSharedPass.owner_user_id == owner_user_id,
        CanteenSharedPass.status == "active",
        CanteenSharedPass.expires_at <= effective_now,
    )
    stale = db.execute(stmt).scalars().all()
    if not stale:
        return False
    for sp in stale:
        sp.status = "expired"
    return True


def _load_transactions_with_codes(
    db: Session, user_id: int, limit: int = 50
) -> list[tuple[CanteenTransaction, str | None]]:
    rows = db.execute(
        select(CanteenTransaction, CanteenSharedPass.share_code)
        .outerjoin(CanteenSharedPass, CanteenSharedPass.id == CanteenTransaction.shared_pass_id)
        .where(CanteenTransaction.user_id == user_id)
        .order_by(CanteenTransaction.created_at.desc(), CanteenTransaction.id.desc())
        .limit(limit)
    ).all()
    return [(tx, code) for tx, code in rows]


def get_canteen_pass_view(
    db: Session, user_id: int, now_utc: datetime | None = None
) -> CanteenPassView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    user = db.get(User, user_id)
    if user is None:
        raise NotFoundError("Account not found.")
    if user.role != "day_scholar":
        raise ForbiddenError("Canteen QR Pass is available only to Day Scholars.")

    if _expire_stale_shares(db, user.id, effective_now):
        db.commit()

    shares = (
        db.execute(
            select(CanteenSharedPass)
            .where(CanteenSharedPass.owner_user_id == user.id)
            .order_by(CanteenSharedPass.created_at.desc(), CanteenSharedPass.id.desc())
            .limit(30)
        )
        .scalars()
        .all()
    )
    txs = _load_transactions_with_codes(db, user.id)
    pass_status = compute_pass_status(user.canteen_balance_paise, bool(user.canteen_frozen))
    qr_token = create_canteen_qr_token(user, now_utc=effective_now)
    pass_code = get_or_issue_canteen_pass_code(db, user=user, now_utc=effective_now)
    return CanteenPassView(
        user=user,
        pass_status=pass_status,
        qr_token=qr_token,
        pass_code=pass_code,
        shared_passes=list(shares),
        transactions=txs,
        effective_now=effective_now,
    )


def topup_canteen_balance(
    db: Session,
    user_id: int,
    amount_paise: int,
    note: str | None = None,
    now_utc: datetime | None = None,
) -> CanteenPassView:
    if amount_paise < 100 or amount_paise > 500000:
        raise InvalidStateError("Top-up amount must be between ₹1 and ₹5,000.")
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        user = acquire_user_write_lock(db, user_id)
        if user.role != "day_scholar":
            raise ForbiddenError("Canteen wallet top-ups are restricted to Day Scholars.")

        prev_bal = user.canteen_balance_paise
        user.canteen_balance_paise += amount_paise
        cleaned_note = (note or "").strip() or "Canteen QR Pass top-up"
        db.add(
            CanteenTransaction(
                user_id=user.id,
                delta_paise=amount_paise,
                previous_balance_paise=prev_bal,
                balance_after_paise=user.canteen_balance_paise,
                tx_type="topup",
                note=cleaned_note,
                actor_label=format_actor_label(user),
                performed_by=user.id,
                created_at=effective_now,
            )
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return get_canteen_pass_view(db, user_id, now_utc=effective_now)


def set_canteen_freeze(
    db: Session,
    user_id: int,
    frozen: bool,
    now_utc: datetime | None = None,
) -> CanteenPassView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        user = acquire_user_write_lock(db, user_id)
        if user.role != "day_scholar":
            raise ForbiddenError("Day Scholar access required.")
        user.canteen_frozen = bool(frozen)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return get_canteen_pass_view(db, user_id, now_utc=effective_now)


def rotate_canteen_qr(
    db: Session,
    user_id: int,
    now_utc: datetime | None = None,
) -> CanteenPassView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        user = acquire_user_write_lock(db, user_id)
        if user.role != "day_scholar":
            raise ForbiddenError("Day Scholar access required.")
        old_qv = int(user.canteen_qr_version or 1)
        deactivate_pass_code(
            db,
            pass_kind="canteen_pass",
            user_id=user.id,
            ref_id=old_qv,
            mark_used=False,
            now_utc=effective_now,
        )
        user.canteen_qr_version = old_qv + 1
        db.flush()
        get_or_issue_canteen_pass_code(
            db, user=user, now_utc=effective_now, commit_if_created=False
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return get_canteen_pass_view(db, user_id, now_utc=effective_now)


def create_shared_canteen_pass(
    db: Session,
    owner_user_id: int,
    max_amount_paise: int,
    expires_in_minutes: int,
    single_use: bool = True,
    recipient_label: str | None = None,
    now_utc: datetime | None = None,
) -> CanteenSharedPass:
    if max_amount_paise < 100 or max_amount_paise > 500000:
        raise InvalidStateError("Spending limit must be between ₹1 and ₹5,000.")
    if expires_in_minutes < 5 or expires_in_minutes > 1440:
        raise InvalidStateError("Expiry must be between 5 minutes and 24 hours.")
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        owner = acquire_user_write_lock(db, owner_user_id)
        if owner.role != "day_scholar":
            raise ForbiddenError("Day Scholar access required.")
        if owner.canteen_frozen:
            raise InvalidStateError("Unfreeze your Canteen Pass before sharing it.")
        if owner.canteen_balance_paise < max_amount_paise:
            raise InsufficientCreditsError(
                "Spending limit exceeds your available Canteen Pass balance."
            )

        _expire_stale_shares(db, owner.id, effective_now)
        code_row = issue_unique_pass_code(
            db,
            pass_kind="canteen_share",
            user_id=owner.id,
            now_utc=effective_now,
        )
        share_code = code_row.code
        sp = CanteenSharedPass(
            owner_user_id=owner.id,
            share_code=share_code,
            recipient_label=(recipient_label or "").strip() or None,
            max_amount_paise=max_amount_paise,
            spent_paise=0,
            single_use=bool(single_use),
            expires_at=effective_now + timedelta(minutes=expires_in_minutes),
            status="active",
            created_at=effective_now,
        )
        db.add(sp)
        db.flush()
        code_row.ref_id = sp.id
        db.commit()
        db.refresh(sp)
        return sp
    except Exception:
        db.rollback()
        raise


def revoke_shared_canteen_pass(
    db: Session,
    owner_user_id: int,
    share_id: int,
    now_utc: datetime | None = None,
) -> CanteenSharedPass:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        prelim = db.get(CanteenSharedPass, share_id)
        if prelim is None:
            raise NotFoundError("Shared pass not found.")
        if prelim.owner_user_id != owner_user_id:
            raise ForbiddenError("You can only revoke your own shared passes.")

        # Always lock owner user row BEFORE locking CanteenSharedPass to match redeem lock order.
        acquire_user_write_lock(db, owner_user_id)
        stmt = select(CanteenSharedPass).where(CanteenSharedPass.id == share_id)
        bind = db.get_bind()
        if bind is not None and bind.dialect.name == "postgresql":
            stmt = stmt.with_for_update()
        sp = db.execute(stmt).scalar_one_or_none()
        if sp is None:
            raise NotFoundError("Shared pass not found.")
        if sp.status == "revoked":
            db.commit()
            return sp
        if sp.status == "used":
            raise InvalidStateError("Shared pass has already been used.")
        if sp.status == "expired" or ensure_utc(sp.expires_at) <= effective_now:
            sp.status = "expired"
            db.commit()
            raise InvalidStateError("Shared pass has already expired.")

        sp.status = "revoked"
        sp.revoked_at = effective_now
        deactivate_pass_code(
            db,
            code=sp.share_code,
            pass_kind="canteen_share",
            ref_id=sp.id,
            mark_used=False,
            now_utc=effective_now,
        )
        db.commit()
        db.refresh(sp)
        return sp
    except Exception:
        db.rollback()
        raise


def redeem_canteen_qr(
    db: Session,
    manager_id: int,
    code: str,
    amount_paise: int,
    note: str | None = None,
    now_utc: datetime | None = None,
) -> CanteenRedeemView:
    cleaned = code.strip()
    if not cleaned:
        raise InvalidCanteenQRError("QR code cannot be blank.")
    if amount_paise < 100 or amount_paise > 500000:
        raise InvalidStateError("Charge amount must be between ₹1 and ₹5,000.")
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))

    normalized = re.sub(r"\s+", "", cleaned).upper()
    four_digit = normalize_four_digit_code(cleaned)
    if four_digit is not None:
        code_row = lookup_pass_code(db, four_digit)
        if code_row is None:
            raise InvalidCanteenQRError("INVALID_QR: 4-digit canteen code not found.")
        if code_row.pass_kind in ("meal_pass", "guest_pass", "meal_transfer"):
            raise InvalidCanteenQRError(
                "This is a Hostel Mess code — switch scanner to Hostel QR mode."
            )
        if code_row.pass_kind == "canteen_share":
            return _redeem_shared_pass(db, manager_id, four_digit, amount_paise, note, effective_now)
        if not code_row.is_active or code_row.used_at is not None or code_row.user_id is None:
            raise InvalidCanteenQRError(
                "INVALID_QR: This 4-digit code was already used or rotated — ask the student for their new code."
            )
        try:
            owner = acquire_user_write_lock(db, int(code_row.user_id))
            if owner.role != "day_scholar":
                raise InvalidCanteenQRError("INVALID_QR: Account is not a Day Scholar.")
            if code_row.ref_id is not None and int(owner.canteen_qr_version or 1) != int(code_row.ref_id):
                raise InvalidCanteenQRError(
                    "INVALID_QR: This 4-digit code has already been rotated and replaced."
                )
            return _charge_owner_canteen(db, manager_id, owner, amount_paise, note, effective_now)
        except Exception:
            db.rollback()
            raise

    if normalized.startswith("CS-"):
        return _redeem_shared_pass(db, manager_id, normalized, amount_paise, note, effective_now)
    if normalized.startswith("CP"):
        return _redeem_owner_pass_code(db, manager_id, normalized, amount_paise, note, effective_now)
    if normalized.startswith("DS-") or normalized.startswith("HS-"):
        raise InvalidCanteenQRError(
            "For security, enter the student's one-time 4-digit code shown below their QR."
        )
    return _redeem_owner_jwt(db, manager_id, cleaned, amount_paise, note, effective_now)


def _redeem_shared_pass(
    db: Session,
    manager_id: int,
    share_code: str,
    amount_paise: int,
    note: str | None,
    effective_now: datetime,
) -> CanteenRedeemView:
    try:
        prelim = db.execute(
            select(CanteenSharedPass).where(CanteenSharedPass.share_code == share_code)
        ).scalar_one_or_none()
        if prelim is None:
            raise InvalidCanteenQRError("INVALID_QR: Shared canteen pass not found.")

        owner = acquire_user_write_lock(db, prelim.owner_user_id)
        stmt = select(CanteenSharedPass).where(CanteenSharedPass.id == prelim.id)
        bind = db.get_bind()
        if bind is not None and bind.dialect.name == "postgresql":
            stmt = stmt.with_for_update()
        sp = db.execute(stmt).scalar_one_or_none()
        if sp is None:
            raise InvalidCanteenQRError("INVALID_QR: Shared canteen pass not found.")
        if sp.status == "revoked":
            raise InvalidCanteenQRError("REVOKED_PASS: This shared pass was revoked by its owner.")
        if sp.status == "used":
            raise InvalidCanteenQRError("USED_PASS: This shared pass has already been redeemed.")
        if sp.status == "expired" or ensure_utc(sp.expires_at) <= effective_now:
            sp.status = "expired"
            db.commit()
            raise InvalidCanteenQRError("EXPIRED_PASS: This shared pass has expired.")
        if owner.canteen_frozen:
            raise InvalidCanteenQRError("PASS_FROZEN: Owner froze their Canteen Pass.")

        remaining = sp.max_amount_paise - sp.spent_paise
        if amount_paise > remaining:
            raise InsufficientCreditsError(
                f"Exceeds shared pass remaining limit (Rs. {remaining // 100}.{remaining % 100:02d})."
            )
        if owner.canteen_balance_paise < amount_paise:
            raise InsufficientCreditsError("Owner has insufficient Canteen Pass balance.")

        prev_bal = owner.canteen_balance_paise
        owner.canteen_balance_paise -= amount_paise
        sp.spent_paise += amount_paise
        if sp.single_use or sp.spent_paise >= sp.max_amount_paise:
            sp.status = "used"
            sp.used_at = effective_now
            deactivate_pass_code(
                db,
                code=sp.share_code,
                pass_kind="canteen_share",
                ref_id=sp.id,
                mark_used=True,
                now_utc=effective_now,
            )

        manager = db.get(User, manager_id)
        label = sp.recipient_label or "shared user"
        tx_note = (note or "").strip() or f"Shared pass scan ({label})"
        tx = CanteenTransaction(
            user_id=owner.id,
            shared_pass_id=sp.id,
            delta_paise=-amount_paise,
            previous_balance_paise=prev_bal,
            balance_after_paise=owner.canteen_balance_paise,
            tx_type="shared_scan",
            note=tx_note,
            actor_label=format_actor_label(manager, fallback="Manager"),
            performed_by=manager_id,
            created_at=effective_now,
        )
        db.add(tx)
        db.flush()

        notify_user(
            db,
            user_id=owner.id,
            notif_type="canteen_shared_used",
            title=f"Shared Pass Used (₹{amount_paise // 100}.{amount_paise % 100:02d})",
            message=f"{label} spent at the canteen using {sp.share_code}.",
            related_id=sp.id,
            now_utc=effective_now,
        )
        if owner.canteen_balance_paise < LOW_BALANCE_THRESHOLD_PAISE:
            notify_user(
                db,
                user_id=owner.id,
                notif_type="canteen_low_balance",
                title="Low Canteen Balance",
                message=f"Only ₹{owner.canteen_balance_paise // 100}.{owner.canteen_balance_paise % 100:02d} left — top up soon.",
                related_id=tx.id,
                now_utc=effective_now,
            )
        sync_user_monthly_bill(
            db,
            owner,
            current_ist_month(effective_now),
            effective_now,
            commit=False,
        )
        db.commit()
        db.refresh(tx)
        db.refresh(sp)
        return CanteenRedeemView(
            tx=tx,
            owner=owner,
            shared_pass=sp,
            message=f"Charged ₹{amount_paise // 100}.{amount_paise % 100:02d} via shared pass ({label}).",
            code_rotated=False,
            bill_updated=True,
        )
    except Exception:
        db.rollback()
        raise


def _charge_owner_canteen(
    db: Session,
    manager_id: int,
    owner: User,
    amount_paise: int,
    note: str | None,
    effective_now: datetime,
) -> CanteenRedeemView:
    if owner.role != "day_scholar":
        raise InvalidCanteenQRError("INVALID_QR: Account is not a Day Scholar.")
    if owner.canteen_frozen:
        raise InvalidCanteenQRError("PASS_FROZEN: This Canteen Pass is currently frozen.")
    if owner.canteen_balance_paise < amount_paise:
        raise InsufficientCreditsError("Insufficient Canteen Pass balance.")

    prev_bal = owner.canteen_balance_paise
    owner.canteen_balance_paise -= amount_paise
    manager = db.get(User, manager_id)
    tx = CanteenTransaction(
        user_id=owner.id,
        delta_paise=-amount_paise,
        previous_balance_paise=prev_bal,
        balance_after_paise=owner.canteen_balance_paise,
        tx_type="canteen_scan",
        note=(note or "").strip() or "Canteen counter scan",
        actor_label=format_actor_label(manager, fallback="Manager"),
        performed_by=manager_id,
        created_at=effective_now,
    )
    db.add(tx)
    db.flush()

    notify_user(
        db,
        user_id=owner.id,
        notif_type="canteen_scan",
        title=f"Canteen Charge: ₹{amount_paise // 100}.{amount_paise % 100:02d}",
        message=f"Remaining balance: ₹{owner.canteen_balance_paise // 100}.{owner.canteen_balance_paise % 100:02d}.",
        related_id=tx.id,
        now_utc=effective_now,
    )
    if owner.canteen_balance_paise < LOW_BALANCE_THRESHOLD_PAISE:
        notify_user(
            db,
            user_id=owner.id,
            notif_type="canteen_low_balance",
            title="Low Canteen Balance",
            message=f"Only ₹{owner.canteen_balance_paise // 100}.{owner.canteen_balance_paise % 100:02d} left — top up soon.",
            related_id=tx.id,
            now_utc=effective_now,
        )
    # Mark the used 4-digit code non-repeatable and auto-rotate to a fresh unique code immediately.
    old_qv = int(owner.canteen_qr_version or 1)
    deactivate_pass_code(
        db,
        pass_kind="canteen_pass",
        user_id=owner.id,
        ref_id=old_qv,
        mark_used=True,
        now_utc=effective_now,
    )
    owner.canteen_qr_version = old_qv + 1
    db.flush()
    get_or_issue_canteen_pass_code(
        db, user=owner, now_utc=effective_now, commit_if_created=False
    )
    sync_user_monthly_bill(
        db,
        owner,
        current_ist_month(effective_now),
        effective_now,
        commit=False,
    )

    db.commit()
    db.refresh(tx)
    return CanteenRedeemView(
        tx=tx,
        owner=owner,
        shared_pass=None,
        message=f"Charged ₹{amount_paise // 100}.{amount_paise % 100:02d} to {owner.name}. Old code retired.",
        code_rotated=True,
        bill_updated=True,
    )


def _redeem_owner_pass_code(
    db: Session,
    manager_id: int,
    pass_code: str,
    amount_paise: int,
    note: str | None,
    effective_now: datetime,
) -> CanteenRedeemView:
    parsed = parse_canteen_pass_code(pass_code)
    if parsed is None:
        raise InvalidCanteenQRError("INVALID_QR: Invalid canteen pass code format (expected CP-...).")
    owner_id, tag = parsed
    try:
        owner = acquire_user_write_lock(db, owner_id)
        if owner.role != "day_scholar":
            raise InvalidCanteenQRError("INVALID_QR: Account is not a Day Scholar.")
        if not verify_canteen_pass_code_tag(owner, tag):
            raise InvalidCanteenQRError(
                "INVALID_QR: Pass code is invalid or was replaced by Rotate QR."
            )
        return _charge_owner_canteen(db, manager_id, owner, amount_paise, note, effective_now)
    except Exception:
        db.rollback()
        raise


def _redeem_owner_jwt(
    db: Session,
    manager_id: int,
    qr_token: str,
    amount_paise: int,
    note: str | None,
    effective_now: datetime,
) -> CanteenRedeemView:
    try:
        decoded = decode_typed_token(qr_token, "canteen_qr", now_utc=effective_now)
        owner_id = int(decoded["sub"])
        qr_version = int(decoded.get("qv", 1))
    except (jwt.InvalidTokenError, KeyError, ValueError):
        raise InvalidCanteenQRError("INVALID_QR: Malformed, expired, or forged canteen QR.") from None

    try:
        owner = acquire_user_write_lock(db, owner_id)
        if owner.role != "day_scholar":
            raise InvalidCanteenQRError("INVALID_QR: Account is not a Day Scholar.")
        if int(owner.canteen_qr_version or 1) != qr_version:
            raise InvalidCanteenQRError("INVALID_QR: This QR has been rotated and replaced.")
        return _charge_owner_canteen(db, manager_id, owner, amount_paise, note, effective_now)
    except Exception:
        db.rollback()
        raise


def list_all_canteen_transactions(
    db: Session, limit: int = 100
) -> list[tuple[CanteenTransaction, str, str | None]]:
    rows = db.execute(
        select(CanteenTransaction, User.name, CanteenSharedPass.share_code)
        .join(User, User.id == CanteenTransaction.user_id)
        .outerjoin(CanteenSharedPass, CanteenSharedPass.id == CanteenTransaction.shared_pass_id)
        .order_by(CanteenTransaction.created_at.desc(), CanteenTransaction.id.desc())
        .limit(limit)
    ).all()
    return [(tx, name, code) for tx, name, code in rows]
