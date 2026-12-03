# Open Save Studio

Open Save Studio is a safe, 100% offline desktop application for inspecting and editing local game-save files using isolated, format-specific plugins.

## Honest Compatibility Limits

Open Save Studio **does not** claim compatibility with every game, engine, or platform.

Currently included plugins:

1. **`OpenSave Demo 1`** (`plugins/fictional_sample/`) — A fictional JSON demonstration format (`version: 1`) defined in `plugins/fictional_sample/sample_format.md`.
2. **`Minecraft Java NBT`** (`plugins/nbt_java/`) — Publicly documented Big-Endian Named Binary Tag files (`.dat` / `.nbt` in GZIP, zlib, or uncompressed containers). Bedrock Little-Endian `level.dat` and `.mca` region files are **not** supported.

- **All other files:** Shown as **Unsupported format** and refused for editing unless a verified plugin recognizes them.
- **Unknown fields:** Unrecognized keys and NBT tags inside a supported file are preserved intact and displayed read-only without guessing what they control.

## Safety Features (Informed by Open-Source Save Editors)

- **Layered codecs & limits (`app/codecs.py`)**: Bounded GZIP/zlib decompression (`16 MiB` limit) prevents zip-bomb memory exhaustion; NBT nesting depth is capped at `64`.
- **Strict validation (`app/validation.py`)**: Rejects missing fields, out-of-range numbers, control characters, and booleans (`true`/`false`) where whole numbers are expected.
- **Session Undo/Redo & Preview (`app/history.py`)**: Step backward/forward during an editing session, inspect a before/after diff table, and export a human-readable change summary.
- **Atomic writes & SHA-256 backups (`app/backup_manager.py`, `app/file_workflow.py`)**: Writes to a temporary file first, re-parses and re-validates it, and creates a SHA-256-verified backup in `open_save_studio_backups/` before replacing an original file.

## Dependencies & Licenses

- **Python 3.11+** (Python Software Foundation License) — Standard library (`json`, `struct`, `zlib`, `gzip`, `pathlib`, `hashlib`, `tempfile`, `logging`, `unittest`).
- **PySide6 >= 6.6.0** (LGPL-3.0 / GPL-3.0 / Commercial Qt License) — Cross-platform desktop graphical interface.
- **PyInstaller >= 6.6.0** *(build-time optional)* (GPL-2.0 with bootloader exception) — Packages standalone executables for Linux, Windows, and macOS.

## Quick Setup After `git clone`

### Mabox OS / Manjaro / Arch Linux (Recommended One-Command Setup)

```bash
git clone <YOUR_GITHUB_REPO_URL>
cd <REPO_NAME>/open-save-studio
chmod +x scripts/setup_mabox.sh
./scripts/setup_mabox.sh
```

Or build & install a native Arch/Mabox pacman package directly from your clone:

```bash
cd <REPO_NAME>/open-save-studio/packaging/arch
makepkg -si
open-save-studio
```

### Windows (PowerShell)

```powershell
git clone <YOUR_GITHUB_REPO_URL>
cd <REPO_NAME>\open-save-studio
py -3.11 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m unittest discover -s tests -v
python run_app.py
```

### macOS & Other Linux Distros

```bash
git clone <YOUR_GITHUB_REPO_URL>
cd <REPO_NAME>/open-save-studio
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python3 -m unittest discover -s tests -v
python run_app.py
```

## Building Standalone Native Releases

Build a standalone desktop bundle locally:

```bash
pip install pyinstaller>=6.6.0
python scripts/build_native.py
```

### Automatic GitHub Releases

`.github/workflows/build-and-release.yml` tests on Linux, Windows, and macOS and builds standalone native bundles for all three platforms. Pushing a tag such as:

```bash
git tag v0.2.0
git push origin v0.2.0
```

automatically attaches `open-save-studio-linux-x86_64.tar.gz`, `open-save-studio-windows-x86_64.zip`, `open-save-studio-macos-universal.zip`, and `SHA256SUMS.txt` to your GitHub Releases page.

## Privacy & Local Logging

- 100% offline processing: zero accounts, ads, telemetry, cloud syncing, or network requests.
- Minimal operational error notes (without save file contents) are stored locally in `~/.open_save_studio/logs/open_save_studio.log`.
