#!/usr/bin/env bash
# CLI wrapper: ./biostool.sh analyze dump.bin   (same commands as Windows)
cd "$(dirname "$0")"
exec python3 biostool.py "$@"
