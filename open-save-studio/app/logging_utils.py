"""Minimal local-only error logging without recording save contents."""

from __future__ import annotations

import logging
from pathlib import Path


def get_log_file_path() -> Path:
    """Return the local log file path inside the user's home directory."""
    log_dir = Path.home() / ".open_save_studio" / "logs"
    return log_dir / "open_save_studio.log"


def get_app_logger() -> logging.Logger:
    """Configure and return a local-only logger that records only operational events."""
    logger = logging.getLogger("open_save_studio")
    if logger.handlers:
        return logger

    logger.setLevel(logging.INFO)
    logger.propagate = False

    log_path = get_log_file_path()
    try:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        handler = logging.FileHandler(log_path, encoding="utf-8")
    except OSError:
        handler = logging.NullHandler()

    formatter = logging.Formatter("%(asctime)s [%(levelname)s] %(message)s")
    handler.setFormatter(formatter)
    logger.addHandler(handler)
    return logger
