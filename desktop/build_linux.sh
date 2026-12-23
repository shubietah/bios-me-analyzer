#!/usr/bin/env bash
# ====================================================================
#  Build the Shubietah BIOS-ME Toolkit into standalone Linux binaries.
#  Produces:  dist/biosme-toolkit  (GUI)   dist/biostool  (CLI)
#  Requires: python3, python3-tk, python3-pip
# ====================================================================
set -e
cd "$(dirname "$0")"
echo
echo " Shubietah BIOS-ME Toolkit - Linux build"
echo " ======================================="
echo

if ! command -v python3 >/dev/null; then
  echo "[!] python3 not found. Install: sudo apt install python3 python3-pip python3-tk"
  exit 1
fi
if ! python3 -c "import tkinter" 2>/dev/null; then
  # Without Tkinter, PyInstaller only warns and builds a GUI binary that cannot open a window.
  echo "[!] Tkinter is not available for $(python3 --version 2>&1) (needed for the GUI build)."
  echo "    Install the Tk package for this Python version (e.g. sudo apt install python3-tk),"
  echo "    or run this script with a Python that has Tkinter. Nothing was built."
  exit 1
fi

echo "[*] Installing PyInstaller (one-time, user scope)..."
python3 -m pip install --user --upgrade pip >/dev/null 2>&1 || true
python3 -m pip install --user pyinstaller

PYI="python3 -m PyInstaller"

echo "[*] Building CLI (biostool)..."
$PYI --noconfirm --clean --onefile --name biostool \
  --collect-submodules biostool --add-data "biostool/biosme_web.html:biostool" --add-data "biostool/me_repo_index.json:biostool" --add-data "biostool/chips_db.json:biostool" biostool.py

echo "[*] Building GUI (biosme-toolkit)..."
$PYI --noconfirm --clean --onefile --name biosme-toolkit \
  --collect-submodules biostool --add-data "biostool/biosme_web.html:biostool" --add-data "biostool/me_repo_index.json:biostool" --add-data "biostool/chips_db.json:biostool" biostool_gui.py

echo
echo "[OK] Done. Binaries in ./dist/ :"
echo "      dist/biosme-toolkit    (GUI - double-click or ./dist/biosme-toolkit)"
echo "      dist/biostool          (CLI - ./dist/biostool analyze dump.bin)"
echo
echo " Optional: put ME Analyzer / UEFITool / ifdtool / flashrom in a 'tools' folder"
echo " next to the binary and the Tools tab will find them."
