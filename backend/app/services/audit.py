"""Append-only administrative, financial, inventory, and hygiene audit logging."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import AdminAuditLog, User


def record_audit_log(
    db: Session,
    *,
    actor: User | None,
    action: str,
    target_type: str,
    target_id: str | int | None = None,
    summary: str,
    now_utc: datetime | None = None,
) -> AdminAuditLog:
    """Add an immutable AdminAuditLog row to the caller's active transaction."""
    if actor is None:
        label = "System"
    else:
        role_prefix = {
            "manager": "Manager",
            "dean": "Dean",
            "day_scholar": "Day Scholar",
            "student": "Student",
        }.get(actor.role, actor.role.title())
        code = actor.student_id or f"#{actor.id}"
        label = f"{role_prefix} {code}"

    entry = AdminAuditLog(
        actor_user_id=actor.id if actor is not None else None,
        actor_label=label,
        action=action[:60],
        target_type=target_type[:40],
        target_id=str(target_id)[:40] if target_id is not None else None,
        summary=summary[:1000],
        created_at=ensure_utc(now_utc or datetime.now(timezone.utc)),
    )
    db.add(entry)
    return entry
