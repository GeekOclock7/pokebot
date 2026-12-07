#!/usr/bin/env bash
# ── Installation de PokéBot sur Raspberry Pi (Raspberry Pi OS Lite 64 bits) ──
# À lancer depuis le dossier pokemon-bot copié sur le Pi :
#   cd ~/pokemon-bot && bash deploy/install-pi.sh
# Installe : Chromium, Node.js 24, les modules npm, 1 Go de swap, cloudflared,
# et deux services qui démarrent tout seuls avec le Pi (site + tunnel).
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_USER="$(whoami)"
echo "📁 Dossier : $APP_DIR (utilisateur $APP_USER)"

if [ "$(uname -m)" != "aarch64" ]; then
  echo "❌ Il faut Raspberry Pi OS 64 bits (uname -m = $(uname -m))."; exit 1
fi

echo "📦 Paquets système (Chromium, outils de compilation)…"
sudo apt-get update
sudo apt-get install -y chromium build-essential python3 curl ca-certificates

echo "🟢 Node.js 24…"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
node -v

echo "💾 Swap de 1 Go (le Pi 3 n'a que 1 Go de RAM, Chromium en a besoin)…"
if [ -f /etc/dphys-swapfile ]; then
  sudo sed -i 's/^#\?CONF_SWAPSIZE=.*/CONF_SWAPSIZE=1024/' /etc/dphys-swapfile
  sudo systemctl restart dphys-swapfile
elif [ ! -f /swapfile ]; then
  sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile
  sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

echo "📚 Modules npm (sans télécharger le Chrome de Puppeteer, inutile sur ARM)…"
cd "$APP_DIR"
rm -rf node_modules
PUPPETEER_SKIP_DOWNLOAD=true npm ci --omit=dev
# npm 12+ bloque les scripts d'installation non autorisés (champ allowScripts du
# package.json). Si sqlite3 arrive quand même sans sa partie compilée, on la refait.
if ! node -e "require('sqlite3')" 2>/dev/null; then
  echo "⚠️  sqlite3 installé sans sa partie compilée : reconstruction…"
  npm rebuild sqlite3
  node -e "require('sqlite3')" || { echo "❌ sqlite3 ne se charge toujours pas (voir GUIDE-RASPBERRY.md, « PokéBot ne démarre plus »)"; exit 1; }
fi
grep -q '^CHROME_PATH=' .env || echo 'CHROME_PATH=/usr/bin/chromium' >> .env

echo "🌐 cloudflared (tunnel)…"
if ! command -v cloudflared >/dev/null; then
  curl -fsSL -o /tmp/cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64.deb
  sudo dpkg -i /tmp/cloudflared.deb
fi

echo "🧹 Place disque (carte SD de 8 Go) : cache apt vidé, journaux limités à 100 Mo…"
sudo apt-get clean
sudo mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]
SystemMaxUse=100M
' | sudo tee /etc/systemd/journald.conf.d/pokebot.conf >/dev/null
sudo systemctl restart systemd-journald
df -h / | tail -1

echo "⚙️  Services…"
for svc in pokebot pokebot-tunnel; do
  sed -e "s#__APP_DIR__#$APP_DIR#g" -e "s#__APP_USER__#$APP_USER#g" "deploy/$svc.service" | sudo tee "/etc/systemd/system/$svc.service" >/dev/null
done
sudo systemctl daemon-reload
sudo systemctl enable --now pokebot pokebot-tunnel

echo "⏳ Démarrage (jusqu'à 1 min sur un Pi 3)…"
for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:3333 && break; sleep 2; done
curl -s -o /dev/null -w "Site local : %{http_code}\n" http://localhost:3333 || true
sleep 5
echo "🔗 Lien public : $(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$APP_DIR/tunnel.log" | tail -1)"
echo "✅ Terminé. Lien du tunnel à tout moment : bash deploy/lien.sh"
