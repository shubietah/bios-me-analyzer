/* BIOS-ME add-on, part 2: Boot Guard status, CPU microcode, NVRAM browser and safe reset,
 * donor match score, vendor identity areas, and building a clean BIOS from a maker's update file. */
"use strict";
(function () {
  const BP = window.BP, E = BP.esc;

  // =====================================================================
  // FIT (Firmware Interface Table) and Boot Guard
  // =====================================================================
  const FIT_TYPES = { 0: "FIT header", 1: "CPU microcode", 2: "Startup ACM", 3: "Diagnostic ACM", 7: "BIOS startup module", 8: "TPM policy", 9: "BIOS policy", 0xA: "TXT policy", 0xB: "Key Manifest (Boot Guard)", 0xC: "Boot Policy Manifest (Boot Guard)", 0x10: "CSE secure boot", 0x2D: "ACM feature policy", 0x2F: "JMP debug policy", 0x7F: "Unused" };
  const addrToOff = (n, lo, hi) => { if (hi !== 0 && hi !== 0xFFFFFFFF) return -1; const o = lo - (4294967296 - n); return o >= 0 && o < n ? o : -1; };
  function parseFIT(A) {
    const d = A.data, n = A.size; if (n < 0x10000) return null;
    const ptr = u32(d, n - 0x40); const off = addrToOff(n, ptr, 0);
    if (off < 0 || ascii(d, off, 8) !== "_FIT_   ") return null;
    const cnt = u32(d, off + 8) & 0xFFFFFF; if (cnt < 1 || cnt > 512) return null;
    const entries = [];
    for (let k = 1; k < cnt; k++) {
      const e = off + 16 * k; if (e + 16 > n) break;
      const lo = u32(d, e), hi = u32(d, e + 4), size = (u32(d, e + 8) & 0xFFFFFF), type = d[e + 14] & 0x7F;
      entries.push({ type, name: FIT_TYPES[type] || ("type " + hx(type, 2)), addr: lo, off: addrToOff(n, lo, hi), size, version: u16(d, e + 12) });
    }
    return { off, entries };
  }
  function bootGuard(A) {
    const d = A.data; const [s, e] = BP.biosRange(A); const fit = parseFIT(A);
    const km = findAll(d.subarray(s, e), strPat("__KEYM__"), 4).map((i) => i + s);
    const bpm = findAll(d.subarray(s, e), strPat("__ACBP__"), 4).map((i) => i + s);
    const acm = fit ? fit.entries.filter((x) => x.type === 2) : [];
    const kmFp = km.map((o) => hx(crc32(d, o, Math.min(o + 0x400, d.length)), 8).slice(2));
    let state = "none";
    if (km.length || bpm.length || (fit && fit.entries.some((x) => x.type === 0xB || x.type === 0xC))) state = "manifests";
    return { fit, km, bpm, acm, kmFp, state };
  }
  function bootGuardCard(A) {
    if (!(A.ifd && A.ifd.valid)) return "";
    const B = BP.get(A, "bootguard", bootGuard); if (!B) return "";
    if (B.state === "none") return "";
    return "<div class='card'><b>Verified boot (Intel Boot Guard)</b> " + BP.badge("WARN", "BOOT GUARD MANIFESTS") + " This BIOS carries Boot Guard key and boot-policy manifests" + (B.acm.length ? " and a startup ACM" : "") + ". On boards with Boot Guard fused on (most Dell, HP and Lenovo business laptops from 6th-gen Intel on) the CPU only starts a BIOS signed with this maker's key. " +
      "<b>Use only this board's own BIOS region or the maker's update file.</b> A BIOS region from a different model, or an edited one, gives no picture, or a shutdown after about 30 minutes." +
      "<div class=note>Key manifest fingerprint: <span class=mono>" + E(B.kmFp.join(", ") || "—") + "</span>. A donor whose fingerprint differs was signed differently (see Donor check).</div></div>";
  }

  // =====================================================================
  // CPU microcode
  // =====================================================================
  const CPUIDS = {
    "206A7": "Sandy Bridge", "306A9": "Ivy Bridge", "306C3": "Haswell (desktop/H)", "40651": "Haswell ULT (U/Y)", "40661": "Haswell (Crystal Well)", "306D4": "Broadwell U/Y", "40671": "Broadwell (desktop)",
    "406E3": "Skylake U/Y", "506E3": "Skylake S/H", "806E9": "Kaby Lake U/Y (7th gen)", "906E9": "Kaby Lake S/H (7th gen)", "806EA": "Kaby Lake R / Coffee Lake U (8th gen)", "906EA": "Coffee Lake S/H (8th/9th gen)", "906EB": "Coffee Lake S (8th gen)", "906EC": "Coffee Lake S (9th gen)", "906ED": "Coffee Lake R (9th gen)",
    "806EB": "Whiskey Lake U (8th gen)", "806EC": "Whiskey / Comet Lake U (8th/10th gen)", "A0652": "Comet Lake H/S (10th gen)", "A0653": "Comet Lake S (10th gen)", "A0655": "Comet Lake S (10th gen)", "A0660": "Comet Lake U (10th gen)", "A0661": "Comet Lake U (10th gen)",
    "706E5": "Ice Lake U/Y (10th gen)", "806C1": "Tiger Lake U (11th gen)", "806C2": "Tiger Lake U (11th gen)", "806D1": "Tiger Lake H (11th gen)", "A0671": "Rocket Lake S (11th gen)", "906A3": "Alder Lake P/U (12th gen)", "906A4": "Alder Lake P/U (12th gen)", "90672": "Alder Lake S/H (12th gen)", "90675": "Alder Lake S (12th gen)",
    "B0671": "Raptor Lake S/HX (13th/14th gen)", "B06A2": "Raptor Lake P/U (13th gen)", "B06A3": "Raptor Lake P/U (13th gen)", "B06F2": "Raptor Lake S (13th gen)", "B06F5": "Raptor Lake S (13th gen)", "A06A4": "Meteor Lake (Core Ultra 1)", "B06D1": "Lunar Lake (Core Ultra 2)", "B0654": "Arrow Lake (Core Ultra 2)",
    "506C9": "Apollo Lake (Celeron/Pentium N)", "506CA": "Apollo Lake", "706A1": "Gemini Lake (Celeron/Pentium N)", "706A8": "Gemini Lake Refresh", "906C0": "Jasper Lake (Celeron/Pentium N)", "B06E0": "Alder Lake-N (N100/N200/i3-N305)", "30678": "Bay Trail", "406C3": "Braswell / Cherry Trail", "406C4": "Braswell", "20655": "Westmere (1st gen)", "106E5": "Lynnfield / Clarksfield (1st gen)", "1067A": "Penryn (Core 2)", "10676": "Penryn (Core 2)",
  };
  const sigHex = (s) => (s >>> 0).toString(16).toUpperCase();
  function bcdDate(v) { const m = (v >>> 24) & 0xFF, dd = (v >>> 16) & 0xFF, y = v & 0xFFFF; const h = (x) => x.toString(16); return h(y) + "-" + h(m).padStart(2, "0") + "-" + h(dd).padStart(2, "0"); }
  function microcodes(A) {
    const d = A.data; const [s, e] = BP.biosRange(A); const out = []; const seen = new Set();
    for (let i = s; i + 0x30 < e; i += 4) {
      if (d[i] !== 1 || d[i + 1] || d[i + 2] || d[i + 3]) continue; if (u32(d, i + 0x14) !== 1) continue;
      const date = u32(d, i + 8); const mo = date >>> 24, yr = date & 0xFFFF; if (mo < 1 || mo > 0x12 || yr < 0x1995 || yr > 0x2035) continue;
      const sig = u32(d, i + 0xC); if (!sig || sig === 0xFFFFFFFF) continue;
      let total = u32(d, i + 0x20); const dsz = u32(d, i + 0x1C); if (!total) total = 2048; if (total % 1024 || total > 0x80000 || i + total > d.length || (dsz && dsz + 48 > total)) continue;
      let sum = 0; for (let k = 0; k < total; k += 4) sum = (sum + u32(d, i + k)) >>> 0;
      const key = sig + ":" + u32(d, i + 4); if (seen.has(key + ":" + i)) continue; seen.add(key + ":" + i);
      out.push({ off: i, sig, cpuid: sigHex(sig), rev: u32(d, i + 4), date: bcdDate(date), pf: u32(d, i + 0x18) & 0xFF, size: total, ok: sum === 0, name: CPUIDS[sigHex(sig)] || "" });
      i += total - 4;
    }
    return out;
  }
  function microcodeTab(A) {
    const M = BP.get(A, "ucode", microcodes) || []; const fit = BP.get(A, "bootguard", bootGuard); let h = "";
    if (typeof amdEFS === "function" && amdEFS(A.data) >= 0) h += "<div class='card'>This is an AMD board. AMD CPU microcode lives inside the PSP/AGESA area and isn't listed here; check CPU support by the AGESA version (AMD PSP tab).</div>";
    if (!M.length) return h + "<div class='card'>No Intel microcode updates were found in this image" + (A.bios ? "" : " (no BIOS region found)") + ".</div>";
    const families = [...new Set(M.map((m) => m.name || "CPUID " + m.cpuid))];
    h += "<div class='card'><b>" + M.length + " microcode update(s)</b> for: " + families.map(E).join(", ") + (M.some((m) => !m.ok) ? " " + BP.badge("FAIL", "checksum errors") : "") + "</div>";
    h += BP.table(["CPUID", "CPU family", "Revision", "Date", "Size", "Offset", "Check"], M.map((m) => BP.row(["<span class=mono>" + m.cpuid + "</span>", E(m.name || "—"), "<span class=mono>" + hx(m.rev) + "</span>", m.date, human(m.size), "<span class=mono>" + hx(m.off, 8) + "</span>", m.ok ? BP.badge("PASS", "OK") : BP.badge("FAIL", "BAD")])));
    if (fit && fit.fit) h += "<div class=note>FIT lists " + fit.fit.entries.filter((x) => x.type === 1).length + " microcode pointer(s). The CPU loads microcode from the FIT before the BIOS runs.</div>";
    const opts = Object.entries(CPUIDS).map(([k, v]) => "<option value='" + k + "'>" + E(v) + "</option>").join("");
    h += "<div class='card'><b>Does this BIOS support my CPU?</b> <span class=sub>Type the CPUID (CPU-Z \"Family/Model/Stepping\" as hex, e.g. 906EA) or pick a family.</span><div style='margin-top:6px'><input class=inp id='bp-cpuq' list='bp-cpul' placeholder='906EA' size='14'> <datalist id='bp-cpul'>" + opts + "</datalist><button onclick='BP.cpuCheck()'>Check</button></div><div id='bp-cpuout'></div></div>";
    h += "<div class=note>A CPU whose CPUID is missing here usually gives no POST, or random hangs, after a CPU swap. Update the BIOS to a version that adds it.</div>";
    return h;
  }
  BP.cpuCheck = function () {
    let q = (document.getElementById("bp-cpuq").value || "").trim().toUpperCase().replace(/^0X/, ""); const M = microcodes(CUR); const el = document.getElementById("bp-cpuout");
    if (!/^[0-9A-F]{4,6}$/.test(q)) { const hit = Object.entries(CPUIDS).find(([, v]) => v.toUpperCase().includes(q)); if (hit) q = hit[0]; }
    const m = M.filter((x) => x.cpuid === q);
    el.innerHTML = m.length ? BP.badge("PASS", "SUPPORTED") + " Microcode for CPUID " + q + (CPUIDS[q] ? " (" + E(CPUIDS[q]) + ")" : "") + " is in this BIOS: revision " + hx(m[0].rev) + ", " + m[0].date + "."
      : BP.badge("FAIL", "NOT FOUND") + " No microcode for CPUID " + E(q) + (CPUIDS[q] ? " (" + E(CPUIDS[q]) + ")" : "") + " in this BIOS. The CPU may not start with this BIOS.";
  };
  BP.microcodes = (A) => BP.get(A, "ucode", microcodes);

  // Expected ME/CSME version for a board, inferred from the CPU platform. Used when the ME region
  // is cleared or unreadable so the user still knows which stock ME to flash. The CPU microcode CPUID
  // is the most reliable signal (it's in the BIOS even when the ME is wiped); model/filename is a fallback.
  // Direct, unambiguous CPUID → ME/CSME version. Preferred over name keywords, because a CPUID like
  // 806EA covers both "Kaby Lake R" (would read CSME 11) and the 8th-gen "Coffee Lake U" it actually is (CSME 12).
  const ME_BY_CPUID = {
    "206A7": "ME 7.x", "306A9": "ME 8.x", "306C3": "ME 9.x", "40651": "ME 9.x", "40661": "ME 9.x", "306D4": "ME 10.x", "40671": "ME 10.x",
    "406E3": "CSME 11.x", "506E3": "CSME 11.x", "806E9": "CSME 11.x", "906E9": "CSME 11.x",
    "806EA": "CSME 12.x", "906EA": "CSME 12.x", "906EB": "CSME 12.x", "906EC": "CSME 12.x", "906ED": "CSME 12.x", "806EB": "CSME 12.x",
    "806EC": "CSME 12.x or 14.x", "A0652": "CSME 14.x", "A0653": "CSME 14.x", "A0655": "CSME 14.x", "A0660": "CSME 14.x", "A0661": "CSME 14.x",
    "706E5": "CSME 13.x", "806C1": "CSME 15.x", "806C2": "CSME 15.x", "806D1": "CSME 15.x", "A0671": "CSME 15.x",
    "906A3": "CSME 16.x", "906A4": "CSME 16.x", "90672": "CSME 16.x", "90675": "CSME 16.x",
    "B0671": "CSME 16.x", "B06A2": "CSME 16.x", "B06A3": "CSME 16.x", "B06F2": "CSME 16.x", "B06F5": "CSME 16.x",
    "A06A4": "CSME 18.x", "B06D1": "CSME 18.x", "B0654": "CSME 18.x",
    "506C9": "CSTXE 3.x", "506CA": "CSTXE 3.x", "706A1": "CSME 13.x (SoC)", "706A8": "CSME 13.x (SoC)", "906C0": "CSME 14.x (SoC)", "B06E0": "CSME 16.x (SoC)",
    "30678": "TXE 1.x", "406C3": "TXE 2.x", "406C4": "TXE 2.x",
  };
  const ME_BY_PLAT = [
    [/Sandy Bridge/i, "ME 7.x"], [/Ivy Bridge/i, "ME 8.x"], [/Haswell/i, "ME 9.x"], [/Broadwell/i, "ME 10.x"],
    [/Coffee Lake|Whiskey/i, "CSME 12.x"], [/Skylake/i, "CSME 11.x"], [/Kaby Lake/i, "CSME 11.x"],
    [/Ice Lake/i, "CSME 13.x"], [/Comet Lake/i, "CSME 14.x"], [/Tiger Lake|Rocket Lake/i, "CSME 15.x"],
    [/Alder Lake(?!-N)|Raptor Lake/i, "CSME 16.x"], [/Meteor Lake|Arrow Lake|Lunar Lake/i, "CSME 18.x"],
    [/Apollo Lake/i, "CSTXE 3.x"], [/Gemini Lake/i, "CSME 13.x (SoC)"], [/Jasper Lake|Alder Lake-N/i, "CSME 14.x (SoC)"],
    [/Bay Trail/i, "TXE 1.x"], [/Braswell|Cherry Trail/i, "TXE 2.x"], [/Westmere|1st gen/i, "ME 6.x"],
  ];
  // Common laptop model prefixes → platform, for when no microcode is present (e.g. a bare ME region).
  const MODEL_PLAT = [
    [/precision\s*7(5|6)4\d|zbook.*g6|elitebook.*g6|latitude.*5\d00|thinkpad.*(p5\d|t490|t590|x390)/i, "Coffee Lake"],
    [/elitebook.*g5|latitude.*5\d90|thinkpad.*(t480|t580|x280|l480)/i, "Coffee Lake"],
    [/elitebook.*g7|thinkpad.*(t14|t15|x13|l14).*gen\s*1|latitude.*5\d10/i, "Comet Lake"],
    [/elitebook.*g3|g4|latitude.*\d\d70|thinkpad.*(t460|t470|x260|x270)/i, "Skylake"],
  ];
  function expectedME(A) {
    const M = BP.get(A, "ucode", microcodes) || [];
    for (const m of M) if (ME_BY_CPUID[m.cpuid]) return { me: ME_BY_CPUID[m.cpuid], platform: m.name || ("CPUID " + m.cpuid), source: "CPU microcode (CPUID " + m.cpuid + ")" };
    for (const m of M) if (m.name) for (const [re, me] of ME_BY_PLAT) if (re.test(m.name)) return { me, platform: m.name, source: "CPU microcode (CPUID " + m.cpuid + ")" };
    const hay = ((A.name || "") + " " + ((A.bios && A.bios.detail) || "")).toString();
    for (const [re, plat] of MODEL_PLAT) if (re.test(hay)) { const pm = ME_BY_PLAT.find(([r]) => r.test(plat)); if (pm) return { me: pm[1], platform: plat, source: "model/filename" }; }
    for (const [re, me] of ME_BY_PLAT) if (re.test(hay)) return { me, platform: (hay.match(re) || [])[0], source: "model/filename" };
    return null;
  }
  BP.expectedME = (A) => expectedME(A);
  // Map an expected-ME label ("CSME 12.x", "ME 9.x", "CSME 12.x or 14.x") to the family prefixes used in the
  // MEGA library (CSME12, ME9, TXE1…) so we can offer a direct download of the matching stock ME.
  function meLinkKeys(meStr) {
    const keys = []; const re = /\b(CSTXE|CSME|CSSPS|SPS|TXE|ME)\s*(\d+)/gi; let m;
    while ((m = re.exec(meStr || ""))) keys.push((m[1] + m[2]).toUpperCase());
    return keys;
  }
  // Matching stock-ME files from the bundled MEGA link map (window.ME_LINKS). Prefer clean RGN images over
  // EXTR (pulled from an OEM dump), newest version first, one row per SKU, capped so the list stays usable.
  BP.meLinks = function (meStr) {
    const L = (typeof window !== "undefined" && window.ME_LINKS) || []; if (!L.length) return [];
    const keys = meLinkKeys(meStr); if (!keys.length) return [];
    const norm = (f) => (f || "").replace(/\./g, "").toUpperCase();
    let hits = L.filter((e) => keys.some((k) => (e.f || "").toUpperCase().split(".")[0] === k));
    const rank = (t) => /^RGN/i.test(t) ? 0 : 1; const vkey = (v) => (v || "").split(".").map((n) => (+n || 0).toString().padStart(5, "0")).join(".");
    hits.sort((a, b) => rank(a.t) - rank(b.t) || (a.s || "").localeCompare(b.s || "") || vkey(b.v).localeCompare(vkey(a.v)));
    const seen = new Set(), out = [];
    for (const e of hits) { const id = (e.f || "") + "|" + (e.s || "") + "|" + (e.t || ""); if (seen.has(id)) continue; seen.add(id); out.push(e); if (out.length >= 10) break; }
    return out;
  };
  BP.meLinksHtml = function (meStr) {
    const a = BP.meLinks(meStr); if (!a.length) return "";
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const rows = a.map((e) => "<div style='margin:3px 0'><a href='" + esc(e.l) + "' target='_blank' rel='noopener noreferrer'>⬇ " + esc(e.f) + " " + esc(e.s) + " v" + esc(e.v) + " (" + esc(e.t) + ")</a></div>").join("");
    return "<div style='margin-top:8px'><b>Download a stock ME from the library</b> <span class=sub>(pick the SKU that matches your board — H/LP, Consumer/Corporate; RGN is a clean Intel image)</span>" + rows + "</div>";
  };

  // ===================================================================
  // ME Analyzer — version, generation, SKU/variant, RGN-vs-EXTR / configured state, health flags, and a
  // latest-version check against the MEGA library (window.ME_LINKS). Runs on any ME: in a full dump, a
  // standalone ME region file, or a candidate ME you are about to Replace/Insert.
  // ===================================================================
  const vArr = (s) => (s || "").split(".").map((n) => (+n || 0));
  const vCmp = (a, b) => { for (let i = 0; i < 4; i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; };
  function meGen(m) { const mj = m.version ? m.version[0] : 0; if (/SPS/i.test(m.family)) return mj>=4?"CSSPS":"SPS"; if (/TXE\/ME/.test(m.family)) return "Unknown"; return /TXE/i.test(m.family || "") ? (mj >= 3 ? "CSTXE" : "TXE") : (mj >= 11 ? "CSME" : "ME"); }
  // Library files on the SAME ME line (same generation + major, and minor for ME/CSME/CSTXE), each checked
  // against this board: SKU (Consumer/Corporate/Slim) and platform (H/LP) must match, and the file's real data
  // must fit the board's ME region. Size + SKU come from window.ME_LINKS_META (read from the files themselves).
  // Only compatible files are offered; the best match is marked; "Update available" only points at a
  // compatible file. ctx = { sku: meSkuGuess() result, region: ME region size in bytes or null }.
  const SKU_WORD = { COR: "Corporate", CON: "Consumer", SLM: "Slim" };
  function linkFacts(e) {
    const M = (typeof window !== "undefined" && window.ME_LINKS_META) || {}; const m = M[e.n] || null;
    const parts = (e.s || "").split("_");
    const k = (m && m.k) || (["COR", "CON", "SLM"].indexOf(parts[0]) >= 0 ? parts[0] : null);
    const p = (m && m.p) || (parts.indexOf("H") >= 0 ? "H" : parts.indexOf("LP") >= 0 ? "LP" : null);
    return { k, p, used: m ? (m.u || m.b) : null, bytes: m ? m.b : null, exact: !!(m && m.src === "fw") };
  }
  BP.meLinkCheck = function (e, ctx) {
    ctx = ctx || {}; const f = linkFacts(e); const sku = ctx.sku && !ctx.sku.loose ? ctx.sku : null; const why = [];
    let bad = false, unsure = false;
    if (sku && f.k && f.k !== sku.token) { bad = true; why.push((SKU_WORD[f.k] || f.k) + " SKU, board is " + (SKU_WORD[sku.token] || sku.token)); }
    else if (sku && !f.k) { unsure = true; why.push("SKU unknown"); }
    else if (!sku) unsure = true;
    if (sku && sku.plat && f.p && f.p !== sku.plat) { bad = true; why.push("PCH-" + f.p + ", board is PCH-" + sku.plat); }
    else if (sku && sku.plat && !f.p) { unsure = true; why.push("H/LP unknown"); }
    else if (sku && !sku.plat && f.p) { unsure = true; why.push("PCH-" + f.p + " image — confirm your board is PCH-" + f.p); }
    if (ctx.region) {
      if (f.used == null) { unsure = true; why.push("size not checked"); }
      else if (f.used > ctx.region && !f.exact) { unsure = true; why.push("file is " + (typeof human === "function" ? human(f.used) : f.used + " B") + ", bigger than the " + (typeof human === "function" ? human(ctx.region) : ctx.region + " B") + " region — usable only if the extra is empty padding (Replace checks this)"); }
      else if (f.used > ctx.region) { bad = true; why.push((typeof human === "function" ? human(f.used) : f.used + " B") + " of data, region is " + (typeof human === "function" ? human(ctx.region) : ctx.region + " B")); }
    }
    if (!f.exact || !ctx.region || !sku || !sku.fw || !sku.plat || f.bytes>ctx.region || e.t!=="RGN") {
      unsure=true; why.push("verify file, region size and platform independently");
    }
    return { ok: !bad, sure: !bad && !unsure, why, facts: f };
  };
  BP.meLatest = function (gen, mj, mn, v, ctx) {
    const L = (typeof window !== "undefined" && window.ME_LINKS) || []; if (!L.length) return null;
    if (typeof ctx === "string" || ctx == null) ctx = { sku: ctx ? { token: ctx.slice(0, 3), loose: false } : null, region: null };
    const line = L.filter(e => {
      const label=/^([A-Z]+)([0-9]+)(?:[.]([0-9]+))?$/.exec(e.f||"");
      const parts=vArr(e.v);
      return label && label[1]===gen && +label[2]===mj &&
        (label[3]==null || +label[3]===mn) && parts.length===4 &&
        parts.every(Number.isInteger) && parts[0]===mj && parts[1]===mn;
    });
    if (!line.length) return { none: true };
    const rank = (t) => /^RGN/i.test(t) ? 0 : 1;
    const seen = new Set(), all = [];
    for (const e of line.slice().sort((a, b) => vCmp(vArr(b.v), vArr(a.v)) || rank(a.t) - rank(b.t))) {
      const id = e.f + "|" + e.s + "|" + e.t; if (seen.has(id)) continue; seen.add(id);
      all.push(Object.assign({}, e, { chk: BP.meLinkCheck(e, ctx) }));
    }
    // Compatible first (verified before unsure), then newest, RGN before EXTR.
    // The same image can sit in the library under two names (e.g. COx and CON_H_X): keep one.
    const dupKey = (e) => e.v + "|" + e.chk.facts.used + "|" + e.chk.facts.k + "|" + e.chk.facts.p + "|" + e.t;
    const gseen = new Set();
    const good = all.filter((e) => e.chk.ok && e.chk.facts.used != null ? (gseen.has(dupKey(e)) ? false : (gseen.add(dupKey(e)), true)) : e.chk.ok).sort((a, b) => (b.chk.sure - a.chk.sure) || vCmp(vArr(b.v), vArr(a.v)) || rank(a.t) - rank(b.t));
    const wrong = all.filter((e) => !e.chk.ok);
    const best = good.find((e) => e.chk.sure) || null;
    const ref = best;
    const c = ref ? vCmp(vArr(ref.v), v) : 0;
    return { newestVer: ref ? ref.v : null, newer: !!ref && c > 0, current: !!ref && c <= 0, best, links: good.slice(0, 8), wrong, lineTotal: all.length, region: ctx.region, sku: ctx.sku };
  };
  BP.meAnalyzer = function (A) {
    const m = A && A.me; if (!m || !m.version) return null;
    const v = m.version, mj = v[0], mn = v[1], gen = meGen(m);
    let sku = null; try { if (typeof meSkuGuess === "function") sku = meSkuGuess(A); } catch (e) { }
    let configured = null, mfs = null; try { if (typeof mfsState === "function") { const r = mfsState(A.data, m, A.meBase || 0); mfs = r[0]; configured = r[1]; } } catch (e) { }
    const health = [];
    if (m.cleared) health.push({ lvl: "bad", t: "ME region is cleared/blank — no firmware present" });
    else if (m.fptBroken) health.push({ lvl: "bad", t: "Partition table ($FPT) is damaged — corrupted" });
    else if (m.fptOff == null) health.push({ lvl: "bad", t: "No $FPT partition table — not a standard ME region" });
    else {
      if (m.checksumOk === false) health.push({ lvl: "bad", t: "$FPT checksum is wrong (repairable on Repair / Unlock)" });
      if (m.checksumOk === true) health.push({ lvl: "ok", t: "$FPT checksum valid" });
      if (!m.entries.some((e) => (e.name === "FTPR" || e.name === "NFTP") && e.valid)) health.push({ lvl: "warn", t: "Main code partition (FTPR/NFTP) not listed in this $FPT" });
    }
    // RGN (clean Intel region) vs EXTR (extracted from a working machine) — a heuristic from the MFS fill.
    let origin = null;
    if (configured != null) {
      if (configured < 0.02) origin = { type: "RGN", t: "Clean / unconfigured (MFS near-blank) — looks like a stock region (RGN) or a freshly cleaned ME. The board sets it up on first boot." };
      else if (configured < 0.3) origin = { type: "mixed", t: "Lightly configured — a clean Configured region." };
      else { origin = { type: "EXTR", t: "Configured with board data (MFS ~" + Math.round(configured * 100) + "% full) — looks EXTRACTED from a working machine. Clean the ME data before reusing it on another board." }; health.push({ lvl: "warn", t: "Carries another board's ME data — clean before reuse (Repair / Unlock → Clean ME data)" }); }
    }
    let region = null; try { const rr = (A.ifd && A.ifd.valid && typeof ifdRegion === "function") ? ifdRegion(A.ifd, "ME") : null; if (rr) region = rr.size; } catch (e) { }
    const latest = BP.meLatest(gen, mj, mn, v, { sku, region });
    return { gen, mj, mn, verStr: m.versionStr, buildDate: m.buildDate, family: m.family, sku, mfs, origin, health, latest };
  };
  BP.meAnalyzerHtml = function (A, opts) {
    const r = BP.meAnalyzer(A); if (!r) return "";
    opts = opts || {};
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const row = (k, val) => "<div style='margin:2px 0'><span class='k' style='display:inline-block;min-width:130px'>" + k + "</span> " + val + "</div>";
    const hb = (h) => "<span class='badge " + (h.lvl === "bad" ? "FAIL" : h.lvl === "warn" ? "WARN" : h.lvl === "ok" ? "PASS" : "INFO") + "'>" + (h.lvl === "bad" ? "✕" : h.lvl === "warn" ? "!" : "✓") + "</span> " + esc(h.t);
    let h = "<div class='card' style='border-inline-start:5px solid #0891b2;background:rgba(8,145,178,.10)'><div style='font-size:15px;font-weight:700'>ME Analyzer</div>";
    h += row("Version", "<b>" + esc(r.gen) + " " + esc(r.verStr) + "</b>" + (r.buildDate ? " <span class=sub>· built " + esc(r.buildDate) + "</span>" : ""));
    h += row("Generation", esc(r.gen) + " " + r.mj + "." + r.mn);
    if (r.sku) h += row("Variant (SKU)", esc(r.sku.label) + " <span class=sub>— " + esc(r.sku.why) + "</span>");
    if (r.origin) h += row("Origin", (r.origin.type === "RGN" ? "<b>Stock region (RGN)</b> — " : r.origin.type === "EXTR" ? "<b>Extracted (EXTR)</b> — " : "") + esc(r.origin.t));
    if (r.mfs) h += row("ME data state", esc(r.mfs));
    h += row("Health", r.health.length ? r.health.map(hb).join("<br>") : "<span class='badge PASS'>✓</span> No problems found");
    // latest-version check — only against library files that fit this board (SKU, platform, region size)
    if (r.latest && !r.latest.none) {
      const L = r.latest, skuTxt = r.sku && !r.sku.loose ? r.sku.label : null;
      const sz = (n) => (typeof human === "function" ? human(n) : n + " B");
      const fitTxt = (skuTxt ? skuTxt : "this board") + (L.region ? " in a " + sz(L.region) + " ME region" : "");
      const linkRow = (e, star) => { const f = e.chk.facts; const flag = e.chk.sure ? "" : " <span class='badge WARN'>check</span> <span class=sub>" + esc(e.chk.why.join("; ") || "SKU not confirmed") + "</span>";
        return "<div style='margin:3px 0'>" + (star ? "<span class='badge PASS'>Metadata match</span> " : "") + "<a href='" + esc(e.l) + "' target='_blank' rel='noopener noreferrer'>⬇ " + esc(e.f) + " " + esc(e.s) + " v" + esc(e.v) + " (" + esc(e.t) + ")</a>" + (f.used ? " <span class=sub>" + sz(f.used) + "</span>" : "") + flag + "</div>"; };
      if (L.newestVer && L.newer) h += "<div style='margin-top:8px' class='warnbox'><b>Newer candidate:</b> the library lists a newer candidate for " + esc(fitTxt) + " — <b>v" + esc(L.newestVer) + "</b> (you have v" + esc(r.verStr) + ")." + (L.best ? "" : " It couldn't be fully confirmed (see the note next to it) — check before flashing.") + " Download below.</div>";
      else if (L.newestVer) h += "<div style='margin-top:8px'><span class='badge PASS'>✓</span> No newer metadata match found for " + esc(fitTxt) + " (newest there is v" + esc(L.newestVer) + ").</div>";
      if (L.links.length) {
        h += "<div style='margin-top:6px'><b>ME download candidates — verify with OEM before use</b> <span class=sub>(" + esc(skuTxt ? "SKU " + skuTxt : "SKU not readable — confirm H/LP and COR/CON") + (L.region ? ", fits " + sz(L.region) : "") + "; RGN = clean Intel image)</span>";
        h += L.links.map((e) => linkRow(e, L.best && e === L.best)).join("") + "</div>";
      } else {
        h += "<div style='margin-top:8px' class='warnbox'><b>No compatible stock ME in the library.</b> None of the " + L.lineTotal + " " + esc(r.gen + " " + r.mj + "." + r.mn) + " images fits " + esc(fitTxt) + ". Don't flash a different SKU or a bigger image — it won't fit or won't boot. Instead: clean and reuse this board's own ME (Repair / Unlock → Clean ME data), take the ME region from a donor dump of the same model, or rebuild it with Intel FIT set to this region size." + (typeof meFixHtml === "function" ? meFixHtml(A, { latest: L }) : "") + "</div>";
      }
      if (L.links.length && typeof meFixHtml === "function") h += "<details style='margin-top:6px'><summary><b>How to replace the ME with the right file — step by step</b></summary>" + meFixHtml(A, { latest: L, noTitle: true }) + "</details>";
      if (L.wrong.length) {
        h += "<details style='margin-top:6px'><summary class=sub>" + L.wrong.length + " other " + esc(r.gen + " " + r.mj + "." + r.mn) + " image" + (L.wrong.length > 1 ? "s" : "") + " hidden — wrong SKU/platform or too big for this board</summary>";
        h += L.wrong.map((e) => "<div style='margin:3px 0'><span class='badge FAIL'>✕ won't work</span> " + esc(e.f) + " " + esc(e.s) + " v" + esc(e.v) + " (" + esc(e.t) + ") <span class=sub>— " + esc(e.chk.why.join("; ")) + "</span></div>").join("") + "</details>";
      }
    }
    if (opts.insert && A.meFile) h += "<div style='margin-top:10px'><button onclick='BP.insertMeIntoBios()'>Insert this ME into a BIOS…</button> <span class=sub>pick a full dump of the same board to place this ME region into.</span><div id='bp-me-insert-out' style='margin-top:8px'></div></div>";
    h += "</div>";
    return h;
  };
  // Pick an ME region file from the dedicated drop area and load it as the current image, so the analyzer
  // runs on it and (when it is a bare ME) the Insert button appears.
  BP.pickMeFile = async function () {
    const picks = await BP.pick(false); if (!picks.length) return;
    await BP.loadBytes(new Uint8Array(picks[0].buf), picks[0].name);
  };
  // Place the loaded standalone ME region file into a full BIOS dump the user picks. The incoming full
  // dump is analysed BEFORE anything is written (valid descriptor + ME region, size fit, same generation,
  // SKU match), the user sees old-vs-new, mismatches warn or block, and the $FPT checksum is re-fixed.
  BP.insertMeIntoBios = async function () {
    const out = document.getElementById("bp-me-insert-out");
    const say = (h) => { if (out) out.innerHTML = h; };
    const SZ = (n) => (n % 1048576 === 0 ? (n / 1048576) + " MB" : (n / 1024).toFixed(0) + " KB");
    const me = (typeof CUR !== "undefined") ? CUR : null; // the loaded ME region file
    if (!me || !me.me || me.me.fptOff == null) { say("<b>No ME region is loaded.</b> Drop an ME region file first." + (typeof stepsHtml === "function" ? stepsHtml(["Click \"Choose an ME region file…\" on Regions & ME (or drop the ME .bin on the page).","Check ME Analyzer shows the right version and SKU for your board.","Press \"Insert this ME into a BIOS…\" and pick the board's full chip dump."], true) : "")); return; }
    const picks = await BP.pick(false); if (!picks.length) return;
    say("<span class=sub>Analysing the picked dump…</span>");
    let tgt; try { tgt = await analyze(picks[0].name, picks[0].buf); } catch (e) { say("<b>Could not read that file.</b>" + (typeof stepsHtml === "function" ? stepsHtml("not-full-dump", true) : "")); return; }
    if (!(tgt.ifd && tgt.ifd.valid)) { say("<b>Refused:</b> \"" + E(tgt.name) + "\" has no flash descriptor — it is not a full dump with an ME region. Pick a complete BIOS/SPI dump." + (typeof stepsHtml === "function" ? stepsHtml("not-full-dump", true) : "")); return; }
    const reg = ifdRegion(tgt.ifd, "ME");
    if (!reg) { say("<b>Refused:</b> that dump has no ME region in its descriptor." + (typeof stepsHtml === "function" ? stepsHtml("no-me-region", true) : "")); return; }
    if (reg.end>tgt.data.length || !validMePair(tgt,me)) {
      say("<b>Blocked.</b> Check target and source versions, branch, SKU and source table integrity. Repair checksum separately or use the OEM rebuild workflow.");return;
    }
    const srcLen = me.data.length;
    if (srcLen > reg.size) { say("<div class='warnbox'><b>Refused:</b> the ME region file (" + SZ(srcLen) + ") is larger than the target's ME region (" + SZ(reg.size) + "). Wrong board / layout." + (typeof meFixHtml === "function" ? meFixHtml(tgt) : "") + "</div>"); return; }
    const log = [], warn = [];
    const a = me.me, b = tgt.me;
    if (b && b.version && a.version && a.version[0] !== b.version[0]) { say("<b>Blocked:</b> the loaded ME is " + E(a.family + " v" + a.versionStr) + " but the target board runs " + E(b.family + " v" + b.versionStr) + ". A different ME generation will not boot on that chipset. Pick a dump from a board that uses " + E(a.family) + "." + (typeof stepsHtml === "function" ? stepsHtml("wrong-generation", true) : "")); return; }
    if (b && b.version && a.version && a.versionStr !== b.versionStr) log.push("Target board had " + a.family + " v" + b.versionStr + "; you are writing v" + a.versionStr + " (same generation).");
    let skuBlock = null;
    try {
      const sa = meSkuGuess(me), sb = meSkuGuess(tgt);
      const diff = sa && sb && (sa.token !== sb.token || (sa.plat && sb.plat && sa.plat !== sb.plat));
      if (diff && sa.fw && sb.fw) skuBlock = "the ME you are inserting is " + sa.label + " firmware, but the target board runs " + sb.label + ". Consumer, Corporate and Slim images (and PCH-H vs PCH-LP) are not interchangeable — the ME can hang and the board may not boot. Use a " + sb.label + " image of the same line.";
      else if (diff) warn.push("SKU differs — the ME you are inserting looks " + sa.label + ", but the target board looks " + sb.label + ". A wrong SKU can hang the ME. Only continue if you are sure.");
      else if (!(sa && sa.fw && sb && sb.fw)) warn.push("The SKU (Consumer/Corporate, H/LP) could not be read from both firmwares, so it was not checked. Make sure they match before flashing.");
    } catch (e) { }
    if (skuBlock) { say("<div class='warnbox'><b>Blocked — wrong ME type:</b> " + E(skuBlock) + (typeof meFixHtml === "function" ? meFixHtml(tgt) : "") + "</div>"); return; }
    try { const [, fr] = mfsState(me.data, a, 0); if (fr && fr > 0.25) warn.push("The ME region you are inserting is Initialized (carries ~" + Math.round(fr * 100) + "% board data). Run Repair / Unlock → Clean ME data on the result before flashing, or it may fault on another board."); } catch (e) { }
    // Write: copy the ME file bytes into the target's ME region (pad the tail with 0xFF if the file is shorter).
    const d = tgt.data.slice();
    for (let i = 0; i < reg.size; i++) d[reg.base + i] = i < srcLen ? me.data[i] : 0xFF;
    if (!checkedRegion(tgt.data,d,reg.base,reg.end) || parseME(d.subarray(reg.base,reg.end)).checksumOk!==true) {
      say("Blocked: assembled ME failed recheck.");return;
    }
    warn.push("Table checks cannot verify OEM configuration, signatures or rollback policy. Review this candidate before programming.");
    const { runs, html } = changedTable(tgt.data, d);
    let h = "<div class='card'><b>Insert ME → " + E(tgt.name) + "</b>";
    h += "<div class=sub style='margin-top:4px'>ME inserted: <b>" + E((a.family || "ME") + " v" + a.versionStr) + "</b> into the " + SZ(reg.size) + " ME region at " + hx(reg.base) + ".</div>";
    for (const l of log) h += "<div class=sub>" + E(l) + "</div>";
    for (const w of warn) h += "<div class='warnbox' style='margin-top:6px'>⚠ " + E(w) + "</div>";
    if (runs.length) { h += html; const base = (tgt.name || "dump").replace(/\.[^.]+$/, ""); const msg = await saveFile(d, base + ".me-inserted.bin"); h += "<div class=note style='margin-top:8px'>Saved a new file — " + E(msg) + ". The picked dump is unchanged; verify before flashing.</div>"; }
    else h += "<div class=note style='margin-top:8px'><b>No change — the target already holds this exact ME. No file saved.</b></div>";
    h += "</div>";
    say(h);
  };

  // =====================================================================
  // NVRAM: VSS and AMI NVAR stores, browser, compact, safe reset
  // =====================================================================
  const VSS_GUIDS = { "DDCF3616-3275-4164-98B6-FE85707FFE7D": "VSS", "AAF32C78-947B-439A-A180-2E144EC37792": "VSS (authenticated)" };
  function guidBytes(g) { const h = g.replace(/-/g, ""); const b = h.match(/../g).map((x) => parseInt(x, 16)); return [b[3], b[2], b[1], b[0], b[5], b[4], b[7], b[6]].concat(b.slice(8)); }
  function readName16(d, o, max) { let s = ""; for (let k = 0; k < max; k += 2) { const c = u16(d, o + k); if (!c) break; s += String.fromCharCode(c); } return s; }
  function parseVssStore(d, hdr, dataStart, size, kind) {
    const st = { kind, hdr, dataStart, size, end: Math.min(hdr + size, d.length), vars: [], freeAt: 0 };
    let o = (dataStart + 3) & ~3, guard = 0;
    while (o + 0x20 < st.end && guard++ < 20000) {
      if (u16(d, o) !== 0x55AA) break;
      const state = d[o + 2], attr = u32(d, o + 4); let auth = false, ns = u32(d, o + 8), ds = u32(d, o + 12), gOff = o + 16, nOff = o + 0x20;
      const plaus = (ns, ds, nOff) => ns >= 2 && ns <= 1024 && !(ns & 1) && ds < size && nOff + ns + ds <= st.end && d[nOff] >= 0x20 && d[nOff] < 0x7F && d[nOff + 1] === 0;
      if (!plaus(ns, ds, nOff)) { auth = true; ns = u32(d, o + 0x24); ds = u32(d, o + 0x28); gOff = o + 0x2C; nOff = o + 0x3C; if (!plaus(ns, ds, nOff)) break; }
      const name = readName16(d, nOff, ns); const dataOff = nOff + ns;
      const valid = (state & 0xC0) === 0 && (state & 0x02) !== 0;
      st.vars.push({ store: st, fmt: "VSS", off: o, hlen: nOff - o, name, guid: guid(d, gOff), attr, state, valid, deleted: (state & 0x02) === 0, dataOff, dataLen: ds, len: dataOff + ds - o, auth });
      o = (dataOff + ds + 3) & ~3;
    }
    st.freeAt = o; return st;
  }
  function parseNvarRun(d, start, end) {
    const st = { kind: "AMI NVAR", hdr: start, dataStart: start, size: 0, end, vars: [], freeAt: start }; let o = start, guard = 0;
    while (o + 11 < end && guard++ < 20000 && ascii(d, o, 4) === "NVAR") {
      const size = u16(d, o + 4), attr = d[o + 9]; if (size < 11 || o + size > end) break;
      if (!(attr & 0x08)) { // has a name
        let no = o + 10 + ((attr & 0x04) ? 16 : 1); let name = "";
        if (attr & 0x02) { while (no < o + size && d[no]) name += String.fromCharCode(d[no++]); } else name = readName16(d, no, Math.min(256, o + size - no));
        st.vars.push({ store: st, fmt: "NVAR", off: o, name, guid: (attr & 0x04) ? guid(d, o + 10) : "index " + d[o + 10], attr, state: attr, valid: (attr & 0x80) !== 0, deleted: !(attr & 0x80), dataOff: o, dataLen: size, len: size });
      }
      o += size;
    }
    st.freeAt = o; st.size = o - start; return st;
  }
  function nvramStores(A) {
    const d = A.data; const [s, e] = BP.biosRange(A); const stores = []; const sub = d.subarray(s, e);
    for (const [g, kind] of Object.entries(VSS_GUIDS)) for (const i of findAll(sub, guidBytes(g), 16)) {
      const o = s + i; const size = u32(d, o + 16); if (d[o + 20] !== 0x5A || d[o + 21] !== 0xFE || size < 0x100 || o + size > e) continue;
      stores.push(parseVssStore(d, o, o + 0x1C, size, kind));
    }
    for (const sig of ["$VSS", "$VS2"]) for (const i of findAll(sub, strPat(sig), 16)) {
      const o = s + i; const size = u32(d, o + 4); if (size < 0x100 || o + size > e || stores.some((x) => x.hdr <= o && o < x.end)) continue;
      stores.push(parseVssStore(d, o, o + 0x10, size, sig === "$VSS" ? "VSS (legacy $VSS)" : "VSS ($VS2)"));
    }
    // AMI NVAR: runs of consecutive NVAR entries
    let lastEnd = -1;
    for (const i of findAll(sub, strPat("NVAR"), 4000)) {
      const o = s + i; if (o < lastEnd) continue; const sz = u16(d, o + 4); if (sz < 11 || sz > 0x10000) continue;
      const st = parseNvarRun(d, o, e); if (st.vars.length) { stores.push(st); lastEnd = st.freeAt; }
    }
    for (const st of stores) {
      let free = 0; if (st.fmt !== "NVAR") { for (let k = st.freeAt; k < st.end && d[k] === 0xFF; k++) free++; }
      else { const fvEnd = Math.min(e, st.freeAt + 0x40000); for (let k = st.freeAt; k < fvEnd && d[k] === 0xFF; k++) free++; }
      st.free = free; st.used = st.freeAt - st.dataStart;
      st.pctUsed = st.kind === "AMI NVAR" ? 100 * st.used / Math.max(1, st.used + free) : 100 * (st.end - st.dataStart - free) / Math.max(1, st.end - st.dataStart);
    }
    return stores;
  }
  // What a "settings reset" keeps: identity, Windows key, Secure Boot keys, passwords (untouched)
  const KEEP_NAMES = new Set(["PK", "KEK", "db", "dbx", "dbt", "dbr", "PKDefault", "KEKDefault", "dbDefault", "dbxDefault", "dbtDefault", "AMITSESetup", "SecureBootSetup", "MokList", "MokListX"]);
  const KEEP_RE = /serial|uuid|mac|asset|smbios|dmi|oa3|msdm|productkey|mtm|svctag|servicetag|tag|sku|board|system|manufact|lenovo|dell|hp|toshiba|acer|asus|fsys|password|passwd|pwd|svp|supervisor|setuppw|syspw|hddpw|lock|tpm|ftpm|cpusetup|monotonic|gbe|lan/i;
  const keepVar = (v) => KEEP_NAMES.has(v.name) || KEEP_RE.test(v.name);
  BP.nvramStores = (A) => BP.get(A, "nvram", nvramStores);

  function nvramTab(A) {
    const S = BP.get(A, "nvram", nvramStores) || [];
    if (!S.length) return "<div class='card'>No NVRAM (settings) store was found in this image.</div>";
    let h = "<div class='card'><b>Settings stores (NVRAM)</b>" + BP.table(["Store", "Offset", "Variables", "Deleted entries", "Used"], S.map((st, i) => {
      const live = st.vars.filter((v) => v.valid).length, del = st.vars.length - live; const full = st.pctUsed > 90;
      return BP.row([E(st.kind), "<span class=mono>" + hx(st.hdr, 8) + "</span>", live, del, (full ? BP.badge("FAIL", st.pctUsed.toFixed(0) + "% full") : st.pctUsed.toFixed(0) + "%") + (full ? " <span class=sub>a full store causes boot loops and settings that don't save</span>" : "")]);
    }));
    h += "<div style='margin-top:10px'>" + BP.riskLegend() + BP.actList([
      BP.actRow("safe", "<button onclick='BP.nvCompact()'>Remove deleted entries</button>",
        "Reclaims space taken by deleted variables while keeping every current setting. Fixes a store that is full (which causes boot loops or settings that won't save). VSS stores only; on AMI NVAR stores use Reset instead."),
      BP.actRow("care", "<button class=warn onclick='BP.nvReset()'>Reset settings to defaults…</button>",
        "Deletes setup and boot variables so the BIOS rebuilds its defaults on the next start. Keeps identity (serial, UUID, MAC, asset tag), the Windows key, Secure Boot keys, TPM data and password variables untouched. Use it for boot loops or a black screen after a setup change."),
    ]) + "</div><pre id='bp-nvlog' hidden></pre></div>";
    const all = S.flatMap((st) => st.vars);
    h += "<div class='card'><div class=flex><b>Variables</b> <input class=inp id='bp-nvf' placeholder='filter by name' oninput='BP.nvFilter()' size='18'> <label class=sub><input type=checkbox id='bp-nvdel' onchange='BP.nvFilter()'> show deleted</label> <span class='sub right'>" + all.length + " entries</span></div><div id='bp-nvlist'></div><pre id='bp-nvhex' hidden></pre></div>";
    return h;
  }
  function nvList(A) {
    const S = BP.get(A, "nvram", nvramStores) || []; const all = S.flatMap((st) => st.vars);
    const f = ((document.getElementById("bp-nvf") || {}).value || "").toLowerCase(); const del = (document.getElementById("bp-nvdel") || {}).checked;
    const rows = []; all.forEach((v, i) => {
      if (!del && !v.valid) return; if (f && !v.name.toLowerCase().includes(f)) return; if (rows.length >= 400) return;
      rows.push(BP.row(["<a href='#' onclick='BP.nvHex(" + i + ");return false'>" + E(v.name || "(no name)") + "</a>", "<span class='mono sub'>" + E(String(v.guid).slice(0, 13)) + "</span>", E(v.store.kind), "<span class=mono>" + hx(v.off, 8) + "</span>", human(v.dataLen), v.valid ? (keepVar(v) ? BP.badge("INFO", "kept on reset") : BP.badge("PASS", "valid")) : BP.badge("WARN", "deleted")]));
    });
    const box = document.getElementById("bp-nvlist"); if (!box) return;
    box.innerHTML = BP.table(["Name", "GUID", "Store", "Offset", "Data", "State"], rows) + (rows.length >= 400 ? "<div class=note>First 400 shown; use the filter.</div>" : "");
  }
  BP.nvFilter = () => nvList(CUR);
  BP.nvHex = function (i) { const v = BP.get(CUR, "nvram", nvramStores).flatMap((st) => st.vars)[i]; const el = document.getElementById("bp-nvhex"); el.hidden = false; el.textContent = v.name + " (" + v.guid + ")\n" + hexdump(CUR.data, v.dataOff, Math.min(v.dataLen, 512)) + (v.dataLen > 512 ? "\n…" : ""); el.scrollIntoView({ behavior: "smooth", block: "nearest" }); };
  function compactStore(d, st, keepFn) {
    if (st.fmt === "NVAR" || st.kind === "AMI NVAR") return 0;
    const live = st.vars.filter((v) => v.valid && keepFn(v)).map((v) => d.slice(v.off, v.off + v.len));
    let o = (st.dataStart + 3) & ~3; const end = st.end; const removed = st.vars.filter((v) => v.valid && !keepFn(v)).length, purged = st.vars.filter((v) => !v.valid).length;
    for (let k = o; k < end; k++) d[k] = 0xFF;
    for (const b of live) { if (o + b.length > end) break; d.set(b, o); d[o + 2] = 0x3F; o = (o + b.length + 3) & ~3; }
    return keepFn.all ? purged : removed;
  }
  BP.nvCompact = async function () { const A = CUR; const d = A.data.slice(); let n = 0; const all = () => true; all.all = true; for (const st of BP.get(A, "nvram", nvramStores)) n += compactStore(d, st, all);
    const lg = document.getElementById("bp-nvlog"); lg.hidden = false; if (!n) { lg.textContent = "No deleted entries to remove (or only AMI NVAR stores, which are left as they are)."; return; }
    lg.textContent = "Removed " + n + " deleted entr" + (n === 1 ? "y" : "ies") + "; every valid setting is kept.\n" + await BP.save(d, BP.base(A) + ".nvram-compacted.bin"); };
  BP.nvReset = async function () {
    const A = CUR; const S = BP.get(A, "nvram", nvramStores); const lg = document.getElementById("bp-nvlog"); lg.hidden = false;
    if (!BP._nvArmed) { BP._nvArmed = true; const drop = S.flatMap((s) => s.vars).filter((v) => v.valid && !keepVar(v)); lg.textContent = "This will remove " + drop.length + " setting variables (" + drop.slice(0, 12).map((v) => v.name).join(", ") + (drop.length > 12 ? ", …" : "") + ") and keep " + S.flatMap((s) => s.vars).filter((v) => v.valid && keepVar(v)).length + " (identity, keys, passwords).\nPress \"Reset settings to defaults…\" again to make the file."; return; }
    BP._nvArmed = false; const d = A.data.slice(); let n = 0;
    for (const st of S) { if (st.kind === "AMI NVAR") { for (const v of st.vars) if (v.valid && !keepVar(v)) { d[v.off + 9] &= 0x7F; n++; } } else n += compactStore(d, st, keepVar); }
    lg.textContent = "Removed " + n + " setting variable(s) (deleted leftovers were cleaned out too). The BIOS rebuilds its default settings on the next start (the first start can take longer, and may show a 'settings reset' message).\n" + await BP.save(d, BP.base(A) + ".settings-reset.bin");
  };

  // =====================================================================
  // Vendor identity areas (Dell, HP, Lenovo, Acer) + restore into a new image
  // =====================================================================
  const ID_PATTERNS = [
    ["Dell", "Service tag", /^[0-9B-DF-HJ-NP-TV-Z]{7}$/, "DVAR"],
    ["HP", "Serial number", /\b(?:CND|5CD|5CG|CNU|2CE|MXL|CZC|8CG|CNF|4CE|5CB|CN[0-9]|2UA|MXQ|1H|3CG|8CC)[0-9A-Z]{7}\b/, null],
    ["HP", "Product number", /\b[0-9A-Z]{5,7}#[A-Z0-9]{3}\b/, null],
    ["Lenovo", "Machine type-model", /\b(?:20[A-Z0-9]{2}|21[A-Z0-9]{2}|8[0-3][A-Z0-9]{2})[A-Z0-9]{6}\b/, null],
    ["Lenovo", "Serial number", /\b(?:PF|PC|PB|PG|R9|MP|LR|S1|YD|R8|PW|PE|PH|PK|PL)[0-9A-Z]{6}\b/, null],
    ["Acer", "Serial number", /\bN[XHKRJ][A-Z0-9]{20}\b/, null],
    ["Acer", "SNID", /\b\d{11,12}\b/, "SNID"],
  ];
  // Universal identity: delegate to the main page's identityFields(), which already aggregates the GbE
  // MAC, SMBIOS tables, the AMI $DMI store, Apple Fsys, the MSDM key and vendor brand patterns. We keep
  // every field (MAC, UUID, serial, SKU, model, key) and tag each so the tab can show, copy, export and
  // (with ownership) edit it, and so checksums (GbE, Apple Fsys) can be fixed on write.
  function vendorIdentity(A) {
    let ids = []; try { ids = identityFields(A, A.data) || []; } catch (e) { ids = []; }
    const out = ids.map((f) => ({ vendor: f.group || "?", field: f.name, text: f.text, off: f.off, len: f.len, where: f.where, uuid: !!f.uuid, mac: !!f.mac, fsys: !!f.fsys, fsysOff: f.fsysOff, fsysSize: f.fsysSize, ro: !!f.ro, ph: !!f.ph, key: /MSDM|product key/i.test(f.name || "") }));
    out._brands = ids._brands || [];
    return out;
  }
  BP.vendorIdentity = (A) => BP.get(A, "vid", vendorIdentity);
  function maskKey(k) { k = k || ""; const p = k.split("-"); if (p.length === 5) return "•••••-•••••-•••••-•••••-" + p[4]; if (k.length < 8) return "•••••"; return k.slice(0, 3) + "…" + k.slice(-3); }
  BP.idCopy = function (btn) { try { navigator.clipboard.writeText(btn.getAttribute("data-v")); const o = btn.textContent; btn.textContent = "✓"; setTimeout(() => btn.textContent = o, 1000); } catch (e) { } };
  BP.idRevealKey = function (btn) { const tr = btn.closest("tr"); const s = tr && tr.querySelector(".id-keyval"); if (s) s.textContent = btn.getAttribute("data-k"); BP._keyRevealed = true; btn.remove(); };
  // Vendor-aware validation. Returns {bytes} to write, or {why} to refuse.
  function idValidate(f, v) {
    if (f.mac) { const m = v.trim().replace(/[-\s]/g, ":"); if (!/^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/.test(m)) return { why: "MAC must be 6 hex pairs, e.g. 00:1B:21:AA:BB:CC" }; return { bytes: m.split(":").map((x) => parseInt(x, 16)) }; }
    if (f.uuid) { const b = (typeof uuidBytes === "function") ? uuidBytes(v.trim()) : null; if (!b) return { why: "UUID must be 32 hex digits, e.g. 4C4C4544-0035-3010-8052-B4C04F563132" }; return { bytes: b }; }
    if (/[^\x20-\x7E]/.test(v)) return { why: "Plain ASCII only." };
    if (v.length > f.len) return { why: "This slot holds " + f.len + " characters; the new value has " + v.length + ". Use the maker's DMI tool for a longer value." };
    return { bytes: [...v.padEnd(f.len, " ")].map((c) => c.charCodeAt(0)) };
  }
  function gbeBankBaseFor(data, ifd, off) { try { const A2 = { data, ifd }; for (const b of gbeBanks(data, A2)) if (off >= b.base && off < b.base + 0x1000) return b.base; } catch (e) { } return null; }
  // After writing identity bytes, fix the checksums of any store we touched: Apple Fsys CRC32, GbE 0xBABA.
  function fixIdChecksums(d, touched) {
    const fsys = new Set(), gbe = new Set();
    for (const t of touched) { if (t && t.fsys && t.fsysOff != null) fsys.add(t.fsysOff + ":" + t.fsysSize); if (t && t.gbeBase != null) gbe.add(t.gbeBase); }
    for (const fk of fsys) { const a = fk.split(":").map(Number), o = a[0], sz = a[1]; const c = crc32(d, o, o + sz - 4); d[o + sz - 4] = c & 0xFF; d[o + sz - 3] = (c >>> 8) & 0xFF; d[o + sz - 2] = (c >>> 16) & 0xFF; d[o + sz - 1] = c >>> 24; }
    for (const b of gbe) if (typeof gbeFixCk === "function") gbeFixCk(d, b);
  }
  const PH_RE = /^(to be filled|default string|system serial|o\.e\.m|none|n\/a|0+|1234567890?|x+|\s*)$/i;
  // Restore patient identity into a new image at the same offsets; returns plan
  function identityPlan(P, dst) {
    const plan = [];
    for (const f of BP.vendorIdentity(P)) {
      if (f.ph || f.key || f.off + f.len > dst.length) continue; const cur = dst.subarray(f.off, f.off + f.len); const src = P.data.subarray(f.off, f.off + f.len);
      let same = true; for (let k = 0; k < f.len; k++) if (cur[k] !== src[k]) { same = false; break; }
      if (same) continue;
      const curTxt = f.uuid ? [...cur].map((x) => x.toString(16).padStart(2, "0")).join("") : ascii(dst, f.off, f.len);
      const blank = cur.every((x) => x === 0xFF) || cur.every((x) => x === 0) || cur.every((x) => x === 0x20);
      const looksLikeField = blank || PH_RE.test(curTxt.trim()) || (!f.uuid && /^[\x20-\x7E]+$/.test(curTxt) && curTxt.length === f.len);
      plan.push({ f, curTxt: blank ? "(empty)" : curTxt, safe: looksLikeField || f.uuid || f.mac });
    }
    return plan;
  }
  function idExtraNote(A, brands) {
    const n = [];
    if (brands.includes("Microsoft")) n.push(" Microsoft Surface keeps its serial in a secured store, not in this SPI flash.");
    try { const ap = (typeof appleInfo === "function") ? appleInfo(A.data, A.name) : null; if (ap && ap.t2) n.push(" On this T2-era Mac the identity lives in the T2 chip's own storage, not in this boot ROM."); } catch (e) { }
    // Two-chip board: if the descriptor's BIOS region is past the end of this file, the identity (which
    // lives in the BIOS region's NVRAM) is on the OTHER chip — tell the user to combine them.
    try { if (A.ifd && A.ifd.valid) { const b = A.ifd.regions.find((r) => r.used && r.name === "BIOS"); if (b && b.base >= A.size) n.push(" <b>The BIOS region is on the other chip of this two-chip board</b>, so the serial, model and NVRAM aren't in this file. Load the other chip on the <b>Two chips</b> tab to combine them, then read the identity from the merged image."); } } catch (e) { }
    return n.join("");
  }
  function identityTab(A) {
    const V = BP.vendorIdentity(A) || []; const brands = V._brands || [];
    const real = V.filter((f) => !f.ph);
    let h = "<div class='card'><b>Identity found in this dump</b> <span class=sub>LAN MAC, serial, service tag, model, SKU, UUID and the Windows key — from SMBIOS, the AMI $DMI store, the GbE region, Apple Fsys and the makers' own areas.</span>";
    if (real.length) {
      h += BP.table(["Source", "Field", "Value", "", "Where"], real.map((f) => {
        const val = f.key
          ? "<span class='mono id-keyval'>" + E(maskKey(f.text)) + "</span> <button class=sub onclick='BP.idRevealKey(this)' data-k=\"" + E(f.text) + "\">show</button>"
          : "<span class=mono>" + E(f.text) + "</span>";
        const copy = f.key ? "" : "<button class=sub onclick='BP.idCopy(this)' data-v=\"" + E(f.text) + "\">copy</button>";
        return BP.row([E(f.vendor), E(f.field), val, copy, "<span class=sub>" + E(f.where) + "</span>"]);
      }));
    } else {
      h += "<p class=sub>None found in a readable area of this dump." + (brands.length ? " The Secure Boot keys are signed by " + brands.join(" / ") + ", so this is likely a " + brands.join(" / ") + " board, but the serial/model isn't in plain text here — it may be in compressed firmware, the EC, or a separate EEPROM." : "") + "</p>";
    }
    // Export is always available — with values when found, otherwise a short report of what was
    // looked for and where, so the user always has something to keep or attach.
    h += "<div style='margin-top:8px'><button onclick=\"BP.idExport('txt')\">Export as .txt</button> <button onclick=\"BP.idExport('json')\">Export as .json</button> <span class=sub>" + (real.length ? "the Windows key is included only if you revealed it above" : "exports a short report of what was searched and where") + "</span></div>";
    h += "<div class=note>" + brandNote(brands) + idExtraNote(A, brands) + "</div></div>";
    // Edit (gated)
    const editable = real.filter((f) => !f.ro && !f.key);
    h += "<div class='card'><b>Edit this board's identity</b> <span class=sub>For restoring your own board's values after a board or chip swap. Writes a new file; the original is untouched, and the GbE and Apple Fsys checksums are fixed automatically.</span>";
    if (editable.length) {
      BP._idEditable = editable;
      // Size the box by the DISPLAYED value (a 6-byte MAC prints as 17 chars like 34:48:ED:26:E8:8D),
      // never by the raw byte length, so the full value is always visible.
      h += "<table><tr><th>Field</th><th>Value</th><th>Offset</th></tr>" + editable.map((f, i) => "<tr><td>" + E(f.vendor + " · " + f.field) + "</td><td><input class=inp id='bp-ide" + i + "' value=\"" + E(f.text) + "\" size='" + Math.min(44, Math.max((f.text || "").length, f.len || 12) + 3) + "'></td><td class='mono sub'>" + hx(f.off, 8) + " · " + f.len + "b</td></tr>").join("") + "</table>";
      h += "<div class=note style='margin-top:8px'><label style='display:flex;gap:7px;align-items:flex-start;cursor:pointer'><input type=checkbox id='bp-id-own' style='margin-top:3px'><span><b>I own this device or am authorised by the owner.</b> Required before any identity field is written. Don't copy another machine's identity onto this one.</span></label></div>";
      h += "<div style='margin-top:6px'><button onclick='BP.idEditSave()'>Write changed fields to a new file</button></div><pre id='bp-idedlog' hidden></pre>";
    } else h += "<p class=sub>No directly editable identity field in a readable area of this dump.</p>";
    h += "</div>";
    // Restore / import
    h += "<div class='card'><b>Restore identity into a new image</b><div class=sub>Load this board's original dump (this file), then pick the new image (a clean BIOS, a donor or a rebuilt file). Each field is copied to the same offset after you tick it, and the GbE / Fsys checksums are fixed. Or import an identity file you exported earlier.</div><div style='margin-top:6px'><button onclick='BP.idPick()'>Pick the new image…</button> <button onclick='BP.idImportPick()'>Import from identity file…</button></div><div id='bp-idout'></div></div>";
    return h;
  }
  BP.idExport = async function (fmt) {
    const A = CUR; const all = BP.vendorIdentity(A) || []; const brands = all._brands || [];
    const V = all.filter((f) => !f.ph && (!f.key || BP._keyRevealed));
    if (fmt === "json") { const o = { file: A.name, sha256: A.sha256, exported: new Date().toISOString(), found: V.length, brandsDetected: brands, fields: V.map((f) => ({ source: f.vendor, field: f.field, value: f.text, offset: f.off, length: f.len, mac: f.mac, uuid: f.uuid, fsys: f.fsys, fsysOff: f.fsysOff, fsysSize: f.fsysSize })) }; if (!V.length) o.note = "No identity (serial, model or UUID) was found in a readable area of this dump. " + brandNote(brands); await BP.save(new TextEncoder().encode(JSON.stringify(o, null, 2)), BP.base(A) + ".identity.json"); }
    else { const L = ["Identity exported from " + A.name, "SHA-256 " + A.sha256, ""]; if (V.length) { for (const f of V) L.push(f.vendor + " · " + f.field + ": " + f.text + "   (@" + hx(f.off, 8) + ", " + f.len + " bytes)"); } else { L.push("No identity (serial, model or UUID) was found in a readable area of this dump."); if (brands.length) L.push("Secure Boot keys signed by: " + brands.join(", ")); L.push(""); L.push(brandNote(brands)); } await BP.save(new TextEncoder().encode(L.join("\n")), BP.base(A) + ".identity.txt"); }
  };
  BP.idEditSave = async function () {
    const A = CUR; const ed = BP._idEditable || []; const log = []; const touched = [];
    const lg = document.getElementById("bp-idedlog"); lg.hidden = false;
    if (!document.getElementById("bp-id-own") || !document.getElementById("bp-id-own").checked) { lg.textContent = "Tick “I own this device or am authorised by the owner” first — nothing was written."; return; }
    const d = A.data.slice();
    ed.forEach((f, i) => { const el = document.getElementById("bp-ide" + i); if (!el) return; const v = el.value; if (v === f.text) return; const r = idValidate(f, v); if (r.why) { log.push("✗ " + f.field + ": " + r.why); return; }
      for (let k = 0; k < r.bytes.length; k++) d[f.off + k] = r.bytes[k];
      touched.push({ fsys: f.fsys, fsysOff: f.fsysOff, fsysSize: f.fsysSize, gbeBase: f.mac ? gbeBankBaseFor(d, A.ifd, f.off) : null });
      log.push("✓ " + f.field + ": \"" + f.text + "\" → \"" + v + "\"  (@" + hx(f.off, 8) + ")"); (BP.actions = BP.actions || []).push("Identity · " + f.vendor + " " + f.field + ": \"" + f.text + "\" → \"" + v + "\" @" + hx(f.off, 8)); });
    if (!touched.length) { lg.textContent = log.length ? log.join("\n") : "No fields changed."; return; }
    fixIdChecksums(d, touched);
    log.push("Checksums fixed (GbE / Apple Fsys where touched)."); log.push(await BP.save(d, BP.base(A) + ".identity.bin")); lg.textContent = log.join("\n"); if (BP.repUpd) BP.repUpd();
  };
  BP.idPick = async function () {
    const f = await BP.pick(false); if (!f.length) return; const dst = new Uint8Array(f[0].buf).slice(); const plan = identityPlan(CUR, dst); BP._idDst = { dst, name: f[0].name, plan };
    const el = document.getElementById("bp-idout");
    const srcCount = BP.vendorIdentity(CUR).filter((x) => !x.ph && !x.key).length;
    if (!srcCount) { el.innerHTML = "<p>" + BP.badge("WARN", "NOTHING TO COPY") + " No identity was found in the original, so there's nothing to copy into " + E(f[0].name) + ".</p>"; return; }
    if (!plan.length) { el.innerHTML = "<p>" + BP.badge("PASS", "ALREADY MATCHES") + " Every identity field found in the original is already the same in " + E(f[0].name) + ".</p>"; return; }
    el.innerHTML = BP.table(["Copy", "Field", "Original", "In the new image"], plan.map((p, i) => BP.row(["<input type=checkbox id='bp-id" + i + "'" + (p.safe ? " checked" : "") + ">", E(p.f.vendor + " · " + p.f.field), "<span class=mono>" + E(p.f.text) + "</span>", "<span class=mono>" + E(p.curTxt) + "</span>" + (p.safe ? "" : " <span class=sub>(something else is stored here: tick only if you're sure)</span>")]))) +
      "<button onclick='BP.idApply()'>Write the ticked fields and save</button><pre id='bp-idlog' hidden></pre>";
  };
  BP.idApply = async function () { const X = BP._idDst; if (!X) return; let n = 0; const log = []; const touched = [];
    X.plan.forEach((p, i) => { if (document.getElementById("bp-id" + i).checked) { X.dst.set(CUR.data.subarray(p.f.off, p.f.off + p.f.len), p.f.off); n++; log.push("copied " + p.f.field + " = " + p.f.text); touched.push({ fsys: p.f.fsys, fsysOff: p.f.fsysOff, fsysSize: p.f.fsysSize, gbeBase: p.f.mac ? gbeBankBaseFor(X.dst, CUR.ifd, p.f.off) : null }); } });
    if (n) fixIdChecksums(X.dst, touched);
    const lg = document.getElementById("bp-idlog"); lg.hidden = false; log.push(n ? await BP.save(X.dst, X.name.replace(/\.[^.]+$/, "") + ".identity.bin") : "Nothing ticked."); lg.textContent = log.join("\n"); };
  BP.idImportPick = async function () {
    const jf = await BP.pick(false); if (!jf.length) return; let data; try { data = JSON.parse(new TextDecoder().decode(new Uint8Array(jf[0].buf))); } catch (e) { document.getElementById("bp-idout").innerHTML = "<p>" + BP.badge("FAIL", "BAD FILE") + " That isn't a JSON identity file exported by this tool.</p>"; return; }
    if (!data || !Array.isArray(data.fields)) { document.getElementById("bp-idout").innerHTML = "<p>" + BP.badge("FAIL", "BAD FILE") + " No identity fields in that file.</p>"; return; }
    const tf = await BP.pick(false); if (!tf.length) return; const d = new Uint8Array(tf[0].buf).slice(); const log = []; const touched = []; let n = 0;
    for (const fld of data.fields) { if (fld.offset == null || fld.value == null) continue; const len = fld.length || fld.value.length; if (fld.offset + len > d.length) { log.push("skip " + fld.field + " (offset past end of this image)"); continue; }
      if (fld.mac) { const by = String(fld.value).split(":").map((x) => parseInt(x, 16)); if (by.length === 6 && by.every((x) => x >= 0 && x <= 255)) { d.set(by, fld.offset); touched.push({ gbeBase: gbeBankBaseFor(d, (tf[0].ifd || null), fld.offset) }); n++; log.push("MAC " + fld.value); } }
      else if (fld.uuid) { const b = (typeof uuidBytes === "function") ? uuidBytes(fld.value) : null; if (b) { d.set(b, fld.offset); n++; log.push("UUID " + fld.value); } }
      else { const s = String(fld.value).padEnd(len, " "); for (let k = 0; k < len; k++) d[fld.offset + k] = s.charCodeAt(k) & 0x7F; if (fld.fsys && fld.fsysOff != null) touched.push({ fsys: true, fsysOff: fld.fsysOff, fsysSize: fld.fsysSize }); n++; log.push(fld.field + " = " + fld.value); } }
    if (n) fixIdChecksums(d, touched);
    const el = document.getElementById("bp-idout");
    el.innerHTML = "<pre class=mono>" + E((n ? log.join("\n") + "\n" + (await BP.save(d, (tf[0].name || "image").replace(/\.[^.]+$/, "") + ".identity.bin")) : "No matching fields written.")) + "</pre>";
  };

  // =====================================================================
  // Donor match score
  // =====================================================================
  function meSku(A) { try { const s = meSkuGuess(A); return s ? s.label : ""; } catch (e) { return ""; } }
  function donorScore(P, D) {
    const R = []; const add = (st, name, a, b, why) => R.push({ st, name, a, b, why });
    add(P.size === D.size ? "PASS" : "FAIL", "Chip size", human(P.size), human(D.size), P.size === D.size ? "" : "Different chip sizes: this is not the same board.");
    // Blank / FF content: an empty donor (or an empty region in it) written to the chip gives an all-FF,
    // non-booting board. Check both files, since the merged or read-back image can be the empty one too.
    const blanks = (A) => {
      const out = []; const d = A.data; if (!d || !d.length) return ["the file is empty"];
      if (isBlank(d)) return ["the whole file is blank (every byte " + hx(d[0], 2) + ")"];
      if (A.ifd && A.ifd.valid) {
        for (const r of A.ifd.regions) { if (!r.used || r.name === "Descriptor" || r.end > d.length) continue;
          if (blankRegion(d, r.base, r.end)) out.push("the " + r.name + " region is blank (all FF/00)"); }
      } else if (d.length >= 0x400000) { const h = d.length / 2;
        if (blankRegion(d, 0, h)) out.push("the first half is blank (all FF/00)"); else if (blankRegion(d, h, d.length)) out.push("the second half is blank (all FF/00)"); }
      return out;
    };
    const bp0 = blanks(P), bd0 = blanks(D);
    const bad = (L) => L.some((x) => /whole file|empty|BIOS region|ME region|half/.test(x));
    const newD = bd0.filter((x) => !bp0.includes(x)); // a minor region that is empty on both sides is normal for this board
    const st0 = bad(bd0) ? "FAIL" : newD.length ? "WARN" : (bad(bp0) ? "WARN" : (bp0.length || bd0.length) ? "INFO" : "PASS");
    add(st0, "Blank (FF) areas", bp0.length ? bp0.join("; ") : "none", bd0.length ? bd0.join("; ") : "none",
      bad(bd0) ? "The donor is empty where it matters. Writing it gives an all-FF chip that won't boot. Use a donor with real data there." :
      newD.length ? "A smaller region in the donor is empty but not on this board. Check it before you flash." :
      bd0.length && !bad(bp0) ? "The same small region is empty on both: normal for this board." :
      bp0.length ? "This board's file has empty areas. If it's your original read, read the chip again and compare." : "");
    { const fr = (A) => (A.data && A.data.length ? fillRatio(A.data, 0, A.data.length) : 0); const fp = fr(P), fd = fr(D);
      if (!bad(bd0) && fp > 0.05 && fd < fp * 0.5) add("WARN", "Amount of data", (fp * 100).toFixed(0) + "% filled", (fd * 100).toFixed(0) + "% filled", "The donor holds less than half the data of this board's dump. It may be a partial read, or a smaller file padded up."); }
    const pIfd = P.ifd && P.ifd.valid, dIfd = D.ifd && D.ifd.valid;
    if (pIfd !== dIfd) add("FAIL", "Layout", pIfd ? "Intel descriptor" : "no descriptor", dIfd ? "Intel descriptor" : "no descriptor", "Different image types.");
    if (pIfd && dIfd) {
      const regs = (A) => A.ifd.regions.filter((r) => r.used).map((r) => r.name + " " + human(r.size)).join(", ");
      const same = regs(P) === regs(D); add(same ? "PASS" : "FAIL", "Region layout", regs(P), regs(D), same ? "" : "The flash layout differs: a different board or platform.");
      const cp = BP.chipLayout(P), cd = BP.chipLayout(D); if (cp && cd && cp.nc !== cd.nc) add("FAIL", "Number of chips", cp.nc, cd.nc, "");
    }
    if (P.me || D.me) {
      const meTxt = (m) => !m ? "none" : (m.version ? m.family + " " + m.versionStr : "ME present, version unreadable");
      const a = meTxt(P.me), b = meTxt(D.me);
      const pU = P.me && !P.me.version, dU = D.me && !D.me.version;
      let st = "PASS", why = "";
      if (pU || dU) { st = "WARN"; why = "Couldn't read the ME version on " + (pU && dU ? "either side" : pU ? "this board" : "the donor") + " — unreadable is not a match. Verify the ME generation with ME Analyzer before trusting this."; }
      else if (!P.me || !D.me || (P.me.version && D.me.version && P.me.version[0] !== D.me.version[0])) { st = "FAIL"; why = "Different ME generation: won't run on this chipset."; }
      else if (P.me.versionStr !== D.me.versionStr) { st = "WARN"; why = "Same generation, different build: usually fine."; }
      add(st, "ME firmware", a, b, why);
      const sa = meSku(P), sb = meSku(D); if (sa || sb) add(sa === sb ? "PASS" : "WARN", "ME SKU", sa || "?", sb || "?", sa === sb ? "" : "Check both with ME Analyzer: a wrong SKU can hang the ME.");
    }
    const bp = BP.boardInfo(P), bd = BP.boardInfo(D);
    const kb = (x) => x ? x.boards.map((b) => b.key) : []; const ka = kb(bp), kd = kb(bd);
    if (ka.length && kd.length) { const hit = ka.some((k) => kd.includes(k)); add(hit ? "PASS" : "FAIL", "Board number", ka.join(", "), kd.join(", "), hit ? "" : "The board numbers don't match."); }
    else if (ka.length || kd.length) add("INFO", "Board number", ka.join(", ") || "—", kd.join(", ") || "—", "Only one file names its board.");
    const model = (x) => { if (!x || !x.models || !x.models.length) return ""; const pick = (re) => (x.models.find((m) => re.test(m.name)) || {}).text || ""; return pick(/Product/i) || pick(/SKU/i) || pick(/Family/i) || pick(/Version/i) || (x.models[0] || {}).text || ""; };
    const ma = model(bp), md = model(bd);
    if (ma || md) add(ma && md && ma === md ? "PASS" : "WARN", "Model name", ma || "—", md || "—", ma === md ? "" : (ma && md ? "Different model names in SMBIOS." : "Only one side names its model here — the other keeps it in compressed firmware or the EC."));
    const va = bp && bp.versions[0] ? bp.versions[0].text : "", vd = bd && bd.versions[0] ? bd.versions[0].text : "";
    if (va || vd) add(va === vd ? "PASS" : "INFO", "BIOS version", va || "—", vd || "—", va === vd ? "" : "Different BIOS versions: fine for the same board.");
    { const pv = P.bios ? P.bios.vendor : "", dv = D.bios ? D.bios.vendor : ""; const unk = (x) => !x || x === "unknown";
      const st = (unk(pv) || unk(dv)) ? "WARN" : (pv === dv ? "PASS" : "FAIL");
      const why = (unk(pv) || unk(dv)) ? ("Couldn't identify the BIOS maker on " + (unk(pv) && unk(dv) ? "either side" : unk(pv) ? "this board" : "the donor") + " (often compressed firmware) — unknown is not a match; confirm the same model yourself.") : (pv === dv ? "" : "Different BIOS makers: check this is the same board / platform.");
      add(st, "BIOS maker", pv || "—", dv || "—", why); }
    const ga = BP.get(P, "bootguard", bootGuard), gd = BP.get(D, "bootguard", bootGuard);
    if ((ga && ga.kmFp.length) || (gd && gd.kmFp.length)) { const same = ga && gd && ga.kmFp.join() === gd.kmFp.join(); add(same ? "PASS" : "FAIL", "Boot Guard key", (ga && ga.kmFp.join(", ")) || "none", (gd && gd.kmFp.join(", ")) || "none", same ? "" : "Signed with a different key manifest: with Boot Guard on, the donor BIOS won't start."); }
    const ua = new Set((BP.microcodes(P) || []).map((m) => m.cpuid)), ud = new Set((BP.microcodes(D) || []).map((m) => m.cpuid));
    if (ua.size || ud.size) { const missing = [...ua].filter((x) => !ud.has(x)); add(missing.length ? "WARN" : "PASS", "CPU microcode", [...ua].join(", ") || "—", [...ud].join(", ") || "—", missing.length ? "Donor lacks microcode for " + missing.join(", ") + "." : ""); }
    const ka2 = BP.findMSDM(P.data).some((m) => m.key), kd2 = BP.findMSDM(D.data).some((m) => m.key);
    if (ka2 || kd2) add(ka2 && !kd2 ? "WARN" : "INFO", "Windows key", ka2 ? "present" : "none", kd2 ? "present (another PC's key)" : "none", ka2 ? "Copy this machine's key into the result (first tab)." : "");
    const failRows = R.filter((r) => r.st === "FAIL"), warns = R.filter((r) => r.st === "WARN").length;
    const bootGuardOnly = failRows.length === 1 && failRows[0].name === "Boot Guard key";
    return { R, verdict: failRows.length ? "NO-GO" : warns ? "CHECK" : "GO", fails: failRows.length, warns, bootGuardOnly };
  }
  function donorTab(A) {
    return "<div class='card'><b>What this does</b>" +
      "<p class=sub lang=en style='margin:6px 0 0'>Donor check is a safety test to run <b>before</b> you flash a BIOS taken from another board or downloaded from a forum. The file you already loaded is treated as <b>this board</b>. You then pick the <b>donor</b> .bin, and the tool compares the two on chip size, region layout, board number, ME, BIOS version, Boot Guard key and CPU microcode, and gives a clear <b>go / no-go</b> so you don't flash a file that would brick the board. A <b>Boot Guard key mismatch</b> is the usual reason a donor won't boot: on boards with Boot Guard fused on, the CPU only starts a BIOS signed with that board's own key.</p>" +
      "<p class=sub dir=rtl lang=ar style='margin:8px 0 0;text-align:right'>فحص المتبرّع اختبار أمان تُجريه <b>قبل</b> أن تحرق BIOS مأخوذة من لوحة أخرى أو مُنزّلة من منتدى. الملف الذي حمّلته بالفعل يُعامَل على أنه <b>هذه اللوحة</b>، ثم تختار ملف <b>المتبرّع</b> (.bin)، فتقارن الأداة بين الاثنين في حجم الشريحة وتوزيع المناطق ورقم اللوحة و ME وإصدار BIOS ومفتاح Boot Guard وميكروكود المعالج، وتعطيك نتيجة واضحة: <b>تابع أو لا تتابع</b>، كي لا تحرق ملفًا يُعطب اللوحة. عدم تطابق مفتاح <b>Boot Guard</b> هو السبب المعتاد في عدم إقلاع المتبرّع: على اللوحات التي يكون فيها Boot Guard مفعّلًا، لا يبدأ المعالج إلا BIOS موقّعة بمفتاح هذه اللوحة نفسها.</p></div>" +
      "<div class='card'><b>Is this donor dump right for this board?</b><div class=sub>Before you flash a dump from a forum or another board, pick it here. The loaded file is this board.</div><div style='margin-top:6px'><button onclick='BP.donorPick()'>Pick the donor dump…</button></div></div><div id='bp-donorout'></div>";
  }
  BP.donorPick = async function () {
    const f = await BP.pick(false); if (!f.length) return; const D = await analyze(f[0].name, f[0].buf); const S = donorScore(CUR, D); const st = S.verdict === "GO" ? "PASS" : S.verdict === "CHECK" ? "WARN" : "FAIL";
    const go = S.verdict !== "NO-GO"; BP._xfer = { P: CUR, D, go };
    let h = "<div class='card verdict " + st + "b'><b style='font-size:16px'>" + BP.badge(st, S.verdict) + "</b> " + (S.verdict === "GO" ? "The donor matches this board on every check." : S.verdict === "CHECK" ? "No hard mismatch, but check the warnings first." : S.fails + " hard mismatch(es): don't flash this donor as it is.") + "</div>";
    h += BP.table(["", "Check", "This board", "Donor", "Note"], S.R.map((r) => BP.row([BP.badge(r.st), E(r.name), E(r.a), E(r.b), "<span class=sub>" + E(r.why) + "</span>"])));
    if (S.bootGuardOnly) h += "<div class='card' style='border-inline-start:4px solid var(--warn,#d97706)'><b>The only blocker is the Boot Guard key</b>" +
      "<p class=sub lang=en style='margin:6px 0 0'>Everything else matches — this really is the same board — but Boot Guard will reject this donor because it's signed with a different OEM key, and transferring identity does <b>not</b> change that. Two ways forward: <b>(1)</b> use a donor dump from the <b>same board with the same Boot Guard key</b> (same model and the same OEM signing key / PCH OEM), or <b>(2)</b> download <b>this board's own BIOS from the maker</b> (e.g. HP/Dell/Lenovo support), build a clean image from it on the <i>Build BIOS bin from BIOS update</i> tab, and transfer your identity into that. A donor with a different key will only boot if the board's Boot Guard is not fused on — don't assume it isn't.</p>" +
      "<p class=sub dir=rtl lang=ar style='margin:8px 0 0;text-align:right'>كل شيء آخر متطابق — هذه هي اللوحة نفسها — لكن Boot Guard سيرفض هذا المتبرّع لأنه موقّع بمفتاح شركة مختلف، ونقل الهوية <b>لا</b> يغيّر ذلك. طريقان: <b>(1)</b> استخدم نسخة متبرّع من <b>اللوحة نفسها بمفتاح Boot Guard نفسه</b> (الموديل نفسه ومفتاح توقيع الشركة نفسه)، أو <b>(2)</b> نزّل <b>BIOS لوحتك من الشركة</b> (HP/Dell/Lenovo)، وابنِ صورة نظيفة منه في تبويب <i>Build BIOS bin from BIOS update</i>، ثم انقل هويتك إليها. المتبرّع بمفتاح مختلف لن يُقلع إلا إذا لم يكن Boot Guard مفعّلًا على اللوحة — لا تفترض أنه غير مفعّل.</p></div>";
    h += "<div class=note>Even with a GO, a donor carries another machine's serial, MAC and settings. Transfer your own identity below before flashing, and clean the ME data (ME Rebuild / Download) if you haven't.</div>";
    h += "<div class='card'><b>Transfer my identity to the donor</b>" +
      "<p class=sub lang=en style='margin:6px 0 0'>Copies <b>your own board's identity</b> from the dump you loaded into the donor, so it runs as your machine: the <b>LAN MAC</b> (with its checksum fixed), the <b>serial, model, UUID and product</b> from the DMI data, and the <b>Windows key</b> (MSDM). You get a ready <code class=mono>.bin</code> and a list of anything it couldn't find. The donor's descriptor, ME and firmware are left unchanged.</p>" +
      "<p class=sub dir=rtl lang=ar style='margin:8px 0 0;text-align:right'>ينسخ <b>هوية لوحتك أنت</b> من النسخة التي حمّلتها إلى المتبرّع ليعمل كأنه جهازك: عنوان <b>LAN MAC</b> (مع تصحيح الـ checksum)، و<b>الرقم التسلسلي والموديل و UUID والمنتج</b> من بيانات DMI، و<b>مفتاح Windows</b> ‏(MSDM). تحصل على ملف <code class=mono>.bin</code> جاهز وقائمة بما لم يُعثر عليه. يبقى واصف الفلاش و ME وبقية البرنامج في المتبرّع كما هي.</p>" +
      "<div style='margin-top:8px'><button " + (go ? "" : "disabled ") + "onclick='BP.donorTransfer()'>Transfer my identity to the donor</button>" + (go ? "" : " <span class=sub>disabled — fix the no-go mismatch(es) above first</span>") + "</div>" +
      "<div class=note lang=en><b>Before you flash:</b> back up (read) your original chip first. Only transfer your <b>own</b> board's identity — an OEM serial, MAC and Windows key belong to the machine they shipped with. <b>Boot Guard:</b> if the donor was signed with a different key it will not boot even after the identity is transferred (a key mismatch shows as a no-go above). Some values — for example Lenovo serials kept in the EC — may still need checking or writing with the maker's tool after the flash.</div>" +
      "<div class=note dir=rtl lang=ar style='text-align:right'><b>قبل الحرق:</b> خُذ نسخة احتياطية (قراءة) من شريحتك الأصلية أولًا. انقل هوية لوحتك <b>أنت فقط</b> — فالرقم التسلسلي و MAC ومفتاح Windows تخص الجهاز الذي جاءت معه. <b>Boot Guard:</b> إذا كان المتبرّع موقّعًا بمفتاح مختلف فلن يُقلع حتى بعد نقل الهوية (عدم تطابق المفتاح يظهر كـ no-go أعلاه). بعض القيم — مثل أرقام Lenovo التسلسلية المحفوظة في الـ EC — قد تحتاج تحققًا أو كتابة بأداة الشركة بعد الحرق.</div>" +
      "<pre id='bp-xferlog' hidden></pre><div id='bp-xfernext'></div></div>";
    document.getElementById("bp-donorout").innerHTML = h;
  };
  BP.donorTransfer = async function () {
    const X = BP._xfer; if (!X || !X.go) return; const P = X.P, D = X.D; const out = D.data.slice();
    const log = []; let macN = 0, idN = 0, keyDone = false; const miss = [];
    // 1) LAN MAC from this board's GbE into the donor, fix checksum
    const pBanks = (typeof gbeBanks === "function") ? gbeBanks(P.data, P).filter((b) => b.valid) : [];
    if (pBanks.length) {
      const mac = P.data.subarray(pBanks[0].base, pBanks[0].base + 6); const dAll = gbeBanks(out, D); const dValid = dAll.filter((b) => b.valid);
      for (const b of (dValid.length ? dValid : dAll)) { out.set(mac, b.base); gbeFixCk(out, b.base); macN++; }
      if (macN) log.push("LAN MAC " + pBanks[0].mac + " written to " + macN + " GbE bank(s), checksum fixed."); else miss.push("LAN MAC (donor has no GbE bank to write)");
    } else miss.push("LAN MAC (this board has no Intel GbE MAC)");
    // 2) DMI identity at the same offsets (serial, model, UUID, product, service tag)
    const plan = identityPlan(P, out).filter((p) => p.safe);
    for (const p of plan) { out.set(P.data.subarray(p.f.off, p.f.off + p.f.len), p.f.off); idN++; }
    if (idN) log.push("Copied " + idN + " identity field(s): " + plan.slice(0, 8).map((p) => p.f.field).join(", ") + (plan.length > 8 ? ", …" : "") + "."); else miss.push("DMI serial / model / UUID (none decodable here, or already identical)");
    // 3) Windows key (MSDM)
    const src = BP.findMSDM(P.data).find((m) => m.key);
    if (src) { const dm = BP.findMSDM(out); const at = dm.length ? dm[0].off : (out.subarray(src.off, src.off + 0x55).every((x) => x === 0xFF) ? src.off : -1);
      if (at >= 0) { out.set(P.data.subarray(src.off, src.off + 0x55), at); keyDone = true; log.push("Windows key (MSDM) copied."); } else miss.push("Windows key (no free place in the donor — keep your own dump's MSDM region)"); }
    else miss.push("Windows key (none in this board)");
    if (miss.length) log.push("Not copied: " + miss.join("; ") + ".");
    log.push("Descriptor, ME and the rest are the donor's own (unchanged).");
    const lg = document.getElementById("bp-xferlog"); lg.hidden = false;
    if (!macN && !idN && !keyDone) { lg.textContent = "Nothing could be transferred:\n" + log.join("\n"); return; }
    log.push(await BP.save(out, (D.name || "donor").replace(/\.[^.]+$/, "") + ".with-my-identity.bin"));
    log.push("Next: load this file here and check it (first tab), then write it and read the chip back to compare.");
    lg.textContent = log.join("\n"); BP._xferOut = out;
    const nx = document.getElementById("bp-xfernext"); if (nx) nx.innerHTML = "<button onclick='BP.loadBytes(BP._xferOut, \"donor.with-my-identity.bin\")'>Load the result to check it</button>";
  };
  BP.donorScore = donorScore;

  // =====================================================================
  // Build a clean BIOS from the maker's update file
  // =====================================================================
  const CAPSULE_GUIDS = { "4A3CA68B-7723-48FB-803D-578CC1FEC44D": "AMI Aptio capsule", "3B6686BD-0D76-4030-B70E-B5519E2FC5A0": "UEFI capsule", "6DCBD5ED-E82D-4C44-BDA1-7194199AD92A": "UEFI firmware management capsule", "539182B9-ABB5-4391-B69A-E3A943F72FCC": "UEFI capsule (Lenovo)", "14EEBB90-890A-43DB-AED1-5D3C4588A418": "Toshiba capsule" };
  function looksFlashable(d) { return hasIfd(d) || (d.length > 0x48 && ascii(d, 0x28, 4) === "_FVH"); }
  // Find a BIOS image embedded uncompressed inside an installer (.exe/.rom/.cap/.FL1 …):
  // an Intel flash descriptor, or a run of UEFI firmware volumes. Covers many HP, Lenovo,
  // ASUS, Acer, MSI, Toshiba, Gigabyte etc. packages that carry the image in the clear.
  function findEmbeddedImage(d) {
    const sig = [0x5A, 0xA5, 0xF0, 0x0F]; let from = 0, p;
    while ((p = find(d, sig, from)) >= 0) { from = p + 4;
      for (const start of [p - 0x10, p]) { if (start < 0) continue; const img = d.subarray(start); if (img.length < 0x80000) continue; try { if (parseIFD(img).valid) return { data: img, why: "Intel flash image found inside the installer (descriptor at " + hx(start) + ", " + human(img.length) + ")." }; } catch (e) { } } }
    try { const fvs = fvList(d, 0, d.length); if (fvs.length) { const s = fvs[0].start, e = fvs[fvs.length - 1].end; if (e - s >= 0x80000) return { data: d.subarray(s, e), why: "UEFI firmware volumes found inside the installer (" + human(e - s) + " from " + hx(s) + ")." }; } } catch (e) { }
    return null;
  }
  function containerAdvice(d) {
    const a = (sig) => find(d, strPat(sig), 0, Math.min(d.length, 0x400000)) >= 0;
    if (a("MSCF")) return "This looks like an HP SoftPaq / InsydeFlash installer (a Microsoft CAB is inside). Extract it (run the .exe with -e, or open the .cab with 7-Zip) and pick the .bin / .fd here.";
    if (d[0] === 0x37 && d[1] === 0x7A && d[2] === 0xBC && d[3] === 0xAF) return "This is a 7-Zip self-extracting installer. Extract it with 7-Zip and pick the BIOS .bin / .fd / .rom inside.";
    if (a("Inno Setup") || a("InnoSetup")) return "This is an Inno Setup installer (common for Lenovo). Extract it (innoextract, or 7-Zip) and pick the BIOS .FL1 / .fd / .bin inside.";
    if (a("Nullsoft")) return "This is an NSIS installer. Extract it with 7-Zip and pick the BIOS image inside.";
    if (a("WinFlash") || a("FLASHIT") || a("AFUWIN") || a("AfuWin")) return "This installer bundles a flasher (AFU / WinFlash) and the BIOS, compressed. Extract it (7-Zip) and pick the .bin / .rom / .cap here.";
    if (d[0] === 0x4D && d[1] === 0x5A) return "This is a Windows installer (.exe) with no BIOS image stored uncompressed. Extract it (7-Zip, or run it with its own extract switch) and pick the BIOS .bin / .fd / .rom / .cap / .FL1 inside.";
    return null;
  }
  async function unwrapUpdate(buf) {
    const d = new Uint8Array(buf); const steps = []; let p = d;
    if (find(d, strPat("PFS.HDR."), 0, Math.min(d.length, 0x4000000)) >= 0) {
      if (BP.dellPfsExtract && BP.pickSystemBios) {
        const res = await BP.dellPfsExtract(d); const sys = BP.pickSystemBios(res.images);
        if (sys) return { kind: "image", data: sys.data, steps: ["Dell PFS package — extracted in the browser (no external tools needed).", ...res.log, "Using the " + sys.why + " (" + human(sys.data.length) + ") as the System BIOS."] };
        return { kind: "fail", data: null, steps: ["Dell PFS package detected, but no BIOS image could be extracted from it.", ...res.log, "If this is an encrypted or newer package, extract it with Dell's /writeromfile and pick the .bin here."] };
      }
      return { kind: "dell-pfs", data: null, steps: ["Dell PFS package found."] };
    }
    const ifl = find(d, strPat("$_IFLASH_BIOSIMG"));
    if (ifl >= 0) { const sz = u32(d, ifl + 16), sz2 = u32(d, ifl + 20); const len = sz2 && sz2 <= sz ? sz2 : sz; if (len > 0x10000 && ifl + 24 + len <= d.length) { p = d.subarray(ifl + 24, ifl + 24 + len); steps.push("Insyde image found inside the update file ($_IFLASH_BIOSIMG, " + human(len) + ")."); } }
    if (p === d && d.length > 0x40) {
      const g = guid(d, 0); const hs = u32(d, 16), is = u32(d, 24);
      if ((CAPSULE_GUIDS[g] || (hs >= 0x1C && hs <= 0x2000 && is > hs && is <= d.length && Math.abs(is - d.length) < 0x1000)) && hs >= 0x1C && hs < d.length) { p = d.subarray(hs, is > hs && is <= d.length ? is : d.length); steps.push((CAPSULE_GUIDS[g] || "Capsule") + " header removed (" + hx(hs) + " bytes)."); }
    }
    // Nothing matched and the file isn't itself a flashable image: try to recover an embedded
    // image, else recognise the installer format and say how to extract it.
    if (p === d && !looksFlashable(p)) {
      const emb = findEmbeddedImage(d);
      if (emb) { steps.push(emb.why); return { kind: "image", data: emb.data, steps }; }
      const adv = containerAdvice(d);
      if (adv) return { kind: "fail", data: null, steps: [...steps, adv] };
    }
    return { kind: "image", data: p, steps };
  }
  function nvramFvs(d, s, e) { return fvList(d, s, e).filter((f) => /^(FFF12B8D|CEF5B9A3)/.test(f.guid)); }
  function alignPayload(P, payload) {
    const steps = []; const [base, end] = BP.biosRange(P); const T = end - base; const n = payload.length;
    if (hasIfd(payload)) { const pa = { data: payload, ifd: parseIFD(payload) }; const br = pa.ifd.valid && ifdRegion(pa.ifd, "BIOS"); if (br) { const reg = payload.subarray(br.base, br.end); if (reg.length === T) { steps.push("The update file is a full chip image: its BIOS region is used."); return { region: reg, steps }; } steps.push("The update file's BIOS region is " + human(reg.length) + ", this board's is " + human(T) + "."); payload = reg; } }
    if (payload.length === T) { steps.push("The update payload is exactly this board's BIOS region size (" + human(T) + ")."); return { region: payload, steps }; }
    if (payload.length === P.size && base + T <= n) { steps.push("The update is a full " + human(n) + " chip image without a descriptor: the same range is used."); return { region: payload.subarray(base, end), steps }; }
    // align by firmware volumes
    const pf = fvList(P.data, base, end).map((f) => ({ rel: f.start - base, guid: f.guid, len: f.end - f.start })); const uf = fvList(payload, 0, payload.length);
    let best = null;
    for (const u of uf) for (const q of pf) { if (u.guid !== q.guid) continue; const start = u.start - q.rel; if (start < 0 || start + T > payload.length) continue;
      let score = 0; for (const x of pf) { const o = start + x.rel; if (o + 0x30 <= payload.length && ascii(payload, o + 0x28, 4) === "_FVH" && guid(payload, o + 0x10) === x.guid) score++; }
      if (!best || score > best.score) best = { start, score }; }
    if (best && best.score >= Math.max(1, Math.ceil(pf.length / 2))) { steps.push("Matched " + best.score + " of " + pf.length + " firmware volumes at offset " + hx(best.start) + " of the update payload."); return { region: payload.subarray(best.start, best.start + T), steps }; }
    return { region: null, steps: steps.concat(["The update file (" + human(payload.length) + ") doesn't line up with this board's BIOS region (" + human(T) + "). It may be for another model, compressed, or signed in a way this tool can't unpack."]) };
  }
  function hasIfd(d) { return d.length > 0x20 && (u32(d, 0x10) === 0x0FF0A55A || u32(d, 0) === 0x0FF0A55A); }
  function checkedRegion(original,out,start,end){
    if(original.length!==out.length || !Number.isInteger(start) || !Number.isInteger(end) ||
       start<0 || start>=end || end>out.length)return false;
    for(let i=0;i<out.length;i++)if((i<start||i>=end)&&original[i]!==out[i])return false;
    return true;
  }
  function buildTab(A) {
    const [b, e] = BP.biosRange(A); const lay = BP.region(A, "BIOS") ? "the BIOS region (" + hx(b, 8) + "–" + hx(e - 1, 8) + ", " + human(e - b) + ")" : "the whole file";
    return "<div class='card'><b>Build BIOS .bin from a BIOS update</b><div class=sub>The loaded dump is this board's own read. Pick the maker's BIOS update; the tool puts its BIOS code into " + E(lay) + " and keeps everything that belongs to this board: flash descriptor, ME, LAN/MAC, EC" + (A.ifd && A.ifd.valid ? "" : "") + ", and, if you tick them, the settings store, serial numbers and the Windows key.</div>" +
      "<div style='margin:8px 0'><label><input type=checkbox id='bp-bnv' checked> keep this board's settings store (NVRAM)</label><br><label><input type=checkbox id='bp-bid' checked> restore serial numbers / model / UUID at the same places</label><br><label><input type=checkbox id='bp-bkey' checked> restore the Windows key</label></div>" +
      "<button onclick='BP.buildPick()'>Pick the update file…</button></div>" +
      "<div class='card'><b>Supported update files</b><ul><li>AMI Aptio <code class=mono>.cap</code> (Asus, MSI, Gigabyte, many others) and other UEFI capsules: header removed automatically.</li><li>Insyde <code class=mono>.fd</code> and many Insyde <code class=mono>.exe</code> files (Acer, Lenovo IdeaPad, HP consumer, Toshiba): the image inside is found automatically.</li><li>Plain BIOS-region or full-chip <code class=mono>.bin / .rom</code> files (HP SoftPaq, Lenovo <code class=mono>.FL1</code>, many others): lined up by size or by firmware volumes.</li><li>Dell <code class=mono>.exe</code> (Dell PFS): <b>extracted here automatically</b> — just pick the .exe, no external tools.</li><li>Self-extracting installers (HP SoftPaq, Lenovo, ASUS, Acer, MSI, Toshiba, Gigabyte and others): if the BIOS image is stored uncompressed inside, it's found automatically; if it's packed in a CAB / 7-Zip / Inno archive, the tool names the format and tells you how to extract the <code class=mono>.bin / .fd / .FL1</code>.</li></ul></div><div id='bp-safety'></div><pre id='bp-buildlog' hidden></pre>";
  }
  BP.buildPick = async function () {
    BP._built=null; document.getElementById("bp-buildnext")?.remove();
    const P = CUR; const f = await BP.pick(false); if (!f.length) return; const lg = document.getElementById("bp-buildlog"); lg.hidden = false; const log = [">>> " + f[0].name];
    const bytes = new Uint8Array(f[0].buf);
    // Safety panel for any Windows installer (.exe/.cap). The file is only read, never run.
    const sfx = document.getElementById("bp-safety");
    if (sfx && BP.fileSafety && (/\.(exe|cap)$/i.test(f[0].name) || (bytes[0] === 0x4D && bytes[1] === 0x5A))) {
      sfx.innerHTML = "<div class=sub>Checking the file…</div>";
      try { sfx.innerHTML = await BP.fileSafety(f[0].name, bytes); } catch (e) { sfx.innerHTML = ""; }
    } else if (sfx) sfx.innerHTML = "";
    const u = await unwrapUpdate(f[0].buf); log.push(...u.steps.map((s) => "  " + s));
    if (u.kind === "dell-pfs") { log.push("  This is a Dell PFS update package. Extract it first (Dell: run the .exe with /writeromfile, or BIOSUtilities' Dell PFS extractor), then pick the extracted system BIOS file."); lg.textContent = log.join("\n"); return; }
    if (u.kind === "fail") { lg.textContent = log.join("\n"); return; }
    const al = alignPayload(P, u.data); log.push(...al.steps.map((s) => "  " + s));
    if (!al.region) { lg.textContent = log.join("\n"); return; }
    const [base, end] = BP.biosRange(P);
    if(base<0 || end>P.data.length || al.region.length!==end-base){lg.textContent="Invalid BIOS extent.";return;}
    const out = P.data.slice(); out.set(al.region, base);
    // checks on the new region
    const fvs = fvList(out, base, end); const badFv = fvs.filter((fv) => fvCkOk(out, fv) === false).length;
    log.push("  New BIOS code: " + fvs.length + " firmware volume(s)" + (badFv ? ", " + badFv + " with a bad header checksum (check the file)" : ", headers OK") + ".");
    if (end === out.length && fillRatio(out, out.length - 16, out.length) === 0) log.push("  WARNING: the top 16 bytes (CPU start code) are empty. Don't flash this.");
    // restore NVRAM volumes
    if (document.getElementById("bp-bnv").checked) {
      for (const pv of nvramFvs(P.data, base, end)) { const nv = nvramFvs(out, base, end).find((x) => x.start === pv.start && x.end - x.start === pv.end - pv.start && x.guid === pv.guid);
        if (nv) { out.set(P.data.subarray(pv.start, pv.end), pv.start); log.push("  Kept this board's settings store at " + hx(pv.start, 8) + " (" + human(pv.end - pv.start) + ")."); }
        else log.push("  The settings store at " + hx(pv.start, 8) + " moved in the new BIOS: not copied (the BIOS starts with default settings)."); }
    }
    if (document.getElementById("bp-bid").checked) { const plan = identityPlan(P, out).filter((p) => p.safe); for (const p of plan) { out.set(P.data.subarray(p.f.off, p.f.off + p.f.len), p.f.off); } log.push("  Restored " + plan.length + " identity field(s) at the same places." + (plan.length ? " (" + plan.slice(0, 6).map((p) => p.f.field + "=" + p.f.text).join(", ") + ")" : "")); }
    if (document.getElementById("bp-bkey").checked) { const src = BP.findMSDM(P.data).find((m) => m.key); if (src) { const dm = BP.findMSDM(out); const at = dm.length ? dm[0].off : (out.subarray(src.off, src.off + 0x55).every((x) => x === 0xFF) ? src.off : -1); if (at >= 0) { out.set(P.data.subarray(src.off, src.off + 0x55), at); log.push("  Windows key restored."); } else log.push("  Windows key: no free place in the new BIOS; it was not restored."); } }
    const finalVolumes=fvList(out,base,end);
    if(al.region.length!==end-base || !checkedRegion(P.data,out,base,end) ||
       !finalVolumes.length || finalVolumes.some(v=>v.hlen%2 || v.start+v.hlen>v.end || fvCkOk(out,v)!==true) ||
       (end===out.length && (fillRatio(out,end-16,end)===0 || fillRatio(out,end-16,end,0)===0))){
      log.push("Export blocked: check BIOS boundaries, final volume headers and reset area.");
      lg.textContent=log.join("\n");return;
    }
    log.push("Verified "+finalVolumes.length+" final volume header(s). "+(base===0&&end===out.length?
      "Whole-image rebuild. Region preservation cannot be inferred.":"Bytes outside BIOS unchanged."));
    log.push("  " + await BP.save(out, BP.base(P) + ".clean-bios.bin"));
    log.push("Candidate only. Verify board revision, identity and OEM signing requirements independently.");
    lg.textContent = log.join("\n"); BP._built = out;
    lg.insertAdjacentHTML("afterend", "<div id='bp-buildnext'><button onclick='BP.loadBytes(BP._built, BP.base(CUR)+\".clean-bios.bin\")'>Load the new file to check it</button></div>");
  };
  BP.unwrapUpdate = unwrapUpdate; BP.alignPayload = alignPayload;

  // =====================================================================
  // Rebuild a BIOS for a dead board — no dump needed
  // =====================================================================
  function deadTab(A) {
    return "<div class='card'><b>Rebuild BIOS for a dead board (no dump)</b>" +
      "<p class=sub lang=en style='margin:6px 0 0'>Use this when the chip is <b>completely erased or unreadable</b>, so there is no good dump to keep. Pick the maker's BIOS update for this exact model; the tool builds a flashable image from it. If the update is a full-chip image it is used as-is; if it is only a BIOS region (no descriptor or ME), add a <b>same-model donor dump</b> to supply the descriptor, ME, LAN and EC. You can then type the board's <b>MAC and serial</b> from its sticker. The result is a <b>generic image</b> — it is not your board's original dump — so it says clearly which part came from where.</p>" +
      "<p class=sub dir=rtl lang=ar style='margin:8px 0 0;text-align:right'>استخدمه عندما تكون الشريحة <b>ممسوحة أو غير قابلة للقراءة تمامًا</b>، فلا توجد نسخة جيدة للحفاظ عليها. اختر تحديث BIOS من الصانع لهذا الموديل بالضبط؛ تبني الأداة صورة قابلة للحرق منه. إذا كان التحديث صورة كاملة للشريحة استُخدم كما هو؛ وإذا كان منطقة BIOS فقط (بلا واصف أو ME) فأضِف <b>نسخة متبرّع لنفس الموديل</b> لتوفير الواصف و ME و LAN و EC. ثم يمكنك إدخال <b>MAC والرقم التسلسلي</b> من ملصق اللوحة. النتيجة <b>صورة عامة</b> — ليست نسخة لوحتك الأصلية — لذا تُبيّن بوضوح أي جزء جاء من أين.</p>" +
      "<div style='margin-top:8px'><button onclick='BP.deadPick()'>Pick the maker's BIOS update…</button></div>" +
      "<div id='bp-deadout'></div></div>" +
      "<div class='card'><div class=note lang=en><b>Important:</b> a generic image carries no per-board identity until you add it. On boards with Intel Boot Guard fused on, only the maker's own signed BIOS will boot — a generic rebuild from the right update is fine, an edited one is not. Always read the chip back after writing and compare. If the board also has a dead ME, clean it on the ME Rebuild / Download tab after loading the result.</div>" +
      "<div class=note dir=rtl lang=ar style='text-align:right'><b>مهم:</b> الصورة العامة لا تحمل هوية اللوحة حتى تضيفها. على اللوحات التي يكون فيها Intel Boot Guard مفعّلًا، لا يُقلع إلا BIOS الموقّع من الصانع — إعادة بناء عامة من التحديث الصحيح مقبولة، أما المعدّلة فلا. اقرأ الشريحة دائمًا بعد الحرق وقارن. وإذا كان الـ ME ميتًا أيضًا، نظّفه من تبويب ME Rebuild / Download بعد تحميل النتيجة.</div></div>";
  }
  function deadRegionRow(ifd, name, from) { const r = ifd && ifd.valid ? ifdRegion(ifd, name) : null; return BP.row([E(name), r && r.used ? human(r.size) : "—", r && r.used ? E(from) : "<span class=sub>not present</span>"]); }
  function deadControls() {
    return "<div class='card'><b>Board identity (from the sticker)</b> <span class=sub>Optional — leave blank to keep the generic values.</span>" +
      "<div style='margin-top:6px'>MAC: <input class=inp id='bp-deadmac' placeholder='00:1B:21:AA:BB:CC' size=20> <span class=sub>written to the GbE region if present</span></div>" +
      "<div style='margin-top:6px'>Serial / service tag: <input class=inp id='bp-deadser' placeholder='e.g. PF0ABCDE' size=20> <span class=sub>written to the SMBIOS serial field if the update has one</span></div>" +
      "<div style='margin-top:8px'><button onclick='BP.deadBuild()'>Build &amp; download the image</button></div><pre id='bp-deadlog' hidden></pre><div id='bp-deadnext'></div></div>";
  }
  BP.deadPick = async function () {
    const f = await BP.pick(false); if (!f.length) return; const out = document.getElementById("bp-deadout"); out.innerHTML = "<div class=sub>Reading the update…</div>";
    let u; try { u = await BP.unwrapUpdate(f[0].buf); } catch (e) { u = { kind: "fail", steps: ["Could not read the update: " + e.message] }; }
    const steps = "<pre class=mono style='white-space:pre-wrap'>" + E((u.steps || []).join("\n")) + "</pre>";
    if (u.kind !== "image" || !u.data) { out.innerHTML = "<div class='card'>" + steps + "<div class=note>No BIOS image could be extracted from this update. Pick the maker's BIOS update for this model (.cap/.bin/.rom/.exe).</div></div>"; return; }
    const img = u.data; const ifd = parseIFD(img); const full = hasIfd(img) && ifd.valid;
    BP._dead = { img, name: f[0].name, full, ifd: full ? ifd : null, base: null };
    let h = "<div class='card'>" + steps;
    if (full) {
      const hasD = ifdRegion(ifd, "Descriptor"), hasB = ifdRegion(ifd, "BIOS");
      h += "<b>Full-chip image</b> " + BP.badge("PASS", "has a flash descriptor") + "<div class=note>This update is a complete chip image, so no donor is needed.</div>";
      h += BP.table(["Region", "Size", "Source"], ["Descriptor", "ME", "GbE", "BIOS", "EC", "PDR"].map((n) => deadRegionRow(ifd, n, "maker's update")));
      if (hasD && hasB) { BP._dead.base = img.slice(); h += "<div class=note>Ready to build. The image is generic (no MAC or serial yet) — add them below if you have them.</div>"; }
      else h += "<div class=note>This descriptor is missing the Descriptor or BIOS region; it may be a partial file. Add a same-model donor below.</div>";
      if (!BP._dead.base) h += "<button onclick='BP.deadDonor()'>Add a same-model donor dump…</button>";
    } else {
      h += "<b>BIOS region only</b> " + BP.badge("WARN", "no descriptor / ME") + "<div class=note>This update is just the BIOS part (" + human(img.length) + "). A dead board also needs the flash descriptor and the Intel ME, which this file doesn't contain. Add a <b>same-model donor dump</b> to supply them.</div>";
      h += "<button onclick='BP.deadDonor()'>Add a same-model donor dump…</button>";
    }
    h += "</div><div id='bp-deaddonor'></div>" + deadControls();
    out.innerHTML = h;
  };
  BP.deadDonor = async function () {
    const S = BP._dead; if (!S) return; const f = await BP.pick(false); if (!f.length) return; const box = document.getElementById("bp-deaddonor"); box.innerHTML = "<div class=sub>Reading the donor…</div>";
    const D = await analyze(f[0].name, f[0].buf);
    if (!(D.ifd && D.ifd.valid)) { box.innerHTML = "<div class='card'><div class=note>The donor has no flash descriptor, so it can't supply the descriptor/ME. Use a full dump of the same model.</div></div>"; return; }
    const P = { data: D.data, size: D.size, ifd: D.ifd, bios: D.bios }; const al = BP.alignPayload(P, S.img);
    if (!al.region) { box.innerHTML = "<div class='card'><pre class=mono style='white-space:pre-wrap'>" + E(al.steps.join("\n")) + "</pre><div class=note>The update's BIOS doesn't line up with the donor's BIOS region — the donor may be a different model.</div></div>"; return; }
    const outImg = D.data.slice(); const [base] = BP.biosRange(P); outImg.set(al.region, base);
    S.base = outImg; S.ifd = D.ifd; S.donorName = f[0].name;
    let h = "<div class='card'><b>Assembled from donor + update</b> " + BP.badge("PASS", "full image") + "<pre class=mono style='white-space:pre-wrap'>" + E(al.steps.join("\n")) + "</pre>";
    h += BP.table(["Region", "Size", "Source"], [["Descriptor", "donor"], ["ME", "donor"], ["GbE", "donor (MAC below)"], ["BIOS", "maker's update"], ["EC", "donor"], ["PDR", "donor"]].map(([n, src]) => deadRegionRow(D.ifd, n, src)));
    h += "<div class=note>The donor carries its own machine's MAC, serial and settings — set this board's MAC and serial below, and clean the ME data (ME Rebuild / Download) after loading the result.</div></div>";
    box.innerHTML = h;
  };
  BP.deadBuild = async function () {
    const S = BP._dead; const lg = document.getElementById("bp-deadlog"); lg.hidden = false;
    if (!S || !S.base) { lg.textContent = "Pick a full-chip update, or add a same-model donor, first."; return; }
    const out = S.base.slice(); const A = { data: out, size: out.length, ifd: S.ifd || parseIFD(out) }; const log = []; const warn = [];
    // MAC
    const mac = (document.getElementById("bp-deadmac").value || "").trim().replace(/[-.\s]/g, ":");
    if (mac) { const m = mac.match(/^([0-9A-Fa-f]{2}):?([0-9A-Fa-f]{2}):?([0-9A-Fa-f]{2}):?([0-9A-Fa-f]{2}):?([0-9A-Fa-f]{2}):?([0-9A-Fa-f]{2})$/);
      if (!m) { warn.push("MAC not written: type it as 00:1B:21:AA:BB:CC."); }
      else if (typeof gbeBanks === "function" && A.ifd && A.ifd.valid) { const by = m.slice(1).map((x) => parseInt(x, 16)); const banks = gbeBanks(out, A); const tgt = banks.filter((b) => b.valid).length ? banks.filter((b) => b.valid) : banks;
        if (tgt.length) { for (const b of tgt) { out.set(by, b.base); gbeFixCk(out, b.base); } log.push("MAC " + by.map((x) => x.toString(16).padStart(2, "0").toUpperCase()).join(":") + " written to " + tgt.length + " GbE bank(s), checksum fixed."); }
        else warn.push("MAC not written: no GbE bank in the image."); }
      else warn.push("MAC not written: this image has no Intel GbE region."); }
    // Serial into SMBIOS serial fields
    const ser = (document.getElementById("bp-deadser").value || "").trim();
    if (ser) { let n = 0; for (const fld of identityFields(A, out)) { if (!fld.ro && !fld.mac && !fld.uuid && /serial|service tag/i.test(fld.name) && ser.length <= fld.len) { const s = ser.padEnd(fld.len, " "); for (let k = 0; k < fld.len; k++) out[fld.off + k] = s.charCodeAt(k); n++; } }
      if (n) log.push("Serial \"" + ser + "\" written to " + n + " SMBIOS field(s)."); else warn.push("Serial not written: the update has no SMBIOS serial field short enough (or none decodable). Set it with the maker's tool after the flash."); }
    if (!log.length && !warn.length) log.push("No MAC or serial entered — the image is generic.");
    log.push(...warn.map((w) => "WARNING: " + w));
    log.push(await BP.save(out, (S.name || "rebuilt").replace(/\.[^.]+$/, "") + ".rebuilt.bin"));
    log.push("This is a generic image" + (S.donorName ? " (descriptor/ME/EC from the donor, BIOS from the update)" : " from the maker's update") + ". Read the chip back after writing and compare.");
    lg.textContent = log.join("\n"); BP._deadOut = out;
    const nx = document.getElementById("bp-deadnext"); if (nx) nx.innerHTML = "<button onclick='BP.loadBytes(BP._deadOut, \"rebuilt.bin\")'>Load the result to check it</button>";
  };

  // ---------- register ----------
  BP.card(35, bootGuardCard);
  BP.tab("Build BIOS bin from BIOS update", "Make a clean BIOS from the maker's update file, keeping this board's descriptor, ME, MAC, settings, serials and Windows key.", buildTab);
  BP.tab("Rebuild BIOS for a dead board (no dump)", "No good dump? Build a flashable image from the maker's update (plus a same-model donor for the descriptor and ME when needed), then type in the board's MAC and serial.", deadTab, { needsDump: false });
  BP.tab("Donor check", "Before you flash a donor dump: a go / no-go check of chip size, layout, board number, ME, BIOS, Boot Guard key and microcode against this board.", donorTab);
  BP.tab("NVRAM", "The BIOS settings store: every variable, how full the store is, remove deleted entries, or reset settings to defaults while keeping identity, keys and passwords.", nvramTab, { after: (A) => nvList(A) });
  BP.tab("Identity", "Serial numbers, service tag, model and UUID found in this dump, and copy them into a new image of the same machine.", identityTab);
  BP.tab("CPU microcode", "Which CPUs this BIOS has microcode for (from the FIT and the microcode files). Check a CPU before a swap or upgrade.", microcodeTab);
  BP.bootGuard = (A) => BP.get(A, "bootguard", bootGuard); BP.parseFIT = parseFIT;
})();
