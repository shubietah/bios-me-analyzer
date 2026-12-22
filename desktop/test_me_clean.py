"""ME data clean offsets; run with python3 desktop/test_me_clean.py.

In a CSME 12+ region with a CSE layout table the $FPT sits in the Data partition and its
entry offsets count from that partition (checked with UEFIExtract on a real CSME 12 dump).
"""
import types
import unittest

from biostool.me import MeRegion
from biostool import repair
from test_cse_structures import layout16


def fake_analysis(region):
    return types.SimpleNamespace(me=MeRegion(bytes(region)), ifd=None, data=bytes(region))


class MeCleanOffsets(unittest.TestCase):
    def region(self):
        d = layout16()
        d[0x3000:0x4000] = b"\x5a" * 0x1000  # MFS body: Data partition 0x1000 + entry offset 0x2000
        d[0x2000:0x3000] = b"\x11" * 0x1000  # neighbour inside the Data partition
        return d

    def test_entry_start_counts_from_data_partition(self):
        me = MeRegion(bytes(self.region()))
        self.assertTrue(me.layout_table)
        self.assertEqual(me.entry_start(me.entry("MFS")), 0x3000)

    def test_clean_blanks_only_mfs(self):
        d = self.region()
        r = repair.clean_me_data(fake_analysis(d))
        self.assertTrue(r.changed, r.log)
        changed = [i for i in range(len(d)) if d[i] != r.data[i]]
        self.assertEqual((changed[0], changed[-1] + 1), (0x3000, 0x4000))
        self.assertEqual(r.data[0x2000:0x3000], bytes(d[0x2000:0x3000]))

    def test_csme11_plus_clean_warns_about_fit_settings(self):
        an = fake_analysis(self.region())
        an.me.version = (12, 0, 20, 1307)
        r = repair.clean_me_data(an)
        self.assertTrue(r.changed)
        self.assertTrue(any("OEM FIT configuration" in line for line in r.log), r.log)

    def test_me_cleaner_refuses_layout_table(self):
        r = repair.me_cleaner_full(fake_analysis(self.region()))
        self.assertFalse(r.changed)
        self.assertIn("CSE layout table", r.log[0])


if __name__ == "__main__":
    unittest.main()
