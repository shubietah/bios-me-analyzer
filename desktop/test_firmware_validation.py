"""Read-only parser regressions; run with python3 desktop/test_firmware_validation.py."""
import struct
import unittest
import uuid

from biostool.me import MeRegion, FptEntry
from biostool.uefi import BiosRegion, FFS2
from biostool.analyzer import Analysis
from biostool.identification import identify_container, CAPSULE_GUIDS


def volume(length=4096, header=0x48):
    data = bytearray(4096)
    data[0x10:0x20] = uuid.UUID(FFS2).bytes_le
    struct.pack_into("<Q", data, 0x20, length)
    data[0x28:0x2c] = b"_FVH"
    struct.pack_into("<H", data, 0x30, header)
    if 0x38 <= header <= len(data) and header % 2 == 0:
        checksum = -sum(struct.unpack_from("<%dH" % (header // 2), data)) & 0xffff
        struct.pack_into("<H", data, 0x32, checksum)
    return data


class ValidationTests(unittest.TestCase):
    def test_archive_not_treated_as_spi(self):
        data = b"PK\x03\x04" + bytes(4092)
        parsed = Analysis("misleading.bin", data)
        self.assertEqual(parsed.image_kind, "ZIP archive")
        self.assertIsNone(parsed.me)
        self.assertFalse(parsed.container["signature_verified"])

    def test_capsule_bounds(self):
        guid = uuid.UUID(next(iter(CAPSULE_GUIDS))).bytes_le
        for header, size, valid in ((28, 32, True), (28, 33, False), (27, 32, False), (32, 32, False)):
            data = guid + struct.pack("<III", header, 0, size) + bytes(4)
            result = identify_container(data)
            self.assertEqual(not result["errors"], valid)
            self.assertEqual(result["payload_offset"], header if valid else None)
        self.assertTrue(identify_container(guid)["errors"])

    def test_valid_volume(self):
        parsed = BiosRegion(volume())
        self.assertEqual(len(parsed.volumes), 1)
        self.assertTrue(parsed.volumes[0].checksum_ok)

    def test_truncated_volume_rejected(self):
        parsed = BiosRegion(volume(length=4097))
        self.assertFalse(parsed.volumes)
        self.assertTrue(parsed.warnings)

    def test_invalid_volume_headers(self):
        for header in (0, 0x37, 0x39, 4098):
            with self.subTest(header=header):
                self.assertFalse(BiosRegion(volume(header=header)).volumes)

    def test_bad_checksum_reported(self):
        data = volume()
        data[0x38] ^= 1
        parsed = BiosRegion(data)
        self.assertFalse(parsed.volumes[0].checksum_ok)
        self.assertTrue(any(t.name == "BIOS structure" for t in Analysis("synthetic", data).tests))

    def test_store_cannot_extend_past_image(self):
        data = bytearray(256)
        data[224:228] = b"$VSS"
        struct.pack_into("<I", data, 228, 64)
        self.assertFalse(BiosRegion(data).nvram_stores)

    def test_variable_cannot_extend_past_store(self):
        data = bytearray(256)
        data[:4] = b"$VSS"
        struct.pack_into("<I", data, 4, 64)
        struct.pack_into("<H", data, 16, 0x55aa)
        struct.pack_into("<II", data, 24, 8, 60)
        parsed = BiosRegion(data)
        self.assertFalse(parsed.variables)
        self.assertTrue(parsed.warnings)

    def test_short_unusual_fpt_never_raises(self):
        data = bytearray(256)
        data[-4:] = b"$FPT"
        parsed = MeRegion(data)
        self.assertTrue(parsed.fpt_broken)
        self.assertIn("Truncated FPT header", parsed.errors)

    def test_non_decimal_date_remains_unknown(self):
        data = bytearray(256)
        struct.pack_into("<I", data, 0x14, 0x20261a01)
        data[0x1c:0x20] = b"$MN2"
        struct.pack_into("<4H", data, 0x24, 19, 0, 1, 1234)
        parsed = MeRegion(data)
        self.assertEqual(parsed.version, (19, 0, 1, 1234))
        self.assertIsNone(parsed.build_date)

    def test_cpd_table_and_entry_bounds(self):
        for count, offset, length in ((128, 0, 0), (1, 0xff, 2)):
            data = bytearray(256)
            data[0x40:0x44] = b"$CPD"
            struct.pack_into("<I", data, 0x44, count)
            data[0x4a] = 0x10
            struct.pack_into("<II", data, 0x5c, offset, length)
            parsed = MeRegion(data)
            parsed._parse_cpd(FptEntry("FTPR", "", 0x40, 0x80, 0, 0))
            self.assertFalse(parsed.cpd)
            self.assertTrue(any("CPD" in e for e in parsed.errors))

    def test_short_inputs_do_not_raise(self):
        for size in (0, 1, 3, 15, 31, 63, 255):
            Analysis("synthetic", bytes(size))


if __name__ == "__main__":
    unittest.main()
