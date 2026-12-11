#!/usr/bin/env python3
"""Build citations.json for TagFlow Research: citation edges inside the review corpus.

Resolves every included paper of extraction_all.json via the Semantic Scholar
Graph API (DOI, arXiv ID, then title match) and falls back to OpenAlex
(referenced_works). Only edges between two corpus papers are kept.

The Obsidian plugin stays offline; this script is the only part that uses the
network. It reads extraction_all.json and the ZotFlow notes and writes one
file, citations.json (default: next to extraction_all.json). Responses are
cached on disk, so re-runs are cheap.

Usage:
  python3 scripts/build_citations.py --vault "/path/to/Obsidian Vault"
  python3 scripts/build_citations.py --vault ... --sample 10 --out /tmp/c.json

Environment:
  S2_API_KEY        optional Semantic Scholar API key (higher rate limit)
  OPENALEX_MAILTO   optional contact address for the OpenAlex polite pool
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

REVIEW_DIR = "Promotion/Projects/World Model Compression/Research/Systematic Literature Review"
DEFAULT_EXTRACTION = f"{REVIEW_DIR}/extraction_all.json"
DEFAULT_NOTES = "Source/Mapping Review - LWM"

S2 = "https://api.semanticscholar.org/graph/v1"
OPENALEX = "https://api.openalex.org"
USER_AGENT = "tagflow-build-citations/1.0"
S2_FIELDS = "paperId,externalIds,title,references.paperId,references.externalIds,references.title"


# ---------------------------------------------------------------- helpers

def norm_title(t: str | None) -> str:
    if not t:
        return ""
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode()
    t = re.sub(r"[^a-z0-9]+", " ", t.lower())
    return re.sub(r"\s+", " ", t).strip()


def norm_doi(d: str | None) -> str:
    if not d:
        return ""
    d = d.strip().lower()
    d = re.sub(r"^https?://(dx\.)?doi\.org/", "", d)
    return d.removeprefix("doi:")


ARXIV_RE = re.compile(r"(\d{4}\.\d{4,5})(v\d+)?")


def arxiv_id(*texts: str | None) -> str:
    for t in texts:
        if not t:
            continue
        low = t.lower()
        if "arxiv" in low:
            m = ARXIV_RE.search(low)
            if m:
                return m.group(1)
    return ""


def read_frontmatter(path: Path) -> dict:
    """Small parser for the flat ZotFlow frontmatter (key: value, '  - item' lists)."""
    text = path.read_text(encoding="utf-8")
    if not text.startswith("---"):
        return {}
    block = text[3:].split("\n---", 1)[0]
    fm: dict = {}
    cur = None
    for line in block.splitlines():
        m = re.match(r"^([\w-]+):\s*(.*)$", line)
        if m:
            cur = m.group(1)
            v = m.group(2).strip().strip('"')
            fm[cur] = v if v else None
        elif cur and re.match(r"^\s+- ", line):
            if not isinstance(fm.get(cur), list):
                fm[cur] = []
            fm[cur].append(line.strip()[2:].strip().strip('"'))
    return fm


class Http:
    """GET with disk cache, rate limiting and retry on 429/5xx."""

    def __init__(self, cache_dir: Path, offline: bool = False):
        self.cache_dir = cache_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.offline = offline
        self.last: dict[str, float] = {}
        self.calls = 0

    def get(self, url: str, host_delay: float, headers: dict | None = None) -> dict | None:
        key = hashlib.sha1(url.encode()).hexdigest()
        path = self.cache_dir / f"{key}.json"
        if path.exists():
            cached = json.loads(path.read_text())
            return cached.get("body")
        if self.offline:
            return None
        host = urllib.parse.urlparse(url).netloc
        for attempt in range(6):
            wait = self.last.get(host, 0) + host_delay - time.time()
            if wait > 0:
                time.sleep(wait)
            self.last[host] = time.time()
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, **(headers or {})})
            self.calls += 1
            try:
                with urllib.request.urlopen(req, timeout=30) as r:
                    body = json.loads(r.read().decode())
                path.write_text(json.dumps({"url": url, "body": body}))
                return body
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    path.write_text(json.dumps({"url": url, "body": None}))
                    return None
                if e.code in (429, 500, 502, 503, 504):
                    time.sleep(min(60, (2 ** attempt) * 2 + random.random()))
                    continue
                print(f"  HTTP {e.code} for {url}", file=sys.stderr)
                return None
            except (urllib.error.URLError, TimeoutError) as e:
                print(f"  network error {e} for {url}", file=sys.stderr)
                time.sleep(2 ** attempt)
        return None


# ---------------------------------------------------------------- corpus

def load_corpus(extraction: Path, notes_dir: Path, include_excluded: bool) -> list[dict]:
    data = json.loads(extraction.read_text(encoding="utf-8"))
    notes = {}
    for f in notes_dir.glob("*.md"):
        fm = read_frontmatter(f)
        if fm.get("zotero-key"):
            notes[fm["zotero-key"]] = fm
    corpus = []
    for p in data.get("papers", []):
        if not p.get("included") and not include_excluded:
            continue
        key = p["key"]
        fm = notes.get(key, {})
        ex = p.get("extraction") or {}
        title = ex.get("title") or (p.get("manifest") or {}).get("title") or fm.get("title") or ""
        doi = norm_doi(fm.get("doi"))
        url = fm.get("url") or ""
        venue = ex.get("venue") or ""
        ax = arxiv_id(url, doi, venue)
        if not ax and doi.startswith("10.48550/arxiv."):
            ax = doi.split("arxiv.", 1)[1]
        corpus.append({"key": key, "title": title, "doi": doi, "arxiv": ax, "url": url})
    return corpus


class Index:
    """Lookup of corpus papers by DOI, arXiv ID, S2 paperId, OpenAlex ID and title."""

    def __init__(self, corpus: list[dict]):
        self.doi = {}
        self.arxiv = {}
        self.title = {}
        self.s2 = {}
        self.openalex = {}
        for p in corpus:
            if p["doi"]:
                self.doi[p["doi"]] = p["key"]
            if p["arxiv"]:
                self.arxiv[p["arxiv"]] = p["key"]
            t = norm_title(p["title"])
            if t:
                self.title[t] = p["key"]

    def match(self, ext: dict | None, title: str | None, s2id: str | None = None, oa: str | None = None) -> tuple[str | None, str]:
        ext = ext or {}
        if s2id and s2id in self.s2:
            return self.s2[s2id], "s2"
        if oa and oa in self.openalex:
            return self.openalex[oa], "openalex"
        d = norm_doi(ext.get("DOI"))
        if d and d in self.doi:
            return self.doi[d], "s2"
        a = (ext.get("ArXiv") or "").lower()
        a = ARXIV_RE.match(a).group(1) if ARXIV_RE.match(a) else a
        if a and a in self.arxiv:
            return self.arxiv[a], "s2"
        if d.startswith("10.48550/arxiv."):
            a2 = d.split("arxiv.", 1)[1]
            if a2 in self.arxiv:
                return self.arxiv[a2], "s2"
        t = norm_title(title)
        if t and len(t) > 15 and t in self.title:
            return self.title[t], "title"
        return None, ""


# ---------------------------------------------------------------- resolvers

def s2_lookup(http: Http, p: dict, delay: float, headers: dict) -> tuple[dict | None, str]:
    ids = []
    if p["doi"] and not p["doi"].startswith("10.48550/arxiv."):
        ids.append(("doi", f"DOI:{p['doi']}"))
    if p["arxiv"]:
        ids.append(("arxiv", f"ARXIV:{p['arxiv']}"))
    if p["doi"].startswith("10.48550/arxiv."):
        ids.append(("doi", f"DOI:{p['doi']}"))
    for how, pid in ids:
        body = http.get(f"{S2}/paper/{urllib.parse.quote(pid, safe=':')}?fields={S2_FIELDS}", delay, headers)
        if body and body.get("paperId"):
            return body, how
    if p["title"]:
        q = urllib.parse.quote(p["title"][:300])
        body = http.get(f"{S2}/paper/search/match?query={q}&fields={S2_FIELDS}", delay, headers)
        hit = (body or {}).get("data") or []
        if hit and norm_title(hit[0].get("title")) == norm_title(p["title"]):
            return hit[0], "title"
    return None, ""


def openalex_lookup(http: Http, p: dict, mailto: str) -> tuple[dict | None, str]:
    suffix = f"&mailto={urllib.parse.quote(mailto)}" if mailto else ""
    sel = "select=id,doi,title,referenced_works"
    dois = [p["doi"]] if p["doi"] else []
    if p["arxiv"]:
        dois.append(f"10.48550/arxiv.{p['arxiv']}")
    for d in dois:
        body = http.get(f"{OPENALEX}/works/doi:{urllib.parse.quote(d, safe='/:')}?{sel}{suffix}", 0.15)
        if body and body.get("id"):
            return body, "doi"
    if p["title"]:
        q = urllib.parse.quote(p["title"][:250].replace(",", " "))
        body = http.get(f"{OPENALEX}/works?filter=title.search:{q}&per-page=5&{sel}{suffix}", 0.15)
        for w in (body or {}).get("results") or []:
            if norm_title(w.get("title")) == norm_title(p["title"]):
                return w, "title"
    return None, ""


# ---------------------------------------------------------------- main

def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--vault", type=Path, help="Obsidian vault root")
    ap.add_argument("--extraction", type=Path, help=f"extraction_all.json (default: <vault>/{DEFAULT_EXTRACTION})")
    ap.add_argument("--notes", type=Path, help=f"ZotFlow notes folder (default: <vault>/{DEFAULT_NOTES})")
    ap.add_argument("--out", type=Path, help="output file (default: citations.json next to the extraction)")
    ap.add_argument("--cache", type=Path, default=Path.home() / ".cache" / "tagflow-citations")
    ap.add_argument("--sample", type=int, default=0, help="only resolve N randomly chosen papers (seeded) and report")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--include-excluded", action="store_true")
    ap.add_argument("--no-openalex", action="store_true")
    ap.add_argument("--offline", action="store_true", help="use only the cache")
    args = ap.parse_args()

    if not args.extraction and not args.vault:
        ap.error("give --vault or --extraction")
    extraction = args.extraction or args.vault / DEFAULT_EXTRACTION
    notes = args.notes or (args.vault / DEFAULT_NOTES if args.vault else extraction.parent)
    out = args.out or extraction.parent / "citations.json"
    if out.resolve() == extraction.resolve() or out.suffix != ".json":
        ap.error("refusing to write there")

    corpus = load_corpus(extraction, notes, args.include_excluded)
    if args.sample:
        rnd = random.Random(args.seed)
        targets = rnd.sample(corpus, min(args.sample, len(corpus)))
    else:
        targets = corpus
    index = Index(corpus)
    http = Http(args.cache, args.offline)
    s2_key = os.environ.get("S2_API_KEY", "")
    s2_headers = {"x-api-key": s2_key} if s2_key else {}
    s2_delay = 1.05 if s2_key else 3.1
    mailto = os.environ.get("OPENALEX_MAILTO", "")

    # pass 1: resolve every corpus paper (needed to recognise references by id)
    s2_records: dict[str, dict] = {}
    oa_records: dict[str, dict] = {}
    how: dict[str, str] = {}
    need_all = not args.sample  # the sample only needs its own targets plus id matching by DOI/arXiv/title
    to_resolve = corpus if need_all else targets
    for i, p in enumerate(to_resolve, 1):
        rec, via = s2_lookup(http, p, s2_delay, s2_headers)
        if rec:
            s2_records[p["key"]] = rec
            index.s2[rec["paperId"]] = p["key"]
            how[p["key"]] = f"s2:{via}"
        if not args.no_openalex and (not rec or not rec.get("references")):
            w, via2 = openalex_lookup(http, p, mailto)
            if w:
                oa_records[p["key"]] = w
                index.openalex[w["id"]] = p["key"]
                how.setdefault(p["key"], f"openalex:{via2}")
        print(f"[{i}/{len(to_resolve)}] {p['key']} {how.get(p['key'], 'UNRESOLVED'):<14} {p['title'][:70]}", file=sys.stderr)

    # pass 2: references → edges inside the corpus
    edges = {}
    ref_counts = {}
    for p in targets:
        key = p["key"]
        rec = s2_records.get(key)
        refs = (rec or {}).get("references") or []
        ref_counts[key] = len(refs)
        for r in refs:
            to, via = index.match(r.get("externalIds"), r.get("title"), r.get("paperId"))
            if to and to != key:
                edges.setdefault((key, to), via)
        w = oa_records.get(key)
        if w and not refs:
            ref_counts[key] = len(w.get("referenced_works") or [])
            for oa_id in w.get("referenced_works") or []:
                to = index.openalex.get(oa_id)
                if to and to != key:
                    edges.setdefault((key, to), "openalex")

    resolved = [p["key"] for p in targets if p["key"] in how]
    with_refs = [k for k in resolved if ref_counts.get(k)]
    unresolved = [p["key"] for p in targets if p["key"] not in how]
    in_corpus = {}
    for (_, to) in edges:
        in_corpus[to] = in_corpus.get(to, 0) + 1

    result = {
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": "Semantic Scholar Graph API, OpenAlex",
        "papers": len(targets),
        "resolved": len(resolved),
        "with_references": len(with_refs),
        "hit_rate": round(len(resolved) / max(1, len(targets)), 3),
        "reference_rate": round(len(with_refs) / max(1, len(targets)), 3),
        "edges": [{"from": a, "to": b, "via": v} for (a, b), v in sorted(edges.items())],
        "unresolved": unresolved,
        "no_references": [k for k in resolved if not ref_counts.get(k)],
        "in_corpus_citations": dict(sorted(in_corpus.items(), key=lambda x: -x[1])),
        "resolved_via": how,
    }
    if args.sample:
        result["sample"] = True
    out.write_text(json.dumps(result, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(
        f"\n{len(targets)} papers · resolved {len(resolved)} ({result['hit_rate']:.0%}) · "
        f"with reference list {len(with_refs)} ({result['reference_rate']:.0%}) · "
        f"{len(edges)} edges inside the corpus · {http.calls} HTTP calls · written {out}",
        file=sys.stderr,
    )
    if result["reference_rate"] < 0.6:
        print("WARNING: fewer than 60 % of the papers have a reference list.", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
