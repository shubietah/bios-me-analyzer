"""Board identity (read-only), desktop side of identityFields() in web/src/biosme.html.

Same sources and rules as the browser, so both list the same fields:
- LAN MAC from the GbE region (valid banks only)
- SMBIOS type 1/2/3 structures anywhere in the image, validated (length range, string
  table, field indices) so random bytes never produce a structure
- the AMI/Insyde $DMI store, decoded as SMBIOS structures
- brand-specific patterns (HP, Lenovo, Acer serial/product formats) inside the BIOS region,
  only when that brand's signature is in the image
- Dell service tag read from its NVAR variable's own data
- Apple Fsys store records (with its CRC32)

Nothing here changes the image. Values are the owner's device data: keep reports private.
"""
import re
import struct
import zlib

SMB_FIELDS = {
    1: [(4, "Manufacturer"), (5, "Product name"), (6, "Version"), (7, "Serial number"), (0x19, "SKU"), (0x1A, "Family")],
    2: [(4, "Board manufacturer"), (5, "Board product"), (6, "Board version"), (7, "Board serial"), (8, "Board asset tag")],
    3: [(4, "Chassis manufacturer"), (6, "Chassis version"), (7, "Chassis serial"), (8, "Asset tag")],
}
SMB_NAME = {1: "System", 2: "Baseboard", 3: "Chassis"}
SMB_LEN = {1: (0x08, 0x20), 2: (0x08, 0x20), 3: (0x09, 0x40)}

BRAND_SIGS = {
    "Lenovo": ["LENOVO", "ThinkPad", "IdeaPad", "ThinkCentre", "ThinkBook"], "Dell": ["Dell System", "Dell Inc", "DVAR"],
    "HP": ["Hewlett-Packard", "HP Inc", "HPQOEM"], "ASUS": ["ASUSTeK"], "Acer": ["Acer ", "Gateway", "Packard Bell"],
    "MSI": ["Micro-Star", "MSI "], "Toshiba": ["TOSHIBA", "Dynabook"], "Samsung": ["SAMSUNG ELECTRO"], "Fujitsu": ["FUJITSU"],
    "Panasonic": ["Panasonic", "Matsushita"], "Sony": ["Sony Corp", "VAIO"], "Microsoft": ["Surface"],
    "Gigabyte": ["GIGABYTE", "Gigabyte Tech"], "Apple": ["Apple ROM", "Apple Inc"],
}
BRAND_FIELDS = {
    "Lenovo": [("Machine type-model", re.compile(r"^(?:20[0-9A-Z]{2}|21[0-9A-Z]{2}|8[0-3][0-9A-Z]{2})[0-9A-Z]{6}$")),
               ("Serial number", re.compile(r"^(?:PF|PC|PB|PG|R9|MP|LR|S1|YD|R8|PW|PE|PH|PK|PL)[0-9A-Z]{6}$"))],
    "HP": [("Serial number", re.compile(r"^(?:CND|5CD|5CG|CNU|2CE|MXL|CZC|8CG|CNF|4CE|5CB|2UA|MXQ|3CG|8CC)[0-9A-Z]{7}$")),
           ("Product number", re.compile(r"^[0-9A-Z]{5,7}#[A-Z0-9]{3}$"))],
    "Acer": [("Serial number", re.compile(r"^N[XHKRJ][A-Z0-9]{18,20}$")), ("SNID", re.compile(r"^\d{11,12}$"))],
}
FSYS_LABELS = {"ssn": "Serial number", "son": "Order number", "mlb": "Logic board serial", "hwc": "Hardware code",
               "sku": "SKU", "ssv": "System version", "rmb": "Main board rev", "BD": "Board ID", "HW": "Hardware",
               "MAC": "MAC address", "Mod": "Model"}
PLACEHOLDER = re.compile(r"to be filled|default string|not specified|not applicable|^0+$|^ *$|^none$|o\.e\.m"
                         r"|system serial|serial number|^x+$", re.I)
DELL_DEFAULT = re.compile(r"^(.)\1{6}$|^0000000$|^1234567$|^7654321$|^0123456$|^ABCDEFG$|^0+$", re.I)


def hx(v, width=8):
    return "0x%0*X" % (width, v)


def _ascii(d, o, n):
    s = d[o:o + n]
    z = s.find(b"\x00")
    return (s if z < 0 else s[:z]).decode("latin-1")


def _find_all(d, pat, cap=4000):
    out, p = [], 0
    while len(out) < cap:
        i = d.find(pat, p)
        if i < 0:
            break
        out.append(i)
        p = i + len(pat)
    return out


def uuid_str(d, o):
    h = lambda i: "%02X" % d[o + i]
    return ("".join(h(i) for i in (3, 2, 1, 0)) + "-" + "".join(h(i) for i in (5, 4)) + "-" + "".join(h(i) for i in (7, 6))
            + "-" + "".join(h(i) for i in (8, 9)) + "-" + "".join(h(i) for i in range(10, 16)))


def _smb_strings(d, o, mx):
    out, p, n = [], o, len(d)
    while p < n and len(out) < mx + 2:
        if d[p] == 0:
            if not out and p + 1 < n and d[p + 1] == 0:
                return out, p + 2
            break
        q = p
        while q < n and d[q] != 0 and q - p < 80:
            if d[q] < 0x20 or d[q] > 0x7E:
                return None
            q += 1
        if q >= n or d[q] != 0 or q == p:
            return None
        out.append((p, q - p, d[p:q].decode("latin-1")))
        p = q + 1
        if p < n and d[p] == 0:
            return out, p + 1
    return None


def scan_smbios(d, start=0, end=None):
    """Validated SMBIOS type 1-3 structures in d[start:end]."""
    res, seen = [], set()
    end = len(d) if end is None else min(end, len(d))
    i = max(0, start)
    while i < end - 6:
        t = d[i]
        if t < 1 or t > 3:
            i += 1
            continue
        L = d[i + 1]
        lo, hi = SMB_LEN[t]
        if L < lo or L > hi or i + L + 2 > end:
            i += 1
            continue
        fields_def = [(o, nm) for o, nm in SMB_FIELDS[t] if o < L]
        idx = [d[i + o] for o, _ in fields_def]
        if any(x > 24 for x in idx):
            i += 1
            continue
        mx = max([0] + idx)
        if mx < 1:
            i += 1
            continue
        st = _smb_strings(d, i + L, max(mx, 1))
        if not st or len(st[0]) < mx or len(st[0]) > 24:
            i += 1
            continue
        strs, st_end = st
        fields = []
        for o, nm in fields_def:
            k = d[i + o]
            if k > 0 and k - 1 < len(strs) and len(strs[k - 1][2]) >= 1:
                off, ln, text = strs[k - 1]
                fields.append({"name": nm, "off": off, "len": ln, "text": text})
        if t == 1 and L >= 0x18:
            fields.append({"name": "UUID", "off": i + 8, "len": 16, "uuid": True, "text": uuid_str(d, i + 8)})
        if not any(re.search(r"Manufacturer|Product|Serial|Board|SKU|Family|Version", f["name"])
                   and re.search(r"[A-Za-z0-9]{2}", f.get("text") or "") for f in fields):
            i += 1
            continue
        key = "%d:%s" % (t, "|".join(f["text"] for f in fields))
        if key in seen:
            i += 1
            continue
        seen.add(key)
        res.append({"type": t, "at": i, "fields": fields})
        i = st_end  # the browser resumes at st.end (its loop adds 1 after setting st.end - 1)
    return res


def _ascii_runs(d, s, e, min_len, cap):
    out, o, e = [], max(0, s), min(e, len(d))
    while o < e and len(out) < cap:
        if 0x20 <= d[o] < 0x7F:
            j = o
            while j < e and 0x20 <= d[j] < 0x7F and j - o < 128:
                j += 1
            if j - o >= min_len:
                out.append((o, d[o:j].decode("latin-1")))
            o = j + 1
        else:
            o += 1
    return out


def dell_service_tags(d):
    def is_tag(t):
        return bool(re.fullmatch(r"[0-9A-Z]{7}", t) and re.search(r"[0-9]", t) and re.search(r"[A-Z]", t)
                    and not DELL_DEFAULT.search(t))
    out, seen = [], set()
    for nm in ("ServiceTag", "SvcTag", "Service Tag"):
        for i in _find_all(d, (nm + "\0").encode(), 9):
            val_start = i + len(nm) + 1
            val_end = val_start
            while val_end < min(len(d), val_start + 16):
                if d[val_end:val_end + 4] == b"NVAR":
                    break
                val_end += 1
            s, off = "", val_start
            for k in range(val_start, val_end):
                c = d[k]
                if 0x30 <= c <= 0x39 or 0x41 <= c <= 0x5A:
                    if not s:
                        off = k
                    s += chr(c)
                elif s:
                    break
            t = s.upper()
            if is_tag(t) and t not in seen:
                seen.add(t)
                out.append({"group": "Dell", "name": "Service tag", "text": t, "off": off, "len": 7,
                            "where": "Dell %s variable" % nm})
    return out


def apple_identity(d):
    out = []
    for i in _find_all(d, b"Fsys", 8):
        if i + 11 > len(d):
            continue
        size = struct.unpack_from("<H", d, i + 9)[0]
        if size < 0x40 or size > 0x10000 or i + size > len(d):
            continue
        crc_ok = (zlib.crc32(d[i:i + size - 4]) & 0xFFFFFFFF) == struct.unpack_from("<I", d, i + size - 4)[0]
        p, guard = i + 11, 0
        while p < i + size - 4 and guard < 200:
            guard += 1
            nl = d[p]
            if not nl or nl > 64:
                break
            name = _ascii(d, p + 1, nl)
            if name == "EOF":
                break
            dl = struct.unpack_from("<H", d, p + 1 + nl)[0]
            d_off = p + 3 + nl
            if d_off + dl > i + size:
                break
            label = FSYS_LABELS.get(name)
            if label and 2 <= dl <= 64:
                is_mac = name == "MAC" and dl in (6, 12)
                if name == "MAC" and dl == 6:
                    text = ":".join("%02X" % x for x in d[d_off:d_off + 6])
                else:
                    text = _ascii(d, d_off, dl)
                if re.fullmatch(r"[\x20-\x7E]+", text) or is_mac:
                    out.append({"group": "Apple", "name": label, "text": text, "off": d_off, "len": dl,
                                "where": "Apple Fsys store @%s%s" % (hx(i), "" if crc_ok else " \u2014 CRC bad")})
            p = d_off + dl
    return out


def gbe_banks(d, ifd):
    r = ifd.region("GbE") if ifd is not None and ifd.valid else None
    if not r:
        return []
    out = []
    b = r.base
    while b + 0x80 <= r.end and b < r.base + 0x2000:
        w13 = struct.unpack_from("<H", d, b + 0x26)[0]
        valid = (w13 & 0xC000) == 0x8000
        s = sum(struct.unpack_from("<64H", d, b)) & 0xFFFF
        out.append({"base": b, "valid": valid, "ck_ok": s == 0xBABA,
                    "mac": ":".join("%02X" % x for x in d[b:b + 6])})
        b += 0x1000
    return out


def _region_at(ifd, o):
    if ifd is None or not ifd.valid:
        return ""
    for r in ifd.used_regions():
        if r.base <= o < r.end:
            return r.name
    return ""


def identity_fields(d, ifd=None):
    """List of identity fields, the same as the browser's identityFields(A, d)."""
    d = bytes(d)
    out, seen = [], set()

    def add(f):
        if f.get("text") is None:
            return
        k = "%d:%s:%s" % (f["off"], f["text"], f["name"])
        if k in seen:
            return
        seen.add(k)
        out.append(f)

    for b in gbe_banks(d, ifd):
        if b["valid"]:
            add({"group": "LAN", "name": "LAN MAC (GbE bank @%s)" % hx(b["base"]), "text": b["mac"], "off": b["base"],
                 "len": 6, "mac": True, "where": "GbE region"})
    for s in scan_smbios(d):
        for f in s["fields"]:
            add(dict(f, group=SMB_NAME[s["type"]], where="%s · SMBIOS type %d @%s" % (_region_at(ifd, f["off"]) or "file",
                                                                                     s["type"], hx(s["at"])),
                     ph=not f.get("uuid") and bool(PLACEHOLDER.search(f["text"]))))
    labelled, brands = _dmi_labelled(d, ifd)
    for f in labelled:
        if not any(o["off"] == f["off"] and o["text"] == f["text"] for o in out):
            add(dict(f, ph=not f.get("uuid") and bool(PLACEHOLDER.search(f.get("text") or ""))))
    for f in apple_identity(d):
        if not any(o["off"] == f["off"] for o in out):
            add(f)
    return out, brands


def _dmi_labelled(d, ifd):
    out, seen = [], set()

    def push(o):
        k = "%d:%s" % (o["off"], o["text"])
        if k in seen:
            return
        seen.add(k)
        out.append(o)

    r = ifd.region("BIOS") if ifd is not None and ifd.valid else None
    s, e = (r.base, r.end) if r else (0, len(d))
    for i in _find_all(d, b"$DMI", 60):
        end = min(len(d), i + 0x4000)
        for sm in scan_smbios(d, i + 4, end):
            for f in sm["fields"]:
                if f.get("uuid") or (f.get("text") and len(f["text"]) >= 2):
                    push(dict(f, group=SMB_NAME.get(sm["type"], "DMI"),
                              where="%s · $DMI store" % (_region_at(ifd, f["off"]) or "file")))
    cap = d[:0x1000000]
    brands = [b for b, sigs in BRAND_SIGS.items() if any(sig.encode() in cap for sig in sigs)]
    if "Dell" in brands or b"DVAR" in cap:
        for t in dell_service_tags(d):
            push(t)
    if any(b in BRAND_FIELDS for b in brands):
        runs = _ascii_runs(d, s, e, 5, 200000)
        for b in brands:
            pf = BRAND_FIELDS.get(b)
            if not pf:
                continue
            for off, text in runs:
                t = text.strip()
                for name, rx in pf:
                    if rx.search(t) and len(out) < 120:
                        push({"group": b, "name": name, "text": t, "off": off, "len": len(t),
                              "where": "%s · vendor area" % (_region_at(ifd, off) or "file")})
                        break
    return out, brands


def brand_note(brands):
    """Where this maker usually keeps identity when the flash shows none (same text as the browser)."""
    n = []
    if "Lenovo" in brands:
        n.append("On many Lenovo ThinkPads the serial and machine-type-model live in the EC or a separate EEPROM, "
                 "not in this SPI flash; use Lenovo's SN/MTM tool to write them.")
    if "Dell" in brands:
        n.append("Dell keeps the service tag in the DVAR area; it can also be rewritten with Dell's service tools after a board swap.")
    if "HP" in brands:
        n.append("HP stores the serial and product number in a protected area; HP's service tools write them after a board swap.")
    if "Apple" in brands:
        n.append("Apple Macs keep the serial and board ID in the Fsys store \u2014 see the Mac Fsys tab.")
    if any(b in brands for b in ("Panasonic", "Fujitsu", "Sony")):
        n.append("This maker often keeps identity in a vendor NVRAM variable or the EC rather than a plain SMBIOS table.")
    if not n:
        n.append("Many laptops keep the serial in a vendor area or the EC rather than a readable SMBIOS table.")
    return " ".join(n)
