"""Intel ME / CSME structure details read from the firmware itself.

Everything here is read-only and bounds-checked. Field layouts follow the
public format notes used by ME Analyzer (BSD-2-Clause, platomav/MEAnalyzer)
and coreboot's ifwitool; no code is copied from either project. Values that
are absent or not documented stay ``None`` ("unknown") instead of being
guessed from region size or file names.

Covered:
  * Pre-CSE ME 2-10 ``$SKU`` attributes (1.5MB / 5MB / Slim / Ignition).
  * CSE layout table (IFWI 1.6 / 1.7) used by CSME 12 and later, its
    Boot Partition Descriptor Tables (BPDT, S-BPDT) and their entries.
  * Code Partition Directories ($CPD) and the CSE manifest ($MN2) header:
    version, SVN, date, key size, extensions 0x03 (partition info, VCN),
    0x0C (firmware SKU: CON/COR/SLM, platform H/LP) and 0x0F (VCN, ARB SVN).
"""
import binascii
import re
import struct

BPDT_TYPES = {
    0: "SMIP", 1: "RBEP", 2: "FTPR", 3: "UCOD", 4: "IBBP", 5: "S-BPDT", 6: "OBBP",
    7: "NFTP", 8: "ISHC", 9: "DLMP", 10: "UEPB", 11: "UTOK", 12: "UFS PHY",
    13: "UFS GPP LUN", 14: "PMCP", 15: "IUNP", 16: "NVMC", 17: "UEP", 18: "WCOD",
    19: "LOCL", 20: "OEMP", 21: "FITC", 22: "PAVP", 23: "IOMP", 24: "xPHY",
    25: "TBTP", 26: "PLTS", 31: "DPHY", 32: "PCHC", 33: "ISIF", 34: "ISIC",
    35: "HBMI", 36: "OMSM", 37: "GTGP", 38: "MDFI", 39: "PUNP", 40: "PHYP",
    41: "SAMF", 42: "PPHY", 43: "GBST", 44: "TCCP", 45: "PSEP",
}
BPDT_SIGS = (0x000055AA, 0x00AA55AA)  # green (boot) / yellow (recovery)

CSE_SKU_TYPES = {0: "COR", 1: "CON", 2: "SLM", 3: "SVR", 5: "CHR"}
CSE_SKU_NAMES = {"COR": "Corporate", "CON": "Consumer", "SLM": "Slim", "SVR": "Server", "CHR": "Chrome"}
# Extension 0x0C capability bits that name the PCH platform family.
CAP_BIT_H, CAP_BIT_LP = 8, 9

ME6_SKU = {0x701C0000: "1.5MB",
           0x77DCEE00: "5MB_MB", 0x77FCEE00: "5MB_MB", 0xF7FEFE00: "5MB_MB",
           0x77DC6E00: "5MB_DT", 0x77FC6E00: "5MB_DT", 0xF7FE7E00: "5MB_DT"}


def _u16(b, o):
    return struct.unpack_from("<H", b, o)[0]


def _u32(b, o):
    return struct.unpack_from("<I", b, o)[0]


def _u64(b, o):
    return struct.unpack_from("<Q", b, o)[0]


def _in(b, o, n):
    return 0 <= o and n >= 0 and o + n <= len(b)


# ----------------------------------------------------------------------
# Pre-CSE ME 2-10
# ----------------------------------------------------------------------
def pre_cse_sku(blob, major):
    """Decode the ``$SKU`` attribute block of ME 2-10 firmware.

    Returns a dict ``{"token", "label", "raw", "source", "offset"}``; token
    is ``None`` when the value is not one of the documented encodings.
    """
    m = re.search(rb"\$SKU[\x03\x04]\x00\x00\x00", bytes(blob))
    if not m or not _in(blob, m.start(), 0x10):
        return None
    o = m.start()
    out = {"source": "$SKU", "offset": o, "token": None, "label": None}
    if 2 <= major <= 6:
        raw = int.from_bytes(bytes(blob[o + 8:o + 12]), "big")
        out["raw"] = "0x%08X" % raw
        if major == 6:
            if raw == 0:
                out.update(token="IGN", label="Ignition")
            elif raw in ME6_SKU:
                tok = ME6_SKU[raw]
                out.update(token=tok, label={"1.5MB": "1.5MB (Consumer)", "5MB_MB": "5MB Mobile (AMT)",
                                             "5MB_DT": "5MB Desktop (AMT)"}[tok])
        return out
    raw = int.from_bytes(bytes(blob[o + 8:o + 16]), "big")
    out["raw"] = "0x%016X" % raw
    slim = (raw >> 39) & 1
    sku_type = (raw >> 28) & 7
    sku_size = (raw >> 24) & 0xF
    out.update(sku_type_bits=sku_type, sku_size_bits=sku_size, slim_bit=slim)
    if major == 7 and slim:
        out.update(token="SLM", label="Slim")
    elif major in (7, 8):
        if sku_size == 3:
            out.update(token="1.5MB", label="1.5MB (Consumer)")
        elif sku_size == 10:
            out.update(token="5MB", label="5MB (Corporate / AMT)")
    elif major in (9, 10):
        tok = {0: "5MB", 1: "1.5MB", 2: "SLM"}.get(sku_type)
        if tok:
            out.update(token=tok, label={"5MB": "5MB (Corporate / AMT)", "1.5MB": "1.5MB (Consumer)",
                                         "SLM": "Slim"}[tok])
    return out


def pre_cse_numbers(blob, man_off, major):
    """SVN / VCN fields of a pre-CSE $MN2 header (offset of '$MN2' tag)."""
    hdr = man_off - 0x1C
    if not _in(blob, hdr, 0x38):
        return {}
    out = {}
    if major >= 9:
        out["svn"] = _u32(blob, hdr + 0x2C)
    elif major == 8:
        out["svn"] = _u32(blob, hdr + 0x30)
    if 8 <= major <= 10:
        out["vcn"] = _u32(blob, hdr + 0x34)
    return out


# ----------------------------------------------------------------------
# CSE layout table / BPDT
# ----------------------------------------------------------------------
def parse_layout_table(region):
    """Parse a CSE layout table at the start of a CSME 12+ ME region.

    The table has no signature, so it is accepted only when Boot Partition 1
    starts with a BPDT and the rest of the first 4 KB is 0xFF padding (the
    same structural test ME Analyzer applies)."""
    d = region
    if not _in(d, 0, 0x1000):
        return None
    for ver, hdr_len in (("1.6", 0x48), ("1.7", 0x58)):
        if ver == "1.6":
            ptrs = struct.unpack_from("<12I", d, 0x10)
        else:
            ptrs = struct.unpack_from("<12I", d, 0x18)
        data = ptrs[0:2]
        bps = [ptrs[2 + 2 * i:4 + 2 * i] for i in range(5)]
        bp1 = bps[0][0]
        if bytes(d[hdr_len:0x1000]).count(0xFF) != 0x1000 - hdr_len:
            continue
        if not (bp1 and _in(d, bp1, 4) and _u32(d, bp1) in BPDT_SIGS):
            continue
        lt = {"version": ver, "data": tuple(data), "bp": [tuple(b) for b in bps]}
        if ver == "1.7":
            size = _u16(d, 0x10)
            lt.update(size=size, flags=d[0x12], checksum=_u32(d, 0x14))
            blob = bytes(d[0x10:0x14]) + b"\x00" * 4 + bytes(d[0x18:0x10 + size]) if size in (0x40, 0x48) else b""
            lt["checksum_calc"] = binascii.crc32(blob) & 0xFFFFFFFF if blob else None
            lt["checksum_ok"] = (lt["checksum_calc"] == lt["checksum"]) if blob else None
        else:
            # IFWI 1.6 stores a fixed value here; it is not a usable integrity check.
            lt.update(checksum=_u64(d, 0x40), checksum_calc=None, checksum_ok=None)
        data_off, data_size = lt["data"]
        lt["fpt_found"] = bool(data_off) and _in(d, data_off, 4) and bytes(d[data_off:data_off + 4]) == b"$FPT"
        lt["bounds_ok"] = all((not o and not s) or (s and o + s <= len(d)) for o, s in lt["bp"]) and \
            (not data_size or data_off + data_size <= len(d))
        return lt
    return None


def parse_bpdt(region, off, limit=None, depth=0):
    """Parse a BPDT (and its S-BPDT) at ``off``; entry offsets are made absolute."""
    d = region
    limit = len(d) if limit is None else min(limit, len(d))
    out = {"offset": off, "entries": [], "errors": []}
    if not _in(d, off, 0x18) or _u32(d, off) not in BPDT_SIGS:
        out["errors"].append("BPDT signature not found at 0x%X" % off)
        return out
    count = _u16(d, off + 4)
    ver = d[off + 6]
    out.update(signature="green" if _u32(d, off) == 0x000055AA else "yellow", count=count,
               bpdt_version=ver, fit=struct.unpack_from("<4H", d, off + 0x10))
    if count > 64 or not _in(d, off + 0x18, count * 12):
        out["errors"].append("BPDT claims %d entries, past the region" % count)
        return out
    for i in range(count):
        e = off + 0x18 + i * 12
        typ = _u16(d, e)
        rel, size = _u32(d, e + 4), _u32(d, e + 8)
        name = BPDT_TYPES.get(typ, "TYPE%d" % typ)
        ent = {"type": typ, "name": name, "offset": off + rel if size else 0, "size": size,
               "valid": bool(size and rel)}
        if ent["valid"] and ent["offset"] + size > limit:
            ent["valid"] = False
            out["errors"].append("BPDT entry %s 0x%X+0x%X runs past its boot partition" % (name, ent["offset"], size))
        out["entries"].append(ent)
        if name == "S-BPDT" and ent["valid"] and depth == 0:
            sub = parse_bpdt(d, ent["offset"], ent["offset"] + size, depth=1)
            out["entries"].extend(sub["entries"])
            out["errors"].extend(sub["errors"])
    return out


# ----------------------------------------------------------------------
# $CPD and CSE manifest
# ----------------------------------------------------------------------
def parse_cpd(blob, off):
    """Return (partition_name, {entry_name: (offset_from_cpd, length)}) or (None, {})."""
    if not _in(blob, off, 0x10) or bytes(blob[off:off + 4]) != b"$CPD":
        return None, {}
    n = _u32(blob, off + 4)
    hver = blob[off + 8]
    hlen = blob[off + 10] or 0x10
    if hver == 2 and hlen < 0x14:
        hlen = 0x14
    pname = bytes(blob[off + (0x10 if hver == 2 else 0xC):off + (0x14 if hver == 2 else 0x10)])
    entries = {}
    if n > 512:
        return None, {}
    for i in range(n):
        e = off + hlen + i * 0x18
        if not _in(blob, e, 0x18):
            break
        nm = bytes(blob[e:e + 12]).split(b"\x00")[0].decode("ascii", "replace")
        entries[nm] = (_u32(blob, e + 12) & 0x1FFFFFF, _u32(blob, e + 16))
    return pname.rstrip(b"\x00").decode("ascii", "replace"), entries


def parse_manifest(blob, mo):
    """Parse a CSE manifest header at ``mo`` (start of the header, '$MN2' at +0x1C)."""
    if not _in(blob, mo, 0x80) or bytes(blob[mo + 0x1C:mo + 0x20]) != b"$MN2":
        return None
    hdr_len = _u32(blob, mo + 4) * 4
    size = _u32(blob, mo + 0x18) * 4
    key_dw = _u32(blob, mo + 0x78)
    out = {"offset": mo, "version": struct.unpack_from("<4H", blob, mo + 0x24),
           "svn": _u32(blob, mo + 0x2C), "header_length": hdr_len, "size": size,
           "key_bits": key_dw * 32 if key_dw in (0x40, 0x60) else None,
           "extensions": [], "sku_type": None, "platform": None, "vcn": None,
           "arb_svn": None, "errors": []}
    day, month, year = blob[mo + 0x14], blob[mo + 0x15], _u16(blob, mo + 0x16)
    try:
        out["date"] = "%04X-%02X-%02X" % (year, month, day) if 0x1990 < year < 0x2100 else None
    except Exception:
        out["date"] = None
    if not (0x80 <= hdr_len <= size <= 0x4000) or not _in(blob, mo, size):
        out["errors"].append("Manifest size fields out of range")
        return out
    p, end = mo + hdr_len, mo + size
    r2 = key_dw == 0x60
    while p + 8 <= end:
        tag, ln = _u32(blob, p), _u32(blob, p + 4)
        if ln < 8 or p + ln > end:
            if tag not in (0, 0xFFFFFFFF):
                out["errors"].append("Manifest extension 0x%X at 0x%X has a bad length" % (tag, p))
            break
        out["extensions"].append(tag)
        if tag == 0x0C and ln >= 0x30:
            caps = _u32(blob, p + 8)
            attrib = _u64(blob, p + 0x28)
            out["sku_caps"] = caps
            out["sku_attrib"] = attrib
            sku_type = (attrib >> 4) & 7
            out["sku_type"] = CSE_SKU_TYPES.get(sku_type)
            out["sku_platform_bits"] = (attrib >> 10) & 3
            out["cap_h"] = bool(caps >> CAP_BIT_H & 1)
            out["cap_lp"] = bool(caps >> CAP_BIT_LP & 1)
        elif tag == 0x03 and ln >= (0x44 if r2 else 0x34):
            out["partition_name"] = bytes(blob[p + 8:p + 12]).rstrip(b"\x00").decode("ascii", "replace")
            out["partition_size"] = _u32(blob, p + 12)
            vcn_off = 0x40 if r2 else 0x30
            out["vcn"] = _u32(blob, p + vcn_off)
        elif tag == 0x0F and ln >= 0x24:
            if out["vcn"] is None:
                out["vcn"] = _u32(blob, p + 0x0C)
            out["arb_svn"] = _u32(blob, p + 0x20)
        p += ln
    return out


def cse_platform(man, major, version):
    """Return ('H'|'LP'|None, source) from extension 0x0C, following the
    documented rules; ``None`` when the firmware does not say."""
    if not man or man.get("sku_attrib") is None:
        return None, "unknown"
    if major == 11:
        if tuple(version) >= (11, 0, 0, 1205):
            return {0: "H", 1: "LP"}.get(man["sku_platform_bits"]), "manifest ext 0x0C SKU platform bits"
        return None, "unknown (CSME 11 builds before 11.0.0.1205 do not record it)"
    h, lp = man.get("cap_h"), man.get("cap_lp")
    if h != lp:
        return ("LP" if lp else "H"), "manifest ext 0x0C capability bits"
    return None, "unknown (capability bits do not name one platform)"


def platform_token(major, minor, platform, sku_type):
    """Repository file names use V for CSME 14.5 H and N for CSME 13 Slim LP."""
    if platform == "H" and (major, minor) == (14, 5):
        return "V"
    if platform == "LP" and major == 13 and sku_type == "SLM":
        return "N"
    return platform
