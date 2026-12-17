#!/usr/bin/env bash
# ── Installation de PokéBot dans Debian sous WSL2, sur le PC portable (déc. 2026) ──
# Équivalent de deploy/install-pi.sh pour le PC. À lancer dans le terminal Debian :
#   bash ~/pokemon-bot/deploy/wsl/installer-wsl.sh
# On peut le relancer sans risque. Il :
#  1. active systemd dans Debian (/etc/wsl.conf) : il faut alors redémarrer WSL une fois ;
#  2. installe Chromium, Node.js 24, git, ssh, cloudflared et les modules npm
#     (avec la vérification de sqlite3 : piège npm 12 vu sur le Pi) ;
#  3. vérifie que Chromium démarre AVEC son bac à sable (sinon : CHROME_SANS_BAC_A_SABLE=1) ;
#  4. crée les services comme sur le Pi : pokebot (relancé s'il plante), pokebot-verif
#     (vérification après chaque démarrage), pokebot-sauvegarde.timer (5h30, copie de la base
#     dans un dossier Windows, OneDrive si possible). Pas de reboot de 4h30 : inutile sur un PC ;
#  5. démarre PokéBot si la base et le .env sont là (sinon : importer les données d'abord).
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
APP_USER="$(whoami)"
etape() { echo ""; echo "== $*"; }
ok() { echo "   ✅ $*"; }
att() { echo "   ⚠️  $*"; }

echo "PokéBot : installation dans Debian (WSL) — dossier $APP_DIR, utilisateur $APP_USER"
if [ "$APP_USER" = root ]; then echo "❌ Lance ce script avec ton utilisateur Debian, pas root (sudo est demandé quand il faut)."; exit 1; fi
case "$APP_DIR" in /mnt/*) echo "❌ Le site est dans un dossier Windows ($APP_DIR) : trop lent, et la base SQLite s'y abîme. Clone-le dans ~/pokemon-bot."; exit 1 ;; esac
if ! grep -qi microsoft /proc/version 2>/dev/null; then att "ce n'est pas WSL : ce script est fait pour le PC portable (sur le Pi : install-pi.sh)."; fi

# ── 1. systemd ──
etape "1/6 systemd (services qui démarrent tout seuls)"
if [ "$(ps -p 1 -o comm=)" != "systemd" ]; then
  if ! grep -qs '^systemd=true' /etc/wsl.conf; then
    printf '[boot]\nsystemd=true\n' | sudo tee -a /etc/wsl.conf >/dev/null
  fi
  echo ""
  echo "   systemd vient d'être activé. Il faut redémarrer Debian une fois :"
  echo "   1. ferme cette fenêtre Debian ;"
  echo "   2. dans PowerShell (Windows) : wsl --shutdown"
  echo "   3. rouvre Debian et relance : bash ~/pokemon-bot/deploy/wsl/installer-wsl.sh"
  exit 0
fi
ok "systemd actif"

# ── 2. Paquets ──
etape "2/6 Paquets système (Chromium, Node.js 24, outils) — quelques minutes"
sudo apt-get update -qq
sudo apt-get install -y -qq chromium git curl ca-certificates openssh-client build-essential python3 >/dev/null
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - >/dev/null
  sudo apt-get install -y -qq nodejs >/dev/null
fi
if ! command -v cloudflared >/dev/null; then
  ARCH="$(dpkg --print-architecture)" # amd64 sur un PC portable
  curl -fsSL -o /tmp/cloudflared.deb "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$ARCH.deb"
  sudo dpkg -i /tmp/cloudflared.deb >/dev/null && rm -f /tmp/cloudflared.deb
fi
ok "Node $(node -v), npm $(npm -v), $(chromium --version 2>/dev/null | head -1), cloudflared $(cloudflared --version 2>/dev/null | awk '{print $3}')"

# ── 3. Modules npm ──
etape "3/6 Modules npm"
cd "$APP_DIR"
if systemctl is-active --quiet pokebot; then att "PokéBot tourne : arrêt le temps de réinstaller les modules"; sudo systemctl stop pokebot; fi
rm -rf node_modules
# Le Chrome de Puppeteer n'est pas téléchargé : on utilise le Chromium de Debian (mises à jour de sécurité par apt)
PUPPETEER_SKIP_DOWNLOAD=true npm ci --omit=dev --no-fund --no-audit
if ! node -e "require('sqlite3')" 2>/dev/null; then
  att "sqlite3 installé sans sa partie compilée : reconstruction…"
  npm rebuild sqlite3
  node -e "require('sqlite3')" || { echo "❌ sqlite3 ne se charge toujours pas : npm install-scripts approve sqlite3 && npm rebuild sqlite3"; exit 1; }
fi
node -e "require('sharp')" 2>/dev/null || { npm rebuild sharp; node -e "require('sharp')"; }
ok "modules installés, sqlite3 et sharp se chargent"

# ── 4. Chromium avec bac à sable ──
etape "4/6 Chromium avec son bac à sable"
SANDBOX_OK=0
if timeout 60 chromium --headless=new --disable-gpu --dump-dom 'data:text/html,<p>ok</p>' 2>/dev/null | grep -q '<p>ok</p>'; then
  SANDBOX_OK=1; ok "Chromium démarre avec son bac à sable"
else
  att "Chromium ne démarre pas avec son bac à sable dans ce WSL : CHROME_SANS_BAC_A_SABLE=1 sera mis dans .env (moins sûr, à signaler à Claude)."
fi

# ── 5. Réglages .env ──
etape "5/6 Réglages (.env) et services"
HAS_ENV=0; [ -f .env ] && HAS_ENV=1
HAS_DB=0; [ -f prices.db ] && HAS_DB=1
if [ "$HAS_ENV" = 1 ]; then
  setenv() { sed -i "/^$1=/d" .env; echo "$1=$2" >> .env; }
  setenv CHROME_PATH /usr/bin/chromium
  if [ "$SANDBOX_OK" = 1 ]; then sed -i '/^CHROME_SANS_BAC_A_SABLE=/d' .env; else setenv CHROME_SANS_BAC_A_SABLE 1; fi
  # Dossier des sauvegardes de 5h30 : côté Windows (hors du disque de Debian), OneDrive si possible
  DEST="$(grep -m1 '^POKEBOT_USB_DIR=' .env | cut -d= -f2- || true)"
  if [ -z "$DEST" ]; then
    WIN_OD="$(cd /mnt/c 2>/dev/null && cmd.exe /c 'echo %OneDrive%' 2>/dev/null | tr -d '\r' || true)"
    if [ -n "$WIN_OD" ] && [ "$WIN_OD" != "%OneDrive%" ] && [ -d "$(wslpath -u "$WIN_OD" 2>/dev/null)" ]; then
      DEST="$(wslpath -u "$WIN_OD")/PokeBot-sauvegardes"
    else
      DEST="/mnt/c/PokeBot-sauvegardes"
    fi
    setenv POKEBOT_USB_DIR "$DEST"
  fi
  mkdir -p "$DEST"
  ok "sauvegardes de 5h30 dans $DEST/pokebot (POKEBOT_USB_DIR dans .env)"
  case "$DEST" in *OneDrive*) ;; *) att "ce dossier est sur le disque du PC : il protège d'une base abîmée, pas d'une panne du disque. Mieux : OneDrive (voir le guide).";; esac
else
  att ".env absent : importe d'abord les données du Pi (guide, étape 6), puis relance ce script."
fi

# Service pokebot : même fichier que sur le Pi, plus un complément pour le PC (plus de mémoire)
sed -e "s#__APP_DIR__#$APP_DIR#g" -e "s#__APP_USER__#$APP_USER#g" deploy/pokebot.service | sudo tee /etc/systemd/system/pokebot.service >/dev/null
sudo mkdir -p /etc/systemd/system/pokebot.service.d
printf '%s\n' '# PC portable sous WSL (déc. 2026) : les limites du Pi 3 (1 Go de RAM) sont relevées.' \
  '# La mémoire totale de Debian est bornée côté Windows par %UserProfile%\.wslconfig.' \
  '[Service]' 'Environment=NODE_OPTIONS=--max-old-space-size=1536' 'MemoryHigh=2500M' 'MemoryMax=3G' 'MemorySwapMax=1G' \
  | sudo tee /etc/systemd/system/pokebot.service.d/pc-portable.conf >/dev/null
# Vérification après chaque démarrage (comme deploy/installer-verification.sh, sans question)
printf '[Unit]\nDescription=Vérification du site PokéBot après démarrage\nAfter=pokebot.service network-online.target\nWants=network-online.target\n\n[Service]\nType=oneshot\nUser=%s\nWorkingDirectory=%s\nExecStart=/usr/bin/node %s/deploy/verifier-site.js\nNice=10\nMemoryMax=150M\nTimeoutStartSec=10min\n\n[Install]\nWantedBy=pokebot.service\n' \
  "$APP_USER" "$APP_DIR" "$APP_DIR" | sudo tee /etc/systemd/system/pokebot-verif.service >/dev/null
# Sauvegarde à 5h30 (comme deploy/installer-sauvegarde.sh, sans clé USB à monter).
# Persistent=true : si le PC était éteint à 5h30, la copie est faite au démarrage suivant.
printf '[Unit]\nDescription=Sauvegarde quotidienne de la base PokéBot\nAfter=local-fs.target network-online.target\n\n[Service]\nType=oneshot\nUser=%s\nWorkingDirectory=%s\nExecStart=/usr/bin/node %s/deploy/sauvegarde-quotidienne.js\nNice=19\nIOSchedulingClass=idle\nMemoryMax=300M\nTimeoutStartSec=30min\n' \
  "$APP_USER" "$APP_DIR" "$APP_DIR" | sudo tee /etc/systemd/system/pokebot-sauvegarde.service >/dev/null
printf '[Unit]\nDescription=Sauvegarde quotidienne de la base PokéBot à 5h30\n\n[Timer]\nOnCalendar=*-*-* 05:30:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n' \
  | sudo tee /etc/systemd/system/pokebot-sauvegarde.timer >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable pokebot-verif.service pokebot-sauvegarde.timer >/dev/null 2>&1
sudo systemctl start pokebot-sauvegarde.timer
ok "services pokebot, pokebot-verif et pokebot-sauvegarde.timer (5h30) installés"

# ── 6. Démarrage ──
etape "6/6 Démarrage"
if [ "$HAS_ENV" != 1 ] || [ "$HAS_DB" != 1 ]; then
  att "prices.db ou .env manquant : PokéBot n'est PAS démarré (normal avant l'import). Suite du guide : étape 6."
  exit 0
fi
sudo systemctl enable pokebot >/dev/null 2>&1
sudo systemctl restart pokebot
echo "   Démarrage (jusqu'à 1 min)…"
for _ in $(seq 1 30); do curl -s -o /dev/null http://127.0.0.1:3333/ && break; sleep 2; done
if curl -s -o /dev/null http://127.0.0.1:3333/; then ok "site local : http://localhost:3333 (aussi depuis Windows)"
else att "le site ne répond pas encore. Journal : journalctl -u pokebot -n 40 --no-pager"; fi
if systemctl is-active --quiet cloudflared; then ok "tunnel Cloudflare actif"; else att "tunnel Cloudflare pas encore installé : guide, étape 8."; fi
echo ""
echo "Terminé. Commandes utiles : journalctl -u pokebot -f | sudo systemctl restart pokebot | bash ~/pokemon-bot/deploy/mettre-a-jour.sh"
