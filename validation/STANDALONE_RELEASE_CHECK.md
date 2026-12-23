# Standalone release checkpoint — 23 December 2026

Requested: native GUI/CLI binaries on GitHub for Windows, Windows 7 and Linux.
Prepared 2.0.5rc1 as a development prerelease, retaining stable v2.0.4.

## Implemented

- One native builder with four explicit targets: modern Windows x64, experimental
  Windows 7 x64/x86, Linux x64. Refuses a mismatched build OS/architecture.
- Includes the corrected CSME parser, existing MEGA mappings, offline web page,
  firmware index, chip database, GUI, CLI, licence and third-party notices.
- Each ZIP includes executable hashes and interpreter/build-host/startup evidence;
  external SHA-256 sidecars cover the complete archives.
- A GUI smoke flag constructs the real application and exits without opening any
  firmware. A missing Tk installation exits unsuccessfully rather than passing.
- Native matrix builds must all succeed before publishing the prerelease. No
  private BIOS is uploaded to CI; no stable replacement or website deployment.

## Executed locally outside GitHub Actions

- Python 3.8 AST syntax check for every desktop engine module and the builder: PASS.
- CSE structure regression suite: 23 tests PASS.
- ME matching regression suite: 15 tests PASS.
- Chip/read-check suite: PASS, including desktop/web chip parity on 819 queries.
- Firmware validation regression suite: 12 tests PASS.
- Compile checks and git diff --check: PASS.
- Wrong-platform Windows 7 build request on Linux: correctly refused (exit 2).
- Workflow parsed; four target profiles and all-builds-before-publish gate checked.
- Linux GUI/CLI standalone compilation and frozen CLI --version/--help: PASS.
  Local build used Python 3.12.16 / PyInstaller 6.17.0. GUI display startup was not
  tested locally: no display or Xvfb is available; the workflow adds Xvfb on Linux.

## Acceptance still pending

Native Windows builds/startup, Linux display startup and publication are pending
until the workflow completes. The Windows 7 profiles use Python 3.8.10 and
PyInstaller 5.13.2 but build on Windows Server 2022; this is NOT Windows 7 runtime
acceptance. Keep those archives explicitly experimental until the user tests them
on Windows 7 SP1 (including Universal CRT prerequisites).

The local Linux build is independent packaging evidence; the release workflow
builds its Linux asset on Ubuntu 22.04/Python 3.11 for a documented glibc baseline.
Do not rename an old Python source ZIP or an old Linux binary as a new executable
release. Record release URLs, asset sizes/hashes and actual failed/passed startup
checks after publication. Do not repeat the already completed parser fixes or
caption processing while resuming this packaging task.
