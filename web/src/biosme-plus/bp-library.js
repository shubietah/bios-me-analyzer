/* Firmware library: identify the loaded Intel firmware, search the library index and offer downloads.
 * Data: window.ME_LINKS / ME_LINKS_META (me_links*.js) plus me_library_index.js, which also fills
 * window.ME_LIB_SIG (manifest-signature hash -> ME Analyzer database name). A newer
 * me_library_index.json can be loaded from the tab without rebuilding any app. */
"use strict";
(function () {
  const BP = window.BP;
  if (!BP) return;
  const STORE = "biosme.libraryIndex";
  const NV = "Not independently verified";
  const esc = BP.esc;
  const TYPES = ["RGN", "EXTR", "EXTR-Y", "EXTR-N", "UPD", "OPR", "REC"];
  let SIG = window.ME_LIB_SIG || {};

  function typeLabel(t) {
    if (t === "RGN") return "RGN — stock region";
    if (/^EXTR/.test(t)) return t + " — extracted from a machine or update, not stock";
    if (t === "UPD") return "Update image — not a full ME region";
    if (t === "OPR" || t === "REC") return t + " — SPS " + (t === "OPR" ? "operational" : "recovery") + " image, not a full region";
    return "Component firmware — not a full ME region";
  }
  // Attributes from an ME Analyzer style name: 12.0.93.2331_CON_LP_C_PRD_EXTR
  function parseName(name) {
    const tok = String(name || "").replace(/\.(bin|rom)$/i, "").split("_");
    const up = tok.map((t) => t.toUpperCase());
    const version = (String(name).match(/\d+\.\d+\.\d+\.\d+/) || [])[0] || null;
    const pi = up.findIndex((t) => t === "H" || t === "LP");
    return {
      version,
      cls: up.find((t) => t === "CON" || t === "COR" || t === "SLM") || null,
      plat: pi >= 0 ? up[pi] : null,
      step: pi >= 0 && /^[A-Z]{1,3}$/.test(up[pi + 1] || "") && up[pi + 1] !== "PRD" && up[pi + 1] !== "PRE" ? up[pi + 1] : null,
      release: up.find((t) => t === "PRD" || t === "PRE" || t === "BYP") || null,
      type: TYPES.indexOf(up[up.length - 1]) >= 0 ? up[up.length - 1] : null
    };
  }
  function record(e) {
    const m = (window.ME_LINKS_META || {})[e.n] || {};
    const p = parseName(String(e.s || "") + "_" + (e.r || "") + "_" + (e.t || ""));
    const fam = String(e.f || "").replace(/[\d.]+$/, "").replace(/\s+$/, "") || e.f;
    return {
      e, fam, version: e.v, cls: m.k || p.cls, plat: m.p || p.plat, step: p.step,
      release: e.r || null, type: e.t, size: m.b || null,
      text: (e.f + " " + e.s + " " + e.v + " " + e.t + " " + (e.r || "") + " " + e.n).toLowerCase()
    };
  }
  BP.libraryRecords = () => (window.ME_LINKS || []).filter((e) => /^https:\/\/mega\.nz\//.test(e.l || "")).map(record);
  const vKey = (v) => String(v || "").split(".").map((n) => ("00000" + (+n || 0)).slice(-5)).join(".");

  // Database name of the loaded firmware, from the SHA-256 of its code manifest signature.
  async function sigName(d) {
    if (!d || !window.crypto || !crypto.subtle) return null;
    let tries = 0;
    for (let i = 0x1C; i + 4 < d.length && tries < 40; i++) {
      if (d[i] !== 0x24 || d[i + 1] !== 0x4D || d[i + 2] !== 0x4E || d[i + 3] !== 0x32) continue;
      tries++;
      const h = i - 0x1C;
      for (const [off, len] of [[0x184, 0x100], [0x204, 0x180]]) {
        const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", d.slice(h + off, h + off + len)));
        let hex = "";
        for (let k = 0; k < 8; k++) hex += ("0" + hash[k].toString(16)).slice(-2);
        if (SIG[hex.toUpperCase()]) return SIG[hex.toUpperCase()];
      }
    }
    return null;
  }

  BP.libraryDetect = async function (A) {
    const m = A && A.me;
    if (!m || !m.version) return null;
    const mj = m.version[0];
    const txe = /TXE/i.test(m.family || "");
    const fam = /SPS/i.test(m.family || "") ? (mj >= 4 ? "CSSPS" : "SPS") : txe ? (mj >= 3 ? "CSTXE" : "TXE") : (mj >= 11 ? "CSME" : "ME");
    const out = { fam, version: m.version.join("."), cls: null, plat: null, step: null, release: null, type: null, from: [] };
    const named = await sigName(A.data.subarray(A.meBase || 0));
    const bare = !(A.ifd && A.ifd.valid);
    const fromFile = bare ? parseName(A.name) : null;
    if (named) {
      const p = parseName(named);
      out.cls = p.cls; out.plat = p.plat; out.step = p.step; out.release = p.release; out.dbName = named;
      out.from.push("manifest signature matches " + named);
    }
    try {
      const s = typeof meSkuGuess === "function" ? meSkuGuess(A) : null;
      if (s && s.fw) { out.cls = out.cls || s.token; out.plat = out.plat || s.plat; out.from.push("SKU record in the firmware"); }
    } catch (e) { }
    if (fromFile && fromFile.version === out.version) {
      ["cls", "plat", "step", "release", "type"].forEach((k) => { if (!out[k] && fromFile[k]) out[k] = fromFile[k]; });
      out.from.push("file name");
    }
    // RGN or extracted comes from this dump's own data state, not from the database name.
    try {
      const r = typeof mfsState === "function" ? mfsState(A.data, m, A.meBase || 0)[1] : null;
      if (r != null) out.type = r < 0.02 ? "RGN" : r >= 0.3 ? "EXTR" : out.type;
    } catch (e) { }
    return out;
  };

  // exact = same line, version and every SKU field that is known on both sides.
  BP.libraryMatch = function (q) {
    const same = BP.libraryRecords().filter((r) => r.fam === q.fam && String(r.version).split(".")[0] === q.version.split(".")[0] &&
      (q.fam === "SPS" || q.fam === "TXE" || String(r.version).split(".")[1] === q.version.split(".")[1]));
    const clash = (r) => ["cls", "plat", "step", "release"].some((k) => q[k] && r[k] && q[k] !== r[k]);
    const confirmed = (r) => !!(q.cls && r.cls === q.cls && (!q.plat || r.plat === q.plat) && (!q.step || r.step === q.step));
    const sort = (a, b) => vKey(b.version).localeCompare(vKey(a.version)) || (a.type === "RGN" ? -1 : 1);
    const exact = same.filter((r) => r.version === q.version && !clash(r) && confirmed(r)).sort(sort);
    const alternatives = same.filter((r) => exact.indexOf(r) < 0 && !clash(r)).sort(sort);
    return { exact, alternatives, otherSku: same.filter(clash).length };
  };

  function rowHtml(r) {
    const e = r.e;
    return "<div style='display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:5px 0'>" +
      "<a class='lib-dl' style='border:1px solid #0891b2;border-radius:6px;padding:3px 10px;text-decoration:none' href='" + esc(e.l) + "' target='_blank' rel='noopener noreferrer'>⬇ Download</a>" +
      "<span><b>" + esc(r.fam + " " + e.v) + "</b> " + esc(e.s) + (r.release ? " " + esc(r.release) : "") +
      " <span class=sub>· " + esc(typeLabel(e.t)) + (r.size ? " · " + esc((r.size / 1048576).toFixed(2)) + " MB" : "") +
      (e.nv ? " · " + NV : "") + "</span></span></div>";
  }
  function matchHtml(q) {
    const m = BP.libraryMatch(q);
    let h = "<div class=sub>Detected: " + esc(q.fam + " " + q.version) + " · SKU " + esc(q.cls || "unknown") + " · platform " + esc(q.plat || "unknown") +
      " · stepping " + esc(q.step || "unknown") + " · " + esc(q.release || "PRD/PRE unknown") + " · " + esc(q.type || "RGN/EXTR unknown") +
      (q.from.length ? " (from " + esc(q.from.join("; ")) + ")" : "") + "</div>";
    h += "<div style='margin-top:8px'><b>Exact matches</b></div>" + (m.exact.length ? m.exact.map(rowHtml).join("") : "<div class=sub>None confirmed in the library index.</div>");
    if (m.alternatives.length) {
      h += "<details style='margin-top:8px'><summary><b>Alternatives</b> — " + m.alternatives.length + " other builds, or SKU not confirmed. Check before using.</summary>" +
        m.alternatives.slice(0, 30).map(rowHtml).join("") + "</details>";
    }
    if (m.otherSku) h += "<div class=sub>" + m.otherSku + " file(s) of this line are for another SKU or platform and are not offered.</div>";
    return h;
  }

  // Card under ME Analyzer. Filled after the signature hash has been computed.
  BP.libraryCard = function (A) {
    if (!A || !A.me || !A.me.version) return "";
    const id = BP.uid("lib");
    let n = 0;
    const fill = () => {
      const el = document.getElementById(id);
      if (!el) { if (++n < 50) setTimeout(fill, 100); return; }
      BP.libraryDetect(A).then((q) => { el.innerHTML = matchHtml(q); }).catch((e) => { el.textContent = "Library check failed: " + e.message; });
    };
    setTimeout(fill, 0);
    return "<div class='card'><div style='font-size:15px;font-weight:700'>Firmware library matches</div><div id='" + id + "'><span class=sub>Checking…</span></div></div>";
  };

  BP.libraryUseIndex = function (doc) {
    if (!doc || !Array.isArray(doc.links) || typeof doc.meta !== "object") throw new Error("not a firmware index file");
    const L = window.ME_LINKS || (window.ME_LINKS = []);
    const M = window.ME_LINKS_META || (window.ME_LINKS_META = {});
    const have = new Set(L.map((e) => e.l));
    let added = 0;
    for (const e of doc.links) {
      if (!/^https:\/\/mega\.nz\/file\/[A-Za-z0-9_-]+#[A-Za-z0-9_-]+$/.test(e.l || "") || have.has(e.l)) continue;
      e.nv = 1; L.push(e); have.add(e.l); added++;
      if (doc.meta[e.n] && !M[e.n]) M[e.n] = doc.meta[e.n];
    }
    if (doc.sig) SIG = Object.assign({}, SIG, doc.sig);
    return added;
  };
  try { const s = localStorage.getItem(STORE); if (s) BP.libraryUseIndex(JSON.parse(s)); } catch (e) { }

  function search(text) {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    return BP.libraryRecords().filter((r) => words.every((w) => r.text.indexOf(w) >= 0))
      .sort((a, b) => a.fam.localeCompare(b.fam) || vKey(b.version).localeCompare(vKey(a.version)));
  }
  function libraryTab(A) {
    return "<div class=card><b>Search the firmware library</b><div class=sub>Family, version, SKU, H/LP or type — for example: csme 12.0 con lp. " + NV + ": check the SKU before flashing.</div>" +
      "<input id=lib-q type=search placeholder='csme 12.0.93 cor h' style='width:100%;max-width:420px;margin:8px 0;padding:6px'><div id=lib-out></div>" +
      "<div style='margin-top:10px'><button id=lib-load>Load a newer index file…</button> <span class=sub id=lib-msg></span>" +
      "<div class=sub style='margin-top:6px'><a href='/biosme-plus/me_library_index.json' download>Download the index for the desktop tool</a> — put it next to the program.</div></div></div>" +
      (A && A.me && A.me.version ? BP.libraryCard(A) : "");
  }
  function wireTab(A, el) {
    const q = el.querySelector("#lib-q"), out = el.querySelector("#lib-out");
    const show = () => {
      const all = search(q.value);
      out.innerHTML = "<div class=sub>" + all.length + " file(s)" + (all.length > 50 ? ", first 50 shown" : "") + "</div>" + all.slice(0, 50).map(rowHtml).join("");
    };
    q.oninput = show;
    el.querySelector("#lib-load").onclick = async () => {
      const msg = el.querySelector("#lib-msg");
      const picks = await BP.pick(false, ".json");
      if (!picks.length) return;
      try {
        const text = new TextDecoder().decode(new Uint8Array(picks[0].buf));
        const added = BP.libraryUseIndex(JSON.parse(text));
        try { localStorage.setItem(STORE, text); msg.textContent = added + " new record(s) loaded and remembered."; }
        catch (e) { msg.textContent = added + " new record(s) loaded for this session (too large to remember)."; }
        show();
      } catch (e) { msg.textContent = "Could not load: " + e.message; }
    };
    show();
  }
  BP.tab("Firmware library", "Search the Intel firmware library and download the file that matches this board.", libraryTab, { needsDump: false, after: wireTab });
})();
