#!/usr/bin/env bash
# ── Passage de PokéBot du Raspberry Pi vers le PC Windows (déc. 2026) ──
# À lancer SUR LE PI (via ssh), par l'utilisateur :
#   bash ~/pokemon-bot/deploy/migration-pi.sh exporter
#       1. arrête PokéBot et le tunnel Cloudflare du Pi, et les empêche de redémarrer tout seuls
#          (sinon : bot Discord en double et Cloudflare qui partage les visites entre le Pi et le PC) ;
#       2. copie la base (VACUUM INTO, copie propre), la contrôle, et met avec elle tout ce qui
#          n'est pas sur GitHub : .env, session eBay, sessions de connexion, réglages, témoins ;
#       3. range le tout dans une seule archive sur la clé USB (à supprimer une fois la migration
#          réussie : elle contient le .env, donc les mots de passe et clés) :
#          /mnt/pokebot-sauvegardes/migration/pokebot-migration-AAAAMMJJ-HHMM.tar.gz
#          (à défaut de clé, dans ~/migration-pc/), et affiche la commande pour la copier sur le PC.
#       Les données du Pi ne sont NI modifiées NI effacées : retour arrière possible à tout moment.
#   bash ~/pokemon-bot/deploy/migration-pi.sh reactiver [base-du-pc.db]
#       Retour arrière : remet en route les services du Pi tels qu'ils étaient avant l'export.
#       Avec un fichier en argument (copie de la base faite sur le PC), il remplace d'abord la base
#       du Pi par celle-ci (l'ancienne est gardée à côté, en .avant-retour-AAAAMMJJ-HHMM).
#       ⚠️ Arrêter PokéBot et cloudflared sur le PC AVANT (voir le guide, « Retour arrière »).
set -euo pipefail

APP_DIR="${POKEBOT_DIR:-$HOME/pokemon-bot}"
USB_DIR="${POKEBOT_USB_DIR:-/mnt/pokebot-sauvegardes}"
ETAT="$APP_DIR/.services-avant-migration"
# Services et timers du Pi qui font tourner le site, le tunnel, la sauvegarde et le reboot de 4h30
SERVICES="pokebot cloudflared pokebot-tunnel pokebot-tunnel-garde.timer pokebot-sauvegarde.timer pokebot-redemarrage.timer pokebot-verif"

cd "$APP_DIR" || { echo "❌ Dossier $APP_DIR introuvable"; exit 1; }
DB_REELLE="$(readlink -f "$APP_DIR/prices.db")"
# verifier-base.js : à côté de ce script (téléchargé dans /tmp), sinon celui du dépôt
VERIF="$(dirname "$(readlink -f "$0")")/verifier-base.js"
[ -f "$VERIF" ] || VERIF="$APP_DIR/deploy/verifier-base.js"
export POKEBOT_DIR="$APP_DIR" # la base est sur la clé USB depuis le 13/12 (lien)

exporter() {
  echo "📦 Export de PokéBot pour le PC (dossier $APP_DIR, base $DB_REELLE)"
  [ -f "$DB_REELLE" ] || { echo "❌ prices.db introuvable"; exit 1; }

  # Destination : la clé USB si elle est montée, sinon le dossier personnel (s'il y a la place)
  ls "$USB_DIR" >/dev/null 2>&1 || true # déclenche le montage automatique de la clé
  if mountpoint -q "$USB_DIR"; then DEST="$USB_DIR/migration"; else DEST="$HOME/migration-pc"; fi
  mkdir -p "$DEST"
  TAILLE_MO=$(( $(stat -c %s "$DB_REELLE") / 1048576 ))
  LIBRE_MO=$(( $(df -Pk "$DEST" | awk 'NR==2{print $4}') / 1024 ))
  BESOIN_MO=$(( TAILLE_MO * 2 + 100 ))
  echo "   Base : ${TAILLE_MO} Mo · place libre dans $DEST : ${LIBRE_MO} Mo (besoin ~${BESOIN_MO} Mo)"
  if [ "$LIBRE_MO" -lt "$BESOIN_MO" ]; then
    echo "❌ Pas assez de place dans $DEST. Branche la clé USB (ou libère de la place) et relance."; exit 1
  fi

  echo ""
  echo "⚠️  PokéBot et le tunnel vont être ARRÊTÉS sur le Pi (le site sera coupé jusqu'au démarrage"
  echo "   sur le PC, ~20 min) et ne redémarreront plus tout seuls. Les données ne sont pas touchées."
  read -r -p "Continuer ? [o/N] " rep
  [[ "$rep" =~ ^[oOyY] ]] || { echo "Rien n'a été fait."; exit 0; }

  # 1. Arrêt des services, en notant ceux qui étaient actifs (pour « reactiver »)
  if [ ! -f "$ETAT" ]; then
    : > "$ETAT"
    for s in $SERVICES; do
      if systemctl is-enabled "$s" >/dev/null 2>&1; then echo "$s" >> "$ETAT"; fi
    done
  fi
  echo "🛑 Arrêt : $(tr '\n' ' ' < "$ETAT")"
  for s in $SERVICES; do sudo systemctl disable --now "$s" >/dev/null 2>&1 || true; done
  for i in $(seq 1 30); do systemctl is-active --quiet pokebot || break; sleep 1; done
  if systemctl is-active --quiet pokebot; then echo "❌ PokéBot ne s'arrête pas : sudo systemctl kill pokebot, puis relance"; exit 1; fi
  echo "✅ PokéBot et le tunnel sont arrêtés sur le Pi"
  trap 'echo ""; echo "❌ Export interrompu (rien n est perdu). Pour remettre le Pi en route : bash $APP_DIR/deploy/migration-pi.sh reactiver"' ERR

  # 2. Copie des données
  STAMP="$(date +%Y%m%d-%H%M)"
  TRAV="$DEST/pokebot-migration-$STAMP"
  rm -rf "$TRAV"; mkdir -p "$TRAV"
  echo "💾 Copie de la base (2 à 5 min sur le Pi)…"
  node -e '
    const sqlite3 = require(process.argv[1] + "/node_modules/sqlite3");
    const [src, out] = process.argv.slice(2);
    const db = new sqlite3.Database(src, sqlite3.OPEN_READONLY, e => { if (e) { console.error(e.message); process.exit(1); } });
    db.configure("busyTimeout", 120000);
    db.run("VACUUM INTO ?", [out], e => { if (e) { console.error(e.message); process.exit(1); } db.close(); });
  ' "$APP_DIR" "$APP_DIR/prices.db" "$TRAV/prices.db"
  echo "🔎 Contrôle de la copie…"
  node "$VERIF" "$TRAV/prices.db"
  if [ -f "$APP_DIR/sessions.db" ]; then
    node -e '
      const sqlite3 = require(process.argv[1] + "/node_modules/sqlite3");
      const db = new sqlite3.Database(process.argv[2], sqlite3.OPEN_READONLY);
      db.run("VACUUM INTO ?", [process.argv[3]], e => { if (e) console.error("sessions.db :", e.message); db.close(); });
    ' "$APP_DIR" "$APP_DIR/sessions.db" "$TRAV/sessions.db" || true
  fi

  # Tout ce qui est à la racine du dossier et n'est pas sur GitHub (secrets, réglages, témoins),
  # sauf les bases (copiées ci-dessus), journaux, archives et anciennes copies
  NB=0
  while IFS= read -r f; do
    case "$f" in
      */*|prices.db*|sessions.db*|*.log|*.tar.gz|*.zip|*.tmp|tunnel.log|.services-avant-migration) continue ;;
    esac
    [ -f "$f" ] || continue
    cp -p "$f" "$TRAV/" && NB=$((NB + 1))
  done < <(git ls-files --others --exclude-standard --directory; git ls-files --others --ignored --exclude-standard --directory)
  for f in .env ebay-cookies.json; do [ -f "$TRAV/$f" ] || echo "⚠️  $f absent du Pi : à récupérer ailleurs (voir le guide)"; done

  cat > "$TRAV/MIGRATION-INFO.txt" <<INFO
Export du Pi : $(date '+%d/%m/%Y %H:%M')
Code du Pi : $(git log -1 --format='%h %s' | cut -c1-80)
$(node "$VERIF" "$TRAV/prices.db")
Fichiers joints : $NB (+ prices.db$( [ -f "$TRAV/sessions.db" ] && echo ', sessions.db'))
INFO

  sed 's/^/   /' "$TRAV/MIGRATION-INFO.txt"
  echo "🗜️  Archive…"
  ARCH="$DEST/pokebot-migration-$STAMP.tar.gz"
  tar -czf "$ARCH" -C "$TRAV" .
  gzip -t "$ARCH"
  rm -rf "$TRAV"
  sync
  IP="$(hostname -I | awk '{print $1}')"
  echo ""
  echo "✅ Export terminé : $ARCH ($(( $(stat -c %s "$ARCH") / 1048576 )) Mo)"
  echo ""
  echo "👉 Sur le PC portable, dans le terminal Debian :"
  echo "   scp $(whoami)@$IP:$ARCH ~/"
  echo "   bash ~/pokemon-bot/deploy/wsl/importer-donnees.sh ~/$(basename "$ARCH")"
  echo "   Une fois le site vérifié sur le PC, supprime l'archive de la clé (elle contient le .env) :"
  echo "   rm $ARCH"
  echo "   Retour arrière : bash $APP_DIR/deploy/migration-pi.sh reactiver"
}

reactiver() {
  local base="${1:-}"
  [ -f "$ETAT" ] || { echo "ℹ️  Aucun export noté sur ce Pi ($ETAT absent) : rien à réactiver."; exit 0; }
  echo "⚠️  Vérifie d'abord que PokéBot ET cloudflared sont arrêtés sur le PC (sinon bot Discord en double)."
  read -r -p "C'est fait, on remet le Pi en route ? [o/N] " rep
  [[ "$rep" =~ ^[oOyY] ]] || { echo "Rien n'a été fait."; exit 0; }
  if [ -n "$base" ]; then
    [ -f "$base" ] || { echo "❌ $base introuvable"; exit 1; }
    node "$VERIF" "$base"
    sudo systemctl stop pokebot 2>/dev/null || true
    local old="$DB_REELLE.avant-retour-$(date +%Y%m%d-%H%M)"
    mv "$DB_REELLE" "$old"
    rm -f "$DB_REELLE-wal" "$DB_REELLE-shm"
    cp "$base" "$DB_REELLE"
    sync
    echo "✅ Base du PC remise sur le Pi (ancienne gardée : $old)"
  fi
  for s in $(cat "$ETAT"); do sudo systemctl enable "$s" >/dev/null 2>&1 || true; done
  for s in $(cat "$ETAT"); do
    case "$s" in pokebot-verif) ;; *) sudo systemctl start "$s" || true ;; esac
  done
  rm -f "$ETAT"
  echo "⏳ Démarrage (jusqu'à 2 min sur un Pi 3)…"
  for i in $(seq 1 60); do curl -s -o /dev/null http://127.0.0.1:3333/ && break; sleep 2; done
  if curl -s -o /dev/null http://127.0.0.1:3333/; then echo "✅ Le Pi a repris le site (tunnel compris)."
  else echo "⚠️  Le site du Pi ne répond pas encore : journalctl -u pokebot -n 30"; fi
}

case "${1:-}" in
  exporter) exporter ;;
  reactiver) reactiver "${2:-}" ;;
  *) echo "Usage : bash $0 exporter | reactiver [base-du-pc.db]"; exit 1 ;;
esac
