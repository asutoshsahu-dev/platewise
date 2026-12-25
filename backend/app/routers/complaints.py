"""API routes for mess complaints, Chief Warden contacts, and FS&CW Odisha escalation."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth import require_hostel_or_manager, require_manager, require_student
from ..database import ensure_utc, get_db, get_utc_now
from ..models import User
from ..schemas import (
    ComplaintCreateRequest,
    ComplaintEscalateRequest,
    ComplaintEscalationLogOut,
    ComplaintOut,
    ComplaintRespondRequest,
    ComplaintStudentResolveRequest,
    EscalationContactsOut,
    EscalationContactsUpdateRequest,
)
from ..services.complaints import (
    ComplaintView,
    create_complaint,
    escalate_complaint,
    get_or_create_escalation_settings,
    list_complaints,
    respond_to_complaint,
    student_resolve_complaint,
    update_escalation_settings,
)
from ..services.ledger import ForbiddenError, InvalidStateError, NotFoundError

router = APIRouter(prefix="/api", tags=["complaints"])


def _to_out(view: ComplaintView) -> ComplaintOut:
    c = view.complaint
    return ComplaintOut(
        id=c.id,
        student_id=c.student_id,
        student_name=view.student_name,
        meal_id=c.meal_id,
        category=c.category,
        severity=c.severity,
        title=c.title,
        description=c.description,
        status=c.status,
        manager_response=c.manager_response,
        escalation_note=c.escalation_note,
        resolution_rating=getattr(c, "resolution_rating", None),
        hours_open=view.hours_open,
        days_open=view.days_open,
        sla_days_remaining=view.sla_days_remaining,
        is_overdue=view.is_overdue,
        escalation_recommended=view.escalation_recommended,
        escalation_logs=[
            ComplaintEscalationLogOut(
                id=entry.id,
                trigger_type=entry.trigger_type,
                previous_status=entry.previous_status,
                new_status=entry.new_status,
                message=entry.message,
                created_at=ensure_utc(entry.created_at),
            )
            for entry in view.escalation_logs
        ],
        created_at=ensure_utc(c.created_at),
        updated_at=ensure_utc(c.updated_at),
        resolved_at=ensure_utc(c.resolved_at) if c.resolved_at else None,
        escalated_at=ensure_utc(c.escalated_at) if c.escalated_at else None,
    )


@router.get("/complaints/contacts", response_model=EscalationContactsOut)
def get_escalation_contacts(
    _current_user: User = Depends(require_hostel_or_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> EscalationContactsOut:
    settings = get_or_create_escalation_settings(db, now_utc=ensure_utc(now_utc))
    return EscalationContactsOut(
        chief_warden_name=settings.chief_warden_name,
        chief_warden_phone=settings.chief_warden_phone,
        chief_warden_email=settings.chief_warden_email,
        campus_doctor_name=settings.campus_doctor_name,
        campus_doctor_phone=settings.campus_doctor_phone,
        campus_doctor_email=settings.campus_doctor_email,
        infirmary_location=settings.infirmary_location,
        portal_name=settings.portal_name,
        portal_url=settings.portal_url,
        escalation_hours=settings.escalation_hours,
        mess_name=getattr(settings, "mess_name", "Main Hostel Mess"),
        default_pickup_gate=getattr(settings, "default_pickup_gate", "Dining Hall Gate 1"),
        notify_7day_escalations=bool(getattr(settings, "notify_7day_escalations", True)),
        notify_new_complaints=bool(getattr(settings, "notify_new_complaints", True)),
        notify_topup_requests=bool(getattr(settings, "notify_topup_requests", True)),
        updated_at=ensure_utc(settings.updated_at),
    )


@router.patch("/manager/complaints/contacts", response_model=EscalationContactsOut)
def patch_escalation_contacts(
    payload: EscalationContactsUpdateRequest,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> EscalationContactsOut:
    provided = payload.model_fields_set
    settings = update_escalation_settings(
        db,
        chief_warden_name=payload.chief_warden_name,
        chief_warden_phone=payload.chief_warden_phone,
        chief_warden_email=payload.chief_warden_email,
        campus_doctor_name=payload.campus_doctor_name,
        campus_doctor_phone=payload.campus_doctor_phone,
        campus_doctor_email=payload.campus_doctor_email,
        infirmary_location=payload.infirmary_location,
        portal_name=payload.portal_name,
        portal_url=payload.portal_url,
        escalation_hours=payload.escalation_hours,
        mess_name=payload.mess_name,
        default_pickup_gate=payload.default_pickup_gate,
        notify_7day_escalations=payload.notify_7day_escalations,
        notify_new_complaints=payload.notify_new_complaints,
        notify_topup_requests=payload.notify_topup_requests,
        update_phone="chief_warden_phone" in provided,
        update_email="chief_warden_email" in provided,
        update_doctor_phone="campus_doctor_phone" in provided,
        update_doctor_email="campus_doctor_email" in provided,
        update_infirmary="infirmary_location" in provided,
        now_utc=ensure_utc(now_utc),
    )
    return EscalationContactsOut(
        chief_warden_name=settings.chief_warden_name,
        chief_warden_phone=settings.chief_warden_phone,
        chief_warden_email=settings.chief_warden_email,
        campus_doctor_name=settings.campus_doctor_name,
        campus_doctor_phone=settings.campus_doctor_phone,
        campus_doctor_email=settings.campus_doctor_email,
        infirmary_location=settings.infirmary_location,
        portal_name=settings.portal_name,
        portal_url=settings.portal_url,
        escalation_hours=settings.escalation_hours,
        mess_name=getattr(settings, "mess_name", "Main Hostel Mess"),
        default_pickup_gate=getattr(settings, "default_pickup_gate", "Dining Hall Gate 1"),
        notify_7day_escalations=bool(getattr(settings, "notify_7day_escalations", True)),
        notify_new_complaints=bool(getattr(settings, "notify_new_complaints", True)),
        notify_topup_requests=bool(getattr(settings, "notify_topup_requests", True)),
        updated_at=ensure_utc(settings.updated_at),
    )


@router.get("/complaints", response_model=list[ComplaintOut])
def get_complaints(
    current_user: User = Depends(require_hostel_or_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> list[ComplaintOut]:
    views = list_complaints(db, current_user, now_utc=ensure_utc(now_utc))
    return [_to_out(v) for v in views]


@router.post("/complaints", response_model=ComplaintOut, status_code=status.HTTP_201_CREATED)
def submit_complaint(
    payload: ComplaintCreateRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> ComplaintOut:
    try:
        view = create_complaint(
            db,
            student_id=current_user.id,
            category=payload.category,
            severity=payload.severity,
            title=payload.title,
            description=payload.description,
            meal_id=payload.meal_id,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    return _to_out(view)


@router.post("/manager/complaints/{complaint_id}/respond", response_model=ComplaintOut)
def respond_complaint_route(
    complaint_id: int,
    payload: ComplaintRespondRequest,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> ComplaintOut:
    try:
        view = respond_to_complaint(
            db,
            complaint_id=complaint_id,
            new_status=payload.status,
            manager_response=payload.manager_response,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_out(view)


@router.post("/complaints/{complaint_id}/escalate", response_model=ComplaintOut)
def escalate_complaint_route(
    complaint_id: int,
    payload: ComplaintEscalateRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> ComplaintOut:
    try:
        view = escalate_complaint(
            db,
            student_id=current_user.id,
            complaint_id=complaint_id,
            target=payload.target,
            note=payload.note,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_out(view)


@router.post("/complaints/{complaint_id}/resolve", response_model=ComplaintOut)
def resolve_complaint_by_student_route(
    complaint_id: int,
    payload: ComplaintStudentResolveRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> ComplaintOut:
    try:
        view = student_resolve_complaint(
            db,
            student_id=current_user.id,
            complaint_id=complaint_id,
            action=payload.action,
            note=payload.note,
            resolution_rating=payload.resolution_rating,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except ForbiddenError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_out(view)
