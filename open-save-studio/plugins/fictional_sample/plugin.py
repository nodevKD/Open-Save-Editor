"""Fictional sample format plugin: OpenSave Demo 1."""

from __future__ import annotations

import json
from typing import Any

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


FORMAT_NAME = "OpenSave Demo 1"
SUPPORTED_VERSION = 1
MAX_DEMO_FILE_BYTES = 1_048_576  # 1 MB

SCHEMA_DEFINITIONS: list[FieldSchema] = [
    FieldSchema(
        key="player.name",
        label="Player Name",
        section="Player",
        field_type="str",
        description="Character display name (1 to 32 characters, single line).",
        max_length=32,
    ),
    FieldSchema(
        key="player.level",
        label="Player Level",
        section="Player",
        field_type="int",
        description="Whole-number progression level (0 to 999).",
        min_value=0,
        max_value=999,
    ),
    FieldSchema(
        key="player.experience",
        label="Experience Points",
        section="Player",
        field_type="int",
        description="Cumulative experience points (0 to 1,000,000,000).",
        min_value=0,
        max_value=1_000_000_000,
    ),
    FieldSchema(
        key="inventory.coins",
        label="Coins",
        section="Inventory",
        field_type="int",
        description="Carried coins in inventory (0 to 1,000,000,000).",
        min_value=0,
        max_value=1_000_000_000,
    ),
]


class OpenSaveDemo1Plugin(SavePlugin):
    """Plugin for the fictional, openly documented 'OpenSave Demo 1' JSON format."""

    _metadata = PluginMetadata(
        plugin_id="fictional.opensave_demo_1",
        display_name="OpenSave Demo 1 Sample Plugin",
        format_name=FORMAT_NAME,
        supported_versions=(SUPPORTED_VERSION,),
        platform_limitations=(
            "Fictional demonstration format only (JSON). Does not support real commercial games."
        ),
        file_extensions=(".json",),
        is_fictional_sample=True,
    )

    @property
    def metadata(self) -> PluginMetadata:
        return self._metadata

    def detect(self, file_name: str, raw_bytes: bytes) -> DetectionMatch:
        if not raw_bytes or len(raw_bytes) > MAX_DEMO_FILE_BYTES:
            return DetectionMatch(
                matched=False,
                confidence="Unsupported",
                reason="File is empty or exceeds the 1 MB limit for OpenSave Demo 1.",
            )

        has_json_ext = file_name.lower().endswith(".json")
        try:
            text = raw_bytes.decode("utf-8")
            obj = json.loads(text)
        except (UnicodeDecodeError, json.JSONDecodeError):
            return DetectionMatch(
                matched=False,
                confidence="Unsupported",
                reason="File is not valid UTF-8 JSON.",
            )

        if not isinstance(obj, dict):
            return DetectionMatch(
                matched=False,
                confidence="Unsupported",
                reason="JSON root is not an object.",
            )

        if obj.get("format") != FORMAT_NAME:
            return DetectionMatch(
                matched=False,
                confidence="Unsupported",
                reason='JSON does not declare "format": "OpenSave Demo 1".',
            )

        confidence = "High" if has_json_ext else "Medium"
        ext_note = "and .json extension " if has_json_ext else "(non-.json extension) "
        return DetectionMatch(
            matched=True,
            confidence=confidence,
            reason=f'Matched documented "format": "{FORMAT_NAME}" marker {ext_note}in JSON header.',
        )

    def parse(self, raw_bytes: bytes) -> ParsedSave:
        if not raw_bytes:
            raise SaveParseError("The selected file is empty (0 bytes).")
        if len(raw_bytes) > MAX_DEMO_FILE_BYTES:
            raise SaveParseError(
                f"File size ({len(raw_bytes):,} bytes) exceeds the 1 MB limit for OpenSave Demo 1."
            )

        try:
            text = raw_bytes.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise SaveParseError(
                "This file contains non-UTF-8 bytes and cannot be read as OpenSave Demo 1 JSON."
            ) from exc

        try:
            data = json.loads(text)
        except json.JSONDecodeError as exc:
            raise SaveParseError(
                f"Malformed JSON near line {exc.lineno}, column {exc.colno}: {exc.msg}."
            ) from exc

        if not isinstance(data, dict):
            raise SaveParseError(
                "Invalid OpenSave Demo 1 structure: top-level JSON value must be an object."
            )

        fmt = data.get("format")
        if fmt != FORMAT_NAME:
            raise SaveParseError(
                f'Unsupported format marker: expected "{FORMAT_NAME}", found {fmt!r}.'
            )

        version = data.get("version")
        if not is_strict_int(version) or version != SUPPORTED_VERSION:
            raise SaveParseError(
                f"Unsupported OpenSave Demo 1 version: expected integer {SUPPORTED_VERSION}, got {version!r}."
            )

        player = data.get("player")
        if not isinstance(player, dict):
            raise SaveParseError(
                'Missing or invalid "player" section: expected a JSON object.'
            )

        inventory = data.get("inventory")
        if not isinstance(inventory, dict):
            raise SaveParseError(
                'Missing or invalid "inventory" section: expected a JSON object.'
            )

        missing: list[str] = []
        for required_key in ("name", "level", "experience"):
            if required_key not in player:
                missing.append(f"player.{required_key}")
        if "coins" not in inventory:
            missing.append("inventory.coins")
        if missing:
            raise SaveParseError(
                f"Missing required field(s): {', '.join(missing)}."
            )

        preserved_root = {
            k: v
            for k, v in data.items()
            if k not in ("format", "version", "player", "inventory")
        }
        preserved_player = {
            k: v
            for k, v in player.items()
            if k not in ("name", "level", "experience")
        }
        preserved_inventory = {
            k: v for k, v in inventory.items() if k != "coins"
        }

        preserved_unknown: dict[str, Any] = {}
        if preserved_root:
            preserved_unknown["root"] = preserved_root
        if preserved_player:
            preserved_unknown["player"] = preserved_player
        if preserved_inventory:
            preserved_unknown["inventory"] = preserved_inventory

        parsed = ParsedSave(
            plugin_id=self._metadata.plugin_id,
            format_name=FORMAT_NAME,
            format_version=SUPPORTED_VERSION,
            schemas=list(SCHEMA_DEFINITIONS),
            values={
                "player.name": player["name"],
                "player.level": player["level"],
                "player.experience": player["experience"],
                "inventory.coins": inventory["coins"],
            },
            preserved_unknown=preserved_unknown,
        )

        errors = self.validate(parsed)
        if errors:
            raise SaveParseError(" ".join(errors))

        return parsed

    def validate(self, parsed: ParsedSave) -> list[str]:
        errors: list[str] = []
        if parsed.format_name != FORMAT_NAME:
            errors.append(f'Format must equal "{FORMAT_NAME}".')
        if not is_strict_int(parsed.format_version) or parsed.format_version != SUPPORTED_VERSION:
            errors.append(f"Version must be {SUPPORTED_VERSION}.")

        values = parsed.values
        errors.extend(
            validate_string_field(values.get("player.name"), "Player Name", min_length=1, max_length=32)
        )
        errors.extend(
            validate_nonnegative_int(values.get("player.level"), "Player Level", min_value=0, max_value=999)
        )
        errors.extend(
            validate_nonnegative_int(
                values.get("player.experience"),
                "Experience Points",
                min_value=0,
                max_value=1_000_000_000,
            )
        )
        errors.extend(
            validate_nonnegative_int(
                values.get("inventory.coins"),
                "Coins",
                min_value=0,
                max_value=1_000_000_000,
            )
        )
        return errors

    def serialize(self, parsed: ParsedSave) -> bytes:
        errors = self.validate(parsed)
        if errors:
            raise SaveValidationError("Cannot serialize invalid save data: " + " ".join(errors))

        player_obj: dict[str, Any] = {
            "name": parsed.values["player.name"],
            "level": parsed.values["player.level"],
            "experience": parsed.values["player.experience"],
        }
        for k, v in parsed.preserved_unknown.get("player", {}).items():
            player_obj[k] = v

        inventory_obj: dict[str, Any] = {
            "coins": parsed.values["inventory.coins"],
        }
        for k, v in parsed.preserved_unknown.get("inventory", {}).items():
            inventory_obj[k] = v

        root_obj: dict[str, Any] = {
            "format": FORMAT_NAME,
            "version": SUPPORTED_VERSION,
            "player": player_obj,
            "inventory": inventory_obj,
        }
        for k, v in parsed.preserved_unknown.get("root", {}).items():
            root_obj[k] = v

        text = json.dumps(root_obj, indent=2, ensure_ascii=False) + "\n"
        return text.encode("utf-8")
