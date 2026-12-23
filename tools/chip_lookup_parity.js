// Prints the browser's BP.chipInfo() result for each query on stdin (one per line) as JSON lines.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const BP = { esc: (x) => String(x), tab() {}, card() {}, badge: () => "", row: () => "", lang: "en" };
const ctx = { window: { BP }, BP, console, document: {}, CUR: null, human: (n) => n + " B", hx: (n) => "0x" + n.toString(16), u32: () => 0 };
ctx.window.window = ctx.window; vm.createContext(ctx);
for (const f of ["bp-chips.js", "bp-bench.js"]) vm.runInContext(fs.readFileSync(path.join(root, "web/src/biosme-plus", f), "utf8"), ctx, { filename: f });
for (const q of fs.readFileSync(0, "utf8").split("\n").filter(Boolean)) {
  const r = BP.chipInfo(q);
  console.log(JSON.stringify(r && { maker: r.maker, volts: r.volts, size: r.size, part: r.part, pkg: r.pkg, note: r.note, family: r.family || null,
    listed: r.listed ? r.listed.part : null, matches: (r.matches || []).map((c) => c.part) }));
}
