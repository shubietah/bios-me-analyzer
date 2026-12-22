"""BIOS password / lock detection and clearing.

For devices the operator owns or is authorised to service. Detects where a
supervisor/EFI password is stored and offers to null it so the firmware falls
back to 'no password'. Always works on a copy; never touches the live chip.
"""
from .util import u16, u32, printable_strings

# Apple EFI: the $SVS store holds the firmware password hash. GUID shared with
# .SCBO/FWAppCmd is 5D62B28D-6ED2-40B4-A560-6CD79B93D366.
APPLE_SVS_SIG = b"$SVS"
APPLE_FSYS_SIG = b"Fsys"

# AMI Aptio supervisor/user password variable store.
AMITSE_GUID = "C811FA38-42C8-4579-A9BB-60E94EDDFB34"
AMITSE_NAMES = ("AMITSESetup", "SecureBootSetup", "Setup")

# Dell proprietary password store.
DELL_DVAR_SIG = b"DVAR"

# Names that commonly carry password material across vendors.
PASSWORD_VAR_HINTS = ("password", "pwd", "svp", "supervisor", "adminpw", "userpw",
                      "setuppassword", "syspassword", "hddpwd", "secconfig",
                      "oemdefaultpwd", "systemlock", "userpassword", "adminpassword")

# Insyde H2O: password material often lives in SystemLockVariable / a Setup var.
# Matched as substrings, so keep them specific: "custom" alone matched Secure Boot and
# language variables (Custom, CustomPlatformLang, MeSetupStorageCustom) on real HP/Insyde dumps.
INSYDE_VAR_HINTS = ("systemlockvariable", "insydepassword", "setuppassword", "$hvr")
# Phoenix stores passwords in EVSA/GVRS variable stores.
PHOENIX_HINTS = ("gvrs", "svrs", "evsa")


class Finding:
    def __init__(self, vendor, where, offset, length, detail, action, confidence):
        self.vendor = vendor
        self.where = where
        self.offset = offset
        self.length = length
        self.detail = detail
        self.action = action          # callable(buf) -> description, or None
        self.confidence = confidence  # "high" | "medium" | "low"

    def row(self):
        return (self.vendor, self.where, "0x%X" % self.offset if self.offset is not None else "-",
                self.length, self.confidence, self.detail)


def scan_passwords(image, bios_region=None, me_region=None, vendor="unknown"):
    """Return a list of Finding for password / lock material in `image` (bytes)."""
    d = bytes(image)
    findings = []

    # ---- Apple EFI ----
    pos = 0
    svs_hits = []
    while True:
        i = d.find(APPLE_SVS_SIG, pos)
        if i < 0:
            break
        svs_hits.append(i)
        pos = i + 4
    if svs_hits:
        for idx, i in enumerate(svs_hits):
            # The password block sits in the bytes following the $SVS tag until
            # the next store tag / padding. We null a bounded window.
            win = _apple_svs_window(d, i)
            nonblank = d[win[0]:win[1]].count(0xFF) < (win[1] - win[0])
            findings.append(Finding(
                "Apple EFI", "$SVS store #%d" % (idx + 1), i, win[1] - win[0],
                "Apple firmware-password store. %s" % ("Contains data (password likely SET)"
                                                       if nonblank else "Looks empty"),
                _make_null_action(win[0], win[1]),
                "high" if nonblank else "low"))

    # ---- AMI Aptio ----
    if bios_region is not None:
        for v in bios_region.variables:
            if not v.active:
                continue  # deleted or half-written copy; the live one is listed separately
            nm = (v.name or "").lower()
            if v.guid == AMITSE_GUID or any(h in nm for h in ("amitsesetup",)):
                findings.append(Finding(
                    "AMI Aptio", "NVRAM var '%s'" % (v.name or "AMITSESetup"),
                    v.offset, v.size,
                    "AMI TSE setup/password varstore (GUID %s). Password may be a hash inside; "
                    "nulling the whole var resets setup to defaults." % AMITSE_GUID,
                    _make_null_action(v.data_off or v.offset,
                                      (v.data_off + v.data_len) if v.data_off else v.offset + v.size),
                    "medium"))
            elif any(h in nm for h in PASSWORD_VAR_HINTS):
                findings.append(Finding(
                    bios_region.vendor, "NVRAM var '%s'" % v.name, v.offset, v.size,
                    "Variable name suggests password material.",
                    _make_null_action(v.data_off or v.offset,
                                      (v.data_off + v.data_len) if v.data_off else v.offset + v.size),
                    "low"))

    # ---- Dell DVAR ----
    pos = 0
    while True:
        i = d.find(DELL_DVAR_SIG, pos)
        if i < 1:
            break
        findings.append(Finding(
            "Dell", "DVAR store", i, 0x40,
            "Dell password store (DVAR). Dell keeps admin/user passwords XOR-encrypted "
            "(not hashed), so they can be recovered or nulled. Clearing removes the password. "
            "Master passwords for the service-tag prompt can also be derived (bios-pw.org).",
            _make_null_action(i, i + 0x40),
            "medium"))
        pos = i + 4

    # ---- Insyde H2O ----
    if bios_region is not None and bios_region.vendor == "Insyde H2O":
        named = {f.offset for f in findings}
        for v in bios_region.variables:
            nm = (v.name or "").lower()
            if not v.active or v.offset in named:
                continue
            if any(h in nm for h in INSYDE_VAR_HINTS) or "password" in nm:
                findings.append(Finding(
                    "Insyde H2O", "NVRAM var '%s'" % v.name, v.offset, v.size,
                    "Variable name matches an Insyde H2O password/lock name. The name alone does "
                    "not prove a password structure, so it is not cleared automatically: check it "
                    "by hand (or with Insyde H2OUVE) before clearing.",
                    _make_null_action(v.data_off or v.offset,
                                      (v.data_off + v.data_len) if v.data_off else v.offset + v.size),
                    "low"))
        if not any(f.vendor == "Insyde H2O" for f in findings):
            findings.append(Finding(
                "Insyde H2O", "Insyde NVRAM", None, 0,
                "Insyde H2O detected but no explicit password variable matched. The password may be "
                "hashed inside the Setup store or checked by a DXE driver. Use H2OUVE to dump vars, "
                "or compare against a known-good dump to locate it.",
                None, "low"))

    # ---- Phoenix (EVSA / GVRS) ----
    if bios_region is not None and bios_region.vendor == "Phoenix":
        for fmt, off, size in bios_region.nvram_stores:
            if fmt in ("EVSA",):
                findings.append(Finding(
                    "Phoenix", "EVSA store", off, size or 0,
                    "Phoenix EVSA variable store. Supervisor password lives here as a hash; it can "
                    "usually be nulled, or the whole store cleared to reset settings. Verify the "
                    "store checksum after editing.",
                    None, "low"))

    # ---- Lenovo ThinkPad SVP (important caveat) ----
    if bios_region is not None and bios_region.vendor == "Lenovo":
        findings.append(Finding(
            "Lenovo", "ThinkPad SVP (note)", None, 0,
            "On most ThinkPads the Supervisor Password is NOT in this SPI flash - it lives in a "
            "separate small EEPROM (e.g. a 24Cxx on the I2C/SMBus) or the EC. Clearing the main "
            "BIOS NVRAM usually will NOT remove it; you typically need to read/erase that EEPROM. "
            "Check the board before assuming an SPI edit will help.",
            None, "low"))

    # ---- generic NVRAM clear fallback ----
    if bios_region is not None and bios_region.nvram_stores and not findings:
        fmt, off, size = bios_region.nvram_stores[0]
        findings.append(Finding(
            vendor, "NVRAM store (%s)" % fmt, off, size or 0,
            "No specific password variable matched. On many boards, clearing the whole NVRAM "
            "store resets all settings (password included) to firmware defaults. Higher risk.",
            None, "low"))

    return findings


def decode_ami_password(blob):
    """Attempt to decode an AMI TSE stored password.

    AMI stores the password as an obfuscated scancode sequence, commonly prefixed
    with 0x80 and null-terminated. This maps USB-HID-style scancodes back to
    characters. It is a best-effort recovery (layouts vary); on newer boards the
    password is a real hash and will not decode to text.
    """
    b = bytes(blob)
    # strip a leading 0x80 marker if present
    if b[:1] == b"\x80":
        b = b[1:]
    # Try straight ASCII first
    ascii_run = bytearray()
    for v in b:
        if v == 0:
            break
        if 0x20 <= v < 0x7F:
            ascii_run.append(v)
        else:
            ascii_run = bytearray()
            break
    if len(ascii_run) >= 3:
        return ascii_run.decode("ascii")
    # HID scancode map (US)
    hid = {0x04: "a", 0x05: "b", 0x06: "c", 0x07: "d", 0x08: "e", 0x09: "f", 0x0A: "g",
           0x0B: "h", 0x0C: "i", 0x0D: "j", 0x0E: "k", 0x0F: "l", 0x10: "m", 0x11: "n",
           0x12: "o", 0x13: "p", 0x14: "q", 0x15: "r", 0x16: "s", 0x17: "t", 0x18: "u",
           0x19: "v", 0x1A: "w", 0x1B: "x", 0x1C: "y", 0x1D: "z",
           0x1E: "1", 0x1F: "2", 0x20: "3", 0x21: "4", 0x22: "5", 0x23: "6", 0x24: "7",
           0x25: "8", 0x26: "9", 0x27: "0", 0x2C: " ", 0x2D: "-", 0x2E: "="}
    out = []
    for v in b:
        if v == 0:
            break
        if v in hid:
            out.append(hid[v])
        elif v == 0xFF:
            break
        else:
            out = []
            break
    if len(out) >= 3:
        return "".join(out) + "  (decoded from scancodes - verify)"
    return None


def try_decode_passwords(image, findings):
    """Add a decoded-password hint to AMI/Dell findings where possible."""
    d = bytes(image)
    results = []
    for f in findings:
        if f.offset is None:
            continue
        if f.vendor.startswith("AMI"):
            blob = d[f.offset:f.offset + min(f.length or 0x40, 0x40)]
            # search a small window for the 0x80-prefixed block
            dec = decode_ami_password(blob)
            if not dec:
                j = blob.find(b"\x80")
                if j >= 0:
                    dec = decode_ami_password(blob[j:])
            if dec:
                results.append((f, dec))
    return results


def _apple_svs_window(d, i):
    """Bound the $SVS data block: from after the tag to the next tag/0xFF run."""
    start = i + 4
    end = start
    n = len(d)
    blanks = 0
    while end < n and end - start < 0x400:
        if d[end] == 0xFF:
            blanks += 1
            if blanks >= 16:
                end -= 15
                break
        else:
            blanks = 0
        # stop at a new store tag
        if d[end:end + 4] in (b"$SVS", b"Fsys", b"Gaid", b"$VSS"):
            break
        end += 1
    return (start, max(end, start + 0x10))


def _make_null_action(start, end):
    def action(buf, _s=start, _e=end):
        n = min(_e, len(buf))
        before = bytes(buf[_s:n])
        for k in range(_s, n):
            buf[k] = 0xFF
        return "Filled 0x%X..0x%X (%d bytes) with 0xFF (was %s)" % (
            _s, n, n - _s, "non-blank" if before.count(0xFF) < len(before) else "already blank")
    return action


def clear_findings(buf, findings, only_confidence=("high", "medium")):
    """Apply the null actions of selected findings to bytearray `buf`."""
    log = []
    for f in findings:
        if f.action and f.confidence in only_confidence:
            log.append("[%s] %s: %s" % (f.vendor, f.where, f.action(buf)))
    return log
