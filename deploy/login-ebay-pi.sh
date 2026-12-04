#!/usr/bin/env bash
# ── Connexion à eBay directement sur le Raspberry Pi (sans écran graphique) ──
# Le Pi ouvre la page de connexion eBay dans son Chromium (profil du bot), et tu
# la contrôles depuis le navigateur du PC via l'inspection à distance.
# À lancer dans une session SSH ouverte AVEC le transfert de port :
#   ssh -L 9222:localhost:9222 TONUSER@pokebot.local
#   bash ~/pokemon-bot/deploy/login-ebay-pi.sh
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"

echo "⏸️  Arrêt du site (Chromium ne peut pas ouvrir le profil deux fois)…"
sudo systemctl stop pokebot
pkill -f "$APP_DIR/.puppeteer-profile" 2>/dev/null || true
sleep 2

chromium --headless=new --no-first-run --disable-gpu \
  --user-data-dir="$APP_DIR/.puppeteer-profile" \
  --remote-debugging-address=127.0.0.1 --remote-debugging-port=9222 \
  --remote-allow-origins='*' \
  "https://signin.ebay.fr/" >/dev/null 2>&1 &
CHROME_PID=$!

echo ""
echo "🌐 Page de connexion eBay ouverte sur le Pi."
echo "   Sur le PC, ouvre Edge ou Chrome à l'adresse  edge://inspect  (ou chrome://inspect),"
echo "   attends que 'signin.ebay.fr' apparaisse sous Remote Target, clique sur 'inspect',"
echo "   puis connecte-toi à eBay dans l'image de la page (clics et clavier marchent)."
echo ""
read -r -p "Une fois connecté (page d'accueil eBay affichée), appuie sur Entrée ici… "

kill -TERM "$CHROME_PID" 2>/dev/null || true
wait "$CHROME_PID" 2>/dev/null || true
sleep 2
echo "▶️  Relance du site…"
sudo systemctl start pokebot
echo "✅ Session eBay enregistrée sur le Pi."
