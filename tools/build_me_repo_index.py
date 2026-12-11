#!/usr/bin/env python3
"""Rebuild the ME firmware index embedded in biosme.html.

Source: ME Analyzer's public repository database (MEA.dat,
https://github.com/platomav/MEAnalyzer). Each line there is the exact file
name used in the community Intel Engine firmware repository on Win-Raid
(Major.Minor.Hotfix.Build_SKU_..._Release_Type_SHA256).

We keep only Production (PRD) stock (RGN) and extracted (EXTR) regions for
ME, CSME, TXE and CSTXE, drop the hashes, and write a compact JS block into
biosme.html between the ME_REPO_INDEX markers. No firmware is hosted here:
the page only links to the community repository archives.

Usage: python3 tools/build_me_repo_index.py path/to/MEA.dat [biosme.html] [--json out.json]
(--json also writes the same index for the desktop toolkit: biostool/me_repo_index.json)
"""
import re, sys, json

SECTIONS = {
    "Converged Security Management Engine (CSME)": "CSME",
    "Management Engine (ME)": "ME",
    "Converged Security Trusted Execution Engine (CSTXE)": "CSTXE",
    "Trusted Execution Engine (TXE)": "TXE",
}

def main():
    args = sys.argv[1:]
    jout = None
    if "--json" in args:
        k = args.index("--json")
        jout = args[k + 1]
        del args[k:k + 2]
    src = args[0]
    html = args[1] if len(args) > 1 else "biosme.html"
    rev = ""
    cur = None
    fams = {k: [] for k in SECTIONS.values()}
    for line in open(src, encoding="utf-8", errors="replace"):
        line = line.strip()
        m = re.match(r"^\*\*\* Revision (r\d+) \(([^,]+)", line)
        if m:
            rev = m.group(1) + " (" + m.group(2).strip() + ")"
            continue
        m = re.match(r"^\*\*\* (.+?) \*\*\*$", line)
        if m:
            cur = SECTIONS.get(m.group(1))
            continue
        if not cur or not re.match(r"^\d", line):
            continue
        name = re.sub(r"_[0-9A-Fa-f]{16,}$", "", line)
        parts = name.split("_")
        if "PRD" not in parts:
            continue
        typ = parts[-1]
        if typ not in ("RGN", "EXTR", "EXTR-Y", "EXTR-N"):
            continue
        # drop the redundant "PRD" token to save space
        compact = "_".join(p for p in parts if p != "PRD")
        if compact not in fams[cur]:
            fams[cur].append(compact)
    block = ("/*ME_REPO_INDEX_BEGIN*/\nconst ME_REPO_DB={rev:%s,fam:{\n%s}};\n/*ME_REPO_INDEX_END*/" % (
        json.dumps(rev),
        ",\n".join('%s:"%s"' % (k, "|".join(v)) for k, v in fams.items())))
    if jout:
        json.dump({"rev": rev, "fam": {k: v for k, v in fams.items()}}, open(jout, "w"), separators=(",", ":"))
    if html == "-":
        return
    text = open(html, encoding="utf-8").read()
    new, n = re.subn(r"/\*ME_REPO_INDEX_BEGIN\*/.*?/\*ME_REPO_INDEX_END\*/", lambda _: block, text, flags=re.S)
    if n != 1:
        sys.exit("markers not found in " + html)
    open(html, "w", encoding="utf-8").write(new)
    print("index", rev, {k: len(v) for k, v in fams.items()}, "bytes", len(block))

if __name__ == "__main__":
    main()
