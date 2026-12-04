#!/usr/bin/env bash
# ── Protections contre les plantages du Raspberry Pi (à lancer une fois) ──
#   cd ~/pokemon-bot && bash deploy/protections-pi.sh
# 1. Journal conservé après un redémarrage (pour savoir pourquoi le Pi a planté)
# 2. Mémoire du site limitée (il redémarre seul au lieu de figer tout le Pi)
# 3. Chien de garde matériel : si le Pi se fige complètement, il redémarre tout seul
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_USER="$(whoami)"

echo "📝 Journal conservé entre les redémarrages…"
sudo mkdir -p /var/log/journal
# Raspberry Pi OS force un journal en mémoire seulement (40-rpi-volatile-storage.conf) : on passe outre
sudo mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]
Storage=persistent
' | sudo tee /etc/systemd/journald.conf.d/99-pokebot-persistent.conf >/dev/null
sudo systemd-tmpfiles --create --prefix /var/log/journal
sudo systemctl restart systemd-journald

echo "🧠 Limite de mémoire du site…"
sed -e "s#__APP_DIR__#$APP_DIR#g" -e "s#__APP_USER__#$APP_USER#g" "$APP_DIR/deploy/pokebot.service" | sudo tee /etc/systemd/system/pokebot.service >/dev/null

echo "🐕 Chien de garde matériel (redémarrage auto si le Pi se fige)…"
sudo mkdir -p /etc/systemd/system.conf.d
printf '[Manager]\nRuntimeWatchdogSec=15\nRebootWatchdogSec=2min\n' | sudo tee /etc/systemd/system.conf.d/watchdog.conf >/dev/null

sudo systemctl daemon-reexec
sudo systemctl daemon-reload
sudo systemctl restart pokebot
echo "✅ Protections en place."
systemctl show pokebot -p MemoryMax -p MemorySwapMax
journalctl --header 2>/dev/null | grep -m1 "File path" || true
