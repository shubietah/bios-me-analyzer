import copy
import struct
import unittest
from biostool.analyzer import Analysis
from biostool.ifd import FlashDescriptor
from biostool.multichip import check_layout, join_chips, split_chips, strip_padding, _reset_vector


def two_chip_board(c1=0x200000, c2=0x400000, v1=True):
    """Chip 1 with an Intel descriptor declaring two chips (IFD v1 3-bit densities,
    the encoding seen on real 6/7/8-series boards: E5430 0x1C, C50-A 0x1A, 3521 0x13)."""
    dens = {0x200000: 2, 0x400000: 3, 0x800000: 4}
    chip1 = bytearray(b"\xff" * c1)
    struct.pack_into("<I", chip1, 0x10, 0x0FF0A55A)
    fcba, frba, fmba = 0x30, 0x40, 0x60
    struct.pack_into("<I", chip1, 0x14, (fcba >> 4) | (1 << 8) | ((frba >> 4) << 16) | (2 << 24))
    struct.pack_into("<I", chip1, 0x18, (fmba >> 4) | (3 << 8))
    flcomp = (dens[c1] | dens[c2] << 3) if v1 else (dens[c1] | dens[c2] << 4) | (6 << 17)
    struct.pack_into("<I", chip1, fcba, flcomp)
    total = c1 + c2
    rv = lambda b, l: ((b >> 12) & 0x7FFF) | (((l >> 12) & 0x7FFF) << 16)
    for i, v in enumerate([rv(0, 0xFFF), rv(0x100000, total - 1), rv(0x1000, 0xFFFFF), 0x7FFF, 0x7FFF]):
        struct.pack_into("<I", chip1, frba + 4 * i, v)
    chip1[0x1000:0x2000] = b"\x00" * 0x1000
    chip2 = bytearray(b"\x00" * c2)
    chip2[-16:] = bytes.fromhex("9090e99bf8000000000000000000e0ff")
    return bytes(chip1), bytes(chip2)


class MultiChipTests(unittest.TestCase):
    def test_nonstandard_sizes_and_padding_preserved(self):
        chips = [("first", b"abc" + b"\xff" * 11), ("second", b"\0" * 7)]
        data, manifest = join_chips(chips)
        self.assertEqual(data, chips[0][1] + chips[1][1])
        self.assertEqual(split_chips(data, manifest), chips)

    def test_changed_bytes_rejected(self):
        data, manifest = join_chips([("a", b"abc"), ("b", b"def")])
        with self.assertRaisesRegex(ValueError, "hash"):
            split_chips(data[:-1] + b"x", manifest)

    def test_bad_layout_rejected(self):
        data, manifest = join_chips([("a", b"abc"), ("b", b"def")])
        for key, value in (("offset", 2), ("size", 4), ("sha256", "bad")):
            changed = copy.deepcopy(manifest)
            changed["chips"][1][key] = value
            with self.assertRaises(ValueError):
                split_chips(data, changed)

    def test_no_chip_order_guessing(self):
        with self.assertRaises(ValueError):
            join_chips([("only", b"abc")])
        forward, _ = join_chips([("a", b"abc"), ("b", b"def")])
        reverse, _ = join_chips([("b", b"def"), ("a", b"abc")])
        self.assertNotEqual(forward, reverse)


class DescriptorCheckTests(unittest.TestCase):
    def test_ifd_v1_three_bit_densities(self):
        c1, _ = two_chip_board(0x200000, 0x400000, v1=True)
        self.assertEqual(FlashDescriptor(c1).components(), [0x200000, 0x400000])

    def test_ifd_v2_four_bit_densities(self):
        c1, _ = two_chip_board(0x400000, 0x200000, v1=False)
        self.assertEqual(FlashDescriptor(c1).components(), [0x400000, 0x200000])

    def test_matching_pair_ok_with_reset_vector(self):
        c1, c2 = two_chip_board()
        rep = check_layout([("u1", c1), ("u2", c2)])
        self.assertTrue(rep["ok"])
        self.assertTrue(rep["reset_vector_at_top"])

    def test_reversed_order_refused(self):
        c1, c2 = two_chip_board()
        rep = check_layout([("u2", c2), ("u1", c1)])
        self.assertFalse(rep["ok"])
        self.assertTrue(any("chip 2" in p for p in rep["problems"]))

    def test_padding_found_and_only_ff_is_stripped(self):
        # Dell Latitude E5430: chip 1 file was 8 MB + 64 bytes of 0xFF.
        c1, c2 = two_chip_board()
        rep = check_layout([("u1", c1 + b"\xff" * 64), ("u2", c2)])
        self.assertFalse(rep["ok"])
        self.assertEqual(rep["padding"], [1])
        fixed, removed = strip_padding([("u1", c1 + b"\xff" * 64), ("u2", c2)], rep)
        self.assertEqual(removed[0]["bytes"], 64)
        self.assertTrue(check_layout(fixed)["ok"])
        rep2 = check_layout([("u1", c1 + b"\x00" * 64), ("u2", c2)])
        kept, removed2 = strip_padding([("u1", c1 + b"\x00" * 64), ("u2", c2)], rep2)
        self.assertEqual(removed2, [])
        self.assertEqual(len(kept[0][1]), len(c1) + 64)

    def test_short_chip_refused(self):
        c1, c2 = two_chip_board()
        self.assertFalse(check_layout([("u1", c1), ("u2", c2[:-1])])["ok"])

    def test_chip1_only_reads_as_incomplete_not_truncated(self):
        c1, _ = two_chip_board()
        an = Analysis("u1", c1)
        names = {t.name: t for t in an.tests}
        self.assertEqual(names["Flash chips"].status, "WARN")
        self.assertIn("chip 1 only", names["Flash chips"].detail)
        self.assertFalse(any(t.name == "Region bounds" and t.status == "FAIL" for t in an.tests))

    def test_badly_joined_image_warned(self):
        c1, c2 = two_chip_board()
        an = Analysis("joined", c1 + b"\xff" * 64 + c2)
        self.assertTrue(any(t.name == "Flash chips" and t.status == "WARN" for t in an.tests))

    def test_reset_vector_forms(self):
        self.assertTrue(_reset_vector(bytes.fromhex("0f09e92bfb000000000000000000f4ff")))  # Insyde WBINVD; JMP
        self.assertTrue(_reset_vector(bytes.fromhex("9090e93bfc000000fc0000000000f2ff")))  # AMI NOP NOP JMP
        self.assertFalse(_reset_vector(b"\xff" * 16))


if __name__ == "__main__":
    unittest.main()
