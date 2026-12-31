#!/usr/bin/env python3
"""preview-host — generic per-project preview vhost server.

oz, dec 11 2026: every casuconsulto.click project gets a preview
vhost ready before it needs one. wildcard dns
*.preview.casuconsulto.click points at the cloudzy box; caddy
holds an explicit site block per label and proxies here.

routing is by Host header: <label>.preview.casuconsulto.click
serves static files from /srv/preview/<label>/dist/. the prefix
host preview.casuconsulto.click/<label>/... serves the same tree
with the label stripped. a label with nothing deployed yet gets
a placeholder page saying so — the vhost exists, the deploy
target is ready, the project just hasn't shipped a preview.

a project preview deploy is therefore: rsync build output to
/srv/preview/<label>/dist/ — no restart, no caddy edit. a
project that outgrows static (api handlers, og injection) gets
its own shim/unit/port and its caddy block repointed, per
preview-environment.md; trackist and docs already work that way
and are not served here.

stdlib only (the box has no node), binds loopback, tiny.
"""

import html
import mimetypes
import os
import posixpath
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

PREVIEW_ROOT = os.environ.get("PREVIEW_ROOT", "/srv/preview")
PORT = int(os.environ.get("PREVIEW_HOST_PORT", "8013"))
PREVIEW_SUFFIX = ".preview.casuconsulto.click"
PREFIX_HOST = "preview.casuconsulto.click"
TOKEN_FILE = os.environ.get("PREVIEW_HOST_TOKEN_FILE", "/srv/preview-host/.deploy-token")

# label -> canonical url, or None when the project has no
# casuconsulto.click subdomain yet. the label is the project's
# root subdomain (oz, dec 11 2026): canonical and preview hosts
# differ by exactly one label. hub is the apex exception.
LABELS = {
    "hardchats": "https://hardchats.casuconsulto.click/",
    "roland-rack": "https://roland-rack.casuconsulto.click/",
    "dashboard": "https://dashboard.casuconsulto.click/",
    "wordspace": "https://wordspace.casuconsulto.click/",
    "hub": "https://casuconsulto.click/",
    "glitch": "https://glitch.casuconsulto.click/",
    "rng": "https://rng.casuconsulto.click/",
    "barback": "https://barback.casuconsulto.click/",
    "themes": "https://themes.casuconsulto.click/",
    "music": "https://music.casuconsulto.click/",
    "markus": "https://markus.casuconsulto.click/",
    "daily": "https://daily.casuconsulto.click/",
    "wiki": "https://wiki.casuconsulto.click/",
    # living-wiki-explorer own label (dec 20 2026): wiki label is the
    # docs-site wiki face service; explorer canonical identity stays wiki.
    "explorer": "https://wiki.casuconsulto.click/",
    "343": "https://343.casuconsulto.click/",
    "suno": "https://suno.casuconsulto.click/",
    "kinesys": "https://kinesys.casuconsulto.click/",
    "plates": "https://plates.casuconsulto.click/",
    "lyrics": "https://lyrics.casuconsulto.click/",
    "journal": "https://journal.casuconsulto.click/",
    "recomp": "https://recomp.casuconsulto.click/",
    "essays": "https://essays.casuconsulto.click/",
    "ipa": "https://ipa.casuconsulto.click/",
    "orchestration": "https://orchestration.casuconsulto.click/",
    "cybergnosis": "https://cybergnosis.casuconsulto.click/",
    "game": "https://game.casuconsulto.click/",
    "agent": "https://agent.casuconsulto.click/",
    "tacitus": "https://tacitus.casuconsulto.click/",
    "ai-or-nah": "https://ai-or-nah.casuconsulto.click/",
    # canonical reserved, preview-only until oz flips prod (2026-12-16).
    "euthymia": "https://euthymia.casuconsulto.click/",
    # canonical reserved, preview-only until oz flips prod (2026-12-17).
    "poop-structures": "https://poop-structures.casuconsulto.click/",
    # canonical reserved, preview-only until oz flips prod (2026-12-18).
    "sigsegv": "https://sigsegv.casuconsulto.click/",
    # canonical reserved, preview-only until oz flips prod (2026-12-21).
    "rd2000": "https://rd2000.casuconsulto.click/",
    # no canonical subdomain yet; vhost ready anyway.
    "retention-pond-page": "https://retention-pond-page.vercel.app/",
    "baph": "https://baph.vercel.app/",
    # wave1 cloudzy->ec2 2026-12-31: labels existed in cloudzy caddy
    # but never landed in LABELS/router config.
    "redline": "https://redline.casuconsulto.click/",
    "gmp-spike": "https://gmp-spike.casuconsulto.click/",
}

EXTRA_TYPES = {
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml; charset=utf-8",
    ".woff2": "font/woff2",
    ".webmanifest": "application/manifest+json",
    # text/markdown breaks some agent fetchers (gemini url_context, drill
    # 2026-12-14); github raw serves .md as text/plain too
    ".md": "text/plain; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
}


def content_type(path):
    ext = os.path.splitext(path)[1].lower()
    if ext in EXTRA_TYPES:
        return EXTRA_TYPES[ext]
    guessed, _ = mimetypes.guess_type(path)
    if guessed and guessed.startswith("text/"):
        return guessed + "; charset=utf-8"
    return guessed or "application/octet-stream"


def resolve_label(host, path):
    """(label, inner_path) or (None, path) for an unknown host/label."""
    host = (host or "").split(":")[0].strip().lower()
    if host.endswith(PREVIEW_SUFFIX):
        label = host[: -len(PREVIEW_SUFFIX)]
        if label in LABELS and "." not in label:
            return label, path
        return None, path
    if host == PREFIX_HOST:
        parts = path.split("/", 2)
        if len(parts) >= 2 and parts[1] in LABELS:
            inner = "/" + parts[2] if len(parts) == 3 else "/"
            return parts[1], inner
        return None, path
    return None, path


def safe_join(root, url_path):
    """filesystem path for url_path under root, or None on traversal."""
    decoded = unquote(url_path)
    normalized = posixpath.normpath("/" + decoded.lstrip("/"))
    candidate = os.path.normpath(os.path.join(root, normalized.lstrip("/")))
    root_norm = os.path.normpath(root)
    if candidate != root_norm and not candidate.startswith(root_norm + os.sep):
        return None
    return candidate


def placeholder(label):
    canonical = LABELS.get(label)
    canonical_html = (
        f'<p>canonical: <a href="{html.escape(canonical)}">'
        f"{html.escape(canonical)}</a></p>"
        if canonical
        else ""
    )
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>{html.escape(label)} preview — nothing deployed yet</title>
<style>
body {{ font-family: ui-monospace, monospace; background: #0a0a0a; color: #e8e8e8;
  margin: 0; padding: 3rem 1.5rem; line-height: 1.6; }}
main {{ max-width: 42rem; margin: 0 auto; }}
h1 {{ font-size: 1.4rem; font-weight: normal; }}
a {{ color: #7dff9a; }}
code {{ background: #1c1c1c; padding: 0.1em 0.35em; }}
</style>
</head>
<body>
<main>
<h1>{html.escape(label)} preview — nothing deployed yet</h1>
<p>this vhost is ready. the project just hasn't shipped a preview
to it.</p>
{canonical_html}
<p>deploy a preview by rsyncing build output to
<code>/srv/preview/{html.escape(label)}/dist/</code> on the
cloudzy box (convention: <code>tools/deploy-preview.sh</code> in
the project repo). no restart needed — this server reads the
directory per request.</p>
</main>
</body>
</html>
""".encode("utf-8")


class Handler(BaseHTTPRequestHandler):
    server_version = "preview-host"

    def log_message(self, fmt, *args):  # journald gets one line per request
        self.server.log("%s %s" % (self.command, self.path))

    def do_GET(self):
        self.handle_request(head=False)

    def do_HEAD(self):
        self.handle_request(head=True)

    def send_body(self, status, body, ctype, head=False):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Robots-Tag", "noindex, nofollow")
        if ctype.startswith("text/html"):
            self.send_header("Cache-Control", "no-cache, must-revalidate")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        if not head:
            self.wfile.write(body)

    def handle_request(self, head=False):
        url_path = urlsplit(self.path).path
        host = (self.headers.get("Host", "") or "").split(":")[0].strip().lower()
        if host == PREFIX_HOST and url_path == "/.deploy-token":
            # driver service-channel token for preview-host itself
            if os.path.isfile(TOKEN_FILE):
                with open(TOKEN_FILE, "rb") as fh:
                    self.send_body(200, fh.read(), "text/plain", head)
            else:
                self.send_body(404, b"not found\n", "text/plain", head)
            return
        label, inner = resolve_label(self.headers.get("Host", ""), url_path)
        if label is None:
            self.send_body(404, b"not found\n", "text/plain", head)
            return
        dist = os.path.join(self.server.preview_root, label, "dist")
        target = safe_join(dist, inner)
        if target is None:
            self.send_body(400, b"bad path\n", "text/plain", head)
            return
        if os.path.isdir(target):
            target = os.path.join(target, "index.html")
        if os.path.isfile(target):
            with open(target, "rb") as fh:
                body = fh.read()
            self.send_body(200, body, content_type(target), head)
            return
        index = os.path.join(dist, "index.html")
        if not os.path.isfile(index):
            # nothing deployed yet: placeholder at root, 404 elsewhere
            status = 200 if inner in ("/", "") else 404
            self.send_body(status, placeholder(label), "text/html", head)
            return
        # spa-ish fallback: extensionless paths get the shell
        if "." not in posixpath.basename(inner):
            with open(index, "rb") as fh:
                body = fh.read()
            self.send_body(200, body, "text/html", head)
            return
        self.send_body(404, b"not found\n", "text/plain", head)


def make_server(port=PORT, root=PREVIEW_ROOT):
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.preview_root = root
    server.log = lambda msg: print(msg, flush=True)
    return server


if __name__ == "__main__":
    srv = make_server()
    print(f"preview-host on 127.0.0.1:{PORT}, root {PREVIEW_ROOT}", flush=True)
    srv.serve_forever()
