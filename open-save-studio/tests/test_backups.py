"""Tests for timestamped backups, integrity checks, atomic Save As, and failure recovery."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from app.backup_manager import (
    BACKUP_DIR_NAME,
    compute_sha256,
    create_verified_backup,
    find_backups_for,
    restore_backup,
)
from app.file_workflow import (
    open_save_file,
    replace_original_file,
    restore_latest_backup,
    save_as_new_file,
)
from app.models import (
    BackupError,
    DetectionMatch,
    ParsedSave,
    PluginMetadata,
    SaveParseError,
    SaveStudioError,
    SaveValidationError,
)
from app.plugin_manager import PluginManager
from plugins.base import SavePlugin
from plugins.fictional_sample.plugin import OpenSaveDemo1Plugin


FIXTURE_PATH = Path(__file__).resolve().parent / "fixtures" / "sample_save.json"


class FailingReparsePlugin(SavePlugin):
    """Test double that fails re-parsing the staged temp file to verify cleanup."""

    def __init__(self, inner: SavePlugin, mode: str = "reparse") -> None:
        self._inner = inner
        self._mode = mode
        self._parse_calls = 0

    @property
    def metadata(self) -> PluginMetadata:
        return self._inner.metadata

    def detect(self, file_name: str, raw_bytes: bytes) -> DetectionMatch:
        return self._inner.detect(file_name, raw_bytes)

    def parse(self, raw_bytes: bytes) -> ParsedSave:
        self._parse_calls += 1
        if self._mode == "reparse":
            raise SaveParseError("Simulated staged temp file corruption.")
        return self._inner.parse(raw_bytes)

    def validate(self, parsed: ParsedSave) -> list[str]:
        return self._inner.validate(parsed)

    def serialize(self, parsed: ParsedSave) -> bytes:
        if self._mode == "oserror":
            raise OSError("Simulated disk I/O failure during serialization.")
        return self._inner.serialize(parsed)


class BackupAndWorkflowTests(unittest.TestCase):
    def setUp(self) -> None:
        self.plugin = OpenSaveDemo1Plugin()
        self.manager = PluginManager([self.plugin])

    def _copy_fixture(self, directory: Path, name: str = "sample_save.json") -> Path:
        dest = directory / name
        dest.write_bytes(FIXTURE_PATH.read_bytes())
        return dest

    def _list_temp_files(self, directory: Path) -> list[Path]:
        return [
            p for p in directory.iterdir() if p.name.startswith(".tmp_oss_") or p.name.startswith(".tmp_restore_")
        ]

    def test_create_find_and_restore_verified_backup(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            root = Path(tmp_dir)
            save_path = self._copy_fixture(root)
            original_bytes = save_path.read_bytes()

            backup = create_verified_backup(save_path)
            self.assertTrue(backup.backup_path.is_file())
            self.assertEqual(backup.backup_path.parent.name, BACKUP_DIR_NAME)
            self.assertEqual(backup.backup_path.read_bytes(), original_bytes)
            self.assertEqual(backup.sha256, compute_sha256(original_bytes))

            found = find_backups_for(save_path)
            self.assertEqual(len(found), 1)
            self.assertEqual(found[0].backup_path, backup.backup_path)

            # Mutate the original save and restore from verified backup.
            save_path.write_text('{"corrupted": true}', encoding="utf-8")
            restore_backup(backup)
            self.assertEqual(save_path.read_bytes(), original_bytes)
            self.assertEqual(self._list_temp_files(root), [])

    def test_restore_rejects_tampered_backup(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            root = Path(tmp_dir)
            save_path = self._copy_fixture(root)
            backup = create_verified_backup(save_path)

            save_path.write_text('{"current": 123}', encoding="utf-8")
            backup.backup_path.write_bytes(b"tampered bytes")

            with self.assertRaises(BackupError):
                restore_backup(backup)
            # Target file remains untouched when backup integrity check fails.
            self.assertEqual(save_path.read_text(encoding="utf-8"), '{"current": 123}')

    def test_save_as_leaves_original_untouched(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            root = Path(tmp_dir)
            orig_path = self._copy_fixture(root)
            orig_bytes = orig_path.read_bytes()
            dest_path = root / "sample_save.edited.json"

            session = open_save_file(orig_path, self.manager)
            session.working_save.values["player.level"] = 10
            session.working_save.values["inventory.coins"] = 500

            result = save_as_new_file(
                session.plugin,
                session.working_save,
                dest_path,
                original_path=orig_path,
            )
            self.assertEqual(result.output_path, dest_path)
            self.assertIsNone(result.backup)
            self.assertEqual(orig_path.read_bytes(), orig_bytes)
            self.assertEqual(self._list_temp_files(root), [])

            reopened = open_save_file(dest_path, self.manager)
            self.assertEqual(reopened.original_save.values["player.level"], 10)
            self.assertEqual(reopened.original_save.values["inventory.coins"], 500)

            # Refuse overwriting original via Save As.
            with self.assertRaises(SaveStudioError):
                save_as_new_file(
                    session.plugin,
                    session.working_save,
                    orig_path,
                    original_path=orig_path,
                )

    def test_replace_original_creates_backup_and_supports_restore(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            root = Path(tmp_dir)
            orig_path = self._copy_fixture(root)
            orig_bytes = orig_path.read_bytes()

            session = open_save_file(orig_path, self.manager)
            session.working_save.values["player.name"] = "UpdatedHero"
            session.working_save.values["player.level"] = 12

            result = replace_original_file(session.plugin, session.working_save, orig_path)
            self.assertIsNotNone(result.backup)
            assert result.backup is not None
            self.assertTrue(result.backup.backup_path.is_file())
            self.assertEqual(result.backup.backup_path.read_bytes(), orig_bytes)
            self.assertEqual(self._list_temp_files(root), [])

            updated = json.loads(orig_path.read_text(encoding="utf-8"))
            self.assertEqual(updated["player"]["name"], "UpdatedHero")
            self.assertEqual(updated["player"]["level"], 12)

            # Reload session and restore latest backup.
            session_after = open_save_file(orig_path, self.manager)
            self.assertEqual(len(session_after.existing_backups), 1)
            restored_session = restore_latest_backup(session_after, self.manager)
            self.assertEqual(orig_path.read_bytes(), orig_bytes)
            self.assertEqual(restored_session.original_save.values["player.name"], "Example")
            self.assertEqual(restored_session.original_save.values["player.level"], 3)

    def test_failed_validation_or_staged_reparse_cleans_temp_files_and_keeps_original(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            root = Path(tmp_dir)
            orig_path = self._copy_fixture(root)
            orig_bytes = orig_path.read_bytes()

            session = open_save_file(orig_path, self.manager)
            bad_edit = session.working_save.clone()
            bad_edit.values["inventory.coins"] = -99

            with self.assertRaises(SaveValidationError):
                replace_original_file(self.plugin, bad_edit, orig_path)
            self.assertEqual(orig_path.read_bytes(), orig_bytes)
            self.assertEqual(self._list_temp_files(root), [])

            # Failure during temp-file re-parse must delete temp file and leave original untouched.
            failing_reparse = FailingReparsePlugin(self.plugin, mode="reparse")
            with self.assertRaises(SaveParseError):
                replace_original_file(failing_reparse, session.working_save, orig_path)
            self.assertEqual(orig_path.read_bytes(), orig_bytes)
            self.assertEqual(self._list_temp_files(root), [])

            # Failure during Save As temp serialization must leave no destination or temp files.
            dest_path = root / "should_not_exist.json"
            failing_io = FailingReparsePlugin(self.plugin, mode="oserror")
            with self.assertRaises(SaveStudioError):
                save_as_new_file(failing_io, session.working_save, dest_path, original_path=orig_path)
            self.assertFalse(dest_path.exists())
            self.assertEqual(orig_path.read_bytes(), orig_bytes)
            self.assertEqual(self._list_temp_files(root), [])


if __name__ == "__main__":
    unittest.main()
