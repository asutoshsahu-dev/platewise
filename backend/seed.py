"""Idempotent seed script populating demo accounts, 20 students, 14 days history, and upcoming meals."""

from __future__ import annotations

import random
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal

from app.auth import get_or_create_demo_user, hash_password
from app.database import SessionLocal, init_db
from app.models import (
    Complaint,
    CreditLedger,
    EscalationSettings,
    GuestPass,
    Meal,
    MealCheckin,
    MealPoll,
    MealPollOption,
    MealPollVote,
    MealPreference,
    MissedMealCareRequest,
    Notification,
    SpecialMealRequest,
    User,
    WalletTopupRequest,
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
                    occasion_tag = "none"
                    occasion_label = None
                    dietary_options = None
                    if offset == 1 and meal_type == "lunch":
                        occasion_tag = "hindu_festival"
                        occasion_label = "Festive Sattvic Special"
                        dietary_options = "Veg · Jain · Sattvic"
                    elif offset == 2 and meal_type == "dinner":
                        occasion_tag = "islamic_eid_ramadan"
                        occasion_label = "Eid Special — Sheer Khurma & Biryani"
                        dietary_options = "Halal · Veg Option"
                    elif offset == 3 and meal_type == "dinner":
                        occasion_tag = "christian_festival"
                        occasion_label = "Christmas Special — Plum Cake & Feast"
                        dietary_options = "Veg · Eggetarian · Halal"
                    elif offset == 5 and meal_type == "lunch":
                        occasion_tag = "sikh_gurpurab"
                        occasion_label = "Gurpurab Langar-Style Thali"
                        dietary_options = "Veg · Community Meal"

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
                        occasion_tag=occasion_tag,
                        occasion_label=occasion_label,
                        dietary_options=dietary_options,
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
                                    skip_reason=rng.choice(
                                        [
                                            "going_home",
                                            "eating_out",
                                            "exam_study",
                                            "late_class_lab",
                                            "unwell_sick",
                                            "menu_preference",
                                        ]
                                    ),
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

        # Seed 1 open daily poll (tomorrow lunch) with realistic votes + notifications.
        tomorrow = today + timedelta(days=1)
        existing_poll = db.execute(
            select(MealPoll).where(MealPoll.meal_date == tomorrow, MealPoll.meal_type == "lunch")
        ).scalar_one_or_none()
        if existing_poll is None:
            poll = MealPoll(
                meal_date=tomorrow,
                meal_type="lunch",
                title="Choose tomorrow's special lunch menu",
                created_by=demo_manager.id,
                closes_at=now + timedelta(hours=18),
                status="open",
                created_at=now - timedelta(hours=2),
            )
            db.add(poll)
            db.flush()
            opt_labels = [
                "Hyderabadi Veg Biryani, Raita & Gulab Jamun",
                "Chole Bhature, Green Salad & Lassi",
                "Paneer Butter Masala, Butter Naan & Dal Fry",
            ]
            opts = [MealPollOption(poll_id=poll.id, label=lbl) for lbl in opt_labels]
            db.add_all(opts)
            db.flush()
            # Give 12 sample student votes across the 3 options (skip demo_student so they can vote).
            for idx, voter in enumerate(students[1:13]):
                choice = opts[0] if idx < 6 else (opts[2] if idx < 10 else opts[1])
                db.add(
                    MealPollVote(
                        poll_id=poll.id,
                        option_id=choice.id,
                        user_id=voter.id,
                        created_at=now - timedelta(minutes=90 - idx * 4),
                        updated_at=now - timedelta(minutes=90 - idx * 4),
                    )
                )
            db.add(
                Notification(
                    user_id=demo_student.id,
                    notif_type="poll_opened",
                    title=f"Vote for Lunch ({tomorrow.isoformat()})",
                    message="Choose tomorrow's special lunch menu before voting closes.",
                    is_read=False,
                    related_id=poll.id,
                    created_at=now - timedelta(hours=2),
                )
            )

        # Seed 2 sample special meal requests:
        # 1) awaiting_payment for demo_student (₹80.00, covered by demo ₹120.00 balance)
        # 2) paid for student01 (₹75.00) so manager can test Prepare or Not Prepared + Refund
        existing_req = db.execute(select(SpecialMealRequest.id).limit(1)).scalar_one_or_none()
        if existing_req is None:
            sr_demo = SpecialMealRequest(
                student_id=demo_student.id,
                dish_name="Masala Cheese Maggi",
                meal_date=tomorrow,
                meal_type="snacks",
                notes="Extra spicy with corn if possible.",
                status="awaiting_payment",
                price_paise=8000,
                manager_note="Available for evening snacks! Pay to confirm.",
                created_at=now - timedelta(hours=3),
                decided_at=now - timedelta(hours=1),
                updated_at=now - timedelta(hours=1),
            )
            db.add(sr_demo)
            db.flush()
            db.add(
                Notification(
                    user_id=demo_student.id,
                    notif_type="special_request_accepted",
                    title="Approved: Masala Cheese Maggi",
                    message="Manager accepted your request! Please pay ₹80.00 from your wallet so the kitchen starts preparation.",
                    is_read=False,
                    related_id=sr_demo.id,
                    created_at=now - timedelta(hours=1),
                )
            )

            other_student = students[1]
            # Ensure other_student has credit to back the paid request (ledger invariant >= 0).
            db.add(
                CreditLedger(
                    user_id=other_student.id,
                    meal_id=None,
                    delta_paise=9000,
                    tx_type="opt_out_credit",
                    note="Seeded meal rebate credits",
                    created_at=now - timedelta(days=2),
                )
            )
            sr_paid = SpecialMealRequest(
                student_id=other_student.id,
                dish_name="Paneer Tikka Roll",
                meal_date=tomorrow,
                meal_type="dinner",
                notes="Less oil, extra mint chutney.",
                status="paid",
                price_paise=7500,
                manager_note="Confirmed after payment.",
                created_at=now - timedelta(hours=4),
                decided_at=now - timedelta(hours=2),
                paid_at=now - timedelta(minutes=45),
                updated_at=now - timedelta(minutes=45),
            )
            db.add(sr_paid)
            db.flush()
            db.add(
                CreditLedger(
                    user_id=other_student.id,
                    meal_id=None,
                    delta_paise=-7500,
                    tx_type="special_request_debit",
                    note=f"Special request #{sr_paid.id} for Paneer Tikka Roll",
                    created_at=now - timedelta(minutes=45),
                )
            )
            db.add(
                Notification(
                    user_id=demo_manager.id,
                    notif_type="special_request_paid",
                    title="Paid: Paneer Tikka Roll",
                    message=f"{other_student.name} paid ₹75.00 for Paneer Tikka Roll. Ready to prepare.",
                    is_read=False,
                    related_id=sr_paid.id,
                    created_at=now - timedelta(minutes=45),
                )
            )

        # Ensure default Chief Warden / FS&CW Odisha escalation settings row exists.
        if db.get(EscalationSettings, 1) is None:
            db.add(
                EscalationSettings(
                    id=1,
                    chief_warden_name="College Chief Warden",
                    chief_warden_phone=None,
                    chief_warden_email=None,
                    campus_doctor_name="Campus Emergency Doctor",
                    campus_doctor_phone=None,
                    campus_doctor_email=None,
                    infirmary_location=None,
                    portal_name="Food Supplies & Consumer Welfare Department (FS&CW), Government of Odisha",
                    portal_url="https://food.odisha.gov.in",
                    escalation_hours=24,
                    updated_at=now,
                )
            )

        # Seed 1 unresolved sample complaint (26 hours old) to showcase escalation path.
        if db.execute(select(Complaint.id).limit(1)).scalar_one_or_none() is None:
            sample_complaint = Complaint(
                student_id=demo_student.id,
                meal_id=None,
                category="hygiene",
                severity="high",
                title="Drinking water cooler near dining hall needs cleaning",
                description="The stainless steel water cooler next to counter 2 has not been cleaned since yesterday morning and tastes stale.",
                status="open",
                created_at=now - timedelta(hours=26),
                updated_at=now - timedelta(hours=26),
            )
            db.add(sample_complaint)
            db.flush()
            db.add(
                Notification(
                    user_id=demo_manager.id,
                    notif_type="complaint_created",
                    title="New High Complaint: Drinking water cooler near dining hall needs cleaning",
                    message="Demo Student reported a hygiene issue.",
                    is_read=False,
                    related_id=sample_complaint.id,
                    created_at=now - timedelta(hours=26),
                )
            )

        # Seed 1 sample missed-meal care request for demo student.
        if db.execute(select(MissedMealCareRequest.id).limit(1)).scalar_one_or_none() is None:
            care = MissedMealCareRequest(
                student_id=demo_student.id,
                meal_id=None,
                request_kind="sick_care_meal",
                reason="Mild fever after evening lab; stayed opted-in and missed counter hours. Requesting plain khichdi and ORS/infirmary check.",
                needs_backup_food=True,
                needs_medical_assistance=True,
                status="pending",
                created_at=now - timedelta(minutes=30),
                updated_at=now - timedelta(minutes=30),
            )
            db.add(care)
            db.flush()
            db.add(
                Notification(
                    user_id=demo_manager.id,
                    notif_type="care_request_created",
                    title="URGENT Medical/Care: Demo Student",
                    message="Demo Student submitted a sick care meal request with infirmary referral requested.",
                    is_read=False,
                    related_id=care.id,
                    created_at=now - timedelta(minutes=30),
                )
            )

        # Seed 1 sample pending wallet top-up request so managers can review immediately.
        if db.execute(select(WalletTopupRequest.id).limit(1)).scalar_one_or_none() is None:
            topup = WalletTopupRequest(
                student_id=students[1].id,
                amount_paise=25000,
                payment_method="upi",
                reference_note="UPI-DEMO-REF-9042",
                status="pending",
                created_at=now - timedelta(minutes=20),
            )
            db.add(topup)
            db.flush()
            db.add(
                Notification(
                    user_id=demo_manager.id,
                    notif_type="wallet_topup_requested",
                    title="Wallet Top-Up Request: ₹250.00",
                    message=f"{students[1].name} requested ₹250.00 via UPI (Ref: UPI-DEMO-REF-9042).",
                    is_read=False,
                    related_id=topup.id,
                    created_at=now - timedelta(minutes=20),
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
