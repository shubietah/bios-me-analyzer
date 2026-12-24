"""Firmware library search: exact matches and alternatives with download links.

The index is an external JSON file (me_library_index.json), so it can be replaced
without rebuilding the program. Download it from the Firmware library tab's source
(www.shubietah.com/biosme, members) and put it next to the program, or in ~/.biosme/.
Works on Python 3.8 (the last version for Windows 7).
"""
import hashlib
import json
import os
import re
import sys

INDEX_NAME = "me_library_index.json"
NOT_VERIFIED = "Not independently verified"
TYPES = ("RGN", "EXTR", "EXTR-Y", "EXTR-N", "UPD", "OPR", "REC")
_LINK = re.compile(r"^https://mega\.nz/file/[A-Za-z0-9_-]+#[A-Za-z0-9_-]+$")


def index_paths(explicit=None):
    if explicit:
        return [explicit]
    paths = [os.environ.get("BIOSME_LIBRARY")]
    here = os.path.dirname(os.path.abspath(__file__))
    if getattr(sys, "frozen", False):
        paths.append(os.path.join(os.path.dirname(sys.executable), INDEX_NAME))
    else:
        paths.append(os.path.join(os.path.dirname(here), INDEX_NAME))
    paths.append(os.path.join(os.path.expanduser("~"), ".biosme", INDEX_NAME))
    return [p for p in paths if p]


def load(explicit=None):
    """The first readable index, or an empty one. Records without a real link are dropped."""
    for path in index_paths(explicit):
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as f:
            doc = json.load(f)
        if not isinstance(doc, dict) or not isinstance(doc.get("links"), list):
            raise ValueError("not a firmware index file: " + path)
        doc["links"] = [e for e in doc["links"] if isinstance(e, dict) and _LINK.match(str(e.get("l", "")))]
        doc["path"] = path
        return doc
    if explicit:
        raise ValueError("index file not found: " + explicit)
    return {"links": [], "meta": {}, "sig": {}, "path": None}


def parse_name(name):
    tok = [t.upper() for t in re.sub(r"\.(bin|rom)$", "", str(name), flags=re.I).split("_")]
    ver = re.search(r"\d+\.\d+\.\d+\.\d+", str(name))
    plat = next((i for i, t in enumerate(tok) if t in ("H", "LP")), None)
    step = None
    if plat is not None and plat + 1 < len(tok) and re.match(r"^[A-Z]{1,3}$", tok[plat + 1]) \
            and tok[plat + 1] not in ("PRD", "PRE"):
        step = tok[plat + 1]
    return {"version": ver.group(0) if ver else None,
            "cls": next((t for t in tok if t in ("CON", "COR", "SLM")), None),
            "plat": tok[plat] if plat is not None else None, "step": step,
            "release": next((t for t in tok if t in ("PRD", "PRE", "BYP")), None),
            "type": tok[-1] if tok[-1] in TYPES else None}


def records(doc):
    out = []
    for e in doc["links"]:
        meta = doc.get("meta", {}).get(e.get("n"), {})
        p = parse_name("%s_%s_%s" % (e.get("s", ""), e.get("r", ""), e.get("t", "")))
        out.append({"entry": e, "family": re.sub(r"[\d.]+$", "", str(e.get("f", ""))) or e.get("f"),
                    "version": str(e.get("v", "")), "cls": meta.get("k") or p["cls"], "plat": meta.get("p") or p["plat"],
                    "step": p["step"], "release": e.get("r") or None, "type": e.get("t")})
    return out


def type_label(t):
    if t == "RGN":
        return "RGN - stock region"
    if str(t).startswith("EXTR"):
        return "%s - extracted, not stock" % t
    if t == "UPD":
        return "update image - not a full ME region"
    if t in ("OPR", "REC"):
        return "%s - SPS partition image, not a full region" % t
    return "component firmware - not a full ME region"


def describe(r):
    e = r["entry"]
    return "%s %s %s %s [%s] %s" % (r["family"], r["version"], e.get("s", ""), r["release"] or "",
                                    type_label(r["type"]), NOT_VERIFIED)


def _vkey(v):
    return [int(x) if x.isdigit() else 0 for x in v.split(".")]


def signature_name(data, sig):
    """Database name of a firmware, from the SHA-256 of its code manifest signature."""
    pos = 0x1C
    for _ in range(40):
        i = data.find(b"$MN2", pos)
        if i < 0:
            return None
        pos = i + 4
        for off, size in ((0x184, 0x100), (0x204, 0x180)):
            key = hashlib.sha256(data[i - 0x1C + off:i - 0x1C + off + size]).hexdigest()[:16].upper()
            if key in sig:
                return sig[key]
    return None


def detect(analysis, doc):
    me = analysis.me
    if not me or not me.version:
        return None
    major = me.version[0]
    family = str(me.family or "")
    if "SPS" in family:
        fam = "CSSPS" if major >= 4 else "SPS"
    elif "TXE" in family:
        fam = "CSTXE" if major >= 3 else "TXE"
    else:
        fam = "CSME" if major >= 11 else "ME"
    info = me.sku_info or {}
    q = {"family": fam, "version": ".".join(str(x) for x in me.version), "cls": info.get("type"),
         "plat": info.get("platform"), "step": None, "release": None, "type": None}
    data = bytes(analysis.data)
    bare = True
    if analysis.ifd is not None and analysis.ifd.valid:
        region = analysis.ifd.region("ME")
        if region:
            data, bare = data[region.base:region.end], False
    named = signature_name(data, doc.get("sig", {}))
    sources = [parse_name(named)] if named else []
    if bare:
        from_file = parse_name(os.path.basename(analysis.path))
        if from_file["version"] == q["version"]:
            sources.append(from_file)
    for src in sources:
        for key in ("cls", "plat", "step", "release"):
            q[key] = q[key] or src[key]
    try:
        fill = me.mfs_state()[1]
    except Exception:
        fill = None
    if fill is not None:
        q["type"] = "RGN" if fill < 0.02 else ("EXTR" if fill >= 0.3 else None)
    return q


def match(doc, q):
    """(exact, alternatives). Exact needs the same version and a confirmed, equal SKU."""
    line = 1 if q["family"] in ("SPS", "TXE") else 2
    same = [r for r in records(doc) if r["family"] == q["family"]
            and r["version"].split(".")[:line] == q["version"].split(".")[:line]
            and not any(q[k] and r[k] and q[k] != r[k] for k in ("cls", "plat", "step", "release"))]

    def confirmed(r):
        return bool(q["cls"] and r["cls"] == q["cls"] and (not q["plat"] or r["plat"] == q["plat"])
                    and (not q["step"] or r["step"] == q["step"]))

    same.sort(key=lambda r: (_vkey(r["version"]), r["type"] == "RGN"), reverse=True)
    exact = [r for r in same if r["version"] == q["version"] and confirmed(r)]
    return exact, [r for r in same if r not in exact]


def search(doc, text):
    words = text.lower().split()
    found = [r for r in records(doc)
             if all(w in (describe(r) + " " + str(r["entry"].get("n", ""))).lower() for w in words)]
    found.sort(key=lambda r: _vkey(r["version"]), reverse=True)
    return found
