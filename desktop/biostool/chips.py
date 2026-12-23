"""BIOS flash chip lookup and programmer guidance (desktop port of the browser's
"Chip & Programmer" and "BIOS chip list" tabs).

The chip list and the naming rules come from chips_db.json, which tools/export_chip_db.js
generates from web/src/biosme-plus/bp-chips.js and bp-bench.js, so both apps use the same data.
This is guidance only: the toolkit reads files saved by a programmer and does not drive any
programmer hardware itself.
"""
import json
import os
import re

from .util import human

_DB = None


def db():
    global _DB
    if _DB is None:
        with open(os.path.join(os.path.dirname(__file__), "chips_db.json"), encoding="utf-8") as f:
            _DB = json.load(f)
    return _DB


def _norm(x):
    return re.sub(r"[\s_\-.]", "", str(x or "").upper())


JEDEC_FULL = re.compile(r"^(?:0X)?([0-9A-F]{2})[\s:-]?([0-9A-F]{2})[\s:-]?([0-9A-F]{2})$")
JEDEC_KNOWN = re.compile(r"^(0X)?(EF|C2|C8|1C|20|01|9D|1F|85|68|5E|0B|BF)[0-9A-F]{4}$")
SIZE_RE = re.compile(r"^[A-Z]+\d{2}[A-Z]{0,3}?(05|10|20|40|80|16|32|64|128|256|512|01G|1G)")


def chip_info(q):
    """Same result as the browser's BP.chipInfo(q), as a dict (None for an empty query)."""
    q = re.sub(r"[\s_]", "", str(q or "").upper())
    if not q:
        return None
    D = db()
    r = {"query": q, "maker": "", "volts": "", "note": "", "size": None, "pkg": "", "part": "", "matches": []}
    jm = JEDEC_FULL.match(q)
    if (jm and not re.match(r"^\d{6}$", q)) or JEDEC_KNOWN.match(q):
        m = jm or re.match(r"^(..)(..)(..)$", re.sub(r"^0X", "", q))
        a, b, c = m.group(1), m.group(2), m.group(3)
        cap = int(c, 16)
        r["part"] = "JEDEC ID %s %s %s" % (a, b, c)
        r["maker"] = D["jedec_makers"].get(a, "Unknown maker (%s)" % a)
        r["volts"] = D["jedec_types"].get(a, {}).get(b, "?")
        if 0x30 <= cap <= 0x3C:
            cap -= 0x20
        if 0x10 <= cap <= 0x1C:
            r["size"] = (1 << cap) / 1048576
        hexid = (a + b + c).upper()
        r["matches"] = [x for x in D["chips"] if x["id"] == hexid]
        M = r["matches"]
        if r["volts"] == "?" and M and all(x["volts"] == M[0]["volts"] for x in M):
            r["volts"] = "1.65–3.6" if M[0]["volts"] == "wide" else M[0]["volts"]
        if r["volts"] == "?":
            r["note"] = "The voltage can't be read from this ID for sure. Read the marking on the chip, or look up the datasheet."
        r["jedec"] = True
        return r
    r["part"] = q
    nq = _norm(q)
    best = None
    for x in D["chips"]:
        p, mk = _norm(x["part"]), _norm(x["mark"])
        if (nq.startswith(p) or (len(mk) >= 6 and nq.startswith(mk))) and (best is None or len(p) > len(_norm(best["part"]))):
            best = x
    if len(nq) >= 2:
        r["matches"] = [x for x in D["chips"] if _norm(x["part"]).startswith(nq) or _norm(x["mark"]).startswith(nq)
                        or (len(nq) >= 4 and nq in _norm(x["part"]))]
    if best is None and len(r["matches"]) == 1:
        best = r["matches"][0]
    for pat, maker, v, note in D["families"]:
        if re.search(pat, q):
            r["maker"], r["volts"], r["note"] = maker, v, note
            break
    for pat, maker, fams, hint in D["maker_prefix"]:
        if re.search(pat, q):
            if not r["maker"]:
                r["maker"] = maker
            r["fam_hint"] = hint
            if not r["volts"] or r["volts"] == "?":
                f = next((f for f in fams if re.search(f[0], q)), None)
                if f:
                    r["volts"], r["family"] = f[1], f[2]
                else:
                    r["volts"] = "?"
            if r["volts"] == "?":
                r["note"] = ""
            break
    sm = SIZE_RE.match(q)
    if sm:
        r["size"] = D["size_from_mbit"][sm.group(1)]
    if best:
        r["listed"] = best
        r["maker"] = best["maker"]
        r["volts"] = "1.65–3.6" if best["volts"] == "wide" else best["volts"]
        r["size"] = best["mbit"] / 8
        r["id"] = best["id"]
        r["nc"] = best["nc"]
        if best["note"] and not r["note"]:
            r["note"] = best["note"]
    for pat, name in D["packages"]:
        if re.search(pat, q):
            r["pkg"] = name
            break
    if not r["maker"] and not r["matches"]:
        r["note"] = ("Not in the built-in list. The chip guide still applies: read the datasheet for the voltage "
                     "before you connect a programmer.")
    return r


def equivalents(chip):
    """Same size, works at the same voltage (or wide range), standard 8-pin SPI pinout."""
    return [x for x in db()["chips"] if x["mbit"] == chip["mbit"] and x is not chip
            and (x["volts"] == chip["volts"] or x["volts"] == "wide")]


def prog_settings(r):
    v18 = r["volts"] == "1.8"
    size = r.get("size")
    s = [("CH341A (black or green board)",
          "Use the 1.8 V adapter between the programmer and the clip. Without it the chip gets 3.3 V and can be damaged."
          if v18 else "Works directly at 3.3 V. Some black CH341A boards put 5 V on the data pins: check yours, or do "
          "the well-known 3.3 V fix before use."),
         ("NeoProgrammer / AsProgrammer",
          "Press Detect, check that the ID matches the chip marking, set the size to %s, then read twice and compare."
          % (human(int(size * 1048576)) if size else "the chip size") +
          (" This chip is over 16 MB: it needs 4-byte addressing. NeoProgrammer handles it; old AsProgrammer builds "
           "stop at 16 MB." if size and size > 16 else "")),
         ("flashrom", 'flashrom -p ch341a_spi -r read1.bin   then   flashrom -p ch341a_spi -r read2.bin   and compare. '
          'Add -c "<chip name>" if several chips match.'),
         ("RT809H / XGecu T48 / T56", "Choose the exact part. These programmers can set 1.8 V themselves" +
          (" (select 1.8 V)." if v18 else ".") + " Use the in-circuit (ISP) mode for chips on the board.")]
    return s


BENCH_TIPS = [
    "Remove the battery and the charger, and wait a minute, before you clip on.",
    "If the read fails or changes on every try in-circuit, the board is drawing power through the clip. Lift the "
    "chip's VCC pin, or take the chip off the board.",
    "Read at least twice and compare before you erase or write (compare-reads).",
    "Keep the original read safe. Write the repaired file, then read the chip back and compare it with the file you "
    "wrote (verify-write).",
    "Boards with two chips (for example 16 MB + 8 MB) need each chip read and written on its own (split-chips, "
    "join-chips).",
]


def _volts_label(v):
    return {"1.8": "1.8 V (use a 1.8 V adapter or programmer setting)", "3.3": "3.3 V", "?": "check the datasheet",
            "": "check the datasheet"}.get(v, v + " V")


def text(q):
    r = chip_info(q)
    if not r:
        return "Type a chip marking (W25Q128JVSIQ), the start of one (MX25U) or a JEDEC ID from Detect (EF4018)."
    L = []
    lst = r.get("listed")
    L.append("Part     : %s%s" % (lst["part"] if lst else r["part"],
                                  (" (not confirmed: check the datasheet)" if r.get("nc") else " (in the list)") if lst else ""))
    L.append("Maker    : %s" % (r["maker"] or "unknown"))
    if r.get("family") and not lst:
        L.append("Family   : %s" % r["family"])
    L.append("Voltage  : %s" % _volts_label(r["volts"]))
    if r["size"]:
        L.append("Size     : %s (%g Mbit)" % (human(int(r["size"] * 1048576)), r["size"] * 8))
    if lst and r.get("id"):
        L.append("JEDEC ID : %s" % r["id"])
    if r["pkg"]:
        L.append("Package  : %s" % r["pkg"])
    if r.get("fam_hint") and (not lst or r["volts"] == "?"):
        L.append("Note     : %s" % r["fam_hint"])
    if r["note"]:
        L.append("Note     : %s" % r["note"])
    M = [x for x in r["matches"] if x is not lst]
    if M:
        L.append("")
        L.append("%d chip(s) in the list %s:" % (len(M), "with this ID" if r.get("jedec") else "match"))
        for x in M[:60]:
            L.append("  %-16s %-30s %-8s %-9s %s" % (x["part"], x["maker"], human(int(x["mbit"] * 131072)),
                                                     "1.65–3.6 V" if x["volts"] == "wide" else x["volts"] + " V",
                                                     x["id"] or "-"))
        if len(M) > 60:
            L.append("  +%d more: type more of the part number." % (len(M) - 60))
    if lst:
        eq = equivalents(lst)
        if eq:
            L.append("")
            L.append("Can be replaced by (same size and voltage, 8-pin SPI): " + ", ".join(x["part"] for x in eq[:12]) +
                     (" +%d more" % (len(eq) - 12) if len(eq) > 12 else ""))
    L.append("")
    L.append("Programmer settings:")
    for a, b in prog_settings(r):
        L.append("  %s: %s" % (a, b))
    L.append("")
    L.append("Bench tips:")
    for t in BENCH_TIPS:
        L.append("  - " + t)
    L.append("")
    L.append("Guidance only: the toolkit reads the files your programmer saves; it does not drive programmer hardware.")
    return "\n".join(L)
