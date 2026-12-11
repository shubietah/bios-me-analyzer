#!/usr/bin/env python3
"""CLI entry point: `python biostool.py <command> ...` or the built biostool.exe."""
import sys
from biostool.cli import main

if __name__ == "__main__":
    sys.exit(main())
