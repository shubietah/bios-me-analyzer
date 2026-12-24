"""Tests for biostool.library (run: python test_library.py)."""
import hashlib
import json
import os
import tempfile
import types

from biostool import library


def entry(sku, v, t, n, link="https://mega.nz/file/abc#def"):
    return {"f": "CSME12.0", "s": sku, "v": v, "t": t, "n": n, "l": link, "r": "PRD", "nv": 1}


def main():
    signature = b"\x5a" * 0x100
    blob = bytearray(b"\xff" * 0x1000)
    blob[0x1C:0x20] = b"$MN2"
    blob[0x184:0x284] = signature
    key = hashlib.sha256(signature).hexdigest()[:16].upper()
    doc = {"links": [entry("CON_LP_C", "12.0.93.2331", "EXTR", "a.bin"),
                     entry("COR_H_BA", "12.0.93.2331", "EXTR-Y", "b.bin"),
                     entry("CON_LP_C", "12.0.90.2072", "RGN", "c.bin"),
                     entry("CON_LP_C", "12.0.95.1", "EXTR", "d.bin", "https://example.invalid/x")],
           "meta": {}, "sig": {key: "12.0.93.2331_CON_LP_C_PRD_EXTR"}}
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, library.INDEX_NAME)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(doc, f)
        loaded = library.load(path)
    assert len(loaded["links"]) == 3, "a record without a real link must be dropped"
    me = types.SimpleNamespace(version=(12, 0, 93, 2331), family="CSME", sku_info={}, mfs_state=lambda: ("", 0.0))
    analysis = types.SimpleNamespace(me=me, data=bytes(blob), ifd=None, path="dump.bin")
    q = library.detect(analysis, loaded)
    assert (q["cls"], q["plat"], q["step"], q["release"], q["type"]) == ("CON", "LP", "C", "PRD", "RGN"), q
    exact, other = library.match(loaded, q)
    assert [r["entry"]["n"] for r in exact] == ["a.bin"], exact
    assert [r["entry"]["n"] for r in other] == ["c.bin"], "wrong SKU must not be offered"
    unknown = dict(q, cls=None, plat=None, step=None, release=None)
    assert library.match(loaded, unknown)[0] == [], "no exact match without a confirmed SKU"
    assert [r["entry"]["n"] for r in library.search(loaded, "cor h")] == ["b.bin"]
    assert "not stock" in library.describe(library.records(loaded)[0])
    assert library.NOT_VERIFIED in library.describe(library.records(loaded)[0])
    print("library tests passed")


if __name__ == "__main__":
    main()
