"""Compare two SPI dumps (e.g. patient vs known-good donor) with analysis."""
from .util import diff_ranges, fill_ratio, human
from .analyzer import Analysis


def _region_map(an):
    m = {}
    if an.ifd and an.ifd.valid:
        for r in an.ifd.used_regions():
            m[r.name] = (r.base, r.end)
    return m


def _which_region(region_map, off):
    for name, (b, e) in region_map.items():
        if b <= off < e:
            return name
    return "?"


def compare(path_a, data_a, path_b, data_b):
    a = Analysis(path_a, data_a)
    b = Analysis(path_b, data_b)
    da, db = a.data, b.data

    result = {
        "a": a, "b": b,
        "same_size": a.size == b.size,
        "identical": a.sha256 == b.sha256,
        "ranges": [],
        "region_diffs": {},
        "notes": [],
    }
    if result["identical"]:
        result["notes"].append("Images are byte-for-byte identical (SHA-256 match).")
        return result

    if a.size != b.size:
        result["notes"].append(
            "Sizes differ: A=%s, B=%s. Comparing the overlapping first %s only."
            % (human(a.size), human(b.size), human(min(a.size, b.size))))

    ranges, truncated = diff_ranges(da, db)
    result["truncated"] = truncated
    rmap = _region_map(a) or _region_map(b)
    total_diff = 0
    per_region = {}
    for s, e in ranges:
        total_diff += e - s
        reg = _which_region(rmap, s)
        per_region[reg] = per_region.get(reg, 0) + (e - s)
    result["ranges"] = ranges[:400]
    result["range_count"] = len(ranges)
    result["total_diff_bytes"] = total_diff
    result["diff_pct"] = 100.0 * total_diff / max(1, min(a.size, b.size))
    result["region_diffs"] = per_region

    # interpret
    notes = result["notes"]
    if rmap:
        for reg, nb in sorted(per_region.items(), key=lambda x: -x[1]):
            share = 100.0 * nb / max(1, total_diff)
            notes.append("%s region: %s differs (%.1f%% of all differences)"
                         % (reg, human(nb), share))
        if per_region.get("ME", 0) and not per_region.get("BIOS", 0):
            notes.append("Only the ME region differs - this looks like an ME config/version or data "
                         "difference. If B is a known-good donor of the SAME board model, transplanting "
                         "A's cleaned ME or B's ME is the usual fix.")
        if per_region.get("Descriptor", 0):
            notes.append("Flash descriptor differs - region layout or lock state may differ between the "
                         "two dumps; verify before cross-flashing.")
        if per_region.get("GbE", 0):
            notes.append("GbE region differs - MAC address is board-unique; do NOT copy B's GbE onto A.")
        if per_region.get("BIOS", 0) and share_is_small(per_region.get("BIOS", 0), a):
            notes.append("BIOS differences are small - likely NVRAM/setup variables (passwords, boot order), "
                         "not code.")
    else:
        notes.append("No descriptor to map regions; showing raw byte differences.")

    # ME version delta
    if a.me and b.me and a.me.version_str != b.me.version_str:
        notes.append("ME firmware version differs: A=%s, B=%s" % (a.me.version_str, b.me.version_str))
    # password delta
    pa = {(f.vendor, f.where) for f in a.passwords if f.confidence != "low"}
    pb = {(f.vendor, f.where) for f in b.passwords if f.confidence != "low"}
    if pa and not pb:
        notes.append("A has password store(s) that B lacks - B may be the unlocked reference.")
    return result


def share_is_small(nbytes, an):
    return nbytes < 0x20000  # <128 KB of BIOS diff usually = settings, not code
