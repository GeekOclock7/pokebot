#!/usr/bin/env bash
# ── Importer les données du Pi dans Debian (WSL) sur le PC portable (déc. 2026) ──
#   bash ~/pokemon-bot/deploy/wsl/importer-donnees.sh <archive ou dossier>
# <archive ou dossier> :
#   - l'archive faite sur le Pi par deploy/migration-pi.sh (pokebot-migration-AAAAMMJJ-HHMM.tar.gz) :
#     base + .env + session eBay + réglages + témoins, tout ce qu'il faut ;
#   - ou un dossier de sauvegarde (plan B, Pi en panne) : clé USB du Pi (…/pokebot/AAAA-MM-JJ,
#     avec prices.db.gz) ou ancien PC (…/sauvegardes-pi/AAAA-MM-JJ_HHhMM, avec prices.db). Le .env et
#     ebay-cookies.json sont alors à copier à part (le script dit lesquels manquent et où les trouver).
# Les données déjà présentes sont mises de côté dans backup/avant-import-AAAAMMJJ-HHMM (rien n'est effacé).
# L'archive contient les mots de passe et clés (.env) : une fois l'import réussi, le script propose
# de la supprimer du PC.
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="${1:-}"
[ -n "$SRC" ] || { echo "Usage : bash $0 <archive .tar.gz ou dossier de sauvegarde>"; exit 1; }
[ -e "$SRC" ] || { echo "❌ Introuvable : $SRC"; exit 1; }
SRC="$(readlink -f "$SRC")"
cd "$APP_DIR"
if systemctl is-active --quiet pokebot 2>/dev/null; then echo "❌ PokéBot tourne sur ce PC : sudo systemctl stop pokebot, puis relance."; exit 1; fi
[ -d node_modules/sqlite3 ] || { echo "❌ Modules npm absents : lance d'abord bash deploy/wsl/installer-wsl.sh (guide, étape 5)."; exit 1; }

STAMP="$(date +%Y%m%d-%H%M)"
TMP=""
if [ -d "$SRC" ]; then
  DIR="$SRC"
else
  case "$SRC" in *.tar.gz|*.tgz) ;; *) echo "❌ Donne une archive .tar.gz ou un dossier de sauvegarde."; exit 1 ;; esac
  TMP="$(mktemp -d)"
  trap '[ -n "$TMP" ] && rm -rf "$TMP"' EXIT
  echo "📦 Décompression de l'archive…"
  tar -xzf "$SRC" -C "$TMP" || { echo "❌ Archive illisible (copie incomplète ?). Recopie-la depuis le Pi."; exit 1; }
  DIR="$TMP"
fi
[ -f "$DIR/prices.db" ] || [ -f "$DIR/prices.db.gz" ] || { echo "❌ Pas de prices.db ni prices.db.gz dans $DIR"; exit 1; }

# Fichiers à importer : ceux du dossier, sauf ce qui est sur GitHub (le code vient de GitHub)
mapfile -t FILES < <(cd "$DIR" && find . -maxdepth 1 -type f ! -name prices.db.gz ! -name MIGRATION-INFO.txt -printf '%f\n' \
  | while read -r f; do git -C "$APP_DIR" ls-files --error-unmatch -- "$f" >/dev/null 2>&1 || echo "$f"; done)

# 1. Mise de côté de ce qui serait remplacé
BAK="$APP_DIR/backup/avant-import-$STAMP"
MOVED=0
for f in "${FILES[@]}" prices.db prices.db-wal prices.db-shm sessions.db-wal sessions.db-shm; do
  if [ -e "$f" ] && [ ! -e "$BAK/$f" ]; then mkdir -p "$BAK"; mv "$f" "$BAK/"; MOVED=$((MOVED + 1)); fi
done
[ "$MOVED" -gt 0 ] && echo "   $MOVED fichier(s) déjà présents mis de côté dans $BAK"

# 2. Copie
for f in "${FILES[@]}"; do cp -p "$DIR/$f" "$APP_DIR/$f"; done
if [ ! -f "$APP_DIR/prices.db" ] && [ -f "$DIR/prices.db.gz" ]; then
  echo "🗜️  Décompression de prices.db.gz…"
  gunzip -c "$DIR/prices.db.gz" > "$APP_DIR/prices.db"
fi
[ -f .env ] && chmod 600 .env
[ -f ebay-cookies.json ] && chmod 600 ebay-cookies.json
echo "   ${#FILES[@]} fichier(s) copiés dans $APP_DIR"

# 3. Contrôle de la base
echo "🔎 Contrôle de la base (1 à 2 min)…"
if ! node deploy/verifier-base.js prices.db; then
  echo "❌ La base importée est abîmée : prends une autre sauvegarde (ou refais l'export sur le Pi)."; exit 1
fi
[ -f "$DIR/MIGRATION-INFO.txt" ] && sed 's/^/   /' "$DIR/MIGRATION-INFO.txt"

# 4. Ce qui manque encore
MANQUE=0
[ -f .env ] || { echo "⚠️  Manque .env (mots de passe et clés) : sur le Pi ~/pokemon-bot/.env, ou sur l'ancien PC F:\\Bot pokemon\\pokemon-bot-TOUT\\pokemon-bot-TOUT\\pokemon-bot\\.env"; MANQUE=1; }
[ -f ebay-cookies.json ] || { echo "⚠️  Manque ebay-cookies.json (session eBay) : mêmes endroits que le .env"; MANQUE=1; }
[ -f sessions.db ] || echo "ℹ️  Pas de sessions.db : il faudra juste se reconnecter au site."

# 5. Suppression de l'archive (elle contient le .env : mots de passe, clés eBay et Discord)
if [ -n "$TMP" ] && [ "$MANQUE" = 0 ]; then
  echo ""
  echo "L'archive $SRC contient tes mots de passe et clés : maintenant que tout est importé, mieux vaut la supprimer de ce PC."
  read -r -p "Supprimer l'archive ? [o/N] " rep
  if [[ "$rep" =~ ^[oOyY] ]]; then rm -f "$SRC"; echo "🗑️  Archive supprimée du PC."; else echo "   Archive gardée (à supprimer plus tard : rm \"$SRC\")."; fi
fi
echo ""
echo "✅ Import terminé. Suite : bash ~/pokemon-bot/deploy/wsl/installer-wsl.sh (il démarre PokéBot)."
