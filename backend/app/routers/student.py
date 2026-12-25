"""Student API routes: upcoming meals, opt-out toggle, wallet ledger, and guest passes."""

from __future__ import annotations

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import create_meal_qr_token, require_student
from ..services.billing import (
    auto_finalize_past_month_bills,
    current_ist_month,
    serialize_bill,
    sync_user_monthly_bill,
)
from ..services.pass_codes import get_or_issue_meal_pass_code, issue_unique_pass_code
from ..models import MonthlyBill
from ..database import ensure_utc, get_db, get_utc_now
from ..models import (
    CreditLedger,
    GuestPass,
    Meal,
    MealCheckin,
    MealConfirmationNudge,
    MealPreference,
    MealTransfer,
    User,
)
from ..schedules import ist_today
from ..schemas import (
    BulkSkipRequest,
    BulkSkipResponse,
    GuestPassCreateRequest,
    GuestPassOut,
    GuestPassRangeCreateRequest,
    GuestPassResponse,
    LedgerEntryOut,
    PreferenceRequest,
    PreferenceResponse,
    UpcomingMealOut,
    WalletResponse,
    format_paise_rupees,
)
from ..menu_presets import get_preset_slot
from ..schedules import get_meal_window_utc, ist_today
from ..services.ledger import (
    CutoffExpiredError,
    ForbiddenError,
    InsufficientCreditsError,
    InvalidStateError,
    NotFoundError,
    acquire_user_write_lock,
    append_credit_ledger,
    bulk_skip_meals,
    cancel_guest_pass,
    create_guest_pass,
    format_actor_label,
    get_skipped_meals_count_for_month,
    get_user_balance_paise,
    set_meal_preference,
)
import secrets
from ..services.polls import auto_finalize_expired_polls
from ..services.rescue import get_student_no_show_stats

router = APIRouter(prefix="/api", tags=["student"])


@router.get("/meals/upcoming", response_model=list[UpcomingMealOut])
def list_upcoming_meals(
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> list[UpcomingMealOut]:
    effective_now = ensure_utc(now_utc)
    auto_finalize_expired_polls(db, now_utc=effective_now)
    today = ist_today(effective_now)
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

    checked_rows = db.execute(
        select(MealCheckin.meal_id, MealCheckin.checked_in_at).where(
            MealCheckin.user_id == current_user.id,
            MealCheckin.meal_id.in_(meal_ids),
        )
    ).all()
    checked_at_by_meal = {int(mid): ensure_utc(ts) for mid, ts in checked_rows}
    checked_meal_ids = set(checked_at_by_meal.keys())
    nudged_meal_ids = set(
        db.execute(
            select(MealConfirmationNudge.meal_id).where(
                MealConfirmationNudge.user_id == current_user.id,
                MealConfirmationNudge.meal_id.in_(meal_ids),
            )
        )
        .scalars()
        .all()
    )
    transfer_rows = (
        db.execute(
            select(MealTransfer).where(
                MealTransfer.from_user_id == current_user.id,
                MealTransfer.meal_id.in_(meal_ids),
                MealTransfer.status.in_(("active", "used")),
            )
        )
        .scalars()
        .all()
    )
    transfer_by_meal = {t.meal_id: t for t in transfer_rows}
    recipient_ids = {t.to_user_id for t in transfer_rows}
    recipient_names: dict[int, str] = {}
    if recipient_ids:
        rec_rows = db.execute(select(User.id, User.name).where(User.id.in_(recipient_ids))).all()
        recipient_names = {int(uid): str(uname) for uid, uname in rec_rows}

    result: list[UpcomingMealOut] = []
    for meal in meals:
        cutoff = ensure_utc(meal.cutoff_at)
        ends_at = ensure_utc(meal.ends_at)
        seconds_left = max(0, int((cutoff - effective_now).total_seconds()))
        is_locked = not (effective_now < cutoff)
        pref = pref_by_meal.get(meal.id)
        tr = transfer_by_meal.get(meal.id)
        pass_code_str, pass_code_used = get_or_issue_meal_pass_code(
            db,
            user_id=current_user.id,
            meal_id=meal.id,
            now_utc=effective_now,
            commit_if_created=False,
        )
        result.append(
            UpcomingMealOut(
                id=meal.id,
                meal_date=meal.meal_date,
                meal_type=meal.meal_type,
                menu_items=meal.menu_items,
                starts_at=ensure_utc(meal.starts_at),
                ends_at=ends_at,
                cutoff_at=cutoff,
                credit_value_paise=meal.credit_value_paise,
                guest_price_paise=meal.guest_price_paise,
                day_tag=meal.day_tag,
                dietary_options=meal.dietary_options,
                allergens=getattr(meal, "allergens", None),
                is_poll_slot=bool(meal.is_poll_slot),
                status=pref.status if pref is not None else "eating",
                skip_reason=pref.skip_reason if pref is not None else None,
                skip_note=pref.skip_note if pref is not None else None,
                seconds_until_cutoff=seconds_left,
                is_locked=is_locked,
                has_checked_in=meal.id in checked_meal_ids,
                checked_in_at=checked_at_by_meal.get(meal.id),
                is_ended=effective_now >= ends_at,
                has_explicit_response=pref is not None,
                pending_nudge=(pref is None and not is_locked and meal.id in nudged_meal_ids),
                active_transfer_id=tr.id if tr is not None else None,
                active_transfer_code=tr.transfer_code if tr is not None else None,
                active_transfer_to_name=recipient_names.get(tr.to_user_id) if tr is not None else None,
                active_transfer_status=tr.status if tr is not None else None,
                qr_token=create_meal_qr_token(current_user.id, meal.id, now_utc=effective_now),
                pass_code=pass_code_str,
                pass_code_used=bool(pass_code_used or meal.id in checked_meal_ids),
            )
        )
    db.commit()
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
        removed_poll_votes=res.removed_poll_votes,
        updated_at=res.updated_at,
    )


@router.post("/meals/bulk-skip", response_model=BulkSkipResponse)
def bulk_skip_upcoming_meals(
    payload: BulkSkipRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> BulkSkipResponse:
    try:
        res = bulk_skip_meals(
            db=db,
            user_id=current_user.id,
            meal_ids=payload.meal_ids,
            skip_reason=payload.skip_reason,
            skip_note=payload.skip_note,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except CutoffExpiredError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None

    return BulkSkipResponse(
        skipped_count=res.skipped_count,
        already_skipped_count=res.already_skipped_count,
        locked_count=res.locked_count,
        total_credited_paise=res.total_credited_paise,
        balance_paise=res.balance_paise,
        balance_rupees=format_paise_rupees(res.balance_paise),
        skipped_meal_ids=res.skipped_meal_ids,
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
    no_show = get_student_no_show_stats(db, current_user.id, now_utc=effective_now)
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
        no_show_count_this_month=no_show.no_show_count,
        estimated_no_show_waste_kg=no_show.estimated_waste_kg,
        no_show_nudge=no_show.nudge_message,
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


@router.post("/guest-passes/range", status_code=status.HTTP_201_CREATED)
def issue_guest_passes_range(
    payload: GuestPassRangeCreateRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    """Issue guest passes for a single meal slot across a From->To date range (max 7 days)."""
    effective_now = ensure_utc(now_utc)
    today_ist = ist_today(effective_now)
    if payload.from_date < today_ist:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="From date cannot be in the past.",
        )

    day_count = (payload.to_date - payload.from_date).days + 1
    target_dates = [payload.from_date + timedelta(days=i) for i in range(day_count)]

    try:
        acquire_user_write_lock(db, current_user.id)
        host_user = db.get(User, current_user.id)
        meals: list[Meal] = []
        for d in target_dates:
            meal = db.execute(
                select(Meal).where(Meal.meal_date == d, Meal.meal_type == payload.meal_type)
            ).scalar_one_or_none()
            if meal is None:
                mw = get_meal_window_utc(d, payload.meal_type)
                preset = get_preset_slot(d, payload.meal_type, "normal")
                meal = Meal(
                    meal_date=d,
                    meal_type=payload.meal_type,
                    menu_items=preset.menu_items,
                    starts_at=mw.starts_at,
                    ends_at=mw.ends_at,
                    cutoff_at=mw.cutoff_at,
                    credit_value_paise=mw.credit_value_paise,
                    guest_price_paise=mw.guest_price_paise,
                    day_tag="normal",
                    dietary_options=preset.dietary_options,
                    is_poll_slot=preset.is_poll_slot,
                )
                db.add(meal)
                db.flush()
            if effective_now >= ensure_utc(meal.ends_at):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"{payload.meal_type.title()} on {d.isoformat()} has already ended.",
                )
            if not (effective_now < ensure_utc(meal.cutoff_at)):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Cutoff passed for {payload.meal_type.title()} on {d.isoformat()}.",
                )
            meals.append(meal)

        total_cost = sum(m.guest_price_paise * payload.quantity for m in meals)
        balance = get_user_balance_paise(db, current_user.id)
        if balance < total_cost:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Insufficient balance. Need {format_paise_rupees(total_cost)}, "
                    f"have {format_paise_rupees(balance)}."
                ),
            )

        created: list[GuestPass] = []
        for meal in meals:
            for idx in range(1, payload.quantity + 1):
                label = (
                    f"{payload.guest_name} ({idx})"
                    if payload.quantity > 1
                    else payload.guest_name
                )
                code_row = issue_unique_pass_code(
                    db,
                    pass_kind="guest_pass",
                    user_id=current_user.id,
                    meal_id=meal.id,
                    now_utc=effective_now,
                )
                gp = GuestPass(
                    host_user_id=current_user.id,
                    meal_id=meal.id,
                    guest_name=label,
                    pass_code=code_row.code,
                    status="active",
                    created_at=effective_now,
                )
                db.add(gp)
                db.flush()
                code_row.ref_id = gp.id
                append_credit_ledger(
                    db,
                    user_id=current_user.id,
                    meal_id=meal.id,
                    delta_paise=-meal.guest_price_paise,
                    tx_type="guest_pass_debit",
                    note=f"Guest pass #{gp.id} for {label} ({meal.meal_date.isoformat()})",
                    actor_label=format_actor_label(host_user),
                    created_at=effective_now,
                )
                created.append(gp)

        db.flush()
        new_balance = get_user_balance_paise(db, current_user.id)
        db.commit()
        for gp in created:
            db.refresh(gp)
        expires_at = ensure_utc(meals[-1].ends_at)
        return {
            "passes": [GuestPassOut.model_validate(gp) for gp in created],
            "count": len(created),
            "total_charged_paise": total_cost,
            "total_charged_rupees": format_paise_rupees(total_cost),
            "balance_paise": new_balance,
            "balance_rupees": format_paise_rupees(new_balance),
            "expires_at": expires_at,
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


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


@router.get("/wallet/monthly-bills")
def get_my_monthly_bills(
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    """Auto-sync current month bill and finalize past month bills for the authenticated student."""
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
