import type { EditLogEntry, FieldValue, SaveField } from './types';

export interface SessionHistoryState {
  past: SaveField[][];
  present: SaveField[];
  future: SaveField[][];
  editLog: EditLogEntry[];
}

export function createInitialHistory(fields: SaveField[]): SessionHistoryState {
  return {
    past: [],
    present: fields.map((f) => ({ ...f })),
    future: [],
    editLog: [],
  };
}

export function applyFieldEdit(
  state: SessionHistoryState,
  fieldId: string,
  nextValue: FieldValue,
  nowIso: string = new Date().toISOString(),
): SessionHistoryState {
  const target = state.present.find((f) => f.id === fieldId);
  if (!target || target.value === nextValue) {
    return state;
  }

  const snapshot = state.present.map((f) => ({ ...f }));
  const nextPresent = state.present.map((f) =>
    f.id === fieldId ? { ...f, value: nextValue } : f,
  );

  const entry: EditLogEntry = {
    id: `edit-${state.editLog.length + 1}-${nowIso}`,
    timestamp: nowIso,
    fieldId: target.id,
    fieldLabel: target.label,
    oldValue: target.value,
    newValue: nextValue,
  };

  return {
    past: [...state.past, snapshot],
    present: nextPresent,
    future: [],
    editLog: [...state.editLog, entry],
  };
}

export function undoEdit(state: SessionHistoryState): SessionHistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  const nextPast = state.past.slice(0, -1);
  return {
    past: nextPast,
    present: previous.map((f) => ({ ...f })),
    future: [state.present.map((f) => ({ ...f })), ...state.future],
    editLog: state.editLog,
  };
}

export function redoEdit(state: SessionHistoryState): SessionHistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  const nextFuture = state.future.slice(1);
  return {
    past: [...state.past, state.present.map((f) => ({ ...f }))],
    present: next.map((f) => ({ ...f })),
    future: nextFuture,
    editLog: state.editLog,
  };
}

export function formatHumanChangeSummary(params: {
  fileName: string;
  pluginName: string;
  gameTitle: string;
  originalFields: SaveField[];
  currentFields: SaveField[];
  editLog: EditLogEntry[];
  backupSha256?: string;
  exportedAt?: string;
}): string {
  const exportedAt = params.exportedAt ?? new Date().toISOString();
  const origMap = new Map(params.originalFields.map((f) => [f.id, f]));
  const netChanges = params.currentFields.filter((f) => {
    const orig = origMap.get(f.id);
    return orig && orig.value !== f.value;
  });

  const lines: string[] = [
    'Open Save Studio — Change Summary',
    '=================================',
    `File Name:      ${params.fileName}`,
    `Game / Format:  ${params.gameTitle} (${params.pluginName})`,
    `Exported At:    ${exportedAt}`,
    `Backup SHA-256: ${params.backupSha256 ?? 'Not recorded'}`,
    '',
    `Net Field Changes (${netChanges.length}):`,
    '---------------------------------',
  ];

  if (netChanges.length === 0) {
    lines.push('No net changes from the original save file.');
  } else {
    for (const field of netChanges) {
      const orig = origMap.get(field.id)!;
      const unitSuffix = field.unit ? ` ${field.unit}` : '';
      lines.push(
        `- [${field.section}] ${field.label} (${field.key}): ${String(orig.value)}${unitSuffix} -> ${String(field.value)}${unitSuffix}`,
      );
    }
  }

  lines.push('', `Session Edit Log (${params.editLog.length} actions):`, '---------------------------------');
  if (params.editLog.length === 0) {
    lines.push('No edits recorded in this session.');
  } else {
    for (const entry of params.editLog) {
      lines.push(
        `${entry.timestamp} | ${entry.fieldLabel} (${entry.fieldId}): ${String(entry.oldValue)} -> ${String(entry.newValue)}`,
      );
    }
  }

  return lines.join('\n');
}
