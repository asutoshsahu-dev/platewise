"""Authentication and account management routes."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..auth import (
    check_login_rate_limit,
    clear_login_failures,
    create_access_token,
    get_current_user,
    hash_password,
    record_login_failure,
    verify_password,
)
from ..database import get_db, get_utc_now
from ..models import User
from ..schemas import (
    AuthResponse,
    ChangePasswordRequest,
    LoginRequest,
    ProfileUpdateRequest,
    RegisterRequest,
    UserOut,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(
    _payload: RegisterRequest,
    _db: Session = Depends(get_db),
    _now_utc: datetime = Depends(get_utc_now),
) -> AuthResponse:
    """Public self-registration is strictly disabled; accounts are provisioned by Managers."""
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=(
            "Public self-registration is disabled. Ask your Mess Manager / Admin to "
            "provision your Hostel Student or Day Scholar account."
        ),
    )


_ROLE_LABELS = {
    "student": "Hostel Student",
    "day_scholar": "Day Scholar",
    "manager": "Manager / Admin",
    "dean": "Dean / Principal",
}


@router.post("/login", response_model=AuthResponse)
def login(
    payload: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> AuthResponse:
    ident_lower = payload.resolved_identifier.lower()
    client_ip = (
        request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        or (request.client.host if request.client else "unknown")
    )
    rl_key = f"{client_ip}:{ident_lower}"
    check_login_rate_limit(rl_key)

    user = db.execute(
        select(User).where(
            or_(
                func.lower(User.email) == ident_lower,
                func.lower(User.student_id) == ident_lower,
            )
        )
    ).scalar_one_or_none()
    if user is None or not verify_password(payload.password, user.password_hash):
        record_login_failure(rl_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid ID/email or password.",
        )
    clear_login_failures(rl_key)

    if payload.expected_role is not None and user.role != payload.expected_role:
        actual_label = _ROLE_LABELS.get(user.role, user.role)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This account is registered as a {actual_label}. Please switch to the {actual_label} login tab.",
        )

    token = create_access_token(user)
    return AuthResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def get_my_profile(current_user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(current_user)


@router.patch("/me", response_model=UserOut)
def update_my_profile(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserOut:
    provided = payload.model_fields_set
    # Hostel Student & Day Scholar identity fields (name, hostel_block, room_no) are read-only
    # and can only be updated by the Mess Manager / Admin.
    if current_user.role == "dean":
        if "name" in provided and payload.name is not None:
            current_user.name = payload.name
        if "phone" in provided:
            current_user.phone = payload.phone
        db.commit()
        db.refresh(current_user)
        return UserOut.model_validate(current_user)
    if current_user.role == "manager":
        if "name" in provided and payload.name is not None:
            current_user.name = payload.name
        if "hostel_block" in provided:
            current_user.hostel_block = payload.hostel_block
        if "room_no" in provided:
            current_user.room_no = payload.room_no
    else:
        if "phone" in provided:
            current_user.phone = payload.phone
        if "diet_preference" in provided:
            current_user.diet_preference = payload.diet_preference
        db.commit()
        db.refresh(current_user)
        return UserOut.model_validate(current_user)

    if "phone" in provided:
        current_user.phone = payload.phone
    if "diet_preference" in provided:
        current_user.diet_preference = payload.diet_preference
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.post("/logout-all")
def logout_all_devices(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    current_user.token_version = int(current_user.token_version or 1) + 1
    db.commit()
    return {"message": "Signed out of all devices. Please sign in again."}


@router.post("/change-password")
def change_my_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Current password is incorrect.",
        )
    current_user.password_hash = hash_password(payload.new_password)
    current_user.must_change_password = False
    db.commit()
    db.refresh(current_user)
    return {
        "message": "Password updated successfully.",
        "user": UserOut.model_validate(current_user).model_dump(mode="json"),
    }
