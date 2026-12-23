"""Downloaded ME file check; run with python3 desktop/test_me_candidate.py.

Synthetic ME 8 regions from make_me8_samples. The $SKU values are the ones read from
real ME 8 dumps in the private corpus (1.5MB: e01c11c1..., 5MB: 7f5cff0d...).
"""
import unittest

import make_me8_samples as m8
from biostool.analyzer import Analysis
from biostool import me_rebuild

SKU_5MB = bytes.fromhex("7f5cff0d0a430000")


def board(sku=m8.SKU_1_5MB, version=(8, 1, 0, 1248)):
    return Analysis("board.bin", bytes(m8.full_image(m8.me8_region(version=version, sku=sku))))


class CandidateTests(unittest.TestCase):
    def check(self, an, name, **kw):
        return me_rebuild.check_candidate(an, name, bytes(m8.me8_region(**kw)))

    def test_same_sku_fits(self):
        r = self.check(board(), "8.1.0.1248_1.5MB_PRD_RGN.bin")
        self.assertTrue(r["ok"], r["notes"])
        self.assertEqual(r["sku"]["token"], "1.5MB")

    def test_file_name_does_not_decide(self):
        r = self.check(board(), "8.1.0.1248_5MB_PRD_RGN.bin")
        self.assertTrue(r["ok"], r["notes"])
        self.assertTrue(any("file name says" in n for n in r["notes"]))
        r = self.check(board(), "8.1.0.1248_1.5MB_PRD_RGN.bin", sku=SKU_5MB)
        self.assertFalse(r["ok"])
        self.assertTrue(any("SKU mismatch" in n for n in r["notes"]))

    def test_unreadable_sku_is_not_confirmed(self):
        r = self.check(board(), "8.1.0.1248_1.5MB_PRD_RGN.bin", sku=b"\x00" * 8)
        self.assertFalse(r["ok"])
        r = self.check(board(sku=b"\x00" * 8), "8.1.0.1248_1.5MB_PRD_RGN.bin")
        self.assertFalse(r["ok"])
        self.assertTrue(any("board's SKU could not be read" in n for n in r["notes"]))

    def test_wrong_generation(self):
        r = self.check(board(), "9.5.20.1742_1.5MB_PRD_RGN.bin", version=(9, 5, 20, 1742))
        self.assertFalse(r["ok"])

    def test_full_image_candidate_is_cut_to_me_region(self):
        full = bytes(m8.full_image(m8.me8_region()))
        r = me_rebuild.check_candidate(board(), "donor_full.bin", full)
        self.assertTrue(r["ok"], r["notes"])
        self.assertEqual(len(r["data"]), 0x180000)

    def test_no_firmware(self):
        r = me_rebuild.check_candidate(board(), "x.bin", b"\xff" * 0x10000)
        self.assertFalse(r["ok"])
        self.assertFalse(r["compatibility_verified"])


if __name__ == "__main__":
    unittest.main()
