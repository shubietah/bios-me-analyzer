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
| 3 | Firmware repository / hashes / candidates | Partial: strict candidates, JSON records, hash provenance/verification; new upstream index data pending |
| 4 | Compatible ME rebuild / repair | Partial: bounds/overlap checks and explicit ME donor refusal; supported rebuild evidence still pending |
| 5 | AMD | Partial: read-only regular/combo directories, bounds and Fletcher-32; raw addresses unresolved; no transplant |
| 6 | OEM extraction | Partial: ZIP/gzip/known capsules; PE/RAR/7z extractor support and OEM-specific formats pending |
| 7 | Multi-chip | Core CLI implemented/tested; board order validation and browser parity pending |
| 8 | EC/KBC | Pending |
| 9 | Chromebook | Pending |
| 10 | Identity preservation | Pending |
| 11 | UEFI explorer | Partial parser bounds only; explorer pending |
| 12 | Programmer guidance | Pending |
| 13 | Smart repair | Pending |
| 14 | Web/desktop parity | Partial matching and bounds parity in source; pure JS checks pass; actual browser blocked |
| 15 | Validated releases | Pending; actual Windows/physical hardware unavailable in this Linux environment |

## Resume

Read DEVELOPMENT_HANDOVER.md and this file, inspect current branch head before edits. Private corpus is a sibling of repository (`../private-corpus`, `../extracted-corpus`, `../private-results`) and may need rematerialization after environment loss. All original Library items remain unchanged. Do not publish proprietary firmware. Finish independent software work before claiming blocked acceptance complete. Keep PR #3 draft.

## Firmware matching / web follow-up checkpoint

Implemented strict version-row validation, exact SKU tokens, no EXTR or ambiguous H/LP default, unknown SKU rejected, JSON-serializable candidate records, hash verification separated from compatibility, and source/hash retention in the index generator. Existing MEGA mappings and URLs retained. No new upstream firmware hashes have been fabricated or inserted into the legacy bundled database.

Commands: `python3 desktop/test_me_matching.py` (10 passed), `python3 tools/test_me_repo_index.py` (3 passed), `python3 desktop/test_firmware_validation.py` (12 passed), `python3 web/build_web.py` (success; both offline copies byte-identical).

Browser source now matches the candidate-default restrictions and UEFI/VSS/FPT bounds checks. `python3 tools/test_browser_validation.py` could not start the system Chromium wrapper: `/usr/lib/chromium/chromium` is absent. `python3 -m playwright install chromium` failed with HTTP 403 from the environment's network proxy. Browser acceptance remains BLOCKED, not passed. Windows startup and physical boot acceptance also remain pending. Milestones 3 and 14 are partial; 15 is not validated. Continue with software tasks and pure JavaScript checks while browser binary is unavailable.

## Extraction / AMD / multi-chip / output-preservation checkpoint

Implemented bounded nested ZIP/gzip and known-capsule extraction with provenance and separate outputs; no OEM program execution. Reject traversal, links, encrypted ZIP entries, nonportable paths, output collisions and decompression depth/size/count excesses. RAR/7z/PE proprietary extraction remains unsupported in the application; private RAR corpus materialization used system libarchive separately.

Implemented ordered multi-chip join/split in the existing CLI with per-chip offsets/sizes/hashes and combined hash. No trimming or chip-order inference. A real T430 8 MiB + 4 MiB pair round-tripped all 12,582,912 bytes exactly; originals unchanged. This does not verify board address order.

Implemented read-only AMD regular/combo PSP/BIOS directory diagnostics (ported format definitions from existing web module), bounded count/table lengths, Fletcher-32 diagnostics and literal AGESA strings. Entry addresses remain raw/unresolved; signature status remains unverified and PSP transplant unsupported.

Repair transplant now validates bounds/overlap before copies; identical donor regions produce no redundant output. Desktop and browser direct ME transplantation refuse while full platform/SKU/SVN/VCN/IUP/OEM compatibility evidence is unavailable. This is an intentional restriction of the prior equal-size-only operation. Manual component editing and other write paths still need the milestone-4 audit; no global claim of flash safety is made.

CLI/GUI repair/report outputs use exclusive creation and reject original paths, hard links, symlinks and existing outputs. Existing reports require a new filename. Source code/branding/MEGA URLs remain in the existing application.

Local verification:
- `python3 desktop/test_containers.py`: 5 passed.
- `python3 desktop/test_amd_validation.py`: 4 passed.
- `python3 desktop/test_transplant_validation.py`: 3 passed.
- `python3 desktop/test_output.py`: 2 passed.
- `python3 desktop/test_multichip.py`: 4 passed.
- `python3 desktop/test_me_matching.py`: 10 passed.
- `python3 desktop/test_firmware_validation.py`: 12 passed.
- `python3 tools/test_me_repo_index.py`: 3 passed.
- Total: 43 Python regression tests passed.
- `node tools/test_web_validation.js`: 15 inline scripts compile, 10 engine assertions pass. This executes selected actual page functions in Node; it is not a browser/UI test.
- `python3 web/build_web.py`: success; byte-identical web/desktop offline copies.
- `python3 -m compileall -q desktop tools` and `git diff --check`: passed.
- Real extraction tests: ASUS UX5406 update ZIP (one 38,928,384-byte payload) and T430 ZIP (five archive payloads) extracted successfully with the new extractor; signatures unverified.
- Expanded stable-vs-branch corpus: 76 successfully extracted archive members; 24 firmware candidates, zero exceptions in both parsers, unchanged ME versions/UEFI volume counts, 24/24 input SHA-256 values unchanged. Seven classifications now report AMD directory evidence. See CORPUS_RESULTS.md. Corpus/source maps and full logs stay private outside Git.

Genuine blockers: HP EliteDesk 705 G5 and T14 Gen 5 archives request passphrases; no guessing or bypass attempted. X1 candidate remains an opaque unsupported format (no filename-derived Panther Lake assertion). Windows host, physical boards and browser binary are unavailable. Named WARRIORS/Willow2 archives remain to materialize. These blockers do not mark remaining milestones complete.

## Linux packaging checkpoint

PyInstaller 6.17.0 installed into a private build dependency directory. A Linux x86-64 standalone CLI candidate built successfully with the updated sources and embedded offline page/index. First build failed because `--specpath` changed relative data-file resolution; rerunning with absolute data-file paths fixed it. `biostool --version` starts successfully and retains the existing 2.0.4 source version; this is an unreleased development candidate, not a replacement 2.0.4 release. Linux GUI/display, upgrade compatibility, Windows runtime, full browser tests and physical boot remain unvalidated. Candidate binaries are private scratch outputs, not committed or uploaded as stable releases.

Linux CLI smoke validation: candidate size 14,213,984 bytes; SHA-256 `18edde1fcb0583d495317298748967f4104bfdea0ad9a743e23ddb3ef0d71ae2`. Five real samples (Intel 11/19/8, AMD, EC/unknown) returned exactly the source-engine expected exit codes; all five inputs unchanged. A FAIL/WARN exit on a damaged/unknown sample is expected diagnostic behavior, not a build crash. GUI startup and portability to older glibc distributions remain untested.

Reusable corpus runner: `tools/validate_private_corpus.py --manifest <private-manifest.json> --opaque <optional-unknown-file> --out <private-results.json> [--engine-root <baseline-checkout>]`. It rejects results inside the repository, validates manifest hashes, avoids raw identities and never edits inputs. Use it when resuming; corpus manifests and full reports must remain private.
