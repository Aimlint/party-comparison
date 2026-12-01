"""POST /api/analysis/run -- ingestion (raw JSONL -> Parquet) then, unless
skip_nlp, a comment theme/issue pass over new comments (spec section 47)."""

from __future__ import annotations

import math

from fastapi import APIRouter
from pydantic import BaseModel

from app.ingestion.ingest import run_ingestion
from app.jobs.manager import Job, create_job, run_job, set_status_message
from app.models.common import ApiResponse
from app.nlp.engine import analyze_comments_df
from app.storage.parquet_store import read_comments, write_comments

router = APIRouter(prefix="/api/analysis", tags=["analysis"])


def _clean_records(df) -> list[dict]:
    """Parquet has no native "missing int": a None written through
    NormalizedContent/NormalizedComment.model_dump() comes back from
    read_content()/read_comments() as NaN once that column round-trips
    through pandas/pyarrow as float64 -- and a float64 column can't hold
    None, so `df.where(pd.notnull(df), None)` silently keeps the NaN right
    back. NaN then fails pydantic's finite_number check on the int|None
    fields (e.g. view_count) when the row is rebuilt into a model. Walking
    the plain dicts value-by-value is the only thing that actually clears
    it -- same pattern already used in routers/content.py."""
    records = df.to_dict(orient="records")
    for r in records:
        for k, v in r.items():
            if isinstance(v, float) and math.isnan(v):
                r[k] = None
    return records


def run_full_analysis(job: Job, skip_nlp: bool = False, force: bool = False) -> dict:
    """Ingestion (raw JSONL -> Parquet) then the comment theme/issue pass.

    Shared by POST /api/analysis/run and the batch scrape, which runs it once
    after every party/person in the batch has been scraped."""
    set_status_message(job, "Ingesting raw data...")
    ingest_result = run_ingestion()

    nlp_result = {"skipped": True}
    if not skip_nlp:
        set_status_message(job, "Classifying comment themes and issues...")
        comments_df = read_comments()
        comments_df = analyze_comments_df(comments_df, force=force)
        from app.models.content import NormalizedComment
        write_comments([NormalizedComment(**{k: v for k, v in r.items()
                                              if k in NormalizedComment.model_fields})
                         for r in _clean_records(comments_df)])
        nlp_result = {"skipped": False, "comments_rows": len(comments_df)}

    return {"ingestion": ingest_result, "nlp": nlp_result}


class AnalysisRunRequest(BaseModel):
    skip_nlp: bool = False
    force_reanalyze: bool = False


@router.post("/run")
def run_analysis(payload: AnalysisRunRequest) -> ApiResponse:
    job = create_job("analysis")

    def _work(job: Job) -> dict:
        return run_full_analysis(job, skip_nlp=payload.skip_nlp, force=payload.force_reanalyze)

    run_job(job, _work)
    return ApiResponse.ok({"job_id": job.id})
