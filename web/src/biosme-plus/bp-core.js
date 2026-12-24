/* BIOS-ME Toolkit add-on core ("bench tools").
 * Loaded after the main <script> in biosme.html. It adds tabs and cards without
 * editing the main code: tabs are appended to TABS/TAB_HELP, render() is wrapped,
 * and every module registers itself with BP.tab(...) or BP.card(...).
 * Uses the main page's helpers (u8/u16/u32, ascii, find, findAll, strPat, hx,
 * human, esc, analyze, saveFile, ifdRegion, select, load, CUR). */
"use strict";
(function () {
  const BP = (window.BP = window.BP || {});
  BP.tabs = [];      // {name, help, render(A, el), needsDump}
  BP.cards = [];     // {order, render(A) -> html}, shown at the top of the first tab
  BP.outputs = [];   // files produced this session {name, sha256, size, time}
  BP.actions = [];   // identity / repair edits made this session, for the job report (old -> new)
  BP.cache = new WeakMap(); // per-analysis cache of module results

  BP.moved = [];     // tabs that now live in the KB's Chips & programmers section {name, url}
  BP.tab = function (name, help, render, opts) {
    if (opts && opts.moved) { BP.moved.push({ name, url: opts.moved }); return; }
    BP.tabs.push(Object.assign({ name, help, render, needsDump: true }, opts || {}));
  };
  BP.movedUrl = (name) => { const m = BP.moved.find((x) => x.name === name); return m ? m.url : ""; };
  BP.card = function (order, render) { BP.cards.push({ order, render }); };
  BP.get = function (A, key, fn) { // memoise expensive scans per loaded dump
    if (!A) return null; let m = BP.cache.get(A); if (!m) { m = {}; BP.cache.set(A, m); }
    if (!(key in m)) { try { m[key] = fn(A); } catch (e) { console.error("BP " + key, e); m[key] = null; } }
    return m[key];
  };
  BP.esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  BP.badge = (st, txt) => "<span class='badge " + st + "'>" + BP.esc(txt || st) + "</span>";
  BP.row = (cells) => "<tr>" + cells.map((c) => "<td>" + c + "</td>").join("") + "</tr>";
  BP.table = (head, rows) => "<div style='overflow-x:auto'><table><tr>" + head.map((h) => "<th>" + BP.esc(h) + "</th>").join("") + "</tr>" + rows.join("") + "</table></div>";
  BP.uid = (() => { let n = 0; return (p) => (p || "bp") + "_" + (++n); })();
  // Action row: a button on the left, a risk tag + description on the right. risk is "safe" or "care".
  BP.actRow = (risk, btnHtml, descHtml, tag) => "<div class='act " + (risk === "care" ? "care" : "safe") + "'><div class=act-btn>" + btnHtml + "</div><div class=act-desc><span class=tag>" + BP.esc(tag || (risk === "care" ? "Use with care" : "Safe")) + "</span><br>" + descHtml + "</div></div>";
  BP.actList = (rows) => "<div class=actlist>" + rows.join("") + "</div>";
  BP.riskLegend = () => "<div class=risk-legend><span class='lg safe'><span class=dot></span><b>Green</b> — safe, standard fix</span><span class='lg care'><span class=dot></span><b>Amber</b> — changes how the board behaves, so verify before flashing</span></div>";

  // Pick one or more files; resolves to [{name, buf}]
  BP.pick = function (multiple, accept) {
    return new Promise((res) => {
      const inp = document.createElement("input"); inp.type = "file"; if (multiple) inp.multiple = true; if (accept) inp.accept = accept;
      inp.onchange = async () => { const out = []; for (const f of inp.files) out.push({ name: f.name, buf: await f.arrayBuffer() }); res(out); };
      inp.click();
    });
  };
  // Save a new file through the page's own saver and remember it for the job report
  BP.save = async function (bytes, name) {
    let sha = ""; try { sha = await sha256hex(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); } catch (e) { }
    BP.outputs.push({ name, sha256: sha, size: bytes.length, time: new Date() });
    return saveFile(bytes, name);
  };
  // Load a byte array as the current dump (used by join / build)
  BP.loadBytes = function (bytes, name) { return load(new File([bytes], name)); };
  BP.base = (A) => A.name.replace(/\.[^.]+$/, "");

  // Strings: printable ASCII runs (len >= min) inside [s,e)
  BP.strings = function (d, s, e, min, cap) {
    const out = []; min = min || 6; cap = cap || 200000; e = Math.min(e, d.length);
    let st = -1;
    for (let i = s; i < e; i++) {
      const c = d[i];
      if (c >= 0x20 && c < 0x7F) { if (st < 0) st = i; }
      else { if (st >= 0 && i - st >= min) { out.push({ off: st, text: ascii(d, st, Math.min(i - st, 200)) }); if (out.length >= cap) return out; } st = -1; }
    }
    return out;
  };
  // UTF-16LE strings
  BP.wstrings = function (d, s, e, min, cap) {
    const out = []; min = min || 6; cap = cap || 50000; e = Math.min(e, d.length) - 1;
    for (let i = s; i < e; i++) {
      if (d[i] >= 0x20 && d[i] < 0x7F && d[i + 1] === 0) {
        let j = i; let t = "";
        while (j < e && d[j] >= 0x20 && d[j] < 0x7F && d[j + 1] === 0 && t.length < 200) { t += String.fromCharCode(d[j]); j += 2; }
        if (t.length >= min) { out.push({ off: i, text: t }); if (out.length >= cap) return out; }
        i = j;
      }
    }
    return out;
  };
  BP.region = (A, name) => (A && A.ifd && A.ifd.valid ? ifdRegion(A.ifd, name) : null);
  // Range of the BIOS code: BIOS region, or the whole file when there is no descriptor
  BP.biosRange = function (A) { const r = BP.region(A, "BIOS"); return r ? [r.base, r.end] : [0, A.size]; };

  // ---------- wiring into the main page ----------
  let started = false;
  function init() {
    if (started) return; started = true;
    if (typeof TABS === "undefined" || typeof buildTabs !== "function") { console.warn("BIOS-ME add-ons: main page not found"); return; }
    // Append tabs and views without rebuilding the existing ones (other add-ons fill their views once at start-up)
    const tabsEl = document.getElementById("tabs"), viewsEl = document.getElementById("views");
    for (const t of BP.tabs) {
      const i = document.querySelectorAll("#tabs .tab").length; t.index = i;
      TABS[i] = t.name; TAB_HELP[i] = t.help;
      const el = document.createElement("div"); el.className = "tab"; el.textContent = t.name; el.onclick = () => select(i); tabsEl.appendChild(el);
      const vw = document.createElement("div"); vw.className = "view"; vw.id = "view" + i; viewsEl.appendChild(vw);
    }
    // Moved tabs: one link in the tab bar (class "tablink", not "tab", so tab numbering is unchanged)
    if (BP.moved.length) {
      const a = document.createElement("a"); a.className = "tablink"; a.href = (BP.moved.find((m) => m.name === "BIOS chip list") || BP.moved[0]).url; a.target = "_blank"; a.rel = "noopener";
      a.textContent = "BIOS chip list & programmer ↗"; a.title = "Moved to Chips & programmers on shubietah.com: " + BP.moved.map((m) => m.name).join(", ");
      a.style.cssText = "padding:9px 14px;color:var(--accent);text-decoration:none;border:1px solid transparent;border-bottom:none;white-space:nowrap";
      tabsEl.appendChild(a);
    }
    try { layoutGroups(); } catch (e) { console.error("BP layoutGroups", e); }
    const origRender = window.render;
    window.render = function () {
      origRender.apply(this, arguments);
      try { renderAll(); } catch (e) { console.error("BIOS-ME add-ons", e); }
    };
    renderAll();
  }

  // ---------- grouped, colour-coded sidebar ----------
  // The main page and add-ons build flat .tab elements (one per view) in #tabs. We keep those
  // exact elements (so each view's content and the add-on wiring are untouched) but reorganise
  // them into colour-coded category groups inside a left sidebar, and make tab selection work by
  // a stable data-idx instead of DOM order, so grouping can reorder them freely.
  // 1.6.6: the Platform group is gone. Its items moved to where they belong, and several tabs now appear
  // only when they apply to the loaded file (see BP.tabWhen below): Mac Fsys and AMD PSP sit under Analyze,
  // EC firmware too, the Hex editor is its own group, and CPU microcode joined Help.
  BP.GROUPS = [
    { key: "analyze", label: "Analyze", names: ["Analyze & Test", "Regions & ME", "Regions & PSP", "Identity", "Mac Fsys", "AMD PSP", "EC firmware", "برنامج EC", "Compare", "Donor check"] },
    { key: "repair", label: "Repair", names: ["Repair / Unlock", "ME Rebuild / Download", "Firmware library", "Components & Edit", "NVRAM", "Secure Boot"] },
    { key: "build", label: "Build", names: ["Build BIOS bin from BIOS update", "Rebuild BIOS for a dead board (no dump)", "Two chips", "ME update path"] },
    { key: "hex", label: "Hex editor", names: ["Hex editor"] },
    { key: "help", label: "Help", names: ["Help", "Guided repair", "CPU microcode", "Chip & Programmer", "BIOS chip list", "Job report"] },
  ];
  function groupKeyFor(name) {
    for (const g of BP.GROUPS) if (g.names.includes(name)) return g.key;
    if (/\bEC\b/i.test(name)) return "analyze";      // EC firmware in either language → Analyze
    return "help";                                   // never drop a tab
  }
  // Stable selection: light the tab and view whose index === i, wherever they sit in the DOM.
  function selById(i) {
    document.querySelectorAll("#tabs .tab").forEach((e) => e.classList.toggle("active", +e.dataset.idx === i));
    document.querySelectorAll(".view").forEach((e) => e.classList.toggle("active", e.id === "view" + i));
    const label = TABS[i]; const cur = document.getElementById("bp-cur");
    if (label != null && cur) cur.textContent = label;
    const sh = document.querySelector(".bp-shell"); if (sh) sh.classList.remove("bp-open");
    // Open the group that holds the selected tab (and remember it), then bring the content to the top.
    try {
      const tabEl = document.querySelector('#tabs .tab[data-idx="' + i + '"]');
      if (tabEl) { const key = groupKeyFor(tabEl.dataset.name || tabEl.textContent); const open = openSet(); open.add(key); try { localStorage.setItem("bp-open-grps", JSON.stringify([...open])); } catch (e) { } applyOpen(); }
    } catch (e) { }
    const views = document.getElementById("views");
    if (views && views.scrollIntoView) views.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function layoutGroups() {
    const tabsEl = document.getElementById("tabs"), viewsEl = document.getElementById("views");
    if (!tabsEl || !viewsEl || tabsEl.dataset.grouped) return;
    // Stamp each tab with its true index (position == view id number at this point) before reordering.
    const tabEls = [...tabsEl.querySelectorAll(".tab")];
    tabEls.forEach((el, i) => { el.dataset.idx = i; if (!el.dataset.name) el.dataset.name = (el.textContent || "").trim(); el.onclick = () => selById(i); });
    window.select = selById;

    // Build the shell: sidebar (#tabs, restyled) on the left, the views on the right.
    const shell = document.createElement("div"); shell.className = "bp-shell";
    tabsEl.parentNode.insertBefore(shell, tabsEl);
    const main = document.createElement("div"); main.className = "bp-main";
    // Mobile menu button that opens/closes the sidebar.
    const menu = document.createElement("button"); menu.className = "bp-menu-btn"; menu.type = "button";
    menu.innerHTML = "<span>☰</span> <span>Section: <span class='bp-cur' id='bp-cur'>" + BP.esc(TABS[0] || "Analyze & Test") + "</span></span><span class='bp-caret'>▾</span>";
    menu.onclick = () => shell.classList.toggle("bp-open");
    shell.appendChild(menu); shell.appendChild(tabsEl); shell.appendChild(main);
    main.appendChild(viewsEl);

    // Distribute tabs (and the moved ↗ link) into collapsible group sections.
    const linkEl = tabsEl.querySelector(".tablink");
    const groups = {};
    for (const g of BP.GROUPS) {
      const sec = document.createElement("div"); sec.className = "bp-grp"; sec.dataset.grp = g.key;
      const hd = document.createElement("div"); hd.className = "bp-grp-h"; hd.setAttribute("role", "button"); hd.tabIndex = 0;
      hd.innerHTML = "<span class='dot'></span><span class='bp-grp-label'>" + BP.esc(g.label) + "</span><span class='bp-chev'>▸</span>";
      hd.onclick = () => toggleGroup(g.key);
      hd.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleGroup(g.key); } };
      const items = document.createElement("div"); items.className = "bp-grp-items";
      sec.appendChild(hd); sec.appendChild(items); groups[g.key] = items; tabsEl.appendChild(sec);
    }
    // Within each group, keep the suggested order (position in names[]); unknowns fall to the end.
    const order = {}; for (const g of BP.GROUPS) order[g.key] = g.names;
    const rank = (el) => { const nm = el.dataset.name || el.textContent; const k = groupKeyFor(nm); const i = order[k].indexOf(nm); return i < 0 ? 99 : i; };
    for (const el of [...tabEls].sort((a, b) => rank(a) - rank(b))) groups[groupKeyFor(el.dataset.name || el.textContent)].appendChild(el);
    if (linkEl) groups.help.appendChild(linkEl);
    tabsEl.dataset.grouped = "1";
    applyOpen();
    try { applyTabVisibility((typeof CUR !== "undefined") ? CUR : null); } catch (e) { }
  }
  // Collapsible groups: remember which are open; default is only the active tab's group.
  function openSet() {
    try { const s = localStorage.getItem("bp-open-grps"); if (s) return new Set(JSON.parse(s)); } catch (e) { }
    const active = document.querySelector("#tabs .tab.active");
    return new Set([groupKeyFor(active ? (active.dataset.name || active.textContent) : (TABS[0] || ""))]);
  }
  function applyOpen() {
    const open = openSet();
    document.querySelectorAll("#tabs .bp-grp").forEach((sec) => sec.classList.toggle("open", open.has(sec.dataset.grp)));
  }
  function toggleGroup(key) {
    const open = openSet(); if (open.has(key)) open.delete(key); else open.add(key);
    try { localStorage.setItem("bp-open-grps", JSON.stringify([...open])); } catch (e) { }
    applyOpen();
  }
  BP.layoutGroups = layoutGroups;
  // ---------- adaptive tabs: show a tab only when it applies to the loaded file ----------
  function isApple(A) { try { return !!(A && ((A.device && A.device.apple) || (A.bios && /Apple/i.test(A.bios.vendor || "")) || (typeof appleInfo === "function" && appleInfo(A.data, A.name)))); } catch (e) { return false; } }
  function isAMD(A) { return !!(A && A.amdEfs >= 0); }
  function isPC(A) { return !!(A && !/\bTV\b|router|embedded|squashfs|non-pc/i.test(A.kind || "")); }
  function isMEctx(A) { return !!(A && !isAMD(A) && isPC(A) && (A.me || (A.ifd && A.ifd.valid) || A.ifwi)); }
  function isEC(A) { try { if (!A) return false; if (/\bEC\b/i.test(A.kind || "")) return true; if (window.ECDEC && ECDEC.looksLike) return !!ECDEC.looksLike(A.data); return A.size <= 0x40000 && A.amdEfs < 0 && !(A.ifd && A.ifd.valid) && !A.me; } catch (e) { return false; } }
  BP.tabWhen = { "Mac Fsys": isApple, "AMD PSP": isAMD, "EC firmware": isEC, "برنامج EC": isEC, "ME Rebuild / Download": isMEctx, "ME update path": isMEctx };
  function applyTabVisibility(A) {
    document.querySelectorAll("#tabs .tab").forEach((el) => {
      const nm = el.dataset.name || el.textContent.trim(); const pred = BP.tabWhen[nm];
      const show = pred ? (A ? !!pred(A) : false) : true;   // platform-specific tabs stay hidden until a matching dump
      el.style.display = show ? "" : "none";
      if (nm === "Regions & ME") { const lbl = (A && isAMD(A)) ? "Regions & PSP" : "Regions & ME"; if (el.textContent.trim() !== lbl) el.textContent = lbl; }
    });
    document.querySelectorAll("#tabs .bp-grp").forEach((sec) => {
      const items = sec.querySelectorAll(".bp-grp-items .tab");
      const anyVisible = [...items].some((e) => e.style.display !== "none") || sec.querySelector(".bp-grp-items .tablink");
      sec.style.display = (items.length && !anyVisible) ? "none" : "";
    });
    // if the active tab was just hidden, fall back to Analyze & Test
    const act = document.querySelector("#tabs .tab.active");
    if (act && act.style.display === "none") { const first = document.querySelector('#tabs .tab[data-idx="0"]'); if (first) first.click(); }
  }
  BP.applyTabVisibility = applyTabVisibility;
  function renderAll() {
    const A = (typeof CUR !== "undefined") ? CUR : null;
    for (const t of BP.tabs) {
      const el = document.getElementById("view" + t.index); if (!el) continue;
      if (!A && t.needsDump) { el.innerHTML = help(t.index) + "<p class=sub>Load a dump first.</p>"; continue; }
      let h = help(t.index);
      try { h += t.render(A, el) || ""; } catch (e) { console.error(t.name, e); h += "<pre>Error in this tab: " + BP.esc(e.message) + "</pre>"; }
      if (typeof h === "string") el.innerHTML = h;
      if (t.after) try { t.after(A, el); } catch (e) { console.error(t.name, e); }
    }
    if (A) {
      const v0 = document.getElementById("view0");
      if (v0) {
        let box = document.getElementById("bp-cards");
        if (!box) { box = document.createElement("div"); box.id = "bp-cards"; const anchor = document.getElementById("problems"); if (anchor && anchor.nextSibling) v0.insertBefore(box, anchor.nextSibling); else v0.appendChild(box); }
        box.innerHTML = BP.cards.sort((a, b) => a.order - b.order).map((c) => { try { return c.render(A) || ""; } catch (e) { console.error(e); return ""; } }).join("");
      }
    }
    try { applyTabVisibility(A); } catch (e) { }
  }
  BP.renderAll = renderAll;
  BP.gotoTab = function (name) { const u = BP.movedUrl(name); if (u) { window.open(u, "_blank", "noopener"); return; } const t = BP.tabs.find((x) => x.name === name); if (t) { select(t.index); window.scrollTo({ top: 0, behavior: "smooth" }); } };
  window.addEventListener("DOMContentLoaded", init);
  // Scripts at the end of <body> run before DOMContentLoaded; if it already fired, run now
  if (document.readyState !== "loading") setTimeout(init, 0);
  BP._init = init;
})();
