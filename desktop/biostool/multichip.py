"""Lossless multi-chip handling. Chip order is explicit, never inferred."""
from hashlib import sha256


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
