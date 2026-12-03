"""Safe file-opening, previewing, atomic Save As, and backup-first Replace Original workflow."""

from __future__ import annotations

import os
import tempfile
from dataclasses import dataclass
from pathlib import Path

from app.backup_manager import (
    create_verified_backup,
    find_backups_for,
    restore_backup,
)
from app.logging_utils import get_app_logger
from app.models import (
    BackupError,
    BackupInfo,
    DetectionMatch,
    FieldDiff,
    ParsedSave,
    SaveParseError,
    SaveStudioError,
    SaveValidationError,
)
from app.plugin_manager import PluginManager
from plugins.base import SavePlugin


MAX_CORE_FILE_BYTES = 5 * 1024 * 1024  # 5 MB safety limit


@dataclass
class OpenSaveSession:
    """Holds the state of a safely opened save file."""

    file_path: Path
    plugin: SavePlugin
    detection: DetectionMatch
    original_save: ParsedSave
    working_save: ParsedSave
    existing_backups: list[BackupInfo]

    def has_unsaved_changes(self) -> bool:
        """Return True if any editable value differs from the opened snapshot."""
        return self.original_save.values != self.working_save.values


@dataclass(frozen=True)
class SaveWriteResult:
    """Result returned by Save As or Replace Original."""

    output_path: Path
    backup: BackupInfo | None
    message: str


def open_save_file(
    file_path: Path, plugin_manager: PluginManager
) -> OpenSaveSession:
    """Read, size-check, detect, and parse a local save file safely."""
    logger = get_app_logger()

    if not file_path.is_file():
        raise SaveParseError(f"File does not exist: {file_path}")

    try:
        file_size = file_path.stat().st_size
    except OSError as exc:
        raise SaveParseError(f"Could not inspect file size: {exc}") from exc

    if file_size == 0:
        raise SaveParseError("The selected file is empty (0 bytes).")
    if file_size > MAX_CORE_FILE_BYTES:
        raise SaveParseError(
            f"File size ({file_size:,} bytes) exceeds the {MAX_CORE_FILE_BYTES:,} byte safety limit."
        )

    try:
        raw_bytes = file_path.read_bytes()
    except OSError as exc:
        raise SaveParseError(f"Could not read file '{file_path.name}': {exc}") from exc

    detection_result = plugin_manager.detect_format(file_path.name, raw_bytes)
    if detection_result is None:
        logger.info("Unsupported format encountered for file: %s", file_path.name)
        raise SaveParseError(
            "Unsupported format: no verified plugin recognizes this file. "
            "Open Save Studio refuses to guess unknown formats to keep your saves safe."
        )

    plugin = detection_result.plugin
    try:
        parsed = plugin.parse(raw_bytes)
    except SaveParseError as exc:
        logger.warning("Parse error for %s via %s: %s", file_path.name, plugin.metadata.plugin_id, exc)
        raise

    backups = find_backups_for(file_path)
    return OpenSaveSession(
        file_path=file_path,
        plugin=plugin,
        detection=detection_result.match,
        original_save=parsed.clone(),
        working_save=parsed.clone(),
        existing_backups=backups,
    )


def compute_diffs(original: ParsedSave, edited: ParsedSave) -> list[FieldDiff]:
    """Produce a human-readable list of before/after changes."""
    diffs: list[FieldDiff] = []
    for schema in original.schemas:
        before = original.values.get(schema.key)
        after = edited.values.get(schema.key)
        if before != after:
            diffs.append(
                FieldDiff(
                    key=schema.key,
                    label=schema.label,
                    before=before,
                    after=after,
                )
            )
    return diffs


def _stage_and_verify_temp_file(
    plugin: SavePlugin, edited: ParsedSave, target_dir: Path
) -> Path:
    """Serialize, write to a temporary file, and re-parse + re-validate it."""
    errors = plugin.validate(edited)
    if errors:
        raise SaveValidationError("Validation failed: " + " ".join(errors))

    serialized_bytes = plugin.serialize(edited)

    tmp_path: Path | None = None
    try:
        target_dir.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=target_dir,
            prefix=".tmp_oss_",
            suffix=".part",
            delete=False,
        ) as tmp_file:
            tmp_path = Path(tmp_file.name)
            tmp_file.write(serialized_bytes)
            tmp_file.flush()
            os.fsync(tmp_file.fileno())

        reloaded_bytes = tmp_path.read_bytes()
        reparsed = plugin.parse(reloaded_bytes)
        revalidation_errors = plugin.validate(reparsed)
        if revalidation_errors:
            raise SaveValidationError(
                "Temporary output failed round-trip validation: "
                + " ".join(revalidation_errors)
            )
        return tmp_path
    except Exception:
        if tmp_path is not None and tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise


def save_as_new_file(
    plugin: SavePlugin,
    edited: ParsedSave,
    destination_path: Path,
    original_path: Path | None = None,
) -> SaveWriteResult:
    """Safely write edited save to a new destination without altering the original."""
    logger = get_app_logger()
    if original_path is not None and destination_path.resolve() == original_path.resolve():
        raise SaveStudioError(
            '"Save As..." must write to a new file path. Use "Replace Original" if you intentionally want to overwrite the original file.'
        )

    tmp_path: Path | None = None
    try:
        tmp_path = _stage_and_verify_temp_file(plugin, edited, destination_path.parent)
        os.replace(tmp_path, destination_path)
        tmp_path = None
    except OSError as exc:
        raise SaveStudioError(
            f"Could not write new save file '{destination_path}': {exc}"
        ) from exc
    except Exception as exc:
        logger.warning("Save As failed for %s: %s", destination_path.name, exc)
        raise
    finally:
        if tmp_path is not None and tmp_path.exists():
            tmp_path.unlink(missing_ok=True)

    logger.info("Saved new copy to %s via %s", destination_path.name, plugin.metadata.plugin_id)
    return SaveWriteResult(
        output_path=destination_path,
        backup=None,
        message=f"Saved verified copy to '{destination_path.name}'. Original file was left untouched.",
    )


def replace_original_file(
    plugin: SavePlugin,
    edited: ParsedSave,
    original_path: Path,
) -> SaveWriteResult:
    """Create & verify a backup, stage & verify temp file, then atomically replace original."""
    logger = get_app_logger()

    # Step 1 & 2: Create and verify backup beside the original file BEFORE writing anything.
    backup = create_verified_backup(original_path)

    tmp_path: Path | None = None
    try:
        # Step 3 & 4: Write to temp file, then parse & validate it with the same plugin.
        tmp_path = _stage_and_verify_temp_file(plugin, edited, original_path.parent)

        # Step 5: Atomically finalize the write only after verification passes.
        os.replace(tmp_path, original_path)
        tmp_path = None
    except OSError as exc:
        logger.warning("Replace Original OS error for %s: %s", original_path.name, exc)
        raise SaveStudioError(
            f"Could not replace '{original_path.name}' ({exc}). The original file was left untouched and your backup is at '{backup.backup_path}'."
        ) from exc
    except Exception as exc:
        logger.warning("Replace Original failed for %s: %s", original_path.name, exc)
        raise
    finally:
        if tmp_path is not None and tmp_path.exists():
            tmp_path.unlink(missing_ok=True)

    logger.info(
        "Replaced %s safely with verified backup %s",
        original_path.name,
        backup.backup_path.name,
    )
    return SaveWriteResult(
        output_path=original_path,
        backup=backup,
        message=f"Updated '{original_path.name}'. Verified backup saved at '{backup.backup_path.name}'.",
    )


def restore_latest_backup(
    session: OpenSaveSession, plugin_manager: PluginManager
) -> OpenSaveSession:
    """Restore the most recent backup for the open file and reload the session."""
    if not session.existing_backups:
        raise BackupError("No backup exists for this file.")
    latest = session.existing_backups[0]
    restore_backup(latest)
    return open_save_file(session.file_path, plugin_manager)


def format_change_summary(session: OpenSaveSession) -> str:
    """Render a human-readable before/after summary without private telemetry."""
    diffs = compute_diffs(session.original_save, session.working_save)
    lines = [
        "Open Save Studio — Change Summary",
        "==================================",
        f"File: {session.file_path.name}",
        f"Format: {session.working_save.format_name} (Version {session.working_save.format_version})",
        f"Plugin: {session.plugin.metadata.display_name} ({session.plugin.metadata.plugin_id})",
        f"Modified fields: {len(diffs)}",
        "",
    ]
    if not diffs:
        lines.append("No editable fields have changed from the opened save.")
    else:
        for diff in diffs:
            lines.append(f"- {diff.label} ({diff.key}):")
            lines.append(f"    Before: {diff.before!r}")
            lines.append(f"    After:  {diff.after!r}")
    lines.append("")
    return "\n".join(lines)


def export_change_summary(session: OpenSaveSession, destination_path: Path) -> Path:
    """Atomically write the human-readable change summary to destination_path."""
    summary_text = format_change_summary(session)
    tmp_path: Path | None = None
    try:
        destination_path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=destination_path.parent,
            prefix=".tmp_oss_summary_",
            suffix=".part",
            delete=False,
        ) as tmp_file:
            tmp_path = Path(tmp_file.name)
            tmp_file.write(summary_text.encode("utf-8"))
            tmp_file.flush()
            os.fsync(tmp_file.fileno())
        os.replace(tmp_path, destination_path)
        tmp_path = None
        return destination_path
    except OSError as exc:
        raise SaveStudioError(
            f"Could not export change summary to '{destination_path}': {exc}"
        ) from exc
    finally:
        if tmp_path is not None and tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
