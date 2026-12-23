# HP / Dell CSME 12 read-only verification — 23 December 2026

Source checked: enhancement/firmware-validation at 1a66489591c6d219a861b09de84f1b5cc696ba58.
PR #3 was already merged as 151b4b57bf6ee62b68cd6be93f316eafd3aee96b; main's me.py blob matches the checked branch. Latest GitHub packaged release at verification time remains v2.0.4. This record does not declare a new Windows release validated.

## User-reported symptoms and reproduction

The older local parser reproduced the supplied desktop screenshot on the HP sample: FPT at region +0x1000, data-only FPT entries, false missing-FTPR failure.
On the Dell sample the older parser reported no FPT, despite finding a version manifest. Its data-partition FPT is outside the first 0x2000-byte signature scan.

Both supplied files are 33,554,432 bytes and were analyzed read-only. Their full hashes were checked privately before/after; both originals remained byte-identical. No raw firmware, serials, MACs or private diagnostic output are included here.

## Current parser results

| Sample | Version | SKU evidence | Layout | FTPR offset relative to ME region | FTPR size |
|---|---|---|---|---:|---:|
| HP EliteBook 840 G6 | 12.0.45.1509 | Corporate LP, manifest extension 0x0C | IFWI 1.6 CSE layout table | 0x165000 | 0x12C000 |
| Dell Precision 7730 | 12.0.93.2331 | Corporate H, manifest extension 0x0C | IFWI 1.6 CSE layout table | 0x20000 | 0x12C000 |

Current MeRegion diagnostics: zero errors and zero warnings for both. This establishes correct structural detection in this test, not signature authentication, successful hardware boot, or donor compatibility. IFWI 1.6's fixed checksum field is not treated as an authenticated integrity check.

## Existing repository lookup

- HP exact version/SKU index entry: 12.0.45.1509_COR_LP_C_PRD_EXTR-Y.bin.
- Dell exact version/SKU index entry: 12.0.93.2331_COR_H_BA_PRD_EXTR-Y.bin.
- Both map to the existing CSME 12.0 Repository r33 archive.
- Zero exact-version matching RGN entries for either in the bundled index.
- These are indexed names, not downloaded or byte-validated donors. No automatic firmware replacement, cleaning or flashing was performed.

## Regression and continuation

The existing 22 synthetic CSE structure tests passed. Added a regression with the data FPT at 0x635000, beyond the old initial signature scan, while FTPR is obtained from a boot partition. All 23 structure tests pass locally.

Commands executed outside GitHub Actions:
- python3 test_cse_structures.py (23 passed) against the materialized current parser modules.
- Read-only FlashDescriptor / MeRegion / find_firmware checks on both actual uploaded samples, with before/after input hash equality.

The current parser fix already exists; do not implement a second competing parser or diagnose these messages alone as absent ME. Continue packaging/runtime acceptance separately. No new stable release or website replacement was made by this verification. Candidate firmware bytes, if later obtained, still need independent verification and the existing compatibility checks.
