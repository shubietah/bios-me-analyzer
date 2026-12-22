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
import test_ec
from biostool import ec as ecmod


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

    def test_ec_check_parity(self):
        bios_chip = bytearray(b"\xff" * 0x40000)
        bios_chip[0x20028:0x2002C] = b"_FVH"
        bad_jump = test_ec.ene_kb9022()
        bad_jump[0:3] = b"\x02\xf0\x00"
        cases = [test_ec.ene_kb9022(), test_ec.ene_kb9022(version=False), test_ec.ite(),
                 test_ec.ite(jump=b"\x41\x00\x00"), test_ec.ite(sig_gap=False), bad_jump,
                 bytes(test_ec.ene_kb9022()[:0x10000]) * 2, bios_chip, b"\xff" * 0x20000]
        for data in cases:
            desktop = ecmod.analyze_ec(bytes(data))
            browser = self.page.evaluate("""async d => { const A = await ECDEC.analyzeEC('t.bin', new Uint8Array(d));
              return {level: A.level, fam: A.det && A.det.fam || null, conf: A.det && A.det.conf,
                      keys: A.reasons.map(r => r.lvl + ':' + r.key)}; }""", list(bytes(data)))
            self.assertEqual(browser, {"level": desktop["level"], "fam": desktop["family"],
                                       "conf": desktop["confidence"],
                                       "keys": ["%d:%s" % (l, k) for l, k, _ in desktop["reasons"]]})

    def test_truncated_fpt(self):
        result = self.page.evaluate("""() => {
          const d=new Uint8Array(256);d.set([36,70,80,84],252);
          const m={fptOff:252,errors:[]};parseFPT(d,m);return m;
        }""")
        self.assertTrue(result["fptBroken"])
        self.assertIn("Truncated FPT header", result["errors"])

    def test_no_browser_exceptions(self):
        self.assertEqual(self.errors, [])


if __name__ == "__main__":
    unittest.main()
