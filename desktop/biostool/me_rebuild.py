"""ME rebuild / download helper.

When an ME region is corrupted, the fix is to get the *matching* stock ME
firmware (an RGN region of the same version/SKU) and either transplant it or
rebuild the image with Intel FIT. This toolkit cannot and does not bundle Intel
firmware; instead it identifies the version/SKU from the dump and builds direct
links to the community repository and the official clean/rebuild guide so you can
download the correct file yourself.

Sources for these links (community-maintained):
  - Intel (CS)ME/(CS)TXE/(CS)SPS firmware repositories (win-raid / level1techs)
  - Clean Dumped Intel Engine regions guide (win-raid / level1techs)
  - ME Analyzer (platomav) to confirm the exact SKU before downloading
"""
import json
import re
import os
import sys
import urllib.parse
import hashlib

REPO_FIRMWARE = ("https://winraid.level1techs.com/t/"
                 "intel-cs-me-cs-txe-cs-sps-gsc-pmc-pchc-phy-orom-firmware-repositories/30869")
REPO_TOOLS_2_15 = ("https://winraid.level1techs.com/t/"
                   "intel-cs-management-engine-drivers-firmware-and-tools-2-15/30719")
REPO_TOOLS_16 = ("https://winraid.level1techs.com/t/"
                 "intel-cs-management-engine-drivers-firmware-and-tools-for-me-16/89959")
CLEAN_GUIDE = ("https://winraid.level1techs.com/t/"
               "guide-clean-dumped-intel-engine-cs-me-cs-txe-regions-with-data-initialization/31277")
ME_ANALYZER = "https://github.com/platomav/MEAnalyzer"
ME_CLEANER = "https://github.com/corna/me_cleaner"
REPO_SEARCH = "https://winraid.level1techs.com/search?q="

MEGA_ME = "https://mega.nz/folder/PJFXnCDK#lWSX5W0ODubZ2pf3gu3unw"
MEGA_TXE = "https://mega.nz/folder/LcUAFLTB#q4g5mt3qnf73sevZn_SEWg"
ME_ARCHIVES = {"ME 2": ("uZkC2ZCQ", "r12"), "ME 3": ("qBkUHDYK", "r8"), "ME 4": ("DRMQFB5Q", "r13"), "ME 5": ("vdFnSQSZ", "r5"),
               "ME 6": ("SJcDSCwI", "r22"), "ME 7": ("aBES3RJI", "r31"), "ME 8": ("jYVXWa5K", "r20"),
               "ME 9.0": ("TVMnxaja", "r11"), "ME 9.1": ("nVc1xAyQ", "r21"), "ME 9.5": ("uEsigbRK", "r22"), "ME 10.0": ("rMFhxYxb", "r27"),
               "CSME 11.0": ("WENh0SRT", "r55"), "CSME 11.5": ("GRNDWAYa", "r3"), "CSME 11.6": ("aAUgzJhA", "r33"), "CSME 11.7": ("nZFxSQoI", "r10"),
               "CSME 11.8": ("6JU0CbDQ", "r39"), "CSME 11.10": ("LNNFzS7Z", "r6"), "CSME 11.11": ("TAc1CQhY", "r12"), "CSME 11.12": ("2BcEUDhD", "r12"),
               "CSME 11.20": ("CYNlACDK", "r4"), "CSME 11.21": ("aUFBVIZA", "r7"), "CSME 11.22": ("vRNQjJJa", "r16"), "CSME 12.0": ("jAMyERQY", "r33"),
               "CSME 13.0": ("WINkjDgK", "r13"), "CSME 13.30": ("fQ9WmDxB", "r5"), "CSME 13.50": ("CY8yBZZA", "r7"), "CSME 14.0": ("eQdgwDqY", "r16"),
               "CSME 14.1": ("WMUmCLZK", "r9"), "CSME 14.5": ("GdFgVJpR", "r6"), "CSME 15.0": ("WYUAwBzA", "r13"), "CSME 15.40": ("mVFGUDII", "r4")}
_DB = None


def _db():
    """Exact file names from ME Analyzer's repository DB (PRD RGN/EXTR only, no hashes)."""
    global _DB
    if _DB is None:
        base = getattr(sys, "_MEIPASS", None)
        cands = [os.path.join(os.path.dirname(os.path.abspath(__file__)), "me_repo_index.json")]
        if base:
            cands.insert(0, os.path.join(base, "biostool", "me_repo_index.json"))
        _DB = {"rev": "", "fam": {}}
        for c in cands:
            if os.path.exists(c):
                _DB = json.load(open(c))
                break
    return _DB


def sku_token(me):
    """SKU token read from the firmware ($SKU for ME 2-10, FTPR manifest
    extension 0x0C for CSME 11+). Region size is not evidence: a 4 MB region
    can hold 1.5MB firmware, and H/LP never shows in the size. Returns
    (token, label) where token is e.g. "1.5MB", "5MB_MB" or "CON_LP", or
    (None, None) when the firmware does not say."""
    if not me or not getattr(me, "version", None):
        return None, None
    info = getattr(me, "sku_info", None) or {}
    tok = info.get("token")
    if not tok:
        return None, None
    return tok, "%s (from %s)" % (info.get("label") or tok, info.get("source") or "firmware")


def fw_file(name):
    return re.sub(r"_(RGN|EXTR[-YN]*)$", r"_PRD_\1", name) + ".bin"


def find_firmware(me):
    """Exact / nearest repository files for this ME version + SKU."""
    if not me or not me.version:
        return None
    v = list(me.version)
    mj = v[0]
    fam = ("CSTXE" if mj >= 3 else "TXE") if "TXE" in (me.family or "") else ("CSME" if mj >= 11 else "ME")
    db = _db()
    items = []
    for n in (db["fam"].get(fam) or []):
        if not isinstance(n, str):
            continue
        p = n.split("_")
        try:
            ver = [int(x) for x in p[0].split(".")]
        except ValueError:
            continue
        if len(ver) != 4 or any(x < 0 or x > 65535 for x in ver) or len(p) < 3 or p[-1] not in ("RGN", "EXTR", "EXTR-Y", "EXTR-N"):
            continue
        items.append({"name": n, "ver": ver, "sku": "_".join(p[1:-1]), "type": p[-1]})
    tok, label = sku_token(me)

    def sku_ok(f):
        if not tok:
            return False
        parts = f["sku"].split("_")
        return all(t in parts for t in tok.split("_"))

    for item in items:
        item["sku_hint_match"] = sku_ok(item)
        # A size-derived hint never establishes donor compatibility.
        item["compatibility_verified"] = False
        item["hash_records"] = db.get("hashes", {}).get(fam + "/" + item["name"], [])

    same = [f for f in items if f["ver"][:2] == v[:2]]
    exact = sorted([f for f in same if f["ver"] == v], key=lambda f: (not sku_ok(f), f["type"] != "RGN"))
    nearest = []
    if not any(sku_ok(f) for f in exact):
        pool = sorted([f for f in same if sku_ok(f) and f["ver"] != v], key=lambda f: (abs(f["ver"][3] - v[3]), f["type"] != "RGN"))
        seen = set()
        for f in pool:
            k = tuple(f["ver"])
            if k in seen:
                continue
            seen.add(k)
            nearest.append(f)
            if len(nearest) >= 3:
                break
    key = None if "TXE" in fam else ("ME %d" % mj if mj <= 8 else ("ME %d.%d" % (mj, v[1]) if mj <= 10 else "CSME %d.%d" % (mj, v[1])))
    arch = ME_ARCHIVES.get(key) if key else None
    return {"fam": fam, "sku": tok, "sku_label": label, "exact": exact, "nearest": nearest,
            "sku_source": ((getattr(me, "sku_info", None) or {}).get("source") if tok else "unknown"), "compatibility_verified": False,
            "archive_name": ("%s Repository %s.rar" % (key, arch[1])) if arch else None,
            "archive_url": (MEGA_ME + "/file/" + arch[0]) if arch else (MEGA_TXE if "TXE" in fam else MEGA_ME),
            "db_rev": db.get("rev", "")}


def verify_candidate_bytes(candidate, data):
    """Check downloaded bytes against indexed SHA-256; not a compatibility gate."""
    digest = hashlib.sha256(data).hexdigest()
    hashes = {r.get("digest", "").lower() for r in candidate.get("hash_records", [])
              if r.get("algorithm") == "sha256" and
              re.fullmatch(r"[0-9a-fA-F]{64}", r.get("digest", ""))}
    return {"sha256": digest,
            "hash_status": ("match" if digest in hashes else "mismatch") if hashes else "unavailable",
            "compatibility_verified": False}


def _search_url(terms):
    return REPO_SEARCH + urllib.parse.quote(terms)


def guess_sku(me):
    """Human-readable SKU line for reports. Unknown parts stay unknown."""
    if not me or not getattr(me, "version", None):
        return None
    info = getattr(me, "sku_info", None) or {}
    if info.get("token"):
        return "%s - read from %s" % (info.get("label") or info["token"], info.get("source"))
    if info.get("type"):
        return ("%s, platform (H/LP) not recorded in this firmware - confirm with ME Analyzer"
                % csemod_name(info["type"]))
    return "Not readable from this firmware - confirm the SKU with ME Analyzer before downloading"


def csemod_name(t):
    from .cse import CSE_SKU_NAMES
    return CSE_SKU_NAMES.get(t, t)


def rebuild_plan(analysis):
    """Return a dict describing how to get the ME file and rebuild."""
    me = analysis.me
    out = {
        "has_me": me is not None,
        "version": me.version_str if me else None,
        "family": me.family if me else None,
        "sku_hint": guess_sku(me),
        "links": [],
        "steps": [],
        "notes": [],
    }
    if not me:
        out["notes"].append("No ME region detected - nothing to rebuild.")
        out["links"].append(("Firmware repository (browse)", REPO_FIRMWARE))
        return out

    mj = me.version[0] if me.version else 0
    ver = me.version_str
    # Targeted search terms
    fam_word = "CSME" if mj >= 11 else ("TXE" if "TXE" in me.family else "ME")
    short = ".".join(ver.split(".")[:2]) if ver != "unknown" else ""
    fw = find_firmware(me)
    out["firmware"] = fw
    want = None
    if fw:
        candidates = [f for f in fw["exact"] if f["sku_hint_match"] and f["type"] == "RGN"]
        # Keep a unique stock filename as a research hint, never select among
        # ambiguous H/LP variants or fall back to initialized extracted firmware.
        want = candidates[0] if len(candidates) == 1 else None
    fname = fw_file(want["name"]) if want else None
    out["file_name"] = fname
    out["match_status"] = "unverified_exact_candidate" if fname else "no_exact_candidate"
    out["compatibility_verified"] = False
    links = []
    if fw and fw["archive_name"]:
        links.append(("1. Community repository - direct archive: " + fw["archive_name"], fw["archive_url"]))
    links.append(("2. Community repository - whole folder on MEGA", MEGA_TXE if fw and "TXE" in fw["fam"] else MEGA_ME))
    links.append(("3. Win-Raid repository thread (current links)", REPO_FIRMWARE))
    links.append(("4. Win-Raid ME firmware & tools thread (%s)" % ("16+" if mj >= 16 else "2-15"), REPO_TOOLS_16 if mj >= 16 else REPO_TOOLS_2_15))
    links.append(("5. Search Win-Raid for this exact version", _search_url(ver)))
    if fname:
        links.append(("6. Web search for the exact file name", "https://duckduckgo.com/?q=" + urllib.parse.quote('"%s"' % fname[:-4])))
    links.append(("7. Your laptop maker's BIOS update", "https://duckduckgo.com/?q=" + urllib.parse.quote("BIOS update ME firmware " + ver)))
    links.append(("Official clean / rebuild guide", CLEAN_GUIDE))
    links.append(("ME Analyzer - confirm exact SKU", ME_ANALYZER))
    out["links"] = links
    out["steps"] = [
        "1. Run ME Analyzer on your dump to confirm the exact SKU "
        "(e.g. '%s %s CON/COR, LP/H'). The repository files are named by SKU." % (fam_word, short or ver),
        "2. Download %s from one of the sources above (if one is dead, use the next)." % (fname or ("the matching stock RGN %s %s region" % (fam_word, short or ver))),
        "3. Transplant it (this tool: repair --region ME --donor <stock.bin>) OR rebuild with "
        "Intel FIT: open your dump, decompose, swap the ME Region, re-compose.",
        "4. If the original dump came from a running machine, clean the data "
        "(this tool: repair clean-me, or follow the official guide / FIT data-init).",
        "5. Verify with this tool's 'test', then flash the ME region back "
        "(FPT: FPTW64.exe -me -f me.bin, or a programmer).",
    ]
    out["notes"] = [
        "Use an RGN (Region) file of the SAME version and SKU. A wrong SKU can hang the ME. Size-derived SKU hints are not compatibility proof. Nearest builds and other SKUs are research-only; verify platform, SKU, security versions and region layout before any repair.",
    ]
    if mj >= 12:
        out["notes"].append(
            "CSME 12+ : the main firmware must be stitched with its obligatory IUPs "
            "(PMC, PCHC, PHY, etc.) before an FWUpdate. Rebuilding the whole region with "
            "FIT handles this; a bare FWUpdate of just the main file will fail.")
    if me.mfs_state()[1] and me.mfs_state()[1] > 0.25:
        out["notes"].append(
            "This ME looks 'Initialized' (used). To reuse it on another board of the same model, "
            "clean the data first (see the clean guide).")
    return out


def text_plan(analysis):
    p = rebuild_plan(analysis)
    L = ["ME REBUILD / DOWNLOAD HELPER", "=" * 50]
    if not p["has_me"]:
        L.append("No ME region detected.")
        L.append("Browse: " + REPO_FIRMWARE)
        return "\n".join(L)
    L.append("Detected : %s v%s" % (p["family"], p["version"]))
    if p["sku_hint"]:
        L.append("SKU hint : %s" % p["sku_hint"])
    fw = p.get("firmware")
    if fw:
        L.append("")
        L.append("EXACT FIRMWARE FILE (ME Analyzer repository DB %s)" % fw["db_rev"])
        ex = [f for f in fw["exact"] if f["sku_hint_match"]]
        for f in ex:
            L.append("  EXACT VERSION / SKU HINT  " + fw_file(f["name"]) + ("   (stock / clean, best)" if f["type"] == "RGN" else "   (extracted from an OEM BIOS)"))
        if not ex and fw["nearest"]:
            L.append("  Your exact build isn't in the repository. NEAREST builds of the same line:")
            for f in fw["nearest"]:
                L.append("  NEAREST (research only)  " + fw_file(f["name"]))
        other = [f for f in fw["exact"] if not f["sku_hint_match"]]
        if other:
            L.append("  Same version, other SKU: " + ", ".join(fw_file(f["name"]) for f in other))
        if not fw["exact"] and not fw["nearest"]:
            L.append("  Not in the repository index - use the search links.")
    L.append("")
    L.append("DOWNLOAD SOURCES (most reliable first)")
    for label, url in p["links"]:
        L.append("  %-42s %s" % (label, url))
    L.append("")
    L.append("STEPS")
    for s in p["steps"]:
        L.append("  " + s)
    if p["notes"]:
        L.append("")
        L.append("NOTES")
        for n in p["notes"]:
            L.append("  - " + n)
    return "\n".join(L)


SKU_NAMES = {"COR": "Corporate (COR)", "CON": "Consumer (CON)", "SLM": "Slim (SLM)", "1.5MB": "1.5MB (Consumer)",
             "5MB": "5MB (Corporate / AMT)", "5MB_MB": "5MB Mobile (AMT)", "5MB_DT": "5MB Desktop (AMT)"}


def name_sku(name):
    """SKU named in a downloaded file's name (ME Analyzer repository naming). Used only to point
    out a name that disagrees with the firmware inside; the SKU itself is read from the bytes."""
    for pat, tok in ((r"_5MB_MB_", "5MB_MB"), (r"_5MB_DT_", "5MB_DT"), (r"_5MB_", "5MB"), (r"_1\.5MB_", "1.5MB")):
        if re.search(pat, name, re.I):
            return tok
    m = re.search(r"_(CON|COR|SLM)_", name, re.I)
    return m.group(1).upper() if m else None


def _sku_label(token, plat):
    return SKU_NAMES.get(token, token) + (", %s platform" % plat if plat else "")


def check_candidate(analysis, name, data):
    """Judge a downloaded ME file for this board by the firmware inside it (never by its name
    or size), with the same rules as the browser's checkCandidate(). Returns a dict with ok,
    notes, the ME region bytes to use and the SKU read from the file. Not a compatibility
    proof: a matching file is still a candidate, and the board's own dump stays the reference."""
    from .me import MeRegion
    from .ifd import FlashDescriptor
    from .util import human
    data = bytes(data)
    ifd = analysis.ifd if analysis.ifd is not None and analysis.ifd.valid else None
    region = ifd.region("ME") if ifd else None
    size = region.size if region else (len(analysis.data) if analysis.me else 0)
    if len(data) > 0x1000:
        # a full SPI image: judge only its ME region
        f = FlashDescriptor(data)
        rr = f.region("ME") if f.valid else None
        if rr and rr.end <= len(data):
            data = data[rr.base:rr.end]
    cand = MeRegion(data)
    need = max(len(data.rstrip(b"\xff")), cand.fw_end or 0)
    board = analysis.me
    notes, ok = [], True
    ci = cand.sku_info if cand.version else {}
    fsk = None
    if cand.version and ci.get("type") and "TXE" not in cand.family:
        fsk = {"token": ci["type"], "plat": ci.get("platform"), "src": ci.get("source") or "firmware"}
        if cand.version[0] <= 10 and not ci.get("token"):
            fsk = None
    bi = board.sku_info if board and board.version else {}
    btok = bi.get("type") if bi.get("token") else None
    named = name_sku(name)
    if not cand.version:
        ok = False
        notes.append("No ME firmware found in this file.")
    elif board and board.version and cand.version[0] != board.version[0]:
        ok = False
        notes.append("Wrong generation: the file is %s, the board runs %s." % (cand.family, board.family))
    elif board and board.version and cand.version[1] != board.version[1]:
        notes.append("Different minor line (%s vs %s); usually wrong for this chipset." % (cand.version_str, board.version_str))
    elif board and board.version_str == cand.version_str:
        notes.append("Same version as the board (%s)." % cand.version_str)
    else:
        notes.append("Same line, different build (%s vs the board's %s). Flashing it updates the ME."
                     % (cand.version_str, board.version_str if board else "?"))
    if cand.version:
        if fsk and named and named.split("_")[0] != fsk["token"].split("_")[0]:
            notes.append("The file name says %s, but the firmware inside is %s. Going by the firmware."
                         % (SKU_NAMES.get(named, named), _sku_label(fsk["token"], fsk["plat"])))
        if not btok:
            ok = False
            notes.append("This board's SKU could not be read from the dump, so no file can be confirmed. "
                         "Check it with ME Analyzer.")
        elif not fsk:
            ok = False
            notes.append("The SKU could not be read from this file's firmware, so it can't be confirmed for this board.")
        elif btok != fsk["token"]:
            ok = False
            notes.append("SKU mismatch: the file is %s, this board's ME is %s." % (_sku_label(fsk["token"], fsk["plat"]),
                                                                                  bi.get("label") or btok))
        elif bi.get("platform") and fsk["plat"] != bi.get("platform"):
            ok = False
            notes.append("Platform mismatch: the file is built for %s, this board is PCH-%s."
                         % ("PCH-" + fsk["plat"] if fsk["plat"] else "an unrecorded platform", bi["platform"]))
        else:
            notes.append("SKU matches (%s, read from the file's %s)." % (_sku_label(fsk["token"], fsk["plat"]), fsk["src"]))
    if size:
        if need > size:
            ok = False
            notes.append("Too big: %s of data for a %s region." % (human(need), human(size)))
        elif len(data) > size:
            notes.append("Fits after trimming %s of empty padding." % human(len(data) - size))
        else:
            notes.append("Fits the %s region%s." % (human(size), " (the rest is padded with FF)" if len(data) < size else ""))
    return {"name": name, "ok": ok, "notes": notes, "data": data, "sku": fsk,
            "sha256": hashlib.sha256(data).hexdigest(), "compatibility_verified": False}
