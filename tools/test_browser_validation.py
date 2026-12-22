"""Exercise the actual offline page in Chromium, without GitHub Actions.

Requires Python Playwright and Chromium (or BIOSME_CHROMIUM path).
"""
import os
from pathlib import Path
import shutil
import sys
import unittest

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "desktop"))
from test_firmware_validation import volume
from biostool.uefi import BiosRegion
import test_me_matching


class BrowserValidation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.runtime = sync_playwright().start()
        executable = os.environ.get("BIOSME_CHROMIUM") or shutil.which("chromium")
        cls.browser = cls.runtime.chromium.launch(executable_path=executable,
                                                  args=["--no-sandbox"])
        cls.page = cls.browser.new_page()
        cls.errors = []
        cls.page.on("pageerror", lambda error: cls.errors.append(str(error)))
        cls.page.goto((ROOT / "web/biosme_web.html").as_uri())
        cls.page.wait_for_function("typeof rebuildPlan === 'function'")

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.runtime.stop()

    def test_volume_parity(self):
        for data in (volume(), volume(length=4097), volume(header=0x39)):
            desktop = BiosRegion(data)
            browser = self.page.evaluate("d => scanBios(new Uint8Array(d), 0)", list(data))
            self.assertEqual(browser["volumes"], len(desktop.volumes))
            self.assertEqual(bool(browser["warnings"]), bool(desktop.warnings))

    def test_matching_parity(self):
        cases = [
            ["11.8.50.1234_CON_LP_RGN"],
            ["11.8.50.1234_COR_LP_RGN"],
            ["11.8.50.1235_CON_LP_RGN"],
            ["11.8.50.1234_CON_LP_EXTR"],
            ["11.8.50.1234_CON_LP_RGN", "11.8.50.1234_CON_H_RGN"],
            ["11.8_CON_LP_RGN"],
        ]
        for names in cases:
            result = self.page.evaluate("""names => {
              const previous=ME_REPO_DB.fam.CSME;
              ME_REPO_DB.fam.CSME=names.join('|');
              try {
                const A={data:new Uint8Array(0),size:0x200000,meBase:0,
                  ifd:{valid:false},_fwSku:null,
                  me:{version:[11,8,50,1234],versionStr:'11.8.50.1234',
                    family:'CSME',entries:[],fwEnd:0}};
                const p=rebuildPlan(A);
                return {file_name:p.file_name, match_status:p.match_status,
                  compatibility_verified:p.compatibility_verified};
              } finally { ME_REPO_DB.fam.CSME=previous; }
            }""", names)
            desktop = test_me_matching.MatchingTests().plan(names)
            for key in result:
                self.assertEqual(result[key], desktop[key], (names, key))

    def test_truncated_fpt(self):
        result = self.page.evaluate("""() => {
          const d=new Uint8Array(256);d.set([36,70,80,84],252);
          const m={fptOff:252,errors:[]};parseFPT(d,m);return m;
        }""")
        self.assertTrue(result["fptBroken"])
        self.assertIn("Truncated FPT header", result["errors"])

    def test_two_chip_join_check_parity(self):
        """Browser join check agrees with desktop check_layout (padding, order, short chip)."""
        import test_multichip as tm
        from biostool.multichip import check_layout
        c1, c2 = tm.two_chip_board()
        cases = [(c1, c2), (c1 + b"\xff" * 64, c2), (c1 + b"\x00" * 64, c2), (c1, c2[:-4096])]
        for a, b in cases:
            desk = check_layout([("u1", a), ("u2", b)])
            web = self.page.evaluate("""([a, b]) => BP.joinCheck({name:'u1', d:new Uint8Array(a)}, {name:'u2', d:new Uint8Array(b)})""",
                                     [list(a), list(b)])
            self.assertEqual(web["ok"], desk["ok"])
            self.assertEqual(bool(web["pad"]), bool(desk["padding"]) and all(
                r.get("extra_all_ff") for r in desk["chips"] if r.get("extra")))
        self.assertEqual(self.page.evaluate("d => BP.declaredSizes(new Uint8Array(d))", list(c1[:0x1000])), [0x200000, 0x400000])

    def test_no_browser_exceptions(self):
        self.assertEqual(self.errors, [])


if __name__ == "__main__":
    unittest.main()
