"""Temporary secret-gated one-time reset endpoint (deleted immediately after use)."""

from __future__ import annotations

import hmac
import os
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Header, HTTPException, status
from sqlalchemy import inspect, select, text
from sqlalchemy.orm import sessionmaker

from ..auth import hash_password
from ..database import Base, engine, init_db
from ..menu_presets import get_preset_slot
from ..models import CreditLedger, EscalationSettings, Meal, User
from ..schedules import MEAL_SLOT_ORDER, get_meal_window_utc, ist_today

router = APIRouter(tags=["maintenance"])

_DEMO_ACCOUNTS = (
    {
        "student_id": "HS-DEMO-01",
        "email": "hostel@platewise.demo",
        "password": os.getenv("PLATEWISE_DEMO_HOSTEL_PASSWORD", "Hostel@123"),
        "name": "Demo Student",
        "role": "student",
        "hostel_block": "Block A",
        "room_no": "204",
        "phone": "+91 00000 00001",
        "diet_preference": "veg",
        "canteen_balance_paise": 0,
        "opening_wallet_paise": 50000,
    },
    {
        "student_id": "DS-DEMO-01",
        "email": "dayscholar@platewise.demo",
        "password": os.getenv("PLATEWISE_DEMO_SCHOLAR_PASSWORD", "Scholar@123"),
        "name": "Demo Scholar",
        "role": "day_scholar",
        "hostel_block": None,
        "room_no": None,
        "phone": "+91 00000 00002",
        "diet_preference": "veg",
        "canteen_balance_paise": 50000,
        "opening_wallet_paise": 0,
    },
    {
        "student_id": "MGR-DEMO-01",
        "email": "manager@platewise.demo",
        "password": os.getenv("PLATEWISE_DEMO_MANAGER_PASSWORD", "Manager@123"),
        "name": "Demo Manager",
        "role": "manager",
        "hostel_block": "Main Hostel Mess",
        "room_no": None,
        "phone": "+91 00000 00099",
        "diet_preference": None,
        "canteen_balance_paise": 0,
        "opening_wallet_paise": 0,
    },
)


@router.post("/api/admin/one-time-reset")
def run_onetime_reset(
    x_reset_token: str | None = Header(default=None, alias="X-Reset-Token"),
) -> dict[str, object]:
    expected = (os.getenv("PLATEWISE_ONETIME_RESET_TOKEN") or "").strip()
    if not expected:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    if not x_reset_token or not hmac.compare_digest(x_reset_token.strip(), expected):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden.")

    init_db(engine)
    table_names = [t.name for t in reversed(Base.metadata.sorted_tables)]
    with engine.begin() as conn:
        if engine.dialect.name == "postgresql":
            quoted = ", ".join(f'"{name}"' for name in table_names)
            conn.execute(text(f"TRUNCATE TABLE {quoted} RESTART IDENTITY CASCADE"))
        else:
            conn.execute(text("PRAGMA foreign_keys = OFF"))
            try:
                for name in table_names:
                    conn.execute(text(f'DELETE FROM "{name}"'))
            finally:
                conn.execute(text("PRAGMA foreign_keys = ON"))

    now_utc = datetime.now(timezone.utc)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    with SessionLocal() as db:
        db.add(
            EscalationSettings(
                id=1,
                chief_warden_name="Chief Warden (Demo Placeholder)",
                chief_warden_phone="+91 00000 00000",
                chief_warden_email="warden-demo@example.invalid",
                campus_doctor_name="Campus Infirmary (Demo Placeholder)",
                campus_doctor_phone="+91 00000 00000",
                campus_doctor_email="infirmary-demo@example.invalid",
                infirmary_location="Demo Infirmary · Block B Ground Floor",
                portal_name="Food Supplies & Consumer Welfare Department (FS&CW), Government of Odisha",
                portal_url="https://food.odisha.gov.in",
                escalation_hours=24,
                mess_name="Main Hostel Mess",
                default_pickup_gate="Dining Hall Gate 1",
                notify_7day_escalations=True,
                notify_new_complaints=True,
                notify_topup_requests=True,
                updated_at=now_utc,
            )
        )
        existing_user_cols = {c["name"] for c in inspect(db.get_bind()).get_columns("users")}
        has_legacy_is_demo = "is_demo" in existing_user_cols
        for spec in _DEMO_ACCOUNTS:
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
                        "student_id": spec["student_id"],
                        "name": spec["name"],
                        "email": spec["email"],
                        "password_hash": hash_password(spec["password"]),
                        "role": spec["role"],
                        "hostel_block": spec["hostel_block"],
                        "room_no": spec["room_no"],
                        "phone": spec["phone"],
                        "diet_preference": spec["diet_preference"],
                        "canteen_balance_paise": spec["canteen_balance_paise"],
                        "canteen_frozen": False,
                        "canteen_qr_version": 1,
                        "must_change_password": False,
                        "token_version": 1,
                        "is_demo": True,
                        "created_at": now_utc,
                    },
                )
                user = db.execute(select(User).where(User.email == spec["email"])).scalar_one()
            else:
                user = User(
                    student_id=spec["student_id"],
                    name=spec["name"],
                    email=spec["email"],
                    password_hash=hash_password(spec["password"]),
                    role=spec["role"],
                    hostel_block=spec["hostel_block"],
                    room_no=spec["room_no"],
                    phone=spec["phone"],
                    diet_preference=spec["diet_preference"],
                    canteen_balance_paise=spec["canteen_balance_paise"],
                    canteen_frozen=False,
                    canteen_qr_version=1,
                    must_change_password=False,
                    token_version=1,
                    created_at=now_utc,
                )
                db.add(user)
                db.flush()

            if spec["opening_wallet_paise"] > 0:
                db.add(
                    CreditLedger(
                        user_id=user.id,
                        meal_id=None,
                        delta_paise=spec["opening_wallet_paise"],
                        tx_type="wallet_topup",
                        note="Opening demo balance",
                        actor_label="System",
                        previous_balance_paise=0,
                        new_balance_paise=spec["opening_wallet_paise"],
                        created_at=now_utc,
                    )
                )

        today = ist_today(now_utc)
        for offset in range(7):
            meal_day = today + timedelta(days=offset)
            for meal_type in MEAL_SLOT_ORDER:
                mw = get_meal_window_utc(meal_day, meal_type)
                preset = get_preset_slot(meal_day, meal_type, "normal")
                db.add(
                    Meal(
                        meal_date=meal_day,
                        meal_type=meal_type,
                        menu_items=preset.menu_items,
                        starts_at=mw.starts_at,
                        ends_at=mw.ends_at,
                        cutoff_at=mw.cutoff_at,
                        credit_value_paise=mw.credit_value_paise,
                        guest_price_paise=mw.guest_price_paise,
                        day_tag="normal",
                        dietary_options=preset.dietary_options,
                        is_poll_slot=preset.is_poll_slot,
                    )
                )
        db.commit()

    counts: dict[str, int] = {}
    with engine.connect() as conn:
        existing = set(inspect(conn).get_table_names())
        for table in Base.metadata.sorted_tables:
            if table.name in existing:
                counts[table.name] = int(
                    conn.execute(text(f'SELECT COUNT(*) FROM "{table.name}"')).scalar_one()
                )
    non_empty = {k: v for k, v in counts.items() if v > 0}
    return {"status": "reset_complete", "non_empty_tables": non_empty}
