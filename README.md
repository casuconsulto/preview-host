# preview-host

the generic per-project preview vhost server for
casuconsulto.click. oz, dec 11 2026: every project gets its
preview vhost created up front, ready to be deployed to, instead
of standing one up mid-incident while the vercel quota burns.

## shape

- wildcard dns `*.preview.casuconsulto.click` -> cloudzy box
  (porkbun, dec 11 2026). no dns step per project, ever.
- naming rule: the preview label is the project's root
  subdomain — canonical and preview hosts differ by exactly one
  label (`tunes.preview.casuconsulto.click` for la.playa, owned
  by the player chat; `trackist.preview...` and
  `docs.preview...` have their own services). the hub is the
  apex exception: `hub.preview.casuconsulto.click`.
  retention-pond-page and baph have no canonical subdomain yet
  (vercel.app only); their vhosts exist anyway.
- caddy holds one explicit site block per label, proxying to
  this service on `127.0.0.1:8013` (trackist 8010, docs 8011,
  up 8005). the prefix host `preview.casuconsulto.click/<label>/`
  proxies here too, same tree.
- this service routes by Host header and serves static files
  from `/srv/preview/<label>/dist/`. nothing deployed yet means
  a placeholder page that says so and names the rsync target.
  every response carries `x-robots-tag: noindex, nofollow`;
  html is `no-cache, must-revalidate`.

## deploying a project preview

static project, one command from the repo (convention:
`tools/deploy-preview.sh`):

    rsync -az --delete dist/ \
      tacitus@cloud.casuconsulto.click:/srv/preview/<label>/dist/

no restart, no caddy edit — the directory is read per request.
verify at `https://<label>.preview.casuconsulto.click/`.

a project that outgrows static (api handlers, og injection)
graduates to its own shim/unit/port and its caddy block gets
repointed, per `preview-environment.md` in the trackist repo —
trackist and docs already work that way.

## this repo

- `preview_host.py` — the server. stdlib only, the box has no
  node. labels and canonical urls live in `LABELS`; adding a
  project is one entry here, one caddy block, one mkdir.
- `preview-host.service` — systemd unit, runs as tacitus,
  loopback only, restart on failure.
- `deploy.sh` — rsync code + unit to the box, create label
  dirs, restart, local curl check. caddy is deliberately not
  touched by the deploy script; blocks are added by hand with
  backup + `caddy validate` + graceful reload.
- `tests/` — `python3 -m unittest discover -s tests -v`
  (host routing, placeholder, static serve, traversal, noindex).

## rebuild (cloudzy replaced)

preview is reproducible-by-design, not backed up.
`Caddyfile.cloudzy` in this repo is the live caddy config
snapshot (checked dec 12 2026: no secrets). sequence: dns
(`*.preview`, `preview`, `cloud`) to the new box, caddy +
this repo's deploy.sh, install Caddyfile.cloudzy to
/etc/caddy/Caddyfile (validate, reload), recreate
/srv/preview/<label>/dist/ dirs, redeploy previews through
the deployment driver. full runbook: deploy-budget
docs/backup.md.
