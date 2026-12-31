#!/usr/bin/env python3
"""Offline Hybrid RAG documentation search for PlateWise (zero external deps).

Combines Okapi BM25 with deterministic 1024-d signed feature-hashed TF-IDF +
subword n-gram cosine vector search via Reciprocal Rank Fusion (RRF).

All returned excerpts are verbatim substrings of indexed repository files
paired with exact `path#anchor` citations and an abstention gate for
out-of-scope queries.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
import time
from collections import Counter
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path
from typing import Iterable

REPO_ROOT = Path(__file__).resolve().parent.parent
VECTOR_DIM = 1024
RRF_K = 40
BM25_K1 = 1.5
BM25_B = 0.75

# Real on-disk documentation, policy, legal, and structured rule files.
DOC_SOURCES: tuple[str, ...] = (
    "README.md",
    "PLATEWISE.md",
    "platewise_design_system.md",
    "frontend/public/privacy.html",
    "frontend/public/terms.html",
    "backend/app/schedules.py",
    "backend/app/services/welfare.py",
    "backend/app/menu_presets.py",
    "LICENSE",
)

STOPWORDS: frozenset[str] = frozenset(
    {
        "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "do",
        "does", "for", "from", "get", "has", "have", "how", "i", "if", "in",
        "into", "is", "it", "its", "me", "my", "no", "not", "of", "on", "or",
        "our", "should", "so", "that", "the", "their", "them", "then", "there",
        "they", "this", "to", "us", "was", "we", "were", "what", "when",
        "where", "which", "who", "why", "will", "with", "you", "your",
    }
)

_TOKEN_RE = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_/-]*")
_CAMEL_RE = re.compile(r"([a-z])([A-Z])")
_SLUG_RE = re.compile(r"[^a-z0-9]+")


def slugify(text: str) -> str:
    slug = _SLUG_RE.sub("-", text.lower()).strip("-")
    return slug[:64] or "section"


def _stem(tok: str) -> str:
    """Lightweight deterministic suffix trim for English operational terms."""
    if len(tok) <= 3:
        return tok
    if tok.endswith("ies") and len(tok) > 4:
        return tok[:-3] + "y"
    if tok.endswith("ing") and len(tok) > 5:
        return tok[:-3]
    if tok.endswith("ed") and len(tok) > 4:
        return tok[:-2]
    if tok.endswith("es") and len(tok) > 4 and tok[-3] in "sxzho":
        return tok[:-2]
    if tok.endswith("s") and not tok.endswith("ss") and len(tok) > 3:
        return tok[:-1]
    return tok


def tokenize(text: str, *, include_bigrams: bool = False) -> list[str]:
    """Tokenize text into normalized lowercased terms (splitting snake/camel/slash)."""
    expanded = _CAMEL_RE.sub(r"\1 \2", text)
    raw = _TOKEN_RE.findall(expanded.lower())
    words: list[str] = []
    for piece in raw:
        for sub in re.split(r"[_/\-]+", piece):
            if not sub or len(sub) == 1 and not sub.isdigit():
                continue
            if sub in STOPWORDS:
                continue
            words.append(_stem(sub))
            if sub != _stem(sub) and len(sub) >= 4:
                # Keep unstemmed exact token alongside stem for code IDs/terms.
                continue
    if include_bigrams and len(words) >= 2:
        words.extend(f"{words[i]}_{words[i + 1]}" for i in range(len(words) - 1))
    return words


def vector_features(text: str) -> Counter[str]:
    """Extract word unigrams, word bigrams, and character 4-grams for vector hashing."""
    feats: Counter[str] = Counter()
    words = tokenize(text, include_bigrams=False)
    for w in words:
        feats[f"w:{w}"] += 1.0
    for i in range(len(words) - 1):
        feats[f"b:{words[i]}_{words[i + 1]}"] += 0.75
    compact = re.sub(r"[^a-z0-9 ]+", " ", text.lower())
    compact = " ".join(w for w in compact.split() if w not in STOPWORDS)
    for w in compact.split():
        if len(w) >= 4:
            padded = f"<{w}>"
            for i in range(len(padded) - 3):
                feats[f"c:{padded[i : i + 4]}"] += 0.25
    return feats


def _hash_bucket_sign(feature: str) -> tuple[int, float]:
    digest = hashlib.blake2b(feature.encode("utf-8"), digest_size=8).digest()
    val = int.from_bytes(digest, "little")
    bucket = val % VECTOR_DIM
    sign = 1.0 if ((val >> 32) & 1) == 0 else -1.0
    return bucket, sign


@dataclass(frozen=True)
class DocChunk:
    chunk_id: int
    path: str
    heading: str
    anchor: str
    text: str
    start_line: int

    @property
    def citation(self) -> str:
        return f"{self.path}#{self.anchor}"


@dataclass(frozen=True)
class SearchHit:
    chunk: DocChunk
    rank: int
    score: float
    bm25_score: float
    vector_score: float
    excerpt: str
    grounded: bool


@dataclass(frozen=True)
class SearchResponse:
    query: str
    mode: str
    abstained: bool
    reason: str
    latency_ms: float
    hits: list[SearchHit]


class _HtmlSectionExtractor(HTMLParser):
    """Extract clean section text from static HTML legal pages."""

    def __init__(self) -> None:
        super().__init__()
        self._skip_depth = 0
        self._in_heading = False
        self._buf: list[str] = []
        self._cur_heading = "Overview"
        self.sections: list[tuple[str, str, int]] = []
        self._heading_line = 1

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in ("style", "script", "head"):
            self._skip_depth += 1
        elif self._skip_depth == 0 and tag in ("h1", "h2", "h3"):
            self._flush()
            self._in_heading = True
            self._heading_line = self.getpos()[0]
        elif self._skip_depth == 0 and tag in ("p", "li", "br", "tr"):
            self._buf.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in ("style", "script", "head") and self._skip_depth > 0:
            self._skip_depth -= 1
        elif self._skip_depth == 0 and tag in ("h1", "h2", "h3") and self._in_heading:
            heading = "".join(self._buf).strip()
            self._buf = []
            self._cur_heading = heading or self._cur_heading
            self._in_heading = False
        elif self._skip_depth == 0 and tag in ("p", "li", "div", "article"):
            self._buf.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            self._buf.append(data)

    def _flush(self) -> None:
        body = "\n".join(line.strip() for line in "".join(self._buf).splitlines() if line.strip())
        self._buf = []
        if body:
            self.sections.append((self._cur_heading, body, self._heading_line))

    def finish(self) -> list[tuple[str, str, int]]:
        self._flush()
        return self.sections


def _split_block(text: str, max_chars: int = 560) -> list[str]:
    """Split long section bodies on paragraph/entry boundaries preserving verbatim substrings."""
    if len(text) <= max_chars:
        return [text.strip()] if text.strip() else []
    # Keep structured Python dict/tuple entries intact when a block exceeds max_chars.
    entry_split = re.split(r"\n(?= {4}(?:\"[a-z0-9_]+\":|\{))", text)
    if len(entry_split) > 1:
        parts = [p.strip() for p in entry_split if p.strip()]
    else:
        parts = [p.strip() for p in re.split(r"\n{2,}", text) if p.strip()]
        if len(parts) <= 1:
            parts = [p.strip() for p in text.splitlines() if p.strip()]
    chunks: list[str] = []
    cur: list[str] = []
    cur_len = 0
    for part in parts:
        if cur and cur_len + len(part) + 2 > max_chars:
            chunks.append("\n".join(cur))
            cur = [part]
            cur_len = len(part)
        else:
            cur.append(part)
            cur_len += len(part) + 2
    if cur:
        chunks.append("\n".join(cur))
    return chunks


def _chunk_markdown(rel_path: str, content: str, start_id: int) -> list[DocChunk]:
    lines = content.splitlines()
    sections: list[tuple[str, list[str], int]] = []
    cur_heading = Path(rel_path).stem
    cur_line = 1
    cur_lines: list[str] = []

    for idx, line in enumerate(lines, start=1):
        m = re.match(r"^(#{1,3})\s+(.+?)\s*$", line)
        if m:
            if cur_lines:
                sections.append((cur_heading, cur_lines, cur_line))
            cur_heading = re.sub(r"[`*]", "", m.group(2)).strip()
            cur_line = idx
            cur_lines = []
        else:
            cur_lines.append(line)
    if cur_lines:
        sections.append((cur_heading, cur_lines, cur_line))

    chunks: list[DocChunk] = []
    cid = start_id
    for heading, sec_lines, sline in sections:
        body = "\n".join(sec_lines).strip()
        if len(body) < 25:
            continue
        for piece in _split_block(body, max_chars=520):
            if len(piece) < 20:
                continue
            chunks.append(
                DocChunk(
                    chunk_id=cid,
                    path=rel_path,
                    heading=heading,
                    anchor=slugify(heading),
                    text=piece,
                    start_line=sline,
                )
            )
            cid += 1
    return chunks


def _chunk_html(rel_path: str, content: str, start_id: int) -> list[DocChunk]:
    parser = _HtmlSectionExtractor()
    parser.feed(content)
    chunks: list[DocChunk] = []
    cid = start_id
    for heading, body, sline in parser.finish():
        for piece in _split_block(body, max_chars=520):
            if len(piece) < 20:
                continue
            chunks.append(
                DocChunk(
                    chunk_id=cid,
                    path=rel_path,
                    heading=heading,
                    anchor=slugify(heading),
                    text=piece,
                    start_line=sline,
                )
            )
            cid += 1
    return chunks


def _chunk_python(rel_path: str, content: str, start_id: int) -> list[DocChunk]:
    lines = content.splitlines()
    blocks: list[tuple[str, list[str], int]] = []
    cur_name = Path(rel_path).stem
    cur_line = 1
    cur_lines: list[str] = []

    top_re = re.compile(r"^(?:def|class)\s+([A-Za-z_][A-Za-z0-9_]*)|^([A-Z][A-Z0-9_]{2,})\s*[:=]")
    for idx, line in enumerate(lines, start=1):
        m = top_re.match(line)
        if m and not line.startswith(" "):
            if cur_lines:
                blocks.append((cur_name, cur_lines, cur_line))
            cur_name = m.group(1) or m.group(2) or cur_name
            cur_line = idx
            cur_lines = [line]
        else:
            cur_lines.append(line)
    if cur_lines:
        blocks.append((cur_name, cur_lines, cur_line))

    chunks: list[DocChunk] = []
    cid = start_id
    for name, b_lines, sline in blocks:
        body = "\n".join(b_lines).strip()
        if len(body) < 30:
            continue
        for piece in _split_block(body, max_chars=560):
            if len(piece) < 25:
                continue
            chunks.append(
                DocChunk(
                    chunk_id=cid,
                    path=rel_path,
                    heading=name,
                    anchor=slugify(name),
                    text=piece,
                    start_line=sline,
                )
            )
            cid += 1
    return chunks


def _chunk_plain(rel_path: str, content: str, start_id: int) -> list[DocChunk]:
    chunks: list[DocChunk] = []
    cid = start_id
    for piece in _split_block(content.strip(), max_chars=520):
        chunks.append(
            DocChunk(
                chunk_id=cid,
                path=rel_path,
                heading=Path(rel_path).name,
                anchor=slugify(Path(rel_path).name),
                text=piece,
                start_line=1,
            )
        )
        cid += 1
    return chunks


def load_corpus_chunks(root: Path = REPO_ROOT, sources: Iterable[str] = DOC_SOURCES) -> list[DocChunk]:
    chunks: list[DocChunk] = []
    for rel_path in sources:
        fpath = root / rel_path
        if not fpath.is_file():
            continue
        content = fpath.read_text(encoding="utf-8", errors="replace")
        if rel_path.endswith(".md"):
            chunks.extend(_chunk_markdown(rel_path, content, len(chunks)))
        elif rel_path.endswith(".html"):
            chunks.extend(_chunk_html(rel_path, content, len(chunks)))
        elif rel_path.endswith(".py"):
            chunks.extend(_chunk_python(rel_path, content, len(chunks)))
        else:
            chunks.extend(_chunk_plain(rel_path, content, len(chunks)))
    return chunks


def _make_excerpt(text: str, query_tokens: set[str], max_len: int = 220) -> str:
    """Return a verbatim substring of `text` centered on the highest-match line."""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if not lines:
        return ""
    best_line = lines[0]
    best_hits = -1
    for ln in lines:
        ln_toks = set(tokenize(ln))
        hits = len(query_tokens & ln_toks)
        if hits > best_hits:
            best_hits = hits
            best_line = ln
    excerpt = best_line[:max_len].strip()
    if excerpt not in text:
        excerpt = text[:max_len].strip()
    return excerpt


class HybridRagIndex:
    """In-memory BM25 + 1024-d hashed vector search index with RRF fusion."""

    def __init__(
        self,
        chunks: list[DocChunk],
        *,
        bm25_min: float = 3.5,
        vec_min: float = 0.145,
        min_idf_cov: float = 0.38,
    ) -> None:
        self.chunks = chunks
        self.n_docs = len(chunks)
        self.bm25_min = bm25_min
        self.vec_min = vec_min
        self.min_idf_cov = min_idf_cov

        # BM25 structures
        self._doc_tfs: list[Counter[str]] = []
        self._doc_lens: list[int] = []
        df_bm25: Counter[str] = Counter()

        # Vector structures (sparse dict per doc over 1024 buckets -> exact cosine in O(nnz))
        self._raw_feats: list[Counter[str]] = []
        df_vec: Counter[str] = Counter()

        for ch in chunks:
            # Include heading once alongside body so short function names don't drown rich content.
            combined = f"{ch.heading}\n{ch.text}"
            toks = tokenize(combined)
            tf = Counter(toks)
            self._doc_tfs.append(tf)
            self._doc_lens.append(len(toks))
            for t in tf:
                df_bm25[t] += 1

            feats = vector_features(combined)
            self._raw_feats.append(feats)
            for f in feats:
                df_vec[f] += 1

        self._avgdl = sum(self._doc_lens) / max(1, self.n_docs)
        self._bm25_idf: dict[str, float] = {
            t: math.log((self.n_docs - freq + 0.5) / (freq + 0.5) + 1.0)
            for t, freq in df_bm25.items()
        }
        # Weight OOV terms at maximum corpus IDF so unrelated queries get low coverage.
        self._oov_idf: float = math.log((self.n_docs + 0.5) / 0.5 + 1.0)
        self._vec_idf: dict[str, float] = {
            f: math.log((self.n_docs + 1.0) / (freq + 1.0)) + 1.0
            for f, freq in df_vec.items()
        }
        self._doc_vecs: list[dict[int, float]] = [
            self._build_vector(feats) for feats in self._raw_feats
        ]
        # Inverted indexes for sub-millisecond BM25 and sparse 1024-d vector lookup.
        self._bm25_postings: dict[str, list[int]] = {}
        for idx, tf in enumerate(self._doc_tfs):
            for term in tf:
                self._bm25_postings.setdefault(term, []).append(idx)
        self._vec_postings: dict[int, list[tuple[int, float]]] = {}
        for idx, vec in enumerate(self._doc_vecs):
            for bucket, weight in vec.items():
                self._vec_postings.setdefault(bucket, []).append((idx, weight))

    def _build_vector(self, feats: Counter[str]) -> dict[int, float]:
        vec: dict[int, float] = {}
        for feat, count in feats.items():
            idf = self._vec_idf.get(feat, 1.0)
            weight = (1.0 + math.log(count)) * idf
            bucket, sign = _hash_bucket_sign(feat)
            vec[bucket] = vec.get(bucket, 0.0) + sign * weight
        norm = math.sqrt(sum(v * v for v in vec.values()))
        if norm > 0.0:
            inv = 1.0 / norm
            for k in list(vec.keys()):
                vec[k] *= inv
        return vec

    def _score_bm25(self, query_tokens: list[str]) -> list[float]:
        scores = [0.0] * self.n_docs
        if not query_tokens or self.n_docs == 0:
            return scores
        for term in set(query_tokens):
            idf = self._bm25_idf.get(term)
            if idf is None:
                continue
            for idx in self._bm25_postings.get(term, ()):
                tf = self._doc_tfs[idx][term]
                dl = self._doc_lens[idx]
                denom = tf + BM25_K1 * (1.0 - BM25_B + BM25_B * (dl / self._avgdl))
                scores[idx] += idf * ((tf * (BM25_K1 + 1.0)) / denom)
        return scores

    def _idf_coverage(self, query_tokens: set[str], doc_idx: int) -> float:
        if not query_tokens:
            return 0.0
        doc_tf = self._doc_tfs[doc_idx]
        total_w = 0.0
        hit_w = 0.0
        for term in query_tokens:
            w = self._bm25_idf.get(term, self._oov_idf)
            total_w += w
            if term in doc_tf:
                hit_w += w
        return hit_w / total_w if total_w > 0.0 else 0.0

    def _score_vector(self, query: str) -> list[float]:
        if self.n_docs == 0:
            return []
        q_feats = vector_features(query)
        q_vec = self._build_vector(q_feats)
        if not q_vec:
            return [0.0] * self.n_docs
        scores = [0.0] * self.n_docs
        for bucket, q_val in q_vec.items():
            for idx, d_val in self._vec_postings.get(bucket, ()):
                scores[idx] += q_val * d_val
        return scores

    def search(self, query: str, *, mode: str = "hybrid", top_k: int = 5) -> SearchResponse:
        if mode not in ("bm25", "vector", "hybrid"):
            raise ValueError(f"Unsupported mode: {mode}")
        t0 = time.perf_counter()
        q_tokens = tokenize(query)
        q_token_set = set(q_tokens)

        bm25_scores = self._score_bm25(q_tokens)
        vec_scores = self._score_vector(query)

        max_bm25 = max(bm25_scores) if bm25_scores else 0.0
        max_vec = max(vec_scores) if vec_scores else 0.0
        top_bm25_idx = bm25_scores.index(max_bm25) if max_bm25 > 0 else -1
        top_vec_idx = vec_scores.index(max_vec) if max_vec > 0 else -1
        best_cov = max(
            self._idf_coverage(q_token_set, top_bm25_idx) if top_bm25_idx >= 0 else 0.0,
            self._idf_coverage(q_token_set, top_vec_idx) if top_vec_idx >= 0 else 0.0,
        )

        # Mode-aware abstention gate using score + IDF-weighted query term coverage.
        if not q_tokens:
            abstained, reason = True, "Empty or stopword-only query."
        elif mode == "bm25" and (max_bm25 < self.bm25_min or best_cov < self.min_idf_cov):
            abstained = True
            reason = f"Low BM25 confidence (score={max_bm25:.2f}, idf_cov={best_cov:.2f})."
        elif mode == "vector" and (max_vec < self.vec_min or best_cov < self.min_idf_cov):
            abstained = True
            reason = f"Low vector confidence (cosine={max_vec:.2f}, idf_cov={best_cov:.2f})."
        elif mode == "hybrid" and (
            best_cov < self.min_idf_cov or (max_bm25 < self.bm25_min and max_vec < self.vec_min)
        ):
            abstained = True
            reason = (
                f"Low confidence (BM25 {max_bm25:.2f}, vec {max_vec:.2f}, "
                f"idf_cov {best_cov:.2f} < {self.min_idf_cov:.2f})."
            )
        else:
            abstained, reason = False, ""

        if abstained:
            return SearchResponse(
                query=query,
                mode=mode,
                abstained=True,
                reason=reason,
                latency_ms=round((time.perf_counter() - t0) * 1000.0, 3),
                hits=[],
            )

        if mode == "bm25":
            ranked = sorted(range(self.n_docs), key=lambda i: bm25_scores[i], reverse=True)
            final_scores = bm25_scores
        elif mode == "vector":
            ranked = sorted(range(self.n_docs), key=lambda i: vec_scores[i], reverse=True)
            final_scores = vec_scores
        else:
            bm25_order = sorted(range(self.n_docs), key=lambda i: bm25_scores[i], reverse=True)
            vec_order = sorted(range(self.n_docs), key=lambda i: vec_scores[i], reverse=True)
            bm25_rank = {idx: r for r, idx in enumerate(bm25_order[:30], start=1) if bm25_scores[idx] > 0}
            vec_rank = {idx: r for r, idx in enumerate(vec_order[:30], start=1) if vec_scores[idx] > 0}
            candidates = set(bm25_rank) | set(vec_rank)
            final_scores = [0.0] * self.n_docs
            for idx in candidates:
                rrf = 0.0
                if idx in bm25_rank:
                    rrf += 1.0 / (RRF_K + bm25_rank[idx])
                if idx in vec_rank:
                    rrf += 0.8 / (RRF_K + vec_rank[idx])
                final_scores[idx] = rrf
            ranked = sorted(candidates, key=lambda i: (final_scores[i], bm25_scores[i], vec_scores[i]), reverse=True)

        hits: list[SearchHit] = []
        for rank, idx in enumerate(ranked[:top_k], start=1):
            ch = self.chunks[idx]
            excerpt = _make_excerpt(ch.text, q_token_set)
            grounded = bool(excerpt) and (excerpt in ch.text)
            hits.append(
                SearchHit(
                    chunk=ch,
                    rank=rank,
                    score=round(final_scores[idx], 6),
                    bm25_score=round(bm25_scores[idx], 4),
                    vector_score=round(vec_scores[idx], 4),
                    excerpt=excerpt,
                    grounded=grounded,
                )
            )
        return SearchResponse(
            query=query,
            mode=mode,
            abstained=False,
            reason="",
            latency_ms=round((time.perf_counter() - t0) * 1000.0, 3),
            hits=hits,
        )

    def stats(self) -> dict[str, object]:
        files = sorted({c.path for c in self.chunks})
        return {
            "documents": len(files),
            "chunks": self.n_docs,
            "vector_dim": VECTOR_DIM,
            "bm25_vocab": len(self._bm25_idf),
            "vector_features": len(self._vec_idf),
            "files": files,
        }


def build_default_index(root: Path = REPO_ROOT) -> HybridRagIndex:
    return HybridRagIndex(load_corpus_chunks(root))


def main() -> int:
    ap = argparse.ArgumentParser(description="Offline Hybrid RAG docs search for PlateWise.")
    ap.add_argument("query", nargs="*", help="Natural language question over PlateWise docs.")
    ap.add_argument("--mode", choices=("bm25", "vector", "hybrid"), default="hybrid")
    ap.add_argument("--top-k", type=int, default=5)
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--stats", action="store_true")
    args = ap.parse_args()

    index = build_default_index()
    if args.stats:
        print(json.dumps(index.stats(), indent=2))
        return 0

    query = " ".join(args.query).strip()
    if not query:
        ap.error("Provide a query or use --stats.")

    res = index.search(query, mode=args.mode, top_k=args.top_k)
    if args.json:
        print(
            json.dumps(
                {
                    "query": res.query,
                    "mode": res.mode,
                    "abstained": res.abstained,
                    "reason": res.reason,
                    "latency_ms": res.latency_ms,
                    "hits": [
                        {
                            "rank": h.rank,
                            "citation": h.chunk.citation,
                            "heading": h.chunk.heading,
                            "score": h.score,
                            "bm25_score": h.bm25_score,
                            "vector_score": h.vector_score,
                            "grounded": h.grounded,
                            "excerpt": h.excerpt,
                        }
                        for h in res.hits
                    ],
                },
                indent=2,
            )
        )
        return 0

    print(f"[{res.mode}] {res.latency_ms:.3f} ms | abstained={res.abstained}")
    if res.abstained:
        print(f"No grounded answer found in PlateWise documentation. ({res.reason})")
        return 0
    for h in res.hits:
        print(f"#{h.rank} {h.chunk.citation} (rrf={h.score}, bm25={h.bm25_score}, vec={h.vector_score}, grounded={h.grounded})")
        print(f"   {h.excerpt}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
