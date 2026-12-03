"""Starter template for authoring a new Open Save Studio plugin."""

from __future__ import annotations

from app.models import (
    DetectionMatch,
    FieldSchema,
    ParsedSave,
    PluginMetadata,
    SaveParseError,
)
from plugins.base import SavePlugin


class TemplateGamePlugin(SavePlugin):
    """Copy this class to plugins/<your_game>/plugin.py and customize it."""

    _metadata = PluginMetadata(
        plugin_id="author.game_format_v1",
        display_name="Example Game Plugin",
        format_name="Example Game Save",
        supported_versions=(1,),
        platform_limitations="Describe supported platforms and known version limits.",
        file_extensions=(".sav",),
        is_fictional_sample=False,
    )

    @property
    def metadata(self) -> PluginMetadata:
        return self._metadata

    def detect(self, file_name: str, raw_bytes: bytes) -> DetectionMatch:
        # Check documented extension and magic header bytes safely.
        return DetectionMatch(
            matched=False,
            confidence="Unsupported",
            reason="Replace with documented header checks.",
        )

    def parse(self, raw_bytes: bytes) -> ParsedSave:
        raise SaveParseError("Template plugin is not implemented yet.")

    def validate(self, parsed: ParsedSave) -> list[str]:
        return ["Template plugin validation is not implemented yet."]

    def serialize(self, parsed: ParsedSave) -> bytes:
        raise NotImplementedError("Template plugin serialization is not implemented yet.")
