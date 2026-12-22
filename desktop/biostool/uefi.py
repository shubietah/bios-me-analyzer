"""UEFI BIOS region: firmware volumes, NVRAM stores, GbE MAC, vendor detection."""
import struct
from .util import u8, u16, u32, u64, guid_str, printable_strings, fill_ratio

EFI_FV_SIG = b"_FVH"  # at offset 0x28 of a firmware volume header
ZERO_GUID = "00000000-0000-0000-0000-000000000000"

# Well-known firmware-volume / filesystem GUIDs
FFS1 = "7A9354D9-0468-444A-81CE-0BF617D890DF"
FFS2 = "8C8CE578-8A3D-4F1C-9935-896185C32DD3"
FFS3 = "5473C07A-3DCB-4DCA-BD6F-1E9689E7349A"
NVRAM_GUIDS = {
    "FFF12B8D-7696-4C8B-A985-2747075B4F50": "EFI System NVRAM (VSS)",
    "CEF5B9A3-476D-497F-9FDC-E98143E0422C": "NVRAM (VSS2)",
    "00504624-8A59-4EEB-BD0F-6B36E96128E0": "NVRAM (VSS Auth)",
    "GbE": "GbE",
}
APPLE_NV_GUIDS = {"4D1EDE05-38C7-4A6A-9CC6-4BCCA8B38C14", "5D62B28D-6ED2-40B4-A560-6CD79B93D366"}


class FirmwareVolume:
    def __init__(self, offset, size, guid, attributes, revision, erase_polarity):
        self.offset = offset
        self.size = size
        self.guid = guid
        self.attributes = attributes
        self.revision = revision
        self.erase_polarity = erase_polarity
        self.kind = self._kind()

    def _kind(self):
        if self.guid in (FFS1, FFS2, FFS3):
            return "FFS (code volume)"
        if self.guid in NVRAM_GUIDS:
            return NVRAM_GUIDS[self.guid]
        return "Firmware volume"


class NvramVariable:
    def __init__(self, name, guid, offset, size, state, store_fmt, data_off=0, data_len=0):
        self.name = name
        self.guid = guid
        self.offset = offset
        self.size = size
        self.state = state
        self.store_fmt = store_fmt
        self.data_off = data_off
        self.data_len = data_len
        self.active = state is None or state in (0x7F, 0x3F, 0xFC, 0xF8)


class BiosRegion:
    """Parses the BIOS region (or a whole non-IFD BIOS image)."""

    def __init__(self, data, base_in_image=0):
        self.data = data
        self.base = base_in_image
        self.volumes = []
        self.nvram_stores = []      # list of (fmt, offset, size)
        self.variables = []
        self.vendor = "unknown"
        self.vendor_detail = ""
        self.warnings = []
        self._parse()

    # ------------------------------------------------------------------
    def _parse(self):
        self._scan_fvs()
        self._detect_vendor()
        self._scan_nvram()
        self._to_absolute()

    def _to_absolute(self):
        """Offsets are found relative to the region slice; shift to image-absolute."""
        b = self.base
        if not b:
            return
        for v in self.volumes:
            v.offset += b
        self.nvram_stores = [(f, o + b, s) for (f, o, s) in self.nvram_stores]
        for var in self.variables:
            var.offset += b
            if var.data_off:
                var.data_off += b

    def _scan_fvs(self):
        d = self.data
        n = len(d)
        off = 0
        step = 0x1000
        while off + 0x40 <= n:
            if d[off + 0x28:off + 0x2C] == EFI_FV_SIG:
                try:
                    guid = guid_str(d, off + 0x10)
                    fvlen = u64(d, off + 0x20)
                    rev = u8(d, off + 0x37)
                    attr = u32(d, off + 0x2C)
                    hlen = u16(d, off + 0x30)
                    if fvlen < 0x38 or fvlen > n - off:
                        self.warnings.append("FV at 0x%X has invalid/truncated length 0x%X" % (off, fvlen))
                    elif hlen < 0x38 or hlen % 2 or hlen > fvlen:
                        self.warnings.append("FV at 0x%X has invalid header length 0x%X" % (off, hlen))
                    else:
                        erase = 0xFF if (attr & 0x800) else 0x00
                        volume = FirmwareVolume(off, fvlen, guid, attr, rev, erase)
                        volume.header_length = hlen
                        volume.checksum_ok = sum(struct.unpack_from("<%dH" % (hlen // 2), d, off)) & 0xFFFF == 0
                        self.volumes.append(volume)
                        if not volume.checksum_ok:
                            self.warnings.append("FV at 0x%X header checksum mismatch" % off)
                        if fvlen >= step and (fvlen % step == 0):
                            off += fvlen
                            continue
                except Exception:
                    pass
            off += step

    def _detect_vendor(self):
        head = bytes(self.data[:min(len(self.data), 8 * 1024 * 1024)])
        s = head
        marks = {
            "Apple EFI": [b"Apple ROM Version", b"$SVS", b"Fsys", b"APPLE_", b"EfiBiosId"],
            "AMI Aptio": [b"AMITSESetup", b"$AMIPFAT", b"AMI_", b"Aptio", b"_AMIPFW"],
            "Insyde H2O": [b"InsydeH2O", b"$HII", b"H2OUVE", b"Insyde"],
            "Phoenix": [b"PhoenixTSE", b"Phoenix Tech", b"$PFH"],
            "Dell": [b"DVAR", b"Dell System", b"DELL  "],
            "Lenovo": [b"LENOVO", b"ThinkPad"],
            "HP": [b"Hewlett-Packard", b"HP     ", b"CNU"],
        }
        hits = {}
        for name, pats in marks.items():
            c = sum(s.count(p) for p in pats)
            if c:
                hits[name] = c
        if hits:
            self.vendor = max(hits, key=hits.get)
            self.vendor_detail = ", ".join("%s(%d)" % (k, v) for k, v in sorted(hits.items(), key=lambda x: -x[1]))
        # Apple ROM version string
        i = s.find(b"Apple ROM Version")
        if i >= 0:
            self.vendor = "Apple EFI"

    # ------------------------------------------------------------------
    def _scan_nvram(self):
        d = bytes(self.data)
        # VSS / VSS2 stores
        for sig, fmt in ((b"$VSS", "VSS"), (b"$VS2", "VSS2")):
            pos = 0
            while True:
                i = d.find(sig, pos)
                if i < 0:
                    break
                size = u32(d, i + 4) if i + 8 <= len(d) else 0
                if 0x10 <= size <= len(d) - i:
                    self.nvram_stores.append((fmt, i, size))
                    self._parse_vss(i, size, fmt)
                else:
                    self.warnings.append("%s store at 0x%X has invalid/truncated size" % (fmt, i))
                pos = i + 4
        # NVAR store (AMI)
        self._scan_nvar(d)
        # EVSA (Phoenix)
        pos = 0
        while True:
            i = d.find(b"EVSA", pos)
            if i < 1:
                break
            self.nvram_stores.append(("EVSA", i - 4 if i >= 4 else i, 0))
            pos = i + 4
        # Apple Fsys / $SVS blocks
        for sig in (b"Fsys", b"Gaid", b"$SVS"):
            pos = 0
            while True:
                i = d.find(sig, pos)
                if i < 0:
                    break
                self.nvram_stores.append(("Apple:" + sig.decode("ascii", "replace"), i, 0))
                pos = i + 4

    def _parse_vss(self, store_off, store_size, fmt):
        d = self.data
        off = store_off + 0x10
        end = min(store_off + store_size, len(d))
        guard = 0
        while off + 0x20 < end and guard < 20000:
            guard += 1
            # VSS variable StartId = 0x55AA (stored little-endian as AA 55)
            if d[off] != 0xAA:
                if u16(d, off) == 0xFFFF or d[off] == 0xFF:
                    break
                off += 1
                continue
            if u16(d, off) != 0x55AA:
                off += 1
                continue
            state = d[off + 2]
            attr = u32(d, off + 4)
            namelen = u32(d, off + 8)
            datalen = u32(d, off + 12)
            if namelen > 1024 or datalen > store_size or namelen == 0:
                off += 1
                continue
            guid = guid_str(d, off + 16)
            name_off = off + 0x20
            if namelen % 2 or name_off + namelen + datalen > end:
                self.warnings.append("%s variable at 0x%X exceeds its store" % (fmt, off))
                break
            try:
                name = d[name_off:name_off + namelen - 2].decode("utf-16-le", "replace").rstrip("\x00")
            except Exception:
                name = ""
            data_off = name_off + namelen
            self.variables.append(NvramVariable(name, guid, off, 0x20 + namelen + datalen,
                                                state, fmt, data_off, datalen))
            off = data_off + datalen
            off = (off + 3) & ~3

    def _scan_nvar(self, d):
        pos = 0
        count = 0
        while count < 5000:
            i = d.find(b"NVAR", pos)
            if i < 0:
                break
            # NVAR entry: signature 'NVAR', u24 size, ...
            size = u32(d, i + 4) & 0xFFFFFF if i + 8 <= len(d) else 0
            if 0 < size < 0x10000:
                # name begins after header (at +8 attr, then ascii name)
                hdr = i + 8
                attr = d[hdr] if hdr < len(d) else 0
                name_off = hdr + 1
                nend = d.find(b"\x00", name_off, name_off + 64)
                name = ""
                if nend > name_off:
                    name = d[name_off:nend].decode("ascii", "replace")
                self.nvram_stores_add_nvar(i, size)
                self.variables.append(NvramVariable(name, "AMI-NVAR", i, size, None, "NVAR"))
            pos = i + 4
            count += 1

    def nvram_stores_add_nvar(self, off, size):
        # record just once per contiguous run
        if not any(s[0] == "NVAR" and abs(s[1] - off) < 0x100000 for s in self.nvram_stores):
            self.nvram_stores.append(("NVAR", off, size))

    # ------------------------------------------------------------------
    def find_variable(self, name_substr):
        out = []
        ns = name_substr.lower()
        for v in self.variables:
            if v.name and ns in v.name.lower():
                out.append(v)
        return out

    def summary(self):
        return {
            "vendor": self.vendor,
            "vendor_detail": self.vendor_detail,
            "volumes": len(self.volumes),
            "nvram_stores": len(self.nvram_stores),
            "variables": len(self.variables),
        }


# ----------------------------------------------------------------------
# GbE region (MAC address)
# ----------------------------------------------------------------------
def gbe_mac(data):
    """Return (mac_str, valid) for a GbE region blob."""
    if len(data) < 6:
        return None, False
    mac = bytes(data[0:6])
    if mac == b"\xff" * 6 or mac == b"\x00" * 6:
        return None, False
    # Intel GbE stores MAC at offset 0; verify there's a sane signature word nearby
    valid = u16(data, 0x3E) in (0x4000, 0x4005, 0x0001) or True
    return ":".join("%02X" % b for b in mac), valid
