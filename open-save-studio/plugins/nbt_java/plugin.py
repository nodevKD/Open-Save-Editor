"""Openly documented Minecraft Java Edition NBT (.dat / .nbt) plugin."""

from __future__ import annotations

import copy
import zlib
from typing import Any

from app.codecs import (
    DEFAULT_MAX_DECOMPRESSED_BYTES,
    is_gzip_stream,
    is_zlib_stream,
    safe_gzip_compress,
    safe_gzip_decompress,
    safe_zlib_decompress,
)
from app.models import (
    DetectionMatch,
    FieldSchema,
    ParsedSave,
    PluginMetadata,
    SaveParseError,
    SaveValidationError,
)
from app.validation import (
    is_strict_int,
    validate_nonnegative_int,
    validate_string_field,
)
from plugins.base import SavePlugin
from plugins.nbt_java.nbt_codec import (
    TAG_BYTE,
    TAG_COMPOUND,
    TAG_INT,
    TAG_LONG,
    TAG_NAMES,
    TAG_SHORT,
    TAG_STRING,
    NbtDocument,
    NbtNode,
    decode_nbt_bytes,
    encode_nbt_bytes,
)


FORMAT_NAME = "Minecraft Java NBT"
MAX_NBT_FILE_BYTES = 5 * 1024 * 1024

# Documented Java Edition level.dat Data compound fields.
DOCUMENTED_LEVEL_DAT_FIELDS: list[tuple[str, int, str, str, int, int]] = [
    ("LevelName", TAG_STRING, "World Name", "Display name of the world in Java Edition.", 0, 64),
    ("GameType", TAG_INT, "Game Mode", "0=Survival, 1=Creative, 2=Adventure, 3=Spectator.", 0, 3),
    ("Difficulty", TAG_BYTE, "Difficulty", "0=Peaceful, 1=Easy, 2=Normal, 3=Hard.", 0, 3),
    ("hardcore", TAG_BYTE, "Hardcore Mode", "0=Off, 1=On (permanent death in Java Edition).", 0, 1),
    ("allowCommands", TAG_BYTE, "Allow Commands", "0=Off, 1=On (enables slash commands/cheats).", 0, 1),
    ("raining", TAG_BYTE, "Raining", "0=Clear weather, 1=Raining.", 0, 1),
    ("thundering", TAG_BYTE, "Thundering", "0=No thunder, 1=Thunderstorm.", 0, 1),
    ("Time", TAG_LONG, "World Age (ticks)", "Total elapsed game ticks since world creation.", 0, 2**63 - 1),
    ("DayTime", TAG_LONG, "Time of Day (ticks)", "Current daylight cycle tick counter.", 0, 2**63 - 1),
]

INT_TAG_RANGES = {
    TAG_BYTE: (-128, 127),
    TAG_SHORT: (-32768, 32767),
    TAG_INT: (-(2**31), 2**31 - 1),
    TAG_LONG: (-(2**63), 2**63 - 1),
}


def _decompress_container(raw_bytes: bytes) -> tuple[bytes, str]:
    if is_gzip_stream(raw_bytes):
        return safe_gzip_decompress(raw_bytes, DEFAULT_MAX_DECOMPRESSED_BYTES), "gzip"
    if is_zlib_stream(raw_bytes):
        return safe_zlib_decompress(raw_bytes, DEFAULT_MAX_DECOMPRESSED_BYTES), "zlib"
    return raw_bytes, "raw"


def _find_compound_child(compound: NbtNode, key: str) -> NbtNode | None:
    if compound.tag_id != TAG_COMPOUND:
        return None
    for child_name, child_node in compound.value:
        if child_name == key:
            return child_node
    return None


def _summarize_node(node: NbtNode) -> str:
    tag_label = TAG_NAMES.get(node.tag_id, f"Tag({node.tag_id})")
    if node.tag_id == TAG_COMPOUND:
        return f"<{tag_label}: {len(node.value)} entries preserved>"
    if node.tag_id in (7, 9, 11, 12):
        return f"<{tag_label}: {len(node.value)} items preserved>"
    return f"{node.value!r} ({tag_label})"


class JavaNbtPlugin(SavePlugin):
    """Plugin for big-endian Minecraft Java Edition NBT files (.dat / .nbt)."""

    _metadata = PluginMetadata(
        plugin_id="open_spec.minecraft_java_nbt",
        display_name="Java Edition NBT (.dat / .nbt)",
        format_name=FORMAT_NAME,
        supported_versions=(19133,),
        platform_limitations=(
            "Big-Endian Java Edition NBT only (GZIP, zlib, or uncompressed). "
            "Bedrock Edition Little-Endian level.dat and .mca region files are unsupported."
        ),
        file_extensions=(".dat", ".nbt"),
        is_fictional_sample=False,
    )

    @property
    def metadata(self) -> PluginMetadata:
        return self._metadata

    def detect(self, file_name: str, raw_bytes: bytes) -> DetectionMatch:
        if not raw_bytes or len(raw_bytes) > MAX_NBT_FILE_BYTES:
            return DetectionMatch(
                matched=False,
                confidence="Unsupported",
                reason="File is empty or exceeds the 5 MB NBT size limit.",
            )

        try:
            payload, compression = _decompress_container(raw_bytes)
        except SaveParseError:
            return DetectionMatch(
                matched=False,
                confidence="Unsupported",
                reason="Compressed stream failed safe GZIP/zlib decompression.",
            )

        # Big-Endian NBT root always starts with 0x0A (TAG_Compound) + 2-byte name len.
        if len(payload) < 4 or payload[0] != TAG_COMPOUND:
            return DetectionMatch(
                matched=False,
                confidence="Unsupported",
                reason="Does not begin with a Big-Endian NBT TAG_Compound header.",
            )

        try:
            doc = decode_nbt_bytes(payload, compression)
        except SaveParseError:
            return DetectionMatch(
                matched=False,
                confidence="Unsupported",
                reason="Header resembled NBT, but binary tag tree did not validate cleanly.",
            )

        has_nbt_ext = file_name.lower().endswith((".dat", ".nbt"))
        confidence = "High" if has_nbt_ext else "Medium"
        data_node = _find_compound_child(doc.root, "Data")
        detail = "Java level.dat Data compound" if data_node and data_node.tag_id == TAG_COMPOUND else "Java NBT tree"
        return DetectionMatch(
            matched=True,
            confidence=confidence,
            reason=f"Verified Big-Endian {detail} ({compression} container).",
        )

    def parse(self, raw_bytes: bytes) -> ParsedSave:
        if not raw_bytes:
            raise SaveParseError("The selected file is empty (0 bytes).")
        if len(raw_bytes) > MAX_NBT_FILE_BYTES:
            raise SaveParseError(
                f"File size ({len(raw_bytes):,} bytes) exceeds the 5 MB safety limit."
            )

        payload, compression = _decompress_container(raw_bytes)
        doc = decode_nbt_bytes(payload, compression)

        schemas: list[FieldSchema] = []
        values: dict[str, Any] = {}
        tag_types: dict[str, int] = {}
        preserved_display: dict[str, str] = {}

        data_node = _find_compound_child(doc.root, "Data")
        if data_node is not None and data_node.tag_id == TAG_COMPOUND:
            documented_by_name = {item[0]: item for item in DOCUMENTED_LEVEL_DAT_FIELDS}
            for child_name, child_node in data_node.value:
                spec = documented_by_name.get(child_name)
                if spec is not None and child_node.tag_id == spec[1]:
                    _, tag_id, label, desc, min_val, max_val = spec
                    key = f"Data.{child_name}"
                    if tag_id == TAG_STRING:
                        schemas.append(
                            FieldSchema(
                                key=key,
                                label=label,
                                section="World Data",
                                field_type="str",
                                description=desc,
                                max_length=max_val,
                            )
                        )
                    else:
                        schemas.append(
                            FieldSchema(
                                key=key,
                                label=label,
                                section="World Data",
                                field_type="int",
                                description=desc,
                                min_value=min_val,
                                max_value=max_val,
                            )
                        )
                    values[key] = child_node.value
                    tag_types[key] = tag_id
                else:
                    preserved_display[f"Data.{child_name}"] = _summarize_node(child_node)

            for root_key, root_child in doc.root.value:
                if root_key != "Data":
                    preserved_display[root_key] = _summarize_node(root_child)
        else:
            # General Java NBT file: expose safe top-level primitive tags, preserve complex trees.
            for root_key, root_child in doc.root.value:
                if root_child.tag_id == TAG_STRING:
                    schemas.append(
                        FieldSchema(
                            key=root_key,
                            label=root_key,
                            section="Root NBT",
                            field_type="str",
                            description="UTF-8 NBT TAG_String (read/write safe).",
                            max_length=256,
                        )
                    )
                    values[root_key] = root_child.value
                    tag_types[root_key] = TAG_STRING
                elif root_child.tag_id in INT_TAG_RANGES:
                    lo, hi = INT_TAG_RANGES[root_child.tag_id]
                    tag_name = TAG_NAMES[root_child.tag_id]
                    schemas.append(
                        FieldSchema(
                            key=root_key,
                            label=root_key,
                            section="Root NBT",
                            field_type="int",
                            description=f"{tag_name} ({lo:,} to {hi:,}).",
                            min_value=lo,
                            max_value=hi,
                        )
                    )
                    values[root_key] = root_child.value
                    tag_types[root_key] = root_child.tag_id
                else:
                    preserved_display[root_key] = _summarize_node(root_child)

        preserved_unknown: dict[str, Any] = {
            "_nbt_doc": doc,
            "_tag_types": tag_types,
            "container": {"compression": compression, "root_name": doc.root_name or "(unnamed)"},
        }
        if preserved_display:
            preserved_unknown["nbt_preserved"] = preserved_display

        parsed = ParsedSave(
            plugin_id=self._metadata.plugin_id,
            format_name=FORMAT_NAME,
            format_version=19133,
            schemas=schemas,
            values=values,
            preserved_unknown=preserved_unknown,
        )
        errors = self.validate(parsed)
        if errors:
            raise SaveParseError(" ".join(errors))
        return parsed

    def validate(self, parsed: ParsedSave) -> list[str]:
        errors: list[str] = []
        if "_nbt_doc" not in parsed.preserved_unknown:
            errors.append("Internal NBT structure is missing; cannot validate safely.")
            return errors

        schema_map = {s.key: s for s in parsed.schemas}
        tag_types: dict[str, int] = parsed.preserved_unknown.get("_tag_types", {})

        for key, schema in schema_map.items():
            val = parsed.values.get(key)
            tag_id = tag_types.get(key)
            if schema.field_type == "str":
                errors.extend(
                    validate_string_field(
                        val,
                        schema.label,
                        min_length=1,
                        max_length=schema.max_length,
                    )
                )
            else:
                if not is_strict_int(val):
                    errors.append(
                        f"{schema.label} must be a whole number (got {type(val).__name__})."
                    )
                    continue
                if tag_id in INT_TAG_RANGES:
                    t_lo, t_hi = INT_TAG_RANGES[tag_id]
                    if val < t_lo or val > t_hi:
                        errors.append(
                            f"{schema.label} exceeds {TAG_NAMES[tag_id]} bounds ({t_lo:,}..{t_hi:,})."
                        )
                        continue
                errors.extend(
                    validate_nonnegative_int(
                        val,
                        schema.label,
                        min_value=schema.min_value,
                        max_value=schema.max_value,
                    )
                )
        return errors

    def serialize(self, parsed: ParsedSave) -> bytes:
        errors = self.validate(parsed)
        if errors:
            raise SaveValidationError("Cannot serialize invalid NBT save: " + " ".join(errors))

        doc: NbtDocument = copy.deepcopy(parsed.preserved_unknown["_nbt_doc"])
        data_node = _find_compound_child(doc.root, "Data")

        for key, new_val in parsed.values.items():
            if key.startswith("Data.") and data_node is not None:
                target_name = key[len("Data.") :]
                for child_name, child_node in data_node.value:
                    if child_name == target_name:
                        child_node.value = new_val
                        break
            else:
                for child_name, child_node in doc.root.value:
                    if child_name == key:
                        child_node.value = new_val
                        break

        raw_nbt = encode_nbt_bytes(doc)
        if doc.compression == "gzip":
            return safe_gzip_compress(raw_nbt)
        if doc.compression == "zlib":
            return zlib.compress(raw_nbt, level=6)
        return raw_nbt
