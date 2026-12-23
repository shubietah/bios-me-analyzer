// Golden-JSON regression for the BIOS-ME Toolkit. Runs the real in-browser engine over every dump in a
// corpus directory, takes the canonical analysis record (window.buildJsonReport — the SAME JSON the
// "Export JSON" button and the desktop CLI emit), and either writes it as the golden record or compares
// against the saved golden and reports any field that changed. This is how a release proves it did not
// silently change what the analyzer reports for a known dump.
//
// Usage:
//   node tools/json_regression.js <build.html> [corpus-dir] [--verify]
//     (default)  write/update golden JSON under <corpus-dir>/golden-json/
//     --verify   compare to the saved golden and exit non-zero on any diff or console error
//
// The corpus holds real dumps with serials/MACs — keep it OUTSIDE the repo and NEVER commit it or the
// golden records derived from it. This tool is committed; the golden data is not.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const argv = process.argv.slice(2);
const VERIFY = argv.includes('--verify');
const rest = argv.filter(a => a !== '--verify');
const BUILD = path.resolve(rest[0] || 'biosme_web.html');
const HTML = 'file://' + BUILD;
const SRC = rest[1] || process.env.BIOSME_CORPUS;
if (!SRC) { console.error('Usage: node tools/json_regression.js <build.html> <corpus-dir> [--verify]  (or set BIOSME_CORPUS)'); process.exit(2); }
const GOLD = path.join(SRC, 'golden-json');

function walk(root) {
  const out = [];
  for (const e of fs.readdirSync(root)) {
    const p = path.join(root, e);
    if (fs.statSync(p).isDirectory()) { if (/^golden/.test(e)) continue; out.push(...walk(p)); }
    else if (!/\.json$|\.txt$|\.md$|\.zip$|README|MANIFEST/i.test(e)) out.push(p);
  }
  return out;
}
// Deep diff of two JSON values; returns a list of "path: old -> new" strings (capped).
function diff(a, b, p = '', out = []) {
  if (out.length > 40) return out;
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  const ta = Array.isArray(a) ? 'arr' : a === null ? 'null' : typeof a;
  const tb = Array.isArray(b) ? 'arr' : b === null ? 'null' : typeof b;
  if (ta !== tb || ta !== 'object' && ta !== 'arr') { out.push(p + ': ' + JSON.stringify(a) + ' -> ' + JSON.stringify(b)); return out; }
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) diff(a ? a[k] : undefined, b ? b[k] : undefined, p ? p + '.' + k : k, out);
  return out;
}

(async () => {
  const files = walk(SRC);
  fs.mkdirSync(GOLD, { recursive: true });
  const browser = await chromium.launch({ args: ['--no-sandbox'], executablePath: process.env.BIOSME_CHROMIUM || undefined });
  let diffs = 0, errs = 0, wrote = 0, missing = 0;
  for (const full of files) {
    const rel = path.relative(SRC, full);
    const errors = [];
    const ctx = await browser.newContext(); const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(HTML); await page.waitForTimeout(250);
    const sz = fs.statSync(full).size;
    await (await page.$('#file')).setInputFiles(full);
    // wait for CUR to be analysed (poll), with a ceiling scaled by size
    const ceiling = sz > 24e6 ? 16000 : sz > 6e6 ? 9000 : 5000;
    let rec = null;
    for (let waited = 0; waited < ceiling; waited += 500) {
      await page.waitForTimeout(500);
      try { rec = await page.evaluate(() => { const A = (typeof CUR !== 'undefined' ? CUR : null); return A ? buildJsonReport(A) : null; }); } catch (e) { rec = null; }
      if (rec) break;
    }
    const safe = rel.replace(/[^A-Za-z0-9._-]/g, '_') + '.json';
    const gp = path.join(GOLD, safe);
    let status;
    if (!rec) { status = 'NULL'; errs++; }
    else if (VERIFY) {
      if (!fs.existsSync(gp)) { status = 'MISSING-GOLDEN'; missing++; }
      else { const g = JSON.parse(fs.readFileSync(gp, 'utf8')); const d = diff(g, rec); if (d.length || errors.length) { status = 'DIFF'; diffs++; rec._diff = d.slice(0, 8); } else status = 'ok'; }
    } else { fs.writeFileSync(gp, JSON.stringify(rec, null, 2)); wrote++; status = 'wrote'; }
    if (errors.length) errs++;
    const tag = status === 'ok' || status === 'wrote' ? status : '** ' + status + ' **';
    console.log(tag.padEnd(18) + ' | ' + (rec ? (rec.overall || '?').padEnd(5) : '  -  ') + ' | err:' + errors.length + (rec && rec._diff && rec._diff.length ? '  | ' + rec._diff.join(' ; ') : '') + ' | ' + rel.slice(0, 60));
    await ctx.close();
  }
  await browser.close();
  console.log('\n' + files.length + ' files · ' + (VERIFY ? ('DIFFs=' + diffs + ' missing-golden=' + missing) : ('golden written=' + wrote)) + ' · null/error files=' + errs);
  if (VERIFY && (diffs || errs || missing)) { console.log('REGRESSION: differences from golden (or console errors) found.'); process.exit(1); }
  console.log(VERIFY ? 'Regression OK — every dump matches its golden record, 0 console errors.' : 'Golden records written to ' + GOLD);
})();
