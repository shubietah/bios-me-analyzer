"""Command-line interface for BIOS-ME Toolkit."""
import argparse
import os
import sys

from . import APP_NAME, __version__, COPYRIGHT
from .analyzer import Analysis
from . import report as reportmod
from . import compare as comparemod
from . import repair as repairmod
from . import external as externalmod
from . import me_rebuild as rebuildmod
from . import library as librarymod
from . import unlock as unlockmod
from .output import write_new
from . import readcheck as readcheckmod
from . import chips as chipsmod


def _read(path):
    with open(path, "rb") as f:
        return f.read()


def _save(path, data, inputs=()):
    write_new(path, data, inputs=inputs)
    print("  -> wrote %s (%d bytes)" % (path, len(data)))


def cmd_analyze(a):
    data = _read(a.image)
    an = Analysis(a.image, data)
    if a.html:
        _save(a.html, reportmod.html_report(an).encode("utf-8"), inputs=(a.image,))
    if a.json:
        import json
        obj = {"path": an.path, "size": an.size, "sha256": an.sha256,
               "kind": an.image_kind, "status": an.status,
               "container": an.container,
               "amd": an.amd,
               "tests": [{"name": t.name, "status": t.status, "detail": t.detail} for t in an.tests],
               "me": an.me.summary() if an.me else None,
               "passwords": [f.row() for f in an.passwords],
               "read_check": [{"status": r[0], "name": r[1], "detail": r[2]} for r in readcheckmod.read_check(an)]}
        _save(a.json, json.dumps(obj, indent=2, default=str).encode(), inputs=(a.image,))
    print(reportmod.text_report(an))
    dec = unlockmod.try_decode_passwords(an.data, an.passwords)
    if dec:
        print("\nDECODED PASSWORD ATTEMPTS")
        print("-" * 64)
        for f, pw in dec:
            print("  [%s %s]  ->  %s" % (f.vendor, f.where, pw))
    return 0 if an.status != "FAIL" else 2


def cmd_check_read(a):
    rc = 0
    for path in a.images:
        an = Analysis(path, _read(path))
        print("%s  (%s)" % (path, an.image_kind))
        print("\n".join(readcheckmod.text_section(an)))
        print()
        w = readcheckmod.worst(readcheckmod.read_check(an))
        rc = max(rc, {"PASS": 0, "WARN": 1, "FAIL": 2}[w])
    return rc


def _compare(paths, majority=None, written=False):
    reads = [(p, _read(p)) for p in paths]
    r = readcheckmod.compare_reads(reads)
    print(("Written file %s vs read-back:" if written else "Reads compared with %s:") % paths[0])
    txt = readcheckmod.compare_text(reads, r)
    if written:  # only the per-file lines; the verdict below says what it means
        txt = "\n".join(x for x in txt.splitlines() if x.startswith("  "))
    print(txt)
    if written:
        print("VERIFY OK: the chip holds exactly the file you wrote." if r["same"] else
              "VERIFY FAILED: the chip does not hold the file you wrote. Erase and write again (lower speed, check the "
              "clip and the voltage), then read back and compare again. Keep your original read.")
    if majority:
        if r.get("majority") is None:
            print("No majority file: it needs 3 reads of the same size that differ.")
        else:
            _save(majority, r["majority"], inputs=tuple(paths))
    return 0 if r["same"] else 2


def cmd_compare_reads(a):
    if not 2 <= len(a.reads) <= 3:
        raise ValueError("give 2 or 3 reads of the same chip")
    return _compare(a.reads, a.majority)


def cmd_verify_write(a):
    return _compare([a.written, a.readback], written=True)


def cmd_chip(a):
    print(chipsmod.text(" ".join(a.query)))
    return 0


def cmd_smart_repair(a):
    from . import smart_repair as sr
    an = Analysis(a.image, _read(a.image))
    me_files = [(p, _read(p)) for p in (a.me_file or [])]
    fixes = [f for f in (a.fix or "").split(",") if f]
    if not fixes:
        P = sr.plan(an, me_files)
        print(sr.text(P))
        if a.report:
            _save(a.report, sr.report_json(P).encode(), inputs=(a.image,))
        return 2 if P["stop"] else 0
    if not a.out:
        raise ValueError("--out is required with --fix (the input is never changed)")
    res, data = sr.apply(an, fixes, me_files)
    print(sr.text(res))
    if data is not None:
        _save(a.out, data, inputs=(a.image,) + tuple(a.me_file or ()))
    if a.report:
        _save(a.report, sr.report_json(res).encode(), inputs=(a.image,))
    return 0 if data is not None else 2


def cmd_rebuild(a):
    an = Analysis(a.image, _read(a.image))
    print(rebuildmod.text_plan(an))
    return 0


def cmd_library(a):
    doc = librarymod.load(a.index)
    if not doc["links"]:
        print("No firmware index found. Put %s next to the program or in ~/.biosme/." % librarymod.INDEX_NAME)
        return 1
    print("Index: %s (%d records, updated %s)" % (doc["path"], len(doc["links"]), doc.get("updated", "?")))

    def show(title, rows):
        print("\n%s (%d)" % (title, len(rows)))
        for r in rows[:40]:
            print("  %s\n      %s" % (librarymod.describe(r), r["entry"]["l"]))

    if a.dump:
        q = librarymod.detect(Analysis(a.dump, _read(a.dump)), doc)
        if not q:
            print("No Intel ME version could be read from this file.")
            return 1
        shown = {k: (v or "unknown") for k, v in q.items()}
        print("Detected: %(family)s %(version)s  SKU %(cls)s  platform %(plat)s  stepping %(step)s  release %(release)s  type %(type)s"
              % shown)
        exact, other = librarymod.match(doc, q)
        show("Exact matches", exact)
        show("Alternatives - check SKU and version before using", other)
    else:
        show("Search results", librarymod.search(doc, " ".join(a.search)))
    return 0


def cmd_check_me_file(a):
    """Judge downloaded ME files for a board by the firmware inside them (read-only)."""
    from . import me_rebuild
    an = Analysis(a.dump, open(a.dump, "rb").read())
    worst = 0
    for path in a.files:
        r = me_rebuild.check_candidate(an, os.path.basename(path), open(path, "rb").read())
        print("%s  %s" % ("FITS     " if r["ok"] else "NOT RIGHT", os.path.basename(path)))
        for n in r["notes"]:
            print("    - " + n)
        print("    sha256 " + r["sha256"])
        worst = max(worst, 0 if r["ok"] else 1)
    print("A file that fits is a candidate, not a proven match: keep the original dump and verify after flashing.")
    return worst


def cmd_batch(a):
    import glob
    exts = ("*.bin", "*.rom", "*.fd", "*.cap", "*.scap")
    files = []
    for e in exts:
        files += glob.glob(os.path.join(a.folder, "**", e), recursive=True)
    if not files:
        print("No firmware files found in", a.folder)
        return 1
    print("%-40s %-6s %-12s %-16s %s" % ("file", "status", "family", "version", "vendor"))
    print("-" * 90)
    worst = 0
    for p in sorted(files):
        try:
            an = Analysis(p, _read(p))
            name = os.path.basename(p)[:40]
            fam = (an.me.family if an.me else "-")[:12]
            ver = (an.me.version_str if an.me else "-")[:16]
            ven = an.bios.vendor if an.bios else "-"
            print("%-40s %-6s %-12s %-16s %s" % (name, an.status, fam, ver, ven))
            worst = max(worst, {"PASS": 0, "WARN": 1, "FAIL": 2}[an.status])
        except Exception as e:
            print("%-40s ERROR  %s" % (os.path.basename(p)[:40], e))
    return worst


def cmd_test(a):
    data = _read(a.image)
    an = Analysis(a.image, data)
    print("%s  ->  %s" % (a.image, an.status))
    for t in an.tests:
        if t.status in ("WARN", "FAIL") or a.verbose:
            print("  [%-4s] %s: %s" % (t.status, t.name, t.detail))
    return {"PASS": 0, "WARN": 1, "FAIL": 2}[an.status]


def cmd_compare(a):
    res = comparemod.compare(a.image_a, _read(a.image_a), a.image_b, _read(a.image_b))
    print(reportmod.compare_text(res))
    return 0


def cmd_repair(a):
    data = _read(a.image)
    an = Analysis(a.image, data)
    ops = {
        "me-checksum": repairmod.fix_me_checksum,
        "unlock-descriptor": repairmod.unlock_descriptor,
        "disable-me": repairmod.disable_me,
        "clean-me": repairmod.clean_me_data,
        "me-cleaner": repairmod.me_cleaner_full,
        "clear-password": repairmod.clear_passwords,
    }
    if a.op == "transplant":
        if not a.donor or not a.region:
            print("transplant needs --donor and --region")
            return 2
        r = repairmod.transplant_region(an, a.region, _read(a.donor))
    else:
        r = ops[a.op](an)
    for line in r.log:
        print("  " + line)
    if r.changed:
        out = a.out or (os.path.splitext(a.image)[0] + ".repaired.bin")
        write_new(out, r.data, inputs=(a.image,) + ((a.donor,) if a.donor else ()))
        print("Repair written. VERIFY before flashing. Keep your original dump as backup.")
    else:
        print("No change made.")
    return 0


def cmd_tools(a):
    found = externalmod.find_tools()
    if not found:
        print("No external tools found. Put them in a 'tools' folder next to the program:")
        for label, names in externalmod.KNOWN.items():
            print("  %-12s  (%s)" % (label, ", ".join(names)))
        return 1
    print("Detected external tools:")
    for label, path in found.items():
        print("  %-12s  %s" % (label, path))
    return 0


def cmd_join_chips(a):
    import json
    from pathlib import Path
    from .multichip import join_chips, split_chips
    output = Path(a.out)
    manifest_path = Path(str(output) + ".layout.json")
    if output.exists() or manifest_path.exists():
        raise ValueError("Choose new output and manifest filenames")
    from .multichip import check_layout, strip_padding
    chips = [(os.path.basename(path), _read(path)) for path in a.chips]
    rep = check_layout(chips)
    removed = []
    if not rep["ok"] and a.strip_padding and rep["padding"]:
        chips, removed = strip_padding(chips, rep)
        for r in removed:
            print("Removed %d trailing 0xFF byte(s) past the declared size of chip %d (%s); the original file is unchanged."
                  % (r["bytes"], r["chip"], r["label"]))
        rep = check_layout(chips)
    for problem in rep["problems"]:
        print("  - " + problem)
    if not rep["ok"]:
        if rep["padding"] and not a.strip_padding:
            print("Use --strip-padding to remove only all-0xFF bytes past the declared chip size.")
        if not a.ignore_descriptor:
            print("Refusing to join: chips joined with the wrong size or order shift every region after the joint. "
                  "Use --ignore-descriptor only for boards without an Intel flash descriptor.")
            return 2
    else:
        print("Chip sizes match the flash descriptor in chip 1 (%s bytes)." % " + ".join("%d" % c for c in rep["declared"]))
        if rep["reset_vector_at_top"] is False:
            print("Note: no x86 reset vector in the last 16 bytes; check the chip order.")
    combined, manifest = join_chips(chips)
    if split_chips(combined, manifest) != chips:
        raise ValueError("Internal chip round-trip verification failed")
    manifest["descriptor_check"] = {k: rep[k] for k in ("ok", "descriptor_chip", "declared", "problems", "reset_vector_at_top")}
    if removed:
        manifest["removed_padding"] = removed
    write_new(output, combined, inputs=a.chips)
    write_new(manifest_path, json.dumps(manifest, indent=2).encode(), inputs=a.chips)
    print("Created combined image and layout manifest; verified byte-exact split round trip.")
    return 0


def cmd_split_chips(a):
    import json
    from pathlib import Path
    from .multichip import split_chips
    with open(a.manifest, encoding="utf-8") as source:
        parts = split_chips(_read(a.image), json.load(source))
    directory = Path(a.out_dir)
    # A fresh directory prevents overwriting any existing chip files.
    directory.mkdir(exist_ok=False)
    for index, (_, data) in enumerate(parts, 1):
        write_new(directory / ("chip-%02d.bin" % index), data, inputs=(a.image,))
    print("Created %d chips with validated boundaries and hashes." % len(parts))
    return 0


def cmd_extract_oem(a):
    import json
    from pathlib import Path
    from .containers import extract_payloads
    outputs = extract_payloads(_read(a.image), os.path.basename(a.image))
    directory = Path(a.out_dir)
    directory.mkdir(exist_ok=False)
    manifest = []
    for item in outputs:
        path = directory / item["path"]
        path.parent.mkdir(parents=True, exist_ok=True)
        write_new(path, item["data"], inputs=(a.image,))
        manifest.append({k: v for k, v in item.items() if k != "data"})
    write_new(directory / "extraction-manifest.json", json.dumps(manifest, indent=2).encode())
    print("Extracted %d separate payloads. OEM signatures are unverified; payloads are not flash-ready." % len(outputs))
    return 0


def cmd_gui(a):
    from . import gui
    gui.main()
    return 0


def build_parser():
    p = argparse.ArgumentParser(prog="biostool", description="%s v%s" % (APP_NAME, __version__),
                                epilog=COPYRIGHT, formatter_class=argparse.RawTextHelpFormatter)
    p.add_argument("--version", action="version", version="%s v%s\n%s" % (APP_NAME, __version__, COPYRIGHT))
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("analyze", help="full analysis of a dump")
    s.add_argument("image")
    s.add_argument("--html", help="write HTML report")
    s.add_argument("--json", help="write JSON report")
    s.set_defaults(func=cmd_analyze)

    s = sub.add_parser("test", help="quick health test, exit code = worst status")
    s.add_argument("image")
    s.add_argument("-v", "--verbose", action="store_true")
    s.set_defaults(func=cmd_test)

    s = sub.add_parser("compare", help="compare two dumps with analysis")
    s.add_argument("image_a")
    s.add_argument("image_b")
    s.set_defaults(func=cmd_compare)

    s = sub.add_parser("repair", help="apply a repair operation (writes a copy)")
    s.add_argument("image")
    s.add_argument("op", choices=["me-checksum", "unlock-descriptor", "disable-me",
                                  "clean-me", "me-cleaner", "clear-password", "transplant"])
    s.add_argument("--out")
    s.add_argument("--donor", help="donor image for transplant")
    s.add_argument("--region", help="region to transplant (ME/BIOS/GbE/...)")
    s.set_defaults(func=cmd_repair)

    s = sub.add_parser("check-read", help="is this a good programmer read? (size, mirrored data, stuck bits, reset vector)")
    s.add_argument("images", nargs="+")
    s.set_defaults(func=cmd_check_read)

    s = sub.add_parser("compare-reads", help="compare 2-3 reads of the same chip; --majority builds a vote file from 3")
    s.add_argument("reads", nargs="+")
    s.add_argument("--majority", help="write the majority-vote file of 3 reads here")
    s.set_defaults(func=cmd_compare_reads)

    s = sub.add_parser("verify-write", help="after writing: compare the file you wrote with a read-back of the chip")
    s.add_argument("written")
    s.add_argument("readback")
    s.set_defaults(func=cmd_verify_write)

    s = sub.add_parser("chip", help="look up a flash chip by marking or JEDEC ID: voltage, size, programmer settings")
    s.add_argument("query", nargs="+")
    s.set_defaults(func=cmd_chip)

    s = sub.add_parser("smart-repair", help="guided repair: read check, diagnose, check stock ME, preview, write a new file, verify")
    s.add_argument("image")
    s.add_argument("--me-file", action="append", help="stock ME region file to check (repeatable)")
    s.add_argument("--fix", help="comma list of fixes to apply: me-checksum, stock-me, clean-me, clear-password")
    s.add_argument("--out", help="new output file (required with --fix)")
    s.add_argument("--report", help="write the plan / result as JSON")
    s.set_defaults(func=cmd_smart_repair)

    s = sub.add_parser("rebuild", help="show where to download the matching ME file + rebuild steps")
    s.add_argument("image")
    s.set_defaults(func=cmd_rebuild)

    s = sub.add_parser("library", help="search the firmware library index; give a dump for exact matches and alternatives")
    s.add_argument("dump", nargs="?")
    s.add_argument("--search", nargs="+", default=[], help="words, e.g. csme 12.0 con lp")
    s.add_argument("--index", help="path to me_library_index.json")
    s.set_defaults(func=cmd_library)

    s = sub.add_parser("check-me-file", help="check downloaded ME files for a dump by the firmware inside them")
    s.add_argument("dump")
    s.add_argument("files", nargs="+")
    s.set_defaults(func=cmd_check_me_file)

    s = sub.add_parser("batch", help="scan a folder of dumps, one line each")
    s.add_argument("folder")
    s.set_defaults(func=cmd_batch)

    s = sub.add_parser("tools", help="list detected external tools")
    s.set_defaults(func=cmd_tools)

    s = sub.add_parser("join-chips", help="join chips in explicit address order; checked against the flash descriptor")
    s.add_argument("chips", nargs="+")
    s.add_argument("--out", required=True)
    s.add_argument("--strip-padding", action="store_true",
                   help="remove trailing all-0xFF bytes past a chip's descriptor-declared size")
    s.add_argument("--ignore-descriptor", action="store_true",
                   help="join even when sizes/order disagree with the descriptor (boards without an Intel descriptor)")
    s.set_defaults(func=cmd_join_chips)

    s = sub.add_parser("split-chips", help="split a combined image using its validated layout manifest")
    s.add_argument("image")
    s.add_argument("--manifest", required=True)
    s.add_argument("--out-dir", required=True)
    s.set_defaults(func=cmd_split_chips)

    s = sub.add_parser("extract-oem", help="bounded ZIP/gzip/known-capsule extraction; never executes OEM programs")
    s.add_argument("image")
    s.add_argument("--out-dir", required=True)
    s.set_defaults(func=cmd_extract_oem)

    s = sub.add_parser("gui", help="launch the graphical interface")
    s.set_defaults(func=cmd_gui)
    return p


def main(argv=None):
    p = build_parser()
    args = p.parse_args(argv)
    try:
        return args.func(args)
    except (OSError, ValueError) as e:
        print("Error: %s" % e)
        return 2


if __name__ == "__main__":
    sys.exit(main())
