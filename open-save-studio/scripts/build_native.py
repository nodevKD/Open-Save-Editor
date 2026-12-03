"""Build a standalone native desktop bundle for Open Save Studio using PyInstaller."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path


def main() -> int:
    project_root = Path(__file__).resolve().parent.parent
    sep = ";" if os.name == "nt" else ":"

    dist_dir = project_root / "dist"
    build_dir = project_root / "build"
    shutil.rmtree(dist_dir, ignore_errors=True)
    shutil.rmtree(build_dir, ignore_errors=True)

    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--windowed",
        "--name",
        "OpenSaveStudio",
        "--paths",
        str(project_root),
        "--add-data",
        f"{project_root / 'tests' / 'fixtures' / 'sample_save.json'}{sep}tests/fixtures",
        "--add-data",
        f"{project_root / 'plugins' / 'fictional_sample' / 'sample_format.md'}{sep}plugins/fictional_sample",
        "--add-data",
        f"{project_root / 'plugins' / 'nbt_java' / 'nbt_format.md'}{sep}plugins/nbt_java",
        str(project_root / "run_app.py"),
    ]

    print("Running:", " ".join(cmd))
    subprocess.run(cmd, cwd=project_root, check=True)
    print(f"Standalone build created in: {dist_dir / 'OpenSaveStudio'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
