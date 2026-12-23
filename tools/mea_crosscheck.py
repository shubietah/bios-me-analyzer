#!/usr/bin/env python3
"""Cross-check this tool's Intel ME readings against ME Analyzer (independent reference).

ME Analyzer (https://github.com/platomav/MEAnalyzer, BSD-2-Clause) is not bundled.
Point --mea at your own checkout's MEA.py; it needs its own MEA.dat and the
colorama/crccheck/pltable packages. Every dump is copied to a temporary folder
before ME Analyzer runs (its -dbn mode renames files), so originals are never
touched; input SHA-256 values are re-checked at the end.

    python3 tools/mea_crosscheck.py --mea ~/MEAnalyzer/MEA.py --corpus ~/dumps --out ~/results/mea.json

Results go to --out, which must be outside this repository (sample file names
can identify customer boards). The console table uses sample numbers only.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "desktop"))
from biostool.analyzer import Analysis  # noqa: E402

ANSI = re.compile(r"\x1b\[[0-9;]*[a-zA-Z]|\x1b\]2;[^\x07]*\x07")
WRAP = ("import sys, runpy, os\n"
        "try:\n import colorama; colorama.init = lambda *a, **k: None\nexcept Exception: pass\n"
        "src = sys.argv[1]; sys.argv = [src] + sys.argv[2:]; sys.path.insert(0, os.path.dirname(src))\n"
        "runpy.run_path(src, run_name='__main__')\n")


def run_mea(python, mea, args):
    r = subprocess.run([python, "-I", "-c", WRAP, mea, "-skip", "-exit"] + args, stdin=subprocess.DEVNULL,
                       capture_output=True, text=True, timeout=600)
    return ANSI.sub("", r.stdout + r.stderr)


def mea_reading(python, mea, path):
    tmp = tempfile.mkdtemp(prefix="mea_")
    try:
        f = os.path.join(tmp, "sample.bin")
        shutil.copyfile(path, f)
        run_mea(python, mea, ["-dbn", f])
        left = os.listdir(tmp)
        dbname = left[0] if left and left[0] != "sample.bin" else None
        out = run_mea(python, mea, [os.path.join(tmp, left[0]) if left else f])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    table, tables = {}, []
    for line in out.splitlines():
        m = re.match(r"\s*\u2551\s*(.+?)\s*\u2502\s*(.+?)\s*\u2551", line)
        if m:
            table[m.group(1)] = m.group(2)
        elif line.strip().startswith("\u255a") and table:
            tables.append(table)
            table = {}
    first = tables[0] if tables else {}
    return {"dbname": dbname, "version": first.get("Version"), "sku": first.get("SKU"),
            "svn": first.get("TCB Security Version Number") or first.get("Security Version Number"),
            "vcn": first.get("Version Control Number")}


def ours(path):
    an = Analysis(path, open(path, "rb").read())
    me = an.me
    if not me or not me.version:
        return None
    si = me.sku_info
    return {"version": me.version_str, "type": si.get("type"), "platform": si.get("platform"),
            "token": si.get("token"), "svn": me.svn, "vcn": me.vcn}


SKU_WORDS = {"Consumer": "CON", "Corporate": "COR", "Slim": "SLM", "Server": "SVR"}


def mea_token(sku):
    if not sku:
        return None
    parts = sku.split()
    if parts and parts[0] in SKU_WORDS:
        return "_".join([SKU_WORDS[parts[0]]] + parts[1:2])
    return sku.replace(" ", "_")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mea", required=True, help="path to ME Analyzer's MEA.py")
    ap.add_argument("--python", default=sys.executable, help="Python with colorama, crccheck and pltable")
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--out", required=True, help="private JSON result (outside the repository)")
    a = ap.parse_args(argv)
    out = os.path.abspath(a.out)
    if out.startswith(ROOT + os.sep):
        ap.error("--out must be outside the repository")
    files = sorted(os.path.join(dp, f) for dp, _, fs in os.walk(a.corpus) for f in fs)
    before = {f: hashlib.sha256(open(f, "rb").read()).hexdigest() for f in files}
    rows, agree, checked = [], 0, 0
    for i, f in enumerate(files):
        o = ours(f)
        if not o:
            continue
        m = mea_reading(a.python, a.mea, f)
        same = {"version": m["version"] == o["version"],
                "sku": mea_token(m["sku"]) == o["token"] if o["token"] else None,
                "svn": (str(o["svn"]) == m["svn"]) if m["svn"] and o["svn"] is not None else None,
                "vcn": (str(o["vcn"]) == m["vcn"]) if m["vcn"] and o["vcn"] is not None else None}
        checked += 1
        ok = all(v is not False for v in same.values())
        agree += ok
        rows.append({"sample": i, "file": f, "ours": o, "mea": m, "agree": same})
        print("sample-%02d %-13s ours %-8s MEA %-14s %s" % (i, o["version"], o["token"] or "unknown",
                                                           m["sku"] or "-", "agree" if ok else "DIFFERENT"))
    after = {f: hashlib.sha256(open(f, "rb").read()).hexdigest() for f in files}
    unchanged = before == after
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w") as fh:
        json.dump({"checked": checked, "agree": agree, "inputs_unchanged": unchanged, "rows": rows}, fh, indent=1)
    print("%d/%d Intel ME dumps agree with ME Analyzer; inputs unchanged: %s" % (agree, checked, unchanged))
    return 0 if agree == checked and unchanged else 1


if __name__ == "__main__":
    sys.exit(main())
