"""Repair operations. Every op works on a copy and returns (new_bytes, log)."""
import os
from . import me as memod
from . import ifd as ifdmod
from . import unlock as unlockmod
from .analyzer import Analysis


class RepairResult:
    def __init__(self, data, log, changed):
        self.data = data
        self.log = log
        self.changed = changed


def _copy(an):
    return bytearray(an.data)


def fix_me_checksum(an):
    log = []
    buf = _copy(an)
    changed = False
    if an.me and an.me.checksum_ok is False:
        me_base = an.ifd.region("ME").base if (an.ifd and an.ifd.valid and an.ifd.region("ME")) else 0
        msg = an.me.fix_fpt_checksum(buf, me_base)
        log.append("ME: " + msg)
        changed = True
    else:
        log.append("ME $FPT checksum already valid or no ME region - nothing to do.")
    return RepairResult(bytes(buf), log, changed)


def unlock_descriptor(an):
    log = []
    buf = _copy(an)
    if not (an.ifd and an.ifd.valid):
        log.append("No valid flash descriptor - cannot unlock.")
        return RepairResult(bytes(buf), log, False)
    ifdmod.unlock_descriptor(buf, an.ifd)
    log.append("Descriptor master access set to full read/write (Host/ME/GbE) - like ifdtool -u.")
    return RepairResult(bytes(buf), log, True)


def disable_me(an):
    """Set HAP / AltMeDisable bit (soft-disable the ME)."""
    log = []
    buf = _copy(an)
    if not (an.ifd and an.ifd.valid):
        log.append("No descriptor - cannot set ME-disable strap.")
        return RepairResult(bytes(buf), log, False)
    mj = an.me.version[0] if (an.me and an.me.version) else None
    try:
        msg = ifdmod.set_me_disable_bit(buf, an.ifd, mj)
        log.append("ME soft-disable: " + msg)
        return RepairResult(bytes(buf), log, True)
    except Exception as e:
        log.append("ME disable failed: %s" % e)
        return RepairResult(bytes(buf), log, False)


def transplant_region(an, region_name, donor_bytes):
    """Replace a region in `an` with bytes extracted from a donor full image."""
    log = []
    buf = _copy(an)
    if not (an.ifd and an.ifd.valid):
        log.append("No descriptor - cannot locate region to transplant.")
        return RepairResult(bytes(buf), log, False)
    r = an.ifd.region(region_name)
    if not r:
        log.append("Region %s not present in target descriptor." % region_name)
        return RepairResult(bytes(buf), log, False)
    donor = Analysis("donor", donor_bytes)
    if not (donor.ifd and donor.ifd.valid):
        log.append("Donor has no valid descriptor.")
        return RepairResult(bytes(buf), log, False)
    dr = donor.ifd.region(region_name)
    if not dr:
        log.append("Donor has no %s region." % region_name)
        return RepairResult(bytes(buf), log, False)
    for label, image, region in (("Target", an, r), ("Donor", donor, dr)):
        if not (0 <= region.base < region.end <= len(image.data)):
            log.append(label + " region exceeds image bounds; transplant refused.")
            return RepairResult(bytes(buf), log, False)
        for other in image.ifd.used_regions():
            if other.index != region.index and region.base < other.end and other.base < region.end:
                log.append(label + " region overlaps " + other.name + "; transplant refused.")
                return RepairResult(bytes(buf), log, False)
    if dr.size != r.size:
        log.append("Size mismatch: target %s=0x%X, donor=0x%X. Refusing (would corrupt layout). "
                   "Use a donor from the same board/BIOS version." % (region_name, r.size, dr.size))
        return RepairResult(bytes(buf), log, False)
    if an.data[r.base:r.end] == donor.data[dr.base:dr.end]:
        log.append("Donor region is already byte-identical; no output needed.")
        return RepairResult(bytes(buf), log, False)
    if region_name == "ME":
        # The current parser cannot prove SKU/platform/security-version and OEM
        # configuration compatibility. Matching sizes/versions do not fill this
        # evidence gap. Keep donor operations closed until supported evidence is
        # parsed and independently validated, rather than silently transplanting.
        log.append("ME donor compatibility is unverified: platform, SKU, SVN/VCN, IUP dependencies and OEM configuration must be established. Transplant refused; generation-specific FIT reconstruction and validation are required.")
        return RepairResult(bytes(buf), log, False)
    if region_name == "GbE":
        log.append("WARNING: GbE holds the board-unique MAC address. Transplanting will change the MAC.")
    buf[r.base:r.end] = donor.data[dr.base:dr.end]
    log.append("Transplanted %s region (0x%X bytes) from donor into target." % (region_name, r.size))
    # fix ME checksum afterwards if ME was replaced
    if region_name == "ME":
        me2 = memod.MeRegion(bytes(buf[r.base:r.end]))
        if me2.checksum_ok is False:
            me2.fix_fpt_checksum(buf, r.base)
            log.append("Recomputed ME $FPT checksum after transplant.")
    return RepairResult(bytes(buf), log, True)


def clean_blocker(an):
    """Return (reason, fix) when the ME data can't be cleaned safely, else None."""
    me = an.me
    if not me:
        return ("this file has no Intel ME region.", "Load a full SPI dump (descriptor + ME) or a bare ME region.")
    if me.layout == "BPDT/IFWI":
        return ("this is a BPDT/IFWI (TXE / Atom class) layout with no MFS partition to clear.",
                "Rebuild the region from the stock image with Intel FIT.")
    if any("blank" in e and "ME region" in e for e in me.errors):
        return ("the ME region is blank, so there is no ME firmware at all.",
                "Write the stock RGN region for your version (see ME Rebuild).")
    if me.fpt_off is None:
        return ("the ME partition table ($FPT) was not found, so the MFS location is unknown.",
                "Replace the ME region with the stock RGN for your version (see ME Rebuild).")
    if getattr(me, "fpt_broken", False):
        return ("the ME partition table is damaged, so the MFS location can't be trusted.",
                "Replace the ME region with the stock RGN for your version (see ME Rebuild).")
    if not me.entry("MFS"):
        names = ", ".join(e.name for e in me.entries if e.valid) or "none"
        return ("the partition table lists no MFS partition (partitions: %s)." % names,
                "Replace the ME region with the stock RGN for your version (see ME Rebuild).")
    return None


def clean_me_data(an):
    """Blank the ME MFS data partitions so the ME re-initialises them on first boot.

    Code partitions are not touched. For a guaranteed-valid result, rebuild with
    Intel FIT from the stock RGN; this is a quick field clean.
    """
    log = []
    buf = _copy(an)
    why = clean_blocker(an)
    if why:
        log.append("Can't clean the ME data: " + why[0])
        log.append("What to do: " + why[1])
        return RepairResult(bytes(buf), log, False)
    r = an.ifd.region("ME") if (an.ifd and an.ifd.valid) else None
    me_base = r.base if r else 0
    limit = (r.base + r.size) if r else len(buf)
    mj = an.me.version[0] if an.me.version else 0
    names = ("MFS", "MFSB", "EFFS", "FLOG", "SCA1") if mj >= 11 else ("MFS", "MFSB", "FLOG", "SCA1")
    changed = False
    for name in names:
        e = an.me.entry(name)
        if e:
            s = me_base + an.me.entry_start(e)
            end = min(s + e.length, limit)
            if end - s != e.length:
                log.append("Can't clean the ME data: %s runs past the end of the ME region." % name)
                return RepairResult(bytes(_copy(an)), log, False)
            buf[s:end] = b"\xff" * (end - s)
            log.append("Cleared %s (0x%X bytes at image 0x%X) - the ME rebuilds it on first boot." % (name, e.length, s))
            changed = True
    if changed:
        an.me.fix_fpt_checksum(buf, me_base)
        log.append("Recomputed ME $FPT checksum.")
        if mj >= 11:
            log.append("WARNING (CSME %d): this clean also removes the OEM FIT configuration kept in MFS. "
                       "ME Analyzer then reads the region as an Update image without FIT settings. If the "
                       "board needs its OEM settings, rebuild the region with Intel FIT from the stock RGN "
                       "instead, and keep your original dump." % mj)
        if 6 <= mj <= 10:
            log.append("ME %d: if the board still reports ME errors after flashing, rebuild the region from the "
                       "stock RGN with Intel FITC, which also re-applies the OEM settings." % mj)
    return RepairResult(bytes(buf), log, changed)


def me_cleaner_full(an, keep_data=False):
    """me_cleaner-style clean: keep only FTPR in the $FPT, blank the rest, fix checksum.

    This reduces the ME to its fundamental code partition (what me_cleaner does on
    pre-Skylake; on CSME 11+ it is the data-removal part). For a guaranteed-valid
    result on modern platforms, rebuild with Intel FIT instead.
    """
    import struct
    log = []
    buf = _copy(an)
    if not an.me or an.me.layout != "FPT":
        if an.me and an.me.layout_table:
            log.append("This CSME 12+ region uses a CSE layout table: its code partitions sit in boot "
                       "partitions outside the $FPT, so this me_cleaner-style clean is not supported here. "
                       "Rebuild the region with Intel FIT for this platform.")
        else:
            log.append("No $FPT ME region - cannot run me_cleaner clean.")
        return RepairResult(bytes(buf), log, False)
    me_base = an.ifd.region("ME").base if (an.ifd and an.ifd.valid and an.ifd.region("ME")) else 0
    fpt = me_base + an.me.fpt_off
    keep = {"FTPR"}
    if keep_data:
        keep |= {"MFS", "FTUP", "NFTP"}
    removed = []
    new_entries = []
    for e in an.me.entries:
        if e.name in keep:
            new_entries.append(e)
        elif e.valid:
            # blank the partition body
            s = me_base + e.offset
            buf[s:s + e.length] = b"\xff" * e.length
            removed.append(e.name)
    # rewrite FPT entry count and compact entries to only kept ones
    ent_base = fpt + an.me.fpt_hlen
    # zero out all entry slots first
    for i in range(an.me.fpt_num):
        buf[ent_base + i * 0x20: ent_base + (i + 1) * 0x20] = b"\xff" * 0x20
    for i, e in enumerate(new_entries):
        slot = ent_base + i * 0x20
        buf[slot:slot + 0x20] = b"\x00" * 0x20
        buf[slot:slot + 4] = e.name.encode("ascii").ljust(4, b"\x00")[:4]
        struct.pack_into("<I", buf, slot + 8, e.offset)
        struct.pack_into("<I", buf, slot + 12, e.length)
        # preserve a valid flags word (top byte must not be 0xFF or the entry reads invalid)
        struct.pack_into("<I", buf, slot + 0x1C, e.flags if (e.flags >> 24) != 0xFF else 0)
    struct.pack_into("<I", buf, fpt + 4, len(new_entries))
    # recompute header checksum
    an.me.fpt_num = len(new_entries)
    an.me.fix_fpt_checksum(buf, me_base)
    log.append("Kept: %s. Removed/blanked: %s." % (", ".join(sorted(keep)), ", ".join(removed) or "none"))
    log.append("Rewrote $FPT to %d partition(s) and fixed checksum." % len(new_entries))
    log.append("NOTE: for CSME 11+ a FIT rebuild is the guaranteed-valid route; "
               "verify with 'test' and keep your original.")
    return RepairResult(bytes(buf), log, bool(removed))


def clear_passwords(an, confidences=("high", "medium")):
    log = []
    buf = _copy(an)
    applied = unlockmod.clear_findings(buf, an.passwords, only_confidence=confidences)
    if applied:
        log.extend(applied)
        # if the ME FPT was in the cleared range, fix checksum defensively
        if an.me:
            me_base = an.ifd.region("ME").base if (an.ifd and an.ifd.valid and an.ifd.region("ME")) else 0
            try:
                me2 = memod.MeRegion(bytes(buf[me_base:me_base + len(an.me.data)]))
                if me2.checksum_ok is False:
                    me2.fix_fpt_checksum(buf, me_base)
            except Exception:
                pass
        return RepairResult(bytes(buf), log, True)
    log.append("No password findings at the selected confidence level.")
    return RepairResult(bytes(buf), log, False)
