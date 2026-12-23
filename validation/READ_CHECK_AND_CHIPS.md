# Programmer read check, read compare, verify-write and chip lookup (milestones 12 and 14)

Branch `feature/desktop-read-check`, based on `integration/validated-fixes-2` (PR #13).

## What changed

Desktop (it had none of these before; the browser had them on its "Is this a good read?" card and the
Chip & Programmer / BIOS chip list tabs):

- `desktop/biostool/readcheck.py`: port of the browser read check (blank read, real chip size or a dumper
  header/footer, mirrored halves/quarters, descriptor regions past the end, shifted descriptor, stuck data
  lines, reset vector, empty / zero-filled BIOS region), compare of 2-3 reads and a 3-read majority vote.
- Shown in the text and HTML reports (so the GUI, `analyze` and saved reports all have it) and in JSON.
- New CLI commands: `check-read`, `compare-reads [--majority out]`, `verify-write written readback`, `chip`.
- `desktop/biostool/chips.py` + `chips_db.json`: the browser's 340-chip list and naming rules, exported by
  `tools/export_chip_db.js` from the web source so both apps use one data set; voltage, size, JEDEC ID,
  package, equivalents and programmer settings (CH341A, NeoProgrammer/AsProgrammer, flashrom, RT809H/XGecu).
  Guidance only: the toolkit reads files a programmer saved; it does not drive programmer hardware.

Fixes in both browser and desktop read checks (found on the real corpus):

1. **Chip 1 of a two-chip board was called a bad read.** 5 real dumps (Dell E5430, Dell E6410, Lenovo B580,
   Toshiba PT10F, Dell 3521) are complete reads of chip 1; the descriptor maps the BIOS region onto chip 2.
   The browser said FAIL "Read too short — read the whole chip again", plus FAIL "Reset vector" and FAIL
   "BIOS region empty" for bytes the file can't hold. Now: WARN "Chip 1 of 2" (with both chip sizes and the
   advice to read chip 2 and join), reset-vector check skipped. Accepts chip 1 plus trailing 0xFF padding
   (the E5430 read has 64 bytes of programmer padding). A truncated one-chip read is still FAIL Read too short.
2. **Every EC dump was called a bad read.** 13 real EC/KBC dumps (64-128 KB) got FAIL "Size: not a real flash
   chip size". EC chips and e-flash have their own sizes; the size check now says INFO "EC firmware" and
   leaves size checks to the EC checks (milestone 8), using the browser's own EC-tab rule
   (≤ 256 KB, no descriptor, no ME, no AMD PSP).

## Results (local, no GitHub Actions)

- Real corpus, 33 files (private, not uploaded): desktop rows = browser rows on **33/33**.
  Read-check verdicts before → after: FAIL 18 / PASS 15 → PASS 28 / WARN 5 / FAIL 0. Every changed verdict
  is one of the two cases above; no other row changed.
- Chip lookup: desktop = browser `BP.chipInfo` on **819** queries (every part, marking and JEDEC ID in the
  list, prefixes, IDs with separators, unknown input); `chips_db.json` checked in sync with the web source.
- `desktop/test_chips_readcheck.py` (synthetic images): 20 checks pass.
- `tools/test_browser_validation.py`: new `test_read_check_parity` (8 synthetic cases incl. chip 1 of 2,
  padded chip 1, EC size, short read, mirrored read, blank).
- CLI on a copy of a 16 MB dump: compare-reads finds a 1-byte, bit-4 difference and the majority file equals
  the original; verify-write passes on an identical read-back and fails on a changed one. Input SHA-256
  unchanged.

## Limits

- Read checks judge a file; they can't prove the chip or the board is good. No boot testing.
- Programmer settings are general guidance per chip family; they are not tested on RT809F, T56 or T76
  hardware here.
