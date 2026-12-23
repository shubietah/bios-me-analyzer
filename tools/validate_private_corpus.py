"""Read-only corpus check with sanitized records. Keep manifests/results private.

Usage: python3 tools/validate_private_corpus.py --manifest /private/manifest.json
       --out /private/results.json [--engine-root /path/to/baseline]

Manifest is a JSON list containing {path, size, sha256} per extracted member.
No firmware bytes or board identities are written to the result.
"""
import argparse
import hashlib
import json
from pathlib import Path
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--engine-root", default=str(Path(__file__).resolve().parents[1]))
    parser.add_argument("--opaque", action="append", default=[])
    args = parser.parse_args()
    repository = Path(__file__).resolve().parents[1]
    output = Path(args.out).resolve()
    if output == repository or repository in output.parents:
        parser.error("Private corpus results must be stored outside the repository")
    sys.path.insert(0, str(Path(args.engine_root) / "desktop"))
    from biostool.analyzer import Analysis
    with open(args.manifest, encoding="utf-8") as source:
        records = json.load(source)
    for path in args.opaque:
        records.append({"path": path, "size": Path(path).stat().st_size})
    results = []
    for index, record in enumerate(records):
        path = Path(record["path"])
        if not 1024 <= record["size"] <= 128 << 20:
            continue
        if path.suffix.lower() in (".jpg", ".jpeg", ".png", ".pdf", ".html", ".txt", ".exe"):
            continue
        before = path.read_bytes()
        digest = hashlib.sha256(before).hexdigest()
        if record.get("sha256") not in (None, digest):
            raise ValueError("Manifest/input hash mismatch at record %d" % index)
        result = {"sample": "sample-%02d" % index, "size": len(before), "sha256": digest}
        try:
            analysis = Analysis("private sample", before)
            result.update(kind=analysis.image_kind, status=analysis.status,
                          me=analysis.me.summary() if analysis.me else None,
                          volumes=len(analysis.bios.volumes) if analysis.bios else 0)
        except Exception as error:
            # Do not include exception text that could contain input paths/identities.
            result["exception"] = type(error).__name__
        result["input_unchanged"] = hashlib.sha256(path.read_bytes()).hexdigest() == digest
        results.append(result)
    with output.open("x", encoding="utf-8") as target:
        json.dump(results, target, indent=2)
    failures = sum("exception" in item or not item["input_unchanged"] for item in results)
    print("%d candidates; %d parser/input-integrity failures" % (len(results), failures))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
