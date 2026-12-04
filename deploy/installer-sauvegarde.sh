#!/usr/bin/env bash
# ── Sauvegarde quotidienne de la base sur une clé USB (à lancer une fois) ──
#   cd ~/pokemon-bot && bash deploy/installer-sauvegarde.sh            (clé détectée seule)
#   cd ~/pokemon-bot && bash deploy/installer-sauvegarde.sh /dev/sda1  (si plusieurs partitions)
#   cd ~/pokemon-bot && bash deploy/installer-sauvegarde.sh sans-cle   (timer seul, sans clé)
# - Monte la clé USB (FAT32, exFAT ou ext4, AUCUN formatage) sur /mnt/pokebot-sauvegardes,
#   à la demande (démontée après 2 min sans usage : protège la clé des coupures de
#   courant), sans bloquer le Pi si elle est débranchée (nofail).
# - Programme deploy/sauvegarde-quotidienne.js chaque jour à 5h30 (après le redémarrage
#   de 4h30 et l'entretien de la base de ~4h50), en priorité basse.
# - Fait une première copie tout de suite et affiche le résultat.
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_USER="$(whoami)"
MNT=/mnt/pokebot-sauvegardes
ARG="${1:-}"

if [ "$ARG" != "sans-cle" ]; then
  if [ -n "$ARG" ]; then
    PART="$ARG"
  else
    # Partitions des disques USB (la carte SD est mmcblk0, jamais concernée)
    mapfile -t PARTS < <(lsblk -rpno NAME,TYPE,TRAN | awk '$2=="disk" && $3=="usb"{print $1}' \
      | while read -r d; do lsblk -rpno NAME,TYPE,FSTYPE "$d" | awk '$2=="part" && $3!=""{print $1}'; done)
    if [ "${#PARTS[@]}" -eq 0 ]; then
      echo "❌ Aucune clé USB trouvée. Branche-la puis relance ce script."
      echo "   (ou « bash deploy/installer-sauvegarde.sh sans-cle » pour n'installer que le contrôle quotidien)"
      exit 1
    fi
    if [ "${#PARTS[@]}" -gt 1 ]; then
      echo "Plusieurs partitions USB trouvées :"
      lsblk -po NAME,FSTYPE,SIZE,LABEL "${PARTS[@]}"
      echo "Relance avec celle à utiliser, par ex. : bash deploy/installer-sauvegarde.sh ${PARTS[0]}"
      exit 1
    fi
    PART="${PARTS[0]}"
  fi
  case "$PART" in /dev/mmcblk*) echo "❌ $PART est la carte SD, pas une clé USB."; exit 1;; esac
  FSTYPE="$(lsblk -no FSTYPE "$PART" | head -1)"
  UUID="$(lsblk -no UUID "$PART" | head -1)"
  [ -n "$UUID" ] || { echo "❌ $PART n'a pas d'identifiant (UUID) : est-elle formatée ?"; exit 1; }
  UID_N="$(id -u)"; GID_N="$(id -g)"
  case "$FSTYPE" in
    vfat)  OPTS="defaults,flush,nofail,noatime,x-systemd.automount,x-systemd.idle-timeout=2min,x-systemd.device-timeout=10s,uid=$UID_N,gid=$GID_N,umask=022" ;;
    exfat) OPTS="defaults,nofail,noatime,x-systemd.automount,x-systemd.idle-timeout=2min,x-systemd.device-timeout=10s,uid=$UID_N,gid=$GID_N,umask=022" ;;
    ext4)  OPTS="defaults,nofail,noatime,x-systemd.automount,x-systemd.idle-timeout=2min,x-systemd.device-timeout=10s" ;;
    *) echo "❌ Format « $FSTYPE » non géré. Formate la clé en FAT32 ou exFAT sur le PC (ça efface la clé), puis relance."; exit 1 ;;
  esac
  echo "🔌 Clé : $PART ($FSTYPE, $(lsblk -no SIZE "$PART" | head -1), UUID $UUID) → $MNT"
  sudo mkdir -p "$MNT"
  # Une seule ligne PokéBot dans /etc/fstab (on remplace l'ancienne si on change de clé)
  # Rejouable sans risque : copie d'origine faite une seule fois, fichier remplacé d'un coup
  # (fichier complet écrit à côté puis renommé : une coupure de courant ne le laisse
  # jamais à moitié écrit).
  if [ ! -s /etc/fstab ]; then
    if [ -s /etc/fstab.avant-pokebot-sauvegarde ]; then
      echo "⚠️ /etc/fstab absent ou vide : remis depuis /etc/fstab.avant-pokebot-sauvegarde"
      sudo cp /etc/fstab.avant-pokebot-sauvegarde /etc/fstab.pokebot-tmp
      sudo mv /etc/fstab.pokebot-tmp /etc/fstab
    else
      echo "❌ /etc/fstab est absent ou vide et aucune copie n'existe. Ne redémarre pas le Pi et préviens Claude."
      exit 1
    fi
  fi
  # (une copie vide, laissée par une coupure pendant la copie, est refaite)
  [ -s /etc/fstab.avant-pokebot-sauvegarde ] || sudo cp /etc/fstab /etc/fstab.avant-pokebot-sauvegarde
  TMP_FSTAB="$(mktemp)"
  grep -v " $MNT " /etc/fstab > "$TMP_FSTAB" || true
  echo "UUID=$UUID $MNT $FSTYPE $OPTS 0 0" >> "$TMP_FSTAB"
  grep -q '[[:space:]]/[[:space:]]' "$TMP_FSTAB" || { echo "❌ Nouveau /etc/fstab incohérent (pas de ligne pour /), rien changé."; rm -f "$TMP_FSTAB"; exit 1; }
  sudo cp "$TMP_FSTAB" /etc/fstab.pokebot-tmp && sudo chmod 644 /etc/fstab.pokebot-tmp
  sudo mv /etc/fstab.pokebot-tmp /etc/fstab
  rm -f "$TMP_FSTAB"
  sync
  sudo systemctl daemon-reload
  # Si la clé était déjà montée ailleurs (ex. /media/...), on la démonte d'abord
  CUR="$(findmnt -rno TARGET "$PART" || true)"
  if [ -n "$CUR" ] && [ "$CUR" != "$MNT" ]; then sudo umount "$CUR"; fi
  sudo systemctl start "$(systemd-escape -p --suffix=automount "$MNT")"
  ls "$MNT" >/dev/null  # déclenche le montage
  findmnt -rno FSTYPE "$MNT" | grep -qv autofs || { echo "❌ La clé ne se monte pas (voir : journalctl -b | grep -i mount)."; exit 1; }
  [ "$FSTYPE" = "ext4" ] && sudo chown "$APP_USER:$APP_USER" "$MNT"
  touch "$MNT/.test-ecriture" && rm "$MNT/.test-ecriture" || { echo "❌ Impossible d'écrire sur la clé."; exit 1; }
  df -h "$MNT" | tail -1
fi

echo "⏰ Sauvegarde quotidienne à 5h30…"
printf '[Unit]\nDescription=Sauvegarde quotidienne de la base PokéBot (clé USB + contrôle)\nAfter=local-fs.target network-online.target\n\n[Service]\nType=oneshot\nUser=%s\nWorkingDirectory=%s\nExecStart=/usr/bin/node %s/deploy/sauvegarde-quotidienne.js\nNice=19\nIOSchedulingClass=idle\nMemoryMax=200M\nTimeoutStartSec=30min\n' \
  "$APP_USER" "$APP_DIR" "$APP_DIR" | sudo tee /etc/systemd/system/pokebot-sauvegarde.service >/dev/null
printf '[Unit]\nDescription=Sauvegarde quotidienne de la base PokéBot à 5h30\n\n[Timer]\nOnCalendar=*-*-* 05:30:00\nPersistent=false\n\n[Install]\nWantedBy=timers.target\n' \
  | sudo tee /etc/systemd/system/pokebot-sauvegarde.timer >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now pokebot-sauvegarde.timer

echo "💾 Première sauvegarde (1 à 3 min sur le Pi 3)…"
sudo systemctl start pokebot-sauvegarde.service || true
journalctl -u pokebot-sauvegarde -n 6 --no-pager -o cat || true
systemctl list-timers pokebot-sauvegarde.timer --no-pager | head -2
echo "✅ Terminé. État : cat $APP_DIR/sauvegarde-etat.json"
