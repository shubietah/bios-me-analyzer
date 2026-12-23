# Standalone development builds

The native builder produces GUI and CLI programs requiring no installed Python.
`python tools/build_standalone.py --target <profile>` runs on the matching OS and
architecture with PyInstaller installed. Add `--gui-smoke` when a display is available.
Outputs include a ZIP, SHA-256 sidecar, licences, startup instructions and BUILD-INFO.json.

| Profile | Build interpreter | Packaging | Runtime acceptance |
|---|---|---|---|
| windows-x64 | Python 3.11 x64 | PyInstaller 6.17.0 | Native build-host startup; physical user testing remains required |
| windows7-x64 | Python 3.8.10 x64 | PyInstaller 5.13.2 | Experimental, Windows 7 NOT tested |
| windows7-x86 | Python 3.8.10 x86 | PyInstaller 5.13.2 | Experimental, Windows 7 NOT tested |
| linux-x64 | Python 3.11 x64 | PyInstaller 6.17.0 | Native startup; GUI requires a display; build-host glibc minimum applies |

Windows 7 SP1/Universal CRT dependencies may be needed. A build on Windows Server
2022 does not establish Windows 7 compatibility. Test both launch and analysis on
an actual Windows 7 host before changing these experimental labels.

The GitHub workflow builds native Windows binaries because PyInstaller is not a
cross-compiler. Source/parser checks and private-input checks also run locally;
Actions is not the sole verification evidence. No private firmware is sent to CI.

The first development tag is v2.0.5-rc1. It is a prerelease and does not replace the
stable v2.0.4 download. Existing MEGA archive links and application branding remain.
