"""Automatic attendance-synced monthly mess billing & month-end finalization."""

from __future__ import annotations

import re
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import (
    CanteenTransaction,
    CreditLedger,
    Meal,
    MealCheckin,
    MealPreference,
    MealTransfer,
    MonthlyBill,
    User,
)
from ..schedules import IST, ist_today
from ..schemas import format_paise_rupees

MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def current_ist_month(now_utc: datetime | None = None) -> str:
    d = ist_today(ensure_utc(now_utc or datetime.now(timezone.utc)))
    return f"{d.year:04d}-{d.month:02d}"


def prev_ist_month(month_str: str) -> str:
    y, m = int(month_str[:4]), int(month_str[5:7])
    if m == 1:
        return f"{y - 1:04d}-12"
    return f"{y:04d}-{m - 1:02d}"


def month_date_bounds(month_str: str) -> tuple[date, date, datetime, datetime]:
    """Return `(start_date, end_date_inclusive, start_utc, end_utc_exclusive)` in IST."""
    if not MONTH_RE.match(month_str):
        raise ValueError("Month must be in YYYY-MM format.")
    y, m = int(month_str[:4]), int(month_str[5:7])
    start_d = date(y, m, 1)
    if m == 12:
        next_start_d = date(y + 1, 1, 1)
    else:
        next_start_d = date(y, m + 1, 1)
    end_d = next_start_d - timedelta(days=1)
    start_utc = datetime.combine(start_d, time.min, tzinfo=IST).astimezone(timezone.utc)
    end_utc = datetime.combine(next_start_d, time.min, tzinfo=IST).astimezone(timezone.utc)
    return start_d, end_d, start_utc, end_utc


def serialize_bill(bill: MonthlyBill, user: User | None = None) -> dict[str, object]:
    return {
        "id": bill.id,
        "user_id": bill.user_id,
        "student_id": user.student_id if user else None,
        "student_name": user.name if user else None,
        "hostel_block": user.hostel_block if user else None,
        "room_no": user.room_no if user else None,
        "bill_month": bill.bill_month,
        "role": bill.role_snapshot,
        "meals_scheduled_count": bill.meals_scheduled_count,
        "meals_attended_count": bill.meals_attended_count,
        "meals_skipped_count": bill.meals_skipped_count,
        "meals_missed_count": bill.meals_missed_count,
        "gross_meal_charge_paise": bill.gross_meal_charge_paise,
        "gross_meal_charge_rupees": format_paise_rupees(bill.gross_meal_charge_paise),
        "attended_meal_value_paise": bill.attended_meal_value_paise,
        "attended_meal_value_rupees": format_paise_rupees(bill.attended_meal_value_paise),
        "skip_credits_paise": bill.skip_credits_paise,
        "skip_credits_rupees": format_paise_rupees(bill.skip_credits_paise),
        "guest_passes_paise": bill.guest_passes_paise,
        "guest_passes_rupees": format_paise_rupees(bill.guest_passes_paise),
        "special_requests_paise": bill.special_requests_paise,
        "special_requests_rupees": format_paise_rupees(bill.special_requests_paise),
        "walkin_penalties_paise": bill.walkin_penalties_paise,
        "walkin_penalties_rupees": format_paise_rupees(bill.walkin_penalties_paise),
        "compensation_credits_paise": bill.compensation_credits_paise,
        "compensation_credits_rupees": format_paise_rupees(bill.compensation_credits_paise),
        "topups_paise": bill.topups_paise,
        "topups_rupees": format_paise_rupees(bill.topups_paise),
        "canteen_spend_paise": bill.canteen_spend_paise,
        "canteen_spend_rupees": format_paise_rupees(bill.canteen_spend_paise),
        "net_payable_paise": bill.net_payable_paise,
        "net_payable_rupees": format_paise_rupees(bill.net_payable_paise),
        "closing_balance_paise": bill.closing_balance_paise,
        "closing_balance_rupees": format_paise_rupees(bill.closing_balance_paise),
        "status": bill.status,
        "finalized_at": ensure_utc(bill.finalized_at).isoformat() if bill.finalized_at else None,
        "updated_at": ensure_utc(bill.updated_at).isoformat(),
    }


def sync_user_monthly_bill(
    db: Session,
    user: User,
    bill_month: str,
    now_utc: datetime | None = None,
    *,
    auto_finalize_past: bool = True,
    force_finalize: bool = False,
    commit: bool = True,
) -> MonthlyBill:
    """Recompute and upsert a student or day scholar's MonthlyBill from live DB truth."""
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    if user.role not in ("student", "day_scholar"):
        raise ValueError("Monthly bills apply only to Hostel Students and Day Scholars.")

    start_d, end_d, start_utc, end_utc = month_date_bounds(bill_month)
    bill = db.execute(
        select(MonthlyBill).where(
            MonthlyBill.user_id == user.id,
            MonthlyBill.bill_month == bill_month,
        )
    ).scalar_one_or_none()

    if bill is None:
        bill = MonthlyBill(
            user_id=user.id,
            bill_month=bill_month,
            role_snapshot=user.role,
            status="accruing",
            updated_at=effective_now,
        )
        db.add(bill)

    bill.role_snapshot = user.role

    if user.role == "day_scholar":
        txs = (
            db.execute(
                select(CanteenTransaction).where(
                    CanteenTransaction.user_id == user.id,
                    CanteenTransaction.created_at >= start_utc,
                    CanteenTransaction.created_at < end_utc,
                )
            )
            .scalars()
            .all()
        )
        canteen_spend = sum(
            -tx.delta_paise for tx in txs if tx.tx_type in ("canteen_scan", "shared_scan") and tx.delta_paise < 0
        )
        topups = sum(tx.delta_paise for tx in txs if tx.tx_type == "topup" and tx.delta_paise > 0)
        refunds = sum(tx.delta_paise for tx in txs if tx.tx_type == "refund" and tx.delta_paise > 0)
        visits = sum(1 for tx in txs if tx.tx_type in ("canteen_scan", "shared_scan"))

        bill.meals_scheduled_count = 0
        bill.meals_attended_count = visits
        bill.meals_skipped_count = 0
        bill.meals_missed_count = 0
        bill.gross_meal_charge_paise = 0
        bill.attended_meal_value_paise = 0
        bill.skip_credits_paise = 0
        bill.guest_passes_paise = 0
        bill.special_requests_paise = 0
        bill.walkin_penalties_paise = 0
        bill.compensation_credits_paise = refunds
        bill.topups_paise = topups
        bill.canteen_spend_paise = canteen_spend
        bill.net_payable_paise = 0  # Prepaid canteen balance.
        bill.closing_balance_paise = int(user.canteen_balance_paise or 0)
    else:
        meals = (
            db.execute(
                select(Meal).where(Meal.meal_date >= start_d, Meal.meal_date <= end_d)
            )
            .scalars()
            .all()
        )
        meal_map = {m.id: m for m in meals}
        meal_ids = list(meal_map.keys())
        gross_charge = sum(int(m.credit_value_paise) for m in meals)

        skipped_ids: set[int] = set()
        attended_ids: set[int] = set()
        transferred_out_ids: set[int] = set()
        if meal_ids:
            skipped_ids = set(
                db.execute(
                    select(MealPreference.meal_id).where(
                        MealPreference.user_id == user.id,
                        MealPreference.meal_id.in_(meal_ids),
                        MealPreference.status == "skipped",
                    )
                )
                .scalars()
                .all()
            )
            attended_ids = set(
                db.execute(
                    select(MealCheckin.meal_id).where(
                        MealCheckin.user_id == user.id,
                        MealCheckin.meal_id.in_(meal_ids),
                    )
                )
                .scalars()
                .all()
            )
            tr_rows = db.execute(
                select(MealTransfer.meal_id, MealTransfer.status).where(
                    MealTransfer.from_user_id == user.id,
                    MealTransfer.meal_id.in_(meal_ids),
                    MealTransfer.status.in_(("active", "used")),
                )
            ).all()
            for mid, tr_status in tr_rows:
                transferred_out_ids.add(int(mid))
                if tr_status == "used":
                    attended_ids.add(int(mid))

        ended_ids = {m.id for m in meals if ensure_utc(m.ends_at) < effective_now}
        user_created_utc = ensure_utc(user.created_at) if user.created_at is not None else None
        missed_cnt = sum(
            1
            for mid in ended_ids
            if mid not in skipped_ids
            and mid not in attended_ids
            and mid not in transferred_out_ids
            and (user_created_utc is None or ensure_utc(meal_map[mid].starts_at) >= user_created_utc)
        )
        attended_value = sum(int(meal_map[mid].credit_value_paise) for mid in attended_ids if mid in meal_map)

        ledger_rows = (
            db.execute(
                select(CreditLedger).where(
                    CreditLedger.user_id == user.id,
                    CreditLedger.created_at >= start_utc,
                    CreditLedger.created_at < end_utc,
                )
            )
            .scalars()
            .all()
        )
        all_bal_rows = (
            db.execute(
                select(CreditLedger.delta_paise).where(CreditLedger.user_id == user.id)
            )
            .scalars()
            .all()
        )
        closing_bal = int(sum(all_bal_rows))

        skip_net = sum(
            int(r.delta_paise) for r in ledger_rows if r.tx_type in ("opt_out_credit", "opt_in_reversal")
        )
        guest_net = -sum(
            int(r.delta_paise) for r in ledger_rows if r.tx_type in ("guest_pass_debit", "guest_pass_refund")
        )
        special_net = -sum(
            int(r.delta_paise) for r in ledger_rows if r.tx_type in ("special_request_debit", "special_request_refund")
        )
        walkin_net = -sum(int(r.delta_paise) for r in ledger_rows if r.tx_type == "walkin_penalty")
        comp_credits = sum(
            int(r.delta_paise) for r in ledger_rows if r.tx_type == "missed_meal_compensation"
        )
        topups = sum(int(r.delta_paise) for r in ledger_rows if r.tx_type == "wallet_topup")

        skip_credits_pos = max(0, skip_net)
        guest_pos = max(0, guest_net)
        special_pos = max(0, special_net)
        walkin_pos = max(0, walkin_net)
        comp_pos = max(0, comp_credits)

        net_payable = max(
            0,
            gross_charge - skip_credits_pos + guest_pos + special_pos + walkin_pos - comp_pos,
        )

        bill.meals_scheduled_count = len(meals)
        bill.meals_attended_count = len(attended_ids)
        bill.meals_skipped_count = len(skipped_ids)
        bill.meals_missed_count = missed_cnt
        bill.gross_meal_charge_paise = gross_charge
        bill.attended_meal_value_paise = attended_value
        bill.skip_credits_paise = skip_credits_pos
        bill.guest_passes_paise = guest_pos
        bill.special_requests_paise = special_pos
        bill.walkin_penalties_paise = walkin_pos
        bill.compensation_credits_paise = comp_pos
        bill.topups_paise = max(0, topups)
        bill.canteen_spend_paise = 0
        bill.net_payable_paise = net_payable
        bill.closing_balance_paise = max(0, closing_bal)

    cur_month = current_ist_month(effective_now)
    should_finalize = force_finalize or (auto_finalize_past and bill_month < cur_month)
    if should_finalize and bill.status != "finalized":
        bill.status = "finalized"
        bill.finalized_at = effective_now

    bill.updated_at = effective_now
    if commit:
        db.commit()
        db.refresh(bill)
    else:
        db.flush()
    return bill


def sync_all_monthly_bills(
    db: Session,
    bill_month: str,
    now_utc: datetime | None = None,
    *,
    force_finalize: bool = False,
) -> list[tuple[MonthlyBill, User]]:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    users = (
        db.execute(
            select(User)
            .where(User.role.in_(("student", "day_scholar")))
            .order_by(User.role.asc(), User.name.asc())
        )
        .scalars()
        .all()
    )
    results: list[tuple[MonthlyBill, User]] = []
    for u in users:
        bill = sync_user_monthly_bill(
            db,
            u,
            bill_month,
            effective_now,
            auto_finalize_past=True,
            force_finalize=force_finalize,
            commit=False,
        )
        results.append((bill, u))
    db.commit()
    for bill, _ in results:
        db.refresh(bill)
    return results


def auto_finalize_past_month_bills(db: Session, now_utc: datetime | None = None) -> int:
    """Ensure the previous IST month is auto-billed and finalized for all students."""
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    prev_m = prev_ist_month(current_ist_month(effective_now))
    users = (
        db.execute(select(User).where(User.role.in_(("student", "day_scholar"))))
        .scalars()
        .all()
    )
    if not users:
        return 0
    existing_final = set(
        db.execute(
            select(MonthlyBill.user_id).where(
                MonthlyBill.bill_month == prev_m,
                MonthlyBill.status == "finalized",
            )
        )
        .scalars()
        .all()
    )
    finalized_now = 0
    for u in users:
        if u.id in existing_final:
            continue
        sync_user_monthly_bill(
            db,
            u,
            prev_m,
            effective_now,
            auto_finalize_past=True,
            force_finalize=True,
            commit=False,
        )
        finalized_now += 1
    if finalized_now > 0:
        db.commit()
    return finalized_now
