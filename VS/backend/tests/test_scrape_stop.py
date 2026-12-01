"""Scrape jobs keep running regardless of the UI, end early only through the
explicit stop endpoint, and never run two at once."""

from __future__ import annotations

import logging
import subprocess
import sys
import time

import pytest
from fastapi.testclient import TestClient

import app.routers.scrape as scrape_module
from app.jobs import manager
from app.main import app
from app.scrapers import base
from app.storage import json_store

client = TestClient(app)
log = logging.getLogger("test")


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    people_dir = tmp_path / "people"
    people_dir.mkdir()
    monkeypatch.setattr(json_store, "_people_dir", lambda: people_dir)
    # Every test starts with no jobs in flight.
    monkeypatch.setattr(manager, "_jobs", {})
    monkeypatch.setattr(base, "get_settings", lambda: type("S", (), {"scraper_dir": tmp_path})())


def wait_until(pred, timeout=15.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if pred():
            return True
        time.sleep(0.05)
    return False


SLOW_SCRAPER = [sys.executable, "-c",
                "import time\nfor i in range(600):\n print(f'[{i}/600] working', flush=True)\n time.sleep(0.1)"]


def test_stop_kills_the_running_subprocess_and_marks_job_cancelled(tmp_path):
    procs: list[subprocess.Popen] = []
    real_register = manager.register_process

    def spy(job, proc):
        procs.append(proc)
        real_register(job, proc)

    base.register_process = spy
    try:
        job = manager.create_job("scrape", meta={"label": "Test"})
        manager.run_job(job, lambda j: {"instagram": base.run_subprocess(SLOW_SCRAPER, tmp_path, log,
                                                                         on_progress=lambda *_: None).error})
        assert wait_until(lambda: procs and job.status == "running")
        assert manager.cancel_job(job) is True
        assert wait_until(lambda: job.status == "cancelled")
        assert procs[0].poll() is not None, "scraper process should have been killed"
        assert "Stopped by user" in job.result["instagram"]
        assert manager.cancel_job(job) is False     # already finished
    finally:
        base.register_process = real_register


def test_stop_endpoint_and_active_listing(monkeypatch):
    json_store_person = {"id": "p", "name": "P", "instagram_url": "https://www.instagram.com/p/"}
    monkeypatch.setattr(json_store, "get_person", lambda pid: json_store_person if pid == "p" else None)

    def blocking_scrape(job, person, opts, label_prefix=""):
        wait_until(lambda: job.cancel_requested, timeout=10)
        return {"instagram": {"ok": False, "error": "Stopped by user"}}

    monkeypatch.setattr(scrape_module, "_scrape_one", blocking_scrape)

    job_id = client.post("/api/scrape/start", json={"person_id": "p", "platforms": ["instagram"]}).json()["data"]["job_id"]
    active = client.get("/api/scrape/active").json()["data"]["jobs"]
    assert [j["job_id"] for j in active] == [job_id]
    assert active[0]["meta"]["person_ids"] == ["p"]

    # A second scrape while one runs is refused, not started in parallel.
    second = client.post("/api/scrape/start", json={"person_id": "p", "platforms": ["instagram"]})
    assert second.status_code == 409

    assert client.post(f"/api/scrape/stop/{job_id}").json()["data"]["stopping"] is True
    assert wait_until(lambda: manager.get_job(job_id).status == "cancelled")
    assert client.get("/api/scrape/active").json()["data"]["jobs"] == []


def test_stop_unknown_job_is_404():
    assert client.post("/api/scrape/stop/nope").status_code == 404


def test_analysis_jobs_cannot_be_stopped_through_scrape_stop():
    job = manager.create_job("analysis")
    assert client.post(f"/api/scrape/stop/{job.id}").status_code == 400
