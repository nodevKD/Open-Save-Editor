"""Session-scoped undo/redo history for Open Save Studio."""

from __future__ import annotations

from copy import deepcopy
from typing import Any


class EditHistory:
    """Tracks immutable value snapshots within a single editing session."""

    def __init__(self, initial_values: dict[str, Any], max_entries: int = 200) -> None:
        self._max_entries = max(2, max_entries)
        self._stack: list[dict[str, Any]] = [deepcopy(initial_values)]
        self._cursor: int = 0

    @property
    def current(self) -> dict[str, Any]:
        return deepcopy(self._stack[self._cursor])

    def can_undo(self) -> bool:
        return self._cursor > 0

    def can_redo(self) -> bool:
        return self._cursor < len(self._stack) - 1

    def push(self, values: dict[str, Any]) -> None:
        """Record a new snapshot if it differs from the current snapshot."""
        if values == self._stack[self._cursor]:
            return
        # Truncate redo branch once a new edit diverges.
        self._stack = self._stack[: self._cursor + 1]
        self._stack.append(deepcopy(values))
        if len(self._stack) > self._max_entries:
            overflow = len(self._stack) - self._max_entries
            self._stack = self._stack[overflow:]
        self._cursor = len(self._stack) - 1

    def undo(self) -> dict[str, Any] | None:
        if not self.can_undo():
            return None
        self._cursor -= 1
        return self.current

    def redo(self) -> dict[str, Any] | None:
        if not self.can_redo():
            return None
        self._cursor += 1
        return self.current

    def reset(self, initial_values: dict[str, Any]) -> None:
        self._stack = [deepcopy(initial_values)]
        self._cursor = 0
