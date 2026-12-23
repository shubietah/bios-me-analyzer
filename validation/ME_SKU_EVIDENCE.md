# ME SKU / platform from firmware fields — validation, 2026-12-22

Branch `fix/me-sku-evidence`, based on `enhancement/firmware-validation` at ac9975d.
Scope: milestones 2 (Intel ME/CSME identification), 3 (candidate matching) and 14
(desktop/web parity) for the SKU and platform fields only. No repair or write path changed.

## Defects confirmed on real dumps

Both came from deriving the SKU from the ME region size. ME Analyzer 1.312.0 (r378) was
run locally as the independent reference.

| Board | ME firmware | Before (ac9975d) | Firmware fields / ME Analyzer |
| --- | --- | --- | --- |
| HP Pavilion 15-P020SW | 9.5.20.1742 in a 4 MB region | picks `9.5.20.1742_5MB_PRD_RGN` | 1.5MB |
| HP 250 G7 | CSME 12.0.20.1307 | picks `12.0.20.1307_CON_H_BA_PRD_RGN` (desktop H) | Consumer LP |
| Acer Aspire 5742 | 6.0.31.1208 | SKU line says 5MB | 1.5MB |

The HP 250 G7 dump also showed as FAIL for two reasons that were parser faults, not firmware faults:
- "FTPR missing from FPT": CSME 12+ keeps code partitions in boot partitions (BPDT) behind a
  CSE layout table, not in the data `$FPT`.
- "CPD entry ptt exceeds its partition": Huffman-compressed modules (offset bit 25) list
  their unpacked size.

It now reads WARN (descriptor lock and BIOS-structure notes only). ME Analyzer reports the
same firmware as valid and Initialized.

## What changed

- `desktop/biostool/cse.py` (new, read-only, bounds-checked):
  - ME 2–10 `$SKU` decoding.
  - CSE layout table IFWI 1.6/1.7, accepted only with BPDT + 0xFF padding; 1.7 CRC-32 checked.
  - BPDT/S-BPDT entries with bounds checks.
  - `$CPD`, plus CSE manifest version/SVN/date/key size and extensions 0x03 (VCN), 0x0C (SKU type, H/LP) and 0x0F (VCN, ARB SVN).
  - Layouts follow ME Analyzer's public format notes; no code copied.
- `me.py`:
  - Uses the layout table and BPDT and stores `sku_info`, `svn`, `vcn` and `arb_svn`.
  - Huffman modules are no longer reported as overflowing.
- `me_rebuild.py`:
  - The SKU token comes only from firmware fields, and region size is never used.
  - Every token part must match: `5MB_MB` ≠ `5MB_DT`, `CON_LP` ≠ `CON_H`.
  - Unknown stays unknown, so no file is chosen.
  - The CSME 14.5 `V` and CSME 13 Slim `N` platform names follow ME Analyzer.
- Web (`web/src/biosme.html`, `bp-deep.js`):
  - Same rules: `mePreCseSku`, CSME 11 platform bits in `meFwSku`, no size fallback.
  - Every token part must match.
  - The JSON report now includes `fileName` / `matchStatus`.
- Reports and the analyzer show "ME SKU" (with source and raw value) and "ME security numbers".
- `tools/mea_crosscheck.py`: runs your own ME Analyzer checkout on copies of a private corpus and compares.
- `cli/biosme-cli.js` and `tools/json_regression.js` accept `BIOSME_CHROMIUM` for a local Chromium.

## Local test results (Linux x86-64, Python 3.13, Node 22, Chrome for Testing 131 headless shell)

| Command | Result |
| --- | --- |
| `python3 desktop/selftest.py` | 42/42 assertions pass |
| `python3 desktop/test_cse_structures.py` (new) | 22 pass |
| `python3 desktop/test_me_matching.py` | 15 pass (5 new: oversized region, LP vs H, unknown SKU, ME6 MB vs DT, PDM ambiguity) |
| Other `desktop/test_*.py` (unchanged) | 30 pass |
| `python3 tools/test_me_repo_index.py` | 3 pass |
| `node tools/test_web_validation.js` | 15 scripts parse, 10 assertions pass |
| `BIOSME_CHROMIUM=… python tools/test_browser_validation.py` | 5 pass in a real headless Chromium (new SKU parity test included) |
| `python3 -m compileall -q desktop tools`, `git diff --check` | pass |

Real corpus: 33 private dumps (17 Intel/AMD BIOS + EC archives), originals and extracted files read-only, SHA-256 unchanged before and after.
- `tools/mea_crosscheck.py`: 12/12 Intel ME dumps agree with ME Analyzer on version, SKU/platform, SVN and VCN (ME 6.0, 6.1, 8.0, 8.1 ×2, 9.5 ×2, 10.0, CSME 11.5, 11.6, 12.0).
- Web engine (headless CLI) vs desktop on the same 33 files: identical ME version, SKU token and selected file name for all 12 Intel ME dumps.

## Limits (not done here)

- No PDM (Power Down Mitigation) detection, so CSME 11 LP `NPDM`/`YPDM` pairs stay ambiguous and no file is picked. ME Analyzer gets PDM by decompressing the BUP module.
- TXE / CSTXE SKU is not read and stays unknown.
- Selecting a candidate is still only a download hint. `compatibility_verified` stays false, and nothing here makes a repair safe to flash.
- No CSME 13–21 dump was in this corpus. Those code paths are covered by synthetic tests only.
