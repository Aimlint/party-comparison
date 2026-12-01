"""Political parties: same records as people with entity_type="party",
listed separately, scraped in one batch job, compared up to 20 at once."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import app.routers.analysis as analysis_module
import app.routers.data_sources as data_sources_module
import app.routers.scrape as scrape_module
from app.main import app
from app.routers.people_params import MAX_COMPARE_PEOPLE, parse_person_ids
from app.storage import json_store

client = TestClient(app)


@pytest.fixture(autouse=True)
def tmp_configs(tmp_path, monkeypatch):
    """Point the config store at an empty temp folder -- never data/configs."""
    people_dir = tmp_path / "people"
    people_dir.mkdir()
    monkeypatch.setattr(json_store, "_people_dir", lambda: people_dir)
    return people_dir


def ok(resp) -> dict:
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["success"] is True, body
    return body["data"]


def add(name, entity_type=None, ig="https://www.instagram.com/x/"):
    payload = {"name": name, "instagram_url": ig}
    if entity_type:
        payload["entity_type"] = entity_type
    return ok(client.post("/api/profiles", json=payload))


def test_party_is_saved_with_its_type_and_people_default_to_person():
    party = add("Bharatiya Janata Party", "party")
    person = add("Some Person")
    assert party["entity_type"] == "party"
    assert person["entity_type"] == "person"
    assert party["id"] == "bharatiya_janata_party"


def test_list_filters_by_entity_type():
    add("Party A", "party")
    add("Party B", "party")
    add("Person A")
    assert {p["id"] for p in ok(client.get("/api/profiles?entity_type=party"))} == {"party_a", "party_b"}
    assert [p["id"] for p in ok(client.get("/api/profiles?entity_type=person"))] == ["person_a"]
    assert len(ok(client.get("/api/profiles"))) == 3


def test_legacy_config_without_entity_type_is_a_person(tmp_configs):
    (tmp_configs / "old.json").write_text('{"id": "old", "name": "Old", "created_at": "x", "updated_at": "x"}',
                                          encoding="utf-8")
    assert ok(client.get("/api/profiles?entity_type=person"))[0]["entity_type"] == "person"
    assert ok(client.get("/api/profiles?entity_type=party")) == []


def test_invalid_entity_type_rejected():
    assert client.post("/api/profiles", json={"name": "X", "entity_type": "club"}).status_code == 422
    assert client.get("/api/profiles?entity_type=club").status_code == 422


def test_person_and_party_ids_never_collide():
    a = add("Shiv Sena", "party")
    b = add("Shiv Sena")
    assert a["id"] != b["id"]


def test_data_sources_rows_carry_entity_type(monkeypatch):
    import pandas as pd
    for name in ("get_content_df", "get_comments_df", "get_profiles_df"):
        monkeypatch.setattr(data_sources_module, name, lambda: pd.DataFrame())
    add("Party A", "party")
    add("Person A")
    rows = ok(client.get("/api/data-sources"))["sources"]
    types = {r["person_id"]: r["entity_type"] for r in rows}
    assert types == {"party_a": "party", "person_a": "person"}


@pytest.mark.parametrize("n", [5, 10, 15, 20])
def test_comparisons_of_5_10_15_20_are_allowed(n):
    assert MAX_COMPARE_PEOPLE >= 20
    assert len(parse_person_ids([f"p{i}" for i in range(n)])) == n


# --------------------------------------------------------------------------
# Batch scrape
# --------------------------------------------------------------------------

@pytest.fixture
def sync_jobs(monkeypatch):
    """Run the job body inline and record what got scraped, with no browser."""
    scraped: list[str] = []
    analysed: list[bool] = []

    def fake_scrape_one(job, person, opts, label_prefix=""):
        scraped.append(person["id"])
        return {"instagram": {"ok": person["id"] != "party_bad", "error": None, "tail": ""}}

    def fake_analysis(job, skip_nlp=False, force=False):
        analysed.append(True)
        return {"ingestion": {"content_rows": 0, "comments_rows": 0}}

    def run_inline(job, target):
        job.result = target(job)
        job.status = "completed"

    monkeypatch.setattr(scrape_module, "_scrape_one", fake_scrape_one)
    monkeypatch.setattr(scrape_module, "run_job", run_inline)
    monkeypatch.setattr(analysis_module, "run_full_analysis", fake_analysis)
    return scraped, analysed


def test_batch_by_entity_type_scrapes_every_party_in_order_then_analyses_once(sync_jobs):
    scraped, analysed = sync_jobs
    for name in ("Party A", "Party B", "Party C"):
        add(name, "party")
    add("Person A")
    data = ok(client.post("/api/scrape/start-batch", json={"entity_type": "party", "days": 7}))
    assert data["count"] == 3
    assert scraped == ["party_a", "party_b", "party_c"]
    assert analysed == [True]
    job = ok(client.get(f"/api/scrape/status/{data['job_id']}"))
    assert job["result"]["succeeded"] == ["party_a", "party_b", "party_c"]


def test_batch_continues_past_a_failure_and_reports_it(sync_jobs):
    scraped, _ = sync_jobs
    add("Party A", "party")
    add("Party Bad", "party")
    add("Party C", "party")
    data = ok(client.post("/api/scrape/start-batch",
                          json={"person_ids": ["party_a", "party_bad", "party_c"]}))
    job = ok(client.get(f"/api/scrape/status/{data['job_id']}"))
    assert scraped == ["party_a", "party_bad", "party_c"]
    assert job["result"]["succeeded"] == ["party_a", "party_c"]


def test_batch_skips_entries_without_any_url(sync_jobs):
    scraped, _ = sync_jobs
    add("Party A", "party")
    add("Party NoUrl", "party", ig=None)
    ok(client.post("/api/scrape/start-batch", json={"entity_type": "party"}))
    assert scraped == ["party_a"]


def test_batch_with_nothing_to_scrape_is_400(sync_jobs):
    add("Party NoUrl", "party", ig=None)
    assert client.post("/api/scrape/start-batch", json={"entity_type": "party"}).status_code == 400


def test_batch_unknown_id_is_404(sync_jobs):
    assert client.post("/api/scrape/start-batch", json={"person_ids": ["nope"]}).status_code == 404


def test_batch_without_analysis(sync_jobs):
    _, analysed = sync_jobs
    add("Party A", "party")
    ok(client.post("/api/scrape/start-batch", json={"entity_type": "party", "run_analysis": False}))
    assert analysed == []
