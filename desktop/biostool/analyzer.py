"""Top-level image analysis: ties IFD + ME + UEFI + GbE + password scan together,
runs health tests, and produces a structured result used by CLI/GUI/report."""
from . import ifd as ifdmod
from . import me as memod
from . import uefi as uefimod
from . import unlock as unlockmod
from .identification import identify_container
from .amd import inspect_amd
from . import ec as ecmod
from . import identity as identmod
from .util import sha256, md5, entropy, fill_ratio, human, is_blank

COMMON_SIZES = {2 << 20, 4 << 20, 6 << 20, 8 << 20, 12 << 20, 16 << 20, 24 << 20, 32 << 20, 64 << 20}


class Test:
    def __init__(self, name, status, detail):
        self.name = name
        self.status = status  # PASS / WARN / FAIL / INFO
        self.detail = detail


class Analysis:
    def __init__(self, path, data):
        self.path = path
        self.data = bytes(data)
        self.size = len(data)
        self.sha256 = sha256(self.data)
        self.md5 = md5(self.data)
        self.entropy = entropy(self.data)
        self.ifd = None
        self.me = None
        self.bios = None
        self.gbe_mac = None
        self.passwords = []
        self.tests = []
        self.image_kind = "unknown"
        self.container = identify_container(self.data)
        self.amd = None
        self.ec = None
        self.identity = []
        self.identity_brands = []
        self._run()

    # ------------------------------------------------------------------
    def _run(self):
        d = self.data
        self.ifd = ifdmod.FlashDescriptor(d)
        if self.container["kind"]:
            self.image_kind = self.container["kind"]
            self._tests()
            self._add("Outer container", "FAIL" if self.container["errors"] else "INFO",
                      "; ".join(self.container["errors"]) or
                      "Container identified from bytes; extract a separate payload before chip analysis. OEM signature has not been authenticated.")
            return
        if self.ifd.valid:
            self.image_kind = "Full SPI image (has flash descriptor)"
            me_r = self.ifd.region("ME")
            if me_r:
                self.me = memod.MeRegion(d[me_r.base:me_r.end], base_in_image=me_r.base)
            gbe_r = self.ifd.region("GbE")
            if gbe_r:
                self.gbe_mac, _ = uefimod.gbe_mac(d[gbe_r.base:gbe_r.base + 0x40])
            bios_r = self.ifd.region("BIOS")
            if bios_r:
                self.bios = uefimod.BiosRegion(d[bios_r.base:bios_r.end], base_in_image=bios_r.base)
        else:
            self.amd = inspect_amd(d)
            # maybe a bare ME region, or a BIOS-only / UEFI image
            if d[:4] == b"$FPT" or d[0x10:0x14] == b"$FPT":
                self.image_kind = "Bare ME/TXE region ($FPT)"
                self.me = memod.MeRegion(d, base_in_image=0)
            elif d[:4] in (b"\xaa\x55\0\0", b"\xaa\x55\xaa\0"):
                self.image_kind = "Intel BPDT/IFWI candidate (limited parsing)"
                self.me = memod.MeRegion(d, base_in_image=0)
            elif uefimod.EFI_FV_SIG in d[:0x100000]:
                self.image_kind = "BIOS/UEFI image (no descriptor)"
                self.bios = uefimod.BiosRegion(d, base_in_image=0)
            elif ecmod.looks_like_ec(d):
                self.ec = ecmod.analyze_ec(d)
                self.image_kind = "EC firmware (%s)" % self.ec["short_name"]
            else:
                self.image_kind = "Unknown / raw binary"
            if any(entry["checksum_ok"] for entry in self.amd["directories"]):
                self.image_kind = "AMD firmware candidate (validated directory checksum)"
        if not self.ec:
            self.identity, self.identity_brands = identmod.identity_fields(d, self.ifd)
        vendor = self.bios.vendor if self.bios else "unknown"
        self.passwords = unlockmod.scan_passwords(
            d, bios_region=self.bios, me_region=self.me, vendor=vendor)
        self._tests()

    # ------------------------------------------------------------------
    def _ec_tests(self):
        """EC/KBC dump: the same checks and verdict as the browser's EC firmware tab."""
        A = self.ec
        chip = A["family_name"] + (" - " + A["chip"] if A["chip"] else "")
        self._add("EC chip", "INFO", "%s (confidence: %s)" % (chip, {"hi": "high", "med": "medium"}.get(A["confidence"], "low")))
        for lvl, key, msg in sorted(A["reasons"], key=lambda r: -r[0]):
            name = "Image size" if key.startswith("r_size") else "EC check"
            self._add(name, ecmod.LEVELS[lvl], msg)
        self._add("EC verdict", ("PASS", "WARN", "FAIL")[max(0, A["level"])],
                  "%s. A file check cannot prove the EC will start on the board; keep the original dump."
                  % A["verdict"].capitalize())

    def _add(self, name, status, detail):
        self.tests.append(Test(name, status, detail))

    def _tests(self):
        if self.ec:
            self._ec_tests()
        # size sanity
        elif self.size in COMMON_SIZES:
            self._add("Image size", "PASS", "%s (%d bytes) - standard SPI size" % (human(self.size), self.size))
        else:
            near = min(COMMON_SIZES, key=lambda x: abs(x - self.size))
            self._add("Image size", "WARN",
                      "%s (%d bytes) is not a standard flash size; closest is %s. Partial dump or padded?"
                      % (human(self.size), self.size, human(near)))

        if is_blank(self.data):
            self._add("Content", "FAIL", "Image is entirely blank (all 0xFF/0x00) - empty or failed read")
            return
        if self.entropy < 1.0:
            self._add("Content", "WARN", "Very low entropy (%.2f bits/byte) - mostly padding, likely incomplete dump" % self.entropy)
        else:
            self._add("Content", "INFO", "Entropy %.2f bits/byte, %.1f%% non-blank"
                      % (self.entropy, fill_ratio(self.data) * 100))

        # descriptor
        if self.ifd.valid:
            locked = self.ifd.is_locked()
            self._add("Flash descriptor", "PASS",
                      "Valid IFD v%d, %d region(s): %s" %
                      (self.ifd.version, len(self.ifd.used_regions()),
                       ", ".join(r.name for r in self.ifd.used_regions())))
            self._add("Descriptor lock", "INFO" if locked is None else ("WARN" if locked else "PASS"),
                      "Descriptor is %s (host CPU %s write ME/Descriptor)" %
                      (("LOCKED" if locked else "UNLOCKED"),
                       ("cannot" if locked else "can")) if locked is not None else "unknown")
            # region overlap / bounds
            self._check_regions()
        else:
            for e in self.ifd.errors:
                self._add("Flash descriptor", "INFO", e)

        # board identity (read-only; the values are the owner's device data)
        if self.identity:
            shown = ["%s %s = %s" % (f["group"], f["name"], f["text"]) + (" (placeholder)" if f.get("ph") else "")
                     for f in self.identity[:8]]
            more = len(self.identity) - len(shown)
            self._add("Board identity", "INFO", "%d field(s): %s%s" % (
                len(self.identity), "; ".join(shown), " and %d more" % more if more > 0 else ""))
        elif self.ifd.valid or self.bios:
            self._add("Board identity", "INFO", "No serial, UUID or MAC found in a readable table. "
                      + identmod.brand_note(self.identity_brands))

        # ME
        if self.me:
            if self.me.errors:
                for e in self.me.errors:
                    self._add("ME region", "FAIL", e)
            st = "PASS" if not self.me.errors else "FAIL"
            self._add("ME firmware", st if not self.me.errors else "WARN",
                      "%s v%s%s, layout %s" %
                      (self.me.family, self.me.version_str,
                       (" (%s)" % self.me.build_date) if self.me.build_date else "",
                       self.me.layout))
            if self.me.checksum_ok is True:
                self._add("ME $FPT checksum", "PASS", self.me.checksum_info)
            elif self.me.checksum_ok is False:
                self._add("ME $FPT checksum", "FAIL", self.me.checksum_info + " - repairable")
            si = getattr(self.me, "sku_info", None) or {}
            if si.get("token") or si.get("type"):
                self._add("ME SKU", "INFO", "%s (read from %s%s)" % (
                    si.get("label") or si.get("token"), si.get("source"),
                    ", raw %s" % si["raw"] if si.get("raw") else ""))
            elif self.me.version:
                self._add("ME SKU", "INFO", "Not recorded in a field this tool reads - confirm SKU/platform with ME Analyzer")
            nums = [("SVN", getattr(self.me, "svn", None)), ("VCN", getattr(self.me, "vcn", None)),
                    ("ARB SVN", getattr(self.me, "arb_svn", None))]
            nums = [(k, v) for k, v in nums if v is not None]
            if nums:
                self._add("ME security numbers", "INFO", ", ".join("%s %d" % kv for kv in nums))
            state, _ = self.me.mfs_state()
            self._add("ME data state", "INFO", state)
            for w in self.me.warnings:
                self._add("ME note", "WARN", w)

        # BIOS / vendor
        if self.amd and self.amd["directories"]:
            for entry in self.amd["directories"]:
                self._add("AMD directory", "INFO" if entry["checksum_ok"] else "WARN",
                          "%s at 0x%X: %d entries; checksum %s. Firmware signature unverified; no PSP transplant supported."
                          % (entry["signature"], entry["offset"], entry["count"],
                             "valid" if entry["checksum_ok"] else "mismatch"))
        if self.bios:
            self._add("BIOS region", "INFO",
                      "Vendor: %s | %d FV(s), %d NVRAM store(s), %d variable(s)"
                      % (self.bios.vendor, len(self.bios.volumes),
                         len(self.bios.nvram_stores), len(self.bios.variables)))
            for warning in self.bios.warnings:
                self._add("BIOS structure", "WARN", warning)

        # GbE
        if self.gbe_mac:
            self._add("GbE MAC", "INFO", self.gbe_mac)

        # passwords
        hi = [f for f in self.passwords if f.confidence in ("high", "medium")]
        if hi:
            self._add("BIOS password", "WARN",
                      "%d likely password/lock store(s) found: %s"
                      % (len(hi), "; ".join("%s %s" % (f.vendor, f.where) for f in hi[:4])))
        elif self.passwords:
            self._add("BIOS password", "INFO",
                      "%d possible store(s) (low confidence)" % len(self.passwords))
        else:
            self._add("BIOS password", "INFO", "No obvious password store located")

    def _check_regions(self):
        regs = sorted(self.ifd.used_regions(), key=lambda r: r.base)
        for i in range(len(regs) - 1):
            if regs[i].end > regs[i + 1].base:
                self._add("Region overlap", "FAIL",
                          "%s ends 0x%X past start of %s 0x%X"
                          % (regs[i].name, regs[i].end, regs[i + 1].name, regs[i + 1].base))
        comps = self.ifd.components() if hasattr(self.ifd, "components") else []
        declared = sum(c for c in comps if c) if comps and all(comps) else None
        chip1_only = bool(declared and len(comps) >= 2 and self.size >= comps[0]
                          and self.size < declared and bytes(self.data[comps[0]:]).count(0xFF) == self.size - comps[0])
        if comps and all(comps):
            sizes = " + ".join(human(c) for c in comps)
            if chip1_only:
                extra = self.size - comps[0]
                self._add("Flash chips", "WARN",
                          "Descriptor declares %d chips (%s = %s). This file is %s, so it holds chip 1 only%s. "
                          "Read chip 2 as well and join them in order (join-chips) before judging the BIOS or ME."
                          % (len(comps), sizes, human(declared), human(self.size),
                             (" plus %d trailing 0xFF bytes past the declared chip size (programmer padding?), which are kept as-is" % extra) if extra else ""))
            elif declared != self.size:
                tail = bytes(self.data[declared:]) if self.size > declared else b""
                self._add("Flash chips", "WARN",
                          "Descriptor declares %s = %d bytes, but the file is %d bytes%s. Chips joined with extra or "
                          "missing bytes shift every region after the joint. Nothing is trimmed or padded automatically."
                          % (sizes, declared, self.size,
                             (" (the %d extra bytes at the end are all 0xFF)" % len(tail)) if tail and tail.count(0xFF) == len(tail) else ""))
            elif len(comps) >= 2:
                self._add("Flash chips", "INFO", "Descriptor declares %d chips (%s); file size matches the combined %s."
                          % (len(comps), sizes, human(declared)))
        for r in regs:
            if r.end > self.size:
                if chip1_only and r.end <= declared:
                    self._add("Region bounds", "INFO",
                              "%s ends at 0x%X, inside chip 2 (not in this file)" % (r.name, r.end))
                    continue
                self._add("Region bounds", "FAIL",
                          "%s limit 0x%X exceeds image size 0x%X - truncated dump"
                          % (r.name, r.end, self.size))

    # ------------------------------------------------------------------
    @property
    def status(self):
        s = {t.status for t in self.tests}
        if "FAIL" in s:
            return "FAIL"
        if "WARN" in s:
            return "WARN"
        return "PASS"

    def counts(self):
        from collections import Counter
        return Counter(t.status for t in self.tests)
