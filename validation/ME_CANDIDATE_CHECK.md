# Downloaded ME file check — validation, 2026-12-22

Branch `feature/me-candidate-bytes`, stacked on `integration/validated-fixes` (PR #8).
Scope: milestone 3 ("validate downloaded bytes, not filename alone") and milestone 14 (parity).

## Defects confirmed

- **Web (`checkCandidate`).** For ME 6–10 it took the downloaded file's SKU from its file name (`_5MB_`, `_1.5MB_`). With no SKU in the name, it guessed one from the firmware size (`fwEnd > 0x280000` → 5MB), which is the size heuristic the handover rules out.
  - A full SPI image given as the file was only cut to its ME region when no ME was found first.
  - On CSME 11+, the platform bits were read without the version, so the CSME 11 platform rule didn't apply.
- **Desktop.** There was no check for a downloaded ME file at all.

## What changed

- **Web.** The file's SKU and platform are read from the firmware inside it:
  - ME 6–10: the `$SKU` record;
  - CSME 11+: FTPR manifest extension 0x0C, with the version.
- **Name.** The file name is used only to say when it disagrees with the firmware.
- **Unreadable SKU.** When the board's or the file's SKU can't be read, the file isn't confirmed.
- **Full images.** A full image is cut to its ME region first.
- **Desktop.**
  - New `me_rebuild.check_candidate()` with the same rules.
  - New `check-me-file <dump> <files...>` command that prints a verdict, the reasons and the SHA-256 of the region.
  - Nothing is written.

## Results on real data (private; not committed)

The ME regions of corpus dumps were used as stand-in downloaded files, four of them under wrong SKU names:

| Board | File (name as given) | Before (web) | After (web = desktop) |
| --- | --- | --- | --- |
| HP ProBook 450 G2 (9.5, 1.5MB) | 9.5.20 region named `_5MB_` | refused, "SKU mismatch" (from the name) | fits; "the file name says 5MB, but the firmware inside is 1.5MB" |
| HP ProBook 450 G2 | 8.0 region | refused | refused (wrong generation, SKU, too big) |
| Dell Inspiron 3521 (8.1, 1.5MB) | 8.1.51 region | fits | fits |
| Dell Inspiron 3521 | 8.0 5MB region named `_1.5MB_` | refused for size, but said "SKU matches" | refused; SKU mismatch read from the firmware |
| Dell E6410 (6.1, 5MB MB) | 6.0 1.5MB region named `_5MB_MB_` | refused for the wrong reason | refused; SKU mismatch read from the firmware |
| ASUS X556UV (11.5 CON LP) | 11.6 CON LP region | fits | fits (different minor line noted) |
| HP 250 G7 (12.0 CON LP) | 11.6 region | refused | refused (wrong generation) |
| HP 250 G7 | own region named `_COR_H_` | fits | fits; name disagreement noted |

Desktop and web give the same verdict and the same SKU read from the file on all 8 pairs. A file that fits is still only a candidate: `compatibility_verified` stays false.

## Local tests (Linux, not GitHub Actions)

- `desktop/test_me_candidate.py`: 6 new tests.
- `tools/test_browser_validation.py`: all pass, including the new candidate parity test over 12 synthetic board/file pairs.
- The self-test, all desktop tests, the index and web-script tests, `compileall` and `git diff --check` pass.
- Original dumps unchanged.

## Not done here

The firmware index (`me_repo_index.json`) still has no trusted hashes; the ME Analyzer repository DB lists names only. Adding hashes needs the stock files themselves, and automatic downloads are out of scope by rule. The byte check above is what verifies a downloaded file today.
