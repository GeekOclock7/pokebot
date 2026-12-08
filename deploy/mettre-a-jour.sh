#!/usr/bin/env bash
# ── Mise à jour du Pi depuis GitHub (remplace les scp à la main) ──
#   bash ~/pokemon-bot/deploy/mettre-a-jour.sh
# 1. Montre les changements arrivés sur GitHub (branche main).
# 2. Vérifie qu'une sauvegarde de la base hors carte SD a moins de 24 h (sinon en fait une).
# 3. Télécharge le code (git pull), réinstalle les modules si package-lock.json a changé,
#    vérifie le code (node --check) ; en cas d'erreur, revient à la version d'avant.
# 4. Redémarre PokéBot si nécessaire (pas besoin quand seuls public/ ou la doc changent).
# Les données (.env, prices.db, tracking.json…) ne sont jamais touchées : elles ne sont pas sur GitHub.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"

if [ ! -d .git ]; then
  echo "❌ Ce dossier n'est pas encore relié à GitHub. Lance d'abord : bash deploy/passer-a-git.sh"
  exit 1
fi

# Fichiers de code modifiés directement sur le Pi : on ne les écrase pas sans prévenir
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "❌ Des fichiers de code ont été modifiés sur le Pi (ils seraient perdus) :"
  git status --short --untracked-files=no
  echo "   Pour les remplacer par la version GitHub : git checkout -- <fichier>   (puis relancer)"
  exit 1
fi

echo "⬇️  Recherche des nouveautés sur GitHub…"
git fetch -q origin main
AVANT="$(git rev-parse HEAD)"
if [ "$AVANT" = "$(git rev-parse origin/main)" ]; then
  echo "✅ Déjà à jour ($(git log -1 --format='%h, %s' | cut -c1-90))"
  exit 0
fi
echo "📝 Nouveautés :"
git log --format='   %h %ad  %s' --date=format:'%d/%m %H:%M' HEAD..origin/main | cut -c1-120
echo "   Fichiers : $(git diff --name-only HEAD origin/main | tr '\n' ' ' | cut -c1-300)"

# Sauvegarde hors carte SD de moins de 24 h
AGE="$(node -e '
  let s = {}; try { s = JSON.parse(require("fs").readFileSync("sauvegarde-etat.json", "utf8")); } catch {}
  const d = [s.derniere_copie_usb && s.derniere_copie_usb.date, s.derniere_sauvegarde_pc].filter(Boolean)
    .map(x => new Date(x).getTime()).filter(x => !isNaN(x));
  console.log(d.length ? Math.floor((Date.now() - Math.max(...d)) / 3600000) : 9999);')"
if [ "$AGE" -ge 24 ]; then
  echo "💾 Dernière sauvegarde hors carte SD : il y a ${AGE} h. Copie sur la clé USB…"
  node deploy/sauvegarde-quotidienne.js || echo "⚠️  Sauvegarde ratée (clé USB absente ?). Le code peut toujours revenir en arrière, pas la base."
fi

git merge -q --ff-only origin/main
APRES="$(git rev-parse HEAD)"

if ! git diff --quiet "$AVANT" "$APRES" -- package.json package-lock.json; then
  echo "📚 Modules npm à mettre à jour (quelques minutes sur le Pi)…"
  if ! PUPPETEER_SKIP_DOWNLOAD=true npm ci --omit=dev; then
    echo "❌ npm ci a échoué : retour à la version d'avant."
    git reset -q --hard "$AVANT"
    PUPPETEER_SKIP_DOWNLOAD=true npm ci --omit=dev || true
    exit 1
  fi
fi

for f in *.js deploy/*.js; do
  if ! node --check "$f"; then
    echo "❌ Erreur dans $f : retour à la version d'avant ($(git rev-parse --short "$AVANT"))."
    git reset -q --hard "$AVANT"
    exit 1
  fi
done
echo "✅ Code à jour et vérifié ($(git rev-parse --short "$APRES"))"

if ! git diff --quiet "$AVANT" "$APRES" -- deploy/pokebot.service deploy/pokebot-tunnel.service; then
  echo "⚠️  Les fichiers de service systemd ont changé : relancer bash deploy/install-pi.sh pour les appliquer (ou demander à Claude)."
fi
echo "Retour arrière si besoin : git -C ~/pokemon-bot reset --hard $(git rev-parse --short "$AVANT") && sudo systemctl restart pokebot"

# Redémarrage seulement si autre chose que public/ ou la doc a changé
if [ -z "$(git diff --name-only "$AVANT" "$APRES" | grep -vE '^(public/|docs/)|\.md$' || true)" ]; then
  echo "✅ Seuls des fichiers du site (public/) ou de la doc ont changé : pas besoin de redémarrer. Recharge la page (Ctrl+F5)."
  exit 0
fi
read -r -p "Redémarrer PokéBot maintenant ? [o/N] " rep
if [[ "$rep" =~ ^[oOyY] ]]; then
  sudo systemctl restart pokebot
  echo "⏳ Démarrage (jusqu'à 2 min sur un Pi 3)…"
  for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:3333 && break; sleep 2; done
  curl -s -o /dev/null -w "Site local : %{http_code}\n" http://localhost:3333 || echo "⚠️  Le site ne répond pas encore : journalctl -u pokebot -n 50"
else
  echo "À faire quand tu veux : sudo systemctl restart pokebot"
fi
