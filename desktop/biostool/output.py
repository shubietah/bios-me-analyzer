"""Create separate outputs without overwriting an input or an existing file."""
from pathlib import Path


def write_new(path, data, inputs=()):
    destination = Path(path)
    for source in inputs:
        source = Path(source)
        if destination.resolve() == source.resolve() or (
                destination.exists() and source.exists() and destination.samefile(source)):
            raise ValueError("Output must be a separate file; input overwrite refused")
    # Exclusive create rejects existing files, symlinks and hard links, including
    # files created after the path comparison. Never truncate an existing file.
    with destination.open("xb") as stream:
        stream.write(data)
