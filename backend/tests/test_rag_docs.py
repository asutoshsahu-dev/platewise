"""Unit tests for the offline Hybrid RAG documentation search & eval harness."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from eval_rag import EVAL_FILE, evaluate_mode  # noqa: E402
from rag_docs import VECTOR_DIM, build_default_index, load_corpus_chunks  # noqa: E402


def test_corpus_loads_real_docs_and_vectors_are_deterministic() -> None:
    chunks = load_corpus_chunks(ROOT)
    files = {c.path for c in chunks}
    assert len(files) >= 8
    assert "README.md" in files
    assert "frontend/public/privacy.html" in files
    assert "frontend/public/terms.html" in files
    assert "backend/app/schedules.py" in files
    assert "backend/app/services/welfare.py" in files

    idx = build_default_index(ROOT)
    stats = idx.stats()
    assert stats["vector_dim"] == VECTOR_DIM == 1024
    assert stats["chunks"] == len(chunks) > 100

    r1 = idx.search("What is the dinner cutoff time?", mode="hybrid", top_k=5)
    r2 = idx.search("What is the dinner cutoff time?", mode="hybrid", top_k=5)
    assert [h.chunk.citation for h in r1.hits] == [h.chunk.citation for h in r2.hits]
    assert [h.score for h in r1.hits] == [h.score for h in r2.hits]


def test_grounding_and_abstention_contract() -> None:
    idx = build_default_index(ROOT)

    # Answerable query returns grounded verbatim excerpts with exact citations.
    ans = idx.search("What emergency ambulance number should Odisha students dial?", mode="hybrid", top_k=3)
    assert ans.abstained is False
    assert len(ans.hits) >= 1
    assert all(h.grounded for h in ans.hits)
    assert all(h.excerpt in h.chunk.text for h in ans.hits)
    assert any("108" in h.chunk.text for h in ans.hits)

    # Out-of-scope query cleanly abstains instead of hallucinating.
    oos = idx.search("How do I configure Kubernetes Helm charts on AWS EKS?", mode="hybrid", top_k=3)
    assert oos.abstained is True
    assert oos.hits == []


def test_eval_suite_meets_quality_and_latency_floors() -> None:
    cases = [json.loads(ln) for ln in EVAL_FILE.read_text(encoding="utf-8").splitlines() if ln.strip()]
    idx = build_default_index(ROOT)
    res = evaluate_mode(idx, cases, "hybrid", rounds=3)
    assert res["hit5_pct"] >= 85.0
    assert res["grounding_pct"] == 100.0
    assert res["abstention_pct"] >= 90.0
    assert res["p95_ms"] < 25.0
