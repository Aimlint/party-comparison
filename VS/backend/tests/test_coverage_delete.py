"""Scrape coverage (what is stored for each profile) and deleting stored
data while keeping the profile."""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.jobs import manager
from app.main import app
from app.storage import cleanup, coverage, json_store

client = TestClient(app)


class FakeSettings:
    def __init__(self, root: Path):
        self.raw_dir = root / "raw"
        self.analysis_dir = root / "analysis"
        self.processed_dir = root / "processed"


@pytest.fixture(autouse=True)
def env(tmp_path, monkeypatch):
    people_dir = tmp_path / "people"
    people_dir.mkdir()
    monkeypatch.setattr(json_store, "_people_dir", lambda: people_dir)
    s = FakeSettings(tmp_path)
    for d in (s.raw_dir, s.analysis_dir, s.processed_dir):
        d.mkdir()
    paths = {
        "content_parquet_path": lambda: s.processed_dir / "content.parquet",
        "comments_parquet_path": lambda: s.processed_dir / "comments.parquet",
        "profiles_parquet_path": lambda: s.processed_dir / "profiles.parquet",
    }
    for mod in (coverage, cleanup):
        monkeypatch.setattr(mod, "get_settings", lambda: s)
        for name, fn in paths.items():
            if hasattr(mod, name):
                monkeypatch.setattr(mod, name, fn)
    monkeypatch.setattr(manager, "_jobs", {})
    return s


def ok(resp) -> dict:
    assert resp.status_code == 200, resp.text
    return resp.json()["data"]


def write_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")


def scrape_party(s: FakeSettings, pid: str, platform: str = "instagram") -> None:
    d = s.raw_dir / pid / platform
    write_jsonl(d / "posts.jsonl", [
        {"post_id": "p1", "post_timestamp": "2026-11-20T10:00:00.000Z"},
        {"post_id": "p2", "post_timestamp": "2026-11-24T10:00:00.000Z"},
        {"post_id": "p2", "post_timestamp": "2026-11-24T10:00:00.000Z"},   # duplicate line
    ])
    write_jsonl(d / "comments.jsonl", [{"comment_id": "c1"}, {"comment_id": "c2"}, {"comment_id": "c3"}])
    write_jsonl(d / "scrape_runs.jsonl", [{
        "run_id": "run_1", "started_at": "2026-11-25T09:00:00+00:00", "finished_at": "2026-11-25T09:20:00+00:00",
        "date_window": {"since": "2026-11-18T09:00:00+00:00", "until": "2026-11-25T09:00:00+00:00"},
        "posts_scanned": 2, "comments_new": 3, "followers_raw": "1.5M", "errors": [],
    }])


def write_processed(s: FakeSettings, rows: list[tuple[str, str]]) -> None:
    df = pd.DataFrame([{"person_id": p, "platform": pl, "x": 1} for p, pl in rows])
    for name in ("content", "comments", "profiles"):
        df.to_parquet(s.processed_dir / f"{name}.parquet", index=False)


def add(name, entity_type="party"):
    return ok(client.post("/api/profiles", json={"name": name, "entity_type": entity_type,
                                                 "instagram_url": "https://www.instagram.com/x/"}))


def test_coverage_reports_scraped_metadata_before_analysis(env):
    add("Party A")
    add("Party B")
    scrape_party(env, "party_a")
    cov = {c["person_id"]: c for c in ok(client.get("/api/data-sources/coverage?entity_type=party"))["coverage"]}

    a = cov["party_a"]
    ig = a["platforms"]["instagram"]
    assert a["has_data"] is True and a["needs_analysis"] is True      # scraped, not analysed yet
    assert ig["posts"] == 2 and ig["comments"] == 3 and ig["runs_count"] == 1
    assert ig["earliest_post"].startswith("2026-11-20") and ig["latest_post"].startswith("2026-11-24")
    assert ig["requested_since"].startswith("2026-11-18") and ig["requested_until"].startswith("2026-11-25")
    assert ig["last_run"]["followers_raw"] == "1.5M"
    assert cov["party_b"]["has_data"] is False


def test_coverage_marks_analysed_data_as_up_to_date(env):
    add("Party A")
    scrape_party(env, "party_a")
    write_processed(env, [("party_a", "instagram")])     # written after the raw files
    a = ok(client.get("/api/data-sources/coverage"))["coverage"][0]
    assert a["platforms"]["instagram"]["analysed_posts"] == 1
    assert a["needs_analysis"] is False


def test_delete_one_platform_keeps_profile_and_other_platform(env):
    add("Party A")
    add("Party B")
    scrape_party(env, "party_a", "instagram")
    scrape_party(env, "party_a", "facebook")
    write_processed(env, [("party_a", "instagram"), ("party_a", "facebook"), ("party_b", "instagram")])

    data = ok(client.delete("/api/data-sources/party_a/data?platform=instagram"))
    assert data["removed"]["raw_files"] is True and data["removed"]["content_rows"] == 1
    assert not (env.raw_dir / "party_a" / "instagram").exists()
    assert (env.raw_dir / "party_a" / "facebook").exists()
    left = pd.read_parquet(env.processed_dir / "content.parquet")
    assert sorted(zip(left.person_id, left.platform)) == [("party_a", "facebook"), ("party_b", "instagram")]
    assert json_store.get_person("party_a") is not None          # profile kept


def test_delete_all_data_keeps_profile(env):
    add("Party A")
    scrape_party(env, "party_a")
    (env.analysis_dir / "party_a").mkdir()
    write_processed(env, [("party_a", "instagram")])
    ok(client.delete("/api/data-sources/party_a/data"))
    assert not (env.raw_dir / "party_a").exists()
    assert not (env.analysis_dir / "party_a").exists()
    assert pd.read_parquet(env.processed_dir / "content.parquet").empty
    assert json_store.get_person("party_a") is not None
    cov = ok(client.get("/api/data-sources/coverage"))["coverage"][0]
    assert cov["has_data"] is False


def test_delete_refused_while_that_profile_is_being_scraped(env):
    add("Party A")
    scrape_party(env, "party_a")
    job = manager.create_job("scrape", meta={"person_ids": ["party_a"]})
    job.status = "running"
    assert client.delete("/api/data-sources/party_a/data").status_code == 409
    assert client.delete("/api/profiles/party_a").status_code == 409
    assert (env.raw_dir / "party_a").exists()


def test_delete_validates_input(env):
    assert client.delete("/api/data-sources/nope/data").status_code == 404
    add("Party A")
    assert client.delete("/api/data-sources/party_a/data?platform=tiktok").status_code == 400


def test_remove_dir_refuses_paths_outside_root(env):
    outside = env.raw_dir.parent / "outside"
    outside.mkdir()
    assert cleanup.remove_dir(env.raw_dir, "..", "outside") is False
    assert cleanup.remove_dir(env.raw_dir) is False
    assert outside.exists()
