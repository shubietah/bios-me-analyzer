import struct
import unittest
from biostool.amd import fletcher32, inspect_amd


def directory(signature=b"$PSP", width=16):
    data = bytearray(16 + width)
    data[:4] = signature
    struct.pack_into("<I", data, 8, 1)
    struct.pack_into("<IIQ", data, 16, 1, 0x1000, 0xff001000)
    struct.pack_into("<I", data, 4, fletcher32(data[8:]))
    return data


class AMDTests(unittest.TestCase):
    def test_valid_psp_and_bios_directories(self):
        for magic, width in ((b"$PSP", 16), (b"$BHD", 24)):
            result = inspect_amd(bytes(directory(magic, width)))
            self.assertEqual(len(result["directories"]), 1)
            self.assertTrue(result["directories"][0]["checksum_ok"])
            self.assertIsNone(result["directories"][0]["entries"][0]["resolved_offset"])
            self.assertFalse(result["repair_supported"])

    def test_bad_checksum_diagnostic(self):
        data = directory()
        data[-1] ^= 1
        self.assertFalse(inspect_amd(bytes(data))["directories"][0]["checksum_ok"])

    def test_truncated_and_excessive_count_not_accepted(self):
        data = directory()
        self.assertFalse(inspect_amd(bytes(data[:-1]))["directories"])
        struct.pack_into("<I", data, 8, 0xffffffff)
        self.assertFalse(inspect_amd(bytes(data))["directories"])

    def test_checksum_known_vector(self):
        self.assertEqual(fletcher32(bytes(8)), 0xffffffff)
        with self.assertRaises(ValueError):
            fletcher32(b"x")


if __name__ == "__main__":
    unittest.main()
