"""Conservative outer-container identification, independent of filenames.

Capsule GUIDs are shared with the existing web OEM extractor. Recognition is
structural evidence only; it does not authenticate an OEM signature.
"""
import struct
import uuid

CAPSULE_GUIDS = {
    "4A3CA68B-7723-48FB-803D-578CC1FEC44D": "AMI Aptio capsule",
    "3B6686BD-0D76-4030-B70E-B5519E2FC5A0": "UEFI capsule",
    "6DCBD5ED-E82D-4C44-BDA1-7194199AD92A": "UEFI firmware management capsule",
    "539182B9-ABB5-4391-B69A-E3A943F72FCC": "UEFI capsule (Lenovo)",
    "14EEBB90-890A-43DB-AED1-5D3C4588A418": "Toshiba capsule",
}


def identify_container(data):
    out = {"kind": None, "confidence": "unknown", "offset": 0,
           "payload_offset": None, "payload_size": None, "errors": [],
           "signature_verified": False}
    for magic, name in ((b"PK\x03\x04", "ZIP archive"), (b"PK\x05\x06", "ZIP archive"),
                        (b"Rar!\x1a\x07", "RAR archive"),
                        (b"7z\xbc\xaf\x27\x1c", "7-Zip archive"),
                        (b"\x1f\x8b\x08", "gzip container")):
        if data.startswith(magic):
            out.update(kind=name, confidence="signature")
            return out
    if len(data) >= 16:
        guid = str(uuid.UUID(bytes_le=bytes(data[:16]))).upper()
        if guid in CAPSULE_GUIDS:
            out.update(kind=CAPSULE_GUIDS[guid], confidence="signature", guid=guid)
            if len(data) < 28:
                out["errors"].append("Truncated capsule header")
                return out
            header, flags, size = struct.unpack_from("<III", data, 16)
            out.update(header_size=header, flags=flags, declared_size=size)
            if header < 28 or header >= size or size > len(data):
                out["errors"].append("Invalid capsule header/payload bounds")
            else:
                out.update(confidence="structural", payload_offset=header,
                           payload_size=size - header, trailing_bytes=len(data) - size)
            return out
    if data[:2] == b"MZ":
        out.update(kind="DOS/PE executable container", confidence="signature")
        if len(data) >= 64:
            offset = struct.unpack_from("<I", data, 60)[0]
            if offset <= len(data) - 24 and data[offset:offset + 4] == b"PE\0\0":
                out.update(kind="PE executable container", confidence="structural", pe_offset=offset)
        return out
    return out
