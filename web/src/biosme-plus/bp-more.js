/* BIOS-ME add-on, part 3: AMD PSP and AGESA, Secure Boot keys, Apple Fsys identity,
 * ME update path (version and security version), guided repair flows, job report. */
"use strict";
(function () {
  const BP = window.BP, E = BP.esc;

  // =====================================================================
  // AMD PSP / AGESA
  // =====================================================================
  const PSP_TYPES = { 0x00: "AMD public key", 0x01: "PSP boot loader", 0x02: "PSP secure OS", 0x03: "PSP recovery boot loader", 0x04: "PSP NV data", 0x08: "SMU firmware", 0x09: "AMD debug key", 0x0A: "OEM signing key", 0x0B: "Soft fuse chain", 0x0C: "PSP trustlets", 0x12: "SMU firmware 2", 0x13: "PSP early unlock", 0x1D: "DXIO firmware", 0x20: "IP discovery", 0x21: "Wrapped iKEK", 0x22: "Token unlock", 0x24: "Security policy", 0x25: "MP2 firmware", 0x28: "System driver", 0x2A: "MP5 firmware", 0x30: "AGESA boot loader 0", 0x31: "AGESA boot loader 1", 0x32: "AGESA boot loader 2", 0x33: "AGESA boot loader 3", 0x34: "AGESA boot loader 4", 0x35: "AGESA boot loader 5", 0x36: "AGESA boot loader 6", 0x37: "AGESA boot loader 7", 0x3A: "Firmware NV data", 0x40: "Level 2 PSP directory", 0x47: "DRTM TA", 0x48: "Level 2A directory", 0x49: "BIOS level 2 directory", 0x4A: "Level 2B directory", 0x5D: "MPIO firmware", 0x62: "fTPM data", 0x64: "RAS driver", 0x73: "PSP boot loader AB" };
  // AMD BIOS directory ($BHD / $BL2) entry types
  const BIOS_TYPES = { 0x05: "BIOS RTM public key", 0x07: "BIOS signature", 0x60: "APCB (AGESA config block)", 0x61: "APOB (AGESA output — built at boot)", 0x62: "BIOS image (UEFI)", 0x63: "APOB NV copy", 0x64: "PMU firmware (instructions)", 0x65: "PMU firmware (data)", 0x66: "CPU microcode", 0x67: "Core MCE data", 0x68: "APCB backup", 0x6A: "MP2 firmware config", 0x70: "BIOS level 2 directory" };
  const AGESA_GEN = [[/Picasso/i, "Ryzen 3000 mobile (Zen+)"], [/Raven/i, "Ryzen 2000 mobile (Zen)"], [/Renoir/i, "Ryzen 4000 mobile (Zen 2)"], [/Lucienne/i, "Ryzen 5000U (Zen 2)"], [/Cezanne/i, "Ryzen 5000 mobile (Zen 3)"], [/Barcelo/i, "Ryzen 5000/7030 mobile (Zen 3)"], [/Rembrandt/i, "Ryzen 6000 / 7035 mobile (Zen 3+)"], [/Mendocino/i, "Ryzen 7020 mobile (Zen 2)"], [/Phoenix/i, "Ryzen 7040 / 8040 mobile (Zen 4)"], [/Hawk/i, "Ryzen 8040 mobile (Zen 4)"], [/Strix/i, "Ryzen AI 300 (Zen 5)"], [/Krackan/i, "Ryzen AI 300 (Zen 5)"], [/ComboAM5/i, "Ryzen 7000/9000 desktop (AM5)"], [/ComboAM4v2/i, "Ryzen desktop AM4 (Zen 2/3)"], [/ComboAM4/i, "Ryzen desktop AM4"], [/Matisse/i, "Ryzen 3000 desktop"], [/Vermeer/i, "Ryzen 5000 desktop"], [/Stoney/i, "A-series / Stoney Ridge"], [/Carrizo|Bristol/i, "A-series (Carrizo / Bristol Ridge)"], [/Pollock|Dali/i, "Athlon / Ryzen 3 3200U (Dali)"]];
  // AMD PSP/BIOS directory checksum = FLETCHER-32 (NOT a CRC-32, despite looser wording in some docs).
  // Verified against coreboot util/amdfwtool/amdfwtool.c fletcher32() and fill_dir_header(): the comment there
  // is "checksum everything that comes after the Checksum field", and the call is
  //   fletcher32(&header.num_entries, count*sizeof(entry) + sizeof(num_entries) + sizeof(additional_info))
  // i.e. it covers the bytes from num_entries (header offset 0x08) through the end of the COUNTED entries,
  // excluding cookie (0x00) and checksum (0x04). Header struct (psp_directory.h / combo_directory.h):
  //   cookie@0, checksum@4, num_entries@8, additional_info@0xC (regular, 16-byte header);
  //   combo (PSP2/BHD2): cookie@0, checksum@4, num_entries@8, lookup@0xC, reserved[2]@0x10 (32-byte header).
  // So below: len = hdr + n*esz (n = num_entries), and fletcher32 runs over [off+8, off+len) = len-8 bytes.
  function fletcher32(d, o, len) { let c0 = 0xFFFF, c1 = 0xFFFF; let n = len >> 1, p = o; while (n) { let b = n > 359 ? 359 : n; n -= b; do { c0 += u16(d, p); p += 2; c1 += c0; } while (--b); c0 = (c0 & 0xFFFF) + (c0 >>> 16); c1 = (c1 & 0xFFFF) + (c1 >>> 16); } c0 = (c0 & 0xFFFF) + (c0 >>> 16); c1 = (c1 & 0xFFFF) + (c1 >>> 16); return ((c1 << 16) | c0) >>> 0; }
  function pspAddr(d, v, top) { // address forms: physical 0xFFxxxxxx, flash offset, or offset in the 16 MB window
    const cands = [(v & 0x00FFFFFF) + top, v - 0xFF000000 + top, v]; for (const c of cands) if (c >= 0 && c + 4 <= d.length) { const s = ascii(d, c, 4); if (/^(\$PSP|\$PL2|\$BHD|\$BL2|2PSP|2BHD)$/.test(s)) return c; }
    return -1;
  }
  function amdInfo(A) {
    const d = A.data; const efs = typeof amdEFS === "function" ? amdEFS(d) : -1; if (efs < 0) return null;
    const top = d.length > 0x1000000 ? d.length - 0x1000000 : 0; const dirs = []; const seen = new Set();
    const walk = (off, label) => {
      if (off < 0 || seen.has(off)) return; seen.add(off); const sig = ascii(d, off, 4); const n = u32(d, off + 8); if (n > 256) return;
      const isCombo = sig === "2PSP" || sig === "2BHD"; const isPsp = sig.includes("PSP") || sig === "$PL2";
      // Combo directory: 32-byte header, 16-byte pointer entries {id_select, id, lvl2 address (64-bit)}.
      // Regular PSP dir: 16-byte header, 16-byte entries. BIOS dir: 16-byte header, 24-byte entries.
      const hdr = isCombo ? 0x20 : 0x10; const esz = isCombo ? 16 : (isPsp ? 16 : 24); const len = hdr + n * esz;
      const ck = u32(d, off + 4); const calc = off + len <= d.length ? fletcher32(d, off + 8, len - 8) : null;
      const entries = [];
      if (isCombo) {
        for (let k = 0; k < n; k++) { const e = off + hdr + k * esz; if (e + esz > d.length) break;
          const cid = u32(d, e + 4); const addr = u32(d, e + 8);
          entries.push({ combo: true, cid, loc: addr });
          walk(pspAddr(d, addr, top), (sig === "2PSP" ? "PSP directory" : "BIOS directory") + " (CPU " + hx(cid, 8) + ")"); }
        dirs.push({ off, sig, label, n, ok: calc === null ? null : calc === ck, entries, combo: true });
        return;
      }
      for (let k = 0; k < n; k++) { const e = off + hdr + k * esz; if (e + esz > d.length) break; const t = d[e]; const size = u32(d, e + 4); const loc = u32(d, e + 8);
        let ver = ""; const lo = (loc & 0x00FFFFFF) + top; if (isPsp && lo + 0x100 < d.length && ascii(d, lo + 0x10, 4) === "$PS1") ver = d[lo + 0x63] + "." + d[lo + 0x62] + "." + d[lo + 0x61] + "." + d[lo + 0x60].toString(16).toUpperCase();
        entries.push({ type: t, name: isPsp ? (PSP_TYPES[t] || "type " + hx(t, 2)) : (BIOS_TYPES[t] || "BIOS entry " + hx(t, 2)), size, loc, ver });
        if (isPsp && (t === 0x40 || t === 0x48 || t === 0x4A)) walk(pspAddr(d, loc, top), "PSP level 2"); if (!isPsp && t === 0x70) walk(pspAddr(d, loc, top), "BIOS level 2"); }
      dirs.push({ off, sig, label, n, ok: calc === null ? null : calc === ck, entries });
    };
    for (const p of [0x14, 0x10]) walk(pspAddr(d, u32(d, efs + p), top), p === 0x14 ? "PSP directory" : "PSP directory (legacy)");
    for (const p of [0x20, 0x24, 0x28, 0x2C]) if (efs + p + 4 <= d.length) { const v = u32(d, efs + p); if (v && v !== 0xFFFFFFFF) walk(pspAddr(d, v, top), "BIOS directory"); }
    const agesa = []; for (const i of findAll(d, strPat("AGESA!"), 6)) { const st = BP.strings(d, i, Math.min(i + 0x60, d.length), 4, 4).map((s) => s.text.trim()).filter((t) => !/^AGESA!/.test(t) || t.length > 8); const t = st.join(" ").replace(/\s+/g, " ").trim(); if (t && !agesa.includes(t)) agesa.push(t); }
    const gen = (agesa.join(" ").match(/[A-Za-z0-9]+PI/) || [""])[0]; const genName = (AGESA_GEN.find(([re]) => re.test(agesa.join(" "))) || [null, ""])[1];
    return { efs, dirs, agesa, gen, genName };
  }
  function amdCard(A) {
    const I = BP.get(A, "amd", amdInfo); if (!I) return "";
    const bad = I.dirs.filter((x) => x.ok === false).length;
    return "<div class='card'><b>AMD platform</b> " + (bad ? BP.badge("FAIL", bad + " directory checksum error(s)") : I.dirs.length ? BP.badge("PASS", "PSP directories OK") : BP.badge("WARN", "no PSP directory found")) +
      (I.agesa.length ? "<div>AGESA: <b class=mono>" + E(I.agesa[0]) + "</b>" + (I.genName ? " · " + E(I.genName) : "") + "</div>" : "") +
      "<div class=note>Intel ME repairs (ME checksum, Clean ME data, ME Rebuild) don't apply to AMD boards. Details in the AMD PSP tab.</div></div>";
  }
  function amdTab(A) {
    const I = BP.get(A, "amd", amdInfo); if (!I) return "<div class='card'>This isn't an AMD image (no Embedded Firmware Structure found).</div>";
    let h = "<div class='card'><b>Embedded Firmware Structure</b> at <span class=mono>" + hx(I.efs, 8) + "</span>" + (I.agesa.length ? "<br>AGESA: " + I.agesa.map((a) => "<span class=mono>" + E(a) + "</span>").join(", ") + (I.genName ? " · <b>" + E(I.genName) + "</b>" : "") : "<br><span class=sub>No AGESA version string found.</span>") + "</div>";
    // ---- What the checksum / repair mean ----
    h += "<div class='card'><b>What the checksum check and repair do</b>" +
      "<p class=sub lang=en style='margin:6px 0 0'>Each PSP and BIOS <b>directory</b> is a small table of pointers to the firmware pieces, and it carries a <b>Fletcher-32 checksum</b> of itself. This tool recomputes it and compares. The checksum only verifies that the <b>directory table</b> is intact — it does <b>not</b> verify the firmware bodies, which are <b>AMD-signed</b>. A <b>combo</b> directory (<span class=mono>2PSP</span> / <span class=mono>2BHD</span>) isn't firmware at all: it just selects the right firmware set for the installed CPU and points to the real directory.</p>" +
      "<p class=sub lang=en style='margin:8px 0 0'><b>Repair:</b> the tool can <b>recalculate a directory's Fletcher-32</b> if only the checksum field itself was clobbered (a 4-byte fix that touches no firmware). It <b>cannot</b> fix corrupt PSP firmware — that is AMD-signed and can't be re-signed, so the real fix is a <b>clean BIOS from the maker</b> or a known-good <b>donor</b> (use “Replace PSP from the maker’s update” below). Only recalculate a checksum when you know the table bytes are good; doing it on a truly corrupt directory just hides the damage.</p>" +
      "<p class=sub dir=rtl lang=ar style='margin:8px 0 0;text-align:right'>كل <b>دليل</b> PSP و BIOS هو جدول صغير من المؤشرات لقطع الفيرموير، ويحمل <b>مجموع تحقق Fletcher-32</b> لنفسه. تتحقق الأداة منه. المجموع يتأكد فقط أن <b>جدول الدليل</b> سليم، ولا يتحقق من أجسام الفيرموير التي تكون <b>موقَّعة من AMD</b>. دليل <b>combo</b> (<span class=mono>2PSP</span> / <span class=mono>2BHD</span>) ليس فيرموير، بل يختار مجموعة الفيرموير المناسبة للمعالج المركّب ويشير إلى الدليل الحقيقي. <b>الإصلاح:</b> يمكن <b>إعادة حساب Fletcher-32</b> إذا تلف حقل المجموع فقط (إصلاح 4 بايت لا يمسّ الفيرموير). لا يمكن إصلاح فيرموير PSP التالف لأنه موقَّع من AMD؛ والحل هو <b>BIOS نظيف من الصانع</b> أو <b>مانح</b> سليم.</p></div>";
    for (const dr of I.dirs) {
      h += "<h3>" + E(dr.label) + " <span class=mono>" + E(dr.sig) + "</span> @" + hx(dr.off, 8) + " " + (dr.ok === null ? "" : dr.ok ? BP.badge("PASS", "checksum OK") : BP.badge("FAIL", "checksum BAD")) + "</h3>";
      if (dr.combo) {
        h += "<div class=sub style='margin:0 0 6px'>Combo directory — selects the firmware set for the installed CPU and points to the directories below.</div>";
        h += BP.table(["CPU / stepping id", "Points to directory"], dr.entries.map((e) => BP.row(["<span class=mono>" + hx(e.cid, 8) + "</span>", "<span class=mono>" + hx(e.loc, 8) + "</span>"])));
      } else {
        h += BP.table(["Type", "Content", "Size", "Location", "Version"], dr.entries.map((e) => BP.row(["<span class=mono>" + hx(e.type, 2) + "</span>", E(e.name), human(e.size), "<span class=mono>" + hx(e.loc, 8) + "</span>", e.ver ? "<span class=mono>" + E(e.ver) + "</span>" : "—"])));
      }
      if (dr.ok === false) h += "<div class=note>This directory's checksum doesn't match. If you know the table itself is good and only the checksum field is wrong, you can recalculate it (4-byte fix, no firmware touched). If the directory is really corrupt, flash a clean BIOS instead. <div style='margin-top:6px'><button onclick='BP.fixDirChecksum(" + dr.off + ")'>Fix this directory's checksum…</button></div></div>";
    }
    h += "<div class=note>A genuinely bad directory checksum means the PSP will refuse to start (no power-on, fans spin then stop). Flash this board's own BIOS from the maker's update file. AMD BIOS updates are usually full-chip images: use \"Build BIOS bin from BIOS update\" to keep this board's settings and serials.</div>";
    // ---- Replace PSP from update ----
    h += "<div class='card'><b>Replace PSP from the maker's update</b>" +
      "<p class=sub lang=en style='margin:6px 0 0'>AMD boards have no Intel ME — the security processor firmware is the <b>PSP</b>, and it ships only inside the laptop maker's BIOS update for <b>this exact model</b>. This swaps just the PSP firmware from the update into your dump and <b>keeps everything else</b> (your BIOS settings, serials and UUID). Use it to fix a <b>corrupt PSP</b> (no power-on, fans spin then stop) when the rest of the dump is good. If the whole image is damaged, use <b>Build BIOS bin from BIOS update</b> for a full rebuild instead. The PSP must match the CPU family, so the update has to be for this model's Ryzen generation — a mismatch is refused.</p>" +
      "<p class=sub dir=rtl lang=ar style='margin:8px 0 0;text-align:right'>لوحات AMD لا تحتوي على Intel ME — فبرنامج معالج الأمان هو الـ <b>PSP</b>، ولا يأتي إلا داخل تحديث BIOS من صانع الجهاز <b>لهذا الموديل بالضبط</b>. هذا يستبدل برنامج الـ PSP فقط من التحديث في نسختك و<b>يبقي كل شيء آخر</b> (إعدادات BIOS والأرقام التسلسلية و UUID). استخدمه لإصلاح <b>PSP تالف</b> (لا يعمل، المراوح تدور ثم تتوقف) عندما تكون بقية النسخة سليمة. إذا كانت الصورة كلها تالفة، استخدم <b>Build BIOS bin from BIOS update</b> لإعادة بناء كاملة. يجب أن يطابق الـ PSP عائلة المعالج، فيجب أن يكون التحديث لجيل Ryzen نفسه — وأي عدم تطابق يُرفض.</p>" +
      "<div style='margin-top:8px'><button onclick='BP.pspPick()'>Pick the BIOS update for this model…</button></div>" +
      "<div class=note lang=en><b>Before you flash:</b> load this board's own dump above, and pick the maker's BIOS update for the <b>exact same model</b>. Back up (read) the chip first. The update must be for this model's Ryzen generation; an update for a different generation is refused. If there is still no power-on after flashing, the fault may be the BIOS region or the hardware, not only the PSP.</div>" +
      "<div class=note dir=rtl lang=ar style='text-align:right'><b>قبل الحرق:</b> حمّل نسخة هذه اللوحة بالأعلى، واختر تحديث BIOS من الصانع <b>لنفس الموديل تمامًا</b>. خُذ نسخة احتياطية (قراءة) من الشريحة أولًا. يجب أن يكون التحديث لجيل Ryzen لهذا الموديل؛ وأي تحديث لجيل مختلف يُرفض. إذا استمر عدم التشغيل بعد الحرق، فقد يكون العطل في منطقة BIOS أو في العتاد وليس في الـ PSP فقط.</div>" +
      "<pre id='bp-psplog' hidden></pre><div id='bp-pspnext'></div></div>";
    return h;
  }
  // Recalculate one directory's Fletcher-32 and write it to a new file. Touches only the 4-byte
  // checksum field; never changes firmware. AMD-signed firmware cannot be patched this way.
  BP.fixDirChecksum = async function (off) {
    const A = CUR; if (!A) return; const I = BP.get(A, "amd", amdInfo); if (!I) return;
    const dr = I.dirs.find((x) => x.off === off); if (!dr) { alert("Directory not found — reload the file."); return; }
    const d = A.data; const isCombo = dr.sig === "2PSP" || dr.sig === "2BHD"; const isPsp = dr.sig.includes("PSP") || dr.sig === "$PL2";
    const hdr = isCombo ? 0x20 : 0x10; const esz = isCombo ? 16 : (isPsp ? 16 : 24); const len = hdr + dr.n * esz;
    if (off + len > d.length) { alert("This directory runs past the end of the file — it looks truncated, so recalculating the checksum won't help. Flash a clean BIOS instead."); return; }
    const calc = fletcher32(d, off + 8, len - 8); const cur = u32(d, off + 4);
    if (calc === cur) { alert("This directory's checksum is already correct (" + hx(cur, 8) + ") — nothing to fix."); return; }
    if (!confirm("Recalculate this directory's Fletcher-32 checksum?\n\nStored: " + hx(cur, 8) + "\nCorrect: " + hx(calc, 8) + "\n\nThis changes only the 4-byte checksum field. It does NOT repair firmware — if the directory itself is corrupt this only hides the damage. A new file is written; your original is untouched.")) return;
    const out = A.data.slice(); out[off + 4] = calc & 0xFF; out[off + 5] = (calc >>> 8) & 0xFF; out[off + 6] = (calc >>> 16) & 0xFF; out[off + 7] = (calc >>> 24) & 0xFF;
    await BP.save(out, BP.base(A) + ".dirck-fixed.bin");
    BP._dirckOut = out;
    alert("Wrote " + BP.base(A) + ".dirck-fixed.bin with the corrected checksum. Load it here to re-check, then read the chip back after flashing.");
  };
  function pspRanges(d, I) {
    const top = d.length > 0x1000000 ? d.length - 0x1000000 : 0; const ranges = [];
    const add = (s, e) => { if (s >= 0 && e <= d.length && e > s) ranges.push([s, e]); };
    add(I.efs, Math.min(I.efs + 0x200, d.length));
    for (const dr of I.dirs) { if (!(dr.sig.includes("PSP") || dr.sig === "$PL2")) continue; add(dr.off, dr.off + 16 + dr.n * 16);
      for (const e of dr.entries) { const off = (e.loc & 0x00FFFFFF) + top; add(off, off + e.size); } }
    return ranges;
  }
  BP.pspPick = async function () {
    const P = CUR; const lg = document.getElementById("bp-psplog"); lg.hidden = false; lg.textContent = "Reading the update…";
    const f = await BP.pick(false); if (!f.length) { lg.textContent = ""; lg.hidden = true; return; }
    const log = [">>> " + f[0].name];
    let u; try { u = await BP.unwrapUpdate(f[0].buf); } catch (e) { u = { kind: "fail", steps: ["Could not read the update: " + e.message] }; }
    log.push(...(u.steps || []).map((s) => "  " + s));
    if (u.kind !== "image" || !u.data) { log.push("  Could not extract a BIOS image from this update. For AMD, pick the maker's full BIOS update (.CAP/.bin/.exe) for this model."); lg.textContent = log.join("\n"); return; }
    const upd = u.data;
    const dI = amdInfo(P), uI = amdInfo({ data: upd, size: upd.length });
    if (!dI) { log.push("  The loaded dump isn't an AMD image (no Embedded Firmware Structure). This tool is for AMD boards."); lg.textContent = log.join("\n"); return; }
    if (!uI) { log.push("  The update has no AMD PSP (no Embedded Firmware Structure found). Pick the maker's AMD BIOS update for this model."); lg.textContent = log.join("\n"); return; }
    if (upd.length !== P.size) { log.push("  REFUSED: the update is " + human(upd.length) + " but this chip is " + human(P.size) + ". AMD updates for the same board are full-chip images of the same size. Use \"Build BIOS bin from BIOS update\" if the sizes differ."); lg.textContent = log.join("\n"); return; }
    if (dI.efs !== uI.efs) { log.push("  REFUSED: the firmware layout differs (EFS at " + hx(dI.efs, 8) + " in the dump, " + hx(uI.efs, 8) + " in the update). This update is for a different board layout."); lg.textContent = log.join("\n"); return; }
    // CPU family / generation must match
    const dg = (dI.genName || dI.gen || "").trim(), ug = (uI.genName || uI.gen || "").trim();
    if (dg && ug && dg !== ug) { log.push("  REFUSED: CPU generation mismatch — this board is \"" + dg + "\" but the update is \"" + ug + "\". The PSP must match the CPU family. Use the update for this model's Ryzen generation."); lg.textContent = log.join("\n"); return; }
    const uPsp = uI.dirs.filter((x) => (x.sig.includes("PSP") || x.sig === "$PL2"));
    if (!uPsp.length) { log.push("  REFUSED: no PSP directory found in the update."); lg.textContent = log.join("\n"); return; }
    if (uPsp.some((x) => x.ok === false)) { log.push("  REFUSED: the update's own PSP directory has a checksum error — pick a clean update file."); lg.textContent = log.join("\n"); return; }
    // swap only the PSP ranges
    const ranges = pspRanges(upd, uI); if (!ranges.length) { log.push("  REFUSED: couldn't map the PSP firmware ranges in the update."); lg.textContent = log.join("\n"); return; }
    const out = P.data.slice(); let bytes = 0;
    for (const [s, e] of ranges) { out.set(upd.subarray(s, e), s); bytes += e - s; }
    log.push("  Swapped " + ranges.length + " PSP region(s), " + human(bytes) + " total, from the update into the dump.");
    log.push("  BIOS region, settings, serials and UUID are this board's own (unchanged).");
    // verify
    const vI = amdInfo({ data: out, size: out.length }); const vPsp = vI ? vI.dirs.filter((x) => x.sig.includes("PSP") || x.sig === "$PL2") : [];
    const vbad = vPsp.filter((x) => x.ok === false).length;
    if (!vPsp.length || vbad) { log.push("  WARNING: after the swap the PSP directory checksum is still wrong — don't flash this. The update may be packed differently; use \"Build BIOS bin from BIOS update\" for a full rebuild."); lg.textContent = log.join("\n"); return; }
    log.push("  Verified: PSP directory checksum OK after the swap.");
    log.push("  " + await BP.save(out, BP.base(P) + ".psp-fixed.bin"));
    log.push("Next: load the new file here and check it (AMD PSP tab), then write it and read the chip back to compare.");
    lg.textContent = log.join("\n"); BP._pspOut = out;
    const nx = document.getElementById("bp-pspnext"); if (nx) nx.innerHTML = "<button onclick='BP.loadBytes(BP._pspOut, BP.base(CUR)+\".psp-fixed.bin\")'>Load the new file to check it</button>";
  };

  // =====================================================================
  // Secure Boot keys
  // =====================================================================
  const SB_NAMES = ["PK", "KEK", "db", "dbx", "dbt", "PKDefault", "KEKDefault", "dbDefault", "dbxDefault"];
  const X509 = [0xA1, 0x59, 0xC0, 0xA5, 0xE4, 0x94, 0xA7, 0x4A, 0x87, 0xB5, 0xAB, 0x15, 0x5C, 0x2B, 0xF0, 0x72];
  const SHA256G = [0x26, 0x16, 0xC4, 0xC1, 0x4C, 0x50, 0x92, 0x40, 0xAC, 0xA9, 0x41, 0xF9, 0x36, 0x93, 0x43, 0x28];
  const eq16 = (d, o, g) => { for (let k = 0; k < 16; k++) if (d[o + k] !== g[k]) return false; return true; };
  function certCNs(d, s, e) { const out = []; for (let i = s; i + 5 < e; i++) if (d[i] === 0x06 && d[i + 1] === 0x03 && d[i + 2] === 0x55 && d[i + 3] === 0x04 && d[i + 4] === 0x03) { const len = d[i + 6]; if (len > 0 && len < 128 && i + 7 + len <= e) out.push(ascii(d, i + 7, len)); } return out; }
  function sigLists(d, s, len) { const out = { certs: [], hashes: 0 }; let o = s; const e = s + len;
    while (o + 28 <= e) { const lsz = u32(d, o + 16), hsz = u32(d, o + 20), ssz = u32(d, o + 24); if (lsz < 28 || o + lsz > e || !ssz) break;
      const x = eq16(d, o, X509), h = eq16(d, o, SHA256G); const n = Math.floor((lsz - 28 - hsz) / ssz);
      if (x) for (let k = 0; k < n; k++) { const so = o + 28 + hsz + k * ssz; const cns = certCNs(d, so + 16, so + ssz); out.certs.push(cns[cns.length - 1] || "certificate"); } else if (h) out.hashes += n; o += lsz; }
    return out; }
  function secureBoot(A) { const S = BP.nvramStores(A) || []; const vars = S.flatMap((s) => s.vars).filter((v) => v.valid && SB_NAMES.includes(v.name));
    return vars.map((v) => { let info = { certs: [], hashes: 0 }; if (v.fmt === "VSS") info = sigLists(A.data, v.dataOff, v.dataLen); else info.certs = certCNs(A.data, v.off, v.off + v.len); return { v, info }; }); }
  // Compact Secure Boot summary for the Analyze line and the canonical JSON record.
  BP.secureBootSummary = function (A) {
    const L = BP.get(A, "sb", secureBoot) || []; if (!L.length) return { present: false };
    const names = L.map((x) => x.v.name); const hasPK = names.includes("PK");
    const certs = L.reduce((s, x) => s + ((x.info && x.info.certs) ? x.info.certs.length : 0), 0);
    const hashes = L.reduce((s, x) => s + ((x.info && x.info.hashes) || 0), 0);
    return { present: true, enrolled: hasPK, mode: hasPK ? "User Mode (keys enrolled)" : "Setup Mode (no platform key)", keys: names, certs, hashes };
  };
  // Compact AMD PSP summary (directories, entry count, PSP bootloader version, fTPM, AGESA, checksum errors).
  BP.amdSummary = function (A) {
    const I = BP.get(A, "amd", amdInfo); if (!I || !I.dirs.length) return null;
    let pspBl = null, ftpm = false, entries = 0;
    for (const dr of I.dirs) for (const e of (dr.entries || [])) { entries++; if (e.type === 0x01 && e.ver && !pspBl) pspBl = e.ver; if (e.type === 0x62) ftpm = true; }
    return { directories: I.dirs.length, entries, pspBootloader: pspBl, ftpm, agesa: I.genName || null, checksumErrors: I.dirs.filter((x) => x.ok === false).length };
  };
  function secureBootTab(A) {
    const L = BP.get(A, "sb", secureBoot) || []; const has = (n) => L.find((x) => x.v.name === n);
    let h = "<div class='card'><b>Secure Boot state</b> ";
    if (!L.length) h += BP.badge("INFO", "NO KEYS FOUND") + " No Secure Boot key variables were found in the settings store. Either the BIOS keeps them elsewhere, or keys were never enrolled (Setup Mode).";
    else if (has("PK")) h += BP.badge("PASS", "KEYS ENROLLED") + " A platform key (PK) is set, so Secure Boot can be on (User Mode).";
    else h += BP.badge("WARN", "SETUP MODE") + " No platform key: Secure Boot is in Setup Mode (off). Use \"Restore factory keys\" in BIOS setup to turn it on.";
    h += "</div>";
    if (L.length) h += BP.table(["Variable", "Store", "Size", "Certificates", "Hashes"], L.map(({ v, info }) => BP.row(["<b class=mono>" + E(v.name) + "</b>", E(v.store.kind), human(v.dataLen), E(info.certs.slice(0, 6).join("; ") || "—") + (info.certs.length > 6 ? " +" + (info.certs.length - 6) : ""), info.hashes || "—"])));
    const sbBtn = "<button class=warn onclick='BP.sbClear()'" + (L.some((x) => ["PK", "KEK", "db", "dbx"].includes(x.v.name)) ? "" : " disabled") + ">Clear enrolled keys and save a new file</button>";
    h += "<div class='card'><b>\"Secure Boot violation\" after a BIOS swap?</b>" + BP.actList([
      BP.actRow("care", sbBtn, "Clears the enrolled keys (PK, KEK, db, dbx) so the board starts in Setup Mode; then choose \"Restore factory keys\" (or \"Install default keys\") in BIOS setup. The factory default copies (…Default) are kept."),
    ]) + "<pre id='bp-sblog' hidden></pre></div>";
    return h;
  }
  BP.sbClear = async function () { const A = CUR; const d = A.data.slice(); let n = 0; for (const { v } of BP.get(A, "sb", secureBoot)) { if (!["PK", "KEK", "db", "dbx"].includes(v.name)) continue; if (v.fmt === "VSS") d[v.off + 2] &= 0xFD; else d[v.off + 9] &= 0x7F; n++; }
    const lg = document.getElementById("bp-sblog"); lg.hidden = false; lg.textContent = "Cleared " + n + " key variable(s). After flashing, open BIOS setup and choose Restore factory keys.\n" + await BP.save(d, BP.base(A) + ".secureboot-cleared.bin"); };

  // =====================================================================
  // Apple Fsys (Mac serial, hardware code)
  // =====================================================================
  const FSYS_NAMES = { ssn: "Serial number", hwc: "Hardware code (last 4 of serial)", son: "Order number", ssv: "System version", sku: "SKU", mlb: "Logic board serial", rmb: "Main board revision", BD: "Board ID", HW: "Hardware", MAC: "MAC", nvr: "NVRAM" };
  function parseFsys(d, o) {
    const size = u16(d, o + 9); if (size < 0x40 || size > 0x10000 || o + size > d.length) return null;
    const crcStored = u32(d, o + size - 4); const ok = crc32(d, o, o + size - 4) === crcStored;
    const items = []; let p = o + 11; let guard = 0;
    while (p < o + size - 4 && guard++ < 200) { const nl = d[p]; if (!nl || nl > 64) break; const name = ascii(d, p + 1, nl); if (name === "EOF") break; const dl = u16(d, p + 1 + nl); const dOff = p + 3 + nl; if (dOff + dl > o + size) break;
      items.push({ name, dOff, dl, text: ascii(d, dOff, dl) }); p = dOff + dl; }
    return { off: o, size, ok, items };
  }
  function fsysAll(A) { return findAll(A.data, strPat("Fsys"), 8).map((o) => parseFsys(A.data, o)).filter(Boolean); }
  function fsysTab(A) {
    const F = BP.get(A, "fsys", fsysAll) || [];
    if (!F.length) return "<div class='card'>No Apple Fsys store in this dump. It is only found on Intel Mac firmware.</div>";
    let h = "";
    F.forEach((f, si) => {
      h += "<div class='card'><b>Fsys store @" + hx(f.off, 8) + "</b> " + (f.ok ? BP.badge("PASS", "CRC OK") : BP.badge("FAIL", "CRC BAD")) + " <span class=sub>" + human(f.size) + "</span>";
      if (!f.ok) h += "<div class=warnbox>The store's checksum doesn't match. The layout may differ on this model, so editing is off. A Mac with a bad Fsys often shows the wrong serial or fails Apple services.</div>";
      h += "<table>" + f.items.map((it, k) => BP.row(["<span class=k>" + E(FSYS_NAMES[it.name] || it.name) + "</span> <span class='mono sub'>" + E(it.name) + "</span>", f.ok && /^[\x20-\x7E]+$/.test(it.text) ? "<input class=inp id='bp-fs" + si + "_" + k + "' value='" + E(it.text) + "' maxlength='" + it.dl + "' size='" + Math.min(40, it.dl + 2) + "'>" : "<span class=mono>" + E(it.text || "(binary)") + "</span>"])).join("") + "</table>";
      if (f.ok) h += "<button onclick='BP.fsysSave(" + si + ")'>Restore these values and fix the CRC</button>";
      h += "</div>";
    });
    h += "<div class=note>Use this to put back this Mac's own serial and hardware code after a logic board repair or a firmware rebuild. Each value keeps its length; the store checksum is recomputed.</div><pre id='bp-fslog' hidden></pre>";
    return h;
  }
  BP.fsysSave = async function (si) { const A = CUR; const f = BP.get(A, "fsys", fsysAll)[si]; const d = A.data.slice(); const log = [];
    f.items.forEach((it, k) => { const el = document.getElementById("bp-fs" + si + "_" + k); if (!el) return; const v = el.value; if (v === it.text) return; if (v.length !== it.dl) { log.push(it.name + ": must be exactly " + it.dl + " characters (not changed)"); return; } for (let j = 0; j < it.dl; j++) d[it.dOff + j] = v.charCodeAt(j) & 0x7F; log.push(it.name + " = " + v); });
    const c = crc32(d, f.off, f.off + f.size - 4); d[f.off + f.size - 4] = c & 0xFF; d[f.off + f.size - 3] = (c >>> 8) & 0xFF; d[f.off + f.size - 2] = (c >>> 16) & 0xFF; d[f.off + f.size - 1] = c >>> 24;
    const lg = document.getElementById("bp-fslog"); lg.hidden = false; lg.textContent = (log.length ? log.join("\n") : "No values changed; CRC rewritten.") + "\n" + await BP.save(d, BP.base(A) + ".fsys.bin"); };

  // =====================================================================
  // ME update path: version and security version (SVN)
  // =====================================================================
  function meManifest(A) {
    if (!A.me) return null; const d = A.data; const r = BP.region(A, "ME"); const s = r ? r.base : A.meBase || 0, e = r ? r.end : A.size;
    const i = find(d, strPat("$MN2"), s, e); if (i < 0) return null; const m = i - 0x1C;
    return { ver: [u16(d, m + 0x24), u16(d, m + 0x26), u16(d, m + 0x28), u16(d, m + 0x2A)], svn: u32(d, m + 0x2C), vcn: u32(d, m + 0x30) };
  }
  function mePathTab(A) {
    if (!A.me) return "<div class='card'>No Intel ME in this dump.</div>";
    const M = BP.get(A, "mn2", meManifest);
    let h = "<div class='card'><b>This board's ME</b>: " + E(A.me.family) + " <b class=mono>" + E(A.me.versionStr) + "</b>" + (M && M.svn > 0 && M.svn < 256 ? " · security version (SVN) <b>" + M.svn + "</b>" + (M.vcn && M.vcn < 256 ? " · VCN " + M.vcn : "") : "") + "</div>";
    h += "<div class='card'><b>Check a stock ME before you flash it</b><div class=sub>Pick the ME firmware file you plan to use (a stock RGN file or a donor dump). The tool checks generation, version line, and security version.</div><button onclick='BP.mePick()'>Pick the ME firmware file…</button><div id='bp-meout'></div></div>";
    h += "<div class=note>Rules: the ME generation must match the chipset. Newer builds of the same line are the normal fix. A lower security version (SVN) than the board has burned in is refused by the hardware on ME 11 and later (anti-rollback), and the board can stay in an ME error state.</div>";
    return h;
  }
  BP.mePick = async function () {
    const A = CUR; const f = await BP.pick(false); if (!f.length) return; const B = await analyze(f[0].name, f[0].buf); const el = document.getElementById("bp-meout");
    if (!B.me) { el.innerHTML = BP.badge("FAIL", "NO ME") + " " + E(f[0].name) + " has no Intel ME firmware."; return; }
    const a = A.me, b = B.me, Ma = meManifest(A), Mb = meManifest(B); const R = [];
    const va = a.version || [], vb = b.version || [];
    if (va[0] !== vb[0]) R.push(["FAIL", "Generation", "This board is ME " + va[0] + ", the file is ME " + vb[0] + ". It won't run on this chipset."]);
    else if (va[1] !== vb[1]) R.push(["WARN", "Version line", "Different line (" + va.slice(0, 2).join(".") + " vs " + vb.slice(0, 2).join(".") + "). Some lines are for other chipsets in the same generation (for example 11.0 vs 11.8). Check with ME Analyzer."]);
    else R.push(["PASS", "Version line", "Same line " + va.slice(0, 2).join(".") + "."]);
    if (typeof vcmp === "function" && va.length && vb.length && va[0] === vb[0]) { const c = vcmp(vb, va); R.push(c > 0 ? ["PASS", "Build", b.versionStr + " is newer than " + a.versionStr + ": a normal update."] : c === 0 ? ["PASS", "Build", "Same build " + a.versionStr + "."] : ["WARN", "Build", b.versionStr + " is older than " + a.versionStr + ": a downgrade. Only if the security version allows it."]); }
    const svnOk = (M) => M && M.svn > 0 && M.svn < 256;
    if (svnOk(Ma) && svnOk(Mb)) R.push(Mb.svn < Ma.svn ? ["FAIL", "Security version", "File SVN " + Mb.svn + " is lower than this board's " + Ma.svn + ". " + (va[0] >= 11 ? "The hardware refuses it (anti-rollback)." : "Older ME generations may accept it, but it isn't recommended.")] : ["PASS", "Security version", "File SVN " + Mb.svn + ", board SVN " + Ma.svn + "."]);
    try { const sa = meSkuGuess(A), sb = meSkuGuess(B); if (sa && sb) R.push(sa.token === sb.token && !(sa.plat && sb.plat && sa.plat !== sb.plat) ? ["PASS", "SKU", sa.label] : (sa.fw && sb.fw ? ["FAIL", "SKU", "Board is " + sa.label + ", file is " + sb.label + " (read from the firmware). Not interchangeable: the ME can hang and the board may not boot."] : ["WARN", "SKU", "Board looks " + sa.label + ", file looks " + sb.label + ". A wrong SKU can hang the ME."])); } catch (e) { }
    if (b.errors && b.errors.length) R.push(["FAIL", "File health", b.errors.join("; ")]);
    const worst = R.some((r) => r[0] === "FAIL") ? "FAIL" : R.some((r) => r[0] === "WARN") ? "WARN" : "PASS";
    el.innerHTML = "<div style='margin-top:8px'>" + BP.badge(worst, worst === "PASS" ? "OK TO USE" : worst === "WARN" ? "CHECK FIRST" : "DON'T USE") + " " + E(f[0].name) + "</div>" + BP.table(["", "Check", "Detail"], R.map((r) => BP.row([BP.badge(r[0]), E(r[1]), E(r[2])])));
  };

  // =====================================================================
  // Guided repair flows
  // =====================================================================
  const st = (ok, txt) => ({ ok, txt });
  function readStatus(A) { const R = BP.readCheck(A); return R.some((r) => r.status === "FAIL") ? st(false, "Read check failed: read the chip again") : st(true, "Read looks good"); }
  const FLOWS = [
    { id: "dead-update", title: "Dead after a BIOS update or a failed flash", steps: [
      ["Read the chip 2 or 3 times and compare the reads", "Analyze & Test", readStatus],
      ["Check the dump: descriptor, ME, BIOS code present", "Analyze & Test", (A) => { const o = overall(A); return st(o !== "FAIL", "Overall verdict " + o); }],
      ["If Boot Guard is on, use only this model's BIOS", "Analyze & Test", (A) => { const b = BP.bootGuard(A); return st(true, b && b.state !== "none" ? "Boot Guard manifests present: maker's file only" : "No Boot Guard manifests"); }],
      ["Build a clean BIOS from the maker's update file, keeping this board's data", "Build BIOS bin from BIOS update", null],
      ["Load the result and check it, then write and verify", "Analyze & Test", null]] },
    { id: "me-30min", title: "Shuts down after 30 minutes, or \"ME error\" / no ME in BIOS setup", steps: [
      ["Check the ME region health and checksum", "Regions & ME", (A) => st(!!A.me && !A.me.errors.length, A.me ? (A.me.errors.length ? A.me.errors[0] : "ME " + A.me.versionStr + " looks healthy") : "No ME found")],
      ["Fix the ME checksum, or clean the ME data from a used donor", "Repair / Unlock", null],
      ["Get the right stock ME (exact version and SKU)", "ME Rebuild / Download", null],
      ["Check the stock ME's version line and security version", "ME update path", null]] },
    { id: "board-swap", title: "New or donor board: restore serial, MAC and Windows key", steps: [
      ["Load the ORIGINAL board's dump (old board) first", "Analyze & Test", null],
      ["Check the donor is the same board", "Donor check", null],
      ["Copy serial numbers, service tag and UUID into the new image", "Identity", (A) => { const V = BP.vendorIdentity(A) || []; return st(V.length > 0, V.length + " identity field(s) found in this dump"); }],
      ["Copy the Windows key", "Analyze & Test", (A) => { const k = BP.findMSDM(A.data).some((m) => m.key); return st(k, k ? "Key present in this dump" : "No Windows key in this dump"); }],
      ["Set the original MAC address (Components & Edit)", "Components & Edit", null]] },
    { id: "bootloop", title: "Boot loop, black screen, or stuck on the logo after a setting change", steps: [
      ["Check how full the settings store is", "NVRAM", (A) => { const S = BP.nvramStores(A) || []; const full = S.some((s) => s.pctUsed > 90); return st(!full, S.length ? (full ? "A store is over 90% full" : "Stores have free space") : "No store found"); }],
      ["Remove deleted entries, or reset settings to defaults (keeps identity and keys)", "NVRAM", null],
      ["Write, then clear CMOS (remove the RTC battery for a minute)", "Analyze & Test", null]] },
    { id: "cpu-swap", title: "No POST after a CPU swap or upgrade", steps: [
      ["Check that this BIOS has microcode for the new CPU", "CPU microcode", (A) => { const M = BP.microcodes(A) || []; return st(M.length > 0, M.length + " microcode update(s) in this BIOS"); }],
      ["If missing, build a newer BIOS from the maker's update file", "Build BIOS bin from BIOS update", null]] },
    { id: "secureboot", title: "\"Secure Boot violation\" or \"invalid signature\" after a repair", steps: [
      ["See which Secure Boot keys are enrolled", "Secure Boot", (A) => { const L = BP.get(A, "sb", secureBoot) || []; return st(true, L.length + " key variable(s) found"); }],
      ["Clear the enrolled keys, flash, then choose Restore factory keys in setup", "Secure Boot", null]] },
    { id: "chip-dead", title: "Programmer can't read the chip, or every read is different", steps: [
      ["Look up the chip: voltage and package", "Chip & Programmer", null],
      ["Use the 1.8 V adapter for 1.8 V chips; remove the battery; lower the read speed", "Chip & Programmer", null],
      ["If still unstable, take the chip off the board and read it in a socket", "Chip & Programmer", null]] },
  ];
  function flowsTab(A) {
    let h = "<div class='card'>Pick the symptom. Each step links to the tab that does it; when a dump is loaded, steps that can be checked show the result.</div>";
    for (const f of FLOWS) {
      h += "<details class='card'" + (BP._flowOpen === f.id ? " open" : "") + " ontoggle=\"if(this.open)BP._flowOpen='" + f.id + "'\"><summary><b>" + E(f.title) + "</b></summary><ol class=plist>";
      for (const [txt, tab, fn] of f.steps) { let s = ""; if (fn && A) { try { const r = fn(A); s = " " + BP.badge(r.ok ? "PASS" : "WARN", r.txt); } catch (e) { } }
        h += "<li>" + E(txt) + s + " <a href='#' onclick='BP.goTab(" + JSON.stringify(tab).replace(/'/g, "&#39;") + ");return false'>open " + E(tab) + " →</a></li>"; }
      h += "</ol></details>";
    }
    return h;
  }
  BP.goTab = function (name) { const u = BP.movedUrl && BP.movedUrl(name); if (u) { window.open(u, "_blank", "noopener"); return; } const i = TABS.indexOf(name); if (i >= 0) { select(i); window.scrollTo({ top: 0, behavior: "smooth" }); } };

  // =====================================================================
  // Job report
  // =====================================================================
  function reportBody(A) {
    const L = []; const now = new Date(); const p = (k, v) => L.push((k + ":").padEnd(22) + v);
    L.push("SHUBIETAH BIOS-ME TOOLKIT · REPAIR REPORT"); L.push("=".repeat(44));
    const job = (document.getElementById("bp-job") || {}).value || "", dev = (document.getElementById("bp-dev") || {}).value || "", notes = (document.getElementById("bp-notes") || {}).value || "";
    p("Date", now.toLocaleString()); if (job) p("Job / ticket", job); if (dev) p("Device", dev);
    L.push(""); L.push("ORIGINAL DUMP"); p("File", A.name); p("Size", human(A.size) + " (" + A.size + " bytes)"); p("SHA-256", A.sha256); p("Type", A.kind);
    const bi = BP.boardInfo(A); if (bi) { const m = bi.models.find((x) => /Product/i.test(x.name)); if (m) p("Model", m.text); if (bi.boards.length) p("Board number", bi.boards.map((b) => b.key).join(", ")); if (bi.versions.length) p("BIOS version", bi.versions[0].text); }
    if (A.me) p("Intel ME", A.me.family + " " + A.me.versionStr);
    const amd = BP.get(A, "amd", amdInfo); if (amd && amd.agesa.length) p("AMD AGESA", amd.agesa[0]);
    L.push(""); L.push("FINDINGS"); const dg = diagnose(A); p("Verdict", overall(A) + " · " + dg.verdict); for (const it of dg.items) L.push("  - [" + it.t.status + "] " + it.t.name + ": " + it.t.detail);
    for (const r of BP.readCheck(A)) if (r.status !== "PASS") L.push("  - [" + r.status + "] Read: " + r.name + ": " + r.detail);
    const bg = BP.bootGuard(A); if (bg && bg.state !== "none") L.push("  - Boot Guard manifests present (key fingerprint " + bg.kmFp.join(", ") + ")");
    const S = BP.nvramStores(A) || []; for (const s of S) if (s.pctUsed > 90) L.push("  - Settings store " + hx(s.hdr, 8) + " " + s.pctUsed.toFixed(0) + "% full");
    // Never write any part of the OEM Windows (MSDM/OA3) key into an exported report — presence only.
    const k = BP.findMSDM(A.data).find((m) => m.key); L.push("  - Windows key (MSDM): " + (k ? "present (not shown — view it on the Shubietah tools tab)" : "not present"));
    if (BP.actions && BP.actions.length) { L.push(""); L.push("IDENTITY / EDITS MADE IN THIS SESSION"); for (const a of BP.actions) L.push("  - " + a); }
    L.push(""); L.push("FILES MADE IN THIS SESSION"); if (!BP.outputs.length) L.push("  (none)"); for (const o of BP.outputs) L.push("  - " + o.name + "  " + human(o.size) + "  SHA-256 " + o.sha256);
    if (notes.trim()) { L.push(""); L.push("NOTES"); L.push(notes.trim()); }
    L.push(""); L.push("The original dump was not changed. Every repair was written to a new file.");
    return L.join("\n");
  }
  function reportTab(A) {
    return "<div class='card'><b>Job report</b> <span class=sub>A one-page record for the repair ticket: the dump, what was found, every file made in this session with its SHA-256, and your notes.</span>" +
      "<div class=flex style='margin-top:8px'><input class=inp id='bp-job' placeholder='Job / ticket number' oninput='BP.repUpd()'> <input class=inp id='bp-dev' placeholder='Device (model, serial)' oninput='BP.repUpd()' size='28'></div>" +
      "<textarea class=inp id='bp-notes' rows='3' style='width:100%;margin-top:6px' placeholder='Notes: what you did, chip used, test results' oninput='BP.repUpd()'></textarea>" +
      "<div style='margin-top:6px'><button onclick='BP.repCopy()'>Copy</button><button onclick='BP.repSave()'>Save as .txt</button></div><pre id='bp-rep'></pre></div>";
  }
  BP.repUpd = function () { const el = document.getElementById("bp-rep"); if (el && CUR) el.textContent = reportBody(CUR); };
  BP.repCopy = function () { const t = reportBody(CUR); const el = document.getElementById("bp-rep"); try { navigator.clipboard.writeText(t).then(() => { el.insertAdjacentHTML("beforebegin", ""); }, () => { }); } catch (e) { } const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); };
  BP.repSave = function () { const t = reportBody(CUR); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([t], { type: "text/plain" })); a.download = BP.base(CUR) + ".report.txt"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };

  // ---------- register ----------
  BP.card(36, amdCard);
  BP.tab("AMD PSP", "AMD boards: the PSP and BIOS directories with checksums, firmware versions and the AGESA version (which Ryzen generation the BIOS is for).", amdTab);
  BP.tab("Secure Boot", "Which Secure Boot keys are enrolled, and clear them for \"Secure Boot violation\" errors after a BIOS swap.", secureBootTab);
  BP.tab("Mac Fsys", "Intel Mac firmware: the Fsys store with the serial number and hardware code, and restore them with a correct checksum.", fsysTab);
  BP.tab("ME update path", "Before you flash a stock ME: does its generation, version line, security version and SKU fit this board?", mePathTab);
  BP.tab("Guided repair", "Step-by-step paths for common faults. Each step opens the right tab and, with a dump loaded, shows what the tool found.", flowsTab, { needsDump: false });
  BP.tab("Job report", "A repair record for the ticket: dump hashes, findings, files made in this session with their hashes, and your notes.", reportTab, { after: () => BP.repUpd() });
  BP.amdInfo = (A) => BP.get(A, "amd", amdInfo); BP.fletcher32 = fletcher32;
})();
