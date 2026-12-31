#!/usr/bin/env bun
// preview-host — generic per-project preview vhost server.
// javascript port of preview_host.py (oz call 2026-12-31: python ->
// js estate-wide; python kept beside as rollback). behavior parity:
// host routing <label>.preview.casuconsulto.click -> /srv/preview/
// <label>/dist/, prefix host preview.casuconsulto.click/<label>/...,
// placeholder when nothing deployed, spa fallback for extensionless
// paths, deploy token at prefix-host /.deploy-token, noindex +
// no-cache headers. runs under bun (ec2) and node (cloudzy).
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');

const PREVIEW_ROOT = process.env.PREVIEW_ROOT || '/srv/preview';
const PORT = parseInt(process.env.PREVIEW_HOST_PORT || '8013', 10);
const PREVIEW_SUFFIX = '.preview.casuconsulto.click';
const PREFIX_HOST = 'preview.casuconsulto.click';
const TOKEN_FILE = process.env.PREVIEW_HOST_TOKEN_FILE || '/srv/preview-host/.deploy-token';

// label -> canonical url. the label is the project's root subdomain:
// canonical and preview hosts differ by exactly one label (preview is
// an environment of the project, not a separate project). hub apex.
const LABELS = {
  'hardchats': 'https://hardchats.casuconsulto.click/',
  'roland-rack': 'https://roland-rack.casuconsulto.click/',
  'dashboard': 'https://dashboard.casuconsulto.click/',
  'wordspace': 'https://wordspace.casuconsulto.click/',
  'hub': 'https://casuconsulto.click/',
  'glitch': 'https://glitch.casuconsulto.click/',
  'rng': 'https://rng.casuconsulto.click/',
  'barback': 'https://barback.casuconsulto.click/',
  'themes': 'https://themes.casuconsulto.click/',
  'music': 'https://music.casuconsulto.click/',
  'markus': 'https://markus.casuconsulto.click/',
  'daily': 'https://daily.casuconsulto.click/',
  'wiki': 'https://wiki.casuconsulto.click/',
  // living-wiki-explorer own label (dec 20 2026): wiki label is the
  // docs-site wiki face service; explorer canonical identity stays wiki.
  'explorer': 'https://wiki.casuconsulto.click/',
  '343': 'https://343.casuconsulto.click/',
  'suno': 'https://suno.casuconsulto.click/',
  'kinesys': 'https://kinesys.casuconsulto.click/',
  'plates': 'https://plates.casuconsulto.click/',
  'lyrics': 'https://lyrics.casuconsulto.click/',
  'journal': 'https://journal.casuconsulto.click/',
  'recomp': 'https://recomp.casuconsulto.click/',
  'essays': 'https://essays.casuconsulto.click/',
  'ipa': 'https://ipa.casuconsulto.click/',
  'orchestration': 'https://orchestration.casuconsulto.click/',
  'cybergnosis': 'https://cybergnosis.casuconsulto.click/',
  'game': 'https://game.casuconsulto.click/',
  'agent': 'https://agent.casuconsulto.click/',
  'tacitus': 'https://tacitus.casuconsulto.click/',
  'ai-or-nah': 'https://ai-or-nah.casuconsulto.click/',
  'euthymia': 'https://euthymia.casuconsulto.click/',
  'poop-structures': 'https://poop-structures.casuconsulto.click/',
  'sigsegv': 'https://sigsegv.casuconsulto.click/',
  'rd2000': 'https://rd2000.casuconsulto.click/',
  'retention-pond-page': 'https://retention-pond-page.vercel.app/',
  'baph': 'https://baph.vercel.app/',
  'redline': 'https://redline.casuconsulto.click/',
  'gmp-spike': 'https://gmp-spike.casuconsulto.click/',
};

// insertion order matters (counterpart caddy/labels output); js
// objects reorder integer-like keys ('343'), so keep the order list.
const LABEL_ORDER = ['hardchats', 'roland-rack', 'dashboard',
  'wordspace', 'hub', 'glitch', 'rng', 'barback', 'themes', 'music',
  'markus', 'daily', 'wiki', 'explorer', '343', 'suno', 'kinesys',
  'plates', 'lyrics', 'journal', 'recomp', 'essays', 'ipa',
  'orchestration', 'cybergnosis', 'game', 'agent', 'tacitus',
  'ai-or-nah', 'euthymia', 'poop-structures', 'sigsegv', 'rd2000',
  'retention-pond-page', 'baph', 'redline', 'gmp-spike'];

const EXTRA_TYPES = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

// python mimetypes.guess_type subset for extensions previews ship;
// text/* gains charset like the python content_type().
const MIME_TYPES = {
  '.html': 'text/html', '.htm': 'text/html', '.css': 'text/css',
  '.csv': 'text/csv', '.xml': 'text/xml', '.xhtml': 'application/xhtml+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif',
  '.ico': 'image/vnd.microsoft.icon', '.bmp': 'image/bmp',
  '.tif': 'image/tiff', '.tiff': 'image/tiff',
  '.mp3': 'audio/mpeg', '.wav': 'audio/x-wav', '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg', '.flac': 'audio/flac', '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.pdf': 'application/pdf', '.zip': 'application/zip',
  '.gz': 'application/gzip', '.tar': 'application/x-tar',
  '.wasm': 'application/wasm', '.map': 'application/json',
  '.xrns': 'application/octet-stream', '.spc': 'application/octet-stream',
};

function contentType(p) {
  const ext = path.extname(p).toLowerCase();
  if (EXTRA_TYPES[ext]) return EXTRA_TYPES[ext];
  const guessed = MIME_TYPES[ext];
  if (guessed && guessed.startsWith('text/')) return guessed + '; charset=utf-8';
  return guessed || 'application/octet-stream';
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
}

// (label, innerPath) or (null, path) for an unknown host/label.
function resolveLabel(host, urlPath) {
  host = (host || '').split(':')[0].trim().toLowerCase();
  if (host.endsWith(PREVIEW_SUFFIX)) {
    const label = host.slice(0, -PREVIEW_SUFFIX.length);
    if (Object.prototype.hasOwnProperty.call(LABELS, label) && !label.includes('.')) {
      return [label, urlPath];
    }
    return [null, urlPath];
  }
  if (host === PREFIX_HOST) {
    const parts = urlPath.split('/', 3);
    // python split("/", 2): at most 3 parts, remainder kept whole.
    const p2 = urlPath.split('/');
    if (p2.length >= 2 && Object.prototype.hasOwnProperty.call(LABELS, p2[1])) {
      const inner = p2.length >= 3 ? '/' + p2.slice(2).join('/') : '/';
      return [p2[1], inner];
    }
    void parts;
    return [null, urlPath];
  }
  return [null, urlPath];
}

// filesystem path for urlPath under root, or null on traversal.
function safeJoin(root, urlPath) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath); } catch (e) { decoded = urlPath; }
  const normalized = path.posix.normalize('/' + decoded.replace(/^\/+/, ''));
  const candidate = path.normalize(path.join(root, normalized.replace(/^\/+/, '')));
  const rootNorm = path.normalize(root);
  if (candidate !== rootNorm && !candidate.startsWith(rootNorm + path.sep)) return null;
  return candidate;
}

function placeholder(label) {
  const canonical = LABELS[label];
  const canonicalHtml = canonical
    ? `<p>canonical: <a href="${esc(canonical)}">${esc(canonical)}</a></p>`
    : '';
  return Buffer.from(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(label)} preview — nothing deployed yet</title>
<style>
body { font-family: ui-monospace, monospace; background: #0a0a0a; color: #e8e8e8;
  margin: 0; padding: 3rem 1.5rem; line-height: 1.6; }
main { max-width: 42rem; margin: 0 auto; }
h1 { font-size: 1.4rem; font-weight: normal; }
a { color: #7dff9a; }
code { background: #1c1c1c; padding: 0.1em 0.35em; }
</style>
</head>
<body>
<main>
<h1>${esc(label)} preview — nothing deployed yet</h1>
<p>this vhost is ready. the project just hasn't shipped a preview
to it.</p>
${canonicalHtml}
<p>deploy a preview by rsyncing build output to
<code>/srv/preview/${esc(label)}/dist/</code> on the
cloudzy box (convention: <code>tools/deploy-preview.sh</code> in
the project repo). no restart needed — this server reads the
directory per request.</p>
</main>
</body>
</html>
`, 'utf-8');
}

function isFile(p) { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } }

function makeServer(opts) {
  opts = opts || {};
  const root = opts.root || PREVIEW_ROOT;
  const tokenFile = opts.tokenFile || TOKEN_FILE;
  const log = opts.log || ((msg) => console.log(msg));
  const server = http.createServer((req, res) => {
    log(`${req.method} ${req.url}`);
    const head = req.method === 'HEAD';
    const sendBody = (status, body, ctype) => {
      if (!Buffer.isBuffer(body)) body = Buffer.from(body);
      res.writeHead(status, {
        'Content-Type': ctype,
        'Content-Length': String(body.length),
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': ctype.startsWith('text/html')
          ? 'no-cache, must-revalidate' : 'no-cache',
      });
      res.end(head ? undefined : body);
    };
    const urlPath = String(req.url || '/').split('?')[0]; // raw, python urlsplit parity
    const host = (req.headers.host || '').split(':')[0].trim().toLowerCase();
    if (host === PREFIX_HOST && urlPath === '/.deploy-token') {
      if (isFile(tokenFile)) sendBody(200, fs.readFileSync(tokenFile), 'text/plain');
      else sendBody(404, 'not found\n', 'text/plain');
      return;
    }
    const [label, inner] = resolveLabel(req.headers.host || '', urlPath);
    if (label === null) { sendBody(404, 'not found\n', 'text/plain'); return; }
    const dist = path.join(root, label, 'dist');
    let target = safeJoin(dist, inner);
    if (target === null) { sendBody(400, 'bad path\n', 'text/plain'); return; }
    if (isDir(target)) target = path.join(target, 'index.html');
    if (isFile(target)) { sendBody(200, fs.readFileSync(target), contentType(target)); return; }
    const index = path.join(dist, 'index.html');
    if (!isFile(index)) {
      const status = (inner === '/' || inner === '') ? 200 : 404;
      sendBody(status, placeholder(label), 'text/html');
      return;
    }
    // spa-ish fallback: extensionless paths get the shell
    if (!path.posix.basename(inner).includes('.')) {
      sendBody(200, fs.readFileSync(index), 'text/html');
      return;
    }
    sendBody(404, 'not found\n', 'text/plain');
  });
  server.previewRoot = root;
  return server;
}


// on-demand tenancy (oz 2026-12-31): preview/dev instances are
// socket-activated tenants of shared services, idle-evicted; prod
// stays resident. LISTEN_FDS -> inherit fd 3; IDLE_EXIT_SECONDS>0
// -> exit after that long with no request in flight.
function listenOnDemand(server, port, label, onIdleExit) {
  let lastActivity = Date.now();
  let active = 0;
  server.on('request', (req, res) => {
    active += 1;
    lastActivity = Date.now();
    res.on('finish', () => { active -= 1; lastActivity = Date.now(); });
  });
  const idleSeconds = parseInt(process.env.IDLE_EXIT_SECONDS || '0', 10);
  if (idleSeconds > 0) {
    const timer = setInterval(() => {
      if (active === 0 && Date.now() - lastActivity >= idleSeconds * 1000) {
        if (onIdleExit) onIdleExit();
        process.exit(0);
      }
    }, Math.min(5000, idleSeconds * 1000));
    timer.unref();
  }
  if (parseInt(process.env.LISTEN_FDS || '0', 10) >= 1) {
    server.listen({ fd: 3 }, () => console.log(label + ' socket-activated'));
  } else {
    server.listen(port, '127.0.0.1', () => console.log(label + ' on 127.0.0.1:' + port));
  }
}

if (require.main === module) {
  const srv = makeServer();
  listenOnDemand(srv, PORT, `preview-host root ${PREVIEW_ROOT}`);
}

module.exports = { LABELS, LABEL_ORDER, contentType, resolveLabel, safeJoin, placeholder, makeServer, listenOnDemand };
