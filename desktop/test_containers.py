import gzip
import io
import stat
import struct
import unittest
import uuid
import zipfile
from biostool.containers import extract_payloads
from biostool.identification import CAPSULE_GUIDS


def archive(name, data, mode=None):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as stream:
        info = zipfile.ZipInfo(name)
        if mode is not None:
            info.external_attr = mode << 16
        stream.writestr(info, data)
    return out.getvalue()


class ContainerTests(unittest.TestCase):
    def test_nested_zip_and_gzip(self):
        data = archive("payload.gz", gzip.compress(b"firmware"))
        rows = extract_payloads(data, "package.zip")
        self.assertEqual(rows[0]["data"], b"firmware")
        self.assertEqual(len(rows[0]["provenance"]), 2)
        self.assertFalse(rows[0]["flash_ready"])

    def test_traversal_and_links_rejected(self):
        for name in ("../escape", "/absolute", "C:\\file", "a/../../b"):
            with self.assertRaises(ValueError):
                extract_payloads(archive(name, b"x"))
        with self.assertRaises(ValueError):
            extract_payloads(archive("link", b"target", stat.S_IFLNK | 0o777))

    def test_size_depth_count_limits(self):
        with self.assertRaises(ValueError):
            extract_payloads(archive("large", b"x" * 32), max_member=16)
        with self.assertRaises(ValueError):
            extract_payloads(gzip.compress(b"x" * 32), max_total=16)
        with self.assertRaises(ValueError):
            extract_payloads(archive("nested", archive("leaf", b"x")), max_depth=1)
        with self.assertRaises(ValueError):
            extract_payloads(archive("leaf", b"x"), max_members=0)

    def test_capsule_payload_exact(self):
        capsule = uuid.UUID(next(iter(CAPSULE_GUIDS))).bytes_le + struct.pack("<III", 28, 0, 32) + b"DATA"
        rows = extract_payloads(capsule)
        self.assertEqual(rows[0]["data"], b"DATA")
        self.assertFalse(rows[0]["signature_verified"])

    def test_executables_not_run(self):
        with self.assertRaisesRegex(ValueError, "unsupported"):
            extract_payloads(b"MZ" + bytes(100))


if __name__ == "__main__":
    unittest.main()
