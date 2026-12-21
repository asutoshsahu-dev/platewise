"""Idempotent seed script populating real accounts, 20+ students, 14 days history, and upcoming meals."""

from __future__ import annotations

import os
import random
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import hash_password
from app.database import SessionLocal, init_db
from app.models import (
    CanteenSharedPass,
    CanteenTransaction,
    Complaint,
    CreditLedger,
    EscalationSettings,
    GuestPass,
    Meal,
    MealCheckin,
    MealConfirmationNudge,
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
from app.schedules import (
    MEAL_SLOT_ORDER,
    MEAL_SLOT_SPECS,
    format_ist_time,
    get_meal_window_utc,
    get_poll_window_utc,
    ist_today,
    meal_date_for_poll_day,
)
from app.services.complaints import auto_escalate_overdue_complaints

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


def _get_or_create_user(
    db: Session,
    *,
    email: str,
    name: str,
    student_id: str,
    password_hash: str,
    role: str,
    hostel_block: str | None = None,
    room_no: str | None = None,
    phone: str | None = None,
    canteen_balance_paise: int = 0,
    created_at: datetime,
) -> User:
    user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    if user is None:
        user = User(
            student_id=student_id,
            name=name,
            email=email,
            password_hash=password_hash,
            role=role,
            hostel_block=hostel_block,
            room_no=room_no,
            phone=phone,
            canteen_balance_paise=canteen_balance_paise,
            canteen_frozen=False,
            canteen_qr_version=1,
            created_at=created_at,
        )
        db.add(user)
        db.flush()
        if role == "day_scholar" and canteen_balance_paise > 0:
            db.add(
                CanteenTransaction(
                    user_id=user.id,
                    delta_paise=canteen_balance_paise,
                    balance_after_paise=canteen_balance_paise,
                    tx_type="topup",
                    note="Opening canteen balance",
                    performed_by=user.id,
                    created_at=created_at,
                )
            )
    else:
        if not user.phone and phone:
            user.phone = phone
        if not user.student_id and student_id:
            user.student_id = student_id
    return user


def seed_database(db: Session | None = None, base_now: datetime | None = None) -> None:
    """Populate realistic PlateWise sample data idempotently."""
    owns_session = db is None
    if db is None:
        init_db()
        db = SessionLocal()

    rng = random.Random(42)
    now = (base_now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    today = ist_today(now)

    try:
        admin_email = os.getenv("PLATEWISE_ADMIN_EMAIL", "manager@hostel.edu").strip().lower()
        admin_password_hash = hash_password(os.getenv("PLATEWISE_ADMIN_PASSWORD", "Manager@123"))
        student_password_hash = hash_password(os.getenv("PLATEWISE_STUDENT_PASSWORD", "Student@123"))
        ds_password_hash = hash_password(os.getenv("PLATEWISE_DAY_SCHOLAR_PASSWORD", "DayScholar@123"))

        primary_student = _get_or_create_user(
            db,
            email="student@hostel.edu",
            name="Rohit Nayak",
            student_id="HS-2026-021",
            password_hash=student_password_hash,
            role="student",
            hostel_block="Block A",
            room_no="204",
            phone="+91 98000 00001",
            created_at=now - timedelta(days=30),
        )
        manager_user = _get_or_create_user(
            db,
            email=admin_email,
            name="Mess Manager",
            student_id="MGR-2026-001",
            password_hash=admin_password_hash,
            role="manager",
            hostel_block="Main Mess",
            phone="+91 98000 00099",
            created_at=now - timedelta(days=30),
        )
        primary_day_scholar = _get_or_create_user(
            db,
            email="dayscholar@hostel.edu",
            name="Sneha Behera",
            student_id="DS-2026-003",
            password_hash=ds_password_hash,
            role="day_scholar",
            phone="+91 98000 00002",
            canteen_balance_paise=25000,
            created_at=now - timedelta(days=20),
        )

        students: list[User] = [primary_student]
        for idx, name in enumerate(STUDENT_NAMES, start=1):
            email = f"student{idx:02d}@platewise.local"
            phone_no = f"+91 98200 100{idx:02d}"
            stu_code = f"HS-2026-{idx:03d}"
            user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
            if user is None:
                user = User(
                    student_id=stu_code,
                    name=name,
                    email=email,
                    password_hash=student_password_hash,
                    role="student",
                    hostel_block=f"Block {chr(65 + (idx % 3))}",
                    room_no=f"{100 + idx}",
                    phone=phone_no,
                    created_at=now - timedelta(days=30),
                )
                db.add(user)
                db.flush()
            else:
                if not user.phone:
                    user.phone = phone_no
                if not user.student_id:
                    user.student_id = stu_code
            students.append(user)

        # Seed Day Scholar accounts with Canteen QR Pass balances & history.
        day_scholar_specs = [
            ("DS-2026-001", "Riya Mohapatra", "ds01@platewise.local", "+91 98200 20001", 32000),
            ("DS-2026-002", "Arpit Sahoo", "ds02@platewise.local", "+91 98200 20002", 4000),
        ]
        seeded_ds: list[User] = []
        for ds_code, ds_name, ds_email, ds_phone, ds_bal in day_scholar_specs:
            ds_user = db.execute(select(User).where(User.email == ds_email)).scalar_one_or_none()
            if ds_user is None:
                ds_user = User(
                    student_id=ds_code,
                    name=ds_name,
                    email=ds_email,
                    password_hash=ds_password_hash,
                    role="day_scholar",
                    phone=ds_phone,
                    canteen_balance_paise=ds_bal,
                    canteen_frozen=False,
                    canteen_qr_version=1,
                    created_at=now - timedelta(days=20),
                )
                db.add(ds_user)
                db.flush()
                db.add(
                    CanteenTransaction(
                        user_id=ds_user.id,
                        delta_paise=ds_bal,
                        balance_after_paise=ds_bal,
                        tx_type="topup",
                        note="Opening canteen balance",
                        performed_by=manager_user.id,
                        created_at=now - timedelta(days=10),
                    )
                )
            seeded_ds.append(ds_user)

        # Seed Day Scholar canteen scan + active/expired shared passes.
        if (
            db.execute(
                select(CanteenSharedPass.id)
                .where(CanteenSharedPass.owner_user_id == primary_day_scholar.id)
                .limit(1)
            ).scalar_one_or_none()
            is None
        ):
            scan_amt = 6500
            if primary_day_scholar.canteen_balance_paise >= scan_amt:
                primary_day_scholar.canteen_balance_paise -= scan_amt
                db.add(
                    CanteenTransaction(
                        user_id=primary_day_scholar.id,
                        delta_paise=-scan_amt,
                        balance_after_paise=primary_day_scholar.canteen_balance_paise,
                        tx_type="canteen_scan",
                        note="Veg Thali & Cold Coffee",
                        performed_by=manager_user.id,
                        created_at=now - timedelta(hours=5),
                    )
                )
            db.add(
                CanteenSharedPass(
                    owner_user_id=primary_day_scholar.id,
                    share_code="CS-SHARE-ACTIVE01",
                    recipient_label="Ananya (Lab Partner)",
                    max_amount_paise=8000,
                    spent_paise=0,
                    single_use=True,
                    expires_at=now + timedelta(hours=4),
                    status="active",
                    created_at=now - timedelta(minutes=25),
                )
            )
            db.add(
                CanteenSharedPass(
                    owner_user_id=primary_day_scholar.id,
                    share_code="CS-SHARE-EXPIRED1",
                    recipient_label="Friend (Yesterday)",
                    max_amount_paise=5000,
                    spent_paise=0,
                    single_use=True,
                    expires_at=now - timedelta(hours=6),
                    status="expired",
                    created_at=now - timedelta(hours=10),
                )
            )

        # Seed 14 days of past history + today + next 6 days (21 days total).
        primary_skip_count = 0
        for offset in range(-14, 7):
            meal_day = today + timedelta(days=offset)
            day_tag = "normal"
            if offset in (2, 3):
                day_tag = "exam_week"
            elif offset in (-7, 5):
                day_tag = "holiday"

            for slot_idx, meal_type in enumerate(MEAL_SLOT_ORDER):
                meal = db.execute(
                    select(Meal).where(Meal.meal_date == meal_day, Meal.meal_type == meal_type)
                ).scalar_one_or_none()
                if meal is None:
                    mw = get_meal_window_utc(meal_day, meal_type)
                    starts_at = mw.starts_at
                    ends_at = mw.ends_at
                    cutoff_at = mw.cutoff_at
                    credit_p = mw.credit_value_paise
                    guest_p = mw.guest_price_paise
                    menu_options = MENU_CATALOG[meal_type]
                    menu = menu_options[(meal_day.toordinal() + slot_idx) % len(menu_options)]
                    dietary_options = None
                    if offset == 1 and meal_type == "lunch":
                        dietary_options = "Veg · Jain"
                    elif offset == 2 and meal_type == "dinner":
                        dietary_options = "Veg · Non-Veg · Eggetarian"
                    elif offset == 3 and meal_type == "dinner":
                        dietary_options = "Veg · Eggetarian"
                    elif offset == 5 and meal_type == "lunch":
                        dietary_options = "Veg · Jain"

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
                        if stu.id == primary_student.id:
                            if primary_skip_count < 4 and slot_idx in (1, 3):
                                should_skip = True
                                primary_skip_count += 1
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
                            logged_by=manager_user.id,
                            created_at=meal.ends_at + timedelta(minutes=25),
                        )
                    )

        # Seed realistic live response buckets for today's 4 meals so the Manager's
        # Prep Board immediately displays Confirmed Eating, Skipped, and Not Responded.
        # Leave primary student unresponded on today's meals to confirm quickly.
        today_meals = (
            db.execute(select(Meal).where(Meal.meal_date == today))
            .scalars()
            .all()
        )
        other_students = students[1:]  # student01..student20
        for today_meal in sorted(today_meals, key=lambda m: MEAL_SLOT_ORDER.index(m.meal_type)):
            existing_pref = db.execute(
                select(MealPreference.id).where(MealPreference.meal_id == today_meal.id).limit(1)
            ).scalar_one_or_none()
            if existing_pref is not None:
                continue

            if today_meal.meal_type == "breakfast":
                eating_group, skipped_group = other_students[:14], other_students[14:18]
            elif today_meal.meal_type == "lunch":
                eating_group, skipped_group = other_students[:13], other_students[13:17]
            elif today_meal.meal_type == "snacks":
                eating_group, skipped_group = other_students[:10], other_students[10:14]
            else:
                eating_group, skipped_group = other_students[:12], other_students[12:15]

            resp_time = min(now - timedelta(minutes=20), today_meal.cutoff_at - timedelta(minutes=25))
            for stu in eating_group:
                db.add(
                    MealPreference(
                        user_id=stu.id,
                        meal_id=today_meal.id,
                        status="eating",
                        updated_at=resp_time,
                    )
                )
            for stu in skipped_group:
                db.add(
                    MealPreference(
                        user_id=stu.id,
                        meal_id=today_meal.id,
                        status="skipped",
                        skip_reason="eating_out",
                        updated_at=resp_time,
                    )
                )
                db.add(
                    CreditLedger(
                        user_id=stu.id,
                        meal_id=today_meal.id,
                        delta_paise=today_meal.credit_value_paise,
                        tx_type="opt_out_credit",
                        note=f"Opt-out credit for {today_meal.meal_date} {today_meal.meal_type}",
                        created_at=resp_time,
                    )
                )

        # Seed one live confirmation nudge on today's first open meal (prefer dinner).
        existing_nudge = db.execute(select(MealConfirmationNudge.id).limit(1)).scalar_one_or_none()
        if existing_nudge is None:
            open_today = [m for m in today_meals if now < m.cutoff_at]
            open_today.sort(key=lambda m: (0 if m.meal_type == "dinner" else 1, m.cutoff_at))
            target_nudge_meal = open_today[0] if open_today else None
            if target_nudge_meal is not None:
                meal_label = MEAL_SLOT_SPECS[target_nudge_meal.meal_type].display_name
                cutoff_label = format_ist_time(target_nudge_meal.cutoff_at)
                nudge_msg = (
                    f"Hi Rohit, please confirm if you're eating {meal_label} today "
                    f"before {cutoff_label} so we cook the right amount — PlateWise Mess."
                )
                nudge_time = now - timedelta(minutes=8)
                db.add(
                    MealConfirmationNudge(
                        meal_id=target_nudge_meal.id,
                        user_id=primary_student.id,
                        channel="message",
                        message_text=nudge_msg,
                        sent_by=manager_user.id,
                        created_at=nudge_time,
                    )
                )
                db.add(
                    Notification(
                        user_id=primary_student.id,
                        notif_type="meal_confirmation_nudge",
                        title=f"Confirm {meal_label}: Eating or Skipping?",
                        message=nudge_msg,
                        is_read=False,
                        related_id=target_nudge_meal.id,
                        created_at=nudge_time,
                    )
                )

        # Ensure tomorrow's dinner stays open and seed 1 sample guest pass.
        future_meal = db.execute(
            select(Meal).where(Meal.meal_date == today + timedelta(days=1), Meal.meal_type == "dinner")
        ).scalar_one_or_none()
        if future_meal is not None:
            existing_gp = db.execute(
                select(GuestPass.id).where(GuestPass.host_user_id == primary_student.id).limit(1)
            ).scalar_one_or_none()
            if existing_gp is None:
                gp = GuestPass(
                    host_user_id=primary_student.id,
                    meal_id=future_meal.id,
                    guest_name="Rohan Verma",
                    pass_code="GP-WELCOME-2026",
                    status="active",
                    created_at=now - timedelta(hours=1),
                )
                db.add(gp)
                db.flush()
                db.add(
                    CreditLedger(
                        user_id=primary_student.id,
                        meal_id=future_meal.id,
                        delta_paise=-future_meal.guest_price_paise,
                        tx_type="guest_pass_debit",
                        note=f"Guest pass #{gp.id} for Rohan Verma",
                        created_at=now - timedelta(hours=1),
                    )
                )

        # Seed tomorrow's 4 standard Dish Choice Polls (all run 1 day before: today 6-10 PM IST, 4 hrs).
        tomorrow = today + timedelta(days=1)
        poll_seeds = (
            (
                "breakfast",
                "Tomorrow's Breakfast Dish Poll",
                [
                    "Masala Dosa, Sambar & Filter Coffee",
                    "Aloo Paratha, Curd & Ginger Tea",
                    "Poha, Sprouts / Boiled Egg & Masala Chai",
                ],
                7,
            ),
            (
                "lunch",
                "Tomorrow's Lunch Dish Poll",
                [
                    "Hyderabadi Veg Biryani, Raita & Gulab Jamun",
                    "Chole Bhature, Green Salad & Lassi",
                    "Paneer Butter Masala, Butter Naan & Dal Fry",
                ],
                12,
            ),
            (
                "snacks",
                "Tomorrow's Evening Snacks Poll",
                [
                    "Samosa, Mint Chutney & Masala Chai",
                    "Bread Pakora, Tamarind Chutney & Ginger Tea",
                    "Corn Chaat, Roasted Peanuts & Lemon Tea",
                ],
                8,
            ),
            (
                "dinner",
                "Tomorrow's Dinner Dish Poll",
                [
                    "Dal Makhani, Matar Paneer, 4 Butter Roti & Pulao",
                    "Veg Biryani, Mirchi Ka Salan & Raita",
                    "Palak Paneer, Yellow Dal, Jeera Rice & Phulka",
                ],
                9,
            ),
        )
        poll_notif_created = False
        for meal_type, title, opt_labels, voter_count in poll_seeds:
            target_meal_date = meal_date_for_poll_day(today, meal_type)
            existing_poll = db.execute(
                select(MealPoll).where(
                    MealPoll.meal_date == target_meal_date,
                    MealPoll.meal_type == meal_type,
                )
            ).scalar_one_or_none()
            if existing_poll is not None:
                continue

            pw = get_poll_window_utc(target_meal_date, meal_type)
            poll = MealPoll(
                meal_date=target_meal_date,
                meal_type=meal_type,
                title=title,
                created_by=manager_user.id,
                opens_at=pw.opens_at,
                closes_at=pw.closes_at,
                status="open",
                created_at=min(now - timedelta(minutes=15), pw.opens_at - timedelta(minutes=30)),
            )
            db.add(poll)
            db.flush()
            opts = [MealPollOption(poll_id=poll.id, label=lbl) for lbl in opt_labels]
            db.add_all(opts)
            db.flush()

            # Only seed votes if the poll window has opened and voter is not skipping that meal.
            if now >= pw.opens_at:
                skipped_ids = set(
                    db.execute(
                        select(MealPreference.user_id)
                        .join(Meal, Meal.id == MealPreference.meal_id)
                        .where(
                            Meal.meal_date == target_meal_date,
                            Meal.meal_type == meal_type,
                            MealPreference.status == "skipped",
                        )
                    )
                    .scalars()
                    .all()
                )
                eligible_voters = [s for s in students[1:] if s.id not in skipped_ids][:voter_count]
                for idx, voter in enumerate(eligible_voters):
                    choice = opts[0] if idx % 2 == 0 else (opts[2] if idx % 3 == 0 else opts[1])
                    vote_time = min(pw.closes_at - timedelta(minutes=5), now - timedelta(minutes=5 + idx))
                    vote_time = max(vote_time, pw.opens_at + timedelta(seconds=10))
                    db.add(
                        MealPollVote(
                            poll_id=poll.id,
                            option_id=choice.id,
                            user_id=voter.id,
                            created_at=vote_time,
                            updated_at=vote_time,
                        )
                    )

            if not poll_notif_created:
                poll_notif_created = True
                db.add(
                    Notification(
                        user_id=primary_student.id,
                        notif_type="poll_opened",
                        title=f"Tomorrow's Dish Polls ({tomorrow.isoformat()})",
                        message=(
                            "Eating/Skipping is open now for all 4 days. Dish Choice Polls for "
                            "tomorrow's 4 meals open tonight 6:00 PM – 10:00 PM IST (4 hrs) — "
                            "eating students only."
                        ),
                        is_read=False,
                        related_id=poll.id,
                        created_at=now - timedelta(minutes=15),
                    )
                )

        # Seed 2 sample special meal requests:
        # 1) awaiting_payment for primary_student (₹80.00)
        # 2) paid for student01 (₹75.00)
        existing_req = db.execute(select(SpecialMealRequest.id).limit(1)).scalar_one_or_none()
        if existing_req is None:
            sr_primary = SpecialMealRequest(
                student_id=primary_student.id,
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
            db.add(sr_primary)
            db.flush()
            db.add(
                Notification(
                    user_id=primary_student.id,
                    notif_type="special_request_accepted",
                    title="Approved: Masala Cheese Maggi",
                    message="Manager accepted your request! Please pay ₹80.00 from your wallet so the kitchen starts preparation.",
                    is_read=False,
                    related_id=sr_primary.id,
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
                    user_id=manager_user.id,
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
                    chief_warden_name="Dr. Rajesh Mohanty",
                    chief_warden_phone="+91 90000 00101",
                    chief_warden_email="chief.warden@hostel.edu",
                    campus_doctor_name="Dr. Ananya Sen",
                    campus_doctor_phone="+91 90000 00102",
                    campus_doctor_email="infirmary@hostel.edu",
                    infirmary_location="Block B Ground Floor · Hostel Infirmary",
                    portal_name="Food Supplies & Consumer Welfare Department (FS&CW), Government of Odisha",
                    portal_url="https://food.odisha.gov.in",
                    escalation_hours=24,
                    updated_at=now,
                )
            )

        # Seed 3 sample complaints to showcase full SLA lifecycle:
        # 1) 2 days old, action_taken -> Student sees Confirm & Resolve / Follow Up
        # 2) 26 hours old, open -> SLA countdown & escalation path
        # 3) 9 days old, open -> auto-escalates to escalated_overdue and pins to top of queue
        if db.execute(select(Complaint.id).limit(1)).scalar_one_or_none() is None:
            sample_complaint = Complaint(
                student_id=primary_student.id,
                meal_id=None,
                category="hygiene",
                severity="high",
                title="Drinking water cooler near dining hall needs cleaning",
                description="The stainless steel water cooler next to counter 2 has not been cleaned since yesterday morning and tastes stale.",
                status="action_taken",
                manager_response="Filtered tank flushed and cooler UV lamp replaced. Please check the water and confirm resolution.",
                created_at=now - timedelta(hours=50),
                updated_at=now - timedelta(hours=3),
            )
            open_complaint = Complaint(
                student_id=primary_student.id,
                meal_id=None,
                category="quantity",
                severity="normal",
                title="Evening snack chutney ran out before 5:30 PM",
                description="Students arriving at 5:30 PM were told mint chutney was finished despite being opted in.",
                status="open",
                created_at=now - timedelta(hours=26),
                updated_at=now - timedelta(hours=26),
            )
            overdue_complaint = Complaint(
                student_id=students[1].id,
                meal_id=None,
                category="food_quality",
                severity="urgent",
                title="Undercooked rice reported during Block B late dinner",
                description="Multiple tables received half-cooked rice during the last 30 minutes of dinner service nine days ago.",
                status="open",
                created_at=now - timedelta(days=9),
                updated_at=now - timedelta(days=9),
            )
            db.add_all([sample_complaint, open_complaint, overdue_complaint])
            db.flush()
            db.add(
                Notification(
                    user_id=manager_user.id,
                    notif_type="complaint_created",
                    title="New High Complaint: Drinking water cooler near dining hall needs cleaning",
                    message="Rohit Nayak reported a hygiene issue.",
                    is_read=False,
                    related_id=sample_complaint.id,
                    created_at=now - timedelta(hours=50),
                )
            )
            db.add(
                Notification(
                    user_id=primary_student.id,
                    notif_type="complaint_updated",
                    title="Action Taken: Drinking water cooler near dining hall needs cleaning",
                    message="Filtered tank flushed and cooler UV lamp replaced. Please check and confirm resolution.",
                    is_read=False,
                    related_id=sample_complaint.id,
                    created_at=now - timedelta(hours=3),
                )
            )

        # Seed 1 sample missed-meal care request.
        if db.execute(select(MissedMealCareRequest.id).limit(1)).scalar_one_or_none() is None:
            care = MissedMealCareRequest(
                student_id=primary_student.id,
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
                    user_id=manager_user.id,
                    notif_type="care_request_created",
                    title="URGENT Medical/Care: Rohit Nayak",
                    message="Rohit Nayak submitted a sick care meal request with infirmary referral requested.",
                    is_read=False,
                    related_id=care.id,
                    created_at=now - timedelta(minutes=30),
                )
            )

        # Seed 1 sample pending wallet top-up request.
        if db.execute(select(WalletTopupRequest.id).limit(1)).scalar_one_or_none() is None:
            topup = WalletTopupRequest(
                student_id=students[1].id,
                amount_paise=25000,
                payment_method="upi",
                reference_note="UPI-REF-9042",
                status="pending",
                created_at=now - timedelta(minutes=20),
            )
            db.add(topup)
            db.flush()
            db.add(
                Notification(
                    user_id=manager_user.id,
                    notif_type="wallet_topup_requested",
                    title="Wallet Top-Up Request: ₹250.00",
                    message=f"{students[1].name} requested ₹250.00 via UPI (Ref: UPI-REF-9042).",
                    is_read=False,
                    related_id=topup.id,
                    created_at=now - timedelta(minutes=20),
                )
            )

        db.commit()
        auto_escalate_overdue_complaints(db, now_utc=now)
    except Exception:
        db.rollback()
        raise
    finally:
        if owns_session:
            db.close()


if __name__ == "__main__":
    seed_database()
    print("Seeded PlateWise database successfully.")
