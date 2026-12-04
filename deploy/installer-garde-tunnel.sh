#!/usr/bin/env bash
# ── Installe la garde du tunnel (à lancer une fois) ──
#   cd ~/pokemon-bot && bash deploy/installer-garde-tunnel.sh
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
printf '[Unit]\nDescription=Relance du tunnel PokéBot si le lien est perdu\n\n[Service]\nType=oneshot\nExecStart=/bin/bash %s/deploy/garde-tunnel.sh\n' "$APP_DIR" \
  | sudo tee /etc/systemd/system/pokebot-tunnel-garde.service >/dev/null
printf '[Unit]\nDescription=Vérifie le tunnel PokéBot toutes les 2 min\n\n[Timer]\nOnBootSec=3min\nOnUnitActiveSec=2min\n\n[Install]\nWantedBy=timers.target\n' \
  | sudo tee /etc/systemd/system/pokebot-tunnel-garde.timer >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now pokebot-tunnel-garde.timer
sudo systemctl restart pokebot-tunnel
echo "✅ Garde du tunnel en place. Nouveau lien dans quelques secondes : bash deploy/lien.sh"
