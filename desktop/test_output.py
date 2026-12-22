import os
from pathlib import Path
import tempfile
import unittest

from biostool.output import write_new


class OutputTests(unittest.TestCase):
    def test_original_and_existing_outputs_preserved(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "original.bin"
            source.write_bytes(b"original")
            with self.assertRaises(ValueError):
                write_new(source, b"edited", inputs=(source,))
            output = Path(directory) / "copy.bin"
            write_new(output, b"edited", inputs=(source,))
            with self.assertRaises(FileExistsError):
                write_new(output, b"replacement", inputs=(source,))
            self.assertEqual(source.read_bytes(), b"original")
            self.assertEqual(output.read_bytes(), b"edited")

    def test_links_to_original_preserved(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "original.bin"
            source.write_bytes(b"original")
            for name, link in (("symbolic", os.symlink), ("hard", os.link)):
                alias = Path(directory) / name
                link(source, alias)
                with self.assertRaises(ValueError):
                    write_new(alias, b"edited", inputs=(source,))
                self.assertEqual(source.read_bytes(), b"original")


if __name__ == "__main__":
    unittest.main()
