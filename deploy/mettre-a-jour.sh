#!/usr/bin/env bash
# ── Mise à jour du Pi depuis GitHub (remplace les scp à la main) ──
#   bash ~/pokemon-bot/deploy/mettre-a-jour.sh
# 1. Montre les changements arrivés sur GitHub (branche main).
# 2. Vérifie qu'une sauvegarde de la base hors carte SD a moins de 24 h (sinon en fait une).
# 3. Télécharge le code (git pull), réinstalle les modules si package-lock.json a changé,
#    vérifie le code (node --check) ; en cas d'erreur, revient à la version d'avant.
# 4. Redémarre PokéBot si nécessaire (pas besoin quand seuls public/ ou la doc changent).
# 5. Vérifie que le site marche vraiment (deploy/verifier-site.js : pages, fichiers servis
#    par Cloudflare, fiche carte) ; alerte Discord en cas de problème.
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
  if grep -qi microsoft /proc/version 2>/dev/null; then INSTALL=deploy/wsl/installer-wsl.sh; else INSTALL=deploy/install-pi.sh; fi
  echo "⚠️  Les fichiers de service systemd ont changé : relancer bash $INSTALL pour les appliquer (ou demander à Claude)."
fi
echo "Retour arrière si besoin : git -C ~/pokemon-bot reset --hard $(git rev-parse --short "$AVANT") && sudo systemctl restart pokebot"

# Vérification du site par le service pokebot-verif (installé ici la première fois).
# Après un redémarrage, ce service est déjà lancé par systemd : on attend simplement sa fin.
verifier() {
  if [ ! -f /etc/systemd/system/pokebot-verif.service ]; then
    echo "🔧 Installation de la vérification automatique du site (une seule fois)…"
    bash "$APP_DIR/deploy/installer-verification.sh" || echo "⚠️  Installation ratée : node deploy/verifier-site.js pour vérifier à la main."
    return 0
  fi
  echo "🔎 Vérification du site (jusqu'à 4 min sur un Pi 3)…"
  if sudo systemctl start pokebot-verif.service; then
    sudo journalctl -u pokebot-verif --since "$1" --no-pager -o cat | grep -E '✅|⚠️' || true
  else
    sudo journalctl -u pokebot-verif --since "$1" --no-pager -o cat | grep -vE '^🔎' || true
    echo "❌ Problème détecté (détails ci-dessus ; la ligne « Alerte envoyée sur Discord » dit si le message est parti). Retour arrière possible : voir la ligne « Retour arrière » plus haut."
  fi
}

# Redémarrage seulement si autre chose que public/ ou la doc a changé
if [ -z "$(git diff --name-only "$AVANT" "$APRES" | grep -vE '^(public/|docs/)|\.md$' || true)" ]; then
  echo "✅ Seuls des fichiers du site (public/) ou de la doc ont changé : pas besoin de redémarrer. Recharge la page (Ctrl+F5)."
  verifier "$(date '+%Y-%m-%d %H:%M:%S')"
  exit 0
fi
read -r -p "Redémarrer PokéBot maintenant ? [o/N] " rep
if [[ "$rep" =~ ^[oOyY] ]]; then
  DEPUIS="$(date '+%Y-%m-%d %H:%M:%S')"
  sudo systemctl restart pokebot
  echo "⏳ Démarrage (jusqu'à 2 min sur un Pi 3)…"
  verifier "$DEPUIS"
else
  echo "À faire quand tu veux : sudo systemctl restart pokebot"
fi
