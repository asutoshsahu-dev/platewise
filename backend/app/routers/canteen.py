"""API routes for Admin/Manager account provisioning and Day Scholar Canteen QR Pass."""

from __future__ import annotations

import csv
import io
import os
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..auth import hash_password, require_day_scholar, require_manager
from ..database import ensure_utc, get_db, get_utc_now
from ..models import CanteenSharedPass, CanteenTransaction, CreditLedger, MonthlyBill, Notification, User
from ..services.billing import (
    auto_finalize_past_month_bills,
    current_ist_month,
    serialize_bill,
    sync_user_monthly_bill,
)
from ..schemas import (
    CanteenFreezeRequest,
    CanteenPassOut,
    CanteenRedeemOut,
    CanteenRedeemRequest,
    CanteenShareCreateRequest,
    CanteenSharedPassOut,
    CanteenTopupRequest,
    CanteenTransactionOut,
    CsvImportRequest,
    CsvImportResponse,
    CsvImportSkippedRow,
    DeleteUserResponse,
    ManagerResetPasswordRequest,
    ManagerUpdateUserRequest,
    ProvisionUserRequest,
    UserOut,
    format_paise_rupees,
)
from ..services.canteen import (
    LOW_BALANCE_THRESHOLD_PAISE,
    CanteenPassView,
    InvalidCanteenQRError,
    create_shared_canteen_pass,
    get_canteen_pass_view,
    list_all_canteen_transactions,
    redeem_canteen_qr,
    revoke_shared_canteen_pass,
    rotate_canteen_qr,
    set_canteen_freeze,
    topup_canteen_balance,
)
from ..services.audit import record_audit_log
from ..services.ledger import (
    ForbiddenError,
    InsufficientCreditsError,
    InvalidStateError,
    NotFoundError,
    format_actor_label,
)

router = APIRouter(prefix="/api", tags=["canteen-and-provisioning"])


def _share_out(sp: CanteenSharedPass) -> CanteenSharedPassOut:
    remaining = max(0, sp.max_amount_paise - sp.spent_paise)
    return CanteenSharedPassOut(
        id=sp.id,
        owner_user_id=sp.owner_user_id,
        share_code=sp.share_code,
        recipient_label=sp.recipient_label,
        max_amount_paise=sp.max_amount_paise,
        max_amount_rupees=format_paise_rupees(sp.max_amount_paise),
        spent_paise=sp.spent_paise,
        spent_rupees=format_paise_rupees(sp.spent_paise),
        remaining_paise=remaining,
        remaining_rupees=format_paise_rupees(remaining),
        single_use=bool(sp.single_use),
        status=sp.status,
        expires_at=ensure_utc(sp.expires_at),
        created_at=ensure_utc(sp.created_at),
        used_at=ensure_utc(sp.used_at) if sp.used_at else None,
        revoked_at=ensure_utc(sp.revoked_at) if sp.revoked_at else None,
    )


def _tx_out(
    tx: CanteenTransaction, *, share_code: str | None = None, student_name: str | None = None
) -> CanteenTransactionOut:
    return CanteenTransactionOut(
        id=tx.id,
        user_id=tx.user_id,
        student_name=student_name,
        shared_pass_id=tx.shared_pass_id,
        share_code=share_code,
        delta_paise=tx.delta_paise,
        delta_rupees=format_paise_rupees(tx.delta_paise),
        previous_balance_paise=tx.previous_balance_paise,
        balance_after_paise=tx.balance_after_paise,
        balance_after_rupees=format_paise_rupees(tx.balance_after_paise),
        tx_type=tx.tx_type,
        note=tx.note,
        actor_label=tx.actor_label,
        created_at=ensure_utc(tx.created_at),
    )


def _pass_out(view: CanteenPassView) -> CanteenPassOut:
    u = view.user
    return CanteenPassOut(
        user_id=u.id,
        student_id=u.student_id,
        name=u.name,
        email=u.email,
        balance_paise=u.canteen_balance_paise,
        balance_rupees=format_paise_rupees(u.canteen_balance_paise),
        is_frozen=bool(u.canteen_frozen),
        pass_status=view.pass_status,
        qr_token=view.qr_token,
        pass_code=view.pass_code,
        qr_version=int(u.canteen_qr_version or 1),
        low_balance_threshold_paise=LOW_BALANCE_THRESHOLD_PAISE,
        shared_passes=[_share_out(sp) for sp in view.shared_passes],
        transactions=[_tx_out(tx, share_code=code) for tx, code in view.transactions],
        server_now=view.effective_now,
    )


# --- Admin / Manager Account Provisioning ---


@router.get("/manager/users", response_model=list[UserOut])
def list_managed_users(
    role: Literal["all", "student", "day_scholar", "manager", "dean"] = Query(default="all"),
    limit: int | None = Query(default=None, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> list[UserOut]:
    stmt = select(User).order_by(User.created_at.desc(), User.id.desc())
    if role != "all":
        stmt = stmt.where(User.role == role)
    if offset > 0:
        stmt = stmt.offset(offset)
    if limit is not None:
        stmt = stmt.limit(limit)
    users = db.execute(stmt).scalars().all()
    if not users:
        return []
    user_ids = [u.id for u in users]
    bal_rows = db.execute(
        select(CreditLedger.user_id, func.coalesce(func.sum(CreditLedger.delta_paise), 0))
        .where(CreditLedger.user_id.in_(user_ids))
        .group_by(CreditLedger.user_id)
    ).all()
    bal_map = {int(uid): int(total) for uid, total in bal_rows}
    results: list[UserOut] = []
    for u in users:
        out = UserOut.model_validate(u)
        out.wallet_balance_paise = (
            int(u.canteen_balance_paise or 0)
            if u.role == "day_scholar"
            else max(0, bal_map.get(u.id, 0))
        )
        results.append(out)
    return results


@router.post("/manager/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def provision_student_account(
    payload: ProvisionUserRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> UserOut:
    effective_now = ensure_utc(now_utc)
    duplicate = db.execute(
        select(User.id).where(
            or_(User.email == payload.email, User.student_id == payload.student_id)
        )
    ).scalar_one_or_none()
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email or Student ID already exists.",
        )

    starter_paise = payload.initial_canteen_balance_paise if payload.role == "day_scholar" else 0
    user = User(
        student_id=payload.student_id,
        name=payload.name,
        email=payload.email,
        password_hash=hash_password(payload.password),
        role=payload.role,
        hostel_block=payload.hostel_block if payload.role == "student" else None,
        room_no=payload.room_no if payload.role == "student" else None,
        phone=payload.phone,
        diet_preference=payload.diet_preference,
        canteen_balance_paise=starter_paise,
        canteen_frozen=False,
        canteen_qr_version=1,
        must_change_password=True,
        created_at=effective_now,
    )
    db.add(user)
    try:
        db.flush()
        if starter_paise > 0:
            db.add(
                CanteenTransaction(
                    user_id=user.id,
                    delta_paise=starter_paise,
                    previous_balance_paise=0,
                    balance_after_paise=starter_paise,
                    tx_type="topup",
                    note=f"Opening balance provisioned by {manager.name}",
                    actor_label=format_actor_label(manager),
                    performed_by=manager.id,
                    created_at=effective_now,
                )
            )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email or Student ID already exists.",
        ) from None
    db.refresh(user)
    return UserOut.model_validate(user)


@router.patch("/manager/users/{user_id}", response_model=UserOut)
def update_managed_user(
    user_id: int,
    payload: ManagerUpdateUserRequest,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> UserOut:
    """Update a Hostel Student or Day Scholar's profile details (Manager only)."""
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")
    if target.role in ("manager", "dean"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Manager and Dean accounts cannot be modified from this directory.",
        )

    provided = payload.model_fields_set
    for required_field in ("student_id", "name", "email"):
        if required_field in provided and getattr(payload, required_field) is None:
            raise HTTPException(
                status_code=422,
                detail=f"{required_field.replace('_', ' ').title()} cannot be blank.",
            )

    if "email" in provided and payload.email is not None and payload.email != target.email:
        dup_email = db.execute(
            select(User.id).where(User.email == payload.email, User.id != target.id)
        ).scalar_one_or_none()
        if dup_email is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Another account already uses this email address.",
            )
        target.email = payload.email

    if (
        "student_id" in provided
        and payload.student_id is not None
        and payload.student_id != target.student_id
    ):
        dup_sid = db.execute(
            select(User.id).where(User.student_id == payload.student_id, User.id != target.id)
        ).scalar_one_or_none()
        if dup_sid is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Another account already uses this Student ID.",
            )
        target.student_id = payload.student_id

    if "name" in provided and payload.name is not None:
        target.name = payload.name
    if "phone" in provided:
        target.phone = payload.phone
    if "diet_preference" in provided:
        target.diet_preference = payload.diet_preference
    if "role" in provided and payload.role is not None:
        target.role = payload.role
    if "canteen_frozen" in provided and payload.canteen_frozen is not None:
        was_frozen = bool(target.canteen_frozen)
        target.canteen_frozen = bool(payload.canteen_frozen)
        if not was_frozen and target.canteen_frozen:
            target.token_version = int(target.token_version or 1) + 1
        record_audit_log(
            db,
            actor=_manager,
            action="user_freeze" if target.canteen_frozen else "user_unfreeze",
            target_type="user",
            target_id=target.id,
            summary=f"{'Froze' if target.canteen_frozen else 'Unfroze'} {target.student_id or target.name} ({target.role}).",
        )
    else:
        record_audit_log(
            db,
            actor=_manager,
            action="user_update",
            target_type="user",
            target_id=target.id,
            summary=f"Updated account details for {target.student_id or target.name}.",
        )
    if target.role == "student":
        if "hostel_block" in provided:
            target.hostel_block = payload.hostel_block
        if "room_no" in provided:
            target.room_no = payload.room_no
    else:
        target.hostel_block = None
        target.room_no = None

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Another account already uses this email address or Student ID.",
        ) from None
    db.refresh(target)
    return UserOut.model_validate(target)


@router.post("/manager/users/{user_id}/reset-password")
def reset_managed_user_password(
    user_id: int,
    payload: ManagerResetPasswordRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, str]:
    """Force-reset a student or day scholar password even if they changed it previously."""
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")
    if target.role in ("manager", "dean"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Manager and Dean passwords cannot be reset from this directory.",
        )

    effective_now = ensure_utc(now_utc)
    target.password_hash = hash_password(payload.new_password)
    target.must_change_password = True
    target.token_version = int(target.token_version or 1) + 1
    record_audit_log(
        db,
        actor=manager,
        action="user_password_reset",
        target_type="user",
        target_id=target.id,
        summary=f"Reset password and revoked active sessions for {target.student_id or target.name}.",
        now_utc=effective_now,
    )
    db.add(
        Notification(
            user_id=target.id,
            notif_type="password_reset_by_manager",
            title="Password Updated by Mess Manager",
            message=(
                f"Your account password was updated by {manager.name}. "
                "Sign in with the new password provided by the mess office."
            ),
            is_read=False,
            created_at=effective_now,
        )
    )
    db.commit()
    return {"message": f"Password updated successfully for {target.name}."}


@router.delete("/manager/users/{user_id}", response_model=DeleteUserResponse)
def delete_managed_user(
    user_id: int,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> DeleteUserResponse:
    """Permanently delete a Hostel Student or Day Scholar account (Manager only)."""
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")
    if target.id == manager.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You cannot delete your own manager account.",
        )
    if target.role in ("manager", "dean"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Manager and Dean accounts cannot be deleted.",
        )

    wallet_bal = int(
        target.canteen_balance_paise or 0
        if target.role == "day_scholar"
        else db.execute(
            select(func.coalesce(func.sum(CreditLedger.delta_paise), 0)).where(
                CreditLedger.user_id == target.id
            )
        ).scalar_one()
    )
    if wallet_bal > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Cannot delete account with a positive wallet balance (₹{wallet_bal / 100:.2f}). "
                "Freeze the account instead or settle the balance first."
            ),
        )

    deleted_id = target.id
    deleted_email = target.email
    deleted_name = target.name

    record_audit_log(
        db,
        actor=manager,
        action="user_delete",
        target_type="user",
        target_id=deleted_id,
        summary=f"Deleted {target.role} account {target.student_id or deleted_email}.",
    )
    # Use SQL-level DELETE so ON DELETE CASCADE / SET NULL runs atomically in the DB engine
    # without triggering ORM single-row before_delete guards on append-only ledger tables.
    db.execute(delete(User).where(User.id == deleted_id))
    db.commit()
    db.expire_all()
    return DeleteUserResponse(
        deleted_user_id=deleted_id,
        email=deleted_email,
        name=deleted_name,
        message=f"Deleted account for {deleted_name} ({deleted_email}).",
    )


def _normalize_csv_role(raw: str) -> str | None:
    cleaned = (raw or "").strip().lower().replace("-", "_").replace(" ", "_")
    if cleaned in ("student", "hostel", "hostel_student", "resident"):
        return "student"
    if cleaned in ("day_scholar", "dayscholar", "day"):
        return "day_scholar"
    return None


@router.post("/manager/users/import-csv", response_model=CsvImportResponse)
def import_users_csv(
    payload: CsvImportRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> CsvImportResponse:
    """Bulk-provision Hostel Student & Day Scholar accounts from CSV text with row-level validation."""
    effective_now = ensure_utc(now_utc)
    reader = csv.DictReader(io.StringIO(payload.csv_text.lstrip("\ufeff").strip()))
    if not reader.fieldnames:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="CSV header row is required (student_id,name,role,phone,initial_password).",
        )

    existing_emails = {
        str(e).lower() for e in db.execute(select(User.email)).scalars().all() if e
    }
    existing_sids = {
        str(s).upper() for s in db.execute(select(User.student_id)).scalars().all() if s
    }

    created_users: list[User] = []
    skipped_rows: list[CsvImportSkippedRow] = []

    for idx, raw_row in enumerate(reader, start=2):
        row = {str(k).strip().lower(): (str(v).strip() if v is not None else "") for k, v in raw_row.items() if k}
        sid = row.get("student_id", "").upper()
        name = row.get("name", "")
        role = _normalize_csv_role(row.get("role", ""))
        phone = row.get("phone", "") or None
        initial_pw = row.get("initial_password", "") or row.get("password", "")
        email = (row.get("email", "") or (f"{sid.lower()}@platewise.edu" if sid else "")).lower()
        hostel_block = row.get("hostel_block", "") or None
        room_no = row.get("room_no", "") or None
        diet = row.get("diet_preference", "").lower() or None
        if diet not in (None, "veg", "non_veg", "eggetarian", "jain"):
            diet = None

        if len(sid) < 2:
            skipped_rows.append(CsvImportSkippedRow(row=idx, student_id=sid, reason="Missing or short student_id."))
            continue
        if not name:
            skipped_rows.append(CsvImportSkippedRow(row=idx, student_id=sid, reason="Missing name."))
            continue
        if role is None:
            skipped_rows.append(CsvImportSkippedRow(row=idx, student_id=sid, reason="Role must be student or day_scholar."))
            continue
        if len(initial_pw) < 6 or len(initial_pw.encode("utf-8")) > 72:
            skipped_rows.append(CsvImportSkippedRow(row=idx, student_id=sid, reason="Password must be 6-72 characters."))
            continue
        if "@" not in email:
            skipped_rows.append(CsvImportSkippedRow(row=idx, student_id=sid, reason="Invalid email address."))
            continue
        if sid in existing_sids:
            skipped_rows.append(CsvImportSkippedRow(row=idx, student_id=sid, reason="Duplicate student_id."))
            continue
        if email in existing_emails:
            skipped_rows.append(CsvImportSkippedRow(row=idx, student_id=sid, reason=f"Duplicate email ({email})."))
            continue

        opening_paise = 0
        raw_bal = row.get("initial_balance", "")
        if role == "day_scholar" and raw_bal:
            try:
                opening_paise = max(0, min(500000, int(round(float(raw_bal) * 100))))
            except ValueError:
                opening_paise = 0

        user = User(
            student_id=sid,
            name=name[:100],
            email=email[:150],
            password_hash=hash_password(initial_pw),
            role=role,
            hostel_block=hostel_block if role == "student" else None,
            room_no=room_no if role == "student" else None,
            phone=phone[:30] if phone else None,
            diet_preference=diet,
            canteen_balance_paise=opening_paise,
            canteen_frozen=False,
            canteen_qr_version=1,
            must_change_password=True,
            created_at=effective_now,
        )
        db.add(user)
        db.flush()
        if opening_paise > 0:
            db.add(
                CanteenTransaction(
                    user_id=user.id,
                    delta_paise=opening_paise,
                    previous_balance_paise=0,
                    balance_after_paise=opening_paise,
                    tx_type="topup",
                    note=f"Opening balance (CSV import by {manager.name})",
                    actor_label=format_actor_label(manager),
                    performed_by=manager.id,
                    created_at=effective_now,
                )
            )
        existing_sids.add(sid)
        existing_emails.add(email)
        created_users.append(user)

    db.commit()
    for u in created_users:
        db.refresh(u)

    return CsvImportResponse(
        created_count=len(created_users),
        skipped_count=len(skipped_rows),
        created=[UserOut.model_validate(u) for u in created_users],
        skipped=skipped_rows,
    )


# --- Day Scholar Canteen QR Pass ---


@router.get("/canteen/pass", response_model=CanteenPassOut)
def get_my_canteen_pass(
    current_user: User = Depends(require_day_scholar),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> CanteenPassOut:
    view = get_canteen_pass_view(db, current_user.id, now_utc=ensure_utc(now_utc))
    return _pass_out(view)


@router.post("/canteen/topup", response_model=CanteenPassOut)
def topup_my_canteen_pass(
    payload: CanteenTopupRequest,
    current_user: User = Depends(require_day_scholar),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> CanteenPassOut:
    # Block unverified direct self-topups on deployed Vercel environments;
    # production Day Scholar top-ups must go through manager-verified /api/wallet/topups.
    allow_direct = os.getenv(
        "ALLOW_DIRECT_CANTEEN_TOPUP", "false" if os.getenv("VERCEL") else "true"
    ).lower() in ("1", "true", "yes")
    if not allow_direct:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Direct self-topup is disabled in production. "
                "Please submit a top-up request for Mess Manager verification."
            ),
        )
    try:
        view = topup_canteen_balance(
            db,
            user_id=current_user.id,
            amount_paise=payload.amount_paise,
            note=payload.note,
            now_utc=ensure_utc(now_utc),
        )
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    return _pass_out(view)


@router.post("/canteen/freeze", response_model=CanteenPassOut)
def toggle_canteen_pass_freeze(
    payload: CanteenFreezeRequest,
    current_user: User = Depends(require_day_scholar),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> CanteenPassOut:
    view = set_canteen_freeze(
        db, user_id=current_user.id, frozen=payload.frozen, now_utc=ensure_utc(now_utc)
    )
    return _pass_out(view)


@router.post("/canteen/rotate-qr", response_model=CanteenPassOut)
def rotate_my_canteen_qr(
    current_user: User = Depends(require_day_scholar),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> CanteenPassOut:
    view = rotate_canteen_qr(db, user_id=current_user.id, now_utc=ensure_utc(now_utc))
    return _pass_out(view)


@router.post("/canteen/shares", response_model=CanteenSharedPassOut, status_code=status.HTTP_201_CREATED)
def create_share_pass(
    payload: CanteenShareCreateRequest,
    current_user: User = Depends(require_day_scholar),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> CanteenSharedPassOut:
    try:
        sp = create_shared_canteen_pass(
            db,
            owner_user_id=current_user.id,
            max_amount_paise=payload.max_amount_paise,
            expires_in_minutes=payload.expires_in_minutes,
            single_use=payload.single_use,
            recipient_label=payload.recipient_label,
            now_utc=ensure_utc(now_utc),
        )
    except InsufficientCreditsError as exc:
        raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _share_out(sp)


@router.post("/canteen/shares/{share_id}/revoke", response_model=CanteenSharedPassOut)
def revoke_share_pass(
    share_id: int,
    current_user: User = Depends(require_day_scholar),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> CanteenSharedPassOut:
    try:
        sp = revoke_shared_canteen_pass(
            db,
            owner_user_id=current_user.id,
            share_id=share_id,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _share_out(sp)


@router.get("/canteen/transactions", response_model=list[CanteenTransactionOut])
def get_my_canteen_transactions(
    current_user: User = Depends(require_day_scholar),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> list[CanteenTransactionOut]:
    view = get_canteen_pass_view(db, current_user.id, now_utc=ensure_utc(now_utc))
    return [_tx_out(tx, share_code=code) for tx, code in view.transactions]


# --- Manager Canteen Redemption & Ledger ---


@router.post("/manager/canteen/redeem", response_model=CanteenRedeemOut)
def redeem_canteen_pass_route(
    payload: CanteenRedeemRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> CanteenRedeemOut:
    try:
        view = redeem_canteen_qr(
            db,
            manager_id=manager.id,
            code=payload.code,
            amount_paise=payload.amount_paise,
            note=payload.note,
            now_utc=ensure_utc(now_utc),
        )
    except InvalidCanteenQRError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    except InsufficientCreditsError as exc:
        raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None

    return CanteenRedeemOut(
        tx_id=view.tx.id,
        owner_user_id=view.owner.id,
        owner_name=view.owner.name,
        owner_student_id=view.owner.student_id,
        amount_paise=-view.tx.delta_paise,
        amount_rupees=format_paise_rupees(-view.tx.delta_paise),
        balance_after_paise=view.tx.balance_after_paise,
        balance_after_rupees=format_paise_rupees(view.tx.balance_after_paise),
        tx_type=view.tx.tx_type,
        shared_pass_code=view.shared_pass.share_code if view.shared_pass else None,
        shared_pass_status=view.shared_pass.status if view.shared_pass else None,
        code_rotated=bool(view.code_rotated),
        bill_updated=bool(view.bill_updated),
        message=view.message,
        created_at=ensure_utc(view.tx.created_at),
    )


@router.get("/canteen/monthly-bills")
def get_my_canteen_monthly_bills(
    current_user: User = Depends(require_day_scholar),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    effective_now = ensure_utc(now_utc)
    auto_finalize_past_month_bills(db, now_utc=effective_now)
    cur_m = current_ist_month(effective_now)
    sync_user_monthly_bill(db, current_user, cur_m, effective_now, commit=True)
    rows = (
        db.execute(
            select(MonthlyBill)
            .where(MonthlyBill.user_id == current_user.id)
            .order_by(MonthlyBill.bill_month.desc())
            .limit(12)
        )
        .scalars()
        .all()
    )
    return {
        "current_month": cur_m,
        "bills": [serialize_bill(b, current_user) for b in rows],
    }


@router.get("/manager/canteen/ledger", response_model=list[CanteenTransactionOut])
def get_all_canteen_ledger(
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> list[CanteenTransactionOut]:
    rows = list_all_canteen_transactions(db)
    return [_tx_out(tx, share_code=code, student_name=name) for tx, name, code in rows]
