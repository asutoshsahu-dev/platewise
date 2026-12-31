"""FastAPI application entrypoint for PlateWise backend."""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import threading
import time
from collections import defaultdict, deque
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from sqlalchemy import func, inspect, or_, select, text

from .auth import hash_password
from .database import SessionLocal, get_db_utc_now, init_db
from .models import User
from .routers import (
    auth,
    canteen,
    community,
    complaints,
    institutional,
    manager,
    rescue,
    student,
    topups,
    welfare,
)
from .services.billing import auto_finalize_past_month_bills
from .services.complaints import auto_escalate_overdue_complaints
from .services.polls import auto_finalize_expired_polls

logger = logging.getLogger(__name__)
if not logger.handlers and not logging.getLogger().handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False


async def _background_maintenance_loop() -> None:
    """Periodically auto-finalize expired polls and escalate 7-day overdue complaints."""
    while True:
        try:
            with SessionLocal() as db:
                now_utc = get_db_utc_now(db)
                auto_finalize_expired_polls(db, now_utc=now_utc)
                auto_escalate_overdue_complaints(db, now_utc=now_utc)
                auto_finalize_past_month_bills(db, now_utc=now_utc)
        except Exception:
            logger.exception("Background maintenance loop failed.")
        await asyncio.sleep(30)


def _seed_demo_dean_if_enabled() -> None:
    """Idempotently insert DEAN-DEMO-01 only when PLATEWISE_SEED_DEMO_DEAN=true."""
    if os.getenv("PLATEWISE_SEED_DEMO_DEAN", "").strip().lower() != "true":
        return
    dean_id = "DEAN-DEMO-01"
    dean_email = "dean@platewise.demo"
    dean_password = os.getenv("PLATEWISE_DEMO_DEAN_PASSWORD", "Dean@123")
    try:
        with SessionLocal() as db:
            exists = db.execute(
                select(User.id).where(
                    or_(
                        func.lower(User.student_id) == dean_id.lower(),
                        func.lower(User.email) == dean_email.lower(),
                    )
                )
            ).scalar_one_or_none()
            if exists is not None:
                return
            now_utc = get_db_utc_now(db)
            cols = {c["name"] for c in inspect(db.connection()).get_columns("users")}
            if "is_demo" in cols:
                db.execute(
                    text(
                        'INSERT INTO "users" ('
                        "student_id, name, email, password_hash, role, hostel_block, room_no, "
                        "phone, diet_preference, canteen_balance_paise, canteen_frozen, "
                        "canteen_qr_version, must_change_password, token_version, is_demo, created_at"
                        ") VALUES ("
                        ":student_id, :name, :email, :password_hash, :role, :hostel_block, :room_no, "
                        ":phone, :diet_preference, :canteen_balance_paise, :canteen_frozen, "
                        ":canteen_qr_version, :must_change_password, :token_version, :is_demo, :created_at"
                        ")"
                    ),
                    {
                        "student_id": dean_id,
                        "name": "Demo Dean",
                        "email": dean_email,
                        "password_hash": hash_password(dean_password),
                        "role": "dean",
                        "hostel_block": "Office of the Dean",
                        "room_no": None,
                        "phone": "+91 00000 00000",
                        "diet_preference": None,
                        "canteen_balance_paise": 0,
                        "canteen_frozen": False,
                        "canteen_qr_version": 1,
                        "must_change_password": False,
                        "token_version": 1,
                        "is_demo": True,
                        "created_at": now_utc,
                    },
                )
            else:
                db.add(
                    User(
                        student_id=dean_id,
                        name="Demo Dean",
                        email=dean_email,
                        password_hash=hash_password(dean_password),
                        role="dean",
                        hostel_block="Office of the Dean",
                        room_no=None,
                        phone="+91 00000 00000",
                        diet_preference=None,
                        canteen_balance_paise=0,
                        canteen_frozen=False,
                        canteen_qr_version=1,
                        must_change_password=False,
                        token_version=1,
                        created_at=now_utc,
                    )
                )
            db.commit()
    except Exception:
        logger.exception("Optional demo Dean seed failed.")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    _seed_demo_dean_if_enabled()
    task: asyncio.Task[None] | None = None
    if not os.getenv("VERCEL"):
        task = asyncio.create_task(_background_maintenance_loop())
    try:
        yield
    finally:
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task


def create_app() -> FastAPI:
    app = FastAPI(
        title="PlateWise API",
        version="1.0.0",
        description="Hostel/PG Meal Opt-Out Ledger, Cutoff Enforcement & Kitchen Demand API.",
        lifespan=lifespan,
    )

    allowed_origins = [
        origin.strip()
        for origin in os.getenv(
            "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",")
        if origin.strip()
    ]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    api_buckets: dict[str, deque[float]] = defaultdict(deque)
    api_rl_lock = threading.Lock()
    api_rl_window = 60.0
    api_rl_max = int(os.getenv("API_RATE_LIMIT_PER_MIN", "180"))

    @app.middleware("http")
    async def api_burst_rate_limit(request: Request, call_next):
        path = request.url.path
        if (
            api_rl_max > 0
            and path.startswith("/api/")
            and path not in ("/api/auth/login", "/api/time")
            and request.method != "OPTIONS"
        ):
            client_ip = (
                (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
                or (request.client.host if request.client else "unknown")
            )
            now_mono = time.monotonic()
            with api_rl_lock:
                bucket = api_buckets[client_ip]
                while bucket and (now_mono - bucket[0]) > api_rl_window:
                    bucket.popleft()
                if len(bucket) >= api_rl_max:
                    retry_after = max(1, int(api_rl_window - (now_mono - bucket[0])))
                    return JSONResponse(
                        status_code=429,
                        content={"detail": f"Too many requests. Retry in {retry_after}s."},
                        headers={"Retry-After": str(retry_after)},
                    )
                bucket.append(now_mono)
        return await call_next(request)

    @app.middleware("http")
    async def structured_request_log(request: Request, call_next):
        start = time.perf_counter()
        status_code = 500
        try:
            response = await call_next(request)
            status_code = response.status_code
            return response
        finally:
            if request.url.path != "/health":
                duration_ms = round((time.perf_counter() - start) * 1000.0, 2)
                logger.info(
                    json.dumps(
                        {
                            "event": "http_request",
                            "method": request.method,
                            "path": request.url.path,
                            "status": status_code,
                            "duration_ms": duration_ms,
                        }
                    )
                )

    app.include_router(auth.router)
    app.include_router(canteen.router)
    app.include_router(student.router)
    app.include_router(manager.router)
    app.include_router(community.router)
    app.include_router(complaints.router)
    app.include_router(welfare.router)
    app.include_router(topups.router)
    app.include_router(rescue.router)
    app.include_router(institutional.router)

    @app.get("/health", tags=["health"])
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
