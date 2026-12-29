# preview-host

the preview server for oz's websites: every project gets a preview
address — `<project>.preview.casuconsulto.click` — created up front,
ready to deploy to, instead of standing one up mid-incident. a
preview is the staging twin of a project's production ("canonical")
site: same content shape, different hostname, never indexed.

## how it works

- wildcard DNS `*.preview.casuconsulto.click` points at one server, so
  a new project's preview name already resolves — no DNS step per
  project, ever.
- the preview label is the project's production subdomain: canonical
  and preview hosts differ by exactly one label
  (`barback.preview.casuconsulto.click` previews
  `barback.casuconsulto.click`). the projects hub is the apex
  exception: `hub.preview.casuconsulto.click`.
- Caddy (the web server in front) holds one explicit site block per
  label and proxies to this service on `127.0.0.1:8013`. the prefix
  host `preview.casuconsulto.click/<label>/` serves the same tree.
- this service routes by Host header and serves static files from
  `/srv/preview/<label>/dist/`. a label with nothing deployed yet gets
  a placeholder page that says so and names the deploy target. every
  response carries `x-robots-tag: noindex, nofollow`, and html is
  served `no-cache, must-revalidate`.
- a project that outgrows static files (api handlers, server-side
  rendering) graduates to its own service and port, and its Caddy
  block is repointed; a few labels already work that way and are not
  served here.

labels and their canonical urls live in `LABELS` in
`preview_host.py`; adding a project is one entry there, one Caddy
block, and one directory.

## structure

- `preview_host.py` — the server. Python stdlib only, loopback only.
- `preview-host.service` — systemd unit (runs as a dedicated user,
  restart on failure)
- `Caddyfile.cloudzy` — snapshot of the live Caddy config for the
  server that hosts previews (checked for secrets before commit)
- `counterpart.py`, `counterpart-sync.sh` — mirror the preview trees
  to a second server so previews survive losing the first; see
  [docs/history.md](docs/history.md)
- `deploy.sh` — the original bootstrap deploy script, kept as the
  spec the current deploy route was encoded from
- `tests/` — host routing, placeholder, static serve, traversal,
  noindex, and counterpart tests

## run it

Python 3, no dependencies:

```sh
PREVIEW_ROOT=/tmp/preview python3 preview_host.py   # 127.0.0.1:8013
curl -H 'Host: barback.preview.casuconsulto.click' http://127.0.0.1:8013/
# placeholder page until /tmp/preview/barback/dist/ has files in it
python3 -m unittest discover -s tests -v            # tests
```

environment: `PREVIEW_ROOT` (default `/srv/preview`),
`PREVIEW_HOST_PORT` (default 8013), `PREVIEW_HOST_TOKEN_FILE`
(deploy-token file served at `/.deploy-token`).

## deploying a project preview

project previews are deployed through oz's internal deployment
driver (preview channel): it copies the project's build output to
`/srv/preview/<label>/dist/` on the preview server — no restart, no
Caddy edit, the directory is read per request. a deploy counts as
successful only when the driver's token is observed live at
`https://<label>.preview.casuconsulto.click/.deploy-token`.

this service itself is deployed the same way, through the driver's
service channel. previews are reproducible by design rather than
backed up: if the server dies, they are re-derived — the rebuild
sequence is in [docs/history.md](docs/history.md).

## glossary

| term | meaning |
|---|---|
| oz | the maintainer |
