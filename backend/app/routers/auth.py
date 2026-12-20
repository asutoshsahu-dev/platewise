"""Authentication and 1-click recruiter demo login routes."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import (
    create_access_token,
    get_current_user,
    get_or_create_demo_user,
    hash_password,
    verify_password,
)
from ..database import get_db, get_utc_now
from ..models import User
from ..schemas import (
    AuthResponse,
    ChangePasswordRequest,
    DemoLoginRequest,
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
}


@router.post("/login", response_model=AuthResponse)
def login(
    payload: LoginRequest,
    db: Session = Depends(get_db),
) -> AuthResponse:
    user = db.execute(select(User).where(User.email == payload.email)).scalar_one_or_none()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if payload.expected_role is not None and user.role != payload.expected_role:
        actual_label = _ROLE_LABELS.get(user.role, user.role)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This account is registered as a {actual_label}. Please switch to the {actual_label} login tab.",
        )

    token = create_access_token(user)
    return AuthResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/demo", response_model=AuthResponse)
def demo_login(
    payload: DemoLoginRequest,
    db: Session = Depends(get_db),
) -> AuthResponse:
    user = get_or_create_demo_user(db, payload.role)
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
    if "name" in provided and payload.name is not None:
        current_user.name = payload.name
    if "hostel_block" in provided:
        current_user.hostel_block = payload.hostel_block
    if "room_no" in provided:
        current_user.room_no = payload.room_no
    if "phone" in provided:
        current_user.phone = payload.phone
    if "diet_preference" in provided:
        current_user.diet_preference = payload.diet_preference
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.post("/change-password")
def change_my_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    if current_user.is_demo:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Demo accounts cannot change their password.",
        )
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Current password is incorrect.",
        )
    current_user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"message": "Password updated successfully."}
