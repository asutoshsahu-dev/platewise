"""Idempotent seed script populating demo accounts, 20 students, 14 days history, and upcoming meals."""

from __future__ import annotations

import random
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal

from app.auth import get_or_create_demo_user, hash_password
from app.database import SessionLocal, init_db
from app.models import (
    CreditLedger,
    GuestPass,
    Meal,
    MealCheckin,
    MealPreference,
    User,
    WasteLog,
)
from sqlalchemy import select
from sqlalchemy.orm import Session

MEAL_SLOTS = (
    # (meal_type, start_utc_hm, end_utc_hm, cutoff_hours_before_start, credit_paise, guest_paise)
    ("breakfast", (2, 30), (4, 0), 2, 3000, 4500),
    ("lunch", (7, 0), (9, 0), 2, 4500, 6000),
    ("snacks", (11, 30), (12, 30), 2, 2000, 3000),
    ("dinner", (14, 0), (16, 0), 2, 4500, 6000),
)

MENU_CATALOG: dict[str, list[str]] = {
    "breakfast": [
        "Masala Dosa, Sambar, Coconut Chutney, Filter Coffee",
        "Poha, Boiled Egg / Sprouts, Banana, Masala Chai",
        "Aloo Paratha, Curd, Pickle, Ginger Tea",
        "Idli Vada, Sambar, Tomato Chutney, Milk",
    ],
    "lunch": [
        "Paneer Butter Masala, Dal Tadka, 4 Roti, Jeera Rice",
        "Rajma Chawal, Mix Veg, Curd, Papad",
        "Chole Bhature, Green Salad, Boondi Raita",
        "Kadhi Pakora, Aloo Gobhi, Steamed Rice, 4 Roti",
    ],
    "snacks": [
        "Samosa, Mint Chutney, Masala Chai",
        "Veg Puff, Tomato Ketchup, Cold Coffee",
        "Bread Pakora, Tamarind Chutney, Ginger Tea",
        "Corn Chaat, Roasted Peanuts, Lemon Tea",
    ],
    "dinner": [
        "Veg Biryani, Mirchi Ka Salan, Raita, Gulab Jamun",
        "Dal Makhani, Matar Paneer, 4 Butter Roti, Pulao",
        "Egg Curry / Soyabean Curry, Dal Fry, Rice, 4 Roti",
        "Palak Paneer, Yellow Dal, Jeera Rice, Phulka",
    ],
}

STUDENT_NAMES = [
    "Aarav Sharma",
    "Diya Nair",
    "Rohan Verma",
    "Ananya Iyer",
    "Kabir Patel",
    "Sneha Gupta",
    "Vikram Rao",
    "Meera Das",
    "Arjun Mishra",
    "Priya Sen",
    "Karan Joshi",
    "Ishita Bose",
    "Siddharth Kulkarni",
    "Neha Reddy",
    "Aditya Kapoor",
    "Tanvi Deshmukh",
    "Manav Choudhary",
    "Pooja Pillai",
    "Nikhil Jain",
    "Kavya Menon",
]


def _utc_dt(d: date, hm: tuple[int, int]) -> datetime:
    return datetime.combine(d, time(hm[0], hm[1]), tzinfo=timezone.utc)


def seed_database(db: Session | None = None, base_now: datetime | None = None) -> None:
    """Populate realistic PlateWise sample data idempotently."""
    owns_session = db is None
    if db is None:
        init_db()
        db = SessionLocal()

    rng = random.Random(42)
    now = (base_now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    today = now.date()

    try:
        demo_student = get_or_create_demo_user(db, "student")
        demo_manager = get_or_create_demo_user(db, "manager")

        student_password_hash = hash_password("Student@123")
        students: list[User] = [demo_student]
        for idx, name in enumerate(STUDENT_NAMES, start=1):
            email = f"student{idx:02d}@platewise.local"
            user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
            if user is None:
                user = User(
                    name=name,
                    email=email,
                    password_hash=student_password_hash,
                    role="student",
                    hostel_block=f"Block {chr(65 + (idx % 3))}",
                    room_no=f"{100 + idx}",
                    is_demo=False,
                    created_at=now - timedelta(days=30),
                )
                db.add(user)
                db.flush()
            students.append(user)

        # Seed 14 days of past history + today + next 6 days (21 days total).
        demo_skip_count = 0
        for offset in range(-14, 7):
            meal_day = today + timedelta(days=offset)
            day_tag = "normal"
            if offset in (2, 3):
                day_tag = "exam_week"
            elif offset in (-7, 5):
                day_tag = "holiday"

            for slot_idx, (meal_type, start_hm, end_hm, cutoff_h, credit_p, guest_p) in enumerate(
                MEAL_SLOTS
            ):
                meal = db.execute(
                    select(Meal).where(Meal.meal_date == meal_day, Meal.meal_type == meal_type)
                ).scalar_one_or_none()
                if meal is None:
                    starts_at = _utc_dt(meal_day, start_hm)
                    ends_at = _utc_dt(meal_day, end_hm)
                    # Keep at least one of today's upcoming meals open for demo clicks.
                    cutoff_at = starts_at - timedelta(hours=cutoff_h)
                    if offset == 0 and slot_idx == len(MEAL_SLOTS) - 1 and cutoff_at <= now:
                        cutoff_at = now + timedelta(hours=4)
                        starts_at = now + timedelta(hours=5)
                        ends_at = now + timedelta(hours=7)
                    menu_options = MENU_CATALOG[meal_type]
                    menu = menu_options[(meal_day.toordinal() + slot_idx) % len(menu_options)]
                    meal = Meal(
                        meal_date=meal_day,
                        meal_type=meal_type,
                        menu_items=menu,
                        starts_at=starts_at,
                        ends_at=ends_at,
                        cutoff_at=cutoff_at,
                        credit_value_paise=credit_p,
                        guest_price_paise=guest_p,
                        day_tag=day_tag,
                    )
                    db.add(meal)
                    db.flush()

                # Populate historical attendance, preferences, credits, and waste logs.
                if offset < 0:
                    existing_checkin = db.execute(
                        select(MealCheckin.id).where(MealCheckin.meal_id == meal.id).limit(1)
                    ).scalar_one_or_none()
                    if existing_checkin is not None:
                        continue

                    skip_prob = 0.36 if day_tag == "holiday" else (0.14 if day_tag == "exam_week" else 0.18)
                    skipped_users: list[User] = []
                    for stu in students:
                        if stu.id == demo_student.id:
                            if demo_skip_count < 4 and slot_idx in (1, 3):
                                should_skip = True
                                demo_skip_count += 1
                            else:
                                should_skip = False
                        else:
                            should_skip = rng.random() < skip_prob

                        if should_skip:
                            skipped_users.append(stu)
                            db.add(
                                MealPreference(
                                    user_id=stu.id,
                                    meal_id=meal.id,
                                    status="skipped",
                                    updated_at=meal.cutoff_at - timedelta(minutes=rng.randint(15, 180)),
                                )
                            )
                            db.add(
                                CreditLedger(
                                    user_id=stu.id,
                                    meal_id=meal.id,
                                    delta_paise=meal.credit_value_paise,
                                    tx_type="opt_out_credit",
                                    note=f"Opt-out credit for {meal.meal_date} {meal.meal_type}",
                                    created_at=meal.cutoff_at - timedelta(minutes=rng.randint(15, 180)),
                                )
                            )
                        elif rng.random() < 0.90:
                            db.add(
                                MealCheckin(
                                    meal_id=meal.id,
                                    user_id=stu.id,
                                    checkin_type="student",
                                    checked_in_at=meal.starts_at + timedelta(minutes=rng.randint(5, 75)),
                                )
                            )

                    cooked_kg = Decimal(str(round((len(students) - len(skipped_users)) * 0.42 + 1.2, 2)))
                    waste_pct = rng.uniform(0.03, 0.11)
                    leftover_kg = Decimal(str(round(float(cooked_kg) * waste_pct, 2)))
                    db.add(
                        WasteLog(
                            meal_id=meal.id,
                            cooked_kg=cooked_kg,
                            leftover_kg=leftover_kg,
                            notes="Rainy evening" if slot_idx == 3 and rng.random() < 0.2 else None,
                            logged_by=demo_manager.id,
                            created_at=meal.ends_at + timedelta(minutes=25),
                        )
                    )

        # Ensure tomorrow's dinner stays cleanly open and seed 1 sample guest pass if demo has credits.
        future_meal = db.execute(
            select(Meal).where(Meal.meal_date == today + timedelta(days=1), Meal.meal_type == "dinner")
        ).scalar_one_or_none()
        if future_meal is not None:
            existing_gp = db.execute(
                select(GuestPass.id).where(GuestPass.host_user_id == demo_student.id).limit(1)
            ).scalar_one_or_none()
            if existing_gp is None:
                gp = GuestPass(
                    host_user_id=demo_student.id,
                    meal_id=future_meal.id,
                    guest_name="Rohan Verma",
                    pass_code="GP-DEMO-WELCOME-2026",
                    status="active",
                    created_at=now - timedelta(hours=1),
                )
                db.add(gp)
                db.flush()
                db.add(
                    CreditLedger(
                        user_id=demo_student.id,
                        meal_id=future_meal.id,
                        delta_paise=-future_meal.guest_price_paise,
                        tx_type="guest_pass_debit",
                        note=f"Guest pass #{gp.id} for Rohan Verma",
                        created_at=now - timedelta(hours=1),
                    )
                )

        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        if owns_session:
            db.close()


if __name__ == "__main__":
    seed_database()
    print("Seeded PlateWise database successfully.")
