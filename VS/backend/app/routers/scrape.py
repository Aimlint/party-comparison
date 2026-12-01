"""POST /api/scrape/start, POST /api/scrape/stop/{job_id},
GET /api/scrape/status/{job_id}, GET /api/scrape/active, and the
'Load Existing Data' import endpoint (spec sections 5/6/48)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.config import get_settings
from app.ingestion.import_existing import import_existing_output
from app.jobs.manager import (
    Job, active_jobs, cancel_job, create_job, get_job, run_job,
    set_progress, set_status_message,
)
from app.models.common import ApiResponse
from app.scrapers.facebook_adapter import FacebookAdapter
from app.scrapers.instagram_adapter import InstagramAdapter
from app.storage import json_store
from app.storage.paths import person_raw_dir

router = APIRouter(prefix="/api/scrape", tags=["scrape"])

SCRAPE_KINDS = ("scrape", "scrape_batch")


def _ensure_no_scrape_running() -> None:
    """Every Instagram scrape shares one logged-in browser session; two at
    once fight over it (and invite a checkpoint). Refuse instead of
    silently starting a second one."""
    running = active_jobs(SCRAPE_KINDS)
    if running:
        who = running[0].meta.get("label") or "another profile"
        raise HTTPException(status_code=409,
                            detail=f"A scrape is already running ({who}). Stop it or wait for it to finish.")


class ScrapeStartRequest(BaseModel):
    person_id: str
    platforms: list[str] = ["instagram", "facebook"]
    days: int | None = 30
    since: str | None = None
    until: str | None = None
    headed: bool = True
    no_comments: bool = False
    max_comments: int | None = None
    limit: int | None = None


class ImportExistingRequest(BaseModel):
    person_id: str
    platform: str
    source_dir: str


@router.post("/start")
def start_scrape(payload: ScrapeStartRequest) -> ApiResponse:
    person = json_store.get_person(payload.person_id)
    if not person:
        raise HTTPException(status_code=404, detail="Person not found -- save the person config first")
    _ensure_no_scrape_running()

    job = create_job("scrape", meta={"label": person["name"], "person_ids": [person["id"]],
                                     "platforms": payload.platforms, "days": payload.days})

    def _work(job: Job) -> dict:
        return _scrape_one(job, person, payload)

    run_job(job, _work)
    return ApiResponse.ok({"job_id": job.id})


def _scrape_one(job: Job, person: dict, opts, label_prefix: str = "") -> dict:
    """Scrape every requested platform this person/party has a URL for.

    `opts` is a ScrapeStartRequest or BatchScrapeRequest. Returns
    {platform: {ok, error, tail}}. A platform with no URL is reported for a
    single scrape (the user asked for it) but skipped quietly in a batch,
    where e.g. a party may simply not be on Facebook."""
    results = {}
    adapters = {"instagram": InstagramAdapter(), "facebook": FacebookAdapter()}
    for platform in opts.platforms:
        if job.cancel_requested:
            break
        url = person.get(f"{platform}_url")
        if not url:
            if not label_prefix:
                results[platform] = {"ok": False, "error": f"No {platform} URL configured for this person"}
            continue
        adapter = adapters[platform]
        valid, reason = adapter.validate_profile(url)
        if not valid:
            results[platform] = {"ok": False, "error": reason}
            continue

        out_dir = person_raw_dir(person["id"], platform)
        set_status_message(job, f"{label_prefix}Scraping {platform}...")
        progress_key = f"{person['id']}:{platform}" if label_prefix else platform

        def on_progress(line: str, pct: int | None, _platform=platform, _key=progress_key) -> None:
            set_progress(job, _key, pct)
            set_status_message(job, f"{label_prefix}[{_platform}] {line}"[:200])

        kwargs = dict(days=opts.days, since=opts.since, until=opts.until,
                      limit=opts.limit, max_comments=opts.max_comments,
                      no_comments=opts.no_comments, headed=opts.headed,
                      on_progress=on_progress)
        result = adapter.collect_content(url, out_dir, **kwargs)
        results[platform] = {"ok": result.ok, "error": result.error,
                              "tail": result.stdout_tail}
        set_progress(job, progress_key, 100 if result.ok else None)
    return results


class BatchScrapeRequest(BaseModel):
    """Scrape several parties/people in one job, one after another.

    Sequential on purpose: every Instagram scrape shares one logged-in
    session, and parallel browsers on one account invite a checkpoint."""
    person_ids: list[str] = []
    entity_type: str | None = None     # with no person_ids: every config of this type
    platforms: list[str] = ["instagram", "facebook"]
    days: int | None = 30
    since: str | None = None
    until: str | None = None
    headed: bool = True
    no_comments: bool = False
    max_comments: int | None = None
    limit: int | None = None
    run_analysis: bool = True          # ingest + classify once, after the last scrape


@router.post("/start-batch")
def start_batch_scrape(payload: BatchScrapeRequest) -> ApiResponse:
    if payload.person_ids:
        people = []
        for pid in dict.fromkeys(payload.person_ids):
            person = json_store.get_person(pid)
            if not person:
                raise HTTPException(status_code=404, detail=f"Not found: {pid}")
            people.append(person)
    else:
        people = json_store.list_people(payload.entity_type)
    people = [p for p in people if any(p.get(f"{pl}_url") for pl in payload.platforms)]
    if not people:
        raise HTTPException(status_code=400,
                            detail="Nothing to scrape -- add an Instagram or Facebook URL first.")

    _ensure_no_scrape_running()
    job = create_job("scrape_batch", meta={"label": f"{len(people)} profiles",
                                           "person_ids": [p["id"] for p in people],
                                           "platforms": payload.platforms, "days": payload.days})

    def _work(job: Job) -> dict:
        per_entity: dict[str, dict] = {}
        for i, person in enumerate(people, start=1):
            if job.cancel_requested:
                break
            prefix = f"({i}/{len(people)}) {person['name']}: "
            set_status_message(job, f"{prefix}starting...")
            try:
                platforms = _scrape_one(job, person, payload, label_prefix=prefix)
            except Exception as e:      # one failure must not sink the rest of the batch
                platforms = {"error": {"ok": False, "error": f"{type(e).__name__}: {e}"}}
            per_entity[person["id"]] = {"name": person["name"], "platforms": platforms}

        succeeded = [pid for pid, e in per_entity.items()
                     if any(r.get("ok") for r in e["platforms"].values())]
        analysis = None
        if payload.run_analysis and succeeded and not job.cancel_requested:
            from app.routers.analysis import run_full_analysis
            analysis = run_full_analysis(job)
        return {"batch": per_entity, "analysis": analysis, "succeeded": succeeded}

    run_job(job, _work)
    return ApiResponse.ok({"job_id": job.id, "count": len(people),
                           "person_ids": [p["id"] for p in people]})


@router.post("/stop/{job_id}")
def stop_scrape(job_id: str) -> ApiResponse:
    """The explicit "Stop Scraping" action -- the only thing that ends a
    running scrape early. Kills the scraper and its browser; every post
    saved before the stop is kept (the scrapers commit per post)."""
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    if job.kind not in SCRAPE_KINDS:
        raise HTTPException(status_code=400, detail="Only scrape jobs can be stopped")
    stopped = cancel_job(job)
    return ApiResponse.ok({"job_id": job.id, "stopping": stopped, "status": job.status})


@router.get("/active")
def active_scrapes() -> ApiResponse:
    """Scrape jobs still queued/running -- lets a freshly loaded page pick up
    a scrape started from another page or before a browser refresh."""
    return ApiResponse.ok({"jobs": [j.to_dict() for j in active_jobs(SCRAPE_KINDS)]})


@router.get("/status/{job_id}")
def scrape_status(job_id: str) -> ApiResponse:
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return ApiResponse.ok(job.to_dict())


@router.post("/import")
def import_existing(payload: ImportExistingRequest) -> ApiResponse:
    """'Load Existing Data' -- copies an already-scraped output folder
    (e.g. this project's own ./output/instagram) into the person's raw
    evidence tree, without touching or deleting the source."""
    person = json_store.get_person(payload.person_id)
    if not person:
        raise HTTPException(status_code=404, detail="Person not found -- save the person config first")
    result = import_existing_output(payload.person_id, payload.platform, payload.source_dir)
    if not result["ok"]:
        return ApiResponse.fail("IMPORT_FAILED", result["error"])
    return ApiResponse.ok(result)
