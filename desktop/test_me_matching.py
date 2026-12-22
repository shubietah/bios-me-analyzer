"""Run with python desktop/test_me_matching.py."""
import unittest
import json
import hashlib
from types import SimpleNamespace
from unittest.mock import patch
from biostool import me_rebuild

class MatchingTests(unittest.TestCase):
    def plan(self, names, token="CON_LP", version=(11, 8, 50, 1234), family="CSME", size=0x200000):
        me = SimpleNamespace(version=version,
                             version_str="%d.%d.%d.%d" % version, family=family,
                             data=bytes(size), mfs_state=lambda: (None, 0),
                             sku_info={"token": token, "label": token, "source": "test fixture"})
        fam = "CSME" if version[0] >= 11 else "ME"
        with patch.object(me_rebuild, "_db", return_value={"fam": {fam: names}}):
            return me_rebuild.rebuild_plan(SimpleNamespace(me=me))

    def test_wrong_sku_not_selected(self):
        p = self.plan(["11.8.50.1234_COR_LP_RGN"])
        self.assertIsNone(p["file_name"])
        self.assertFalse(p["compatibility_verified"])

    def test_nearest_not_selected(self):
        p = self.plan(["11.8.50.1235_CON_LP_RGN"])
        self.assertIsNone(p["file_name"])
        self.assertTrue(p["firmware"]["nearest"])

    def test_exact_candidate_unverified(self):
        p = self.plan(["11.8.50.1234_CON_LP_RGN"])
        self.assertEqual(p["file_name"], "11.8.50.1234_CON_LP_PRD_RGN.bin")
        self.assertEqual(p["match_status"], "unverified_exact_candidate")
        self.assertFalse(p["compatibility_verified"])

    def test_plan_is_json_serializable(self):
        p = self.plan(["11.8.50.1234_CON_LP_RGN"])
        self.assertEqual(json.loads(json.dumps(p))["file_name"], p["file_name"])

    def test_extracted_not_default(self):
        p = self.plan(["11.8.50.1234_CON_LP_EXTR"])
        self.assertIsNone(p["file_name"])
        self.assertEqual(len(p["firmware"]["exact"]), 1)

    def test_ambiguous_platform_not_default(self):
        # Firmware names the SKU type but not the platform (e.g. CSME 11 before 1205).
        p = self.plan(["11.8.50.1234_CON_LP_RGN", "11.8.50.1234_CON_H_RGN"], token="CON")
        self.assertIsNone(p["file_name"])

    def test_malformed_database_rows_ignored(self):
        for row in ("11.8_CON_LP_RGN", "11.8.50.x_CON_LP_RGN", "11.8.50.1234.5_CON_LP_RGN", "11.8.50.-1_CON_LP_RGN", 123):
            self.assertIsNone(self.plan([row])["file_name"])

    def test_sku_token_cannot_match_prefix(self):
        p = self.plan(["11.8.50.1234_CONFLICT_LP_RGN"])
        self.assertIsNone(p["file_name"])

    def test_unknown_sku_is_not_compatible(self):
        with patch.object(me_rebuild, "sku_token", return_value=(None, None)):
            p = self.plan(["11.8.50.1234_CON_LP_RGN"])
        self.assertIsNone(p["file_name"])
        self.assertFalse(p["firmware"]["exact"][0]["sku_hint_match"])

    def test_download_hash_is_not_compatibility_proof(self):
        candidate = {"hash_records": [{"algorithm": "sha256", "digest": hashlib.sha256(b"test").hexdigest()}]}
        result = me_rebuild.verify_candidate_bytes(candidate, b"test")
        self.assertEqual(result["hash_status"], "match")
        self.assertFalse(result["compatibility_verified"])
        self.assertEqual(me_rebuild.verify_candidate_bytes(candidate, b"other")["hash_status"], "mismatch")
        self.assertEqual(me_rebuild.verify_candidate_bytes({}, b"test")["hash_status"], "unavailable")

    # --- SKU comes from firmware fields, never from region size -------------
    def test_oversized_region_keeps_firmware_sku(self):
        # HP Pavilion 15-P020SW: 1.5MB ME 9.5 firmware in a 4 MB region.
        p = self.plan(["9.5.20.1742_5MB_RGN", "9.5.20.1742_1.5MB_RGN"], token="1.5MB",
                      version=(9, 5, 20, 1742), family="ME 9", size=0x3FF000)
        self.assertEqual(p["file_name"], "9.5.20.1742_1.5MB_PRD_RGN.bin")

    def test_lp_board_never_gets_h_file(self):
        # HP 250 G7: CSME 12 CON LP; the index only has CON_H as RGN.
        p = self.plan(["12.0.20.1307_CON_H_BA_RGN", "12.0.20.1307_COR_H_BA_RGN",
                       "12.0.20.1307_CON_LP_C_EXTR"], token="CON_LP", version=(12, 0, 20, 1307))
        self.assertIsNone(p["file_name"])
        names = [f["name"] for f in p["firmware"]["exact"] if f["sku_hint_match"]]
        self.assertEqual(names, ["12.0.20.1307_CON_LP_C_EXTR"])

    def test_no_firmware_sku_no_candidate_even_for_big_region(self):
        p = self.plan(["9.5.20.1742_5MB_RGN"], token=None, version=(9, 5, 20, 1742), family="ME 9", size=0x5FF000)
        self.assertIsNone(p["file_name"])
        self.assertIn("confirm", p["sku_hint"].lower())

    def test_me6_mobile_and_desktop_are_distinct(self):
        p = self.plan(["6.1.0.1042_5MB_MB_RGN", "6.1.0.1042_5MB_DT_RGN"], token="5MB_MB",
                      version=(6, 1, 0, 1042), family="ME 6")
        self.assertEqual(p["file_name"], "6.1.0.1042_5MB_MB_PRD_RGN.bin")

    def test_pdm_variants_stay_ambiguous(self):
        p = self.plan(["11.6.25.1229_CON_LP_C_NPDM_RGN", "11.6.25.1229_CON_LP_C_YPDM_RGN"],
                      version=(11, 6, 25, 1229))
        self.assertIsNone(p["file_name"])


if __name__ == "__main__":
    unittest.main()
