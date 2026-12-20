"""Student API routes: upcoming meals, opt-out toggle, wallet ledger, and guest passes."""

from __future__ import annotations

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import create_meal_qr_token, require_student
from ..database import ensure_utc, get_db, get_utc_now
from ..models import CreditLedger, GuestPass, Meal, MealPreference, User
from ..schemas import (
    GuestPassCreateRequest,
    GuestPassOut,
    GuestPassResponse,
    LedgerEntryOut,
    PreferenceRequest,
    PreferenceResponse,
    UpcomingMealOut,
    WalletResponse,
    format_paise_rupees,
)
from ..services.ledger import (
    CutoffExpiredError,
    ForbiddenError,
    InsufficientCreditsError,
    InvalidStateError,
    NotFoundError,
    cancel_guest_pass,
    create_guest_pass,
    get_skipped_meals_count_for_month,
    get_user_balance_paise,
    set_meal_preference,
)

router = APIRouter(prefix="/api", tags=["student"])


@router.get("/meals/upcoming", response_model=list[UpcomingMealOut])
def list_upcoming_meals(
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> list[UpcomingMealOut]:
    effective_now = ensure_utc(now_utc)
    today = effective_now.date()
    # Student meal view strictly shows Today + Next 3 days (4 days total).
    last_date = today + timedelta(days=3)
    meals = (
        db.execute(
            select(Meal)
            .where(
                Meal.meal_date >= today,
                Meal.meal_date <= last_date,
                Meal.ends_at >= effective_now,
            )
            .order_by(Meal.meal_date.asc(), Meal.starts_at.asc(), Meal.id.asc())
        )
        .scalars()
        .all()
    )
    if not meals:
        return []

    meal_ids = [meal.id for meal in meals]
    pref_rows = (
        db.execute(
            select(MealPreference).where(
                MealPreference.user_id == current_user.id,
                MealPreference.meal_id.in_(meal_ids),
            )
        )
        .scalars()
        .all()
    )
    pref_by_meal = {pref.meal_id: pref for pref in pref_rows}

    result: list[UpcomingMealOut] = []
    for meal in meals:
        cutoff = ensure_utc(meal.cutoff_at)
        seconds_left = max(0, int((cutoff - effective_now).total_seconds()))
        is_locked = not (effective_now < cutoff)
        pref = pref_by_meal.get(meal.id)
        result.append(
            UpcomingMealOut(
                id=meal.id,
                meal_date=meal.meal_date,
                meal_type=meal.meal_type,
                menu_items=meal.menu_items,
                starts_at=ensure_utc(meal.starts_at),
                ends_at=ensure_utc(meal.ends_at),
                cutoff_at=cutoff,
                credit_value_paise=meal.credit_value_paise,
                guest_price_paise=meal.guest_price_paise,
                day_tag=meal.day_tag,
                occasion_tag=meal.occasion_tag,
                occasion_label=meal.occasion_label,
                dietary_options=meal.dietary_options,
                status=pref.status if pref is not None else "eating",
                skip_reason=pref.skip_reason if pref is not None else None,
                skip_note=pref.skip_note if pref is not None else None,
                seconds_until_cutoff=seconds_left,
                is_locked=is_locked,
                qr_token=create_meal_qr_token(current_user.id, meal.id),
            )
        )
    return result


@router.post("/meals/{meal_id}/preference", response_model=PreferenceResponse)
def update_meal_preference(
    meal_id: int,
    payload: PreferenceRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> PreferenceResponse:
    try:
        res = set_meal_preference(
            db=db,
            user_id=current_user.id,
            meal_id=meal_id,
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

    return PreferenceResponse(
        meal_id=res.meal_id,
        status=res.status,
        previous_status=res.previous_status,
        skip_reason=res.skip_reason,
        skip_note=res.skip_note,
        changed=res.changed,
        delta_paise=res.delta_paise,
        balance_paise=res.balance_paise,
        balance_rupees=format_paise_rupees(res.balance_paise),
        updated_at=res.updated_at,
    )


@router.get("/wallet", response_model=WalletResponse)
def get_wallet(
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> WalletResponse:
    effective_now = ensure_utc(now_utc)
    balance_paise = get_user_balance_paise(db, current_user.id)
    skipped_count = get_skipped_meals_count_for_month(db, current_user.id, effective_now)
    entries = (
        db.execute(
            select(CreditLedger)
            .where(CreditLedger.user_id == current_user.id)
            .order_by(CreditLedger.created_at.desc(), CreditLedger.id.desc())
        )
        .scalars()
        .all()
    )
    return WalletResponse(
        user_id=current_user.id,
        balance_paise=balance_paise,
        balance_rupees=format_paise_rupees(balance_paise),
        skipped_meals_this_month=skipped_count,
        transactions=[LedgerEntryOut.model_validate(entry) for entry in entries],
    )


@router.get("/guest-passes", response_model=list[GuestPassOut])
def list_guest_passes(
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
) -> list[GuestPassOut]:
    passes = (
        db.execute(
            select(GuestPass)
            .where(GuestPass.host_user_id == current_user.id)
            .order_by(GuestPass.created_at.desc(), GuestPass.id.desc())
        )
        .scalars()
        .all()
    )
    return [GuestPassOut.model_validate(gp) for gp in passes]


@router.post("/guest-passes", response_model=GuestPassResponse, status_code=status.HTTP_201_CREATED)
def issue_guest_pass(
    payload: GuestPassCreateRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> GuestPassResponse:
    try:
        res = create_guest_pass(
            db=db,
            host_user_id=current_user.id,
            meal_id=payload.meal_id,
            guest_name=payload.guest_name,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except CutoffExpiredError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except InsufficientCreditsError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None

    gp = res.guest_pass
    return GuestPassResponse(
        id=gp.id,
        host_user_id=gp.host_user_id,
        meal_id=gp.meal_id,
        guest_name=gp.guest_name,
        pass_code=gp.pass_code,
        status=gp.status,
        created_at=ensure_utc(gp.created_at),
        used_at=ensure_utc(gp.used_at) if gp.used_at else None,
        charged_paise=res.charged_paise,
        refunded_paise=res.refunded_paise,
        balance_paise=res.balance_paise,
        balance_rupees=format_paise_rupees(res.balance_paise),
    )


@router.post("/guest-passes/{pass_id}/cancel", response_model=GuestPassResponse)
def cancel_guest_pass_route(
    pass_id: int,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> GuestPassResponse:
    try:
        res = cancel_guest_pass(
            db=db,
            host_user_id=current_user.id,
            pass_id=pass_id,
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

    gp = res.guest_pass
    return GuestPassResponse(
        id=gp.id,
        host_user_id=gp.host_user_id,
        meal_id=gp.meal_id,
        guest_name=gp.guest_name,
        pass_code=gp.pass_code,
        status=gp.status,
        created_at=ensure_utc(gp.created_at),
        used_at=ensure_utc(gp.used_at) if gp.used_at else None,
        charged_paise=res.charged_paise,
        refunded_paise=res.refunded_paise,
        balance_paise=res.balance_paise,
        balance_rupees=format_paise_rupees(res.balance_paise),
    )
