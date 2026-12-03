"""Timestamped backup creation, verification, and restoration."""

from __future__ import annotations

import hashlib
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from app.models import BackupError, BackupInfo
from app.validation import sanitize_filename


BACKUP_DIR_NAME = "open_save_studio_backups"


def compute_sha256(data: bytes) -> str:
    """Compute a lowercase SHA-256 hex digest."""
    return hashlib.sha256(data).hexdigest()


def get_backup_directory(original_path: Path) -> Path:
    """Return the sibling backup directory beside the original save file."""
    return original_path.parent / BACKUP_DIR_NAME


def create_verified_backup(original_path: Path) -> BackupInfo:
    """Create a timestamped backup beside original_path and verify exact contents."""
    if not original_path.is_file():
        raise BackupError(f"Original save file does not exist: {original_path}")

    try:
        original_bytes = original_path.read_bytes()
    except OSError as exc:
        raise BackupError(
            f"Could not read original save file before backing up: {exc}"
        ) from exc

    original_hash = compute_sha256(original_bytes)
    backup_dir = get_backup_directory(original_path)

    try:
        backup_dir.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise BackupError(
            f"Could not create backup folder '{backup_dir}': {exc}"
        ) from exc

    now = datetime.now(timezone.utc)
    timestamp = now.strftime("%Y%m%d_%H%M%S_%f")
    safe_stem = sanitize_filename(original_path.stem, fallback="save")
    safe_ext = sanitize_filename(original_path.suffix.lstrip("."), fallback="bak")
    backup_name = f"{safe_stem}.{timestamp}.{safe_ext}.bak"
    backup_path = backup_dir / backup_name

    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=backup_dir,
            prefix=".tmp_bak_",
            suffix=".part",
            delete=False,
        ) as tmp_file:
            tmp_path = Path(tmp_file.name)
            tmp_file.write(original_bytes)
            tmp_file.flush()
            os.fsync(tmp_file.fileno())

        os.replace(tmp_path, backup_path)
        tmp_path = None
    except OSError as exc:
        if tmp_path is not None and tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise BackupError(f"Failed to write backup file: {exc}") from exc

    if not backup_path.is_file():
        raise BackupError("Backup verification failed: backup file was not found on disk.")

    try:
        written_bytes = backup_path.read_bytes()
    except OSError as exc:
        raise BackupError(f"Backup verification failed while re-reading: {exc}") from exc

    if written_bytes != original_bytes or compute_sha256(written_bytes) != original_hash:
        raise BackupError(
            "Backup verification failed: written backup contents do not match the original file."
        )

    return BackupInfo(
        backup_path=backup_path,
        original_path=original_path,
        sha256=original_hash,
        size_bytes=len(original_bytes),
        created_at=now.isoformat(),
    )


def find_backups_for(original_path: Path) -> list[BackupInfo]:
    """List verified-shape backup files in the sibling backup directory, newest first."""
    backup_dir = get_backup_directory(original_path)
    if not backup_dir.is_dir():
        return []

    safe_stem = sanitize_filename(original_path.stem, fallback="save")
    prefix = f"{safe_stem}."
    results: list[BackupInfo] = []

    try:
        candidates = sorted(
            backup_dir.iterdir(),
            key=lambda p: p.stat().st_mtime if p.is_file() else 0.0,
            reverse=True,
        )
    except OSError:
        return []

    for candidate in candidates:
        if not candidate.is_file():
            continue
        if not candidate.name.startswith(prefix) or not candidate.name.endswith(".bak"):
            continue
        try:
            data = candidate.read_bytes()
            stat = candidate.stat()
        except OSError:
            continue
        created = datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat()
        results.append(
            BackupInfo(
                backup_path=candidate,
                original_path=original_path,
                sha256=compute_sha256(data),
                size_bytes=len(data),
                created_at=created,
            )
        )
    return results


def restore_backup(backup: BackupInfo) -> None:
    """Safely restore a backup to its original path via temporary file staging."""
    if not backup.backup_path.is_file():
        raise BackupError(f"Backup file no longer exists: {backup.backup_path}")

    try:
        backup_bytes = backup.backup_path.read_bytes()
    except OSError as exc:
        raise BackupError(f"Could not read backup file: {exc}") from exc

    actual_hash = compute_sha256(backup_bytes)
    if actual_hash != backup.sha256:
        raise BackupError(
            "Backup integrity check failed: backup file was altered since creation."
        )

    target_dir = backup.original_path.parent
    tmp_path: Path | None = None
    try:
        target_dir.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=target_dir,
            prefix=".tmp_restore_",
            suffix=".part",
            delete=False,
        ) as tmp_file:
            tmp_path = Path(tmp_file.name)
            tmp_file.write(backup_bytes)
            tmp_file.flush()
            os.fsync(tmp_file.fileno())

        if tmp_path.read_bytes() != backup_bytes:
            raise BackupError("Restored temporary file verification mismatch.")

        os.replace(tmp_path, backup.original_path)
        tmp_path = None
    except OSError as exc:
        raise BackupError(f"Could not restore backup to '{backup.original_path}': {exc}") from exc
    finally:
        if tmp_path is not None and tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
