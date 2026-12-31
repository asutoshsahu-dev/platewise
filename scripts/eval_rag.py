#!/usr/bin/env python3
"""Evaluate BM25 vs 1024-d Vector vs Hybrid (RRF) on eval/rag_eval.jsonl.

Prints real measured relevance (Hit@1, Hit@3, Hit@5, MRR@5), faithfulness
(citation grounding, abstention rate, false abstention rate), and latency
(p50, p95 in ms). Never fabricates numbers.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from rag_docs import HybridRagIndex, build_default_index  # noqa: E402

EVAL_FILE = ROOT / "eval" / "rag_eval.jsonl"
MARKER_START = "<!-- RAG_SCORECARD_START -->"
MARKER_END = "<!-- RAG_SCORECARD_END -->"


def percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, math.ceil((pct / 100.0) * len(ordered)) - 1))
    return ordered[idx]


def is_relevant(hit, expected_paths: list[str], expected_terms: list[str]) -> bool:
    if hit.chunk.path not in expected_paths:
        return False
    hay = f"{hit.chunk.heading} {hit.chunk.text}".lower()
    return any(term.lower() in hay for term in expected_terms)


def evaluate_mode(index: HybridRagIndex, cases: list[dict], mode: str, *, rounds: int = 5) -> dict:
    # Warmup pass
    for c in cases[:5]:
        index.search(c["query"], mode=mode, top_k=5)

    answerable = [c for c in cases if c["answerable"]]
    unanswerable = [c for c in cases if not c["answerable"]]

    hit1 = hit3 = hit5 = 0
    mrr_sum = 0.0
    false_abstains = 0
    grounded_total = 0
    grounded_ok = 0
    correct_abstains = 0
    latencies: list[float] = []

    for c in answerable:
        res = index.search(c["query"], mode=mode, top_k=5)
        if res.abstained:
            false_abstains += 1
        else:
            for h in res.hits:
                grounded_total += 1
                if h.grounded:
                    grounded_ok += 1
            for rank_idx, h in enumerate(res.hits, start=1):
                if is_relevant(h, c["expected_paths"], c["expected_terms"]):
                    if rank_idx == 1:
                        hit1 += 1
                    if rank_idx <= 3:
                        hit3 += 1
                    if rank_idx <= 5:
                        hit5 += 1
                        mrr_sum += 1.0 / rank_idx
                    break

    for c in unanswerable:
        res = index.search(c["query"], mode=mode, top_k=5)
        if res.abstained:
            correct_abstains += 1

    # Measure stable p50/p95 across multiple passes over all queries
    for _ in range(rounds):
        for c in cases:
            latencies.append(index.search(c["query"], mode=mode, top_k=5).latency_ms)

    n_ans = max(1, len(answerable))
    n_un = max(1, len(unanswerable))
    return {
        "mode": mode,
        "hit1_pct": round(100.0 * hit1 / n_ans, 1),
        "hit3_pct": round(100.0 * hit3 / n_ans, 1),
        "hit5_pct": round(100.0 * hit5 / n_ans, 1),
        "mrr5": round(mrr_sum / n_ans, 3),
        "grounding_pct": round(100.0 * grounded_ok / max(1, grounded_total), 1),
        "abstention_pct": round(100.0 * correct_abstains / n_un, 1),
        "false_abstain_pct": round(100.0 * false_abstains / n_ans, 1),
        "p50_ms": round(percentile(latencies, 50), 2),
        "p95_ms": round(percentile(latencies, 95), 2),
    }


def render_markdown(stats: dict, results: list[dict], cases: list[dict]) -> str:
    n_ans = sum(1 for c in cases if c["answerable"])
    n_un = sum(1 for c in cases if not c["answerable"])
    lines = [
        MARKER_START,
        f"Indexed **{stats['documents']} real repository docs** (**{stats['chunks']} chunks**, "
        f"`{stats['vector_dim']}`-d hashed TF-IDF + char 4-gram vector space, zero external API calls) "
        f"evaluated on **{len(cases)} curated queries** ({n_ans} answerable, {n_un} out-of-scope):",
        "",
        "| Mode | Hit@1 | Hit@3 | Hit@5 | MRR@5 | Citation Grounding | Abstention | False Abstain | p50 (ms) | p95 (ms) |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    label_map = {"bm25": "BM25 only", "vector": "1024-d Vector only", "hybrid": "**Hybrid (RRF)**"}
    for r in results:
        lines.append(
            f"| {label_map[r['mode']]} | {r['hit1_pct']:.1f}% | {r['hit3_pct']:.1f}% | {r['hit5_pct']:.1f}% | "
            f"{r['mrr5']:.3f} | {r['grounding_pct']:.1f}% | {r['abstention_pct']:.1f}% | "
            f"{r['false_abstain_pct']:.1f}% | {r['p50_ms']:.2f} | {r['p95_ms']:.2f} |"
        )
    lines.extend(
        [
            "",
            "Reproduce locally:",
            "```bash",
            "python scripts/rag_docs.py \"What is the dinner opt-out cutoff time?\"",
            "python scripts/eval_rag.py",
            "```",
            MARKER_END,
        ]
    )
    return "\n".join(lines)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--write-readme", action="store_true")
    ap.add_argument("--show-misses", action="store_true")
    args = ap.parse_args()

    cases = [json.loads(ln) for ln in EVAL_FILE.read_text(encoding="utf-8").splitlines() if ln.strip()]
    index = build_default_index(ROOT)
    stats = index.stats()
    results = [evaluate_mode(index, cases, m) for m in ("bm25", "vector", "hybrid")]

    if args.show_misses:
        print("=== HYBRID MISSES / FALSE ABSTAINS ===")
        for c in cases:
            res = index.search(c["query"], mode="hybrid", top_k=5)
            if c["answerable"]:
                matched = [
                    i + 1
                    for i, h in enumerate(res.hits)
                    if is_relevant(h, c["expected_paths"], c["expected_terms"])
                ]
                if res.abstained or (not matched or matched[0] != 1):
                    top_cit = res.hits[0].chunk.citation if res.hits else "NONE"
                    print(f"MISS {c['id']} matched={matched} abstained={res.abstained} top={top_cit} | {c['query']}")
            elif not res.abstained:
                h = res.hits[0]
                print(f"FALSE_POS {c['id']} top={h.chunk.citation} bm25={h.bm25_score} vec={h.vector_score} | {c['query']}")

    if args.json:
        print(json.dumps({"stats": stats, "results": results}, indent=2))
    else:
        print(render_markdown(stats, results, cases))

    if args.write_readme:
        readme_path = ROOT / "README.md"
        readme_text = readme_path.read_text(encoding="utf-8")
        block = render_markdown(stats, results, cases)
        if MARKER_START in readme_text and MARKER_END in readme_text:
            pre = readme_text.split(MARKER_START)[0]
            post = readme_text.split(MARKER_END, 1)[1]
            readme_text = pre + block + post
        else:
            readme_text = readme_text.rstrip() + "\n\n---\n\n## Offline Hybrid RAG Docs Tool & Eval Scorecard\n\n" + block + "\n"
        readme_path.write_text(readme_text, encoding="utf-8", newline="")
        print(f"Updated {readme_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
