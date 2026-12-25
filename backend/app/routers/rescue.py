"""API routes for meal transfers, surplus food-rescue alerts, and gentle no-show stats."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from ..auth import require_manager, require_student
from ..database import ensure_utc, get_db, get_utc_now
from ..models import User
from ..schemas import (
    MealTransferCreateRequest,
    MealTransferListResponse,
    MealTransferOut,
    NoShowStatsResponse,
    SurplusAlertCreateRequest,
    SurplusAlertOut,
    SurplusAlertUpdateRequest,
)
from ..services.ledger import (
    CutoffExpiredError,
    ForbiddenError,
    InvalidStateError,
    NotFoundError,
)
from ..services.rescue import (
    MealTransferView,
    SurplusAlertView,
    TransferConflictError,
    cancel_meal_transfer,
    create_meal_transfer,
    create_surplus_alert,
    get_student_no_show_stats,
    list_my_transfers,
    list_surplus_alerts,
    update_surplus_alert_status,
)

router = APIRouter(prefix="/api", tags=["rescue-transfers-surplus"])


def _to_transfer_out(view: MealTransferView) -> MealTransferOut:
    t = view.transfer
    m = view.meal
    return MealTransferOut(
        id=t.id,
        meal_id=t.meal_id,
        meal_date=m.meal_date,
        meal_type=m.meal_type,
        menu_items=m.menu_items,
        starts_at=ensure_utc(m.starts_at),
        ends_at=ensure_utc(m.ends_at),
        from_user_id=t.from_user_id,
        from_user_name=view.from_user_name,
        to_user_id=t.to_user_id,
        to_user_name=view.to_user_name,
        to_user_email=view.to_user_email,
        transfer_code=t.transfer_code,
        purpose=t.purpose,
        note=t.note,
        status=t.status,
        created_at=ensure_utc(t.created_at),
        used_at=ensure_utc(t.used_at) if t.used_at else None,
    )


def _to_alert_out(view: SurplusAlertView) -> SurplusAlertOut:
    a = view.alert
    m = view.meal
    return SurplusAlertOut(
        id=a.id,
        meal_id=a.meal_id,
        meal_date=m.meal_date,
        meal_type=m.meal_type,
        menu_items=m.menu_items,
        target_group=a.target_group,
        available_plates=a.available_plates,
        contact_name=a.contact_name,
        contact_phone=a.contact_phone,
        pickup_note=a.pickup_note,
        food_safety_checked=bool(getattr(a, "food_safety_checked", False)),
        handover_note=getattr(a, "handover_note", None),
        status=a.status,
        share_message=view.share_message,
        created_at=ensure_utc(a.created_at),
        updated_at=ensure_utc(a.updated_at),
    )


# --- Last-Minute Meal Transfers ---


@router.get("/transfers", response_model=MealTransferListResponse)
def get_my_transfers(
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
) -> MealTransferListResponse:
    sent, received = list_my_transfers(db, current_user.id)
    return MealTransferListResponse(
        sent=[_to_transfer_out(v) for v in sent],
        received=[_to_transfer_out(v) for v in received],
    )


@router.post("/transfers", response_model=MealTransferOut, status_code=status.HTTP_201_CREATED)
def transfer_meal(
    payload: MealTransferCreateRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> MealTransferOut:
    try:
        view = create_meal_transfer(
            db=db,
            from_user_id=current_user.id,
            meal_id=payload.meal_id,
            recipient_email=payload.recipient_email,
            purpose=payload.purpose,
            note=payload.note,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except CutoffExpiredError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except TransferConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_transfer_out(view)


@router.post("/transfers/{transfer_id}/cancel", response_model=MealTransferOut)
def cancel_transfer(
    transfer_id: int,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> MealTransferOut:
    try:
        view = cancel_meal_transfer(
            db=db,
            from_user_id=current_user.id,
            transfer_id=transfer_id,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except CutoffExpiredError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_transfer_out(view)


# --- Gentle No-Show Nudge ---


@router.get("/student/no-show-stats", response_model=NoShowStatsResponse)
def get_no_show_stats(
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> NoShowStatsResponse:
    stats = get_student_no_show_stats(db, current_user.id, now_utc=ensure_utc(now_utc))
    return NoShowStatsResponse(
        month_label=stats.month_label,
        no_show_count=stats.no_show_count,
        estimated_waste_kg=stats.estimated_waste_kg,
        nudge_message=stats.nudge_message,
    )


# --- Surplus Pool / Staff & NGO Rescue Alerts ---


@router.get("/manager/surplus-alerts", response_model=list[SurplusAlertOut])
def get_surplus_alerts(
    meal_id: int | None = Query(default=None, gt=0),
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> list[SurplusAlertOut]:
    return [_to_alert_out(v) for v in list_surplus_alerts(db, meal_id=meal_id)]


@router.post(
    "/manager/surplus-alerts",
    response_model=SurplusAlertOut,
    status_code=status.HTTP_201_CREATED,
)
def send_surplus_alert(
    payload: SurplusAlertCreateRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> SurplusAlertOut:
    try:
        view = create_surplus_alert(
            db=db,
            manager_id=manager.id,
            meal_id=payload.meal_id,
            target_group=payload.target_group,
            available_plates=payload.available_plates,
            contact_name=payload.contact_name,
            contact_phone=payload.contact_phone,
            pickup_note=payload.pickup_note,
            food_safety_checked=payload.food_safety_checked,
            handover_note=payload.handover_note,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    return _to_alert_out(view)


@router.patch("/manager/surplus-alerts/{alert_id}", response_model=SurplusAlertOut)
def update_surplus_alert(
    alert_id: int,
    payload: SurplusAlertUpdateRequest,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> SurplusAlertOut:
    try:
        view = update_surplus_alert_status(
            db=db,
            alert_id=alert_id,
            new_status=payload.status,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    return _to_alert_out(view)
