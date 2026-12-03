"""Tests for the fictional OpenSave Demo 1 format plugin and file opening."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from app.file_workflow import MAX_CORE_FILE_BYTES, compute_diffs, open_save_file
from app.models import SaveParseError
from app.plugin_manager import PluginManager
from plugins.fictional_sample.plugin import MAX_DEMO_FILE_BYTES, OpenSaveDemo1Plugin


FIXTURE_PATH = Path(__file__).resolve().parent / "fixtures" / "sample_save.json"


class SamplePluginTests(unittest.TestCase):
    def setUp(self) -> None:
        self.plugin = OpenSaveDemo1Plugin()
        self.manager = PluginManager([self.plugin])

    def test_valid_fixture_detection_and_parse(self) -> None:
        raw = FIXTURE_PATH.read_bytes()
        detection = self.manager.detect_format("sample_save.json", raw)
        self.assertIsNotNone(detection)
        assert detection is not None
        self.assertEqual(detection.plugin.metadata.plugin_id, "fictional.opensave_demo_1")
        self.assertEqual(detection.match.confidence, "High")

        parsed = self.plugin.parse(raw)
        self.assertEqual(parsed.format_name, "OpenSave Demo 1")
        self.assertEqual(parsed.format_version, 1)
        self.assertEqual(parsed.values["player.name"], "Example")
        self.assertEqual(parsed.values["player.level"], 3)
        self.assertEqual(parsed.values["player.experience"], 120)
        self.assertEqual(parsed.values["inventory.coins"], 25)
        self.assertEqual(parsed.preserved_unknown, {})

    def test_non_json_extension_with_valid_header_has_medium_confidence(self) -> None:
        raw = FIXTURE_PATH.read_bytes()
        detection = self.manager.detect_format("sample_save.sav", raw)
        self.assertIsNotNone(detection)
        assert detection is not None
        self.assertEqual(detection.match.confidence, "Medium")

    def test_round_trip_preserves_unknown_fields(self) -> None:
        payload = {
            "format": "OpenSave Demo 1",
            "version": 1,
            "player": {
                "name": "Aria",
                "level": 7,
                "experience": 950,
                "mystery_rank": "S+",
            },
            "inventory": {
                "coins": 400,
                "relics": ["sunstone", "compass"],
            },
            "world_seed": 998877,
        }
        raw = json.dumps(payload).encode("utf-8")
        parsed = self.plugin.parse(raw)
        self.assertEqual(parsed.preserved_unknown["player"]["mystery_rank"], "S+")
        self.assertEqual(parsed.preserved_unknown["inventory"]["relics"], ["sunstone", "compass"])
        self.assertEqual(parsed.preserved_unknown["root"]["world_seed"], 998877)

        edited = parsed.clone()
        edited.values["inventory.coins"] = 750
        diffs = compute_diffs(parsed, edited)
        self.assertEqual(len(diffs), 1)
        self.assertEqual(diffs[0].key, "inventory.coins")
        self.assertEqual(diffs[0].before, 400)
        self.assertEqual(diffs[0].after, 750)

        serialized = self.plugin.serialize(edited)
        reparsed = self.plugin.parse(serialized)
        self.assertEqual(reparsed.values["inventory.coins"], 750)
        self.assertEqual(reparsed.preserved_unknown["player"]["mystery_rank"], "S+")
        self.assertEqual(reparsed.preserved_unknown["inventory"]["relics"], ["sunstone", "compass"])
        self.assertEqual(reparsed.preserved_unknown["root"]["world_seed"], 998877)

    def test_rejects_malformed_json_and_binary_input(self) -> None:
        for bad_bytes in (
            b"",
            b'{"format": "OpenSave Demo 1",',
            b"\xff\xfe\x00\x01binary",
            b"[1, 2, 3]",
            b'"just a string"',
        ):
            with self.subTest(bad_bytes=bad_bytes):
                with self.assertRaises(SaveParseError):
                    self.plugin.parse(bad_bytes)

    def test_rejects_unsupported_format_and_version(self) -> None:
        other_game = json.dumps({"format": "Some Real Game", "version": 1}).encode("utf-8")
        self.assertIsNone(self.manager.detect_format("real_save.json", other_game))

        with tempfile.TemporaryDirectory() as tmp_dir:
            unknown_path = Path(tmp_dir) / "real_save.json"
            unknown_path.write_bytes(other_game)
            with self.assertRaises(SaveParseError) as ctx:
                open_save_file(unknown_path, self.manager)
            self.assertIn("Unsupported format", str(ctx.exception))

        for bad_version in (2, 0, "1", True, False, None):
            payload = {
                "format": "OpenSave Demo 1",
                "version": bad_version,
                "player": {"name": "Example", "level": 1, "experience": 0},
                "inventory": {"coins": 0},
            }
            with self.subTest(bad_version=bad_version):
                with self.assertRaises(SaveParseError):
                    self.plugin.parse(json.dumps(payload).encode("utf-8"))

    def test_rejects_missing_sections_and_required_fields(self) -> None:
        cases = [
            {"format": "OpenSave Demo 1", "version": 1, "inventory": {"coins": 1}},
            {"format": "OpenSave Demo 1", "version": 1, "player": {"name": "A", "level": 1, "experience": 0}},
            {
                "format": "OpenSave Demo 1",
                "version": 1,
                "player": {"name": "A", "level": 1},
                "inventory": {"coins": 1},
            },
            {
                "format": "OpenSave Demo 1",
                "version": 1,
                "player": {"name": "A", "level": 1, "experience": 0},
                "inventory": {},
            },
            {
                "format": "OpenSave Demo 1",
                "version": 1,
                "player": [],
                "inventory": {"coins": 1},
            },
        ]
        for payload in cases:
            with self.subTest(payload=payload):
                with self.assertRaises(SaveParseError):
                    self.plugin.parse(json.dumps(payload).encode("utf-8"))

    def test_rejects_oversized_files(self) -> None:
        oversized_bytes = b"{" + (b" " * MAX_DEMO_FILE_BYTES) + b"}"
        match = self.plugin.detect("huge.json", oversized_bytes)
        self.assertFalse(match.matched)
        with self.assertRaises(SaveParseError):
            self.plugin.parse(oversized_bytes)

        with tempfile.TemporaryDirectory() as tmp_dir:
            huge_path = Path(tmp_dir) / "too_big.json"
            huge_path.write_bytes(b"x" * (MAX_CORE_FILE_BYTES + 1))
            with self.assertRaises(SaveParseError):
                open_save_file(huge_path, self.manager)


if __name__ == "__main__":
    unittest.main()
