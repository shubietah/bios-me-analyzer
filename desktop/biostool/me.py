"""Intel (CS)ME / TXE / SPS region parser: $FPT, $CPD, $MN2 manifests, MFS state."""
import binascii
import re
import struct
from .util import u8, u16, u32, fill_ratio, sha256
from . import cse as csemod

PART_DESC = {
    "FTPR": "Fault Tolerant Partition (main RO code, bring-up)",
    "NFTP": "Non-Fault Tolerant Partition (main code)",
    "MFS": "ME File System (configuration + runtime data)",
    "MFSB": "MFS backup",
    "FITC": "FIT configuration (OEM settings from Flash Image Tool)",
    "EFFS": "Embedded flash file system (data)",
    "FLOG": "Flash log",
    "UTOK": "Unlock token",
    "UEP": "Update Engine Partition",
    "DLMP": "IDLM partition",
    "PSVN": "Security version number",
    "IVBP": "Initial vector boot partition",
    "RBEP": "ROM Boot Extensions",
    "PMCP": "PMC firmware",
    "PCHC": "PCH configuration",
    "PHYP": "USB-C PHY firmware",
    "ISHC": "Integrated Sensor Hub code",
    "IUNP": "Imaging unit",
    "WCOD": "Wireless (CNVi) code",
    "LOCL": "Localization (AMT)",
    "GLUT": "Gamma LUT / Graphics lookup",
    "OPR1": "SPS Operational image 1",
    "OPR2": "SPS Operational image 2",
    "SCA1": "Scratch area",
    "INFO": "Info",
    "IOMP": "IOM firmware",
    "NPHY": "PHY", "TBTP": "Thunderbolt", "SPHY": "SPHY", "DPHY": "DPHY",
}

CODE_PARTS = {"FTPR", "NFTP", "RBEP", "PMCP", "PCHC", "PHYP", "ISHC", "IUNP", "WCOD",
              "LOCL", "OPR1", "OPR2", "IOMP", "NPHY", "TBTP", "SPHY", "DPHY", "DLMP", "UEP"}
DATA_PARTS = {"MFS", "MFSB", "FITC", "EFFS", "FLOG", "SCA1", "PSVN", "UTOK", "IVBP", "INFO", "GLUT"}


class FptEntry:
    def __init__(self, name, owner, offset, length, flags, raw_off):
        self.name = name
        self.owner = owner
        self.offset = offset
        self.length = length
        self.flags = flags
        self.raw_off = raw_off

    @property
    def valid(self):
        return ((self.flags >> 24) & 0xFF) != 0xFF and self.offset not in (0, 0xFFFFFFFF) \
            and self.length not in (0, 0xFFFFFFFF)

    @property
    def kind(self):
        if self.name in CODE_PARTS:
            return "code"
        if self.name in DATA_PARTS:
            return "data"
        return "code" if (self.flags & 0x7F) == 0 else "data"

    @property
    def desc(self):
        return PART_DESC.get(self.name, "")


class MeRegion:
    def __init__(self, data, base_in_image=0):
        self.data = data
        self.base = base_in_image
        self.errors = []
        self.warnings = []
        self.layout = None
        self.fpt_off = None
        self.entries = []
        self.version = None
        self.version_str = "unknown"
        self.family = "unknown"
        self.build_date = None
        self.checksum_ok = None
        self.checksum_info = ""
        self.cpd = {}
        self.fw_end = 0
        self.rom_bypass = False
        self.fpt_ent_base = 0
        self.fpt_broken = False
        self.layout_table = None
        self.bpdt = []
        self.bpdt_entries = []
        self.cse_manifest = None
        self.sku_info = {"type": None, "platform": None, "token": None, "label": None,
                         "source": "unknown", "raw": None}
        self.svn = None
        self.vcn = None
        self.arb_svn = None
        self._parse()

    # ------------------------------------------------------------------
    def _parse(self):
        d = self.data
        if len(d) < 0x100:
            self.errors.append("ME region too small")
            return
        if fill_ratio(d) < 0.001 or bytes(d).count(0) == len(d):
            self.errors.append("ME region is blank (all FF/00) - ME firmware missing")
            return
        if d[0:4] == b"$FPT":
            self.fpt_off = 0
        elif d[0x10:0x14] == b"$FPT":
            self.fpt_off = 0x10
            self.rom_bypass = fill_ratio(d[:0x10]) > 0
        elif u32(d, 0) == 0x000055AA or u32(d, 0) == 0x00AA55AA:
            self.layout = "BPDT/IFWI"
            self.warnings.append("BPDT/IFWI layout (TXE / Atom / Apollo Lake class). Limited parsing - use ME Analyzer for full detail.")
            self._find_manifest(d)
            return
        else:
            idx = bytes(d[:0x2000]).find(b"$FPT")
            lt = csemod.parse_layout_table(d)
            if lt and lt["fpt_found"]:
                self._parse_layout(lt)
                return
            if idx >= 0:
                self.fpt_off = idx
                self.warnings.append("$FPT found at unusual offset 0x%X" % idx)
            else:
                self.errors.append("$FPT partition table not found - ME region corrupted or not Intel ME")
                self._find_manifest(d)
                return
        self.layout = "FPT"
        self._parse_fpt()
        ftpr = self.entry("FTPR")
        if ftpr and ftpr.offset + ftpr.length <= len(d):
            self._find_manifest(d[ftpr.offset:ftpr.offset + ftpr.length], ftpr.offset)
            self._parse_cpd(ftpr)
        else:
            self._find_manifest(d)
        self._classify()
        self._sku_evidence()
        self._sanity()

    def _parse_layout(self, lt):
        """CSME 12+ region: CSE layout table -> data $FPT + boot partitions (BPDT)."""
        d = self.data
        self.layout_table = lt
        self.layout = "CSE layout table (IFWI %s)" % lt["version"]
        self.fpt_off = lt["data"][0]
        if lt["checksum_ok"] is False:
            self.warnings.append("CSE layout table checksum mismatch (stored 0x%X, calculated 0x%X)"
                                 % (lt["checksum"], lt["checksum_calc"]))
        if not lt["bounds_ok"]:
            self.errors.append("CSE layout table points past the end of the ME region - region truncated")
        self._parse_fpt()
        for i, (off, size) in enumerate(lt["bp"]):
            if not size:
                continue
            if off + size > len(d):
                continue
            if u32(d, off) not in csemod.BPDT_SIGS:
                if fill_ratio(d[off:off + min(size, 0x1000)]) > 0:
                    self.warnings.append("Boot partition %d at 0x%X has no BPDT header" % (i + 1, off))
                continue
            bp = csemod.parse_bpdt(d, off, off + size)
            bp["index"] = i + 1
            self.bpdt.append(bp)
            for msg in bp["errors"]:
                self.errors.append("BP%d: %s" % (i + 1, msg))
            for ent in bp["entries"]:
                if not ent["valid"] or ent["name"] == "S-BPDT":
                    continue
                fe = FptEntry(ent["name"], "BPDT", ent["offset"], ent["size"], 0, ent["offset"])
                fe.source = "BP%d" % (i + 1)
                self.bpdt_entries.append(fe)
        ftpr = self.entry("FTPR")
        if ftpr and ftpr.offset + ftpr.length <= len(d):
            self._find_manifest(d[ftpr.offset:ftpr.offset + ftpr.length], ftpr.offset)
            self._parse_cpd(ftpr)
        else:
            self._find_manifest(d)
        self._classify()
        self._sku_evidence()
        self._sanity()

    def _ftpr_manifest(self):
        """Locate and parse FTPR.man for CSE firmware (CSME/CSTXE 11+)."""
        ftpr = self.entry("FTPR")
        if not ftpr:
            return None
        pname, ents = csemod.parse_cpd(self.data, ftpr.offset)
        if "FTPR.man" not in ents:
            return None
        return csemod.parse_manifest(self.data, ftpr.offset + ents["FTPR.man"][0])

    def _sku_evidence(self):
        """Read SKU / platform / SVN / VCN from the firmware itself.

        Region size is never used: an oversized region often holds 1.5MB
        firmware, and H/LP is not visible in the size at all."""
        if not self.version:
            return
        mj, mn = self.version[0], self.version[1]
        si = self.sku_info
        ftpr = self.entry("FTPR")
        if mj <= 10 and "TXE" not in self.family:
            blob = self.partition_bytes("FTPR") if ftpr else None
            base = ftpr.offset if ftpr else 0
            if blob is None or not bytes(blob).count(b"$SKU"):
                blob, base = self.data, 0
            sk = csemod.pre_cse_sku(blob, mj)
            if sk:
                si.update(raw=sk.get("raw"), source="$SKU at 0x%X" % (base + sk["offset"]))
                if sk["token"]:
                    si.update(token=sk["token"], label=sk["label"], type=sk["token"])
            mo = getattr(self, "manifest_off", None)
            if mo is not None:
                nums = csemod.pre_cse_numbers(self.data, mo, mj)
                self.svn, self.vcn = nums.get("svn"), nums.get("vcn")
            return
        if mj >= 11 and self.cpd:
            man = self._ftpr_manifest()
            self.cse_manifest = man
            if not man:
                return
            self.svn, self.vcn, self.arb_svn = man.get("svn"), man.get("vcn"), man.get("arb_svn")
            if man.get("sku_type"):
                plat, psrc = csemod.cse_platform(man, mj, self.version)
                ptok = csemod.platform_token(mj, mn, plat, man["sku_type"]) if plat else None
                si.update(type=man["sku_type"], platform=ptok,
                          raw="caps=0x%08X attrib=0x%X" % (man["sku_caps"], man["sku_attrib"]),
                          source="FTPR manifest ext 0x0C", platform_source=psrc,
                          label="%s %s" % (csemod.CSE_SKU_NAMES.get(man["sku_type"], man["sku_type"]),
                                           ptok or "(platform unknown)"))
                si["token"] = ("%s_%s" % (man["sku_type"], ptok)) if ptok else None

    def _parse_fpt(self):
        d, o = self.data, self.fpt_off
        if o + 0x20 > len(d):
            self.errors.append("Truncated FPT header")
            self.fpt_broken = True
            self.fpt_num = 0
            return
        self.fpt_num = u32(d, o + 4)
        self.fpt_hver = u8(d, o + 8)
        self.fpt_ever = u8(d, o + 9)
        self.fpt_hlen = u8(d, o + 10) or 0x20
        self.fpt_broken = False
        if self.fpt_num > 64 or self.fpt_num == 0:
            self.errors.append("FPT header is damaged (claims %d partitions) - the ME partition table can't be read" % self.fpt_num)
            self.fpt_broken = True
            self.fpt_num = 0
            return
        # Entries follow the 0x20-byte $FPT header. ME 2-11 store HeaderLength=0x30 because it
        # also counts the 0x10-byte ROM-bypass vector in front of $FPT, so o+hlen is wrong there.
        def plausible(b):
            ok = 0
            for i in range(self.fpt_num):
                e = b + i * 0x20
                if e + 0x20 > len(d):
                    break
                n = bytes(d[e:e + 4]).rstrip(b"\x00")
                if re.match(rb"^[A-Z0-9$][A-Z0-9$_]{1,3}$", n):
                    ok += 1
            return ok
        cands = []
        for b in (o + 0x20, o + self.fpt_hlen, o + 0x30, o + 0x10):
            if b > o and b < len(d) and b not in cands:
                cands.append(b)
        ent_base, best = cands[0], -1
        for b in cands:
            sc = plausible(b)
            if sc > best:
                best, ent_base = sc, b
        if best < (self.fpt_num + 1) // 2:
            self.errors.append("FPT partition entries are unreadable (only %d of %d names look valid) - ME partition table damaged" % (max(best, 0), self.fpt_num))
            self.fpt_broken = True
        self.fpt_ent_base = ent_base
        for i in range(self.fpt_num):
            e = ent_base + i * 0x20
            if e + 0x20 > len(d):
                self.errors.append("FPT entries run past end of region")
                break
            raw_name = bytes(d[e:e + 4])
            # Some ME 8 tables hold an entry whose name is not text; show its bytes in hex, as UEFIExtract does.
            name = (raw_name.rstrip(b"\x00").decode("ascii") if re.fullmatch(rb"[\x20-\x7e]*\x00*", raw_name)
                    else raw_name.hex().upper())
            owner = bytes(d[e + 4:e + 8]).rstrip(b"\x00\xff").decode("ascii", "replace")
            off = u32(d, e + 8)
            ln = u32(d, e + 12)
            flags = u32(d, e + 0x1C)
            self.entries.append(FptEntry(name, owner, off, ln, flags, e))
        self.checksum_ok, self.checksum_info = self.verify_fpt_checksum()

    def _ck_ranges(self):
        """Checksum ranges to try; the first is the canonical one for this header (as the browser picks it):
        HeaderLength 0x30 (ME 2-10, ROM bypass in front) sums [o-0x10, o+0x20]; HeaderLength 0x20
        (CSME 11+, including a CSME 12+ data-partition $FPT behind a layout table) sums [o, o+0x20].
        The canonical range is also the one a fix writes over when no range matches."""
        o = self.fpt_off
        bypass = (o - 0x10, o + 0x20) if o >= 0x10 else None
        header = (o, o + 0x20)
        if self.fpt_hlen == 0x30 and bypass:
            r = [bypass, header]
        else:
            r = [header] + ([bypass] if bypass and not self.layout_table else [])
        if self.fpt_hlen not in (0x20, 0x30):
            r.append((o, o + self.fpt_hlen))
        return r

    def verify_fpt_checksum(self):
        d, o = self.data, self.fpt_off
        if self.fpt_hver == 0x21:
            crc_off = o + 0x10
            stored = u32(d, crc_off)
            blob = bytearray(d[o:self.fpt_ent_base + self.fpt_num * 0x20])
            struct.pack_into("<I", blob, 0x10, 0)
            calc = binascii.crc32(bytes(blob)) & 0xFFFFFFFF
            return stored == calc, "FPT 2.1 CRC32 stored=0x%08X calc=0x%08X" % (stored, calc)
        stored = d[o + 0x0B]
        ranges = self._ck_ranges()
        for a, b in ranges:
            if sum(d[a:b]) & 0xFF == 0:
                self.ck_range = (a, b)
                return True, "FPT 8-bit sum OK (stored=0x%02X, over %d bytes)" % (stored, b - a)
        self.ck_range = ranges[0]
        a, b = ranges[0]
        return False, "FPT 8-bit sum stored=0x%02X calc=0x%02X" % (stored, (stored - sum(d[a:b])) & 0xFF)

    def entry_start(self, e):
        """Offset of a $FPT partition inside the ME region.

        Classic $FPT layouts (ME 2-11) count entry offsets from the start of the ME region.
        In a CSME 12+ region with a CSE layout table the $FPT sits in the Data partition and
        its entry offsets count from that partition (checked with UEFIExtract on a CSME 12
        dump: MFS at region + 0x1000 + 0x5000).
        """
        return (self.fpt_off if self.layout_table else 0) + e.offset

    def fix_fpt_checksum(self, buf, region_base):
        """Recompute checksum in buf (full image bytearray). Returns description."""
        o = region_base + self.fpt_off
        if self.fpt_hver == 0x21:
            struct.pack_into("<I", buf, o + 0x10, 0)
            blob = bytes(buf[o:region_base + self.fpt_ent_base + self.fpt_num * 0x20])
            crc = binascii.crc32(blob) & 0xFFFFFFFF
            struct.pack_into("<I", buf, o + 0x10, crc)
            return "FPT CRC32 set to 0x%08X" % crc
        a, b = getattr(self, "ck_range", None) or (self.fpt_off, self.fpt_off + 0x20)
        buf[o + 0x0B] = 0
        s = sum(buf[region_base + a:region_base + b]) & 0xFF
        buf[o + 0x0B] = (0x100 - s) & 0xFF
        return "FPT checksum set to 0x%02X (over %d header bytes)" % (buf[o + 0x0B], b - a)

    def _find_manifest(self, blob, base=0):
        b = bytes(blob)
        pos = 0
        while True:
            i = b.find(b"$MN2", pos)
            if i < 0 or i + 16 > len(b):
                return
            major, minor, hotfix, build = struct.unpack_from("<HHHH", b, i + 8)
            if 1 <= major <= 30 and minor < 100 and build < 20000:
                self.version = (major, minor, hotfix, build)
                self.version_str = "%d.%d.%d.%d" % self.version
                hdr = i - 0x1C
                if hdr >= 0:
                    dt = u32(b, hdr + 0x14)
                    s = "%08X" % dt
                    if s.isdecimal() and s[:2] in ("20", "19") and 1 <= int(s[4:6]) <= 12 and 1 <= int(s[6:8]) <= 31:
                        self.build_date = "%s-%s-%s" % (s[:4], s[4:6], s[6:8])
                self.manifest_off = base + i
                return
            pos = i + 4

    def _parse_cpd(self, ftpr):
        d = self.data
        o = ftpr.offset
        if bytes(d[o:o + 4]) != b"$CPD":
            return
        n = u32(d, o + 4)
        hlen = u8(d, o + 10) or 0x10
        end = min(len(d), o + ftpr.length)
        if hlen < 0x10 or n > 128 or o + hlen + n * 0x18 > end:
            self.errors.append("CPD directory exceeds its partition or has invalid header/count")
            return
        for i in range(min(n, 128)):
            e = o + hlen + i * 0x18
            nm = bytes(d[e:e + 12]).rstrip(b"\x00").decode("ascii", "replace")
            raw = u32(d, e + 12)
            off = raw & 0x1FFFFFF
            huffman = bool(raw >> 25 & 1)
            ln = u32(d, e + 16)
            if off > ftpr.length:
                self.errors.append("CPD entry %s starts past the end of its partition" % nm)
                continue
            if ln > ftpr.length - off and not huffman:
                # Huffman-compressed modules list their unpacked size, which can
                # legitimately run past the partition; only stored data must fit.
                self.errors.append("CPD entry %s exceeds its partition" % nm)
                continue
            self.cpd[nm] = (off, ln)

    def _classify(self):
        names = {e.name for e in self.entries}
        if self.version:
            mj = self.version[0]
            if "OPR1" in names or "OPR2" in names:
                self.family = "SPS (server)"
            elif self.cpd or mj >= 11:
                self.family = "CSME %d" % mj if mj >= 11 else "CSTXE %d" % mj
            else:
                self.family = "ME %d" % mj
            if mj <= 4 and not self.cpd and "FTPR" not in names:
                self.family = "TXE/ME %d" % mj

    def _sanity(self):
        size = len(self.data)
        for e in self.entries:
            if not e.valid:
                continue
            end = e.offset + e.length
            if end > self.fw_end:
                self.fw_end = end
            if end > size:
                self.errors.append("Partition %s (0x%X+0x%X) exceeds ME region size 0x%X - ME truncated or region too small"
                                   % (e.name, e.offset, e.length, size))
            elif fill_ratio(self.data[e.offset:end]) == 0 and e.name in ("FTPR", "NFTP"):
                self.errors.append("Code partition %s is blank" % e.name)
        for e in self.bpdt_entries:
            self.fw_end = max(self.fw_end, e.offset + e.length)
        if not self.fpt_broken and not self.entry("FTPR") and self.layout == "FPT" and not self.entry("OPR1"):
            self.errors.append("FTPR (main code partition) missing from FPT")
        if self.checksum_ok is False:
            self.errors.append("FPT header checksum mismatch (%s)" % self.checksum_info)
        if not self.version:
            self.warnings.append("ME firmware version manifest ($MN2) not found")

    # ------------------------------------------------------------------
    def entry(self, name):
        for e in self.entries:
            if e.name == name and e.valid:
                return e
        for e in self.bpdt_entries:
            if e.name == name:
                return e
        return None

    def partition_bytes(self, name):
        e = self.entry(name)
        if not e:
            return None
        return self.data[e.offset:e.offset + e.length]

    def mfs_state(self):
        """Heuristic MFS/data state. Authoritative state: ME Analyzer (-mfs)."""
        e = self.entry("MFS")
        if not e:
            return "MFS partition not present", None
        blob = self.data[e.offset:e.offset + e.length]
        fr = fill_ratio(blob)
        if fr < 0.005:
            st = "Empty (factory blank) - ME will initialise on first boot"
        elif fr < 0.25:
            st = "Lightly used - likely Configured (clean)"
        else:
            st = "Heavily used - likely Initialized (dumped from a running machine, may need cleaning before use on another board)"
        return st, fr

    def partition_hashes(self):
        out = {}
        for e in self.entries:
            if e.valid and e.offset + e.length <= len(self.data):
                out[e.name] = sha256(self.data[e.offset:e.offset + e.length])
        return out

    def summary(self):
        return {
            "layout": self.layout,
            "family": self.family,
            "version": self.version_str,
            "build_date": self.build_date,
            "fpt_offset": self.fpt_off,
            "rom_bypass": self.rom_bypass,
            "checksum_ok": self.checksum_ok,
            "partitions": [(e.name, e.offset, e.length, e.kind, e.valid) for e in self.entries],
            "boot_partitions": [(e.name, e.offset, e.length, getattr(e, "source", "")) for e in self.bpdt_entries],
            "layout_table": ({k: v for k, v in self.layout_table.items()} if self.layout_table else None),
            "fw_end": self.fw_end,
            "sku": dict(self.sku_info),
            "svn": self.svn,
            "vcn": self.vcn,
            "arb_svn": self.arb_svn,
        }
