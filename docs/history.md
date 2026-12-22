# preview-host — history / design notes

notes moved out of the README in the newcomer readme pass. box names:
"cloudzy" and "ec2" are oz's two servers.

## origin (dec 11, 2026)

oz's ruling: every project gets its preview vhost created up front,
ready to be deployed to, instead of standing one up mid-incident
while a hosting quota burns. wildcard DNS
`*.preview.casuconsulto.click` → cloudzy box (Porkbun, dec 11 2026).
retention-pond-page and baph had no canonical subdomain yet
(vercel.app only); their vhosts exist anyway. some labels are
preview-only with the canonical subdomain reserved until oz flips
production (see comments in `LABELS`).

underneath the deployment driver, a static preview deploy is the old
one-command rsync (convention was `tools/deploy-preview.sh` in the
project repo), kept here as the spec, not as instructions to run by
hand:

    rsync -az --delete dist/ \
      tacitus@cloud.casuconsulto.click:/srv/preview/<label>/dist/

a project that outgrows static graduates per `preview-environment.md`
in the trackist repo — trackist (port 8010) and docs (8011) already
work that way, as does `up` (8005); this service is 8013.

`deploy.sh` rsyncs code + unit to the box, creates label dirs,
restarts, and curl-checks locally; Caddy is deliberately not touched
by it — blocks are added by hand with backup + `caddy validate` +
graceful reload. the deploy-budget registry entry `preview-host`
(service channel, encoded dec 14 2026) is the sanctioned deploy route
now; `deploy.sh` is the historical bootstrap spec it encoded.

## rebuild (cloudzy replaced)

preview is reproducible-by-design, not backed up. if the box dies, we
re-derive the previews. `Caddyfile.cloudzy` in this repo is the live
caddy config snapshot (checked dec 12 2026: no secrets). sequence:
dns (`*.preview`, `preview`, `cloud`) to the new box, caddy + this
repo (driver service channel), install Caddyfile.cloudzy to
/etc/caddy/Caddyfile (validate, reload), recreate
/srv/preview/<label>/dist/ dirs, redeploy previews through the
deployment driver. full runbook: deploy-budget docs/backup.md.

## ec2 counterpart (wave1, dec 21, 2026)

cloudzy may disappear ~2027-01-02 (inferred); the static/preview
counterpart now also runs on ec2, no dns flip. `counterpart-sync.sh`
streams the cloudzy trees to ec2 same-paths (backups excluded),
hardlink-dedupes vendored fonts (770MB saved — the raw 1.2GB tree
does not fit ec2 guardrails, deduped 471MB does), and
`counterpart.py caddy` generates the http-only ec2 caddy section
(acme cannot pass until dns flips; dropping `http://` at flip starts
issuance). verified 35/35 preview labels 200, deploy tokens matching
cloudzy. full record: casu kb cloudzy-wave1-counterpart-2026-12-21.
rerun the sync before any dns flip.
