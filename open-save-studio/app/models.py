"""Core data structures for Open Save Studio."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal


ConfidenceLevel = Literal["High", "Medium", "Low", "Unsupported"]
FieldType = Literal["str", "int"]


class SaveStudioError(Exception):
    """Base exception for safe, user-facing Open Save Studio errors."""


class SaveParseError(SaveStudioError):
    """Raised when a save file cannot be parsed safely."""


class SaveValidationError(SaveStudioError):
    """Raised when edited save data fails plugin validation."""


class BackupError(SaveStudioError):
    """Raised when backup creation, verification, or restoration fails."""


@dataclass(frozen=True)
class PluginMetadata:
    """Declares what a plugin supports and its documented boundaries."""

    plugin_id: str
    display_name: str
    format_name: str
    supported_versions: tuple[int, ...]
    platform_limitations: str
    file_extensions: tuple[str, ...]
    is_fictional_sample: bool = False


@dataclass(frozen=True)
class DetectionMatch:
    """Result of asking a plugin whether it recognizes a file."""

    matched: bool
    confidence: ConfidenceLevel
    reason: str


@dataclass(frozen=True)
class FieldSchema:
    """Describes an editable or read-only save field for the UI."""

    key: str
    label: str
    section: str
    field_type: FieldType
    description: str
    min_value: int = 0
    max_value: int = 1_000_000_000
    max_length: int = 64
    read_only: bool = False


@dataclass
class ParsedSave:
    """Structured representation returned by a format plugin."""

    plugin_id: str
    format_name: str
    format_version: int
    schemas: list[FieldSchema]
    values: dict[str, Any]
    preserved_unknown: dict[str, Any] = field(default_factory=dict)

    def clone(self) -> ParsedSave:
        """Create an independent copy so editing never mutates the baseline snapshot."""
        return ParsedSave(
            plugin_id=self.plugin_id,
            format_name=self.format_name,
            format_version=self.format_version,
            schemas=list(self.schemas),
            values=dict(self.values),
            preserved_unknown=_deep_copy_json_safe(self.preserved_unknown),
        )


def _deep_copy_json_safe(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {k: _deep_copy_json_safe(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_deep_copy_json_safe(v) for v in obj]
    return obj


@dataclass(frozen=True)
class FieldDiff:
    """Represents a single before/after change for previewing."""

    key: str
    label: str
    before: Any
    after: Any


@dataclass(frozen=True)
class BackupInfo:
    """Metadata for a verified timestamped backup on disk."""

    backup_path: Path
    original_path: Path
    sha256: str
    size_bytes: int
    created_at: str
