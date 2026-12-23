#!/usr/bin/env python3
"""Build native GUI/CLI archives. Windows targets must be built on Windows."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DESKTOP = ROOT / "desktop"
sys.path.insert(0, str(DESKTOP))
from biostool import __version__

PROFILES = {
    "windows-x64": ("Windows", "64bit"),
    "windows7-x64": ("Windows", "64bit"),
    "windows7-x86": ("Windows", "32bit"),
    "linux-x64": ("Linux", "64bit"),
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", required=True, choices=sorted(PROFILES))
    parser.add_argument("--out", type=Path, default=ROOT / "release-artifacts")
    parser.add_argument("--gui-smoke", action="store_true", help="requires a working display")
    args = parser.parse_args()
    expected = PROFILES[args.target]
    if (platform.system(), platform.architecture()[0]) != expected:
        parser.error("target %s requires native %s %s" % ((args.target,) + expected))
    if args.target.startswith("windows7") and sys.version_info[:2] != (3, 8):
        parser.error("Windows 7 profile requires Python 3.8")
    if args.target == "linux-x64" and platform.machine().lower() not in ("x86_64", "amd64"):
        parser.error("Linux x64 requires an x86-64 build host")
    import tkinter  # fail instead of silently shipping a GUI without Tk
    import PyInstaller
    if args.target.startswith("windows7") and PyInstaller.__version__ != "5.13.2":
        parser.error("Windows 7 profile requires PyInstaller 5.13.2")
    args.out.mkdir(parents=True, exist_ok=True)
    stem = "BIOS-ME-Analyzer-%s-%s" % (__version__, args.target)
    archive = args.out / (stem + ".zip")
    if archive.exists():
        parser.error("output already exists: %s" % archive)
    suffix = ".exe" if os.name == "nt" else ""
    separator = ";" if os.name == "nt" else ":"
    with tempfile.TemporaryDirectory(prefix="biosme-build-") as tmp:
        tmp = Path(tmp)
        dist = tmp / "dist"
        for name, entry, gui in (("biostool", "biostool.py", False),
                                 ("BIOS-ME-Toolkit", "biostool_gui.py", True)):
            cmd = [sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--onefile",
                   "--name", name, "--distpath", str(dist), "--workpath", str(tmp / ("work-" + name)),
                   "--specpath", str(tmp / "spec"), "--paths", str(DESKTOP),
                   "--collect-submodules", "biostool"]
            if gui and os.name == "nt":
                cmd.append("--windowed")
            for data in ("biosme_web.html", "me_repo_index.json", "chips_db.json"):
                cmd += ["--add-data", str(DESKTOP / "biostool" / data) + separator + "biostool"]
            cmd.append(str(DESKTOP / entry))
            subprocess.run(cmd, cwd=str(DESKTOP), check=True)
        cli, gui = dist / ("biostool" + suffix), dist / ("BIOS-ME-Toolkit" + suffix)
        version = subprocess.check_output([str(cli), "--version"], text=True, timeout=30).strip()
        if __version__ not in version:
            raise RuntimeError("frozen version mismatch: " + version)
        subprocess.run([str(cli), "--help"], check=True, timeout=30, stdout=subprocess.DEVNULL)
        gui_status = "not run (no display requested)"
        if args.gui_smoke:
            subprocess.run([str(gui), "--smoke-test"], check=True, timeout=45)
            gui_status = "passed on build host"
        manifest = {
            "version": __version__, "target": args.target,
            "source_commit": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=str(ROOT), text=True).strip(),
            "source_dirty": bool(subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=no"], cwd=str(ROOT), text=True).strip()),
            "build_host": platform.platform(), "python": platform.python_version(),
            "pyinstaller": PyInstaller.__version__, "cli_startup": "passed", "gui_startup": gui_status,
            "windows7_runtime": "NOT TESTED" if args.target.startswith("windows7") else "not applicable",
            "files": {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in (cli, gui)},
        }
        (dist / "BUILD-INFO.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        notice = ("Shubietah BIOS-ME Toolkit %s\n\n" % __version__ +
                  "Extract the whole archive. Open BIOS-ME-Toolkit%s for the GUI.\n" % suffix +
                  "biostool%s is the command-line program. No Python installation is needed.\n\n" % suffix +
                  "This is a development prerelease. Keep original firmware unchanged.\n" +
                  "See BUILD-INFO.json for exact build and startup evidence.\n" +
                  ("Windows 7 target: experimental; not tested on Windows 7. Windows 7 SP1 and the Universal CRT may be required.\n"
                   if args.target.startswith("windows7") else "") +
                  ("Linux: requires an X/Wayland desktop for the GUI; build-host glibc compatibility applies.\n"
                   if args.target.startswith("linux") else ""))
        (dist / "START_HERE.txt").write_text(notice, encoding="utf-8")
        for name in ("LICENSE", "THIRD_PARTY_NOTICES.md"):
            if (ROOT / name).exists():
                shutil.copyfile(ROOT / name, dist / name)
        with zipfile.ZipFile(archive, "x", compression=zipfile.ZIP_DEFLATED) as z:
            for path in sorted(dist.iterdir()):
                z.write(path, stem + "/" + path.name)
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    archive.with_suffix(".zip.sha256").write_text(digest + "  " + archive.name + "\n", encoding="ascii")
    print("BUILT", archive, digest)


if __name__ == "__main__":
    main()
