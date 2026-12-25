"""FastAPI application entrypoint for PlateWise backend."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .database import SessionLocal, get_db_utc_now, init_db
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
from .services.complaints import auto_escalate_overdue_complaints
from .services.polls import auto_finalize_expired_polls

logger = logging.getLogger(__name__)


async def _background_maintenance_loop() -> None:
    """Periodically auto-finalize expired polls and escalate 7-day overdue complaints."""
    while True:
        try:
            with SessionLocal() as db:
                now_utc = get_db_utc_now(db)
                auto_finalize_expired_polls(db, now_utc=now_utc)
                auto_escalate_overdue_complaints(db, now_utc=now_utc)
        except Exception:
            logger.exception("Background maintenance loop failed.")
        await asyncio.sleep(30)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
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
