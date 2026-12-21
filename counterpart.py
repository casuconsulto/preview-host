#!/usr/bin/env python3
"""ec2 counterpart for cloudzy static/preview properties (wave1).

oz 2026-12-21: cloudzy may disappear ~2027-01-02 (inferred, not a
recorded renewal date); stand up counterparts on ec2, no dns flip,
no canonical flip. dns *.preview still points cloudzy, so ec2
caddy cannot pass acme http/tls-alpn for preview names and has no
dns-challenge plugin: counterpart blocks are explicit http://
only. they serve + verify via curl --resolve <host>:80:<ec2 ip>
today; at dns flip, dropping the http:// prefix is what starts
cert issuance. rollback = dns never moved.

subcommands:
  caddy   print the ec2 counterpart caddy section (marker-delimited)
  dedupe  hardlink identical files under the given roots (fonts are
          vendored per label, ~20MB x 25 labels; dedupe is what
          makes wave1 fit ec2 disk guardrails)
  labels  print preview labels, one per line
"""
import hashlib
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from preview_host import LABELS  # noqa: E402

MARKER_BEGIN = "# === wave1 counterpart begin (oz 2026-12-21, http-only, no dns) ==="
MARKER_END = "# === wave1 counterpart end ==="

# canonical hosts whose cloudzy caddy root is a static tree we sync.
# ssr/shim canonicals are wave3 (content already on ec2 api/shim);
# hardchats canonical is a handle inside a shim block, files synced
# but no standalone counterpart block.
STATIC_CANONICALS = {
    "343.casuconsulto.click": "/srv/343-prod/www",
    "approve.casuconsulto.click": "/srv/approve-prod/www",
    "journal.casuconsulto.click": "/srv/preview/journal/dist",
    "essays.casuconsulto.click": "/srv/preview/essays/dist",
    "game.casuconsulto.click": "/srv/preview/game/dist",
}
# tracker canonical is a service host; only these static handles are
# wave1 (cloudzy caddy shape, verbatim paths).
TRACKER_HANDLES = ["/chiptunes/*", "/fonts/*", "/demo.xrns"]

EGRESS = """\t@notsse not header Accept *text/event-stream*
\tencode @notsse zstd gzip
\tlog {
\t\toutput file /var/log/caddy/access.log {
\t\t\troll_size 10mb
\t\t\troll_keep 3
\t\t}
\t}
"""


def caddy_section(labels=None, statics=None):
    labels = LABELS if labels is None else labels
    statics = STATIC_CANONICALS if statics is None else statics
    out = [MARKER_BEGIN,
           "# preview-host counterpart on ec2 :8013; content synced from",
           "# cloudzy /srv/preview (counterpart-sync.sh), deduped by hardlink.",
           "# http-only until dns flips: acme cannot pass while *.preview",
           "# resolves to cloudzy. verify: curl --resolve <host>:80:54.204.96.124 http://<host>/",
           ""]
    for label in labels:
        out.append(f"http://{label}.preview.casuconsulto.click {{")
        out.append(EGRESS.rstrip("\n"))
        out.append("\treverse_proxy 127.0.0.1:8013")
        out.append("}")
        out.append("")
    out.append("http://preview.casuconsulto.click {")
    out.append(EGRESS.rstrip("\n"))
    out.append("\treverse_proxy 127.0.0.1:8013")
    out.append("}")
    out.append("")
    for host, root in statics.items():
        out.append(f"http://{host} {{")
        out.append(EGRESS.rstrip("\n"))
        out.append(f"\troot * {root}")
        out.append("\tfile_server")
        out.append("}")
        out.append("")
    out.append("http://tracker.casuconsulto.click {")
    out.append(EGRESS.rstrip("\n"))
    for path in TRACKER_HANDLES:
        out.append(f"\thandle {path} {{")
        out.append("\t\troot * /srv/canonical-statics/trackist")
        out.append("\t\tfile_server")
        out.append("\t}")
    out.append("\thandle {")
    out.append('\t\trespond "tracker service counterpart is wave2; static handles only" 404')
    out.append("\t}")
    out.append("}")
    out.append("")
    out.append(MARKER_END)
    return "\n".join(out) + "\n"


def dedupe(roots):
    """hardlink byte-identical files; returns (files, linked, bytes_saved)."""
    by_size = {}
    total = 0
    for root in roots:
        for dirpath, _dirs, files in os.walk(root):
            for name in files:
                path = os.path.join(dirpath, name)
                if os.path.islink(path):
                    continue
                try:
                    size = os.path.getsize(path)
                except OSError:
                    continue
                total += 1
                if size > 0:
                    by_size.setdefault(size, []).append(path)
    linked = 0
    saved = 0
    for size, paths in by_size.items():
        if len(paths) < 2:
            continue
        by_hash = {}
        for path in paths:
            h = hashlib.sha256()
            with open(path, "rb") as fh:
                for chunk in iter(lambda: fh.read(1 << 20), b""):
                    h.update(chunk)
            by_hash.setdefault(h.hexdigest(), []).append(path)
        for group in by_hash.values():
            if len(group) < 2:
                continue
            keep = group[0]
            keep_ino = os.stat(keep).st_ino
            for path in group[1:]:
                if os.stat(path).st_ino == keep_ino:
                    continue
                tmp = path + ".dedupe-tmp"
                os.link(keep, tmp)
                os.replace(tmp, path)
                linked += 1
                saved += size
    return total, linked, saved


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "caddy":
        sys.stdout.write(caddy_section())
    elif cmd == "labels":
        print("\n".join(LABELS))
    elif cmd == "dedupe":
        roots = sys.argv[2:]
        if not roots:
            sys.exit("usage: counterpart.py dedupe <root>...")
        total, linked, saved = dedupe(roots)
        print(f"files={total} hardlinked={linked} bytes_saved={saved}")
    else:
        sys.exit(__doc__)
