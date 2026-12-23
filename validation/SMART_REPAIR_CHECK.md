# Guided (smart) repair — milestone 13

Branch `feature/smart-repair`, stacked on `feature/desktop-read-check` (PR #15).

## Flow

`biostool smart-repair <dump> [--me-file stock.bin ...] [--fix a,b --out new.bin] [--report r.json]`
and the GUI's Repair tab ("Guided repair": 1. check, 2. add stock ME files, 3. apply):

1. **Read check** (PR #15). A bad read stops here: re-read and compare first. Chip 1 of a two-chip
   board stops here: read chip 2 and join first.
2. **Identify**: image kind, ME family/version/SKU, BIOS vendor, number of board identity fields.
   EC, AMD, OEM containers and files with no descriptor/ME/UEFI stop here (not covered).
3. **Diagnose**: the analysis FAIL/WARN rows.
4. **Candidate selection**: each stock ME file is judged by `me_rebuild.check_candidate` (by the
   firmware inside, never the file name or size; PR #11).
5. **Compatibility gate**: fixes are *proposed* only when a check calls for them (bad $FPT
   checksum; damaged ME + a stock file that passes), *available on request* when safe (clean ME
   data, clear password store, a passing stock ME), or *refused* with the reason. `--fix` runs
   nothing that the plan doesn't allow.
6. **Preview**: changed byte ranges.
7. **Separate output**: `write_new` (never overwrites the input or any existing file).
8. **Verify** (before anything is written): same size; changes only inside the intended region;
   descriptor still valid; ME table checksum good and ME firmware found; for a stock ME, no ME
   errors; board identity fields unchanged; read check not worse. Any failure → nothing written.
9. **Report**: text and JSON (no raw bytes).

No new write method: it reuses `repair.fix_me_checksum`, `repair.clean_me_data`,
`repair.clear_passwords`, and for a stock ME the same region replacement the browser offers
("Put it in the ME region"). It never transplants a donor ME, never disables or weakens Boot
Guard or other security settings, and does not do a FIT rebuild.

## Bug found and fixed: ME $FPT checksum fix on CSME 12+ (layout table)

`MeRegion._ck_ranges` tried the "ROM bypass + header" range [o-0x10, o+0x20] first for any
$FPT at offset ≥ 0x10. A valid table still verified (another range matched), but when the
checksum was wrong, the fix wrote it over that 48-byte range. On a CSME 12 dump (HP 250 G7,
$FPT behind a CSE layout table) the "fixed" byte was 0x6F where the original is 0x5F, so the ME
would still reject it. The canonical range is now picked by header length, as the browser does
(0x30 → [o-0x10, o+0x20]; 0x20 → [o, o+0x20]; no bypass range behind a layout table).
On the corpus no checksum verdict changed (19 ME regions); CSME 11 dumps now report the 32-byte
range, matching the browser.

## Results (local, private dumps not uploaded)

- Checksum fix on 5 real dumps (ME 6/9.5, CSME 11 ×2, CSME 12 layout table), checksum byte
  corrupted on a copy: guided repair proposes `me-checksum`, verification passes, and the output
  equals the original dump byte for byte on all 5 (CSME 12 failed before the fix).
- Stock ME on 3 real boards with candidate files that pass the check (ME 9.5 1.5MB, CSME 11.6
  Consumer LP, CSME 12.0 Consumer LP): only the ME region changed, everything outside is
  byte-identical, and ME Analyzer 1.312.0 reads the output region with the candidate's version,
  SKU, TCB/ARB SVN and VCN and no errors. Candidates that fail the check are refused.
- Clean ME data through the guided flow equals the existing `repair clean-me` output on 3 boards
  (HP 250 G7 CSME 12, ASUS X556UV CSME 11, HP 15-BS742TX CSME 11).
- Plans for all 33 corpus files: EC dumps, chip-1 reads and AMD images stop with the reason; no
  fix is proposed on a dump the checks call healthy. Input SHA-256 unchanged.
- `desktop/test_smart_repair.py` (6 synthetic tests), all 16 desktop test files and `selftest.py`
  pass; the GUI's guided-repair buttons run under xvfb with Python 3.12/Tk.

## Limits

- Verification is by re-parsing; no boot test on hardware.
- A stock ME region carries no board-specific FIT settings; the log says so. Boards that need
  them need a FIT rebuild from the stock RGN (not automated).
