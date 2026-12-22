"""Daily multiple-choice meal poll service with strict IST voting windows and winner sync."""

from __future__ import annotations

from dataclasses import dataclass
import os
import time
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from ..database import ensure_utc
from ..models import (
    Meal,
    MealPoll,
    MealPollOption,
    MealPollVote,
    MealPreference,
    Notification,
)
from ..schedules import (
    MEAL_SLOT_SPECS,
    POLL_DAY_ORDER,
    format_ist_datetime,
    format_ist_time,
    get_meal_window_utc,
    get_poll_window_utc,
    ist_day_bounds_utc,
    ist_today,
    meal_date_for_poll_day,
)
from .ledger import (
    CutoffExpiredError,
    InvalidStateError,
    NotFoundError,
    acquire_user_write_lock,
)
from .notifications import notify_role

_POLL_ORDER_INDEX = {slot: idx for idx, slot in enumerate(POLL_DAY_ORDER)}
_WINDOW_TOLERANCE_SECONDS = 60.0


class PollConflictError(Exception):
    """Raised on duplicate poll for (date, meal_type) or ambiguous tie on close."""


@dataclass(frozen=True)
class PollOptionView:
    id: int
    label: str
    diet_tag: str | None
    votes: int
    percentage: float
    is_winner: bool


@dataclass(frozen=True)
class PollView:
    id: int
    meal_date: date
    poll_date: date
    meal_type: str
    title: str
    opens_at: datetime
    closes_at: datetime
    serving_starts_at: datetime
    serving_ends_at: datetime
    duration_hours: float
    status: str
    window_state: Literal["upcoming", "open", "closed_time", "finalized"]
    is_not_open_yet: bool
    is_locked: bool
    is_user_skipping: bool
    winning_option_id: int | None
    winning_label: str | None
    auto_closed: bool
    auto_apply_winner: bool
    applied_to_menu: bool
    closed_early: bool
    poll_kind: str
    is_flex_slot: bool
    server_now: datetime
    total_votes: int
    my_option_id: int | None
    has_tie: bool
    options: list[PollOptionView]
    created_at: datetime
    closed_at: datetime | None


def _is_user_skipping_meal(
    db: Session,
    user_id: int,
    meal_date: date,
    meal_type: str,
) -> bool:
    status_val = db.execute(
        select(MealPreference.status)
        .join(Meal, Meal.id == MealPreference.meal_id)
        .where(
            Meal.meal_date == meal_date,
            Meal.meal_type == meal_type,
            MealPreference.user_id == user_id,
        )
    ).scalar_one_or_none()
    return status_val == "skipped"


def _build_poll_view(
    db: Session,
    poll: MealPoll,
    viewer_user_id: int,
    effective_now: datetime,
    *,
    votes_by_option: dict[int, int] | None = None,
    my_option_id: int | None = None,
    is_user_skipping: bool | None = None,
) -> PollView:
    if votes_by_option is None:
        counts_rows = db.execute(
            select(MealPollVote.option_id, func.count(MealPollVote.id))
            .where(MealPollVote.poll_id == poll.id)
            .group_by(MealPollVote.option_id)
        ).all()
        votes_by_option = {int(opt_id): int(cnt) for opt_id, cnt in counts_rows}
    total_votes = sum(votes_by_option.values())

    if my_option_id is None and is_user_skipping is None:
        my_option_id = db.execute(
            select(MealPollVote.option_id).where(
                MealPollVote.poll_id == poll.id,
                MealPollVote.user_id == viewer_user_id,
            )
        ).scalar_one_or_none()

    max_votes = max(votes_by_option.values(), default=0)
    top_option_ids = (
        [opt.id for opt in poll.options if votes_by_option.get(opt.id, 0) == max_votes]
        if max_votes > 0
        else []
    )
    has_tie = poll.status == "open" and len(top_option_ids) > 1

    option_views: list[PollOptionView] = []
    winning_label: str | None = None
    for opt in poll.options:
        cnt = votes_by_option.get(opt.id, 0)
        pct = round((cnt / total_votes) * 100.0, 1) if total_votes > 0 else 0.0
        is_winner = poll.winning_option_id == opt.id
        if is_winner:
            winning_label = opt.label
        option_views.append(
            PollOptionView(
                id=opt.id,
                label=opt.label,
                diet_tag=opt.diet_tag,
                votes=cnt,
                percentage=pct,
                is_winner=is_winner,
            )
        )

    opens_at = ensure_utc(poll.opens_at)
    closes_at = ensure_utc(poll.closes_at)
    meal_window = get_meal_window_utc(poll.meal_date, poll.meal_type)
    duration_hours = round(max(0.25, (closes_at - opens_at).total_seconds() / 3600.0), 1)

    if poll.status == "closed":
        window_state: Literal["upcoming", "open", "closed_time", "finalized"] = "finalized"
        is_not_open_yet = False
        is_locked = True
    elif effective_now < opens_at:
        window_state = "upcoming"
        is_not_open_yet = True
        is_locked = True
    elif effective_now < closes_at:
        window_state = "open"
        is_not_open_yet = False
        is_locked = False
    else:
        window_state = "closed_time"
        is_not_open_yet = False
        is_locked = True

    if is_user_skipping is None:
        is_user_skipping = _is_user_skipping_meal(
            db, viewer_user_id, poll.meal_date, poll.meal_type
        )

    return PollView(
        id=poll.id,
        meal_date=poll.meal_date,
        poll_date=ist_today(opens_at),
        meal_type=poll.meal_type,
        title=poll.title,
        opens_at=opens_at,
        closes_at=closes_at,
        serving_starts_at=meal_window.starts_at,
        serving_ends_at=meal_window.ends_at,
        duration_hours=duration_hours,
        status=poll.status,
        window_state=window_state,
        is_not_open_yet=is_not_open_yet,
        is_locked=is_locked,
        is_user_skipping=is_user_skipping,
        winning_option_id=poll.winning_option_id,
        winning_label=winning_label,
        auto_closed=bool(poll.auto_closed),
        auto_apply_winner=bool(poll.auto_apply_winner),
        applied_to_menu=bool(poll.applied_to_menu),
        closed_early=bool(poll.closed_early),
        poll_kind=poll.poll_kind or "slot",
        is_flex_slot=bool(poll.is_flex_slot),
        server_now=effective_now,
        total_votes=total_votes,
        my_option_id=int(my_option_id) if my_option_id is not None else None,
        has_tie=has_tie,
        options=option_views,
        created_at=ensure_utc(poll.created_at),
        closed_at=ensure_utc(poll.closed_at) if poll.closed_at else None,
    )


def create_poll(
    db: Session,
    manager_id: int,
    meal_date: date,
    meal_type: str,
    title: str,
    option_items: list[tuple[str, str | None]],
    opens_at: datetime | None = None,
    closes_at: datetime | None = None,
    auto_apply_winner: bool = True,
    is_flex_slot: bool = False,
    poll_kind: str = "slot",
    now_utc: datetime | None = None,
) -> PollView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    today_ist = ist_today(effective_now)
    spec = MEAL_SLOT_SPECS[meal_type]
    allow_flex = bool(is_flex_slot or poll_kind == "weekly_swap")

    if allow_flex:
        if meal_date < today_ist or meal_date > today_ist + timedelta(days=7):
            raise InvalidStateError("Flex slot polls must target a date from today up to 7 days ahead.")
        std_window = get_poll_window_utc(meal_date, meal_type)
        effective_open = ensure_utc(opens_at) if opens_at is not None else max(effective_now, std_window.opens_at - timedelta(hours=24))
        effective_close = ensure_utc(closes_at) if closes_at is not None else (effective_open + timedelta(hours=24))
        if effective_open >= effective_close:
            raise InvalidStateError("Poll opening time must be before closing time.")
        if effective_close <= effective_now:
            raise InvalidStateError("Poll closing time must be in the future.")
    else:
        expected_meal_date = meal_date_for_poll_day(today_ist, meal_type)
        if meal_date != expected_meal_date:
            raise InvalidStateError(
                f"Dish Choice Polls open 1 day before serving ({today_ist.isoformat()} voting "
                f"window is for tomorrow, {expected_meal_date.isoformat()}, 6:00 PM – 10:00 PM IST)."
            )
        std_window = get_poll_window_utc(meal_date, meal_type)
        if opens_at is not None:
            supplied_open = ensure_utc(opens_at)
            if abs((supplied_open - std_window.opens_at).total_seconds()) > _WINDOW_TOLERANCE_SECONDS:
                raise InvalidStateError(
                    f"{spec.display_name} poll must open at the standard hostel time: "
                    f"{format_ist_time(std_window.opens_at)} "
                    f"({spec.poll_window_summary})."
                )
        if closes_at is not None:
            supplied_close = ensure_utc(closes_at)
            if abs((supplied_close - std_window.closes_at).total_seconds()) > _WINDOW_TOLERANCE_SECONDS:
                raise InvalidStateError(
                    f"{spec.display_name} poll must close at the standard hostel cutoff: "
                    f"{format_ist_time(std_window.closes_at)} "
                    f"({spec.poll_window_summary})."
                )
        if std_window.closes_at <= effective_now:
            raise InvalidStateError(
                f"Today's {spec.display_name} poll window ({spec.poll_window_summary}) "
                f"has already closed at {format_ist_time(std_window.closes_at)}."
            )
        effective_open = std_window.opens_at
        effective_close = std_window.closes_at

    try:
        poll = MealPoll(
            meal_date=meal_date,
            meal_type=meal_type,
            title=title.strip(),
            created_by=manager_id,
            opens_at=effective_open,
            closes_at=effective_close,
            status="open",
            auto_apply_winner=bool(auto_apply_winner),
            applied_to_menu=False,
            closed_early=False,
            poll_kind=poll_kind,
            is_flex_slot=allow_flex,
            created_at=effective_now,
        )
        db.add(poll)
        db.flush()

        for label, diet_tag in option_items:
            db.add(MealPollOption(poll_id=poll.id, label=label.strip(), diet_tag=diet_tag))
        db.flush()

        linked_meal = db.execute(
            select(Meal).where(Meal.meal_date == meal_date, Meal.meal_type == meal_type)
        ).scalar_one_or_none()
        if linked_meal is not None:
            linked_meal.is_poll_slot = True

        notify_role(
            db,
            role="student",
            notif_type="poll_opened",
            title=f"Poll: {spec.display_name} ({meal_date.isoformat()})",
            message=(
                f"{poll.title} — vote between {format_ist_time(effective_open)} and "
                f"{format_ist_time(effective_close)}."
            ),
            related_id=poll.id,
            now_utc=effective_now,
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise PollConflictError(
            "A poll already exists for this meal date and meal type."
        ) from None
    except Exception:
        db.rollback()
        raise

    loaded = db.execute(
        select(MealPoll).options(selectinload(MealPoll.options)).where(MealPoll.id == poll.id)
    ).scalar_one()
    return _build_poll_view(db, loaded, manager_id, effective_now)


def update_poll(
    db: Session,
    manager_id: int,
    poll_id: int,
    *,
    title: str | None = None,
    opens_at: datetime | None = None,
    closes_at: datetime | None = None,
    auto_apply_winner: bool | None = None,
    option_items: list[tuple[str, str | None]] | None = None,
    now_utc: datetime | None = None,
) -> PollView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    poll = db.execute(
        select(MealPoll).options(selectinload(MealPoll.options)).where(MealPoll.id == poll_id)
    ).scalar_one_or_none()
    if poll is None:
        raise NotFoundError("Poll not found.")
    if poll.status == "closed":
        raise InvalidStateError("Closed polls cannot be edited.")

    if title is not None:
        poll.title = title.strip()
    if auto_apply_winner is not None:
        poll.auto_apply_winner = bool(auto_apply_winner)
    if opens_at is not None:
        poll.opens_at = ensure_utc(opens_at)
    if closes_at is not None:
        poll.closes_at = ensure_utc(closes_at)
    if ensure_utc(poll.opens_at) >= ensure_utc(poll.closes_at):
        db.rollback()
        raise InvalidStateError("Poll opening time must be before closing time.")

    if option_items is not None:
        vote_count = int(
            db.execute(
                select(func.count(MealPollVote.id)).where(MealPollVote.poll_id == poll.id)
            ).scalar_one()
        )
        if vote_count > 0:
            # Allow updating diet tags / labels cleanly only when vote count is 0.
            db.rollback()
            raise InvalidStateError("Cannot replace poll options after students have started voting.")
        for existing_opt in list(poll.options):
            db.delete(existing_opt)
        db.flush()
        for label, diet_tag in option_items:
            db.add(MealPollOption(poll_id=poll.id, label=label.strip(), diet_tag=diet_tag))

    db.commit()
    loaded = db.execute(
        select(MealPoll).options(selectinload(MealPoll.options)).where(MealPoll.id == poll_id)
    ).scalar_one()
    return _build_poll_view(db, loaded, manager_id, effective_now)


def delete_poll(db: Session, poll_id: int) -> None:
    poll = db.get(MealPoll, poll_id)
    if poll is None:
        raise NotFoundError("Poll not found.")
    linked_meal = db.execute(
        select(Meal).where(Meal.meal_date == poll.meal_date, Meal.meal_type == poll.meal_type)
    ).scalar_one_or_none()
    if linked_meal is not None:
        linked_meal.is_poll_slot = False
    db.delete(poll)
    db.commit()


def _apply_poll_winner(
    db: Session,
    poll: MealPoll,
    winner: MealPollOption,
    effective_now: datetime,
    *,
    auto_closed: bool,
    apply_to_menu: bool | None = None,
) -> None:
    should_apply = bool(poll.auto_apply_winner) if apply_to_menu is None else bool(apply_to_menu)
    poll.status = "closed"
    poll.winning_option_id = winner.id
    poll.auto_closed = auto_closed
    poll.closed_early = (not auto_closed) and (effective_now < ensure_utc(poll.closes_at))
    poll.applied_to_menu = should_apply
    poll.closed_at = effective_now

    if should_apply:
        meal = db.execute(
            select(Meal).where(
                Meal.meal_date == poll.meal_date,
                Meal.meal_type == poll.meal_type,
            )
        ).scalar_one_or_none()
        if meal is not None:
            meal.menu_items = winner.label
        else:
            mw = get_meal_window_utc(poll.meal_date, poll.meal_type)
            db.add(
                Meal(
                    meal_date=poll.meal_date,
                    meal_type=poll.meal_type,
                    menu_items=winner.label,
                    starts_at=mw.starts_at,
                    ends_at=mw.ends_at,
                    cutoff_at=mw.cutoff_at,
                    credit_value_paise=mw.credit_value_paise,
                    guest_price_paise=mw.guest_price_paise,
                    day_tag="normal",
                    is_poll_slot=True,
                )
            )

    spec = MEAL_SLOT_SPECS[poll.meal_type]
    label_prefix = "Auto-approved winner" if auto_closed else "Most voted dish selected"
    notify_role(
        db,
        role="student",
        notif_type="poll_closed",
        title=(
            f"{spec.display_name} Poll {'Auto-Closed' if auto_closed else 'Winner'} "
            f"({poll.meal_date.isoformat()})"
        ),
        message=f"{label_prefix}: {winner.label}.",
        related_id=poll.id,
        now_utc=effective_now,
    )


_POLL_FINALIZE_TTL_SECONDS = 15.0
_last_poll_finalize_mono: float = 0.0


def auto_finalize_expired_polls(
    db: Session,
    now_utc: datetime | None = None,
) -> int:
    """Auto-approve unambiguous winners on open polls whose closing time has passed.

    - Clear top-voted leader: closes poll, sets `auto_closed=True`, updates the matching
      Meal menu, and notifies students.
    - Exact tie: keeps poll locked/open for manager tie-break and alerts managers once.
    - Zero votes: keeps poll locked/open so manager keeps the default menu or picks manually.
    """
    global _last_poll_finalize_mono
    if os.getenv("VERCEL"):
        mono = time.monotonic()
        if (mono - _last_poll_finalize_mono) < _POLL_FINALIZE_TTL_SECONDS:
            return 0
        _last_poll_finalize_mono = mono

    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    auto_closed_count = 0
    dirty = False

    try:
        # Fast non-locking probe so normal page loads skip SELECT ... FOR UPDATE & eager joins.
        has_expired = db.execute(
            select(MealPoll.id)
            .where(MealPoll.status == "open", MealPoll.closes_at <= effective_now)
            .limit(1)
        ).scalar_one_or_none()
        if has_expired is None:
            return 0

        stmt = (
            select(MealPoll)
            .options(selectinload(MealPoll.options))
            .where(MealPoll.status == "open", MealPoll.closes_at <= effective_now)
            .order_by(MealPoll.id.asc())
        )
        bind = db.get_bind()
        if bind is not None and bind.dialect.name == "postgresql":
            stmt = stmt.with_for_update()
        expired_polls = db.execute(stmt).scalars().all()
        if not expired_polls:
            return 0

        for poll in expired_polls:
            counts_rows = db.execute(
                select(MealPollVote.option_id, func.count(MealPollVote.id))
                .where(MealPollVote.poll_id == poll.id)
                .group_by(MealPollVote.option_id)
            ).all()
            votes_by_option = {int(opt_id): int(cnt) for opt_id, cnt in counts_rows}
            if not votes_by_option:
                continue

            max_votes = max(votes_by_option.values())
            tied = [opt for opt in poll.options if votes_by_option.get(opt.id, 0) == max_votes]
            if len(tied) == 1:
                _apply_poll_winner(db, poll, tied[0], effective_now, auto_closed=True)
                auto_closed_count += 1
                dirty = True
            else:
                already_alerted = db.execute(
                    select(Notification.id)
                    .where(
                        Notification.notif_type == "poll_tie_needs_review",
                        Notification.related_id == poll.id,
                    )
                    .limit(1)
                ).scalar_one_or_none()
                if already_alerted is None:
                    spec = MEAL_SLOT_SPECS[poll.meal_type]
                    notify_role(
                        db,
                        role="manager",
                        notif_type="poll_tie_needs_review",
                        title=f"Tie-Break Needed: {spec.display_name} ({poll.meal_date.isoformat()})",
                        message=(
                            f"Voting ended with a tie ({max_votes} votes each). "
                            "Open Polls to choose the winning dish."
                        ),
                        related_id=poll.id,
                        now_utc=effective_now,
                    )
                    dirty = True

        if dirty:
            db.commit()
    except Exception:
        db.rollback()
        raise

    return auto_closed_count


def list_polls(
    db: Session,
    viewer_user_id: int,
    scope: Literal["today", "all"] = "today",
    now_utc: datetime | None = None,
) -> list[PollView]:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    auto_finalize_expired_polls(db, now_utc=effective_now)
    stmt = select(MealPoll).options(selectinload(MealPoll.options))
    if scope == "today":
        day_start, day_end = ist_day_bounds_utc(ist_today(effective_now))
        stmt = stmt.where(MealPoll.opens_at >= day_start, MealPoll.opens_at < day_end)
        polls = db.execute(stmt).scalars().all()
        polls = sorted(
            polls,
            key=lambda p: (_POLL_ORDER_INDEX.get(p.meal_type, 9), p.id),
        )
    else:
        polls = (
            db.execute(stmt.order_by(MealPoll.opens_at.desc(), MealPoll.id.desc()))
            .scalars()
            .all()
        )
    if not polls:
        return []

    poll_ids = [p.id for p in polls]
    poll_dates = {p.meal_date for p in polls}

    vote_rows = db.execute(
        select(MealPollVote.poll_id, MealPollVote.option_id, func.count(MealPollVote.id))
        .where(MealPollVote.poll_id.in_(poll_ids))
        .group_by(MealPollVote.poll_id, MealPollVote.option_id)
    ).all()
    votes_by_poll: dict[int, dict[int, int]] = {}
    for pid, oid, cnt in vote_rows:
        votes_by_poll.setdefault(int(pid), {})[int(oid)] = int(cnt)

    my_vote_rows = db.execute(
        select(MealPollVote.poll_id, MealPollVote.option_id).where(
            MealPollVote.poll_id.in_(poll_ids),
            MealPollVote.user_id == viewer_user_id,
        )
    ).all()
    my_votes_by_poll = {int(pid): int(oid) for pid, oid in my_vote_rows}

    skipped_rows = db.execute(
        select(Meal.meal_date, Meal.meal_type)
        .join(MealPreference, MealPreference.meal_id == Meal.id)
        .where(
            MealPreference.user_id == viewer_user_id,
            MealPreference.status == "skipped",
            Meal.meal_date.in_(poll_dates),
        )
    ).all()
    skipped_slots = {(m_date, m_type) for m_date, m_type in skipped_rows}

    return [
        _build_poll_view(
            db,
            p,
            viewer_user_id,
            effective_now,
            votes_by_option=votes_by_poll.get(p.id, {}),
            my_option_id=my_votes_by_poll.get(p.id),
            is_user_skipping=(p.meal_date, p.meal_type) in skipped_slots,
        )
        for p in polls
    ]


def cast_vote(
    db: Session,
    user_id: int,
    poll_id: int,
    option_id: int,
    now_utc: datetime | None = None,
) -> PollView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        acquire_user_write_lock(db, user_id)

        poll = db.execute(
            select(MealPoll).options(selectinload(MealPoll.options)).where(MealPoll.id == poll_id)
        ).scalar_one_or_none()
        if poll is None:
            raise NotFoundError("Poll not found.")

        opens_at = ensure_utc(poll.opens_at)
        closes_at = ensure_utc(poll.closes_at)
        if poll.status == "closed":
            raise CutoffExpiredError("This poll has already been closed.")
        if effective_now < opens_at:
            raise CutoffExpiredError(
                f"Voting has not opened yet. Opens at {format_ist_datetime(opens_at)}."
            )
        if not (effective_now < closes_at):
            db.rollback()
            auto_finalize_expired_polls(db, now_utc=effective_now)
            raise CutoffExpiredError(
                f"Poll closed at {format_ist_datetime(closes_at)}."
            )

        if _is_user_skipping_meal(db, user_id, poll.meal_date, poll.meal_type):
            raise CutoffExpiredError(
                "You marked Skipping for this meal. Switch back to Eating before cutoff "
                "to vote in tomorrow's Dish Choice Poll."
            )

        valid_option_ids = {opt.id for opt in poll.options}
        if option_id not in valid_option_ids:
            raise InvalidStateError("Selected option does not belong to this poll.")

        existing = db.execute(
            select(MealPollVote).where(
                MealPollVote.poll_id == poll_id,
                MealPollVote.user_id == user_id,
            )
        ).scalar_one_or_none()
        if existing is None:
            db.add(
                MealPollVote(
                    poll_id=poll_id,
                    option_id=option_id,
                    user_id=user_id,
                    created_at=effective_now,
                    updated_at=effective_now,
                )
            )
        else:
            existing.option_id = option_id
            existing.updated_at = effective_now

        db.commit()
    except Exception:
        db.rollback()
        raise

    loaded = db.execute(
        select(MealPoll).options(selectinload(MealPoll.options)).where(MealPoll.id == poll_id)
    ).scalar_one()
    return _build_poll_view(db, loaded, user_id, effective_now)


def close_poll_and_apply_winner(
    db: Session,
    manager_id: int,
    poll_id: int,
    winning_option_id: int | None = None,
    now_utc: datetime | None = None,
) -> PollView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        poll_stmt = (
            select(MealPoll)
            .options(selectinload(MealPoll.options))
            .where(MealPoll.id == poll_id)
        )
        bind = db.get_bind()
        if bind is not None and bind.dialect.name == "postgresql":
            poll_stmt = poll_stmt.with_for_update()
        poll = db.execute(poll_stmt).scalar_one_or_none()
        if poll is None:
            raise NotFoundError("Poll not found.")
        if poll.status == "closed":
            raise InvalidStateError("Poll is already closed.")

        option_by_id = {opt.id: opt for opt in poll.options}
        counts_rows = db.execute(
            select(MealPollVote.option_id, func.count(MealPollVote.id))
            .where(MealPollVote.poll_id == poll.id)
            .group_by(MealPollVote.option_id)
        ).all()
        votes_by_option = {int(opt_id): int(cnt) for opt_id, cnt in counts_rows}

        if winning_option_id is not None:
            if winning_option_id not in option_by_id:
                raise InvalidStateError("Selected winner does not belong to this poll.")
            winner = option_by_id[winning_option_id]
        else:
            if not votes_by_option:
                raise InvalidStateError(
                    "No votes recorded yet — select a winning option explicitly to close."
                )
            max_votes = max(votes_by_option.values())
            tied = [opt for opt in poll.options if votes_by_option.get(opt.id, 0) == max_votes]
            if len(tied) > 1:
                raise PollConflictError(
                    "Top options are tied. Please choose the winning option to break the tie."
                )
            winner = tied[0]

        _apply_poll_winner(
            db,
            poll,
            winner,
            effective_now,
            auto_closed=False,
            apply_to_menu=None,
        )
        db.commit()
    except Exception:
        db.rollback()
        raise

    loaded = db.execute(
        select(MealPoll).options(selectinload(MealPoll.options)).where(MealPoll.id == poll_id)
    ).scalar_one()
    return _build_poll_view(db, loaded, manager_id, effective_now)


def reapply_poll_winner_to_menu(
    db: Session,
    poll_id: int,
    now_utc: datetime | None = None,
) -> tuple[MealPoll, Meal, str]:
    """Explicitly apply a closed poll's winning dish to its matching Menu Schedule meal slot."""
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    poll = (
        db.execute(
            select(MealPoll)
            .options(selectinload(MealPoll.options))
            .where(MealPoll.id == poll_id)
        )
        .scalar_one_or_none()
    )
    if poll is None:
        raise NotFoundError("Poll not found.")
    if poll.status != "closed" or poll.winning_option_id is None:
        raise InvalidStateError("Close the poll and select a winner before applying to menu.")
    winner = next((o for o in poll.options if o.id == poll.winning_option_id), None)
    if winner is None:
        raise NotFoundError("Winning poll option not found.")

    meal = (
        db.execute(
            select(Meal).where(
                Meal.meal_date == poll.meal_date,
                Meal.meal_type == poll.meal_type,
            )
        )
        .scalar_one_or_none()
    )
    if meal is not None:
        meal.menu_items = winner.label
    else:
        mw = get_meal_window_utc(poll.meal_date, poll.meal_type)
        meal = Meal(
            meal_date=poll.meal_date,
            meal_type=poll.meal_type,
            menu_items=winner.label,
            starts_at=mw.starts_at,
            ends_at=mw.ends_at,
            cutoff_at=mw.cutoff_at,
            credit_value_paise=MEAL_SLOT_SPECS[poll.meal_type].credit_value_paise,
            guest_price_paise=MEAL_SLOT_SPECS[poll.meal_type].guest_price_paise,
            day_tag="normal",
        )
        db.add(meal)
        db.flush()

    poll.applied_to_menu = True
    db.commit()
    db.refresh(meal)
    return poll, meal, winner.label
