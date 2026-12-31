#!/usr/bin/env python3
"""Concurrent read-only local load test for PlateWise API (never targets prod by default)."""

from __future__ import annotations

import argparse
import math
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urlsplit

import httpx


def pct(vals: list[float], p: float) -> float:
    if not vals:
        return 0.0
    s = sorted(vals)
    return s[min(len(s) - 1, max(0, math.ceil((p / 100.0) * len(s)) - 1))]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base-url", default="http://127.0.0.1:8000")
    ap.add_argument("--requests", type=int, default=100)
    ap.add_argument("--concurrency", type=int, default=10)
    ap.add_argument("--path", default="/health")
    args = ap.parse_args()

    host = (urlsplit(args.base_url).hostname or "").lower()
    if host not in ("127.0.0.1", "localhost", "::1"):
        raise SystemExit(f"Refusing non-local target host: {host!r}")

    url = args.base_url.rstrip("/") + args.path

    def one(_: int) -> tuple[int, float]:
        t0 = time.perf_counter()
        try:
            r = httpx.get(url, timeout=10.0)
            return r.status_code, (time.perf_counter() - t0) * 1000.0
        except Exception:
            return 0, (time.perf_counter() - t0) * 1000.0

    start = time.perf_counter()
    latencies: list[float] = []
    errors = 0
    with ThreadPoolExecutor(max_workers=args.concurrency) as pool:
        futs = [pool.submit(one, i) for i in range(args.requests)]
        for f in as_completed(futs):
            status, ms = f.result()
            latencies.append(ms)
            if status != 200:
                errors += 1
    elapsed = time.perf_counter() - start
    rps = args.requests / elapsed if elapsed > 0 else 0.0
    print(
        f"path={args.path} requests={args.requests} concurrency={args.concurrency} "
        f"errors={errors} rps={rps:.1f} p50={pct(latencies, 50):.2f}ms "
        f"p95={pct(latencies, 95):.2f}ms p99={pct(latencies, 99):.2f}ms"
    )
    return 1 if errors > 0 else 0


if __name__ == "__main__":
    raise SystemExit(main())
