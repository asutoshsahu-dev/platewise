"""Authentication, bcrypt hashing, JWT auth, and signed meal QR tokens."""

from __future__ import annotations

import hashlib
import hmac
import logging
import os
import re
import secrets
import threading
import time
from collections import defaultdict, deque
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
        "tv": int(getattr(user, "token_version", 1) or 1),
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


def create_canteen_qr_token(
    user: User, now_utc: datetime | None = None
) -> str:
    """Create a signed Canteen QR Pass token bound to the user's current qr_version."""
    issued = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    payload = {
        "typ": "canteen_qr",
        "sub": str(user.id),
        "qv": int(user.canteen_qr_version or 1),
        "iat": issued,
        "exp": issued + timedelta(hours=24),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=JWT_ALGORITHM)


_PASS_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
_MEAL_PASS_RE = re.compile(r"^PM-?(\d+?)-?([2-9A-HJ-NP-Z]{6})$")
_CANTEEN_PASS_RE = re.compile(r"^CP-?(\d+?)-?([2-9A-HJ-NP-Z]{6})$")


def _normalize_code_text(raw: str) -> str:
    return re.sub(r"\s+", "", raw.strip()).upper()


def _hmac_short_tag(message: str, length: int = 6) -> str:
    digest = hmac.new(
        SECRET_KEY.encode("utf-8"), message.encode("utf-8"), hashlib.sha256
    ).digest()
    val = int.from_bytes(digest[:8], "big")
    chars: list[str] = []
    for _ in range(length):
        chars.append(_PASS_ALPHABET[val % len(_PASS_ALPHABET)])
        val //= len(_PASS_ALPHABET)
    return "".join(chars)


def create_meal_pass_code(user_id: int, meal_id: int) -> str:
    """Compact, unforgeable short code for a student's meal QR & manual fallback."""
    uid = int(user_id)
    mid = int(meal_id)
    tag = _hmac_short_tag(f"platewise:meal_pass:{uid}:{mid}")
    return f"PM-{uid}-{tag}"


def verify_meal_pass_code(code: str, meal_id: int) -> int | None:
    """Verify a PM-<uid>-<tag> pass code for a meal and return user_id if valid."""
    normalized = _normalize_code_text(code)
    match = _MEAL_PASS_RE.match(normalized)
    if not match:
        return None
    uid = int(match.group(1))
    tag = match.group(2)
    expected = _hmac_short_tag(f"platewise:meal_pass:{uid}:{int(meal_id)}")
    return uid if hmac.compare_digest(tag, expected) else None


def create_canteen_pass_code(user: User) -> str:
    """Compact rotating short code bound to the Day Scholar's current canteen_qr_version."""
    uid = int(user.id)
    qv = int(user.canteen_qr_version or 1)
    tag = _hmac_short_tag(f"platewise:canteen_pass:{uid}:{qv}")
    return f"CP-{uid}-{tag}"


def parse_canteen_pass_code(code: str) -> tuple[int, str] | None:
    """Parse a CP-<uid>-<tag> code into (user_id, tag) without trusting version yet."""
    normalized = _normalize_code_text(code)
    match = _CANTEEN_PASS_RE.match(normalized)
    if not match:
        return None
    return int(match.group(1)), match.group(2)


def verify_canteen_pass_code_tag(user: User, tag: str) -> bool:
    """Verify a parsed CP- tag against the locked user's current canteen_qr_version."""
    qv = int(user.canteen_qr_version or 1)
    expected = _hmac_short_tag(f"platewise:canteen_pass:{int(user.id)}:{qv}")
    return hmac.compare_digest(tag.upper(), expected)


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
    token_ver = payload.get("tv")
    if token_ver is not None and int(token_ver) != int(getattr(user, "token_version", 1) or 1):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session revoked — please sign in again.",
        )
    return user


def require_student(current_user: User = Depends(get_current_user)) -> User:
    """Restrict an endpoint to Hostel Student accounts."""
    if current_user.role != "student":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hostel Student access required.",
        )
    return current_user


def require_day_scholar(current_user: User = Depends(get_current_user)) -> User:
    """Restrict an endpoint strictly to Day Scholar accounts."""
    if current_user.role != "day_scholar":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Day Scholar access required.",
        )
    return current_user


def require_hostel_or_manager(current_user: User = Depends(get_current_user)) -> User:
    """Allow Hostel Students and Managers, strictly blocking Day Scholars."""
    if current_user.role not in ("student", "manager"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hostel Student or Manager access required.",
        )
    return current_user


def require_manager(current_user: User = Depends(get_current_user)) -> User:
    """Restrict an endpoint to mess manager / admin accounts."""
    if current_user.role != "manager":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Manager access required.",
        )
    return current_user


def require_dean(current_user: User = Depends(get_current_user)) -> User:
    """Restrict an endpoint to Dean / Principal executive accounts."""
    if current_user.role != "dean":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Executive (Dean / Principal) access required.",
        )
    return current_user


def require_manager_or_dean(current_user: User = Depends(get_current_user)) -> User:
    """Allow read-only institutional analytics for Dean / Principal and Managers."""
    if current_user.role not in ("manager", "dean"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Manager or Dean access required.",
        )
    return current_user


# Sliding-window in-memory login failure limiter (per IP + normalized identifier).
# Note: multi-instance production deployments should back this with Redis/Upstash.
_LOGIN_WINDOW_SECONDS = 60.0
_LOGIN_MAX_FAILURES = 10
_login_failures: dict[str, deque[float]] = defaultdict(deque)
_login_lock = threading.Lock()


def check_login_rate_limit(key: str) -> None:
    now = time.monotonic()
    with _login_lock:
        bucket = _login_failures.get(key)
        if not bucket:
            return
        while bucket and (now - bucket[0]) > _LOGIN_WINDOW_SECONDS:
            bucket.popleft()
        if len(bucket) >= _LOGIN_MAX_FAILURES:
            retry_after = max(1, int(_LOGIN_WINDOW_SECONDS - (now - bucket[0])))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Too many failed login attempts. Try again in {retry_after}s.",
                headers={"Retry-After": str(retry_after)},
            )


def record_login_failure(key: str) -> None:
    now = time.monotonic()
    with _login_lock:
        bucket = _login_failures[key]
        while bucket and (now - bucket[0]) > _LOGIN_WINDOW_SECONDS:
            bucket.popleft()
        bucket.append(now)


def clear_login_failures(key: str) -> None:
    with _login_lock:
        _login_failures.pop(key, None)


def reset_login_rate_limiter() -> None:
    """Helper for automated tests to start with a clean rate-limit state."""
    with _login_lock:
        _login_failures.clear()
