import type { DetectionResult, SaveFormatPlugin } from '../core/types';
import { aethervaleTextPlugin } from './aethervaleTextPlugin';
import { aethervaleVaultPlugin } from './aethervaleVaultPlugin';

export const BUILTIN_PLUGINS: SaveFormatPlugin[] = [
  aethervaleTextPlugin,
  aethervaleVaultPlugin,
];

const CONFIDENCE_RANK: Record<DetectionResult['confidence'], number> = {
  High: 3,
  Medium: 2,
  Low: 1,
  Unsupported: 0,
};

export interface RegistryDetectionMatch {
  plugin: SaveFormatPlugin;
  detection: DetectionResult;
}

export function detectBestPlugin(
  fileName: string,
  bytes: Uint8Array,
  disabledPluginIds: Set<string> = new Set(),
  plugins: SaveFormatPlugin[] = BUILTIN_PLUGINS,
): RegistryDetectionMatch | null {
  const candidates: RegistryDetectionMatch[] = [];
  for (const plugin of plugins) {
    if (disabledPluginIds.has(plugin.metadata.id)) continue;
    const detection = plugin.detect(fileName, bytes);
    if (detection.matched && detection.confidence !== 'Unsupported') {
      candidates.push({ plugin, detection });
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => CONFIDENCE_RANK[b.detection.confidence] - CONFIDENCE_RANK[a.detection.confidence]);
  return candidates[0];
}
