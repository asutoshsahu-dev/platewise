"""Strict hostel mess charter, missed-meal care/medical referrals, and compensation ledger."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import (
    CreditLedger,
    Meal,
    MealCheckin,
    MealPreference,
    MissedMealCareRequest,
    User,
)
from .ledger import (
    InvalidStateError,
    NotFoundError,
    acquire_user_write_lock,
    append_credit_ledger,
    format_actor_label,
)
from .notifications import notify_role, notify_user

CHARTER_RULES: tuple[dict[str, str], ...] = (
    {
        "code": "PW-01",
        "title": "Guaranteed Meal for Compliant Students",
        "requirement": (
            "Any student who remains marked 'Eating' at cutoff and arrives during the serving "
            "window must be served a full hygienic meal."
        ),
        "accountability": (
            "If food runs out, the mess must arrange an immediate backup meal or issue a "
            "verified missed-meal compensation credit to the student's ledger."
        ),
    },
    {
        "code": "PW-02",
        "title": "Hygiene, Safe Water & FSSAI / FS&CW Alignment",
        "requirement": (
            "Food storage, drinking water coolers, utensils, and prep areas must follow clean "
            "food-handling standards consistent with FSSAI and Odisha FS&CW guidelines."
        ),
        "accountability": (
            "Hygiene complaints must be acknowledged promptly; unresolved issues escalate to "
            "the College Chief Warden and the FS&CW Odisha portal (food.odisha.gov.in)."
        ),
    },
    {
        "code": "PW-03",
        "title": "Honest Opt-Out & Transparent Wallet Ledger",
        "requirement": (
            "Cutoff timers are enforced strictly in UTC. Students should provide an accurate "
            "skip reason, and ghost opt-outs (skipping for credit then eating) are blocked at "
            "the counter QR scanner."
        ),
        "accountability": (
            "All rebates, guest passes, special requests, refunds, and shortage compensations "
            "are stored immutably in integer paise — never silently edited or deleted."
        ),
    },
    {
        "code": "PW-04",
        "title": "Sick-Care Food & Infirmary First-Aid Protocol",
        "requirement": (
            "Students who skip due to illness or miss food because of verified health/academic "
            "emergencies may request light sick-care food and referral to the hostel infirmary."
        ),
        "accountability": (
            "Requests marked for medical assistance trigger an urgent alert to the mess manager "
            "and must be routed to qualified college medical staff."
        ),
    },
)

SICK_CARE_PROVISIONS: tuple[str, ...] = (
    "Light sick-care diet options: plain khichdi, dal soup, toast, banana, or warm milk",
    "Basic hydration support: sealed drinking water or standard ORS / electrolyte packets",
    "Hostel office / Chief Warden coordination for college infirmary or doctor visit",
    "Automatic shortage compensation credit if the mess runs out for an 'Eating' student",
)

MEDICAL_DISCLAIMER = (
    "Important: PlateWise and the mess kitchen only coordinate light food, hydration, and "
    "infirmary referrals. Any prescription or over-the-counter medicine must be assessed and "
    "dispensed exclusively by a qualified doctor, nurse, or college health center."
)

EMERGENCY_AMBULANCE_NOTE = (
    "In a medical emergency in Odisha / India, dial 108 (Emergency Ambulance) immediately "
    "and inform the hostel warden."
)

EMERGENCY_HELPLINES: tuple[dict[str, str], ...] = (
    {
        "number": "108",
        "label": "Emergency Ambulance (Odisha / India)",
        "description": "24×7 toll-free ambulance for severe food poisoning, dehydration, or allergy.",
    },
    {
        "number": "112",
        "label": "National Emergency Helpline",
        "description": "24×7 integrated emergency response support across India.",
    },
    {
        "number": "104",
        "label": "Odisha Health Helpline",
        "description": "24×7 health guidance and medical advice from Odisha health services.",
    },
)

FOOD_POISONING_RED_FLAGS: tuple[str, ...] = (
    "Persistent vomiting or inability to keep water or ORS down.",
    "High fever, severe or worsening stomach pain, or blood in stool or vomit.",
    "Signs of severe dehydration: dizziness, fainting, confusion, dry mouth, or very little urination.",
    "Swelling of lips, face, or throat, hives, or difficulty breathing (possible food allergy — dial 108 immediately).",
    "Multiple hostel students falling sick after the same meal (possible food-poisoning outbreak — alert the Chief Warden & FS&CW Odisha portal).",
)

FOOD_ILLNESS_GUIDE_ITEMS: tuple[dict[str, str], ...] = (
    {
        "id": "food_poisoning_dehydration",
        "issue": "Suspected Food Poisoning / Loose Motions",
        "basic_support": "WHO-formula Oral Rehydration Salts (ORS) / electrolyte fluids; consult the campus doctor before taking any medicine.",
        "food_advice": "Take small, frequent sips of ORS or clean boiled/sealed water. Once tolerated, switch to plain khichdi, rice water, or banana.",
        "caution": "Do not self-medicate with antibiotics or anti-diarrheal drugs without a doctor's advice — they can worsen certain infections.",
    },
    {
        "id": "acidity_heartburn",
        "issue": "Acidity / Heartburn / Indigestion",
        "basic_support": "Plain antacid OTC category only via the campus infirmary or pharmacist after checking allergies.",
        "food_advice": "Sip cool water, avoid oily/spicy food and tea/coffee, and have light bland meals (curd rice or milk if not lactose-intolerant).",
        "caution": "Chest pain, sweating, or persistent pain requires immediate medical evaluation rather than home remedies.",
    },
    {
        "id": "cramps_bloating",
        "issue": "Mild Stomach Cramps / Gas / Bloating",
        "basic_support": "Warm water, rest, and infirmary assessment if pain continues or intensifies.",
        "food_advice": "Eat smaller light meals (khichdi, dal soup, toast) and avoid heavy, fried, or carbonated items.",
        "caution": "Avoid taking unprescribed painkillers for sharp or lower-right abdominal pain before a doctor examines you.",
    },
    {
        "id": "nausea_vomiting",
        "issue": "Mild Nausea / Vomiting",
        "basic_support": "Oral rehydration (small frequent sips of ORS) once active vomiting slows down; visit campus doctor if recurring.",
        "food_advice": "Rest sitting slightly upright, pause solid food briefly, and reintroduce plain toast, banana, or rice slowly.",
        "caution": "Seek prompt doctor care if vomiting lasts beyond several hours or you cannot keep fluids down.",
    },
    {
        "id": "food_allergy",
        "issue": "Possible Food Allergy Reaction",
        "basic_support": "Stop eating the suspected dish immediately and go to the campus doctor / infirmary for evaluation.",
        "food_advice": "Inform the mess manager about the exact dish and ingredients so cross-contact is prevented for others.",
        "caution": "Antihistamines or emergency medication must be taken only under medical direction; breathing trouble or swelling is a 108 emergency.",
    },
)


@dataclass(frozen=True)
class CareRequestView:
    request: MissedMealCareRequest
    student_name: str


def create_care_request(
    db: Session,
    student_id: int,
    request_kind: str,
    reason: str,
    meal_id: int | None = None,
    needs_backup_food: bool = True,
    needs_medical_assistance: bool = False,
    now_utc: datetime | None = None,
) -> CareRequestView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        student = db.get(User, student_id)
        if student is None:
            raise NotFoundError("Student not found.")

        if meal_id is not None:
            meal = db.get(Meal, meal_id)
            if meal is None:
                raise NotFoundError("Referenced meal not found.")

            # Enforce fairness rule for food_shortage claims: student must not have skipped or checked in.
            if request_kind == "food_shortage":
                pref = db.execute(
                    select(MealPreference).where(
                        MealPreference.user_id == student_id,
                        MealPreference.meal_id == meal_id,
                    )
                ).scalar_one_or_none()
                if pref is not None and pref.status == "skipped":
                    raise InvalidStateError(
                        "Cannot claim food shortage compensation for a meal you opted out of."
                    )
                checkin = db.execute(
                    select(MealCheckin.id).where(
                        MealCheckin.user_id == student_id,
                        MealCheckin.meal_id == meal_id,
                    )
                ).scalar_one_or_none()
                if checkin is not None:
                    raise InvalidStateError(
                        "Cannot claim missed-meal shortage for a meal you already checked into."
                    )

        req = MissedMealCareRequest(
            student_id=student_id,
            meal_id=meal_id,
            request_kind=request_kind,
            reason=reason.strip(),
            needs_backup_food=needs_backup_food,
            needs_medical_assistance=needs_medical_assistance,
            status="pending",
            created_at=effective_now,
            updated_at=effective_now,
        )
        db.add(req)
        db.flush()

        urgent_prefix = "URGENT Medical/Care" if needs_medical_assistance else "Missed-Meal Care"
        notify_role(
            db,
            role="manager",
            notif_type="care_request_created",
            title=f"{urgent_prefix}: {student.name}",
            message=(
                f"{student.name} submitted a {request_kind.replace('_', ' ')} request. "
                f"{'Requested infirmary/first-aid referral. ' if needs_medical_assistance else ''}"
                f"Reason: {req.reason[:140]}"
            ),
            related_id=req.id,
            now_utc=effective_now,
        )
        db.commit()
        db.refresh(req)
        return CareRequestView(request=req, student_name=student.name)
    except Exception:
        db.rollback()
        raise


def list_care_requests(db: Session, viewer: User) -> list[CareRequestView]:
    stmt = select(MissedMealCareRequest, User.name).join(
        User, User.id == MissedMealCareRequest.student_id
    )
    if viewer.role != "manager":
        stmt = stmt.where(MissedMealCareRequest.student_id == viewer.id)
    stmt = stmt.order_by(
        MissedMealCareRequest.created_at.desc(), MissedMealCareRequest.id.desc()
    )
    rows = db.execute(stmt).all()
    return [CareRequestView(request=req, student_name=name) for req, name in rows]


def resolve_care_request(
    db: Session,
    request_id: int,
    action: str,
    manager_response: str,
    compensation_paise: int | None = None,
    now_utc: datetime | None = None,
) -> CareRequestView:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    try:
        prelim = db.get(MissedMealCareRequest, request_id)
        if prelim is None:
            raise NotFoundError("Care request not found.")
        student = acquire_user_write_lock(db, prelim.student_id)
        req_stmt = select(MissedMealCareRequest).where(MissedMealCareRequest.id == request_id)
        bind = db.get_bind()
        if bind is not None and bind.dialect.name == "postgresql":
            req_stmt = req_stmt.with_for_update()
        req = db.execute(req_stmt).scalar_one_or_none()
        if req is None:
            raise NotFoundError("Care request not found.")
        if req.status != "pending":
            raise InvalidStateError(f"Care request is already '{req.status}'.")

        cleaned_resp = manager_response.strip()
        req.manager_response = cleaned_resp
        req.resolved_at = effective_now
        req.updated_at = effective_now

        if action == "fulfill":
            req.status = "approved_fulfilled"
            title = "Care Request Fulfilled"
            message = f"Mess/warden arranged support: {cleaned_resp}"
        elif action == "compensate":
            amount = compensation_paise
            if amount is None and req.meal_id is not None:
                meal = db.get(Meal, req.meal_id)
                if meal is not None:
                    amount = meal.credit_value_paise
            if amount is None or amount <= 0:
                raise InvalidStateError(
                    "Provide a positive compensation_paise amount (or link a valid meal)."
                )

            # Prevent double compensation for the same (student, meal).
            if req.meal_id is not None:
                existing_comp = db.execute(
                    select(CreditLedger.id).where(
                        CreditLedger.user_id == req.student_id,
                        CreditLedger.meal_id == req.meal_id,
                        CreditLedger.tx_type == "missed_meal_compensation",
                    )
                ).scalar_one_or_none()
                if existing_comp is not None:
                    raise InvalidStateError(
                        "Missed-meal compensation has already been credited for this meal."
                    )

            req.status = "compensated"
            req.compensation_paise = amount
            append_credit_ledger(
                db,
                user_id=req.student_id,
                meal_id=req.meal_id,
                delta_paise=amount,
                tx_type="missed_meal_compensation",
                note=f"Missed-meal compensation (care request #{req.id})",
                actor_label="Manager",
                created_at=effective_now,
            )
            title = "Missed-Meal Compensation Credited"
            message = (
                f"₹{amount // 100}.{amount % 100:02d} credited to your wallet. {cleaned_resp}"
            )
        elif action == "decline":
            req.status = "declined"
            title = "Care Request Declined"
            message = cleaned_resp
        else:
            raise InvalidStateError(f"Unsupported care request action: {action}")

        notify_user(
            db,
            user_id=req.student_id,
            notif_type="care_request_resolved",
            title=title,
            message=message,
            related_id=req.id,
            now_utc=effective_now,
        )
        db.commit()
        db.refresh(req)
        return CareRequestView(request=req, student_name=student.name)
    except Exception:
        db.rollback()
        raise


def get_welfare_summary(db: Session) -> dict[str, object]:
    reason_rows = db.execute(
        select(
            func.coalesce(MealPreference.skip_reason, "unspecified").label("reason"),
            func.count(MealPreference.id).label("cnt"),
        )
        .where(MealPreference.status == "skipped")
        .group_by("reason")
        .order_by(func.count(MealPreference.id).desc())
    ).all()
    pending_care = int(
        db.execute(
            select(func.count(MissedMealCareRequest.id)).where(
                MissedMealCareRequest.status == "pending"
            )
        ).scalar_one()
    )
    urgent_medical = int(
        db.execute(
            select(func.count(MissedMealCareRequest.id)).where(
                MissedMealCareRequest.status == "pending",
                MissedMealCareRequest.needs_medical_assistance.is_(True),
            )
        ).scalar_one()
    )
    total_comp = int(
        db.execute(
            select(func.coalesce(func.sum(CreditLedger.delta_paise), 0)).where(
                CreditLedger.tx_type == "missed_meal_compensation"
            )
        ).scalar_one()
    )
    return {
        "skip_reasons": [{"reason": str(r), "count": int(c)} for r, c in reason_rows],
        "pending_care_requests": pending_care,
        "urgent_medical_requests": urgent_medical,
        "total_compensated_paise": total_comp,
    }
