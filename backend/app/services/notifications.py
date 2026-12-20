"""In-app notification helpers executed atomically inside caller transactions."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import Notification, User


def notify_user(
    db: Session,
    user_id: int,
    notif_type: str,
    title: str,
    message: str,
    related_id: int | None = None,
    now_utc: datetime | None = None,
) -> Notification:
    note = Notification(
        user_id=user_id,
        notif_type=notif_type,
        title=title,
        message=message,
        is_read=False,
        related_id=related_id,
        created_at=ensure_utc(now_utc or datetime.now(timezone.utc)),
    )
    db.add(note)
    return note


def notify_role(
    db: Session,
    role: str,
    notif_type: str,
    title: str,
    message: str,
    related_id: int | None = None,
    now_utc: datetime | None = None,
) -> int:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    user_ids = db.execute(select(User.id).where(User.role == role)).scalars().all()
    for uid in user_ids:
        db.add(
            Notification(
                user_id=uid,
                notif_type=notif_type,
                title=title,
                message=message,
                is_read=False,
                related_id=related_id,
                created_at=effective_now,
            )
        )
    return len(user_ids)
