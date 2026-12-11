#!/usr/bin/env python3
"""Build the self-contained offline page web/biosme_web.html from web/src/.

It inlines every local <script src="..."> that web/src/biosme.html loads,
so the result runs from file:// with no internet. The desktop toolkit
bundles the same file (desktop/biostool/biosme_web.html).

Usage: python3 web/build_web.py [output.html]
"""
import re
import shutil
import sys
from pathlib import Path

WEB = Path(__file__).resolve().parent
SRC_DIR = WEB / "src"
SRC = SRC_DIR / "biosme.html"
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else (WEB / "biosme_web.html")
DESKTOP_COPY = WEB.parent / "desktop" / "biostool" / "biosme_web.html"
TAG = re.compile(r'<script src="([^"]+)"></script>')


def inline(match):
    ref = match.group(1)
    if ref.startswith(("http://", "https://", "//")):
        return match.group(0)
    ref = ref.split("?", 1)[0]
    path = (SRC_DIR / ref).resolve()
    if SRC_DIR not in path.parents:
        raise SystemExit(f"refusing to inline outside web/src: {ref}")
    code = path.read_text(encoding="utf-8")
    if "</script" in code.lower():
        raise SystemExit(f"{ref} contains a </script> sequence; escape it before inlining")
    return f"<!-- inlined {ref} -->\n<script>\n{code}\n</script>"


def main():
    html, n = TAG.subn(inline, SRC.read_text(encoding="utf-8"))
    OUT.write_text(html, encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size:,} bytes), inlined {n} script(s)")
    if len(sys.argv) == 1:
        shutil.copyfile(OUT, DESKTOP_COPY)
        print(f"copied to {DESKTOP_COPY}")


if __name__ == "__main__":
    main()
