"""Manager API routes: meals, prep summary, QR check-in, forecast, and waste analytics."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..auth import require_manager
from ..database import ensure_utc, get_db, get_utc_now
from ..models import (
    CreditLedger,
    GuestPass,
    Meal,
    MealCheckin,
    MealPreference,
    MealTransfer,
    User,
    WasteLog,
)
from ..schedules import ist_today
from ..schemas import (
    AnalyticsResponse,
    CheckinVerifyRequest,
    CheckinVerifyResponse,
    EmergencyWalkinRequest,
    EmergencyWalkinResponse,
    MealCreateRequest,
    MealForecastItem,
    MealOut,
    MealUpdateRequest,
    PrepSummaryResponse,
    TopSkippedMealItem,
    WasteLogOut,
    WasteLogRequest,
    WasteTrendItem,
    format_paise_rupees,
)
from ..services.checkin import (
    DuplicateCheckinError,
    InvalidQRError,
    allow_emergency_walkin,
    verify_checkin_qr,
)
from ..services.forecast import forecast_upcoming_meals
from ..services.ledger import InsufficientCreditsError, InvalidStateError, NotFoundError
from ..services.polls import auto_finalize_expired_polls

ESTIMATED_KG_PER_SKIPPED_MEAL = 0.35

router = APIRouter(prefix="/api/manager", tags=["manager"])


@router.get("/meals", response_model=list[MealOut])
def list_meals(
    scope: Literal["upcoming_7", "all"] = Query(default="upcoming_7"),
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> list[MealOut]:
    effective_now = ensure_utc(now_utc)
    auto_finalize_expired_polls(db, now_utc=effective_now)
    if scope == "all":
        stmt = select(Meal).order_by(Meal.meal_date.desc(), Meal.starts_at.desc(), Meal.id.desc())
    else:
        today = ist_today(effective_now)
        # Manager default schedule strictly shows 7 days (Today + next 6 days).
        end_date = today + timedelta(days=6)
        stmt = (
            select(Meal)
            .where(Meal.meal_date >= today, Meal.meal_date <= end_date)
            .order_by(Meal.meal_date.asc(), Meal.starts_at.asc(), Meal.id.asc())
        )
    meals = db.execute(stmt).scalars().all()
    return [MealOut.model_validate(meal) for meal in meals]


@router.post("/meals", response_model=MealOut, status_code=status.HTTP_201_CREATED)
def create_meal(
    payload: MealCreateRequest,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> MealOut:
    meal = Meal(
        meal_date=payload.meal_date,
        meal_type=payload.meal_type,
        menu_items=payload.menu_items.strip(),
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
        cutoff_at=payload.cutoff_at,
        credit_value_paise=payload.credit_value_paise,
        guest_price_paise=payload.guest_price_paise,
        day_tag=payload.day_tag,
        dietary_options=payload.dietary_options,
    )
    db.add(meal)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A meal already exists for this date and meal_type.",
        ) from None
    db.refresh(meal)
    return MealOut.model_validate(meal)


@router.patch("/meals/{meal_id}", response_model=MealOut)
def update_meal(
    meal_id: int,
    payload: MealUpdateRequest,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> MealOut:
    meal = db.get(Meal, meal_id)
    if meal is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Meal not found.")

    if payload.menu_items is not None:
        meal.menu_items = payload.menu_items
    if payload.credit_value_paise is not None:
        meal.credit_value_paise = payload.credit_value_paise
    if payload.guest_price_paise is not None:
        meal.guest_price_paise = payload.guest_price_paise
    if payload.day_tag is not None:
        meal.day_tag = payload.day_tag
    if "dietary_options" in payload.model_fields_set:
        meal.dietary_options = payload.dietary_options

    db.commit()
    db.refresh(meal)
    return MealOut.model_validate(meal)


@router.get("/prep-summary", response_model=PrepSummaryResponse)
def get_prep_summary(
    meal_id: int = Query(gt=0),
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> PrepSummaryResponse:
    meal = db.get(Meal, meal_id)
    if meal is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Meal not found.")

    effective_now = ensure_utc(now_utc)
    ends_at = ensure_utc(meal.ends_at)
    seconds_until_end = max(0, int((ends_at - effective_now).total_seconds()))
    is_meal_ended = effective_now >= ends_at
    in_last_30_mins = (0 < seconds_until_end <= 1800) or is_meal_ended

    total_students = int(
        db.execute(select(func.count(User.id)).where(User.role == "student")).scalar_one()
    )
    skipped_count = int(
        db.execute(
            select(func.count(MealPreference.id)).where(
                MealPreference.meal_id == meal_id,
                MealPreference.status == "skipped",
            )
        ).scalar_one()
    )
    eating_count = max(0, total_students - skipped_count)
    active_guest_passes = int(
        db.execute(
            select(func.count(GuestPass.id)).where(
                GuestPass.meal_id == meal_id,
                GuestPass.status == "active",
            )
        ).scalar_one()
    )
    used_guest_passes = int(
        db.execute(
            select(func.count(GuestPass.id)).where(
                GuestPass.meal_id == meal_id,
                GuestPass.status == "used",
            )
        ).scalar_one()
    )
    active_transfers = int(
        db.execute(
            select(func.count(MealTransfer.id)).where(
                MealTransfer.meal_id == meal_id,
                MealTransfer.status == "active",
            )
        ).scalar_one()
    )
    used_transfers = int(
        db.execute(
            select(func.count(MealTransfer.id)).where(
                MealTransfer.meal_id == meal_id,
                MealTransfer.status == "used",
            )
        ).scalar_one()
    )
    checked_in_count = int(
        db.execute(
            select(func.count(MealCheckin.id)).where(MealCheckin.meal_id == meal_id)
        ).scalar_one()
    )
    plates_to_cook = eating_count + active_guest_passes + used_guest_passes
    unclaimed_plates = max(0, plates_to_cook - checked_in_count)
    return PrepSummaryResponse(
        meal_id=meal_id,
        total_students=total_students,
        eating_count=eating_count,
        skipped_count=skipped_count,
        guest_passes_count=active_guest_passes,
        used_guest_passes_count=used_guest_passes,
        active_transfers_count=active_transfers,
        used_transfers_count=used_transfers,
        plates_to_cook=plates_to_cook,
        checked_in_count=checked_in_count,
        unclaimed_plates=unclaimed_plates,
        seconds_until_end=seconds_until_end,
        in_last_30_mins=in_last_30_mins,
        is_meal_ended=is_meal_ended,
    )


@router.post("/checkin/verify", response_model=CheckinVerifyResponse)
def verify_checkin(
    payload: CheckinVerifyRequest,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> CheckinVerifyResponse:
    try:
        res = verify_checkin_qr(
            db=db,
            meal_id=payload.meal_id,
            qr_payload=payload.qr_payload,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except InvalidQRError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None

    return CheckinVerifyResponse(
        outcome=res.outcome,
        allowed=res.allowed,
        message=res.message,
        checkin_type=res.checkin_type,
        subject_name=res.subject_name,
        user_id=res.user_id,
        guest_pass_id=res.guest_pass_id,
        checked_in_at=res.checked_in_at,
        opted_out_at=res.opted_out_at,
    )


@router.post("/checkin/emergency-walkin", response_model=EmergencyWalkinResponse)
def emergency_walkin(
    payload: EmergencyWalkinRequest,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> EmergencyWalkinResponse:
    try:
        res = allow_emergency_walkin(
            db=db,
            meal_id=payload.meal_id,
            user_id=payload.user_id,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except DuplicateCheckinError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from None
    except InsufficientCreditsError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None

    return EmergencyWalkinResponse(
        checkin_id=res.checkin.id,
        meal_id=res.checkin.meal_id,
        user_id=res.checkin.user_id,
        penalty_paise=res.penalty_paise,
        balance_paise=res.balance_paise,
        balance_rupees=format_paise_rupees(res.balance_paise),
        checked_in_at=ensure_utc(res.checkin.checked_in_at),
    )


@router.get("/forecast", response_model=list[MealForecastItem])
def get_forecast(
    days: int = Query(default=7, ge=1, le=30),
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> list[MealForecastItem]:
    items = forecast_upcoming_meals(db, start_date=ist_today(ensure_utc(now_utc)), days=days)
    return [
        MealForecastItem(
            meal_id=item.meal_id,
            meal_date=item.meal_date,
            meal_type=item.meal_type,
            day_tag=item.day_tag,
            predicted_turnout_pct=item.predicted_turnout_pct,
            estimated_plates=item.estimated_plates,
            full_capacity=item.full_capacity,
            diff_vs_capacity=item.diff_vs_capacity,
            history_count=item.history_count,
            data_source=item.data_source,
            historical_no_show_pct=item.historical_no_show_pct,
            recommended_buffer_pct=item.recommended_buffer_pct,
            booked_baseline_plates=item.booked_baseline_plates,
            safe_prep_plates=item.safe_prep_plates,
            plates_saved_by_buffer=item.plates_saved_by_buffer,
            buffer_suggestion=item.buffer_suggestion,
        )
        for item in items
    ]


@router.post("/waste", response_model=WasteLogOut, status_code=status.HTTP_201_CREATED)
def log_waste(
    payload: WasteLogRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> WasteLogOut:
    meal = db.get(Meal, payload.meal_id)
    if meal is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Meal not found.")

    waste_log = WasteLog(
        meal_id=payload.meal_id,
        cooked_kg=payload.cooked_kg,
        leftover_kg=payload.leftover_kg,
        notes=payload.notes,
        logged_by=manager.id,
        created_at=ensure_utc(now_utc),
    )
    db.add(waste_log)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Waste has already been logged for this meal.",
        ) from None
    db.refresh(waste_log)
    return WasteLogOut.model_validate(waste_log)


@router.get("/analytics", response_model=AnalyticsResponse)
def get_analytics(
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> AnalyticsResponse:
    waste_rows = db.execute(
        select(WasteLog, Meal)
        .join(Meal, Meal.id == WasteLog.meal_id)
        .order_by(Meal.meal_date.asc(), Meal.starts_at.asc())
    ).all()
    waste_trend: list[WasteTrendItem] = []
    for waste_log, meal in waste_rows:
        cooked = float(waste_log.cooked_kg)
        leftover = float(waste_log.leftover_kg)
        waste_pct = round((leftover / cooked) * 100.0, 2) if cooked > 0 else 0.0
        waste_trend.append(
            WasteTrendItem(
                meal_id=meal.id,
                meal_date=meal.meal_date,
                meal_type=meal.meal_type,
                cooked_kg=cooked,
                leftover_kg=leftover,
                waste_pct=waste_pct,
            )
        )

    total_rebates_paise = int(
        db.execute(
            select(func.coalesce(func.sum(CreditLedger.delta_paise), 0)).where(
                CreditLedger.tx_type.in_(
                    ("opt_out_credit", "opt_in_reversal", "walkin_penalty")
                )
            )
        ).scalar_one()
    )
    total_skipped_meals = int(
        db.execute(
            select(func.count(MealPreference.id)).where(MealPreference.status == "skipped")
        ).scalar_one()
    )
    top_rows = db.execute(
        select(
            Meal.id,
            Meal.meal_date,
            Meal.meal_type,
            Meal.menu_items,
            func.count(MealPreference.id).label("skipped_count"),
        )
        .join(MealPreference, MealPreference.meal_id == Meal.id)
        .where(MealPreference.status == "skipped")
        .group_by(Meal.id, Meal.meal_date, Meal.meal_type, Meal.menu_items)
        .order_by(desc("skipped_count"), Meal.meal_date.desc())
        .limit(5)
    ).all()
    top_skipped_meals = [
        TopSkippedMealItem(
            meal_id=row.id,
            meal_date=row.meal_date,
            meal_type=row.meal_type,
            menu_items=row.menu_items,
            skipped_count=int(row.skipped_count),
        )
        for row in top_rows
    ]

    return AnalyticsResponse(
        waste_trend=waste_trend,
        total_rebates_paise=total_rebates_paise,
        total_rebates_rupees=format_paise_rupees(total_rebates_paise),
        total_skipped_meals=total_skipped_meals,
        estimated_food_saved_kg=round(total_skipped_meals * ESTIMATED_KG_PER_SKIPPED_MEAL, 2),
        top_skipped_meals=top_skipped_meals,
    )
