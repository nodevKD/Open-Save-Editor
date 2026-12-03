import { computeCrc32Hex } from '../core/crypto';
import { createSampleVaultBytes } from './aethervaleVaultPlugin';

export interface SampleSaveDefinition {
  id: string;
  fileName: string;
  label: string;
  kind: 'valid-text' | 'encrypted-vault' | 'malformed' | 'unsupported';
  description: string;
  passphraseHint?: string;
  buildBytes: () => Promise<Uint8Array>;
}

const VALID_AETHERVALE_BODY = `# AETHERVALE_SAVE_V1
# Fictional sample save file for Open Save Studio testing

[meta]
slot_name=Briarwood Arrival
playtime_minutes=185
difficulty=Standard

[hero]
name=Rowan Vale
level=12
hp=240
max_hp=280
stamina_regen=4.5

[inventory]
gold=1450
healing_tonics=7

[world]
region=Briarwood Outpost
fast_travel_unlocked=true

[telemetry]
unknown_telemetry_flag=0x04A1
legacy_seed_hex=7F3B9C10
`;

export function buildValidAethervaleText(): string {
  const crc = computeCrc32Hex(VALID_AETHERVALE_BODY);
  return `${VALID_AETHERVALE_BODY}# CRC32: ${crc}\n`;
}

export const SAMPLE_SAVES: SampleSaveDefinition[] = [
  {
    id: 'sample-avsav-valid',
    fileName: 'aethervale_hero_slot1.avsav',
    label: 'Aethervale Chronicle (Valid .avsav)',
    kind: 'valid-text',
    description: 'Verified fictional text save with CRC-32 checksum and 2 undocumented telemetry fields.',
    buildBytes: async () => new TextEncoder().encode(buildValidAethervaleText()),
  },
  {
    id: 'sample-avvault-encrypted',
    fileName: 'aethervale_vault_slot2.avvault',
    label: 'Aethervale Encrypted Vault (.avvault)',
    kind: 'encrypted-vault',
    description: 'Fictional AES-256-GCM encrypted archive requiring a local passphrase.',
    passphraseHint: 'aethervale-demo-key',
    buildBytes: async () => createSampleVaultBytes(buildValidAethervaleText(), 'aethervale-demo-key'),
  },
  {
    id: 'sample-avsav-malformed',
    fileName: 'corrupt_truncated.avsav',
    label: 'Malformed / Corrupted Save (.avsav)',
    kind: 'malformed',
    description: 'Test fixture with altered gold value and broken CRC-32 checksum to verify safe error handling.',
    buildBytes: async () =>
      new TextEncoder().encode(
        VALID_AETHERVALE_BODY.replace('gold=1450', 'gold=99999999') + '# CRC32: 00000000\n',
      ),
  },
  {
    id: 'sample-unknown-bin',
    fileName: 'unknown_engine_save.bin',
    label: 'Unsupported Binary Format (.bin)',
    kind: 'unsupported',
    description: 'Unrecognized binary header used to verify explicit unsupported-format labeling and hex preview.',
    buildBytes: async () =>
      new Uint8Array([
        0x55, 0x4e, 0x4b, 0x4e, 0x00, 0x01, 0x00, 0x04,
        0xde, 0xad, 0xbe, 0xef, 0x4f, 0x53, 0x53, 0x21,
        0x10, 0x20, 0x30, 0x40, 0x00, 0x00, 0x05, 0xaa,
      ]),
  },
];
