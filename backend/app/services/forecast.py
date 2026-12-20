"""Weighted Moving Average (WMA) kitchen demand forecaster with cold-start safety."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Meal, MealCheckin, MealPreference, User, WasteLog

WMA_WEIGHTS: tuple[float, ...] = (0.40, 0.30, 0.20, 0.10)
DEFAULT_BASELINE_TURNOUT = 0.85

DAY_TAG_FACTORS: dict[str, float] = {
    "normal": 1.00,
    "exam_week": 0.95,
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


def _historical_turnout_rates(
    db: Session, target_meal: Meal, total_students: int
) -> list[float]:
    """Gather up to 4 most recent observed turnout ratios for matching (weekday, meal_type)."""
    if total_students <= 0:
        return []

    target_weekday = target_meal.meal_date.weekday()
    past_meals = (
        db.execute(
            select(Meal)
            .where(
                Meal.meal_type == target_meal.meal_type,
                Meal.meal_date < target_meal.meal_date,
            )
            .order_by(Meal.meal_date.desc())
        )
        .scalars()
        .all()
    )

    rates: list[float] = []
    for meal in past_meals:
        if meal.meal_date.weekday() != target_weekday:
            continue

        student_checkins = int(
            db.execute(
                select(func.count(MealCheckin.id)).where(
                    MealCheckin.meal_id == meal.id,
                    MealCheckin.checkin_type.in_(("student", "emergency_walkin")),
                )
            ).scalar_one()
        )
        skipped_count = int(
            db.execute(
                select(func.count(MealPreference.id)).where(
                    MealPreference.meal_id == meal.id,
                    MealPreference.status == "skipped",
                )
            ).scalar_one()
        )
        has_pref = int(
            db.execute(
                select(func.count(MealPreference.id)).where(
                    MealPreference.meal_id == meal.id
                )
            ).scalar_one()
        ) > 0
        has_waste_log = (
            db.execute(select(WasteLog.id).where(WasteLog.meal_id == meal.id)).scalar_one_or_none()
            is not None
        )

        if student_checkins > 0 or has_waste_log:
            rates.append(min(1.0, student_checkins / total_students))
        elif has_pref:
            rates.append(max(0.0, min(1.0, (total_students - skipped_count) / total_students)))

        if len(rates) >= len(WMA_WEIGHTS):
            break

    return rates


def forecast_upcoming_meals(
    db: Session, start_date: date, days: int = 7
) -> list[ForecastResult]:
    """Generate WMA demand forecasts for meals in [start_date, start_date + days)."""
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

    results: list[ForecastResult] = []
    for meal in upcoming_meals:
        history = _historical_turnout_rates(db, meal, total_students)
        rate, source = predict_turnout_rate(history, meal.day_tag)
        estimated_plates = round(rate * total_students) if total_students > 0 else 0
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
            )
        )

    return results
