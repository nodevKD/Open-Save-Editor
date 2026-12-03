"""Shared validation and filename sanitization helpers."""

from __future__ import annotations

import re
from typing import Any


DEFAULT_MAX_STRING_LENGTH = 32
DEFAULT_MAX_INT_VALUE = 1_000_000_000


def is_strict_int(value: Any) -> bool:
    """Return True only for integers, explicitly rejecting booleans."""
    return isinstance(value, int) and not isinstance(value, bool)


def validate_nonnegative_int(
    value: Any,
    field_label: str,
    min_value: int = 0,
    max_value: int = DEFAULT_MAX_INT_VALUE,
) -> list[str]:
    """Validate that a field is a non-boolean integer within [min_value, max_value]."""
    errors: list[str] = []
    if not is_strict_int(value):
        if isinstance(value, bool):
            errors.append(
                f"{field_label} must be a whole number, not a boolean ({value})."
            )
        else:
            errors.append(
                f"{field_label} must be a whole number (got {type(value).__name__})."
            )
        return errors

    if value < min_value:
        errors.append(f"{field_label} must be at least {min_value} (got {value}).")
    if value > max_value:
        errors.append(
            f"{field_label} must not exceed {max_value:,} (got {value:,})."
        )
    return errors


def validate_string_field(
    value: Any,
    field_label: str,
    min_length: int = 1,
    max_length: int = DEFAULT_MAX_STRING_LENGTH,
) -> list[str]:
    """Validate that a field is a safe, bounded string without control characters."""
    errors: list[str] = []
    if not isinstance(value, str):
        errors.append(
            f"{field_label} must be text (got {type(value).__name__})."
        )
        return errors

    if any(ord(ch) < 32 for ch in value):
        errors.append(f"{field_label} cannot contain line breaks or control characters.")

    stripped = value.strip()
    if len(stripped) < min_length:
        errors.append(f"{field_label} cannot be empty.")
    if len(value) > max_length:
        errors.append(
            f"{field_label} must be {max_length} characters or fewer (currently {len(value)})."
        )
    return errors


def sanitize_filename(raw_name: str, fallback: str = "edited_save.json") -> str:
    """Strip path separators and unsafe filename characters."""
    base = raw_name.replace("\\", "/").split("/")[-1].strip()
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base)
    cleaned = cleaned.strip("._")
    if not cleaned:
        return fallback
    return cleaned[:120]


def parse_int_input(raw: Any) -> Any:
    """Convert clean integer text like '42' or '-5' into int; otherwise keep raw for validation."""
    if is_strict_int(raw):
        return raw
    if isinstance(raw, bool):
        return raw
    if isinstance(raw, str):
        text = raw.strip()
        if re.fullmatch(r"[+-]?[0-9]+", text):
            try:
                return int(text, 10)
            except ValueError:
                return raw
    return raw
