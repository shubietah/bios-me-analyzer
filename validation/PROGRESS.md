# Development checkpoint — 2026-12-22

Branch: enhancement/firmware-validation. Stable baseline: 5c15587.
Session start: f7870d0. No stable merge, release replacement or deployment authorized by validation.

## Milestone 1 — implemented subset, acceptance pending

Implemented outer-container identification by bytes (ZIP/RAR/7z/gzip/PE and existing web capsule GUIDs), capsule bounds diagnostics, standalone BPDT candidate routing, strict firmware-volume bounds/header/checksum diagnostics, VSS store/variable bounds, truncated FPT guards, non-decimal manifest date guards and CPD bounds. Capsule recognition does not authenticate signatures. OEM payload extraction and expanded EC/AMD/Chromebook recognition remain pending.

Local validation (Linux, Python 3):
- Baseline existing `python3 desktop/selftest.py`: all 42 assertions passed before changes. This legacy suite includes unrelated editing operations; no such operation was run against private samples.
- Baseline `python3 desktop/test_me_matching.py`: 3 tests passed.
- `python3 web/build_web.py`: success, 12 scripts, 728352 bytes, identical bundled copies.
- `python3 desktop/test_firmware_validation.py`: 12 tests passed.
- `python3 -m compileall -q desktop/biostool`: passed.
- `git diff --check`: passed.
- Private corpus: 41 archive members safely extracted outside repository, rejecting traversal/links and limiting member and total sizes. 14 firmware candidate payloads analyzed read-only against stable and working branch. 0 exceptions in both; 14/14 input SHA-256 values unchanged; observed ME versions and firmware volume counts unchanged. Versions observed include ME 8.0.12.1498, 8.1.20.1336, CSME 11.8.50.3399, 16.1.25.1885 and 19.0.5.1966. Parsing is not physical boot validation. Five candidates remain unknown/raw and require structure-based follow-up. No private bytes, device identities or full diagnostic reports are committed.

## Remaining milestone acceptance

| # | Scope | Status |
| --- | --- | --- |
| 1 | Identification / malformed inputs | Partial; see above |
| 2 | Intel generation / manifest expansion | Pending; observed real CSME19 is baseline support, not newly implemented support |
| 3 | Firmware repository / hashes / candidates | Pending |
| 4 | Compatible ME rebuild / repair | Pending; equal-size donor gate remains insufficient |
| 5 | AMD | Pending |
| 6 | OEM extraction | Pending |
| 7 | Multi-chip | Pending |
| 8 | EC/KBC | Pending |
| 9 | Chromebook | Pending |
| 10 | Identity preservation | Pending |
| 11 | UEFI explorer | Partial parser bounds only; explorer pending |
| 12 | Programmer guidance | Pending |
| 13 | Smart repair | Pending |
| 14 | Web/desktop parity | Pending; new desktop validation is not yet in browser |
| 15 | Validated releases | Pending; actual Windows/physical hardware unavailable in this Linux environment |

## Resume

Read DEVELOPMENT_HANDOVER.md and this file, inspect current branch head before edits. Private corpus is a sibling of repository (`../private-corpus`, `../extracted-corpus`, `../private-results`) and may need rematerialization after environment loss. All original Library items remain unchanged. Do not publish proprietary firmware. Finish independent software work before claiming blocked acceptance complete. Keep PR #3 draft.
