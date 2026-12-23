"""Bounded ZIP/gzip/capsule extraction, with no execution of OEM programs.

Extracted payloads are evidence, not authenticated or flash-ready images.
RAR/7z/PE proprietary packers remain explicitly unsupported by this extractor.
"""
import gzip
import io
from pathlib import PurePosixPath
import stat
import zipfile
from .identification import identify_container
from .util import sha256


def safe_name(name):
    normalized = name.replace("\\", "/")
    path = PurePosixPath(normalized)
    if not normalized or path.is_absolute() or ".." in path.parts or ":" in normalized or "\0" in normalized:
        raise ValueError("Unsafe archive member path")
    reserved = {"CON", "PRN", "AUX", "NUL"} | {"COM%d" % i for i in range(1, 10)} | {"LPT%d" % i for i in range(1, 10)}
    for part in path.parts:
        if part.endswith((".", " ")) or any(c in part for c in '<>"|?*') or part.split(".")[0].upper() in reserved:
            raise ValueError("Unsafe or nonportable archive member path")
    return str(path)


def extract_payloads(data, name="input", max_member=128 << 20,
                     max_total=512 << 20, max_members=2000, max_depth=4):
    outputs = []
    seen = set()
    budget = {"bytes": 0, "members": 0}

    def visit(payload, label, depth, provenance):
        if depth > max_depth:
            raise ValueError("Nested container depth limit exceeded")
        label = safe_name(label)
        container = identify_container(payload)
        if container["errors"]:
            raise ValueError("; ".join(container["errors"]))
        kind = container["kind"]
        if kind == "ZIP archive":
            with zipfile.ZipFile(io.BytesIO(payload)) as archive:
                for member in archive.infolist():
                    budget["members"] += 1
                    if budget["members"] > max_members:
                        raise ValueError("Archive member count limit exceeded")
                    member_name = safe_name(member.filename)
                    mode = member.external_attr >> 16
                    if stat.S_ISLNK(mode) or (stat.S_IFMT(mode) not in (0, stat.S_IFREG, stat.S_IFDIR)):
                        raise ValueError("Archive links and special files are unsupported")
                    if member.is_dir():
                        continue
                    if member.flag_bits & 1:
                        raise ValueError("Encrypted ZIP members are unsupported")
                    if member.file_size > max_member or member.file_size > max_total - budget["bytes"]:
                        raise ValueError("Archive decompression size limit exceeded")
                    with archive.open(member) as source:
                        child = source.read(max_member + 1)
                    if len(child) != member.file_size or len(child) > max_member:
                        raise ValueError("Archive member size mismatch")
                    budget["bytes"] += len(child)
                    visit(child, label + ".contents/" + member_name, depth + 1,
                          provenance + [{"kind": kind, "member": member_name}])
            return
        if kind == "gzip container":
            with gzip.GzipFile(fileobj=io.BytesIO(payload)) as source:
                child = source.read(min(max_member, max_total - budget["bytes"]) + 1)
            if len(child) > max_member or len(child) > max_total - budget["bytes"]:
                raise ValueError("gzip decompression size limit exceeded")
            budget["bytes"] += len(child)
            visit(child, label + ".payload", depth + 1, provenance + [{"kind": kind}])
            return
        if container["payload_offset"] is not None:
            offset, size = container["payload_offset"], container["payload_size"]
            child = payload[offset:offset + size]
            visit(child, label + ".payload", depth + 1,
                  provenance + [{"kind": kind, "offset": offset, "size": size,
                                 "container_sha256": sha256(payload)}])
            return
        if kind:
            raise ValueError("Extraction unsupported for " + kind + "; no OEM binary will be executed")
        if len(payload) > max_member:
            raise ValueError("Payload size limit exceeded")
        if label.casefold() in seen:
            raise ValueError("Duplicate or case-colliding output member")
        seen.add(label.casefold())
        outputs.append({"path": label, "data": bytes(payload), "size": len(payload),
                        "sha256": sha256(payload), "provenance": provenance,
                        "signature_verified": False, "flash_ready": False})

    visit(bytes(data), name, 0, [])
    return outputs
