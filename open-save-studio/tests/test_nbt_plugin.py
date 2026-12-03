"""Tests for Java Edition Big-Endian NBT plugin, codecs, zip-bomb & depth guards."""

from __future__ import annotations

import gzip
import struct
import tempfile
import unittest
import zlib
from pathlib import Path

from app.codecs import safe_gzip_compress, safe_gzip_decompress, safe_zlib_decompress
from app.file_workflow import open_save_file, replace_original_file, save_as_new_file
from app.models import SaveParseError, SaveValidationError
from app.plugin_manager import PluginManager
from plugins.nbt_java.nbt_codec import (
    MAX_NBT_DEPTH,
    TAG_BYTE,
    TAG_BYTE_ARRAY,
    TAG_COMPOUND,
    TAG_DOUBLE,
    TAG_END,
    TAG_FLOAT,
    TAG_INT,
    TAG_INT_ARRAY,
    TAG_LIST,
    TAG_LONG,
    TAG_LONG_ARRAY,
    TAG_SHORT,
    TAG_STRING,
    NbtDocument,
    NbtNode,
    decode_nbt_bytes,
    encode_nbt_bytes,
)
from plugins.nbt_java.plugin import JavaNbtPlugin


def _build_sample_level_dat_doc(compression: str = "gzip") -> NbtDocument:
    nested_player = NbtNode(
        TAG_COMPOUND,
        [
            ("Health", NbtNode(TAG_FLOAT, 20.0)),
            ("Dimension", NbtNode(TAG_INT, 0)),
            ("Pos", NbtNode(TAG_LIST, [NbtNode(TAG_DOUBLE, 12.5), NbtNode(TAG_DOUBLE, 64.0)], list_elem_id=TAG_DOUBLE)),
        ],
    )
    data_compound = NbtNode(
        TAG_COMPOUND,
        [
            ("LevelName", NbtNode(TAG_STRING, "Mabox Survival")),
            ("GameType", NbtNode(TAG_INT, 0)),
            ("Difficulty", NbtNode(TAG_BYTE, 2)),
            ("hardcore", NbtNode(TAG_BYTE, 0)),
            ("allowCommands", NbtNode(TAG_BYTE, 1)),
            ("raining", NbtNode(TAG_BYTE, 0)),
            ("thundering", NbtNode(TAG_BYTE, 0)),
            ("Time", NbtNode(TAG_LONG, 5_000_000_123)),
            ("DayTime", NbtNode(TAG_LONG, 6000)),
            ("CustomShort", NbtNode(TAG_SHORT, -320)),
            ("ByteFlags", NbtNode(TAG_BYTE_ARRAY, [1, -2, 3])),
            ("TileIds", NbtNode(TAG_INT_ARRAY, [100, 200, 300])),
            ("SeedChunks", NbtNode(TAG_LONG_ARRAY, [2**50, -(2**50)])),
            ("Player", nested_player),
        ],
    )
    return NbtDocument(
        root_name="",
        root=NbtNode(TAG_COMPOUND, [("Data", data_compound)]),
        compression=compression,
    )


class JavaNbtPluginTests(unittest.TestCase):
    def setUp(self) -> None:
        self.plugin = JavaNbtPlugin()
        self.manager = PluginManager()

    def test_detect_parse_edit_and_preserve_complex_tags_gzip(self) -> None:
        doc = _build_sample_level_dat_doc("gzip")
        raw_bytes = safe_gzip_compress(encode_nbt_bytes(doc))

        match = self.manager.detect_format("level.dat", raw_bytes)
        self.assertIsNotNone(match)
        assert match is not None
        self.assertEqual(match.plugin.metadata.plugin_id, "open_spec.minecraft_java_nbt")
        self.assertEqual(match.match.confidence, "High")

        parsed = self.plugin.parse(raw_bytes)
        self.assertEqual(parsed.values["Data.LevelName"], "Mabox Survival")
        self.assertEqual(parsed.values["Data.GameType"], 0)
        self.assertEqual(parsed.values["Data.Time"], 5_000_000_123)
        self.assertIn("Data.Player", parsed.preserved_unknown["nbt_preserved"])
        self.assertIn("Data.SeedChunks", parsed.preserved_unknown["nbt_preserved"])

        edited = parsed.clone()
        edited.values["Data.LevelName"] = "Creative Testing"
        edited.values["Data.GameType"] = 1
        edited.values["Data.Time"] = 9_000_000_999

        with tempfile.TemporaryDirectory() as tmp_dir:
            root = Path(tmp_dir)
            orig = root / "level.dat"
            orig.write_bytes(raw_bytes)
            dest = root / "level.edited.dat"

            save_as_new_file(self.plugin, edited, dest, original_path=orig)
            reopened = open_save_file(dest, self.manager)
            self.assertEqual(reopened.original_save.values["Data.LevelName"], "Creative Testing")
            self.assertEqual(reopened.original_save.values["Data.GameType"], 1)
            self.assertEqual(reopened.original_save.values["Data.Time"], 9_000_000_999)

            # Verify complex nested/array tags were preserved losslessly.
            reloaded_doc: NbtDocument = reopened.original_save.preserved_unknown["_nbt_doc"]
            data_entries = dict(reloaded_doc.root.value[0][1].value)
            self.assertEqual(data_entries["CustomShort"].value, -320)
            self.assertEqual(data_entries["ByteFlags"].value, [1, -2, 3])
            self.assertEqual(data_entries["TileIds"].value, [100, 200, 300])
            self.assertEqual(data_entries["SeedChunks"].value, [2**50, -(2**50)])
            self.assertEqual(dict(data_entries["Player"].value)["Dimension"].value, 0)

    def test_zlib_and_uncompressed_nbt_round_trip(self) -> None:
        for mode in ("zlib", "raw"):
            with self.subTest(mode=mode):
                doc = _build_sample_level_dat_doc(mode)
                raw_nbt = encode_nbt_bytes(doc)
                container_bytes = zlib.compress(raw_nbt) if mode == "zlib" else raw_nbt
                parsed = self.plugin.parse(container_bytes)
                parsed.values["Data.Difficulty"] = 3
                out_bytes = self.plugin.serialize(parsed)
                reparsed = self.plugin.parse(out_bytes)
                self.assertEqual(reparsed.values["Data.Difficulty"], 3)

    def test_rejects_bedrock_little_endian_header(self) -> None:
        # Bedrock level.dat begins with 8-byte little-endian version + payload size before 0x0A.
        fake_bedrock = struct.pack("<II", 10, 128) + b"\x0a\x00\x00\x00"
        match = self.plugin.detect("level.dat", fake_bedrock)
        self.assertFalse(match.matched)
        with self.assertRaises(SaveParseError):
            self.plugin.parse(fake_bedrock)

    def test_rejects_decompression_bomb_gzip_and_zlib(self) -> None:
        huge_zeros = b"\x00" * (2 * 1024 * 1024)
        gz_bomb = gzip.compress(huge_zeros)
        zlib_bomb = zlib.compress(huge_zeros)

        with self.assertRaises(SaveParseError):
            safe_gzip_decompress(gz_bomb, max_output_bytes=512 * 1024)
        with self.assertRaises(SaveParseError):
            safe_zlib_decompress(zlib_bomb, max_output_bytes=512 * 1024)

    def test_rejects_excessive_nbt_recursion_depth(self) -> None:
        # Build nested TAG_Compounds deeper than MAX_NBT_DEPTH without triggering Python recursion.
        payload = bytearray()
        depth = MAX_NBT_DEPTH + 5
        for i in range(depth):
            payload.extend(struct.pack(">BH", TAG_COMPOUND, 1))
            payload.extend(b"a")
        payload.extend(bytes([TAG_END]) * depth)

        with self.assertRaises(SaveParseError):
            decode_nbt_bytes(bytes(payload), "raw")

    def test_rejects_invalid_types_and_bounds(self) -> None:
        doc = _build_sample_level_dat_doc("gzip")
        raw_bytes = safe_gzip_compress(encode_nbt_bytes(doc))
        parsed = self.plugin.parse(raw_bytes)

        bad_cases = [
            ("Data.GameType", True),
            ("Data.GameType", 99),
            ("Data.Difficulty", -1),
            ("Data.hardcore", 2),
            ("Data.LevelName", ""),
            ("Data.Time", 2**63),
        ]
        for key, bad_val in bad_cases:
            with self.subTest(key=key, bad_val=bad_val):
                edited = parsed.clone()
                edited.values[key] = bad_val
                self.assertTrue(self.plugin.validate(edited))
                with self.assertRaises(SaveValidationError):
                    self.plugin.serialize(edited)

    def test_replace_original_nbt_creates_backup_and_preserves_container(self) -> None:
        doc = _build_sample_level_dat_doc("gzip")
        raw_bytes = safe_gzip_compress(encode_nbt_bytes(doc))

        with tempfile.TemporaryDirectory() as tmp_dir:
            path = Path(tmp_dir) / "level.dat"
            path.write_bytes(raw_bytes)
            session = open_save_file(path, self.manager)
            session.working_save.values["Data.raining"] = 1
            result = replace_original_file(session.plugin, session.working_save, path)
            self.assertIsNotNone(result.backup)
            reopened = open_save_file(path, self.manager)
            self.assertEqual(reopened.original_save.values["Data.raining"], 1)


if __name__ == "__main__":
    unittest.main()
