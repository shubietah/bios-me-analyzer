"""VSS NVRAM store and variable parsing; run with python3 desktop/test_nvram_vss.py.

Synthetic stores built from the layouts seen on real HP/Insyde/Toshiba dumps and
cross-checked with UEFIExtract (see validation/UEFI_NVRAM_CHECK.md).
"""
import struct
import unittest
import uuid

from biostool.uefi import BiosRegion
from biostool import unlock

GUID = uuid.UUID("8BE4DF61-93CA-11D2-AA0D-00E098032B8C").bytes_le


def name_bytes(name):
    return (name + "\x00").encode("utf-16-le")


def std_var(name, data, state=0x3F, attr=0x7):
    n = name_bytes(name)
    return struct.pack("<HBBIII", 0x55AA, state, 0, attr, len(n), len(data)) + GUID + n + data


def auth_var(name, data, state=0x3F, attr=0x27):
    n = name_bytes(name)
    head = struct.pack("<HBBIQ", 0x55AA, state, 0, attr, 5) + bytes(16) + struct.pack("<III", 0, len(n), len(data))
    return head + GUID + n + data


def apple_var(name, data, state=0x3F):
    n = name_bytes(name)
    return (struct.pack("<HBBIII", 0x55AA, state, 0, 0x80000007, len(n), len(data)) + GUID
            + struct.pack("<I", 0x12345678) + n + data)


def intel_var(name, data, state=0xFC):
    n = name_bytes(name)
    return struct.pack("<HBBII", 0x55AA, state, 0, 0x7, 0x1C + len(n) + len(data)) + GUID + n + data


def store(body, size=None):
    size = 0x10 + len(body) if size is None else size
    return b"$VSS" + struct.pack("<IBBHI", size, 0x5A, 0xFE, 0, 0) + body


def image(*parts, pad=0x2000):
    data = bytearray(b"\xff" * pad)
    off = 0x100
    places = []
    for p in parts:
        data[off:off + len(p)] = p
        places.append(off)
        off += len(p) + 0x100
    return data, places


class VssStoreTests(unittest.TestCase):
    def test_unwritten_size_store_runs_to_last_variable(self):
        body = std_var("Lang", b"eng") + std_var("Timeout", b"\x05\x00")
        data, (at,) = image(store(body, size=0xFFFFFFFF))
        parsed = BiosRegion(data)
        self.assertEqual(parsed.warnings, [])
        self.assertEqual([v.name for v in parsed.variables], ["Lang", "Timeout"])
        self.assertEqual(parsed.nvram_stores, [("VSS", at, 0x10 + len(body))])

    def test_unwritten_size_blank_store_is_unused(self):
        data, _ = image(store(b"", size=0xFFFFFFFF))
        parsed = BiosRegion(data)
        self.assertEqual(parsed.warnings, [])
        self.assertEqual(parsed.nvram_stores, [])

    def test_signature_inside_code_is_not_a_store(self):
        code = b"$VSS" + bytes.fromhex("75108078085a750a807809fe750433c040c383f9")
        data, _ = image(code)
        parsed = BiosRegion(data)
        self.assertEqual(parsed.warnings, [])
        self.assertEqual(parsed.nvram_stores, [])

    def test_bad_size_with_variables_is_reported_at_image_offset(self):
        data, (at,) = image(store(std_var("Lang", b"eng"), size=0x7FFFFFF0))
        parsed = BiosRegion(data, base_in_image=0x200000)
        self.assertEqual(len(parsed.warnings), 1)
        self.assertIn("0x%X" % (0x200000 + at), parsed.warnings[0])

    def test_header_kinds(self):
        body = (auth_var("PK", b"\x01" * 9) + apple_var("boot-args", b"-v")
                + intel_var("Setup", b"\x00" * 6) + std_var("Lang", b"eng"))
        data, (at,) = image(store(body))
        parsed = BiosRegion(data)
        self.assertEqual(parsed.warnings, [])
        got = [(v.name, v.data_len, bytes(data[v.data_off:v.data_off + v.data_len])) for v in parsed.variables]
        self.assertEqual(got, [("PK", 9, b"\x01" * 9), ("boot-args", 2, b"-v"),
                               ("Setup", 6, b"\x00" * 6), ("Lang", 3, b"eng")])

    def test_parsing_stops_at_first_non_variable(self):
        body = std_var("Lang", b"eng") + b"\x00\x11" + std_var("Hidden", b"x")
        data, _ = image(store(body))
        self.assertEqual([v.name for v in BiosRegion(data).variables], ["Lang"])

    def test_vss2_variables_may_be_aligned(self):
        first = std_var("A", b"x")  # 0x20 + 4 + 1 = 0x25 bytes, next at 0x28
        body = first + b"\x00" * ((-len(first)) % 4) + std_var("B", b"yy")
        sig = b"$VS2" + struct.pack("<IBBHI", 0x10 + len(body), 0x5A, 0xFE, 0, 0)
        data, _ = image(sig + body)
        self.assertEqual([v.name for v in BiosRegion(data).variables], ["A", "B"])


class InsydePasswordHintTests(unittest.TestCase):
    def scan(self, *variables):
        data, _ = image(store(b"".join(variables)), b"InsydeH2O" * 4)
        region = BiosRegion(data)
        self.assertEqual(region.vendor, "Insyde H2O")
        return [(f.confidence, f.where) for f in unlock.scan_passwords(data, region)
                if f.offset is not None]

    def test_custom_settings_are_not_password_hints(self):
        found = self.scan(std_var("Custom", b"\x01"), std_var("CustomPlatformLang", b"en"),
                          std_var("MeSetupStorageCustom", b"\x00"))
        self.assertEqual(found, [])

    def test_name_hint_is_low_and_live_copy_only(self):
        found = self.scan(std_var("SaveHddPassword", b"\x00", state=0x3D),
                          std_var("SaveHddPassword", b"\x01", state=0x3F))
        self.assertEqual(found, [("low", "NVRAM var 'SaveHddPassword'")])

    def test_name_hints_are_not_cleared_automatically(self):
        data, _ = image(store(std_var("SystemLockVariable", b"\x01\x02")), b"InsydeH2O" * 4)
        region = BiosRegion(data)
        findings = unlock.scan_passwords(data, region)
        self.assertTrue(findings)
        buf = bytearray(data)
        self.assertEqual(unlock.clear_findings(buf, findings, only_confidence=("high", "medium")), [])
        self.assertEqual(buf, data)


if __name__ == "__main__":
    unittest.main()
