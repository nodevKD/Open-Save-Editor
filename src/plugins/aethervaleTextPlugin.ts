import { computeCrc32Hex } from '../core/crypto';
import { safeDecodeUtf8 } from '../core/safety';
import {
  PLUGIN_API_VERSION,
  type DetectionResult,
  type FieldValue,
  type IntegrityCheckResult,
  type ParsedSave,
  type ParseResult,
  type SaveField,
  type SaveFormatPlugin,
  type SerializeResult,
  type ValidationIssue,
} from '../core/types';

const HEADER_MAGIC = '# AETHERVALE_SAVE_V1';
const CHECKSUM_PREFIX = '# CRC32:';

interface FieldSpec {
  section: string;
  key: string;
  label: string;
  type: SaveField['type'];
  unit?: string;
  min?: number;
  max?: number;
  recommendedMin?: number;
  recommendedMax?: number;
  options?: string[];
  readOnly?: boolean;
  unknownMeaning?: boolean;
  description: string;
}

const FIELD_SPECS: Record<string, FieldSpec> = {
  'meta.slot_name': {
    section: 'Metadata',
    key: 'slot_name',
    label: 'Save Slot Name',
    type: 'string',
    description: 'Human-readable name shown in the in-game load menu (1 to 32 characters).',
  },
  'meta.playtime_minutes': {
    section: 'Metadata',
    key: 'playtime_minutes',
    label: 'Playtime',
    type: 'integer',
    unit: 'min',
    min: 0,
    max: 525600,
    description: 'Total recorded campaign duration in whole minutes.',
  },
  'meta.difficulty': {
    section: 'Metadata',
    key: 'difficulty',
    label: 'Difficulty Mode',
    type: 'enum',
    options: ['Story', 'Standard', 'Veteran', 'Ironbound'],
    description: 'Campaign combat and resource scaling preset.',
  },
  'hero.name': {
    section: 'Hero',
    key: 'name',
    label: 'Character Name',
    type: 'string',
    description: 'Primary protagonist name displayed in dialogue and save cards.',
  },
  'hero.level': {
    section: 'Hero',
    key: 'level',
    label: 'Character Level',
    type: 'integer',
    unit: 'lvl',
    min: 1,
    max: 99,
    recommendedMax: 60,
    description: 'Current progression level (documented cap is 99; normal campaign ends near 60).',
  },
  'hero.hp': {
    section: 'Hero',
    key: 'hp',
    label: 'Current Health',
    type: 'integer',
    unit: 'HP',
    min: 1,
    max: 9999,
    description: 'Active hit points at the moment the save was created.',
  },
  'hero.max_hp': {
    section: 'Hero',
    key: 'max_hp',
    label: 'Maximum Health',
    type: 'integer',
    unit: 'HP',
    min: 10,
    max: 9999,
    recommendedMax: 2500,
    description: 'Base maximum hit points before temporary buffs.',
  },
  'hero.stamina_regen': {
    section: 'Hero',
    key: 'stamina_regen',
    label: 'Stamina Recovery Rate',
    type: 'float',
    unit: 'pts/sec',
    min: 0.5,
    max: 50.0,
    recommendedMax: 15.0,
    description: 'Multiplier for stamina recovery per second.',
  },
  'inventory.gold': {
    section: 'Inventory',
    key: 'gold',
    label: 'Gold Coins',
    type: 'integer',
    unit: 'Gold',
    min: 0,
    max: 9999999,
    recommendedMax: 999999,
    description: 'Carried currency. Values above 999,999 may wrap in older vendor menus.',
  },
  'inventory.healing_tonics': {
    section: 'Inventory',
    key: 'healing_tonics',
    label: 'Healing Tonics',
    type: 'integer',
    unit: 'items',
    min: 0,
    max: 99,
    description: 'Consumable tonics in quick-slot pouch (stack limit 99).',
  },
  'world.region': {
    section: 'World',
    key: 'region',
    label: 'Current Region',
    type: 'enum',
    options: ['Briarwood Outpost', 'Sunken Causeway', 'Highspire Citadel', 'Ashen Reach'],
    description: 'Active map zone ID where the player spawns on load.',
  },
  'world.fast_travel_unlocked': {
    section: 'World',
    key: 'fast_travel_unlocked',
    label: 'Fast Travel Unlocked',
    type: 'boolean',
    description: 'Whether the regional waystone network is active.',
  },
  'telemetry.unknown_telemetry_flag': {
    section: 'Undocumented',
    key: 'unknown_telemetry_flag',
    label: 'unknown_telemetry_flag',
    type: 'unknown',
    readOnly: true,
    unknownMeaning: true,
    description:
      'Unknown field meaning: Not documented in the Aethervale v1.0 specification. Open Save Studio preserves this value unchanged rather than guessing.',
  },
  'telemetry.legacy_seed_hex': {
    section: 'Undocumented',
    key: 'legacy_seed_hex',
    label: 'legacy_seed_hex',
    type: 'unknown',
    readOnly: true,
    unknownMeaning: true,
    description:
      'Unknown field meaning: Appears as an 8-character hex value in sample saves, but its exact runtime purpose is undocumented. Preserved read-only.',
  },
};

type RawLine =
  | { kind: 'blank'; raw: string }
  | { kind: 'comment'; raw: string }
  | { kind: 'section'; raw: string; section: string }
  | { kind: 'kv'; raw: string; section: string; key: string; value: string; fieldId: string }
  | { kind: 'checksum'; raw: string; checksum: string };

function coerceFieldValue(spec: FieldSpec | undefined, rawValue: string): { ok: true; value: FieldValue } | { ok: false; error: string } {
  if (!spec || spec.type === 'unknown' || spec.type === 'string' || spec.type === 'enum') {
    return { ok: true, value: rawValue };
  }
  if (spec.type === 'integer') {
    if (!/^-?\d+$/.test(rawValue)) {
      return { ok: false, error: `Expected an integer for "${spec.label}", found "${rawValue}".` };
    }
    return { ok: true, value: Number.parseInt(rawValue, 10) };
  }
  if (spec.type === 'float') {
    if (!/^-?\d+(\.\d+)?$/.test(rawValue)) {
      return { ok: false, error: `Expected a decimal number for "${spec.label}", found "${rawValue}".` };
    }
    return { ok: true, value: Number.parseFloat(rawValue) };
  }
  if (spec.type === 'boolean') {
    if (rawValue !== 'true' && rawValue !== 'false') {
      return { ok: false, error: `Expected "true" or "false" for "${spec.label}", found "${rawValue}".` };
    }
    return { ok: true, value: rawValue === 'true' };
  }
  return { ok: true, value: rawValue };
}

function splitPayloadAndChecksum(text: string): {
  lines: string[];
  payloadForCrc: string;
  checksumLineIndex: number;
  declaredChecksum?: string;
} {
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  let checksumLineIndex = -1;
  let declaredChecksum: string | undefined;

  for (let i = lines.length - 1; i >= 0; i--) {
    const trimmed = lines[i].trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith(CHECKSUM_PREFIX)) {
      checksumLineIndex = i;
      declaredChecksum = trimmed.slice(CHECKSUM_PREFIX.length).trim().toUpperCase();
    }
    break;
  }

  const bodyLines = checksumLineIndex >= 0 ? lines.slice(0, checksumLineIndex) : lines;
  const payloadForCrc = bodyLines.join('\n').replace(/\n+$/, '') + '\n';
  return { lines, payloadForCrc, checksumLineIndex, declaredChecksum };
}

export const aethervaleTextPlugin: SaveFormatPlugin = {
  metadata: {
    id: 'aethervale-chronicle-text-v1',
    apiVersion: PLUGIN_API_VERSION,
    name: 'Aethervale Text Save Plugin',
    gameTitle: 'Aethervale Chronicle (Fictional Sample)',
    gameVersion: '1.0',
    platform: 'Cross-Platform (PC / Mac / Linux)',
    formatName: 'Aethervale INI Text Save (.avsav)',
    extensions: ['.avsav'],
    isFictionalSample: true,
    testStatus: 'Verified',
    documentationSummary:
      'Openly documented fictional UTF-8 key-value save format with a # AETHERVALE_SAVE_V1 header and trailing # CRC32 checksum.',
    limitations: [
      'Demonstrates a fictional sample format only; does not support real commercial games.',
      'Undocumented fields in [telemetry] are intentionally kept read-only and never guessed.',
      'Requires a valid # AETHERVALE_SAVE_V1 header and matching CRC-32 footer.',
    ],
  },

  detect(fileName: string, bytes: Uint8Array): DetectionResult {
    const lowerName = fileName.toLowerCase();
    const hasExt = lowerName.endsWith('.avsav');
    const previewBytes = bytes.subarray(0, Math.min(bytes.byteLength, 256));
    const decoded = safeDecodeUtf8(previewBytes);
    const hasMagic = decoded.ok && decoded.text.trimStart().startsWith(HEADER_MAGIC);

    if (hasExt && hasMagic) {
      return {
        matched: true,
        confidence: 'High',
        indicators: ['File extension .avsav', `Header magic "${HEADER_MAGIC}"`],
        reason: 'Both file extension and documented v1 header magic match Aethervale Chronicle.',
      };
    }
    if (hasMagic) {
      return {
        matched: true,
        confidence: 'Medium',
        indicators: [`Header magic "${HEADER_MAGIC}"`],
        reason: 'Header magic matches Aethervale Chronicle, though the file extension is non-standard.',
      };
    }
    if (hasExt) {
      return {
        matched: true,
        confidence: 'Low',
        indicators: ['File extension .avsav'],
        reason: 'File uses the .avsav extension, but the documented # AETHERVALE_SAVE_V1 header was not found.',
      };
    }
    return {
      matched: false,
      confidence: 'Unsupported',
      indicators: [],
      reason: 'Does not match .avsav extension or # AETHERVALE_SAVE_V1 header.',
    };
  },

  async parse(_fileName: string, bytes: Uint8Array): Promise<ParseResult> {
    const decoded = safeDecodeUtf8(bytes);
    if (decoded.ok === false) {
      return { ok: false, error: decoded.error };
    }

    const { lines, payloadForCrc, checksumLineIndex, declaredChecksum } = splitPayloadAndChecksum(
      decoded.text,
    );

    const firstNonEmpty = lines.find((l) => l.trim().length > 0)?.trim();
    if (firstNonEmpty !== HEADER_MAGIC) {
      return {
        ok: false,
        error: `Missing required "${HEADER_MAGIC}" header on the first line. Refusing to parse unverified text.`,
      };
    }

    if (!declaredChecksum || !/^[0-9A-F]{8}$/.test(declaredChecksum)) {
      return {
        ok: false,
        error: 'Save file is missing a valid trailing "# CRC32: XXXXXXXX" integrity footer (file may be truncated).',
      };
    }

    const actualCrc = computeCrc32Hex(payloadForCrc);
    if (actualCrc !== declaredChecksum) {
      return {
        ok: false,
        error: `Checksum mismatch: file declares CRC32 ${declaredChecksum}, but computed ${actualCrc}. File may be corrupted or manually altered.`,
      };
    }

    let currentSection = '';
    const rawLines: RawLine[] = [];
    const fields: SaveField[] = [];
    const seenIds = new Set<string>();

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      if (i === checksumLineIndex) {
        rawLines.push({ kind: 'checksum', raw: line, checksum: declaredChecksum });
        continue;
      }
      if (trimmed.length === 0) {
        rawLines.push({ kind: 'blank', raw: line });
        continue;
      }
      if (trimmed.startsWith('#') || trimmed.startsWith(';')) {
        rawLines.push({ kind: 'comment', raw: line });
        continue;
      }
      const sectionMatch = /^\[([a-zA-Z0-9_]+)\]$/.exec(trimmed);
      if (sectionMatch) {
        currentSection = sectionMatch[1];
        rawLines.push({ kind: 'section', raw: line, section: currentSection });
        continue;
      }
      const eqIndex = line.indexOf('=');
      if (eqIndex <= 0 || !currentSection) {
        return {
          ok: false,
          error: `Malformed syntax on line ${i + 1}: "${trimmed.slice(0, 60)}". Expected "[section]" or "key=value".`,
        };
      }

      const key = line.slice(0, eqIndex).trim();
      const rawValue = line.slice(eqIndex + 1).trim();
      if (!/^[a-zA-Z0-9_]+$/.test(key)) {
        return {
          ok: false,
          error: `Invalid key name "${key}" on line ${i + 1}.`,
        };
      }

      const fieldId = `${currentSection}.${key}`;
      if (seenIds.has(fieldId)) {
        return {
          ok: false,
          error: `Duplicate field "${fieldId}" detected on line ${i + 1}.`,
        };
      }
      seenIds.add(fieldId);

      const spec = FIELD_SPECS[fieldId];
      const coerced = coerceFieldValue(spec, rawValue);
      if (coerced.ok === false) {
        return { ok: false, error: `Line ${i + 1}: ${coerced.error}` };
      }

      rawLines.push({
        kind: 'kv',
        raw: line,
        section: currentSection,
        key,
        value: rawValue,
        fieldId,
      });

      if (spec) {
        fields.push({
          id: fieldId,
          section: spec.section,
          key: spec.key,
          label: spec.label,
          value: coerced.value,
          type: spec.type,
          unit: spec.unit,
          min: spec.min,
          max: spec.max,
          recommendedMin: spec.recommendedMin,
          recommendedMax: spec.recommendedMax,
          options: spec.options,
          readOnly: spec.readOnly,
          unknownMeaning: spec.unknownMeaning,
          description: spec.description,
        });
      } else {
        fields.push({
          id: fieldId,
          section: 'Undocumented',
          key,
          label: key,
          value: coerced.value,
          type: 'unknown',
          readOnly: true,
          unknownMeaning: true,
          description:
            'Unknown field meaning: Not part of the documented Aethervale v1.0 schema. Preserved read-only without guessing.',
        });
      }
    }

    if (fields.length === 0) {
      return { ok: false, error: 'Save file contained no readable fields.' };
    }

    return {
      ok: true,
      data: {
        pluginId: this.metadata.id,
        formatVersion: '1.0',
        fields,
        rawHeaderNote: 'Verified UTF-8 text save with matching CRC-32 checksum.',
        originalChecksum: declaredChecksum,
        internalContext: { rawLines },
      },
    };
  },

  validateField(field: SaveField, nextValue: FieldValue, allFields: SaveField[]): ValidationIssue[] {
    const issues: ValidationIssue[] = [];

    if (field.readOnly || field.unknownMeaning) {
      if (nextValue !== field.value) {
        issues.push({
          fieldId: field.id,
          severity: 'error',
          message: `"${field.label}" is read-only because its purpose is undocumented.`,
        });
      }
      return issues;
    }

    if (field.type === 'string') {
      const str = String(nextValue);
      if (str.trim().length === 0) {
        issues.push({
          fieldId: field.id,
          severity: 'error',
          message: `${field.label} cannot be empty.`,
        });
      } else if (str.length > 32) {
        issues.push({
          fieldId: field.id,
          severity: 'error',
          message: `${field.label} must be 32 characters or fewer (currently ${str.length}).`,
        });
      } else if (/[\r\n=]/.test(str)) {
        issues.push({
          fieldId: field.id,
          severity: 'error',
          message: `${field.label} cannot contain line breaks or "=" characters.`,
        });
      }
    }

    if (field.type === 'integer') {
      if (typeof nextValue !== 'number' || !Number.isInteger(nextValue)) {
        issues.push({
          fieldId: field.id,
          severity: 'error',
          message: `${field.label} must be a whole number.`,
        });
        return issues;
      }
      if (field.min !== undefined && nextValue < field.min) {
        issues.push({
          fieldId: field.id,
          severity: 'error',
          message: `${field.label} must be at least ${field.min}.`,
        });
      }
      if (field.max !== undefined && nextValue > field.max) {
        issues.push({
          fieldId: field.id,
          severity: 'error',
          message: `${field.label} cannot exceed ${field.max.toLocaleString()}.`,
        });
      }
      if (field.recommendedMax !== undefined && nextValue > field.recommendedMax && (field.max === undefined || nextValue <= field.max)) {
        issues.push({
          fieldId: field.id,
          severity: 'warning',
          message: `${field.label} above ${field.recommendedMax.toLocaleString()} may cause UI overflow or progression glitches in older builds.`,
        });
      }
    }

    if (field.type === 'float') {
      if (typeof nextValue !== 'number' || Number.isNaN(nextValue) || !Number.isFinite(nextValue)) {
        issues.push({
          fieldId: field.id,
          severity: 'error',
          message: `${field.label} must be a valid decimal number.`,
        });
        return issues;
      }
      if (field.min !== undefined && nextValue < field.min) {
        issues.push({
          fieldId: field.id,
          severity: 'error',
          message: `${field.label} must be at least ${field.min}.`,
        });
      }
      if (field.max !== undefined && nextValue > field.max) {
        issues.push({
          fieldId: field.id,
          severity: 'error',
          message: `${field.label} cannot exceed ${field.max}.`,
        });
      }
      if (field.recommendedMax !== undefined && nextValue > field.recommendedMax && (field.max === undefined || nextValue <= field.max)) {
        issues.push({
          fieldId: field.id,
          severity: 'warning',
          message: `Values above ${field.recommendedMax} may feel unnatural during gameplay.`,
        });
      }
    }

    if (field.type === 'enum' && field.options) {
      if (!field.options.includes(String(nextValue))) {
        issues.push({
          fieldId: field.id,
          severity: 'error',
          message: `${field.label} must be one of: ${field.options.join(', ')}.`,
        });
      }
    }

    if (field.id === 'hero.hp') {
      const maxHpField = allFields.find((f) => f.id === 'hero.max_hp');
      if (
        maxHpField &&
        typeof nextValue === 'number' &&
        typeof maxHpField.value === 'number' &&
        nextValue > maxHpField.value
      ) {
        issues.push({
          fieldId: field.id,
          severity: 'warning',
          message: `Current Health (${nextValue}) is higher than Maximum Health (${maxHpField.value}). The game may clamp it on load.`,
        });
      }
    }

    return issues;
  },

  validateAll(fields: SaveField[]): ValidationIssue[] {
    const allIssues: ValidationIssue[] = [];
    for (const field of fields) {
      allIssues.push(...this.validateField(field, field.value, fields));
    }
    return allIssues;
  },

  async serialize(parsed: ParsedSave, updatedFields: SaveField[]): Promise<SerializeResult> {
    const rawLines = parsed.internalContext.rawLines as RawLine[] | undefined;
    if (!Array.isArray(rawLines)) {
      return { ok: false, error: 'Missing internal parse context for round-trip serialization.' };
    }

    const fieldMap = new Map(updatedFields.map((f) => [f.id, f]));
    const bodyLines: string[] = [];

    for (const entry of rawLines) {
      if (entry.kind === 'checksum') continue;
      if (entry.kind === 'kv') {
        const updated = fieldMap.get(entry.fieldId);
        const valueStr = updated ? String(updated.value) : entry.value;
        bodyLines.push(`${entry.key}=${valueStr}`);
      } else {
        bodyLines.push(entry.raw);
      }
    }

    const payload = bodyLines.join('\n').replace(/\n+$/, '') + '\n';
    const crc = computeCrc32Hex(payload);
    const fullText = `${payload}${CHECKSUM_PREFIX} ${crc}\n`;
    return {
      ok: true,
      bytes: new TextEncoder().encode(fullText),
      checksum: crc,
    };
  },

  async verifyIntegrity(bytes: Uint8Array): Promise<IntegrityCheckResult> {
    const decoded = safeDecodeUtf8(bytes);
    if (decoded.ok === false) {
      return {
        valid: false,
        summary: 'Integrity check failed: file is not valid UTF-8 text.',
        details: [decoded.error],
      };
    }
    const { lines, payloadForCrc, declaredChecksum } = splitPayloadAndChecksum(decoded.text);
    const hasHeader = lines.find((l) => l.trim().length > 0)?.trim() === HEADER_MAGIC;
    if (!hasHeader) {
      return {
        valid: false,
        summary: 'Integrity check failed: missing Aethervale v1 header.',
        details: [`Expected first line to be "${HEADER_MAGIC}".`],
      };
    }
    if (!declaredChecksum) {
      return {
        valid: false,
        summary: 'Integrity check failed: missing CRC-32 footer.',
        details: ['No "# CRC32:" trailer was found at the end of the file.'],
      };
    }
    const actualCrc = computeCrc32Hex(payloadForCrc);
    if (actualCrc !== declaredChecksum) {
      return {
        valid: false,
        summary: `Integrity check failed: CRC-32 mismatch (${declaredChecksum} vs ${actualCrc}).`,
        details: [
          `Declared checksum: ${declaredChecksum}`,
          `Computed checksum: ${actualCrc}`,
        ],
      };
    }
    return {
      valid: true,
      summary: `Verified intact (CRC-32 ${actualCrc}).`,
      details: [
        `Header "${HEADER_MAGIC}" present`,
        `Computed CRC-32 matches trailer (${actualCrc})`,
      ],
    };
  },
};
