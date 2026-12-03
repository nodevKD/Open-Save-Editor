import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiResearchView } from './components/AiResearchView';
import { BackupDrawer } from './components/BackupDrawer';
import { DocsView } from './components/DocsView';
import { InspectorWorkspace, type FolderEntrySummary } from './components/InspectorWorkspace';
import { PluginsView } from './components/PluginsView';
import { PreviewDiffModal } from './components/PreviewDiffModal';
import { TopBar, type AppView } from './components/TopBar';
import {
  createBackupRecord,
  loadPersistedBackups,
  persistBackupList,
  restoreFromBackup,
} from './core/backupManager';
import {
  applyFieldEdit,
  createInitialHistory,
  formatHumanChangeSummary,
  redoEdit,
  undoEdit,
  type SessionHistoryState,
} from './core/history';
import {
  buildEditedFileName,
  buildFieldDiffs,
  stageAndVerifyOutput,
  validateIncomingFileSize,
} from './core/safety';
import type {
  BackupRecord,
  DetectionResult,
  FieldValue,
  IntegrityCheckResult,
  ParsedSave,
  SaveFormatPlugin,
} from './core/types';
import { BUILTIN_PLUGINS, detectBestPlugin } from './plugins/registry';
import type { SampleSaveDefinition } from './plugins/sampleFiles';

interface FileSystemWritableLike {
  write(data: BufferSource | Blob | string): Promise<void>;
  close(): Promise<void>;
}

interface FileSystemFileHandleLike {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<FileSystemWritableLike>;
}

function triggerBrowserDownload(bytes: Uint8Array, downloadName: string, mime = 'application/octet-stream') {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = downloadName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('inspector');
  const [disabledPluginIds, setDisabledPluginIds] = useState<Set<string>>(() => new Set());
  const [backups, setBackups] = useState<BackupRecord[]>(() => loadPersistedBackups());

  const [fileName, setFileName] = useState<string | null>(null);
  const [fileBytes, setFileBytes] = useState<Uint8Array | null>(null);
  const [fileHandle, setFileHandle] = useState<FileSystemFileHandleLike | null>(null);
  const [folderEntries, setFolderEntries] = useState<FolderEntrySummary[]>([]);

  const [matchedPlugin, setMatchedPlugin] = useState<SaveFormatPlugin | null>(null);
  const [detection, setDetection] = useState<DetectionResult | null>(null);
  const [parsedSave, setParsedSave] = useState<ParsedSave | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [needsPassphrase, setNeedsPassphrase] = useState(false);
  const [activePassphrase, setActivePassphrase] = useState<string | undefined>(undefined);

  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isEditConfirmed, setIsEditConfirmed] = useState(false);
  const [history, setHistory] = useState<SessionHistoryState>(() => createInitialHistory([]));
  const [activeBackupSha, setActiveBackupSha] = useState<string | undefined>(undefined);

  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isBackupDrawerOpen, setIsBackupDrawerOpen] = useState(false);
  const [integrityStatus, setIntegrityStatus] = useState<IntegrityCheckResult | null>(null);
  const [previewIntegrity, setPreviewIntegrity] = useState<IntegrityCheckResult | null>(null);
  const [isWriting, setIsWriting] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    kind: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const updateBackups = useCallback((updater: (prev: BackupRecord[]) => BackupRecord[]) => {
    setBackups((prev) => {
      const next = updater(prev);
      persistBackupList(next);
      return next;
    });
  }, []);

  const loadBytesIntoStudio = useCallback(
    async (
      name: string,
      bytes: Uint8Array,
      handle: FileSystemFileHandleLike | null = null,
      passphrase?: string,
      keepFolderList = false,
    ) => {
      setIsLoadingFile(true);
      setStatusBanner(null);
      setIntegrityStatus(null);
      setPreviewIntegrity(null);
      setWriteError(null);
      setIsEditConfirmed(false);
      setActiveBackupSha(undefined);
      if (!keepFolderList) {
        setFolderEntries([]);
      }

      const sizeCheck = validateIncomingFileSize(name, bytes);
      if (!sizeCheck.ok) {
        setFileName(name);
        setFileBytes(bytes);
        setFileHandle(handle);
        setMatchedPlugin(null);
        setDetection({
          matched: false,
          confidence: 'Unsupported',
          indicators: [],
          reason: sizeCheck.error ?? 'File failed safety checks.',
        });
        setParsedSave(null);
        setParseError(sizeCheck.error ?? 'File failed safety checks.');
        setNeedsPassphrase(false);
        setHistory(createInitialHistory([]));
        setIsLoadingFile(false);
        return;
      }

      const match = detectBestPlugin(name, bytes, disabledPluginIds);
      setFileName(name);
      setFileBytes(bytes);
      setFileHandle(handle);

      if (!match) {
        setMatchedPlugin(null);
        setDetection({
          matched: false,
          confidence: 'Unsupported',
          indicators: [],
          reason:
            'No enabled format plugin recognizes this file. Only verified, documented formats can be edited.',
        });
        setParsedSave(null);
        setParseError(null);
        setNeedsPassphrase(false);
        setHistory(createInitialHistory([]));
        setIsLoadingFile(false);
        return;
      }

      setMatchedPlugin(match.plugin);
      setDetection(match.detection);

      const parsed = await match.plugin.parse(name, bytes, { passphrase });
      if (parsed.ok === false) {
        setParsedSave(null);
        setParseError(parsed.error);
        setNeedsPassphrase(Boolean(parsed.needsPassphrase));
        setActivePassphrase(undefined);
        setHistory(createInitialHistory([]));
        setIsLoadingFile(false);
        return;
      }

      setParsedSave(parsed.data);
      setParseError(null);
      setNeedsPassphrase(false);
      setActivePassphrase(passphrase);
      setHistory(createInitialHistory(parsed.data.fields));
      setIsLoadingFile(false);
    },
    [disabledPluginIds],
  );

  const handleOpenFilePicker = useCallback(async () => {
    setActiveView('inspector');
    const win = window as unknown as {
      showOpenFilePicker?: (opts?: unknown) => Promise<FileSystemFileHandleLike[]>;
    };
    if (typeof win.showOpenFilePicker === 'function') {
      try {
        const [handle] = await win.showOpenFilePicker({ multiple: false });
        if (handle) {
          const file = await handle.getFile();
          const buf = new Uint8Array(await file.arrayBuffer());
          await loadBytesIntoStudio(file.name, buf, handle);
          return;
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        // Fallback to standard file input if picker is blocked in iframe
      }
    }
    fileInputRef.current?.click();
  }, [loadBytesIntoStudio]);

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    await loadBytesIntoStudio(file.name, buf, null);
  };

  const handleFolderInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 50);
    e.target.value = '';
    if (files.length === 0) return;

    setActiveView('inspector');
    setIsLoadingFile(true);
    const entries: FolderEntrySummary[] = [];

    for (const f of files) {
      const check = validateIncomingFileSize(f.name, new Uint8Array(Math.min(f.size, 1)));
      if (f.size === 0 || f.size > 10 * 1024 * 1024 || !check.ok) {
        entries.push({
          name: f.webkitRelativePath || f.name,
          sizeBytes: f.size,
          pluginName: null,
          confidence: 'Unsupported',
          bytes: new Uint8Array(0),
        });
        continue;
      }
      const bytes = new Uint8Array(await f.arrayBuffer());
      const match = detectBestPlugin(f.name, bytes, disabledPluginIds);
      entries.push({
        name: f.webkitRelativePath || f.name,
        sizeBytes: bytes.byteLength,
        pluginName: match?.plugin.metadata.name ?? null,
        confidence: match?.detection.confidence ?? 'Unsupported',
        bytes,
      });
    }

    setFolderEntries(entries);
    const firstSupported = entries.find((item) => item.pluginName !== null) ?? entries[0];
    if (firstSupported) {
      await loadBytesIntoStudio(firstSupported.name, firstSupported.bytes, null, undefined, true);
    } else {
      setIsLoadingFile(false);
    }
  };

  const handleLoadSample = useCallback(
    async (sample: SampleSaveDefinition) => {
      setActiveView('inspector');
      const bytes = await sample.buildBytes();
      await loadBytesIntoStudio(sample.fileName, bytes, null);
    },
    [loadBytesIntoStudio],
  );

  const handleUnlockVault = async (passphrase: string) => {
    if (!fileName || !fileBytes) return;
    await loadBytesIntoStudio(fileName, fileBytes, fileHandle, passphrase, folderEntries.length > 0);
  };

  const handleConfirmEditing = async () => {
    if (!fileName || !fileBytes || !matchedPlugin) return;
    const backup = await createBackupRecord({
      fileName,
      pluginId: matchedPlugin.metadata.id,
      bytes: fileBytes,
      note: 'Automatic timestamped backup before unlocking Edit Mode',
    });
    updateBackups((prev) => [backup, ...prev]);
    setActiveBackupSha(backup.sha256);
    setIsEditConfirmed(true);
    setStatusBanner({
      kind: 'success',
      text: `Editing unlocked for "${fileName}". Timestamped SHA-256 backup saved (${backup.sha256.slice(0, 12)}...).`,
    });
  };

  const handleFieldChange = (fieldId: string, nextValue: FieldValue) => {
    if (!isEditConfirmed) return;
    setHistory((prev) => applyFieldEdit(prev, fieldId, nextValue));
  };

  const handleUndo = useCallback(() => {
    if (!isEditConfirmed) return;
    setHistory((prev) => undoEdit(prev));
  }, [isEditConfirmed]);

  const handleRedo = useCallback(() => {
    if (!isEditConfirmed) return;
    setHistory((prev) => redoEdit(prev));
  }, [isEditConfirmed]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isEditConfirmed || activeView !== 'inspector') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          e.preventDefault();
          handleRedo();
        } else {
          e.preventDefault();
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, isEditConfirmed, handleUndo, handleRedo]);

  const validationIssues = useMemo(() => {
    if (!matchedPlugin || history.present.length === 0) return [];
    return matchedPlugin.validateAll(history.present);
  }, [matchedPlugin, history.present]);

  const diffs = useMemo(() => {
    if (!parsedSave) return [];
    return buildFieldDiffs(parsedSave.fields, history.present);
  }, [parsedSave, history.present]);

  const handleCheckIntegrityNow = async () => {
    if (!matchedPlugin || !parsedSave || !fileName) return;
    const staged = await stageAndVerifyOutput(
      matchedPlugin,
      parsedSave,
      history.present,
      fileName,
      { passphrase: activePassphrase },
    );
    if (staged.ok === false) {
      setIntegrityStatus({
        valid: false,
        summary: staged.error,
        details: [],
      });
    } else {
      setIntegrityStatus(staged.integrity);
    }
  };

  const handleRunPreviewIntegrity = async () => {
    if (!matchedPlugin || !parsedSave || !fileName) return;
    setWriteError(null);
    const staged = await stageAndVerifyOutput(
      matchedPlugin,
      parsedSave,
      history.present,
      fileName,
      { passphrase: activePassphrase },
    );
    if (staged.ok === false) {
      setPreviewIntegrity({
        valid: false,
        summary: staged.error,
        details: [],
      });
    } else {
      setPreviewIntegrity(staged.integrity);
    }
  };

  const handleSaveAsNewFile = async () => {
    if (!matchedPlugin || !parsedSave || !fileName) return;
    setIsWriting(true);
    setWriteError(null);
    const staged = await stageAndVerifyOutput(
      matchedPlugin,
      parsedSave,
      history.present,
      fileName,
      { passphrase: activePassphrase },
    );
    setIsWriting(false);

    if (staged.ok === false) {
      setWriteError(staged.error);
      return;
    }

    const outName = buildEditedFileName(fileName);
    triggerBrowserDownload(staged.stagedBytes, outName);
    setIsPreviewOpen(false);
    setStatusBanner({
      kind: 'success',
      text: `Verified and exported new file "${outName}" (${staged.integrity.summary}). Original file remains untouched.`,
    });
  };

  const handleReplaceOriginal = async () => {
    if (!matchedPlugin || !parsedSave || !fileName) return;
    setIsWriting(true);
    setWriteError(null);
    const staged = await stageAndVerifyOutput(
      matchedPlugin,
      parsedSave,
      history.present,
      fileName,
      { passphrase: activePassphrase },
    );

    if (staged.ok === false) {
      setIsWriting(false);
      setWriteError(staged.error);
      return;
    }

    if (fileHandle && typeof fileHandle.createWritable === 'function') {
      try {
        const writable = await fileHandle.createWritable();
        const copy = new Uint8Array(staged.stagedBytes.byteLength);
        copy.set(staged.stagedBytes);
        await writable.write(copy.buffer);
        await writable.close();
        setFileBytes(staged.stagedBytes);
        setIsWriting(false);
        setIsPreviewOpen(false);
        setStatusBanner({
          kind: 'success',
          text: `Replaced "${fileName}" on disk after verification. Your timestamped backup remains available in Backups.`,
        });
        return;
      } catch {
        // Fallback to downloading under original name if direct write permission was declined
      }
    }

    triggerBrowserDownload(staged.stagedBytes, fileName);
    setIsWriting(false);
    setIsPreviewOpen(false);
    setStatusBanner({
      kind: 'success',
      text: `Verified and downloaded replacement "${fileName}". Your original timestamped backup remains saved in Backups.`,
    });
  };

  const handleExportSummary = () => {
    if (!fileName || !matchedPlugin || !parsedSave) return;
    const report = formatHumanChangeSummary({
      fileName,
      pluginName: matchedPlugin.metadata.name,
      gameTitle: matchedPlugin.metadata.gameTitle,
      originalFields: parsedSave.fields,
      currentFields: history.present,
      editLog: history.editLog,
      backupSha256: activeBackupSha,
    });
    triggerBrowserDownload(
      new TextEncoder().encode(report),
      `${fileName}.changes.txt`,
      'text/plain;charset=utf-8',
    );
  };

  const handleRestoreBackup = async (backup: BackupRecord) => {
    const result = await restoreFromBackup(backup);
    if (result.ok === false) {
      setStatusBanner({ kind: 'error', text: result.error });
      return;
    }
    setIsBackupDrawerOpen(false);
    setActiveView('inspector');
    await loadBytesIntoStudio(backup.fileName, result.bytes, fileHandle, activePassphrase);
    setStatusBanner({
      kind: 'success',
      text: `Restored "${backup.fileName}" from backup (${new Date(backup.createdAt).toLocaleString()}, SHA-256 verified).`,
    });
  };

  const handleDeleteBackup = (backupId: string) => {
    updateBackups((prev) => prev.filter((b) => b.id !== backupId));
  };

  const handleTogglePlugin = (pluginId: string) => {
    setDisabledPluginIds((prev) => {
      const next = new Set(prev);
      if (next.has(pluginId)) {
        next.delete(pluginId);
      } else {
        next.add(pluginId);
      }
      return next;
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        activeView={activeView}
        onNavigate={setActiveView}
        onOpenFilePicker={handleOpenFilePicker}
      />

      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        onChange={handleFileInputChange}
      />
      <input
        ref={folderInputRef}
        type="file"
        className="hidden"
        webkitdirectory=""
        multiple
        onChange={handleFolderInputChange}
      />

      {activeView === 'inspector' && (
        <InspectorWorkspace
          fileName={fileName}
          fileBytes={fileBytes}
          folderEntries={folderEntries}
          matchedPlugin={matchedPlugin}
          detection={detection}
          parseError={parseError}
          needsPassphrase={needsPassphrase}
          isLoadingFile={isLoadingFile}
          isEditConfirmed={isEditConfirmed}
          fields={history.present}
          originalFields={parsedSave?.fields ?? []}
          issues={validationIssues}
          editLog={history.editLog}
          canUndo={history.past.length > 0}
          canRedo={history.future.length > 0}
          backupCount={backups.length}
          integrityStatus={integrityStatus}
          statusBanner={statusBanner}
          onSelectFile={handleOpenFilePicker}
          onSelectFolder={() => folderInputRef.current?.click()}
          onDropFile={async (file) => {
            const bytes = new Uint8Array(await file.arrayBuffer());
            await loadBytesIntoStudio(file.name, bytes, null);
          }}
          onLoadFolderEntry={async (entry) => {
            await loadBytesIntoStudio(entry.name, entry.bytes, null, undefined, true);
          }}
          onLoadSample={handleLoadSample}
          onUnlockVault={handleUnlockVault}
          onConfirmEditing={handleConfirmEditing}
          onFieldChange={handleFieldChange}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onOpenPreview={() => {
            setPreviewIntegrity(null);
            setWriteError(null);
            setIsPreviewOpen(true);
          }}
          onOpenBackups={() => setIsBackupDrawerOpen(true)}
          onCheckIntegrityNow={handleCheckIntegrityNow}
        />
      )}

      {activeView === 'plugins' && (
        <PluginsView
          plugins={BUILTIN_PLUGINS}
          disabledPluginIds={disabledPluginIds}
          onTogglePlugin={handleTogglePlugin}
          onOpenDocs={() => setActiveView('docs')}
        />
      )}

      {activeView === 'ai' && (
        <AiResearchView currentFileName={fileName} currentFileBytes={fileBytes} />
      )}

      {activeView === 'docs' && <DocsView />}

      <PreviewDiffModal
        isOpen={isPreviewOpen}
        fileName={fileName ?? 'save.dat'}
        diffs={diffs}
        issues={validationIssues}
        integrityPreview={previewIntegrity}
        hasFileHandle={Boolean(fileHandle)}
        isBusy={isWriting}
        actionError={writeError}
        onClose={() => setIsPreviewOpen(false)}
        onRunIntegrityCheck={handleRunPreviewIntegrity}
        onSaveAsNewFile={handleSaveAsNewFile}
        onReplaceOriginal={handleReplaceOriginal}
        onExportSummary={handleExportSummary}
      />

      <BackupDrawer
        isOpen={isBackupDrawerOpen}
        backups={backups}
        onClose={() => setIsBackupDrawerOpen(false)}
        onRestore={handleRestoreBackup}
        onDelete={handleDeleteBackup}
      />
    </div>
  );
}
