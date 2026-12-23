"""Run with python desktop/test_cse_structures.py.

Synthetic checks for the firmware-field readers in biostool/cse.py. The
$SKU and extension 0x0C byte values are the ones observed in real dumps
(listed per test) and cross-checked against ME Analyzer 1.312.0."""
import binascii
import struct
import unittest

from biostool import cse
from biostool.me import MeRegion


def sku_blob(raw_hex, tag_size=4):
    return b"\x00" * 0x20 + b"$SKU" + struct.pack("<I", tag_size) + bytes.fromhex(raw_hex) + b"\x00" * 0x20


class PreCseSku(unittest.TestCase):
    def test_me8_5mb(self):          # Dell Latitude E5430, Lenovo B580 (8.0.4.1441)
        self.assertEqual(cse.pre_cse_sku(sku_blob("7f5cff0d0a430000"), 8)["token"], "5MB")

    def test_me8_1_5mb(self):        # Toshiba C50-A, Dell Inspiron 3521 (8.1.x)
        self.assertEqual(cse.pre_cse_sku(sku_blob("e01c11c103220000"), 8)["token"], "1.5MB")

    def test_me9_consumer(self):     # HP ProBook 450 G2 and HP Pavilion 15-P020SW (9.5.x)
        self.assertEqual(cse.pre_cse_sku(sku_blob("609a11b113220000"), 9)["token"], "1.5MB")

    def test_me10_consumer(self):    # HP 15-ay004ne (10.0.45.1024)
        self.assertEqual(cse.pre_cse_sku(sku_blob("c0ba11f113220000"), 10)["token"], "1.5MB")

    def test_me6_values(self):       # Acer Aspire 5742 (1.5MB), Dell Latitude E6410 (5MB MB)
        self.assertEqual(cse.pre_cse_sku(sku_blob("701c0000" + "00" * 4, 3), 6)["token"], "1.5MB")
        self.assertEqual(cse.pre_cse_sku(sku_blob("77dcee00" + "00" * 4, 3), 6)["token"], "5MB_MB")

    def test_unknown_value_stays_unknown(self):
        r = cse.pre_cse_sku(sku_blob("12345678" + "00" * 4, 3), 6)
        self.assertIsNone(r["token"])
        self.assertEqual(r["raw"], "0x12345678")

    def test_missing_or_truncated(self):
        self.assertIsNone(cse.pre_cse_sku(b"\x00" * 64, 8))
        self.assertIsNone(cse.pre_cse_sku(b"$SKU\x04\x00\x00\x00\x01", 8))


def ext0c(caps, attrib):
    return struct.pack("<III", 0x0C, 0x30, caps) + b"\xff" * 28 + struct.pack("<Q", attrib)


def manifest(exts, key_dw=0x40, version=(11, 6, 25, 1229)):
    hdr = bytearray(0x80)
    hdr_len = 0x80 + key_dw * 4 * 2 + 4
    body = b"".join(exts)
    struct.pack_into("<I", hdr, 4, hdr_len // 4)
    struct.pack_into("<I", hdr, 0x18, (hdr_len + len(body)) // 4)
    hdr[0x1C:0x20] = b"$MN2"
    struct.pack_into("<4H", hdr, 0x24, *version)
    struct.pack_into("<I", hdr, 0x2C, 1)
    struct.pack_into("<I", hdr, 0x78, key_dw)
    hdr[0x14:0x18] = bytes([0x12, 0x02, 0x17, 0x20])
    return bytes(hdr) + b"\x00" * (hdr_len - 0x80) + body


class CseManifest(unittest.TestCase):
    def test_csme11_consumer_lp(self):   # ASUS X556UV 11.5, HP 15-bs742tx 11.6
        m = cse.parse_manifest(manifest([ext0c(0xB111BFD0, 0x2610)]), 0)
        self.assertEqual(m["sku_type"], "CON")
        self.assertEqual(cse.cse_platform(m, 11, (11, 6, 25, 1229))[0], "LP")
        self.assertEqual(m["date"], "2017-02-12")

    def test_csme11_early_build_platform_unknown(self):
        m = cse.parse_manifest(manifest([ext0c(0xB111BFD0, 0x2610)]), 0)
        self.assertIsNone(cse.cse_platform(m, 11, (11, 0, 0, 1180))[0])

    def test_csme12_platform_from_caps(self):
        lp_only = 0xB111BFD0 & ~(1 << 8)
        m = cse.parse_manifest(manifest([ext0c(lp_only, 0x2010)], version=(12, 0, 20, 1307)), 0)
        self.assertEqual(cse.cse_platform(m, 12, (12, 0, 20, 1307))[0], "LP")
        both = cse.parse_manifest(manifest([ext0c(0xB111BFD0, 0x2010)]), 0)
        self.assertIsNone(cse.cse_platform(both, 12, (12, 0, 20, 1307))[0])

    def test_platform_tokens(self):
        self.assertEqual(cse.platform_token(14, 5, "H", "CON"), "V")
        self.assertEqual(cse.platform_token(13, 0, "LP", "SLM"), "N")
        self.assertEqual(cse.platform_token(12, 0, "LP", "CON"), "LP")

    def test_vcn_r1_and_r2(self):
        e3 = struct.pack("<II", 0x03, 0x44) + b"FTPR" + struct.pack("<I", 0x1000) + b"\x00" * 32 + struct.pack("<I", 178) + b"\x00" * 0x10
        self.assertEqual(cse.parse_manifest(manifest([e3]), 0)["vcn"], 178)
        e3r2 = struct.pack("<II", 0x03, 0x54) + b"FTPR" + struct.pack("<I", 0x1000) + b"\x00" * 48 + struct.pack("<I", 9) + b"\x00" * 0x10
        self.assertEqual(cse.parse_manifest(manifest([e3r2], key_dw=0x60), 0)["vcn"], 9)

    def test_bad_extension_length_stops_cleanly(self):
        bad = struct.pack("<II", 0x0C, 0x7FFFFFFF) + b"\x00" * 8
        m = cse.parse_manifest(manifest([bad]), 0)
        self.assertIsNone(m["sku_type"])
        self.assertTrue(m["errors"])

    def test_not_a_manifest(self):
        self.assertIsNone(cse.parse_manifest(b"\x00" * 0x200, 0))
        self.assertIsNone(cse.parse_manifest(b"\x00" * 0x10, 0))


def bpdt(entries, sig=0x000055AA):
    b = bytearray(struct.pack("<IHHHHI4H", sig, len(entries), 1, 0, 0, 0, 12, 0, 20, 1307))
    for typ, off, size in entries:
        b += struct.pack("<HHII", typ, 0, off, size)
    return bytes(b)


def layout16(region_size=0x200000):
    d = bytearray(b"\xff" * region_size)
    d[0x10:0x48] = struct.pack("<12IQ", 0x1000, 0x5000, 0x10000, 0x80000, 0x90000, 0x10000, 0, 0, 0, 0, 0, 0, 0x22)
    fpt = bytearray(b"$FPT" + struct.pack("<I", 1) + bytes([0x20, 0x10, 0x20, 0]) + b"\xff" * 0x14)
    ent = b"MFS\x00" + b"\x00" * 4 + struct.pack("<II", 0x2000, 0x1000) + b"\x00" * 12 + struct.pack("<I", 1)
    fpt += ent
    fpt[0x0B] = 0
    fpt[0x0B] = (0x100 - sum(fpt[:0x20])) & 0xFF
    d[0x1000:0x1000 + len(fpt)] = fpt
    d[0x10000:0x10000 + 0x30] = bpdt([(2, 0x1000, 0x4000), (5, 0x6000, 0x100)])[:0x30]
    d[0x16000:0x16000 + 0x24] = bpdt([(7, 0x0, 0x0)])
    d[0x11000:0x15000] = b"\x00" * 0x4000  # FTPR body (non-blank)
    return d


class LayoutTable(unittest.TestCase):
    def test_ifwi16_parsed(self):
        lt = cse.parse_layout_table(layout16())
        self.assertEqual(lt["version"], "1.6")
        self.assertTrue(lt["fpt_found"])
        self.assertIsNone(lt["checksum_ok"])  # IFWI 1.6 value is fixed, not checked

    def test_no_padding_no_table(self):
        d = layout16()
        d[0x800] = 0
        self.assertIsNone(cse.parse_layout_table(d))

    def test_bp1_must_be_bpdt(self):
        d = layout16()
        d[0x10000:0x10004] = b"\x00" * 4
        self.assertIsNone(cse.parse_layout_table(d))

    def test_ifwi17_crc(self):
        d = bytearray(b"\xff" * 0x200000)
        d[0x10:0x18] = struct.pack("<HBBI", 0x40, 0, 0, 0)
        d[0x18:0x50] = struct.pack("<14I", 0x1000, 0x5000, 0x10000, 0x80000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)
        d[0x10000:0x10024] = bpdt([(2, 0x1000, 0x4000)])
        crc = binascii.crc32(bytes(d[0x10:0x14]) + b"\x00" * 4 + bytes(d[0x18:0x50])) & 0xFFFFFFFF
        struct.pack_into("<I", d, 0x14, crc)
        d[0x58:0x1000] = b"\xff" * (0x1000 - 0x58)
        lt = cse.parse_layout_table(d)
        self.assertEqual(lt["version"], "1.7")
        self.assertTrue(lt["checksum_ok"])
        struct.pack_into("<I", d, 0x14, crc ^ 1)
        self.assertFalse(cse.parse_layout_table(d)["checksum_ok"])

    def test_bpdt_entries_and_bounds(self):
        d = layout16()
        r = cse.parse_bpdt(d, 0x10000, 0x90000)
        names = [e["name"] for e in r["entries"]]
        self.assertIn("FTPR", names)
        self.assertEqual(r["entries"][0]["offset"], 0x11000)
        over = cse.parse_bpdt(bpdt([(2, 0x1000, 0x900000)]) + b"\x00" * 0x100, 0)
        self.assertFalse(over["entries"][0]["valid"])
        self.assertTrue(over["errors"])

    def test_bpdt_count_past_region(self):
        b = bytearray(bpdt([]))
        struct.pack_into("<H", b, 4, 60)
        self.assertTrue(cse.parse_bpdt(bytes(b), 0)["errors"])

    def test_data_fpt_beyond_initial_signature_scan(self):
        # CSME may put the data partition after its boot partitions, outside
        # the first 8 KiB signature scan. Follow the layout table instead.
        d = layout16(region_size=0x900000)
        data_off = 0x635000
        d[data_off:data_off + 0x40] = d[0x1000:0x1040]
        d[0x1000:0x1040] = b"\xff" * 0x40
        struct.pack_into("<II", d, 0x10, data_off, 0x5000)
        me = MeRegion(bytes(d))
        self.assertEqual(me.fpt_off, data_off)
        self.assertTrue(me.layout.startswith("CSE layout table"))
        self.assertIsNotNone(me.entry("FTPR"))
        self.assertEqual(me.entry("FTPR").offset, 0x11000)
        self.assertNotIn("$FPT partition table not found - ME region corrupted or not Intel ME", me.errors)
        self.assertNotIn("FTPR (main code partition) missing from FPT", me.errors)

    def test_me_region_uses_layout(self):
        me = MeRegion(bytes(layout16()))
        self.assertTrue(me.layout.startswith("CSE layout table"))
        self.assertIsNotNone(me.entry("FTPR"))
        self.assertNotIn("FTPR (main code partition) missing from FPT", me.errors)


class CpdHuffman(unittest.TestCase):
    def test_compressed_module_may_list_unpacked_size(self):
        # A Huffman module (bit 25 set) may list an unpacked size past the
        # partition end; a stored entry may not.
        part = bytearray(b"\x00" * 0x1000)
        part[0:0x10] = b"$CPD" + struct.pack("<I", 2) + bytes([1, 1, 0x10, 0]) + b"FTPR"
        part[0x10:0x28] = b"comp".ljust(12, b"\x00") + struct.pack("<III", 0x800 | (1 << 25), 0x2000, 0)
        part[0x28:0x40] = b"plain".ljust(12, b"\x00") + struct.pack("<III", 0x900, 0x2000, 0)
        from types import SimpleNamespace
        me = MeRegion.__new__(MeRegion)
        me.data, me.errors, me.cpd = bytes(part), [], {}
        me._parse_cpd(SimpleNamespace(offset=0, length=0x1000))
        self.assertIn("comp", me.cpd)
        self.assertNotIn("plain", me.cpd)
        self.assertEqual(me.errors, ["CPD entry plain exceeds its partition"])


if __name__ == "__main__":
    unittest.main()
