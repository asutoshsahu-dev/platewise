"""Complaints, Chief Warden contact settings, and FS&CW Odisha escalation service."""

from __future__ import annotations

import os
from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import Complaint, EscalationSettings, Meal, User
from .ledger import ForbiddenError, InvalidStateError, NotFoundError
from .notifications import notify_role, notify_user

DEFAULT_PORTAL_NAME = (
    "Food Supplies & Consumer Welfare Department (FS&CW), Government of Odisha"
)
DEFAULT_PORTAL_URL = "https://food.odisha.gov.in"


@dataclass(frozen=True)
class ComplaintView:
    complaint: Complaint
    student_name: str
    hours_open: int
    escalation_recommended: bool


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
    settings.updated_at = effective_now
    db.commit()
    db.refresh(settings)
    return settings


def _to_view(
    complaint: Complaint,
    student_name: str,
    escalation_hours: int,
    effective_now: datetime,
) -> ComplaintView:
    created = ensure_utc(complaint.created_at)
    end_ref = ensure_utc(complaint.resolved_at) if complaint.resolved_at else effective_now
    hours_open = max(0, int((end_ref - created).total_seconds() // 3600))
    escalation_recommended = (
        complaint.status != "resolved" and hours_open >= escalation_hours
    )
    return ComplaintView(
        complaint=complaint,
        student_name=student_name,
        hours_open=hours_open,
        escalation_recommended=escalation_recommended,
    )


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
    settings = get_or_create_escalation_settings(db, now_utc=effective_now)

    stmt = select(Complaint, User.name).join(User, User.id == Complaint.student_id)
    if viewer.role != "manager":
        stmt = stmt.where(Complaint.student_id == viewer.id)
    stmt = stmt.order_by(Complaint.created_at.desc(), Complaint.id.desc())
    rows = db.execute(stmt).all()
    return [
        _to_view(complaint, name, settings.escalation_hours, effective_now)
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
    try:
        complaint = db.get(Complaint, complaint_id)
        if complaint is None:
            raise NotFoundError("Complaint not found.")
        if complaint.status == "resolved":
            raise InvalidStateError("Complaint is already resolved.")

        settings = get_or_create_escalation_settings(db, now_utc=effective_now)
        student = db.get(User, complaint.student_id)
        student_name = student.name if student else "Student"

        complaint.status = new_status
        complaint.manager_response = manager_response.strip()
        complaint.updated_at = effective_now
        if new_status == "resolved":
            complaint.resolved_at = effective_now

        notif_type = "complaint_resolved" if new_status == "resolved" else "complaint_updated"
        notify_user(
            db,
            user_id=complaint.student_id,
            notif_type=notif_type,
            title=f"Complaint {'Resolved' if new_status == 'resolved' else 'Updated'}: {complaint.title}",
            message=complaint.manager_response,
            related_id=complaint.id,
            now_utc=effective_now,
        )
        db.commit()
        db.refresh(complaint)
        return _to_view(complaint, student_name, settings.escalation_hours, effective_now)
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

        if target == "warden":
            if complaint.status == "escalated_fscw":
                raise InvalidStateError("Complaint is already escalated to the FS&CW Odisha portal.")
            complaint.status = "escalated_warden"
            label = f"Chief Warden ({settings.chief_warden_name})"
        elif target == "fscw":
            complaint.status = "escalated_fscw"
            label = settings.portal_name
        else:
            raise InvalidStateError(f"Unsupported escalation target: {target}")

        complaint.escalation_note = note.strip() if note and note.strip() else None
        complaint.escalated_at = effective_now
        complaint.updated_at = effective_now

        detail = f"{student_name} escalated complaint #{complaint.id} ('{complaint.title}') to {label}."
        if complaint.escalation_note:
            detail = f"{detail} Note: {complaint.escalation_note}"

        notify_role(
            db,
            role="manager",
            notif_type="complaint_escalated",
            title=f"Escalated #{complaint.id}: {complaint.title}",
            message=detail,
            related_id=complaint.id,
            now_utc=effective_now,
        )
        db.commit()
        db.refresh(complaint)
        return _to_view(complaint, student_name, settings.escalation_hours, effective_now)
    except Exception:
        db.rollback()
        raise
