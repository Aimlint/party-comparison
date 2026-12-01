"""Person and party configuration CRUD (spec section 5) -- multiple saved
people and political parties, not just a fixed Person A / Person B pair.
A party is the same record with entity_type="party"."""

from __future__ import annotations

import re
import uuid

from fastapi import APIRouter, HTTPException, Query

from app.models.common import ApiResponse
from app.models.profile import PersonConfigCreate, PersonConfigUpdate
from app.jobs.manager import active_jobs
from app.storage import json_store
from app.storage.cleanup import delete_person_data

router = APIRouter(prefix="/api/profiles", tags=["profiles"])


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")
    return slug or uuid.uuid4().hex[:8]


def _clean_instagram_url(url: str | None) -> str | None:
    """Strip ?hl=en / tracking params -- the scraper appends paths like
    "/reels/" to this URL. (Facebook is left alone: profile.php?id=... needs
    its query string.)"""
    if not url:
        return url
    return url.strip().split("#")[0].split("?")[0].rstrip("/") + "/"


@router.get("")
def list_profiles(entity_type: str | None = Query(None, pattern="^(person|party)$")) -> ApiResponse:
    """All configs, or only people / only parties with ?entity_type=."""
    return ApiResponse.ok(json_store.list_people(entity_type))


@router.post("")
def create_profile(payload: PersonConfigCreate) -> ApiResponse:
    now = json_store.now_iso()
    base_id = _slugify(payload.name)
    person_id = base_id
    suffix = 1
    while json_store.get_person(person_id) is not None:
        suffix += 1
        person_id = f"{base_id}_{suffix}"
    doc = {
        "id": person_id, "name": payload.name, "entity_type": payload.entity_type,
        "instagram_url": _clean_instagram_url(payload.instagram_url), "facebook_url": payload.facebook_url,
        "instagram_profile_key": None, "facebook_profile_key": None,
        "created_at": now, "updated_at": now, "notes": payload.notes,
    }
    json_store.save_person(doc)
    return ApiResponse.ok(doc)


@router.put("/{person_id}")
def update_profile(person_id: str, payload: PersonConfigUpdate) -> ApiResponse:
    existing = json_store.get_person(person_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Person not found")
    # exclude_unset already distinguishes "field omitted" from "field sent
    # as null" -- do NOT also skip None values here, or a client can never
    # clear a field (e.g. removing a facebook_url) via this endpoint.
    for field, value in payload.model_dump(exclude_unset=True).items():
        existing[field] = _clean_instagram_url(value) if field == "instagram_url" else value
    existing["updated_at"] = json_store.now_iso()
    json_store.save_person(existing)
    return ApiResponse.ok(existing)


def ensure_not_being_scraped(person_id: str) -> None:
    """Deleting files a running scraper is writing would leave half a dataset
    behind (and the scraper would recreate the folder) -- refuse instead."""
    for job in active_jobs(("scrape", "scrape_batch")):
        if person_id in (job.meta.get("person_ids") or []):
            raise HTTPException(status_code=409,
                                detail="A scrape is running for this profile -- stop it first.")


@router.delete("/{person_id}")
def delete_profile(person_id: str) -> ApiResponse:
    """Delete the person AND all their data: raw scrapes, per-person analysis
    output and their rows in the processed Parquet files. Demo (mock) data
    is never touched. Not reversible."""
    if not json_store.get_person(person_id):
        raise HTTPException(status_code=404, detail="Person not found")
    ensure_not_being_scraped(person_id)
    removed = delete_person_data(person_id)
    json_store.delete_person(person_id)
    return ApiResponse.ok({"deleted": person_id, "removed": removed})
