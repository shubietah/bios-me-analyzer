// Pure-engine and syntax checks. Does not replace browser/UI acceptance.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'web/src/biosme.html'), 'utf8');
const build = fs.readFileSync(path.join(root, 'web/biosme_web.html'), 'utf8');
let scripts = 0, assertions = 0;
for (const match of build.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
  if (/type\s*=\s*["']application\/ld\+json/i.test(match[1])) continue;
  new vm.Script(match[2], { filename: 'offline-script-' + (++scripts) });
}
assert.equal(build, fs.readFileSync(path.join(root, 'desktop/biostool/biosme_web.html'), 'utf8'));
assertions++;
function section(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert(a >= 0 && b > a, 'source markers found');
  return source.slice(a, b);
}
const context = vm.createContext({ console, Uint8Array });
vm.runInContext(section('function hx(', 'function fillRatio('), context);
vm.runInContext(section('function find(d,', 'const AMITSE_GUID='), context);
vm.runInContext(section('function parseFPT(', 'function verifyFPT('), context);
function volume(length = 4096, header = 72) {
  const bytes = new Uint8Array(4096), data = new DataView(bytes.buffer);
  data.setUint32(32, length, true);bytes.set(Buffer.from('_FVH'), 40);
  data.setUint16(48, header, true);
  if (header >= 56 && header <= bytes.length && header % 2 === 0) {
    let sum = 0; for (let i = 0; i < header; i += 2) sum += data.getUint16(i, true);
    data.setUint16(50, -sum & 65535, true);
  }
  return bytes;
}
for (const [bytes, count, warning] of [[volume(), 1, false], [volume(4097), 0, true], [volume(4096, 57), 0, true]]) {
  const result = context.scanBios(bytes, 0);
  assert.equal(result.volumes, count);assert.equal(result.warnings.length > 0, warning);assertions += 2;
}
const invalidStore = new Uint8Array(256);
invalidStore.set(Buffer.from('$VSS'), 224);new DataView(invalidStore.buffer).setUint32(228, 64, true);
assert.equal(context.scanBios(invalidStore, 0).stores.length, 0);assertions++;
const m = { fptOff: 252, errors: [] };
context.parseFPT(new Uint8Array(256), m);
assert.equal(m.fptBroken, true);assert(m.errors.includes('Truncated FPT header'));assertions += 2;
console.log(`${scripts} offline scripts parsed; ${assertions} engine assertions passed. Browser/UI acceptance remains separate.`);
