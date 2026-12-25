"""Unique, non-repeatable 4-digit numeric pass code allocator and lifecycle helper."""

from __future__ import annotations

import re
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import IssuedPassCode, User

FOUR_DIGIT_RE = re.compile(r"^\d{4}$")


def normalize_four_digit_code(raw: str | None) -> str | None:
    """Return a clean 4-digit string (ignoring spaces/dashes) if valid, else None."""
    if not raw:
        return None
    compact = re.sub(r"[\s\-]+", "", str(raw).strip())
    return compact if FOUR_DIGIT_RE.match(compact) else None


def _pick_unused_four_digit(db: Session, effective_now: datetime) -> str:
    """Pick a CSPRNG 4-digit code avoiding all active codes and recently used codes."""
    active_set = {
        str(c)
        for c in db.execute(
            select(IssuedPassCode.active_code).where(IssuedPassCode.active_code.is_not(None))
        )
        .scalars()
        .all()
    }
    cutoff_90d = effective_now - timedelta(days=90)
    recent_set = {
        str(c)
        for c in db.execute(
            select(IssuedPassCode.code).where(IssuedPassCode.created_at >= cutoff_90d)
        )
        .scalars()
        .all()
    }
    forbidden = active_set | recent_set
    if len(forbidden) >= 9950:
        # Graceful fallback if a huge campus exhausts all 10,000 codes in 90 days:
        # keep strict uniqueness across ALL active passes and last 7 days' issued codes.
        cutoff_7d = effective_now - timedelta(days=7)
        recent_7d = {
            str(c)
            for c in db.execute(
                select(IssuedPassCode.code).where(IssuedPassCode.created_at >= cutoff_7d)
            )
            .scalars()
            .all()
        }
        forbidden = active_set | recent_7d
    if len(forbidden) >= 9999:
        forbidden = active_set

    if len(forbidden) >= 10000:
        raise RuntimeError("No free 4-digit pass codes available; clear expired passes first.")

    for _ in range(40):
        candidate = f"{secrets.randbelow(10000):04d}"
        if candidate not in forbidden:
            return candidate
    # Deterministic sweep fallback when density is very high.
    start = secrets.randbelow(10000)
    for offset in range(10000):
        candidate = f"{(start + offset) % 10000:04d}"
        if candidate not in forbidden:
            return candidate
    raise RuntimeError("Could not allocate a unique 4-digit pass code.")


def issue_unique_pass_code(
    db: Session,
    *,
    pass_kind: str,
    user_id: int | None = None,
    meal_id: int | None = None,
    ref_id: int | None = None,
    now_utc: datetime | None = None,
) -> IssuedPassCode:
    """Allocate and persist a brand-new unique active 4-digit pass code."""
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    for _ in range(25):
        code = _pick_unused_four_digit(db, effective_now)
        row = IssuedPassCode(
            code=code,
            active_code=code,
            pass_kind=pass_kind,
            user_id=user_id,
            meal_id=meal_id,
            ref_id=ref_id,
            is_active=True,
            created_at=effective_now,
        )
        try:
            with db.begin_nested():
                db.add(row)
                db.flush()
            return row
        except IntegrityError:
            continue
    raise RuntimeError("Failed to allocate a unique 4-digit code after retries.")


def get_or_issue_meal_pass_code(
    db: Session,
    *,
    user_id: int,
    meal_id: int,
    now_utc: datetime | None = None,
    commit_if_created: bool = True,
) -> tuple[str, bool]:
    """Return `(code, is_used)` for a student's meal pass (stable until scanned/used)."""
    existing = (
        db.execute(
            select(IssuedPassCode)
            .where(
                IssuedPassCode.pass_kind == "meal_pass",
                IssuedPassCode.user_id == user_id,
                IssuedPassCode.meal_id == meal_id,
            )
            .order_by(IssuedPassCode.id.desc())
            .limit(1)
        )
        .scalars()
        .first()
    )
    if existing is not None:
        return existing.code, (existing.used_at is not None or not existing.is_active)

    row = issue_unique_pass_code(
        db,
        pass_kind="meal_pass",
        user_id=user_id,
        meal_id=meal_id,
        now_utc=now_utc,
    )
    if commit_if_created:
        db.commit()
    return row.code, False


def get_or_issue_canteen_pass_code(
    db: Session,
    *,
    user: User,
    now_utc: datetime | None = None,
    commit_if_created: bool = True,
) -> str:
    """Return active 4-digit code bound to the Day Scholar's current canteen_qr_version."""
    qv = int(user.canteen_qr_version or 1)
    existing = (
        db.execute(
            select(IssuedPassCode)
            .where(
                IssuedPassCode.pass_kind == "canteen_pass",
                IssuedPassCode.user_id == user.id,
                IssuedPassCode.ref_id == qv,
                IssuedPassCode.is_active.is_(True),
            )
            .order_by(IssuedPassCode.id.desc())
            .limit(1)
        )
        .scalars()
        .first()
    )
    if existing is not None:
        return existing.code

    row = issue_unique_pass_code(
        db,
        pass_kind="canteen_pass",
        user_id=user.id,
        ref_id=qv,
        now_utc=now_utc,
    )
    if commit_if_created:
        db.commit()
    return row.code


def deactivate_pass_code(
    db: Session,
    *,
    code: str | None = None,
    pass_kind: str | None = None,
    user_id: int | None = None,
    meal_id: int | None = None,
    ref_id: int | None = None,
    mark_used: bool = True,
    now_utc: datetime | None = None,
) -> int:
    """Release `active_code` and optionally stamp `used_at` so a code can never be reused."""
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    stmt = update(IssuedPassCode).where(IssuedPassCode.is_active.is_(True))
    if code is not None:
        stmt = stmt.where(IssuedPassCode.code == code)
    if pass_kind is not None:
        stmt = stmt.where(IssuedPassCode.pass_kind == pass_kind)
    if user_id is not None:
        stmt = stmt.where(IssuedPassCode.user_id == user_id)
    if meal_id is not None:
        stmt = stmt.where(IssuedPassCode.meal_id == meal_id)
    if ref_id is not None:
        stmt = stmt.where(IssuedPassCode.ref_id == ref_id)
    values: dict[str, object] = {"is_active": False, "active_code": None}
    if mark_used:
        values["used_at"] = effective_now
    result = db.execute(stmt.values(**values))
    return int(result.rowcount or 0)


def lookup_pass_code(db: Session, raw_code: str) -> IssuedPassCode | None:
    """Find the active row for a 4-digit code, or the latest historical row if already used."""
    norm = normalize_four_digit_code(raw_code)
    if norm is None:
        return None
    active = (
        db.execute(
            select(IssuedPassCode).where(IssuedPassCode.active_code == norm)
        )
        .scalars()
        .first()
    )
    if active is not None:
        return active
    return (
        db.execute(
            select(IssuedPassCode)
            .where(IssuedPassCode.code == norm)
            .order_by(IssuedPassCode.created_at.desc(), IssuedPassCode.id.desc())
            .limit(1)
        )
        .scalars()
        .first()
    )
