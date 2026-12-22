"""Embedded controller (EC/KBC) firmware check, desktop side of web/src/ec_decoder.js.

Same rules as the browser decoder so both give the same verdict:
- chip family: ITE (signature A5.. 85 12 5A 5A AA), Nuvoton NPCX header, Microchip MEC boot
  header (PHCM/CSMS), ENE by text, plain 8051 by its start jump
- file checks: empty/blank, mirrored read, size, used data, empty boot block, zero or pattern
  blocks, stuck data bit, randomness, family structure (ITE signature, 8051 start jump)
- a BIOS chip saved under an EC name is reported as such, without EC checks

A file check cannot prove the EC will run on the board; it catches bad reads, erased or wrong
files and damaged data. Nothing here writes to an EC.
"""
import math
import re

KB = 1024
LEVELS = {-1: "INFO", 0: "PASS", 1: "WARN", 2: "FAIL"}

TEXT = {
    "r_empty": "The file is empty or too small to be an EC firmware ({0}).",
    "r_blank": "The whole file is {0}: the chip is erased or the read failed.",
    "r_boot_blank": "The first 4 KB (where the EC starts) is empty. The EC cannot start from this file.",
    "r_size_ok": "Size {0} is a normal EC size{1}.",
    "r_size_odd": "Size {0} is not a normal EC size. The read may be cut short or the file is not a plain EC dump.",
    "r_size_small": "Size {0} is smaller than this chip family normally uses ({1}). The file may be cut short.",
    "r_truncated": "The data runs right up to the last byte with no empty space at the end. Combined with the size, the file looks cut short.",
    "r_mirror": "The second half is an exact copy of the first half. It was read with the wrong chip size; the real firmware is the first {0}.",
    "r_mirror4": "The file is the same block repeated {0} times. It was read with the wrong chip size.",
    "r_used": "{0}% of the file holds data, the rest is empty (normal for EC firmware).",
    "r_used_low": "Only {0}% of the file holds data. That is very little for an EC firmware; it may be partly erased.",
    "r_zero_blocks": "{0} of {1} blocks (4 KB) are all 00. A bad programmer contact often reads as 00.",
    "r_stuck": "Data bit D{0} is always {1} in every byte. That points to a bad clip contact or a damaged chip, not a real firmware.",
    "r_pattern": "{0} blocks are filled with a repeating pattern ({1}). That is a typical bad read.",
    "r_entropy": "The data looks random (entropy {0} bits/byte). The file is encrypted, compressed or garbage.",
    "r_sig_ok": "ITE signature found at {0}.",
    "r_sig_missing": "Looks like ITE firmware but the ITE signature (A5 A5 ... 85 12 5A 5A) is missing. ITE ECs will not start without it.",
    "r_sig_bad": "ITE signature at {0} is damaged.",
    "r_reset_ok": "The 8051 start jump at 0x0000 points to {0}, which holds code.",
    "r_reset_bad": "The 8051 start jump at 0x0000 is missing or points to empty space ({0}). The EC will not start.",
    "r_npcx_ok": "Nuvoton firmware header found at {0}.",
    "r_mec_ok": "Microchip MEC boot header ({1}) found at {0}.",
    "r_ver": "Version string: {0}",
    "r_nover": "No version string found. Not always a problem, but it makes it hard to confirm the file.",
    "r_chip_unknown": "The EC chip family could not be recognised from the file.",
    "r_bios_chip": "A UEFI firmware volume starts at {0}, so this file is a BIOS flash chip (for example the second chip of a two-chip board), not EC firmware. Check it in the BIOS analysis instead.",
    "r_nocksum": "This EC format has no checksum that can be checked from the file, so the result is based on the signature and the structure.",
    "r_ffhole": "{0} empty 4 KB blocks sit in the middle of the code area. Can be normal, but a big hole may be an incomplete write.",
}

FAMILY_NAMES = {
    "ite": "ITE (8051)",
    "ene": "ENE (8051)",
    "npce": "Nuvoton / Winbond (NPCE/NPCX)",
    "mec": "Microchip / SMSC (MEC)",
    "8051": "8051-based EC (ENE or ITE, no signature found)",
}
SHORT_NAMES = {"ite": "ITE", "ene": "ENE", "npce": "Nuvoton", "mec": "Microchip MEC",
               "8051": "8051, no signature"}
FAM_SIZES = {"ite": [64, 128, 256], "ene": [64, 128], "npce": [128, 256, 512],
             "mec": [128, 256, 320, 512], "8051": [64, 128]}
STD = {k * KB for k in (32, 64, 96, 128, 192, 256, 320, 384, 512, 1024)}
ITE_SIG = bytes([0x85, 0x12, 0x5A, 0x5A, 0xAA])
NPCX = bytes([0x5E, 0x4D, 0x3B, 0x2A])

RX = {
    "ver": re.compile(r"(^|[^A-Za-z])(v|ver|version|rev|fw|ec)[\s:._-]*\d|^\d{1,3}\.\d{1,3}([._]\d{1,4}){0,2}[A-Za-z]?$"
                      r"|\b[0-9A-Z]{4}\d\d[A-Z]?WW\b|\b[0-9A-Z]{2,4}HT\d\d[A-Z]{1,2}\b|\bF\.\d{2}\b|\b\d{2}\.\d{2}\.\d{2}\b", re.I),
    "board": re.compile(r"\b(LA-[A-Z0-9]{4,5}P?|NM-[A-Z]\d{3}|DA0[A-Z0-9]{5,}|DAZ[A-Z0-9]{4,}|6050A\d{5,}|448\.[0-9A-Z]{4,}"
                        r"|H000\d+|BA92-\d+|[A-Z]{2,4}\d{2,4}[A-Z]{0,2}\s?(MB|M/B))\b|project|board|model|platform", re.I),
    "vendor": re.compile(r"copyright|\(c\)|compal|quanta|wistron|inventec|pegatron|foxconn|lenovo|hewlett|\bhp\b|dell|asus|acer"
                         r"|msi|clevo|toshiba|samsung|ite tech|\bITE\b|\bENE\b|nuvoton|winbond|microchip|smsc|insyde|phoenix", re.I),
    "date": re.compile(r"(20\d\d[/.-][01]\d[/.-][0-3]\d)|([01]?\d/[0-3]?\d/(20)?\d\d)"
                       r"|((Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+[0-3]?\d,?\s+20\d\d)", re.I),
}
CHIP_RX = re.compile(r"\b(IT8\d{3}[A-Z]?|IT5\d{3}[A-Z]?|KB9\d{2,3}[A-Z]?|KB3\d{3}|NPC[EX]\d{3}[A-Z]?|WPC[E]?\d{3}[A-Z]?|MEC\d{4}[A-Z]?|MEC\d{3})\b")


def human(n):
    if n >= 1048576 and n % 1048576 == 0:
        return "%d MB" % (n // 1048576)
    if n >= 1024 and n % 1024 == 0:
        return "%d KB" % (n // 1024)
    if n >= 1024:
        return "%.1f KB" % (n / 1024)
    return "%d B" % n


def hx(v, width):
    return "0x%0*X" % (width, v)


def _all_same(d, s, e, v):
    seg = d[s:e]
    return seg.count(v) == len(seg)


def _strings(d, minimum=5, cap=3000):
    out = []
    for m in re.finditer(rb"[\x20-\x7e]{%d,}" % minimum, d):
        out.append((m.start(), m.group()[:120].decode("latin-1")))
        if len(out) >= cap:
            break
    return out


def _meaningful(t):
    t = t.strip()
    if len(t) < 5 or re.fullmatch(r"(.)\1+", t):
        return False
    junk = len(re.findall(r"[^A-Za-z0-9 ._:/()\-,]", t))
    if junk > max(1, len(t) * 0.08):
        return False
    if len(re.findall(r"[A-Za-z0-9]", t)) < len(t) * 0.6:
        return False
    return bool(re.findall(r"[A-Za-z]{3,}|\d+\.\d+|[A-Z]{2,}\d|\d{4}", t))


def classify_strings(strs):
    groups = {"ver": [], "board": [], "vendor": [], "date": [], "other": []}
    for off, text in strs:
        t = re.sub(r"^[^A-Za-z0-9]+", "", text).strip()
        if not _meaningful(t):
            continue
        kind = "other"
        for k in ("ver", "board", "date", "vendor"):
            if RX[k].search(t):
                kind = k
                break
        groups[kind].append((off, t))
    return groups


def find_ite_sig(d, start=0, end=None):
    """Offset of the ITE signature: an A5 run (6+) followed by 85 12 5A 5A AA, directly or
    after one chip-specific byte (94 on IT8987E and IT8995 dumps)."""
    end = len(d) if end is None else min(end, len(d))

    def run(k):
        a = 0
        while k >= 0 and a < 8 and d[k] == 0xA5:
            a += 1
            k -= 1
        return a

    p = start
    while True:
        i = d.find(ITE_SIG, p, end)
        if i < 0:
            return -1
        a = run(i - 1)
        if a >= 6:
            return i - a
        if i >= 1 and d[i - 1] != 0xA5:
            a = run(i - 2)
            if a >= 6:
                return i - 1 - a
        p = i + 1


def find_ite_sig_loose(d, end):
    # same window as the browser: a run starting before min(end, size) - 8
    return d.find(b"\xa5" * 6, 0, max(0, min(end, len(d)) - 3))


def start_jump(d):
    """Target of the 8051 start jump at 0x0000 (LJMP, SJMP or AJMP), or -1."""
    if len(d) < 3:
        return -1
    op = d[0]
    if op == 0x02:
        return (d[1] << 8) | d[2]
    if op == 0x80:
        rel = d[1] - 256 if d[1] >= 128 else d[1]
        return 2 + rel
    if op & 0x1F == 0x01:
        return ((op >> 5) << 8) | d[1]
    return -1


def detect(d, strs):
    txt = "\n".join(t for _, t in strs)
    lim = min(len(d), 0x10000)
    ite = find_ite_sig(d, 0, lim)
    npcx = d.find(NPCX, 0, lim)
    mec, mec_tag = -1, ""
    for tag in (b"PHCM", b"CSMS"):
        i = d.find(tag, 0, lim)
        if i >= 0:
            mec, mec_tag = i, tag.decode()
            break
    m = CHIP_RX.search(txt)
    chip = m.group(1) if m else ""
    sj = start_jump(d)
    s8051 = len(d) > 3 and 2 < sj < len(d)
    fam, conf = None, "lo"
    if ite >= 0:
        fam, conf = "ite", "hi"
    elif npcx >= 0 or re.search(r"\bNPC[EX]|\bWPCE|nuvoton|winbond", txt, re.I):
        fam, conf = "npce", "hi" if npcx >= 0 else "med"
    elif mec >= 0 or re.search(r"\bMEC\d{3,4}|\bSMSC\b|microchip", txt, re.I):
        fam, conf = "mec", "hi" if mec >= 0 else "med"
    elif re.search(r"\bKB9\d{2,3}|\bKB3\d{3}|\bENE\b", txt):
        fam, conf = "ene", "hi" if s8051 else "med"
    elif re.search(r"\bIT8\d{3}|\bIT5\d{3}|ITE Tech", txt, re.I):
        fam, conf = "ite", "med"
    elif s8051:
        fam, conf = "8051", "lo"
    if chip and chip.startswith("KB") and fam == "8051":
        fam, conf = "ene", "med"
    return {"fam": fam, "conf": conf, "chip": chip, "ite": ite, "npcx": npcx, "mec": mec,
            "mec_tag": mec_tag, "s8051": s8051}


def _entropy(data):
    if not data:
        return 0.0
    counts = [0] * 256
    for c in data:
        counts[c] += 1
    n = len(data)
    return -sum((c / n) * math.log2(c / n) for c in counts if c)


def analyze_ec(data):
    """Check an EC dump. Returns a dict with level (0 good, 1 suspicious, 2 corrupted),
    family, chip, confidence and reasons [(level, key, message)]."""
    d = bytes(data)
    A = {"size": len(d), "level": 0, "reasons": [], "det": {"fam": None, "conf": "lo", "chip": ""},
         "groups": classify_strings([]), "logical": len(d), "bios_chip": None}

    def R(lvl, key, *a):
        A["reasons"].append((lvl, key, TEXT[key].format(*a)))
        if lvl > A["level"]:
            A["level"] = lvl

    if len(d) < 4 * KB:
        R(2, "r_empty", human(len(d)))
        return _finish(A)
    if d.count(0xFF) == len(d):
        R(2, "r_blank", "FF")
    elif d.count(0) == len(d):
        R(2, "r_blank", "00")
    if A["level"] == 2:
        return _finish(A)
    strs = _strings(d)
    det = A["det"] = detect(d, strs)
    logical = len(d)
    for rep in (4, 2):
        if len(d) % rep:
            continue
        n = len(d) // rep
        if n >= 16 * KB and all(d[0:n] == d[r * n:(r + 1) * n] for r in range(1, rep)):
            logical = n
            if rep == 2:
                R(1, "r_mirror", human(n))
            else:
                R(1, "r_mirror4", str(rep))
            break
    v = d[:logical]
    if logical != len(d):
        strs = [s for s in strs if s[0] < logical]
    A["groups"] = classify_strings(strs)
    A["logical"] = logical
    # a BIOS chip saved under an EC name: UEFI firmware volume header (_FVH at +0x28 of a 4 KB block)
    for o in range(0, len(v) - 0x2B, 0x1000):
        if v[o + 0x28:o + 0x2C] == b"_FVH":
            A["bios_chip"] = o
            R(1, "r_bios_chip", hx(o, 4))
            return _finish(A)
    fs = FAM_SIZES.get(det["fam"], [])
    if logical in STD:
        extra = ""
        if fs and logical // KB in fs and det["fam"] != "8051":
            extra = " (" + FAMILY_NAMES[det["fam"]].split(" (")[0] + ")"
        R(0, "r_size_ok", human(logical), extra)
    else:
        R(1, "r_size_odd", human(logical))
    if fs and logical < min(fs) * KB:
        R(1, "r_size_small", human(logical), " / ".join("%d KB" % x for x in fs))
    used = len(v) - v.count(0xFF)
    last = len(v.rstrip(b"\xff")) - 1
    A["used"], A["last_data"] = used, last
    pct = int(math.floor(100.0 * used / len(v) + 0.5))
    if pct < 3:
        R(2, "r_used_low", str(pct))
    elif pct < 8:
        R(1, "r_used_low", str(pct))
    else:
        R(-1, "r_used", str(pct))
    if logical not in STD and last >= len(v) - 16:
        R(1, "r_truncated")
    if _all_same(v, 0, 4 * KB, 0xFF) or _all_same(v, 0, 4 * KB, 0x00):
        if det["fam"] not in ("mec", "npce"):
            R(2, "r_boot_blank")
    nb = len(v) // (4 * KB)
    zero = pat = 0
    pat_ex = ""
    blocks = []
    for b in range(nb):
        s, e = b * 4 * KB, (b + 1) * 4 * KB
        k = "code"
        if _all_same(v, s, e, 0xFF):
            k = "ff"
        elif _all_same(v, s, e, 0x00):
            k = "00"
        else:
            for L in (1, 2, 4, 8, 16):
                if v[s + L:e] == v[s:e - L]:
                    k = "pat"
                    if not pat_ex:
                        pat_ex = " ".join("%02X" % x for x in v[s:s + min(L, 4)]) + (" ..." if L > 4 else "")
                    break
        blocks.append(k)
        zero += k == "00"
        pat += k == "pat"
    codes = [i for i, k in enumerate(blocks) if k == "code"]
    ff_mid = sum(1 for b in range(codes[0], codes[-1] + 1) if blocks[b] == "ff") if codes else 0
    A["blocks"] = blocks
    if zero > nb * 0.25:
        R(1, "r_zero_blocks", str(zero), str(nb))
    if pat > 0:
        R(2 if pat > 2 else 1, "r_pattern", str(pat), pat_ex)
    span = (codes[-1] - codes[0]) if codes else -1
    if ff_mid > max(4, span * 0.35):
        R(1, "r_ffhole", str(ff_mid))
    data_bytes = bytes(c for c in v if c not in (0x00, 0xFF))
    if len(data_bytes) > 2000:
        for bit in range(8):
            ones = sum(1 for c in data_bytes if c & (1 << bit))
            if ones == 0:
                R(2, "r_stuck", str(bit), "0")
                break
            if ones == len(data_bytes):
                R(2, "r_stuck", str(bit), "1")
                break
    nz = bytes(c for c in v if c != 0xFF)
    e = _entropy(nz) if len(nz) > 4096 else 0.0
    A["entropy"] = e
    if e > 7.85:
        R(1 if det["fam"] == "mec" else 2, "r_entropy", "%.2f" % e)
    if det["fam"] == "ite":
        if det["ite"] >= 0:
            R(0, "r_sig_ok", hx(det["ite"], 4))
        else:
            loose = find_ite_sig_loose(v, 4 * KB)
            if loose >= 0:
                R(2, "r_sig_bad", hx(loose, 4))
            else:
                R(2, "r_sig_missing")
    if det["fam"] in ("ite", "ene", "8051"):
        tgt = start_jump(v)
        ok = (2 < tgt < len(v) and not _all_same(v, tgt, min(len(v), tgt + 16), 0xFF)
              and not _all_same(v, tgt, min(len(v), tgt + 16), 0x00))
        if ok:
            R(0, "r_reset_ok", hx(tgt, 4))
        else:
            R(2, "r_reset_bad", hx(tgt, 4) if tgt >= 0 else "0x%02X 0x%02X 0x%02X" % (v[0], v[1], v[2]))
    if det["fam"] == "npce" and det["npcx"] >= 0:
        R(0, "r_npcx_ok", hx(det["npcx"], 4))
    if det["fam"] == "mec" and det["mec"] >= 0:
        R(0, "r_mec_ok", hx(det["mec"], 4), det["mec_tag"])
    if not det["fam"]:
        R(1, "r_chip_unknown")
    if A["groups"]["ver"]:
        R(-1, "r_ver", " · ".join(t for _, t in A["groups"]["ver"][:3]))
    else:
        R(1, "r_nover")
    if det["fam"]:
        R(-1, "r_nocksum")
    return _finish(A)


def _finish(A):
    det = A["det"]
    A["family"] = det.get("fam")
    A["family_name"] = FAMILY_NAMES.get(det.get("fam"), "unknown")
    A["short_name"] = SHORT_NAMES.get(det.get("fam"), "unknown")
    A["chip"] = det.get("chip", "")
    A["confidence"] = det.get("conf", "lo")
    A["verdict"] = ("GOOD", "SUSPICIOUS", "CORRUPTED")[max(0, A["level"])]
    return A


def looks_like_ec(data):
    """True when a raw image without descriptor, BIOS volume or ME looks like EC firmware."""
    if not 4 * KB <= len(data) <= 1024 * KB:
        return False
    A = analyze_ec(data)
    return A["family"] is not None and A["bios_chip"] is None
