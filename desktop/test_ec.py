"""EC/KBC firmware check; run with python3 desktop/test_ec.py.

Synthetic dumps built from the start bytes of real ENE KB9022, ITE IT8987E/IT8995 and
KB9012 dumps in the private corpus (see validation/EC_CHECK.md).
"""
import random
import struct
import unittest

from biostool import ec
from biostool.analyzer import Analysis

KB = 1024


def code(size=128 * KB, used=0.5, seed=1):  # noqa: D401
    """Plausible 8051 code: varied bytes over the used part, erased (FF) after it."""
    rnd = random.Random(seed)
    n = int(size * used)
    body = bytes(rnd.choice(b"\x90\xe0\xf0\x22\x12\x02\x74\x75\x54\x44\x60\x70\x80\xb4\xe4\x93\x10\x1c")
                 for _ in range(n))
    return bytearray(body + b"\xff" * (size - n))


def ene_kb9022(version=True):
    d = code()
    d[0:16] = bytes.fromhex("800e120020131114454e452048617275")
    d[0x10:0x14] = bytes.fromhex("901024e0")
    if version:
        tag = b"Ver: 0.47.08"
        d[0x800:0x800 + len(tag)] = tag
    return d


def ite(sig_gap=True, jump=b"\x02\x02\x00"):
    d = code()
    d[0:3] = jump
    sig = b"\xa5" * 7 + (b"\x94" if sig_gap else b"\xa5") + bytes.fromhex("85125a5aaa")
    d[0x40:0x40 + len(sig)] = sig
    d[0x200:0x210] = bytes.fromhex("901024e0540170 1e900f80e493600cb4".replace(" ", ""))
    tag = b"ITE Tech. Inc. EC 1.07.02"
    d[0x900:0x900 + len(tag)] = tag
    return d


class EcCheckTests(unittest.TestCase):
    def test_ene_short_jump_is_a_valid_start(self):
        A = ec.analyze_ec(ene_kb9022())
        self.assertEqual((A["family"], A["confidence"]), ("ene", "hi"))
        self.assertIn("r_reset_ok", [k for _, k, _ in A["reasons"]])
        self.assertLess(A["level"], 2)

    def test_ite_signature_with_chip_byte(self):
        for jump in (b"\x02\x02\x00", b"\x41\x00\x00"):  # LJMP 0x0200, AJMP 0x0200
            A = ec.analyze_ec(ite(jump=jump))
            keys = [k for _, k, _ in A["reasons"]]
            self.assertEqual((A["family"], A["confidence"]), ("ite", "hi"))
            self.assertIn("r_sig_ok", keys)
            self.assertIn("r_reset_ok", keys)
            self.assertEqual(A["level"], 0, A["reasons"])

    def test_start_jump_forms(self):
        self.assertEqual(ec.start_jump(b"\x02\x12\x34"), 0x1234)
        self.assertEqual(ec.start_jump(b"\x80\x0e\x00"), 0x10)
        self.assertEqual(ec.start_jump(b"\x80\xfe\x00"), 0x00)
        self.assertEqual(ec.start_jump(b"\x21\xc3\xff"), 0x1C3)
        self.assertEqual(ec.start_jump(b"\xff\xff\xff"), -1)

    def test_jump_into_erased_space_is_corrupted(self):
        d = ene_kb9022()
        d[0:3] = b"\x02\xf0\x00"
        d[0xF000:0xF100] = b"\xff" * 0x100
        A = ec.analyze_ec(d)
        self.assertEqual(A["level"], 2)
        self.assertIn("r_reset_bad", [k for _, k, _ in A["reasons"]])

    def test_damaged_ite_signature(self):
        d = ite()
        d[0x48:0x4D] = b"\x00" * 5
        A = ec.analyze_ec(d)
        self.assertEqual(A["level"], 2)
        self.assertIn("r_sig_bad", [k for _, k, _ in A["reasons"]])

    def test_mirrored_read(self):
        half = ene_kb9022()[:64 * KB]
        A = ec.analyze_ec(bytes(half) * 2)
        self.assertEqual(A["logical"], 64 * KB)
        self.assertIn("r_mirror", [k for _, k, _ in A["reasons"]])

    def test_blank_and_tiny(self):
        self.assertEqual(ec.analyze_ec(b"\xff" * (128 * KB))["level"], 2)
        self.assertEqual(ec.analyze_ec(b"\x02\x00\x10")["level"], 2)

    def test_bios_chip_under_ec_name(self):
        d = bytearray(b"\xff" * (2 * 1024 * KB))
        d[0x20000 + 0x28:0x20000 + 0x2C] = b"_FVH"
        A = ec.analyze_ec(d)
        self.assertEqual(A["bios_chip"], 0x20000)
        self.assertEqual([k for _, k, _ in A["reasons"]], ["r_bios_chip"])
        self.assertFalse(ec.looks_like_ec(d))

    def test_analyzer_reports_ec_dump(self):
        an = Analysis("ec.bin", bytes(ene_kb9022()))
        self.assertEqual(an.image_kind, "EC firmware (ENE)")
        size = [t for t in an.tests if t.name == "Image size"]
        self.assertEqual([t.status for t in size], ["PASS"])
        self.assertNotEqual(an.status, "FAIL")
        verdict = [t for t in an.tests if t.name == "EC verdict"]
        self.assertEqual(len(verdict), 1)


if __name__ == "__main__":
    unittest.main()
