# Firmware review and implementation plan

Scope is the offline web engine and its bundled desktop HTML. The Python analyzer, live deployment, OS packages and physical boards have not been validated.

## Findings addressed

- Direct MEGA lookup fell back to the entire major version. Filter family and numeric major/minor against file metadata, including zero-padded versions. Unknown SKU and missing size evidence cannot produce a best match. The separate archive card now avoids choosing an arbitrary SKU.
- Donor ME errors previously produced a warning. Direct insertion and transplant now check the source table, branch and detected SKU conflicts. Unknown SKU can still pass with a warning. A matching checksum is insufficient evidence of board compatibility.
- Reparse the checksum repair result before returning it. Reject unsupported or inconsistent tables. Verify final BIOS volume headers after restoration, bound the output and compare bytes outside the selected BIOS range.
- List aligned Intel CPD and AMD directory candidates in evidence and JSON. These are structural hints only. No CPU, chipset or signature verification follows from a hit.

## Remaining release work in priority order

1. Apply one validation policy to every export path, including Components, donor-only rebuild and the Python CLI. Require board revision and OEM configuration evidence for automated recommendations. Block ambiguous update alignment. Fail closed on missing requested identity or settings restoration. Check overlapping regions and compare every changed interval to the permitted ranges.
2. Maintain a catalog with source, acquisition date, verified digest, actual size, configured state, branch, SKU, platform and stepping. Compare a locally selected download against that manifest. Never treat a link, filename or table checksum as authenticity evidence. Test stale and missing links separately.
3. Extend Intel parsing with partition-relative addressing fixtures and multiple manifest selection. Cross-check version, family, SKU and partition layout against ME Analyzer. For initialization and stitching use the appropriate OEM or Intel FIT workflow. Never simulate a configured rebuild by erasing data.
4. Resolve AMD directory pointers using the image mapping, check checksums, nesting and bounds, and report CPU IDs only with documented mappings. Add known-good and truncated fixtures for each layout. Compare UEFI volume boundaries against UEFITool. Expand EC regression coverage using known chip and board pairs.
5. Run python web/build_web.py then node tools/firmware_checks.js. The Node test runs selected functions with UI stubs. Add browser tests for English and Arabic, file selection, downloads and offline mode. Compare outputs against authorized 8/16/32/64 MB dumps and OEM updates. Validate recovery on spare hardware before release. Keep original chip reads offline. Rebuild desktop distributions only after parity tests.

## Public references

- https://github.com/platomav/MEAnalyzer
- https://github.com/LongSoft/UEFITool
- https://doc.coreboot.org/soc/amd/psp_integration.html
