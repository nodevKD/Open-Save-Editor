import React from 'react';
import { Download, RotateCcw, ShieldCheck, Trash2, X } from 'lucide-react';
import type { BackupRecord } from '../core/types';
import { base64ToBytes } from '../core/crypto';

interface BackupDrawerProps {
  isOpen: boolean;
  backups: BackupRecord[];
  onClose: () => void;
  onRestore: (backup: BackupRecord) => void;
  onDelete: (backupId: string) => void;
}

export const BackupDrawer: React.FC<BackupDrawerProps> = ({
  isOpen,
  backups,
  onClose,
  onRestore,
  onDelete,
}) => {
  if (!isOpen) return null;

  const handleDownloadBackup = (backup: BackupRecord) => {
    const bytes = base64ToBytes(backup.base64Bytes);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${backup.fileName}.${backup.id}.bak`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-drawer-title"
    >
      <div className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="backup-drawer-title" className="font-display text-lg font-semibold text-slate-900">
              Timestamped Backups
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Automatic SHA-256 verified snapshots created before editing. Stored locally in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close backups panel"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {backups.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center">
              <p className="text-sm font-medium text-slate-900">No backups created yet</p>
              <p className="mt-1 text-xs text-slate-600">
                Open a supported save file and confirm editing to automatically capture a timestamped backup.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
              {backups.map((bak) => (
                <li key={bak.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{bak.fileName}</p>
                      <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                        {new Date(bak.createdAt).toLocaleString()} · {bak.sizeBytes.toLocaleString()} bytes
                      </p>
                      <p className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-slate-500">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                        <span className="truncate">SHA-256: {bak.sha256.slice(0, 20)}...</span>
                      </p>
                      <p className="mt-1 text-xs text-slate-600">{bak.note}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onRestore(bak)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restore Original Backup
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadBackup(bak)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download .bak
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(bak.id)}
                      aria-label={`Delete backup for ${bak.fileName}`}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
