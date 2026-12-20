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
    community,
    complaints,
    manager,
    rescue,
    student,
    topups,
    welfare,
)
from .services.polls import auto_finalize_expired_polls

logger = logging.getLogger(__name__)


async def _poll_auto_finalizer_loop() -> None:
    """Periodically auto-approve winning options on polls whose voting window ended."""
    while True:
        try:
            with SessionLocal() as db:
                auto_finalize_expired_polls(db, now_utc=get_db_utc_now(db))
        except Exception:
            logger.exception("Background poll auto-finalizer failed.")
        await asyncio.sleep(30)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    task = asyncio.create_task(_poll_auto_finalizer_loop())
    try:
        yield
    finally:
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
    app.include_router(student.router)
    app.include_router(manager.router)
    app.include_router(community.router)
    app.include_router(complaints.router)
    app.include_router(welfare.router)
    app.include_router(topups.router)
    app.include_router(rescue.router)

    @app.get("/health", tags=["health"])
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
