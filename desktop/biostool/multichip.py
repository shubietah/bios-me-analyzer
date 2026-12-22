"""Lossless multi-chip handling. Chip order is explicit, never inferred."""
from hashlib import sha256

from .ifd import FlashDescriptor


def _reset_vector(top16):
    """Intel x86 reset vector in the last 16 bytes of flash: optional NOPs and
    WBINVD (0F 09, used by Insyde/Phoenix), then a near or short JMP."""
    b = bytes(top16)
    i = 0
    while i < 6 and i < len(b):
        if b[i] == 0x90:
            i += 1
        elif b[i:i + 2] == b"\x0f\x09":
            i += 2
        else:
            break
    return i < len(b) and b[i] in (0xE9, 0xEB)


def check_layout(chips):
    """Compare caller-ordered chips with the flash descriptor in chip 1.

    ``ok`` is True only when the descriptor declares exactly these chip sizes.
    Order evidence: the descriptor must sit in chip 1 (chip select 0), and on
    Intel boards the reset vector should be in the last 16 bytes of the joined
    image. Neither proves the board's wiring."""
    chips = [(label, bytes(data)) for label, data in chips]
    rep = {"ok": False, "descriptor_chip": None, "declared": [], "chips": [], "problems": [],
           "padding": [], "reset_vector_at_top": None}
    for i, (label, data) in enumerate(chips):
        if FlashDescriptor(data).valid:
            rep["descriptor_chip"] = i + 1
            break
    if rep["descriptor_chip"] is None:
        rep["problems"].append("No Intel flash descriptor in any chip; sizes and order cannot be checked")
        return rep
    if rep["descriptor_chip"] != 1:
        rep["problems"].append("The flash descriptor is in chip %d; it must be chip 1 (first in address order)"
                               % rep["descriptor_chip"])
    declared = FlashDescriptor(chips[rep["descriptor_chip"] - 1][1]).components()
    rep["declared"] = declared
    if len(declared) != len(chips):
        rep["problems"].append("Descriptor declares %d chip(s); %d were given" % (len(declared), len(chips)))
    for i, (label, data) in enumerate(chips):
        want = declared[i] if i < len(declared) else None
        row = {"label": label, "size": len(data), "declared": want}
        if want and len(data) > want:
            tail = data[want:]
            row["extra"] = len(tail)
            row["extra_all_ff"] = tail.count(0xFF) == len(tail)
            rep["padding"].append(i + 1)
            rep["problems"].append("Chip %d (%s) is %d bytes, %d more than the %d the descriptor declares%s"
                                   % (i + 1, label, len(data), len(tail), want,
                                      " (the extra bytes are all 0xFF)" if row["extra_all_ff"] else ""))
        elif want and len(data) < want:
            rep["problems"].append("Chip %d (%s) is %d bytes, smaller than the %d declared - incomplete read"
                                   % (i + 1, label, len(data), want))
        rep["chips"].append(row)
    if not rep["problems"]:
        rep["reset_vector_at_top"] = _reset_vector(chips[-1][1][-16:])
        rep["ok"] = True
    return rep


def strip_padding(chips, report):
    """Remove only trailing bytes past a chip's declared size, and only when they
    are all 0xFF. For an explicit caller choice; returns (new_chips, removed)."""
    out, removed = [], []
    for i, (label, data) in enumerate(chips):
        row = report["chips"][i] if i < len(report["chips"]) else {}
        if row.get("extra") and row.get("extra_all_ff"):
            out.append((label, bytes(data[:row["declared"]])))
            removed.append({"chip": i + 1, "label": label, "bytes": row["extra"],
                            "original_size": len(data), "original_sha256": sha256(bytes(data)).hexdigest()})
        else:
            out.append((label, bytes(data)))
    return out, removed


def join_chips(chips):
    """Accept ordered (label, bytes) pairs; return combined bytes and manifest."""
    chips = list(chips)
    if not 2 <= len(chips) <= 16:
        raise ValueError("Provide 2 to 16 chips in verified address order")
    parts = []
    payload = bytearray()
    for label, data in chips:
        if not isinstance(label, str) or not label or not data:
            raise ValueError("Every chip requires a label and non-empty data")
        data = bytes(data)
        parts.append({"label": label, "offset": len(payload), "size": len(data),
                      "sha256": sha256(data).hexdigest()})
        payload.extend(data)
    result = bytes(payload)
    return result, {"schema_version": 1, "size": len(result),
                    "sha256": sha256(result).hexdigest(), "chips": parts,
                    "order_source": "explicit caller order; board order not independently verified"}


def split_chips(data, manifest):
    """Validate layout and every hash before returning any chip bytes."""
    if manifest.get("schema_version") != 1 or manifest.get("size") != len(data):
        raise ValueError("Unsupported manifest or combined size mismatch")
    if sha256(data).hexdigest() != manifest.get("sha256"):
        raise ValueError("Combined image hash mismatch")
    parts = manifest.get("chips")
    if not isinstance(parts, list) or not 2 <= len(parts) <= 16:
        raise ValueError("Invalid chip count")
    result = []
    offset = 0
    for part in parts:
        size = part.get("size")
        if type(size) is not int or size <= 0 or part.get("offset") != offset or size > len(data) - offset:
            raise ValueError("Invalid, overlapping or incomplete chip boundary")
        payload = bytes(data[offset:offset + size])
        if sha256(payload).hexdigest() != part.get("sha256"):
            raise ValueError("Chip hash mismatch")
        result.append((part.get("label"), payload))
        offset += size
    if offset != len(data):
        raise ValueError("Manifest leaves unassigned trailing bytes")
    return result
