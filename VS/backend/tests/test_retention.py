"""Automatic deletion of scraped data older than the retention limit."""

from __future__ import annotations

import csv
import json
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.jobs import manager
from app.main import app
from app.storage import json_store, retention

client = TestClient(app)
NOW = datetime(2026, 11, 26, tzinfo=timezone.utc)
OLD = "2026-07-01T10:00:00.000Z"      # > 90 days before NOW
NEW = "2026-11-20T10:00:00.000Z"


class FakeSettings:
    def __init__(self, root: Path):
        self.raw_dir = root / "raw"
        self.processed_dir = root / "processed"
        self.logs_dir = root / "logs"
        self.nlp_cache_path = root / "nlp_cache.json"


@pytest.fixture
def env(tmp_path, monkeypatch):
    s = FakeSettings(tmp_path)
    for d in (s.raw_dir, s.processed_dir, s.logs_dir):
        d.mkdir()
    monkeypatch.setattr(retention, "get_settings", lambda: s)
    monkeypatch.setattr(retention, "content_parquet_path", lambda: s.processed_dir / "content.parquet")
    monkeypatch.setattr(retention, "comments_parquet_path", lambda: s.processed_dir / "comments.parquet")
    monkeypatch.setattr(retention, "profiles_parquet_path", lambda: s.processed_dir / "profiles.parquet")
    import app.nlp.cache as nlp_cache
    monkeypatch.setattr(nlp_cache, "_path", lambda: s.nlp_cache_path)
    monkeypatch.setattr(manager, "_jobs", {})
    return s


def jl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
    path.with_suffix(".csv").write_text("placeholder\n", encoding="utf-8")


def read(path: Path) -> list[dict]:
    return [json.loads(l) for l in path.read_text(encoding="utf-8").splitlines() if l.strip()]


def seed(s: FakeSettings, pid: str = "party_a") -> Path:
    d = s.raw_dir / pid / "instagram"
    jl(d / "posts.jsonl", [
        {"post_id": "old", "post_timestamp": OLD},
        {"post_id": "new", "post_timestamp": NEW},
        {"post_id": "undated"},
    ])
    jl(d / "comments.jsonl", [
        {"comment_id": "c_old", "post_id": "old", "user_id": "u_only_old"},
        {"comment_id": "c_new", "post_id": "new", "user_id": "u_both"},
        {"comment_id": "c_old2", "post_id": "old", "user_id": "u_both"},
    ])
    jl(d / "users.jsonl", [{"user_id": "u_only_old"}, {"user_id": "u_both"}])
    jl(d / "scrape_runs.jsonl", [
        {"run_id": "r_old", "finished_at": "2026-07-02T00:00:00+00:00"},
        {"run_id": "r_new", "finished_at": "2026-11-21T00:00:00+00:00"},
    ])
    return d


def seed_processed(s: FakeSettings, pid: str = "party_a") -> None:
    pd.DataFrame([
        {"person_id": pid, "platform": "instagram", "content_id": "old", "published_at": OLD},
        {"person_id": pid, "platform": "instagram", "content_id": "new", "published_at": NEW},
    ]).to_parquet(s.processed_dir / "content.parquet", index=False)
    pd.DataFrame([
        {"person_id": pid, "content_id": "old", "comment_id": "c_old"},
        {"person_id": pid, "content_id": "new", "comment_id": "c_new"},
    ]).to_parquet(s.processed_dir / "comments.parquet", index=False)
    pd.DataFrame([
        {"person_id": pid, "finished_at": "2026-07-02T00:00:00+00:00"},
        {"person_id": pid, "finished_at": "2026-11-21T00:00:00+00:00"},
    ]).to_parquet(s.processed_dir / "profiles.parquet", index=False)
    s.nlp_cache_path.write_text(json.dumps({"comment:c_old": {}, "comment:c_new": {}}), encoding="utf-8")


def test_removes_old_posts_their_comments_orphan_users_and_old_runs(env):
    d = seed(env)
    r = retention.run_retention(days=90, now=NOW)

    assert [p["post_id"] for p in read(d / "posts.jsonl")] == ["new", "undated"]   # undated kept
    assert [c["comment_id"] for c in read(d / "comments.jsonl")] == ["c_new"]
    assert [u["user_id"] for u in read(d / "users.jsonl")] == ["u_both"]
    assert [x["run_id"] for x in read(d / "scrape_runs.jsonl")] == ["r_new"]
    assert (r["posts"], r["comments"], r["users"], r["runs"]) == (1, 2, 1, 1)
    assert r["per_person"]["party_a"]["posts"] == 1

    # CSV mirrors are rewritten in the scraper's format.
    rows = list(csv.DictReader((d / "posts.csv").open(encoding="utf-8")))
    assert [row["post_id"] for row in rows] == ["new", "undated"]


def test_prunes_processed_tables_and_analysis_cache(env):
    seed(env)
    seed_processed(env)
    r = retention.run_retention(days=90, now=NOW)
    assert pd.read_parquet(env.processed_dir / "content.parquet")["content_id"].tolist() == ["new"]
    assert pd.read_parquet(env.processed_dir / "comments.parquet")["comment_id"].tolist() == ["c_new"]
    assert len(pd.read_parquet(env.processed_dir / "profiles.parquet")) == 1
    assert list(json.loads(env.nlp_cache_path.read_text(encoding="utf-8"))) == ["comment:c_new"]
    assert (r["content_rows"], r["comment_rows"], r["profile_rows"], r["cache_entries"]) == (1, 1, 1, 1)


def test_nothing_old_means_files_untouched(env):
    d = env.raw_dir / "p" / "instagram"
    jl(d / "posts.jsonl", [{"post_id": "new", "post_timestamp": NEW}])
    before = (d / "posts.csv").read_text(encoding="utf-8")
    r = retention.run_retention(days=90, now=NOW)
    assert r["posts"] == 0 and (d / "posts.csv").read_text(encoding="utf-8") == before


def test_zero_days_disables_cleanup(env):
    d = seed(env)
    r = retention.run_retention(days=0, now=NOW)
    assert r["enabled"] is False
    assert len(read(d / "posts.jsonl")) == 3


def test_profile_being_scraped_is_skipped(env):
    d = seed(env)
    seed_processed(env)
    job = manager.create_job("scrape", meta={"person_ids": ["party_a"]})
    job.status = "running"
    r = retention.run_retention(days=90, now=NOW)
    assert r["skipped"] == ["party_a"]
    assert len(read(d / "posts.jsonl")) == 3
    assert len(pd.read_parquet(env.processed_dir / "content.parquet")) == 2


def test_imported_snapshots_are_pruned_too(env):
    d = env.raw_dir / "p" / "instagram" / "imported_20260101T000000Z"
    jl(d / "posts.jsonl", [{"post_id": "old", "post_timestamp": OLD}])
    retention.run_retention(days=90, now=NOW)
    assert read(d / "posts.jsonl") == []


def test_settings_endpoints(env, tmp_path, monkeypatch):
    settings_file = tmp_path / "settings.json"
    monkeypatch.setattr(json_store, "_settings_path", lambda: settings_file)
    data = client.get("/api/settings/retention").json()["data"]
    assert data["retention_days"] == 90
    assert client.put("/api/settings", json={"retention_days": -1}).status_code == 422
    assert client.put("/api/settings", json={"retention_days": 30}).json()["data"]["retention_days"] == 30
    assert retention.retention_days() == 30
    run = client.post("/api/settings/retention/run").json()["data"]
    assert run["retention_days"] == 30 and run["enabled"] is True
