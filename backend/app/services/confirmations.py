"""Today's live meal headcount, unresponsive student tracking, and nudge/call dispatch."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from urllib.parse import quote

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import (
    GuestPass,
    Meal,
    MealCheckin,
    MealConfirmationNudge,
    MealPreference,
    User,
)
from ..schedules import (
    MEAL_SLOT_ORDER,
    MEAL_SLOT_SPECS,
    format_ist_time,
    ist_today,
)
from .ledger import (
    InvalidStateError,
    NotFoundError,
    PreferenceUpdateResult,
    ensure_before_cutoff,
    set_meal_preference,
)
from .notifications import notify_user

NUDGE_COOLDOWN_MINUTES = 30


@dataclass(frozen=True)
class TodayPrepSlot:
    meal_id: int
    meal_date: object
    meal_type: str
    menu_items: str
    starts_at: datetime
    ends_at: datetime
    cutoff_at: datetime
    is_locked: bool
    total_students: int
    confirmed_eating: int
    confirmed_skipped: int
    not_responded_count: int
    active_guest_passes: int
    used_guest_passes: int
    plates_to_prepare: int
    estimated_plates_incl_default: int
    cooking_formula_note: str
    checked_in_count: int
    pending_nudged_recently_count: int
    unresponsive_ready_count: int
    dietary_counts: dict[str, int] | None = None


@dataclass(frozen=True)
class UnresponsiveStudentRow:
    id: int
    student_id: str | None
    name: str
    hostel_block: str | None
    room_no: str | None
    phone: str | None
    last_nudged_at: datetime | None
    last_nudge_channel: str | None
    cooldown_active: bool
    cooldown_seconds_left: int


@dataclass(frozen=True)
class NudgeDispatchItem:
    user_id: int
    name: str
    phone: str | None
    channel: str
    message_text: str
    tel_link: str | None
    sms_link: str | None
    whatsapp_link: str | None
    created_at: datetime


@dataclass(frozen=True)
class NudgeBatchResult:
    meal_id: int
    channel: str
    sent_count: int
    skipped_cooldown_count: int
    skipped_responded_count: int
    dispatches: list[NudgeDispatchItem]


@dataclass(frozen=True)
class MarkResponseResult:
    user_id: int
    preference: PreferenceUpdateResult
    prep_slot: TodayPrepSlot


def _build_confirmation_message(
    student_name: str, meal: Meal, now_utc: datetime
) -> str:
    first_name = (student_name.strip().split() or [student_name.strip() or "Student"])[0]
    meal_label = MEAL_SLOT_SPECS[meal.meal_type].display_name
    cutoff_label = format_ist_time(ensure_utc(meal.cutoff_at))
    day_phrase = (
        "today"
        if meal.meal_date == ist_today(ensure_utc(now_utc))
        else f"on {meal.meal_date.isoformat()}"
    )
    return (
        f"Hi {first_name}, please confirm if you're eating {meal_label} {day_phrase} "
        f"before {cutoff_label} so we cook the right amount — PlateWise Mess."
    )


def _build_contact_links(
    phone: str | None, message_text: str
) -> tuple[str | None, str | None, str | None]:
    if not phone:
        return None, None, None
    raw = phone.strip()
    digits = re.sub(r"\D", "", raw)
    if not digits:
        return None, None, None
    e164 = f"+{digits}" if raw.startswith("+") else (f"+91{digits}" if len(digits) == 10 else f"+{digits}")
    wa_digits = digits if len(digits) > 10 else (f"91{digits}" if len(digits) == 10 else digits)
    encoded = quote(message_text, safe="")
    return (
        f"tel:{e164}",
        f"sms:{e164}?body={encoded}",
        f"https://wa.me/{wa_digits}?text={encoded}",
    )


def _latest_nudges_by_user(
    db: Session, meal_id: int
) -> dict[int, MealConfirmationNudge]:
    rows = (
        db.execute(
            select(MealConfirmationNudge)
            .where(MealConfirmationNudge.meal_id == meal_id)
            .order_by(MealConfirmationNudge.created_at.desc(), MealConfirmationNudge.id.desc())
        )
        .scalars()
        .all()
    )
    latest: dict[int, MealConfirmationNudge] = {}
    for row in rows:
        if row.user_id not in latest:
            latest[row.user_id] = row
    return latest


def build_prep_slot_for_meal(
    db: Session, meal: Meal, now_utc: datetime, total_students: int | None = None
) -> TodayPrepSlot:
    effective_now = ensure_utc(now_utc)
    cutoff_at = ensure_utc(meal.cutoff_at)
    cooldown_cutoff = effective_now - timedelta(minutes=NUDGE_COOLDOWN_MINUTES)

    if total_students is None:
        total_students = int(
            db.execute(select(func.count(User.id)).where(User.role == "student")).scalar_one()
        )

    student_ids_subq = select(User.id).where(User.role == "student")
    pref_rows = db.execute(
        select(MealPreference.user_id, MealPreference.status).where(
            MealPreference.meal_id == meal.id,
            MealPreference.user_id.in_(student_ids_subq),
        )
    ).all()
    responded_user_ids = {int(uid) for uid, _ in pref_rows}
    confirmed_eating = sum(1 for _, st in pref_rows if st == "eating")
    confirmed_skipped = sum(1 for _, st in pref_rows if st == "skipped")
    not_responded_count = max(0, total_students - confirmed_eating - confirmed_skipped)

    active_guest_passes = int(
        db.execute(
            select(func.count(GuestPass.id)).where(
                GuestPass.meal_id == meal.id,
                GuestPass.status == "active",
            )
        ).scalar_one()
    )
    used_guest_passes = int(
        db.execute(
            select(func.count(GuestPass.id)).where(
                GuestPass.meal_id == meal.id,
                GuestPass.status == "used",
            )
        ).scalar_one()
    )
    checked_in_count = int(
        db.execute(
            select(func.count(MealCheckin.id)).where(MealCheckin.meal_id == meal.id)
        ).scalar_one()
    )

    recent_nudged_ids = set(
        db.execute(
            select(MealConfirmationNudge.user_id)
            .where(
                MealConfirmationNudge.meal_id == meal.id,
                MealConfirmationNudge.created_at > cooldown_cutoff,
                MealConfirmationNudge.user_id.in_(student_ids_subq),
            )
            .distinct()
        )
        .scalars()
        .all()
    )
    pending_nudged_recently = len(
        [uid for uid in recent_nudged_ids if uid not in responded_user_ids]
    )
    unresponsive_ready = max(0, not_responded_count - pending_nudged_recently)

    # Confirmed covers explicit Eating + guests; estimated adds unconfirmed (default Eating).
    plates_to_prepare = confirmed_eating + active_guest_passes + used_guest_passes
    estimated_incl_default = max(0, total_students - confirmed_skipped) + active_guest_passes + used_guest_passes
    formula_note = (
        f"Confirmed {confirmed_eating} + Pending {not_responded_count} (default Eating) "
        f"+ Guests {active_guest_passes + used_guest_passes} = {estimated_incl_default} est. plates."
    )

    # Compute live dietary counts from current User.diet_preference excluding skipped students.
    skipped_ids = {int(uid) for uid, st in pref_rows if st == "skipped"}
    student_diets = db.execute(
        select(User.id, User.diet_preference).where(User.role == "student")
    ).all()
    dietary_counts = {"veg": 0, "non_veg": 0, "eggetarian": 0, "jain": 0, "unspecified": 0}
    for uid, diet_pref in student_diets:
        if int(uid) in skipped_ids:
            continue
        key = diet_pref if diet_pref in ("veg", "non_veg", "eggetarian", "jain") else "unspecified"
        dietary_counts[key] += 1

    return TodayPrepSlot(
        meal_id=meal.id,
        meal_date=meal.meal_date,
        meal_type=meal.meal_type,
        menu_items=meal.menu_items,
        starts_at=ensure_utc(meal.starts_at),
        ends_at=ensure_utc(meal.ends_at),
        cutoff_at=cutoff_at,
        is_locked=not (effective_now < cutoff_at),
        total_students=total_students,
        confirmed_eating=confirmed_eating,
        confirmed_skipped=confirmed_skipped,
        not_responded_count=not_responded_count,
        active_guest_passes=active_guest_passes,
        used_guest_passes=used_guest_passes,
        plates_to_prepare=plates_to_prepare,
        estimated_plates_incl_default=estimated_incl_default,
        cooking_formula_note=formula_note,
        checked_in_count=checked_in_count,
        pending_nudged_recently_count=pending_nudged_recently,
        unresponsive_ready_count=unresponsive_ready,
        dietary_counts=dietary_counts,
    )


def get_today_prep_slots(db: Session, now_utc: datetime) -> list[TodayPrepSlot]:
    effective_now = ensure_utc(now_utc)
    today = ist_today(effective_now)
    meals = (
        db.execute(select(Meal).where(Meal.meal_date == today))
        .scalars()
        .all()
    )
    if not meals:
        return []
    order_index = {mt: idx for idx, mt in enumerate(MEAL_SLOT_ORDER)}
    meals.sort(key=lambda m: order_index.get(m.meal_type, 99))
    meal_ids = [m.id for m in meals]
    cooldown_cutoff = effective_now - timedelta(minutes=NUDGE_COOLDOWN_MINUTES)

    total_students_rows = db.execute(
        select(User.id, User.diet_preference).where(User.role == "student")
    ).all()
    total_students = len(total_students_rows)
    student_ids_subq = select(User.id).where(User.role == "student")

    pref_rows = db.execute(
        select(MealPreference.meal_id, MealPreference.user_id, MealPreference.status).where(
            MealPreference.meal_id.in_(meal_ids),
            MealPreference.user_id.in_(student_ids_subq),
        )
    ).all()
    responded_by_meal: dict[int, set[int]] = {mid: set() for mid in meal_ids}
    skipped_ids_by_meal: dict[int, set[int]] = {mid: set() for mid in meal_ids}
    eating_by_meal: dict[int, int] = {mid: 0 for mid in meal_ids}
    skipped_by_meal: dict[int, int] = {mid: 0 for mid in meal_ids}
    for mid, uid, st in pref_rows:
        mid_i = int(mid)
        uid_i = int(uid)
        responded_by_meal[mid_i].add(uid_i)
        if st == "eating":
            eating_by_meal[mid_i] += 1
        elif st == "skipped":
            skipped_by_meal[mid_i] += 1
            skipped_ids_by_meal[mid_i].add(uid_i)

    guest_rows = db.execute(
        select(GuestPass.meal_id, GuestPass.status, func.count(GuestPass.id))
        .where(
            GuestPass.meal_id.in_(meal_ids),
            GuestPass.status.in_(("active", "used")),
        )
        .group_by(GuestPass.meal_id, GuestPass.status)
    ).all()
    active_guests_by_meal: dict[int, int] = {mid: 0 for mid in meal_ids}
    used_guests_by_meal: dict[int, int] = {mid: 0 for mid in meal_ids}
    for mid, g_st, cnt in guest_rows:
        if g_st == "active":
            active_guests_by_meal[int(mid)] = int(cnt)
        elif g_st == "used":
            used_guests_by_meal[int(mid)] = int(cnt)

    checkin_rows = db.execute(
        select(MealCheckin.meal_id, func.count(MealCheckin.id))
        .where(MealCheckin.meal_id.in_(meal_ids))
        .group_by(MealCheckin.meal_id)
    ).all()
    checkins_by_meal = {int(mid): int(cnt) for mid, cnt in checkin_rows}

    nudge_rows = db.execute(
        select(MealConfirmationNudge.meal_id, MealConfirmationNudge.user_id)
        .where(
            MealConfirmationNudge.meal_id.in_(meal_ids),
            MealConfirmationNudge.created_at > cooldown_cutoff,
            MealConfirmationNudge.user_id.in_(student_ids_subq),
        )
        .distinct()
    ).all()
    nudged_by_meal: dict[int, set[int]] = {mid: set() for mid in meal_ids}
    for mid, uid in nudge_rows:
        nudged_by_meal[int(mid)].add(int(uid))

    slots: list[TodayPrepSlot] = []
    for meal in meals:
        cutoff_at = ensure_utc(meal.cutoff_at)
        confirmed_eating = eating_by_meal.get(meal.id, 0)
        confirmed_skipped = skipped_by_meal.get(meal.id, 0)
        not_responded_count = max(0, total_students - confirmed_eating - confirmed_skipped)
        active_guests = active_guests_by_meal.get(meal.id, 0)
        used_guests = used_guests_by_meal.get(meal.id, 0)
        responded_ids = responded_by_meal.get(meal.id, set())
        pending_nudged_recently = sum(
            1 for uid in nudged_by_meal.get(meal.id, set()) if uid not in responded_ids
        )
        skipped_ids = skipped_ids_by_meal.get(meal.id, set())
        dietary_counts = {"veg": 0, "non_veg": 0, "eggetarian": 0, "jain": 0, "unspecified": 0}
        for uid, diet_pref in total_students_rows:
            if int(uid) in skipped_ids:
                continue
            key = diet_pref if diet_pref in ("veg", "non_veg", "eggetarian", "jain") else "unspecified"
            dietary_counts[key] += 1
        slots.append(
            TodayPrepSlot(
                meal_id=meal.id,
                meal_date=meal.meal_date,
                meal_type=meal.meal_type,
                menu_items=meal.menu_items,
                starts_at=ensure_utc(meal.starts_at),
                ends_at=ensure_utc(meal.ends_at),
                cutoff_at=cutoff_at,
                is_locked=not (effective_now < cutoff_at),
                total_students=total_students,
                confirmed_eating=confirmed_eating,
                confirmed_skipped=confirmed_skipped,
                not_responded_count=not_responded_count,
                active_guest_passes=active_guests,
                used_guest_passes=used_guests,
                plates_to_prepare=confirmed_eating + active_guests + used_guests,
                estimated_plates_incl_default=max(0, total_students - confirmed_skipped) + active_guests + used_guests,
                cooking_formula_note=(
                    f"Confirmed {confirmed_eating} + Pending {not_responded_count} (default Eating) "
                    f"+ Guests {active_guests + used_guests} = "
                    f"{max(0, total_students - confirmed_skipped) + active_guests + used_guests} est. plates."
                ),
                checked_in_count=checkins_by_meal.get(meal.id, 0),
                pending_nudged_recently_count=pending_nudged_recently,
                unresponsive_ready_count=max(0, not_responded_count - pending_nudged_recently),
                dietary_counts=dietary_counts,
            )
        )
    return slots


def get_unresponsive_students(
    db: Session, meal_id: int, now_utc: datetime
) -> list[UnresponsiveStudentRow]:
    effective_now = ensure_utc(now_utc)
    meal = db.get(Meal, meal_id)
    if meal is None:
        raise NotFoundError("Meal not found.")

    responded_subq = select(MealPreference.user_id).where(MealPreference.meal_id == meal_id)
    students = (
        db.execute(
            select(User)
            .where(User.role == "student", User.id.not_in(responded_subq))
            .order_by(User.hostel_block.asc(), User.room_no.asc(), User.name.asc())
        )
        .scalars()
        .all()
    )
    latest_nudges = _latest_nudges_by_user(db, meal_id)
    cooldown_window = timedelta(minutes=NUDGE_COOLDOWN_MINUTES)

    result: list[UnresponsiveStudentRow] = []
    for stu in students:
        last = latest_nudges.get(stu.id)
        last_at = ensure_utc(last.created_at) if last is not None else None
        cooldown_left = 0
        if last_at is not None:
            elapsed = effective_now - last_at
            if elapsed < cooldown_window:
                cooldown_left = max(1, int((cooldown_window - elapsed).total_seconds()))
        result.append(
            UnresponsiveStudentRow(
                id=stu.id,
                student_id=stu.student_id,
                name=stu.name,
                hostel_block=stu.hostel_block,
                room_no=stu.room_no,
                phone=stu.phone,
                last_nudged_at=last_at,
                last_nudge_channel=last.channel if last is not None else None,
                cooldown_active=cooldown_left > 0,
                cooldown_seconds_left=cooldown_left,
            )
        )
    return result


def send_confirmation_nudges(
    db: Session,
    meal_id: int,
    user_ids: list[int],
    channel: str,
    manager_id: int,
    now_utc: datetime,
) -> NudgeBatchResult:
    if channel not in ("message", "call"):
        raise InvalidStateError("Channel must be 'message' or 'call'.")

    effective_now = ensure_utc(now_utc)
    meal = db.get(Meal, meal_id)
    if meal is None:
        raise NotFoundError("Meal not found.")

    ensure_before_cutoff(meal, effective_now)

    unique_ids = list(dict.fromkeys(user_ids))
    students = (
        db.execute(
            select(User).where(User.id.in_(unique_ids), User.role == "student")
        )
        .scalars()
        .all()
    )
    student_by_id = {u.id: u for u in students}

    responded_ids = set(
        db.execute(
            select(MealPreference.user_id).where(
                MealPreference.meal_id == meal_id,
                MealPreference.user_id.in_(unique_ids),
            )
        )
        .scalars()
        .all()
    )
    cooldown_cutoff = effective_now - timedelta(minutes=NUDGE_COOLDOWN_MINUTES)
    recent_nudged_ids = set(
        db.execute(
            select(MealConfirmationNudge.user_id).where(
                MealConfirmationNudge.meal_id == meal_id,
                MealConfirmationNudge.user_id.in_(unique_ids),
                MealConfirmationNudge.created_at > cooldown_cutoff,
            )
        )
        .scalars()
        .all()
    )

    skipped_responded = 0
    skipped_cooldown = 0
    dispatches: list[NudgeDispatchItem] = []
    meal_label = MEAL_SLOT_SPECS[meal.meal_type].display_name
    notif_title = (
        f"Confirm {meal_label}: Eating or Skipping?"
        if channel == "message"
        else f"Confirm {meal_label} (Call Follow-Up)"
    )

    try:
        for uid in unique_ids:
            stu = student_by_id.get(uid)
            if stu is None or uid in responded_ids:
                skipped_responded += 1
                continue
            if uid in recent_nudged_ids:
                skipped_cooldown += 1
                continue

            msg = _build_confirmation_message(stu.name, meal, effective_now)
            tel_link, sms_link, wa_link = _build_contact_links(stu.phone, msg)

            db.add(
                MealConfirmationNudge(
                    meal_id=meal_id,
                    user_id=stu.id,
                    channel=channel,
                    message_text=msg,
                    sent_by=manager_id,
                    created_at=effective_now,
                )
            )
            notify_user(
                db,
                user_id=stu.id,
                notif_type="meal_confirmation_nudge",
                title=notif_title,
                message=msg,
                related_id=meal_id,
                now_utc=effective_now,
            )
            dispatches.append(
                NudgeDispatchItem(
                    user_id=stu.id,
                    name=stu.name,
                    phone=stu.phone,
                    channel=channel,
                    message_text=msg,
                    tel_link=tel_link,
                    sms_link=sms_link,
                    whatsapp_link=wa_link,
                    created_at=effective_now,
                )
            )

        if not dispatches:
            if skipped_cooldown > 0:
                raise InvalidStateError(
                    "Selected student(s) were already nudged within the last 30 minutes."
                )
            raise InvalidStateError("No pending unresponsive students selected.")

        db.commit()
    except Exception:
        db.rollback()
        raise

    return NudgeBatchResult(
        meal_id=meal_id,
        channel=channel,
        sent_count=len(dispatches),
        skipped_cooldown_count=skipped_cooldown,
        skipped_responded_count=skipped_responded,
        dispatches=dispatches,
    )


def mark_student_meal_response(
    db: Session,
    meal_id: int,
    user_id: int,
    new_status: str,
    now_utc: datetime,
    skip_reason: str | None = None,
    skip_note: str | None = None,
) -> MarkResponseResult:
    student = db.get(User, user_id)
    if student is None or student.role != "student":
        raise NotFoundError("Student not found.")

    effective_now = ensure_utc(now_utc)
    pref_result = set_meal_preference(
        db=db,
        user_id=user_id,
        meal_id=meal_id,
        new_status=new_status,
        now_utc=effective_now,
        skip_reason=skip_reason,
        skip_note=skip_note,
    )
    meal = db.get(Meal, meal_id)
    if meal is None:
        raise NotFoundError("Meal not found.")
    slot = build_prep_slot_for_meal(db, meal, effective_now)
    return MarkResponseResult(user_id=user_id, preference=pref_result, prep_slot=slot)
