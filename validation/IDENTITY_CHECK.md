# Board identity (DMI) — validation, 2026-12-22

Branch `feature/desktop-identity`, stacked on `integration/validated-fixes` (PR #8).
Scope: milestone 10 (DMI and board identity, read-only) and milestone 14 (desktop/web parity).

## Starting point

- **Web.** The browser already read identity: GbE MAC, SMBIOS type 1–3, the AMI/Insyde `$DMI` store, HP/Lenovo/Acer serial formats, the Dell `ServiceTag` NVAR variable, the Apple Fsys store and the MSDM key.
- **Desktop.** It had no identity reader.

## Accuracy of the web reader on the private corpus (values not recorded here)

- 5 of 20 BIOS dumps list identity:
  - the GbE MAC (Dell E6410);
  - HP serial or product number (HP 15-ay004ne, 15-ba055ur, Pavilion 15-p020sw);
  - a full SMBIOS type 1 table (Toshiba C50-A).
- The 15 dumps with no identity were checked by hand:
  - The `$DMI` stores in 9 dumps are present but erased (all `FF` after the signature).
  - The Dell E5430 `ServiceTag` variable holds a 1-byte blank value. Reporting no tag is correct.
  - The others have no readable SMBIOS table, `$DMI` data or vendor pattern.
- No false identity field was seen.

## What changed

- New `desktop/biostool/identity.py`: the same sources, validation rules, field names and locations as the browser's `identityFields()`, read-only.
  - The MSDM product key isn't ported: the desktop doesn't decode ACPI tables, and the key stays a browser-only item.
- `Analysis` lists the fields in one "Board identity" INFO line. When none are found, it gives the same maker note as the web, for example that HP keeps the serial in a protected area.
- Nothing changes the image. The values are the owner's device data and appear only in local reports.

## Results

- Desktop and browser list exactly the same fields (group, name, value, offset, length and location) on all 20 real BIOS dumps.
- They also match on 6 synthetic layouts, in headless Chrome for Testing 131.
- No other analyzer result changed on the corpus: status, warnings and the chosen ME file are the same as on PR #8.

## Local tests (Linux, not GitHub Actions)

- `desktop/test_identity.py`: 9 new tests (SMBIOS 1/2, placeholder, broken string table, `$DMI` store, Dell tag and blank tag, HP pattern gated by brand, Apple Fsys with CRC, analyzer integration).
- `tools/test_browser_validation.py`: 9 pass, including the new identity parity test.
- `desktop/selftest.py`, all `desktop/test_*.py`, `tools/test_me_repo_index.py`, `node tools/test_web_validation.js`: pass.
- Original dumps unchanged.

## Limits

- Writing identity (for example after a board swap) stays in the web editor, which only overwrites a field in place. Dell, Lenovo and HP protect some of these areas, and the makers' own tools are the supported way to rewrite them.
- More layouts (Lenovo EEPROM/EC, HP protected area) need documentation or samples. The corpus has no ThinkPad.
