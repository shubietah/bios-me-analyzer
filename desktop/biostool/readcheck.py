"""Programmer read quality: is this a good chip read? (desktop port of the browser's
'Is this a good read?' card in web/src/biosme-plus/bp-bench.js).

Read-only. Checks: blank read, real chip size (or a dumper header/footer), mirrored
halves/quarters (wrong chip size chosen), descriptor regions past the end of the file,
a shifted descriptor signature, stuck data lines, the x86 reset vector at the end of
the BIOS region, and empty or zero-filled BIOS blocks. Also compares 2-3 reads of the
same chip and builds a majority-vote file from 3 reads.
"""
import struct

from .util import human, hx

MB = 1048576
REAL_SIZES = [int(m * MB) for m in (0.5, 1, 2, 4, 8, 16, 32, 64, 128)]
COMBO_SIZES = [m * MB for m in (12, 24, 48)]
RESET_OPCODES = (0xE9, 0xEA, 0xEB, 0x90, 0x0F, 0xFA)
IFD_SIG = 0x0FF0A55A
AMD_EFS_OFFS = (0x0, 0x020000, 0x080000, 0x820000, 0x900000, 0xC20000, 0xE20000, 0xF20000, 0xFA0000)


def _u32(d, o):
    return struct.unpack_from("<I", d, o)[0] if 0 <= o and o + 4 <= len(d) else None


def _fill_ratio(d, s, e, pad=0xFF):
    e = min(e, len(d))
    if e <= s:
        return 0.0
    return 1.0 - d.count(pad, s, e) / (e - s)


def _is_blank(d):
    return bool(d) and d[0] in (0x00, 0xFF) and d.count(d[0]) == len(d)


def _mbit(n):
    v = n * 8 / MB
    return ("%g" % v)


def amd_efs(d):
    """Offset of the AMD Embedded Firmware Structure (55AA55AA), or -1."""
    bases = {0}
    if len(d) > 0x1000000:
        bases.add(len(d) - 0x1000000)
    if len(d) > 0x800000:
        bases.add(len(d) - 0x800000)
    for b in sorted(bases):
        for o0 in AMD_EFS_OFFS:
            o = b + o0
            if o + 0x40 <= len(d) and _u32(d, o) == 0x55AA55AA:
                return o
    return -1


def looks_like_image(s):
    if len(s) < 0x1000:
        return False
    if _u32(s, 0x10) == IFD_SIG:
        return True
    if amd_efs(s) >= 0:
        return True
    if s[len(s) - 16] in RESET_OPCODES:
        return True
    return s.find(b"_FVH", 0, min(len(s), 0x200000)) >= 0


def _is_apple(d, bios_vendor):
    if bios_vendor == "Apple EFI":
        return True
    if b"$IBIOSI$" in d or b"Apple ROM" in d or b"Apple Secure Boot" in d or b"Apple Inc." in d:
        return True
    if b"Fsys" in d and b"$SVS" in d:
        return True
    i = d.find(b"Mac-")
    while i >= 0:
        k = i + 4
        while k < len(d) and k - i < 20 and (48 <= d[k] <= 57 or 65 <= d[k] <= 70):
            k += 1
        if k - i > 8:          # "Mac-" plus more than 4 hex digits, as the browser's token scan
            return True
        i = d.find(b"Mac-", i + 1)
    return False


def device_flags(an):
    """The device facts the read checks need, computed as the browser does (deviceId)."""
    d = an.data
    ifd_ok = bool(an.ifd and an.ifd.valid)
    amd = amd_efs(d)
    ifwi = ifd_ok and not an.ifd.region("ME") and (b"$CPD" in d or _u32(d, 0) in (0x000055AA, 0x00AA55AA))
    me_file = (not ifd_ok and an.bios is None and not ifwi and amd < 0 and an.me is not None
               and getattr(an.me, "fpt_off", None) is not None and an.image_kind.startswith("Bare ME"))
    apple = _is_apple(d, an.bios.vendor if an.bios else None)
    me_ver = bool(an.me and an.me.version)
    uefi = bool(an.bios and an.bios.volumes)
    pc_bios = ifd_ok or me_ver or ifwi or amd >= 0 or apple or uefi
    return {"amd": amd >= 0, "apple": apple, "ifwi": ifwi, "me_file": me_file, "pc_bios": pc_bios}


def read_check(an):
    """List of (status, name, detail, fix). fix is None, 'reread', 'trim:<n>' or 'head:<n>'."""
    d, n, R = an.data, an.size, []

    def add(status, name, detail, fix=None):
        R.append((status, name, detail, fix))

    if not n:
        add("FAIL", "Empty file", "The file has no data.")
        return R
    dev = device_flags(an)
    if dev["me_file"]:
        add("INFO", "ME region file", "%s Intel ME region (not a full chip read), so the read-quality and "
            "flash-chip-size checks don't apply. See the ME analysis." % human(n))
        return R
    if _is_blank(d):
        add("FAIL", "Blank read", "Every byte is %s. The programmer read nothing: check the clip, the chip "
            "orientation (pin 1 dot) and the voltage, then read again." % hx(d[0], 2), "reread")
        return R
    ec_like = n <= 0x40000 and not dev["amd"] and not (an.ifd and an.ifd.valid) and an.me is None
    if ec_like:
        add("INFO", "EC firmware", "%s looks like EC / keyboard-controller firmware, not a BIOS chip read. EC chips "
            "have their own sizes, so the BIOS chip-size check doesn't apply here; the EC checks cover its size, "
            "mirrored reads and blank blocks." % human(n))
    elif n in REAL_SIZES:
        add("PASS", "Size", "%s = %s Mbit, a real chip size." % (human(n), _mbit(n)))
    elif n in COMBO_SIZES:
        add("INFO", "Size", "%s is two chips joined (for example 8 MB + 4 MB). Split it before writing "
            "(split-chips)." % human(n))
    else:
        smaller = [s for s in REAL_SIZES if s < n]
        std = max(smaller) if smaller else 0
        extra = n - std
        if std and 0 < extra <= 0x20000:
            tail_ok, head_ok = looks_like_image(d[:std]), looks_like_image(d[extra:])
            if tail_ok and not head_ok:
                add("WARN", "Size", "%s is a %s image plus a %s footer. Strip the extra %s to get a clean %s "
                    "before writing." % (human(n), human(std), human(extra), human(extra), human(std)), "trim:%d" % std)
            elif head_ok and not tail_ok:
                add("WARN", "Size", "%s is a %s header in front of a %s image. Strip the leading %s."
                    % (human(n), human(extra), human(std), human(extra)), "head:%d" % extra)
            else:
                add("WARN", "Size", "%s is %s over a standard %s: a header or footer was likely added by the "
                    "dumper. Trim to %s before writing." % (human(n), human(extra), human(std), human(std)), "trim:%d" % std)
        else:
            add("FAIL", "Size", "%s is not a real flash chip size. The read stopped early, or a header was "
                "added. Read the chip again with the right chip selected." % human(n), "reread")
    for parts in (2, 4):
        if n % parts or n < 0x20000 * parts:
            continue
        q = n // parts
        if all(d[0:q] == d[k * q:(k + 1) * q] for k in range(1, parts)):
            add("FAIL", "Repeated data", "The file is the same %s block repeated %d times. The chip is really %s "
                "(%s Mbit) and the programmer was set to a bigger chip. Keep the first %s or read again with the "
                "right chip." % (human(q), parts, human(q), _mbit(q), human(q)), "trim:%d" % q)
            break
    ifd_ok = bool(an.ifd and an.ifd.valid)
    if ifd_ok:
        ends = [r.end for r in an.ifd.regions if r.used]
        max_end = max(ends) if ends else 0
        comps = an.ifd.components()
        chip1 = (len(comps) == 2 and comps[0] and comps[1] and
                 (n == comps[0] or (comps[0] < n <= comps[0] + 0x20000 and d.count(0xFF, comps[0]) == n - comps[0])))
        if max_end > n and chip1:
            add("WARN", "Chip 1 of 2", "The flash descriptor says this board has two flash chips (chip 1 = %s, "
                "chip 2 = %s). This file is a complete read of chip 1; the regions up to %s continue on chip 2. "
                "Read chip 2 too and join the two reads (join-chips) before you analyse or repair. Write each chip "
                "back on its own." % (human(comps[0]), human(comps[1]), human(max_end)))
        elif max_end > n:
            more = (" Chips over 16 MB need 4-byte addressing: use a programmer program that supports it "
                    "(NeoProgrammer, flashrom) and read again." if n == 16 * MB else
                    " Read the whole chip again with the right size selected.")
            add("FAIL", "Read too short", "The flash descriptor maps regions up to %s but the file is %s.%s"
                % (human(max_end), human(n), more), "reread")
    else:
        for o in range(1, 0x40):
            if o != 0x10 and _u32(d, o) == IFD_SIG:
                add("FAIL", "Shifted data", "The flash descriptor signature is at %s instead of 0x10. The data is "
                    "shifted, which points to a bad clip contact or too fast a read speed." % hx(o), "reread")
                break
    # stuck data lines: a bit that is never 1, or never 0, across sampled non-FF bytes
    step = max(1, n // 4194304)
    sample = d[::step] if step > 1 else d
    data_bytes = sample.replace(b"\xff", b"")
    if len(data_bytes) > 4096:
        present = set(data_bytes)
        orv, andv = 0, 0xFF
        for c in present:
            orv |= c
            andv &= c
        low = [b for b in range(8) if not orv & (1 << b)]
        high = [b for b in range(8) if andv & (1 << b)]
        if low:
            add("FAIL", "Stuck bit", "Bit %s is never 1 in the data. One data line is stuck low: bad clip contact "
                "on the data pin, or a damaged chip." % ", ".join(map(str, low)), "reread")
        elif high:
            add("FAIL", "Stuck bit", "Bit %s is always 1 in the data. One data line is stuck high: bad clip "
                "contact, or a damaged chip." % ", ".join(map(str, high)), "reread")
        else:
            add("PASS", "Data lines", "All 8 data bits change, so no data line looks stuck.")
    # reset vector at the end of the BIOS region (top region only, PC BIOS only)
    bios_r = an.ifd.region("BIOS") if ifd_ok else None
    topmost = (not any(r.used and r.base >= bios_r.end for r in an.ifd.regions)) if (bios_r and ifd_ok) else True
    skip = dev["amd"] or dev["apple"] or dev["ifwi"] or not dev["pc_bios"] or (bios_r is not None and not topmost)
    if skip:
        if dev["ifwi"]:
            add("INFO", "Reset vector", "Apollo/Gemini Lake IFWI: the CPU is started by the CSE/TXE inside the BIOS "
                "region, not an x86 reset vector at the top of flash, so this check doesn't apply.")
        elif dev["amd"]:
            add("INFO", "Reset vector", "AMD platform: the CPU is brought up by the PSP, not a top-of-flash x86 reset "
                "vector, so an empty top here is normal and isn't a bad read.")
        elif bios_r is not None and not topmost:
            add("INFO", "Reset vector", "The BIOS region isn't the top region of this flash, so the x86 reset vector "
                "isn't at its end. Check skipped.")
    elif bios_r is not None and bios_r.end > n:
        add("INFO", "Reset vector", "The BIOS region ends at %s, past the end of this %s file, so the CPU start "
            "code isn't in it. Check skipped." % (hx(bios_r.end, 8), human(n)))
    elif ifd_ok or an.image_kind.startswith("BIOS/UEFI"):
        rv_end = bios_r.end if bios_r else n
        top = rv_end - 16
        where = "end of the BIOS region" if bios_r and bios_r.end != n else "top of the chip"
        if 0 <= top < n:
            seg = d[top:rv_end]
            if _fill_ratio(d, top, rv_end) == 0 or seg.count(0) == len(seg):
                add("FAIL", "Reset vector", "The CPU start bytes (%s, %s) are empty. The CPU starts here, so this "
                    "image cannot boot. Often a partial read or a wrong chip size." % (where, hx(top, 8)), "reread")
            elif d[top] in RESET_OPCODES:
                add("PASS", "Reset vector", "The CPU start code is present (%s)." % where)
            else:
                add("WARN", "Reset vector", "Unusual bytes at the %s (%s). Check this is a full read of a PC BIOS chip."
                    % (where, hx(d[top], 2)))
    if bios_r and bios_r.end <= n:
        fr = _fill_ratio(d, bios_r.base, bios_r.end)
        if fr < 0.02:
            add("FAIL", "BIOS region empty", "The BIOS region is %.1f%% filled. It was erased or not read." % (fr * 100),
                "reread")
        else:
            run = best = 0
            o = bios_r.base
            while o + 0x10000 <= bios_r.end:
                if all(i < n and d[i] == 0 for i in range(o, o + 0x10000, 61)):
                    run += 1
                    best = max(best, run)
                else:
                    run = 0
                o += 0x10000
            if best >= 4:
                add("WARN", "Zero-filled blocks", "%s of 00 bytes in a row inside the BIOS region. Erased chips read as "
                    "FF, so long 00 runs usually mean the chip did not answer (power or clip problem)."
                    % human(best * 0x10000), "reread")
    return R


def worst(R):
    st = [r[0] for r in R]
    return "FAIL" if "FAIL" in st else "WARN" if "WARN" in st else "PASS"


def compare_reads(reads):
    """reads: list of (name, bytes), 2 or 3 of them. Same result shape as the browser's compareReads."""
    n = len(reads[0][1])
    out = {"same": True, "size_mismatch": False, "pairs": [], "bits": [0] * 8, "majority": None}
    if any(len(b) != n for _, b in reads):
        out["same"], out["size_mismatch"] = False, True
        return out
    a = reads[0][1]
    for name, b in reads[1:]:
        if a == b:
            out["pairs"].append({"a": reads[0][0], "b": name, "diff": 0, "first": -1, "last": -1, "blocks": 0})
            continue
        out["same"] = False
        diff, first, last, blk = 0, -1, -1, set()
        for i in range(0, n, 0x10000):          # skip identical 64 KB blocks fast
            ca, cb = a[i:i + 0x10000], b[i:i + 0x10000]
            if ca == cb:
                continue
            for j in range(len(ca)):
                if ca[j] != cb[j]:
                    k = i + j
                    diff += 1
                    if first < 0:
                        first = k
                    last = k
                    blk.add(k >> 16)
                    x = ca[j] ^ cb[j]
                    for t in range(8):
                        if x & (1 << t):
                            out["bits"][t] += 1
        out["pairs"].append({"a": reads[0][0], "b": name, "diff": diff, "first": first, "last": last, "blocks": len(blk)})
    if len(reads) >= 3 and not out["same"]:
        b, c = reads[1][1], reads[2][1]
        m = bytearray(a)
        fixed = unsure = 0
        for i in range(0, n, 0x10000):
            if a[i:i + 0x10000] == b[i:i + 0x10000] == c[i:i + 0x10000]:
                continue
            for k in range(i, min(n, i + 0x10000)):
                x, y, z = a[k], b[k], c[k]
                if x == y == z:
                    continue
                fixed += 1
                if x == y or x == z:
                    m[k] = x
                elif y == z:
                    m[k] = y
                else:
                    unsure += 1
        out["majority"], out["fixed"], out["unsure"] = bytes(m), fixed, unsure
    elif len(reads) >= 3:
        out["majority"], out["fixed"], out["unsure"] = bytes(a), 0, 0
    return out


def compare_text(reads, r):
    L = []
    if r["size_mismatch"]:
        L.append("The files are different sizes (%s). Read with the same chip setting each time."
                 % ", ".join("%s %s" % (nm, human(len(b))) for nm, b in reads))
        return "\n".join(L)
    for p in r["pairs"]:
        if p["diff"]:
            L.append("  %s: %d bytes differ in %d block(s) of 64 KB, first at %s" % (p["b"], p["diff"], p["blocks"], hx(p["first"], 8)))
        else:
            L.append("  %s: IDENTICAL" % p["b"])
    if r["same"]:
        L.append("READS MATCH: the reads are identical, so the read is stable.")
    else:
        msg = "READS DIFFER: do not write or repair from these files yet."
        tot = sum(r["bits"])
        if tot:
            tb = max(range(8), key=lambda t: r["bits"][t])
            if r["bits"][tb] / tot > 0.7:
                msg += " Most changed bits are bit %d, which points to one bad data contact on the clip." % tb
        L.append(msg)
        if r.get("majority") is not None:
            L.append("3 reads: a majority-vote file takes each byte that at least 2 reads agree on "
                     "(%d bytes differed, %d had no majority)." % (r["fixed"], r["unsure"]))
            if r["unsure"]:
                L.append("Some bytes had no majority: read again instead if you can.")
    return "\n".join(L)


VERDICT = {"PASS": "GOOD READ", "WARN": "CHECK", "FAIL": "BAD READ"}


def text_section(an):
    R = read_check(an)
    w = worst(R)
    L = ["", "IS THIS A GOOD PROGRAMMER READ?  %s" % VERDICT[w], "-" * 64]
    for st, name, detail, _fix in R:
        L.append("[%-4s] %-22s %s" % (st, name, detail))
    if w != "PASS":
        L.append("Before writing anything: read the chip 2 or 3 times and compare the reads (compare-reads).")
    return L
