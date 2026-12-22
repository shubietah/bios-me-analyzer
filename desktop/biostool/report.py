"""Render analysis / comparison to text and self-contained HTML."""
import html
import time
from .util import human
from . import COPYRIGHT, TAGLINE
from . import readcheck as readcheckmod

_CSS = """
body{font:14px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;margin:0;background:#0f1115;color:#e6e6e6}
.wrap{max-width:1000px;margin:0 auto;padding:24px}
h1{font-size:22px;margin:0 0 4px} h2{font-size:16px;margin:28px 0 8px;color:#9ad}
.sub{color:#8b93a1;margin-bottom:16px}
table{border-collapse:collapse;width:100%;margin:6px 0;font-size:13px}
th,td{text-align:left;padding:6px 10px;border-bottom:1px solid #262a33;vertical-align:top}
th{color:#8b93a1;font-weight:600}
code{background:#1b1e26;padding:1px 5px;border-radius:4px;color:#d7e}
.badge{display:inline-block;padding:2px 9px;border-radius:999px;font-weight:600;font-size:12px}
.PASS{background:#133a1f;color:#6fe39b}.WARN{background:#3a3313;color:#f1d36b}
.FAIL{background:#3a1515;color:#ff8a8a}.INFO{background:#13293a;color:#79c4f2}
.pill{background:#1b1e26;border:1px solid #2a2f3a;border-radius:8px;padding:10px 14px;margin:4px 8px 4px 0;display:inline-block}
.mono{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px}
.foot{color:#5c636f;margin-top:30px;font-size:12px}
"""


def _b(s):
    return html.escape(str(s))


def text_report(an):
    L = []
    L.append("=" * 64)
    L.append("Shubietah(TM) BIOS-ME Toolkit  -  Analysis report")
    L.append(COPYRIGHT.replace("©", "(c)").replace("™", "(TM)"))
    L.append("=" * 64)
    L.append("File        : %s" % an.path)
    L.append("Size        : %s (%d bytes)" % (human(an.size), an.size))
    L.append("Kind        : %s" % an.image_kind)
    L.append("SHA-256     : %s" % an.sha256)
    L.append("MD5         : %s" % an.md5)
    L.append("Overall     : %s" % an.status)
    L.append("")
    L.append("TESTS")
    L.append("-" * 64)
    for t in an.tests:
        L.append("[%-4s] %-22s %s" % (t.status, t.name, t.detail))
    if an.ifd and an.ifd.valid:
        L.append("")
        L.append("FLASH REGIONS")
        L.append("-" * 64)
        for r in an.ifd.used_regions():
            L.append("  %-11s 0x%08X - 0x%08X  (%s)" % (r.name, r.base, r.limit, human(r.size)))
        L.append("")
        L.append("DESCRIPTOR ACCESS (master -> regions)")
        for name, val, rd, wr in an.ifd.access_table():
            L.append("  %-14s read=%s write=%s" % (name, sorted(rd), sorted(wr)))
    if an.me:
        L.append("")
        L.append("ME PARTITIONS (%s)" % an.me.family)
        L.append("-" * 64)
        for e in an.me.entries:
            if e.valid:
                L.append("  %-5s %-4s 0x%08X +0x%08X  %s" % (e.name, e.kind, e.offset, e.length, e.desc))
        for e in getattr(an.me, "bpdt_entries", []):
            L.append("  %-5s %-4s 0x%08X +0x%08X  %s (boot partition %s)" % (e.name, e.kind, e.offset, e.length, e.desc, getattr(e, "source", "")))
    if an.passwords:
        L.append("")
        L.append("PASSWORD / LOCK FINDINGS")
        L.append("-" * 64)
        for f in an.passwords:
            L.append("  [%-6s] %-10s %-18s @0x%X  %s" %
                     (f.confidence, f.vendor, f.where, f.offset or 0, f.detail))
    L.extend(readcheckmod.text_section(an))
    return "\n".join(L)


def html_report(an):
    counts = an.counts()
    rows = "".join(
        "<tr><td><span class='badge %s'>%s</span></td><td>%s</td><td>%s</td></tr>"
        % (t.status, t.status, _b(t.name), _b(t.detail)) for t in an.tests)
    regions = ""
    if an.ifd and an.ifd.valid:
        regions = "<h2>Flash regions</h2><table><tr><th>Region</th><th>Base</th><th>Limit</th><th>Size</th></tr>" + \
            "".join("<tr><td>%s</td><td class=mono>0x%08X</td><td class=mono>0x%08X</td><td>%s</td></tr>"
                    % (_b(r.name), r.base, r.limit, human(r.size)) for r in an.ifd.used_regions()) + "</table>"
    me = ""
    if an.me:
        me = "<h2>ME firmware &mdash; %s v%s</h2>" % (_b(an.me.family), _b(an.me.version_str))
        me += "<table><tr><th>Partition</th><th>Type</th><th>Offset</th><th>Size</th><th>Description</th></tr>" + \
            "".join("<tr><td>%s</td><td>%s</td><td class=mono>0x%08X</td><td>%s</td><td>%s</td></tr>"
                    % (_b(e.name), _b(e.kind), e.offset, human(e.length), _b(e.desc))
                    for e in (list(e for e in an.me.entries if e.valid) + list(getattr(an.me, "bpdt_entries", [])))) + "</table>"
    pw = ""
    if an.passwords:
        pw = "<h2>Password / lock findings</h2><table><tr><th>Vendor</th><th>Where</th><th>Offset</th><th>Confidence</th><th>Detail</th></tr>" + \
            "".join("<tr><td>%s</td><td>%s</td><td class=mono>0x%X</td><td>%s</td><td>%s</td></tr>"
                    % (_b(f.vendor), _b(f.where), f.offset or 0, _b(f.confidence), _b(f.detail))
                    for f in an.passwords) + "</table>"
    R = readcheckmod.read_check(an)
    rw = readcheckmod.worst(R)
    rq = ("<h2>Is this a good programmer read? <span class='badge %s'>%s</span></h2><table><tr><th>Status</th><th>Check</th><th>Detail</th></tr>"
          % (rw, readcheckmod.VERDICT[rw]) + "".join("<tr><td><span class='badge %s'>%s</span></td><td>%s</td><td>%s</td></tr>"
                                                    % (st, st, _b(nm), _b(dt)) for st, nm, dt, _f in R) + "</table>")
    pills = "".join("<span class='pill'><span class='badge %s'>%s</span> %d</span>" % (k, k, counts.get(k, 0))
                    for k in ("PASS", "WARN", "FAIL", "INFO") if counts.get(k))
    return """<!DOCTYPE html><html><head><meta charset=utf-8><title>BIOS-ME report</title>
<meta name=viewport content="width=device-width,initial-scale=1"><style>%s</style></head><body><div class=wrap>
<h1>Shubietah&trade; BIOS-ME Toolkit report</h1>
<div class=sub>%s &middot; %s &middot; <span class='badge %s'>%s</span></div>
<div>%s</div>
<div class=sub style="margin-top:12px">Kind: %s<br>SHA-256 <span class=mono>%s</span></div>
<h2>Health tests</h2><table><tr><th>Status</th><th>Test</th><th>Detail</th></tr>%s</table>
%s%s%s%s
<div class=foot>Generated %s by Shubietah&trade; BIOS-ME Toolkit. &copy; 2026 Mohammad Shubietah, MIT license. For firmware you own or are authorised to service.</div>
</div></body></html>""" % (
        _CSS, _b(an.path), human(an.size), an.status, an.status, pills,
        _b(an.image_kind), _b(an.sha256), rows, rq, regions, me, pw,
        time.strftime("%Y-%m-%d %H:%M"))


def compare_text(res):
    a, b = res["a"], res["b"]
    L = ["=" * 64, "Shubietah(TM) BIOS-ME Toolkit  -  Comparison", "=" * 64,
         "A: %s (%s)" % (a.path, human(a.size)),
         "B: %s (%s)" % (b.path, human(b.size))]
    if res["identical"]:
        L.append("\nIMAGES ARE IDENTICAL.")
        return "\n".join(L)
    L.append("\nTotal differing bytes: %s (%.3f%%), in %d block(s)"
             % (human(res["total_diff_bytes"]), res["diff_pct"], res["range_count"]))
    if res.get("region_diffs"):
        L.append("\nBY REGION:")
        for reg, nb in sorted(res["region_diffs"].items(), key=lambda x: -x[1]):
            L.append("  %-11s %s" % (reg, human(nb)))
    L.append("\nANALYSIS:")
    for n in res["notes"]:
        L.append("  - " + n)
    L.append("\nFIRST DIFFERENCES:")
    for s, e in res["ranges"][:25]:
        L.append("  0x%08X .. 0x%08X  (%d bytes)" % (s, e, e - s))
    return "\n".join(L)
