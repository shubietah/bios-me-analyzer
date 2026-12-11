/* BIOS-ME Toolkit — Hex editor tab (stage 1).
 * A virtualised hex viewer/editor that stays smooth on 16–32 MB dumps: only the
 * visible rows are in the DOM. Open any .bin or edit the loaded dump; offsets,
 * hex and ASCII; go-to-offset; search (hex or text); overwrite-edit bytes; save.
 * Everything runs locally in the browser. Later stages add the full HxD feature set. */
"use strict";
(function () {
  const BP = window.BP; if (!BP) return;
  let ROW = 16;                 // bytes per row (adjustable: 8 / 16 / 32)
  let OFFBASE = 16;             // offset display base: 16 hex, 10 dec, 8 oct
  let ENC = "ascii";            // text column encoding: ascii / latin1 / cp437 / utf8
  let GROUP = 0;                // byte grouping for the hex column (0 = off, else 1/2/4/8)
  const RH = 19;                // row height in px, must match CSS
  let HX = null;                // {buf, name, edits:Set<offset>, cursor, nibble, scrollTop}
  let V = null;                 // live view handle {host, draw, el} so actions redraw without a full rebuild
  const hex2 = (v) => v.toString(16).padStart(2, "0").toUpperCase();
  const hex8 = (v) => (v >>> 0).toString(16).padStart(8, "0").toUpperCase();
  const offStr = (o) => OFFBASE === 16 ? hex8(o) : (OFFBASE === 10 ? o.toString(10).padStart(10, "0") : o.toString(8).padStart(11, "0"));
  // CP437 high-half (0x80-0xFF) for the classic DOS/BIOS look HxD uses.
  const CP437 = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";
  function encChar(c) {
    if (ENC === "latin1") return (c === 0 || (c >= 0x7F && c < 0xA0)) ? "." : String.fromCharCode(c);
    if (ENC === "cp437") return c < 0x20 ? "." : (c < 0x80 ? String.fromCharCode(c) : CP437.charAt(c - 0x80) || ".");
    return (c >= 0x20 && c < 0x7F) ? String.fromCharCode(c) : "."; // ascii (utf8 handled per-row)
  }
  const printable = (c) => (c >= 0x20 && c < 0x7F) ? String.fromCharCode(c) : ".";
  // region colour-coding (classes defined in biosme.html) + legend swatch colours
  const REGCLS = { Descriptor: "rD", BIOS: "rB", ME: "rM", GbE: "rG", PDR: "rP", EC: "rE", Microcode: "rU" };
  const LEGCOLOR = { rD: "rgba(130,140,150,.6)", rB: "rgba(70,130,220,.8)", rM: "rgba(230,130,40,.8)", rG: "rgba(70,195,110,.8)", rP: "rgba(175,110,225,.8)", rE: "rgba(60,195,205,.8)", rU: "rgba(185,145,90,.8)" };

  // Work out which bytes belong to which flash region, and where the password stores are,
  // so the view can colour them. Uses the main page's parsers; stays silent if they're absent.
  function computeMeta(H) {
    H.meta = { regions: [], pw: [] };
    const d = H.buf;
    try {
      const ifd = (typeof parseIFD === "function") ? parseIFD(d) : null;
      if (ifd && ifd.valid) for (const r of ifd.regions) if (r.used && r.size > 0) H.meta.regions.push({ name: r.name, base: r.base, end: r.end, cls: REGCLS[r.name] || "" });
    } catch (e) { }
    try {
      let bios = null; try { if (typeof scanBios === "function") bios = scanBios(d, 0); } catch (e) { }
      if (typeof scanPasswords === "function") for (const p of scanPasswords(d, bios)) if (p.start != null && p.end > p.start && p.end - p.start < 0x20000) H.meta.pw.push({ start: p.start, end: p.end, label: (p.vendor || "") + " " + (p.where || "password store") });
    } catch (e) { }
    // Optional hook so other toolkit pages (ECU) can add their own coloured areas.
    try { if (typeof BP.hxMetaHook === "function") BP.hxMetaHook(H); } catch (e) { }
  }
  function adopt(bytes, name, src) {
    HX = { buf: new Uint8Array(bytes), name: name || "dump.bin", edits: new Set(), cursor: 0, nibble: 0, scrollTop: 0, undo: [], redo: [], sel: null, marks: new Set(), src: src || null };
    computeMeta(HX);
  }
  // ---------- undo / redo ----------
  function recOne(o, prev) { if (!HX) return; HX.undo.push({ o, prev }); if (HX.undo.length > 100000) HX.undo.shift(); HX.redo.length = 0; }
  function recBatch(entries) { if (HX && entries.length) { HX.undo.push({ batch: entries }); HX.redo.length = 0; } }
  function applyUndo(stackFrom, stackTo) {
    if (!HX || !stackFrom.length) return false; const e = stackFrom.pop();
    if (e.snap) { stackTo.push({ snap: HX.buf.slice(), edits: new Set(HX.edits) }); HX.buf = e.snap; HX.edits = e.edits; HX.sel = null; HX.cursor = Math.min(HX.cursor, HX.buf.length - 1); computeMeta(HX); if (V) V.relayout(); return true; }
    if (e.batch) { const re = []; for (const x of e.batch) { re.push({ o: x.o, prev: HX.buf[x.o] }); HX.buf[x.o] = x.prev; HX.edits.add(x.o); } stackTo.push({ batch: re }); HX.cursor = e.batch[0].o; }
    else { stackTo.push({ o: e.o, prev: HX.buf[e.o] }); HX.buf[e.o] = e.prev; HX.edits.add(e.o); HX.cursor = e.o; }
    return true;
  }
  const selRange = () => { if (!HX || !HX.sel) return null; const a = Math.min(HX.sel.a, HX.sel.b), b = Math.max(HX.sel.a, HX.sel.b); return [a, b]; };
  function refresh() { if (V) { V.draw(); updateStatus(V.el); } }
  BP.hxReset = function () { HX = null; }; // forget the editor buffer (a new file was loaded)
  // Adopt the current dump. Re-adopt whenever a different dump is loaded (HX.src tracks which
  // dump the buffer came from) so the editor never keeps a stale buffer/name from a previous file.
  // A file opened directly in the editor (hxOpen, HX.src===null) is left alone.
  function ensure(A) {
    if (A && A.data) {
      if (!HX) adopt(A.data, A.name, A.data);
      else if (HX.src && HX.src !== A.data) adopt(A.data, A.name, A.data);
    }
    return HX;
  }

  // ---------- virtualised rendering ----------
  function mount(A, el) {
    const H = ensure(A); const host = el.querySelector("#hx-view"); if (!host) return;
    const total = H ? H.buf.length : 0; const rows = Math.ceil(total / ROW);
    const spacer = host.querySelector("#hx-spacer"), rowsEl = host.querySelector("#hx-rows");
    if (!H) return;
    spacer.style.height = (rows * RH) + "px";
    const draw = () => {
      const st = host.scrollTop; H.scrollTop = st;
      const vis = Math.ceil(host.clientHeight / RH) + 4;
      let first = Math.max(0, Math.floor(st / RH) - 2);
      const last = Math.min(rows, first + vis);
      rowsEl.style.transform = "translateY(" + (first * RH) + "px)";
      const M = H.meta || { regions: [], pw: [] };
      const regAt = (o) => { for (const g of M.regions) if (o >= g.base && o < g.end) return g.cls; return ""; };
      const pwAt = (o) => { for (const p of M.pw) if (o >= p.start && o < p.end) return true; return false; };
      const sr = selRange();
      let out = "";
      for (let r = first; r < last; r++) {
        const base = r * ROW; let hx = "", as = "";
        for (let c = 0; c < ROW; c++) {
          const o = base + c; if (o >= total) { hx += "<span class='hx-b hx-pad'>  </span>"; continue; }
          const b = H.buf[o]; const zf = b === 0 ? " hx-z" : (b === 0xFF ? " hx-f" : ""); const grp = (GROUP && ((c + 1) % GROUP === 0) && c < ROW - 1) ? " hx-grp" : ""; const extra = (regAt(o) ? " " + regAt(o) : "") + zf + (pwAt(o) ? " hx-pw" : "") + (H.marks.has(o) ? " hx-mark" : "") + (sr && o >= sr[0] && o <= sr[1] ? " hx-sel" : "") + (H.edits.has(o) ? " hx-ed" : "") + (o === H.cursor ? " hx-cur" : "");
          hx += "<span class='hx-b" + extra + grp + "' data-o='" + o + "'>" + hex2(b) + "</span>";
          as += "<span class='hx-a" + extra + "' data-o='" + o + "'>" + BP.esc(encChar(b)) + "</span>";
        }
        // UTF-8 view: decode the whole row (per-byte click mapping drops to the hex column only).
        if (ENC === "utf8") { let s = ""; try { s = new TextDecoder("utf-8", { fatal: false }).decode(H.buf.subarray(base, Math.min(total, base + ROW))).replace(/[\u0000-\u001F]/g, "."); } catch (e) { s = ""; } as = "<span class='hx-a'>" + BP.esc(s) + "</span>"; }
        out += "<div class='hx-row'><span class='hx-off'>" + offStr(base) + "</span><span class='hx-hex'>" + hx + "</span><span class='hx-asc'>" + as + "</span></div>";
      }
      rowsEl.innerHTML = out;
    };
    host.onscroll = draw;
    // The tab is hidden (height 0) when first built; redraw once it becomes visible or resizes.
    try { new ResizeObserver(draw).observe(host); } catch (e) { }
    const relayout = () => { const rr = Math.ceil(H.buf.length / ROW); spacer.style.height = (rr * RH) + "px"; draw(); };
    V = { host, draw, el, relayout };
    host.scrollTop = H.scrollTop || 0;
    host.style.userSelect = "none"; host.style.webkitUserSelect = "none"; // byte selection, not native text selection
    draw();
    // Proper byte-range selection: drag or shift-click in the hex OR ascii pane; both panes mirror it.
    const oAt = (e) => { const t = e.target.closest("[data-o]"); return t ? +t.dataset.o : -1; };
    let dragging = false;
    rowsEl.onmousedown = (e) => { if (e.button !== 0) return; const o = oAt(e); if (o < 0) return; dragging = true; H.sel = e.shiftKey ? { a: (H.sel ? H.sel.a : H.cursor), b: o } : { a: o, b: o }; H.cursor = o; H.nibble = 0; draw(); updateStatus(el); e.preventDefault(); };
    rowsEl.onmousemove = (e) => { if (!dragging) return; const o = oAt(e); if (o < 0) return; H.sel = { a: (H.sel ? H.sel.a : o), b: o }; H.cursor = o; draw(); updateStatus(el); };
    const endDrag = () => { if (!dragging) return; dragging = false; if (H.sel && H.sel.a === H.sel.b) H.sel = null; updateStatus(el); };
    V.endDrag = endDrag;
    rowsEl.onmouseup = endDrag; if (!mount._updoc) { mount._updoc = true; document.addEventListener("mouseup", () => { if (V && V.endDrag) V.endDrag(); }); }
    // right-click a byte: open the selection context menu (keeps the selection if the click is inside it)
    rowsEl.oncontextmenu = (e) => { const o = oAt(e); if (o < 0) return; const sr = selRange(); if (!(sr && o >= sr[0] && o <= sr[1])) { H.sel = { a: o, b: o }; H.cursor = o; draw(); } e.preventDefault(); BP.hxCtxMenu(e.clientX, e.clientY); updateStatus(el); };
    // keyboard: arrows move (shift extends the selection), hex digits overwrite, Ctrl+Z/Y undo/redo,
    // Ctrl+B bookmark, Ctrl+A select all, Ctrl+C copy the selection as hex.
    host.tabIndex = 0;
    host.onkeydown = (e) => {
      if (!H) return; const n = H.buf.length;
      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === "z" && !e.shiftKey) { BP.hxUndo(); e.preventDefault(); return; }
        if (k === "y" || (k === "z" && e.shiftKey)) { BP.hxRedo(); e.preventDefault(); return; }
        if (k === "b") { toggleMark(H.cursor); e.preventDefault(); return; }
        if (k === "a") { H.sel = { a: 0, b: n - 1 }; e.preventDefault(); draw(); updateStatus(el); return; }
        if (k === "c") { BP.hxCopySel(); e.preventDefault(); return; }
        if (k === "g") { BP.hxDlg("goto"); e.preventDefault(); return; }       // Ctrl+G go to
        if (k === "f") { BP.hxDlg("replace"); e.preventDefault(); return; }     // Ctrl+F find/replace
        if (k === "h") { BP.hxDlg("replace"); e.preventDefault(); return; }     // Ctrl+H replace
        if (k === "s") { BP.hxSave(); e.preventDefault(); return; }             // Ctrl+S save
        return;
      }
      if (e.key === "F3") { BP.hxSearch(e.shiftKey ? -1 : 1); e.preventDefault(); return; } // F3 / Shift+F3 find next/prev
      const prev = H.cursor; let moved = true;
      if (e.key === "ArrowRight") { H.cursor = Math.min(n - 1, H.cursor + 1); H.nibble = 0; }
      else if (e.key === "ArrowLeft") { H.cursor = Math.max(0, H.cursor - 1); H.nibble = 0; }
      else if (e.key === "ArrowDown") { H.cursor = Math.min(n - 1, H.cursor + ROW); }
      else if (e.key === "ArrowUp") { H.cursor = Math.max(0, H.cursor - ROW); }
      else if (e.key === "PageDown") { H.cursor = Math.min(n - 1, H.cursor + ROW * 20); }
      else if (e.key === "PageUp") { H.cursor = Math.max(0, H.cursor - ROW * 20); }
      else moved = false;
      if (moved) { H.sel = e.shiftKey ? { a: (H.sel ? H.sel.a : prev), b: H.cursor } : null; e.preventDefault(); scrollCursorIntoView(host); draw(); updateStatus(el); return; }
      if (/^[0-9a-fA-F]$/.test(e.key)) {
        const v = parseInt(e.key, 16), o = H.cursor, cur = H.buf[o];
        if (H.nibble === 0) { recOne(o, cur); H.buf[o] = (v << 4) | (cur & 0x0F); H.edits.add(o); H.nibble = 1; }
        else { H.buf[o] = (cur & 0xF0) | v; H.edits.add(o); H.nibble = 0; H.cursor = Math.min(n - 1, o + 1); }
      } else return;
      e.preventDefault(); scrollCursorIntoView(host); draw(); updateStatus(el);
    };
    updateStatus(el);
  }
  function toggleMark(o) { if (!HX) return; if (HX.marks.has(o)) HX.marks.delete(o); else HX.marks.add(o); refresh(); }
  function scrollCursorIntoView(host) {
    if (!HX) return; const y = Math.floor(HX.cursor / ROW) * RH;
    if (y < host.scrollTop) host.scrollTop = y;
    else if (y > host.scrollTop + host.clientHeight - RH) host.scrollTop = y - host.clientHeight + RH;
  }
  function updateStatus(el) {
    const s = el.querySelector("#hx-status"); if (s && HX) {
      const o = HX.cursor, b = HX.buf[o]; const reg = regionNameAt(o); const sr = selRange();
      s.innerHTML = "Offset <b class=mono>" + hex8(o) + "</b> (" + o.toLocaleString() + ") · byte <b class=mono>" + hex2(b) + "</b> (" + b + ")" + (reg ? " · <b>" + BP.esc(reg) + "</b>" : "") +
        (sr ? " · <b style='color:var(--accent)'>Selected " + hex8(sr[0]) + "–" + hex8(sr[1]) + " (" + (sr[1] - sr[0] + 1).toLocaleString() + " bytes)</b>" : "") + " · " +
        HX.edits.size + " edited · " + BP.esc(HX.name) + " · " + human(HX.buf.length);
    }
    inspect(el); updatePanels();
  }
  function regionNameAt(o) { if (!HX || !HX.meta) return ""; for (const g of HX.meta.regions) if (o >= g.base && o < g.end) return g.name; for (const p of HX.meta.pw) if (o >= p.start && o < p.end) return "password store"; return ""; }
  BP.hxGotoVal = function (o) { if (!HX || !V) return; if (o < 0 || o >= HX.buf.length) return; HX.cursor = o; HX.nibble = 0; centreOn(o); V.host.focus(); };
  function guidMixed(d, o) { // same mixed-endian layout the main parser uses
    const h = (x) => x.toString(16).padStart(2, "0").toUpperCase();
    const le = (a, n) => { let s = ""; for (let i = n - 1; i >= 0; i--) s += h(d[a + i]); return s; };
    const be = (a, n) => { let s = ""; for (let i = 0; i < n; i++) s += h(d[a + i]); return s; };
    return le(o, 4) + "-" + le(o + 4, 2) + "-" + le(o + 6, 2) + "-" + be(o + 8, 2) + "-" + be(o + 10, 6);
  }
  function fmtEpoch(ms) { if (!isFinite(ms) || ms < -62135596800000 || ms > 253402300799000) return "—"; try { return new Date(ms).toISOString().replace("T", " ").replace(".000Z", " UTC"); } catch (e) { return "—"; } }
  function dosDate(v) { const d = v & 0x1F, m = (v >> 5) & 0x0F, y = 1980 + ((v >> 9) & 0x7F); const t = (v >> 16) & 0xFFFF; const sec = (t & 0x1F) * 2, min = (t >> 5) & 0x3F, hr = (t >> 11) & 0x1F; if (m < 1 || m > 12 || d < 1 || d > 31) return "—"; return y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0") + " " + String(hr).padStart(2, "0") + ":" + String(min).padStart(2, "0") + ":" + String(sec).padStart(2, "0"); }
  function leb128(d, o, max) { let r = 0n, sh = 0n, i = 0; while (o + i < d.length && i < 10) { const b = d[o + i]; r |= BigInt(b & 0x7F) << sh; i++; if (!(b & 0x80)) return r.toString() + " (" + i + " B)"; sh += 7n; } return "—"; }
  // Data inspector: how the bytes at the cursor read as common integer, float, GUID and time types.
  function inspect(el) {
    const box = el.querySelector("#hx-insp"); if (!box || !HX) return; const d = HX.buf, o = HX.cursor; const avail = d.length - o;
    const dv = new DataView(d.buffer, d.byteOffset, d.length);
    const g = (fn, n, le) => { if (avail < n) return "—"; try { const v = dv[fn](o, le); return (typeof v === "bigint") ? v.toString() : v; } catch (e) { return "—"; } };
    const gf = (fn, n, le) => { if (avail < n) return "—"; try { return (+dv[fn](o, le).toPrecision(7)).toString(); } catch (e) { return "—"; } };
    const pair = (label, fn, n) => "<tr><td>" + label + "</td><td class=mono>" + g(fn, n, true) + "</td><td class=mono>" + g(fn, n, false) + "</td></tr>";
    const b = d[o];
    const u32le = avail >= 4 ? dv.getUint32(o, true) : null;
    const u64le = avail >= 8 ? dv.getBigUint64(o, true) : null;
    const gotoU32 = (u32le != null && u32le < d.length) ? " <button class=hexjump onclick='BP.hxGotoVal(" + u32le + ")'>go→</button>" : "";
    const gotoU64 = (u64le != null && u64le < BigInt(d.length)) ? " <button class=hexjump onclick='BP.hxGotoVal(" + Number(u64le) + ")'>go→</button>" : "";
    const timeT = (u32le != null) ? fmtEpoch(u32le * 1000) : "—";
    const fileTime = (u64le != null) ? fmtEpoch(Number(u64le / 10000n - 11644473600000n)) : "—";
    const dos = (u32le != null) ? dosDate(u32le) : "—";
    box.innerHTML = "<table class=hx-insp><tr><td></td><td>little-endian</td><td>big-endian</td></tr>" +
      "<tr><td>int8 / uint8</td><td class=mono>" + (avail ? dv.getInt8(o) : "—") + "</td><td class=mono>" + (avail ? b : "—") + "</td></tr>" +
      pair("int16", "getInt16", 2) + pair("uint16", "getUint16", 2) +
      "<tr><td>uint32" + gotoU32 + "</td><td class=mono>" + g("getUint32", 4, true) + "</td><td class=mono>" + g("getUint32", 4, false) + "</td></tr>" +
      pair("int32", "getInt32", 4) +
      "<tr><td>uint64" + gotoU64 + "</td><td class=mono>" + g("getBigUint64", 8, true) + "</td><td class=mono>" + g("getBigUint64", 8, false) + "</td></tr>" +
      "<tr><td>float32</td><td class=mono>" + gf("getFloat32", 4, true) + "</td><td class=mono>" + gf("getFloat32", 4, false) + "</td></tr>" +
      "<tr><td>float64</td><td class=mono>" + gf("getFloat64", 8, true) + "</td><td class=mono>" + gf("getFloat64", 8, false) + "</td></tr>" +
      "<tr><td>LEB128 (uns.)</td><td class=mono colspan=2>" + (avail ? leb128(d, o) : "—") + "</td></tr>" +
      "<tr><td>GUID</td><td class=mono colspan=2>" + (avail >= 16 ? guidMixed(d, o) : "—") + "</td></tr>" +
      "<tr><td>time_t (LE)</td><td class=mono colspan=2>" + timeT + "</td></tr>" +
      "<tr><td>FILETIME (LE)</td><td class=mono colspan=2>" + fileTime + "</td></tr>" +
      "<tr><td>DOS date/time</td><td class=mono colspan=2>" + dos + "</td></tr>" +
      "<tr><td>binary · char</td><td class=mono>" + (avail ? b.toString(2).padStart(8, "0") : "—") + "</td><td class=mono>" + (avail ? BP.esc(printable(b)) : "—") + "</td></tr></table>";
  }
  function human(n) { const u = ["B", "KB", "MB", "GB"]; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return (i === 0 ? n : n.toFixed(1)) + " " + u[i]; }

  // ---------- actions ----------
  function centreOn(o) { if (!V) return; V.host.scrollTop = Math.max(0, Math.floor(o / ROW) * RH - V.host.clientHeight / 2); V.draw(); updateStatus(V.el); }
  BP.hxRegion = function (base) { if (!HX || !V) return; HX.cursor = Math.max(0, Math.min(HX.buf.length - 1, base | 0)); HX.nibble = 0; centreOn(HX.cursor); V.host.focus(); };
  // ---------- View: bytes per row, offset base, 00/FF colouring ----------
  BP.hxSetRow = function (n) { ROW = (+n === 8 || +n === 32) ? +n : 16; if (V) V.relayout(); updateStatus(V ? V.el : document); };
  BP.hxSetBase = function (b) { OFFBASE = (+b === 10 || +b === 8) ? +b : 16; if (V) V.draw(); };
  BP.hxToggle00 = function (on) { document.body.classList.toggle("hx-mark00", (on == null) ? !document.body.classList.contains("hx-mark00") : !!on); syncViewChecks(); };
  BP.hxSetEnc = function (e) { ENC = ["latin1", "cp437", "utf8"].includes(e) ? e : "ascii"; if (V) V.draw(); syncViewChecks(); };
  BP.hxSetGroup = function (n) { GROUP = [1, 2, 4, 8].includes(+n) ? +n : 0; if (V) V.draw(); syncViewChecks(); };
  BP.hxTogglePanel = function (which) { const el = document.getElementById("hx-panel-" + which); if (el) el.hidden = !el.hidden; syncViewChecks(); };
  function syncViewChecks() { // reflect current toggles in the View menu check marks
    const set = (id, on) => { const e = document.getElementById(id); if (e) e.classList.toggle("on", !!on); };
    set("vck-insp", !(document.getElementById("hx-panel-insp") || {}).hidden);
    set("vck-cksum", !(document.getElementById("hx-panel-cksum") || {}).hidden);
    set("vck-00", document.body.classList.contains("hx-mark00"));
    document.querySelectorAll("[data-vrow]").forEach((e) => e.classList.toggle("on", +e.dataset.vrow === ROW));
    document.querySelectorAll("[data-vbase]").forEach((e) => e.classList.toggle("on", +e.dataset.vbase === OFFBASE));
    document.querySelectorAll("[data-venc]").forEach((e) => e.classList.toggle("on", e.dataset.venc === ENC));
    document.querySelectorAll("[data-vgrp]").forEach((e) => e.classList.toggle("on", +e.dataset.vgrp === GROUP));
  }
  // Copy the selection (or cursor byte) as readable text.
  BP.hxCopyText = async function () { if (!HX) return; const [a, b] = selOrCursor(); let s = ""; for (let i = a; i <= b; i++) s += encChar(HX.buf[i]); return clip(s, "Copied " + (b - a + 1) + " byte(s) as text."); };
  // Save the current selection as its own .bin.
  BP.hxSaveSelection = async function () { if (!HX) return; const sr = selRange(); if (!sr) { alert("Select bytes first (shift-click or shift-arrows)."); return; } const [a, b] = sr; const base = HX.name.replace(/\.[^.]+$/, ""); const msg = await BP.save(HX.buf.subarray(a, b + 1), base + "." + hex8(a) + "-" + hex8(b) + ".bin"); alert(msg); };
  // Split the file at an offset into two .bin files (Tools).
  BP.hxSplit = async function () { if (!HX) return; const v = (document.getElementById("hx-split-at") || {}).value || ""; const o = /^0x/i.test(v) ? parseInt(v, 16) : parseInt(v, 10); if (isNaN(o) || o <= 0 || o >= HX.buf.length) { flash("hx-split-at"); return; } const base = HX.name.replace(/\.[^.]+$/, ""); const m1 = await BP.save(HX.buf.subarray(0, o), base + ".part1_0-" + hex8(o - 1) + ".bin"); const m2 = await BP.save(HX.buf.subarray(o), base + ".part2_" + hex8(o) + "-end.bin"); BP.hxDlgClose(); alert(m1 + "\n" + m2); };
  // ---------- menu bar + dialogs ----------
  BP.hxMenu = function (btn) { const m = btn.parentNode; const open = m.classList.contains("open"); document.querySelectorAll(".hx-menu.open").forEach((x) => x.classList.remove("open")); if (!open) m.classList.add("open"); };
  if (!window.__hxMenuDoc) { window.__hxMenuDoc = true; document.addEventListener("click", (e) => { if (!e.target.closest(".hx-menu")) document.querySelectorAll(".hx-menu.open").forEach((x) => x.classList.remove("open")); }); }
  const DLG = {
    goto: { title: "Go to offset", body: "<div class=row><input class=inp id='hx-goto' placeholder='hex (0x680000) or decimal' size=24></div>", ok: "Go", run: "BP.hxGoto();BP.hxDlgClose()" },
    block: { title: "Select block", body: "<div class=row>Start <input class=inp id='hx-blk-start' placeholder='0x680000' size=12> Length <input class=inp id='hx-blk-len' placeholder='0x1000' size=12></div>", ok: "Select", run: "BP.hxSelectBlock();BP.hxDlgClose()" },
    insert: { title: "Insert bytes", body: "<div class=row><input class=inp id='hx-ins-n' placeholder='count' size=6> bytes of <input class=inp id='hx-ins-v' placeholder='00' size=3> at the cursor</div>", ok: "Insert", run: "BP.hxInsert();BP.hxDlgClose()" },
    fill: { title: "Fill selection", body: "<div class=row>Fill the selection with byte <input class=inp id='hx-fill' placeholder='FF' size=3></div><div class=sub>Select bytes in the grid first (shift-click or shift-arrows).</div>", ok: "Fill", run: "BP.hxFill();BP.hxDlgClose()" },
    replace: { title: "Replace", body: "<div class=row><select id='hx-find-mode'><option value=text selected>Text</option><option value=hex>Hex</option></select><input class=inp id='hx-find' placeholder='search' size=20></div><div class=row><input class=inp id='hx-rep' placeholder='replacement, same length' size=24></div><div class=sub id='hx-repres'></div>", ok: "Replace all", ok2: "Replace next", run: "BP.hxReplace(true)", run2: "BP.hxReplace(false)" },
    split: { title: "Split file", body: "<div class=row>Split at offset <input class=inp id='hx-split-at' placeholder='0x800000' size=12></div><div class=sub>Writes two .bin files: before and from the offset. For two-chip images the Two chips tab also auto-detects the split point.</div>", ok: "Split", run: "BP.hxSplit()" }
  };
  BP.hxDlg = function (kind) { const d = DLG[kind]; const host = document.getElementById("hx-dialog"); if (!d || !host) return;
    const esc2 = (t) => t;
    host.innerHTML = "<div class=hx-dlg-card><h3>" + BP.esc(d.title) + "</h3>" + d.body +
      "<div class=acts><button onclick='BP.hxDlgClose()'>Cancel</button>" + (d.run2 ? "<button onclick=\"" + d.run2 + "\">" + BP.esc(d.ok2) + "</button>" : "") + "<button class='' onclick=\"" + d.run + "\">" + BP.esc(d.ok) + "</button></div></div>";
    host.hidden = false; const f = host.querySelector("input"); if (f) setTimeout(() => f.focus(), 20);
    if (kind === "fill" || kind === "replace") updatePanels();
  };
  BP.hxDlgClose = function () { const host = document.getElementById("hx-dialog"); if (host) { host.hidden = true; host.innerHTML = ""; } if (V) V.host.focus(); };
  // ---------- Copy-as (hex / C array / Base64) and copy offset ----------
  function selOrCursor() { const sr = selRange(); if (sr) return sr; return [HX.cursor, HX.cursor]; }
  function b64(bytes) { let s = ""; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); try { return btoa(s); } catch (e) { return ""; } }
  async function clip(text, note) { const info = document.getElementById("hx-selinfo"); try { await navigator.clipboard.writeText(text); if (info) info.textContent = note; } catch (e) { if (info) info.textContent = note + " (clipboard blocked) — " + text.slice(0, 160) + (text.length > 160 ? " …" : ""); } }
  BP.hxCopyAs = async function (kind) {
    if (!HX) return; const [a, b] = selOrCursor(); const sub = HX.buf.subarray(a, b + 1); const cnt = b - a + 1;
    if (kind === "offset") { return clip(OFFBASE === 16 ? "0x" + hex8(HX.cursor) : HX.cursor.toString(OFFBASE), "Copied offset " + (OFFBASE === 16 ? "0x" + hex8(HX.cursor) : HX.cursor)); }
    if (kind === "c") { const body = [...sub].map((x) => "0x" + hex2(x)).join(", "); return clip("unsigned char data[" + cnt + "] = { " + body + " };", "Copied " + cnt + " byte(s) as a C array."); }
    if (kind === "base64") { return clip(b64(sub), "Copied " + cnt + " byte(s) as Base64."); }
    return clip([...sub].map(hex2).join(" "), "Copied " + cnt + " byte(s) as hex.");
  };
  // Select a block by start + length (HxD "Select block").
  BP.hxSelectBlock = function () {
    if (!HX || !V) return; const sv = (document.getElementById("hx-blk-start").value || "").trim(); const lv = (document.getElementById("hx-blk-len").value || "").trim();
    const pn = (v) => /^0x/i.test(v) ? parseInt(v, 16) : (/^[0-9]+$/.test(v) ? parseInt(v, 10) : parseInt(v, 16));
    const s = pn(sv), ln = pn(lv); if (isNaN(s) || isNaN(ln) || ln < 1 || s < 0 || s >= HX.buf.length) { flash("hx-blk-start"); return; }
    const e = Math.min(HX.buf.length - 1, s + ln - 1); HX.sel = { a: s, b: e }; HX.cursor = s; centreOn(s); refresh();
  };
  // ---------- Insert / delete bytes (structural; snapshot undo) ----------
  function structUndo(prevBuf, prevEdits) { HX.undo.push({ snap: prevBuf, edits: prevEdits }); if (HX.undo.length > 60) HX.undo.shift(); HX.redo.length = 0; }
  BP.hxInsert = function () {
    if (!HX) return; const nv = (document.getElementById("hx-ins-n").value || "").trim(); const vv = (document.getElementById("hx-ins-v").value || "00").trim();
    const n = /^0x/i.test(nv) ? parseInt(nv, 16) : parseInt(nv, 10); if (isNaN(n) || n < 1 || n > 1048576) { flash("hx-ins-n"); return; }
    if (!/^[0-9a-fA-F]{1,2}$/.test(vv)) { flash("hx-ins-v"); return; }
    const by = parseInt(vv, 16), at = HX.cursor; const prev = HX.buf;
    structUndo(prev.slice(), new Set(HX.edits));
    const nb = new Uint8Array(prev.length + n); nb.set(prev.subarray(0, at), 0); nb.fill(by, at, at + n); nb.set(prev.subarray(at), at + n);
    HX.buf = nb; const ne = new Set(); HX.edits.forEach((o) => ne.add(o >= at ? o + n : o)); for (let k = 0; k < n; k++) ne.add(at + k); HX.edits = ne;
    computeMeta(HX); if (V) V.relayout(); const r = document.getElementById("hx-struct"); if (r) r.textContent = "Inserted " + n + " byte(s) of " + hex2(by) + " at " + hex8(at) + ". Size now " + human(HX.buf.length) + "."; refresh();
  };
  BP.hxDelete = function () {
    if (!HX) return; const sr = selRange(); if (!sr) { const r = document.getElementById("hx-struct"); if (r) r.textContent = "Select the bytes to delete first."; return; }
    const [a, b] = sr; const n = b - a + 1; const prev = HX.buf; structUndo(prev.slice(), new Set(HX.edits));
    const nb = new Uint8Array(prev.length - n); nb.set(prev.subarray(0, a), 0); nb.set(prev.subarray(b + 1), a);
    HX.buf = nb; const ne = new Set(); HX.edits.forEach((o) => { if (o < a) ne.add(o); else if (o > b) ne.add(o - n); }); HX.edits = ne;
    HX.sel = null; HX.cursor = Math.min(a, nb.length - 1); computeMeta(HX); if (V) V.relayout();
    const r = document.getElementById("hx-struct"); if (r) r.textContent = "Deleted " + n + " byte(s) at " + hex8(a) + ". Size now " + human(HX.buf.length) + "."; refresh();
  };
  function crc16arc(d, a, b) { let c = 0; for (let i = a; i < b; i++) { c ^= d[i]; for (let k = 0; k < 8; k++) c = (c & 1) ? (c >>> 1) ^ 0xA001 : c >>> 1; } return c & 0xFFFF; }
  function crc16ccitt(d, a, b) { let c = 0xFFFF; for (let i = a; i < b; i++) { c ^= d[i] << 8; for (let k = 0; k < 8; k++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF; } return c & 0xFFFF; }
  // CRC-32 with a reflected polynomial, init/xorout 0xFFFFFFFF (covers CRC-32C poly 0x82F63B78 and custom polys).
  function crcReflected(d, a, b, poly) { let c = 0xFFFFFFFF; for (let i = a; i < b; i++) { c ^= d[i]; for (let k = 0; k < 8; k++) c = (c & 1) ? ((c >>> 1) ^ poly) >>> 0 : c >>> 1; } return (c ^ 0xFFFFFFFF) >>> 0; }
  function checksum64(d, a, b) { let s = 0n; for (let i = a; i + 7 < b; i += 8) { let w = 0n; for (let k = 7; k >= 0; k--) w = (w << 8n) | BigInt(d[i + k]); s = (s + w) & 0xFFFFFFFFFFFFFFFFn; } return s.toString(16).toUpperCase().padStart(16, "0"); }
  // Compact MD5 (crypto.subtle has no MD5). Returns lowercase hex.
  function md5hex(bytes) {
    function rl(x, c) { return (x << c) | (x >>> (32 - c)); }
    function ad() { let s = 0; for (let i = 0; i < arguments.length; i++) s = (s + arguments[i]) | 0; return s | 0; }
    const s = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
    const K = []; for (let i = 0; i < 64; i++) K[i] = (Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296)) | 0;
    const ml = bytes.length; const withOne = ml + 1; let padLen = withOne; while (padLen % 64 !== 56) padLen++;
    const msg = new Uint8Array(padLen + 8); msg.set(bytes); msg[ml] = 0x80;
    const bits = ml * 8; const dv = new DataView(msg.buffer); dv.setUint32(padLen, bits >>> 0, true); dv.setUint32(padLen + 4, Math.floor(bits / 4294967296) >>> 0, true);
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    for (let off = 0; off < msg.length; off += 64) {
      const M = []; for (let i = 0; i < 16; i++) M[i] = dv.getUint32(off + i * 4, true);
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) { let F, g; if (i < 16) { F = (B & C) | (~B & D); g = i; } else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; } else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; } else { F = C ^ (B | ~D); g = (7 * i) % 16; } F = ad(F, A, K[i], M[g]); A = D; D = C; C = B; B = ad(B, rl(F, s[i])); }
      a0 = ad(a0, A); b0 = ad(b0, B); c0 = ad(c0, C); d0 = ad(d0, D);
    }
    const toh = (n) => { let h = ""; for (let i = 0; i < 4; i++) h += ((n >>> (i * 8)) & 0xFF).toString(16).padStart(2, "0"); return h; };
    return toh(a0) + toh(b0) + toh(c0) + toh(d0);
  }
  BP._cksums = null;
  BP.hxChecksums = async function () {
    if (!HX) return; const out = document.getElementById("hx-cksum"); if (!out) return;
    const scope = (document.getElementById("hx-ck-scope") || {}).value || "all"; const sr = selRange();
    let a = 0, b = HX.buf.length; if (scope === "sel") { if (!sr) { out.textContent = "Select bytes first, or set scope to Whole file."; return; } a = sr[0]; b = sr[1] + 1; }
    const d = HX.buf; out.textContent = "Computing…";
    let sum8 = 0, sum16 = 0, sum32 = 0; for (let i = a; i < b; i++) sum8 = (sum8 + d[i]) & 0xFF; for (let i = a; i + 1 < b; i += 2) sum16 = (sum16 + (d[i] | (d[i + 1] << 8))) & 0xFFFF; for (let i = a; i + 3 < b; i += 4) sum32 = (sum32 + ((d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0)) >>> 0;
    const crc = (typeof crc32 === "function") ? crc32(d, a, b) : null;
    const H2 = (v, n) => v.toString(16).toUpperCase().padStart(n, "0");
    const map = {
      "Checksum-8": H2(sum8, 2), "Checksum-16": H2(sum16, 4), "Checksum-32": H2(sum32, 8), "Checksum-64": checksum64(d, a, b),
      "CRC-16/ARC": H2(crc16arc(d, a, b), 4), "CRC-16/CCITT-FALSE": H2(crc16ccitt(d, a, b), 4),
      "CRC-32": crc == null ? "—" : H2(crc >>> 0, 8), "CRC-32C": H2(crcReflected(d, a, b, 0x82F63B78), 8),
      "MD5": md5hex(d.subarray(a, b))
    };
    // Optional custom CRC-32 from a user polynomial (reflected hex, e.g. EDB88320).
    const polyRaw = ((document.getElementById("hx-ck-poly") || {}).value || "").trim().replace(/^0x/i, "");
    if (/^[0-9a-fA-F]{1,8}$/.test(polyRaw)) map["Custom CRC-32 (poly " + polyRaw.toUpperCase() + ")"] = H2(crcReflected(d, a, b, (parseInt(polyRaw, 16) >>> 0)), 8);
    try { const buf = d.subarray(a, b); for (const [alg, name] of [["SHA-1", "SHA-1"], ["SHA-256", "SHA-256"], ["SHA-384", "SHA-384"], ["SHA-512", "SHA-512"]]) { const h = await crypto.subtle.digest(alg, buf); map[name] = [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join(""); } } catch (e) { map["SHA"] = "(needs a secure context)"; }
    BP._cksums = map;
    const scopeLbl = scope === "sel" ? "selection " + hex8(a) + "–" + hex8(b - 1) + " (" + human(b - a) + ")" : "whole file (" + human(b - a) + ")";
    out.textContent = scopeLbl + "\n" + Object.entries(map).map(([k, v]) => k.padEnd(20) + " " + v).join("\n");
    BP.hxCompareCk();
  };
  BP.hxCompareCk = function () {
    const res = document.getElementById("hx-ck-cmp-res"); const inp = document.getElementById("hx-ck-cmp"); if (!res || !inp) return;
    const want = (inp.value || "").trim().toLowerCase().replace(/^0x/, "").replace(/\s+/g, ""); if (!want) { res.textContent = ""; return; }
    if (!BP._cksums) { res.textContent = "Compute first."; return; }
    const hit = Object.entries(BP._cksums).find(([k, v]) => String(v).toLowerCase() === want);
    res.innerHTML = hit ? BP.badge("PASS", "MATCH") + " " + BP.esc(hit[0]) : BP.badge("FAIL", "no match") + " not equal to any computed value above";
  };
  // ---------- stage 3 editing: undo/redo, replace, selection, bookmarks ----------
  BP.hxUndo = () => { if (!HX) return; if (applyUndo(HX.undo, HX.redo)) { HX.nibble = 0; if (V) scrollCursorIntoView(V.host); refresh(); } };
  BP.hxRedo = () => { if (!HX) return; if (applyUndo(HX.redo, HX.undo)) { HX.nibble = 0; if (V) scrollCursorIntoView(V.host); refresh(); } };
  BP.hxMark = () => { if (HX) toggleMark(HX.cursor); };
  BP.hxMarkJump = (o) => { if (!HX) return; HX.cursor = o | 0; HX.nibble = 0; centreOn(o | 0); if (V) V.host.focus(); };
  BP.hxSelAll = () => { if (!HX) return; HX.sel = { a: 0, b: HX.buf.length - 1 }; refresh(); };
  BP.hxCopySel = async () => {
    const info = document.getElementById("hx-selinfo"); const sr = selRange(); if (!sr) { if (info) info.textContent = "Select bytes first (shift-click or shift-arrows)."; return; }
    const [a, b] = sr; const hexs = [...HX.buf.subarray(a, b + 1)].map(hex2).join(" ");
    try { await navigator.clipboard.writeText(hexs); if (info) info.textContent = "Copied " + (b - a + 1) + " byte(s) as hex."; }
    catch (e) { if (info) { info.textContent = "Selection (" + (b - a + 1) + " bytes): " + hexs.slice(0, 300) + (hexs.length > 300 ? " …" : ""); } }
  };
  BP.hxFill = () => {
    const info = document.getElementById("hx-selinfo"); const sr = selRange(); if (!sr) { if (info) info.textContent = "Select bytes first."; return; }
    const el = document.getElementById("hx-fill"); const v = (el.value || "").trim(); if (!/^[0-9a-fA-F]{1,2}$/.test(v)) { flash("hx-fill"); return; }
    const by = parseInt(v, 16), [a, b] = sr; const batch = []; for (let o = a; o <= b; o++) if (HX.buf[o] !== by) { batch.push({ o, prev: HX.buf[o] }); HX.buf[o] = by; HX.edits.add(o); }
    recBatch(batch); if (info) info.textContent = "Filled " + (b - a + 1) + " byte(s) with " + hex2(by) + "."; refresh();
  };
  // Fill the current selection with one byte (used by the right-click menu). Undoable; confirms big ranges.
  BP.hxFillByte = function (by) {
    if (!HX) return; const sr = selRange(); const info = document.getElementById("hx-selinfo");
    if (!sr) { if (info) info.textContent = "Select bytes first (drag, or shift-click)."; return; }
    const [a, b] = sr; const n = b - a + 1;
    if (n > 0x10000 && !confirm("Fill " + n.toLocaleString() + " bytes (0x" + hex8(a) + "–0x" + hex8(b) + ") with " + hex2(by) + "?\nThis can be undone with Ctrl+Z, and Save writes a new file.")) return;
    const batch = []; for (let o = a; o <= b; o++) if (HX.buf[o] !== by) { batch.push({ o, prev: HX.buf[o] }); HX.buf[o] = by; HX.edits.add(o); }
    recBatch(batch); if (info) info.textContent = "Filled " + n.toLocaleString() + " byte(s) with " + hex2(by) + " — Ctrl+Z to undo, Save to write."; refresh();
  };
  // Paste the clipboard over the bytes at the cursor. Accepts hex (24 53 56 / 245356) or, if that fails, raw text.
  BP.hxPasteOver = async function () {
    if (!HX) return; const info = document.getElementById("hx-selinfo"); let txt = "";
    try { txt = await navigator.clipboard.readText(); } catch (e) { if (info) info.textContent = "Clipboard read was blocked by the browser — use Replace… instead."; return; }
    if (!txt) { if (info) info.textContent = "Clipboard is empty."; return; }
    let bytes = null; const h = txt.replace(/0x/gi, "").replace(/[\s,]+/g, "");
    if (/^[0-9a-fA-F]+$/.test(h) && h.length % 2 === 0 && h.length >= 2) { bytes = new Uint8Array(h.length / 2); for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(h.substr(i * 2, 2), 16); }
    else { bytes = new Uint8Array(txt.length); for (let i = 0; i < txt.length; i++) bytes[i] = txt.charCodeAt(i) & 0xFF; }
    const at = HX.cursor; const end = Math.min(HX.buf.length, at + bytes.length);
    if (end - at > 0x10000 && !confirm("Overwrite " + (end - at).toLocaleString() + " bytes from 0x" + hex8(at) + "?")) return;
    const batch = []; for (let i = 0; at + i < end; i++) { const o = at + i; if (HX.buf[o] !== bytes[i]) { batch.push({ o, prev: HX.buf[o] }); HX.buf[o] = bytes[i]; HX.edits.add(o); } }
    recBatch(batch); HX.sel = { a: at, b: end - 1 }; if (info) info.textContent = "Pasted " + (end - at) + " byte(s) over 0x" + hex8(at) + " — Ctrl+Z to undo."; refresh();
  };
  // Checksum of the current selection (opens the Checksums panel in Selection scope and computes).
  BP.hxCksumSel = function () { const sc = document.getElementById("hx-ck-scope"); const p = document.getElementById("hx-panel-cksum"); if (p && p.hidden) BP.hxTogglePanel("cksum"); if (sc) sc.value = "sel"; BP.hxChecksums(); };
  // ---------- right-click context menu on a selection ----------
  BP.hxCtxClose = function () { const m = document.getElementById("hx-ctx"); if (m) m.remove(); };
  BP.hxCtxMenu = function (x, y) {
    BP.hxCtxClose(); if (!HX) return; const sr = selRange(); const has = !!sr; const a = has ? sr[0] : HX.cursor, b = has ? sr[1] : HX.cursor;
    const items = [
      [Lo("Fill with FF", "ملء بـ FF"), "BP.hxFillByte(0xFF)", has],
      [Lo("Fill with 00", "ملء بـ 00"), "BP.hxFillByte(0x00)", has],
      [Lo("Fill with byte / pattern…", "ملء ببايت/نمط…"), "BP.hxDlg('fill')", has],
      ["sep"],
      [Lo("Copy as hex", "نسخ هكس"), "BP.hxCopySel()", has],
      [Lo("Copy as text", "نسخ كنص"), "BP.hxCopyText()", has],
      [Lo("Paste (overwrite)", "لصق (استبدال)"), "BP.hxPasteOver()", true],
      ["sep"],
      [Lo("Insert bytes…", "إدراج بايتات…"), "BP.hxDlg('insert')", true],
      [Lo("Delete selection (changes size)", "حذف التحديد (يغيّر الحجم)"), "BP.hxDelete()", has],
      ["sep"],
      [Lo("Export selection to a file…", "تصدير التحديد كملف…"), "BP.hxSaveSelection()", has],
      [Lo("Checksum of selection", "مجموع التحديد"), "BP.hxCksumSel()", has],
      ["sep"],
      [Lo("Go to start (0x" + hex8(a) + ")", "إلى البداية (0x" + hex8(a) + ")"), "BP.hxGotoVal(" + a + ")", true],
      [Lo("Go to end (0x" + hex8(b) + ")", "إلى النهاية (0x" + hex8(b) + ")"), "BP.hxGotoVal(" + b + ")", true]
    ];
    const m = document.createElement("div"); m.id = "hx-ctx";
    m.style.cssText = "position:fixed;z-index:9999;min-width:210px;background:var(--card,#141821);border:1px solid var(--line,#2a3240);border-radius:8px;box-shadow:0 8px 28px rgba(0,0,0,.5);padding:4px;font-size:13px";
    m.innerHTML = items.map((it) => it[0] === "sep" ? "<div style='height:1px;background:var(--line,#2a3240);margin:4px 2px'></div>" :
      "<button " + (it[2] ? "" : "disabled ") + "style='display:block;width:100%;text-align:" + (document.body.classList.contains("lang-ar") ? "right" : "left") + ";padding:6px 10px;background:none;border:0;color:" + (it[2] ? "var(--text,#e6e8eb)" : "var(--dim,#7a8290)") + ";cursor:" + (it[2] ? "pointer" : "default") + ";border-radius:5px' " +
        (it[2] ? "onmouseover=\"this.style.background='var(--accent-weak,rgba(90,160,255,.15))'\" onmouseout=\"this.style.background='none'\" onclick=\"BP.hxCtxClose();" + it[1] + "\"" : "") + ">" + it[0] + "</button>").join("");
    document.body.appendChild(m);
    const r = m.getBoundingClientRect(); const vw = innerWidth, vh = innerHeight;
    m.style.left = Math.min(x, vw - r.width - 6) + "px"; m.style.top = Math.min(y, vh - r.height - 6) + "px";
    setTimeout(() => { const close = (ev) => { if (!ev.target.closest("#hx-ctx")) { BP.hxCtxClose(); document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); } }; const esc = (ev) => { if (ev.key === "Escape") { BP.hxCtxClose(); document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); } }; document.addEventListener("mousedown", close); document.addEventListener("keydown", esc); }, 0);
  };
  BP.hxReplace = function (all) {
    if (!HX) return; const res = document.getElementById("hx-repres"); const mode = document.getElementById("hx-find-mode").value;
    const parse = (raw) => { if (mode === "hex") { const h = raw.replace(/\s+/g, ""); if (!/^[0-9a-fA-F]*$/.test(h) || h.length % 2) return null; const a = new Uint8Array(h.length / 2); for (let i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; } const a = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) a[i] = raw.charCodeAt(i) & 0xFF; return a; };
    const pat = parse(document.getElementById("hx-find").value || ""); const rep = parse(document.getElementById("hx-rep").value || "");
    if (!pat || !pat.length || !rep) { if (res) res.textContent = "Enter a valid search (box above) and replacement."; return; }
    if (rep.length !== pat.length) { if (res) res.textContent = "Overwrite mode: the replacement must be the same length as the search (" + pat.length + " byte(s))."; return; }
    const d = HX.buf; const match = (i) => { for (let j = 0; j < pat.length; j++) if (d[i + j] !== pat[j]) return false; return true; };
    const batch = []; let count = 0; const doRep = (i) => { for (let j = 0; j < rep.length; j++) if (d[i + j] !== rep[j]) { batch.push({ o: i + j, prev: d[i + j] }); d[i + j] = rep[j]; HX.edits.add(i + j); } count++; };
    if (all) { for (let i = 0; i <= d.length - pat.length; i++) if (match(i)) { doRep(i); i += pat.length - 1; } }
    else { let done = false; for (let i = HX.cursor; i <= d.length - pat.length; i++) if (match(i)) { doRep(i); HX.cursor = i; done = true; break; } if (!done) for (let i = 0; i <= d.length - pat.length; i++) if (match(i)) { doRep(i); HX.cursor = i; break; } }
    recBatch(batch); if (res) res.textContent = count ? ("Replaced " + count + " occurrence" + (count > 1 ? "s" : "") + ".") : "No match found.";
    if (count) centreOn(HX.cursor); refresh();
  };
  function updatePanels() {
    const mk = document.getElementById("hx-marks"); if (mk && HX) mk.innerHTML = HX.marks.size ? [...HX.marks].sort((a, b) => a - b).map((o) => "<button onclick='BP.hxMarkJump(" + o + ")'>" + hex8(o) + "</button>").join(" ") : "<span class=sub>none — put the cursor on a byte and press Bookmark (or Ctrl+B)</span>";
    const ur = document.getElementById("hx-undoinfo"); if (ur && HX) ur.textContent = HX.undo.length + " undo / " + HX.redo.length + " redo";
    syncViewChecks();
  }
  BP.hxGoto = function () {
    if (!HX || !V) return; const v = (document.getElementById("hx-goto").value || "").trim(); if (!v) return;
    let o = /^0x/i.test(v) ? parseInt(v, 16) : (/^[0-9]+$/.test(v) ? parseInt(v, 10) : parseInt(v, 16));
    if (isNaN(o) || o < 0 || o >= HX.buf.length) { flash("hx-goto"); return; }
    HX.cursor = o; HX.nibble = 0; centreOn(o); V.host.focus();
  };
  const foldByte = (x) => (x >= 65 && x <= 90) ? x + 32 : x; // ASCII upper→lower for case-insensitive text search
  BP.hxSearch = function (dir) {
    if (!HX) return; const raw = (document.getElementById("hx-find").value || "");
    const modeEl = document.getElementById("hx-find-mode"); const mode = modeEl ? modeEl.value : "text";
    const ciEl = document.getElementById("hx-find-ci"); const ci = mode === "text" && (!ciEl || ciEl.checked);
    const r = document.getElementById("hx-sres"); const r2 = document.getElementById("hx-selinfo");
    const say = (t) => { if (r) r.textContent = t; if (r2) r2.textContent = t; };
    if (!raw) { say("Type something to search for."); return; }
    let pat;
    if (mode === "hex") {
      const h = raw.replace(/\s+/g, "");
      if (!/^[0-9a-fA-F]+$/.test(h) || h.length < 2 || h.length % 2) { flash("hx-find"); say("“" + raw + "” isn’t valid hex (use byte pairs like 24 53 56). Switch the dropdown to Text to search for letters."); return; }
      pat = new Uint8Array(h.length / 2); for (let i = 0; i < pat.length; i++) pat[i] = parseInt(h.substr(i * 2, 2), 16);
    } else { pat = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) pat[i] = raw.charCodeAt(i) & 0xFF; }
    if (!pat.length) return; const d = HX.buf; const P = ci ? Array.from(pat, foldByte) : pat;
    const match = (i) => { for (let j = 0; j < P.length; j++) { const x = ci ? foldByte(d[i + j]) : d[i + j]; if (x !== P[j]) return false; } return true; };
    const last = d.length - pat.length; const from = HX.cursor + (dir < 0 ? -1 : 1);
    let found = -1;
    if (dir < 0) { for (let i = Math.min(from, last); i >= 0; i--) if (match(i)) { found = i; break; } if (found < 0) for (let i = last; i >= 0; i--) if (match(i)) { found = i; break; } }
    else { for (let i = Math.max(0, from); i <= last; i++) if (match(i)) { found = i; break; } if (found < 0) for (let i = 0; i <= last; i++) if (match(i)) { found = i; break; } }
    if (found < 0) { flash("hx-find"); say("Not found: “" + raw + "”" + (mode === "text" && ci ? " (case-insensitive)" : "") + "."); return; }
    let total = 0, idxOfFound = 0; for (let i = 0; i <= last; i++) if (match(i)) { total++; if (i === found) idxOfFound = total; }
    HX.sel = { a: found, b: found + pat.length - 1 }; HX.cursor = found; HX.nibble = 0;
    say("Found at 0x" + hex8(found) + " (" + idxOfFound + " of " + total + ")"); centreOn(found);
  };
  BP.hxSave = async function () {
    if (!HX) return; const base = HX.name.replace(/\.[^.]+$/, ""); const msg = await BP.save(HX.buf, base + ".edited.bin");
    const s = document.getElementById("hx-savemsg"); if (s) s.textContent = msg + " — " + HX.edits.size + " byte(s) changed.";
  };
  BP.hxOpen = async function () { const f = await BP.pick(false); if (!f.length) return; adopt(new Uint8Array(f[0].buf), f[0].name); BP.renderAll(); };
  BP.hxRevert = function () { if (HX) { HX.edits.clear(); } const A = (typeof CUR !== "undefined") ? CUR : null; if (A && A.data) adopt(A.data, A.name, A.data); BP.renderAll(); };
  function flash(id) { const e = document.getElementById(id); if (e) { e.classList.add("flash"); setTimeout(() => e.classList.remove("flash"), 500); } }

  // ---------- tab ----------
  const L = (en, ar) => "<span lang=en>" + en + "</span><span lang=ar>" + ar + "</span>";
  // For places that can't hold <span> (e.g. <option>): pick the current language once.
  // Keyed off the shared body.lang-ar class so it works on both the BIOS-ME and ECU pages.
  const Lo = (en, ar) => (document.body && document.body.classList.contains("lang-ar")) ? ar : en;
  // one dropdown item: label (may hold L()/spans), onclick, optional shortcut, optional check id/attrs, optional disabled
  function mi(label, run, kbd, extra) { return "<button" + (extra || "") + (run ? " onclick=\"" + run + "\"" : "") + ">" + label + (kbd ? "<span class=kbd>" + kbd + "</span>" : "") + "</button>"; }
  function menu(title, items) { return "<div class=hx-menu><button class=hx-mbtn onclick='BP.hxMenu(this)'>" + title + "</button><div class=hx-dd>" + items + "</div></div>"; }
  function hexTab(A) {
    const H = ensure(A);
    const dis = H ? "" : " aria-disabled=true";
    // ---- menu bar ----
    const fileMenu = menu(L("File", "ملف"),
      mi(L("Open a .bin…", "فتح ملف…"), "BP.hxOpen()") +
      (A ? mi(L("Edit the loaded dump", "تحرير النسخة المحمّلة"), "BP.hxRevert()") : "") +
      "<div class=sep></div>" +
      mi(L("Save edited .bin", "حفظ الملف"), "BP.hxSave()", "Ctrl+S", dis) +
      mi(L("Save selection as…", "حفظ التحديد كملف…"), "BP.hxSaveSelection()", "", dis));
    const editMenu = menu(L("Edit", "تحرير"),
      mi(L("Undo", "تراجع"), "BP.hxUndo()", "Ctrl+Z", dis) + mi(L("Redo", "إعادة"), "BP.hxRedo()", "Ctrl+Y", dis) +
      "<div class=sep></div>" +
      mi(L("Select all", "تحديد الكل"), "BP.hxSelAll()", "Ctrl+A", dis) + mi(L("Select block…", "تحديد كتلة…"), "BP.hxDlg('block')", "", dis) +
      "<div class=sep></div>" +
      mi(L("Copy as hex", "نسخ هكس"), "BP.hxCopySel()", "Ctrl+C", dis) + mi(L("Copy as text", "نسخ كنص"), "BP.hxCopyText()", "", dis) +
      mi(L("Copy as C array", "نسخ كمصفوفة C"), "BP.hxCopyAs('c')", "", dis) + mi(L("Copy as Base64", "نسخ Base64"), "BP.hxCopyAs('base64')", "", dis) + mi(L("Copy offset", "نسخ العنوان"), "BP.hxCopyAs('offset')", "", dis) +
      "<div class=sep></div>" +
      mi(L("Fill selection…", "ملء التحديد…"), "BP.hxDlg('fill')", "", dis) + mi(L("Insert bytes…", "إدراج بايتات…"), "BP.hxDlg('insert')", "", dis) + mi(L("Delete selection", "حذف التحديد"), "BP.hxDelete()", "", dis) +
      "<div class=sep></div>" +
      mi(L("Bookmark cursor", "إشارة مرجعية"), "BP.hxMark()", "Ctrl+B", dis));
    const searchMenu = menu(L("Search", "بحث"),
      mi(L("Find next", "التالي"), "BP.hxSearch(1)", "F3", dis) + mi(L("Find previous", "السابق"), "BP.hxSearch(-1)", "Shift+F3", dis) +
      mi(L("Replace…", "استبدال…"), "BP.hxDlg('replace')", "Ctrl+H", dis) +
      "<div class=sep></div>" +
      mi(L("Go to offset…", "اذهب إلى عنوان…"), "BP.hxDlg('goto')", "Ctrl+G", dis));
    const chk = (id) => " class=chk id='" + id + "'";
    const chkd = (attr, val) => " class=chk data-" + attr + "='" + val + "'";
    const viewMenu = menu(L("View", "عرض"),
      mi(L("Data inspector", "مُفسّر البيانات"), "BP.hxTogglePanel('insp')", "", chk("vck-insp")) +
      mi(L("Checksums", "المجاميع"), "BP.hxTogglePanel('cksum')", "", chk("vck-cksum")) +
      "<div class=sep></div><div class=grp>" + L("Bytes per row", "بايت/صف") + "</div>" +
      mi("8", "BP.hxSetRow(8)", "", chkd("vrow", 8)) + mi("16", "BP.hxSetRow(16)", "", chkd("vrow", 16)) + mi("32", "BP.hxSetRow(32)", "", chkd("vrow", 32)) +
      "<div class=grp>" + L("Offset base", "أساس العنوان") + "</div>" +
      mi(L("Hexadecimal", "ست عشري"), "BP.hxSetBase(16)", "", chkd("vbase", 16)) + mi(L("Decimal", "عشري"), "BP.hxSetBase(10)", "", chkd("vbase", 10)) + mi(L("Octal", "ثماني"), "BP.hxSetBase(8)", "", chkd("vbase", 8)) +
      "<div class=grp>" + L("Text encoding", "ترميز النص") + "</div>" +
      mi("ASCII", "BP.hxSetEnc('ascii')", "", chkd("venc", "ascii")) + mi("Latin-1", "BP.hxSetEnc('latin1')", "", chkd("venc", "latin1")) + mi("CP437 (DOS)", "BP.hxSetEnc('cp437')", "", chkd("venc", "cp437")) + mi("UTF-8", "BP.hxSetEnc('utf8')", "", chkd("venc", "utf8")) +
      "<div class=grp>" + L("Byte grouping", "تجميع البايت") + "</div>" +
      mi(L("Off", "إيقاف"), "BP.hxSetGroup(0)", "", chkd("vgrp", 0)) + mi("1", "BP.hxSetGroup(1)", "", chkd("vgrp", 1)) + mi("2", "BP.hxSetGroup(2)", "", chkd("vgrp", 2)) + mi("4", "BP.hxSetGroup(4)", "", chkd("vgrp", 4)) + mi("8", "BP.hxSetGroup(8)", "", chkd("vgrp", 8)) +
      "<div class=sep></div>" +
      mi(L("Dim 00 / FF bytes", "تعتيم 00 / FF"), "BP.hxToggle00()", "", chk("vck-00")));
    const toolsMenu = menu(L("Tools", "أدوات"),
      mi(L("Compute checksums", "حساب المجاميع"), "BP.hxTogglePanel('cksum');BP.hxChecksums()", "", dis) +
      "<div class=sep></div>" +
      mi(L("Split file…", "تقسيم الملف…"), "BP.hxDlg('split')", "", dis) +
      mi(BP.hxJoinLabel ? BP.hxJoinLabel() : L("Join two reads (Two chips)", "دمج قراءتين (شريحتان)"), BP.hxJoinRun || "BP.gotoTab('Two chips')"));
    let h = "<div class=hx-menubar>" + fileMenu + editMenu + searchMenu + viewMenu + toolsMenu + "</div>";
    // ---- slim toolbar: most-used actions ----
    h += "<div class=hx-toolbar>" +
      "<button onclick='BP.hxOpen()'>" + L("Open", "فتح") + "</button>" +
      (H ? "<button onclick='BP.hxSave()'>" + L("Save", "حفظ") + "</button><button onclick='BP.hxUndo()' title='Ctrl+Z'>↶</button><button onclick='BP.hxRedo()' title='Ctrl+Y'>↷</button>" : "") +
      "<span class=tsep></span>" +
      "<select id='hx-find-mode'><option value=text selected>" + Lo("Text", "نص") + "</option><option value=hex>" + Lo("Hex", "هكس") + "</option></select>" +
      "<label class=sub title='" + Lo("Case-insensitive (text)", "غير حساس لحالة الأحرف") + "' style='display:inline-flex;align-items:center;gap:3px'><input type=checkbox id='hx-find-ci' checked>Aa</label>" +
      "<input class=inp id='hx-find' placeholder='" + Lo("search text, or hex bytes 24 53 56", "ابحث عن نص أو بايتات هكس") + "' size=24 onkeydown=\"if(event.key==='Enter')BP.hxSearch(event.shiftKey?-1:1)\">" +
      "<button onclick='BP.hxSearch(1)' title='F3'>" + L("Find", "بحث") + " ▸</button><button onclick='BP.hxSearch(-1)' title='Shift+F3'>◂</button>" +
      "<span class=sub id='hx-sres' style='max-width:none;white-space:nowrap'></span>" +
      "<span class=tsep></span>" +
      "<button onclick=\"BP.hxDlg('goto')\" title='Ctrl+G'>" + L("Go to…", "اذهب…") + "</button>" +
      "</div>";
    if (!H) return h + "<div class='card'><p class=sub>" + L("Open a .bin file, or load a dump on the first tab, to start editing.", "افتح ملف .bin، أو حمّل نسخة في التبويب الأول، لبدء التحرير.") + "</p></div>";
    // ---- body: hex grid (main) + collapsible side panels ----
    let legend = "", jump = "";
    if (H.meta) {
      for (const g of H.meta.regions) { legend += "<span><i style='background:" + (LEGCOLOR[g.cls] || "var(--line)") + "'></i>" + BP.esc(g.name) + "</span>"; jump += "<button onclick='BP.hxRegion(" + g.base + ")'>" + BP.esc(g.name) + "</button>"; }
      if (H.meta.pw.length) { legend += "<span><i style='box-shadow:inset 0 0 0 2px var(--fail)'></i>" + Lo("password / lock store", "مخزن كلمة المرور") + "</span>";
        H.meta.pw.forEach((p, i) => { jump += "<button title='" + BP.esc(p.label || "") + "' onclick='BP.hxRegion(" + p.start + ")'>" + BP.esc(p.label || (Lo("Password store", "مخزن كلمة المرور") + " #" + (i + 1))) + " @" + hex8(p.start) + "</button>"; }); }
    }
    const grid = "<div class=hx-gridcol>" +
      "<div class='card' style='padding:0;border-radius:0 0 10px 10px;border-top:none'><div id='hx-view' class='hx-view'><div id='hx-spacer'></div><div id='hx-rows' class='hx-rows'></div></div></div>" +
      "<div class='card'><div class=flex><span id='hx-status' class=sub></span><span class='right'><span class=sub id='hx-undoinfo'></span> <button onclick='BP.hxSave()'>" + L("Save edited .bin", "حفظ الملف") + "</button></span></div>" +
      "<div class=note id='hx-savemsg'></div><div class=note><span id='hx-msg'></span> <span id='hx-struct'></span> <span id='hx-selinfo'></span></div>" +
      "<div style='margin-top:4px'><span class=sub>" + L("Bookmarks:", "إشارات مرجعية:") + "</span> <span id='hx-marks'></span></div>" +
      "<div class=note>" + L("Click a byte, type two hex digits to overwrite it. Shift-click / shift-arrows select. Your original file is never changed — Save writes a new .bin.", "انقر بايتًا واكتب رقمين ست عشريين للكتابة فوقه. Shift للتحديد. لا يُعدّل ملفك الأصلي أبدًا — الحفظ يكتب ملفًا جديدًا.") + "</div></div>";
    // side panels
    const inspPanel = "<div class='card' id='hx-panel-insp'><h4>" + L("Data inspector", "مُفسّر البيانات") + " <button class=hexjump onclick=\"BP.hxTogglePanel('insp')\">×</button></h4><div id='hx-insp'></div></div>";
    const cksumPanel = "<div class='card' id='hx-panel-cksum'><h4>" + L("Checksums", "المجاميع") + " <button class=hexjump onclick=\"BP.hxTogglePanel('cksum')\">×</button></h4>" +
      "<div class=flex style='gap:6px;align-items:center;flex-wrap:wrap'><select id='hx-ck-scope'><option value=all>" + Lo("Whole file", "كامل الملف") + "</option><option value=sel>" + Lo("Selection", "التحديد") + "</option></select><button onclick='BP.hxChecksums()'>" + L("Compute", "احسب") + "</button></div>" +
      "<pre id='hx-cksum' class=mono style='margin-top:4px;font-size:11px;white-space:pre-wrap'></pre>" +
      "<div class=flex style='gap:6px;align-items:center;flex-wrap:wrap'><input class=inp id='hx-ck-cmp' placeholder='compare with a hash…' size=18 onkeydown=\"if(event.key==='Enter')BP.hxCompareCk()\"><button onclick='BP.hxCompareCk()'>" + L("Check", "تحقق") + "</button><span id='hx-ck-cmp-res'></span></div>" +
      "<div class=flex style='gap:6px;align-items:center;flex-wrap:wrap'><span class=sub>" + L("Custom CRC-32 poly", "متعدد CRC مخصص") + "</span><input class=inp id='hx-ck-poly' placeholder='EDB88320' size=10></div>" +
      "<div class=sub style='font-size:11px'>Checksum-8/16/32/64, CRC-16/ARC + CCITT, CRC-32, CRC-32C, MD5, SHA-1/256/384/512.</div></div>";
    const regPanel = "<div class='card' id='hx-panel-reg'><h4>" + L("Regions", "المناطق") + "</h4>" +
      (legend ? "<div class=hx-legend>" + legend + "</div>" : "<div class=sub>" + (BP.hxNoRegions ? BP.hxNoRegions() : L("No Intel descriptor — open a full BIOS dump for region colours.", "لا يوجد واصف إنتل — افتح نسخة BIOS كاملة لرؤية ألوان المناطق.")) + "</div>") +
      (jump ? "<div class=flex style='margin-top:6px;gap:5px;flex-wrap:wrap'>" + jump + "</div>" : "") + "</div>";
    h += "<div class=hx-body>" + grid + "<aside class=hx-side>" + inspPanel + cksumPanel + regPanel + "</aside></div>";
    h += "<div id='hx-dialog' class='hx-dialog' hidden></div>";
    return h;
  }
  BP.tab("Hex editor", "A hex viewer and editor for any .bin: offsets, hex and ASCII, go to offset, search by hex or text, overwrite bytes, and save a new file. Handles big dumps smoothly; nothing is uploaded.", hexTab, { needsDump: false, after: mount });
})();
