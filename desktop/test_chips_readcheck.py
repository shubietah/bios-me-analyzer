"""Chip lookup and programmer read checks (milestone 12, desktop/web parity for milestone 14).

Uses synthetic images only. The chip-data and chip-lookup parity checks run the browser's own
JavaScript under Node.js when it is installed, and are skipped otherwise."""
import json
import os
import shutil
import struct
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.dirname(HERE)

from biostool import chips, readcheck  # noqa: E402
from biostool.analyzer import Analysis  # noqa: E402

FAILS = []


def check(cond, msg):
    print(("ok   " if cond else "FAIL ") + msg)
    if not cond:
        FAILS.append(msg)


def rows(data):
    return [(s, n, f) for s, n, _, f in readcheck.read_check(Analysis("x.bin", data))]


def names(data):
    return [r[1] for r in rows(data)]


def descriptor(total, regions, comps=(None, None)):
    """Minimal IFD v1 image: FLMAP0 (FCBA 0x30, 1 or 2 chips, FRBA 0x40), FLCOMP, region limits."""
    d = bytearray(b"\xff" * total)
    struct.pack_into("<I", d, 0x10, 0x0FF0A55A)
    nc = 1 if comps[1] is None else 2
    struct.pack_into("<I", d, 0x14, 0x03 | ((nc - 1) << 8) | (0x04 << 16))
    dens = {512 * 1024: 0, 1 << 20: 1, 2 << 20: 2, 4 << 20: 3, 8 << 20: 4, 16 << 20: 5}
    c1 = dens[comps[0]] if comps[0] else 5
    c2 = dens[comps[1]] if comps[1] else 0
    struct.pack_into("<I", d, 0x30, c1 | (c2 << 3))
    for i in range(5):
        struct.pack_into("<I", d, 0x40 + 4 * i, 0x00007FFF)          # unused
    for i, (base, end) in regions.items():
        struct.pack_into("<I", d, 0x40 + 4 * i, ((end - 1) >> 12 << 16) | (base >> 12))
    return d


def main():
    # --- read check --------------------------------------------------------------------------
    check(names(b"\xff" * (4 << 20)) == ["Blank read"], "blank read is FAIL Blank read")
    half = bytes(range(256)) * 4096 * 2                      # 2 MB of changing data
    check(("FAIL", "Repeated data", "trim:%d" % len(half)) in rows(half * 2), "mirrored halves -> keep the first half")
    odd = bytes(range(256)) * 4000
    check(rows(odd)[0][:2] == ("FAIL", "Size"), "non-chip size is FAIL Size")
    stuck = bytes((x & 0x7F) for x in range(256)) * 16384      # bit 7 never set, 4 MB
    check(("FAIL", "Stuck bit", "reread") in rows(stuck), "a bit that is never 1 is a stuck data line")
    shifted = bytearray(bytes(range(256)) * 16384)
    struct.pack_into("<I", shifted, 0x11, 0x0FF0A55A)
    check("Shifted data" in names(bytes(shifted)), "descriptor signature at 0x11 is shifted data")
    # full one-chip image: ME + BIOS, reset vector present
    img = descriptor(8 << 20, {1: (0x400000, 0x800000), 2: (0x1000, 0x400000)}, (8 << 20, None))
    img[0x1000:0x400000] = bytes(range(256)) * ((0x400000 - 0x1000) // 256)
    img[0x400000:0x800000] = bytes(range(256)) * (0x400000 // 256)
    img[0x800000 - 16] = 0xE9
    r = rows(bytes(img))
    check(("PASS", "Reset vector", None) in r and readcheck.worst(readcheck.read_check(Analysis("x", bytes(img)))) == "PASS",
          "one-chip image: reset vector found, good read")
    # chip 1 of a two-chip board: BIOS region is on chip 2 -> WARN Chip 1 of 2, not a short read
    two = descriptor(8 << 20, {1: (0x800000, 0xC00000), 2: (0x1000, 0x800000)}, (8 << 20, 4 << 20))
    two[0x1000:0x800000] = bytes(range(256)) * ((0x800000 - 0x1000) // 256)
    R = readcheck.read_check(Analysis("chip1.bin", bytes(two)))
    nm = [x[1] for x in R]
    check("Chip 1 of 2" in nm and "Read too short" not in nm and "BIOS region empty" not in nm
          and readcheck.worst(R) == "WARN", "chip 1 of 2 is WARN Chip 1 of 2, not a bad read")
    check(("INFO", "Reset vector") in [x[:2] for x in R], "chip 1 of 2: reset vector check skipped")
    R = readcheck.read_check(Analysis("chip1pad.bin", bytes(two) + b"\xff" * 64))
    check("Chip 1 of 2" in [x[1] for x in R], "chip 1 of 2 with 64 trailing FF bytes is still chip 1")
    # truncated one-chip read is still a short read
    R = readcheck.read_check(Analysis("short.bin", bytes(img[:4 << 20])))
    check(("FAIL", "Read too short") in [x[:2] for x in R], "4 MB of an 8 MB one-chip image is FAIL Read too short")

    # --- compare reads -----------------------------------------------------------------------
    a = bytes(range(256)) * 4096
    b = bytearray(a)
    b[0x12345] ^= 0x04
    b[0x30000] ^= 0x04
    c = bytearray(a)
    c[0x50000] ^= 0x01
    res = readcheck.compare_reads([("a", a), ("b", bytes(b)), ("c", bytes(c))])
    check(not res["same"] and res["pairs"][0]["diff"] == 2 and res["pairs"][0]["first"] == 0x12345
          and res["pairs"][0]["blocks"] == 2, "compare: 2 differing bytes in 2 blocks, first at 0x12345")
    check(res["majority"] == a and res["fixed"] == 3 and res["unsure"] == 0, "majority vote of 3 reads restores the data")
    check(readcheck.compare_reads([("a", a), ("b", a)])["same"], "identical reads match")
    check(readcheck.compare_reads([("a", a), ("b", a[:-1])])["size_mismatch"], "different sizes are reported")

    # --- chip lookup -------------------------------------------------------------------------
    r = chips.chip_info("W25Q128JVSIQ")
    check(r["listed"]["part"] == "W25Q128JV" and r["volts"] == "3.3" and r["size"] == 16, "W25Q128JVSIQ -> W25Q128JV 3.3 V 16 MB")
    r = chips.chip_info("C22538")
    check(r["volts"] == "1.8" and r["size"] == 16 and "MX25U12873F" in [x["part"] for x in r["matches"]],
          "JEDEC C22538 -> Macronix 1.8 V 16 MB")
    check(chips.chip_info("EF4019")["size"] == 32 and "4-byte" in chips.text("W25Q256JV"), "32 MB chip mentions 4-byte addressing")
    check("1.8 V adapter" in chips.text("GD25LQ64C"), "1.8 V chip: use the 1.8 V adapter")

    node = shutil.which("node")
    if not node or not os.path.exists(os.path.join(ROOT, "tools", "export_chip_db.js")):
        print("skip chip data/lookup parity: needs Node.js and the repository's tools/ folder")
    else:
        tmp = os.path.join(HERE, "_chips_db_check.json")
        subprocess.run([node, os.path.join(ROOT, "tools", "export_chip_db.js"), tmp], check=True, capture_output=True)
        with open(tmp, encoding="utf-8") as f:
            fresh = json.load(f)
        os.remove(tmp)
        check(fresh == chips.db(), "chips_db.json is in sync with the web chip list (re-run tools/export_chip_db.js)")
        D = chips.db()
        qs = sorted({x["part"] for x in D["chips"]} | {x["mark"] for x in D["chips"] if x["mark"]} |
                    {x["id"] for x in D["chips"] if x["id"]} |
                    {"MX25", "W25", "W25Q64", "GD25L", "GD25LQ", "EN25", "CFEON", "MT25Q", "S25", "IS25W", "XM25QU",
                     "SST26", "AT25SL", "FM25W", "BY25Q64AL", "P25Q", "XT25Q", "A25L", "PM25LD", "F25L", "PN25",
                     "ZD25LQ", "DS25M", "W25Q64FVSSIG", "MX25L6406EM2I-12G", "GD25B127DSIG", "0xEF4017",
                     "EF 40 17", "C8-60-17", "123456", "ABCDEF", "W25Q32JWZPIQ", "MX25U6435FZNI", "XYZ", "25Q64"})
        js = subprocess.run([node, os.path.join(ROOT, "tools", "chip_lookup_parity.js")], input="\n".join(qs) + "\n",
                            capture_output=True, text=True, check=True).stdout.splitlines()
        bad = []
        for q, line in zip(qs, js):
            w = json.loads(line)
            p = chips.chip_info(q)
            mine = {"maker": p["maker"], "volts": p["volts"], "size": p["size"], "part": p["part"], "pkg": p["pkg"],
                    "note": p["note"], "family": p.get("family"), "listed": p["listed"]["part"] if p.get("listed") else None,
                    "matches": [x["part"] for x in p["matches"]]}
            if mine != w:
                bad.append((q, w, mine))
        for q, w, m in bad[:5]:
            print("   ", q, "\n     web", w, "\n     dsk", m)
        check(len(js) == len(qs) and not bad, "chip lookup: desktop = web on %d queries" % len(qs))
    print("\n%d failed" % len(FAILS) if FAILS else "\nall chip/read-check tests passed")
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
