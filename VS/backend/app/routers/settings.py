from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.config import get_settings
from app.demo.demo_data import generate_demo_dataset
from app.models.common import ApiResponse
from app.storage import json_store
from app.storage.data_source import set_demo_mode
from app.storage.retention import last_result, run_retention

router = APIRouter(prefix="/api/settings", tags=["settings"])


class SettingsUpdate(BaseModel):
    analysis_batch_size: int | None = None
    date_format: str | None = None
    theme: str | None = None
    auto_refresh: bool | None = None
    default_comparison_period_days: int | None = None
    demo_mode: bool | None = None
    retention_days: int | None = Field(None, ge=0, le=3650)


@router.get("")
def get_settings_route() -> ApiResponse:
    runtime = json_store.load_runtime_settings()
    runtime["data_directory"] = str(get_settings().data_dir)
    return ApiResponse.ok(runtime)


@router.put("")
def update_settings_route(payload: SettingsUpdate) -> ApiResponse:
    patch = payload.model_dump(exclude_unset=True)
    updated = json_store.save_runtime_settings(patch)
    if "retention_days" in patch:
        # Apply a shorter limit right away rather than at the next pass.
        run_retention()
    return ApiResponse.ok(updated)


@router.get("/retention")
def get_retention() -> ApiResponse:
    """The retention setting and what the last automatic cleanup removed."""
    from app.storage.retention import RETENTION_INTERVAL_HOURS, retention_days
    return ApiResponse.ok({"retention_days": retention_days(),
                           "interval_hours": RETENTION_INTERVAL_HOURS,
                           "last_run": last_result()})


@router.post("/retention/run")
def run_retention_now() -> ApiResponse:
    """Delete data older than the retention limit now, instead of waiting."""
    return ApiResponse.ok(run_retention())


@router.post("/demo-data")
def load_demo_data() -> ApiResponse:
    """spec section 55 -- generates data/mock/*.parquet (clearly synthetic,
    never mixed with real scraped data) and switches demo_mode on."""
    result = generate_demo_dataset()
    set_demo_mode(True)
    return ApiResponse.ok(result)


@router.post("/demo-data/disable")
def disable_demo_data() -> ApiResponse:
    set_demo_mode(False)
    return ApiResponse.ok({"demo_mode": False})
