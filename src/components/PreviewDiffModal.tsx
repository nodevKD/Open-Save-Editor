import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileDiff, ShieldAlert, X } from 'lucide-react';
import type { DiffEntry, IntegrityCheckResult, ValidationIssue } from '../core/types';
import { buildEditedFileName } from '../core/safety';

interface PreviewDiffModalProps {
  isOpen: boolean;
  fileName: string;
  diffs: DiffEntry[];
  issues: ValidationIssue[];
  integrityPreview: IntegrityCheckResult | null;
  hasFileHandle: boolean;
  isBusy: boolean;
  actionError: string | null;
  onClose: () => void;
  onRunIntegrityCheck: () => void;
  onSaveAsNewFile: () => void;
  onReplaceOriginal: () => void;
  onExportSummary: () => void;
}

export const PreviewDiffModal: React.FC<PreviewDiffModalProps> = ({
  isOpen,
  fileName,
  diffs,
  issues,
  integrityPreview,
  hasFileHandle,
  isBusy,
  actionError,
  onClose,
  onRunIntegrityCheck,
  onSaveAsNewFile,
  onReplaceOriginal,
  onExportSummary,
}) => {
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  if (!isOpen) return null;

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const canWrite = errors.length === 0 && !isBusy;
  const newFileName = buildEditedFileName(fileName);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-diff-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <FileDiff className="h-5 w-5 text-blue-600" />
            <div>
              <h2 id="preview-diff-title" className="font-display text-lg font-semibold text-slate-900">
                Preview Proposed Changes
              </h2>
              <p className="text-xs text-slate-600">
                Review every before/after value and verify integrity before writing any file.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmOverwrite(false);
              onClose();
            }}
            aria-label="Close preview modal"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {errors.length > 0 && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              <div className="flex items-center gap-2 font-semibold">
                <ShieldAlert className="h-4 w-4 text-red-700 shrink-0" />
                <span>{errors.length} validation error(s) must be resolved before saving</span>
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                {errors.map((err, idx) => (
                  <li key={`${err.fieldId}-${idx}`}>{err.message}</li>
                ))}
              </ul>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                <span>{warnings.length} compatibility warning(s)</span>
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                {warnings.map((warn, idx) => (
                  <li key={`${warn.fieldId}-${idx}`}>{warn.message}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Before / After Summary ({diffs.length} changed {diffs.length === 1 ? 'field' : 'fields'})
              </h3>
              <button
                type="button"
                onClick={onExportSummary}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <Download className="h-3.5 w-3.5" />
                Export Change Summary (.txt)
              </button>
            </div>

            {diffs.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                No field values differ from the original save file. Saving now will write an identical round-trip verified copy.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">Field</th>
                      <th className="px-4 py-2.5">Section</th>
                      <th className="px-4 py-2.5">Before</th>
                      <th className="px-4 py-2.5">After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {diffs.map((d) => (
                      <tr key={d.fieldId}>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{d.label}</td>
                        <td className="px-4 py-2.5 text-xs text-slate-600">{d.section}</td>
                        <td className="px-4 py-2.5 font-mono text-xs text-slate-600 tabular-nums">
                          {String(d.before)}
                          {d.unit ? ` ${d.unit}` : ''}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs font-semibold text-blue-700 tabular-nums">
                          {String(d.after)}
                          {d.unit ? ` ${d.unit}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">Staged Integrity Verification</p>
                <p className="text-xs text-slate-600">
                  Serializes to an isolated temporary buffer, validates checksums/AES-GCM tags, and re-parses before writing.
                </p>
              </div>
              <button
                type="button"
                onClick={onRunIntegrityCheck}
                disabled={!canWrite}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                Run Integrity Check
              </button>
            </div>
            {integrityPreview && (
              <div
                className={`mt-3 rounded-md border p-3 text-xs ${
                  integrityPreview.valid
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-red-200 bg-red-50 text-red-900'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{integrityPreview.summary}</span>
                </div>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                  {integrityPreview.details.map((detail, idx) => (
                    <li key={idx}>{detail}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {actionError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
              {actionError}
            </div>
          )}

          {confirmOverwrite && (
            <div className="rounded-lg border border-red-300 bg-red-50 p-4">
              <p className="text-sm font-semibold text-red-900">
                Confirm Destructive Action: Replace Original Save
              </p>
              <p className="mt-1 text-xs text-red-800">
                {hasFileHandle
                  ? `This will overwrite "${fileName}" directly on your disk using your granted file permission. Your timestamped backup remains stored in Open Save Studio.`
                  : `Browser sandboxes do not allow silent in-place overwrites without File System Access permission, so this will download "${fileName}" using the original filename so you can replace it manually. Your timestamped backup remains safe in Open Save Studio.`}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmOverwrite(false);
                    onReplaceOriginal();
                  }}
                  disabled={!canWrite}
                  className="rounded-lg bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50 whitespace-nowrap"
                >
                  Yes, Replace Original
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmOverwrite(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            type="button"
            onClick={() => {
              setConfirmOverwrite(false);
              onClose();
            }}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            Back to Preview / Edit
          </button>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setConfirmOverwrite(true)}
              disabled={!canWrite}
              className="rounded-lg border border-red-300 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
            >
              Replace Original...
            </button>
            <button
              type="button"
              onClick={onSaveAsNewFile}
              disabled={!canWrite}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
            >
              Save as New File ({newFileName})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
