/* BIOS-ME Toolkit — update-package extraction + file-safety panel.
 * Turns a laptop maker's BIOS update file (.exe/.cap/.fd/…) into a flashable SPI image
 * entirely in the browser; nothing is uploaded and the .exe is never executed, only read.
 *
 * Dell PFS extraction is ported from platomav's BIOSUtilities (Dell_PFS_Extract.py).
 *   BIOSUtilities © Plato Mavropoulos — BSD-2-Clause-Patent. See biosme-plus/THIRD_PARTY_NOTICES.md.
 * The PFS binary layout and chunk handling follow that project's structures. */
"use strict";
(function () {
  const BP = (window.BP = window.BP || {});

  // ---------- small binary helpers (independent of the main page) ----------
  const u16 = (d, o) => d[o] | (d[o + 1] << 8);
  const u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] * 16777216)) >>> 0;
  const tag = (d, o, n) => { let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(d[o + i]); return s; };
  const find = (d, pat, from = 0, to = d.length) => {
    to = Math.min(to, d.length - pat.length);
    outer: for (let i = from; i <= to; i++) { for (let j = 0; j < pat.length; j++) if (d[i + j] !== pat[j]) continue outer; return i; }
    return -1;
  };
  const bytesOf = (s) => { const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
  async function sha256hex(bytes) {
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const h = await crypto.subtle.digest("SHA-256", buf);
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  // zlib (RFC1950) inflate via the browser's DecompressionStream.
  async function inflateZlib(bytes) {
    if (typeof DecompressionStream === "undefined") throw new Error("DecompressionStream unavailable");
    const ds = new DecompressionStream("deflate");
    const stream = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await stream.arrayBuffer());
  }
  BP.inflateZlib = inflateZlib;

  // =====================================================================
  //  File-safety panel — shown when an .exe / .cap update file is picked.
  //  The file is NEVER executed; these checks only read its bytes.
  // =====================================================================
  // Minimal PE / Authenticode reader: finds the embedded signer name(s) without
  // cryptographic verification (that is what the VirusTotal hash lookup is for).
  function readAuthenticode(d) {
    const out = { isPE: false, signed: false, signers: [], note: "" };
    if (d.length < 0x40 || d[0] !== 0x4D || d[1] !== 0x5A) return out;          // 'MZ'
    const peOff = u32(d, 0x3C);
    if (peOff + 0x18 > d.length || tag(d, peOff, 4) !== "PE\0\0") return out;
    out.isPE = true;
    const optOff = peOff + 24, magic = u16(d, optOff);
    const ddOff = optOff + (magic === 0x20B ? 112 : 96);                         // data directories
    const secDirOff = ddOff + 4 * 8;                                             // index 4 = Certificate Table
    if (secDirOff + 8 > d.length) return out;
    const certOff = u32(d, secDirOff), certSize = u32(d, secDirOff + 4);
    if (!certOff || !certSize || certOff + 8 > d.length) { out.note = "No Authenticode signature is present."; return out; }
    out.signed = true;
    // WIN_CERTIFICATE: dwLength(4) wRevision(2) wCertificateType(2) then DER PKCS#7
    const der = d.subarray(certOff + 8, Math.min(certOff + certSize, d.length));
    out.signers = extractCertNames(der);
    return out;
  }
  // Pull commonName (2.5.4.3) and organizationName (2.5.4.10) strings out of the DER blob.
  function extractCertNames(der) {
    const CN = [0x06, 0x03, 0x55, 0x04, 0x03], O = [0x06, 0x03, 0x55, 0x04, 0x0A];
    const names = new Set();
    const scan = (oid) => {
      let i = 0;
      while ((i = find(der, oid, i)) >= 0) {
        let p = i + oid.length;                 // after the OID: expect a string tag (0x0C UTF8, 0x13 Printable, 0x16 IA5, 0x1E BMP)
        const t = der[p];
        if ([0x0C, 0x13, 0x16, 0x14].includes(t)) { const len = der[p + 1]; if (len > 0 && len < 128 && p + 2 + len <= der.length) names.add(tag(der, p + 2, len).replace(/\0/g, "").trim()); }
        else if (t === 0x1E) { const len = der[p + 1]; let s = ""; for (let k = 0; k < len; k += 2) s += String.fromCharCode(u16(der, p + 2 + k + 0) << 8 | der[p + 2 + k]); names.add(s.trim()); }
        i = p + 2;
      }
    };
    scan(CN); scan(O);
    return [...names].filter((n) => n && n.length > 1 && n.length < 80);
  }
  const KNOWN_VENDORS = ["Dell", "Hewlett", "HP Inc", "Lenovo", "ASUSTeK", "ASUS", "Acer", "Micro-Star", "MSI", "Gigabyte", "Toshiba", "Dynabook", "Samsung", "Fujitsu", "Panasonic", "Apple", "Insyde", "American Megatrends", "Phoenix", "Microsoft"];
  BP.fileSafety = async function (name, bytes) {
    const d = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const sha = await sha256hex(d);
    const auth = readAuthenticode(d);
    const vtUrl = "https://www.virustotal.com/gui/file/" + sha;
    const isExe = /\.(exe|cap)$/i.test(name) || auth.isPE;
    let risk = "safe", head, body = [];
    if (auth.isPE && auth.signed) {
      const known = auth.signers.find((s) => KNOWN_VENDORS.some((v) => s.toLowerCase().includes(v.toLowerCase())));
      if (known) { risk = "safe"; head = BP.badge("PASS", "SIGNED") + " Signed by <b>" + BP.esc(known) + "</b>"; }
      else { risk = "care"; head = BP.badge("WARN", "SIGNED — UNRECOGNISED") + " Signed, but not by a BIOS maker this tool recognises: " + BP.esc(auth.signers.slice(0, 3).join(", ") || "unknown signer"); }
      if (auth.signers.length) body.push("Signer names read from the file: " + BP.esc(auth.signers.slice(0, 6).join(" · ")) + ".");
      body.push("This reads the embedded signer name only — it does not cryptographically verify the signature. Use the VirusTotal lookup below to confirm the file is clean.");
    } else if (auth.isPE && !auth.signed) {
      risk = "care"; head = BP.badge("FAIL", "UNSIGNED .EXE") + " This Windows program has <b>no Authenticode signature</b>. Genuine maker BIOS updates are almost always signed. Treat an unsigned update with suspicion.";
    } else if (isExe) {
      risk = "care"; head = BP.badge("INFO", "NOT A PE FILE") + " This has an .exe/.cap name but is not a standard Windows program; its signature can't be read here.";
    } else {
      head = BP.badge("INFO", "NOT AN INSTALLER") + " Not a Windows .exe; nothing to sign-check.";
    }
    const cls = risk === "care" ? "FAILb" : "PASSb";
    return "<div class='card verdict " + cls + "' style='border-width:2px'>" +
      "<div class=flex><b>File safety</b><span class='right sub'>🔒 The file is read only — never run</span></div>" +
      "<div style='margin-top:6px'>" + head + "</div>" +
      (body.length ? "<div class=sub style='margin-top:4px'>" + body.map(BP.esc ? (x) => x : (x) => x).join(" ") + "</div>" : "") +
      "<div style='margin-top:8px'><span class=k>SHA-256</span> <span class=mono style='word-break:break-all'>" + sha + "</span></div>" +
      "<div style='margin-top:8px'><a href='" + vtUrl + "' target='_blank' rel='noopener'><button type=button>Check this hash on VirusTotal ↗</button></a> " +
      "<span class=sub>Looks up the file's hash only — the file itself is not uploaded.</span></div>" +
      "</div>";
  };

  // =====================================================================
  //  Dell PFS extractor — Part 1.
  //  Binary layout ported from platomav/BIOSUtilities (dell_pfs_extract.py).
  // =====================================================================
  const PFS_HDR = bytesOf("PFS.HDR."), PFS_FTR = bytesOf("PFS.FTR.");
  // GUIDs stored little-endian; we format by reversing the 16 bytes to uppercase hex.
  const NAME_INFO = ["E0717CE3A9BB25824B9F0DC8FD041960", "B033CB16EC9B45A14055F80E4D583FD3"];
  const MODEL_INFO = "6F1D619A22A6CB924FD4DA68233AE3FB", SIG_INFO = "D086AFEE3ADBAEA94D5CED583C880BB7";
  const NESTED_PFS = "900FAE60437F3AB14055F456AC9FDA84";
  // Dell zlib "section" header magic (10 bytes) then <chk>, then 78 9C (zlib stream).
  const SEC_MAGIC = [0xEE, 0xAA, 0x76, 0x1B, 0xEC, 0xBB, 0x20, 0xF1, 0xE6, 0x51];
  function guidStr(d, o) { let s = ""; for (let i = 15; i >= 0; i--) s += d[o + i].toString(16).padStart(2, "0"); return s.toUpperCase(); }
  BP.PFS_MAGIC = PFS_HDR;
  BP.isDellPfs = (d) => find(d, PFS_HDR, 0, Math.min(d.length, 0x4000000)) >= 0;

  // Find every Dell zlib section inside a buffer. Returns {z, type, size, zstart}.
  function findSections(d) {
    const secs = [];
    for (let z = 5; z + 13 <= d.length; z++) {
      let ok = true; for (let k = 0; k < 10; k++) if (d[z + k] !== SEC_MAGIC[k]) { ok = false; break; }
      if (!ok) continue;
      // after the magic + 1-byte checksum comes a zlib stream. Dell uses 78 9C, but accept any
      // valid zlib header (CM=8 and the 2-byte header divisible by 31) to be safe across levels.
      if (d[z + 11] !== 0x78 || (((d[z + 11] << 8) | d[z + 12]) % 31) !== 0) continue;
      const size = u32(d, z - 5), type = d[z - 1], zstart = z + 11;
      if (size > 0 && zstart + size <= d.length) secs.push({ z, type, size, zstart });
    }
    // drop sections that fall inside another section's compressed range
    return secs.filter((s) => !secs.some((o) => o !== s && s.z > o.z && s.z < o.zstart + o.size));
  }
  // Parse a PFS volume (buf starts with or contains "PFS.HDR."). Collects firmware blobs.
  async function pfsParse(buf, log, depth) {
    const out = []; if (depth > 8) return out;
    const base = find(buf, PFS_HDR, 0, buf.length); if (base < 0) return out;
    const psize = u32(buf, base + 0x0C), payStart = base + 0x10, payEnd = Math.min(payStart + psize, buf.length);
    if (payEnd - payStart < 0x48) { log.push("PFS payload too small/truncated"); return out; }
    const S = u32(buf, payStart + 0x10) === 1 ? 0x48 : 0x58;          // entry struct size from the first entry
    let p = payStart, n = 0;
    while (p + S <= payEnd) {
      const guid = guidStr(buf, p);
      const dataSize = u32(buf, p + 0x28), dataSig = u32(buf, p + 0x2C), metaSize = u32(buf, p + 0x30), metaSig = u32(buf, p + 0x34);
      const dStart = p + S; if (dStart + dataSize > buf.length || dataSize > buf.length) break;
      const data = buf.subarray(dStart, dStart + dataSize);
      const next = dStart + dataSize + dataSig + metaSize + metaSig;
      if (next <= p) break;
      n++;
      if (NAME_INFO.includes(guid) || guid === MODEL_INFO || guid === SIG_INFO) {
        // information entries — not firmware
      } else if (data.length >= 8 && tag(data, 0, 8) === "PFS.HDR.") {
        out.push(...await pfsParse(data, log, depth + 1));            // nested PFS directly
      } else {
        const secs = findSections(data);
        if (secs.length) {
          for (const s of secs) {
            try {
              const dec = await inflateZlib(data.subarray(s.zstart, s.zstart + s.size));
              if (dec.length >= 8 && tag(dec, 0, 8) === "PFS.HDR.") out.push(...await pfsParse(dec, log, depth + 1));
              else out.push({ type: s.type === 0xAA ? "firmware" : s.type === 0xBB ? "utility" : "section", data: dec });
            } catch (e) { log.push("A compressed section could not be inflated (" + e.message + ")."); }
          }
        } else if (data.length > 0x10000) {
          out.push({ type: "raw", data });                            // uncompressed payload
        }
      }
      p = next;
    }
    log.push("PFS volume: " + n + " entr" + (n === 1 ? "y" : "ies") + " read.");
    return out;
  }
  // Public: returns {images:[{type,data}], log}. Never throws on bad input.
  BP.dellPfsExtract = async function (bytes) {
    const d = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const log = [];
    let images = [];
    try { images = await pfsParse(d, log, 0); } catch (e) { log.push("PFS parse error: " + e.message); }
    log.push("Extracted " + images.length + " image(s): " + (images.map((x) => x.type + " " + human(x.data.length)).join(", ") || "none") + ".");
    return { images, log };
  };
  // Pick the main System BIOS image from extracted blobs: prefer a full SPI image
  // (flash descriptor) or the largest blob built of UEFI firmware volumes.
  BP.pickSystemBios = function (images) {
    const hasIfd = (d) => d.length > 0x20 && (u32(d, 0x10) === 0x0FF0A55A || u32(d, 0) === 0x0FF0A55A);
    const hasFv = (d) => { for (let i = 0; i + 0x2C < Math.min(d.length, 0x400000); i += 0x1000) if (tag(d, i + 0x28, 4) === "_FVH") return true; return false; };
    const fw = images.filter((x) => x.type === "firmware" || x.type === "raw");
    const pool = (fw.length ? fw : images).map((x) => x.data);
    const ifd = pool.filter(hasIfd).sort((a, b) => b.length - a.length); if (ifd.length) return { data: ifd[0], why: "full SPI image with a flash descriptor" };
    const fvs = pool.filter(hasFv).sort((a, b) => b.length - a.length); if (fvs.length) return { data: fvs[0], why: "UEFI firmware-volume image" };
    const big = pool.slice().sort((a, b) => b.length - a.length)[0]; return big ? { data: big, why: "largest extracted image" } : null;
  };
  const human = (n) => { const u = ["B", "KB", "MB", "GB"]; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return (i === 0 ? n : n.toFixed(n < 10 && i > 0 ? 2 : 1)) + " " + u[i]; };

  // exported for bp-deep integration + tests
  BP._xutil = { u16, u32, tag, find, bytesOf, sha256hex, guidStr, findSections };
})();
