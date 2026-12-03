import { base64ToBytes, bytesToBase64, computeSha256Hex } from './crypto';
import type { BackupRecord } from './types';

const BACKUP_STORAGE_KEY = 'open_save_studio_backups_v1';
const MAX_STORED_BACKUPS = 25;

export async function createBackupRecord(params: {
  fileName: string;
  pluginId: string;
  bytes: Uint8Array;
  note?: string;
  now?: Date;
}): Promise<BackupRecord> {
  const now = params.now ?? new Date();
  const sha256 = await computeSha256Hex(params.bytes);
  const copy = new Uint8Array(params.bytes.byteLength);
  copy.set(params.bytes);

  return {
    id: `bak-${now.getTime()}-${sha256.slice(0, 8)}`,
    fileName: params.fileName,
    pluginId: params.pluginId,
    createdAt: now.toISOString(),
    sizeBytes: copy.byteLength,
    sha256,
    base64Bytes: bytesToBase64(copy),
    note: params.note ?? 'Automatic pre-edit backup',
  };
}

export async function restoreFromBackup(
  backup: BackupRecord,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: string }> {
  try {
    const bytes = base64ToBytes(backup.base64Bytes);
    const actualHash = await computeSha256Hex(bytes);
    if (actualHash !== backup.sha256) {
      return {
        ok: false,
        error: `Backup integrity mismatch for "${backup.fileName}". Expected SHA-256 ${backup.sha256.slice(0, 12)}..., got ${actualHash.slice(0, 12)}...`,
      };
    }
    return { ok: true, bytes };
  } catch (err) {
    return {
      ok: false,
      error: `Failed to decode backup bytes: ${err instanceof Error ? err.message : 'Unknown error'}`,
    };
  }
}

export function loadPersistedBackups(): BackupRecord[] {
  if (typeof globalThis.localStorage === 'undefined') {
    return [];
  }
  try {
    const raw = globalThis.localStorage.getItem(BACKUP_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is BackupRecord =>
        Boolean(item && typeof item.id === 'string' && typeof item.sha256 === 'string' && typeof item.base64Bytes === 'string'),
    );
  } catch {
    return [];
  }
}

export function persistBackupList(backups: BackupRecord[]): void {
  if (typeof globalThis.localStorage === 'undefined') {
    return;
  }
  try {
    const trimmed = backups.slice(0, MAX_STORED_BACKUPS);
    globalThis.localStorage.setItem(BACKUP_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // If localStorage quota is exceeded, keep in-memory backups without crashing
  }
}
