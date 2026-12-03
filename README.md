# Open Save Studio

Open Save Studio is a safe, local-first, modular save-file inspector and editor built with a versioned plugin architecture.

## Core Principles

- **Explicit Format Support**: Never claims support for every game or engine. Unknown formats are clearly labeled **Unsupported** and shown with a read-only 256-byte hex preview.
- **Backup-First Workflow**: Automatically creates a timestamped SHA-256 verified backup before allowing any edits.
- **Safe Output**: Distinguishes **Preview**, **Save as New File** (default), and **Replace Original** (requires explicit confirmation). All writes are staged in memory, checksummed, and re-parsed before finalizing.
- **Privacy-First**: Save inspection, AES-256-GCM archive decryption, validation, and backups run 100% locally. Optional AI format research and tool search is disabled by default behind an explicit opt-in privacy gate.

## Verified Supported Formats

| Game / Title | Version | Platform | Format | Status |
| :--- | :--- | :--- | :--- | :--- |
| Aethervale Chronicle (Fictional Sample) | 1.0 | Cross-Platform | `.avsav` (UTF-8 INI + CRC-32) | Verified |
| Aethervale Chronicle Vault (Fictional Sample) | 1.0 | Cross-Platform | `.avvault` (PBKDF2-SHA256 + AES-256-GCM) | Verified |

## Limitations

- Support must be added and verified format-by-format via isolated plugins.
- Commercial game saves and proprietary console encryption are not supported unless a documented, tested plugin is explicitly installed.
- Undocumented fields inside supported formats are locked read-only rather than guessed.

## Setup, Build, and Tests

```bash
npm install
npm test      # Runs unit, round-trip, backup, encryption, and malformed-file tests
npm run lint  # TypeScript check
npm run build # Production client bundle
npm run dev   # Start local server on http://localhost:3000
```

## Dependencies & Licenses

- `react`, `react-dom` (MIT)
- `lucide-react` (ISC)
- `tailwindcss`, `@tailwindcss/vite` (MIT)
- `express` (MIT)
- `@google/genai` (Apache-2.0) — used only for opt-in server-side format research
- `vite`, `tsx`, `typescript` (MIT / Apache-2.0)
- `dotenv` (BSD-2-Clause)
