#!/usr/bin/env node
/*
 * Shubietah BIOS-ME Toolkit — command-line interface.
 *
 * This is the SAME analysis engine as the web app at www.shubietah.com/biosme.html: the CLI loads the
 * single-file build in a headless browser and calls the page's own buildJsonReport()/reportText(), so the
 * JSON and report it prints are byte-identical to what the website produces. One engine, three surfaces
 * (web, this CLI, and the golden-regression harness that shares the same entry point).
 *
 * Usage:
 *   node tools/biosme-cli.js <file-or-dir> [more files…] [options]
 *
 * Options:
 *   --build <path>   the single-file build to run (default: ./biosme_web.html, or $BIOSME_BUILD)
 *   --json           print the canonical analysis JSON (default)
 *   --report         print the human-readable text report instead
 *   --out <dir>      write one <name>.analysis.json (or .report.txt) per input file into <dir>
 *   --summary        print a one-line verdict per file instead of the full record
 *   --quiet          suppress progress on stderr
 *
 * A directory argument analyses every file inside it (recursively). Exit code is non-zero if any file
 * could not be analysed. Everything runs locally; nothing is uploaded.
 */
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');

function parseArgs(argv) {
  const o = { inputs: [], build: process.env.BIOSME_BUILD || null, mode: 'json', out: null, summary: false, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--build') o.build = argv[++i];
    else if (a === '--json') o.mode = 'json';
    else if (a === '--report') o.mode = 'report';
    else if (a === '--out') o.out = argv[++i];
    else if (a === '--summary') o.summary = true;
    else if (a === '--quiet') o.quiet = true;
    else if (a === '-h' || a === '--help') o.help = true;
    else o.inputs.push(a);
  }
  return o;
}
function expand(inputs) {
  const files = [];
  const walk = (p) => {
    const st = fs.statSync(p);
    if (st.isDirectory()) for (const e of fs.readdirSync(p)) walk(path.join(p, e));
    else files.push(p);
  };
  for (const p of inputs) walk(p);
  return files;
}
const HELP = `Shubietah BIOS-ME Toolkit — CLI (same engine as www.shubietah.com/biosme)
© 2026 Mohammad Shubietah. MIT license.

  node tools/biosme-cli.js <file-or-dir> [more…] [--build b.html] [--json|--report]
                           [--out dir] [--summary] [--quiet]

  --build <path>  single-file build to run (default ./biosme_web.html or $BIOSME_BUILD)
  --json          canonical analysis JSON (default)   --report  text report
  --out <dir>     write one file per input into <dir>  --summary one line per file
`;

(async () => {
  const o = parseArgs(process.argv.slice(2));
  if (o.help || !o.inputs.length) { process.stdout.write(HELP); process.exit(o.help ? 0 : 1); }
  const build = path.resolve(o.build || process.env.BIOSME_BUILD || 'biosme_web.html');
  if (!fs.existsSync(build)) { process.stderr.write('Build not found: ' + build + '\nPass --build <single-file biosme_web.html> or set $BIOSME_BUILD.\n'); process.exit(2); }
  const files = expand(o.inputs);
  if (o.out) fs.mkdirSync(o.out, { recursive: true });
  const log = (m) => { if (!o.quiet) process.stderr.write(m + '\n'); };
  log('Shubietah BIOS-ME Toolkit CLI — © 2026 Mohammad Shubietah, MIT license');

  const browser = await chromium.launch({ args: ['--no-sandbox'], executablePath: process.env.BIOSME_CHROMIUM || undefined });
  const page = await (await browser.newContext()).newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(require('url').pathToFileURL(build).href); await page.waitForTimeout(300);
  let failed = 0;
  for (const f of files) {
    errs.length = 0;
    const sz = fs.statSync(f).size;
    const base = path.basename(f);
    // Reuse one page across files for speed, but clear the previous dump first so we never read a stale CUR
    // (the engine keeps the last-loaded image in CUR). Then wait until CUR is the file we just loaded.
    try { await page.evaluate(() => { if (typeof removeDump === 'function') return removeDump(); }); } catch (e) {}
    try { await (await page.$('#file')).setInputFiles(f); } catch (e) { log('skip ' + f + ': ' + e.message); failed++; continue; }
    const ceiling = sz > 24e6 ? 16000 : sz > 6e6 ? 9000 : 5000;
    let rec = null;
    for (let w = 0; w < ceiling; w += 500) {
      await page.waitForTimeout(500);
      try { rec = await page.evaluate(({ mode, want }) => { const A = (typeof CUR !== 'undefined' ? CUR : null); if (!A || A.name !== want) return null; return mode === 'report' ? { text: reportText(A), file: { name: A.name } } : buildJsonReport(A); }, { mode: o.mode, want: base }); } catch (e) { rec = null; }
      if (rec) break;
    }
    if (!rec) { log('FAILED ' + f + ' (engine did not produce a result)'); failed++; continue; }
    let output;
    if (o.mode === 'report') output = rec.text;
    else if (o.summary) output = JSON.stringify({ file: rec.file.name, overall: rec.overall, verdict: rec.verdict, me: rec.me.present ? (rec.me.family + ' ' + rec.me.version) : null });
    else output = JSON.stringify(Object.assign({ generatedAt: new Date().toISOString() }, rec), null, 2);
    if (o.out) {
      const ext = o.mode === 'report' ? '.report.txt' : '.analysis.json';
      const name = path.basename(f).replace(/\.[^.]+$/, '') + ext;
      fs.writeFileSync(path.join(o.out, name), output); log('wrote ' + path.join(o.out, name));
    } else {
      if (o.summary && o.mode !== 'report') process.stdout.write(output + '\n');
      else process.stdout.write(output + (output.endsWith('\n') ? '' : '\n'));
    }
    if (errs.length) log('  (note: ' + errs.length + ' console error(s) while analysing ' + path.basename(f) + ')');
  }
  await browser.close();
  if (failed) { log(failed + ' file(s) could not be analysed.'); process.exit(1); }
})();
