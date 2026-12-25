"""In-app notification helpers executed atomically inside caller transactions."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import ensure_utc
from ..models import DeanNotificationPreference, Notification, User

DEAN_PREF_FIELDS = (
    "urgent_grievances",
    "overdue_grievances",
    "kitchen_hygiene",
    "food_safety",
    "institutional_updates",
)


def get_or_create_dean_notification_prefs(
    db: Session,
    user_id: int,
    now_utc: datetime | None = None,
) -> DeanNotificationPreference:
    prefs = db.get(DeanNotificationPreference, user_id)
    if prefs is None:
        prefs = DeanNotificationPreference(
            user_id=user_id,
            urgent_grievances=True,
            overdue_grievances=True,
            kitchen_hygiene=True,
            food_safety=True,
            institutional_updates=True,
            updated_at=ensure_utc(now_utc or datetime.now(timezone.utc)),
        )
        db.add(prefs)
        db.commit()
        db.refresh(prefs)
    return prefs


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
    pref_key: str | None = None,
) -> int:
    effective_now = ensure_utc(now_utc or datetime.now(timezone.utc))
    user_ids = db.execute(select(User.id).where(User.role == role)).scalars().all()
    if not user_ids:
        return 0
    disabled_ids: set[int] = set()
    if role == "dean" and pref_key in DEAN_PREF_FIELDS:
        pref_rows = (
            db.execute(
                select(DeanNotificationPreference).where(
                    DeanNotificationPreference.user_id.in_(user_ids)
                )
            )
            .scalars()
            .all()
        )
        for pref in pref_rows:
            if not bool(getattr(pref, pref_key, True)):
                disabled_ids.add(int(pref.user_id))
    sent = 0
    for uid in user_ids:
        if int(uid) in disabled_ids:
            continue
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
        sent += 1
    return sent
