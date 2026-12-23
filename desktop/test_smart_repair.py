"""Smart repair flow (milestone 13) and the $FPT checksum range; run with python3 desktop/test_smart_repair.py.

Synthetic images only. The real-dump checks (stock ME on 3 boards, clean-me equal to the existing
repair, checksum fix restoring the original on 5 boards) are in validation/SMART_REPAIR_CHECK.md."""
import struct
import unittest

from biostool.analyzer import Analysis
from biostool.me import MeRegion
from biostool import smart_repair as sr
import make_test_images as mk
from test_cse_structures import layout16
from test_me_clean import fake_analysis
from biostool import repair


class FptChecksumRange(unittest.TestCase):
    def test_layout_table_fix_uses_header_only(self):
        good = layout16()
        me = MeRegion(bytes(good))
        self.assertTrue(me.layout_table)
        o = me.fpt_off
        # make the good region checksum valid over the 0x20-byte header, then break it
        good[o + 0x0B] = 0
        good[o + 0x0B] = (0x100 - sum(good[o:o + 0x20])) & 0xFF
        good[o - 0x10:o] = bytes(range(1, 17))           # non-zero bytes in front: must not be summed
        self.assertTrue(MeRegion(bytes(good)).checksum_ok)
        bad = bytearray(good)
        bad[o + 0x0B] ^= 0x5A
        r = repair.fix_me_checksum(fake_analysis(bad))
        self.assertTrue(r.changed)
        self.assertEqual(r.data, bytes(good))


def full_image(**kw):
    """The selftest image, with a filled BIOS region and an x86 reset vector so it reads as a good chip read."""
    img = mk.build_full_image(**kw)
    an = Analysis("t", bytes(img))
    b = an.ifd.region("BIOS")
    pat = bytes(range(256)) * 16
    for o in range(b.base, b.end - 0x10000, 0x10000):
        if all(x == 0xFF for x in img[o:o + 64]):
            img[o:o + len(pat)] = pat
    img[b.end - 16] = 0xE9
    return img


class SmartRepair(unittest.TestCase):
    def test_bad_checksum_is_proposed_fixed_and_verified(self):
        img = full_image(bad_me_checksum=True)
        an = Analysis("bad.bin", bytes(img))
        # the synthetic ME has a stub code directory the parser flags; keep only the checksum problem
        an.me.errors = [e for e in an.me.errors if e.startswith("FPT header checksum mismatch")]
        P = sr.plan(an)
        self.assertIsNone(P["stop"])
        self.assertIn("me-checksum", P["proposed"])
        res, out = sr.apply(an, ["me-checksum"])
        self.assertTrue(res["ok"], res)
        me = an.ifd.region("ME")
        self.assertTrue(all(me.base <= c["start"] and c["end"] <= me.end for c in res["changes"]))
        self.assertEqual(out[:me.base], bytes(img[:me.base]))
        self.assertEqual(out[me.end:], bytes(img[me.end:]))
        self.assertTrue(Analysis("out", out).me.checksum_ok)

    def test_good_dump_refuses_unneeded_fix(self):
        an = Analysis("good.bin", bytes(full_image()))
        res, out = sr.apply(an, ["me-checksum"])
        self.assertIsNone(out)
        self.assertTrue(res["log"][-1].startswith("Refused me-checksum"))
        res, out = sr.apply(an, ["format-chip"])
        self.assertIsNone(out)

    def test_stock_me_needs_a_checked_file(self):
        an = Analysis("good.bin", bytes(full_image()))
        cand = bytes(mk.build_me_region(0x200000))
        P = sr.plan(an, [("me.bin", cand)])
        self.assertEqual(len(P["candidates"]), 1)
        if not P["candidates"][0]["ok"]:
            res, out = sr.apply(an, ["stock-me"], [("me.bin", cand)])
            self.assertIsNone(out)

    def test_bad_read_stops_before_repair(self):
        an = Analysis("blank.bin", b"\xff" * (8 << 20))
        P = sr.plan(an)
        self.assertIsNotNone(P["stop"])
        res, out = sr.apply(an, ["me-checksum"])
        self.assertIsNone(out)

    def test_report_json_has_no_raw_bytes(self):
        an = Analysis("bad.bin", bytes(full_image(bad_me_checksum=True)))
        res, _ = sr.apply(an, ["me-checksum"])
        js = sr.report_json(res)
        self.assertIn('"applied"', js)
        self.assertNotIn("_data", js)


if __name__ == "__main__":
    unittest.main()
