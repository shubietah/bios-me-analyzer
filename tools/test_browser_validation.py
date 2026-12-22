"""Exercise the actual offline page in Chromium, without GitHub Actions.

Requires Python Playwright and Chromium (or BIOSME_CHROMIUM path).
"""
import base64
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
import test_nvram_vss as vss
import test_ec
import test_identity as tid
from biostool import identity as identmod
import make_me8_samples as m8
import test_me_candidate as tmc
from biostool import me_rebuild
from biostool.analyzer import Analysis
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
                  ifd:{valid:false},_fwSku:{type:'CON',plat:'LP'},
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

    def test_nvram_vss_parity(self):
        cases = [
            vss.image(vss.store(vss.std_var("Lang", b"eng") + vss.std_var("Timeout", b"\x05\x00"),
                                size=0xFFFFFFFF))[0],
            vss.image(vss.store(b"", size=0xFFFFFFFF))[0],
            vss.image(b"$VSS" + bytes.fromhex("75108078085a750a807809fe750433c040c383f9"))[0],
            vss.image(vss.store(vss.std_var("Lang", b"eng"), size=0x7FFFFFF0))[0],
            vss.image(vss.store(vss.auth_var("PK", b"\x01" * 9) + vss.apple_var("boot-args", b"-v")
                                + vss.intel_var("Setup", b"\x00" * 6) + vss.std_var("Lang", b"eng")))[0],
            vss.image(vss.store(vss.std_var("Lang", b"eng") + b"\x00\x11" + vss.std_var("Hidden", b"x")))[0],
        ]
        for data in cases:
            desktop = BiosRegion(data, 0x1000)
            browser = self.page.evaluate("d => scanBios(new Uint8Array(d), 0x1000)",
                                         list(b"\xff" * 0x1000 + bytes(data)))
            self.assertEqual([(v["name"], v["offset"], v["dataOff"], v["dataLen"]) for v in browser["variables"]],
                             [(v.name, v.offset, v.data_off, v.data_len) for v in desktop.variables])
            self.assertEqual([[f, o, z] for f, o, z in desktop.nvram_stores], browser["stores"])
            self.assertEqual(browser["warnings"], desktop.warnings)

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

    def test_identity_parity(self):
        dell = b"NVAR\x15\x00\xff\xff\xff\x83\x05ServiceTag\x00" + b"7ZX42K1" + b"NVAR"
        cases = [tid.image(tid.smbios1(), tid.smbios2()), tid.image(tid.smbios1(serial=b"To Be Filled By O.E.M.")),
                 tid.image(b"$DMI" + b"\x00" * 12 + tid.smbios1(serial=b"DMI777")), tid.image(dell, brand=b"Dell Inc"),
                 tid.image(b"\x00CND1234ABC\x00", brand=b"HP Inc"),
                 tid.image(tid.fsys([(b"ssn", b"C02XL0EXAMPL"), (b"MAC", bytes.fromhex("a4b1c2d3e4f5"))]))]
        for data in cases:
            desktop, _ = identmod.identity_fields(data)
            browser = self.page.evaluate("""async d => { const A = await analyze('id.bin', new Uint8Array(d).buffer);
              return identityFields(A, A.data).filter(f => f.group !== 'Windows')
                .map(f => [f.group, f.name, f.text, f.off, f.len, f.where, !!f.ph]); }""", list(data))
            self.assertEqual(browser, [[f["group"], f["name"], f["text"], f["off"], f["len"], f["where"], bool(f.get("ph"))]
                                       for f in desktop])

    def test_layout_table_partition_offsets(self):
        """CSME 12+ $FPT entry offsets count from the Data partition, in both engines."""
        from test_cse_structures import layout16
        from biostool.me import MeRegion
        d = bytes(layout16())
        me = MeRegion(d)
        desk = [[e.name, me.entry_start(e), e.length] for e in me.entries if e.valid]
        web = self.page.evaluate("d => parseME(new Uint8Array(d)).entries.filter(e => e.valid).map(e => [e.name, e.offset, e.length])",
                                 list(d))
        self.assertEqual(web, desk)
        self.assertEqual(desk[0][1], 0x3000)

    def test_me_candidate_parity(self):
        boards = [bytes(m8.full_image(m8.me8_region())), bytes(m8.full_image(m8.me8_region(sku=b"\x00" * 8)))]
        files = [("8.1.0.1248_1.5MB_PRD_RGN.bin", bytes(m8.me8_region())),
                 ("8.1.0.1248_5MB_PRD_RGN.bin", bytes(m8.me8_region())),
                 ("8.1.0.1248_1.5MB_PRD_RGN.bin", bytes(m8.me8_region(sku=tmc.SKU_5MB))),
                 ("8.1.0.1248_1.5MB_PRD_RGN.bin", bytes(m8.me8_region(sku=b"\x00" * 8))),
                 ("9.5.20.1742_1.5MB_PRD_RGN.bin", bytes(m8.me8_region(version=(9, 5, 20, 1742)))),
                 ("donor_full.bin", bytes(m8.full_image(m8.me8_region())))]
        for b in boards:
            an = Analysis("board.bin", b)
            for name, data in files:
                desk = me_rebuild.check_candidate(an, name, data)
                web = self.page.evaluate("""async ([b, name, c]) => {
                  const bin = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
                  const A = await analyze('board.bin', bin(b).buffer);
                  const r = checkCandidate(A, name, bin(c)); return [r.ok, r.sku ? r.sku.token : null, r.data.length]; }""",
                                         [base64.b64encode(b).decode(), name, base64.b64encode(data).decode()])
                self.assertEqual(web, [desk["ok"], desk["sku"]["token"] if desk["sku"] else None, len(desk["data"])], name)

    def test_truncated_fpt(self):
        result = self.page.evaluate("""() => {
          const d=new Uint8Array(256);d.set([36,70,80,84],252);
          const m={fptOff:252,errors:[]};parseFPT(d,m);return m;
        }""")
        self.assertTrue(result["fptBroken"])
        self.assertIn("Truncated FPT header", result["errors"])

    def test_firmware_sku_parity(self):
        """Browser and desktop read the same SKU fields (values from real dumps)."""
        import test_cse_structures as t
        from biostool import cse
        for raw, major in (("7f5cff0d0a430000", 8), ("e01c11c103220000", 8), ("609a11b113220000", 9),
                           ("c0ba11f113220000", 10), ("701c000000000000", 6), ("77dcee0000000000", 6),
                           ("1234567800000000", 6)):
            blob = t.sku_blob(raw, 3 if major == 6 else 4)
            want = cse.pre_cse_sku(blob, major)["token"]
            got = self.page.evaluate("([d, mj]) => (mePreCseSku(new Uint8Array(d), mj) || {}).token || null",
                                     [list(blob), major])
            self.assertEqual(got, want, (raw, major))
        for caps, attrib, ver in ((0xB111BFD0, 0x2610, (11, 6, 25, 1229)), (0xB111BFD0, 0x2610, (11, 0, 0, 1180)),
                                  (0xB111BFD0 & ~(1 << 8), 0x2010, (12, 0, 20, 1307)),
                                  (0xB111BFD0, 0x2010, (12, 0, 20, 1307)), (0xB111BFD0 & ~(1 << 9), 0x2000, (14, 5, 0, 1000))):
            m = t.manifest([t.ext0c(caps, attrib)], version=ver)
            man = cse.parse_manifest(m, 0)
            plat = cse.cse_platform(man, ver[0], ver)[0]
            plat = cse.platform_token(ver[0], ver[1], plat, man["sku_type"]) if plat else None
            got = self.page.evaluate("([d, v]) => meFwSku(new Uint8Array(d), v)", [list(m), list(ver)])
            self.assertEqual((got["type"], got["plat"]), (man["sku_type"], plat), ver)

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

    def test_read_check_parity(self):
        """Browser 'Is this a good read?' rows equal the desktop read check (chip 1 of 2, EC, short, mirrored)."""
        import base64
        import test_multichip as tm
        from biostool.analyzer import Analysis
        from biostool import readcheck
        c1, c2 = tm.two_chip_board()
        changing = bytes(range(256)) * 512                       # 128 KB
        cases = [c1, c1 + b"\xff" * 64, c1 + c2, (c1 + c2)[:len(c1) // 2], changing, changing * 32,
                 changing * 16 + changing * 16, b"\xff" * 0x100000]
        for i, data in enumerate(cases):
            desk = [[s, n, f] for s, n, _d, f in readcheck.read_check(Analysis("r.bin", data))]
            web = self.page.evaluate("""async b => { const d = Uint8Array.from(atob(b), c => c.charCodeAt(0));
              const A = await analyze('r.bin', d.buffer); BP.readWorst(A);
              return (BP.cache.get(A).readcheck || []).map(r => [r.status, r.name, r.fix || null]); }""",
                                     base64.b64encode(data).decode())
            self.assertEqual(web, desk, i)

    def test_no_browser_exceptions(self):
        self.assertEqual(self.errors, [])


if __name__ == "__main__":
    unittest.main()
