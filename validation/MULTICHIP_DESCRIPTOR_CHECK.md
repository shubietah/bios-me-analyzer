# Two-chip joins checked against the flash descriptor — validation, 2026-12-22

Branch `fix/multichip-descriptor-check`, based on `enhancement/firmware-validation` at ac9975d.
Scope: milestone 7 (dual/multi-chip), with desktop/web parity for the join check.

## Defects confirmed on real dumps

1. **Desktop decoded the chip sizes wrong on IFD v1 boards (ICH8 to 9-series PCH).**
   It read 4-bit densities where v1 uses 3 bits per chip, so 8 MB + 4 MB boards decoded as "unknown + 1 MB".
   The web page already decoded them correctly.
2. **`join-chips` (desktop) and the web "Join" concatenated chips without checking them against the descriptor.**
   - The Dell Latitude E5430 chip-1 file is 8 MB + 64 bytes; the extra 64 bytes are 0xFF.
   - Joining it as-is put those 64 bytes between the chips and shifted every byte of chip 2, which holds the end of the BIOS region.
   - Reversed order (chip 2 first) was also joined without complaint.
3. **A chip-1-only file was reported as FAIL "truncated dump"** instead of "chip 1 of 2".

## What changed

- `ifd.py`: 3-bit (v1) or 4-bit (v2) component densities; `components()` returns the declared chip sizes.
- `multichip.py`:
  - `check_layout()` compares the chips with the descriptor in chip 1: chip count, exact sizes, and the descriptor in chip 1.
  - It also checks for an x86 reset vector (NOP/WBINVD then JMP) in the last 16 bytes.
  - `strip_padding()` removes only trailing all-0xFF bytes past a declared size.
- `join-chips` refuses joins that disagree with the descriptor.
  - `--strip-padding` is explicit, and the removed bytes are recorded in the layout manifest with the original file's SHA-256.
  - `--ignore-descriptor` covers boards without an Intel descriptor.
  - Original files are never changed.
- The analyzer reports "Flash chips: Descriptor declares 2 chips (8 MB + 4 MB = 12 MB). This file is 8 MB, so it holds chip 1 only …".
  - Regions that end inside chip 2 are INFO, not FAIL.
  - A joined image whose size disagrees with the descriptor is a WARN with exact byte counts.
- Web (`bp-bench.js`):
  - `joinCheck()` and `declaredSizes()` follow the same rules.
  - All three join paths refuse a mismatched join, and offer only the all-0xFF strip, with a confirm.

## Real two-chip boards (private dumps, not committed; SHA-256 of every input unchanged)

| Board | Chip 1 / chip 2 files | Descriptor declares | Result |
| --- | --- | --- | --- |
| Dell Latitude E5430 (ME 8.0) | 8 MB + 64 B / 4 MB | 8 MB + 4 MB | Refused as-is; joined with `--strip-padding` (64 × 0xFF removed) |
| Dell Latitude E6410 (ME 6.1) | 8 MB / 4 MB | 8 MB + 4 MB | joined, reset vector at top |
| Lenovo B580 (ME 8.0) | 8 MB / 4 MB | 8 MB + 4 MB | joined, reset vector at top |
| Toshiba C50-A (ME 8.1) | 2 MB / 4 MB | 2 MB + 4 MB | joined; reversed order refused |
| Dell Inspiron 3521 (ME 8.1) | 4 MB / 2 MB | 4 MB + 2 MB | joined, reset vector at top |

**Independent check.** ME Analyzer 1.312.0 reported "Firmware is incomplete/corrupted, expected 0xC00000/0x600000" on every chip-1 file. It reports no error on all five joined images, with the same versions and SKUs as this tool. Joined images and manifests stay private.

All 12 single-chip and chip-1 descriptors in the corpus now decode to their real sizes.

## Local tests (Linux, not GitHub Actions)

- `desktop/test_multichip.py`: 13 pass (9 new: v1/v2 densities, order, padding, short chip, chip-1-only message, badly joined image, reset-vector forms).
- `desktop/selftest.py`: 42/42.
- All other `desktop/test_*.py` and `tools/test_me_repo_index.py`: pass.
- `node tools/test_web_validation.js`: 10.
- `tools/test_browser_validation.py` in headless Chrome for Testing 131: 5 pass, including the new desktop/browser join-check parity test.
- `compileall`, `git diff --check`, identical web/desktop page copies: pass.

## Limits

- The descriptor and reset vector support the order, but they don't prove the board's wiring (which chip is CS0). Follow the board's schematic or labels.
- Only Intel two-chip layouts are checked. AMD and boards without a descriptor need `--ignore-descriptor`, and their order is the caller's.
- The browser join check was tested with synthetic chips in a real browser. The real pairs were tested with the desktop engine.
