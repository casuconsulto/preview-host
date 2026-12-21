# preview-host

the generic per-project preview vhost server for
casuconsulto.click. oz, dec 11 2026: every project gets its
preview vhost created up front, ready to be deployed to, instead
of standing one up mid-incident while the vercel quota burns.
an empty room with the lights already wired, waiting for
whatever furniture the project eventually drags in. this is
the landlord. it does not decorate.

## shape

- wildcard dns `*.preview.casuconsulto.click` -> cloudzy box
  (porkbun, dec 11 2026). no dns step per project, ever. the
  wildcard is the whole trick: invent a label, the name
  already resolves, dns has been pre-forgiven.
- naming rule: the preview label is the project's root
  subdomain — canonical and preview hosts differ by exactly one
  label (`tunes.preview.casuconsulto.click` for la.playa, owned
  by the player chat; `trackist.preview...` and
  `docs.preview...` have their own services). the hub is the
  apex exception: `hub.preview.casuconsulto.click`.
  retention-pond-page and baph have no canonical subdomain yet
  (vercel.app only); their vhosts exist anyway. a preview of a
  place that does not officially exist yet. very on brand for
  this entire operation.
- caddy holds one explicit site block per label, proxying to
  this service on `127.0.0.1:8013` (trackist 8010, docs 8011,
  up 8005). the prefix host `preview.casuconsulto.click/<label>/`
  proxies here too, same tree. two doors, one closet.
- this service routes by Host header and serves static files
  from `/srv/preview/<label>/dist/`. nothing deployed yet means
  a placeholder page that says so and names the rsync target —
  the room honestly announcing it is empty, and telling you
  where the furniture goes. every response carries
  `x-robots-tag: noindex, nofollow`; html is
  `no-cache, must-revalidate`. previews are for us, not for
  search engines, and never for a stale cache's opinion.

## deploying a project preview

through the deployment driver, preview channel, like
everything else now:

    ~/workspace/deploy-budget/driver/deploy.py <slug> --channel preview \
      --what "..." --why-prod "..." --verified "..."

preview-first at `<label>.preview.casuconsulto.click`, and a
deploy only counts as successful when the driver-minted token
is observed live at `/.deploy-token` — a green command with no
token on the surface is a rumor, not a deployment.

underneath, for a static project, what the driver's preview
channel is ultimately doing is the old one-command rsync
(convention was `tools/deploy-preview.sh` in the project
repo). kept here as the spec, not as instructions to run by
hand:

    rsync -az --delete dist/ \
      tacitus@cloud.casuconsulto.click:/srv/preview/<label>/dist/

no restart, no caddy edit — the directory is read per request.
verify at `https://<label>.preview.casuconsulto.click/`.

a project that outgrows static (api handlers, og injection)
graduates to its own shim/unit/port and its caddy block gets
repointed, per `preview-environment.md` in the trackist repo —
trackist and docs already work that way. graduation is not a
punishment. it just means the closet got too small.

## this repo

- `preview_host.py` — the server. stdlib only, the box has no
  node. labels and canonical urls live in `LABELS`; adding a
  project is one entry here, one caddy block, one mkdir.
  three small chores, no ceremony, which is exactly how a
  landlord should operate.
- `preview-host.service` — systemd unit, runs as tacitus,
  loopback only, restart on failure.
- `deploy.sh` — rsync code + unit to the box, create label
  dirs, restart, local curl check. caddy is deliberately not
  touched by the deploy script; blocks are added by hand with
  backup + `caddy validate` + graceful reload. note: the
  deploy-budget registry entry `preview-host` (service channel,
  encoded dec 14 2026) is the sanctioned deploy route now;
  `deploy.sh` is the historical bootstrap spec it encoded.
- `tests/` — `python3 -m unittest discover -s tests -v`
  (host routing, placeholder, static serve, traversal, noindex).

## rebuild (cloudzy replaced)

preview is reproducible-by-design, not backed up. if the box
dies, we do not mourn the previews; we re-derive them, like
an equation with delusions of infrastructure.
`Caddyfile.cloudzy` in this repo is the live caddy config
snapshot (checked dec 12 2026: no secrets). sequence: dns
(`*.preview`, `preview`, `cloud`) to the new box, caddy +
this repo (driver service channel), install Caddyfile.cloudzy to
/etc/caddy/Caddyfile (validate, reload), recreate
/srv/preview/<label>/dist/ dirs, redeploy previews through
the deployment driver. full runbook: deploy-budget
docs/backup.md.

## ec2 counterpart (wave1, dec 21 2026)

cloudzy may disappear ~2027-01-02 (inferred); the static/preview
counterpart now also runs on ec2, no dns flip. `counterpart-sync.sh`
streams the cloudzy trees to ec2 same-paths (baks excluded),
hardlink-dedupes vendored fonts (770MB saved — the raw 1.2GB tree
does not fit ec2 guardrails, deduped 471MB does), and
`counterpart.py caddy` generates the http-only ec2 caddy section
(acme cannot pass until dns flips; dropping `http://` at flip
starts issuance). verified 35/35 preview labels 200, deploy tokens
matching cloudzy. full record: casu kb
cloudzy-wave1-counterpart-2026-12-21. rerun the sync before any
dns flip.
