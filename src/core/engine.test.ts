import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackupRecord, restoreFromBackup } from './backupManager';
import {
  applyFieldEdit,
  createInitialHistory,
  formatHumanChangeSummary,
  redoEdit,
  undoEdit,
} from './history';
import {
  buildEditedFileName,
  buildFieldDiffs,
  stageAndVerifyOutput,
  validateIncomingFileSize,
} from './safety';
import { MAX_FILE_SIZE_BYTES } from './types';
import { aethervaleTextPlugin } from '../plugins/aethervaleTextPlugin';
import { aethervaleVaultPlugin } from '../plugins/aethervaleVaultPlugin';
import { detectBestPlugin } from '../plugins/registry';
import { SAMPLE_SAVES } from '../plugins/sampleFiles';

test('detects valid .avsav sample with High confidence and parses fields', async () => {
  const sample = SAMPLE_SAVES.find((s) => s.id === 'sample-avsav-valid')!;
  const bytes = await sample.buildBytes();

  const match = detectBestPlugin(sample.fileName, bytes);
  assert.ok(match);
  assert.equal(match.plugin.metadata.id, aethervaleTextPlugin.metadata.id);
  assert.equal(match.detection.confidence, 'High');

  const parsed = await aethervaleTextPlugin.parse(sample.fileName, bytes);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    const gold = parsed.data.fields.find((f) => f.id === 'inventory.gold');
    assert.equal(gold?.value, 1450);
    const unknownFlag = parsed.data.fields.find((f) => f.id === 'telemetry.unknown_telemetry_flag');
    assert.equal(unknownFlag?.unknownMeaning, true);
    assert.equal(unknownFlag?.readOnly, true);
  }
});

test('round-trip test preserves unedited .avsav bytes identically', async () => {
  const sample = SAMPLE_SAVES.find((s) => s.id === 'sample-avsav-valid')!;
  const originalBytes = await sample.buildBytes();

  const parsed = await aethervaleTextPlugin.parse(sample.fileName, originalBytes);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const serialized = await aethervaleTextPlugin.serialize(parsed.data, parsed.data.fields);
  assert.equal(serialized.ok, true);
  if (!serialized.ok) return;

  assert.deepEqual(serialized.bytes, originalBytes);
});

test('validation catches errors, out-of-range warnings, and read-only protection', async () => {
  const sample = SAMPLE_SAVES.find((s) => s.id === 'sample-avsav-valid')!;
  const bytes = await sample.buildBytes();
  const parsed = await aethervaleTextPlugin.parse(sample.fileName, bytes);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const gold = parsed.data.fields.find((f) => f.id === 'inventory.gold')!;
  assert.equal(
    aethervaleTextPlugin.validateField(gold, -10, parsed.data.fields).some((i) => i.severity === 'error'),
    true,
  );
  assert.equal(
    aethervaleTextPlugin.validateField(gold, 2_500_000, parsed.data.fields).some((i) => i.severity === 'warning'),
    true,
  );

  const unknownField = parsed.data.fields.find((f) => f.id === 'telemetry.unknown_telemetry_flag')!;
  assert.equal(
    aethervaleTextPlugin
      .validateField(unknownField, '0x9999', parsed.data.fields)
      .some((i) => i.severity === 'error'),
    true,
  );
});

test('original bytes remain unchanged when staged edit fails validation', async () => {
  const sample = SAMPLE_SAVES.find((s) => s.id === 'sample-avsav-valid')!;
  const originalBytes = await sample.buildBytes();
  const originalCopy = new Uint8Array(originalBytes);

  const parsed = await aethervaleTextPlugin.parse(sample.fileName, originalBytes);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const invalidFields = parsed.data.fields.map((f) =>
    f.id === 'inventory.gold' ? { ...f, value: -500 } : f,
  );

  const staged = await stageAndVerifyOutput(
    aethervaleTextPlugin,
    parsed.data,
    invalidFields,
    sample.fileName,
  );
  assert.equal(staged.ok, false);
  assert.deepEqual(originalBytes, originalCopy);
});

test('backup creation and restore verify SHA-256 integrity', async () => {
  const sample = SAMPLE_SAVES.find((s) => s.id === 'sample-avsav-valid')!;
  const originalBytes = await sample.buildBytes();
  const backup = await createBackupRecord({
    fileName: sample.fileName,
    pluginId: aethervaleTextPlugin.metadata.id,
    bytes: originalBytes,
  });

  const restored = await restoreFromBackup(backup);
  assert.equal(restored.ok, true);
  if (restored.ok) {
    assert.deepEqual(restored.bytes, originalBytes);
  }

  const tamperedBackup = { ...backup, sha256: '0'.repeat(64) };
  const tamperedRestore = await restoreFromBackup(tamperedBackup);
  assert.equal(tamperedRestore.ok, false);
});

test('encrypted .avvault archive unlocks locally, edits, re-encrypts, and rejects wrong passphrase', async () => {
  const sample = SAMPLE_SAVES.find((s) => s.id === 'sample-avvault-encrypted')!;
  const vaultBytes = await sample.buildBytes();

  const match = detectBestPlugin(sample.fileName, vaultBytes);
  assert.ok(match);
  assert.equal(match.plugin.metadata.id, aethervaleVaultPlugin.metadata.id);
  assert.equal(match.detection.requiresPassphrase, true);

  const wrong = await aethervaleVaultPlugin.parse(sample.fileName, vaultBytes, {
    passphrase: 'wrong-password',
  });
  assert.equal(wrong.ok, false);

  const unlocked = await aethervaleVaultPlugin.parse(sample.fileName, vaultBytes, {
    passphrase: 'aethervale-demo-key',
  });
  assert.equal(unlocked.ok, true);
  if (!unlocked.ok) return;

  const updatedFields = unlocked.data.fields.map((f) =>
    f.id === 'inventory.gold' ? { ...f, value: 3200 } : f,
  );

  const staged = await stageAndVerifyOutput(
    aethervaleVaultPlugin,
    unlocked.data,
    updatedFields,
    sample.fileName,
    { passphrase: 'aethervale-demo-key' },
  );
  assert.equal(staged.ok, true);
  if (!staged.ok) return;

  const reopened = await aethervaleVaultPlugin.parse(sample.fileName, staged.stagedBytes, {
    passphrase: 'aethervale-demo-key',
  });
  assert.equal(reopened.ok, true);
  if (reopened.ok) {
    assert.equal(reopened.data.fields.find((f) => f.id === 'inventory.gold')?.value, 3200);
  }
});

test('rejects malformed, oversized, and unsupported files safely', async () => {
  const malformed = SAMPLE_SAVES.find((s) => s.id === 'sample-avsav-malformed')!;
  const malformedBytes = await malformed.buildBytes();
  const parsedMalformed = await aethervaleTextPlugin.parse(malformed.fileName, malformedBytes);
  assert.equal(parsedMalformed.ok, false);

  const unsupported = SAMPLE_SAVES.find((s) => s.id === 'sample-unknown-bin')!;
  const unsupportedBytes = await unsupported.buildBytes();
  assert.equal(detectBestPlugin(unsupported.fileName, unsupportedBytes), null);

  const oversized = new Uint8Array(MAX_FILE_SIZE_BYTES + 1);
  const sizeCheck = validateIncomingFileSize('huge.avsav', oversized);
  assert.equal(sizeCheck.ok, false);

  const emptyCheck = validateIncomingFileSize('empty.avsav', new Uint8Array(0));
  assert.equal(emptyCheck.ok, false);
});

test('undo/redo, diff summary, and safe output filename generation work deterministically', async () => {
  const sample = SAMPLE_SAVES.find((s) => s.id === 'sample-avsav-valid')!;
  const bytes = await sample.buildBytes();
  const parsed = await aethervaleTextPlugin.parse(sample.fileName, bytes);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  let history = createInitialHistory(parsed.data.fields);
  history = applyFieldEdit(history, 'inventory.gold', 5000, '2026-12-02T12:00:00Z');
  assert.equal(history.present.find((f) => f.id === 'inventory.gold')?.value, 5000);
  assert.equal(history.editLog.length, 1);

  history = undoEdit(history);
  assert.equal(history.present.find((f) => f.id === 'inventory.gold')?.value, 1450);

  history = redoEdit(history);
  assert.equal(history.present.find((f) => f.id === 'inventory.gold')?.value, 5000);

  const diffs = buildFieldDiffs(parsed.data.fields, history.present);
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0].before, 1450);
  assert.equal(diffs[0].after, 5000);

  const summary = formatHumanChangeSummary({
    fileName: sample.fileName,
    pluginName: aethervaleTextPlugin.metadata.name,
    gameTitle: aethervaleTextPlugin.metadata.gameTitle,
    originalFields: parsed.data.fields,
    currentFields: history.present,
    editLog: history.editLog,
    backupSha256: 'abc123',
    exportedAt: '2026-12-02T12:05:00Z',
  });
  assert.match(summary, /Gold Coins \(gold\): 1450 Gold -> 5000 Gold/);
  assert.equal(buildEditedFileName('slot1.avsav'), 'slot1.edited.avsav');
});
