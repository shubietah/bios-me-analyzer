# Shubietah™ BIOS-ME Toolkit

A Windows tool to **analyze, test, compare and repair** SPI flash dumps (full
BIOS images, bare Intel ME/TXE regions, and UEFI images) — with a GUI and a
command line. Pure Python standard library, no internet needed at runtime.

*Shubietah™ BIOS-ME Toolkit.*

It is built on the public research and formats behind the well-known community
tools (ME Analyzer, UEFITool, me_cleaner, coreboot ifdtool, Intel FIT/FPT) and
can also **launch those tools** if you have them, but it does its own parsing so
it works stand-alone.

> **Use it only on firmware you own or are authorised to service.** Repair
> operations always write a **new** file; your original dump is never modified.

---

## What's new in 2.2.0 (24 Dec 2026)

- **Firmware library.** `biostool library dump.bin` reads the ME version, SKU and platform from a dump and lists exact matches and alternatives from the Shubietah firmware library, each with its download link. `biostool library --search csme 12.0 lp` searches it. The desktop app shows the same matches, with Download buttons, under the stock ME plan, and the offline web page has a new Firmware library tab.
- **The library index is a separate file.** Download `me_library_index.json` from the Firmware library tab on www.shubietah.com/biosme (members) and put it next to the program (or in `~/.biosme/`, or point `BIOSME_LIBRARY` or `--index` at it). It can be replaced at any time without a new program version. Without it, everything else works as before.
- Every library result says what kind of file it is (stock region, extracted, update image) and is marked as not independently verified, so check the SKU and version before you flash it.

## What's new in 2.1.0 (23 Dec 2026)

- **Guided repair.** `biostool smart-repair` and the Guided repair box on the Repair tab: read check, diagnosis, stock ME check, preview, a new file only after it verifies, and a report. It only offers fixes the checks call for.
- **Is this a good programmer read?** Read quality checks in every report, `check-read`, `compare-reads` (2 or 3 reads, with a majority-vote file from 3), `verify-write` (the file you wrote against a read-back), and `chip` (chip lookup with voltage, size and programmer settings for 340 chips).
- **Fewer false alarms.** A complete read of chip 1 on a two-chip board is now "Chip 1 of 2", not a bad read; EC dumps no longer fail the BIOS chip-size check; EC dumps are no longer called corrupted; HP/Insyde NVRAM stores are read correctly.
- **ME fixes.** The ME SKU and platform are read from the firmware, not guessed from the size. Downloaded ME files are judged by the firmware inside them (`check-me-file`). ME data cleaning and the ME partition map use the right offsets on CSME 12+. "Fix ME checksum" now writes the right byte on CSME 12+.
- **Two-chip boards.** `join-chips` checks the chip sizes and order against the flash descriptor and can strip programmer padding.
- **Board identity** (serial, UUID, model, MAC) is shown in the desktop app too.
- Runs on Python 3.8 (the last Python for Windows 7) up to 3.13; the tests pass on 3.8 and 3.12.

## What's new in 1.6.9 (27 Nov 2026)

- **Combine two-chip reads in one click.** Open chip 1 (the one with the descriptor) and then chip 2 (or the other way round); when the tool sees a two-chip layout it offers a "Combine with <previous file> as chip 2" button right on Analyze, so you don't have to go to the Two chips tab and pick the file again.
- **Better Dell service tag.** The reader now accepts the vowels real tags use (e.g. 98E743D, W372FDA), reads tags stored next to the DVAR / ServiceTag markers, and skips board defaults, so Dell laptops that showed only a LAN MAC now show the service tag too.

## What's new in 1.6.8 (27 Nov 2026)

- **Expected ME version.** When the ME is cleared or unreadable, the tool infers the platform from the CPU microcode (or the model/filename) and tells you which stock ME to flash, e.g. CSME 12.x (Coffee Lake), with a pointer to ME Rebuild / Download.
- **Cleared vs corrupted ME.** A mostly-erased ME with no $FPT now reads "ME cleared/blank" instead of "corrupted".
- **Two-chip boards.** If the descriptor maps more flash than the file holds, the tool says this is chip 1 of a two-chip board and points you to the Two chips tab; Identity says when the BIOS and its serial are on the other chip.

## What's new in 1.6.7 (27 Nov 2026)

- **No more wrong vendor guesses.** The board maker is no longer guessed from the Secure Boot certificates every board carries, so an AMD board is no longer called "Samsung" and no board is mislabelled "Microsoft". When the serial isn't in the dump, Identity says so and tells you where it usually lives.
- **Export is always available** on the Identity tab — values when found, or a short report of what was searched and where when not.
- **Hex editor fixed** — it always edits the file you have loaded, resets when you load a new one (no more stale buffer or filename from a previous file), and saves as <name>.edited.bin.
- **Wider identity edit boxes** so a full MAC (34:48:ED:26:E8:8D) and UUID are never cut off.

## What's new in 1.6.6 (27 Nov 2026)

- **Universal Identity tab** — reads the LAN MAC, serial, service tag, model, SKU, UUID and the OEM Windows key (masked, revealed only on click) for HP, Dell, Lenovo, Apple and, via generic SMBIOS, any vendor. Where the identity sits in compressed firmware or the EC, it says so instead of "none found".
- **Apple Fsys identity fixed** — the Fsys reader now uses the correct record layout, so Intel Macs show their serial, hardware code and order number (verified on four real Macs). A T2 Mac is told its identity lives in the T2, not the SPI.
- **Copy / Export / Import / Edit identity** — per-field Copy; Export to .txt/.json; Import into a new, clean or donor image; and gated direct editing (ownership confirmation, per-field validation, GbE and Apple Fsys checksums fixed, exact offsets shown, old->new logged in the Job report, written to a new file).
- **Donor check corrected** — an unreadable ME version or an unidentified BIOS maker is now a WARN, not a green PASS; HP boards read as "HP (AMI)"; and when the only blocker is the Boot Guard key the card gives the next step (a same-key donor, or your board's own maker BIOS plus identity transfer).
- **Adaptive menu** — the Platform group is gone. Mac Fsys, AMD PSP and EC firmware appear under Analyze only for the matching file; on AMD, "Regions & ME" reads "Regions & PSP" and the ME-only tabs are hidden. The hex editor is its own menu group and CPU microcode moved to Help.

## What's new in 1.6.5 (27 Nov 2026)

- **AMD PSP combo directories read correctly** — a `2PSP` / `2BHD` *combo* directory (it selects the firmware set for the installed CPU and points to the real per-CPU directory) was being parsed as an ordinary directory, which produced a bogus "0x00 AMD public key, 0 B" row and a false **checksum BAD**. Combo directories are now parsed with their 32-byte header and shown as pointers, and their Fletcher-32 checksum is computed over the right bytes — so a working AMD BIOS no longer reports a fake PSP checksum error.
- **Readable AMD BIOS entry names** — BIOS-directory entries now show names instead of raw type codes: 0x62 = BIOS image (UEFI), 0x60 = APCB (AGESA config), 0x68 = APCB backup, 0x64/0x65 = PMU firmware, 0x61 = APOB (built at boot, legitimately empty), and more.
- **What the checksum / repair do** — the AMD PSP tab now explains, in English and Arabic, that the checksum only verifies the directory *table* (not the AMD-signed firmware bodies), and that repair can recalculate a directory's Fletcher-32 (a 4-byte fix) but cannot patch signed PSP firmware — for that you need a clean maker BIOS or a donor.
- **Safe "Fix directory checksum" button** — appears only when a directory's checksum is genuinely wrong; it recalculates the Fletcher-32 and writes a **new** file, touching only the 4-byte checksum field, with a clear warning that it does not repair firmware.
- **Loader never flashes "Done"** — while a dump is being read and analysed the status word pulses green as *reading → analysing → opening… please wait*, and only goes steady (the device headline) once the Analyze & Test page has actually rendered. The progress bar reaches Done only after the page is up.

## What's new in 1.6.4 (27 Nov 2026)

- **Firmware type identifier** — every dump now opens with a plain-language verdict of *what the chip is*: platform (**Intel / AMD / Apple**), form factor (**laptop / desktop**, from SMBIOS/DMI and model strings), or **not a PC at all** (TV/monitor scalers — MStar, MediaTek, Realtek; routers — U-Boot, squashfs; other). It shows a confidence level and the evidence it used, and says **Unknown** honestly when it can't tell. Shown both in the file header and on **Analyze & Test**.
- **AMD images read correctly** — AMD platforms (PSP/EFS signature at any base) are detected, so an Alienware/Ryzen dump is no longer mislabelled "no descriptor". A stray **4 KB header or footer** on an otherwise-16 MB image is detected and offered for one-click strip, and the x86 reset-vector check no longer FAILs an AMD image (AMD boots from the PSP, not a top-of-flash reset vector).
- **Apollo / Gemini Lake (IFWI) understood** — Intel SoC images that carry the CSE/TXE *inside* the BIOS region (BPDT/$CPD) and have **no separate ME region** are now labelled **Intel Apollo/Gemini Lake IFWI**, the missing ME region is explained rather than flagged as damage, and the reset-vector check adapts to the real BIOS layout.
- **Non-PC firmware no longer mislabelled** — a TV or router dump used to read "all checks passed, nothing to repair"; it now says **Not a PC BIOS — only size and data-line checks apply**, so you don't chase a repair that doesn't exist. The read-quality card and the verdict now always agree.
- **ME region made prominent** — Regions & ME opens with a bold, distinctly-coloured **ME version banner** (e.g. *CSME 11 v11.8.50.3399*), the ME row in the flash-region table is its own colour and marked **region 2 ⟵ ME**, and when there is no ME region a coloured line explains why (AMD → PSP, Apollo/Gemini Lake → TXE inside BIOS). The ME version also appears on **Components & Edit**.
- **Clear partition offsets** — ME partition rows now show both **offset within the ME region** and the **absolute flash address**, each labelled, so the two no longer look inconsistent.
- **Exact-firmware match repeated** — the *exact firmware file* block (EXACT MATCH badge, file names, source note) now also appears at the bottom of **Regions & ME**.

## What's new in 1.6.3 (27 Nov 2026)

- **Loader polish & cached-build fix** — the "reading… / analysing…" status line now pulses green and tracks the real stage, and a visible **v1.6.3** badge in the header (plus versioned script URLs) means a stale cached copy is obvious: if the badge isn't 1.6.3, hard-refresh. The progress bar still reaches **Done / 100%** only after analysis truly finishes.

- **Hex editor redesigned like HxD** — the stacked panels are gone. There is now a compact **menu bar** (File, Edit, Search, View, Tools) with keyboard shortcuts, a slim **toolbar** (Open, Save, Undo/Redo, find, Go to), and the hex grid as the main focus. The data **inspector** and **checksums** are collapsible side panels you turn on from the **View** menu.
- **More search & edit** — Find next / previous (F3 / Shift+F3), **Replace all** (Ctrl+H), **Go to offset** (Ctrl+G), **Select block** by start + length, **Insert**, **Fill** a selection with a byte, and **Split** the file — each from a small dialog.
- **More checksums** — added **Checksum-64**, **CRC-32C** (Castagnoli) and **MD5**, plus a **custom CRC** polynomial box, alongside the existing Checksum-8/16/32, CRC-16/ARC, CRC-16/CCITT-FALSE, CRC-32 and SHA-1/256/384/512.
- **View options** — text column **encoding** (ASCII / CP437 / UTF-8), **byte grouping**, adjustable **bytes per row** (8/16/32) and **offset base** (hex / dec / oct), all reflected with check marks in the View menu.
- **Copy as** C array, Base64, hex, text or offset. The *loading status word* now pulses green while a dump is being read and analysed (and holds still if you prefer reduced motion).

## What's new in 1.6.2 (27 Nov 2026)

- **Honest load progress** — the bar now shows *Reading file… %*, then *Analysing —* each named check, and only reaches **Done / 100%** when analysis has truly finished. The filename and size appear immediately, and the tool jumps to **Analyze & Test** when the load completes.
- **Keeps your dump across a refresh** — the loaded file is stored on your device only (IndexedDB, expires after 24 h; nothing is uploaded) and restored on reload. A **Remove file** button clears it.
- **Advanced Compare** — a colour-coded flash map for both images, the difference broken down by area (region, then ME partition, NVRAM variable, UEFI volume or GbE MAC), a byte table with offset, length and A-vs-B bytes, a coloured side-by-side hex view with Prev/Next, a plain-language verdict, and a jump to the hex editor. The same comparison now powers **Compare with other reads** and guards the **Two chips** join against two reads of the same chip.
- **Open in hex editor** buttons on **Analyze & Test** and **Components & Edit** (with a per-row *Hex* jump to each component's offset).
- **Hex editor — HxD-style additions**: a fuller **data inspector** (GUID, time_t / FILETIME / DOS date, LEB128, and pointer *go→*), a **checksums panel** (Checksum-8/16/32, CRC-16/ARC, CRC-16/CCITT-FALSE, CRC-32, SHA-1/256/384/512) over the whole file or the selection with a **compare-with** box, **copy as** C array / Base64 / offset, **select block** by start + length, **insert / delete** bytes, adjustable **bytes per row** (8/16/32) and **offset base** (hex/dec/oct), and **00 / FF** byte de-emphasis.

## What's new in 1.6.1 (27 Nov 2026)

- Help is now a normal tab in the main area instead of a pop-up dialog (fixes an empty dialog that could appear on load). Press the Help button to open the full guide.

## What's new in 1.6.0 (27 Nov 2026)

- **Progress bar** when loading a large dump (reading the file, then each analysis step), so 16-32 MB images don't look frozen.
- **One language at a time** — the tab explanations show English by default, Arabic when you switch at the top (no more both at once).
- **AMD note** — on an AMD dump, the Regions & ME and ME Rebuild tabs explain there is no Intel ME region and point to the AMD PSP tab.
- **Repair / Unlock results** — every action shows what it found and a table of every changed address (offset, length, old -> new bytes), and saves no file when nothing changed.
- **Help guide** — a Help button opens a beginner guide to the toolkit and to BIOS/SPI flash structure, with a region diagram.

## What's new in 1.5.1 (26 Nov 2026)

Hex editor — editing stage (the HxD-style layer):

- **Undo / redo** (Ctrl+Z / Ctrl+Y), batched so a fill or replace-all is a single step.
- **Selection** by shift-click or shift-arrows; copy the selection as hex; fill the selection with a byte value.
- **Search & replace** (overwrite mode, same-length replacement) with Replace next / Replace all.
- **Bookmarks** (Ctrl+B) with a jump list.

## What's new in 1.5.0 (26 Nov 2026)

Hex editor upgrade in the bundled offline web tool:

- **Region colour-coding** — bytes are tinted by flash region (Descriptor, BIOS, ME, GbE, PDR, EC, Microcode), with a legend and jump-to-region buttons, and the cursor's region is named in the status line.
- **Password store highlighted** in red (Dell DVAR, Apple `$SVS`, AMI TSE and name-matched NVRAM variables), with a jump button.
- **Data inspector** at the cursor (int/uint 8/16/32/64 and float32/64, both byte orders, binary and character).
- **Checksums** over the whole file: CRC-32, 8/16-bit sums, SHA-1, SHA-256.

## What's new in 1.4.0 (26 Nov 2026)

The bundled offline web tool (`biosme_web.html` / "Open full toolkit") gains:

- **Identity decoder rebuilt** — labelled serial, model, UUID, SKU, machine-type-model and service tag decoded from SMBIOS and the AMI `$DMI` store, plus vendor patterns (Dell, Lenovo, HP, Acer), the Apple Fsys serial and the Windows key (MSDM). Undecodable entries are hidden; where a maker keeps identity elsewhere (e.g. a ThinkPad's EC) it says so instead of showing garbage.
- **Donor check → "Transfer my identity to the donor"** — after a passed check, one button copies your board's LAN MAC (checksum fixed), the DMI serial/model/UUID/product and the Windows key into the donor and downloads the ready `.bin`.
- **AMD PSP → "Replace PSP from update"** — swaps only the PSP firmware from the maker's update into your dump (same model and CPU generation enforced), keeping the BIOS region, settings and serials.
- **New "Rebuild BIOS for a dead board (no dump)" tab** — builds a flashable image from the maker's update (plus a same-model donor for the descriptor/ME when the update is BIOS-only), then lets you type the board's MAC and serial.
- **Hex editor tab**, an in-browser **Dell PFS extractor** with a file-safety (hash / signer / VirusTotal) panel, and a **collapsible grouped menu**.

## What's new in 1.2.0 (26 Nov 2026)

- **ME 6-11 dumps read correctly.** These images store the $FPT header length as 0x30 (it counts the ROM-bypass vector). Older versions read every partition one slot late, so FTPR and MFS showed as missing and the checksum showed as wrong. Clean ME data now works on ME 7-10.
- **Exact firmware download.** ME Rebuild names the exact stock file for your version and SKU (for example `8.1.0.1248_1.5MB_PRD_RGN.bin`), links the repository archive that holds it, and lists 7 fallback sources. When there's no exact build, it shows the nearest ones, clearly marked.
- **Clean ME data explains itself** when it can't run (no ME, damaged table, no MFS).
- **Offline full toolkit.** "Open full toolkit" in the GUI (or `biosme_web.html` in this folder) opens the same page as www.shubietah.com/biosme.html, with Components & Edit (split, replace, MAC/serial/UUID edit, rebuild with checksums fixed), the verdict and fix buttons, and report export. It runs locally in your browser and nothing is uploaded.

## What it does

### Analyze & Test
- Detects image type: full SPI (with Intel Flash Descriptor), bare `$FPT`
  ME/TXE region, or UEFI/BIOS image.
- **Flash Descriptor (IFD):** version, every region (Descriptor, BIOS, ME, GbE,
  PDR, EC…) with base/limit/size, SPI component info, and the **master access
  table** — tells you whether the descriptor is **locked or unlocked**.
- **Intel ME / CSME / TXE / SPS:** parses the `$FPT` partition table and `$CPD`,
  reads the firmware **version and build date** from the `$MN2` manifest,
  classifies the family (ME 2-10, CSME 11-16, TXE, SPS), lists every partition
  (FTPR, NFTP, MFS, FITC, …) with type and description, and **verifies the FPT
  checksum** (8-bit sum or 2.1 CRC32).
- **ME data state** heuristic: factory-blank vs configured vs *initialized*
  (a dump pulled from a running machine that must be cleaned before it is flashed
  to another board).
- **GbE MAC** address read-out.
- **BIOS vendor** detection (AMI Aptio, Insyde H2O, Phoenix, Apple EFI, Dell,
  Lenovo, HP) + firmware-volume and NVRAM store enumeration.
- A ranked **health report** (PASS / WARN / FAIL) with an overall verdict,
  exported to **HTML** or text.

### Compare (two dumps, with analysis)
Diff a *patient* dump against a known-good *donor*. It localizes every
difference **to a region**, and explains what it means — e.g. "only the ME
region differs → ME config/version issue", "GbE differs → that's the unique MAC,
don't copy it", "small BIOS diff → NVRAM/settings, not code".

### Repair / Unlock
- **Fix ME `$FPT` checksum** (recompute 8-bit sum or CRC32).
- **Unlock flash descriptor** (grant Host/ME/GbE full access — like `ifdtool -u`).
- **Soft-disable ME** — set the HAP bit (CSME 11+) or AltMeDisable (ME 6-10),
  like `me_cleaner -S`.
- **Clean ME data** — blank the volatile MFS/EFFS/FLOG data partitions and fix
  the checksum (quick field version of the FIT "data initialization" clean).
- **Transplant a region** (ME/BIOS/GbE/…) from a same-size donor, re-fixing the
  ME checksum afterwards.
- **Clear BIOS / EFI password** — locates the password store and nulls it:
  - **Apple EFI**: the `$SVS` store (firmware password).
  - **AMI Aptio**: the `AMITSESetup` NVRAM variable (GUID
    `C811FA38-42C8-4579-A9BB-60E94EDDFB34`).
  - **Dell**: the `DVAR` store (XOR-encrypted, so it can also be **decoded**;
    service-tag master passwords can be derived at bios-pw.org).
  - **Insyde H2O**: `SystemLockVariable` / Setup password variables.
  - **Phoenix**: EVSA variable store.
  - **Lenovo ThinkPad**: flags that the SVP usually lives in a **separate EEPROM**,
    not the SPI — so an SPI edit often won't clear it (the tool warns you).
  - generic: name-matched NVRAM variables, or whole-store clear as a fallback.
- **AMI password decode** — attempts to recover the stored AMI password from its
  obfuscated scancode form (works when it's not a modern hash).

### ME Rebuild / Download  ← *"where do I get the ME file to rebuild?"*
When the ME is corrupted you need the **matching stock ME firmware** to rebuild.
This tool reads your ME **version/SKU** from the dump and gives you **direct
download links** to the community firmware repository (plus the official
clean/rebuild guide and ME Analyzer to confirm the exact SKU). It does **not**
bundle Intel firmware — it points you to the right file and shows the steps.
- GUI: **ME Rebuild / Download** tab (clickable links).
- CLI: `biostool rebuild <image>`
It also flags the **CSME 12+** rule that the main firmware must be stitched with
its IUPs (PMC/PCHC/PHY) before an FWUpdate, and whether your ME needs cleaning
first (RGN vs EXTR / data-init).

### Clean / me_cleaner
- `clean-me` — blank the volatile MFS/EFFS/FLOG data partitions and fix the checksum.
- `me-cleaner` — reduce the ME to its fundamental FTPR partition (me_cleaner style),
  rewrite the `$FPT` and fix the checksum.

### Batch
`biostool batch <folder>` scans a whole folder of dumps and prints one line each
(status, ME family/version, vendor) — handy for sorting a pile of dumps.

### External tools
A tab/command that detects ME Analyzer (`MEA.exe`), `UEFITool.exe`, Intel
`FIT`/`FPT`, `ifdtool`, `me_cleaner`, AMI `AFU`, `flashrom` if you drop them in a
`tools\` folder next to the program (or put them on PATH), so you can keep
everything in one place.

---

## Install & run (Windows)

### Option A — run with Python (quickest)
1. Install **Python 3.8+** from <https://www.python.org/downloads/> (tick *Add
   python.exe to PATH*).
2. Double-click **`run_gui.bat`**, or from a terminal:
   ```
   python biostool_gui.py          # GUI
   python biostool.py analyze my_dump.bin
   ```

### Option B — build standalone .exe (no Python needed to run)
1. Install Python once (as above).
2. Double-click **`build_windows.bat`**. It produces:
   - `dist\BIOS-ME-Toolkit.exe` — the GUI (double-click).
   - `dist\biostool.exe` — the command line.

---

## Command line

```
biostool analyze  <image> [--html report.html] [--json out.json]
biostool test     <image> [-v]          # exit code: 0 PASS, 1 WARN, 2 FAIL
biostool compare  <image_a> <image_b>
biostool rebuild  <image>               # ME download links + rebuild steps
biostool check-me-file <dump> <me files...>  # judge downloaded ME files by their firmware
biostool smart-repair <image> [--me-file f] [--fix a,b --out new.bin] [--report r.json]
biostool check-read <image...>          # is this a good programmer read?
biostool compare-reads a.bin b.bin [c.bin] [--majority out.bin]
biostool verify-write written.bin readback.bin
biostool chip <marking or JEDEC ID>     # voltage, size, programmer settings
biostool join-chips chip1.bin chip2.bin --out full.bin [--strip-padding]
biostool batch    <folder>              # scan many dumps
biostool repair   <image> <op> [--out file] [--donor d.bin --region ME]
     op = me-checksum | unlock-descriptor | disable-me |
          clean-me | me-cleaner | clear-password | transplant
biostool tools                          # list detected external tools
biostool gui                            # launch the GUI
```

Examples:
```
biostool analyze laptop_dump.bin --html laptop.html
biostool compare patient.bin good_donor.bin
biostool repair patient.bin me-checksum
biostool repair locked.bin clear-password --out unlocked.bin
biostool repair patient.bin transplant --region ME --donor good.bin
```

---

## How to get a dump

This tool works on an **image file**, not the chip. Read/write the SPI flash with:
- a hardware programmer (**CH341A** + SOIC-8 clip, or a Raspberry Pi running
  `flashrom`) — required when the board won't boot or the descriptor is locked, and
- in-system tools like Intel **FPT** (`FPTW64.exe -d dump.bin`) or **AFU** when the
  OS still boots and the region is writable.

Always read **twice** and confirm the two reads match (the tool shows SHA-256/MD5)
before you trust a dump.

---

## Typical workflows

**"ME is corrupted / laptop slow to display at boot"**
`analyze` the dump → if ME shows FAIL/blank or bad checksum, get a same-model
good dump, `transplant --region ME` (or `clean-me`), verify with `test`, reflash
the ME region.

**"Locked MacBook EFI password"**
`analyze` → confirm an Apple `$SVS` high-confidence finding → `clear-password`
→ reflash with a programmer. (On T2/Apple-silicon Macs this does not apply.)

**"AMI/Insyde laptop supervisor password"**
`analyze` → `clear-password` nulls the `AMITSESetup` store. If the board uses a
separate hashed store, use the compare view against a known-good dump to locate
it, or launch UEFITool from the Tools tab.

---

## Limitations & safety

- Heuristics (ME data state, password confidence) are guidance, not proof. For a
  guaranteed-valid ME rebuild use Intel **FIT**; for deep ME parsing use **ME
  Analyzer**. This toolkit launches both if present.
- It does not bundle Intel/AMI/Apple proprietary tools or any firmware.
- Boot Guard / signed-descriptor boards may reject edited images — a hardware
  programmer and an unlock strategy for that platform are then required.
- Keep your original dump. Flashing bad firmware can brick a board; recovery may
  need a programmer.

## Files
```
biostool/           parsing + logic (ifd, me, uefi, unlock, analyzer, compare, repair, report, external)
biostool_gui.py     GUI entry point        biostool.py   CLI entry point
build_windows.bat   build .exe             run_gui.bat   run GUI with Python
make_test_images.py synthetic test dumps   selftest.py   end-to-end tests
samples/            generated test images + a sample HTML report
```

### Development branch: validated boundaries and separate outputs

The `enhancement/firmware-validation` branch adds read-only container/AMD diagnostics,
UEFI/ME bounds checks and stricter firmware-candidate handling. It is not a validated
stable release. Exact filename or checksum matches do not prove donor compatibility.
ME donor transplantation is refused until the required platform/SKU/security-version,
IUP and OEM-configuration evidence can be established. Other repair/write paths still
require the remaining validation milestones.

New CLI workflows preserve every byte and require fresh output paths:

```sh
python3 desktop/biostool.py join-chips first.bin second.bin --out combined.bin
python3 desktop/biostool.py split-chips combined.bin --manifest combined.bin.layout.json --out-dir split-output
python3 desktop/biostool.py extract-oem update.zip --out-dir extracted-output
```

Provide chip files in independently verified address order. The join/split manifest
records offsets, sizes and SHA-256 values; it does not infer board wiring or chip order.
No padding is trimmed. ZIP/gzip and known capsule extraction is bounded and records
provenance. Extracted payloads are not authenticated or flash-ready. RAR/7z and executable
OEM packers are not supported by this extractor, and OEM programs are never executed.
Reports and repaired images now refuse existing output filenames, including paths or
links to the input. Choose a fresh filename when repeating a job.
