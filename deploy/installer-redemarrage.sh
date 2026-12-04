#!/usr/bin/env bash
# ── Redémarrage quotidien du Pi (à lancer une fois) ──
#   cd ~/pokemon-bot && bash deploy/installer-redemarrage.sh
# Chaque jour à 4h30 : arrêt propre du site et du tunnel (plus aucune recherche
# en cours), puis redémarrage du Pi. Tout repart seul ~2 min plus tard, et le
# nouveau lien est posté sur Discord. Persistent=false : si le Pi était éteint
# à 4h30, il ne redémarre PAS en rattrapage au démarrage suivant.
set -euo pipefail
printf '[Unit]\nDescription=Redémarrage quotidien du Pi PokéBot\n\n[Service]\nType=oneshot\nExecStart=/bin/systemctl stop pokebot pokebot-tunnel\nExecStart=/bin/sync\nExecStart=/bin/systemctl reboot\n' \
  | sudo tee /etc/systemd/system/pokebot-redemarrage.service >/dev/null
printf '[Unit]\nDescription=Redémarrage quotidien du Pi PokéBot à 4h30\n\n[Timer]\nOnCalendar=*-*-* 04:30:00\nPersistent=false\n\n[Install]\nWantedBy=timers.target\n' \
  | sudo tee /etc/systemd/system/pokebot-redemarrage.timer >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now pokebot-redemarrage.timer
echo "✅ Redémarrage quotidien programmé :"
systemctl list-timers pokebot-redemarrage.timer --no-pager | head -2
