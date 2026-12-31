#!/usr/bin/env bun
// tests for preview-host.js — port of test_preview_host.py cases.
// run: bun tests/test_preview_host.js  (or node)
'use strict';
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { LABELS, makeServer } = require('../preview-host.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-host-'));
fs.mkdirSync(path.join(tmp, 'rng', 'dist', 'assets'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'rng', 'dist', 'index.html'), '<h1>rng preview</h1>');
fs.writeFileSync(path.join(tmp, 'rng', 'dist', 'assets', 'app.js'), 'console.log(1)');
fs.mkdirSync(path.join(tmp, 'dashboard', 'dist'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'secret.txt'), 'nope');
const tokenFile = path.join(tmp, '.deploy-token');
fs.writeFileSync(tokenFile, 'tok123\n');

const server = makeServer({ root: tmp, tokenFile, log: () => {} });
let port;
function get(host, p, method) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method: method || 'GET', headers: { Host: host } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end();
  });
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  let r = await get('rng.preview.casuconsulto.click', '/');
  assert.strictEqual(r.status, 200); assert.ok(r.body.includes('rng preview'));
  assert.strictEqual(r.headers['x-robots-tag'], 'noindex, nofollow');
  assert.ok(r.headers['cache-control'].includes('no-cache'));
  r = await get('rng.preview.casuconsulto.click', '/assets/app.js');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers['content-type'], 'text/javascript; charset=utf-8');
  r = await get('rng.preview.casuconsulto.click', '/some/route');
  assert.strictEqual(r.status, 200); assert.ok(r.body.includes('rng preview'));
  r = await get('rng.preview.casuconsulto.click', '/nope.css');
  assert.strictEqual(r.status, 404);
  r = await get('dashboard.preview.casuconsulto.click', '/');
  assert.strictEqual(r.status, 200);
  assert.ok(r.body.includes('dashboard preview — nothing deployed yet'));
  assert.ok(r.body.includes('https://dashboard.casuconsulto.click/'));
  assert.ok(r.body.includes('/srv/preview/dashboard/dist/'));
  assert.strictEqual(r.headers['x-robots-tag'], 'noindex, nofollow');
  r = await get('dashboard.preview.casuconsulto.click', '/whatever');
  assert.strictEqual(r.status, 404); assert.ok(r.body.includes('nothing deployed yet'));
  r = await get('nope.preview.casuconsulto.click', '/');
  assert.strictEqual(r.status, 404);
  assert.strictEqual(r.headers['x-robots-tag'], 'noindex, nofollow');
  r = await get('example.com', '/'); assert.strictEqual(r.status, 404);
  r = await get('preview.casuconsulto.click', '/rng/');
  assert.strictEqual(r.status, 200); assert.ok(r.body.includes('rng preview'));
  r = await get('preview.casuconsulto.click', '/dashboard/');
  assert.strictEqual(r.status, 200); assert.ok(r.body.includes('nothing deployed yet'));
  for (const p of ['/../secret.txt', '/assets/../../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt']) {
    r = await get('rng.preview.casuconsulto.click', p);
    assert.ok(!r.body.includes('nope'), p);
    assert.ok([400, 404].includes(r.status), p + ' ' + r.status);
  }
  r = await get('hub.preview.casuconsulto.click', '/');
  assert.strictEqual(r.status, 200); assert.ok(r.body.includes('https://casuconsulto.click/'));
  for (const label of Object.keys(LABELS)) {
    r = await get(`${label}.preview.casuconsulto.click`, '/');
    assert.strictEqual(r.status, 200, label);
  }
  r = await get('preview.casuconsulto.click', '/.deploy-token');
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body, 'tok123\n');
  r = await get('rng.preview.casuconsulto.click', '/', 'HEAD');
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body, '');
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('preview-host js tests ok');
})().catch((e) => { console.error(e); process.exit(1); });
