/* BIOS-ME add-on, part 1: read check, chip & programmer guide, two-chip split/join,
 * board ID + BIOS version (linked to the KB), Windows key (MSDM), flash map, GbE checksum. */
"use strict";
(function () {
  const BP = window.BP, E = BP.esc;

  // =====================================================================
  // 1. Read check: is this a good programmer read?
  // =====================================================================
  const REAL_SIZES = [0.5, 1, 2, 4, 8, 16, 32, 64, 128].map((m) => m * 1048576);
  const COMBO_SIZES = [12, 24, 48].map((m) => m * 1048576); // two-chip totals (8+4, 16+8, 32+16)
  function sameBytes(d, a, b, n) { for (let i = 0; i < n; i++) if (d[a + i] !== d[b + i]) return false; return true; }
  // Does this byte range look like a real firmware image start/end? (used to tell a header pad from a footer pad)
  function looksLikeImage(s) { try {
    if (s.length < 0x1000) return false;
    if (u32(s, 0x10) === 0x0FF0A55A) return true;                                   // Intel flash descriptor
    if (typeof amdEFS === "function" && amdEFS(s) >= 0) return true;                 // AMD PSP / EFS
    const c = s[s.length - 16]; if ([0xE9, 0xEA, 0xEB, 0x90, 0x0F, 0xFA].includes(c)) return true; // x86 reset bootcode at top
    if (typeof find === "function" && typeof strPat === "function" && find(s, strPat("_FVH"), 0, Math.min(s.length, 0x200000)) >= 0) return true; // UEFI volume
    return false;
  } catch (e) { return false; } }

  function readCheck(A) {
    const d = A.data, n = d.length, R = [];
    const add = (status, name, detail, fix) => R.push({ status, name, detail, fix });
    if (!n) { add("FAIL", "Empty file", "The file has no data."); return R; }
    // A standalone ME region / stock ME file is not a chip read, so the flash-size, mirrored-halves,
    // reset-vector and other read-quality checks don't apply — the ME Analyzer handles it instead.
    if (A.meFile) { add("INFO", "ME region file", human(n) + " Intel ME region (not a full chip read), so the read-quality and flash-chip-size checks don't apply. See the ME Analyzer."); return R; }
    // whole-file blank
    if (isBlank(d)) { add("FAIL", "Blank read", "Every byte is " + hx(d[0], 2) + ". The programmer read nothing: check the clip, the chip orientation (pin 1 dot) and the voltage, then read again.", "reread"); return R; }
    // EC / KBC firmware (the EC firmware tab's own test): EC chips and e-flash come in their own sizes (64 KB,
    // 128 KB...), so the BIOS flash-chip size and mirrored-read checks here don't apply. The EC tab checks those.
    const ecLike = /\bEC\b/i.test(A.kind || "") || (n <= 0x40000 && !(A.amdEfs >= 0) && !(A.ifd && A.ifd.valid) && !A.me);
    if (ecLike) add("INFO", "EC firmware", human(n) + " looks like EC / keyboard-controller firmware, not a BIOS chip read. EC chips have their own sizes, so the BIOS chip-size check doesn't apply here; the EC firmware tab checks its size, mirrored reads and blank blocks.");
    // size
    if (ecLike) { /* checked on the EC firmware tab */ }
    else if (REAL_SIZES.includes(n)) add("PASS", "Size", human(n) + " = " + (n * 8 / 1048576) + " Mbit, a real chip size.");
    else if (COMBO_SIZES.includes(n)) add("INFO", "Size", human(n) + " is two chips joined (for example 8 MB + 4 MB). Split it before writing (Two chips tab).");
    else {
      // standard chip size plus a small header or footer the dumper added (e.g. 16 MB + 4 KB)?
      const std = REAL_SIZES.filter((s) => s < n).sort((a, b) => b - a)[0] || 0;
      const extra = n - std;
      if (std && extra > 0 && extra <= 0x20000) {
        const tailOk = looksLikeImage(d.subarray(0, std)), headOk = looksLikeImage(d.subarray(extra));
        if (tailOk && !headOk) add("WARN", "Size", human(n) + " is a " + human(std) + " image plus a " + human(extra) + " footer. Strip the extra " + human(extra) + " to get a clean " + human(std) + " before writing.", "trim:" + std);
        else if (headOk && !tailOk) add("WARN", "Size", human(n) + " is a " + human(extra) + " header in front of a " + human(std) + " image. Strip the leading " + human(extra) + ".", "head:" + extra);
        else add("WARN", "Size", human(n) + " is " + human(extra) + " over a standard " + human(std) + " — a header or footer was likely added by the dumper. Trim to " + human(std) + " before writing.", "trim:" + std);
      } else add("FAIL", "Size", human(n) + " is not a real flash chip size. The read stopped early, or a header was added. Read the chip again with the right chip selected.", "reread");
    }
    // mirrored halves/quarters: chip read with a larger size selected
    for (const parts of [2, 4]) {
      if (n % parts || n < 0x20000 * parts) continue;
      const q = n / parts; let all = true;
      for (let k = 1; k < parts && all; k++) all = sameBytes(d, 0, k * q, q);
      if (all) { add("FAIL", "Repeated data", "The file is the same " + human(q) + " block repeated " + parts + " times. The chip is really " + human(q) + " (" + (q * 8 / 1048576) + " Mbit) and the programmer was set to a bigger chip. Keep the first " + human(q) + " (button below) or read again with the right chip.", "trim:" + q); break; }
    }
    // 16 MB cut off from a 32 MB chip (3-byte addressing): descriptor says bigger
    if (A.ifd && A.ifd.valid) {
      const maxEnd = Math.max(...A.ifd.regions.filter((r) => r.used).map((r) => r.end));
      // Boards with two SPI chips: a read of chip 1 alone is a normal, complete read of that chip. The
      // descriptor maps the BIOS region onto chip 2, so it is past the end of this file. Say so instead of
      // calling it a short read (and don't run the reset-vector / BIOS-region checks on bytes it can't hold).
      const CL = maxEnd > n ? chipLayout(A) : null;
      if (CL && CL.nc === 2 && CL.s1 && CL.s2 && (n === CL.s1 || (n > CL.s1 && n - CL.s1 <= 0x20000 && d.subarray(CL.s1).every((x) => x === 0xFF)))) {
        A._rcChip1 = true;
        add("WARN", "Chip 1 of 2", "The flash descriptor says this board has two flash chips (chip 1 = " + human(CL.s1) + ", chip 2 = " + human(CL.s2) + "). This file is a complete read of chip 1; the regions up to " + human(maxEnd) + " continue on chip 2. Read chip 2 too and join the two reads (Two chips tab) before you analyse or repair. Write each chip back on its own.");
      } else if (maxEnd > n) add("FAIL", "Read too short", "The flash descriptor maps regions up to " + human(maxEnd) + " but the file is " + human(n) + "." + (n === 16777216 ? " Chips over 16 MB need 4-byte addressing: use a programmer program that supports it (NeoProgrammer, flashrom) and read again." : " Read the whole chip again with the right size selected."), "reread");
    } else {
      // descriptor shifted by a byte or two = bad contact/timing
      for (let o = 0; o < 0x40; o++) if (o !== 0x10 && o !== 0 && u32(d, o) === 0x0FF0A55A) { add("FAIL", "Shifted data", "The flash descriptor signature is at " + hx(o) + " instead of 0x10. The data is shifted, which points to a bad clip contact or too fast a read speed.", "reread"); break; }
    }
    // stuck data lines: a bit that is never 1, or never 0, across all non-FF bytes
    let or = 0, and = 0xFF, cnt = 0; const step = Math.max(1, Math.floor(n / 4194304));
    for (let i = 0; i < n; i += step) { const c = d[i]; if (c === 0xFF) continue; or |= c; and &= c; cnt++; }
    if (cnt > 4096) {
      const low = [], high = [];
      for (let b = 0; b < 8; b++) { if (!(or & (1 << b))) low.push(b); if (and & (1 << b)) high.push(b); }
      if (low.length) add("FAIL", "Stuck bit", "Bit " + low.join(", ") + " is never 1 in the data. One data line is stuck low: bad clip contact on the data pin, or a damaged chip.", "reread");
      else if (high.length) add("FAIL", "Stuck bit", "Bit " + high.join(", ") + " is always 1 in the data. One data line is stuck high: bad clip contact, or a damaged chip.", "reread");
      else add("PASS", "Data lines", "All 8 data bits change, so no data line looks stuck.");
    }
    // reset vector: the CPU boots from the last 16 bytes of the BIOS region. On a PC the BIOS region
    // is the last region so that's the end of the file; on Macs (and some others) the ME region can
    // sit above BIOS, so the file's last bytes are the end of ME, not the reset vector. Use the BIOS
    // region end from the descriptor, and only fall back to the file end when there's no descriptor.
    // The classic x86 reset vector only applies to a normal PC BIOS whose BIOS region is the TOP region.
    // AMD boots via the PSP; Apollo/Gemini Lake IFWI runs the CSE/TXE from inside the BIOS region; Apple
    // and non-PC firmware don't use it; and when another region (DevExp etc.) sits above BIOS, the end of
    // the BIOS region isn't the vector. In those cases skip the check so a good dump isn't called BAD READ.
    const D = A.device || {};
    const biosR = BP.region(A, "BIOS");
    const biosTopmost = biosR && A.ifd && A.ifd.valid ? !A.ifd.regions.some((x) => x.used && x.base >= biosR.end) : true;
    const skipRV = D.amd || D.apple || A.ifwi || D.nonPc || D.unknown || (D.pcBios === false) || (biosR && !biosTopmost);
    if (skipRV) {
      if (A.ifwi) add("INFO", "Reset vector", "Apollo/Gemini Lake IFWI: the CPU is started by the CSE/TXE inside the BIOS region, not an x86 reset vector at the top of flash, so this check doesn't apply.");
      else if (D.amd) add("INFO", "Reset vector", "AMD platform: the CPU is brought up by the PSP, not a top-of-flash x86 reset vector, so an empty top here is normal and isn't a bad read.");
      else if (biosR && !biosTopmost) add("INFO", "Reset vector", "The BIOS region isn't the top region of this flash, so the x86 reset vector isn't at its end. Check skipped.");
      // Apple / non-PC / unknown: no reset-vector row (the device card already explains the type).
    } else if (biosR && biosR.end > n) {
      add("INFO", "Reset vector", "The BIOS region ends at " + hx(biosR.end, 8) + ", past the end of this " + human(n) + " file, so the CPU start code isn't in it. Check skipped.");
    } else if (A.ifd && A.ifd.valid || A.kind.startsWith("BIOS/UEFI")) {
      const rvEnd = biosR ? biosR.end : n; const top = rvEnd - 16; const c = d[top];
      const where = biosR && biosR.end !== n ? "end of the BIOS region" : "top of the chip";
      const blankTop = fillRatio(d, top, rvEnd) === 0 || d.subarray(top, rvEnd).every((x) => x === 0);
      if (blankTop) add("FAIL", "Reset vector", "The CPU start bytes (" + where + ", " + hx(top, 8) + ") are empty. The CPU starts here, so this image cannot boot. Often a partial read or a wrong chip size.", "reread");
      else if ([0xE9, 0xEA, 0xEB, 0x90, 0x0F, 0xFA].includes(c)) add("PASS", "Reset vector", "The CPU start code is present (" + where + ").");
      else add("WARN", "Reset vector", "Unusual bytes at the " + where + " (" + hx(c, 2) + "). Check this is a full read of a PC BIOS chip.");
    }
    // big blank holes inside the BIOS region
    const br = BP.region(A, "BIOS");
    if (br && br.end <= n) {
      const fr = fillRatio(d, br.base, br.end);
      if (fr < 0.02) add("FAIL", "BIOS region empty", "The BIOS region is " + (fr * 100).toFixed(1) + "% filled. It was erased or not read.", "reread");
      else {
        let zeroRun = 0, maxZero = 0;
        for (let o = br.base; o + 0x10000 <= br.end; o += 0x10000) { let z = true; for (let i = o; i < o + 0x10000; i += 61) if (d[i] !== 0) { z = false; break; } if (z) { zeroRun++; maxZero = Math.max(maxZero, zeroRun); } else zeroRun = 0; }
        if (maxZero >= 4) add("WARN", "Zero-filled blocks", human(maxZero * 0x10000) + " of 00 bytes in a row inside the BIOS region. Erased chips read as FF, so long 00 runs usually mean the chip did not answer (power or clip problem).", "reread");
      }
    }
    return R;
  }

  // Compare 2-3 reads of the same chip; also build a majority-vote file from 3 reads
  function compareReads(list) {
    const n = list[0].d.length; const out = { same: true, sizeMismatch: false, pairs: [], bits: new Array(8).fill(0), blocks: [] };
    for (const x of list) if (x.d.length !== n) out.sizeMismatch = true;
    if (out.sizeMismatch) { out.same = false; return out; }
    for (let k = 1; k < list.length; k++) {
      const a = list[0].d, b = list[k].d; let diff = 0, first = -1, last = -1; const blk = new Set();
      for (let i = 0; i < n; i++) if (a[i] !== b[i]) { diff++; if (first < 0) first = i; last = i; blk.add(i >>> 16); const x = a[i] ^ b[i]; for (let t = 0; t < 8; t++) if (x & (1 << t)) out.bits[t]++; }
      if (diff) out.same = false;
      out.pairs.push({ a: list[0].name, b: list[k].name, diff, first, last, blocks: blk.size });
    }
    if (list.length >= 3) {
      const m = new Uint8Array(n); let fixed = 0, unsure = 0;
      const [a, b, c] = [list[0].d, list[1].d, list[2].d];
      for (let i = 0; i < n; i++) { if (a[i] === b[i] || a[i] === c[i]) m[i] = a[i]; else if (b[i] === c[i]) m[i] = b[i]; else { m[i] = a[i]; unsure++; } if (!(a[i] === b[i] && b[i] === c[i])) fixed++; }
      out.majority = m; out.fixed = fixed; out.unsure = unsure;
    }
    return out;
  }

  function readCheckHtml(A) {
    if (A.meFile) return "<div class='card'><div class=flex><b>Is this a good read?</b> " + BP.badge("INFO", "ME FILE") + "</div><div class=note style='margin-top:6px'>This is an <b>ME region file</b>, not a full chip read, so the read-quality and flash-chip-size checks don't apply. Use the <b>ME Analyzer</b> (Regions &amp; ME) to check the version, SKU, health and whether a newer stock ME is available, and to insert it into a BIOS.</div></div>";
    const R = BP.get(A, "readcheck", readCheck);
    const worst = R.some((r) => r.status === "FAIL") ? "FAIL" : R.some((r) => r.status === "WARN") ? "WARN" : "PASS";
    let h = "<div class='card'><div class=flex><b>Is this a good read?</b> " + BP.badge(worst, worst === "PASS" ? "GOOD READ" : worst === "WARN" ? "CHECK" : "BAD READ") +
      "<span class='right'><button onclick='BP.compareReadsUI()'>Compare with other reads…</button></span></div>";
    h += "<table>" + R.map((r) => BP.row([BP.badge(r.status), E(r.name), E(r.detail) + (r.fix && r.fix.startsWith("trim:") ? "<div><button onclick='BP.trimTo(" + r.fix.slice(5) + ")'>Keep the first " + human(+r.fix.slice(5)) + "</button></div>" : r.fix && r.fix.startsWith("head:") ? "<div><button onclick='BP.stripHead(" + r.fix.slice(5) + ")'>Strip the first " + human(+r.fix.slice(5)) + "</button></div>" : "")])).join("") + "</table>";
    if (worst !== "PASS") h += "<div class=note>Before writing anything: read the chip 2 or 3 times and compare the reads. If they differ, reseat the clip, lower the read speed, or take the chip off the board.</div>"
    if (worst !== "PASS" && typeof stepsHtml === "function") h += stepsHtml("reread", worst === "FAIL", "How to get a good read — step by step");
    h += "<div id='bp-reads'></div></div>";
    return h;
  }
  BP.trimTo = async function (q) { const A = CUR; const out = A.data.slice(0, q); const msg = await BP.save(out, BP.base(A) + ".trim" + (q / 1048576) + "MB.bin"); alert(msg); };
  BP.stripHead = async function (k) { const A = CUR; const out = A.data.slice(k); const msg = await BP.save(out, BP.base(A) + ".nohdr.bin"); alert(msg); };
  // Worst status of the read-quality checks, so the Analyze verdict and the "good read?" card always agree.
  BP.readWorst = function (A) { const R = BP.get(A, "readcheck", readCheck); return R.some((r) => r.status === "FAIL") ? "FAIL" : R.some((r) => r.status === "WARN") ? "WARN" : "PASS"; };
  BP.compareReadsUI = async function () {
    const A = CUR; const files = await BP.pick(true); if (!files.length) return;
    const list = [{ name: A.name, d: A.data }].concat(files.map((f) => ({ name: f.name, d: new Uint8Array(f.buf) }))).slice(0, 3);
    const r = compareReads(list); const el = document.getElementById("bp-reads");
    let h = "<h3>Reads compared</h3>";
    if (r.sizeMismatch) h += "<div class='warnbox'>The files are different sizes (" + list.map((x) => E(x.name) + " " + human(x.d.length)).join(", ") + "). Read with the same chip setting each time.</div>";
    else {
      h += "<table><tr><th>Read</th><th>Differs from " + E(list[0].name) + "</th></tr>" + r.pairs.map((p) => BP.row([E(p.b), p.diff ? BP.badge("FAIL", p.diff + " bytes") + " in " + p.blocks + " block(s) of 64 KB, first at " + hx(p.first, 8) : BP.badge("PASS", "IDENTICAL")])).join("") + "</table>";
      if (r.same) h += "<div>" + BP.badge("PASS", "READS MATCH") + " The reads are identical, so the read is stable.</div>";
      else {
        const tot = r.bits.reduce((a, b) => a + b, 0); const top = r.bits.map((v, i) => [i, v]).sort((a, b) => b[1] - a[1])[0];
        h += "<div class='warnbox'>The reads do not match. Do not write or repair from these files yet.";
        if (tot && top[1] / tot > 0.7) h += " Most changed bits are bit " + top[0] + ", which points to one bad data contact on the clip.";
        h += "</div>";
        if (r.majority) h += "<div style='margin-top:6px'>3 reads loaded: a majority-vote file takes each byte that at least 2 reads agree on (" + r.fixed + " bytes differed, " + r.unsure + " had no majority).<br><button onclick='BP.saveMajority()'" + (r.unsure ? " class=warn" : "") + ">Save the majority-vote file</button>" + (r.unsure ? " <span class=sub>Some bytes had no majority: read again instead if you can.</span>" : "") + "</div>";
      }
    }
    // Full advanced diff (shared with the Compare tab): region/area breakdown, coloured side-by-side hex, jump-to-hex.
    if (!r.sizeMismatch && !r.same) h += "<h3>Detailed difference (" + E(list[0].name) + " vs " + E(list[1].name) + ")</h3><div id='bp-reads-adv'></div>";
    BP._majority = r.majority || null; el.innerHTML = h;
    if (!r.sizeMismatch && !r.same && window.renderAdvancedDiff && window.analyze) {
      try { const AA = await window.analyze(list[0].name, list[0].d.buffer.slice(list[0].d.byteOffset, list[0].d.byteOffset + list[0].d.length));
            const BB = await window.analyze(list[1].name, list[1].d.buffer.slice(list[1].d.byteOffset, list[1].d.byteOffset + list[1].d.length));
            window.renderAdvancedDiff(AA, BB, "bp-reads-adv", { ctx: "reads" }); } catch (e) { console.error("adv read diff", e); }
    }
  };
  BP.saveMajority = async function () { if (!BP._majority) return; alert(await BP.save(BP._majority, BP.base(CUR) + ".majority.bin")); };

  // =====================================================================
  // 2. Chip & programmer guide
  // =====================================================================
  // [regex on part number, maker, voltage, note]
  const CHIP_FAMILIES = [
    [/^W25Q\d+(BV|CV|DV|FV|JV|EV|RV)/, "Winbond", "3.3", ""],
    [/^W25Q\d+(FW|JW|NW|DW|EW|RW|IW)/, "Winbond", "1.8", ""],
    [/^W25X\d+/, "Winbond", "3.3", ""],
    [/^W25Q\d+/, "Winbond", "?", "Winbond: letters after the size tell the voltage. BV/FV/JV = 3.3 V, FW/JW/NW = 1.8 V."],
    [/^MX25L\d+/, "Macronix", "3.3", ""], [/^MX25U\d+/, "Macronix", "1.8", ""], [/^MX25R\d+/, "Macronix", "1.65–3.6", "Wide-range part, works at 3.3 V."],
    [/^GD25(LQ|LB|LE|LF|LR|LT|LX)\d+/, "GigaDevice", "1.8", ""], [/^GD25(WQ|WD|WB)\d+/, "GigaDevice", "1.65–3.6", "Wide-range part."], [/^GD25(Q|B|S|F|T|R|D|VQ)\d+/, "GigaDevice", "3.3", ""],
    [/^EN25(S|SE)\d+/, "EON / ESMT", "1.8", ""], [/^EN25(Q|QH|F|QA|QE|B|P)\d+/, "EON / ESMT", "3.3", ""],
    [/^(N25Q\d+A1[13]|MT25QL|MT25QU|N25Q)/, "Micron", "?", "Micron: MT25QL / N25Q…A13 = 3.3 V, MT25QU / N25Q…A11 = 1.8 V."],
    [/^S25FL\d+/, "Spansion / Cypress / Infineon", "3.3", ""], [/^S25FS\d+/, "Spansion / Cypress / Infineon", "1.8", ""],
    [/^IS25(LP|LQ)\d+/, "ISSI", "3.3", ""], [/^IS25(WP|WQ)\d+/, "ISSI", "1.8", ""],
    [/^XM25QH\d+/, "XMC", "3.3", ""], [/^XM25QU\d+/, "XMC", "1.8", ""],
    [/^AT25SL\d+/, "Adesto / Renesas", "1.8", ""], [/^AT25(SF|DF|FF|QF)\d+/, "Adesto / Renesas", "3.3", ""],
    [/^BY25Q\d+/, "Boya", "3.3", ""], [/^BY25(LQ|U)/, "Boya", "1.8", ""], [/^ZB25VQ\d+/, "Zbit", "3.3", ""], [/^ZB25LQ/, "Zbit", "1.8", ""],
    [/^P25Q\d+/, "Puya", "1.65–3.6", "Most Puya P25Q parts are wide-range."], [/^FM25Q\d+/, "Fudan", "3.3", ""], [/^FM25W/, "Fudan", "1.8", ""],
    [/^XT25F\d+/, "XTX", "3.3", ""], [/^XT25Q\d+/, "XTX", "1.8", ""], [/^PM25L[QD]\d+/, "PMC / Chingis", "3.3", ""], [/^A25L\d+/, "AMIC", "3.3", ""], [/^SST25V/, "SST / Microchip", "3.3", ""], [/^SST26WF/, "SST / Microchip", "1.8", ""], [/^SST26VF/, "SST / Microchip", "3.3", ""],
  ];
  // Maker prefixes: even a partial marking (MX25, W25, GD25L…) gives the maker and the voltage family.
  // [prefix regex, maker, [[next-letters regex, volts, family]], hint en, hint ar]
  const MAKER_PREFIX = [
    [/^MX(25|66|35|77)/, "Macronix", [[/^MX(25|66)L/, "3.3", "MX25L / MX66L"], [/^MX(25|66)U/, "1.8", "MX25U / MX66U"], [/^MX25R/, "1.65–3.6", "MX25R"], [/^MX25V/, "3.3", "MX25V (2.3–3.6 V)"]], "MX25L = 3.3 V, MX25U = 1.8 V, MX25R = 1.65–3.6 V (wide), MX25V = 2.3–3.6 V. MX66 = the same at 512 Mbit and up.", "MX25L = 3.3 فولت، MX25U = 1.8 فولت، MX25R = 1.65–3.6 فولت (مدى واسع)، MX25V = 2.3–3.6 فولت. MX66 نفس الشيء بسعة 512 ميغابت فأكثر."],
    [/^W25/, "Winbond", [[/^W25X/, "3.3", "W25X"], [/^W25Q\d+(BV|CV|DV|FV|JV|EV|RV)/, "3.3", "W25Q…V"], [/^W25Q\d+(FW|JW|NW|DW|EW|RW|IW)/, "1.8", "W25Q…W"]], "W25X and W25Q…BV / CV / DV / FV / JV = 3.3 V. W25Q…FW / JW / NW / DW / EW = 1.8 V. The letter after the size tells the voltage: V = 3.3 V, W = 1.8 V.", "W25X و W25Q…BV / CV / DV / FV / JV = 3.3 فولت. W25Q…FW / JW / NW / DW / EW = 1.8 فولت. الحرف بعد السعة يدل على الجهد: V = 3.3 فولت، W = 1.8 فولت."],
    [/^GD25/, "GigaDevice", [[/^GD25(LQ|LB|LE|LF|LR|LT|LX|LD)/, "1.8", "GD25L…"], [/^GD25(WQ|WD|WB|WR)/, "1.65–3.6", "GD25W…"], [/^GD25(Q|B|S|F|T|R|D|VQ)/, "3.3", "GD25Q / GD25B"]], "GD25Q / GD25B = 3.3 V, GD25LQ / LB / LE = 1.8 V, GD25WQ = 1.65–3.6 V (wide).", "GD25Q / GD25B = 3.3 فولت، GD25LQ / LB / LE = 1.8 فولت، GD25WQ = 1.65–3.6 فولت (مدى واسع)."],
    [/^(EN25|CFEON)/, "EON / ESMT (cFeon)", [[/^EN25(S|SE)/, "1.8", "EN25S"], [/^EN25(Q|QH|QX|F|QA|QE|B|P|T)/, "3.3", "EN25Q / QH / F"]], "EN25Q / QH / QX / F = 3.3 V, EN25S = 1.8 V. Printed on the chip as \"cFeon\" + the rest of the part number.", "EN25Q / QH / QX / F = 3.3 فولت، EN25S = 1.8 فولت. مطبوعة على الشريحة \"cFeon\" ثم باقي الرقم."],
    [/^(N25Q|MT25Q|M25P|M25PX|MT25)/, "Micron / Numonyx", [[/^MT25QL/, "3.3", "MT25QL"], [/^MT25QU/, "1.8", "MT25QU"], [/^N25Q\d+A13/, "3.3", "N25Q…A13"], [/^N25Q\d+A11/, "1.8", "N25Q…A11"], [/^M25P/, "3.3", "M25P / M25PX"]], "MT25QL and N25Q…A13 = 3.3 V, MT25QU and N25Q…A11 = 1.8 V, M25P / M25PX = 3.3 V. Micron chips print a short code (FBGA code): type it in Micron's FBGA decoder if the part number is not printed.", "MT25QL و N25Q…A13 = 3.3 فولت، MT25QU و N25Q…A11 = 1.8 فولت، M25P / M25PX = 3.3 فولت. شرائح Micron تطبع رمزاً قصيراً (FBGA code) يمكن فكّه في موقع Micron."],
    [/^S25(FL|FS|HL|HS)|^S25/, "Spansion / Cypress / Infineon", [[/^S25(FL|HL)/, "3.3", "S25FL / S25HL"], [/^S25(FS|HS)/, "1.8", "S25FS / S25HS"]], "S25FL / S25HL = 3.3 V, S25FS / S25HS = 1.8 V.", "S25FL / S25HL = 3.3 فولت، S25FS / S25HS = 1.8 فولت."],
    [/^IS25/, "ISSI", [[/^IS25LP/, "3.3", "IS25LP"], [/^IS25LQ/, "3.3", "IS25LQ (2.3–3.6 V)"], [/^IS25(WP|WQ|WJ)/, "1.8", "IS25WP"]], "IS25LP = 3.3 V, IS25LQ = 2.3–3.6 V, IS25WP = 1.8 V.", "IS25LP = 3.3 فولت، IS25LQ = 2.3–3.6 فولت، IS25WP = 1.8 فولت."],
    [/^XM25/, "XMC", [[/^XM25QH/, "3.3", "XM25QH"], [/^XM25(QU|LU)/, "1.8", "XM25QU"], [/^XM25QW/, "1.65–3.6", "XM25QW"]], "XM25QH = 3.3 V, XM25QU = 1.8 V, XM25QW = wide. XMC IDs start with 20, like Micron.", "XM25QH = 3.3 فولت، XM25QU = 1.8 فولت، XM25QW = مدى واسع. معرّفات XMC تبدأ بـ 20 مثل Micron."],
    [/^SST2[56]/, "SST / Microchip", [[/^SST2[56]VF/, "3.3", "SST25VF / SST26VF"], [/^SST2[56]WF/, "1.8", "SST25WF / SST26WF"]], "SST25VF / SST26VF = 3.3 V, SST25WF / SST26WF = 1.8 V. SST26 chips power up write-protected (global block protection): unlock before erase.", "SST25VF / SST26VF = 3.3 فولت، SST25WF / SST26WF = 1.8 فولت. شرائح SST26 تبدأ محمية من الكتابة: فك الحماية قبل المسح."],
    [/^AT2[56]/, "Adesto / Renesas (Atmel)", [[/^AT2[56](DF|SF|FF|QF|F)/, "3.3", "AT25DF / SF / FF"], [/^AT25(SL|XE|XV)/, "1.8", "AT25SL"]], "AT25DF / AT25SF / AT26DF = 3.3 V, AT25SL = 1.8 V, AT25FF = 1.65–3.6 V. (AT24 = I2C EEPROM, AT45DB = DataFlash: not standard SPI BIOS chips.)", "AT25DF / AT25SF / AT26DF = 3.3 فولت، AT25SL = 1.8 فولت، AT25FF = 1.65–3.6 فولت. (AT24 ذاكرة EEPROM من نوع I2C، و AT45DB من نوع DataFlash: ليست شرائح بايوس SPI عادية.)"],
    [/^FM25/, "Fudan Micro", [[/^FM25Q/, "3.3", "FM25Q"], [/^FM25W/, "1.8", "FM25W"]], "FM25Q = 3.3 V, FM25W = 1.8 V. (FM25V / FM25L with a small size are Cypress FRAM, not flash.)", "FM25Q = 3.3 فولت، FM25W = 1.8 فولت. (FM25V / FM25L بسعة صغيرة هي ذاكرة FRAM من Cypress وليست فلاش.)"],
    [/^ZB25/, "Zbit", [[/^ZB25VQ/, "3.3", "ZB25VQ"], [/^ZB25(LQ|WQ)/, "1.8", "ZB25LQ"]], "ZB25VQ = 3.3 V, ZB25LQ = 1.8 V.", "ZB25VQ = 3.3 فولت، ZB25LQ = 1.8 فولت."],
    [/^BY25/, "Boya", [[/^BY25Q\d+A?L/, "1.8", "BY25Q…L"], [/^BY25LQ/, "1.8", "BY25LQ"], [/^BY25(Q|D)/, "3.3", "BY25Q…S"]], "BY25Q…S = 3.3 V, BY25Q…L / BY25LQ = 1.8 V (the last letter tells the voltage).", "BY25Q…S = 3.3 فولت، BY25Q…L / BY25LQ = 1.8 فولت (الحرف الأخير يدل على الجهد)."],
    [/^P25/, "Puya", [[/^P25Q/, "1.65–3.6", "P25Q"]], "Puya P25Q is wide-range (1.65–3.6 V): fine at 3.3 V and at 1.8 V.", "شرائح Puya P25Q مدى واسع (1.65–3.6 فولت): تعمل على 3.3 و 1.8 فولت."],
    [/^XT25/, "XTX", [[/^XT25F/, "3.3", "XT25F"], [/^XT25(Q|W)/, "1.8", "XT25Q / XT25W"]], "XT25F = 3.3 V, XT25Q / XT25W = 1.8 V.", "XT25F = 3.3 فولت، XT25Q / XT25W = 1.8 فولت."],
    [/^A25L/, "AMIC", [[/^A25L/, "3.3", "A25L / A25LQ"]], "AMIC A25L / A25LQ = 3.3 V.", "AMIC A25L / A25LQ = 3.3 فولت."],
    [/^PM25/, "PMC / Chingis (now ISSI)", [[/^PM25L[QDV]/, "3.3", "Pm25LQ / LD / LV"], [/^PM25W/, "1.8", "Pm25W"]], "Pm25LD / Pm25LQ / Pm25LV = 3.3 V. Often a small EC or LAN chip.", "Pm25LD / Pm25LQ / Pm25LV = 3.3 فولت. غالباً شريحة EC أو LAN صغيرة."],
    [/^F25L/, "ESMT (Elite)", [[/^F25L/, "3.3", "F25L"]], "ESMT F25L = 3.3 V.", "ESMT F25L = 3.3 فولت."],
    [/^PN25/, "Paragon", [[/^PN25F/, "3.3", "PN25F"]], "Paragon PN25F = 3.3 V.", "Paragon PN25F = 3.3 فولت."],
    [/^ZD25/, "Zetta", [[/^ZD25Q/, "3.3", "ZD25Q"], [/^ZD25(LQ|WD)/, "1.8", "ZD25LQ"]], "Zetta ZD25Q = 3.3 V, ZD25LQ = 1.8 V.", "Zetta ZD25Q = 3.3 فولت، ZD25LQ = 1.8 فولت."],
    [/^DS25/, "Dosilicon", [[/^DS25Q/, "3.3", "DS25Q"], [/^DS25(M|LQ)/, "1.8", "DS25M / DS25LQ"]], "Dosilicon DS25Q = 3.3 V; DS25M / LQ = 1.8 V. Check the datasheet: few parts are documented.", "Dosilicon DS25Q = 3.3 فولت؛ DS25M / LQ = 1.8 فولت. راجع ورقة البيانات: القليل منها موثّق."],
  ];
  const JEDEC_MAKERS = { 0xEF: "Winbond", 0xC2: "Macronix", 0xC8: "GigaDevice", 0x1C: "EON / ESMT", 0x20: "Micron or XMC", 0x01: "Spansion / Cypress", 0x9D: "ISSI", 0x1F: "Adesto", 0x85: "Puya", 0x68: "Boya", 0x5E: "Zbit", 0x0B: "XTX", 0xBF: "SST / Microchip", 0x37: "AMIC", 0x7F: "PMC", 0xA1: "Fudan", 0xE0: "Paragon", 0x8C: "ESMT", 0xF8: "Dosilicon", 0xBA: "Zetta", 0x34: "Infineon (Semper)" };
  // memory-type byte -> voltage, per maker
  const JEDEC_TYPES = { 0xEF: { 0x40: "3.3", 0x70: "3.3", 0x30: "3.3", 0x60: "1.8", 0x80: "1.8" }, 0xC2: { 0x20: "3.3", 0x25: "1.8", 0x28: "1.65–3.6", 0x23: "3.3" }, 0xC8: { 0x40: "3.3", 0x60: "1.8", 0x65: "1.65–3.6", 0x50: "1.8", 0x43: "1.8" }, 0x1C: { 0x30: "3.3", 0x70: "3.3", 0x38: "1.8" }, 0x20: { 0xBA: "3.3", 0xBB: "1.8", 0x40: "3.3", 0x60: "3.3", 0x43: "1.8", 0x50: "1.8" }, 0x9D: { 0x60: "3.3", 0x70: "1.8" }, 0x68: { 0x40: "3.3", 0x60: "1.8" }, 0x5E: { 0x40: "3.3", 0x60: "1.8" }, 0x0B: { 0x40: "3.3", 0x60: "1.8" }, 0x85: { 0x60: "1.65–3.6", 0x40: "3.3" } };
  const SIZE_FROM_MBIT = { "05": 0.0625, "10": 0.125, "20": 0.25, "40": 0.5, "80": 1, "16": 2, "32": 4, "64": 8, "128": 16, "256": 32, "512": 64, "01G": 128, "1G": 128 };
  const PKG = [[/(SSIG|SSIQ|SSIM|SSJG|M2I|SIG|SIGR|SAG|2G|SFIG)$/, "SOIC-8 (wide 208 mil)"], [/(SNIG|SNIQ|MI|SNJG|SAIG|SNIM)$/, "SOIC-8 (narrow 150 mil)"], [/(ZPIG|ZPIQ|ZEIG|ZEIQ|ZEIM|Z2I|ZNI|WIG|WIGR|EIG|NIG|XIG|UXIG)$/, "WSON-8 / USON-8 (no legs: needs a probe or a hot-air lift)"], [/(BYIG|BYIQ|TBIG|TCIG|XEIG|BGA)$/, "BGA / WLCSP (must be removed, needs a socket)"], [/(DAIG|DAI|PI)$/, "DIP-8"]];

  const norm = (x) => String(x || "").toUpperCase().replace(/[\s_\-.]/g, "");
  function chipInfo(q) {
    q = String(q || "").toUpperCase().replace(/[\s_]/g, "");
    if (!q) return null;
    const r = { query: q, maker: "", volts: "", note: "", size: null, pkg: "", part: "" };
    const jm = q.match(/^(?:0X)?([0-9A-F]{2})[\s:-]?([0-9A-F]{2})[\s:-]?([0-9A-F]{2})$/);
    if (jm && !/^\d{6}$/.test(q) || /^(0X)?(EF|C2|C8|1C|20|01|9D|1F|85|68|5E|0B|BF)[0-9A-F]{4}$/.test(q)) {
      const m = jm || q.replace(/^0X/, "").match(/^(..)(..)(..)$/); const mf = parseInt(m[1], 16), ty = parseInt(m[2], 16); let cap = parseInt(m[3], 16);
      r.part = "JEDEC ID " + m[1] + " " + m[2] + " " + m[3]; r.maker = JEDEC_MAKERS[mf] || "Unknown maker (" + m[1] + ")";
      r.volts = (JEDEC_TYPES[mf] && JEDEC_TYPES[mf][ty]) || "?";
      if (cap >= 0x30 && cap <= 0x3C) cap -= 0x20; // Macronix U / some 1.8 V parts
      if (cap >= 0x10 && cap <= 0x1C) r.size = Math.pow(2, cap) / 1048576;
      const hex = (m[1] + m[2] + m[3]).toUpperCase();
      r.matches = (BP.CHIPS || []).filter((c) => c.id === hex);
      if (r.volts === "?" && r.matches.length && r.matches.every((c) => c.volts === r.matches[0].volts)) r.volts = r.matches[0].volts === "wide" ? "1.65–3.6" : r.matches[0].volts;
      if (r.volts === "?") r.note = "The voltage can't be read from this ID for sure. Read the marking on the chip, or look up the datasheet.";
      r.jedec = 1;
      return r;
    }
    r.part = q;
    // 1. the built-in chip list: longest part number the query starts with, or an exact marking
    const LIST = BP.CHIPS || [], nq = norm(q);
    let best = null;
    for (const c of LIST) { const p = norm(c.part), mk = norm(c.mark);
      if ((nq.startsWith(p) || (mk.length >= 6 && nq.startsWith(mk))) && (!best || p.length > norm(best.part).length)) best = c; }
    r.matches = nq.length >= 2 ? LIST.filter((c) => norm(c.part).startsWith(nq) || norm(c.mark).startsWith(nq) || (nq.length >= 4 && norm(c.part).includes(nq))) : [];
    if (!best && r.matches.length === 1) best = r.matches[0];
    // 2. naming rules
    for (const [re, maker, v, note] of CHIP_FAMILIES) if (re.test(q)) { r.maker = maker; r.volts = v; r.note = note; break; }
    for (const [re, maker, fams, en, ar] of MAKER_PREFIX) if (re.test(q)) {
      if (!r.maker) r.maker = maker; r.famHint = en; r.famHintAr = ar;
      if (!r.volts || r.volts === "?") { const f = fams.find(([fr]) => fr.test(q)); if (f) { r.volts = f[1]; r.family = f[2]; } else r.volts = "?"; }
      if (r.volts === "?") r.note = "";
      break;
    }
    const sm = q.match(/^[A-Z]+\d{2}[A-Z]{0,3}?(05|10|20|40|80|16|32|64|128|256|512|01G|1G)/);
    if (sm) r.size = SIZE_FROM_MBIT[sm[1]];
    if (best) { r.listed = best; r.maker = best.maker; r.volts = best.volts === "wide" ? "1.65–3.6" : best.volts; r.size = best.mbit / 8; r.id = best.id; r.nc = best.nc;
      if (best.note && !r.note) r.note = best.note; }
    for (const [re, name] of PKG) if (re.test(q)) { r.pkg = name; break; }
    if (!r.maker && !r.matches.length) r.note = "Not in the built-in list. The chip guide still applies: read the datasheet for the voltage before you connect a programmer.";
    return r;
  }

  function progSettings(r) {
    const s = []; const v18 = r.volts === "1.8";
    s.push(["CH341A (black or green board)", v18 ? "Use the 1.8 V adapter between the programmer and the clip. Without it the chip gets 3.3 V and can be damaged." : "Works directly at 3.3 V. Some black CH341A boards put 5 V on the data pins: check yours, or do the well-known 3.3 V fix before use."]);
    s.push(["NeoProgrammer / AsProgrammer", "Press Detect, check that the ID matches the chip marking, set the size to " + (r.size ? human(r.size * 1048576) : "the chip size") + ", then read twice and compare." + (r.size && r.size > 16 ? " This chip is over 16 MB: it needs 4-byte addressing. NeoProgrammer handles it; old AsProgrammer builds stop at 16 MB." : "")]);
    s.push(["flashrom", "flashrom -p ch341a_spi -r read1.bin   then   flashrom -p ch341a_spi -r read2.bin   and compare. Add -c \"<chip name>\" if several chips match."]);
    s.push(["RT809H / XGecu T48 / T56", "Choose the exact part. These programmers can set 1.8 V themselves" + (v18 ? " (select 1.8 V)." : ".") + " Use the in-circuit (ISP) mode for chips on the board."]);
    return s;
  }
  const BENCH_TIPS = [
    "Remove the battery and the charger, and wait a minute, before you clip on.",
    "If the read fails or changes on every try in-circuit, the board is drawing power through the clip. Lift the chip's VCC pin, or take the chip off the board.",
    "Read at least twice and compare before you erase or write (the BIOS-ME Toolkit compares reads on its first tab; the Dump Analyser takes a second read too).",
    "Keep the original read safe. Write the repaired file, then read the chip back and compare it with the file you wrote.",
    "Boards with two chips (for example 16 MB + 8 MB) need each chip read and written on its own. See the Two chips tab in the BIOS-ME Toolkit.",
  ];
  function chipFromDump(A) {
    if (!A) return "";
    const n = A.size, mbit = n * 8 / 1048576;
    if (!REAL_SIZES.includes(n)) return "";
    const eg = { 8: "W25Q80, MX25L8006", 16: "W25Q16, MX25L1606, GD25Q16", 32: "W25Q32, MX25L3206, GD25Q32", 64: "W25Q64, MX25L6406 / 6473, GD25B64, EN25QH64", 128: "W25Q128, MX25L12873, GD25B127 / Q128", 256: "W25Q256, MX25L25635, GD25B256", 512: "W25Q512, MX25L51245" }[mbit] || "";
    return "<div class='card'>This dump is <b>" + human(n) + " = " + mbit + " Mbit</b>." + (eg ? " It fits chips such as <span class=mono>" + eg + "</span>." : "") + " Choose a chip of exactly this size when you write it.</div>";
  }
  function chipTab(A) {
    let h = chipFromDump(A);
    h += "<div class='card'><b>" + TL("Look up a chip", "ابحث عن شريحة") + "</b> <span class=sub>Type the marking (W25Q128JVSIQ, MX25U6435F, GD25LQ64C…), just the start of it (MX25, W25Q64, GD25L…) or the JEDEC ID from Detect (EF4018, C22537…)</span><div style='margin-top:6px'><input class=inp id='bp-chipq' size='26' placeholder='W25Q64FVSSIG' onkeydown=\"if(event.key==='Enter')BP.chipLookup()\"> <button onclick='BP.chipLookup()'>Look up</button></div><div id='bp-chipout'></div></div>";
    h += "<div class='card'><b>" + TL("Bench tips", "نصائح القراءة") + "</b><ul>" + BENCH_TIPS.map((t) => "<li>" + E(t) + "</li>").join("") + "</ul></div>";
    return h;
  }
  const TL = (en, ar) => (BP.lang === "ar" ? "<span dir=rtl lang=ar>" + E(ar) + "</span>" : E(en));
  const VB = (v) => v === "1.8" ? BP.badge("FAIL", "1.8 V") : v === "3.3" ? BP.badge("PASS", "3.3 V") : v === "?" || !v ? BP.badge("WARN", BP.lang === "ar" ? "راجع ورقة البيانات" : "check the datasheet") : BP.badge("INFO", v + " V");
  const ncb = () => (BP.chipNcBadge ? BP.chipNcBadge() : "<span class='badge WARN'>Not confirmed</span>");
  BP.chipPick = function (p) { const el = document.getElementById("bp-chipq"); if (el) { el.value = p; BP.chipLookup(); el.scrollIntoView({ block: "center" }); } };
  BP.chipLookup = function () {
    const q = document.getElementById("bp-chipq").value; const r = chipInfo(q); const el = document.getElementById("bp-chipout");
    if (!r) { el.innerHTML = ""; return; }
    const one = r.listed || r.jedec || !r.matches || r.matches.length <= 1;
    let h = "<table>" + BP.row(["<span class=k>" + TL("Part", "القطعة") + "</span>", "<b class=mono>" + E(r.listed ? r.listed.part : r.part) + "</b>" + (r.listed ? (r.nc ? " " + ncb() : " " + BP.badge("PASS", BP.lang === "ar" ? "في القائمة" : "in the list")) : "")]) +
      BP.row(["<span class=k>" + TL("Maker", "الشركة") + "</span>", E(r.maker || (BP.lang === "ar" ? "غير معروفة" : "unknown"))]) +
      (r.family && !r.listed ? BP.row(["<span class=k>" + TL("Family", "العائلة") + "</span>", "<span class=mono>" + E(r.family) + "</span>"]) : "") +
      BP.row(["<span class=k>" + TL("Voltage", "الجهد") + "</span>", VB(r.volts) + (r.volts === "1.8" ? " " + TL("use a 1.8 V adapter or programmer setting", "استخدم محوّل 1.8 فولت أو اضبط المبرمجة على 1.8 فولت") : "")]) +
      BP.row(["<span class=k>" + TL("Size", "السعة") + "</span>", r.size ? human(r.size * 1048576) + " (" + (r.size * 8) + " Mbit)" + (CUR && CUR.size !== r.size * 1048576 ? " <span class=sub>· the loaded dump is " + human(CUR.size) + "</span>" : "") : (one ? "—" : TL("depends on the number after the prefix (see the list below)", "تعتمد على الرقم بعد البادئة (انظر القائمة أدناه)"))]) +
      (r.listed && r.id ? BP.row(["<span class=k>JEDEC ID</span>", "<span class=mono>" + E(r.id) + "</span>"]) : "") +
      (r.pkg ? BP.row(["<span class=k>" + TL("Package", "الغلاف") + "</span>", E(r.pkg) + " <span class=sub>(<a href='#packages'>" + TL("shape and pinout", "الشكل وتوزيع الأرجل") + "</a>)</span>"]) : r.size && BP.chipPkgs ? BP.row(["<span class=k>" + TL("Usual packages", "الأغلفة المعتادة") + "</span>", BP.chipPkgs(r.size * 8) + " <span class=sub>(<a href='#packages'>" + TL("shapes and pinouts", "الأشكال وتوزيع الأرجل") + "</a>)</span>"]) : "") + "</table>";
    if (r.famHint && (!r.listed || r.volts === "?")) h += "<div class=note>" + (BP.lang === "ar" ? "<span dir=rtl lang=ar>" + E(r.famHintAr) + "</span>" : E(r.famHint)) + "</div>";
    if (r.note) h += "<div class=note>" + E(r.note) + "</div>";
    if (r.nc) h += "<div class=note>" + ncb() + " " + TL("This row comes from the maker's naming rules or one source only. Check the datasheet before you trust the ID or voltage.", "هذا السطر مأخوذ من قواعد تسمية الشركة أو من مصدر واحد فقط. راجع ورقة البيانات قبل الاعتماد على المعرّف أو الجهد.") + "</div>";
    const M = (r.matches || []).filter((c) => !r.listed || c !== r.listed);
    if (M.length) {
      const N = 60;
      h += "<h3>" + (r.jedec ? TL(M.length + " chip" + (M.length > 1 ? "s" : "") + " in the list with this ID", M.length + " شريحة في القائمة بهذا المعرّف") : r.listed ? TL("Related chips", "شرائح مشابهة") : TL(M.length + " chip" + (M.length > 1 ? "s" : "") + " in the list match \"" + q.trim() + "\"", M.length + " شريحة في القائمة تطابق \"" + q.trim() + "\"")) + "</h3>" +
        "<p class=sub>" + TL("Click a part to look it up.", "اضغط على القطعة لعرض تفاصيلها.") + "</p><div style='overflow-x:auto'><table><tr><th>" + TL("Part number", "رقم القطعة") + "</th><th>" + TL("Maker", "الشركة") + "</th><th>" + TL("Size", "السعة") + "</th><th>" + TL("Voltage", "الجهد") + "</th><th>JEDEC ID</th></tr>" +
        M.slice(0, N).map((c) => BP.row(["<a href='javascript:void 0' class=mono onclick='BP.chipPick(" + JSON.stringify(c.part).replace(/'/g, "&#39;") + ")'><b>" + E(c.part) + "</b></a>" + (c.nc ? " " + ncb() : ""), E(c.maker), human(c.mbit * 131072), VB(c.volts === "wide" ? "1.65–3.6" : c.volts), "<span class=mono>" + E(c.id || "—") + "</span>"])).join("") + "</table></div>" +
        (M.length > N ? "<p class=sub>" + TL("+" + (M.length - N) + " more: type more of the part number.", "+" + (M.length - N) + " أخرى: اكتب جزءاً أطول من الرقم.") + "</p>" : "");
    }
    h += "<h3>" + TL("Programmer settings for this chip", "إعدادات المبرمجة لهذه الشريحة") + "</h3><table>" + progSettings(r).map(([a, b]) => BP.row(["<b>" + E(a) + "</b>", E(b)])).join("") + "</table>" +
      "<p class=sub><a href='./#progs'>" + TL("Which programmer reads which chips: Programmer matrix →", "أي مبرمجة تقرأ أي شريحة: جدول المبرمجات ←") + "</a></p>";
    el.innerHTML = h;
  };
  BP.chipInfo = chipInfo;
  // The same naming rules, exported for the desktop app (tools/export_chip_db.js writes desktop/biostool/chips_db.json).
  BP.CHIP_RULES = { CHIP_FAMILIES, MAKER_PREFIX, JEDEC_MAKERS, JEDEC_TYPES, SIZE_FROM_MBIT, PKG };

  // =====================================================================
  // 3. Two chips: split and join
  // =====================================================================
  const DENS = [0.5, 1, 2, 4, 8, 16, 32, 64].map((m) => m * 1048576);
  function chipLayout(A) {
    if (!A.ifd || !A.ifd.valid) return null; const d = A.data, s = A.ifd.sig;
    const flmap0 = u32(d, s + 4); const nc = ((flmap0 >>> 8) & 3) + 1; const flcomp = u32(d, A.ifd.fcba);
    let c1, c2;
    if (A.ifd.version === 2) { c1 = flcomp & 0xF; c2 = (flcomp >>> 4) & 0xF; } else { c1 = flcomp & 7; c2 = (flcomp >>> 3) & 7; }
    const s1 = DENS[c1] || null, s2 = nc > 1 ? DENS[c2] || null : 0;
    return { nc, s1, s2, total: (s1 || 0) + (s2 || 0) };
  }
  function twoChipTab(A) {
    const L = chipLayout(A); let h = "";
    if (!L) h += "<div class='card'>This file has no Intel flash descriptor, so the chip layout can't be read from it. Most AMD boards and BIOS-only files use one chip.</div>";
    else if (L.nc === 1) h += "<div class='card'>" + BP.badge("INFO", "ONE CHIP") + " The descriptor says this board uses one flash chip" + (L.s1 ? " of " + human(L.s1) : "") + "." + (L.s1 && L.s1 >= 1048576 && L.s1 !== A.size ? " <span class='warnbox'>The file is " + human(A.size) + ", not " + human(L.s1) + ".</span>" : "") + "</div>";
    else {
      h += "<div class='card'>" + BP.badge("WARN", "TWO CHIPS") + " The descriptor says this board uses <b>two flash chips</b>: chip 1 = <b>" + (L.s1 ? human(L.s1) : "?") + "</b>, chip 2 = <b>" + (L.s2 ? human(L.s2) : "?") + "</b> (total " + human(L.total) + "). Chip 1 is the one that holds the descriptor (it starts with the 5AA5F00F signature at 0x10). Each chip is read and written on its own.</div>";
      if (A.size === L.total && L.s1) h += "<div class='card'><b>Split for writing</b><div class=sub>Makes two files: one for chip 1 (first " + human(L.s1) + ") and one for chip 2 (the rest).</div><button onclick='BP.splitChips()'>Split into chip 1 + chip 2 files</button></div>";
      else if (A.size === L.s1) h += "<div class='card'><b>Join chip 2</b><div class=sub>This file is chip 1 only. Pick the chip 2 read to make one full image for analysis and repair.</div><button onclick='BP.joinChips()'>Pick the chip 2 read…</button></div>";
      else h += "<div class='card warnbox'>The file is " + human(A.size) + ", which matches neither chip 1 (" + human(L.s1 || 0) + ") nor the total (" + human(L.total) + ").</div>";
    }
    h += "<div class='card'><b>Join any two reads</b> <span class=sub>Pick chip 1 then chip 2; the tool checks which one holds the descriptor and puts it first.</span><div><button onclick='BP.joinAny()'>Pick two files…</button></div><div id='bp-joinout'></div></div>";
    return h;
  }
  BP.splitChips = async function () { const A = CUR, L = chipLayout(A); const b = BP.base(A);
    const m1 = await BP.save(A.data.slice(0, L.s1), b + ".chip1_" + (L.s1 / 1048576) + "MB.bin"); const m2 = await BP.save(A.data.slice(L.s1), b + ".chip2_" + ((A.size - L.s1) / 1048576) + "MB.bin"); alert(m1 + "\n" + m2); };
  function hasIfd(d) { return d.length > 0x20 && (u32(d, 0x10) === 0x0FF0A55A || u32(d, 0) === 0x0FF0A55A); }
  // Declared chip sizes from a descriptor chip (IFD v1: 3-bit densities, v2: 4-bit), same rules as chipLayout().
  function declaredSizes(d) {
    const s = u32(d, 0x10) === 0x0FF0A55A ? 0x10 : 0; const flmap0 = u32(d, s + 4);
    const fcba = (flmap0 & 0xFF) << 4, nc = ((flmap0 >>> 8) & 3) + 1; if (!fcba || fcba + 4 > d.length) return null;
    const flcomp = u32(d, fcba), v2 = ((flcomp >>> 17) & 7) !== 0;
    const c = v2 ? [flcomp & 0xF, (flcomp >>> 4) & 0xF] : [flcomp & 7, (flcomp >>> 3) & 7];
    return c.slice(0, nc).map((x) => DENS[x] || null);
  }
  // Check two reads against the descriptor before joining: a chip with extra or missing bytes shifts every
  // region after the joint. Only trailing bytes past the declared size that are all 0xFF may be removed, and
  // only when the user agrees. Nothing is trimmed silently.
  function joinCheck(first, second) {
    const r = { ok: false, problems: [], pad: null };
    if (!hasIfd(first.d)) { r.problems.push("Neither file starts with a flash descriptor, so sizes and order can't be checked."); return r; }
    const dec = declaredSizes(first.d);
    if (!dec || dec.length !== 2 || !dec[0] || !dec[1]) { r.problems.push("The descriptor does not declare two chips" + (dec ? " (it declares " + dec.length + ")" : "") + "."); return r; }
    [first, second].forEach((c, i) => {
      const want = dec[i];
      if (c.d.length > want) {
        let ff = true; for (let k = want; k < c.d.length; k++) if (c.d[k] !== 0xFF) { ff = false; break; }
        r.problems.push("Chip " + (i + 1) + " (" + c.name + ") is " + c.d.length.toLocaleString() + " bytes, " + (c.d.length - want).toLocaleString() + " more than the " + human(want) + " the descriptor declares" + (ff ? " (the extra bytes are all 0xFF)" : "") + ".");
        if (ff && !r.pad) r.pad = { chip: i, keep: want, extra: c.d.length - want }; else if (!ff) r.pad = false;
      } else if (c.d.length < want) { r.problems.push("Chip " + (i + 1) + " (" + c.name + ") is " + c.d.length.toLocaleString() + " bytes, smaller than the " + human(want) + " declared — incomplete read."); r.pad = false; }
    });
    r.ok = !r.problems.length; return r;
  }
  async function joinTwo(a, b, allowStrip) {
    let first = a, second = b; if (!hasIfd(a.d) && hasIfd(b.d)) { first = b; second = a; }
    let chk = joinCheck(first, second), stripped = null;
    if (!chk.ok && chk.pad && allowStrip && allowStrip(chk)) {
      const c = [first, second][chk.pad.chip]; const cut = { name: c.name, d: c.d.subarray(0, chk.pad.keep) };
      if (chk.pad.chip === 0) first = cut; else second = cut; stripped = chk.pad; chk = joinCheck(first, second);
    }
    const out = new Uint8Array(first.d.length + second.d.length); out.set(first.d, 0); out.set(second.d, first.d.length);
    return { out, order: [first.name, second.name], ok: hasIfd(first.d), check: chk, stripped };
  }
  BP.joinCheck = joinCheck; BP.declaredSizes = declaredSizes;
  function askStrip(chk) { return confirm(chk.problems.join("\n") + "\n\nRemove the " + chk.pad.extra + " trailing 0xFF byte(s) past the declared chip size and join? Your original files are not changed."); }
  function refuseJoin(j) { alert("Not joined — the chips don't match the flash descriptor:\n\n" + j.check.problems.join("\n") + "\n\nChips joined with the wrong size or order shift every region after the joint."); }
  BP.joinChips = async function () { const A = CUR; const f = await BP.pick(false); if (!f.length) return; const j = await joinTwo({ name: A.name, d: A.data }, { name: f[0].name, d: new Uint8Array(f[0].buf) }, askStrip); if (!j.check.ok) { refuseJoin(j); return; } await BP.loadBytes(j.out, BP.base(A) + ".joined.bin"); };
  // One-click combine of the current chip with the file opened just before it (1.6.9 auto-combine offer on the Analyze tab).
  BP.combinePrev = async function () { const A = CUR, P = window.PREV_DUMP; if (!A || !P || !P.data) { alert("The previous file is no longer available — use the Two chips tab to pick it."); return; }
    const j = await joinTwo({ name: A.name, d: A.data }, { name: P.name, d: P.data }, askStrip);
    if (!j.check.ok) { refuseJoin(j); return; }
    await BP.loadBytes(j.out, BP.base(A) + ".joined.bin"); };
  BP._joinPending = null;
  BP.joinAnyGo = async function () { const j = BP._joinPending; if (!j) return; await BP.loadBytes(j.out, j.order[0].replace(/\.[^.]+$/, "") + ".joined.bin"); };
  BP.joinAny = async function () { const f = await BP.pick(true); if (f.length !== 2) { document.getElementById("bp-joinout").textContent = "Pick exactly two files."; return; }
    const d0 = new Uint8Array(f[0].buf), d1 = new Uint8Array(f[1].buf);
    // Guard: if the two files are the same size and nearly identical, they're almost certainly two READS of
    // the same chip, not two different chips. Show the advanced diff instead of silently concatenating them.
    if (d0.length === d1.length && window.renderAdvancedDiff && window.analyze) {
      let diff = 0; const n = d0.length; for (let i = 0; i < n; i++) if (d0[i] !== d1[i]) diff++;
      if (diff / n < 0.02) {
        const j = await joinTwo({ name: f[0].name, d: d0 }, { name: f[1].name, d: d1 }); BP._joinPending = j;
        let h = "<div class='warnbox'>These two files are the <b>same size</b> and almost identical (" + diff.toLocaleString() + " bytes differ). That usually means they are <b>two reads of the same chip</b>, not two different chips. Compare them below. If they really are two different chips, press Join anyway.</div>" +
          "<div><button onclick='BP.joinAnyGo()'>Join anyway (concatenate)</button></div><div id='bp-joinadv'></div>";
        document.getElementById("bp-joinout").innerHTML = h;
        try { const AA = await window.analyze(f[0].name, d0.buffer.slice(d0.byteOffset, d0.byteOffset + d0.length));
              const BB = await window.analyze(f[1].name, d1.buffer.slice(d1.byteOffset, d1.byteOffset + d1.length));
              window.renderAdvancedDiff(AA, BB, "bp-joinadv", { ctx: "reads" }); } catch (e) { console.error(e); }
        return;
      }
    }
    const j = await joinTwo({ name: f[0].name, d: d0 }, { name: f[1].name, d: d1 }, askStrip);
    if (!j.ok) { document.getElementById("bp-joinout").innerHTML = "<div class=warnbox>Neither file starts with a flash descriptor, so the order can't be checked. Joined in the order picked.</div>"; }
    else if (!j.check.ok) { document.getElementById("bp-joinout").innerHTML = "<div class=warnbox><b>Not joined.</b> " + j.check.problems.map(esc).join(" ") + " Chips joined with the wrong size shift every region after the joint.</div>"; return; }
    await BP.loadBytes(j.out, j.order[0].replace(/\.[^.]+$/, "") + ".joined.bin"); };

  // =====================================================================
  // 4. Board ID and BIOS version, linked to the KB
  // =====================================================================
  const BOARD_RULES = [
    [/(?:^|[^A-Z0-9])LA[- ]?([A-Z]?\d{3,4}|[A-Z]\d{3})P(?![A-Z0-9])/, (m) => "LA-" + m[1] + "P"],
    [/(?:^|[^A-Z0-9])NM[- ]?([A-E]\d{3})(?![0-9])/, (m) => "NM-" + m[1]],
    [/(?:^|[^A-Z0-9])DA0?([A-Z0-9]{3})MB[A-Z0-9]{0,4}(?![A-Z0-9])/, (m) => "Q:" + m[1]],
    [/(?:^|[^A-Z0-9])6050A(\d{7})(?![0-9])/, (m) => "6050A" + m[1]],
    [/(?:^|[^A-Z0-9.])48\.([0-9A-Z]{3})(\d{2})/, (m) => "48." + m[1] + m[2]],
    [/(?:^|[^A-Z0-9.])448\.([0-9A-Z]{5})/, (m) => "448." + m[1]],
    [/(?:^|[^A-Z0-9])MBX-?(\d{3})(?![0-9])/, (m) => "MBX-" + m[1]],
    [/(?:^|[^A-Z0-9])MS-?(1\d[0-9A-Z]{2,3})(?![A-Z0-9])/, (m) => "MS-" + m[1]],
    [/(?:^|[^A-Z0-9])820-(\d{4,5})(?![0-9])/, (m) => "820-" + m[1]],
  ];
  const VERSION_PATTERNS = [
    ["AMI version table ($BVDT$)", /\$BVDT\$/],
    ["Insyde version ($IBIOSI$)", /\$IBIOSI\$/],
  ];
  function boardInfo(A) {
    const d = A.data; const [s, e] = BP.biosRange(A); const res = { boards: new Map(), versions: [], models: [], vendor: A.bios ? A.bios.vendor : detectVendor(d).vendor, dates: [] };
    const strs = BP.strings(d, s, e, 5, 120000).concat(BP.wstrings(d, s, e, 5, 30000));
    for (const st of strs) {
      const u = " " + st.text.toUpperCase();
      for (const [re, fn] of BOARD_RULES) { const m = u.match(re); if (m) { const k = fn(m); if (!res.boards.has(k)) res.boards.set(k, { key: k, raw: st.text.trim().slice(0, 60), off: st.off }); } }
      // Lenovo BIOS IDs (J9CN38WW), HP (F.45 / 01.12.00), Dell (A23 / 1.18.0), dates
      const lv = st.text.match(/\b([0-9A-Z]{4}\d{2}WW)\b/); if (lv && res.versions.length < 12 && !res.versions.some((v) => v.text === lv[1])) res.versions.push({ src: "Lenovo-style BIOS ID", text: lv[1], off: st.off });
      const dt = st.text.match(/\b(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])\/(19|20)\d\d\b/); if (dt && res.dates.length < 6 && !res.dates.includes(dt[0])) res.dates.push(dt[0]);
    }
    // version tables
    for (const sig of ["$BVDT$", "$IBIOSI$"]) {
      for (const i of findAll(d, strPat(sig), 4)) {
        let o = i + sig.length; while (o < i + 0x30 && (d[o] < 0x20 || d[o] >= 0x7F)) o++;
        const t = BP.strings(d, o, Math.min(o + 0x40, d.length), 3, 1)[0]; if (t && !res.versions.some((v) => v.text === t.text.trim())) res.versions.unshift({ src: sig === "$BVDT$" ? "AMI BIOS version table" : "Insyde BIOS version", text: t.text.trim(), off: i });
      }
    }
    // model names from the SMBIOS decoder of the main page
    try { for (const f of identityFields(A, d)) if (/Manufacturer|Product|Version|Family|SKU/i.test(f.name) && f.text && !f.ph && f.text.length > 2 && res.models.length < 8 && !res.models.some((m) => m.text === f.text)) res.models.push({ name: f.name, text: f.text }); } catch (e) { }
    res.boards = [...res.boards.values()].slice(0, 8);
    return res;
  }
  const SUPPORT = { Dell: "https://www.dell.com/support/home/en-us?app=drivers", HP: "https://support.hp.com/us-en/drivers", Lenovo: "https://pcsupport.lenovo.com/", Acer: "https://www.acer.com/us-en/support/drivers-and-manuals", Asus: "https://www.asus.com/support/download-center/", MSI: "https://www.msi.com/support/download", Toshiba: "https://support.dynabook.com/drivers", Apple: "https://support.apple.com/en-us/102662", Samsung: "https://www.samsung.com/us/support/downloads/", Fujitsu: "https://support.ts.fujitsu.com/" };
  function brandOf(A, info) {
    const hit = (txt) => { txt = txt.toUpperCase(); for (const b of Object.keys(SUPPORT)) if (txt.includes(b.toUpperCase()) || (b === "HP" && /HEWLETT/.test(txt)) || (b === "Toshiba" && /DYNABOOK/.test(txt))) return b; return null; };
    return hit(info.models.map((m) => m.text).join(" ")) || hit(info.vendor || "");
  }
  let boardMapLoading = null;
  function loadBoardMap() {
    if (window.BOARDMAP) return Promise.resolve(window.BOARDMAP);
    if (!boardMapLoading) boardMapLoading = new Promise((res) => { const s = document.createElement("script"); s.src = "board_models.js"; s.onload = () => res(window.BOARDMAP || null); s.onerror = () => res(null); document.head.appendChild(s); });
    return boardMapLoading;
  }
  function boardCard(A) {
    const info = BP.get(A, "board", boardInfo); if (!info) return "";
    if (!info.boards.length && !info.versions.length && !info.models.length) return "";
    let h = "<div class='card' id='bp-board'><b>Board and BIOS</b>";
    const rows = [];
    for (const m of info.models.slice(0, 4)) rows.push(BP.row(["<span class=k>" + E(m.name) + "</span>", E(m.text)]));
    for (const v of info.versions.slice(0, 3)) rows.push(BP.row(["<span class=k>BIOS version</span>", "<span class=mono>" + E(v.text) + "</span> <span class=sub>" + E(v.src) + "</span>"]));
    if (info.dates.length) rows.push(BP.row(["<span class=k>Dates seen</span>", E(info.dates.join(", "))]));
    for (const b of info.boards) rows.push(BP.row(["<span class=k>Board number</span>", "<b class=mono>" + E(b.key.startsWith("Q:") ? "Quanta " + b.key.slice(2) + " (DA0" + b.key.slice(2) + "MB…)" : b.key) + "</b> <span class=sub>from \"" + E(b.raw) + "\" @" + hx(b.off, 8) + "</span> <span id='bp-bm-" + E(b.key.replace(/[^A-Z0-9]/gi, "")) + "'></span> · <a href='index.html#search/" + encodeURIComponent(b.key.replace(/^Q:/, "")) + "' target='_blank' rel='noopener'>repair cases in the KB</a>"]));
    h += "<table>" + rows.join("") + "</table>";
    const br = brandOf(A, info); if (br) h += "<div class=note>Official BIOS downloads for this brand: <a href='" + SUPPORT[br] + "' target='_blank' rel='noopener'>" + E(br) + " support</a>. Use the update file to build a clean BIOS (tab \"Build BIOS bin from BIOS update\").</div>";
    h += "</div>";
    if (info.boards.length) loadBoardMap().then((M) => { if (!M) return; for (const b of info.boards) { const el = document.getElementById("bp-bm-" + b.key.replace(/[^A-Z0-9]/gi, "")); const e = M[b.key]; if (el && e && e.mod) el.innerHTML = "· used in <b>" + e.mod.slice(0, 4).map((x) => E(x[0])).join(", ") + "</b>" + (e.m ? " <span class=sub>(" + E(e.m) + ")</span>" : ""); } });
    return h;
  }
  BP.boardInfo = (A) => BP.get(A, "board", boardInfo);

  // =====================================================================
  // 5. Windows OEM key (ACPI MSDM table)
  // =====================================================================
  function findMSDM(d) {
    const out = [];
    for (const i of findAll(d, strPat("MSDM"), 40)) {
      if (i + 0x55 > d.length) continue; const len = u32(d, i + 4); if (len !== 0x55) continue;
      let sum = 0; for (let k = 0; k < 0x55; k++) sum = (sum + d[i + k]) & 0xFF;
      const key = ascii(d, i + 0x38, 29); const valid = /^[0-9A-Z]{5}(-[0-9A-Z]{5}){4}$/.test(key);
      out.push({ off: i, checksumOk: sum === 0, key: valid ? key : "", blank: !valid });
    }
    return out;
  }
  // Fully masked by default — the OEM key is revealed only when the user clicks Show (BP.showMsdmKey).
  const mask = (k) => "•••••-•••••-•••••-•••••-•••••";
  function msdmCard(A) {
    const M = BP.get(A, "msdm", (A) => findMSDM(A.data));
    if (!M || !M.length) return "";
    const good = M.filter((m) => m.key);
    let h = "<div class='card'><b>Windows key (MSDM)</b> ";
    if (good.length) { BP._msdmKey = good[0].key; h += BP.badge("PASS", "KEY PRESENT") + " This dump holds the machine's embedded Windows key: <span class=mono id='bp-key'>" + E(mask(good[0].key)) + "</span> <button onclick=\"BP.showMsdmKey()\">Show</button>" + (good[0].checksumOk ? "" : " " + BP.badge("WARN", "table checksum wrong")); }
    else h += BP.badge("WARN", "EMPTY") + " The MSDM table is here but has no key. If this machine came with Windows, the key was lost (often after flashing a donor or a clean BIOS). Put it back from the machine's original dump.";
    h += "<div style='margin-top:6px'><button onclick='BP.carryKey()'" + (good.length ? "" : " disabled") + ">Copy this key into a new image of the same machine…</button></div><div class=note>For the same machine only: an OEM key belongs to the PC it shipped with and does not activate other PCs.</div><pre id='bp-keylog' hidden></pre></div>";
    return h;
  }
  BP.showMsdmKey = function () { const el = document.getElementById("bp-key"); if (el && BP._msdmKey) el.textContent = BP._msdmKey; };
  function putMSDM(dst, at, src, srcOff) { for (let k = 0; k < 0x55; k++) dst[at + k] = src[srcOff + k]; }
  BP.carryKey = async function () {
    const A = CUR; const src = findMSDM(A.data).find((m) => m.key); if (!src) return; const f = await BP.pick(false); if (!f.length) return;
    const dst = new Uint8Array(f[0].buf).slice(); const log = []; const D = findMSDM(dst);
    const lg = document.getElementById("bp-keylog"); lg.hidden = false;
    let at = -1;
    if (D.length) { at = D[0].off; log.push((D[0].key ? "The new image already has a key (" + mask(D[0].key) + "); it will be replaced by this machine's key." : "Found an empty MSDM table in the new image at " + hx(at, 8) + ".")); }
    else if (src.off + 0x55 <= dst.length && dst.subarray(src.off, src.off + 0x55).every((x) => x === 0xFF || x === 0)) { at = src.off; log.push("The new image has no MSDM table; the same place (" + hx(at, 8) + ") is empty, so the table is written there, as in the original."); }
    if (at < 0) { log.push("The new image has no MSDM table and the original's place is in use. The key can't be placed safely; it lives in a vendor-specific area on this model. Keep the original dump's region instead."); lg.textContent = log.join("\n"); return; }
    putMSDM(dst, at, A.data, src.off); const chk = findMSDM(dst).find((m) => m.off === at);
    log.push(chk && chk.key && chk.checksumOk ? "Key written and checked." : "Written, but the check failed: don't flash this file.");
    log.push(await BP.save(dst, f[0].name.replace(/\.[^.]+$/, "") + ".with-key.bin")); lg.textContent = log.join("\n");
  };
  BP.findMSDM = findMSDM;

  // =====================================================================
  // 6. Flash map bar + GbE checksum
  // =====================================================================
  const RCOL = { Descriptor: "#8b93a1", BIOS: "#4c8fd6", ME: "#d6a64c", GbE: "#6fe39b", PDR: "#b08be0", EC: "#e0708b", DevExp1: "#7cc", BIOS2: "#4c8fd6", Microcode: "#c9a", IE: "#cc7", "10GbE_A": "#6c9", "10GbE_B": "#6c9" };
  function mapSegments(A) {
    const segs = [];
    if (A.ifd && A.ifd.valid) { for (const r of A.ifd.regions.filter((x) => x.used)) segs.push({ name: r.name, s: r.base, e: Math.min(r.end, A.size), c: RCOL[r.name] || "#999" }); }
    else if (typeof fvList === "function") { for (const fv of fvList(A.data, 0, A.size)) segs.push({ name: "UEFI volume", s: fv.start, e: fv.end, c: "#4c8fd6" }); }
    segs.sort((a, b) => a.s - b.s); return segs;
  }
  function blankBlocks(d, s, e, bs) { const out = []; for (let o = s; o < e; o += bs) { let blank = true; const end = Math.min(o + bs, e); for (let i = o; i < end; i += 29) if (d[i] !== 0xFF) { blank = false; break; } out.push(blank); } return out; }
  function mapCard(A) {
    const n = A.size; if (!n) return ""; const segs = mapSegments(A); const bs = Math.max(0x1000, Math.ceil(n / 256 / 0x1000) * 0x1000);
    const blanks = blankBlocks(A.data, 0, n, bs);
    const pct = (x) => (100 * x / n).toFixed(3) + "%";
    let bar = "<div style='position:relative;height:30px;border-radius:6px;overflow:hidden;background:var(--panel2);border:1px solid var(--line)'>";
    for (const sg of segs) bar += "<div title='" + E(sg.name + " " + hx(sg.s, 8) + "–" + hx(sg.e - 1, 8) + " (" + human(sg.e - sg.s) + ")") + "' style='position:absolute;top:0;bottom:0;left:" + pct(sg.s) + ";width:" + pct(sg.e - sg.s) + ";background:" + sg.c + ";opacity:.85;border-right:1px solid var(--bg)'></div>";
    blanks.forEach((b, i) => { if (b) bar += "<div style='position:absolute;bottom:0;height:9px;left:" + pct(i * bs) + ";width:" + pct(bs) + ";background:var(--bg);opacity:.65'></div>"; });
    bar += "</div>";
    const legend = segs.map((sg) => "<span style='display:inline-flex;gap:5px;align-items:center;margin-right:12px'><i style='display:inline-block;width:10px;height:10px;border-radius:2px;background:" + sg.c + "'></i>" + E(sg.name) + " <span class=sub>" + human(sg.e - sg.s) + "</span></span>").join("");
    const usedPct = 100 * (1 - blanks.filter(Boolean).length / blanks.length);
    return "<div class='card'><div class=flex><b>Flash map</b><span class=sub>" + human(n) + " · " + usedPct.toFixed(0) + "% holds data · dark strips at the bottom = empty (FF)</span></div><div style='margin-top:8px'>" + bar + "</div><div class=note>" + legend + "</div></div>";
  }
  function gbeCard(A) {
    if (typeof gbeBanks !== "function") return ""; const banks = gbeBanks(A.data, A); if (!banks.length) return "";
    const bad = banks.filter((b) => b.valid && !b.ckOk); const valid = banks.filter((b) => b.valid);
    if (!valid.length) return "<div class='card'><b>LAN (GbE) region</b> " + BP.badge("WARN", "NO VALID BANK") + " Neither GbE bank is marked valid, so the onboard LAN may not work. Copy the GbE region from this board's original dump, or from a same-model donor and then set this machine's MAC.</div>";
    if (!bad.length) return "";
    return "<div class='card'><b>LAN (GbE) region</b> " + BP.badge("FAIL", "CHECKSUM WRONG") + " The active GbE bank's checksum is wrong (common after a MAC edit in a hex editor). The LAN port will not work until it is fixed.<div><button onclick='BP.fixGbe()'>Fix the GbE checksum</button></div></div>";
  }
  BP.fixGbe = async function () { const A = CUR; const d = A.data.slice(); let n = 0; for (const b of gbeBanks(d, A)) if (b.valid && !b.ckOk) { gbeFixCk(d, b.base); n++; } alert(await BP.save(d, BP.base(A) + ".gbe-fixed.bin") + "\n(" + n + " bank(s) fixed)"); };

  // ---------- register ----------
  // the chip-size hint for a loaded dump stays in BIOS-ME (the lookup tab moved to the KB)
  BP.card(12, (A) => { const c = chipFromDump(A); return c ? c.replace("</div>", " <a href='./#bioschips' target='_blank' rel='noopener'>Chip &amp; programmer lookup ↗</a></div>") : ""; });
  BP.card(10, readCheckHtml);
  BP.card(20, mapCard);
  BP.card(30, gbeCard);
  BP.card(40, boardCard);
  BP.card(50, msdmCard);
  BP.tab("Chip & Programmer", "Which chip, which voltage, which programmer settings. Type the chip marking or the JEDEC ID from your programmer's Detect button. Works without a dump.", chipTab, { needsDump: false, moved: "./#bioschips", after: () => { const el = document.getElementById("bp-chipq"); if (el && BP._pend) { el.value = BP._pend; BP._pend = ""; BP.chipLookup(); } } });
  BP.tab("Two chips", "Boards with two SPI chips: see the layout from the descriptor, split a full image into one file per chip, or join two reads into one image.", twoChipTab);
  BP.readCheck = readCheck; BP.compareReads = compareReads; BP.chipLayout = chipLayout;
})();
