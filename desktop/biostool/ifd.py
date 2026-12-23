"""Intel Flash Descriptor (IFD) parser and editor."""
import struct
from .util import u32

IFD_SIG = 0x0FF0A55A

REGION_NAMES = [
    "Descriptor", "BIOS", "ME", "GbE", "PDR", "DevExp1", "BIOS2", "Microcode",
    "EC", "DevExp2", "IE", "10GbE_A", "10GbE_B", "Reserved13", "Reserved14", "PTT",
]

MASTER_NAMES = ["Host CPU/BIOS", "ME", "GbE", "Reserved", "EC"]

SPI_FREQ = {0: "20 MHz", 1: "33 MHz", 2: "48 MHz", 4: "50/30 MHz", 6: "17 MHz"}


class Region:
    def __init__(self, index, base, limit):
        self.index = index
        self.name = REGION_NAMES[index] if index < len(REGION_NAMES) else "Region%d" % index
        self.base = base
        self.limit = limit  # inclusive

    @property
    def used(self):
        return self.limit > self.base

    @property
    def size(self):
        return self.limit - self.base + 1 if self.used else 0

    @property
    def end(self):
        return self.limit + 1

    def __repr__(self):
        return "<Region %s 0x%X-0x%X>" % (self.name, self.base, self.limit)


class FlashDescriptor:
    """Parses the descriptor from a full SPI image (bytes/bytearray)."""

    def __init__(self, data):
        self.data = data
        self.valid = False
        self.sig_offset = None
        self.errors = []
        self.regions = []
        self.masters = []
        self.version = None
        self._parse()

    # ------------------------------------------------------------------
    def _parse(self):
        d = self.data
        if len(d) < 0x1000:
            self.errors.append("Image smaller than 4 KB - no descriptor possible")
            return
        if u32(d, 0x10) == IFD_SIG:
            self.sig_offset = 0x10
        elif u32(d, 0x0) == IFD_SIG:
            self.sig_offset = 0x0
        else:
            self.errors.append("Flash descriptor signature 0x0FF0A55A not found (not a full SPI image?)")
            return
        s = self.sig_offset
        self.flmap0 = u32(d, s + 4)
        self.flmap1 = u32(d, s + 8)
        self.flmap2 = u32(d, s + 12)
        self.fcba = (self.flmap0 & 0xFF) << 4
        self.nc = ((self.flmap0 >> 8) & 0x3) + 1
        self.frba = ((self.flmap0 >> 16) & 0xFF) << 4
        self.nr = (self.flmap0 >> 24) & 0x7
        self.fmba = (self.flmap1 & 0xFF) << 4
        self.nm = (self.flmap1 >> 8) & 0x7
        self.fpsba = ((self.flmap1 >> 16) & 0xFF) << 4
        self.isl = (self.flmap1 >> 24) & 0xFF
        self.fmsba = (self.flmap2 & 0xFF) << 4
        self.msl = (self.flmap2 >> 8) & 0xFF

        if not (0 < self.frba < 0x1000 and 0 < self.fmba < 0x1000):
            self.errors.append("Descriptor map pointers out of range (corrupted descriptor)")
            return

        # component section / IFD version
        self.flcomp = u32(d, self.fcba)
        read_freq = (self.flcomp >> 17) & 7
        self.read_freq = SPI_FREQ.get(read_freq, "unknown(%d)" % read_freq)
        if read_freq == 0:
            self.version = 1
        else:
            self.version = 2
        # Component density: 3 bits per chip on IFD v1 (ICH8 .. 9-series PCH),
        # 4 bits per chip on IFD v2 (100-series PCH and later).
        if self.version == 1:
            self.comp_density = [self._density(self.flcomp & 0x7), self._density((self.flcomp >> 3) & 0x7)]
        else:
            self.comp_density = [self._density(self.flcomp & 0xF), self._density((self.flcomp >> 4) & 0xF)]

        # regions
        max_regions = 16 if self.version == 2 else 8
        if self.fmba > self.frba:
            max_regions = min(max_regions, (self.fmba - self.frba) // 4)
        for i in range(max_regions):
            reg = u32(d, self.frba + 4 * i)
            if reg == 0xFFFFFFFF and i > 4:
                break
            base = (reg & 0x7FFF) << 12
            limit = (((reg >> 16) & 0x7FFF) << 12) | 0xFFF
            self.regions.append(Region(i, base, limit))

        # masters
        for i in range(min(max(self.nm, 3), 5)):
            if self.fmba + 4 * i + 4 > 0x1000:
                break
            self.masters.append(u32(d, self.fmba + 4 * i))
        self.valid = True

    @staticmethod
    def _density(v):
        table = {0: 512 * 1024, 1: 1 << 20, 2: 2 << 20, 3: 4 << 20, 4: 8 << 20,
                 5: 16 << 20, 6: 32 << 20, 7: 64 << 20, 0xF: 0}
        return table.get(v)

    # ------------------------------------------------------------------
    def components(self):
        """Declared chip sizes, in chip-select order (None where undecodable)."""
        return self.comp_density[:self.nc] if self.valid else []

    def region(self, name):
        for r in self.regions:
            if r.name == name and r.used:
                return r
        return None

    def used_regions(self):
        return [r for r in self.regions if r.used]

    def master_access(self, master_index):
        """Return (read_set, write_set) of region indices for master."""
        if master_index >= len(self.masters):
            return set(), set()
        v = self.masters[master_index]
        rd, wr = set(), set()
        if self.version == 2:
            for r in range(12):
                if v & (1 << (8 + r)):
                    rd.add(r)
                if v & (1 << (20 + r)):
                    wr.add(r)
        else:
            for r in range(8):
                if v & (1 << (16 + r)):
                    rd.add(r)
                if v & (1 << (24 + r)):
                    wr.add(r)
        return rd, wr

    def is_locked(self):
        """Descriptor is 'locked' when the host CPU cannot write Descriptor or ME."""
        if not self.masters:
            return None
        rd, wr = self.master_access(0)
        return not (0 in wr and 2 in wr)

    def access_table(self):
        rows = []
        for mi, _ in enumerate(self.masters[:3]):
            rd, wr = self.master_access(mi)
            rows.append((MASTER_NAMES[mi] if mi < len(MASTER_NAMES) else "Master%d" % mi,
                         self.masters[mi], rd, wr))
        return rows

    # --------- straps (ME disable bits) ---------
    def pchstrp(self, i):
        if not self.fpsba or i >= self.isl:
            return None
        return u32(self.data, self.fpsba + 4 * i)

    def hap_bit(self):
        """PCHSTRP0 bit 16 (High Assurance Platform) - meaningful on ME 11+."""
        v = self.pchstrp(0)
        return None if v is None else bool(v & (1 << 16))

    def alt_me_disable(self):
        """MCHSTRP0 bit 0 (AltMeDisable) - meaningful on ME 6..10."""
        if not self.fmsba or self.msl == 0:
            return None
        return bool(u32(self.data, self.fmsba) & 1)


# ----------------------------------------------------------------------
# Editing helpers (operate on bytearray in place)
# ----------------------------------------------------------------------
def unlock_descriptor(buf, ifd):
    """Give Host CPU, ME and GbE masters full read/write access (like ifdtool -u)."""
    if not ifd.valid:
        raise ValueError("No valid flash descriptor")
    for mi in range(min(3, len(ifd.masters))):
        off = ifd.fmba + 4 * mi
        v = u32(buf, off)
        if ifd.version == 2:
            nv = (v & 0xFF) | 0xFFFFFF00
        else:
            nv = (v & 0xFFFF) | 0xFFFF0000
        struct.pack_into("<I", buf, off, nv)


def set_me_disable_bit(buf, ifd, me_major):
    """Set HAP (ME11+) or AltMeDisable (ME6-10) like me_cleaner -S."""
    if not ifd.valid:
        raise ValueError("No valid flash descriptor")
    if me_major and me_major >= 11:
        off = ifd.fpsba
        v = u32(buf, off) | (1 << 16)
        struct.pack_into("<I", buf, off, v)
        return "HAP bit (PCHSTRP0 bit 16) set"
    if me_major and 6 <= me_major <= 10:
        if not ifd.fmsba:
            raise ValueError("No MCH strap section in descriptor")
        off = ifd.fmsba
        v = u32(buf, off) | 1
        struct.pack_into("<I", buf, off, v)
        return "AltMeDisable bit (MCHSTRP0 bit 0) set"
    raise ValueError("ME version unknown or unsupported for disable bit (need ME 6..16)")
