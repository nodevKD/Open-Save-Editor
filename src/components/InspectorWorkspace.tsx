import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Eye,
  FileCode2,
  FolderOpen,
  HelpCircle,
  History,
  KeyRound,
  Lock,
  Redo2,
  Search,
  ShieldAlert,
  ShieldCheck,
  Undo2,
  Upload,
} from 'lucide-react';
import { formatHexPreview } from '../core/safety';
import type {
  DetectionResult,
  EditLogEntry,
  FieldValue,
  IntegrityCheckResult,
  SaveField,
  SaveFormatPlugin,
  ValidationIssue,
} from '../core/types';
import { SAMPLE_SAVES, type SampleSaveDefinition } from '../plugins/sampleFiles';

export interface FolderEntrySummary {
  name: string;
  sizeBytes: number;
  pluginName: string | null;
  confidence: DetectionResult['confidence'];
  bytes: Uint8Array;
}

interface InspectorWorkspaceProps {
  fileName: string | null;
  fileBytes: Uint8Array | null;
  folderEntries: FolderEntrySummary[];
  matchedPlugin: SaveFormatPlugin | null;
  detection: DetectionResult | null;
  parseError: string | null;
  needsPassphrase: boolean;
  isLoadingFile: boolean;
  isEditConfirmed: boolean;
  fields: SaveField[];
  originalFields: SaveField[];
  issues: ValidationIssue[];
  editLog: EditLogEntry[];
  canUndo: boolean;
  canRedo: boolean;
  backupCount: number;
  integrityStatus: IntegrityCheckResult | null;
  statusBanner: { kind: 'info' | 'success' | 'error'; text: string } | null;
  onSelectFile: () => void;
  onSelectFolder: () => void;
  onDropFile: (file: File) => void;
  onLoadFolderEntry: (entry: FolderEntrySummary) => void;
  onLoadSample: (sample: SampleSaveDefinition) => void;
  onUnlockVault: (passphrase: string) => void;
  onConfirmEditing: () => void;
  onFieldChange: (fieldId: string, nextValue: FieldValue) => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenPreview: () => void;
  onOpenBackups: () => void;
  onCheckIntegrityNow: () => void;
}

export const InspectorWorkspace: React.FC<InspectorWorkspaceProps> = ({
  fileName,
  fileBytes,
  folderEntries,
  matchedPlugin,
  detection,
  parseError,
  needsPassphrase,
  isLoadingFile,
  isEditConfirmed,
  fields,
  originalFields,
  issues,
  editLog,
  canUndo,
  canRedo,
  backupCount,
  integrityStatus,
  statusBanner,
  onSelectFile,
  onSelectFolder,
  onDropFile,
  onLoadFolderEntry,
  onLoadSample,
  onUnlockVault,
  onConfirmEditing,
  onFieldChange,
  onUndo,
  onRedo,
  onOpenPreview,
  onOpenBackups,
  onCheckIntegrityNow,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [passphraseInput, setPassphraseInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sectionFilter, setSectionFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'modified' | 'issues' | 'unknown'>('all');
  const [showEditLog, setShowEditLog] = useState(false);

  const originalMap = useMemo(
    () => new Map(originalFields.map((f) => [f.id, f.value])),
    [originalFields],
  );

  const issuesByField = useMemo(() => {
    const map = new Map<string, ValidationIssue[]>();
    for (const issue of issues) {
      const list = map.get(issue.fieldId) ?? [];
      list.push(issue);
      map.set(issue.fieldId, list);
    }
    return map;
  }, [issues]);

  const sections = useMemo(() => {
    const set = new Set(fields.map((f) => f.section));
    return ['All', ...Array.from(set)];
  }, [fields]);

  const modifiedCount = useMemo(
    () => fields.filter((f) => originalMap.get(f.id) !== f.value).length,
    [fields, originalMap],
  );

  const filteredFields = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return fields.filter((field) => {
      if (sectionFilter !== 'All' && field.section !== sectionFilter) return false;
      if (statusFilter === 'modified' && originalMap.get(field.id) === field.value) return false;
      if (statusFilter === 'issues' && !issuesByField.has(field.id)) return false;
      if (statusFilter === 'unknown' && !field.unknownMeaning) return false;
      if (!q) return true;
      return (
        field.label.toLowerCase().includes(q) ||
        field.key.toLowerCase().includes(q) ||
        field.section.toLowerCase().includes(q) ||
        field.description.toLowerCase().includes(q) ||
        String(field.value).toLowerCase().includes(q)
      );
    });
  }, [fields, searchQuery, sectionFilter, statusFilter, originalMap, issuesByField]);

  const hexRows = useMemo(
    () => (fileBytes ? formatHexPreview(fileBytes, 256) : []),
    [fileBytes],
  );

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {statusBanner && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
            statusBanner.kind === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : statusBanner.kind === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-slate-200 bg-white text-slate-800'
          }`}
        >
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* File Intake & Sample Selector */}
      <section aria-labelledby="intake-heading" className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 id="intake-heading" className="font-display text-xl font-bold tracking-tight text-slate-900">
              Local Save File Inspector
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">
              Inspect files locally with automatic SHA-256 backups before editing. Only verified format plugins can modify values; unknown formats remain safely read-only.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenBackups}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <Archive className="h-4 w-4 text-slate-600" />
              Backups ({backupCount})
            </button>
            <button
              type="button"
              onClick={onSelectFolder}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <FolderOpen className="h-4 w-4 text-slate-600" />
              Choose Folder
            </button>
            <button
              type="button"
              onClick={onSelectFile}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <Upload className="h-4 w-4" />
              Choose Save File
            </button>
          </div>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) onDropFile(dropped);
          }}
          className={`mt-4 rounded-lg border border-dashed px-4 py-4 transition-colors ${
            isDragging ? 'border-blue-500 bg-blue-50/50' : 'border-slate-300 bg-slate-50/60'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-600">
              Drag and drop a local save file here (max 10 MB, 100% offline processing), or load a fictional test fixture:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {SAMPLE_SAVES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => onLoadSample(sample)}
                  title={sample.description}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:border-blue-400 hover:bg-blue-50/40 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {folderEntries.length > 0 && (
          <div className="mt-4 border-t border-slate-200 pt-4">
            <h2 className="text-xs font-semibold text-slate-700">
              Folder Contents ({folderEntries.length} files scanned locally)
            </h2>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {folderEntries.map((entry) => (
                <button
                  key={entry.name}
                  type="button"
                  onClick={() => onLoadFolderEntry(entry)}
                  className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                    fileName === entry.name
                      ? 'border-blue-500 bg-blue-50/60'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate font-medium text-slate-900">{entry.name}</p>
                    <p className="truncate text-[11px] text-slate-500">
                      {entry.pluginName ?? 'Unsupported format'} · {entry.confidence}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                    {entry.sizeBytes.toLocaleString()} B
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {isLoadingFile && (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          Reading and verifying file bytes locally...
        </div>
      )}

      {/* Empty State */}
      {!isLoadingFile && !fileName && (
        <section className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <FileCode2 className="mx-auto h-9 w-9 text-slate-400" />
          <h2 className="mt-3 font-display text-lg font-semibold text-slate-900">
            No save file loaded
          </h2>
          <p className="mx-auto mt-1 max-w-lg text-sm text-slate-600">
            Select a local save file or load one of the fictional Aethervale Chronicle sample fixtures above to inspect
            detected format indicators, test validation, and try the backup-first editor.
          </p>
        </section>
      )}

      {/* Loaded File Detection & Confirmation Banner */}
      {!isLoadingFile && fileName && detection && (
        <section
          aria-labelledby="detection-heading"
          className="rounded-xl border border-slate-200 bg-white p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="font-mono font-semibold text-slate-900">{fileName}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{fileBytes?.byteLength.toLocaleString() ?? 0} bytes</span>
                <span aria-hidden="true">·</span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    detection.confidence === 'High'
                      ? 'text-emerald-700'
                      : detection.confidence === 'Medium' || detection.confidence === 'Low'
                        ? 'text-amber-700'
                        : 'text-red-700'
                  }`}
                >
                  {detection.confidence === 'High' ? (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5" />
                  )}
                  Confidence: {detection.confidence}
                </span>
              </div>

              <h2 id="detection-heading" className="font-display text-lg font-semibold text-slate-900">
                {matchedPlugin
                  ? `${matchedPlugin.metadata.gameTitle} — ${matchedPlugin.metadata.formatName}`
                  : 'Unsupported Save Format'}
              </h2>

              <p className="text-sm text-slate-600">{detection.reason}</p>

              {matchedPlugin && (
                <p className="text-xs text-slate-500">
                  Plugin: <span className="font-medium text-slate-700">{matchedPlugin.metadata.name}</span>
                  <span aria-hidden="true"> · </span>
                  Platform: {matchedPlugin.metadata.platform}
                  {detection.indicators.length > 0 && (
                    <>
                      <span aria-hidden="true"> · </span>
                      Matched indicators: {detection.indicators.join(', ')}
                    </>
                  )}
                </p>
              )}
            </div>

            {matchedPlugin && !parseError && !needsPassphrase && fields.length > 0 && (
              <div className="flex flex-wrap items-center gap-2.5">
                {!isEditConfirmed ? (
                  <button
                    type="button"
                    onClick={onConfirmEditing}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Confirm &amp; Enable Editing
                  </button>
                ) : (
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Edit Mode Active (Backup Saved)</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Encrypted Archive Passphrase Gate */}
          {needsPassphrase && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onUnlockVault(passphraseInput);
              }}
              className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4"
            >
              <div className="flex items-start gap-2.5">
                <KeyRound className="mt-0.5 h-4 w-4 text-slate-700 shrink-0" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-slate-900">
                    Encrypted Archive Detected — Local Unlock Required
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Decryption runs 100% locally in your browser using PBKDF2-SHA256 + AES-256-GCM. Passphrases never leave your device.
                    {fileName === 'aethervale_vault_slot2.avvault' && (
                      <> Sample fixture passphrase: <code className="rounded bg-slate-200 px-1 py-0.5 font-mono text-slate-900">aethervale-demo-key</code></>
                    )}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <label htmlFor="vault-passphrase" className="sr-only">
                      Archive passphrase
                    </label>
                    <input
                      id="vault-passphrase"
                      type="password"
                      value={passphraseInput}
                      onChange={(e) => setPassphraseInput(e.target.value)}
                      placeholder="Enter archive passphrase"
                      className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                    >
                      Decrypt Archive Locally
                    </button>
                  </div>
                  {parseError && (
                    <p className="mt-2 text-xs font-medium text-red-700">{parseError}</p>
                  )}
                </div>
              </div>
            </form>
          )}

          {/* Non-passphrase Parse Error or Unsupported View */}
          {!needsPassphrase && (parseError || !matchedPlugin) && (
            <div className="mt-4 space-y-4">
              <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 text-red-700 shrink-0" />
                  <div>
                    <p className="font-semibold">
                      {matchedPlugin ? 'Could not safely parse this file' : 'Format is not supported for editing'}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed">
                      {parseError ??
                        'No enabled plugin recognizes this file format with verified documentation. To protect your save data, Open Save Studio does not guess unknown binary structures.'}
                    </p>
                  </div>
                </div>
              </div>

              {hexRows.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-800">
                      Read-Only Hex &amp; ASCII Header Preview (First 256 Bytes)
                    </h3>
                    <span className="text-[11px] text-slate-500">Safe static inspection only</span>
                  </div>
                  <div className="overflow-x-auto font-mono text-xs leading-6 text-slate-800">
                    {hexRows.map((row) => (
                      <div key={row.offset} className="flex gap-4 whitespace-pre tabular-nums">
                        <span className="text-slate-400">{row.offset}</span>
                        <span>{row.hex}</span>
                        <span className="text-slate-600">|{row.ascii}|</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Main Field Inspector & Editor */}
      {!isLoadingFile && matchedPlugin && fields.length > 0 && !parseError && !needsPassphrase && (
        <section aria-labelledby="fields-heading" className="rounded-xl border border-slate-200 bg-white">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
            <div className="flex flex-wrap items-center gap-3">
              <h2 id="fields-heading" className="font-display text-base font-semibold text-slate-900">
                {isEditConfirmed ? 'Save Fields (Edit Mode)' : 'Save Fields (Read-Only Inspection)'}
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {fields.length} fields · {modifiedCount} modified
                {errorCount > 0 && <span className="font-semibold text-red-700"> · {errorCount} errors</span>}
                {warningCount > 0 && <span className="font-semibold text-amber-700"> · {warningCount} warnings</span>}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isEditConfirmed ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                  <Eye className="h-3.5 w-3.5" />
                  Read-only until you confirm editing above
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onUndo}
                    disabled={!canUndo}
                    title="Undo (Ctrl+Z)"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={onRedo}
                    disabled={!canRedo}
                    title="Redo (Ctrl+Shift+Z)"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Redo2 className="h-3.5 w-3.5" />
                    Redo
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEditLog((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <History className="h-3.5 w-3.5" />
                    Edit Log ({editLog.length})
                  </button>
                  <button
                    type="button"
                    onClick={onCheckIntegrityNow}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Verify Integrity
                  </button>
                  <button
                    type="button"
                    onClick={onOpenPreview}
                    className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                  >
                    Preview &amp; Save Changes
                  </button>
                </>
              )}
            </div>
          </div>

          {integrityStatus && (
            <div
              className={`border-b px-5 py-2.5 text-xs ${
                integrityStatus.valid
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              <strong>Integrity Check:</strong> {integrityStatus.summary}
            </div>
          )}

          {/* Search & Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/60 px-5 py-3">
            <div className="relative min-w-[240px] flex-1 max-w-md">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <label htmlFor="field-search" className="sr-only">
                Search save fields
              </label>
              <input
                id="field-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search fields by label, key, or description..."
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1" role="group" aria-label="Filter by section">
                {sections.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setSectionFilter(sec)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      sectionFilter === sec
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {sec}
                  </button>
                ))}
              </div>

              <label htmlFor="status-filter" className="sr-only">
                Filter by field state
              </label>
              <select
                id="status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
              >
                <option value="all">All states</option>
                <option value="modified">Modified only</option>
                <option value="issues">Warnings &amp; errors</option>
                <option value="unknown">Unknown meaning</option>
              </select>
            </div>
          </div>

          {/* Local Edit Log Drawer */}
          {showEditLog && (
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
              <h3 className="text-xs font-semibold text-slate-800">
                Local Session Edit Log (No personal data or telemetry)
              </h3>
              {editLog.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">No edits recorded in this session yet.</p>
              ) : (
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto font-mono text-[11px] text-slate-700 tabular-nums">
                  {editLog.map((entry) => (
                    <li key={entry.id}>
                      {new Date(entry.timestamp).toLocaleTimeString()} · {entry.fieldLabel}:{' '}
                      <span className="text-slate-500">{String(entry.oldValue)}</span> →{' '}
                      <span className="font-semibold text-blue-700">{String(entry.newValue)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Field Rows */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-5 py-3">Field &amp; Documentation</th>
                  <th className="px-5 py-3">Section · Type</th>
                  <th className="px-5 py-3">Valid Range</th>
                  <th className="px-5 py-3 w-72">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredFields.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-sm text-slate-500">
                      No fields match your current search or filter.
                    </td>
                  </tr>
                ) : (
                  filteredFields.map((field) => {
                    const fieldIssues = issuesByField.get(field.id) ?? [];
                    const origValue = originalMap.get(field.id);
                    const isModified = origValue !== field.value;
                    const disabled = !isEditConfirmed || Boolean(field.readOnly) || Boolean(field.unknownMeaning);

                    return (
                      <tr key={field.id} className={isModified ? 'bg-blue-50/30' : 'hover:bg-slate-50/70'}>
                        <td className="px-5 py-3.5 align-top">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-slate-900">{field.label}</span>
                            {isModified && (
                              <span className="text-[11px] font-semibold text-blue-700">
                                (Edited from {String(origValue)})
                              </span>
                            )}
                            {field.unknownMeaning && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800">
                                <HelpCircle className="h-3.5 w-3.5" />
                                Unknown meaning
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500">{field.id}</p>
                          <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-600">
                            {field.description}
                          </p>
                          {fieldIssues.map((issue, idx) => (
                            <p
                              key={idx}
                              role="alert"
                              className={`mt-1.5 flex items-center gap-1.5 text-xs font-medium ${
                                issue.severity === 'error' ? 'text-red-700' : 'text-amber-800'
                              }`}
                            >
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              <span>{issue.message}</span>
                            </p>
                          ))}
                        </td>

                        <td className="px-5 py-3.5 align-top text-xs text-slate-600 whitespace-nowrap">
                          {field.section} · <span className="font-mono">{field.type}</span>
                        </td>

                        <td className="px-5 py-3.5 align-top font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {field.min !== undefined || field.max !== undefined ? (
                            <div>
                              <span>
                                {field.min ?? '−∞'} to {field.max?.toLocaleString() ?? '∞'}
                                {field.unit ? ` ${field.unit}` : ''}
                              </span>
                              {field.recommendedMax !== undefined && (
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  Safe max ≤ {field.recommendedMax.toLocaleString()}
                                </p>
                              )}
                            </div>
                          ) : field.options ? (
                            <span>{field.options.length} presets</span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="px-5 py-3.5 align-top">
                          <FieldValueControl
                            field={field}
                            disabled={disabled}
                            onChange={(val) => onFieldChange(field.id, val)}
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
};

const FieldValueControl: React.FC<{
  field: SaveField;
  disabled: boolean;
  onChange: (next: FieldValue) => void;
}> = ({ field, disabled, onChange }) => {
  const inputId = `field-input-${field.id}`;

  if (field.unknownMeaning || field.readOnly) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-xs text-slate-700">
        <Lock className="h-3.5 w-3.5 text-slate-500 shrink-0" />
        <span className="truncate">{String(field.value)}</span>
      </div>
    );
  }

  if (field.type === 'boolean') {
    const checked = Boolean(field.value);
    return (
      <div className="flex items-center gap-2.5">
        <input
          id={inputId}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:opacity-50"
        />
        <label htmlFor={inputId} className="text-xs font-medium text-slate-800">
          {checked ? 'Enabled (true)' : 'Disabled (false)'}
        </label>
      </div>
    );
  }

  if (field.type === 'enum' && field.options) {
    return (
      <div>
        <label htmlFor={inputId} className="sr-only">
          {field.label}
        </label>
        <select
          id={inputId}
          value={String(field.value)}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
        >
          {field.options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      </div>
    );
  }

  if (field.type === 'integer' || field.type === 'float') {
    return (
      <div className="flex items-center gap-2">
        <label htmlFor={inputId} className="sr-only">
          {field.label}
        </label>
        <input
          id={inputId}
          type="number"
          step={field.type === 'float' ? '0.1' : '1'}
          value={typeof field.value === 'number' && !Number.isNaN(field.value) ? field.value : ''}
          disabled={disabled}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === '') return;
            const parsed = field.type === 'integer' ? Number.parseInt(raw, 10) : Number.parseFloat(raw);
            if (!Number.isNaN(parsed)) {
              onChange(parsed);
            }
          }}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
        />
        {field.unit && <span className="text-xs text-slate-500 shrink-0">{field.unit}</span>}
      </div>
    );
  }

  return (
    <div>
      <label htmlFor={inputId} className="sr-only">
        {field.label}
      </label>
      <input
        id={inputId}
        type="text"
        value={String(field.value)}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
      />
    </div>
  );
};
