"""Authentication, bcrypt hashing, JWT auth, and signed meal QR tokens."""

from __future__ import annotations

import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from .database import get_db
from .models import User

JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_HOURS = 24
MEAL_QR_EXPIRE_HOURS = 48

# Production deployments should set PLATEWISE_SECRET_KEY so tokens remain valid
# across restarts and multiple replicas.
_ENV_SECRET = os.getenv("PLATEWISE_SECRET_KEY")
if not _ENV_SECRET and os.getenv("DATABASE_URL", "").startswith("postgres"):
    logging.getLogger(__name__).warning(
        "PLATEWISE_SECRET_KEY is not set while using PostgreSQL; "
        "tokens and meal QRs will invalidate across restarts/replicas."
    )
SECRET_KEY = _ENV_SECRET or secrets.token_urlsafe(32)

bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    """Hash a plaintext password using bcrypt with a fresh random salt."""
    password_bytes = password.encode("utf-8")
    if len(password_bytes) > 72:
        raise ValueError("Password must be at most 72 UTF-8 bytes.")
    return bcrypt.hashpw(password_bytes, bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    try:
        password_bytes = password.encode("utf-8")
        if len(password_bytes) > 72:
            return False
        return bcrypt.checkpw(password_bytes, password_hash.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(user: User, now_utc: datetime | None = None) -> str:
    """Create a signed JWT bearer token scoped strictly to API authentication."""
    issued = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    payload = {
        "typ": "access",
        "sub": str(user.id),
        "role": user.role,
        "iat": issued,
        "exp": issued + timedelta(hours=ACCESS_TOKEN_EXPIRE_HOURS),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=JWT_ALGORITHM)


def create_meal_qr_token(
    user_id: int, meal_id: int, now_utc: datetime | None = None
) -> str:
    """Create a signed QR token encoding (user_id, meal_id, meal_token)."""
    issued = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    payload = {
        "typ": "meal_qr",
        "sub": str(user_id),
        "meal_id": meal_id,
        "meal_token": secrets.token_hex(8),
        "iat": issued,
        "exp": issued + timedelta(hours=MEAL_QR_EXPIRE_HOURS),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=JWT_ALGORITHM)


def decode_typed_token(
    token: str, expected_type: str, now_utc: datetime | None = None
) -> dict[str, Any]:
    """Decode and validate a JWT while enforcing the exact token type claim."""
    options = {"require": ["typ", "sub", "exp"]}
    decode_kwargs: dict[str, Any] = {"algorithms": [JWT_ALGORITHM], "options": options}
    if now_utc is not None:
        # Disable built-in wall-clock check so callers can verify against injected UTC clock.
        decode_kwargs["options"] = {**options, "verify_exp": False}

    payload: dict[str, Any] = jwt.decode(token, SECRET_KEY, **decode_kwargs)
    if payload.get("typ") != expected_type:
        raise jwt.InvalidTokenError("Unexpected token type.")

    if now_utc is not None:
        exp_ts = payload["exp"]
        now_ts = now_utc.astimezone(timezone.utc).timestamp()
        if now_ts >= float(exp_ts):
            raise jwt.ExpiredSignatureError("Token has expired.")

    return payload


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    """Resolve the authenticated user from a Bearer JWT using wall-clock expiry."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication token.",
        )
    try:
        payload = decode_typed_token(credentials.credentials, "access")
        user_id = int(payload["sub"])
    except (jwt.InvalidTokenError, ValueError, KeyError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        ) from None

    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found.",
        )
    return user


def require_student(current_user: User = Depends(get_current_user)) -> User:
    """Restrict an endpoint to student accounts."""
    if current_user.role != "student":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Student access required.",
        )
    return current_user


def require_manager(current_user: User = Depends(get_current_user)) -> User:
    """Restrict an endpoint to mess manager accounts."""
    if current_user.role != "manager":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Manager access required.",
        )
    return current_user


def get_or_create_demo_user(db: Session, role: str) -> User:
    """Idempotently provision the demo student or demo mess manager account."""
    if role == "student":
        email = "demo.student@platewise.local"
        name = "Demo Student"
        hostel_block = "Block A"
        room_no = "204"
        phone = "+91 98000 00001"
    elif role == "manager":
        email = "demo.manager@platewise.local"
        name = "Demo Mess Manager"
        hostel_block = "Main Mess"
        room_no = None
        phone = "+91 98000 00099"
    else:
        raise ValueError(f"Unsupported demo role: {role}")

    user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    if user is None:
        user = User(
            name=name,
            email=email,
            password_hash=hash_password(secrets.token_urlsafe(24)),
            role=role,
            hostel_block=hostel_block,
            room_no=room_no,
            phone=phone,
            is_demo=True,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    elif not user.phone:
        user.phone = phone
        db.commit()
        db.refresh(user)
    return user
