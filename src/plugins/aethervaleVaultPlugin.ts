import { computeSha256Hex, decryptAesGcmJson, encryptAesGcmJson } from '../core/crypto';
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
import { aethervaleTextPlugin } from './aethervaleTextPlugin';

const VAULT_MAGIC = 'AETHERVALE_ENCRYPTED_VAULT_V1';

interface VaultContainer {
  format: typeof VAULT_MAGIC;
  cipher: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256-100K';
  salt: string;
  iv: string;
  ciphertext: string;
  plaintextSha256?: string;
}

function tryParseVaultJson(bytes: Uint8Array): { ok: true; vault: VaultContainer } | { ok: false; error: string } {
  const decoded = safeDecodeUtf8(bytes);
  if (decoded.ok === false) {
    return { ok: false, error: decoded.error };
  }
  try {
    const obj = JSON.parse(decoded.text) as Partial<VaultContainer>;
    if (obj?.format !== VAULT_MAGIC) {
      return { ok: false, error: 'Missing AETHERVALE_ENCRYPTED_VAULT_V1 format marker.' };
    }
    if (
      obj.cipher !== 'AES-256-GCM' ||
      typeof obj.salt !== 'string' ||
      typeof obj.iv !== 'string' ||
      typeof obj.ciphertext !== 'string'
    ) {
      return { ok: false, error: 'Encrypted vault header is incomplete or malformed.' };
    }
    return { ok: true, vault: obj as VaultContainer };
  } catch {
    return { ok: false, error: 'Encrypted vault is not valid JSON.' };
  }
}

export async function createSampleVaultBytes(
  innerSaveText: string,
  passphrase: string,
): Promise<Uint8Array> {
  const plainBytes = new TextEncoder().encode(innerSaveText);
  const plaintextSha256 = await computeSha256Hex(plainBytes);
  const encrypted = await encryptAesGcmJson(plainBytes, passphrase);
  const container: VaultContainer = {
    format: VAULT_MAGIC,
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256-100K',
    salt: encrypted.salt,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
    plaintextSha256,
  };
  return new TextEncoder().encode(JSON.stringify(container, null, 2) + '\n');
}

export const aethervaleVaultPlugin: SaveFormatPlugin = {
  metadata: {
    id: 'aethervale-encrypted-vault-v1',
    apiVersion: PLUGIN_API_VERSION,
    name: 'Aethervale Encrypted Archive Plugin',
    gameTitle: 'Aethervale Chronicle Vault (Fictional Sample)',
    gameVersion: '1.0',
    platform: 'Cross-Platform (Local WebCrypto AES-256-GCM)',
    formatName: 'Aethervale Encrypted Vault (.avvault)',
    extensions: ['.avvault'],
    isFictionalSample: true,
    isEncryptedArchive: true,
    testStatus: 'Verified',
    documentationSummary:
      'Openly documented fictional encrypted archive container using PBKDF2-SHA256 (100k iterations) + AES-256-GCM decrypted 100% locally in memory.',
    limitations: [
      'Demonstrates an openly documented fictional encrypted archive format; requires the archive passphrase to unlock.',
      'Does not crack or bypass undocumented DRM or proprietary console encryption.',
      'Passphrases are never stored on disk or transmitted over the network.',
    ],
  },

  detect(fileName: string, bytes: Uint8Array): DetectionResult {
    const hasExt = fileName.toLowerCase().endsWith('.avvault');
    const parsed = tryParseVaultJson(bytes);
    if (hasExt && parsed.ok) {
      return {
        matched: true,
        confidence: 'High',
        requiresPassphrase: true,
        indicators: ['File extension .avvault', `Container magic "${VAULT_MAGIC}"`, 'AES-256-GCM envelope'],
        reason: 'Matches documented Aethervale Encrypted Vault archive format. Local passphrase required to decrypt.',
      };
    }
    if (parsed.ok) {
      return {
        matched: true,
        confidence: 'Medium',
        requiresPassphrase: true,
        indicators: [`Container magic "${VAULT_MAGIC}"`],
        reason: 'Encrypted vault structure detected, though the extension is non-standard.',
      };
    }
    if (hasExt) {
      return {
        matched: true,
        confidence: 'Low',
        requiresPassphrase: true,
        indicators: ['File extension .avvault'],
        reason: 'File uses .avvault extension, but encrypted vault envelope could not be confirmed.',
      };
    }
    return {
      matched: false,
      confidence: 'Unsupported',
      indicators: [],
      reason: 'Does not match .avvault extension or encrypted vault container.',
    };
  },

  async parse(
    fileName: string,
    bytes: Uint8Array,
    options?: { passphrase?: string },
  ): Promise<ParseResult> {
    const vaultCheck = tryParseVaultJson(bytes);
    if (vaultCheck.ok === false) {
      return { ok: false, error: vaultCheck.error };
    }
    const passphrase = options?.passphrase?.trim();
    if (!passphrase) {
      return {
        ok: false,
        needsPassphrase: true,
        error: 'This archive is encrypted with AES-256-GCM. Enter the passphrase locally to unlock and inspect it.',
      };
    }

    let decryptedBytes: Uint8Array;
    try {
      decryptedBytes = await decryptAesGcmJson(vaultCheck.vault, passphrase);
    } catch {
      return {
        ok: false,
        needsPassphrase: true,
        error: 'Decryption failed: incorrect passphrase or tampered AES-GCM authentication tag.',
      };
    }

    if (vaultCheck.vault.plaintextSha256) {
      const actualSha = await computeSha256Hex(decryptedBytes);
      if (actualSha !== vaultCheck.vault.plaintextSha256) {
        return {
          ok: false,
          error: 'Decrypted payload SHA-256 does not match archive header digest.',
        };
      }
    }

    const innerParsed = await aethervaleTextPlugin.parse(fileName, decryptedBytes);
    if (innerParsed.ok === false) {
      return {
        ok: false,
        error: `Vault decrypted, but inner save payload is invalid: ${innerParsed.error}`,
      };
    }

    return {
      ok: true,
      data: {
        ...innerParsed.data,
        pluginId: this.metadata.id,
        rawHeaderNote: 'Decrypted locally via PBKDF2-SHA256 + AES-256-GCM; inner CRC-32 verified.',
        internalContext: {
          ...innerParsed.data.internalContext,
          innerParsedData: innerParsed.data,
        },
      },
    };
  },

  validateField(field: SaveField, nextValue: FieldValue, allFields: SaveField[]): ValidationIssue[] {
    return aethervaleTextPlugin.validateField(field, nextValue, allFields);
  },

  validateAll(fields: SaveField[]): ValidationIssue[] {
    return aethervaleTextPlugin.validateAll(fields);
  },

  async serialize(
    parsed: ParsedSave,
    updatedFields: SaveField[],
    options?: { passphrase?: string },
  ): Promise<SerializeResult> {
    const passphrase = options?.passphrase?.trim();
    if (!passphrase) {
      return {
        ok: false,
        error: 'Passphrase is required to re-encrypt the archive before saving.',
      };
    }
    const innerParsed = (parsed.internalContext.innerParsedData as ParsedSave | undefined) ?? parsed;
    const innerSerialized = await aethervaleTextPlugin.serialize(innerParsed, updatedFields);
    if (innerSerialized.ok === false) {
      return innerSerialized;
    }

    const plaintextSha256 = await computeSha256Hex(innerSerialized.bytes);
    const encrypted = await encryptAesGcmJson(innerSerialized.bytes, passphrase);
    const container: VaultContainer = {
      format: VAULT_MAGIC,
      cipher: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA256-100K',
      salt: encrypted.salt,
      iv: encrypted.iv,
      ciphertext: encrypted.ciphertext,
      plaintextSha256,
    };

    const jsonBytes = new TextEncoder().encode(JSON.stringify(container, null, 2) + '\n');
    return {
      ok: true,
      bytes: jsonBytes,
      checksum: `${innerSerialized.checksum} (AES-GCM)`,
    };
  },

  async verifyIntegrity(
    bytes: Uint8Array,
    options?: { passphrase?: string },
  ): Promise<IntegrityCheckResult> {
    const vaultCheck = tryParseVaultJson(bytes);
    if (vaultCheck.ok === false) {
      return {
        valid: false,
        summary: 'Encrypted archive header check failed.',
        details: [vaultCheck.error],
      };
    }
    if (!options?.passphrase) {
      return {
        valid: true,
        summary: 'Encrypted archive envelope is structurally valid (unlock with passphrase to verify inner CRC-32).',
        details: ['Valid JSON envelope', `Cipher: ${vaultCheck.vault.cipher}`, `KDF: ${vaultCheck.vault.kdf}`],
      };
    }
    const parsed = await this.parse('verify.avvault', bytes, options);
    if (parsed.ok === false) {
      return {
        valid: false,
        summary: parsed.error,
        details: ['Failed AES-GCM authentication or inner CRC-32 check.'],
      };
    }
    return {
      valid: true,
      summary: `Archive decrypted & verified intact (inner CRC-32 ${parsed.data.originalChecksum}).`,
      details: [
        'AES-256-GCM authentication tag verified',
        `Inner SHA-256 digest verified`,
        `Inner save CRC-32 ${parsed.data.originalChecksum} verified`,
      ],
    };
  },
};
