#!/usr/bin/env bash
# ── Vérification automatique du site après chaque démarrage (à lancer une fois) ──
#   cd ~/pokemon-bot && bash deploy/installer-verification.sh
# Installe le service pokebot-verif : à chaque démarrage ou redémarrage de PokéBot
# (mise à jour, bouton Redémarrer du site, redémarrage du Pi à 4h30, relance après plantage),
# deploy/verifier-site.js contrôle le site (en local et par Cloudflare) et prévient sur
# Discord si quelque chose ne va pas. Rejouable sans risque.
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_USER="$(whoami)"

# Adresse publique du site (pour contrôler ce que Cloudflare sert aux visiteurs)
if ! grep -q '^SITE_PUBLIC_URL=.' "$APP_DIR/.env" 2>/dev/null \
   && ! grep -qs 'hostname:' /etc/cloudflared/config.yml /etc/cloudflared/config.yaml ~/.cloudflared/config.yml ~/.cloudflared/config.yaml; then
  read -r -p "Adresse publique du site (ex. https://pokebot.mon-domaine.fr, Entrée pour passer) : " url
  if [ -n "$url" ]; then
    case "$url" in http*) ;; *) url="https://$url" ;; esac
    [ -f "$APP_DIR/.env" ] && sed -i '/^SITE_PUBLIC_URL=/d' "$APP_DIR/.env"
    echo "SITE_PUBLIC_URL=${url%/}" >> "$APP_DIR/.env"
    echo "✅ Adresse enregistrée dans .env"
  fi
fi

printf '[Unit]\nDescription=Vérification du site PokéBot après démarrage\nAfter=pokebot.service network-online.target\nWants=network-online.target\n\n[Service]\nType=oneshot\nUser=%s\nWorkingDirectory=%s\nExecStart=/usr/bin/node %s/deploy/verifier-site.js\nNice=10\nMemoryMax=150M\nTimeoutStartSec=10min\n\n[Install]\nWantedBy=pokebot.service\n' \
  "$APP_USER" "$APP_DIR" "$APP_DIR" | sudo tee /etc/systemd/system/pokebot-verif.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable pokebot-verif.service

echo "🔎 Première vérification (quelques secondes)…"
sudo systemctl start pokebot-verif.service || true
journalctl -u pokebot-verif -n 15 --no-pager -o cat --since "-2 min" || true
echo "✅ Installé : le site sera vérifié après chaque démarrage. Relancer à la main : node $APP_DIR/deploy/verifier-site.js"
