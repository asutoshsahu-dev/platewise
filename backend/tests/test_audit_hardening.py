"""Tests for pagination, per-IP API burst rate limiting, and structured request logs."""

from __future__ import annotations

import json
import logging
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.auth import create_access_token, hash_password
from app.database import create_db_engine, get_db, init_db
from app.main import create_app
from app.models import AdminAuditLog, User


def _build_env(tmp_path: Path):
    db_file = tmp_path / "hardening.db"
    eng = create_db_engine(f"sqlite:///{db_file.as_posix()}")
    init_db(eng)
    SessionLocal = sessionmaker(bind=eng, autoflush=False, autocommit=False)
    app = create_app()

    def override_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_db
    return eng, SessionLocal, TestClient(app), app


def test_pagination_on_users_and_audit_logs(tmp_path: Path) -> None:
    eng, SessionLocal, client, app = _build_env(tmp_path)
    try:
        with SessionLocal() as db:
            mgr = User(
                student_id="MGR-P1",
                name="Manager P1",
                email="mgrp1@test.local",
                password_hash=hash_password("Pass@123"),
                role="manager",
            )
            dean = User(
                student_id="DEAN-P1",
                name="Dean P1",
                email="deanp1@test.local",
                password_hash=hash_password("Pass@123"),
                role="dean",
            )
            students = [
                User(
                    student_id=f"S-P{i}",
                    name=f"Student {i}",
                    email=f"sp{i}@test.local",
                    password_hash=hash_password("Pass@123"),
                    role="student",
                )
                for i in range(4)
            ]
            db.add_all([mgr, dean, *students])
            db.flush()
            for i in range(5):
                db.add(
                    AdminAuditLog(
                        actor_user_id=mgr.id,
                        actor_label="MGR-P1",
                        action="inventory_update",
                        target_type="ingredient",
                        target_id=str(i),
                        summary=f"Adjusted item {i}",
                    )
                )
            db.commit()
            db.refresh(mgr)
            db.refresh(dean)

        mgr_tok = create_access_token(mgr)
        dean_tok = create_access_token(dean)

        all_users = client.get("/api/manager/users", headers={"Authorization": f"Bearer {mgr_tok}"}).json()
        page_1 = client.get(
            "/api/manager/users?limit=2&offset=0", headers={"Authorization": f"Bearer {mgr_tok}"}
        ).json()
        page_2 = client.get(
            "/api/manager/users?limit=2&offset=2", headers={"Authorization": f"Bearer {mgr_tok}"}
        ).json()
        assert len(all_users) == 6
        assert len(page_1) == 2 and len(page_2) == 2
        assert {u["id"] for u in page_1}.isdisjoint({u["id"] for u in page_2})

        logs_p1 = client.get(
            "/api/manager/audit-logs?limit=2&offset=0", headers={"Authorization": f"Bearer {mgr_tok}"}
        ).json()
        logs_p2 = client.get(
            "/api/manager/audit-logs?limit=2&offset=2", headers={"Authorization": f"Bearer {mgr_tok}"}
        ).json()
        dean_p2 = client.get(
            "/api/executive/audit-logs?limit=2&offset=2", headers={"Authorization": f"Bearer {dean_tok}"}
        ).json()
        assert len(logs_p1) == 2 and len(logs_p2) == 2 and len(dean_p2) == 2
        assert {r["id"] for r in logs_p1}.isdisjoint({r["id"] for r in logs_p2})
    finally:
        app.dependency_overrides.clear()
        eng.dispose()


def test_api_burst_rate_limit_and_structured_json_log(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("API_RATE_LIMIT_PER_MIN", "3")
    eng, _SessionLocal, client, app = _build_env(tmp_path)
    records: list[str] = []

    class CaptureHandler(logging.Handler):
        def emit(self, record: logging.LogRecord) -> None:
            records.append(record.getMessage())

    app_logger = logging.getLogger("app.main")
    prev_level = app_logger.level
    cap = CaptureHandler()
    app_logger.setLevel(logging.INFO)
    app_logger.addHandler(cap)
    try:
        # /health bypasses rate limit
        for _ in range(5):
            assert client.get("/health").status_code == 200

        # Non-health /api/ route throttles on the 4th request within 60s
        for _ in range(3):
            assert client.get("/api/auth/me").status_code == 401
        r_429 = client.get("/api/auth/me")
        assert r_429.status_code == 429
        assert "Retry-After" in r_429.headers

        events = [json.loads(line) for line in records if '"event": "http_request"' in line]
        assert any(e["path"] == "/api/auth/me" and e["status"] == 429 and "duration_ms" in e for e in events)
    finally:
        app_logger.removeHandler(cap)
        app_logger.setLevel(prev_level)
        app.dependency_overrides.clear()
        eng.dispose()
