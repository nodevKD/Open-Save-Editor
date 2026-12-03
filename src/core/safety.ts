import {
  MAX_FILE_SIZE_BYTES,
  MAX_TEXT_LINES,
  type DiffEntry,
  type IntegrityCheckResult,
  type ParsedSave,
  type SaveField,
  type SaveFormatPlugin,
} from './types';

export interface FileSafetyCheck {
  ok: boolean;
  error?: string;
}

export function validateIncomingFileSize(fileName: string, bytes: Uint8Array): FileSafetyCheck {
  if (!fileName || fileName.trim().length === 0) {
    return { ok: false, error: 'No file name was provided.' };
  }
  if (bytes.byteLength === 0) {
    return {
      ok: false,
      error: `"${fileName}" is empty (0 bytes) and cannot be inspected as a save file.`,
    };
  }
  if (bytes.byteLength > MAX_FILE_SIZE_BYTES) {
    const sizeMb = (bytes.byteLength / (1024 * 1024)).toFixed(2);
    const limitMb = (MAX_FILE_SIZE_BYTES / (1024 * 1024)).toFixed(0);
    return {
      ok: false,
      error: `"${fileName}" is ${sizeMb} MB, which exceeds the ${limitMb} MB safety limit. Large files are blocked to keep the studio responsive and safe.`,
    };
  }
  return { ok: true };
}

export function safeDecodeUtf8(bytes: Uint8Array): { ok: true; text: string } | { ok: false; error: string } {
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const text = decoder.decode(bytes);
    const lineCount = text.split(/\r?\n/).length;
    if (lineCount > MAX_TEXT_LINES) {
      return {
        ok: false,
        error: `File exceeds the ${MAX_TEXT_LINES.toLocaleString()} line parsing safety limit.`,
      };
    }
    return { ok: true, text };
  } catch {
    return {
      ok: false,
      error: 'File contains non-UTF-8 binary bytes and cannot be parsed as plain text.',
    };
  }
}

export function formatHexPreview(bytes: Uint8Array, maxBytes = 256): Array<{
  offset: string;
  hex: string;
  ascii: string;
}> {
  const slice = bytes.subarray(0, Math.min(bytes.byteLength, maxBytes));
  const rows: Array<{ offset: string; hex: string; ascii: string }> = [];
  for (let i = 0; i < slice.length; i += 16) {
    const chunk = slice.subarray(i, i + 16);
    const hexParts: string[] = [];
    let ascii = '';
    for (let j = 0; j < 16; j++) {
      if (j < chunk.length) {
        const b = chunk[j];
        hexParts.push(b.toString(16).toUpperCase().padStart(2, '0'));
        ascii += b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.';
      } else {
        hexParts.push('  ');
        ascii += ' ';
      }
    }
    rows.push({
      offset: i.toString(16).toUpperCase().padStart(8, '0'),
      hex: hexParts.join(' '),
      ascii,
    });
  }
  return rows;
}

export function buildFieldDiffs(originalFields: SaveField[], currentFields: SaveField[]): DiffEntry[] {
  const origMap = new Map(originalFields.map((f) => [f.id, f]));
  const diffs: DiffEntry[] = [];
  for (const field of currentFields) {
    const orig = origMap.get(field.id);
    if (!orig) continue;
    if (orig.value !== field.value) {
      diffs.push({
        fieldId: field.id,
        label: field.label,
        section: field.section,
        before: orig.value,
        after: field.value,
        unit: field.unit,
      });
    }
  }
  return diffs;
}

/**
 * Safe staging & atomic verification pipeline:
 * 1. Validate all edited fields (block if any 'error' exists).
 * 2. Serialize to a staged in-memory buffer (never touching the original bytes).
 * 3. Re-parse and verify checksum/integrity on the staged output before allowing final write.
 */
export async function stageAndVerifyOutput(
  plugin: SaveFormatPlugin,
  parsed: ParsedSave,
  updatedFields: SaveField[],
  fileName: string,
  options?: { passphrase?: string },
): Promise<
  | { ok: true; stagedBytes: Uint8Array; checksum: string; integrity: IntegrityCheckResult }
  | { ok: false; error: string }
> {
  const issues = plugin.validateAll(updatedFields);
  const errors = issues.filter((i) => i.severity === 'error');
  if (errors.length > 0) {
    return {
      ok: false,
      error: `Cannot write save output: ${errors[0].message}`,
    };
  }

  const serialized = await plugin.serialize(parsed, updatedFields, options);
  if (serialized.ok === false) {
    return { ok: false, error: serialized.error };
  }

  const integrity = await plugin.verifyIntegrity(serialized.bytes, options);
  if (!integrity.valid) {
    return {
      ok: false,
      error: `Staged output failed integrity verification: ${integrity.summary}`,
    };
  }

  const reparsed = await plugin.parse(fileName, serialized.bytes, options);
  if (reparsed.ok === false) {
    return {
      ok: false,
      error: `Staged output failed round-trip re-parse verification: ${reparsed.error}`,
    };
  }

  return {
    ok: true,
    stagedBytes: serialized.bytes,
    checksum: serialized.checksum,
    integrity,
  };
}

export function buildEditedFileName(originalName: string): string {
  const lastDot = originalName.lastIndexOf('.');
  if (lastDot <= 0) {
    return `${originalName}.edited`;
  }
  const stem = originalName.slice(0, lastDot);
  const ext = originalName.slice(lastDot);
  if (stem.endsWith('.edited')) {
    return originalName;
  }
  return `${stem}.edited${ext}`;
}
