"""Complaints, Chief Warden contact settings, and FS&CW Odisha escalation service."""

from __future__ import annotations

import os
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import Complaint, ComplaintEscalationLog, EscalationSettings, Meal, User
from .ledger import ForbiddenError, InvalidStateError, NotFoundError
from .notifications import notify_role, notify_user

DEFAULT_PORTAL_NAME = (
    "Food Supplies & Consumer Welfare Department (FS&CW), Government of Odisha"
)
DEFAULT_PORTAL_URL = "https://food.odisha.gov.in"
SLA_ESCALATION_DAYS = 7
SLA_ESCALATION_HOURS = SLA_ESCALATION_DAYS * 24
ESCALATED_STATUSES = ("escalated_overdue", "escalated_warden", "escalated_fscw")
AUTO_ESCALATABLE_STATUSES = ("open", "in_review", "action_taken")


@dataclass(frozen=True)
class ComplaintView:
    complaint: Complaint
    student_name: str
    hours_open: int
    days_open: int
    sla_days_remaining: int
    is_overdue: bool
    escalation_recommended: bool
    escalation_logs: list[ComplaintEscalationLog]


def get_or_create_escalation_settings(
    db: Session, now_utc: datetime | None = None
) -> EscalationSettings:
    settings = db.get(EscalationSettings, 1)
    if settings is None:
        effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
        settings = EscalationSettings(
            id=1,
            chief_warden_name=os.getenv("CHIEF_WARDEN_NAME", "College Chief Warden").strip()
            or "College Chief Warden",
            chief_warden_phone=(os.getenv("CHIEF_WARDEN_PHONE") or "").strip() or None,
            chief_warden_email=(os.getenv("CHIEF_WARDEN_EMAIL") or "").strip().lower() or None,
            campus_doctor_name=os.getenv("CAMPUS_DOCTOR_NAME", "Campus Emergency Doctor").strip()
            or "Campus Emergency Doctor",
            campus_doctor_phone=(os.getenv("CAMPUS_DOCTOR_PHONE") or "").strip() or None,
            campus_doctor_email=(os.getenv("CAMPUS_DOCTOR_EMAIL") or "").strip().lower() or None,
            infirmary_location=(os.getenv("INFIRMARY_LOCATION") or "").strip() or None,
            portal_name=DEFAULT_PORTAL_NAME,
            portal_url=DEFAULT_PORTAL_URL,
            escalation_hours=24,
            updated_at=effective_now,
        )
        db.add(settings)
        db.commit()
        db.refresh(settings)
    return settings


def update_escalation_settings(
    db: Session,
    *,
    chief_warden_name: str | None = None,
    chief_warden_phone: str | None = None,
    chief_warden_email: str | None = None,
    campus_doctor_name: str | None = None,
    campus_doctor_phone: str | None = None,
    campus_doctor_email: str | None = None,
    infirmary_location: str | None = None,
    portal_name: str | None = None,
    portal_url: str | None = None,
    escalation_hours: int | None = None,
    mess_name: str | None = None,
    default_pickup_gate: str | None = None,
    notify_7day_escalations: bool | None = None,
    notify_new_complaints: bool | None = None,
    notify_topup_requests: bool | None = None,
    update_phone: bool = False,
    update_email: bool = False,
    update_doctor_phone: bool = False,
    update_doctor_email: bool = False,
    update_infirmary: bool = False,
    now_utc: datetime | None = None,
) -> EscalationSettings:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    settings = get_or_create_escalation_settings(db, now_utc=effective_now)
    if chief_warden_name is not None:
        settings.chief_warden_name = chief_warden_name.strip()
    if update_phone:
        settings.chief_warden_phone = chief_warden_phone
    if update_email:
        settings.chief_warden_email = chief_warden_email
    if campus_doctor_name is not None:
        settings.campus_doctor_name = campus_doctor_name.strip()
    if update_doctor_phone:
        settings.campus_doctor_phone = campus_doctor_phone
    if update_doctor_email:
        settings.campus_doctor_email = campus_doctor_email
    if update_infirmary:
        cleaned_loc = (infirmary_location or "").strip()
        settings.infirmary_location = cleaned_loc or None
    if portal_name is not None:
        settings.portal_name = portal_name.strip()
    if portal_url is not None:
        settings.portal_url = portal_url.strip()
    if escalation_hours is not None:
        settings.escalation_hours = escalation_hours
    if mess_name is not None:
        settings.mess_name = mess_name.strip()
    if default_pickup_gate is not None:
        settings.default_pickup_gate = default_pickup_gate.strip()
    if notify_7day_escalations is not None:
        settings.notify_7day_escalations = bool(notify_7day_escalations)
    if notify_new_complaints is not None:
        settings.notify_new_complaints = bool(notify_new_complaints)
    if notify_topup_requests is not None:
        settings.notify_topup_requests = bool(notify_topup_requests)
    settings.updated_at = effective_now
    db.commit()
    db.refresh(settings)
    return settings


def _append_note(existing: str | None, addition: str | None) -> str | None:
    cleaned_add = (addition or "").strip()
    if not cleaned_add:
        return existing
    if existing and existing.strip():
        return f"{existing.strip()} | {cleaned_add}"
    return cleaned_add


def _to_view(
    complaint: Complaint,
    student_name: str,
    escalation_hours: int,
    effective_now: datetime,
    escalation_logs: list[ComplaintEscalationLog] | None = None,
) -> ComplaintView:
    created = ensure_utc(complaint.created_at)
    end_ref = ensure_utc(complaint.resolved_at) if complaint.resolved_at else effective_now
    elapsed_seconds = max(0, int((end_ref - created).total_seconds()))
    hours_open = elapsed_seconds // 3600
    days_open = elapsed_seconds // 86400
    is_overdue = complaint.status != "resolved" and (
        complaint.status == "escalated_overdue" or hours_open >= SLA_ESCALATION_HOURS
    )
    sla_days_remaining = (
        0 if complaint.status == "resolved" else max(0, SLA_ESCALATION_DAYS - days_open)
    )
    escalation_recommended = (
        complaint.status != "resolved" and hours_open >= escalation_hours
    )
    return ComplaintView(
        complaint=complaint,
        student_name=student_name,
        hours_open=hours_open,
        days_open=days_open,
        sla_days_remaining=sla_days_remaining,
        is_overdue=is_overdue,
        escalation_recommended=escalation_recommended,
        escalation_logs=list(escalation_logs or []),
    )


def _fetch_logs_map(
    db: Session, complaint_ids: list[int]
) -> dict[int, list[ComplaintEscalationLog]]:
    if not complaint_ids:
        return {}
    logs = (
        db.execute(
            select(ComplaintEscalationLog)
            .where(ComplaintEscalationLog.complaint_id.in_(complaint_ids))
            .order_by(ComplaintEscalationLog.created_at.asc(), ComplaintEscalationLog.id.asc())
        )
        .scalars()
        .all()
    )
    grouped: dict[int, list[ComplaintEscalationLog]] = {}
    for entry in logs:
        grouped.setdefault(entry.complaint_id, []).append(entry)
    return grouped


_ESCALATE_TTL_SECONDS = 15.0
_last_escalate_mono: float = 0.0


def auto_escalate_overdue_complaints(
    db: Session, now_utc: datetime | None = None
) -> int:
    """Auto-transition complaints unresolved past 7 days to escalated_overdue with audit log."""
    global _last_escalate_mono
    if os.getenv("VERCEL"):
        mono = time.monotonic()
        if (mono - _last_escalate_mono) < _ESCALATE_TTL_SECONDS:
            return 0
        _last_escalate_mono = mono

    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    cutoff = effective_now - timedelta(days=SLA_ESCALATION_DAYS)

    # Fast non-locking probe so normal Complaints reads skip SELECT ... FOR UPDATE.
    has_overdue = db.execute(
        select(Complaint.id)
        .where(
            Complaint.status.in_(AUTO_ESCALATABLE_STATUSES),
            Complaint.created_at <= cutoff,
        )
        .limit(1)
    ).scalar_one_or_none()
    if has_overdue is None:
        return 0

    stmt = (
        select(Complaint)
        .where(
            Complaint.status.in_(AUTO_ESCALATABLE_STATUSES),
            Complaint.created_at <= cutoff,
        )
        .order_by(Complaint.id.asc())
    )
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()

    overdue_rows = db.execute(stmt).scalars().all()
    if not overdue_rows:
        return 0

    settings = get_or_create_escalation_settings(db, now_utc=effective_now)
    escalated_count = 0
    try:
        for complaint in overdue_rows:
            prev_status = complaint.status
            complaint.status = "escalated_overdue"
            complaint.escalated_at = complaint.escalated_at or effective_now
            complaint.updated_at = effective_now
            sla_msg = (
                f"Auto-escalated after {SLA_ESCALATION_DAYS} days unresolved (7-day SLA breach). "
                f"Escalated for review by {settings.chief_warden_name}."
            )
            complaint.escalation_note = _append_note(complaint.escalation_note, sla_msg)
            db.add(
                ComplaintEscalationLog(
                    complaint_id=complaint.id,
                    trigger_type="auto_7day_sla",
                    previous_status=prev_status,
                    new_status="escalated_overdue",
                    message=sla_msg,
                    created_at=effective_now,
                )
            )
            notify_role(
                db,
                role="manager",
                notif_type="complaint_escalated",
                title=f"7-Day Overdue · Issue #{complaint.id}: {complaint.title}",
                message=sla_msg,
                related_id=complaint.id,
                now_utc=effective_now,
            )
            cat_label = complaint.category.replace("_", " ").title()
            notify_role(
                db,
                role="dean",
                notif_type="dean_overdue_grievance",
                title=f"7-Day Overdue Grievance (#{complaint.id})",
                message=(
                    f"Category: {cat_label} has exceeded the 7-day SLA unresolved. "
                    "Review aggregate counts in the Executive Dashboard."
                ),
                related_id=complaint.id,
                now_utc=effective_now,
                pref_key="overdue_grievances",
            )
            notify_user(
                db,
                user_id=complaint.student_id,
                notif_type="complaint_escalated",
                title=f"Issue Auto-Escalated (#{complaint.id})",
                message=(
                    f"'{complaint.title}' crossed the 7-day SLA unresolved and has been "
                    "flagged Escalated (Overdue) at the top of the Admin/Warden queue."
                ),
                related_id=complaint.id,
                now_utc=effective_now,
            )
            escalated_count += 1
        db.commit()
    except Exception:
        db.rollback()
        raise
    return escalated_count


def create_complaint(
    db: Session,
    student_id: int,
    category: str,
    severity: str,
    title: str,
    description: str,
    meal_id: int | None = None,
    now_utc: datetime | None = None,
) -> ComplaintView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        student = db.get(User, student_id)
        if student is None:
            raise NotFoundError("Student not found.")

        if meal_id is not None and db.get(Meal, meal_id) is None:
            raise NotFoundError("Referenced meal not found.")

        settings = get_or_create_escalation_settings(db, now_utc=effective_now)
        complaint = Complaint(
            student_id=student_id,
            meal_id=meal_id,
            category=category,
            severity=severity,
            title=title.strip(),
            description=description.strip(),
            status="open",
            created_at=effective_now,
            updated_at=effective_now,
        )
        db.add(complaint)
        db.flush()

        notify_role(
            db,
            role="manager",
            notif_type="complaint_created",
            title=f"New {severity.title()} Complaint: {complaint.title}",
            message=f"{student.name} reported a {category.replace('_', ' ')} issue.",
            related_id=complaint.id,
            now_utc=effective_now,
        )
        if severity == "urgent":
            cat_label = category.replace("_", " ").title()
            notify_role(
                db,
                role="dean",
                notif_type="dean_urgent_grievance",
                title=f"Urgent Grievance Logged (#{complaint.id})",
                message=(
                    f"Category: {cat_label}. "
                    "Check anonymized grievance totals in the Executive Dashboard."
                ),
                related_id=complaint.id,
                now_utc=effective_now,
                pref_key="urgent_grievances",
            )
        db.commit()
        db.refresh(complaint)
        return _to_view(complaint, student.name, settings.escalation_hours, effective_now)
    except Exception:
        db.rollback()
        raise


def list_complaints(
    db: Session, viewer: User, now_utc: datetime | None = None
) -> list[ComplaintView]:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    auto_escalate_overdue_complaints(db, now_utc=effective_now)
    settings = get_or_create_escalation_settings(db, now_utc=effective_now)

    stmt = select(Complaint, User.name).join(User, User.id == Complaint.student_id)
    if viewer.role != "manager":
        stmt = stmt.where(Complaint.student_id == viewer.id)
    stmt = stmt.order_by(Complaint.created_at.desc(), Complaint.id.desc())
    rows = db.execute(stmt).all()
    logs_map = _fetch_logs_map(db, [complaint.id for complaint, _ in rows])

    if viewer.role == "manager":
        status_priority = {
            "escalated_overdue": 0,
            "escalated_fscw": 1,
            "escalated_warden": 2,
            "open": 3,
            "in_review": 3,
            "action_taken": 3,
            "resolved": 4,
        }
        rows = sorted(
            rows,
            key=lambda item: (
                status_priority.get(item[0].status, 3),
                ensure_utc(item[0].created_at).timestamp()
                if status_priority.get(item[0].status, 3) <= 2
                else -ensure_utc(item[0].created_at).timestamp(),
                -item[0].id,
            ),
        )

    return [
        _to_view(
            complaint,
            name,
            settings.escalation_hours,
            effective_now,
            escalation_logs=logs_map.get(complaint.id, []),
        )
        for complaint, name in rows
    ]


def respond_to_complaint(
    db: Session,
    complaint_id: int,
    new_status: str,
    manager_response: str,
    now_utc: datetime | None = None,
) -> ComplaintView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    if new_status not in ("in_review", "action_taken"):
        raise InvalidStateError(
            "Only the student who raised this issue can mark it as resolved."
        )
    try:
        complaint = db.get(Complaint, complaint_id)
        if complaint is None:
            raise NotFoundError("Complaint not found.")
        if complaint.status == "resolved":
            raise InvalidStateError("Complaint is already resolved.")

        settings = get_or_create_escalation_settings(db, now_utc=effective_now)
        student = db.get(User, complaint.student_id)
        student_name = student.name if student else "Student"

        # Preserve escalated flags so manager updates never clear SLA/warden escalations.
        if complaint.status not in ESCALATED_STATUSES:
            complaint.status = new_status
        complaint.manager_response = manager_response.strip()
        complaint.updated_at = effective_now

        status_label = "Action Taken" if new_status == "action_taken" else "In Progress"
        notify_user(
            db,
            user_id=complaint.student_id,
            notif_type="complaint_updated",
            title=f"{status_label}: {complaint.title}",
            message=f"{complaint.manager_response} — Please review and confirm resolution.",
            related_id=complaint.id,
            now_utc=effective_now,
        )
        db.commit()
        db.refresh(complaint)
        logs_map = _fetch_logs_map(db, [complaint.id])
        return _to_view(
            complaint,
            student_name,
            settings.escalation_hours,
            effective_now,
            escalation_logs=logs_map.get(complaint.id, []),
        )
    except Exception:
        db.rollback()
        raise


def student_resolve_complaint(
    db: Session,
    student_id: int,
    complaint_id: int,
    action: str,
    note: str | None = None,
    resolution_rating: int | None = None,
    now_utc: datetime | None = None,
) -> ComplaintView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        complaint = db.get(Complaint, complaint_id)
        if complaint is None:
            raise NotFoundError("Complaint not found.")
        if complaint.student_id != student_id:
            raise ForbiddenError("Only the student who filed this issue can resolve or follow up on it.")

        settings = get_or_create_escalation_settings(db, now_utc=effective_now)
        student = db.get(User, student_id)
        student_name = student.name if student else "Student"
        cleaned_note = (note or "").strip()

        if action == "confirm_resolve":
            if complaint.status == "resolved":
                raise InvalidStateError("Complaint is already resolved.")
            complaint.status = "resolved"
            complaint.resolved_at = effective_now
            complaint.updated_at = effective_now
            if resolution_rating is not None:
                complaint.resolution_rating = int(resolution_rating)
            if cleaned_note:
                complaint.escalation_note = _append_note(
                    complaint.escalation_note, f"Student confirmed: {cleaned_note}"
                )
            notify_role(
                db,
                role="manager",
                notif_type="complaint_resolved",
                title=f"Issue Resolved by Student #{complaint.id}",
                message=f"{student_name} confirmed '{complaint.title}' is resolved.",
                related_id=complaint.id,
                now_utc=effective_now,
            )
            notify_role(
                db,
                role="dean",
                notif_type="dean_institutional_update",
                title=f"Grievance Resolved (#{complaint.id})",
                message="A hostel mess grievance was confirmed resolved.",
                related_id=complaint.id,
                now_utc=effective_now,
                pref_key="institutional_updates",
            )
        elif action == "follow_up":
            if len(cleaned_note) < 3:
                raise InvalidStateError(
                    "Please add a brief note explaining why this issue is not resolved."
                )
            if complaint.status not in ESCALATED_STATUSES:
                complaint.status = "open"
            complaint.resolved_at = None
            complaint.updated_at = effective_now
            complaint.escalation_note = _append_note(
                complaint.escalation_note, f"Student follow-up: {cleaned_note}"
            )
            notify_role(
                db,
                role="manager",
                notif_type="complaint_updated",
                title=f"Follow-Up Requested #{complaint.id}: {complaint.title}",
                message=f"{student_name}: {cleaned_note}",
                related_id=complaint.id,
                now_utc=effective_now,
            )
        else:
            raise InvalidStateError(f"Unsupported resolution action: {action}")

        db.commit()
        db.refresh(complaint)
        logs_map = _fetch_logs_map(db, [complaint.id])
        return _to_view(
            complaint,
            student_name,
            settings.escalation_hours,
            effective_now,
            escalation_logs=logs_map.get(complaint.id, []),
        )
    except Exception:
        db.rollback()
        raise


def escalate_complaint(
    db: Session,
    student_id: int,
    complaint_id: int,
    target: str,
    note: str | None = None,
    now_utc: datetime | None = None,
) -> ComplaintView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        complaint = db.get(Complaint, complaint_id)
        if complaint is None:
            raise NotFoundError("Complaint not found.")
        if complaint.student_id != student_id:
            raise ForbiddenError("You can only escalate your own complaints.")
        if complaint.status == "resolved":
            raise InvalidStateError("Resolved complaints cannot be escalated.")

        settings = get_or_create_escalation_settings(db, now_utc=effective_now)
        student = db.get(User, student_id)
        student_name = student.name if student else "Student"
        prev_status = complaint.status

        if target == "warden":
            if complaint.status == "escalated_fscw":
                raise InvalidStateError("Complaint is already escalated to the FS&CW Odisha portal.")
            complaint.status = "escalated_warden"
            label = f"Chief Warden ({settings.chief_warden_name})"
            trigger_type = "student_warden"
        elif target == "fscw":
            complaint.status = "escalated_fscw"
            label = settings.portal_name
            trigger_type = "student_fscw"
        else:
            raise InvalidStateError(f"Unsupported escalation target: {target}")

        cleaned_note = note.strip() if note and note.strip() else None
        complaint.escalation_note = _append_note(complaint.escalation_note, cleaned_note)
        complaint.escalated_at = effective_now
        complaint.updated_at = effective_now

        detail = f"{student_name} escalated complaint #{complaint.id} ('{complaint.title}') to {label}."
        if cleaned_note:
            detail = f"{detail} Note: {cleaned_note}"

        db.add(
            ComplaintEscalationLog(
                complaint_id=complaint.id,
                trigger_type=trigger_type,
                previous_status=prev_status,
                new_status=complaint.status,
                message=detail,
                created_at=effective_now,
            )
        )
        notify_role(
            db,
            role="manager",
            notif_type="complaint_escalated",
            title=f"Escalated #{complaint.id}: {complaint.title}",
            message=detail,
            related_id=complaint.id,
            now_utc=effective_now,
        )
        cat_label = complaint.category.replace("_", " ").title()
        notify_role(
            db,
            role="dean",
            notif_type="dean_urgent_grievance",
            title=f"Escalated Grievance (#{complaint.id})",
            message=(
                f"Category: {cat_label} escalated to {label}. "
                "Review anonymized SLA totals in the Executive Dashboard."
            ),
            related_id=complaint.id,
            now_utc=effective_now,
            pref_key="urgent_grievances",
        )
        db.commit()
        db.refresh(complaint)
        logs_map = _fetch_logs_map(db, [complaint.id])
        return _to_view(
            complaint,
            student_name,
            settings.escalation_hours,
            effective_now,
            escalation_logs=logs_map.get(complaint.id, []),
        )
    except Exception:
        db.rollback()
        raise
