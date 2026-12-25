"""Manager API routes: meals, prep summary, QR check-in, forecast, and waste analytics."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import desc, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..auth import require_manager, require_manager_or_dean
from ..database import ensure_utc, get_db, get_utc_now
from ..models import (
    CreditLedger,
    GuestPass,
    Meal,
    MealCheckin,
    MealPoll,
    MealPreference,
    MealTransfer,
    User,
    WasteLog,
)
from ..menu_presets import get_preset_slot
from ..schedules import MEAL_SLOT_ORDER, get_meal_window_utc, ist_today
from ..schemas import (
    ActualVsPredictedItem,
    AnalyticsResponse,
    ApplyMenuPresetRequest,
    CheckinVerifyRequest,
    CheckinVerifyResponse,
    EmergencyWalkinRequest,
    EmergencyWalkinResponse,
    MarkStudentResponseOut,
    MarkStudentResponseRequest,
    MealCreateRequest,
    MealForecastItem,
    ManagerMealOut,
    MealNudgeDispatchOut,
    MealNudgeRequest,
    MealNudgeResponse,
    MealOut,
    MealUpdateRequest,
    PrepSummaryResponse,
    TodayPrepSlotOut,
    TopSkippedMealItem,
    UnresponsiveStudentOut,
    WasteByMealTypeItem,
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
from ..services.confirmations import (
    TodayPrepSlot,
    get_today_prep_slots,
    get_unresponsive_students,
    mark_student_meal_response,
    send_confirmation_nudges,
)
from ..services.forecast import forecast_upcoming_meals
from ..services.ledger import (
    CutoffExpiredError,
    InsufficientCreditsError,
    InvalidStateError,
    NotFoundError,
)
from ..services.billing import (
    MONTH_RE,
    auto_finalize_past_month_bills,
    current_ist_month,
    serialize_bill,
    sync_all_monthly_bills,
)
from ..services.pdf_reports import ReportType, generate_manager_report_pdf
from ..services.polls import auto_finalize_expired_polls

ESTIMATED_KG_PER_SKIPPED_MEAL = 0.35

router = APIRouter(prefix="/api/manager", tags=["manager"])


@router.get("/meals", response_model=list[ManagerMealOut])
def list_meals(
    scope: Literal["upcoming_7", "all"] = Query(default="upcoming_7"),
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> list[ManagerMealOut]:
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
    if not meals:
        return []

    meal_ids = [meal.id for meal in meals]
    meal_dates = {meal.meal_date for meal in meals}
    total_students = int(
        db.execute(select(func.count(User.id)).where(User.role == "student")).scalar_one()
    )
    student_ids_subq = select(User.id).where(User.role == "student")

    pref_rows = db.execute(
        select(MealPreference.meal_id, MealPreference.status, func.count(MealPreference.id))
        .where(
            MealPreference.meal_id.in_(meal_ids),
            MealPreference.user_id.in_(student_ids_subq),
        )
        .group_by(MealPreference.meal_id, MealPreference.status)
    ).all()
    eating_by_meal: dict[int, int] = {}
    skipped_by_meal: dict[int, int] = {}
    for mid, pref_status, cnt in pref_rows:
        if pref_status == "eating":
            eating_by_meal[int(mid)] = int(cnt)
        elif pref_status == "skipped":
            skipped_by_meal[int(mid)] = int(cnt)

    guest_rows = db.execute(
        select(GuestPass.meal_id, GuestPass.status, func.count(GuestPass.id))
        .where(
            GuestPass.meal_id.in_(meal_ids),
            GuestPass.status.in_(("active", "used")),
        )
        .group_by(GuestPass.meal_id, GuestPass.status)
    ).all()
    active_guests_by_meal: dict[int, int] = {}
    used_guests_by_meal: dict[int, int] = {}
    for mid, g_status, cnt in guest_rows:
        if g_status == "active":
            active_guests_by_meal[int(mid)] = int(cnt)
        elif g_status == "used":
            used_guests_by_meal[int(mid)] = int(cnt)

    checkin_rows = db.execute(
        select(MealCheckin.meal_id, func.count(MealCheckin.id))
        .where(MealCheckin.meal_id.in_(meal_ids))
        .group_by(MealCheckin.meal_id)
    ).all()
    checkins_by_meal = {int(mid): int(cnt) for mid, cnt in checkin_rows}

    poll_rows = db.execute(
        select(MealPoll.meal_date, MealPoll.meal_type, MealPoll.status, MealPoll.opens_at, MealPoll.closes_at)
        .where(MealPoll.meal_date.in_(meal_dates))
    ).all()
    poll_status_map: dict[tuple[date, str], str] = {}
    for p_date, p_type, p_status, p_opens, p_closes in poll_rows:
        if p_status == "closed":
            derived = "closed"
        elif effective_now < ensure_utc(p_opens):
            derived = "upcoming"
        elif effective_now < ensure_utc(p_closes):
            derived = "open"
        else:
            derived = "closed"
        poll_status_map[(p_date, p_type)] = derived

    results: list[ManagerMealOut] = []
    for meal in meals:
        confirmed_eating = eating_by_meal.get(meal.id, 0)
        confirmed_skipped = skipped_by_meal.get(meal.id, 0)
        active_guests = active_guests_by_meal.get(meal.id, 0)
        used_guests = used_guests_by_meal.get(meal.id, 0)
        results.append(
            ManagerMealOut(
                id=meal.id,
                meal_date=meal.meal_date,
                meal_type=meal.meal_type,
                menu_items=meal.menu_items,
                starts_at=meal.starts_at,
                ends_at=meal.ends_at,
                cutoff_at=meal.cutoff_at,
                credit_value_paise=meal.credit_value_paise,
                guest_price_paise=meal.guest_price_paise,
                day_tag=meal.day_tag,
                dietary_options=meal.dietary_options,
                is_poll_slot=bool(meal.is_poll_slot),
                is_locked=not (effective_now < ensure_utc(meal.cutoff_at)),
                is_ended=effective_now >= ensure_utc(meal.ends_at),
                confirmed_eating_count=confirmed_eating,
                confirmed_skipped_count=confirmed_skipped,
                not_responded_count=max(0, total_students - confirmed_eating - confirmed_skipped),
                active_guest_passes_count=active_guests,
                plates_to_prepare=confirmed_eating + active_guests + used_guests,
                checked_in_count=checkins_by_meal.get(meal.id, 0),
                poll_status=poll_status_map.get((meal.meal_date, meal.meal_type)),
            )
        )
    return results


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
        allergens=payload.allergens,
        is_poll_slot=bool(payload.is_poll_slot),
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
    if "allergens" in payload.model_fields_set:
        meal.allergens = payload.allergens
    if payload.is_poll_slot is not None:
        meal.is_poll_slot = bool(payload.is_poll_slot)

    db.commit()
    db.refresh(meal)
    return MealOut.model_validate(meal)


@router.post("/meals/apply-preset", response_model=list[MealOut])
def apply_menu_preset(
    payload: ApplyMenuPresetRequest,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> list[MealOut]:
    """Apply Regular, Exam Week, Festive Special, or Campus Special preset to a day or 7-day week."""
    dates = (
        [payload.target_date + timedelta(days=i) for i in range(7)]
        if payload.scope == "week"
        else [payload.target_date]
    )
    updated_meals: list[Meal] = []
    for day in dates:
        for slot in MEAL_SLOT_ORDER:
            preset = get_preset_slot(day, slot, payload.mode)
            meal = db.execute(
                select(Meal).where(Meal.meal_date == day, Meal.meal_type == slot)
            ).scalar_one_or_none()
            if meal is None:
                mw = get_meal_window_utc(day, slot)
                meal = Meal(
                    meal_date=day,
                    meal_type=slot,
                    menu_items=preset.menu_items,
                    starts_at=mw.starts_at,
                    ends_at=mw.ends_at,
                    cutoff_at=mw.cutoff_at,
                    credit_value_paise=mw.credit_value_paise,
                    guest_price_paise=mw.guest_price_paise,
                    day_tag=payload.mode,
                    dietary_options=preset.dietary_options,
                    is_poll_slot=preset.is_poll_slot if payload.mode == "normal" else False,
                )
                db.add(meal)
            else:
                meal.menu_items = preset.menu_items
                meal.day_tag = payload.mode
                meal.dietary_options = preset.dietary_options
                if payload.mode == "normal":
                    meal.is_poll_slot = preset.is_poll_slot
            updated_meals.append(meal)
    db.commit()
    for m in updated_meals:
        db.refresh(m)
    return [MealOut.model_validate(m) for m in updated_meals]


def _serialize_today_prep_slot(slot: TodayPrepSlot) -> TodayPrepSlotOut:
    return TodayPrepSlotOut(
        meal_id=slot.meal_id,
        meal_date=slot.meal_date,
        meal_type=slot.meal_type,
        menu_items=slot.menu_items,
        starts_at=slot.starts_at,
        ends_at=slot.ends_at,
        cutoff_at=slot.cutoff_at,
        is_locked=slot.is_locked,
        total_students=slot.total_students,
        confirmed_eating=slot.confirmed_eating,
        confirmed_skipped=slot.confirmed_skipped,
        not_responded_count=slot.not_responded_count,
        active_guest_passes=slot.active_guest_passes,
        used_guest_passes=slot.used_guest_passes,
        plates_to_prepare=slot.plates_to_prepare,
        estimated_plates_incl_default=slot.estimated_plates_incl_default,
        cooking_formula_note=slot.cooking_formula_note,
        checked_in_count=slot.checked_in_count,
        pending_nudged_recently_count=slot.pending_nudged_recently_count,
        unresponsive_ready_count=slot.unresponsive_ready_count,
        dietary_counts=slot.dietary_counts or {},
    )


@router.get("/today-prep", response_model=list[TodayPrepSlotOut])
def get_today_prep_route(
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> list[TodayPrepSlotOut]:
    slots = get_today_prep_slots(db, now_utc=ensure_utc(now_utc))
    return [_serialize_today_prep_slot(slot) for slot in slots]


@router.get("/meals/{meal_id}/unresponsive", response_model=list[UnresponsiveStudentOut])
def list_unresponsive_students_route(
    meal_id: int,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> list[UnresponsiveStudentOut]:
    try:
        rows = get_unresponsive_students(db, meal_id=meal_id, now_utc=ensure_utc(now_utc))
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    return [
        UnresponsiveStudentOut(
            id=row.id,
            student_id=row.student_id,
            name=row.name,
            hostel_block=row.hostel_block,
            room_no=row.room_no,
            phone=row.phone,
            last_nudged_at=row.last_nudged_at,
            last_nudge_channel=row.last_nudge_channel,
            cooldown_active=row.cooldown_active,
            cooldown_seconds_left=row.cooldown_seconds_left,
        )
        for row in rows
    ]


@router.post("/meals/{meal_id}/nudge", response_model=MealNudgeResponse)
def nudge_unresponsive_students_route(
    meal_id: int,
    payload: MealNudgeRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> MealNudgeResponse:
    try:
        batch = send_confirmation_nudges(
            db=db,
            meal_id=meal_id,
            user_ids=payload.user_ids,
            channel=payload.channel,
            manager_id=manager.id,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except CutoffExpiredError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from None

    return MealNudgeResponse(
        meal_id=batch.meal_id,
        channel=batch.channel,
        sent_count=batch.sent_count,
        skipped_cooldown_count=batch.skipped_cooldown_count,
        skipped_responded_count=batch.skipped_responded_count,
        dispatches=[
            MealNudgeDispatchOut(
                user_id=d.user_id,
                name=d.name,
                phone=d.phone,
                channel=d.channel,
                message_text=d.message_text,
                tel_link=d.tel_link,
                sms_link=d.sms_link,
                whatsapp_link=d.whatsapp_link,
                created_at=d.created_at,
            )
            for d in batch.dispatches
        ],
    )


@router.post("/meals/{meal_id}/mark-response", response_model=MarkStudentResponseOut)
def mark_student_response_route(
    meal_id: int,
    payload: MarkStudentResponseRequest,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> MarkStudentResponseOut:
    try:
        result = mark_student_meal_response(
            db=db,
            meal_id=meal_id,
            user_id=payload.user_id,
            new_status=payload.status,
            now_utc=ensure_utc(now_utc),
            skip_reason=payload.skip_reason,
            skip_note=payload.skip_note,
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except CutoffExpiredError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except InsufficientCreditsError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None

    pref = result.preference
    return MarkStudentResponseOut(
        user_id=result.user_id,
        meal_id=pref.meal_id,
        status=pref.status,
        previous_status=pref.previous_status,
        skip_reason=pref.skip_reason,
        skip_note=pref.skip_note,
        changed=pref.changed,
        delta_paise=pref.delta_paise,
        balance_paise=pref.balance_paise,
        balance_rupees=format_paise_rupees(pref.balance_paise),
        removed_poll_votes=pref.removed_poll_votes,
        updated_at=pref.updated_at,
        prep_slot=_serialize_today_prep_slot(result.prep_slot),
    )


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
    confirmed_eating_count = int(
        db.execute(
            select(func.count(MealPreference.id)).where(
                MealPreference.meal_id == meal_id,
                MealPreference.status == "eating",
            )
        ).scalar_one()
    )
    skipped_count = int(
        db.execute(
            select(func.count(MealPreference.id)).where(
                MealPreference.meal_id == meal_id,
                MealPreference.status == "skipped",
            )
        ).scalar_one()
    )
    not_responded_count = max(0, total_students - confirmed_eating_count - skipped_count)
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
    skipped_user_ids = set(
        db.execute(
            select(MealPreference.user_id).where(
                MealPreference.meal_id == meal_id,
                MealPreference.status == "skipped",
            )
        )
        .scalars()
        .all()
    )
    student_diets = db.execute(
        select(User.id, User.diet_preference).where(User.role == "student")
    ).all()
    dietary_counts = {"veg": 0, "non_veg": 0, "eggetarian": 0, "jain": 0, "unspecified": 0}
    for uid, diet_pref in student_diets:
        if int(uid) in skipped_user_ids:
            continue
        key = diet_pref if diet_pref in ("veg", "non_veg", "eggetarian", "jain") else "unspecified"
        dietary_counts[key] += 1
    plates_to_cook = eating_count + active_guest_passes + used_guest_passes
    confirmed_plates_to_prepare = confirmed_eating_count + active_guest_passes + used_guest_passes
    unclaimed_plates = max(0, plates_to_cook - checked_in_count)
    formula_note = (
        f"Confirmed {confirmed_eating_count} + Pending {not_responded_count} (default Eating) "
        f"+ Guests {active_guest_passes + used_guest_passes} = {plates_to_cook} est. plates."
    )
    return PrepSummaryResponse(
        meal_id=meal_id,
        total_students=total_students,
        eating_count=eating_count,
        confirmed_eating_count=confirmed_eating_count,
        not_responded_count=not_responded_count,
        skipped_count=skipped_count,
        guest_passes_count=active_guest_passes,
        used_guest_passes_count=used_guest_passes,
        active_transfers_count=active_transfers,
        used_transfers_count=used_transfers,
        plates_to_cook=plates_to_cook,
        confirmed_plates_to_prepare=confirmed_plates_to_prepare,
        cooking_formula_note=formula_note,
        checked_in_count=checked_in_count,
        unclaimed_plates=unclaimed_plates,
        seconds_until_end=seconds_until_end,
        in_last_30_mins=in_last_30_mins,
        is_meal_ended=is_meal_ended,
        dietary_counts=dietary_counts,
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
        subject_student_id=res.subject_student_id,
        user_id=res.user_id,
        guest_pass_id=res.guest_pass_id,
        checked_in_at=res.checked_in_at,
        opted_out_at=res.opted_out_at,
        attendance_marked=bool(res.attendance_marked),
        bill_updated=bool(res.bill_updated),
        monthly_bill_payable_paise=res.monthly_bill_payable_paise,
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
    days: int | None = Query(default=None, ge=1, le=365),
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> AnalyticsResponse:
    cutoff_date: date | None = (
        ist_today(ensure_utc(now_utc)) - timedelta(days=days) if days is not None else None
    )

    waste_stmt = (
        select(WasteLog, Meal)
        .join(Meal, Meal.id == WasteLog.meal_id)
        .order_by(Meal.meal_date.desc(), Meal.starts_at.desc())
        .limit(60)
    )
    if cutoff_date is not None:
        waste_stmt = waste_stmt.where(Meal.meal_date >= cutoff_date)
    waste_rows = list(reversed(db.execute(waste_stmt).all()))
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

    rebate_stmt = select(func.coalesce(func.sum(CreditLedger.delta_paise), 0)).where(
        CreditLedger.tx_type.in_(("opt_out_credit", "opt_in_reversal", "walkin_penalty"))
    )
    skipped_stmt = select(func.count(MealPreference.id)).where(
        MealPreference.status == "skipped"
    )
    top_stmt = (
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
    )
    if cutoff_date is not None:
        rebate_stmt = rebate_stmt.join(Meal, Meal.id == CreditLedger.meal_id).where(
            Meal.meal_date >= cutoff_date
        )
        skipped_stmt = skipped_stmt.join(Meal, Meal.id == MealPreference.meal_id).where(
            Meal.meal_date >= cutoff_date
        )
        top_stmt = top_stmt.where(Meal.meal_date >= cutoff_date)

    total_rebates_paise = int(db.execute(rebate_stmt).scalar_one())
    total_skipped_meals = int(db.execute(skipped_stmt).scalar_one())
    top_rows = db.execute(top_stmt).all()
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

    # Waste breakdown aggregated by meal_type.
    waste_by_slot: dict[str, list[tuple[float, float]]] = {}
    for w_item in waste_trend:
        waste_by_slot.setdefault(w_item.meal_type, []).append((w_item.waste_pct, w_item.leftover_kg))
    waste_by_meal_type = [
        WasteByMealTypeItem(
            meal_type=mt,
            logs_count=len(vals),
            avg_waste_pct=round(sum(v[0] for v in vals) / len(vals), 1),
            total_leftover_kg=round(sum(v[1] for v in vals), 2),
        )
        for mt in MEAL_SLOT_ORDER
        if (vals := waste_by_slot.get(mt))
    ]

    # Actual vs booked/predicted turnout on completed meals inside selected window.
    total_students = int(
        db.execute(select(func.count(User.id)).where(User.role == "student")).scalar_one()
    )
    past_stmt = (
        select(Meal)
        .where(Meal.ends_at < ensure_utc(now_utc))
        .order_by(Meal.meal_date.desc(), Meal.starts_at.desc())
        .limit(16)
    )
    if cutoff_date is not None:
        past_stmt = past_stmt.where(Meal.meal_date >= cutoff_date)
    past_meals = list(reversed(db.execute(past_stmt).scalars().all()))
    actual_vs_predicted: list[ActualVsPredictedItem] = []
    if past_meals and total_students > 0:
        pm_ids = [m.id for m in past_meals]
        skip_rows = db.execute(
            select(MealPreference.meal_id, func.count(MealPreference.id))
            .where(MealPreference.meal_id.in_(pm_ids), MealPreference.status == "skipped")
            .group_by(MealPreference.meal_id)
        ).all()
        skip_map = {int(mid): int(cnt) for mid, cnt in skip_rows}
        ci_rows = db.execute(
            select(MealCheckin.meal_id, func.count(MealCheckin.id))
            .where(
                MealCheckin.meal_id.in_(pm_ids),
                MealCheckin.checkin_type.in_(("student", "emergency_walkin", "transfer")),
            )
            .group_by(MealCheckin.meal_id)
        ).all()
        ci_map = {int(mid): int(cnt) for mid, cnt in ci_rows}
        for pm in past_meals:
            booked = max(0, total_students - skip_map.get(pm.id, 0))
            checked = ci_map.get(pm.id, 0)
            no_show = max(0, booked - checked)
            ns_pct = round((no_show / booked) * 100.0, 1) if booked > 0 else 0.0
            actual_vs_predicted.append(
                ActualVsPredictedItem(
                    meal_id=pm.id,
                    meal_date=pm.meal_date,
                    meal_type=pm.meal_type,
                    booked_plates=booked,
                    checked_in_plates=checked,
                    no_show_plates=no_show,
                    no_show_pct=ns_pct,
                )
            )
    avg_no_show_pct = (
        round(sum(x.no_show_pct for x in actual_vs_predicted) / len(actual_vs_predicted), 1)
        if actual_vs_predicted
        else 0.0
    )

    return AnalyticsResponse(
        waste_trend=waste_trend,
        total_rebates_paise=total_rebates_paise,
        total_rebates_rupees=format_paise_rupees(total_rebates_paise),
        total_skipped_meals=total_skipped_meals,
        estimated_food_saved_kg=round(total_skipped_meals * ESTIMATED_KG_PER_SKIPPED_MEAL, 2),
        top_skipped_meals=top_skipped_meals,
        actual_vs_predicted=actual_vs_predicted,
        waste_by_meal_type=waste_by_meal_type,
        avg_no_show_pct=avg_no_show_pct,
    )


@router.get("/reports/export-pdf")
def export_manager_report_pdf_route(
    report_type: ReportType = Query(default="meals_polls"),
    from_date: date = Query(...),
    to_date: date = Query(...),
    viewer: User = Depends(require_manager_or_dean),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> Response:
    if viewer.role == "dean" and report_type != "executive_summary":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Dean accounts can only export the non-PII Executive Summary report.",
        )
    if from_date > to_date:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="from_date must be on or before to_date.",
        )
    if (to_date - from_date).days > 366:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Date range cannot exceed 366 days.",
        )
    pdf_bytes = generate_manager_report_pdf(
        db=db,
        report_type=report_type,
        from_date=from_date,
        to_date=to_date,
        now_utc=ensure_utc(now_utc),
    )
    filename = f"platewise-{report_type}-{from_date.isoformat()}_to_{to_date.isoformat()}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


def _bills_payload(bill_month: str, pairs: list[tuple[object, User]]) -> dict[str, object]:
    bills = [serialize_bill(b, u) for b, u in pairs]
    return {
        "month": bill_month,
        "bills": bills,
        "summary": {
            "total_accounts": len(bills),
            "hostel_students": sum(1 for b in bills if b["role"] == "student"),
            "day_scholars": sum(1 for b in bills if b["role"] == "day_scholar"),
            "total_attended": sum(int(b["meals_attended_count"]) for b in bills if b["role"] == "student"),
            "total_skipped": sum(int(b["meals_skipped_count"]) for b in bills if b["role"] == "student"),
            "total_missed": sum(int(b["meals_missed_count"]) for b in bills if b["role"] == "student"),
            "total_payable_paise": sum(int(b["net_payable_paise"]) for b in bills),
            "total_payable_rupees": format_paise_rupees(sum(int(b["net_payable_paise"]) for b in bills)),
            "total_canteen_spend_paise": sum(int(b["canteen_spend_paise"]) for b in bills),
            "total_canteen_spend_rupees": format_paise_rupees(sum(int(b["canteen_spend_paise"]) for b in bills)),
            "finalized_count": sum(1 for b in bills if b["status"] == "finalized"),
        },
    }


@router.get("/monthly-bills")
def list_monthly_bills_route(
    month: str | None = Query(default=None),
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    """Auto-sync and list live monthly mess & canteen bills for all students (Manager only)."""
    effective_now = ensure_utc(now_utc)
    auto_finalize_past_month_bills(db, now_utc=effective_now)
    target_month = (month or current_ist_month(effective_now)).strip()
    if not MONTH_RE.match(target_month):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Month must be in YYYY-MM format.",
        )
    pairs = sync_all_monthly_bills(db, target_month, effective_now, force_finalize=False)
    return _bills_payload(target_month, pairs)


@router.post("/monthly-bills/generate")
def generate_monthly_bills_route(
    month: str | None = Query(default=None),
    finalize: bool = Query(default=False),
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    """Idempotently recalculate (and optionally finalize) monthly bills for YYYY-MM."""
    effective_now = ensure_utc(now_utc)
    cur_m = current_ist_month(effective_now)
    target_month = (month or cur_m).strip()
    if not MONTH_RE.match(target_month):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Month must be in YYYY-MM format.",
        )
    pairs = sync_all_monthly_bills(
        db,
        target_month,
        effective_now,
        force_finalize=bool(finalize),
    )
    return _bills_payload(target_month, pairs)
