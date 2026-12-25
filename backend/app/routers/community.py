"""API routes for daily meal polls, paid special requests, and in-app notifications."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session, selectinload

from ..auth import (
    get_current_user,
    require_hostel_or_manager,
    require_manager,
    require_student,
)
from ..database import ensure_utc, get_db, get_utc_now
from ..models import DeanNotificationPreference, Ingredient, Meal, MealPoll, MealPreference, Notification, User
from ..menu_presets import get_weekly_routine_payload
from ..schedules import format_ist_datetime, format_ist_time, get_standard_schedule_reference, ist_today
from ..schemas import (
    NotificationListResponse,
    NotificationOut,
    PollApplyWinnerResponse,
    PollCloseRequest,
    PollCreateRequest,
    PollOptionOut,
    PollOut,
    PollUpdateRequest,
    PollVoteRequest,
    ServerTimeResponse,
    SpecialRequestCreate,
    SpecialRequestDecisionRequest,
    SpecialRequestFulfillRequest,
    SpecialRequestOut,
    StandardSlotScheduleOut,
    format_paise_rupees,
)
from ..services.ledger import (
    CutoffExpiredError,
    ForbiddenError,
    InsufficientCreditsError,
    InvalidStateError,
    NotFoundError,
)
from ..services.polls import (
    PollConflictError,
    PollView,
    cast_vote,
    close_poll_and_apply_winner,
    create_poll,
    delete_poll,
    list_polls,
    reapply_poll_winner_to_menu,
    update_poll,
)
from ..services.special_requests import (
    SpecialRequestView,
    cancel_special_request,
    create_special_request,
    decide_special_request,
    fulfill_special_request,
    list_special_requests,
    pay_special_request,
)

router = APIRouter(prefix="/api", tags=["polls-requests-notifications"])


def _to_poll_out(view: PollView) -> PollOut:
    return PollOut(
        id=view.id,
        meal_date=view.meal_date,
        poll_date=view.poll_date,
        meal_type=view.meal_type,
        title=view.title,
        opens_at=view.opens_at,
        closes_at=view.closes_at,
        serving_starts_at=view.serving_starts_at,
        serving_ends_at=view.serving_ends_at,
        duration_hours=view.duration_hours,
        status=view.status,
        window_state=view.window_state,
        is_not_open_yet=view.is_not_open_yet,
        is_locked=view.is_locked,
        is_user_skipping=view.is_user_skipping,
        winning_option_id=view.winning_option_id,
        winning_label=view.winning_label,
        auto_closed=view.auto_closed,
        auto_apply_winner=view.auto_apply_winner,
        applied_to_menu=view.applied_to_menu,
        closed_early=view.closed_early,
        poll_kind=view.poll_kind,
        is_flex_slot=view.is_flex_slot,
        server_now=view.server_now,
        total_votes=view.total_votes,
        my_option_id=view.my_option_id,
        has_tie=view.has_tie,
        options=[
            PollOptionOut(
                id=opt.id,
                label=opt.label,
                diet_tag=opt.diet_tag,
                votes=opt.votes,
                percentage=opt.percentage,
                is_winner=opt.is_winner,
            )
            for opt in view.options
        ],
        created_at=view.created_at,
        closed_at=view.closed_at,
    )


def _to_request_out(view: SpecialRequestView) -> SpecialRequestOut:
    req = view.request
    return SpecialRequestOut(
        id=req.id,
        student_id=req.student_id,
        student_name=view.student_name,
        dish_name=req.dish_name,
        meal_date=req.meal_date,
        meal_type=req.meal_type,
        notes=req.notes,
        status=req.status,
        price_paise=req.price_paise,
        price_rupees=format_paise_rupees(req.price_paise) if req.price_paise is not None else None,
        manager_note=req.manager_note,
        rejection_reason=req.rejection_reason,
        not_prepared_reason=req.not_prepared_reason,
        created_at=ensure_utc(req.created_at),
        decided_at=ensure_utc(req.decided_at) if req.decided_at else None,
        paid_at=ensure_utc(req.paid_at) if req.paid_at else None,
        prepared_at=ensure_utc(req.prepared_at) if req.prepared_at else None,
        refunded_at=ensure_utc(req.refunded_at) if req.refunded_at else None,
        updated_at=ensure_utc(req.updated_at),
    )


# --- Notifications ---


def _emit_due_cutoff_reminders(db: Session, user: User, effective_now: datetime) -> None:
    """Create idempotent 30-min cutoff reminders for unconfirmed open meals (hostel students)."""
    if user.role != "student":
        return
    soon_cutoff = effective_now + timedelta(minutes=30)
    due_meals = (
        db.execute(
            select(Meal).where(
                Meal.cutoff_at > effective_now,
                Meal.cutoff_at <= soon_cutoff,
            )
        )
        .scalars()
        .all()
    )
    if not due_meals:
        return
    due_ids = [m.id for m in due_meals]
    responded_ids = set(
        db.execute(
            select(MealPreference.meal_id).where(
                MealPreference.user_id == user.id,
                MealPreference.meal_id.in_(due_ids),
            )
        )
        .scalars()
        .all()
    )
    reminded_ids = set(
        db.execute(
            select(Notification.related_id).where(
                Notification.user_id == user.id,
                Notification.notif_type == "cutoff_reminder_30m",
                Notification.related_id.in_(due_ids),
            )
        )
        .scalars()
        .all()
    )
    created = False
    for meal in due_meals:
        if meal.id in responded_ids or meal.id in reminded_ids:
            continue
        mins_left = max(1, int((ensure_utc(meal.cutoff_at) - effective_now).total_seconds() // 60))
        label = "Evening Snacks" if meal.meal_type == "snacks" else meal.meal_type.title()
        db.add(
            Notification(
                user_id=user.id,
                notif_type="cutoff_reminder_30m",
                title=f"Skip window closes in {mins_left}m",
                message=f"{label} is set to Eating by default. Flip to Skip before {format_ist_time(ensure_utc(meal.cutoff_at))} to earn credit.",
                is_read=False,
                related_id=meal.id,
                created_at=effective_now,
            )
        )
        created = True
    if created:
        db.commit()


def _emit_due_inventory_alerts(db: Session, user: User, effective_now: datetime) -> None:
    """Create idempotent daily low-stock and expiring-ingredient alerts for managers and Deans."""
    if user.role not in ("manager", "dean"):
        return
    today = ist_today(effective_now)
    soon = today + timedelta(days=3)
    if user.role == "dean":
        pref = db.get(DeanNotificationPreference, user.id)
        if pref is not None and not bool(pref.food_safety):
            return
        expiring_count = int(
            db.execute(
                select(func.count(Ingredient.id)).where(
                    Ingredient.expiry_date.is_not(None),
                    Ingredient.expiry_date <= soon,
                )
            ).scalar_one()
        )
        if expiring_count <= 0:
            return
        day_start = effective_now - timedelta(hours=20)
        already = db.execute(
            select(Notification.id).where(
                Notification.user_id == user.id,
                Notification.notif_type == "dean_food_safety",
                Notification.created_at >= day_start,
            ).limit(1)
        ).scalar_one_or_none()
        if already is None:
            word = "item is" if expiring_count == 1 else "items are"
            db.add(
                Notification(
                    user_id=user.id,
                    notif_type="dean_food_safety",
                    title="Food Safety Alert: Expiring Pantry Items",
                    message=(
                        f"{expiring_count} pantry {word} expired or expiring within 3 days. "
                        "Review Kitchen Hygiene & Stock in the Executive Dashboard."
                    ),
                    is_read=False,
                    related_id=None,
                    created_at=effective_now,
                )
            )
            db.commit()
        return
    items = (
        db.execute(
            select(Ingredient).where(
                (Ingredient.current_stock <= Ingredient.reorder_level)
                | ((Ingredient.expiry_date.is_not(None)) & (Ingredient.expiry_date <= soon))
            )
        )
        .scalars()
        .all()
    )
    if not items:
        return
    day_start = effective_now - timedelta(hours=20)
    existing = set(
        db.execute(
            select(Notification.notif_type, Notification.related_id).where(
                Notification.user_id == user.id,
                Notification.notif_type.in_(("inventory_low_stock", "inventory_expiring")),
                Notification.created_at >= day_start,
            )
        ).all()
    )
    created = False
    for ing in items:
        if float(ing.current_stock) <= float(ing.reorder_level) and ("inventory_low_stock", ing.id) not in existing:
            db.add(
                Notification(
                    user_id=user.id,
                    notif_type="inventory_low_stock",
                    title=f"Low Stock: {ing.name}",
                    message=f"{float(ing.current_stock):.1f} {ing.unit} left (reorder at {float(ing.reorder_level):.1f} {ing.unit}).",
                    is_read=False,
                    related_id=ing.id,
                    created_at=effective_now,
                )
            )
            created = True
        if ing.expiry_date and ing.expiry_date <= soon and ("inventory_expiring", ing.id) not in existing:
            db.add(
                Notification(
                    user_id=user.id,
                    notif_type="inventory_expiring",
                    title=f"Expiring Soon: {ing.name}",
                    message=f"Expiry date {ing.expiry_date.isoformat()} — prioritize use or inspect quality.",
                    is_read=False,
                    related_id=ing.id,
                    created_at=effective_now,
                )
            )
            created = True
    if created:
        db.commit()


@router.get("/notifications", response_model=NotificationListResponse)
def get_notifications(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> NotificationListResponse:
    effective_now = ensure_utc(now_utc)
    _emit_due_cutoff_reminders(db, current_user, effective_now)
    _emit_due_inventory_alerts(db, current_user, effective_now)
    items = (
        db.execute(
            select(Notification)
            .where(Notification.user_id == current_user.id)
            .order_by(Notification.created_at.desc(), Notification.id.desc())
            .limit(30)
        )
        .scalars()
        .all()
    )
    reminder_meal_ids = {
        int(it.related_id)
        for it in items
        if it.related_id is not None
        and it.notif_type in ("cutoff_reminder_30m", "meal_confirmation_nudge")
    }
    expired_meal_ids: set[int] = set()
    if reminder_meal_ids:
        cutoffs = db.execute(
            select(Meal.id, Meal.cutoff_at).where(Meal.id.in_(reminder_meal_ids))
        ).all()
        for mid, c_at in cutoffs:
            if ensure_utc(c_at) <= effective_now:
                expired_meal_ids.add(int(mid))
    unread_count = int(
        db.execute(
            select(func.count(Notification.id)).where(
                Notification.user_id == current_user.id,
                Notification.is_read.is_(False),
            )
        ).scalar_one()
    )
    serialized: list[NotificationOut] = []
    for item in items:
        is_expired = (
            item.notif_type in ("cutoff_reminder_30m", "meal_confirmation_nudge")
            and item.related_id is not None
            and int(item.related_id) in expired_meal_ids
        )
        out = NotificationOut.model_validate(item)
        if is_expired:
            out = out.model_copy(update={"is_expired": True})
        serialized.append(out)
    return NotificationListResponse(unread_count=unread_count, items=serialized)


@router.post("/notifications/{notif_id}/read", response_model=NotificationOut)
def mark_notification_read(
    notif_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> NotificationOut:
    notif = db.get(Notification, notif_id)
    if notif is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    if notif.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")
    notif.is_read = True
    db.commit()
    db.refresh(notif)
    return NotificationOut.model_validate(notif)


@router.post("/notifications/read-all")
def mark_all_notifications_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    result = db.execute(
        update(Notification)
        .where(Notification.user_id == current_user.id, Notification.is_read.is_(False))
        .values(is_read=True)
    )
    db.commit()
    return {"updated": int(result.rowcount or 0)}


@router.delete("/notifications")
def clear_all_notifications(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    result = db.execute(delete(Notification).where(Notification.user_id == current_user.id))
    db.commit()
    return {"deleted": int(result.rowcount or 0)}


@router.get("/menu/weekly")
def get_weekly_menu_routine(
    _current_user: User = Depends(require_hostel_or_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    """Return canonical Mon-Sun menu routine plus active date overlays for the next 7 IST days."""
    effective_now = ensure_utc(now_utc)
    today = ist_today(effective_now)
    end_date = today + timedelta(days=6)
    upcoming_meals = (
        db.execute(
            select(Meal).where(Meal.meal_date >= today, Meal.meal_date <= end_date)
        )
        .scalars()
        .all()
    )
    upcoming_polls = (
        db.execute(
            select(MealPoll)
            .options(selectinload(MealPoll.options))
            .where(MealPoll.meal_date >= today, MealPoll.meal_date <= end_date)
        )
        .scalars()
        .all()
    )
    overlays: dict[int, dict[str, object]] = {}
    for meal in upcoming_meals:
        wd = meal.meal_date.weekday()
        entry = overlays.setdefault(
            wd,
            {
                "meal_date": meal.meal_date.isoformat(),
                "day_tag": "normal",
                "poll_slots": [],
                "active_poll_slots": [],
                "poll_details": {},
            },
        )
        if meal.day_tag and meal.day_tag != "normal":
            entry["day_tag"] = meal.day_tag
        if meal.is_poll_slot and meal.meal_type not in entry["poll_slots"]:
            entry["poll_slots"].append(meal.meal_type)
    for poll in upcoming_polls:
        is_live = (
            poll.status == "open"
            and ensure_utc(poll.opens_at) <= effective_now < ensure_utc(poll.closes_at)
        )
        # Only surface flex-slot polls or currently live polls on the weekly routine grid
        # so closed nightly polls don't clutter unrelated regular meal slots.
        if not (poll.is_flex_slot or is_live):
            continue
        wd = poll.meal_date.weekday()
        entry = overlays.setdefault(
            wd,
            {
                "meal_date": poll.meal_date.isoformat(),
                "day_tag": "normal",
                "poll_slots": [],
                "active_poll_slots": [],
                "poll_details": {},
            },
        )
        if poll.meal_type not in entry["poll_slots"]:
            entry["poll_slots"].append(poll.meal_type)
        if is_live and poll.meal_type not in entry["active_poll_slots"]:
            entry["active_poll_slots"].append(poll.meal_type)
        entry["poll_details"][poll.meal_type] = {
            "title": poll.title,
            "options": [
                {"label": opt.label, "diet_tag": opt.diet_tag}
                for opt in poll.options
            ],
        }
    payload = get_weekly_routine_payload()
    payload["today_weekday"] = today.weekday()
    payload["today_date"] = today.isoformat()
    payload["overlays"] = overlays
    return payload


# --- Real-Time Server Clock & Standard Hostel Schedule ---


@router.get("/time", response_model=ServerTimeResponse)
def get_server_time(now_utc: datetime = Depends(get_utc_now)) -> ServerTimeResponse:
    """Return authoritative real-time UTC and IST timestamps for live UI synchronization."""
    effective_now = ensure_utc(now_utc)
    today_ist = ist_today(effective_now)
    return ServerTimeResponse(
        now_utc=effective_now,
        today_ist=today_ist,
        tomorrow_ist=today_ist + timedelta(days=1),
        display_ist=format_ist_datetime(effective_now),
    )


@router.get("/schedules/standard", response_model=list[StandardSlotScheduleOut])
def get_standard_schedules(response: Response) -> list[StandardSlotScheduleOut]:
    """Return canonical Indian hostel/PG meal serving, cutoff, and poll windows (IST)."""
    response.headers["Cache-Control"] = "public, max-age=3600, s-maxage=86400"
    return [StandardSlotScheduleOut(**item) for item in get_standard_schedule_reference()]


# --- Daily Meal Polls ---


@router.get("/polls", response_model=list[PollOut])
def get_polls(
    scope: Literal["today", "all"] = Query(default="today"),
    current_user: User = Depends(require_hostel_or_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> list[PollOut]:
    views = list_polls(db, current_user.id, scope=scope, now_utc=ensure_utc(now_utc))
    return [_to_poll_out(v) for v in views]


@router.post("/manager/polls", response_model=PollOut, status_code=status.HTTP_201_CREATED)
def create_meal_poll(
    payload: PollCreateRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> PollOut:
    try:
        view = create_poll(
            db=db,
            manager_id=manager.id,
            meal_date=payload.meal_date,
            meal_type=payload.meal_type,
            title=payload.title,
            option_items=[(opt.label, opt.diet_tag) for opt in payload.options],
            opens_at=payload.opens_at,
            closes_at=payload.closes_at,
            auto_apply_winner=payload.auto_apply_winner,
            is_flex_slot=payload.is_flex_slot,
            poll_kind=payload.poll_kind,
            now_utc=ensure_utc(now_utc),
        )
    except PollConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_poll_out(view)


@router.patch("/manager/polls/{poll_id}", response_model=PollOut)
def update_meal_poll(
    poll_id: int,
    payload: PollUpdateRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> PollOut:
    try:
        view = update_poll(
            db=db,
            manager_id=manager.id,
            poll_id=poll_id,
            title=payload.title,
            opens_at=payload.opens_at,
            closes_at=payload.closes_at,
            auto_apply_winner=payload.auto_apply_winner,
            option_items=(
                [(opt.label, opt.diet_tag) for opt in payload.options]
                if payload.options is not None
                else None
            ),
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_poll_out(view)


@router.delete("/manager/polls/{poll_id}")
def delete_meal_poll(
    poll_id: int,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    try:
        delete_poll(db, poll_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    return {"deleted_poll_id": poll_id, "message": "Poll deleted."}


@router.post("/polls/{poll_id}/vote", response_model=PollOut)
def vote_in_poll(
    poll_id: int,
    payload: PollVoteRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> PollOut:
    try:
        view = cast_vote(
            db=db,
            user_id=current_user.id,
            poll_id=poll_id,
            option_id=payload.option_id,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except CutoffExpiredError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_poll_out(view)


@router.post("/manager/polls/{poll_id}/close", response_model=PollOut)
def close_meal_poll(
    poll_id: int,
    payload: PollCloseRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> PollOut:
    try:
        view = close_poll_and_apply_winner(
            db=db,
            manager_id=manager.id,
            poll_id=poll_id,
            winning_option_id=payload.winning_option_id,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except PollConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_poll_out(view)


@router.post("/manager/polls/{poll_id}/apply-winner", response_model=PollApplyWinnerResponse)
def apply_poll_winner_to_menu_route(
    poll_id: int,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> PollApplyWinnerResponse:
    try:
        poll, meal, winning_label = reapply_poll_winner_to_menu(
            db=db, poll_id=poll_id, now_utc=ensure_utc(now_utc)
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return PollApplyWinnerResponse(
        poll_id=poll.id,
        meal_id=meal.id,
        meal_date=poll.meal_date,
        meal_type=poll.meal_type,
        menu_items=winning_label,
        message=f"Applied '{winning_label}' to {poll.meal_date.isoformat()} {poll.meal_type} menu.",
    )


# --- Special Meal Requests ---


@router.get("/special-requests", response_model=list[SpecialRequestOut])
def get_special_requests(
    current_user: User = Depends(require_hostel_or_manager),
    db: Session = Depends(get_db),
) -> list[SpecialRequestOut]:
    views = list_special_requests(db, current_user)
    return [_to_request_out(v) for v in views]


@router.post(
    "/special-requests",
    response_model=SpecialRequestOut,
    status_code=status.HTTP_201_CREATED,
)
def submit_special_request(
    payload: SpecialRequestCreate,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> SpecialRequestOut:
    try:
        view = create_special_request(
            db=db,
            student_id=current_user.id,
            dish_name=payload.dish_name,
            meal_date=payload.meal_date,
            meal_type=payload.meal_type,
            notes=payload.notes,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    return _to_request_out(view)


@router.post("/special-requests/{request_id}/cancel", response_model=SpecialRequestOut)
def cancel_special_request_route(
    request_id: int,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> SpecialRequestOut:
    try:
        view = cancel_special_request(
            db=db,
            student_id=current_user.id,
            request_id=request_id,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_request_out(view)


@router.post("/manager/special-requests/{request_id}/decision", response_model=SpecialRequestOut)
def decide_special_request_route(
    request_id: int,
    payload: SpecialRequestDecisionRequest,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> SpecialRequestOut:
    try:
        view = decide_special_request(
            db=db,
            request_id=request_id,
            decision=payload.decision,
            price_paise=payload.price_paise,
            manager_note=payload.manager_note,
            reason=payload.reason,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_request_out(view)


@router.post("/special-requests/{request_id}/pay", response_model=SpecialRequestOut)
def pay_special_request_route(
    request_id: int,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> SpecialRequestOut:
    try:
        view = pay_special_request(
            db=db,
            student_id=current_user.id,
            request_id=request_id,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except InsufficientCreditsError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_request_out(view)


@router.post("/manager/special-requests/{request_id}/fulfill", response_model=SpecialRequestOut)
def fulfill_special_request_route(
    request_id: int,
    payload: SpecialRequestFulfillRequest,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> SpecialRequestOut:
    try:
        view = fulfill_special_request(
            db=db,
            request_id=request_id,
            action=payload.action,
            reason=payload.reason,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_request_out(view)
