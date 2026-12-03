export const PLUGIN_API_VERSION = '1.0.0' as const;

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB safety cap
export const MAX_TEXT_LINES = 50_000;

export type ConfidenceLevel = 'High' | 'Medium' | 'Low' | 'Unsupported';

export type FieldType = 'integer' | 'float' | 'string' | 'boolean' | 'enum' | 'unknown';

export type FieldValue = string | number | boolean;

export interface SaveField {
  id: string;
  section: string;
  key: string;
  label: string;
  value: FieldValue;
  type: FieldType;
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

export interface ValidationIssue {
  fieldId: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface PluginMetadata {
  id: string;
  apiVersion: string;
  name: string;
  gameTitle: string;
  gameVersion: string;
  platform: string;
  formatName: string;
  extensions: string[];
  isFictionalSample: boolean;
  isEncryptedArchive?: boolean;
  testStatus: 'Verified' | 'Experimental' | 'Template';
  documentationSummary: string;
  limitations: string[];
}

export interface DetectionResult {
  matched: boolean;
  confidence: ConfidenceLevel;
  indicators: string[];
  requiresPassphrase?: boolean;
  reason: string;
}

export interface ParsedSave {
  pluginId: string;
  formatVersion: string;
  fields: SaveField[];
  rawHeaderNote?: string;
  originalChecksum?: string;
  internalContext: Record<string, unknown>;
}

export interface IntegrityCheckResult {
  valid: boolean;
  summary: string;
  details: string[];
}

export type ParseResult =
  | { ok: true; data: ParsedSave }
  | { ok: false; error: string; needsPassphrase?: boolean };

export type SerializeResult =
  | { ok: true; bytes: Uint8Array; checksum: string }
  | { ok: false; error: string };

export interface SaveFormatPlugin {
  metadata: PluginMetadata;
  detect(fileName: string, bytes: Uint8Array): DetectionResult;
  parse(
    fileName: string,
    bytes: Uint8Array,
    options?: { passphrase?: string },
  ): Promise<ParseResult>;
  validateField(
    field: SaveField,
    nextValue: FieldValue,
    allFields: SaveField[],
  ): ValidationIssue[];
  validateAll(fields: SaveField[]): ValidationIssue[];
  serialize(
    parsed: ParsedSave,
    updatedFields: SaveField[],
    options?: { passphrase?: string },
  ): Promise<SerializeResult>;
  verifyIntegrity(
    bytes: Uint8Array,
    options?: { passphrase?: string },
  ): Promise<IntegrityCheckResult>;
}

export interface BackupRecord {
  id: string;
  fileName: string;
  pluginId: string;
  createdAt: string;
  sizeBytes: number;
  sha256: string;
  base64Bytes: string;
  note: string;
}

export interface EditLogEntry {
  id: string;
  timestamp: string;
  fieldId: string;
  fieldLabel: string;
  oldValue: FieldValue;
  newValue: FieldValue;
}

export interface DiffEntry {
  fieldId: string;
  label: string;
  section: string;
  before: FieldValue;
  after: FieldValue;
  unit?: string;
}
