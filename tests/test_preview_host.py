#!/usr/bin/env python3
"""tests for preview_host — host routing, placeholder, static
serve, traversal rejection, noindex. stdlib unittest, real http
against a throwaway root on an ephemeral port.

run: python3 -m unittest discover -s tests -v
"""

import http.client
import os
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import preview_host


class PreviewHostTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        root = cls.tmp.name
        # rng: deployed static site with an asset
        os.makedirs(os.path.join(root, "rng", "dist", "assets"))
        with open(os.path.join(root, "rng", "dist", "index.html"), "w") as fh:
            fh.write("<h1>rng preview</h1>")
        with open(os.path.join(root, "rng", "dist", "assets", "app.js"), "w") as fh:
            fh.write("console.log(1)")
        # dashboard: dir exists, nothing deployed
        os.makedirs(os.path.join(root, "dashboard", "dist"))
        # secret outside any dist, traversal target
        with open(os.path.join(root, "secret.txt"), "w") as fh:
            fh.write("nope")
        cls.server = preview_host.make_server(port=0, root=root)
        cls.server.log = lambda msg: None
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.tmp.cleanup()

    def get(self, host, path):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        conn.request("GET", path, headers={"Host": host})
        resp = conn.getresponse()
        body = resp.read().decode("utf-8", "replace")
        headers = {k.lower(): v for k, v in resp.getheaders()}
        conn.close()
        return resp.status, headers, body

    def test_vhost_static_index(self):
        status, headers, body = self.get("rng.preview.casuconsulto.click", "/")
        self.assertEqual(status, 200)
        self.assertIn("rng preview", body)
        self.assertEqual(headers["x-robots-tag"], "noindex, nofollow")
        self.assertIn("no-cache", headers["cache-control"])

    def test_vhost_asset_content_type(self):
        status, headers, _ = self.get(
            "rng.preview.casuconsulto.click", "/assets/app.js"
        )
        self.assertEqual(status, 200)
        self.assertEqual(headers["content-type"], "text/javascript; charset=utf-8")

    def test_spa_fallback_extensionless(self):
        status, _, body = self.get("rng.preview.casuconsulto.click", "/some/route")
        self.assertEqual(status, 200)
        self.assertIn("rng preview", body)

    def test_missing_asset_404(self):
        status, _, _ = self.get("rng.preview.casuconsulto.click", "/nope.css")
        self.assertEqual(status, 404)

    def test_placeholder_when_nothing_deployed(self):
        status, headers, body = self.get(
            "dashboard.preview.casuconsulto.click", "/"
        )
        self.assertEqual(status, 200)
        self.assertIn("dashboard preview — nothing deployed yet", body)
        self.assertIn("https://dashboard.casuconsulto.click/", body)
        self.assertIn("/srv/preview/dashboard/dist/", body)
        self.assertEqual(headers["x-robots-tag"], "noindex, nofollow")

    def test_placeholder_nonroot_404(self):
        status, _, body = self.get(
            "dashboard.preview.casuconsulto.click", "/whatever"
        )
        self.assertEqual(status, 404)
        self.assertIn("nothing deployed yet", body)

    def test_unknown_label_404(self):
        status, headers, _ = self.get("nope.preview.casuconsulto.click", "/")
        self.assertEqual(status, 404)
        self.assertEqual(headers["x-robots-tag"], "noindex, nofollow")

    def test_unknown_host_404(self):
        status, _, _ = self.get("example.com", "/")
        self.assertEqual(status, 404)

    def test_prefix_host_routing(self):
        status, _, body = self.get("preview.casuconsulto.click", "/rng/")
        self.assertEqual(status, 200)
        self.assertIn("rng preview", body)
        status, _, body = self.get(
            "preview.casuconsulto.click", "/dashboard/"
        )
        self.assertEqual(status, 200)
        self.assertIn("nothing deployed yet", body)

    def test_traversal_rejected(self):
        for path in (
            "/../secret.txt",
            "/assets/../../secret.txt",
            "/%2e%2e/secret.txt",
            "/..%2fsecret.txt",
        ):
            status, _, body = self.get("rng.preview.casuconsulto.click", path)
            self.assertNotIn("nope", body, path)
            self.assertIn(status, (400, 404), path)

    def test_hub_placeholder_canonical_is_apex(self):
        status, _, body = self.get("hub.preview.casuconsulto.click", "/")
        self.assertEqual(status, 200)
        self.assertIn("https://casuconsulto.click/", body)

    def test_all_labels_resolve(self):
        for label in preview_host.LABELS:
            status, _, _ = self.get(f"{label}.preview.casuconsulto.click", "/")
            self.assertEqual(status, 200, label)


if __name__ == "__main__":
    unittest.main()
