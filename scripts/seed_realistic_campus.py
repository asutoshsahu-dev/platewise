#!/usr/bin/env python3
"""Idempotent realistic campus seed script for PlateWise (non-destructive).

Preserves existing demo logins (`HS-DEMO-01`, `DS-DEMO-01`, `MGR-DEMO-01`, `DEAN-DEMO-01`)
and adds:
  - 24 privacy-safe reference-format students (`BCA25-XX`, `BCS25-XX`, `BBA25-XX`)
    with synthetic placeholder names, `@campus.platewise.demo` emails, and masked
    `+91 90000 xxxxx` phone numbers (NO real personal or parent contact numbers).
  - 14 kitchen pantry ingredients stocked for 7 days of campus cooking, with
    Odisha demo suppliers, expiry dates, low-stock/reorder triggers, and stock logs.
  - Realistic past-week + upcoming meals, preferences, check-ins, skip credits,
    canteen scans, 4-digit passes/transfers, live & closed dish polls, special
    requests, top-ups, complaints, waste/surplus donation logs, hygiene inspections,
    anonymous meal ratings, notifications, audit logs, and auto-synced monthly bills.

Usage:
  Dry-run (default, no writes):
    backend\\.venv\\Scripts\\python.exe scripts/seed_realistic_campus.py --env-file path/to/env

  Execute:
    backend\\.venv\\Scripts\\python.exe scripts/seed_realistic_campus.py --env-file path/to/env --yes
"""

from __future__ import annotations

import argparse
import os
import random
import sys
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlsplit

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import func, inspect, select, text  # noqa: E402
from sqlalchemy.engine import Engine  # noqa: E402
from sqlalchemy.orm import Session, sessionmaker  # noqa: E402

from app.auth import hash_password  # noqa: E402
from app.database import (  # noqa: E402
    DEFAULT_DATABASE_URL,
    _normalize_database_url,
    create_db_engine,
    ensure_utc,
    init_db,
)
from app.menu_presets import get_preset_slot  # noqa: E402
from app.models import (  # noqa: E402
    AdminAuditLog,
    CanteenSharedPass,
    CanteenTransaction,
    Complaint,
    CreditLedger,
    GuestPass,
    HygieneLog,
    Ingredient,
    InventoryTransaction,
    Meal,
    MealCheckin,
    MealPoll,
    MealPollOption,
    MealPollVote,
    MealPreference,
    MealRating,
    MealTransfer,
    MissedMealCareRequest,
    Notification,
    SpecialMealRequest,
    SurplusAlert,
    User,
    WalletTopupRequest,
    WasteLog,
)
from app.schedules import IST, MEAL_SLOT_ORDER, get_meal_window_utc, ist_today  # noqa: E402
from app.services.billing import current_ist_month, sync_all_monthly_bills  # noqa: E402
from app.services.pass_codes import issue_unique_pass_code  # noqa: E402

# Synthetic Odisha-style roster following the BCA25-XX / BCS25-XX / BBA25-XX format
# and ~40% Hostel / ~60% Day Scholar ratio. All names, emails, and phones are fictional.
REFERENCE_USERS: tuple[dict[str, object], ...] = (
    # --- BCA25 batch (10 users: 4 Hostel, 6 Day Scholar) ---
    {"student_id": "BCA25-01", "name": "Aarav Panda", "role": "student", "block": "Block A", "room": "102", "diet": "veg", "phone": "+91 90000 10101", "wallet": 65000},
    {"student_id": "BCA25-04", "name": "Suhani Mohanty", "role": "student", "block": "Block B", "room": "214", "diet": "veg", "phone": "+91 90000 10104", "wallet": 52000},
    {"student_id": "BCA25-07", "name": "Rohan Behera", "role": "student", "block": "Block A", "room": "208", "diet": "non_veg", "phone": "+91 90000 10107", "wallet": 48000},
    {"student_id": "BCA25-11", "name": "Ipsita Swain", "role": "student", "block": "Block B", "room": "110", "diet": "eggetarian", "phone": "+91 90000 10111", "wallet": 74000},
    {"student_id": "BCA25-14", "name": "Satyam Nayak", "role": "day_scholar", "block": None, "room": None, "diet": "veg", "phone": "+91 90000 10114", "canteen": 46000},
    {"student_id": "BCA25-18", "name": "Ananya Sahoo", "role": "day_scholar", "block": None, "room": None, "diet": "jain", "phone": "+91 90000 10118", "canteen": 62000},
    {"student_id": "BCA25-22", "name": "Dibya Dash", "role": "day_scholar", "block": None, "room": None, "diet": "non_veg", "phone": "+91 90000 10122", "canteen": 38000},
    {"student_id": "BCA25-27", "name": "Meera Jena", "role": "day_scholar", "block": None, "room": None, "diet": "veg", "phone": "+91 90000 10127", "canteen": 54000},
    {"student_id": "BCA25-33", "name": "Sourav Patra", "role": "day_scholar", "block": None, "room": None, "diet": "eggetarian", "phone": "+91 90000 10133", "canteen": 29000},
    {"student_id": "BCA25-39", "name": "Ritika Samal", "role": "day_scholar", "block": None, "room": None, "diet": "veg", "phone": "+91 90000 10139", "canteen": 71000},
    # --- BCS25 batch (7 users: 3 Hostel, 4 Day Scholar) ---
    {"student_id": "BCS25-02", "name": "Pranav Mishra", "role": "student", "block": "Block A", "room": "305", "diet": "non_veg", "phone": "+91 90000 20202", "wallet": 61000},
    {"student_id": "BCS25-06", "name": "Lopamudra Rout", "role": "student", "block": "Block B", "room": "302", "diet": "veg", "phone": "+91 90000 20206", "wallet": 59000},
    {"student_id": "BCS25-12", "name": "Tanmay Pradhan", "role": "student", "block": "Block C", "room": "104", "diet": "eggetarian", "phone": "+91 90000 20212", "wallet": 43000},
    {"student_id": "BCS25-16", "name": "Kaveri Barik", "role": "day_scholar", "block": None, "room": None, "diet": "veg", "phone": "+91 90000 20216", "canteen": 48000},
    {"student_id": "BCS25-21", "name": "Harsh Tripathy", "role": "day_scholar", "block": None, "room": None, "diet": "non_veg", "phone": "+91 90000 20221", "canteen": 35000},
    {"student_id": "BCS25-25", "name": "Shruti Moharana", "role": "day_scholar", "block": None, "room": None, "diet": "jain", "phone": "+91 90000 20225", "canteen": 64000},
    {"student_id": "BCS25-30", "name": "Ayush Parida", "role": "day_scholar", "block": None, "room": None, "diet": "veg", "phone": "+91 90000 20230", "canteen": 41000},
    # --- BBA25 batch (7 users: 3 Hostel, 4 Day Scholar) ---
    {"student_id": "BBA25-03", "name": "Sneha Mahanta", "role": "student", "block": "Block B", "room": "219", "diet": "veg", "phone": "+91 90000 30303", "wallet": 56000},
    {"student_id": "BBA25-09", "name": "Vikram Sahu", "role": "student", "block": "Block C", "room": "201", "diet": "non_veg", "phone": "+91 90000 30309", "wallet": 69000},
    {"student_id": "BBA25-15", "name": "Priyanshi Biswal", "role": "student", "block": "Block B", "room": "116", "diet": "veg", "phone": "+91 90000 30315", "wallet": 50000},
    {"student_id": "BBA25-20", "name": "Nikhil Senapati", "role": "day_scholar", "block": None, "room": None, "diet": "eggetarian", "phone": "+91 90000 30320", "canteen": 52000},
    {"student_id": "BBA25-26", "name": "Diya Kar", "role": "day_scholar", "block": None, "room": None, "diet": "veg", "phone": "+91 90000 30326", "canteen": 44000},
    {"student_id": "BBA25-31", "name": "Aditya Majhi", "role": "day_scholar", "block": None, "room": None, "diet": "non_veg", "phone": "+91 90000 30331", "canteen": 33000},
    {"student_id": "BBA25-35", "name": "Payal Lenka", "role": "day_scholar", "block": None, "room": None, "diet": "veg", "phone": "+91 90000 30335", "canteen": 58000},
)

# 7-day stock inventory sized for active campus cooking (~11 hostel + canteen buffer ≈ 500+ plates/week)
# Includes 2 items near/below reorder threshold & perishable expiry dates so alerts work naturally.
SEVEN_DAY_INVENTORY: tuple[dict[str, object], ...] = (
    {"name": "Rice (Parboiled / Steamed)", "category": "grain", "unit": "kg", "stock": 85, "reorder": 25, "per_plate": 0.1200, "cost": 4800, "supplier": "Cuttack Agro Traders (Demo)", "phone": "+91 90000 80001", "expiry_days": 120, "consumed": 18, "wastage": 0},
    {"name": "Toor / Moong Dal", "category": "dal_legume", "unit": "kg", "stock": 32, "reorder": 10, "per_plate": 0.0450, "cost": 13500, "supplier": "Cuttack Agro Traders (Demo)", "phone": "+91 90000 80001", "expiry_days": 90, "consumed": 7.5, "wastage": 0},
    {"name": "Whole-Wheat Atta", "category": "grain", "unit": "kg", "stock": 60, "reorder": 15, "per_plate": 0.0900, "cost": 4200, "supplier": "Odisha Flour Mills (Demo)", "phone": "+91 90000 80002", "expiry_days": 60, "consumed": 12, "wastage": 0},
    {"name": "Chuda (Flattened Rice)", "category": "grain", "unit": "kg", "stock": 18, "reorder": 6, "per_plate": 0.0350, "cost": 5400, "supplier": "Odisha Flour Mills (Demo)", "phone": "+91 90000 80002", "expiry_days": 45, "consumed": 4, "wastage": 0},
    {"name": "Suji & Masala Oats", "category": "grain", "unit": "kg", "stock": 12, "reorder": 5, "per_plate": 0.0250, "cost": 7200, "supplier": "Cuttack Agro Traders (Demo)", "phone": "+91 90000 80001", "expiry_days": 75, "consumed": 2.5, "wastage": 0},
    {"name": "Seasonal Vegetables", "category": "vegetable", "unit": "kg", "stock": 22, "reorder": 25, "per_plate": 0.1400, "cost": 5500, "supplier": "Angul Sabzi Mandi (Demo)", "phone": "+91 90000 80003", "expiry_days": 4, "consumed": 24, "wastage": 1.5},
    {"name": "Onion, Potato & Tomato", "category": "vegetable", "unit": "kg", "stock": 52, "reorder": 18, "per_plate": 0.0800, "cost": 3600, "supplier": "Angul Sabzi Mandi (Demo)", "phone": "+91 90000 80003", "expiry_days": 14, "consumed": 14, "wastage": 0.5},
    {"name": "Cooking Oil (Mustard / Refined)", "category": "oil_spice", "unit": "L", "stock": 16, "reorder": 8, "per_plate": 0.0150, "cost": 15000, "supplier": "Utkal Wholesale Mart (Demo)", "phone": "+91 90000 80004", "expiry_days": 180, "consumed": 3.5, "wastage": 0},
    {"name": "Spices & Masala Mix", "category": "oil_spice", "unit": "kg", "stock": 6.5, "reorder": 3, "per_plate": 0.0080, "cost": 32000, "supplier": "Utkal Wholesale Mart (Demo)", "phone": "+91 90000 80004", "expiry_days": 150, "consumed": 1.2, "wastage": 0},
    {"name": "Tea Leaves & Sugar", "category": "other", "unit": "kg", "stock": 8, "reorder": 4, "per_plate": 0.0100, "cost": 21000, "supplier": "Utkal Wholesale Mart (Demo)", "phone": "+91 90000 80004", "expiry_days": 180, "consumed": 1.8, "wastage": 0},
    {"name": "Milk & Curd", "category": "dairy", "unit": "L", "stock": 18, "reorder": 12, "per_plate": 0.0800, "cost": 6200, "supplier": "Odisha Dairy Co-op (Demo)", "phone": "+91 90000 80005", "expiry_days": 2, "consumed": 11, "wastage": 0},
    {"name": "Paneer", "category": "protein", "unit": "kg", "stock": 4.5, "reorder": 5, "per_plate": 0.0600, "cost": 38000, "supplier": "Odisha Dairy Co-op (Demo)", "phone": "+91 90000 80005", "expiry_days": 3, "consumed": 3.5, "wastage": 0},
    {"name": "Eggs", "category": "protein", "unit": "dozen", "stock": 24, "reorder": 6, "per_plate": 0.0833, "cost": 8400, "supplier": "Puri Poultry Farms (Demo)", "phone": "+91 90000 80006", "expiry_days": 10, "consumed": 6, "wastage": 0},
    {"name": "Chicken / Fish (Non-Veg Counter)", "category": "protein", "unit": "kg", "stock": 18, "reorder": 6, "per_plate": 0.0750, "cost": 26000, "supplier": "Coastal Fresh Foods (Demo)", "phone": "+91 90000 80007", "expiry_days": 2, "consumed": 5.5, "wastage": 0},
    {"name": "Peanuts, Chana & Sprouts", "category": "dal_legume", "unit": "kg", "stock": 16, "reorder": 5, "per_plate": 0.0250, "cost": 14000, "supplier": "Cuttack Agro Traders (Demo)", "phone": "+91 90000 80001", "expiry_days": 60, "consumed": 3, "wastage": 0},
)

RATING_COMMENTS: tuple[str, ...] = (
    "Dalma and rice tasted like home today.",
    "Hot rotis and good paneer portion size.",
    "Snacks tea could be slightly less sweet.",
    "Fresh salad and crisp roasted papad.",
    "Breakfast chuda upma was filling and warm.",
    "Clean serving trays and quick queue.",
    "Khichdi was comforting, perfect for evening.",
    "Slightly less salt in sabzi, otherwise nice.",
    "Great spice balance in rajma masala.",
    "Serving temperature was good even after 8:45 pm.",
)


def _load_env_file_if_present(env_path: Path) -> None:
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


def _describe_target(raw_url: str) -> str:
    normalized = _normalize_database_url(raw_url)
    if normalized.startswith("sqlite"):
        return normalized
    parsed = urlsplit(normalized)
    return f"{parsed.scheme}://{parsed.hostname or 'unknown'}/{parsed.path.lstrip('/') or 'unknown'}"


def _insert_user(db: Session, spec: dict[str, object], created_at: datetime, has_legacy_is_demo: bool, pw_hash: str) -> User:
    sid = str(spec["student_id"])
    email = f"{sid.lower()}@campus.platewise.demo"
    canteen_bal = int(spec.get("canteen", 0))
    if has_legacy_is_demo:
        db.execute(
            text(
                'INSERT INTO "users" ('
                "student_id, name, email, password_hash, role, hostel_block, room_no, "
                "phone, diet_preference, canteen_balance_paise, canteen_frozen, "
                "canteen_qr_version, must_change_password, token_version, is_demo, created_at"
                ") VALUES ("
                ":student_id, :name, :email, :password_hash, :role, :hostel_block, :room_no, "
                ":phone, :diet_preference, :canteen_balance_paise, :canteen_frozen, "
                ":canteen_qr_version, :must_change_password, :token_version, :is_demo, :created_at"
                ")"
            ),
            {
                "student_id": sid,
                "name": str(spec["name"]),
                "email": email,
                "password_hash": pw_hash,
                "role": str(spec["role"]),
                "hostel_block": spec["block"],
                "room_no": spec["room"],
                "phone": str(spec["phone"]),
                "diet_preference": str(spec["diet"]),
                "canteen_balance_paise": canteen_bal,
                "canteen_frozen": False,
                "canteen_qr_version": 1,
                "must_change_password": False,
                "token_version": 1,
                "is_demo": True,
                "created_at": created_at,
            },
        )
        return db.execute(select(User).where(User.student_id == sid)).scalar_one()

    u = User(
        student_id=sid,
        name=str(spec["name"]),
        email=email,
        password_hash=pw_hash,
        role=str(spec["role"]),
        hostel_block=spec["block"],  # type: ignore[arg-type]
        room_no=spec["room"],  # type: ignore[arg-type]
        phone=str(spec["phone"]),
        diet_preference=str(spec["diet"]),
        canteen_balance_paise=canteen_bal,
        canteen_frozen=False,
        canteen_qr_version=1,
        must_change_password=False,
        token_version=1,
        created_at=created_at,
    )
    db.add(u)
    db.flush()
    return u


def _ensure_meals_window(db: Session, today: date) -> dict[tuple[date, str], Meal]:
    existing_meals = db.execute(
        select(Meal).where(Meal.meal_date >= today - timedelta(days=6), Meal.meal_date <= today + timedelta(days=6))
    ).scalars().all()
    meal_map: dict[tuple[date, str], Meal] = {(m.meal_date, m.meal_type): m for m in existing_meals}

    for offset in range(-6, 7):
        d = today + timedelta(days=offset)
        day_tag = "festive_special" if (d.month == 12 and d.day == 25) else "normal"
        mode = "festive_special" if day_tag == "festive_special" else "normal"
        for slot in MEAL_SLOT_ORDER:
            if (d, slot) in meal_map:
                continue
            mw = get_meal_window_utc(d, slot)
            preset = get_preset_slot(d, slot, mode)
            m = Meal(
                meal_date=d,
                meal_type=slot,
                menu_items=preset.menu_items,
                starts_at=mw.starts_at,
                ends_at=mw.ends_at,
                cutoff_at=mw.cutoff_at,
                credit_value_paise=mw.credit_value_paise,
                guest_price_paise=mw.guest_price_paise,
                day_tag=day_tag,
                dietary_options=preset.dietary_options,
                is_poll_slot=preset.is_poll_slot,
            )
            db.add(m)
            db.flush()
            meal_map[(d, slot)] = m
    return meal_map


def seed_realistic_campus(db: Session, now_utc: datetime) -> dict[str, int]:
    rng = random.Random(20251225)
    today = ist_today(now_utc)
    start_utc = datetime.combine(today - timedelta(days=7), time(4, 0), tzinfo=IST).astimezone(timezone.utc)
    pw_hash = hash_password(os.getenv("PLATEWISE_CAMPUS_DEFAULT_PASSWORD", "Campus@123"))
    existing_user_cols = {c["name"] for c in inspect(db.get_bind()).get_columns("users")}
    has_legacy_is_demo = "is_demo" in existing_user_cols

    mgr = db.execute(select(User).where(User.role == "manager").order_by(User.id.asc())).scalars().first()
    if mgr is None:
        raise RuntimeError("No manager account found. Run reset_demo.py first.")
    mgr_label = f"Manager {mgr.student_id or mgr.id}"

    # 1. Seed 24 synthetic BCA25 / BCS25 / BBA25 users idempotently
    created_users = 0
    users_by_sid: dict[str, User] = {
        str(u.student_id): u for u in db.execute(select(User)).scalars().all() if u.student_id
    }
    hostel_users: list[User] = []
    scholar_users: list[User] = []
    for spec in REFERENCE_USERS:
        sid = str(spec["student_id"])
        if sid in users_by_sid:
            u = users_by_sid[sid]
        else:
            u = _insert_user(db, spec, start_utc, has_legacy_is_demo, pw_hash)
            users_by_sid[sid] = u
            created_users += 1
            if u.role == "student":
                opening = int(spec["wallet"])
                db.add(
                    CreditLedger(
                        user_id=u.id,
                        meal_id=None,
                        delta_paise=opening,
                        tx_type="wallet_topup",
                        note="Opening semester mess deposit",
                        actor_label="System",
                        previous_balance_paise=0,
                        new_balance_paise=opening,
                        created_at=start_utc,
                    )
                )
            else:
                # Day scholar opening top-up + 2 realistic scans recorded cleanly below
                opening = int(spec["canteen"]) + 14000
                db.add(
                    CanteenTransaction(
                        user_id=u.id,
                        delta_paise=opening,
                        previous_balance_paise=0,
                        balance_after_paise=opening,
                        tx_type="topup",
                        note="Opening canteen balance",
                        actor_label=mgr_label,
                        performed_by=mgr.id,
                        created_at=start_utc,
                    )
                )
                b1 = opening - 6000
                db.add(
                    CanteenTransaction(
                        user_id=u.id,
                        delta_paise=-6000,
                        previous_balance_paise=opening,
                        balance_after_paise=b1,
                        tx_type="canteen_scan",
                        note="Lunch thali counter scan",
                        actor_label=mgr_label,
                        performed_by=mgr.id,
                        created_at=start_utc + timedelta(days=2, hours=5),
                    )
                )
                b2 = b1 - 8000
                db.add(
                    CanteenTransaction(
                        user_id=u.id,
                        delta_paise=-8000,
                        previous_balance_paise=b1,
                        balance_after_paise=b2,
                        tx_type="canteen_scan",
                        note="Snacks & dinner combo scan",
                        actor_label=mgr_label,
                        performed_by=mgr.id,
                        created_at=start_utc + timedelta(days=5, hours=10),
                    )
                )
        if u.role == "student" and not sid.endswith("DEMO-01"):
            hostel_users.append(u)
        elif u.role == "day_scholar" and not sid.endswith("DEMO-01"):
            scholar_users.append(u)

    # 2. Seed 15 kitchen ingredients stocked for 7 days + transaction history
    created_ings = 0
    existing_ings = {i.name.lower(): i for i in db.execute(select(Ingredient)).scalars().all()}
    for spec in SEVEN_DAY_INVENTORY:
        name = str(spec["name"])
        if name.lower() in existing_ings:
            continue
        final_stock = Decimal(str(spec["stock"])).quantize(Decimal("0.01"))
        consumed = Decimal(str(spec["consumed"])).quantize(Decimal("0.01"))
        wastage = Decimal(str(spec["wastage"])).quantize(Decimal("0.01"))
        initial_purchase = final_stock + consumed + wastage
        ing = Ingredient(
            name=name,
            category=str(spec["category"]),
            unit=str(spec["unit"]),
            current_stock=final_stock,
            reorder_level=Decimal(str(spec["reorder"])).quantize(Decimal("0.01")),
            per_plate_qty=Decimal(str(spec["per_plate"])).quantize(Decimal("0.0001")),
            unit_cost_paise=int(spec["cost"]),
            supplier_name=str(spec["supplier"]),
            supplier_phone=str(spec["phone"]),
            expiry_date=today + timedelta(days=int(spec["expiry_days"])),
            updated_at=now_utc,
        )
        db.add(ing)
        db.flush()
        created_ings += 1
        db.add(
            InventoryTransaction(
                ingredient_id=ing.id,
                delta_qty=initial_purchase,
                stock_after=initial_purchase,
                tx_type="purchase",
                unit_cost_paise=int(spec["cost"]),
                note=f"7-day stock purchase from {spec['supplier']}",
                actor_label=mgr_label,
                created_at=start_utc,
            )
        )
        after_consume = initial_purchase - consumed
        if consumed > 0:
            db.add(
                InventoryTransaction(
                    ingredient_id=ing.id,
                    delta_qty=-consumed,
                    stock_after=after_consume,
                    tx_type="consumption",
                    note="Weekly kitchen cooking consumption",
                    actor_label=mgr_label,
                    created_at=now_utc - timedelta(days=1, hours=2),
                )
            )
        if wastage > 0:
            db.add(
                InventoryTransaction(
                    ingredient_id=ing.id,
                    delta_qty=-wastage,
                    stock_after=final_stock,
                    tx_type="wastage",
                    note="Trimming & spoilage log during prep",
                    actor_label=mgr_label,
                    created_at=now_utc - timedelta(hours=14),
                )
            )

    # 3. Meals (past 6 days + next 7 days)
    meal_map = _ensure_meals_window(db, today)
    past_meals = [m for m in meal_map.values() if ensure_utc(m.ends_at) < now_utc]
    past_meals.sort(key=lambda m: (m.meal_date, m.starts_at))
    upcoming_open_meals = [m for m in meal_map.values() if ensure_utc(m.cutoff_at) > now_utc]
    upcoming_open_meals.sort(key=lambda m: (m.meal_date, m.starts_at))

    # 4. Attendance, preferences, skip credits & waste logs for seeded BCA25/BCS25/BBA25 hostel students
    created_checkins = 0
    created_ratings = 0
    existing_pref_pairs = set(
        db.execute(select(MealPreference.user_id, MealPreference.meal_id)).all()
    )
    existing_ci_pairs = set(
        db.execute(
            select(MealCheckin.user_id, MealCheckin.meal_id).where(MealCheckin.user_id.is_not(None))
        ).all()
    )
    existing_waste_mids = set(db.execute(select(WasteLog.meal_id)).scalars().all())
    existing_rating_pairs = set(db.execute(select(MealRating.user_id, MealRating.meal_id)).all())

    balances: dict[int, int] = {}
    for u in hostel_users:
        bal = db.execute(
            select(func.coalesce(func.sum(CreditLedger.delta_paise), 0)).where(CreditLedger.user_id == u.id)
        ).scalar_one()
        balances[u.id] = int(bal)

    skip_reasons = ("going_home", "eating_out", "fasting", "exam_study", "late_class_lab")
    for m in past_meals:
        if ensure_utc(m.starts_at) < start_utc:
            continue
        ate_this_meal = 0
        for u in hostel_users:
            if (u.id, m.id) in existing_pref_pairs:
                continue
            roll = rng.random()
            if roll < 0.14:
                # Skipped before cutoff with real ledger credit
                db.add(
                    MealPreference(
                        user_id=u.id,
                        meal_id=m.id,
                        status="skipped",
                        skip_reason=rng.choice(skip_reasons),
                        skip_note="Opted out before cutoff",
                        updated_at=ensure_utc(m.cutoff_at) - timedelta(hours=1),
                    )
                )
                prev_b = balances[u.id]
                new_b = prev_b + int(m.credit_value_paise)
                balances[u.id] = new_b
                db.add(
                    CreditLedger(
                        user_id=u.id,
                        meal_id=m.id,
                        delta_paise=int(m.credit_value_paise),
                        tx_type="opt_out_credit",
                        note=f"Skip credit for {m.meal_date} {m.meal_type}",
                        actor_label="Student",
                        previous_balance_paise=prev_b,
                        new_balance_paise=new_b,
                        created_at=ensure_utc(m.cutoff_at) - timedelta(hours=1),
                    )
                )
            elif roll < 0.90:
                # Confirmed eating + verified check-in
                db.add(
                    MealPreference(
                        user_id=u.id,
                        meal_id=m.id,
                        status="eating",
                        updated_at=ensure_utc(m.cutoff_at) - timedelta(hours=2),
                    )
                )
                if (u.id, m.id) not in existing_ci_pairs:
                    ci_time = ensure_utc(m.starts_at) + timedelta(minutes=rng.randint(8, 52))
                    if ci_time > now_utc:
                        ci_time = now_utc - timedelta(minutes=5)
                    db.add(
                        MealCheckin(
                            meal_id=m.id,
                            user_id=u.id,
                            checkin_type="student",
                            checked_in_at=ci_time,
                        )
                    )
                    existing_ci_pairs.add((u.id, m.id))
                    created_checkins += 1
                    ate_this_meal += 1

                    # Seed ~20% anonymous post-checkin meal ratings
                    if created_ratings < 22 and (u.id, m.id) not in existing_rating_pairs and rng.random() < 0.16:
                        score = rng.choices([5, 4, 3], weights=[45, 40, 15])[0]
                        db.add(
                            MealRating(
                                user_id=u.id,
                                meal_id=m.id,
                                rating=score,
                                taste=min(5, max(3, score + rng.choice([-1, 0, 0]))),
                                quality=score,
                                quantity=min(5, max(3, score + rng.choice([0, 1]))),
                                temperature=min(5, max(3, score + rng.choice([-1, 0]))),
                                hygiene=min(5, max(4, score)),
                                menu_preference=score,
                                comment=RATING_COMMENTS[created_ratings % len(RATING_COMMENTS)],
                                created_at=ci_time + timedelta(minutes=25),
                            )
                        )
                        existing_rating_pairs.add((u.id, m.id))
                        created_ratings += 1
            else:
                # No-show (default eating, never scanned)
                db.add(
                    MealPreference(
                        user_id=u.id,
                        meal_id=m.id,
                        status="eating",
                        updated_at=ensure_utc(m.cutoff_at) - timedelta(hours=3),
                    )
                )
            existing_pref_pairs.add((u.id, m.id))

        # Seed realistic waste log on past dinner/lunch slots
        if m.id not in existing_waste_mids and m.meal_type in ("lunch", "dinner") and ate_this_meal > 0:
            cooked = Decimal(str(round(ate_this_meal * 0.48 + rng.uniform(0.8, 2.2), 2))).quantize(Decimal("0.01"))
            leftover = Decimal(str(round(rng.uniform(0.4, 1.8), 2))).quantize(Decimal("0.01"))
            db.add(
                WasteLog(
                    meal_id=m.id,
                    cooked_kg=cooked,
                    leftover_kg=leftover,
                    notes=f"Auto-tracked batch log for {m.meal_date} {m.meal_type}",
                    logged_by=mgr.id,
                    created_at=ensure_utc(m.ends_at) + timedelta(minutes=20),
                )
            )
            existing_waste_mids.add(m.id)

    # Upcoming skips for realism (2 hostel students going home / eating out on upcoming meals)
    for m in upcoming_open_meals[:4]:
        for idx, u in enumerate(hostel_users[:3]):
            if (u.id, m.id) in existing_pref_pairs:
                continue
            if (m.id + idx) % 4 == 0:
                db.add(
                    MealPreference(
                        user_id=u.id,
                        meal_id=m.id,
                        status="skipped",
                        skip_reason="going_home",
                        skip_note="Weekend trip",
                        updated_at=now_utc - timedelta(hours=1),
                    )
                )
                prev_b = balances[u.id]
                new_b = prev_b + int(m.credit_value_paise)
                balances[u.id] = new_b
                db.add(
                    CreditLedger(
                        user_id=u.id,
                        meal_id=m.id,
                        delta_paise=int(m.credit_value_paise),
                        tx_type="opt_out_credit",
                        note=f"Skip credit for {m.meal_date} {m.meal_type}",
                        actor_label="Student",
                        previous_balance_paise=prev_b,
                        new_balance_paise=new_b,
                        created_at=now_utc - timedelta(hours=1),
                    )
                )
            else:
                db.add(
                    MealPreference(
                        user_id=u.id,
                        meal_id=m.id,
                        status="eating",
                        updated_at=now_utc - timedelta(hours=1),
                    )
                )
            existing_pref_pairs.add((u.id, m.id))

    # 5. Realistic Guest Pass, Meal Transfer & Day Scholar Shared Pass (all unique 4-digit codes!)
    if db.execute(select(func.count(GuestPass.id))).scalar_one() == 0 and upcoming_open_meals and hostel_users:
        gp_meal = upcoming_open_meals[0]
        owner = hostel_users[0]
        gp_code = issue_unique_pass_code(db, pass_kind="guest_pass", user_id=owner.id, meal_id=gp_meal.id, now_utc=now_utc).code
        db.add(
            GuestPass(
                host_user_id=owner.id,
                meal_id=gp_meal.id,
                guest_name="Kiran Mohanty (Visiting Parent)",
                pass_code=gp_code,
                status="active",
                created_at=now_utc - timedelta(hours=2),
            )
        )
        prev_b = balances[owner.id]
        new_b = prev_b - int(gp_meal.guest_price_paise)
        balances[owner.id] = new_b
        db.add(
            CreditLedger(
                user_id=owner.id,
                meal_id=gp_meal.id,
                delta_paise=-int(gp_meal.guest_price_paise),
                tx_type="guest_pass_debit",
                note=f"Guest pass {gp_code} ({gp_meal.meal_date} {gp_meal.meal_type})",
                actor_label="Student",
                previous_balance_paise=prev_b,
                new_balance_paise=new_b,
                created_at=now_utc - timedelta(hours=2),
            )
        )

    if db.execute(select(func.count(MealTransfer.id))).scalar_one() == 0 and len(upcoming_open_meals) >= 2 and len(hostel_users) >= 2:
        tr_meal = upcoming_open_meals[0]
        tr_code = issue_unique_pass_code(db, pass_kind="meal_transfer", user_id=hostel_users[1].id, meal_id=tr_meal.id, now_utc=now_utc).code
        db.add(
            MealTransfer(
                meal_id=tr_meal.id,
                from_user_id=hostel_users[1].id,
                to_user_id=hostel_users[2].id,
                transfer_code=tr_code,
                purpose="friend_eating",
                note="Lab viva ran late, enjoy my plate!",
                status="active",
                created_at=now_utc - timedelta(minutes=40),
            )
        )

    if db.execute(select(func.count(CanteenSharedPass.id))).scalar_one() == 0 and scholar_users:
        sh_owner = scholar_users[0]
        sh_code = issue_unique_pass_code(db, pass_kind="canteen_share", user_id=sh_owner.id, now_utc=now_utc).code
        db.add(
            CanteenSharedPass(
                owner_user_id=sh_owner.id,
                share_code=sh_code,
                recipient_label="Project Teammate",
                max_amount_paise=8000,
                spent_paise=0,
                single_use=True,
                expires_at=now_utc + timedelta(hours=18),
                status="active",
                created_at=now_utc - timedelta(minutes=30),
            )
        )

    # 6. Dish Polls (1 live open + 2 closed history with realistic votes)
    if db.execute(select(func.count(MealPoll.id))).scalar_one() == 0 and len(hostel_users) >= 6:
        # Closed poll 1
        d1 = today - timedelta(days=2)
        p1 = MealPoll(
            meal_date=d1,
            meal_type="snacks",
            title=f"{d1.strftime('%a, %d %b')} · Evening Snacks Choice",
            opens_at=now_utc - timedelta(days=3, hours=6),
            closes_at=now_utc - timedelta(days=2, hours=10),
            status="closed",
            auto_closed=True,
            auto_apply_winner=True,
            applied_to_menu=True,
            closed_early=False,
            poll_kind="flex",
            is_flex_slot=True,
            created_at=now_utc - timedelta(days=3, hours=7),
        )
        db.add(p1)
        db.flush()
        p1_opts = [
            MealPollOption(poll_id=p1.id, label="Grilled Paneer Sandwich", diet_tag="veg"),
            MealPollOption(poll_id=p1.id, label="Light Bara & Ghuguni", diet_tag="veg"),
            MealPollOption(poll_id=p1.id, label="Peri-Peri Makhana Bowl", diet_tag="veg"),
        ]
        db.add_all(p1_opts)
        db.flush()
        p1.winning_option_id = p1_opts[0].id
        for idx, u in enumerate(hostel_users[:8]):
            opt = p1_opts[0] if idx < 5 else (p1_opts[1] if idx < 7 else p1_opts[2])
            db.add(MealPollVote(poll_id=p1.id, option_id=opt.id, user_id=u.id, created_at=now_utc - timedelta(days=3), updated_at=now_utc - timedelta(days=3)))

        # Closed poll 2
        d2 = today - timedelta(days=1)
        p2 = MealPoll(
            meal_date=d2,
            meal_type="dinner",
            title=f"{d2.strftime('%a, %d %b')} · Dinner Choice",
            opens_at=now_utc - timedelta(days=2, hours=6),
            closes_at=now_utc - timedelta(days=1, hours=12),
            status="closed",
            auto_closed=True,
            auto_apply_winner=True,
            applied_to_menu=True,
            closed_early=False,
            poll_kind="slot",
            is_flex_slot=False,
            created_at=now_utc - timedelta(days=2, hours=7),
        )
        db.add(p2)
        db.flush()
        p2_opts = [
            MealPollOption(poll_id=p2.id, label="Kadai Paneer & Phulka", diet_tag="veg"),
            MealPollOption(poll_id=p2.id, label="Chole Masala & Jeera Rice", diet_tag="veg"),
            MealPollOption(poll_id=p2.id, label="Egg Tadka & Roti", diet_tag="egg"),
        ]
        db.add_all(p2_opts)
        db.flush()
        p2.winning_option_id = p2_opts[0].id
        for idx, u in enumerate(hostel_users[:9]):
            opt = p2_opts[0] if idx < 4 else (p2_opts[2] if idx < 7 else p2_opts[1])
            db.add(MealPollVote(poll_id=p2.id, option_id=opt.id, user_id=u.id, created_at=now_utc - timedelta(days=2), updated_at=now_utc - timedelta(days=2)))

        # Live open poll for upcoming Sunday Special Dinner (or today+2)
        d_live = today + timedelta(days=2)
        p_live = MealPoll(
            meal_date=d_live,
            meal_type="dinner",
            title=f"{d_live.strftime('%a, %d %b')} · Weekend Special Dinner",
            opens_at=now_utc - timedelta(hours=3),
            closes_at=now_utc + timedelta(hours=36),
            status="open",
            auto_closed=False,
            auto_apply_winner=True,
            applied_to_menu=False,
            closed_early=False,
            poll_kind="flex",
            is_flex_slot=True,
            created_at=now_utc - timedelta(hours=3),
        )
        db.add(p_live)
        db.flush()
        pl_opts = [
            MealPollOption(poll_id=p_live.id, label="Paneer Dum Biryani & Raita", diet_tag="veg"),
            MealPollOption(poll_id=p_live.id, label="Chicken / Veg Fried Rice Combo", diet_tag="non_veg"),
            MealPollOption(poll_id=p_live.id, label="Butter Phulka & Malai Kofta", diet_tag="veg"),
        ]
        db.add_all(pl_opts)
        db.flush()
        for idx, u in enumerate(hostel_users[:6]):
            opt = pl_opts[idx % 3]
            db.add(MealPollVote(poll_id=p_live.id, option_id=opt.id, user_id=u.id, created_at=now_utc - timedelta(hours=1), updated_at=now_utc - timedelta(hours=1)))

    # 7. Special Requests (1 pending review, 1 preparing)
    if db.execute(select(func.count(SpecialMealRequest.id))).scalar_one() == 0 and len(hostel_users) >= 2:
        db.add(
            SpecialMealRequest(
                student_id=hostel_users[0].id,
                dish_name="Moong Khichdi (Light Sick Diet)",
                meal_date=today + timedelta(days=1),
                meal_type="dinner",
                notes="Less oil, no chilli please.",
                status="pending_approval",
                created_at=now_utc - timedelta(hours=4),
                updated_at=now_utc - timedelta(hours=4),
            )
        )
        db.add(
            SpecialMealRequest(
                student_id=hostel_users[3].id,
                dish_name="Extra Paneer Bhurji Bowl",
                meal_date=today,
                meal_type="dinner",
                notes="High-protein add-on",
                status="preparing",
                price_paise=4500,
                manager_note="Approved and queued for evening prep.",
                created_at=now_utc - timedelta(hours=8),
                decided_at=now_utc - timedelta(hours=6),
                paid_at=now_utc - timedelta(hours=5),
                updated_at=now_utc - timedelta(hours=2),
            )
        )

    # 8. Wallet Top-Ups (2 approved historical, 1 pending UPI for manager review)
    if db.execute(select(func.count(WalletTopupRequest.id))).scalar_one() == 0 and len(hostel_users) >= 2 and scholar_users:
        db.add(
            WalletTopupRequest(
                student_id=hostel_users[1].id,
                amount_paise=30000,
                payment_method="upi",
                reference_note="436019827341",
                status="approved",
                reviewed_by=mgr.id,
                created_at=now_utc - timedelta(days=3),
                reviewed_at=now_utc - timedelta(days=3) + timedelta(hours=1),
            )
        )
        db.add(
            WalletTopupRequest(
                student_id=scholar_users[1].id,
                amount_paise=50000,
                payment_method="upi",
                reference_note="436108294512",
                status="approved",
                reviewed_by=mgr.id,
                created_at=now_utc - timedelta(days=2),
                reviewed_at=now_utc - timedelta(days=2) + timedelta(minutes=45),
            )
        )
        db.add(
            WalletTopupRequest(
                student_id=hostel_users[2].id,
                amount_paise=20000,
                payment_method="upi",
                reference_note="436284910235",
                status="pending",
                created_at=now_utc - timedelta(minutes=35),
            )
        )

    # 9. Complaints & Care Requests (no sensitive medical info — general mess feedback)
    if db.execute(select(func.count(Complaint.id))).scalar_one() == 0 and len(hostel_users) >= 4:
        db.add(
            Complaint(
                student_id=hostel_users[0].id,
                category="food_quality",
                severity="normal",
                title="Evening tea sweetness too high",
                description="Masala chai served on Tuesday evening was sweeter than usual.",
                status="resolved",
                manager_response="Sugar ratio reduced by 20% and separate sugar jar placed at the counter.",
                resolution_rating=5,
                created_at=now_utc - timedelta(days=3),
                updated_at=now_utc - timedelta(days=2),
                resolved_at=now_utc - timedelta(days=2),
            )
        )
        db.add(
            Complaint(
                student_id=hostel_users[2].id,
                category="quantity",
                severity="high",
                title="Raita ran low after 9:15 pm dinner",
                description="Late batch diners had to wait 10 minutes for a fresh curd raita tray.",
                status="in_review",
                manager_response="Increasing buffer raita batch by 3 L on Rajma and Pulao nights.",
                created_at=now_utc - timedelta(days=1, hours=4),
                updated_at=now_utc - timedelta(hours=10),
            )
        )
        db.add(
            Complaint(
                student_id=hostel_users[3].id,
                category="hygiene",
                severity="normal",
                title="Drinking water glass rack needs quicker refill",
                description="Steel glasses were out near Gate 1 during peak 1:15 pm lunch rush.",
                status="open",
                created_at=now_utc - timedelta(hours=5),
                updated_at=now_utc - timedelta(hours=5),
            )
        )

    if db.execute(select(func.count(MissedMealCareRequest.id))).scalar_one() == 0 and hostel_users:
        db.add(
            MissedMealCareRequest(
                student_id=hostel_users[4].id,
                request_kind="late_arrival_valid",
                reason="Returned late from inter-college coding lab session.",
                needs_backup_food=True,
                needs_medical_assistance=False,
                status="approved_fulfilled",
                manager_response="Packed warm backup dinner box kept at Gate 1.",
                created_at=now_utc - timedelta(days=2, hours=2),
                updated_at=now_utc - timedelta(days=2, hours=1),
                resolved_at=now_utc - timedelta(days=2, hours=1),
            )
        )

    # 10. Food Donation / Surplus Alert (1 completed NGO handover)
    if db.execute(select(func.count(SurplusAlert.id))).scalar_one() == 0 and past_meals:
        sm = next((m for m in reversed(past_meals) if m.meal_type == "dinner"), past_meals[-1])
        db.add(
            SurplusAlert(
                meal_id=sm.id,
                created_by=mgr.id,
                target_group="ngo_volunteers",
                available_plates=9,
                contact_name="Campus Rescue Volunteer (Demo)",
                contact_phone="+91 90000 90009",
                pickup_note="Dining Hall Gate 1 · sealed stainless containers",
                food_safety_checked=True,
                handover_note="Verified warm & sealed; handed over within 35 min of closing.",
                status="distributed",
                created_at=ensure_utc(sm.ends_at) - timedelta(minutes=20),
                updated_at=ensure_utc(sm.ends_at) + timedelta(minutes=25),
            )
        )

    # 11. Kitchen Hygiene Logs (5 days: 4 passed, 1 attention needed)
    if db.execute(select(func.count(HygieneLog.id))).scalar_one() == 0:
        for offset in range(4, -1, -1):
            hd = today - timedelta(days=offset)
            flagged = offset == 1
            db.add(
                HygieneLog(
                    log_date=hd,
                    shift="morning",
                    inspector_name="Mess Supervisor (Demo)",
                    kitchen_clean=True,
                    water_tested=True,
                    utensils_sanitized=True,
                    staff_gloves_caps=True,
                    storage_temp_ok=not flagged,
                    pest_control_ok=True,
                    waste_segregated=True,
                    allergen_checked=True,
                    storage_temp_c=6.8 if flagged else 3.8,
                    prep_completed_at="07:15 AM IST",
                    notes=(
                        "Dairy chiller drifted to 6.8°C; thermostat reset & re-verified at 3.9°C."
                        if flagged
                        else "All 8 hygiene checks passed before morning breakfast service."
                    ),
                    status="attention_needed" if flagged else "passed",
                    created_at=datetime.combine(hd, time(7, 25), tzinfo=IST).astimezone(timezone.utc),
                )
            )

    # 12. Clean Notifications + Audit Logs (if none yet for seeded events)
    existing_mgr_notifs = db.execute(select(func.count(Notification.id)).where(Notification.user_id == mgr.id)).scalar_one()
    if existing_mgr_notifs == 0:
        db.add_all([
            Notification(
                user_id=mgr.id,
                notif_type="wallet_topup_request",
                title="Pending UPI Top-Up: ₹200.00",
                message="BCA25-07 submitted a UPI top-up request waiting for review.",
                is_read=False,
                created_at=now_utc - timedelta(minutes=35),
            ),
            Notification(
                user_id=mgr.id,
                notif_type="inventory_low_stock",
                title="Low Stock: Seasonal Vegetables & Paneer",
                message="2 kitchen pantry items are below reorder level — check Smart Procurement.",
                is_read=False,
                created_at=now_utc - timedelta(hours=3),
            ),
        ])

    if db.execute(select(func.count(AdminAuditLog.id))).scalar_one() == 0:
        db.add_all([
            AdminAuditLog(
                actor_user_id=mgr.id,
                actor_label=mgr_label,
                action="inventory_purchase",
                target_type="ingredient",
                summary="Logged 7-day stock purchase across 15 kitchen pantry ingredients.",
                created_at=start_utc,
            ),
            AdminAuditLog(
                actor_user_id=mgr.id,
                actor_label=mgr_label,
                action="hygiene_log",
                target_type="hygiene",
                summary="Recorded daily morning food-safety & chiller temperature inspection.",
                created_at=now_utc - timedelta(hours=1),
            ),
        ])

    db.flush()
    db.commit()

    # 13. Auto-sync monthly bills for all students & day scholars
    cur_m = current_ist_month(now_utc)
    synced = sync_all_monthly_bills(db, cur_m, now_utc=now_utc)

    return {
        "created_users": created_users,
        "total_users": db.execute(select(func.count(User.id))).scalar_one(),
        "created_ingredients": created_ings,
        "total_ingredients": db.execute(select(func.count(Ingredient.id))).scalar_one(),
        "created_checkins": created_checkins,
        "created_ratings": created_ratings,
        "synced_bills": len(synced),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Seed realistic privacy-safe campus data into PlateWise.")
    parser.add_argument("--database-url", default=None, help="Explicit DB URL.")
    parser.add_argument("--env-file", default=None, help="Optional dotenv file.")
    parser.add_argument("--yes", action="store_true", help="Confirm writing realistic seed records.")
    args = parser.parse_args()

    if args.env_file:
        _load_env_file_if_present(Path(args.env_file))

    raw_url = (
        args.database_url
        or os.getenv("DATABASE_URL")
        or os.getenv("POSTGRES_URL")
        or DEFAULT_DATABASE_URL
    )
    print(f"Target database: {_describe_target(raw_url)}")

    eng = create_db_engine(raw_url)
    try:
        init_db(eng)
        if not args.yes:
            print(
                f"DRY RUN — would add up to {len(REFERENCE_USERS)} BCA25/BCS25/BBA25 reference users, "
                f"{len(SEVEN_DAY_INVENTORY)} 7-day pantry ingredients, check-ins, polls, ratings, hygiene logs, "
                "and synced monthly bills without deleting any existing accounts.\n"
                "Re-run with `--yes` to apply."
            )
            return 0

        SessionLocal = sessionmaker(bind=eng, autoflush=False, autocommit=False, expire_on_commit=False)
        with SessionLocal() as db:
            stats = seed_realistic_campus(db, datetime.now(timezone.utc))
        print(f"Realistic campus seed COMPLETE: {stats}")
        return 0
    finally:
        eng.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
