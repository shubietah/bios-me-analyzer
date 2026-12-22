"""Negative compatibility checks; all data is synthetic."""
import unittest
from make_test_images import build_full_image
from biostool.analyzer import Analysis
from biostool.repair import transplant_region


class TransplantTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = bytes(build_full_image(with_password=False))
        cls.target = Analysis("synthetic", cls.data)

    def test_identical_region_no_output(self):
        result = transplant_region(self.target, "ME", self.data)
        self.assertFalse(result.changed)
        self.assertEqual(result.data, self.data)

    def test_equal_size_does_not_prove_compatibility(self):
        donor = bytearray(self.data)
        donor[self.target.ifd.region("ME").base + 0x10000] ^= 1
        result = transplant_region(self.target, "ME", donor)
        self.assertFalse(result.changed)
        self.assertEqual(result.data, self.data)
        self.assertTrue(any("compatibility is unverified" in line for line in result.log))

    def test_truncated_donor_cannot_resize_target(self):
        result = transplant_region(self.target, "ME", self.data[:0x10000])
        self.assertFalse(result.changed)
        self.assertEqual(result.data, self.data)
        self.assertTrue(any("bounds" in line for line in result.log))


if __name__ == "__main__":
    unittest.main()
