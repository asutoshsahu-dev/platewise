"""Institutional services: meal ratings, inventory, procurement, hygiene, allergens & dean view."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import (
    AdminAuditLog,
    Complaint,
    HygieneLog,
    Ingredient,
    InventoryTransaction,
    Meal,
    MealCheckin,
    MealPollVote,
    MealPreference,
    MealRating,
    MealTransfer,
    SpecialMealRequest,
    SurplusAlert,
    User,
    WasteLog,
)
from ..schedules import IST, MEAL_SLOT_ORDER, ist_today
from .audit import record_audit_log
from .forecast import forecast_upcoming_meals
from .ledger import ForbiddenError, InvalidStateError, NotFoundError, format_actor_label

ExecutiveRange = Literal["daily", "weekly", "monthly", "custom"]

# Common allergens mapped conservatively by ingredient keywords on menu text.
_ALLERGEN_RULES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("Peanut", ("peanut", "groundnut", "chutney")),
    ("Dairy", ("paneer", "curd", "dahi", "raita", "milk", "butter", "cheese", "kheer", "chenna", "buttermilk", "coffee")),
    ("Gluten", ("phulka", "paratha", "roti", "wheat", "oats", "bread", "sandwich", "puff", "bhatura", "bhature", "cutlet", "kathi roll", "upma", "chilla")),
    ("Egg", ("egg", "omelette", "anda")),
    ("Soy", ("soya", "soy")),
)

CROSS_CONTAMINATION_NOTE = (
    "Allergen tags are keyword-derived from dish names as a kitchen guidance aid. "
    "Shared prep surfaces and utensils are used; students with severe allergies should "
    "notify the Mess Manager before every meal."
)

# Neutral starter ingredient catalog (zero fake consumption/purchase records;
# stock starts at 0 so the manager enters actual verified counts).
STARTER_INGREDIENTS: tuple[dict[str, object], ...] = (
    {"name": "Rice (Parboiled / Steamed)", "category": "grain", "unit": "kg", "reorder_level": 25, "per_plate_qty": 0.1200, "unit_cost_paise": 4800},
    {"name": "Toor / Moong Dal", "category": "dal_legume", "unit": "kg", "reorder_level": 10, "per_plate_qty": 0.0450, "unit_cost_paise": 13500},
    {"name": "Whole-Wheat Atta", "category": "grain", "unit": "kg", "reorder_level": 15, "per_plate_qty": 0.0900, "unit_cost_paise": 4200},
    {"name": "Seasonal Vegetables", "category": "vegetable", "unit": "kg", "reorder_level": 20, "per_plate_qty": 0.1400, "unit_cost_paise": 5500},
    {"name": "Cooking Oil (Mustard / Refined)", "category": "oil_spice", "unit": "L", "reorder_level": 8, "per_plate_qty": 0.0150, "unit_cost_paise": 15000},
    {"name": "Milk & Curd", "category": "dairy", "unit": "L", "reorder_level": 10, "per_plate_qty": 0.0800, "unit_cost_paise": 6200},
    {"name": "Paneer", "category": "protein", "unit": "kg", "reorder_level": 5, "per_plate_qty": 0.0600, "unit_cost_paise": 38000},
    {"name": "Eggs", "category": "protein", "unit": "dozen", "reorder_level": 5, "per_plate_qty": 0.0833, "unit_cost_paise": 8400},
    {"name": "Chicken / Fish (Non-Veg Counter)", "category": "protein", "unit": "kg", "reorder_level": 6, "per_plate_qty": 0.0750, "unit_cost_paise": 26000},
    {"name": "Peanuts, Chana & Sprouts", "category": "dal_legume", "unit": "kg", "reorder_level": 5, "per_plate_qty": 0.0250, "unit_cost_paise": 14000},
)


def derive_allergens(menu_text: str | None) -> list[str]:
    """Return sorted common allergens detected conservatively in a menu description."""
    lower = str(menu_text or "").lower()
    if not lower:
        return []
    found: list[str] = []
    for label, keywords in _ALLERGEN_RULES:
        if any(kw in lower for kw in keywords):
            found.append(label)
    return found


def _round_opt(val: float | int | None, digits: int = 2) -> float | None:
    if val is None:
        return None
    return round(float(val), digits)


# --- Student Meal Rating & Feedback ---


def submit_meal_rating(
    db: Session,
    *,
    user_id: int,
    meal_id: int,
    rating: int,
    taste: int | None = None,
    quality: int | None = None,
    quantity: int | None = None,
    temperature: int | None = None,
    hygiene: int | None = None,
    menu_preference: int | None = None,
    comment: str | None = None,
    now_utc: datetime | None = None,
) -> MealRating:
    meal = db.get(Meal, meal_id)
    if meal is None:
        raise NotFoundError("Meal not found.")

    checkin = db.execute(
        select(MealCheckin.id).where(
            MealCheckin.meal_id == meal_id,
            MealCheckin.user_id == user_id,
        )
    ).scalar_one_or_none()
    if checkin is None:
        raise ForbiddenError(
            "You can rate a meal only after your check-in QR is verified at the counter."
        )

    existing = db.execute(
        select(MealRating.id).where(
            MealRating.user_id == user_id,
            MealRating.meal_id == meal_id,
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise InvalidStateError("You have already rated this meal.")

    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    entry = MealRating(
        user_id=user_id,
        meal_id=meal_id,
        rating=int(rating),
        taste=taste,
        quality=quality,
        quantity=quantity,
        temperature=temperature,
        hygiene=hygiene,
        menu_preference=menu_preference,
        comment=comment.strip()[:600] if comment and comment.strip() else None,
        created_at=effective_now,
    )
    db.add(entry)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise InvalidStateError("You have already rated this meal.") from None
    db.refresh(entry)
    return entry


def get_ratings_summary(
    db: Session,
    *,
    days: int = 30,
    from_date: date | None = None,
    to_date: date | None = None,
    now_utc: datetime | None = None,
) -> dict[str, object]:
    """Return strictly anonymous aggregated meal rating insights (zero student identities)."""
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    today = ist_today(effective_now)
    start_d = from_date if from_date is not None else today - timedelta(days=days)
    end_d = to_date if to_date is not None else today

    rows = db.execute(
        select(MealRating, Meal)
        .join(Meal, Meal.id == MealRating.meal_id)
        .where(Meal.meal_date >= start_d, Meal.meal_date <= end_d)
        .order_by(Meal.meal_date.asc(), MealRating.id.asc())
    ).all()

    total_count = len(rows)
    if total_count == 0:
        return {
            "total_ratings": 0,
            "avg_overall": None,
            "categories": {
                "taste": None,
                "quality": None,
                "quantity": None,
                "temperature": None,
                "hygiene": None,
                "menu_preference": None,
            },
            "by_meal_type": [],
            "weekly_trend": [],
            "low_rated_dishes": [],
            "top_rated_dishes": [],
            "recent_comments": [],
        }

    def _avg(values: list[int | None]) -> float | None:
        clean = [v for v in values if v is not None]
        return round(sum(clean) / len(clean), 2) if clean else None

    overall_avg = _round_opt(sum(r.rating for r, _ in rows) / total_count)
    categories = {
        "taste": _avg([r.taste for r, _ in rows]),
        "quality": _avg([r.quality for r, _ in rows]),
        "quantity": _avg([r.quantity for r, _ in rows]),
        "temperature": _avg([r.temperature for r, _ in rows]),
        "hygiene": _avg([r.hygiene for r, _ in rows]),
        "menu_preference": _avg([r.menu_preference for r, _ in rows]),
    }

    by_slot: dict[str, list[int]] = {}
    by_day: dict[str, list[int]] = {}
    by_dish: dict[tuple[str, str], list[int]] = {}
    comments: list[dict[str, object]] = []
    for r, m in rows:
        by_slot.setdefault(m.meal_type, []).append(r.rating)
        day_key = m.meal_date.isoformat()
        by_day.setdefault(day_key, []).append(r.rating)
        by_dish.setdefault((m.meal_type, m.menu_items), []).append(r.rating)
        if r.comment:
            comments.append(
                {
                    "meal_date": day_key,
                    "meal_type": m.meal_type,
                    "rating": r.rating,
                    "comment": r.comment,
                }
            )

    by_meal_type = [
        {
            "meal_type": mt,
            "count": len(vals),
            "avg_rating": round(sum(vals) / len(vals), 2),
        }
        for mt in MEAL_SLOT_ORDER
        if (vals := by_slot.get(mt))
    ]
    weekly_trend = [
        {"meal_date": dk, "count": len(vals), "avg_rating": round(sum(vals) / len(vals), 2)}
        for dk, vals in sorted(by_day.items())[-14:]
    ]
    dish_stats = [
        {
            "meal_type": mt,
            "menu_items": items,
            "count": len(vals),
            "avg_rating": round(sum(vals) / len(vals), 2),
        }
        for (mt, items), vals in by_dish.items()
    ]
    low_rated = sorted([d for d in dish_stats if d["avg_rating"] < 3.5], key=lambda x: x["avg_rating"])[:5]
    top_rated = sorted(dish_stats, key=lambda x: (-x["avg_rating"], -x["count"]))[:5]

    return {
        "total_ratings": total_count,
        "avg_overall": overall_avg,
        "categories": categories,
        "by_meal_type": by_meal_type,
        "weekly_trend": weekly_trend,
        "low_rated_dishes": low_rated,
        "top_rated_dishes": top_rated,
        "recent_comments": list(reversed(comments))[:8],
    }


# --- Ingredient Inventory & Smart Procurement Suggestions ---


def seed_starter_ingredients(db: Session, *, actor: User, now_utc: datetime | None = None) -> dict[str, int]:
    """Idempotently add the Odisha starter pantry catalog (0 stock: manager fills verified qty)."""
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    existing_names = {n.lower() for n in db.execute(select(Ingredient.name)).scalars().all()}
    added = 0
    for spec in STARTER_INGREDIENTS:
        if str(spec["name"]).lower() in existing_names:
            continue
        db.add(
            Ingredient(
                name=str(spec["name"]),
                category=str(spec["category"]),
                unit=str(spec["unit"]),
                current_stock=Decimal("0.00"),
                reorder_level=Decimal(str(spec["reorder_level"])),
                per_plate_qty=Decimal(str(spec["per_plate_qty"])),
                unit_cost_paise=int(spec["unit_cost_paise"]),
                updated_at=effective_now,
            )
        )
        added += 1
    if added > 0:
        record_audit_log(
            db,
            actor=actor,
            action="inventory_seed_catalog",
            target_type="ingredient",
            summary=f"Loaded {added} Odisha starter pantry ingredient definitions (stock initialized to 0).",
            now_utc=effective_now,
        )
        db.commit()
    return {"added": added, "total": len(existing_names) + added}


def record_inventory_transaction(
    db: Session,
    *,
    ingredient_id: int,
    tx_type: str,
    qty: Decimal,
    unit_cost_paise: int | None,
    note: str | None,
    actor: User,
    now_utc: datetime | None = None,
) -> tuple[Ingredient, InventoryTransaction]:
    if tx_type not in ("purchase", "consumption", "wastage", "adjustment"):
        raise InvalidStateError(f"Unsupported inventory tx_type: {tx_type}")
    if qty == 0:
        raise InvalidStateError("Quantity cannot be zero.")

    ing = db.get(Ingredient, ingredient_id)
    if ing is None:
        raise NotFoundError("Ingredient not found.")

    # Purchases add stock; consumption/wastage deduct stock; adjustment can be +/-.
    if tx_type == "purchase":
        delta = abs(qty)
    elif tx_type in ("consumption", "wastage"):
        delta = -abs(qty)
    else:
        delta = qty

    new_stock = Decimal(ing.current_stock) + delta
    if new_stock < Decimal("0.00"):
        raise InvalidStateError(
            f"Insufficient stock for {ing.name}. Available: {float(ing.current_stock):.2f} {ing.unit}."
        )

    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    ing.current_stock = new_stock.quantize(Decimal("0.01"))
    if unit_cost_paise is not None and unit_cost_paise >= 0:
        ing.unit_cost_paise = int(unit_cost_paise)
    ing.updated_at = effective_now

    tx = InventoryTransaction(
        ingredient_id=ing.id,
        delta_qty=delta.quantize(Decimal("0.01")),
        stock_after=ing.current_stock,
        tx_type=tx_type,
        unit_cost_paise=unit_cost_paise,
        note=note.strip()[:500] if note and note.strip() else None,
        actor_label=format_actor_label(actor),
        created_at=effective_now,
    )
    db.add(tx)
    record_audit_log(
        db,
        actor=actor,
        action=f"inventory_{tx_type}",
        target_type="ingredient",
        target_id=ing.id,
        summary=f"{tx_type.title()} {float(delta):+.2f} {ing.unit} on {ing.name} (new stock: {float(ing.current_stock):.2f} {ing.unit}).",
        now_utc=effective_now,
    )
    db.commit()
    db.refresh(ing)
    db.refresh(tx)
    return ing, tx


def get_procurement_suggestions(
    db: Session, *, days: int = 3, now_utc: datetime | None = None
) -> dict[str, object]:
    """Estimate upcoming ingredient requirements from WMA demand + approved special requests."""
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    today = ist_today(effective_now)
    forecasts = forecast_upcoming_meals(db, start_date=today, days=days)
    total_estimated_plates = sum(f.estimated_plates for f in forecasts)

    approved_specials = int(
        db.execute(
            select(func.count(SpecialMealRequest.id)).where(
                SpecialMealRequest.meal_date >= today,
                SpecialMealRequest.meal_date < today + timedelta(days=days),
                SpecialMealRequest.status.in_(("paid", "preparing")),
            )
        ).scalar_one()
    )

    ingredients = db.execute(select(Ingredient).order_by(Ingredient.category.asc(), Ingredient.name.asc())).scalars().all()
    items: list[dict[str, object]] = []
    total_est_cost_paise = 0
    for ing in ingredients:
        per_plate = float(ing.per_plate_qty or 0)
        required = round(per_plate * total_estimated_plates, 2)
        available = round(float(ing.current_stock), 2)
        shortage = round(max(0.0, required - available), 2)
        below_reorder = available <= float(ing.reorder_level)
        est_cost = (
            int(round(shortage * int(ing.unit_cost_paise)))
            if shortage > 0 and ing.unit_cost_paise
            else 0
        )
        total_est_cost_paise += est_cost
        items.append(
            {
                "ingredient_id": ing.id,
                "name": ing.name,
                "category": ing.category,
                "unit": ing.unit,
                "per_plate_qty": per_plate,
                "current_stock": available,
                "reorder_level": float(ing.reorder_level),
                "estimated_required": required,
                "estimated_shortage": shortage,
                "suggested_purchase_qty": shortage if shortage > 0 else (round(max(0.0, float(ing.reorder_level) * 2 - available), 2) if below_reorder else 0.0),
                "estimated_cost_paise": est_cost,
                "supplier_name": ing.supplier_name,
                "below_reorder": below_reorder,
            }
        )

    return {
        "window_days": days,
        "forecasted_meals": len(forecasts),
        "estimated_total_plates": total_estimated_plates,
        "approved_special_requests": approved_specials,
        "estimated_total_cost_paise": total_est_cost_paise,
        "is_estimate": True,
        "methodology": (
            f"Estimated requirement = {total_estimated_plates} forecasted plates (next {days}d WMA) "
            "× editable per-plate consumption rate minus current stock. Always verify physically before ordering."
        ),
        "items": items,
    }


# --- Dean / Principal Non-PII Executive Overview ---


def get_executive_overview(
    db: Session,
    *,
    range_key: ExecutiveRange = "monthly",
    from_date: date | None = None,
    to_date: date | None = None,
    now_utc: datetime | None = None,
    redact_comments: bool = False,
) -> dict[str, object]:
    """Read-only institutional summary strictly excluding student PII and medical notes."""
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    today = ist_today(effective_now)
    if range_key == "custom":
        if from_date is None or to_date is None:
            raise InvalidStateError("Both from_date and to_date are required for a custom range.")
        if from_date > to_date:
            raise InvalidStateError("from_date must be on or before to_date.")
        if (to_date - from_date).days > 366:
            raise InvalidStateError("Custom date range cannot exceed 366 days.")
        start_d = from_date
        end_d = to_date
        days = (end_d - start_d).days + 1
    else:
        days = 1 if range_key == "daily" else 7 if range_key == "weekly" else 30
        start_d = today - timedelta(days=days - 1)
        end_d = today
    start_utc = datetime.combine(start_d, datetime.min.time(), tzinfo=IST).astimezone(timezone.utc)
    end_utc = datetime.combine(end_d + timedelta(days=1), datetime.min.time(), tzinfo=IST).astimezone(
        timezone.utc
    )

    # Counts by role
    role_rows = db.execute(select(User.role, func.count(User.id)).group_by(User.role)).all()
    role_counts = {str(r): int(c) for r, c in role_rows}
    hostel_students = role_counts.get("student", 0)
    day_scholars = role_counts.get("day_scholar", 0)

    # Meals inside period
    meal_rows = (
        db.execute(
            select(Meal)
            .where(Meal.meal_date >= start_d, Meal.meal_date <= end_d)
            .order_by(Meal.meal_date.asc())
        )
        .scalars()
        .all()
    )
    meal_ids = [m.id for m in meal_rows]
    served_cnt = 0
    skipped_cnt = 0
    completed_meal_cnt = sum(1 for m in meal_rows if ensure_utc(m.ends_at) < effective_now)
    if meal_ids:
        served_cnt = int(
            db.execute(
                select(func.count(MealCheckin.id)).where(MealCheckin.meal_id.in_(meal_ids))
            ).scalar_one()
        )
        skipped_cnt = int(
            db.execute(
                select(func.count(MealPreference.id)).where(
                    MealPreference.meal_id.in_(meal_ids), MealPreference.status == "skipped"
                )
            ).scalar_one()
        )

    possible_plates = max(0, hostel_students * len(meal_rows))
    participation_pct = (
        round(((possible_plates - skipped_cnt) / possible_plates) * 100.0, 1)
        if possible_plates > 0
        else 0.0
    )

    est_waste_avoided_kg = round(skipped_cnt * 0.35, 1)
    # Estimate monthly & annual projections from observed skip rate normalized to 30/365 days.
    daily_skip_rate = skipped_cnt / days
    est_monthly_savings_paise = int(round(daily_skip_rate * 30 * 3500))
    est_annual_savings_paise = int(round(daily_skip_rate * 365 * 3500))

    # Waste logs in period
    waste_rows = db.execute(
        select(Meal.meal_date, WasteLog.cooked_kg, WasteLog.leftover_kg)
        .join(Meal, Meal.id == WasteLog.meal_id)
        .where(Meal.meal_date >= start_d, Meal.meal_date <= end_d)
        .order_by(Meal.meal_date.asc())
    ).all()
    total_cooked = round(sum(float(w[1]) for w in waste_rows), 2)
    total_leftover = round(sum(float(w[2]) for w in waste_rows), 2)
    waste_pct = round((total_leftover / total_cooked) * 100.0, 1) if total_cooked > 0 else None

    waste_by_day: dict[str, dict[str, float]] = {}
    for md, cooked, leftover in waste_rows:
        dk = md.isoformat()
        bucket = waste_by_day.setdefault(dk, {"cooked_kg": 0.0, "leftover_kg": 0.0})
        bucket["cooked_kg"] = round(bucket["cooked_kg"] + float(cooked), 2)
        bucket["leftover_kg"] = round(bucket["leftover_kg"] + float(leftover), 2)

    waste_series = [
        {
            "date": dk,
            "cooked_kg": vals["cooked_kg"],
            "leftover_kg": vals["leftover_kg"],
            "waste_pct": round((vals["leftover_kg"] / vals["cooked_kg"]) * 100.0, 1)
            if vals["cooked_kg"] > 0
            else 0.0,
        }
        for dk, vals in sorted(waste_by_day.items())
    ]

    # Real meal ratings (zero fake numbers!)
    ratings_agg = get_ratings_summary(
        db, days=days, from_date=start_d, to_date=end_d, now_utc=effective_now
    )
    if redact_comments:
        ratings_agg = {**ratings_agg, "recent_comments": []}

    # Grievances (counts only: zero titles/names/medical notes!)
    active_grievances = int(
        db.execute(select(func.count(Complaint.id)).where(Complaint.status != "resolved")).scalar_one()
    )
    overdue_grievances = int(
        db.execute(
            select(func.count(Complaint.id)).where(
                Complaint.status.in_(("escalated_overdue", "escalated_warden", "escalated_fscw"))
            )
        ).scalar_one()
    )
    resolved_grievances = int(
        db.execute(select(func.count(Complaint.id)).where(Complaint.status == "resolved")).scalar_one()
    )
    res_rating_row = db.execute(
        select(func.count(Complaint.resolution_rating), func.avg(Complaint.resolution_rating)).where(
            Complaint.resolution_rating.is_not(None)
        )
    ).first()
    resolution_rating_count = int(res_rating_row[0] or 0) if res_rating_row else 0
    avg_resolution_rating = _round_opt(res_rating_row[1]) if (res_rating_row and res_rating_row[1] is not None) else None

    # Donations
    donation_rows = db.execute(
        select(SurplusAlert.status, func.count(SurplusAlert.id), func.coalesce(func.sum(SurplusAlert.available_plates), 0))
        .where(SurplusAlert.created_at >= start_utc, SurplusAlert.created_at < end_utc)
        .group_by(SurplusAlert.status)
    ).all()
    donation_alerts_total = sum(int(c) for _, c, _ in donation_rows)
    donation_plates_total = sum(int(p) for _, _, p in donation_rows)
    donation_plates_distributed = sum(int(p) for st, _, p in donation_rows if st == "distributed")

    # Kitchen ops & hygiene
    inv_total = int(db.execute(select(func.count(Ingredient.id))).scalar_one())
    inv_low = int(
        db.execute(
            select(func.count(Ingredient.id)).where(Ingredient.current_stock <= Ingredient.reorder_level)
        ).scalar_one()
    )
    inv_expiring = int(
        db.execute(
            select(func.count(Ingredient.id)).where(
                Ingredient.expiry_date.is_not(None),
                Ingredient.expiry_date <= today + timedelta(days=3),
            )
        ).scalar_one()
    )
    hygiene_rows = db.execute(
        select(HygieneLog.status, func.count(HygieneLog.id))
        .where(HygieneLog.log_date >= start_d, HygieneLog.log_date <= end_d)
        .group_by(HygieneLog.status)
    ).all()
    hygiene_total = sum(int(c) for _, c in hygiene_rows)
    hygiene_passed = sum(int(c) for st, c in hygiene_rows if st == "passed")

    # Student engagement (anonymized totals only)
    poll_votes_cnt = int(
        db.execute(
            select(func.count(MealPollVote.id)).where(
                MealPollVote.created_at >= start_utc, MealPollVote.created_at < end_utc
            )
        ).scalar_one()
    )
    transfers_cnt = int(
        db.execute(
            select(func.count(MealTransfer.id)).where(
                MealTransfer.created_at >= start_utc, MealTransfer.created_at < end_utc
            )
        ).scalar_one()
    )
    complaints_filed_cnt = int(
        db.execute(
            select(func.count(Complaint.id)).where(
                Complaint.created_at >= start_utc, Complaint.created_at < end_utc
            )
        ).scalar_one()
    )

    # Hostel block comparison (aggregated by block label: safe for single-mess campuses)
    students_by_block_rows = db.execute(
        select(User.id, func.coalesce(User.hostel_block, "Unassigned"))
        .where(User.role == "student")
    ).all()
    block_of_user = {int(uid): (str(blk).strip() or "Unassigned") for uid, blk in students_by_block_rows}
    block_stats: dict[str, dict[str, object]] = {}
    for _uid, blk in block_of_user.items():
        entry = block_stats.setdefault(
            blk,
            {"block": blk, "students": 0, "skipped": 0, "checkins": 0, "complaints": 0, "rating_sum": 0, "rating_cnt": 0},
        )
        entry["students"] = int(entry["students"]) + 1

    if meal_ids and block_of_user:
        for uid, _ in db.execute(
            select(MealPreference.user_id, MealPreference.id).where(
                MealPreference.meal_id.in_(meal_ids), MealPreference.status == "skipped"
            )
        ).all():
            blk = block_of_user.get(int(uid))
            if blk:
                block_stats[blk]["skipped"] = int(block_stats[blk]["skipped"]) + 1
        for uid, _ in db.execute(
            select(MealCheckin.user_id, MealCheckin.id).where(
                MealCheckin.meal_id.in_(meal_ids), MealCheckin.user_id.is_not(None)
            )
        ).all():
            blk = block_of_user.get(int(uid))
            if blk:
                block_stats[blk]["checkins"] = int(block_stats[blk]["checkins"]) + 1

    for uid, _ in db.execute(
        select(Complaint.student_id, Complaint.id).where(
            Complaint.created_at >= start_utc, Complaint.created_at < end_utc
        )
    ).all():
        blk = block_of_user.get(int(uid))
        if blk:
            block_stats[blk]["complaints"] = int(block_stats[blk]["complaints"]) + 1

    if meal_ids:
        for uid, rt in db.execute(
            select(MealRating.user_id, MealRating.rating).where(MealRating.meal_id.in_(meal_ids))
        ).all():
            blk = block_of_user.get(int(uid))
            if blk:
                block_stats[blk]["rating_sum"] = int(block_stats[blk]["rating_sum"]) + int(rt)
                block_stats[blk]["rating_cnt"] = int(block_stats[blk]["rating_cnt"]) + 1

    block_comparison = [
        {
            "block": vals["block"],
            "students": vals["students"],
            "skipped": vals["skipped"],
            "checkins": vals["checkins"],
            "complaints": vals["complaints"],
            "avg_rating": round(int(vals["rating_sum"]) / int(vals["rating_cnt"]), 2)
            if int(vals["rating_cnt"]) > 0
            else None,
        }
        for vals in sorted(block_stats.values(), key=lambda x: str(x["block"]))
    ]

    return {
        "range": range_key,
        "from_date": start_d.isoformat(),
        "to_date": end_d.isoformat(),
        "period_days": days,
        "is_privacy_filtered": True,
        "kpis": {
            "hostel_students": hostel_students,
            "day_scholars": day_scholars,
            "meals_scheduled": len(meal_rows),
            "meals_completed": completed_meal_cnt,
            "meals_served": served_cnt,
            "meals_skipped": skipped_cnt,
            "daily_participation_pct": participation_pct,
            "estimated_waste_avoided_kg": est_waste_avoided_kg,
            "estimated_monthly_savings_paise": est_monthly_savings_paise,
            "estimated_annual_savings_paise": est_annual_savings_paise,
            "savings_methodology": "Estimate only: observed daily skips × ₹35 avg plate cost × 30 / 365 days.",
            "waste_logged_cooked_kg": total_cooked,
            "waste_logged_leftover_kg": total_leftover,
            "waste_pct": waste_pct,
            "avg_meal_rating": ratings_agg["avg_overall"],
            "total_meal_ratings": ratings_agg["total_ratings"],
            "active_grievances": active_grievances,
            "overdue_grievances": overdue_grievances,
            "resolved_grievances": resolved_grievances,
            "avg_resolution_rating": avg_resolution_rating,
            "resolution_rating_count": resolution_rating_count,
            "donation_alerts": donation_alerts_total,
            "donation_plates_offered": donation_plates_total,
            "donation_plates_distributed": donation_plates_distributed,
            "inventory_total_items": inv_total,
            "inventory_low_stock": inv_low,
            "inventory_expiring_soon": inv_expiring,
            "hygiene_logs_total": hygiene_total,
            "hygiene_logs_passed": hygiene_passed,
        },
        "waste_series": waste_series,
        "satisfaction": ratings_agg,
        "engagement": {
            "opt_outs": skipped_cnt,
            "poll_votes": poll_votes_cnt,
            "meal_ratings": ratings_agg["total_ratings"],
            "meal_transfers": transfers_cnt,
            "complaints_filed": complaints_filed_cnt,
            "grievances_resolved": resolved_grievances,
        },
        "hostel_comparison": block_comparison,
    }


def _redact_audit_summary(action: str, target_type: str, target_id: str | None, summary: str) -> str:
    """Strip student names, emails, or account identifiers for Dean audit log views."""
    if target_type in ("user", "wallet_topup"):
        label = action.replace("_", " ").capitalize()
        ref = f" #{target_id}" if target_id else ""
        return f"{label} ({target_type.replace('_', ' ')}{ref}): personal identifier redacted."
    return summary


def list_audit_logs(
    db: Session, *, limit: int = 50, offset: int = 0, redact_pii: bool = False
) -> list[dict[str, object]]:
    rows = (
        db.execute(
            select(AdminAuditLog)
            .order_by(AdminAuditLog.created_at.desc(), AdminAuditLog.id.desc())
            .offset(max(0, offset))
            .limit(min(100, max(1, limit)))
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": r.id,
            "actor_label": r.actor_label,
            "action": r.action,
            "target_type": r.target_type,
            "target_id": r.target_id,
            "summary": (
                _redact_audit_summary(r.action, r.target_type, r.target_id, r.summary)
                if redact_pii
                else r.summary
            ),
            "created_at": ensure_utc(r.created_at).isoformat(),
        }
        for r in rows
    ]
