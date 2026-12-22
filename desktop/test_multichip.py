import copy
import unittest
from biostool.multichip import join_chips, split_chips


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


if __name__ == "__main__":
    unittest.main()
