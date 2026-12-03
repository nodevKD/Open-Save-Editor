"""Tests for strict type validation, bounds checking, and filename sanitization."""

from __future__ import annotations

import json
import unittest

from app.models import SaveParseError, SaveValidationError
from app.validation import (
    is_strict_int,
    sanitize_filename,
    validate_nonnegative_int,
    validate_string_field,
)
from plugins.fictional_sample.plugin import OpenSaveDemo1Plugin


def _make_save_bytes(
    *,
    name: object = "Example",
    level: object = 3,
    experience: object = 120,
    coins: object = 25,
) -> bytes:
    return json.dumps(
        {
            "format": "OpenSave Demo 1",
            "version": 1,
            "player": {
                "name": name,
                "level": level,
                "experience": experience,
            },
            "inventory": {
                "coins": coins,
            },
        }
    ).encode("utf-8")


class ValidationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.plugin = OpenSaveDemo1Plugin()

    def test_is_strict_int_rejects_booleans_and_non_ints(self) -> None:
        self.assertTrue(is_strict_int(0))
        self.assertTrue(is_strict_int(42))
        self.assertFalse(is_strict_int(True))
        self.assertFalse(is_strict_int(False))
        self.assertFalse(is_strict_int(3.0))
        self.assertFalse(is_strict_int("3"))
        self.assertFalse(is_strict_int(None))

    def test_validate_nonnegative_int_rules(self) -> None:
        self.assertEqual(validate_nonnegative_int(0, "Coins"), [])
        self.assertEqual(validate_nonnegative_int(999, "Level", max_value=999), [])

        self.assertTrue(validate_nonnegative_int(True, "Coins"))
        self.assertTrue(validate_nonnegative_int(False, "Level"))
        self.assertTrue(validate_nonnegative_int(-1, "Coins"))
        self.assertTrue(validate_nonnegative_int(1000, "Level", max_value=999))
        self.assertTrue(validate_nonnegative_int(1.5, "Experience"))
        self.assertTrue(validate_nonnegative_int("10", "Coins"))

    def test_validate_string_field_rules(self) -> None:
        self.assertEqual(validate_string_field("Player_1", "Player Name"), [])
        self.assertTrue(validate_string_field("", "Player Name"))
        self.assertTrue(validate_string_field("   ", "Player Name"))
        self.assertTrue(validate_string_field("Bad\nName", "Player Name"))
        self.assertTrue(validate_string_field("Bad\x00Name", "Player Name"))
        self.assertTrue(validate_string_field("X" * 33, "Player Name", max_length=32))
        self.assertTrue(validate_string_field(123, "Player Name"))

    def test_plugin_rejects_boolean_as_integer_in_all_numeric_fields(self) -> None:
        for kwargs in (
            {"level": True},
            {"level": False},
            {"experience": True},
            {"experience": False},
            {"coins": True},
            {"coins": False},
        ):
            with self.subTest(kwargs=kwargs):
                with self.assertRaises(SaveParseError):
                    self.plugin.parse(_make_save_bytes(**kwargs))

        parsed = self.plugin.parse(_make_save_bytes())
        for field_key in ("player.level", "player.experience", "inventory.coins"):
            edited = parsed.clone()
            edited.values[field_key] = True
            errors = self.plugin.validate(edited)
            self.assertTrue(errors)
            with self.assertRaises(SaveValidationError):
                self.plugin.serialize(edited)

    def test_plugin_rejects_out_of_range_and_bad_string_edits(self) -> None:
        parsed = self.plugin.parse(_make_save_bytes())

        invalid_cases = [
            ("player.name", ""),
            ("player.name", "   "),
            ("player.name", "A" * 33),
            ("player.name", "Line\nBreak"),
            ("player.level", -1),
            ("player.level", 1000),
            ("player.experience", -5),
            ("player.experience", 1_000_000_001),
            ("inventory.coins", -1),
            ("inventory.coins", 1_000_000_001),
        ]
        for key, bad_val in invalid_cases:
            with self.subTest(key=key, bad_val=bad_val):
                edited = parsed.clone()
                edited.values[key] = bad_val
                self.assertTrue(self.plugin.validate(edited))
                with self.assertRaises(SaveValidationError):
                    self.plugin.serialize(edited)

    def test_sanitize_filename(self) -> None:
        self.assertEqual(sanitize_filename("../../evil/my save!.json"), "my_save_.json")
        self.assertEqual(sanitize_filename("..."), "edited_save.json")
        self.assertEqual(sanitize_filename("", fallback="save"), "save")


if __name__ == "__main__":
    unittest.main()
