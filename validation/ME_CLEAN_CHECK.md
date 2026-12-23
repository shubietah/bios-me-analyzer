# ME data clean on real dumps — validation, 2026-12-22

Branch `fix/me-clean-ifwi-offsets`, stacked on `integration/validated-fixes` (PR #8). Scope: milestone 4 (safe ME repair).

## Method

The desktop "Clean ME data" repair (`repair.clean_me_data`) was run on copies of all 12 Intel dumps in the private corpus. For each output:
- every changed byte range was compared with UEFIExtract 0.40.0's partition map;
- the output was re-read with ME Analyzer 1.312.0, field by field against the original.

## Defect found

**CSME 12 (HP 250 G7, CSE layout table, IFWI 1.6).** The clean wrote to the wrong range. The $FPT sits in the Data partition at region +0x1000, and its entry offsets count from that partition; the code counted them from the region start. It blanked image 0x6000–0x6A000 for MFS, while UEFIExtract puts MFS at 0x7000–0x6B000. So it:
- wiped the last 4 KB of the IVBP and UTOK partitions;
- left the last 4 KB of MFS and of FLOG unblanked.

The me_cleaner-style clean had the same base problem. It also assumed FTPR is in the $FPT, which it isn't on CSME 12+ (FTPR is in a boot partition).

## Fix

- `MeRegion.entry_start()` gives a partition's offset inside the ME region, adding the Data partition base on CSE layout-table regions.
- `clean_me_data` uses it, and refuses if a partition would run past the region.
- `me_cleaner_full` refuses CSE layout-table regions and names Intel FIT as the route.

## Results after the fix

| Dump | Cleaned | Changed bytes vs UEFIExtract | ME Analyzer on output |
| --- | --- | --- | --- |
| ASUS X556UV (CSME 11.5) | MFS | all inside MFS (0xA9000, 0x64000) | no new errors; type Extracted → Update, file system Configured → Unconfigured |
| HP 15-bs742tx (CSME 11.6) | MFS | all inside MFS (0xA9000, 0x64000) | same as above |
| HP 250 G7 (CSME 12.0) | MFS, FLOG | all inside MFS (0x7000, 0x64000) and FLOG (0x6D000, 0x1000) | no new errors; file system Initialized → Unconfigured |
| 9 × ME 6–10 | refused | — | — |

**What the clean loses on CSME 11/12.** ME Analyzer no longer sees the FIT configuration: the FIT version and chipset fields disappear. The web refuses this clean on CSME 11–16 ("not Intel's verified cleaning method"). The owner chose on 2026-12-22 to keep it allowed on the desktop, so the desktop now adds a warning on CSME 11+: the OEM FIT configuration is removed, and an Intel FIT rebuild is the route when those settings are needed.

**ME 6–10.** The desktop refuses, because those generations keep their data in EFFS/FCRS, not MFS. The web blanks MFS/MFSB/EFFS/FLOG/SCA1 on ME 6–10, so the two disagree. That's also left open.

The analyzer's results on the corpus are unchanged, and the original dumps are unchanged.

## Tests

- `desktop/test_me_clean.py`: 4 new tests on a synthetic IFWI 1.6 region (entry offset, MFS-only change, CSME 11+ FIT warning, me_cleaner refusal).
- All other desktop tests and the self-test pass.

## Web partition map (follow-up, branch `fix/web-ifwi-partition-base`)

- **Before.** The web didn't parse the CSE layout table, so on CSME 12+ it counted $FPT entry offsets from the region start. That affected its "ME data state" line, its ME partition bounds check, and the "ME ▸ partition" ranges used to extract or replace a single partition.
- **Now.** `cseLayoutTable()` uses the same structural test as the desktop (BPDT at Boot Partition 1, 0xFF padding), and on a match the entry offsets are stored relative to the ME region; `rawOffset` keeps the table value.
- **Names.** In both engines, an entry whose name isn't text (one ME 8 partition) shows as hex (`E0150020`), the same as UEFIExtract.
- **Results.**
  - Desktop and web give the same partition names, offsets and lengths on all 12 Intel dumps.
  - On the HP 250 G7 the web's ME data state reads "likely Initialized", matching ME Analyzer's "Initialized".
  - No other web result changed on the 20 BIOS dumps.
  - New browser test on a synthetic IFWI 1.6 region.
