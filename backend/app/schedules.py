"""Standard Indian hostel/PG meal serving windows, opt-out cutoffs, and poll windows (IST)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone

# India Standard Time has a fixed UTC+05:30 offset (no DST), so using a fixed
# timezone avoids external tzdata package requirements on Windows.
IST = timezone(timedelta(hours=5, minutes=30), name="IST")

MEAL_SLOT_ORDER: tuple[str, ...] = ("breakfast", "lunch", "snacks", "dinner")
# All 4 Dish Choice Polls for tomorrow open together 1 day before (6:00 PM – 10:00 PM IST).
POLL_DAY_ORDER: tuple[str, ...] = ("breakfast", "lunch", "snacks", "dinner")


@dataclass(frozen=True)
class MealSlotSpec:
    meal_type: str
    display_name: str
    weekday_start_hm: tuple[int, int]
    weekday_end_hm: tuple[int, int]
    weekend_start_hm: tuple[int, int]
    weekend_end_hm: tuple[int, int]
    cutoff_day_offset: int
    cutoff_hm: tuple[int, int]
    poll_open_day_offset: int
    poll_open_hm: tuple[int, int]
    poll_close_day_offset: int
    poll_close_hm: tuple[int, int]
    credit_value_paise: int
    guest_price_paise: int
    serving_summary: str
    cutoff_summary: str
    poll_window_summary: str
    duration_hours: float


MEAL_SLOT_SPECS: dict[str, MealSlotSpec] = {
    "breakfast": MealSlotSpec(
        meal_type="breakfast",
        display_name="Breakfast",
        weekday_start_hm=(7, 30),
        weekday_end_hm=(9, 30),
        weekend_start_hm=(8, 0),
        weekend_end_hm=(10, 0),
        cutoff_day_offset=-1,
        cutoff_hm=(22, 0),
        poll_open_day_offset=-1,
        poll_open_hm=(18, 0),
        poll_close_day_offset=-1,
        poll_close_hm=(22, 0),
        credit_value_paise=3000,
        guest_price_paise=4500,
        serving_summary="7:30 AM – 9:30 AM (Weekends: 8:00 AM – 10:00 AM)",
        cutoff_summary="10:00 PM (previous night)",
        poll_window_summary="6:00 PM – 10:00 PM (1 day before)",
        duration_hours=4.0,
    ),
    "lunch": MealSlotSpec(
        meal_type="lunch",
        display_name="Lunch",
        weekday_start_hm=(12, 30),
        weekday_end_hm=(14, 30),
        weekend_start_hm=(12, 30),
        weekend_end_hm=(14, 30),
        cutoff_day_offset=0,
        cutoff_hm=(9, 0),
        poll_open_day_offset=-1,
        poll_open_hm=(18, 0),
        poll_close_day_offset=-1,
        poll_close_hm=(22, 0),
        credit_value_paise=4500,
        guest_price_paise=6000,
        serving_summary="12:30 PM – 2:30 PM",
        cutoff_summary="9:00 AM (same day)",
        poll_window_summary="6:00 PM – 10:00 PM (1 day before)",
        duration_hours=4.0,
    ),
    "snacks": MealSlotSpec(
        meal_type="snacks",
        display_name="Evening Snacks",
        weekday_start_hm=(17, 0),
        weekday_end_hm=(18, 0),
        weekend_start_hm=(17, 0),
        weekend_end_hm=(18, 0),
        cutoff_day_offset=0,
        cutoff_hm=(14, 30),
        poll_open_day_offset=-1,
        poll_open_hm=(18, 0),
        poll_close_day_offset=-1,
        poll_close_hm=(22, 0),
        credit_value_paise=2000,
        guest_price_paise=3000,
        serving_summary="5:00 PM – 6:00 PM",
        cutoff_summary="2:30 PM (same day)",
        poll_window_summary="6:00 PM – 10:00 PM (1 day before)",
        duration_hours=4.0,
    ),
    "dinner": MealSlotSpec(
        meal_type="dinner",
        display_name="Dinner",
        weekday_start_hm=(20, 0),
        weekday_end_hm=(22, 0),
        weekend_start_hm=(20, 0),
        weekend_end_hm=(22, 0),
        cutoff_day_offset=0,
        cutoff_hm=(16, 30),
        poll_open_day_offset=-1,
        poll_open_hm=(18, 0),
        poll_close_day_offset=-1,
        poll_close_hm=(22, 0),
        credit_value_paise=4500,
        guest_price_paise=6000,
        serving_summary="8:00 PM – 10:00 PM",
        cutoff_summary="4:30 PM (same day)",
        poll_window_summary="6:00 PM – 10:00 PM (1 day before)",
        duration_hours=4.0,
    ),
}


@dataclass(frozen=True)
class MealWindowUTC:
    starts_at: datetime
    ends_at: datetime
    cutoff_at: datetime
    credit_value_paise: int
    guest_price_paise: int


@dataclass(frozen=True)
class PollWindowUTC:
    poll_date: date
    opens_at: datetime
    closes_at: datetime
    duration_hours: float


def _ist_to_utc(day: date, hm: tuple[int, int]) -> datetime:
    return datetime.combine(day, time(hm[0], hm[1]), tzinfo=IST).astimezone(timezone.utc)


def ist_today(now_utc: datetime) -> date:
    """Return the current calendar date in IST (Asia/Kolkata)."""
    aware = now_utc.replace(tzinfo=timezone.utc) if now_utc.tzinfo is None else now_utc
    return aware.astimezone(IST).date()


def ist_day_bounds_utc(day: date) -> tuple[datetime, datetime]:
    """Return [start_of_day, start_of_next_day) in UTC for a given IST date."""
    start = _ist_to_utc(day, (0, 0))
    end = _ist_to_utc(day + timedelta(days=1), (0, 0))
    return start, end


def is_weekend(day: date) -> bool:
    """Return True on Saturday (5) and Sunday (6)."""
    return day.weekday() >= 5


def format_ist_datetime(dt_utc: datetime) -> str:
    """Format a UTC datetime for user-facing IST messages."""
    aware = dt_utc.replace(tzinfo=timezone.utc) if dt_utc.tzinfo is None else dt_utc
    ist_dt = aware.astimezone(IST)
    return ist_dt.strftime("%a, %d %b · %I:%M %p IST").replace(" 0", " ")


def format_ist_time(dt_utc: datetime) -> str:
    """Format just the IST clock time (e.g., 9:00 AM IST)."""
    aware = dt_utc.replace(tzinfo=timezone.utc) if dt_utc.tzinfo is None else dt_utc
    ist_dt = aware.astimezone(IST)
    return ist_dt.strftime("%I:%M %p IST").lstrip("0")


def get_meal_window_utc(meal_date: date, meal_type: str) -> MealWindowUTC:
    """Compute canonical UTC serving start/end and opt-out cutoff for a meal."""
    spec = MEAL_SLOT_SPECS[meal_type]
    if is_weekend(meal_date):
        start_hm, end_hm = spec.weekend_start_hm, spec.weekend_end_hm
    else:
        start_hm, end_hm = spec.weekday_start_hm, spec.weekday_end_hm

    return MealWindowUTC(
        starts_at=_ist_to_utc(meal_date, start_hm),
        ends_at=_ist_to_utc(meal_date, end_hm),
        cutoff_at=_ist_to_utc(meal_date + timedelta(days=spec.cutoff_day_offset), spec.cutoff_hm),
        credit_value_paise=spec.credit_value_paise,
        guest_price_paise=spec.guest_price_paise,
    )


def get_poll_window_utc(meal_date: date, meal_type: str) -> PollWindowUTC:
    """Compute canonical UTC poll open/close timestamps for a given meal."""
    spec = MEAL_SLOT_SPECS[meal_type]
    poll_date = meal_date + timedelta(days=spec.poll_open_day_offset)
    close_date = meal_date + timedelta(days=spec.poll_close_day_offset)
    return PollWindowUTC(
        poll_date=poll_date,
        opens_at=_ist_to_utc(poll_date, spec.poll_open_hm),
        closes_at=_ist_to_utc(close_date, spec.poll_close_hm),
        duration_hours=spec.duration_hours,
    )


def meal_date_for_poll_day(poll_day: date, meal_type: str) -> date:
    """Return the meal_date served by a poll whose voting window runs on poll_day."""
    spec = MEAL_SLOT_SPECS[meal_type]
    return poll_day - timedelta(days=spec.poll_open_day_offset)


def get_standard_schedule_reference() -> list[dict[str, object]]:
    """Serialize all 4 standard IST meal and poll windows in display order."""
    return [
        {
            "meal_type": spec.meal_type,
            "display_name": spec.display_name,
            "serving_summary": spec.serving_summary,
            "cutoff_summary": spec.cutoff_summary,
            "poll_window_summary": spec.poll_window_summary,
            "poll_duration_hours": spec.duration_hours,
            "weekday_start_time": f"{spec.weekday_start_hm[0]:02d}:{spec.weekday_start_hm[1]:02d}",
            "weekday_end_time": f"{spec.weekday_end_hm[0]:02d}:{spec.weekday_end_hm[1]:02d}",
            "weekend_start_time": f"{spec.weekend_start_hm[0]:02d}:{spec.weekend_start_hm[1]:02d}",
            "weekend_end_time": f"{spec.weekend_end_hm[0]:02d}:{spec.weekend_end_hm[1]:02d}",
            "cutoff_day_offset": spec.cutoff_day_offset,
            "cutoff_time": f"{spec.cutoff_hm[0]:02d}:{spec.cutoff_hm[1]:02d}",
            "poll_open_day_offset": spec.poll_open_day_offset,
            "poll_open_time": f"{spec.poll_open_hm[0]:02d}:{spec.poll_open_hm[1]:02d}",
            "poll_close_day_offset": spec.poll_close_day_offset,
            "poll_close_time": f"{spec.poll_close_hm[0]:02d}:{spec.poll_close_hm[1]:02d}",
            "credit_value_paise": spec.credit_value_paise,
            "guest_price_paise": spec.guest_price_paise,
        }
        for spec in (MEAL_SLOT_SPECS[key] for key in MEAL_SLOT_ORDER)
    ]
