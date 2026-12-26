import hashlib
import runpy
import tempfile
import unittest
from pathlib import Path


sha256 = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts" / "gen-sbom.py"))["sha256"]


class SbomTests(unittest.TestCase):
    def test_hashes_lf_bytes_and_rejects_crlf(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "source.js"
            path.write_bytes(b"first\nsecond\n")
            self.assertEqual(sha256(path), hashlib.sha256(b"first\nsecond\n").hexdigest())
            path.write_bytes(b"first\r\nsecond\r\n")
            with self.assertRaisesRegex(ValueError, "CRLF.*convert.*LF"):
                sha256(path)


if __name__ == "__main__":
    unittest.main()
