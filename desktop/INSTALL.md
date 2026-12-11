# Shubietah™ BIOS-ME Toolkit — Install & Run (Windows + Linux)

Same toolkit, both operating systems. Pure Python (standard library) — the only
extra piece is Tkinter for the GUI, which ships with Python on Windows and is one
`apt install` on Ubuntu.

Three ways to use it, pick any:
- **Web version** — open `biosme_web.html` in any browser, nothing to install.
- **Run with Python** — `run_gui` for the GUI, `biostool` for the command line.
- **Standalone binary** — build a `.exe` (Windows) or an ELF binary (Linux).

---

## Windows

### Run with Python
1. Install Python 3.8+ from python.org (tick **Add python.exe to PATH**).
2. Double-click **`run_gui.bat`** (GUI), or in a terminal:
   ```
   python biostool.py analyze dump.bin
   ```

### Build a standalone .exe
Double-click **`build_windows.bat`** → produces `dist\BIOS-ME-Toolkit.exe` (GUI)
and `dist\biostool.exe` (CLI).

---

## Linux (Ubuntu 24.04 LTS)

### Prerequisites
```
sudo apt update
sudo apt install python3 python3-tk python3-pip
```
(`python3-tk` is only needed for the GUI; the CLI works without it.)

### Run with Python
```
chmod +x run_gui.sh biostool.sh      # first time only
./run_gui.sh                          # GUI
./biostool.sh analyze dump.bin        # CLI
```

### Use the prebuilt binary (x86_64)
A ready CLI binary is included — no Python needed:
```
chmod +x dist/biostool
./dist/biostool analyze dump.bin
```
(Built on Ubuntu glibc 2.39; runs on Ubuntu 24.04 and older x86_64.)

### Build the binaries yourself
```
chmod +x build_linux.sh
./build_linux.sh
```
→ `dist/biosme-toolkit` (GUI) and `dist/biostool` (CLI).

---

## Commands (identical on both OSes)

```
biostool analyze  <image> [--html report.html] [--json out.json]
biostool test     <image> [-v]
biostool compare  <image_a> <image_b>
biostool rebuild  <image>              # ME download links + rebuild steps
biostool batch    <folder>
biostool repair   <image> <op> [--out f] [--donor d.bin --region ME]
     op = me-checksum | unlock-descriptor | disable-me |
          clean-me | me-cleaner | clear-password | transplant
biostool tools                         # list detected external tools
biostool gui                           # launch the GUI
```
(On Windows use `python biostool.py …` or `biostool.exe …`; on Linux
`./biostool.sh …` or `./dist/biostool …`.)

---

## External tools (optional, both OSes)
Put these in a `tools/` folder next to the program and the Tools tab/command
finds them:
- **Windows:** `MEA.exe`, `UEFITool.exe`, `ifdtool.exe`, `FPTW64.exe`, `fit.exe`,
  `me_cleaner.py`, `afuwinx64.exe`, `flashrom.exe`
- **Linux:** `MEA.py`, `UEFITool`, `ifdtool`, `me_cleaner.py`, `flashrom`,
  `afulnx64` (Intel FPT/FIT and AMI AFU are Windows tools; on Linux use
  `flashrom` for reading/writing instead)

ME Analyzer is a Python script — keep `MEA.py` with its `MEA.dat`,
`FileTable.dat`, `Huffman.dat`, and run `pip install crccheck pltable colorama`
once so it has its dependencies.

---

## Reading/writing the chip
This toolkit edits the dump **file**. To get the dump on/off the chip:
- **Linux:** `flashrom` for CH341A (`sudo flashrom -p ch341a_spi -r dump.bin`),
  `minipro` for TL866II+/T56.
- **Windows:** Intel FPT (`FPTW64.exe -d dump.bin`) when the OS boots, or a
  programmer's own software (XGecu Xgpro, RT809 suite).

Always read twice and confirm the two dumps match before trusting one.
Keep your original. For firmware you own or are authorised to service.
