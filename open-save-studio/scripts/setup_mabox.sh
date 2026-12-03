#!/usr/bin/env bash
set -euo pipefail

# One-command setup & verification script for Mabox OS / Manjaro / Arch Linux
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

echo "==> Installing Python & Qt6/Openbox X11 dependencies via pacman..."
sudo pacman -S --needed \
  python \
  xcb-util-cursor \
  libxkbcommon-x11 \
  libxcb \
  xcb-util-image \
  xcb-util-renderutil \
  xcb-util-wm \
  xcb-util-keysyms

cd "${PROJECT_DIR}"

echo "==> Creating virtual environment in .venv..."
python -m venv .venv
# shellcheck disable=SC1091
source .venv/bin/activate

echo "==> Installing Python dependencies..."
pip install --upgrade pip
pip install -r requirements.txt

echo "==> Running Open Save Studio automated tests..."
python -m unittest discover -s tests -v

echo ""
echo "Setup complete! Launch Open Save Studio with:"
echo "  cd \"${PROJECT_DIR}\" && source .venv/bin/activate && python run_app.py"
