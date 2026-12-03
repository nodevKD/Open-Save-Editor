# Open Save Studio

Open Save Studio is a local-only desktop application for inspecting and editing game-save files using isolated, format-specific plugins.

## Honest Compatibility Limits

Open Save Studio **does not** claim compatibility with every game, engine, or platform.

- **Currently supported format:** `OpenSave Demo 1` (a fictional JSON demonstration format, version `1`, defined in `plugins/fictional_sample/sample_format.md`).
- **All other files:** Shown as **Unsupported format** and refused for editing unless a dedicated, tested plugin recognizes them.
- **Unknown fields:** Unrecognized keys inside a supported file are preserved read-only without guessing what they control.

## Dependencies & Licenses

- **Python 3.11+** (Python Software Foundation License) — Standard library (`json`, `pathlib`, `hashlib`, `tempfile`, `logging`, `unittest`, etc.).
- **PySide6 >= 6.6.0** (LGPL-3.0 / GPL-3.0 / Commercial Qt License) — Cross-platform desktop graphical interface.

## Setup, Running, and Testing

### Windows (PowerShell / Command Prompt)

```powershell
cd open-save-studio
py -3.11 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python run_app.py
```

Run tests on Windows:

```powershell
python -m unittest discover -s tests -v
```

### macOS & Linux

```bash
cd open-save-studio
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python run_app.py
```

Run tests on macOS & Linux:

```bash
python3 -m unittest discover -s tests -v
```

## Privacy & Local Logging

- All file reading, parsing, backup creation, and saving happen 100% locally.
- There are no accounts, ads, telemetry, cloud syncing, or network requests.
- Minimal operational error logs (without full save contents) are stored locally in `~/.open_save_studio/logs/open_save_studio.log`.
