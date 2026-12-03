"""Isolated format plugin contract for Open Save Studio."""

from __future__ import annotations

from abc import ABC, abstractmethod

from app.models import DetectionMatch, ParsedSave, PluginMetadata


class SavePlugin(ABC):
    """Base interface that every isolated save-format plugin must implement.

    Plugins receive only raw file bytes and a filename string. They must never
    perform network requests, execute save contents, or access unrelated files.
    """

    @property
    @abstractmethod
    def metadata(self) -> PluginMetadata:
        """Return static metadata declaring the plugin's exact support scope."""

    @abstractmethod
    def detect(self, file_name: str, raw_bytes: bytes) -> DetectionMatch:
        """Inspect safe indicators (extension, magic header, markers) to score a match."""

    @abstractmethod
    def parse(self, raw_bytes: bytes) -> ParsedSave:
        """Parse raw bytes into a validated ParsedSave or raise SaveParseError."""

    @abstractmethod
    def validate(self, parsed: ParsedSave) -> list[str]:
        """Return a list of plain-language validation errors (empty when valid)."""

    @abstractmethod
    def serialize(self, parsed: ParsedSave) -> bytes:
        """Serialize validated ParsedSave back into output bytes."""
