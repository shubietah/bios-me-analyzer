"""End-to-end self test. Generates samples, runs every function, asserts results."""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import make_test_images  # noqa
from biostool.analyzer import Analysis
from biostool import compare as cmp
from biostool import repair
from biostool import report

S = os.path.join(HERE, "samples")


def read(n):
    return open(os.path.join(S, n), "rb").read()


def main():
    # regenerate samples
    subprocess.run([sys.executable, os.path.join(HERE, "make_test_images.py")], check=True,
                   stdout=subprocess.DEVNULL)
    fails = []

    def check(cond, msg):
        print(("  PASS " if cond else "  FAIL ") + msg)
        if not cond:
            fails.append(msg)

    print("1. Analyze good image")
    an = Analysis("good", read("good_16mb.bin"))
    check(an.ifd.valid, "descriptor parsed")
    check(an.me and an.me.version_str == "11.8.50.3425", "ME version 11.8.50.3425")
    check(an.me.family == "CSME 11", "family CSME 11")
    check(an.me.checksum_ok is True, "ME checksum valid")
    check(an.gbe_mac == "00:1B:21:AA:BB:CC", "GbE MAC parsed")
    check(an.bios.vendor == "AMI Aptio", "vendor AMI Aptio")
    check(any(f.vendor == "AMI Aptio" for f in an.passwords), "AMI password store found")

    print("2. Bad ME checksum detected and repaired")
    anb = Analysis("bad", read("bad_me_checksum.bin"))
    check(anb.me.checksum_ok is False, "bad checksum detected")
    r = repair.fix_me_checksum(anb)
    check(r.changed, "repair reports change")
    an2 = Analysis("fixed", r.data)
    check(an2.me.checksum_ok is True, "checksum valid after repair")

    print("3. Compare good vs no_password")
    res = cmp.compare("a", read("good_16mb.bin"), "b", read("no_password.bin"))
    check(not res["identical"], "images differ")
    check("BIOS" in res["region_diffs"], "diff localized to BIOS region")
    check(res["total_diff_bytes"] < 0x1000, "small diff (settings, not code)")

    print("4. Compare identical")
    res2 = cmp.compare("a", read("good_16mb.bin"), "a2", read("good_16mb.bin"))
    check(res2["identical"], "identical images detected")

    print("5. Clear password changes the password bytes")
    anp = Analysis("good", read("good_16mb.bin"))
    rp = repair.clear_passwords(anp)
    check(rp.changed, "password cleared")
    check(rp.data != anp.data, "bytes changed")

    print("6. Apple $SVS detection + clear")
    ana = Analysis("apple", read("apple_locked_8mb.bin"))
    check(any(f.vendor == "Apple EFI" and f.confidence == "high" for f in ana.passwords),
          "Apple $SVS high-confidence finding")
    ra = repair.clear_passwords(ana)
    check(ra.changed, "Apple password cleared")

    print("7. Truncated dump flagged FAIL")
    ant = Analysis("trunc", read("truncated.bin"))
    check(ant.status == "FAIL", "truncated dump = FAIL")

    print("8. Bare ME region parsed")
    anm = Analysis("me", read("me_region_only.bin"))
    check(anm.me is not None and anm.me.version_str == "11.8.50.3425", "bare ME parsed")

    print("9. Unlock descriptor + disable ME")
    ru = repair.unlock_descriptor(an)
    check(ru.changed, "descriptor unlock applied")
    rd = repair.disable_me(an)
    check(rd.changed, "ME disable (HAP) applied")

    print("10. Identical ME donor produces no redundant output")
    rt = repair.transplant_region(Analysis("x", read("good_16mb.bin")), "ME", read("no_password.bin"))
    check(not rt.changed and rt.data == an.data, "identical ME region preserved")

    print("11. Reports render + branding")
    h = report.html_report(an)
    check("<html" in h.lower(), "HTML report")
    check("Shubietah" in h, "HTML carries Shubietah brand")
    check("Shubietah" in report.text_report(an), "text report carries brand")

    print("12. ME rebuild/download plan")
    from biostool import me_rebuild
    plan = me_rebuild.rebuild_plan(an)
    check(plan["version"] == "11.8.50.3425", "rebuild plan has version")
    check(any("repositor" in lbl.lower() for lbl, _ in plan["links"]), "repository link present")
    check(any("winraid.level1techs.com" in url for _, url in plan["links"]), "winraid URL present")

    print("13. me_cleaner keeps FTPR, stays parseable")
    rc = repair.me_cleaner_full(Analysis("g", read("good_16mb.bin")))
    check(rc.changed, "me_cleaner changed image")
    anc = Analysis("c", rc.data)
    check(anc.me and anc.me.entry("FTPR") is not None, "FTPR survives me_cleaner")
    check(anc.me.entry("MFS") is None, "MFS removed by me_cleaner")
    check(anc.me.checksum_ok is True, "checksum valid after me_cleaner")

    print("14. AMI password decoder")
    from biostool import unlock
    # 0x80 marker + scancodes for 'pass'
    blob = bytes([0x80, 0x13, 0x04, 0x16, 0x16, 0x00])  # p a s s
    dec = unlock.decode_ami_password(blob)
    check(dec is not None and dec.startswith("pass"), "decodes scancode password 'pass'")
    check(unlock.decode_ami_password(bytes([0x80] + [0xAB] * 8)) is None, "no false positive on noise")

    print("15. ME 6-11 layout (ROM bypass + HeaderLength 0x30) and exact firmware lookup")
    import make_me8_samples as m8
    an8 = Analysis("me8", bytes(m8.full_image(m8.me8_region())))
    check(an8.me.entry("FTPR") is not None and an8.me.entry("MFS") is not None, "FTPR and MFS found")
    check(an8.me.checksum_ok is True, "ME 8 checksum valid")
    check(an8.me.version_str == "8.1.0.1248", "ME 8 version read")
    p8 = me_rebuild.rebuild_plan(an8)
    check(p8.get("file_name") == "8.1.0.1248_1.5MB_PRD_RGN.bin", "exact repository file named")
    check(any("mega.nz" in u for _, u in p8["links"]) and len(p8["links"]) >= 7, "several download sources")
    rc8 = repair.clean_me_data(an8)
    check(rc8.changed and Analysis("c8", rc8.data).me.checksum_ok is True, "ME 8 clean works and keeps checksum valid")
    bad8 = Analysis("b8", bytes(m8.full_image(m8.me8_region(bad_ck=True))))
    check(bad8.me.checksum_ok is False and Analysis("f8", repair.fix_me_checksum(bad8).data).me.checksum_ok is True, "ME 8 checksum repair")

    print()
    if fails:
        print("SELFTEST FAILED: %d check(s)" % len(fails))
        for f in fails:
            print("  - " + f)
        return 1
    print("ALL SELFTESTS PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
