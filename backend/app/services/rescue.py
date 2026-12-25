"""Last-minute meal transfers, surplus food-rescue alerts, and gentle no-show awareness stats."""

from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import date, datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import Meal, MealCheckin, MealPreference, MealTransfer, SurplusAlert, User
from ..schedules import MEAL_SLOT_SPECS, format_ist_datetime, ist_today
from .ledger import (
    CutoffExpiredError,
    ForbiddenError,
    InvalidStateError,
    NotFoundError,
    acquire_user_write_lock,
)
from .notifications import notify_role, notify_user
from .pass_codes import deactivate_pass_code, issue_unique_pass_code

ESTIMATED_KG_PER_NO_SHOW = 0.30
SURPLUS_TARGET_LABELS = {
    "staff_guards": "Hostel Guards & Housekeeping Staff",
    "ngo_volunteers": "Local Food-Rescue NGO / Volunteers (e.g. Robin Hood Army)",
    "both": "Hostel Staff & Food-Rescue NGO Volunteers",
}


class TransferConflictError(Exception):
    """Raised when a meal was already transferred or invalidly targeted."""


@dataclass(frozen=True)
class MealTransferView:
    transfer: MealTransfer
    meal: Meal
    from_user_name: str
    to_user_name: str
    to_user_email: str


@dataclass(frozen=True)
class NoShowStats:
    month_label: str
    no_show_count: int
    estimated_waste_kg: float
    nudge_message: str


@dataclass(frozen=True)
class SurplusAlertView:
    alert: SurplusAlert
    meal: Meal
    share_message: str


def _build_transfer_view(db: Session, transfer: MealTransfer) -> MealTransferView:
    meal = db.get(Meal, transfer.meal_id)
    sender = db.get(User, transfer.from_user_id)
    recipient = db.get(User, transfer.to_user_id)
    if meal is None or sender is None or recipient is None:
        raise NotFoundError("Referenced meal or user record not found.")
    return MealTransferView(
        transfer=transfer,
        meal=meal,
        from_user_name=sender.name,
        to_user_name=recipient.name,
        to_user_email=recipient.email,
    )


def _format_surplus_share_message(alert: SurplusAlert, meal: Meal) -> str:
    spec = MEAL_SLOT_SPECS.get(meal.meal_type)
    slot_name = spec.display_name if spec else meal.meal_type.title()
    target_label = SURPLUS_TARGET_LABELS.get(alert.target_group, alert.target_group)
    plate_word = "plate" if alert.available_plates == 1 else "plates"
    lines = [
        f"[PlateWise Surplus Alert] {alert.available_plates} unclaimed {plate_word} available",
        f"Meal: {slot_name} ({meal.meal_date.isoformat()}) — {meal.menu_items}",
        f"Serving ends: {format_ist_datetime(ensure_utc(meal.ends_at))}",
        f"Audience: {target_label}",
    ]
    if alert.pickup_note:
        lines.append(f"Pickup details: {alert.pickup_note}")
    if alert.contact_name or alert.contact_phone:
        contact = " ".join(p for p in (alert.contact_name, alert.contact_phone) if p)
        lines.append(f"Contact: {contact}")
    lines.append("Please confirm pickup quickly so freshly cooked food is not wasted.")
    return "\n".join(lines)


def create_meal_transfer(
    db: Session,
    from_user_id: int,
    meal_id: int,
    recipient_email: str,
    purpose: str = "friend_eating",
    note: str | None = None,
    now_utc: datetime | None = None,
) -> MealTransferView:
    """Transfer a booked post-cutoff meal QR to another student with zero refund/debit."""
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    clean_email = recipient_email.strip().lower()

    try:
        sender = acquire_user_write_lock(db, from_user_id)
        meal = db.get(Meal, meal_id)
        if meal is None:
            raise NotFoundError("Meal not found.")

        cutoff_at = ensure_utc(meal.cutoff_at)
        ends_at = ensure_utc(meal.ends_at)
        if effective_now < cutoff_at:
            raise InvalidStateError(
                "Cutoff has not passed yet — simply switch to Skipping for a full wallet credit."
            )
        if not (effective_now < ends_at):
            raise CutoffExpiredError("This meal's serving window has already ended.")

        pref = db.execute(
            select(MealPreference).where(
                MealPreference.user_id == from_user_id,
                MealPreference.meal_id == meal_id,
            )
        ).scalar_one_or_none()
        if pref is not None and pref.status == "skipped":
            raise InvalidStateError("You already opted out of this meal — there is no plate to pass.")

        existing_checkin = db.execute(
            select(MealCheckin.id).where(
                MealCheckin.meal_id == meal_id,
                MealCheckin.user_id == from_user_id,
            )
        ).scalar_one_or_none()
        if existing_checkin is not None:
            raise InvalidStateError("Cannot transfer a meal after you have already checked in.")

        existing_transfer = db.execute(
            select(MealTransfer).where(
                MealTransfer.meal_id == meal_id,
                MealTransfer.from_user_id == from_user_id,
                MealTransfer.status.in_(("active", "used")),
            )
        ).scalar_one_or_none()
        if existing_transfer is not None:
            raise TransferConflictError("You already transferred this meal.")

        recipient = db.execute(
            select(User).where(User.email == clean_email)
        ).scalar_one_or_none()
        if recipient is None:
            raise NotFoundError(f"No PlateWise student account found for {clean_email}.")
        if recipient.role != "student":
            raise InvalidStateError("Meals can only be transferred to another student account.")
        if recipient.id == from_user_id:
            raise InvalidStateError("You cannot transfer a meal to yourself.")

        code_row = issue_unique_pass_code(
            db,
            pass_kind="meal_transfer",
            user_id=from_user_id,
            meal_id=meal_id,
            now_utc=effective_now,
        )
        transfer_code = code_row.code
        transfer = MealTransfer(
            meal_id=meal_id,
            from_user_id=from_user_id,
            to_user_id=recipient.id,
            transfer_code=transfer_code,
            purpose=purpose,
            note=note.strip() if note and note.strip() else None,
            status="active",
            created_at=effective_now,
        )
        db.add(transfer)
        db.flush()
        code_row.ref_id = transfer.id

        spec = MEAL_SLOT_SPECS.get(meal.meal_type)
        slot_name = spec.display_name if spec else meal.meal_type.title()
        notify_user(
            db,
            user_id=recipient.id,
            notif_type="meal_transfer_received",
            title=f"Meal Pass from {sender.name}: {slot_name}",
            message=(
                f"{sender.name} passed you their {meal.meal_date.isoformat()} {slot_name} plate "
                f"(code {transfer_code}). Show it in My QR to eat at the counter!"
            ),
            related_id=transfer.id,
            now_utc=effective_now,
        )
        db.commit()
    except Exception:
        db.rollback()
        raise

    return _build_transfer_view(db, transfer)


def cancel_meal_transfer(
    db: Session,
    from_user_id: int,
    transfer_id: int,
    now_utc: datetime | None = None,
) -> MealTransferView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        acquire_user_write_lock(db, from_user_id)
        transfer_stmt = select(MealTransfer).where(MealTransfer.id == transfer_id)
        bind = db.get_bind()
        if bind is not None and bind.dialect.name == "postgresql":
            transfer_stmt = transfer_stmt.with_for_update()
        transfer = db.execute(transfer_stmt).scalar_one_or_none()
        if transfer is None:
            raise NotFoundError("Meal transfer not found.")
        if transfer.from_user_id != from_user_id:
            raise ForbiddenError("Only the sender can cancel this meal transfer.")
        if transfer.status != "active":
            raise InvalidStateError(f"Cannot cancel a transfer that is already {transfer.status}.")

        meal = db.get(Meal, transfer.meal_id)
        if meal is None:
            raise NotFoundError("Meal not found.")
        if not (effective_now < ensure_utc(meal.ends_at)):
            raise CutoffExpiredError("Serving window has ended; transfer can no longer be cancelled.")

        transfer.status = "cancelled"
        deactivate_pass_code(
            db,
            code=transfer.transfer_code,
            pass_kind="meal_transfer",
            ref_id=transfer.id,
            mark_used=False,
            now_utc=effective_now,
        )
        sender = db.get(User, from_user_id)
        sender_name = sender.name if sender else "Your friend"
        notify_user(
            db,
            user_id=transfer.to_user_id,
            notif_type="meal_transfer_cancelled",
            title="Meal Transfer Cancelled",
            message=(
                f"{sender_name} cancelled the transfer ({transfer.transfer_code}) "
                f"for {meal.meal_date.isoformat()} {meal.meal_type}."
            ),
            related_id=transfer.id,
            now_utc=effective_now,
        )
        db.commit()
    except Exception:
        db.rollback()
        raise

    return _build_transfer_view(db, transfer)


def list_my_transfers(db: Session, user_id: int) -> tuple[list[MealTransferView], list[MealTransferView]]:
    sent_rows = (
        db.execute(
            select(MealTransfer)
            .where(MealTransfer.from_user_id == user_id)
            .order_by(MealTransfer.created_at.desc(), MealTransfer.id.desc())
        )
        .scalars()
        .all()
    )
    recv_rows = (
        db.execute(
            select(MealTransfer)
            .where(MealTransfer.to_user_id == user_id)
            .order_by(MealTransfer.created_at.desc(), MealTransfer.id.desc())
        )
        .scalars()
        .all()
    )
    return (
        [_build_transfer_view(db, row) for row in sent_rows],
        [_build_transfer_view(db, row) for row in recv_rows],
    )


def get_student_no_show_stats(
    db: Session,
    user_id: int,
    now_utc: datetime | None = None,
) -> NoShowStats:
    """Compute gentle, zero-fine monthly no-show awareness stat for a student."""
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    today_ist = ist_today(effective_now)
    month_start = date(today_ist.year, today_ist.month, 1)
    month_label = today_ist.strftime("%B %Y")

    user = db.get(User, user_id)
    filters = [
        Meal.meal_date >= month_start,
        Meal.meal_date <= today_ist,
        Meal.ends_at < effective_now,
    ]
    if user is not None and user.created_at is not None:
        filters.append(Meal.starts_at >= ensure_utc(user.created_at))

    past_meals = (
        db.execute(select(Meal).where(*filters))
        .scalars()
        .all()
    )
    if not past_meals:
        return NoShowStats(
            month_label=month_label,
            no_show_count=0,
            estimated_waste_kg=0.0,
            nudge_message=f"Great start! 0 missed booked meals in {month_label} — zero extra waste.",
        )

    meal_ids = [m.id for m in past_meals]
    skipped_meal_ids = set(
        db.execute(
            select(MealPreference.meal_id).where(
                MealPreference.user_id == user_id,
                MealPreference.meal_id.in_(meal_ids),
                MealPreference.status == "skipped",
            )
        )
        .scalars()
        .all()
    )
    checked_in_meal_ids = set(
        db.execute(
            select(MealCheckin.meal_id).where(
                MealCheckin.user_id == user_id,
                MealCheckin.meal_id.in_(meal_ids),
                MealCheckin.checkin_type.in_(("student", "emergency_walkin")),
            )
        )
        .scalars()
        .all()
    )
    used_transfer_meal_ids = set(
        db.execute(
            select(MealTransfer.meal_id).where(
                MealTransfer.from_user_id == user_id,
                MealTransfer.meal_id.in_(meal_ids),
                MealTransfer.status == "used",
            )
        )
        .scalars()
        .all()
    )

    no_shows = sum(
        1
        for m in past_meals
        if m.id not in skipped_meal_ids
        and m.id not in checked_in_meal_ids
        and m.id not in used_transfer_meal_ids
    )
    waste_kg = round(no_shows * ESTIMATED_KG_PER_NO_SHOW, 1)
    if no_shows == 0:
        msg = f"Awesome! 0 missed booked meals in {month_label} — thank you for reducing food waste."
    elif no_shows == 1:
        msg = (
            f"This month you missed 1 booked meal (~{waste_kg} kg food waste). "
            "No fine — just skip before cutoff or pass your QR to a friend next time!"
        )
    else:
        msg = (
            f"This month you missed {no_shows} booked meals (~{waste_kg} kg food waste). "
            "No fine — skipping early or transferring your QR helps save food!"
        )

    return NoShowStats(
        month_label=month_label,
        no_show_count=no_shows,
        estimated_waste_kg=waste_kg,
        nudge_message=msg,
    )


def create_surplus_alert(
    db: Session,
    manager_id: int,
    meal_id: int,
    target_group: str,
    available_plates: int,
    contact_name: str | None = None,
    contact_phone: str | None = None,
    pickup_note: str | None = None,
    food_safety_checked: bool = False,
    handover_note: str | None = None,
    now_utc: datetime | None = None,
) -> SurplusAlertView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    meal = db.get(Meal, meal_id)
    if meal is None:
        raise NotFoundError("Meal not found.")

    alert = SurplusAlert(
        meal_id=meal_id,
        created_by=manager_id,
        target_group=target_group,
        available_plates=available_plates,
        contact_name=contact_name.strip() if contact_name and contact_name.strip() else None,
        contact_phone=contact_phone.strip() if contact_phone and contact_phone.strip() else None,
        pickup_note=pickup_note.strip() if pickup_note and pickup_note.strip() else None,
        food_safety_checked=bool(food_safety_checked),
        handover_note=handover_note.strip() if handover_note and handover_note.strip() else None,
        status="alerted",
        created_at=effective_now,
        updated_at=effective_now,
    )
    db.add(alert)
    db.flush()

    spec = MEAL_SLOT_SPECS.get(meal.meal_type)
    slot_name = spec.display_name if spec else meal.meal_type.title()
    plate_word = "plate" if available_plates == 1 else "plates"
    notify_role(
        db,
        role="manager",
        notif_type="surplus_alert_sent",
        title=f"Surplus Alert: {available_plates} {plate_word} ({slot_name})",
        message=f"Dispatched to {SURPLUS_TARGET_LABELS.get(target_group, target_group)}.",
        related_id=alert.id,
        now_utc=effective_now,
    )
    notify_role(
        db,
        role="dean",
        notif_type="dean_institutional_update",
        title=f"Food Donation Alert: {available_plates} {plate_word}",
        message=f"{slot_name} surplus offered to {SURPLUS_TARGET_LABELS.get(target_group, target_group)}.",
        related_id=alert.id,
        now_utc=effective_now,
        pref_key="institutional_updates",
    )
    db.commit()
    db.refresh(alert)
    return SurplusAlertView(
        alert=alert,
        meal=meal,
        share_message=_format_surplus_share_message(alert, meal),
    )


def update_surplus_alert_status(
    db: Session,
    alert_id: int,
    new_status: str,
    now_utc: datetime | None = None,
) -> SurplusAlertView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    alert = db.get(SurplusAlert, alert_id)
    if alert is None:
        raise NotFoundError("Surplus alert not found.")
    meal = db.get(Meal, alert.meal_id)
    if meal is None:
        raise NotFoundError("Referenced meal not found.")
    alert.status = new_status
    alert.updated_at = effective_now
    db.commit()
    db.refresh(alert)
    return SurplusAlertView(
        alert=alert,
        meal=meal,
        share_message=_format_surplus_share_message(alert, meal),
    )


def list_surplus_alerts(db: Session, meal_id: int | None = None) -> list[SurplusAlertView]:
    stmt = select(SurplusAlert).order_by(SurplusAlert.created_at.desc(), SurplusAlert.id.desc())
    if meal_id is not None:
        stmt = stmt.where(SurplusAlert.meal_id == meal_id)
    rows = db.execute(stmt.limit(30)).scalars().all()
    results: list[SurplusAlertView] = []
    for row in rows:
        meal = db.get(Meal, row.meal_id)
        if meal is not None:
            results.append(
                SurplusAlertView(
                    alert=row,
                    meal=meal,
                    share_message=_format_surplus_share_message(row, meal),
                )
            )
    return results
