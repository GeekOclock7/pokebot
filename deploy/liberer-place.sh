#!/bin/bash
# ── Libérer de la place sur la carte SD du Pi (4 déc. 2026) ──
# Lancement : bash ~/pokemon-bot/deploy/liberer-place.sh
# Ne touche jamais à prices.db, aux réglages ni aux copies de la clé USB.
# Supprime seulement ce qui se recrée tout seul ou qui existe déjà ailleurs :
#  1. les anciennes copies de la base sur la carte SD (~/pokemon-bot/sauvegardes/),
#     seulement si la clé USB a une copie de moins de 48 h (sinon on garde la plus récente) ;
#  2. la copie vers le PC restée dans /tmp si une sauvegarde a été coupée ;
#  3. le journal système, limité à 50 Mo (au lieu de 100 Mo) ;
#  4. le cache des paquets (apt) et le cache npm ;
#  5. le cache de Chromium (pas les cookies ni les connexions), seulement site arrêté ;
#  6. le Chrome téléchargé par Puppeteer (~/.cache/puppeteer), inutile sur le Pi qui
#     utilise le Chromium du système.
APP_DIR="${POKEBOT_DIR:-$HOME/pokemon-bot}"
cd "$APP_DIR" || { echo "Dossier $APP_DIR introuvable"; exit 1; }

libre() { df -m --output=avail / | tail -1 | tr -d ' '; }
taille() { du -sh "$@" 2>/dev/null | cut -f1; }
AVANT=$(libre)
echo "💾 Place libre avant : ${AVANT} Mo"
echo
echo "── Ce qui prend de la place ──"
printf '  %-38s %s\n' "Base prices.db (+ journal -wal)" "$(du -ch prices.db prices.db-wal 2>/dev/null | tail -1 | cut -f1)"
printf '  %-38s %s\n' "Copies sur la carte SD (sauvegardes/)" "$(taille sauvegardes)"
printf '  %-38s %s\n' "Journal système" "$(journalctl --disk-usage 2>/dev/null | grep -o '[0-9.]*[KMG]' | head -1)"
printf '  %-38s %s\n' "Profil Chromium (.puppeteer-profile)" "$(taille .puppeteer-profile)"
printf '  %-38s %s\n' "Chrome de Puppeteer (~/.cache/puppeteer)" "$(taille "$HOME/.cache/puppeteer")"
printf '  %-38s %s\n' "Cache npm (~/.npm)" "$(taille "$HOME/.npm")"
printf '  %-38s %s\n' "Cache apt" "$(taille /var/cache/apt)"
printf '  %-38s %s\n' "node_modules" "$(taille node_modules)"
echo

# 1. Anciennes copies de la base sur la carte SD
USB_OK=$(node -e '
  try { const s = require(process.argv[1]); const t = Date.parse(s.derniere_copie_usb && s.derniere_copie_usb.date);
        console.log(Date.now() - t < 48 * 3600e3 ? "oui" : "non"); } catch { console.log("non"); }' "$APP_DIR/sauvegarde-etat.json")
if [ -d sauvegardes ]; then
  rm -f sauvegardes/en-cours.db
  if [ "$USB_OK" = "oui" ]; then
    echo "🧹 Copies de la carte SD supprimées (la clé USB a une copie de moins de 48 h)"
    rm -f sauvegardes/prices-*.db
  else
    echo "⚠️  Pas de copie récente sur la clé USB : on garde la copie la plus récente de la carte SD"
    ls sauvegardes/prices-*.db 2>/dev/null | sort | head -n -1 | xargs -r rm -f
  fi
fi

# 2. Copie vers le PC oubliée (plus de 3 h, pour ne pas gêner une sauvegarde en cours)
find /tmp -maxdepth 1 -name 'pokebot-sauvegarde.db' -mmin +180 -print -delete 2>/dev/null | sed 's/^/🧹 Supprimé : /'

# 3. Journal système limité à 50 Mo
echo "🧹 Journal système limité à 50 Mo (mot de passe sudo demandé)"
sudo mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=50M\n' | sudo tee /etc/systemd/journald.conf.d/pokebot.conf >/dev/null
sudo systemctl restart systemd-journald
sudo journalctl --vacuum-size=50M >/dev/null 2>&1

# 4. Caches de paquets
echo "🧹 Caches apt et npm vidés"
sudo apt-get clean
npm cache clean --force >/dev/null 2>&1

# 5. Cache de Chromium (seulement si aucun Chromium du site ne tourne)
if pgrep -f 'puppeteer-profile' >/dev/null; then
  echo "ℹ️  Chromium du site ouvert : son cache n'est pas vidé cette fois (relancer plus tard ou après un redémarrage)"
elif [ -d .puppeteer-profile ]; then
  echo "🧹 Cache de Chromium vidé (cookies et connexions gardés)"
  for d in Cache 'Code Cache' GPUCache DawnCache DawnGraphiteCache DawnWebGPUCache 'Service Worker/CacheStorage' 'Service Worker/ScriptCache'; do
    rm -rf ".puppeteer-profile/Default/$d"
  done
  rm -rf .puppeteer-profile/ShaderCache .puppeteer-profile/GrShaderCache .puppeteer-profile/GraphiteDawnCache .puppeteer-profile/component_crx_cache
fi

# 6. Chrome téléchargé par Puppeteer, inutile si le Chromium du système est là
if [ -d "$HOME/.cache/puppeteer" ] && { [ -x /usr/bin/chromium ] || [ -x /usr/bin/chromium-browser ]; }; then
  echo "🧹 Chrome de Puppeteer supprimé (le site utilise le Chromium du système)"
  rm -rf "$HOME/.cache/puppeteer"
fi

APRES=$(libre)
echo
echo "✅ Place libre après : ${APRES} Mo (gagné : $((APRES - AVANT)) Mo)"
[ "$APRES" -lt 600 ] && echo "⚠️  Encore peu de place : envoie la sortie de « sudo du -xh / --max-depth=3 | sort -h | tail -25 » à Claude."
exit 0
