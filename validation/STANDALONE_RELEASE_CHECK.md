# Standalone release checkpoint — 23 December 2026

## Published development prerelease — do not rebuild this completed release

[Download v2.0.5-rc1](https://github.com/shubietah/bios-me-analyzer/releases/tag/v2.0.5-rc1)

Source/build commit: `f5f3ab92838ef18f35dab5c6234d37a72c48d3c2`.
[Native workflow run](https://github.com/shubietah/bios-me-analyzer/actions/runs/51341895813): all four build jobs and publication SUCCESS.
Stable /releases/latest remains **v2.0.4**; no stable replacement or website deployment.

| Archive | Bytes | SHA-256 |
|---|---:|---|
| BIOS-ME-Analyzer-2.0.5rc1-linux-x64.zip | 43083375 | `57ec8872e00e76904a5d8115a41300f96060915aca945a345b53e1a0aa338df6` |
| BIOS-ME-Analyzer-2.0.5rc1-windows-x64.zip | 22899523 | `351edd80c3232b8276ee7724255233186222daf292293b55ee8076720b36b8db` |
| BIOS-ME-Analyzer-2.0.5rc1-windows7-x64.zip | 19173662 | `b7b2a20279ad8f816673ac657e184603e1621bc8dd53444d6f6e1ababf639415` |
| BIOS-ME-Analyzer-2.0.5rc1-windows7-x86.zip | 15353107 | `028b5a186b9201118ddf053d6fc0253642bb4ea7d49ab271c28900b1cb7eb7fc` |

Each archive contains actual native GUI/CLI binaries, START_HERE.txt, licence/notices and BUILD-INFO.json. No Python installation is required to launch these frozen applications. Linux uses ELF executables; Windows uses .exe files.

## Executed acceptance evidence

- All four builds: frozen CLI --version/--help and actual GUI --smoke-test startup PASS on their native build hosts. Linux GUI runs under Xvfb.
- Modern Windows x64: Python 3.11.9/PyInstaller 6.17.0, Windows Server 2022.
- Windows 7 x64/x86 targets: Python 3.8.10/PyInstaller 5.13.2, Windows Server 2022.
- Linux x64 release: Ubuntu 22.04, Python 3.11.18/PyInstaller 6.17.0.
- Independently downloaded all four public release archives locally. Verified archive SHA-256 sidecars, per-executable BUILD-INFO hashes, clean pinned source commit, CLI/GUI startup manifest fields and PE x64/x86 or ELF x86-64 architecture: PASS.
- Executed the **published Linux binary** locally against both original private HP EliteBook 840 G6 and Dell Precision 7730 32 MiB files using check-read: both exit 0; before/after original hashes identical.
- Separate local Linux compilation with Python 3.12.16/PyInstaller 6.17.0 also passed CLI startup and both private read checks. That local diagnostic artifact is not substituted for the release's Ubuntu-built asset.
- Independent local source checks: 23 CSE tests; 15 matching tests; 12 firmware-validation tests; chip/read-check suite including 819 desktop/web parity queries; Python 3.8 syntax/compile and diff checks: PASS.
- Wrong-platform Windows 7 build on Linux was correctly refused. Windows executables were built natively, not renamed Linux files or source ZIPs.
- No proprietary firmware, device identities or private reports were uploaded to GitHub/CI.

## Remaining limitations and separate work

**Windows 7 runtime is NOT tested.** Both Windows 7 archives are experimental compatibility candidates, not certified Windows 7 releases. Test on actual Windows 7 SP1, including Universal CRT prerequisites, before changing that label. Native startup on Server 2022 does not establish old-OS compatibility.

No physical motherboard boot validation or direct programmer/hardware validation is claimed. Linux GUI needs a display and an OS compatible with the Ubuntu 22.04/glibc build baseline. Full installer/upgrade testing across customer machines remains separate.

The build implementation and profiles are documented in desktop/STANDALONE_BUILDS.md and tools/build_standalone.py. Each ZIP has a source revision and its own evidence manifest. The workflow deliberately refuses to overwrite existing release assets; use a new prerelease version for changed binaries. Resume broader development from validation/PROGRESS.md without repeating this release or the earlier CSME parser fix.
