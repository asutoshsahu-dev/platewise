"""API routes for the Strict Mess Charter, missed-meal care/medical referrals, and skip stats."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from ..auth import require_hostel_or_manager, require_manager, require_student
from ..database import ensure_utc, get_db, get_utc_now
from ..models import User
from ..schemas import (
    CareRequestCreate,
    CareRequestOut,
    CareRequestResolveRequest,
    CharterRuleOut,
    EmergencyHelplineOut,
    FoodIllnessGuideItemOut,
    MedicalGuideOut,
    SkipReasonSummaryItem,
    WelfareCharterOut,
    WelfareSummaryOut,
    format_paise_rupees,
)
from ..services.ledger import InvalidStateError, NotFoundError
from ..services.welfare import (
    CHARTER_RULES,
    EMERGENCY_AMBULANCE_NOTE,
    EMERGENCY_HELPLINES,
    FOOD_ILLNESS_GUIDE_ITEMS,
    FOOD_POISONING_RED_FLAGS,
    MEDICAL_DISCLAIMER,
    SICK_CARE_PROVISIONS,
    CareRequestView,
    create_care_request,
    get_welfare_summary,
    list_care_requests,
    resolve_care_request,
)

router = APIRouter(prefix="/api", tags=["welfare"])


def _to_out(view: CareRequestView) -> CareRequestOut:
    req = view.request
    return CareRequestOut(
        id=req.id,
        student_id=req.student_id,
        student_name=view.student_name,
        meal_id=req.meal_id,
        request_kind=req.request_kind,
        reason=req.reason,
        needs_backup_food=req.needs_backup_food,
        needs_medical_assistance=req.needs_medical_assistance,
        status=req.status,
        manager_response=req.manager_response,
        compensation_paise=req.compensation_paise,
        compensation_rupees=(
            format_paise_rupees(req.compensation_paise)
            if req.compensation_paise is not None
            else None
        ),
        created_at=ensure_utc(req.created_at),
        updated_at=ensure_utc(req.updated_at),
        resolved_at=ensure_utc(req.resolved_at) if req.resolved_at else None,
    )


@router.get("/welfare/charter", response_model=WelfareCharterOut)
def get_charter(response: Response) -> WelfareCharterOut:
    response.headers["Cache-Control"] = "public, max-age=3600, s-maxage=86400"
    return WelfareCharterOut(
        title="PlateWise Hostel Mess Standards & Student Care Charter",
        medical_disclaimer=MEDICAL_DISCLAIMER,
        emergency_ambulance_note=EMERGENCY_AMBULANCE_NOTE,
        sick_care_provisions=list(SICK_CARE_PROVISIONS),
        rules=[CharterRuleOut(**rule) for rule in CHARTER_RULES],
    )


@router.get("/welfare/medical-guide", response_model=MedicalGuideOut)
def get_medical_guide(response: Response) -> MedicalGuideOut:
    response.headers["Cache-Control"] = "public, max-age=3600, s-maxage=86400"
    return MedicalGuideOut(
        title="Basic Food-Related Care & Emergency Doctor Guide",
        disclaimer=MEDICAL_DISCLAIMER,
        helplines=[EmergencyHelplineOut(**line) for line in EMERGENCY_HELPLINES],
        red_flags=list(FOOD_POISONING_RED_FLAGS),
        items=[FoodIllnessGuideItemOut(**item) for item in FOOD_ILLNESS_GUIDE_ITEMS],
    )


@router.get("/care-requests", response_model=list[CareRequestOut])
def get_care_requests(
    current_user: User = Depends(require_hostel_or_manager),
    db: Session = Depends(get_db),
) -> list[CareRequestOut]:
    return [_to_out(v) for v in list_care_requests(db, current_user)]


@router.post("/care-requests", response_model=CareRequestOut, status_code=status.HTTP_201_CREATED)
def submit_care_request(
    payload: CareRequestCreate,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> CareRequestOut:
    try:
        view = create_care_request(
            db,
            student_id=current_user.id,
            request_kind=payload.request_kind,
            reason=payload.reason,
            meal_id=payload.meal_id,
            needs_backup_food=payload.needs_backup_food,
            needs_medical_assistance=payload.needs_medical_assistance,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_out(view)


@router.post("/manager/care-requests/{request_id}/resolve", response_model=CareRequestOut)
def resolve_care_request_route(
    request_id: int,
    payload: CareRequestResolveRequest,
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
    now_utc: datetime = Depends(get_utc_now),
) -> CareRequestOut:
    try:
        view = resolve_care_request(
            db,
            request_id=request_id,
            action=payload.action,
            manager_response=payload.manager_response,
            compensation_paise=payload.compensation_paise,
            now_utc=ensure_utc(now_utc),
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from None
    except InvalidStateError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from None
    return _to_out(view)


@router.get("/manager/welfare/summary", response_model=WelfareSummaryOut)
def get_welfare_summary_route(
    _manager: User = Depends(require_manager),
    db: Session = Depends(get_db),
) -> WelfareSummaryOut:
    summary = get_welfare_summary(db)
    total_comp = int(summary["total_compensated_paise"])
    return WelfareSummaryOut(
        skip_reasons=[
            SkipReasonSummaryItem(reason=item["reason"], count=item["count"])
            for item in summary["skip_reasons"]  # type: ignore[union-attr]
        ],
        pending_care_requests=int(summary["pending_care_requests"]),
        urgent_medical_requests=int(summary["urgent_medical_requests"]),
        total_compensated_paise=total_comp,
        total_compensated_rupees=format_paise_rupees(total_comp),
    )
