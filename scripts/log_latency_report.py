#!/usr/bin/env python3
"""Summarize p50/p95/p99 latency and error rates from PlateWise JSON http_request logs.

Usage:
  vercel logs --scope mycooked --since 1h | backend\\.venv\\Scripts\\python.exe scripts/log_latency_report.py
  backend\\.venv\\Scripts\\python.exe scripts/log_latency_report.py logs.jsonl
"""

from __future__ import annotations

import json
import math
import sys
from collections import defaultdict
from pathlib import Path


def percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, math.ceil((pct / 100.0) * len(ordered)) - 1))
    return ordered[idx]


def extract_event(line: str) -> dict | None:
    line = line.strip()
    if not line:
        return None
    try:
        obj = json.loads(line)
    except json.JSONDecodeError:
        return None
    # Support raw JSON log lines and Vercel CLI wrapped log records
    if isinstance(obj, dict) and obj.get("event") == "http_request":
        return obj
    msg = obj.get("data", {}).get("message") if isinstance(obj, dict) else None
    if isinstance(msg, str) and '"http_request"' in msg:
        try:
            inner = json.loads(msg)
            if isinstance(inner, dict) and inner.get("event") == "http_request":
                return inner
        except json.JSONDecodeError:
            return None
    return None


def main() -> int:
    if len(sys.argv) > 1:
        lines = Path(sys.argv[1]).read_text(encoding="utf-8", errors="replace").splitlines()
    else:
        lines = sys.stdin.read().splitlines()

    by_route: dict[str, list[float]] = defaultdict(list)
    errors_by_route: dict[str, int] = defaultdict(int)
    total = 0

    for line in lines:
        ev = extract_event(line)
        if not ev:
            continue
        total += 1
        key = f"{ev.get('method', '?')} {ev.get('path', '?')}"
        by_route[key].append(float(ev.get("duration_ms", 0.0)))
        if int(ev.get("status", 200)) >= 500:
            errors_by_route[key] += 1

    if total == 0:
        print("No http_request JSON events found.")
        return 0

    print(f"Total requests: {total}")
    print(f"{'ROUTE':40s} {'COUNT':>6s} {'5XX':>4s} {'P50ms':>8s} {'P95ms':>8s} {'P99ms':>8s}")
    for route, durations in sorted(by_route.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        print(
            f"{route:40s} {len(durations):6d} {errors_by_route[route]:4d} "
            f"{percentile(durations, 50):8.2f} {percentile(durations, 95):8.2f} {percentile(durations, 99):8.2f}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
