# Open Save Studio — Plugin Author Guide

Plugins implement the versioned `SaveFormatPlugin` contract defined in `src/core/types.ts` (`PLUGIN_API_VERSION = "1.0.0"`).

## Isolation Rules

1. Plugins must be pure TypeScript modules operating strictly on the provided `fileName` and `bytes: Uint8Array`.
2. Plugins must **never** make network calls, read unrelated files, or execute content found inside a save file.
3. Always preserve undocumented fields and formatting context (`internalContext`) so unedited round-trips produce identical bytes.
4. Clearly mark unknown fields with `unknownMeaning: true` and `readOnly: true` instead of guessing.

## Required Interface

- `metadata`: Declares `id`, `apiVersion`, `name`, `gameTitle`, `gameVersion`, `platform`, `formatName`, `extensions`, `testStatus`, `documentationSummary`, and `limitations`.
- `detect(fileName, bytes)`: Inspects documented extensions and magic headers; returns `ConfidenceLevel` (`High`, `Medium`, `Low`, or `Unsupported`).
- `parse(fileName, bytes, options?)`: Validates size/header/checksum and returns structured `SaveField[]` plus `internalContext`.
- `validateField` & `validateAll`: Return plain-language `error` (blocks saving) or `warning` (advises user) issues.
- `serialize(parsed, updatedFields, options?)`: Rebuilds the file with updated checksums/encryption tags.
- `verifyIntegrity(bytes, options?)`: Independently validates headers and checksums/tags.

## Testing Checklist for New Plugins

1. **Round-trip fidelity**: `parse` -> `serialize` with zero edits produces identical bytes.
2. **Validation**: Out-of-range or invalid types produce clear `error` messages and keep original bytes untouched.
3. **Malformed input**: Truncated headers, bad checksums, and non-UTF-8 bytes return `{ ok: false, error }` without throwing.
