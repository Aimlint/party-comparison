"""Automatic data retention: delete scraped data older than N days
(runtime setting `retention_days`, default 90; 0 turns it off).

"Older than N days" is judged by when a POST was published, not by when it
was scraped -- a post from 4 months ago scraped yesterday is still old data.
For every post past the cutoff this removes:
  * the post itself, and every comment on it (raw posts/comments.jsonl)
  * commenters no longer referenced by any remaining comment (users.jsonl)
and separately any scrape-run record that finished before the cutoff
(scrape_runs.jsonl). The matching rows of the processed/analysed Parquet
tables and their entries in the analysis cache are dropped too, so charts
stop showing them without a re-analysis.

The raw .jsonl files are the scrapers' own store: they reload them at the
start of every run and rewrite them (plus the .csv mirrors) on save, so
pruning the .jsonl here is authoritative and the .csv mirrors are rewritten
the same way schema_store.Phase1Store does. A profile that is being scraped
right now is skipped (its files are in use) and caught on the next pass.

Runs once at backend start-up and then every RETENTION_INTERVAL_HOURS.
"""

from __future__ import annotations

import csv
import json
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pandas as pd

from app.config import get_settings
from app.logging_setup import get_logger
from app.storage import json_store
from app.storage.paths import comments_parquet_path, content_parquet_path, profiles_parquet_path

DEFAULT_RETENTION_DAYS = 90
RETENTION_INTERVAL_HOURS = 6

_lock = threading.Lock()
_last_result: dict[str, Any] | None = None


def retention_days() -> int:
    try:
        return max(0, int(json_store.load_runtime_settings().get("retention_days", DEFAULT_RETENTION_DAYS)))
    except (TypeError, ValueError):
        return DEFAULT_RETENTION_DAYS


def last_result() -> dict[str, Any] | None:
    return _last_result


# -- helpers -----------------------------------------------------------------

def _to_utc(ts: Any) -> datetime | None:
    if not ts or not isinstance(ts, str):
        return None
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _read_jsonl(path: Path) -> list[dict]:
    rows = []
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    return rows


def _write_jsonl(path: Path, rows: list[dict]) -> None:
    tmp = path.with_suffix(".jsonl.tmp")
    with tmp.open("w", encoding="utf-8") as fh:
        for doc in rows:
            fh.write(json.dumps(doc, ensure_ascii=False, default=str) + "\n")
    tmp.replace(path)
    _write_csv(path.with_suffix(".csv"), rows)


def _write_csv(path: Path, rows: list[dict]) -> None:
    """Same format schema_store.Phase1Store._write_csv produces."""
    if not path.exists():
        return
    if not rows:
        path.write_text("", encoding="utf-8")
        return
    fields: list[str] = []
    for row in rows:
        for k in row:
            if k not in fields:
                fields.append(k)
    with path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        for row in rows:
            w.writerow({k: (json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v)
                        for k, v in row.items()})


def _post_date(post: dict) -> datetime | None:
    return (_to_utc(post.get("post_timestamp")) or _to_utc(post.get("post_timestamp_raw"))
            or _to_utc(post.get("first_seen_at")))


# -- raw files ----------------------------------------------------------------

def _prune_store_dir(d: Path, cutoff: datetime) -> dict[str, Any]:
    """Prune one scraper output folder (posts/comments/users/scrape_runs.jsonl)."""
    out = {"posts": 0, "comments": 0, "users": 0, "runs": 0, "post_ids": set(), "comment_ids": set()}

    posts_path = d / "posts.jsonl"
    old_posts: set[str] = set()
    if posts_path.exists():
        posts = _read_jsonl(posts_path)
        keep = []
        for p in posts:
            dt = _post_date(p)
            if dt is not None and dt < cutoff and p.get("post_id"):
                old_posts.add(str(p["post_id"]))
            else:
                keep.append(p)       # undated posts are never guessed at -- kept
        if len(keep) != len(posts):
            _write_jsonl(posts_path, keep)
            out["posts"] = len(posts) - len(keep)
            out["post_ids"] = old_posts

    comments_path = d / "comments.jsonl"
    if comments_path.exists() and old_posts:
        comments = _read_jsonl(comments_path)
        keep = [c for c in comments if str(c.get("post_id")) not in old_posts]
        if len(keep) != len(comments):
            out["comment_ids"] = {str(c.get("comment_id")) for c in comments
                                  if str(c.get("post_id")) in old_posts}
            _write_jsonl(comments_path, keep)
            out["comments"] = len(comments) - len(keep)
        users_path = d / "users.jsonl"
        if users_path.exists():
            still_used = {str(c.get("user_id")) for c in keep if c.get("user_id")}
            users = _read_jsonl(users_path)
            ukeep = [u for u in users if str(u.get("user_id")) in still_used]
            if len(ukeep) != len(users):
                _write_jsonl(users_path, ukeep)
                out["users"] = len(users) - len(ukeep)

    runs_path = d / "scrape_runs.jsonl"
    if runs_path.exists():
        runs = _read_jsonl(runs_path)
        keep = []
        for r in runs:
            finished = _to_utc(r.get("finished_at")) or _to_utc(r.get("started_at"))
            if finished is not None and finished < cutoff:
                continue
            keep.append(r)
        if len(keep) != len(runs):
            _write_jsonl(runs_path, keep)
            out["runs"] = len(runs) - len(keep)
    return out


# -- processed tables -----------------------------------------------------------

def _prune_parquet(cutoff: datetime, skip_people: set[str],
                   removed_comment_ids: set[str]) -> dict[str, int]:
    out = {"content_rows": 0, "comment_rows": 0, "profile_rows": 0}
    old_content: set[tuple[str, str]] = set()

    path = content_parquet_path()
    if path.exists():
        df = pd.read_parquet(path)
        if {"published_at", "person_id", "content_id"} <= set(df.columns):
            published = pd.to_datetime(df["published_at"], errors="coerce", utc=True)
            mask = (published < pd.Timestamp(cutoff)) & ~df["person_id"].isin(skip_people)
            old_content = set(zip(df.loc[mask, "person_id"], df.loc[mask, "content_id"].astype(str)))
            if mask.any():
                df[~mask].to_parquet(path, index=False)
                out["content_rows"] = int(mask.sum())

    path = comments_parquet_path()
    if path.exists() and (old_content or removed_comment_ids):
        df = pd.read_parquet(path)
        if {"person_id", "content_id"} <= set(df.columns):
            pairs = pd.Series(list(zip(df["person_id"], df["content_id"].astype(str))), index=df.index)
            mask = pairs.isin(old_content)
            if "comment_id" in df.columns and removed_comment_ids:
                mask |= df["comment_id"].astype(str).isin(removed_comment_ids) & ~df["person_id"].isin(skip_people)
            if mask.any():
                removed_comment_ids |= set(df.loc[mask, "comment_id"].astype(str)) if "comment_id" in df.columns else set()
                df[~mask].to_parquet(path, index=False)
                out["comment_rows"] = int(mask.sum())

    path = profiles_parquet_path()
    if path.exists():
        df = pd.read_parquet(path)
        if "finished_at" in df.columns:
            finished = pd.to_datetime(df["finished_at"], errors="coerce", utc=True)
            mask = (finished < pd.Timestamp(cutoff)) & ~df["person_id"].isin(skip_people)
            if mask.any():
                df[~mask].to_parquet(path, index=False)
                out["profile_rows"] = int(mask.sum())
    return out


def _prune_nlp_cache(comment_ids: set[str]) -> int:
    if not comment_ids:
        return 0
    from app.nlp.cache import load_cache, save_cache
    cache = load_cache()
    keys = [k for k in cache if k.removeprefix("comment:") in comment_ids]
    for k in keys:
        del cache[k]
    if keys:
        save_cache(cache)
    return len(keys)


# -- entry points --------------------------------------------------------------

def run_retention(days: int | None = None, now: datetime | None = None) -> dict[str, Any]:
    """Delete everything older than `days` (default: the saved setting)."""
    global _last_result
    from app.jobs.manager import active_jobs

    days = retention_days() if days is None else days
    now = now or datetime.now(timezone.utc)
    result: dict[str, Any] = {"ran_at": now.isoformat(timespec="seconds"), "retention_days": days,
                              "enabled": days > 0, "posts": 0, "comments": 0, "users": 0, "runs": 0,
                              "content_rows": 0, "comment_rows": 0, "profile_rows": 0,
                              "cache_entries": 0, "per_person": {}, "skipped": []}
    if days <= 0:
        _last_result = result
        return result

    with _lock:
        cutoff = now - timedelta(days=days)
        result["cutoff"] = cutoff.isoformat(timespec="seconds")
        busy: set[str] = set()
        for job in active_jobs(("scrape", "scrape_batch")):
            busy.update(job.meta.get("person_ids") or [])
        result["skipped"] = sorted(busy)

        raw_root = get_settings().raw_dir
        removed_comment_ids: set[str] = set()
        if raw_root.is_dir():
            for person_dir in sorted(p for p in raw_root.iterdir() if p.is_dir()):
                if person_dir.name in busy:
                    continue
                person_totals = {"posts": 0, "comments": 0, "runs": 0}
                # Every store folder, including imported_*/ snapshots.
                store_dirs = sorted({f.parent for f in person_dir.rglob("*.jsonl")})
                for d in store_dirs:
                    r = _prune_store_dir(d, cutoff)
                    removed_comment_ids |= r["comment_ids"]
                    for k in ("posts", "comments", "users", "runs"):
                        result[k] += r[k]
                    for k in person_totals:
                        person_totals[k] += r[k]
                if any(person_totals.values()):
                    result["per_person"][person_dir.name] = person_totals

        result.update(_prune_parquet(cutoff, busy, removed_comment_ids))
        result["cache_entries"] = _prune_nlp_cache(removed_comment_ids)

    log = get_logger("backend", get_settings().logs_dir)
    if result["posts"] or result["runs"] or result["content_rows"]:
        log.info("retention (%s days): removed %s posts, %s comments, %s runs, %s analysed rows",
                 days, result["posts"], result["comments"], result["runs"],
                 result["content_rows"] + result["comment_rows"])
    _last_result = result
    return result


_started = False


def start_scheduler() -> None:
    """Run once now, then every RETENTION_INTERVAL_HOURS, on a daemon thread."""
    global _started
    if _started:
        return
    _started = True
    stop = threading.Event()

    def _loop() -> None:
        log = get_logger("backend", get_settings().logs_dir)
        while True:
            try:
                run_retention()
            except Exception as e:  # noqa: BLE001 -- never take the backend down
                log.error("retention cleanup failed: %s", e)
            if stop.wait(RETENTION_INTERVAL_HOURS * 3600):
                return

    threading.Thread(target=_loop, name="retention", daemon=True).start()
