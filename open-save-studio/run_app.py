"""Entry point for launching Open Save Studio."""

from __future__ import annotations

import sys
from pathlib import Path

from PySide6.QtWidgets import QApplication

from app.main_window import MainWindow


def _resolve_resource_root() -> Path:
    frozen_root = getattr(sys, "_MEIPASS", None)
    if frozen_root:
        return Path(frozen_root)
    return Path(__file__).resolve().parent


def main() -> int:
    app = QApplication(sys.argv)
    app.setApplicationName("Open Save Studio")

    resource_root = _resolve_resource_root()
    demo_fixture = resource_root / "tests" / "fixtures" / "sample_save.json"

    window = MainWindow(demo_fixture_path=demo_fixture)
    window.show()
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
