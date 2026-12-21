import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import counterpart  # noqa: E402


class CaddySection(unittest.TestCase):
    def test_http_only_and_markers(self):
        section = counterpart.caddy_section(
            labels={"wordspace": None},
            statics={"343.casuconsulto.click": "/srv/343-prod/www"})
        self.assertIn(counterpart.MARKER_BEGIN, section)
        self.assertIn(counterpart.MARKER_END, section)
        self.assertIn("http://wordspace.preview.casuconsulto.click {", section)
        self.assertIn("http://preview.casuconsulto.click {", section)
        self.assertIn("http://343.casuconsulto.click {", section)
        self.assertIn("root * /srv/343-prod/www", section)
        # no bare https site address: acme cannot pass pre-dns-flip
        for line in section.splitlines():
            if line.endswith("{") and "casuconsulto" in line:
                self.assertTrue(line.startswith("http://"), line)
        # egress shape carries over (encode + access log)
        self.assertIn("encode @notsse zstd gzip", section)


class Dedupe(unittest.TestCase):
    def test_hardlinks_identical_only(self):
        with tempfile.TemporaryDirectory() as root:
            a = os.path.join(root, "a", "font.woff2")
            b = os.path.join(root, "b", "font.woff2")
            c = os.path.join(root, "b", "other.txt")
            os.makedirs(os.path.dirname(a))
            os.makedirs(os.path.dirname(b))
            for path, data in [(a, b"x" * 1000), (b, b"x" * 1000), (c, b"y" * 1000)]:
                with open(path, "wb") as fh:
                    fh.write(data)
            total, linked, saved = counterpart.dedupe([root])
            self.assertEqual((total, linked, saved), (3, 1, 1000))
            self.assertEqual(os.stat(a).st_ino, os.stat(b).st_ino)
            self.assertNotEqual(os.stat(a).st_ino, os.stat(c).st_ino)
            # idempotent
            self.assertEqual(counterpart.dedupe([root])[1], 0)


if __name__ == "__main__":
    unittest.main()
