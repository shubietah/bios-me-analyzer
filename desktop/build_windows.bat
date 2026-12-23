@echo off
REM ====================================================================
REM  Build BIOS-ME Toolkit into standalone Windows .exe files
REM  Requirements: Python 3.8+ for Windows (python.org), internet once.
REM ====================================================================
setlocal
echo.
echo  Shubietah BIOS-ME Toolkit - Windows build
echo  ===============================
echo.

where python >nul 2>nul
if errorlevel 1 (
  echo [!] Python not found on PATH. Install from https://www.python.org/downloads/
  echo     During install, tick "Add python.exe to PATH".
  pause
  exit /b 1
)

echo [*] Installing PyInstaller (one-time)...
python -m pip install --upgrade pip >nul
python -m pip install pyinstaller || goto :err

echo [*] Building GUI (windowed, no console)...
python -m PyInstaller --noconfirm --clean --onefile --windowed ^
  --name BIOS-ME-Toolkit ^
  --collect-submodules biostool --add-data "biostool/biosme_web.html;biostool" --add-data "biostool/me_repo_index.json;biostool" --add-data "biostool/chips_db.json;biostool" ^
  biostool_gui.py || goto :err

echo [*] Building CLI (console)...
python -m PyInstaller --noconfirm --clean --onefile ^
  --name biostool ^
  --collect-submodules biostool --add-data "biostool/biosme_web.html;biostool" --add-data "biostool/me_repo_index.json;biostool" --add-data "biostool/chips_db.json;biostool" ^
  biostool.py || goto :err

echo.
echo [OK] Done. Executables are in the  dist\  folder:
echo       dist\BIOS-ME-Toolkit.exe   (double-click GUI)
echo       dist\biostool.exe          (command line)
echo.
echo  Optional: create a  tools\  folder next to the exe and drop in
echo  MEA.exe, UEFITool.exe, ifdtool.exe, FIT.exe etc. to launch them.
echo.
pause
exit /b 0

:err
echo.
echo [!] Build failed. See messages above.
pause
exit /b 1
