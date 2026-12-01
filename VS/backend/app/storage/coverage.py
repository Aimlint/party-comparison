"""What has actually been scraped for each person/party -- read straight from
the raw evidence files under data/raw/<person_id>/<platform>/, not from the
processed Parquet tables.

The processed tables only change when analysis runs, so the existing
/api/data-sources table showed a freshly scraped party as "Not Loaded" until
then. This module answers "is there data, from when, covering what period,
and has it been analysed yet?" for the comparison pickers and Data Sources.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

from app.config import get_settings
from app.storage.paths import comments_parquet_path, content_parquet_path

PLATFORMS = ("instagram", "facebook")


def _iter_jsonl(base: Path, filename: str):
    if not base.is_dir():
        return
    for path in sorted(base.rglob(filename)):
        try:
            with path.open("r", encoding="utf-8") as fh:
                for line in fh:
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        yield json.loads(line)
                    except json.JSONDecodeError:
                        continue
        except OSError:
            continue


def _to_utc(ts: Any) -> datetime | None:
    if not ts or not isinstance(ts, str):
        return None
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat(timespec="seconds") if dt else None


def _latest_mtime(base: Path) -> datetime | None:
    if not base.is_dir():
        return None
    times = [p.stat().st_mtime for p in base.rglob("*") if p.is_file()]
    return datetime.fromtimestamp(max(times), tz=timezone.utc) if times else None


def _dir_size(base: Path) -> int:
    if not base.is_dir():
        return 0
    return sum(p.stat().st_size for p in base.rglob("*") if p.is_file())


def platform_coverage(person_id: str, platform: str) -> dict[str, Any]:
    raw = get_settings().raw_dir / person_id / platform

    runs = []
    for r in _iter_jsonl(raw, "scrape_runs.jsonl"):
        window = r.get("date_window") or {}
        runs.append({
            "run_id": r.get("run_id"),
            "started_at": r.get("started_at"),
            "finished_at": r.get("finished_at"),
            "since": window.get("since"),
            "until": window.get("until"),
            "posts_scanned": r.get("posts_scanned"),
            "comments_new": r.get("comments_new"),
            "followers_raw": r.get("followers_raw"),
            "errors": r.get("errors") or [],
        })
    runs.sort(key=lambda r: _to_utc(r["finished_at"]) or datetime.min.replace(tzinfo=timezone.utc))

    post_ids: set[str] = set()
    published: list[datetime] = []
    for p in _iter_jsonl(raw, "posts.jsonl"):
        pid = p.get("post_id")
        if not pid or pid in post_ids:
            continue
        post_ids.add(pid)
        ts = _to_utc(p.get("post_timestamp") or p.get("post_timestamp_raw"))
        if ts:
            published.append(ts)

    comment_ids = {c.get("comment_id") for c in _iter_jsonl(raw, "comments.jsonl") if c.get("comment_id")}

    # Whole span covered by every requested scrape window, not just the last.
    since_all = [d for d in (_to_utc(r["since"]) for r in runs) if d]
    until_all = [d for d in (_to_utc(r["until"]) for r in runs) if d]
    last = runs[-1] if runs else None
    has_data = bool(post_ids or comment_ids)

    return {
        "platform": platform,
        "has_data": has_data,
        "runs_count": len(runs),
        "last_run": last,
        # A stopped scrape keeps its posts but writes no run record, so the
        # files' own modification time is the honest "last updated".
        "data_updated_at": _iso(_latest_mtime(raw)) if has_data else None,
        "requested_since": _iso(min(since_all)) if since_all else None,
        "requested_until": _iso(max(until_all)) if until_all else None,
        "earliest_post": _iso(min(published)) if published else None,
        "latest_post": _iso(max(published)) if published else None,
        "posts": len(post_ids),
        "comments": len(comment_ids),
        "size_bytes": _dir_size(raw),
    }


def _analysed_counts() -> dict[tuple[str, str], dict[str, int]]:
    """(person_id, platform) -> rows in the processed (analysed) tables."""
    out: dict[tuple[str, str], dict[str, int]] = {}
    for key, path in (("posts", content_parquet_path()), ("comments", comments_parquet_path())):
        if not path.exists():
            continue
        try:
            df = pd.read_parquet(path, columns=["person_id", "platform"])
        except Exception:  # noqa: BLE001 -- a missing column just means no counts
            continue
        for (pid, plat), n in df.groupby(["person_id", "platform"]).size().items():
            out.setdefault((pid, plat), {"posts": 0, "comments": 0})[key] = int(n)
    return out


def _analysed_at() -> datetime | None:
    path = content_parquet_path()
    return datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc) if path.exists() else None


def coverage_for(people: list[dict]) -> list[dict[str, Any]]:
    analysed = _analysed_counts()
    analysed_at = _analysed_at()
    out = []
    for person in people:
        pid = person["id"]
        platforms = {}
        for platform in PLATFORMS:
            cov = platform_coverage(pid, platform)
            cov["configured"] = bool(person.get(f"{platform}_url"))
            counts = analysed.get((pid, platform), {"posts": 0, "comments": 0})
            cov["analysed_posts"] = counts["posts"]
            cov["analysed_comments"] = counts["comments"]
            updated = _to_utc(cov["data_updated_at"])
            # New raw data since the last analysis run, or nothing analysed.
            cov["needs_analysis"] = cov["has_data"] and (
                counts["posts"] == 0 or analysed_at is None
                or (updated is not None and updated > analysed_at))
            platforms[platform] = cov
        dates = [d for d in (_to_utc(c["data_updated_at"]) for c in platforms.values()) if d]
        out.append({
            "person_id": pid,
            "name": person.get("name"),
            "entity_type": person.get("entity_type") or "person",
            "has_data": any(c["has_data"] for c in platforms.values()),
            "needs_analysis": any(c["needs_analysis"] for c in platforms.values()),
            "last_updated": _iso(max(dates)) if dates else None,
            "analysed_at": _iso(analysed_at),
            "platforms": platforms,
        })
    return out
