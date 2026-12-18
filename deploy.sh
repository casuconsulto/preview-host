#!/usr/bin/env bash
# deploy preview-host to the cloudzy box: code, unit, label dirs.
# idempotent. caddy blocks are managed separately (see README) so
# a code deploy never touches tls config.
set -euo pipefail

BOX="tacitus@cloud.casuconsulto.click"
SSH=(ssh -i /home/hatch/.ssh/id_ed25519 -o IdentitiesOnly=yes
     -o StrictHostKeyChecking=accept-new -o ProxyCommand=none -p 22)
cd "$(dirname "$0")"

LABELS="dashboard wordspace hub glitch rng barback themes music markus daily wiki 343 suno kinesys plates lyrics journal recomp essays ipa orchestration cybergnosis game retention-pond-page baph ai-or-nah euthymia poop-structures sigsegv"

"${SSH[@]}" "$BOX" 'sudo mkdir -p /srv/preview-host && sudo chown tacitus:tacitus /srv/preview-host'
rsync -az -e "${SSH[*]}" preview_host.py "$BOX:/srv/preview-host/"
rsync -az -e "${SSH[*]}" preview-host.service "$BOX:/tmp/preview-host.service"

"${SSH[@]}" "$BOX" "
set -e
for label in $LABELS; do mkdir -p /srv/preview/\$label/dist; done
sudo cp /tmp/preview-host.service /etc/systemd/system/preview-host.service
sudo systemctl daemon-reload
sudo systemctl enable preview-host.service >/dev/null
sudo systemctl restart preview-host.service
sleep 1
systemctl is-active preview-host.service
curl -s -o /dev/null -w 'local placeholder check: %{http_code}\n' \
  -H 'Host: dashboard.preview.casuconsulto.click' http://127.0.0.1:8013/
"
echo "preview-host deployed on 127.0.0.1:8013"
