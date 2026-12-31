#!/usr/bin/env bun
// ec2 counterpart tooling — javascript port of counterpart.py
// (oz call 2026-12-31 python -> js; python kept beside as rollback).
// preview labels are tenants of the preview-host shared service.
// subcommands: caddy | dedupe <root>... | labels
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { LABEL_ORDER } = require('./preview-host.js');

const MARKER_BEGIN = '# === wave1 counterpart begin (oz 2026-12-21, http-only, no dns) ===';
const MARKER_END = '# === wave1 counterpart end ===';
const STATIC_CANONICALS = {
  '343.casuconsulto.click': '/srv/343-prod/www',
  'approve.casuconsulto.click': '/srv/approve-prod/www',
  'journal.casuconsulto.click': '/srv/preview/journal/dist',
  'essays.casuconsulto.click': '/srv/preview/essays/dist',
  'game.casuconsulto.click': '/srv/preview/game/dist',
};
const TRACKER_HANDLES = ['/chiptunes/*', '/fonts/*', '/demo.xrns'];
const EGRESS = '\t@notsse not header Accept *text/event-stream*\n'
  + '\tencode @notsse zstd gzip\n'
  + '\tlog {\n'
  + '\t\toutput file /var/log/caddy/access.log {\n'
  + '\t\t\troll_size 10mb\n'
  + '\t\t\troll_keep 3\n'
  + '\t\t}\n'
  + '\t}\n';

function caddySection(labels, statics) {
  labels = labels || LABEL_ORDER;
  statics = statics || STATIC_CANONICALS;
  const out = [MARKER_BEGIN,
    '# preview-host counterpart on ec2 :8013; content synced from',
    '# cloudzy /srv/preview (counterpart-sync.sh), deduped by hardlink.',
    '# http-only until dns flips: acme cannot pass while *.preview',
    '# resolves to cloudzy. verify: curl --resolve <host>:80:54.204.96.124 http://<host>/',
    ''];
  for (const label of labels) {
    out.push(`http://${label}.preview.casuconsulto.click {`);
    out.push(EGRESS.replace(/\n$/, ''));
    out.push('\treverse_proxy 127.0.0.1:8013');
    out.push('}');
    out.push('');
  }
  out.push('http://preview.casuconsulto.click {');
  out.push(EGRESS.replace(/\n$/, ''));
  out.push('\treverse_proxy 127.0.0.1:8013');
  out.push('}');
  out.push('');
  for (const [host, root] of Object.entries(statics)) {
    out.push(`http://${host} {`);
    out.push(EGRESS.replace(/\n$/, ''));
    out.push(`\troot * ${root}`);
    out.push('\tfile_server');
    out.push('}');
    out.push('');
  }
  out.push('http://tracker.casuconsulto.click {');
  out.push(EGRESS.replace(/\n$/, ''));
  for (const p of TRACKER_HANDLES) {
    out.push(`\thandle ${p} {`);
    out.push('\t\troot * /srv/canonical-statics/trackist');
    out.push('\t\tfile_server');
    out.push('\t}');
  }
  out.push('\thandle {');
  out.push('\t\trespond "tracker service counterpart is wave2; static handles only" 404');
  out.push('\t}');
  out.push('}');
  out.push('');
  out.push(MARKER_END);
  return out.join('\n') + '\n';
}

function walkFiles(root, out) {
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); }
  catch (e) { return out; }
  for (const entry of entries) {
    const p = path.join(root, entry.name);
    if (entry.isDirectory()) walkFiles(p, out);
    else if (entry.isFile()) out.push(p);
  }
  return out;
}

function dedupe(roots) {
  const bySize = new Map();
  let total = 0;
  for (const root of roots) {
    for (const p of walkFiles(root, [])) {
      let st;
      try { st = fs.lstatSync(p); } catch (e) { continue; }
      if (st.isSymbolicLink()) continue;
      total += 1;
      if (st.size > 0) {
        if (!bySize.has(st.size)) bySize.set(st.size, []);
        bySize.get(st.size).push(p);
      }
    }
  }
  let linked = 0;
  let saved = 0;
  for (const [size, paths] of bySize) {
    if (paths.length < 2) continue;
    const byHash = new Map();
    for (const p of paths) {
      const digest = crypto.createHash('sha256')
        .update(fs.readFileSync(p)).digest('hex');
      if (!byHash.has(digest)) byHash.set(digest, []);
      byHash.get(digest).push(p);
    }
    for (const group of byHash.values()) {
      if (group.length < 2) continue;
      const keep = group[0];
      const keepIno = fs.statSync(keep).ino;
      for (const p of group.slice(1)) {
        if (fs.statSync(p).ino === keepIno) continue;
        const tmp = p + '.dedupe-tmp';
        fs.linkSync(keep, tmp);
        fs.renameSync(tmp, p);
        linked += 1;
        saved += size;
      }
    }
  }
  return [total, linked, saved];
}

if (require.main === module) {
  const cmd = process.argv[2] || '';
  if (cmd === 'caddy') {
    process.stdout.write(caddySection());
  } else if (cmd === 'labels') {
    console.log(LABEL_ORDER.join('\n'));
  } else if (cmd === 'dedupe') {
    const roots = process.argv.slice(3);
    if (!roots.length) {
      console.error('usage: counterpart.js dedupe <root>...');
      process.exit(1);
    }
    const [total, linked, saved] = dedupe(roots);
    console.log(`files=${total} hardlinked=${linked} bytes_saved=${saved}`);
  } else {
    console.error('usage: counterpart.js caddy|labels|dedupe <root>...');
    process.exit(1);
  }
}

module.exports = { caddySection, dedupe, MARKER_BEGIN, MARKER_END,
  STATIC_CANONICALS, TRACKER_HANDLES };
