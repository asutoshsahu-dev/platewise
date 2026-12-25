"""Weighted Moving Average (WMA) kitchen demand forecaster with cold-start safety."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from ..models import Meal, MealCheckin, MealPreference, User, WasteLog

WMA_WEIGHTS: tuple[float, ...] = (0.40, 0.30, 0.20, 0.10)
DEFAULT_BASELINE_TURNOUT = 0.85

DAY_TAG_FACTORS: dict[str, float] = {
    "normal": 1.00,
    "exam_week": 0.95,
    "festive_special": 1.00,  # Neutral until verified campus turnout history accumulates.
    "campus_special": 1.00,
    "holiday": 0.60,
}


@dataclass(frozen=True)
class ForecastResult:
    meal_id: int
    meal_date: date
    meal_type: str
    day_tag: str
    predicted_turnout_pct: float
    estimated_plates: int
    full_capacity: int
    diff_vs_capacity: int
    history_count: int
    data_source: str
    historical_no_show_pct: float = 0.0
    recommended_buffer_pct: float = 0.0
    booked_baseline_plates: int = 0
    safe_prep_plates: int = 0
    plates_saved_by_buffer: int = 0
    buffer_suggestion: str = ""


def predict_turnout_rate(
    recent_rates: Sequence[float], day_tag: str = "normal"
) -> tuple[float, str]:
    """Compute predicted turnout ratio in [0.0, 1.0] from most-recent-first history.

    - 0 historical rows: safe cold-start baseline (0.85).
    - 1..3 rows: renormalized WMA over available weeks.
    - >=4 rows: exact 4-week WMA (0.40*W-1 + 0.30*W-2 + 0.20*W-3 + 0.10*W-4).
    """
    window = list(recent_rates[: len(WMA_WEIGHTS)])
    if not window:
        base_rate = DEFAULT_BASELINE_TURNOUT
        source = "default_baseline"
    elif len(window) < len(WMA_WEIGHTS):
        weights = WMA_WEIGHTS[: len(window)]
        weight_sum = sum(weights)
        base_rate = sum(w * r for w, r in zip(weights, window, strict=True)) / weight_sum
        source = "partial_wma"
    else:
        base_rate = sum(w * r for w, r in zip(WMA_WEIGHTS, window, strict=True))
        source = "wma_4week"

    factor = DAY_TAG_FACTORS.get(day_tag, 1.00)
    adjusted = max(0.0, min(1.0, base_rate * factor))
    return adjusted, source


def _load_past_meal_stats(
    db: Session,
    upcoming_meals: Sequence[Meal],
) -> tuple[
    dict[tuple[str, int], list[tuple[int, date]]],
    dict[int, int],
    dict[int, tuple[int, int]],
    set[int],
]:
    """Batch-load historical meal metrics in 4 flat queries (no N+1 loops)."""
    past_by_key: dict[tuple[str, int], list[tuple[int, date]]] = {}
    if not upcoming_meals:
        return past_by_key, {}, {}, set()

    meal_types = {meal.meal_type for meal in upcoming_meals}
    max_meal_date = max(meal.meal_date for meal in upcoming_meals)
    past_rows = db.execute(
        select(Meal.id, Meal.meal_type, Meal.meal_date)
        .where(Meal.meal_type.in_(meal_types), Meal.meal_date < max_meal_date)
        .order_by(Meal.meal_date.desc())
    ).all()

    past_meal_ids: list[int] = []
    for meal_id, meal_type, meal_date in past_rows:
        key = (meal_type, meal_date.weekday())
        past_by_key.setdefault(key, []).append((meal_id, meal_date))
        past_meal_ids.append(meal_id)

    if not past_meal_ids:
        return past_by_key, {}, {}, set()

    checkin_counts: dict[int, int] = {
        int(row[0]): int(row[1])
        for row in db.execute(
            select(MealCheckin.meal_id, func.count(MealCheckin.id))
            .where(
                MealCheckin.meal_id.in_(past_meal_ids),
                MealCheckin.checkin_type.in_(("student", "emergency_walkin", "transfer")),
            )
            .group_by(MealCheckin.meal_id)
        ).all()
    }
    pref_stats: dict[int, tuple[int, int]] = {
        int(row[0]): (int(row[1]), int(row[2] or 0))
        for row in db.execute(
            select(
                MealPreference.meal_id,
                func.count(MealPreference.id),
                func.sum(case((MealPreference.status == "skipped", 1), else_=0)),
            )
            .where(MealPreference.meal_id.in_(past_meal_ids))
            .group_by(MealPreference.meal_id)
        ).all()
    }
    waste_meal_ids: set[int] = set(
        db.execute(
            select(WasteLog.meal_id)
            .where(WasteLog.meal_id.in_(past_meal_ids))
            .distinct()
        )
        .scalars()
        .all()
    )
    return past_by_key, checkin_counts, pref_stats, waste_meal_ids


def _metrics_from_cache(
    target_meal: Meal,
    total_students: int,
    past_by_key: dict[tuple[str, int], list[tuple[int, date]]],
    checkin_counts: dict[int, int],
    pref_stats: dict[int, tuple[int, int]],
    waste_meal_ids: set[int],
) -> tuple[list[float], list[float], list[float]]:
    """Gather up to 4 most recent observed turnout, booked, and no-show ratios."""
    if total_students <= 0:
        return [], [], []

    rates: list[float] = []
    no_show_rates: list[float] = []
    booked_rates: list[float] = []
    candidates = past_by_key.get((target_meal.meal_type, target_meal.meal_date.weekday()), ())
    for past_id, past_date in candidates:
        if past_date >= target_meal.meal_date:
            continue

        actual_checkins = checkin_counts.get(past_id, 0)
        total_prefs, skipped_count = pref_stats.get(past_id, (0, 0))
        has_pref = total_prefs > 0
        has_waste_log = past_id in waste_meal_ids

        booked_count = max(0, total_students - skipped_count)
        if actual_checkins > 0 or has_waste_log:
            rates.append(min(1.0, actual_checkins / total_students))
            booked_rates.append(min(1.0, booked_count / total_students))
            if booked_count > 0:
                no_show_rates.append(max(0.0, (booked_count - actual_checkins) / booked_count))
        elif has_pref:
            rates.append(max(0.0, min(1.0, booked_count / total_students)))

        if len(rates) >= len(WMA_WEIGHTS):
            break

    return rates, no_show_rates, booked_rates


def forecast_upcoming_meals(
    db: Session, start_date: date, days: int = 7
) -> list[ForecastResult]:
    """Generate WMA demand forecasts and Smart No-Show Buffer suggestions."""
    end_date = start_date + timedelta(days=days)
    total_students = int(
        db.execute(select(func.count(User.id)).where(User.role == "student")).scalar_one()
    )
    upcoming_meals = (
        db.execute(
            select(Meal)
            .where(Meal.meal_date >= start_date, Meal.meal_date < end_date)
            .order_by(Meal.meal_date.asc(), Meal.starts_at.asc())
        )
        .scalars()
        .all()
    )
    past_by_key, checkin_counts, pref_stats, waste_meal_ids = (
        _load_past_meal_stats(db, upcoming_meals)
        if total_students > 0 and upcoming_meals
        else ({}, {}, {}, set())
    )

    results: list[ForecastResult] = []
    for meal in upcoming_meals:
        history, no_show_rates, booked_rates = _metrics_from_cache(
            meal, total_students, past_by_key, checkin_counts, pref_stats, waste_meal_ids
        )
        rate, source = predict_turnout_rate(history, meal.day_tag)
        estimated_plates = round(rate * total_students) if total_students > 0 else 0

        if no_show_rates:
            avg_no_show = sum(no_show_rates) / len(no_show_rates)
            no_show_pct = round(avg_no_show * 100.0, 1)
            recommended_buffer_pct = (
                min(20.0, round(no_show_pct * 0.85, 1)) if no_show_pct >= 2.0 else 0.0
            )
            avg_booked_ratio = sum(booked_rates) / len(booked_rates) if booked_rates else 1.0
            booked_baseline = round(avg_booked_ratio * total_students)
            safe_prep = max(0, round(booked_baseline * (1.0 - recommended_buffer_pct / 100.0)))
            saved = max(0, booked_baseline - safe_prep)
            weekday_name = meal.meal_date.strftime("%a")
            if recommended_buffer_pct > 0:
                plate_word = "plate" if saved == 1 else "plates"
                suggestion = (
                    f"{weekday_name} avg {no_show_pct}% booked no-shows — "
                    f"cook {recommended_buffer_pct}% less (~{saved} {plate_word} saved)."
                )
            else:
                suggestion = f"{weekday_name} turnout is reliable ({no_show_pct}% no-shows) — no buffer trim needed."
        else:
            no_show_pct = 0.0
            recommended_buffer_pct = 0.0
            booked_baseline = total_students
            safe_prep = estimated_plates
            saved = 0
            suggestion = "Not enough check-in history yet for a no-show buffer."

        results.append(
            ForecastResult(
                meal_id=meal.id,
                meal_date=meal.meal_date,
                meal_type=meal.meal_type,
                day_tag=meal.day_tag,
                predicted_turnout_pct=round(rate * 100.0, 2),
                estimated_plates=estimated_plates,
                full_capacity=total_students,
                diff_vs_capacity=estimated_plates - total_students,
                history_count=len(history),
                data_source=source,
                historical_no_show_pct=no_show_pct,
                recommended_buffer_pct=recommended_buffer_pct,
                booked_baseline_plates=booked_baseline,
                safe_prep_plates=safe_prep,
                plates_saved_by_buffer=saved,
                buffer_suggestion=suggestion,
            )
        )

    return results
