"""Board identity reader (read-only); run with python3 desktop/test_identity.py.

All values are invented. Layouts follow SMBIOS type 1-3, the AMI NVAR ServiceTag variable,
the Apple Fsys store and the Intel GbE region.
"""
import struct
import unittest
import zlib

from biostool import identity
from biostool.analyzer import Analysis

UUID = bytes(range(0x10, 0x20))


def smbios1(manufacturer=b"Example Corp", product=b"Model 15", serial=b"SN0042XYZ", sku=b"SKU-1", family=b"Laptops"):
    head = struct.pack("<BBH", 1, 0x1B, 0x0001) + bytes([1, 2, 3, 4]) + UUID + bytes([6, 5, 6])
    strings = b"\0".join([manufacturer, product, b"1.0", serial, sku, family]) + b"\0\0"
    return head + strings


def smbios2():
    head = struct.pack("<BBH", 2, 0x0F, 0x0002) + bytes([1, 2, 3, 4, 0]) + bytes(6)
    return head + b"Example Corp\0Board 7\0A01\0BRD123456\0\0"


def image(*parts, size=0x40000, brand=b""):
    d = bytearray(b"\xff" * size)
    off = 0x1000
    for p in parts:
        d[off:off + len(p)] = p
        off += len(p) + 0x200
    if brand:
        d[size - 0x1000:size - 0x1000 + len(brand)] = brand
    return bytes(d)


def fsys(records):
    body = b"".join(bytes([len(k)]) + k + struct.pack("<H", len(v)) + v for k, v in records) + b"\x03EOF"
    size = 11 + len(body) + 4
    size = max(size, 0x40)
    blob = bytearray(b"Fsys" + b"\x00" * 5 + struct.pack("<H", size) + body)
    blob += b"\x00" * (size - 4 - len(blob))
    blob += struct.pack("<I", zlib.crc32(bytes(blob)) & 0xFFFFFFFF)
    return bytes(blob)


class IdentityTests(unittest.TestCase):
    def fields(self, data):
        out, _ = identity.identity_fields(data)
        return {(f["group"], f["name"]): f["text"] for f in out}

    def test_smbios_type1_and_2(self):
        got = self.fields(image(smbios1(), smbios2()))
        self.assertEqual(got[("System", "Manufacturer")], "Example Corp")
        self.assertEqual(got[("System", "Serial number")], "SN0042XYZ")
        self.assertEqual(got[("System", "UUID")], identity.uuid_str(UUID, 0))
        self.assertEqual(got[("Baseboard", "Board serial")], "BRD123456")

    def test_placeholder_is_marked(self):
        out, _ = identity.identity_fields(image(smbios1(serial=b"To Be Filled By O.E.M.")))
        ser = [f for f in out if f["name"] == "Serial number"][0]
        self.assertTrue(ser["ph"])

    def test_bad_string_table_is_ignored(self):
        bad = bytearray(smbios1())
        bad[0x1B + 3] = 0x07  # a control byte inside the first string
        self.assertEqual(self.fields(image(bytes(bad))), {})

    def test_dmi_store(self):
        got = self.fields(image(b"$DMI" + b"\x00" * 12 + smbios1(serial=b"DMI777")))
        self.assertEqual(got[("System", "Serial number")], "DMI777")

    def test_dell_service_tag_from_variable(self):
        var = b"NVAR\x15\x00\xff\xff\xff\x83\x05ServiceTag\x00" + b"7ZX42K1" + b"NVAR"
        got = self.fields(image(var, brand=b"Dell Inc"))
        self.assertEqual(got[("Dell", "Service tag")], "7ZX42K1")

    def test_dell_blank_service_tag_gives_nothing(self):
        var = b"NVAR\x15\x00\xff\xff\xff\x83\x05ServiceTag\x00\x01NVAR"
        self.assertEqual(self.fields(image(var, brand=b"Dell Inc")), {})

    def test_hp_pattern_needs_hp_signature(self):
        tag = b"\x00CND1234ABC\x00"
        self.assertEqual(self.fields(image(tag)), {})
        self.assertEqual(self.fields(image(tag, brand=b"HP Inc"))[("HP", "Serial number")], "CND1234ABC")

    def test_apple_fsys(self):
        store = fsys([(b"ssn", b"C02XL0EXAMPL"), (b"MAC", bytes.fromhex("a4b1c2d3e4f5"))])
        out, _ = identity.identity_fields(image(store))
        got = {(f["name"], f["text"], f["where"].endswith("CRC bad")) for f in out}
        self.assertIn(("Serial number", "C02XL0EXAMPL", False), got)
        self.assertIn(("MAC address", "A4:B1:C2:D3:E4:F5", False), got)

    def test_analyzer_lists_identity_without_changing_bytes(self):
        data = image(smbios1())
        an = Analysis("id.bin", data)
        rows = [t for t in an.tests if t.name == "Board identity"]
        self.assertEqual(len(rows), 1)
        self.assertIn("SN0042XYZ", rows[0].detail)
        self.assertEqual(an.data, data)


if __name__ == "__main__":
    unittest.main()
