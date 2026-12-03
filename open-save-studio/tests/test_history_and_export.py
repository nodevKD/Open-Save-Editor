"""Tests for session Undo/Redo history, plugin toggling, int parsing, and summary export."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from app.file_workflow import (
    export_change_summary,
    format_change_summary,
    open_save_file,
)
from app.history import EditHistory
from app.plugin_manager import PluginManager
from app.validation import parse_int_input


FIXTURE_PATH = Path(__file__).resolve().parent / "fixtures" / "sample_save.json"


class HistoryAndExportTests(unittest.TestCase):
    def test_edit_history_undo_redo_and_branch_truncation(self) -> None:
        initial = {"player.level": 3, "inventory.coins": 25}
        history = EditHistory(initial)

        self.assertFalse(history.can_undo())
        self.assertFalse(history.can_redo())

        history.push({"player.level": 5, "inventory.coins": 25})
        history.push({"player.level": 5, "inventory.coins": 100})
        self.assertTrue(history.can_undo())
        self.assertFalse(history.can_redo())

        step_back = history.undo()
        self.assertEqual(step_back, {"player.level": 5, "inventory.coins": 25})
        self.assertTrue(history.can_redo())

        # New edit after undo discards the old redo branch.
        history.push({"player.level": 9, "inventory.coins": 25})
        self.assertFalse(history.can_redo())
        self.assertIsNone(history.redo())

        self.assertEqual(history.undo(), {"player.level": 5, "inventory.coins": 25})
        self.assertEqual(history.undo(), initial)
        self.assertIsNone(history.undo())
        self.assertEqual(history.redo(), {"player.level": 5, "inventory.coins": 25})

    def test_plugin_enable_disable_toggle(self) -> None:
        manager = PluginManager()
        raw = FIXTURE_PATH.read_bytes()
        self.assertIsNotNone(manager.detect_format("sample_save.json", raw))

        manager.disable_plugin("fictional.opensave_demo_1")
        self.assertFalse(manager.is_enabled("fictional.opensave_demo_1"))
        self.assertIsNone(manager.detect_format("sample_save.json", raw))

        manager.enable_plugin("fictional.opensave_demo_1")
        self.assertTrue(manager.is_enabled("fictional.opensave_demo_1"))
        self.assertIsNotNone(manager.detect_format("sample_save.json", raw))

    def test_parse_int_input(self) -> None:
        self.assertEqual(parse_int_input("42"), 42)
        self.assertEqual(parse_int_input(" -120 "), -120)
        self.assertIs(parse_int_input(True), True)
        self.assertEqual(parse_int_input("12.5"), "12.5")
        self.assertEqual(parse_int_input("not_a_number"), "not_a_number")

    def test_format_and_export_change_summary(self) -> None:
        manager = PluginManager()
        with tempfile.TemporaryDirectory() as tmp_dir:
            root = Path(tmp_dir)
            save_path = root / "sample_save.json"
            save_path.write_bytes(FIXTURE_PATH.read_bytes())

            session = open_save_file(save_path, manager)
            session.working_save.values["player.name"] = "MaboxPlayer"
            session.working_save.values["inventory.coins"] = 777

            text = format_change_summary(session)
            self.assertIn("Modified fields: 2", text)
            self.assertIn("Before: 'Example'", text)
            self.assertIn("After:  'MaboxPlayer'", text)
            self.assertIn("Before: 25", text)
            self.assertIn("After:  777", text)

            summary_path = root / "summary.txt"
            export_change_summary(session, summary_path)
            self.assertEqual(summary_path.read_text(encoding="utf-8"), text)
            self.assertEqual(
                [p for p in root.iterdir() if p.name.startswith(".tmp_oss_")],
                [],
            )


if __name__ == "__main__":
    unittest.main()
