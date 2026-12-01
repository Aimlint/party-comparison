#!/usr/bin/env python3
"""
Party Comparison -- one-command local launcher.

Starts the FastAPI backend (.venv312, else backend/.venv) and the React/Vite frontend
(frontend/node_modules) as two subprocesses, waits for each to actually
come up, and prints the URLs. Never touches your existing Instagram/Facebook
scrapers -- this only launches the platform built around them.

Usage:
    python start_all.py
    python start_all.py --backend-port 8010 --frontend-port 5180
"""

from __future__ import annotations

import argparse
import os
import platform
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BACKEND_DIR = ROOT / "backend"
FRONTEND_DIR = ROOT / "frontend"


def is_port_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex(("127.0.0.1", port)) != 0


def find_free_port(preferred: int) -> int:
    port = preferred
    while not is_port_free(port):
        print(f"  ! port {port} is in use -- trying {port + 1}")
        port += 1
    return port


# Tried in order. ./.venv312 is the project's main environment (backend +
# scrapers); backend/.venv is the backend-only fallback this script creates.
VENV_CANDIDATES = [ROOT / ".venv312", BACKEND_DIR / ".venv"]
BACKEND_IMPORTS = "import uvicorn, fastapi, pandas, pyarrow, pydantic_settings"


def _venv_exe(venv: Path) -> Path | None:
    for candidate in (venv / "Scripts" / "python.exe", venv / "bin" / "python"):
        if candidate.exists():
            return candidate
    return None


def _has_backend_deps(python: Path) -> bool:
    return subprocess.run([str(python), "-c", BACKEND_IMPORTS],
                          capture_output=True).returncode == 0


def _install_requirements(python: Path) -> None:
    print(f"  ! installing backend requirements into {python.parent.parent} ...")
    subprocess.run([str(python), "-m", "pip", "install", "--quiet", "-r",
                    str(BACKEND_DIR / "requirements.txt")], check=True)


def venv_python() -> Path:
    """A Python that can actually run the backend.

    A venv merely existing is not enough: one whose package install was
    interrupted fails later with "No module named uvicorn". So each candidate
    is checked by importing the backend's packages, and a broken one is
    repaired by installing requirements rather than skipped silently."""
    existing = [p for p in (_venv_exe(v) for v in VENV_CANDIDATES) if p]
    for python in existing:
        if _has_backend_deps(python):
            return python
    if existing:
        python = existing[0]
        print(f"  ! {python} is missing backend packages.")
        _install_requirements(python)
        return python
    venv = BACKEND_DIR / ".venv"
    print("  ! no virtualenv found -- creating backend/.venv and installing requirements.")
    subprocess.run([sys.executable, "-m", "venv", str(venv)], check=True)
    python = _venv_exe(venv)
    _install_requirements(python)
    return python


def ensure_frontend_deps() -> None:
    if not (FRONTEND_DIR / "node_modules").exists():
        print("  Installing frontend dependencies (npm install)...")
        subprocess.run(["npm", "install"], cwd=str(FRONTEND_DIR), check=True, shell=(sys.platform == "win32"))


def stop(proc: subprocess.Popen) -> None:
    """proc.terminate() alone is not enough for the frontend: it's spawned
    with shell=True on Windows (`npm run dev` needs a shell there), so
    terminate() only kills the cmd.exe wrapper -- the actual node/vite
    process underneath survives as an orphan, still bound to its port.
    Repeated Ctrl+C-and-restart cycles then pile up zombie dev servers
    (this is exactly what happened in practice: three orphaned frontend
    processes accumulated from three restarts before this fix). `taskkill
    /T` kills the whole process tree, not just the immediate child."""
    if proc.poll() is not None:
        return
    if platform.system() == "Windows":
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                        capture_output=True)
    else:
        proc.terminate()


def wait_for(url: str, timeout: float = 30) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            urllib.request.urlopen(url, timeout=1)
            return True
        except Exception:
            time.sleep(0.5)
    return False


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    # Fixed backend port (not 8000): other local apps commonly use 8000, and
    # a browser tab left open on one of them kept polling this backend.
    ap.add_argument("--backend-port", type=int, default=3001)
    ap.add_argument("--frontend-port", type=int, default=5173)
    args = ap.parse_args()

    # The backend port is FIXED -- never silently moved to the next free
    # port, so the API is always at the same, predictable address.
    backend_port = args.backend_port
    if not is_port_free(backend_port):
        print(f"\n  ERROR: port {backend_port} is already in use, so the backend can't start.")
        print(f"  Find what is using it:   netstat -ano | findstr :{backend_port}")
        print("  Then close that program (or end its PID in Task Manager) and run this again,")
        print("  or pick another port:    python start_all.py --backend-port <port>")
        sys.exit(1)
    frontend_port = find_free_port(args.frontend_port)

    print("Verifying Python environment...")
    python = venv_python()

    print("Verifying frontend dependencies...")
    ensure_frontend_deps()

    print(f"\nStarting FastAPI backend on port {backend_port}...")
    backend_proc = subprocess.Popen(
        [str(python), "-m", "uvicorn", "app.main:app", "--port", str(backend_port)],
        cwd=str(BACKEND_DIR),
    )

    if not wait_for(f"http://127.0.0.1:{backend_port}/api/health"):
        print("  ! backend did not come up in time -- check backend/logs/backend.log")

    print(f"Starting React/Vite frontend on port {frontend_port}...")
    # Vite's dev proxy (frontend/vite.config.ts) reads BACKEND_PORT, so the
    # frontend always talks to the backend started above, including when a
    # different --backend-port was passed.
    frontend_env = {**os.environ, "BACKEND_PORT": str(backend_port)}
    frontend_proc = subprocess.Popen(
        ["npm", "run", "dev", "--", "--port", str(frontend_port)],
        cwd=str(FRONTEND_DIR), shell=(sys.platform == "win32"), env=frontend_env,
    )

    print(f"""
================================================
  Party Comparison
================================================

  Backend:    http://127.0.0.1:{backend_port}
  API docs:   http://127.0.0.1:{backend_port}/docs
  Frontend:   http://127.0.0.1:{frontend_port}

  LOCAL MODE -- the app itself sends no data off
  this machine.

  Press Ctrl+C to stop both processes.
================================================
""")

    try:
        backend_proc.wait()
    except KeyboardInterrupt:
        pass
    finally:
        for proc in (backend_proc, frontend_proc):
            stop(proc)


if __name__ == "__main__":
    main()
