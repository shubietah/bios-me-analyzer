@echo off
REM Run the GUI directly without building an exe (needs Python installed).
where python >nul 2>nul || (echo Install Python from python.org first & pause & exit /b 1)
python "%~dp0biostool_gui.py"
