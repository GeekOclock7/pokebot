# Sauvegardes de la base PokéBot

Deux copies de `prices.db` (+ `tracking.json`, `tasks.json`, `config.json`) :

| Où | Quand | Gardées | Protège d'une SD morte ? |
|---|---|---|---|
| Clé USB sur le Pi (`/mnt/pokebot-sauvegardes/pokebot/AAAA-MM-JJ/`) | chaque jour à 5h30 | 1/jour sur 14 j, 1/semaine sur 12 sem., 1/mois sur 12 mois | oui, sans le PC |
| PC (`DOSSIER_SAUVEGARDES_PC\`) | toutes les 6 h quand le PC est allumé | tout sur 7 j, 1/jour sur 30 j, 1/semaine sur 26 sem., 1/mois sur 12 mois | oui |

Si aucune copie hors carte SD (clé ou PC) n'a eu lieu depuis 48 h, le bot prévient sur Discord (une fois par jour). État lisible à tout moment : `cat ~/pokemon-bot/sauvegarde-etat.json`.

Plus de copie sur la carte SD elle-même depuis le 4 déc. 2026 (2 × 150 Mo sur une carte de 8 Go pleine, et inutile en cas de carte morte). Les anciennes copies de `~/pokemon-bot/sauvegardes/` sont supprimées automatiquement dès que la clé USB a une copie de moins de 48 h. Si la carte SD se remplit : `bash ~/pokemon-bot/deploy/liberer-place.sh` (le bot prévient sur Discord sous 300 Mo libres).

## Installer la clé USB (une fois)

1. Une clé USB quelconque (1 Go suffit pour un an), formatée en FAT32 ou exFAT sur le PC.
2. Branche-la sur le Pi, puis : `ssh TONUSER@pokebot.local` et
   `cd ~/pokemon-bot && bash deploy/installer-sauvegarde.sh`
3. Le script monte la clé (sans la formater), programme la copie de 5h30 et fait une première copie.

Sans clé : `bash deploy/installer-sauvegarde.sh sans-cle` installe seulement le contrôle quotidien (alerte si le PC n'a rien copié depuis 48 h).

## Restaurer (nouvelle carte SD, ou base abîmée)

1. Arrêter le site : `sudo systemctl stop pokebot`
2. Récupérer la copie voulue :
   - depuis la clé : `gunzip -c /mnt/pokebot-sauvegardes/pokebot/AAAA-MM-JJ/prices.db.gz > ~/pokemon-bot/prices.db`
   - depuis le PC : prendre `prices.db` (ou décompresser `prices.db.gz` avec 7-Zip) dans `DOSSIER_SAUVEGARDES_PC\…`, puis l'envoyer avec scp dans `~/pokemon-bot/`.
3. Supprimer les fichiers de journal de l'ancienne base : `rm -f ~/pokemon-bot/prices.db-wal ~/pokemon-bot/prices.db-shm`
4. Remettre `tracking.json` / `tasks.json` / `config.json` du même dossier si besoin.
5. Relancer : `sudo systemctl start pokebot`

Sur une carte SD neuve : refaire d'abord l'installation (GUIDE-RASPBERRY.md), puis les étapes ci-dessus, puis `bash deploy/installer-sauvegarde.sh` (la clé garde ses anciennes copies).
