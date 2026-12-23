# Shubietah BIOS ME Analyzer — Development Handover
Date: 2026-12-22

## 1. Mission and existing work
Continue the existing application at https://github.com/shubietah/bios-me-analyzer and https://www.shubietah.com/biosme. Do not create a new application or repository. Baseline release 2.0.4. Preserve existing branding, offline desktop and web workflows, MEGA links and firmware lookup functionality.
Master issue: https://github.com/shubietah/bios-me-analyzer/issues/2
Development branch: enhancement/firmware-validation
Draft PR: https://github.com/shubietah/bios-me-analyzer/pull/3
Commits: b57b094d4eab16b3e4ac20c30b90627e0ec65921 and ed45b414ca6392a6f008f5b638b1b193359641e4.
Changes: desktop/biostool/me_rebuild.py removes nearest-build and wrong-SKU default recommendations, adds unverified candidate status; desktop/test_me_matching.py adds three regression cases. These changes do not yet enforce donor compatibility in repair code or web parity. Do not merge before validation.

## 2. Execution instructions
Clone repository on user's workstation, checkout development branch, inspect current main and reconcile changes. Back up baseline and record commit IDs. Locate uploaded BIOS-ME-Analyzer-2.0.4-Windows.zip and firmware archives; ask user for local paths only if necessary. Keep all firmware private and read-only; extract into a separate local workspace, never commit raw dumps, serials, keys or proprietary firmware. Use safe archive extraction, reject traversal and impose size limits. Record SHA-256, sizes, archive/member paths, duplicates and expected vs observed format. Keep progress and sanitized test results in GitHub issue/PR after each milestone. Work through all milestones in order, not just planning. If blocked, document exact blocker and continue independent tasks. Resume from last checkpoint on subsequent sessions.

## 3. Test corpus (candidate archive names, not verified platform labels)
- UX5406SAAS309.zip (ASUS OEM update)
- ASUS VivoBook 17 X705UQ Bios + EC.rar
- ASUS ZenBook Pro 15 UX580GD.rar
- LENOVO_THINKPAD_T14_GEN_5_LT4E0_LT6E0_NM_F851_REV_1_0_64MB_&_16MB.zip
- LENOVO_ThinkPad_T14_Gen_3_Type_21AJ_N3MET15W_NM_E981_rev_1_0.rar
- DELL_Latitude_7290_7390_7490_LA_F322P_REV_1_0A00_2017_02_21_ME_OK.rar
- DELL_Latitude_7290_7390_7490_DAZ40_LA_F322P_REV_3_0A02_2018_08_22.rar
- ThinkPad T430S TYPE 2356-H84 LSN-4 11271-2 UMA BIOS MEC1619.rar
- Lenovo_Thinkpad_T430_T430i_NZM4I_7_BIOS_G1ET41WW_1_16_+_EC_U49_U99.zip
- HP Chromebook 11A G8 EE DA00GEMB8C2 REV C UNLOCK BIOS OK.rar
- DELL_Latitude_5430_Chromebook_BERNADINO_14_213189_1_32MB_BIOS.rar
- KS685 NM-F171 REV 1.0 AMD RYZEN 7.rar
- HP TPN-C130 AMD CTL51 53 LA-C831P 8MB BIOS.rar
- LENOVO_JS47L_JS47M_NM_E781_REV_1_0 AMD RYZEN 7 TEST OK.rar
- ASUS X505ZA REV 2.0 8MB BIOS.rar
- WARRIORS AMD DIS (16883-1 0C108) 8MB & KBEC.rar
- HP EliteDesk 705 G5 Desktop Mini PC DAF82CMB6E0 RAV A.zip
- Willow2_MB_16540_1_Rev_A_HP_Pavilion_Desktop_570_P044ur_082FE_bin.zip
- LENOVO Chromebook 100e BM5988 V1.3 BIOS.rar
- LENOVO_Legion_Pro_5_16IAX10H_Type_83LU_NM_G611_REV1_0_32MB_BIOS.rar
- [0] unidentified; [0](1) user identifies as Lenovo X1 Carbon Gen 14 type 21V7/21V8, candidate Panther Lake; original OEM package may be needed.
Names may have spacing differences. Verify actual bytes, not filename-based generation assumptions. No additional downloads needed initially.

## 4. Baseline testing and evidence
Earlier chat reported 42 baseline assertions and 3 new matching tests passing locally, but no independently verifiable execution logs are attached. Treat as unverified and rerun. Run python3 desktop/selftest.py and python3 desktop/test_me_matching.py; inspect README for current CLI and tools/json_regression.js invocation; build web with python3 web/build_web.py. Capture exact commands, environment, commit, stdout, exit codes and test counts. Run baseline and branch against every extracted sample. Compare independent tools where supported; record unsupported/ambiguous results honestly. Never equate parsing with successful motherboard boot.

## 5. Development milestones
1. Firmware identification: distinguish raw SPI, standalone ME, OEM capsules, compressed containers, EC, AMD and Chromebook; validate bounds, checksums and nested structures; report offsets and confidence; fail gracefully on malformed/truncated files. Add synthetic edge cases and real-sample regressions.
2. Intel ME/CSME/TXE: expand legacy and modern generations including 18–21+ based on documented manifests and verified samples. Identify family, version, platform, SKU, H/LP where applicable, production status, RGN/EXTR, FITC, SVN/VCN, partitions, initialization, IUP dependencies. Unknown fields must remain unknown. Do not infer platform or SKU from size alone. Use upstream ME Analyzer as licensed reference and verify actual compatibility. Reference dwell13/Latest-Me-Analyzer-By-TnD-Bios-Tool is executable-only with no verified license; do not copy or run it.
3. Existing MEGA integration: retain all URLs and direct archive mapping; improve index with trusted hashes/provenance and modern versions when available. Distinguish exact candidates, alternatives and verified donors. No automatic selection of ambiguous/wrong SKU, incompatible platform or security version. Validate downloaded bytes, not filename alone. Preserve offline operation and existing download workflow.
4. Safe ME repair/rebuild: inspect desktop/biostool/repair.py and web equivalents; enforce family/platform/SKU/security version/region layout and OEM configuration checks before writes. Equal size alone is insufficient. Distinguish MFS cleanup, stock region replacement and actual FIT rebuild; do not claim equivalent behavior. Use authorized generation-specific Intel FIT tools where available; do not distribute proprietary tools without permission. Preserve descriptor, BIOS, GbE and identity outside intended changes. Produce separate output, diff and validation report. Block unsupported/ambiguous cases; never automatically weaken Boot Guard or other security controls.
5. AMD: identify PSP directories, combo directories, AGESA/SMU versions where supported, validate checksums and offsets, distinguish OEM packaging. No unsupported generic PSP transplant.
6. OEM extraction: Lenovo, Dell, HP, ASUS, Acer and other formats; nested archives/capsules, signatures and provenance; extract only supported formats; original X1 Carbon update may be needed. No execution of unknown OEM binaries.
7. Dual/multi-chip: map verified chip order and sizes; preserve per-chip boundaries; split/recombine with round-trip byte equality. Handle padded or nonstandard sizes without silent trimming.
8. EC/KBC/MEC: identification, size, controller/board-specific reference database, compare and extraction; no guessed pinouts or unsupported writes.
9. Chromebook: coreboot/CBFS and verified boot structure detection, diagnostics, read-only security status; preserve security and device identity.
10. DMI and board identity: locate serial, UUID, model, asset and MAC fields using documented layouts; preserve original device data during authorized repair. No automatic identity changes or lock bypass.
11. UEFI explorer: volumes, files, GUIDs, sections, NVRAM, integrity checks, extraction, hex and binary compare. OEM-specific logo and RAM configuration only where documented and validated. Security diagnostics read-only.
12. Programmer guidance: RT809F, T56, T76 and other supported adapters; chip voltage, capacity and verified read-back workflow. No claim of direct hardware support without tests.
13. Smart BIOS Repair: integrate into existing UI; analyze -> identify -> diagnose -> candidate selection -> compatibility gate -> preview -> separate output -> verify -> report. Add evidence-based troubleshooting, knowledgebase links and searchable firmware/board metadata. Keep existing menus and offline features. AI suggestions must not automatically write firmware.
14. Web/desktop parity: inspect web/build_web.py and browser implementation; synchronize behavior and data, preserve MEGA and existing UI. Run CLI and browser regression tests; test malformed files, memory usage and large images.
15. Release: build Windows and Linux packages and offline web output; verify installation, startup, functionality and upgrade path on actual target OS. Preserve existing release until accepted; update website only after validation and approval. Provide changelog, hashes and rollback instructions.

## 6. Known technical risks to investigate
Size-derived SKU heuristics, unknown SKU treated as acceptable, exact EXTR candidate possibly preferred when RGN absent, callable sku_ok in returned dict potentially not JSON serializable, malformed database versions, missing hashes, modern direct archive mappings, donor transplant checking only size/descriptor, web parity. Check source before fixing; do not assume all issues persist. Add regression for each confirmed defect.

## 7. Acceptance and reporting
For every milestone record status, files changed, commit, commands, tests passed/failed/skipped, limitations and next step. For every sample record expected/observed platform, region boundaries, versions, confidence, independent reference and failure reason. No raw firmware or personal identifiers on public GitHub. Verify input hashes unchanged, output size and intended changed ranges, unaffected regions byte-identical, independent reparse, negative compatibility tests, no regressions. Do not label repair boot-tested without physical hardware. Keep draft PR open until evidence is complete; no premature merge/deployment. Report actual completion, not invented percentages or background progress.
