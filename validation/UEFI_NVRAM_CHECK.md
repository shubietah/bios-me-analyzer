# UEFI volume and NVRAM checks against UEFIExtract — validation, 2026-12-22

Branch `fix/uefi-nvram-false-warnings`, based on `enhancement/firmware-validation` at ac9975d.
Scope: milestone 11 (UEFI explorer) and the NVRAM side of password detection.
Independent reference: UEFIExtract 0.40.0, built locally from LongSoft/UEFITool. Only the format rules were used; no code was copied.

## What ac9975d reported on the private corpus

ac9975d added "BIOS structure" warnings, and 12 BIOS dumps that were clean on `main` now got them. Each one was checked against UEFIExtract:

| Warning kind | Count | UEFIExtract | Verdict |
| --- | --- | --- | --- |
| VSS store "invalid/truncated size" inside PE32/TE driver code | 15 | no store there | false: the `$VSS` text is a constant in a driver |
| VSS store "invalid/truncated size" on a real store | 6 | valid store, variables parsed | false: the size field is 0xFFFFFFFF (never written, HP/Insyde) |
| VSS store "invalid/truncated size" on an erased store header | 3 | blank area, no message | false: unused store |
| FV header checksum mismatch | 4 | same finding (VOL-010) | real, but the desktop printed BIOS-region offsets (0x535000 for image 0x835000) |
| FV invalid/truncated length (E5430, Inspiron 3521 chip 1) | 2 | — | real: the volume continues in chip 2 (see PR #5) |

There was a second problem, older than ac9975d (also on `main`). The VSS variable parser only knew the 0x20-byte standard header and stopped at the first 0xFF byte. So it read **0** variables on every HP/Toshiba dump:
- UEFIExtract finds 4 to 712 entries there.
- The password scan never saw those variables.

## What changed

- **Store detection.** A `$VSS`/`$VS2` hit counts as a store only if:
  - a variable (StartId 0x55AA) starts right behind the 16-byte header, or
  - the store is unused (erased).
- **Unwritten size.** When the size is 0xFFFFFFFF, the store runs to the end of its last variable.
- **Variable headers.** Standard (0x20), Apple (0x24), authenticated (0x3C) and Intel (0x1C) headers are read. Parsing stops at the first non-variable, with optional 4-byte alignment.
- **Offsets.** Desktop warnings now carry image offsets, as the web already did.
- **Password hints (desktop).**
  - Deleted or half-written copies of a variable are skipped.
  - The Insyde hint "custom" was removed. It matched `Custom`, `CustomPlatformLang` and `MeSetupStorageCustom` on the HP 250 G7.
  - Insyde name hints are now low confidence, so automatic clearing never touches them. This matches the web, which already treated name hints as low.
- **Web.** The same rules in `scanBios`/`parseVSS`/`scanPasswords`.

The hint change matters because, once variables were read, the old desktop rules would have flagged 9 "Custom"-named variables (Secure Boot, language and ME settings) on the HP 250 G7 as medium-confidence password stores. Medium is what "clear passwords" acts on by default.

## Results on the private corpus (files not committed; SHA-256 of every input unchanged)

| Dump | VSS variables before → after | UEFIExtract entries | BIOS structure warnings before → after |
| --- | --- | --- | --- |
| HP 15-bs742tx | 0 → 128 | 128 | 2 → 0 |
| HP 15-db0337ur | 0 → 11 | 11 | 6 → 0 |
| HP 15-ay004ne | 0 → 4 | 4 | 3 → 0 |
| HP 250 G7 | 0 → 681 | 712 (10 stores vs 6) | 6 → 1 (FV checksum, same as UEFIExtract) |
| HP Pavilion 15-p020sw | 0 → 205 | 205 | 2 → 0 |
| Toshiba PT10F (4 MB chip) | 0 → 110 | 110 | 2 → 0 |
| Acer Aspire 5742 | 3 → 38 | 38 | 1 → 0 |
| HP ProBook 450 G2 | 0 → 0 | 0 | 4 → 1 (FV checksum, same as UEFIExtract) |
| Lenovo B580 chip 2 | — | — | 2 → 2 (FV checksums, same as UEFIExtract) |

Every remaining BIOS-structure warning is at the same image offset where UEFIExtract reports an error. The HP 250 G7 still lists 31 fewer variables than UEFIExtract, because UEFIExtract also finds 4 stores that this parser doesn't recognize yet. That is left for later milestone-11 work.

Desktop and web (headless Chrome for Testing 131) agree on variable counts, stores and warnings for all 20 BIOS dumps. The one difference is that the web message leaves out the length value, which was already the case before.

## Local tests (Linux, not GitHub Actions)

- `desktop/test_nvram_vss.py`: 10 new tests. 8 of them fail on ac9975d.
- `tools/test_browser_validation.py`: 5 pass, including the new desktop/browser NVRAM parity test.
- `desktop/selftest.py` and all other `desktop/test_*.py`: pass.
- `tools/test_me_repo_index.py` and `node tools/test_web_validation.js`: pass.
- `compileall`, `git diff --check`, identical web/desktop page copies: pass.
