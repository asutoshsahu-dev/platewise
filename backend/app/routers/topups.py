"""API routes for student wallet balance top-ups and manager verification."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth import require_hostel_or_manager, require_manager, require_student
from ..database import ensure_utc, get_db, get_utc_now
from ..models import User
from ..schemas import (
    WalletDemoTopupRequest,
    WalletTopupCreateRequest,
    WalletTopupOut,
    WalletTopupReviewRequest,
    format_paise_rupees,
)
from ..services.ledger import ForbiddenError, InvalidStateError, NotFoundError
from ..services.topups import (
    TopupView,
    cancel_topup_request,
    create_topup_request,
    instant_demo_topup,
    list_topups,
    review_topup_request,
)

router = APIRouter(prefix="/api", tags=["wallet-topups"])


def _to_out(view: TopupView) -> WalletTopupOut:
    t = view.topup
    return WalletTopupOut(
        id=t.id,
        student_id=t.student_id,
        student_name=view.student_name,
        amount_paise=t.amount_paise,
        amount_rupees=format_paise_rupees(t.amount_paise),
        payment_method=t.payment_method,
        reference_note=t.reference_note,
        status=t.status,
        rejection_reason=t.rejection_reason,
        created_at=ensure_utc(t.created_at),
        reviewed_at=ensure_utc(t.reviewed_at) if t.reviewed_at else None,
        balance_paise=view.balance_paise,
        balance_rupees=(
            format_paise_rupees(view.balance_paise) if view.balance_paise is not None else None
        ),
    )


@router.get("/wallet/topups", response_model=list[WalletTopupOut])
def get_wallet_topups(
    current_user: User = Depends(require_hostel_or_manager),
    db: Session = Depends(get_db),
) -> list[WalletTopupOut]:
    return [_to_out(v) for v in list_topups(db, current_user)]


@router.post(
    "/wallet/topups",
    response_model=WalletTopupOut,
    status_code=status.HTTP_201_CREATED,
)
def request_wallet_topup(
    payload: WalletTopupCreateRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> WalletTopupOut:
    try:
        view = create_topup_request(
            db,
            student_id=current_user.id,
            amount_paise=payload.amount_paise,
            payment_method=payload.payment_method,
            reference_note=payload.reference_note,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    return _to_out(view)


@router.post(
    "/wallet/topups/demo-instant",
    response_model=WalletTopupOut,
    status_code=status.HTTP_201_CREATED,
)
def demo_instant_wallet_topup(
    payload: WalletDemoTopupRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> WalletTopupOut:
    try:
        view = instant_demo_topup(
            db,
            student_id=current_user.id,
            amount_paise=payload.amount_paise,
            now_utc=ensure_utc(now_utc),
        )
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    return _to_out(view)


@router.post("/wallet/topups/{topup_id}/cancel", response_model=WalletTopupOut)
def cancel_wallet_topup_route(
    topup_id: int,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> WalletTopupOut:
    try:
        view = cancel_topup_request(
            db,
            student_id=current_user.id,
            topup_id=topup_id,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_out(view)


@router.post("/manager/wallet/topups/{topup_id}/review", response_model=WalletTopupOut)
def review_wallet_topup_route(
    topup_id: int,
    payload: WalletTopupReviewRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> WalletTopupOut:
    try:
        view = review_topup_request(
            db,
            manager_id=manager.id,
            topup_id=topup_id,
            decision=payload.decision,
            reason=payload.reason,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_out(view)
