#!/usr/bin/env bash
# ── Bascule UNIQUE du Pi vers GitHub (8 déc. 2026) ──
# Avant : le code était copié à la main (scp) depuis le PC.
# Après : ~/pokemon-bot est une copie Git de https://github.com/GeekOclock7/pokebot
# et une mise à jour se fait avec : bash ~/pokemon-bot/deploy/mettre-a-jour.sh
#
# À lancer UNE FOIS sur le Pi (le script n'est pas encore sur le Pi, on le télécharge) :
#   curl -fsSL https://raw.githubusercontent.com/GeekOclock7/pokebot/main/deploy/passer-a-git.sh -o /tmp/passer-a-git.sh
#   bash /tmp/passer-a-git.sh
#
# Ce que fait le script (rien n'est effacé dans les données) :
#  1. Vérifie qu'une sauvegarde de la base hors carte SD (clé USB ou PC) a moins de 24 h,
#     sinon en fait une sur la clé USB. S'arrête s'il n'y en a aucune.
#  2. Range le code actuel dans ~/code-avant-git-AAAAMMJJ-HHMM.tar.gz (retour arrière).
#  3. Recopie dans .env les ID Discord écrits en dur dans l'ancien server.js
#     (DISCORD_GUILD_ID, PUBLIC_LINK_CHANNEL_ID) : ils ne sont pas sur GitHub.
#  4. Relie le dossier à GitHub et remplace les fichiers de code par ceux de GitHub.
#     .env, prices.db, sessions.db, tracking.json, config.json, tasks.json, cookies eBay,
#     node_modules, journaux… ne sont pas sur GitHub : ils ne bougent pas.
#  5. Vérifie le code (node --check) et propose de redémarrer PokéBot.
set -euo pipefail

REPO_URL="${POKEBOT_REPO:-https://github.com/GeekOclock7/pokebot.git}"
APP_DIR="${POKEBOT_DIR:-$HOME/pokemon-bot}"
STAMP="$(date +%Y%m%d-%H%M)"

cd "$APP_DIR" || { echo "❌ Dossier $APP_DIR introuvable"; exit 1; }
echo "📁 Dossier : $APP_DIR"

if [ -d .git ]; then
  echo "✅ Ce dossier est déjà relié à GitHub. Pour mettre à jour : bash deploy/mettre-a-jour.sh"
  exit 0
fi
[ -f server.js ] && [ -f .env ] || { echo "❌ server.js ou .env introuvable dans $APP_DIR : arrêt."; exit 1; }

# ── 0. Git ──
if ! command -v git >/dev/null; then
  echo "📦 Installation de git…"
  sudo apt-get install -y git
fi

# ── 1. Sauvegarde de la base hors carte SD ──
# Âge (en heures) de la dernière copie hors carte SD, lu dans sauvegarde-etat.json
age_sauvegarde() {
  node -e '
    let s = {}; try { s = JSON.parse(require("fs").readFileSync("sauvegarde-etat.json", "utf8")); } catch {}
    const d = [s.derniere_copie_usb && s.derniere_copie_usb.date, s.derniere_sauvegarde_pc].filter(Boolean)
      .map(x => new Date(x).getTime()).filter(x => !isNaN(x));
    console.log(d.length ? Math.floor((Date.now() - Math.max(...d)) / 3600000) : 9999);'
}
AGE="$(age_sauvegarde)"
if [ "$AGE" -ge 24 ]; then
  echo "💾 Dernière sauvegarde hors carte SD : il y a ${AGE} h. Copie sur la clé USB…"
  node deploy/sauvegarde-quotidienne.js || true
  AGE="$(age_sauvegarde)"
fi
if [ "$AGE" -ge 24 ]; then
  echo "❌ Aucune sauvegarde de la base hors carte SD depuis moins de 24 h (clé USB absente ?)."
  echo "   Lance d'abord une sauvegarde depuis le PC (deploy/sauvegarde-pi.ps1), puis relance ce script."
  exit 1
fi
echo "✅ Sauvegarde de la base hors carte SD : il y a ${AGE} h."

# ── 2. Copie du code actuel (sans données ni modules) ──
ARCHIVE="$HOME/code-avant-git-$STAMP.tar.gz"
tar czf "$ARCHIVE" --exclude=./node_modules --exclude=./.puppeteer-profile --exclude=./sauvegardes \
  --exclude=./backup --exclude='./*.db' --exclude='./*.db-*' --exclude='./*.log' --exclude='./*.tar.gz' .
echo "✅ Code actuel copié dans $ARCHIVE ($(du -h "$ARCHIVE" | cut -f1))"

# ── 3. ID Discord : de l'ancien server.js vers .env ──
[ -z "$(tail -c1 .env)" ] || echo >> .env
id_en_dur() { grep -oE "$1[^;]*'[0-9]{15,22}'" server.js | grep -oE "[0-9]{15,22}" | head -1 || true; }
reporter_id() {
  local nom="$1" motif="$2" val
  if grep -qE "^${nom}=[0-9]+" .env; then echo "✅ $nom déjà dans .env"; return; fi
  val="$(id_en_dur "$motif")"
  if [ -z "$val" ]; then
    read -r -p "ID Discord pour $nom (laisser vide pour ignorer) : " val
  fi
  if [ -n "$val" ]; then
    sed -i "/^${nom}=/d" .env
    printf '%s=%s\n' "$nom" "$val" >> .env
    echo "✅ $nom ajouté à .env"
  else
    echo "⚠️  $nom non renseigné (fonction Discord correspondante désactivée)"
  fi
}
reporter_id DISCORD_GUILD_ID "process.env.DISCORD_GUILD_ID"
reporter_id PUBLIC_LINK_CHANNEL_ID "process.env.PUBLIC_LINK_CHANNEL_ID"

# ── 4. Liaison à GitHub ──
LOCK_AVANT="$(sha256sum package-lock.json 2>/dev/null | cut -d' ' -f1 || true)"
git init -q -b main
git remote add origin "$REPO_URL"
echo "⬇️  Téléchargement depuis GitHub…"
git fetch -q origin main
echo "📝 Fichiers de code qui vont changer :"
CHANGES=0
while IFS= read -r f; do
  if [ ! -f "$f" ]; then echo "   + $f (nouveau)"; CHANGES=$((CHANGES+1))
  elif [ "$(git hash-object "$f")" != "$(git rev-parse "origin/main:$f")" ]; then echo "   ~ $f"; CHANGES=$((CHANGES+1)); fi
done < <(git ls-tree -r --name-only origin/main)
[ "$CHANGES" -gt 0 ] || echo "   (aucun)"
git reset -q --hard origin/main
git branch -q -u origin/main
echo "✅ Dossier relié à GitHub (version $(git log -1 --format='%h du %cd' --date=format:'%d/%m %H:%M'))"

# ── 5. Modules et vérification ──
if [ "$LOCK_AVANT" != "$(sha256sum package-lock.json | cut -d' ' -f1)" ]; then
  echo "📚 Modules npm à mettre à jour (quelques minutes sur le Pi)…"
  PUPPETEER_SKIP_DOWNLOAD=true npm ci --omit=dev
fi
for f in *.js deploy/*.js; do node --check "$f"; done
echo "✅ Code vérifié (node --check)"
node -e 'require("dotenv").config({ quiet: true });
  for (const k of ["DISCORD_GUILD_ID", "PUBLIC_LINK_CHANNEL_ID"]) console.log("   " + k + " : " + (process.env[k] ? "présent" : "ABSENT"));'

echo
echo "Retour arrière si besoin : cd ~ && rm -rf ~/pokemon-bot/.git && tar xzf $ARCHIVE -C ~/pokemon-bot && sudo systemctl restart pokebot"
echo
read -r -p "Redémarrer PokéBot maintenant ? [o/N] " rep
if [[ "$rep" =~ ^[oOyY] ]]; then
  sudo systemctl restart pokebot
  echo "⏳ Démarrage (jusqu'à 2 min sur un Pi 3)…"
  for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:3333 && break; sleep 2; done
  curl -s -o /dev/null -w "Site local : %{http_code}\n" http://localhost:3333 || echo "⚠️  Le site ne répond pas encore : journalctl -u pokebot -n 50"
else
  echo "À faire quand tu veux : sudo systemctl restart pokebot"
fi
echo "✅ Terminé. Prochaines mises à jour : bash ~/pokemon-bot/deploy/mettre-a-jour.sh"
