#!/usr/bin/env bash
# Run the Shubietah BIOS-ME Toolkit GUI on Linux (Ubuntu).
# Needs: python3 and python3-tk  (sudo apt install python3 python3-tk)
cd "$(dirname "$0")"
if ! python3 -c "import tkinter" 2>/dev/null; then
  echo "Tkinter is missing. Install it with:"
  echo "    sudo apt install python3-tk"
  exit 1
fi
exec python3 biostool_gui.py
