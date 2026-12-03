"""Plugin registry, enable/disable management, and safe format detection."""

from __future__ import annotations

from dataclasses import dataclass

from app.models import DetectionMatch, PluginMetadata
from plugins.base import SavePlugin
from plugins.fictional_sample.plugin import OpenSaveDemo1Plugin
from plugins.nbt_java.plugin import JavaNbtPlugin


CONFIDENCE_RANK = {
    "High": 3,
    "Medium": 2,
    "Low": 1,
    "Unsupported": 0,
}


@dataclass(frozen=True)
class PluginDetectionResult:
    """Pairs a matched plugin with its detection confidence and reason."""

    plugin: SavePlugin
    match: DetectionMatch


class PluginManager:
    """Manages registered format plugins and isolates detection calls."""

    def __init__(self, plugins: list[SavePlugin] | None = None) -> None:
        self._plugins: list[SavePlugin] = (
            list(plugins)
            if plugins is not None
            else [OpenSaveDemo1Plugin(), JavaNbtPlugin()]
        )
        self._disabled_ids: set[str] = set()

    def list_plugins(self) -> list[PluginMetadata]:
        """Return metadata for every registered plugin."""
        return [p.metadata for p in self._plugins]

    def disable_plugin(self, plugin_id: str) -> None:
        """Disable a plugin by ID so detect_format skips it cleanly."""
        self._disabled_ids.add(plugin_id)

    def enable_plugin(self, plugin_id: str) -> None:
        """Re-enable a previously disabled plugin."""
        self._disabled_ids.discard(plugin_id)

    def is_enabled(self, plugin_id: str) -> bool:
        """Return True if plugin_id is currently enabled."""
        return plugin_id not in self._disabled_ids

    def get_by_id(self, plugin_id: str) -> SavePlugin | None:
        """Look up a registered plugin by its stable identifier."""
        for plugin in self._plugins:
            if plugin.metadata.plugin_id == plugin_id:
                return plugin
        return None

    def detect_format(
        self, file_name: str, raw_bytes: bytes
    ) -> PluginDetectionResult | None:
        """Ask enabled plugins to identify raw_bytes using safe indicators only."""
        matches: list[PluginDetectionResult] = []
        for plugin in self._plugins:
            if not self.is_enabled(plugin.metadata.plugin_id):
                continue
            try:
                match = plugin.detect(file_name, raw_bytes)
            except Exception:
                continue
            if match.matched and match.confidence != "Unsupported":
                matches.append(PluginDetectionResult(plugin=plugin, match=match))

        if not matches:
            return None

        matches.sort(
            key=lambda item: CONFIDENCE_RANK.get(item.match.confidence, 0),
            reverse=True,
        )
        return matches[0]
