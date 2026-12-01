"""Stop Windows from sleeping while a scrape runs.

A long scrape (30 days of a busy profile can take hours) used to die when the
laptop went into standby: sleep cuts the connection to the browser, and the
next browser command fails with "invalid session id". Asking Windows to stay
awake for as long as this process runs prevents that. The screen may still
turn off; only system sleep is blocked. The request ends when the process
exits, so nothing needs undoing. No effect on other operating systems.
"""
from __future__ import annotations

import sys

_ES_CONTINUOUS = 0x80000000
_ES_SYSTEM_REQUIRED = 0x00000001


def keep_awake() -> bool:
    """Ask Windows not to sleep until this process exits. True if granted."""
    if sys.platform != "win32":
        return False
    try:
        import ctypes
        return bool(ctypes.windll.kernel32.SetThreadExecutionState(
            _ES_CONTINUOUS | _ES_SYSTEM_REQUIRED))
    except Exception:
        return False
