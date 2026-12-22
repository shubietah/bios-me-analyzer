# EC/KBC firmware check — validation, 2026-12-22

Branch `fix/ec-decoder-false-corrupted`, based on `enhancement/firmware-validation` at ac9975d.
Scope: milestone 8 (EC/KBC/MEC identification and checks) and milestone 14 (desktop/web parity).

## Defects confirmed on real dumps

The private corpus holds 17 files named as EC/KBC dumps (`web/src/ec_decoder.js` 2.0.0 is the same file the website serves):

1. **ENE KB9022 (5 HP boards: 15-bs742tx, 15-db0337ur, 15-ay004ne, 15-ba055ur, 250 G7).**
   - The web called all 5 **CORRUPTED, "The EC will not start"**.
   - These files start with `80 0E`, an 8051 short jump (SJMP) to the code at 0x0010, followed by an `ENE` header. The decoder accepted only the long jump (`02 hh ll`).
2. **ITE IT8987E (HP 15 day11) and IT8995 (ASUS X556UV).**
   - The signature is `A5`×7, one chip-specific byte (`94`), then `85 12 5A 5A AA` at 0x48. The decoder required the `A5` run to touch `85 12`.
   - Result: the IT8987E was called CORRUPTED ("signature damaged") and the IT8995 an unknown chip.
   - The IT8995 also starts with an AJMP (`21 C3`), which the decoder didn't accept either.
3. **Four files named "EC"/"KBC" are BIOS chips** (E5430, E6410 and B580 at 4 MB, Inspiron 3521 at 2 MB). Each holds UEFI firmware volumes; they are the second chip of two-chip boards.
   - The web listed EC problems for them ("cut short", "empty blocks"), and called the 3521 one CORRUPTED.
4. **The desktop had no EC check.** Every EC dump was "Unknown / raw binary" with the SPI warning "not a standard flash size; closest is 2 MB".

## What changed

- `ec_decoder.js`:
  - The 8051 start jump accepts LJMP, SJMP and AJMP.
  - The ITE signature allows one chip byte before `85 12 5A 5A AA`.
  - A file with a UEFI volume header is reported as a BIOS chip, without the EC checks.
- New `desktop/biostool/ec.py`: the same checks, messages and verdict as the browser.
  - `Analysis` uses it for raw files of 4 KB to 1 MB with a recognised EC family.
  - It reports "EC firmware (ENE/ITE/...)", the EC size rules and an EC verdict.
- Nothing writes to an EC. The check still cannot prove that an EC will start on the board, and the messages say so.

## Results (private dumps, not committed; SHA-256 of every input unchanged)

| File | Web before | Web and desktop after |
| --- | --- | --- |
| 5 × HP ENE KB9022 | CORRUPTED (start jump) | ENE, high confidence; start jump to 0x0010 holds code |
| HP 15 IT8987E | CORRUPTED (signature) | ITE, high; signature at 0x0040; LJMP 0x0200 |
| ASUS X556UV IT8995 | unknown chip | ITE, high; signature at 0x0040; AJMP 0x01C3 |
| KB9012 (Dell 3521, G405), VA50, 2 × Acer NEW70 | 8051, low | unchanged (no ENE text in these dumps) |
| HP ProBook 450 G2 (64 KB) | unknown chip | unchanged (format not recognised; left unknown) |
| E5430, E6410, B580, Inspiron 3521 "EC" | EC problems; 3521 CORRUPTED | "this file is a BIOS flash chip", no EC verdict |

**Verdicts.** No real EC dump is called CORRUPTED now. Most still read SUSPICIOUS because the dump holds no version string; that rule is unchanged from 2.0.0.

**Parity.** Desktop and browser give the same family, chip, confidence, verdict and reason list on all 17 files (headless Chrome for Testing 131).

**Rest of the corpus.** The other 16 files (BIOS images and standalone dumps) give the same analyzer result as on ac9975d.

## Local tests (Linux, not GitHub Actions)

- `desktop/test_ec.py`: 9 new tests (start-jump forms, ENE SJMP, ITE with chip byte, damaged signature, jump into erased space, mirrored read, blank, BIOS chip, analyzer integration).
- `tools/test_browser_validation.py`: 5 pass, including the new desktop/browser EC parity test over 9 synthetic dumps.
- `desktop/selftest.py`, all other `desktop/test_*.py`, `tools/test_me_repo_index.py`, `node tools/test_web_validation.js`: pass.
- `compileall`, `git diff --check`, identical web/desktop page copies: pass.

## Follow-ups

- **Website.** The site serves `ec_decoder.js?v=2.0.0`, so a site update needs the new file and a version bump. Per the release rules, that comes only after validation and your approval.
- **ProBook 450 G2 EC.** Its 64 KB EC format (header `IFE$NS`) isn't recognised yet. Adding it needs the controller's documentation or a second known-good sample.
