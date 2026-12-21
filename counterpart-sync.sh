#!/usr/bin/env bash
# wave1 counterpart sync: cloudzy static/preview trees -> ec2, same
# paths, streamed through the vm (no vm disk copy, no dns change).
# oz 2026-12-21. rerun before any dns flip; trees keep changing on
# cloudzy until cutover/death. excludes *.bak* (suno data.json baks
# alone are ~136MB of the 1.2GB preview tree) and backup dirs.
set -euo pipefail

SSH_OPTS=(-o IdentitiesOnly=yes -o UserKnownHostsFile="$HOME/.ssh/known_hosts" -o StrictHostKeyChecking=accept-new)
CLOUDZY=(ssh -i "$HOME/.ssh/id_ed25519" "${SSH_OPTS[@]}" -o ProxyCommand=none tacitus@cloud.casuconsulto.click)
EC2=(ssh -i "$HOME/.ssh/bouncer-aws.pem" "${SSH_OPTS[@]}" ubuntu@54.204.96.124)

TREES=(preview canonical-statics 343-prod/www hardchats-prod/www approve-prod/www daily-prod/www)

"${EC2[@]}" 'sudo mkdir -p /srv/preview /srv/preview-host /srv/canonical-statics /srv/343-prod /srv/hardchats-prod /srv/approve-prod /srv/daily-prod && sudo chown -R ubuntu:ubuntu /srv/preview /srv/preview-host /srv/canonical-statics /srv/343-prod /srv/hardchats-prod /srv/approve-prod /srv/daily-prod'

# tar stream cloudzy -> vm -> ec2. gzip on cloudzy (1 core, load was
# low at sync time); fonts/json compress well.
"${CLOUDZY[@]}" "cd /srv && tar czf - --exclude='*.bak*' --exclude='backup-pre-*' --exclude='www.bak-*' ${TREES[*]}" \
  | "${EC2[@]}" 'cd /srv && tar xzf -'

# hardlink-dedupe identical files (vendored fonts per label).
scp -i "$HOME/.ssh/bouncer-aws.pem" "${SSH_OPTS[@]}" \
  "$(dirname "$0")/counterpart.py" "$(dirname "$0")/preview_host.py" \
  ubuntu@54.204.96.124:/srv/preview-host/
# preview-host driver token (public nonce) so prefix host matches cloudzy
"${CLOUDZY[@]}" 'cat /srv/preview-host/.deploy-token' | "${EC2[@]}" 'cat > /srv/preview-host/.deploy-token'

"${EC2[@]}" 'cd /srv/preview-host && python3 counterpart.py dedupe /srv/preview /srv/canonical-statics /srv/343-prod /srv/hardchats-prod /srv/approve-prod /srv/daily-prod && chmod -R a+rX /srv/canonical-statics /srv/343-prod /srv/hardchats-prod /srv/approve-prod /srv/daily-prod /srv/preview/journal /srv/preview/essays /srv/preview/game /srv/preview/themes && du -sh /srv/preview /srv/canonical-statics /srv/343-prod /srv/hardchats-prod /srv/approve-prod /srv/daily-prod && df -h / | tail -1'
