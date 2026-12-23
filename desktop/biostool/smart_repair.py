"""Smart BIOS repair (milestone 13): one guided path through the existing tools.

    analyze -> identify -> diagnose -> candidate selection -> compatibility gate
    -> preview -> separate output -> verify -> report

Nothing here writes on its own: `plan()` only reads and proposes. `apply()` runs only the
fixes the user names, only when the plan allows them, writes a NEW file (never the input),
and then re-analyses that file to verify it. Every step uses the existing, tested repair
functions (repair.py, me_rebuild.check_candidate); no new write method is added.
"""
import hashlib
import json

from .analyzer import Analysis
from . import readcheck
from . import repair as repairmod
from . import me_rebuild
from .util import human

FIXES = {
    "me-checksum": "Fix the ME partition-table ($FPT) checksum",
    "stock-me": "Put a checked stock ME region in place of the damaged one",
    "clean-me": "Clear the ME data partitions (used-board / donor ME)",
    "clear-password": "Clear the BIOS password store entries found",
}


def _sha(b):
    return hashlib.sha256(b).hexdigest()


def plan(an, me_files=()):
    """Read-only. Returns a dict: steps (name, status, detail), proposed fixes, blockers, candidate results."""
    P = {"file": an.path, "size": an.size, "sha256": an.sha256, "steps": [], "proposed": [], "available": [],
         "blocked": [], "candidates": [], "stop": None}

    def step(name, status, detail):
        P["steps"].append({"step": name, "status": status, "detail": detail})

    # 1. analyze + read quality gate
    R = readcheck.read_check(an)
    rw = readcheck.worst(R)
    chip1 = any(r[1] == "Chip 1 of 2" for r in R)
    step("Read check", rw, "; ".join("%s: %s" % (r[1], r[0]) for r in R))
    if rw == "FAIL":
        P["stop"] = ("The read itself looks bad (%s). Read the chip again 2 or 3 times and compare the reads "
                     "(compare-reads) before repairing anything." % ", ".join(r[1] for r in R if r[0] == "FAIL"))
        return P
    if chip1:
        P["stop"] = "This is chip 1 of a two-chip board. Read chip 2 and join the reads (join-chips) first."
        return P
    # 2. identify
    ident = [an.image_kind]
    if an.me:
        si = an.me.sku_info or {}
        ident.append("%s %s%s" % (an.me.family, an.me.version_str,
                                  (", SKU " + (si.get("label") or si.get("type"))) if (si.get("label") or si.get("type")) else ""))
    if an.bios:
        ident.append("BIOS vendor %s" % an.bios.vendor)
    if an.identity:
        ident.append("%d board identity field(s) (kept as they are)" % len(an.identity))
    step("Identify", "INFO", "; ".join(ident))
    if an.ec or an.container.get("kind") or (an.amd and any(e["checksum_ok"] for e in an.amd["directories"])):
        P["stop"] = ("%s: the guided repair covers Intel SPI images only. Use the matching checks for this file."
                     % an.image_kind)
        return P
    if not ((an.ifd and an.ifd.valid) or an.me or an.bios):
        P["stop"] = ("%s: no Intel descriptor, ME or UEFI BIOS was found, so there is nothing the guided repair "
                     "can check or fix." % an.image_kind)
        return P
    # 3. diagnose
    fails = [t for t in an.tests if t.status == "FAIL"]
    warns = [t for t in an.tests if t.status == "WARN"]
    step("Diagnose", "FAIL" if fails else ("WARN" if warns else "PASS"),
         "; ".join("%s: %s" % (t.name, t.detail) for t in fails + warns) or "No problems found by the checks.")
    me = an.me
    other_errors = [e for e in (me.errors if me else []) if not e.startswith("FPT header checksum mismatch")]
    me_damaged = bool(me and (other_errors or me.fpt_off is None or getattr(me, "fpt_broken", False)))
    if me and me.checksum_ok is False and not me_damaged:
        P["proposed"].append("me-checksum")
    # 4. candidate selection + 5. compatibility gate (stock ME)
    for name, data in me_files:
        c = me_rebuild.check_candidate(an, name, data)
        P["candidates"].append({"name": name, "ok": c["ok"], "notes": c["notes"], "sha256": c["sha256"],
                                "_data": c["data"]})
    ok_c = [c for c in P["candidates"] if c["ok"]]
    if P["candidates"]:
        step("Stock ME files", "PASS" if ok_c else "FAIL",
             " | ".join("%s: %s (%s)" % (c["name"], "fits" if c["ok"] else "does not fit", " ".join(c["notes"]))
                        for c in P["candidates"]))
    if me and not (an.ifd and an.ifd.valid and an.ifd.region("ME")):
        P["blocked"].append(("stock-me", "a stock ME region can only be put into a full dump with a descriptor"))
    elif me_damaged:
        if ok_c:
            P["proposed"].append("stock-me")
        else:
            P["blocked"].append(("stock-me", "the ME is damaged; give a stock ME file that passes the check "
                                             "(rebuild shows where to download one)"))
    elif ok_c:
        P["available"].append("stock-me")
    why = repairmod.clean_blocker(an)
    if me and not why and not me_damaged:
        P["available"].append("clean-me")
    elif me and why:
        P["blocked"].append(("clean-me", why[0]))
    if any(f.confidence in ("high", "medium") for f in an.passwords):
        P["available"].append("clear-password")
    step("Fixes", "INFO",
         ("Proposed: " + ", ".join(P["proposed"]) if P["proposed"] else "Nothing needs fixing by the checks") +
         ("; on request: " + ", ".join(P["available"]) if P["available"] else "") +
         ("; not possible: " + "; ".join("%s (%s)" % b for b in P["blocked"]) if P["blocked"] else ""))
    return P


def _stock_me(an, data):
    r = an.ifd.region("ME")
    if len(data) > r.size:
        data = data[:r.size]          # check_candidate allowed only empty padding past the region
    buf = bytearray(an.data)
    buf[r.base:r.end] = data + b"\xff" * (r.size - len(data))
    return repairmod.RepairResult(bytes(buf), ["Put the stock ME region (%s) in place of the ME region at 0x%X-0x%X. "
                                               "Board-specific ME settings are not carried over; keep the original dump."
                                               % (human(len(data)), r.base, r.end)], True)


def _changed_ranges(a, b, block=0x1000):
    out, start = [], None
    for o in range(0, len(a), block):
        same = a[o:o + block] == b[o:o + block]
        if not same and start is None:
            start = o
        elif same and start is not None:
            out.append((start, o))
            start = None
    if start is not None:
        out.append((start, len(a)))
    return out


def _allowed_ranges(an, fix):
    """Where each fix is meant to write (image offsets)."""
    if fix in ("me-checksum", "stock-me", "clean-me"):
        r = an.ifd.region("ME") if (an.ifd and an.ifd.valid) else None
        return [(r.base, r.end)] if r else [(0, an.size)]
    if fix == "clear-password":
        r = an.ifd.region("BIOS") if (an.ifd and an.ifd.valid) else None
        return [(r.base, r.end)] if r else [(0, an.size)]
    return []


def apply(an, fixes, me_files=()):
    """Run the named fixes in order on a copy. Returns (result dict, output bytes or None)."""
    P = plan(an, me_files)
    res = {"plan": P, "applied": [], "log": [], "verify": [], "ok": False}
    if P["stop"]:
        res["log"].append("Stopped: " + P["stop"])
        return res, None
    allowed = set(P["proposed"]) | set(P["available"])
    for f in fixes:
        if f not in FIXES:
            res["log"].append("Unknown fix %s." % f)
            return res, None
        if f not in allowed:
            why = dict(P["blocked"]).get(f, "the checks don't call for it on this dump")
            res["log"].append("Refused %s: %s." % (f, why))
            return res, None
    cur, data = an, an.data
    allow = []
    for f in fixes:
        if f == "me-checksum":
            r = repairmod.fix_me_checksum(cur)
        elif f == "clean-me":
            r = repairmod.clean_me_data(cur)
        elif f == "clear-password":
            r = repairmod.clear_passwords(cur)
        else:
            c = next(c for c in P["candidates"] if c["ok"])
            r = _stock_me(cur, c["_data"])
        res["log"].extend("%s: %s" % (f, line) for line in r.log)
        if not r.changed:
            res["log"].append("%s made no change." % f)
            continue
        allow += _allowed_ranges(cur, f)
        res["applied"].append(f)
        data = r.data
        cur = Analysis(an.path + " (after %s)" % f, data)
    if not res["applied"]:
        return res, None
    # preview + verify: only intended ranges changed, image re-parses, not worse than before
    ch = _changed_ranges(an.data, data)
    outside = [(s, e) for s, e in ch if not any(a <= s and e <= b for a, b in allow)]
    res["changes"] = [{"start": s, "end": e} for s, e in ch]
    V = res["verify"]
    V.append(("Size unchanged", len(data) == an.size))
    V.append(("Changes only inside the intended regions", not outside))
    after = Analysis("output", data)
    V.append(("Descriptor still valid", (not (an.ifd and an.ifd.valid)) or bool(after.ifd and after.ifd.valid)))
    if "me-checksum" in res["applied"] or "clean-me" in res["applied"] or "stock-me" in res["applied"]:
        V.append(("ME partition table checksum good", bool(after.me and after.me.checksum_ok is not False)))
        V.append(("ME firmware found in the output", bool(after.me and after.me.version)))
    if "stock-me" in res["applied"]:
        V.append(("ME has no errors after the change", bool(after.me and not after.me.errors)))
    V.append(("Board identity fields unchanged", [repr(f) for f in an.identity] == [repr(f) for f in after.identity]))
    V.append(("Read check not worse", ["PASS", "WARN", "FAIL"].index(readcheck.worst(readcheck.read_check(after)))
              <= ["PASS", "WARN", "FAIL"].index(readcheck.worst(readcheck.read_check(an)))))
    res["after_status"] = after.status
    res["ok"] = all(v for _, v in V)
    res["output_sha256"] = _sha(data)
    return res, (data if res["ok"] else None)


def text(res_or_plan):
    P = res_or_plan.get("plan", res_or_plan)
    L = ["SMART REPAIR - %s (%s)" % (P["file"], human(P["size"])), "-" * 64]
    for s in P["steps"]:
        L.append("[%-4s] %-14s %s" % (s["status"], s["step"], s["detail"]))
    if P["stop"]:
        L.append("STOP: " + P["stop"])
    if "applied" in res_or_plan:
        r = res_or_plan
        for line in r["log"]:
            L.append("  " + line)
        if r.get("changes"):
            L.append("Changed bytes: " + ", ".join("0x%X-0x%X" % (c["start"], c["end"]) for c in r["changes"][:12]) +
                     (" (+%d more ranges)" % (len(r["changes"]) - 12) if len(r["changes"]) > 12 else ""))
        for name, ok in r["verify"]:
            L.append("  verify %-42s %s" % (name, "OK" if ok else "FAILED"))
        if r["applied"]:
            L.append("RESULT: " + ("verified; written to a new file. Flash it, then read the chip back and run "
                                   "verify-write. Keep the original dump." if r["ok"] else
                                   "verification FAILED; nothing was written."))
    else:
        fx = P["proposed"] + [f for f in P["available"] if f not in P["proposed"]]
        if fx and not P["stop"]:
            L.append("To apply: smart-repair <dump> --fix " + ",".join(P["proposed"] or fx[:1]) +
                     (" --me-file <file>" if "stock-me" in fx else "") + " --out <new file>")
    return "\n".join(L)


def report_json(res_or_plan):
    def clean(o):
        if isinstance(o, dict):
            return {k: clean(v) for k, v in o.items() if not k.startswith("_")}
        if isinstance(o, (list, tuple)):
            return [clean(v) for v in o]
        return o
    return json.dumps(clean(res_or_plan), indent=2)
