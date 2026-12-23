"""Read-only AMD directory diagnostics using the existing web format definitions.

Entry addresses are preserved as raw 64-bit values, never guessed or transplanted.
Directory checksums do not authenticate PSP firmware signatures.
"""
import re
import struct


def fletcher32(data):
    if len(data) % 2:
        raise ValueError("Fletcher-32 input must have an even byte length")
    c0 = c1 = 0xffff
    for start in range(0, len(data), 718):
        for (word,) in struct.iter_unpack("<H", data[start:start + 718]):
            c0 += word
            c1 += c0
        c0 = (c0 & 0xffff) + (c0 >> 16)
        c1 = (c1 & 0xffff) + (c1 >> 16)
    c0 = (c0 & 0xffff) + (c0 >> 16)
    c1 = (c1 & 0xffff) + (c1 >> 16)
    return ((c1 << 16) | c0) & 0xffffffff


def inspect_amd(data):
    directories = []
    for magic in (b"$PSP", b"$PL2", b"$BHD", b"$BL2", b"2PSP", b"2BHD"):
        offset = 0
        while len(directories) < 64:
            offset = data.find(magic, offset)
            if offset < 0:
                break
            if offset + 16 > len(data):
                break
            stored, count = struct.unpack_from("<II", data, offset + 4)
            combo = magic in (b"2PSP", b"2BHD")
            header = 32 if combo else 16
            width = 16 if combo or magic in (b"$PSP", b"$PL2") else 24
            length = header + count * width
            if 0 < count <= 256 and length <= len(data) - offset:
                entries = []
                for index in range(count):
                    entry = offset + header + index * width
                    entry_type, size, address = struct.unpack_from("<IIQ", data, entry)
                    entries.append({"type_or_selector": entry_type,
                                    "size_or_cpu_id": size, "raw_address": address,
                                    "resolved_offset": None})
                directories.append({"offset": offset, "signature": magic.decode(),
                                    "size": length, "count": count,
                                    "checksum_ok": fletcher32(data[offset + 8:offset + length]) == stored,
                                    "entries": entries})
            offset += 4
    versions = []
    for match in re.finditer(rb"AGESA![\x20-\x7e]{0,90}", data):
        text = match.group().decode("ascii").strip()
        if text not in versions:
            versions.append(text)
        if len(versions) >= 8:
            break
    return {"directories": sorted(directories, key=lambda d: d["offset"]),
            "agesa_strings": versions, "signature_verified": False,
            "repair_supported": False, "address_resolution": "unsupported"}
