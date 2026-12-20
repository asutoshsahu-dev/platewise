"""Daily multiple-choice meal poll service with strict UTC closing and winner application."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from ..database import ensure_utc
from ..models import Meal, MealPoll, MealPollOption, MealPollVote
from .ledger import (
    CutoffExpiredError,
    InvalidStateError,
    NotFoundError,
    acquire_user_write_lock,
)
from .notifications import notify_role

DEFAULT_SLOT_CONFIG: dict[str, tuple[tuple[int, int], tuple[int, int], int, int]] = {
    "breakfast": ((2, 30), (4, 0), 3000, 4500),
    "lunch": ((7, 0), (9, 0), 4500, 6000),
    "snacks": ((11, 30), (12, 30), 2000, 3000),
    "dinner": ((14, 0), (16, 0), 4500, 6000),
}


class PollConflictError(Exception):
    """Raised on duplicate poll for (date, meal_type) or ambiguous tie on close."""


@dataclass(frozen=True)
class PollOptionView:
    id: int
    label: str
    votes: int
    percentage: float
    is_winner: bool


@dataclass(frozen=True)
class PollView:
    id: int
    meal_date: date
    meal_type: str
    title: str
    closes_at: datetime
    status: str
    is_locked: bool
    winning_option_id: int | None
    winning_label: str | None
    total_votes: int
    my_option_id: int | None
    has_tie: bool
    options: list[PollOptionView]
    created_at: datetime
    closed_at: datetime | None


def _build_poll_view(
    db: Session,
    poll: MealPoll,
    viewer_user_id: int,
    effective_now: datetime,
) -> PollView:
    counts_rows = db.execute(
        select(MealPollVote.option_id, func.count(MealPollVote.id))
        .where(MealPollVote.poll_id == poll.id)
        .group_by(MealPollVote.option_id)
    ).all()
    votes_by_option = {int(opt_id): int(cnt) for opt_id, cnt in counts_rows}
    total_votes = sum(votes_by_option.values())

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
                votes=cnt,
                percentage=pct,
                is_winner=is_winner,
            )
        )

    closes_at = ensure_utc(poll.closes_at)
    is_locked = poll.status == "closed" or not (effective_now < closes_at)

    return PollView(
        id=poll.id,
        meal_date=poll.meal_date,
        meal_type=poll.meal_type,
        title=poll.title,
        closes_at=closes_at,
        status=poll.status,
        is_locked=is_locked,
        winning_option_id=poll.winning_option_id,
        winning_label=winning_label,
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
    closes_at: datetime,
    option_labels: list[str],
    now_utc: datetime | None = None,
) -> PollView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    close_utc = ensure_utc(closes_at)

    if close_utc <= effective_now:
        raise InvalidStateError("Poll closing time must be in the future.")

    try:
        poll = MealPoll(
            meal_date=meal_date,
            meal_type=meal_type,
            title=title.strip(),
            created_by=manager_id,
            closes_at=close_utc,
            status="open",
            created_at=effective_now,
        )
        db.add(poll)
        db.flush()

        for label in option_labels:
            db.add(MealPollOption(poll_id=poll.id, label=label.strip()))
        db.flush()

        notify_role(
            db,
            role="student",
            notif_type="poll_opened",
            title=f"Vote for {meal_type.title()} ({meal_date.isoformat()})",
            message=f"{poll.title} — choose from {len(option_labels)} menu options before it closes.",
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


def list_polls(
    db: Session,
    viewer_user_id: int,
    now_utc: datetime | None = None,
) -> list[PollView]:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    polls = (
        db.execute(
            select(MealPoll)
            .options(selectinload(MealPoll.options))
            .order_by(MealPoll.status.asc(), MealPoll.meal_date.desc(), MealPoll.id.desc())
        )
        .scalars()
        .all()
    )
    return [_build_poll_view(db, p, viewer_user_id, effective_now) for p in polls]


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

        if poll.status == "closed":
            raise CutoffExpiredError("This poll has already been closed.")
        if not (effective_now < ensure_utc(poll.closes_at)):
            raise CutoffExpiredError(
                f"Poll closed at {ensure_utc(poll.closes_at).isoformat()}."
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

        poll.status = "closed"
        poll.winning_option_id = winner.id
        poll.closed_at = effective_now

        # Apply the winning dish straight onto the matching meal schedule row.
        meal = db.execute(
            select(Meal).where(
                Meal.meal_date == poll.meal_date,
                Meal.meal_type == poll.meal_type,
            )
        ).scalar_one_or_none()
        if meal is not None:
            meal.menu_items = winner.label
        else:
            start_hm, end_hm, credit_p, guest_p = DEFAULT_SLOT_CONFIG[poll.meal_type]
            starts_at = datetime.combine(
                poll.meal_date, time(start_hm[0], start_hm[1]), tzinfo=timezone.utc
            )
            ends_at = datetime.combine(
                poll.meal_date, time(end_hm[0], end_hm[1]), tzinfo=timezone.utc
            )
            cutoff_at = starts_at - timedelta(hours=2)
            db.add(
                Meal(
                    meal_date=poll.meal_date,
                    meal_type=poll.meal_type,
                    menu_items=winner.label,
                    starts_at=starts_at,
                    ends_at=ends_at,
                    cutoff_at=cutoff_at,
                    credit_value_paise=credit_p,
                    guest_price_paise=guest_p,
                    day_tag="normal",
                )
            )

        notify_role(
            db,
            role="student",
            notif_type="poll_closed",
            title=f"{poll.meal_type.title()} Poll Winner ({poll.meal_date.isoformat()})",
            message=f"Most voted dish selected: {winner.label}.",
            related_id=poll.id,
            now_utc=effective_now,
        )
        db.commit()
    except Exception:
        db.rollback()
        raise

    loaded = db.execute(
        select(MealPoll).options(selectinload(MealPoll.options)).where(MealPoll.id == poll_id)
    ).scalar_one()
    return _build_poll_view(db, loaded, manager_id, effective_now)
