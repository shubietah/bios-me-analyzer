"""Detect and launch external BIOS/ME tools if the user has them on disk.

The toolkit never bundles Intel or proprietary tools. If the operator has placed
them in a 'tools' folder next to the program (or on PATH), these helpers find and
run them. Known tools and where they come from:

  MEA.exe / MEAnalyzer      - ME Analyzer (platomav, GitHub) - deep ME parsing
  UEFITool.exe              - UEFITool (LongSoft, GitHub)     - FV/NVRAM tree
  FIT.exe / fitc.exe        - Intel Flash Image Tool (Intel CSME System Tools) - rebuild/clean ME
  FPTW64.exe / fpt.exe      - Intel Flash Programming Tool    - read/write live chip
  ifdtool.exe               - coreboot ifdtool                - descriptor/regions
  me_cleaner.py             - me_cleaner (corna, GitHub)      - deblob ME
  afuwin*.exe               - AMI firmware update
"""
import os
import shutil
import subprocess
import sys

KNOWN = {
    "ME Analyzer": ["MEA.exe", "MEA", "MEAnalyzer.exe", "MEA.py"],
    "UEFITool": ["UEFITool.exe", "UEFITool_NE.exe", "UEFITool"],
    "Intel FIT": ["fit.exe", "fitc.exe", "FIT.exe"],
    "Intel FPT": ["FPTW64.exe", "FPTW.exe", "fpt.exe", "FPT.exe", "fpt"],
    "ifdtool": ["ifdtool.exe", "ifdtool"],
    "me_cleaner": ["me_cleaner.exe", "me_cleaner.py"],
    "AMI AFU": ["afuwinx64.exe", "AfuWin64.exe", "afuwin.exe", "afulnx64"],
    "Flashrom": ["flashrom.exe", "flashrom"],
}


def tools_dir():
    base = getattr(sys, "_MEIPASS", None) or os.path.dirname(os.path.abspath(sys.argv[0] or "."))
    return os.path.join(base, "tools")


def find_tools():
    found = {}
    td = tools_dir()
    search = [td, os.path.join(os.getcwd(), "tools")]
    for label, names in KNOWN.items():
        hit = None
        for d in search:
            if os.path.isdir(d):
                for nm in names:
                    p = os.path.join(d, nm)
                    if os.path.isfile(p):
                        hit = p
                        break
            if hit:
                break
        if not hit:
            for nm in names:
                w = shutil.which(nm)
                if w:
                    hit = w
                    break
        if hit:
            found[label] = hit
    return found


def run(tool_path, args, cwd=None, timeout=600):
    cmd = [tool_path] + list(args)
    if tool_path.endswith(".py"):
        cmd = [sys.executable, tool_path] + list(args)
    try:
        p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, (p.stdout or "") + (p.stderr or "")
    except Exception as e:
        return -1, "Failed to launch: %s" % e
