"""API routes for meal ratings, inventory, procurement, food safety, allergens & executive view."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..auth import (
    require_dean,
    require_hostel_or_manager,
    require_manager,
    require_manager_or_dean,
    require_student,
)
from ..database import ensure_utc, get_db, get_utc_now
from ..models import HygieneLog, Ingredient, InventoryTransaction, Meal, MealRating, User
from ..menu_presets import REGULAR_WEEKLY_MENU
from ..schedules import ist_today
from ..services.audit import record_audit_log
from ..services.notifications import get_or_create_dean_notification_prefs, notify_role
from ..services.institutional import (
    CROSS_CONTAMINATION_NOTE,
    ExecutiveRange,
    derive_allergens,
    get_executive_overview,
    get_procurement_suggestions,
    get_ratings_summary,
    list_audit_logs,
    record_inventory_transaction,
    seed_starter_ingredients,
    submit_meal_rating,
)
from ..services.ledger import ForbiddenError, InvalidStateError, NotFoundError

router = APIRouter(prefix="/api", tags=["institutional"])


# --- Request schemas ---


class MealRatingCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rating: int = Field(ge=1, le=5)
    taste: int | None = Field(default=None, ge=1, le=5)
    quality: int | None = Field(default=None, ge=1, le=5)
    quantity: int | None = Field(default=None, ge=1, le=5)
    temperature: int | None = Field(default=None, ge=1, le=5)
    hygiene: int | None = Field(default=None, ge=1, le=5)
    menu_preference: int | None = Field(default=None, ge=1, le=5)
    comment: str | None = Field(default=None, max_length=600)


class IngredientCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=2, max_length=100)
    category: Literal["grain", "dal_legume", "vegetable", "oil_spice", "dairy", "protein", "other"] = "other"
    unit: Literal["kg", "L", "pcs", "dozen"] = "kg"
    current_stock: float = Field(default=0, ge=0, le=100000)
    reorder_level: float = Field(default=5, ge=0, le=100000)
    per_plate_qty: float | None = Field(default=None, ge=0, le=10)
    unit_cost_paise: int | None = Field(default=None, ge=0, le=10000000)
    supplier_name: str | None = Field(default=None, max_length=120)
    supplier_phone: str | None = Field(default=None, max_length=30)
    expiry_date: date | None = None


class IngredientUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=2, max_length=100)
    category: Literal["grain", "dal_legume", "vegetable", "oil_spice", "dairy", "protein", "other"] | None = None
    unit: Literal["kg", "L", "pcs", "dozen"] | None = None
    reorder_level: float | None = Field(default=None, ge=0, le=100000)
    per_plate_qty: float | None = Field(default=None, ge=0, le=10)
    unit_cost_paise: int | None = Field(default=None, ge=0, le=10000000)
    supplier_name: str | None = Field(default=None, max_length=120)
    supplier_phone: str | None = Field(default=None, max_length=30)
    expiry_date: date | None = None


class InventoryTxCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tx_type: Literal["purchase", "consumption", "wastage", "adjustment"]
    qty: float
    unit_cost_paise: int | None = Field(default=None, ge=0, le=10000000)
    note: str | None = Field(default=None, max_length=500)


class HygieneLogCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    log_date: date | None = None
    shift: Literal["morning", "afternoon", "evening"] = "morning"
    inspector_name: str = Field(min_length=2, max_length=100)
    kitchen_clean: bool = True
    water_tested: bool = True
    utensils_sanitized: bool = True
    staff_gloves_caps: bool = True
    storage_temp_ok: bool = True
    pest_control_ok: bool = True
    waste_segregated: bool = True
    allergen_checked: bool = True
    storage_temp_c: float | None = Field(default=None, ge=-30, le=100)
    prep_completed_at: str | None = Field(default=None, max_length=40)
    notes: str | None = Field(default=None, max_length=1000)


class DeanNotificationPrefsUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    urgent_grievances: bool | None = None
    overdue_grievances: bool | None = None
    kitchen_hygiene: bool | None = None
    food_safety: bool | None = None
    institutional_updates: bool | None = None


def _ing_dict(ing: Ingredient, today_d: date) -> dict[str, object]:
    is_low = float(ing.current_stock) <= float(ing.reorder_level)
    is_expired = ing.expiry_date is not None and ing.expiry_date < today_d
    is_expiring_soon = (
        ing.expiry_date is not None
        and not is_expired
        and ing.expiry_date <= today_d + timedelta(days=3)
    )
    return {
        "id": ing.id,
        "name": ing.name,
        "category": ing.category,
        "unit": ing.unit,
        "current_stock": float(ing.current_stock),
        "reorder_level": float(ing.reorder_level),
        "per_plate_qty": float(ing.per_plate_qty) if ing.per_plate_qty is not None else None,
        "unit_cost_paise": ing.unit_cost_paise,
        "supplier_name": ing.supplier_name,
        "supplier_phone": ing.supplier_phone,
        "expiry_date": ing.expiry_date.isoformat() if ing.expiry_date else None,
        "is_low_stock": is_low,
        "is_expired": is_expired,
        "is_expiring_soon": is_expiring_soon,
        "updated_at": ensure_utc(ing.updated_at).isoformat(),
    }




# --- Student Meal Ratings ---


@router.get("/meals/ratings/mine")
def get_my_meal_ratings(
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    rows = (
        db.execute(
            select(MealRating)
            .where(MealRating.user_id == current_user.id)
            .order_by(MealRating.created_at.desc())
            .limit(60)
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": r.id,
            "meal_id": r.meal_id,
            "rating": r.rating,
            "taste": r.taste,
            "quality": r.quality,
            "quantity": r.quantity,
            "temperature": r.temperature,
            "hygiene": r.hygiene,
            "menu_preference": r.menu_preference,
            "comment": r.comment,
            "created_at": ensure_utc(r.created_at).isoformat(),
        }
        for r in rows
    ]


@router.post("/meals/{meal_id}/rating", status_code=status.HTTP_201_CREATED)
def rate_meal_route(
    meal_id: int,
    payload: MealRatingCreateRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    try:
        entry = submit_meal_rating(
            db,
            user_id=current_user.id,
            meal_id=meal_id,
            rating=payload.rating,
            taste=payload.taste,
            quality=payload.quality,
            quantity=payload.quantity,
            temperature=payload.temperature,
            hygiene=payload.hygiene,
            menu_preference=payload.menu_preference,
            comment=payload.comment,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from None
    return {
        "id": entry.id,
        "meal_id": entry.meal_id,
        "rating": entry.rating,
        "created_at": ensure_utc(entry.created_at).isoformat(),
        "message": "Thank you: anonymous feedback recorded.",
    }


@router.get("/manager/ratings/summary")
def get_ratings_summary_route(
    days: int = Query(default=30, ge=1, le=365),
    _viewer: User = Depends(require_manager_or_dean),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    return get_ratings_summary(db, days=days, now_utc=ensure_utc(now_utc))


# --- Ingredient Inventory & Smart Procurement ---


@router.get("/manager/inventory")
def list_ingredients_route(
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> list[dict[str, object]]:
    today_d = ist_today(ensure_utc(now_utc))
    rows = db.execute(select(Ingredient).order_by(Ingredient.category.asc(), Ingredient.name.asc())).scalars().all()
    return [_ing_dict(ing, today_d) for ing in rows]


@router.post("/manager/inventory/seed-starter")
def seed_starter_inventory_route(
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, int]:
    return seed_starter_ingredients(db, actor=manager, now_utc=ensure_utc(now_utc))


@router.post("/manager/inventory", status_code=status.HTTP_201_CREATED)
def create_ingredient_route(
    payload: IngredientCreateRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    effective_now = ensure_utc(now_utc)
    ing = Ingredient(
        name=payload.name.strip(),
        category=payload.category,
        unit=payload.unit,
        current_stock=Decimal(str(payload.current_stock)).quantize(Decimal("0.01")),
        reorder_level=Decimal(str(payload.reorder_level)).quantize(Decimal("0.01")),
        per_plate_qty=Decimal(str(payload.per_plate_qty)).quantize(Decimal("0.0001")) if payload.per_plate_qty is not None else None,
        unit_cost_paise=payload.unit_cost_paise,
        supplier_name=payload.supplier_name.strip() if payload.supplier_name else None,
        supplier_phone=payload.supplier_phone.strip() if payload.supplier_phone else None,
        expiry_date=payload.expiry_date,
        updated_at=effective_now,
    )
    db.add(ing)
    try:
        db.flush()
        record_audit_log(
            db,
            actor=manager,
            action="inventory_create",
            target_type="ingredient",
            target_id=ing.id,
            summary=f"Added ingredient '{ing.name}' ({float(ing.current_stock):.2f} {ing.unit}).",
            now_utc=effective_now,
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An ingredient with this name already exists.",
        ) from None
    db.refresh(ing)
    return _ing_dict(ing, ist_today(effective_now))


@router.patch("/manager/inventory/{ingredient_id}")
def update_ingredient_route(
    ingredient_id: int,
    payload: IngredientUpdateRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    ing = db.get(Ingredient, ingredient_id)
    if ing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ingredient not found.")
    provided = payload.model_fields_set
    if "name" in provided and payload.name is not None:
        ing.name = payload.name.strip()
    if "category" in provided and payload.category is not None:
        ing.category = payload.category
    if "unit" in provided and payload.unit is not None:
        ing.unit = payload.unit
    if "reorder_level" in provided and payload.reorder_level is not None:
        ing.reorder_level = Decimal(str(payload.reorder_level)).quantize(Decimal("0.01"))
    if "per_plate_qty" in provided:
        ing.per_plate_qty = (
            Decimal(str(payload.per_plate_qty)).quantize(Decimal("0.0001"))
            if payload.per_plate_qty is not None
            else None
        )
    if "unit_cost_paise" in provided:
        ing.unit_cost_paise = payload.unit_cost_paise
    if "supplier_name" in provided:
        ing.supplier_name = payload.supplier_name.strip() if payload.supplier_name else None
    if "supplier_phone" in provided:
        ing.supplier_phone = payload.supplier_phone.strip() if payload.supplier_phone else None
    if "expiry_date" in provided:
        ing.expiry_date = payload.expiry_date
    effective_now = ensure_utc(now_utc)
    ing.updated_at = effective_now
    record_audit_log(
        db,
        actor=manager,
        action="inventory_update",
        target_type="ingredient",
        target_id=ing.id,
        summary=f"Updated settings/supplier for ingredient '{ing.name}'.",
        now_utc=effective_now,
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Ingredient name already exists.") from None
    db.refresh(ing)
    return _ing_dict(ing, ist_today(effective_now))


@router.post("/manager/inventory/{ingredient_id}/tx", status_code=status.HTTP_201_CREATED)
def add_inventory_tx_route(
    ingredient_id: int,
    payload: InventoryTxCreateRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    effective_now = ensure_utc(now_utc)
    try:
        ing, tx = record_inventory_transaction(
            db,
            ingredient_id=ingredient_id,
            tx_type=payload.tx_type,
            qty=Decimal(str(payload.qty)),
            unit_cost_paise=payload.unit_cost_paise,
            note=payload.note,
            actor=manager,
            now_utc=effective_now,
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return {
        "ingredient": _ing_dict(ing, ist_today(effective_now)),
        "transaction": {
            "id": tx.id,
            "ingredient_id": tx.ingredient_id,
            "delta_qty": float(tx.delta_qty),
            "stock_after": float(tx.stock_after),
            "tx_type": tx.tx_type,
            "note": tx.note,
            "actor_label": tx.actor_label,
            "created_at": ensure_utc(tx.created_at).isoformat(),
        },
    }


@router.get("/manager/inventory/transactions")
def list_inventory_transactions_route(
    limit: int = Query(default=40, ge=1, le=200),
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    rows = db.execute(
        select(InventoryTransaction, Ingredient.name, Ingredient.unit)
        .join(Ingredient, Ingredient.id == InventoryTransaction.ingredient_id)
        .order_by(InventoryTransaction.created_at.desc(), InventoryTransaction.id.desc())
        .limit(limit)
    ).all()
    return [
        {
            "id": tx.id,
            "ingredient_id": tx.ingredient_id,
            "ingredient_name": name,
            "unit": unit,
            "delta_qty": float(tx.delta_qty),
            "stock_after": float(tx.stock_after),
            "tx_type": tx.tx_type,
            "unit_cost_paise": tx.unit_cost_paise,
            "note": tx.note,
            "actor_label": tx.actor_label,
            "created_at": ensure_utc(tx.created_at).isoformat(),
        }
        for tx, name, unit in rows
    ]


@router.get("/manager/procurement/suggestions")
def get_procurement_suggestions_route(
    days: int = Query(default=3, ge=1, le=7),
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    return get_procurement_suggestions(db, days=days, now_utc=ensure_utc(now_utc))


# --- Food Safety, Kitchen Hygiene & Allergen Matrix ---


@router.get("/manager/hygiene")
def list_hygiene_logs_route(
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    rows = (
        db.execute(
            select(HygieneLog)
            .order_by(HygieneLog.log_date.desc(), HygieneLog.id.desc())
            .limit(40)
        )
        .scalars()
        .all()
    )
    return [
        {
            "id": h.id,
            "log_date": h.log_date.isoformat(),
            "shift": h.shift,
            "inspector_name": h.inspector_name,
            "kitchen_clean": bool(h.kitchen_clean),
            "water_tested": bool(h.water_tested),
            "utensils_sanitized": bool(h.utensils_sanitized),
            "staff_gloves_caps": bool(h.staff_gloves_caps),
            "storage_temp_ok": bool(h.storage_temp_ok),
            "pest_control_ok": bool(h.pest_control_ok),
            "waste_segregated": bool(h.waste_segregated),
            "allergen_checked": bool(h.allergen_checked),
            "storage_temp_c": float(h.storage_temp_c) if h.storage_temp_c is not None else None,
            "prep_completed_at": h.prep_completed_at,
            "notes": h.notes,
            "status": h.status,
            "created_at": ensure_utc(h.created_at).isoformat(),
        }
        for h in rows
    ]


@router.post("/manager/hygiene", status_code=status.HTTP_201_CREATED)
def create_hygiene_log_route(
    payload: HygieneLogCreateRequest,
    manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    effective_now = ensure_utc(now_utc)
    checks = (
        payload.kitchen_clean,
        payload.water_tested,
        payload.utensils_sanitized,
        payload.staff_gloves_caps,
        payload.storage_temp_ok,
        payload.pest_control_ok,
        payload.waste_segregated,
        payload.allergen_checked,
    )
    log_status = "passed" if all(checks) else "attention_needed"
    entry = HygieneLog(
        log_date=payload.log_date or ist_today(effective_now),
        shift=payload.shift,
        inspector_name=payload.inspector_name.strip(),
        kitchen_clean=payload.kitchen_clean,
        water_tested=payload.water_tested,
        utensils_sanitized=payload.utensils_sanitized,
        staff_gloves_caps=payload.staff_gloves_caps,
        storage_temp_ok=payload.storage_temp_ok,
        pest_control_ok=payload.pest_control_ok,
        waste_segregated=payload.waste_segregated,
        allergen_checked=payload.allergen_checked,
        storage_temp_c=Decimal(str(payload.storage_temp_c)).quantize(Decimal("0.1"))
        if payload.storage_temp_c is not None
        else None,
        prep_completed_at=payload.prep_completed_at.strip() if payload.prep_completed_at else None,
        notes=payload.notes.strip() if payload.notes else None,
        status=log_status,
        logged_by=manager.id,
        created_at=effective_now,
    )
    db.add(entry)
    db.flush()
    record_audit_log(
        db,
        actor=manager,
        action="hygiene_log",
        target_type="hygiene_log",
        target_id=entry.id,
        summary=f"Logged {entry.shift} hygiene inspection ({entry.log_date.isoformat()}): {log_status}.",
        now_utc=effective_now,
    )
    if log_status == "attention_needed":
        safety_failed = not (
            payload.storage_temp_ok and payload.water_tested and payload.allergen_checked
        )
        notify_role(
            db,
            role="dean",
            notif_type="dean_kitchen_hygiene",
            title=f"Kitchen Hygiene Alert ({entry.shift.title()} Shift)",
            message=(
                f"Inspection on {entry.log_date.isoformat()} flagged hygiene items needing attention."
            ),
            related_id=entry.id,
            now_utc=effective_now,
            pref_key="kitchen_hygiene",
        )
        if safety_failed:
            failed_labels: list[str] = []
            if not payload.storage_temp_ok:
                failed_labels.append("storage temperature")
            if not payload.water_tested:
                failed_labels.append("water test")
            if not payload.allergen_checked:
                failed_labels.append("allergen check")
            notify_role(
                db,
                role="dean",
                notif_type="dean_food_safety",
                title=f"Food Safety Alert ({entry.shift.title()} Shift)",
                message=(
                    f"Flagged on {entry.log_date.isoformat()}: {', '.join(failed_labels)}."
                ),
                related_id=entry.id,
                now_utc=effective_now,
                pref_key="food_safety",
            )
    db.commit()
    db.refresh(entry)
    return {
        "id": entry.id,
        "log_date": entry.log_date.isoformat(),
        "shift": entry.shift,
        "status": entry.status,
        "created_at": ensure_utc(entry.created_at).isoformat(),
    }


@router.get("/menu/allergens")
def get_allergen_matrix(
    _viewer: User = Depends(require_hostel_or_manager),
) -> dict[str, object]:
    weekdays = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
    slots = ("breakfast", "lunch", "snacks", "dinner")
    rows = []
    for wd in range(7):
        day_items = {}
        for sl in slots:
            preset = REGULAR_WEEKLY_MENU[wd][sl]
            day_items[sl] = {
                "menu_items": preset.menu_items,
                "allergens": derive_allergens(preset.menu_items),
            }
        rows.append({"weekday": wd, "day_name": weekdays[wd], "slots": day_items})
    return {
        "common_allergens": ["Peanut", "Dairy", "Gluten", "Egg", "Soy"],
        "cross_contamination_note": CROSS_CONTAMINATION_NOTE,
        "rows": rows,
    }


# --- Dean / Principal Executive Overview & Audit Logs ---


@router.get("/executive/notification-preferences")
def get_dean_notification_prefs_route(
    dean: User = Depends(require_dean),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    prefs = get_or_create_dean_notification_prefs(db, dean.id, now_utc=ensure_utc(now_utc))
    return {
        "urgent_grievances": bool(prefs.urgent_grievances),
        "overdue_grievances": bool(prefs.overdue_grievances),
        "kitchen_hygiene": bool(prefs.kitchen_hygiene),
        "food_safety": bool(prefs.food_safety),
        "institutional_updates": bool(prefs.institutional_updates),
        "updated_at": ensure_utc(prefs.updated_at).isoformat(),
    }


@router.patch("/executive/notification-preferences")
def update_dean_notification_prefs_route(
    payload: DeanNotificationPrefsUpdateRequest,
    dean: User = Depends(require_dean),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    effective_now = ensure_utc(now_utc)
    prefs = get_or_create_dean_notification_prefs(db, dean.id, now_utc=effective_now)
    provided = payload.model_fields_set
    for field in (
        "urgent_grievances",
        "overdue_grievances",
        "kitchen_hygiene",
        "food_safety",
        "institutional_updates",
    ):
        if field in provided and getattr(payload, field) is not None:
            setattr(prefs, field, bool(getattr(payload, field)))
    prefs.updated_at = effective_now
    db.commit()
    db.refresh(prefs)
    return {
        "urgent_grievances": bool(prefs.urgent_grievances),
        "overdue_grievances": bool(prefs.overdue_grievances),
        "kitchen_hygiene": bool(prefs.kitchen_hygiene),
        "food_safety": bool(prefs.food_safety),
        "institutional_updates": bool(prefs.institutional_updates),
        "updated_at": ensure_utc(prefs.updated_at).isoformat(),
    }


@router.get("/executive/overview")
def get_executive_overview_route(
    range: ExecutiveRange = Query(default="monthly"),
    from_date: date | None = Query(default=None),
    to_date: date | None = Query(default=None),
    viewer: User = Depends(require_manager_or_dean),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> dict[str, object]:
    try:
        return get_executive_overview(
            db,
            range_key=range,
            from_date=from_date,
            to_date=to_date,
            now_utc=ensure_utc(now_utc),
            redact_comments=(viewer.role == "dean"),
        )
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None


@router.get("/executive/audit-logs")
def get_executive_audit_logs_route(
    limit: int = Query(default=40, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    viewer: User = Depends(require_manager_or_dean),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    return list_audit_logs(db, limit=limit, offset=offset, redact_pii=(viewer.role == "dean"))


@router.get("/manager/audit-logs")
def get_manager_audit_logs_route(
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    return list_audit_logs(db, limit=limit, offset=offset)
