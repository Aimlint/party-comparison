"""
Local background job system (spec section 48) -- scraping and analysis run
on a daemon thread so they never block the FastAPI event loop. State lives
in-memory (this is a single-user local tool restarted rarely); the React
side polls GET /api/scrape/status/{job_id} until status is a terminal one.

Jobs are independent of any browser tab: navigating around the UI (or even
closing the tab) never touches a running job. The only way to end one early
is an explicit cancel_job() -- the "Stop Scraping" button -- which kills the
scraper process tree the job registered via register_process().
"""

from __future__ import annotations

import platform
import subprocess
import threading
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable

JobStatus = str  # "queued" | "running" | "completed" | "failed" | "cancelled"
TERMINAL_STATUSES = ("completed", "failed", "cancelled")


class JobCancelled(Exception):
    """Raised inside a job body once the user has asked it to stop."""


@dataclass
class Job:
    id: str
    kind: str
    status: JobStatus = "queued"
    progress: dict[str, Any] = field(default_factory=dict)
    status_message: str = ""
    result: Any = None
    error: str | None = None
    # Free-form description for the UI (who is being scraped, etc.) so a
    # freshly loaded page can show what an already-running job is doing.
    meta: dict[str, Any] = field(default_factory=dict)
    cancel_requested: bool = False
    created_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"))
    updated_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"))
    # Live child processes (scraper subprocesses) -- killed on cancel.
    _procs: list[subprocess.Popen] = field(default_factory=list, repr=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "job_id": self.id, "kind": self.kind, "status": self.status,
            "progress": self.progress, "status_message": self.status_message,
            "result": self.result, "error": self.error, "meta": self.meta,
            "cancel_requested": self.cancel_requested,
            "created_at": self.created_at, "updated_at": self.updated_at,
        }


_jobs: dict[str, Job] = {}
_lock = threading.Lock()
_local = threading.local()


def create_job(kind: str, meta: dict[str, Any] | None = None) -> Job:
    job = Job(id=uuid.uuid4().hex[:12], kind=kind, meta=meta or {})
    with _lock:
        _jobs[job.id] = job
    return job


def get_job(job_id: str) -> Job | None:
    with _lock:
        return _jobs.get(job_id)


def list_jobs() -> list[dict[str, Any]]:
    with _lock:
        return [j.to_dict() for j in sorted(_jobs.values(), key=lambda j: j.created_at, reverse=True)]


def active_jobs(kinds: tuple[str, ...] | None = None) -> list[Job]:
    """Jobs that are queued or running, optionally of the given kinds."""
    with _lock:
        return [j for j in _jobs.values()
                if j.status not in TERMINAL_STATUSES and (kinds is None or j.kind in kinds)]


def current_job() -> Job | None:
    """The job whose body is executing on this thread, if any."""
    return getattr(_local, "job", None)


def _update(job: Job, **kwargs: Any) -> None:
    with _lock:
        for k, v in kwargs.items():
            setattr(job, k, v)
        job.updated_at = datetime.now(timezone.utc).isoformat(timespec="seconds")


def run_job(job: Job, target: Callable[[Job], Any]) -> None:
    """Runs `target(job)` on a background thread. `target` is responsible for
    calling job helper functions (set_progress/set_status_message) as it
    goes and for returning the final result dict (or raising)."""

    def _runner() -> None:
        _local.job = job
        _update(job, status="running")
        try:
            result = target(job)
            if job.cancel_requested:
                _update(job, status="cancelled", result=result, status_message="Stopped by user")
            else:
                _update(job, status="completed", result=result, status_message="Completed")
        except JobCancelled:
            _update(job, status="cancelled", status_message="Stopped by user")
        except Exception as e:  # noqa: BLE001 -- surfaced to the UI, not crashed
            if job.cancel_requested:
                _update(job, status="cancelled", status_message="Stopped by user")
            else:
                _update(job, status="failed", error=str(e), status_message=f"Failed: {e}")
        finally:
            _local.job = None

    thread = threading.Thread(target=_runner, daemon=True)
    thread.start()


def register_process(job: Job | None, proc: subprocess.Popen) -> None:
    """Attach a child process to a job so cancel_job() can kill it. If the
    job was cancelled before the process even started, kill it right away."""
    if job is None:
        return
    with _lock:
        job._procs.append(proc)
        cancelled = job.cancel_requested
    if cancelled:
        _kill_tree(proc)


def unregister_process(job: Job | None, proc: subprocess.Popen) -> None:
    if job is None:
        return
    with _lock:
        if proc in job._procs:
            job._procs.remove(proc)


def check_cancelled(job: Job) -> None:
    if job.cancel_requested:
        raise JobCancelled()


def cancel_job(job: Job) -> bool:
    """Ask a job to stop and kill any scraper process it is running.
    Returns False if the job had already finished."""
    with _lock:
        if job.status in TERMINAL_STATUSES:
            return False
        job.cancel_requested = True
        job.status_message = "Stopping..."
        job.updated_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        procs = list(job._procs)
    for proc in procs:
        _kill_tree(proc)
    return True


def _kill_tree(proc: subprocess.Popen) -> None:
    """Kill the scraper AND what it spawned (chromedriver + Chrome, or
    Playwright's browser): killing only the Python process would orphan an
    open browser window still logged in to the account."""
    if proc.poll() is not None:
        return
    try:
        if platform.system() == "Windows":
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                           capture_output=True)
        else:
            import os
            import signal
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            except (ProcessLookupError, PermissionError):
                proc.terminate()
    except Exception:  # noqa: BLE001 -- best effort; fall back to a plain kill
        try:
            proc.kill()
        except Exception:  # noqa: BLE001
            pass


def set_progress(job: Job, key: str, percent: int | None) -> None:
    with _lock:
        job.progress[key] = percent
        job.updated_at = datetime.now(timezone.utc).isoformat(timespec="seconds")


def set_status_message(job: Job, message: str) -> None:
    # Don't overwrite "Stopping..." with late scraper output after a cancel.
    if job.cancel_requested:
        return
    _update(job, status_message=message)
