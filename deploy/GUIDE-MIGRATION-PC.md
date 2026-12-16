# Passer PokéBot du Raspberry Pi au PC portable (Windows)

Le PC portable remplace le Pi : il fait tourner le site, le bot Discord, les tâches de fond, la sauvegarde de 5h30 et le tunnel Cloudflare (`https://pokebot.geekoclock.fr` ne change pas). Compte environ **1 h**, dont **20 min de coupure** du site.

## Faut-il rebrancher le Pi ?

**Oui, c'est fortement conseillé.** La base (`prices.db`, ~200 Mo) est sur la clé USB du Pi, et la dernière sauvegarde hors du Pi date au mieux de quelques jours. Avec le Pi allumé, on récupère **tout** jusqu'à la dernière minute, avec le `.env`, la session eBay et les réglages, en une seule commande.

- **Dès maintenant** : rebranche le Pi (alimentation + réseau). Laisse-le tourner jusqu'à demain : il continue d'enregistrer les ventes, et la sauvegarde de **5h30** sur la clé sert de filet s'il gèle cette nuit.
- **Demain** : prépare d'abord le PC (étapes 1 à 3, le site du Pi reste en ligne). L'export (étape 4) se fait **juste avant** de démarrer le PC : il arrête le Pi, copie tout, et aucune donnée n'est perdue.
- **Si le Pi ne démarre plus du tout** : la migration marche quand même, avec la dernière sauvegarde (voir « Plan B » à l'étape 4). Tu perds seulement ce qui s'est passé depuis cette sauvegarde.

**Règle d'or : jamais PokéBot sur deux machines en même temps** (bot Discord en double, et Cloudflare qui partagerait les visites entre les deux). Les scripts s'en chargent : l'export arrête le Pi et l'empêche de redémarrer tout seul.

---

## Étape 1 — Préparer Windows (10 min, sur le PC portable)

1. Fais les mises à jour Windows et redémarre une fois (pour ne pas être coupé au milieu).
2. Branche le PC sur secteur. Si possible en **câble réseau** (plus stable que le Wi-Fi).
3. Si le fabricant propose une **limite de charge de la batterie** (souvent 80 %, dans l'appli Lenovo Vantage, MyASUS, Dell Power Manager…), active-la : la batterie vivra bien plus longtemps branchée en permanence.
4. Ouvre **PowerShell en administrateur** (menu Démarrer, tape `PowerShell`, clic droit > *Exécuter en tant qu'administrateur*) et installe Node.js, Git et cloudflared :

```
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Git.Git -e
winget install --id Cloudflare.cloudflared -e
```

5. **Ferme PowerShell et rouvre-le en administrateur** (pour que Windows trouve les nouveaux programmes). Vérifie : `node -v` (22 ou plus), `git --version`, `cloudflared --version`.

## Étape 2 — Récupérer le code (2 min)

Toujours dans PowerShell administrateur :

```
git clone https://github.com/GeekOclock7/pokebot.git C:\pokebot
cd C:\pokebot
```

Le dossier doit être `C:\pokebot` (court, sans espace, et **surtout pas dans OneDrive**, qui abîme une base ouverte).

## Étape 3 — Installer (10 min, le site du Pi reste en ligne)

```
powershell -ExecutionPolicy Bypass -File deploy\windows\installer-windows.ps1
```

Le script installe les modules npm et vérifie `sqlite3` et `sharp` (il répare tout seul le piège npm 12 vu sur le Pi), règle l'alimentation (**jamais de veille**, ni sur secteur ni sur batterie, **rien quand on ferme le capot**), ouvre le port 3333 sur le réseau de la maison, et crée deux tâches planifiées : **PokeBot** (démarre avec Windows, sans ouvrir de session, relancé en cas de plantage) et **PokeBot - sauvegarde** (5h30). Comme les données ne sont pas encore là, il finit par « PokeBot n'est PAS démarré » : c'est normal.

## Étape 4 — Copier les données du Pi (15 min, coupure du site)

**4a. Sur le Pi** (depuis PowerShell : `ssh geekoclock@pokebot.local`, ou `ssh geekoclock@192.168.1.128`) :

```
curl -fsSL https://raw.githubusercontent.com/GeekOclock7/pokebot/main/deploy/migration-pi.sh -o /tmp/migration-pi.sh
curl -fsSL https://raw.githubusercontent.com/GeekOclock7/pokebot/main/deploy/verifier-base.js -o /tmp/verifier-base.js
bash /tmp/migration-pi.sh exporter
```

Réponds `o`. Le script arrête PokéBot et le tunnel sur le Pi (sans rien effacer), copie la base proprement et la contrôle, ajoute tout ce qui n'est pas sur GitHub (`.env`, `ebay-cookies.json`, sessions de connexion, `tracking.json`, `config.json`, `tasks.json`, fichiers témoins), et range tout dans **une archive sur la clé USB**. À la fin, il affiche la commande exacte à lancer sur le PC. Tape `exit` pour quitter le Pi.

**4b. Sur le PC** (PowerShell administrateur), copie l'archive (remplace le nom par celui affiché) :

```
mkdir C:\pokebot-import
scp geekoclock@pokebot.local:/mnt/pokebot-sauvegardes/migration/pokebot-migration-AAAAMMJJ-HHMM.tar.gz C:\pokebot-import\
```

**4c. Importer :**

```
cd C:\pokebot
powershell -ExecutionPolicy Bypass -File deploy\windows\importer-donnees.ps1 -Source C:\pokebot-import\pokebot-migration-AAAAMMJJ-HHMM.tar.gz
```

Il doit afficher `OK : base intacte : … ventes, … annonces suivies` et rien dans « manque ».

### Plan B : le Pi ne démarre plus

Prends la sauvegarde la plus récente parmi :
- la **clé USB du Pi**, branchée sur le PC portable : dossier `pokebot\AAAA-MM-JJ` (le plus récent) ;
- l'**ancien PC** : `F:\Bot pokemon\sauvegardes-pi\` (dossier le plus récent).

Puis : `powershell -ExecutionPolicy Bypass -File deploy\windows\importer-donnees.ps1 -Source E:\pokebot\AAAA-MM-JJ` (adapte le chemin). Les sauvegardes ne contiennent pas les secrets : copie à la main dans `C:\pokebot\` le **`.env`** et **`ebay-cookies.json`** de l'ancien PC (`F:\Bot pokemon\pokemon-bot-TOUT\pokemon-bot-TOUT\pokemon-bot\`). Le script te dit ce qui manque. Une fois le Pi réparé, il ne doit plus lancer PokéBot : `sudo systemctl disable --now pokebot cloudflared`.

## Étape 5 — Démarrer PokeBot sur le PC (2 min)

Relance l'installation : maintenant que les données sont là, elle ajoute le réglage des sauvegardes au `.env` et démarre le site.

```
powershell -ExecutionPolicy Bypass -File deploy\windows\installer-windows.ps1
```

Les sauvegardes de 5h30 vont dans ton dossier **OneDrive\PokeBot-sauvegardes** s'il existe (copie hors du PC, automatique), sinon dans `C:\PokeBot-sauvegardes`. Pour choisir une clé USB : ajoute `-DossierSauvegarde E:\PokeBot`.

Ouvre http://127.0.0.1:3333 dans le navigateur du PC : tu dois retrouver tes données (en principe déjà connecté).

## Étape 6 — Remettre l'accès depuis internet (5 min)

Le Pi passait par un **tunnel Cloudflare nommé** (pas de port ouvert sur la box). On branche le même tunnel sur le PC, donc l'adresse ne change pas.

1. Va sur **dash.cloudflare.com** > **Zero Trust** > **Networks** > **Tunnels** > tunnel **pokebot** > **Configure**.
2. Dans « Install and run a connector », choisis **Windows** et copie la commande `cloudflared.exe service install …` (elle contient ton jeton : ne la partage pas).
3. Colle-la dans PowerShell administrateur. Le connecteur du PC apparaît en **Healthy** ; celui du Pi est « Down » (normal, il est arrêté). Rien d'autre à changer : l'adresse publique pointe toujours vers `localhost:3333`.

Si tu ne trouves pas la commande : sur le Pi, le jeton est dans `/etc/systemd/system/cloudflared.service` (ligne `--token`). À recopier seulement dans la commande `cloudflared.exe service install <jeton>`, nulle part ailleurs.

## Étape 7 — Vérifier (10 min)

```
powershell -ExecutionPolicy Bypass -File deploy\windows\pokebot.ps1 etat
node deploy\verifier-site.js
```

- `etat` : « PokeBot tourne », « Site local : répond », tunnel `Running`.
- `verifier-site.js` doit finir par ✅ (il contrôle le site en local **et** via `https://pokebot.geekoclock.fr`, et le bot Discord).
- Depuis ton **téléphone en 4G** : `https://pokebot.geekoclock.fr` s'ouvre.
- Sur Discord : `/cote` répond. Dans le site : Réglages > **Santé des tâches** (tâches OK, quota eBay).
- **Test du redémarrage** : redémarre Windows **sans ouvrir de session**, attends 2 min, puis ouvre le site depuis le téléphone. S'il répond, le démarrage automatique marche.
  - S'il ne répond pas : rouvre une session, puis `powershell -ExecutionPolicy Bypass -File deploy\windows\installer-windows.ps1 -Session` (PokeBot démarre à l'ouverture de session) et active la **connexion automatique** de Windows (`netplwiz`, ou Paramètres > Comptes > Options de connexion), pour que la session s'ouvre seule après une coupure.
- Le lendemain : `pokebot.ps1 etat` doit montrer une sauvegarde faite à 5h30.

## Étape 8 — Ranger l'ancien PC et le Pi

- **Ancien PC** (`F:\Bot pokemon`) : désactive la sauvegarde qui allait chercher la base sur le Pi, sinon elle échouera toutes les 6 h et préviendra sur Discord. PowerShell administrateur : `Disable-ScheduledTask -TaskName "PokeBot - sauvegarde Pi"`. Et ne lance plus jamais `server.js` sur l'ancien PC.
- **Pi** : garde-le éteint mais intact **quelques jours** (c'est le retour arrière). Ensuite, la clé USB peut servir aux sauvegardes du PC portable (`-DossierSauvegarde E:\PokeBot`).

---

## Au quotidien sur le PC

Toutes les commandes se lancent depuis `C:\pokebot` :

| Pour… | Commande |
|---|---|
| savoir si tout tourne | `powershell -ExecutionPolicy Bypass -File deploy\windows\pokebot.ps1 etat` |
| voir le journal en direct | `… pokebot.ps1 journal` (Ctrl+C pour quitter). Fichiers dans `C:\pokebot\logs\` (14 jours) |
| redémarrer / arrêter / démarrer | `… pokebot.ps1 redemarrer` / `arreter` / `demarrer` (le bouton Redémarrer du site marche aussi) |
| sauvegarder tout de suite | `… pokebot.ps1 sauvegarder` |
| **mettre à jour depuis GitHub** | `powershell -ExecutionPolicy Bypass -File deploy\windows\mettre-a-jour.ps1` (remplace `mettre-a-jour.sh`) |

- La session eBay expire ? Le PC a un écran : `node login-ebay.js` dans `C:\pokebot`, connecte-toi, puis `pokebot.ps1 redemarrer`.
- Windows redémarre seul après une mise à jour : PokeBot repart tout seul (tâche « au démarrage »).
- Les secrets restent dans `C:\pokebot\.env` (jamais sur GitHub).
- Claude peut désormais travailler directement sur le PC portable (Remote Control sur `C:\pokebot`), sans passer par SSH.

## Retour arrière (si le PC pose problème)

1. Sur le PC portable, PowerShell administrateur :
   ```
   cd C:\pokebot
   powershell -ExecutionPolicy Bypass -File deploy\windows\pokebot.ps1 arreter
   Disable-ScheduledTask -TaskName "PokeBot"
   Stop-Service cloudflared
   Set-Service cloudflared -StartupType Disabled
   ```
2. Pour garder les données accumulées sur le PC (sinon passe au 3) : `node deploy\sauvegarde-db.js C:\pokebot-retour.db` puis `scp C:\pokebot-retour.db geekoclock@pokebot.local:~/base-du-pc.db`.
3. Sur le Pi (`ssh geekoclock@pokebot.local`) :
   `bash /tmp/migration-pi.sh reactiver` (ou `bash /tmp/migration-pi.sh reactiver ~/base-du-pc.db` pour reprendre la base du PC). Si `/tmp/migration-pi.sh` a disparu (redémarrage), refais les deux `curl` de l'étape 4a.

Le Pi repart exactement comme avant l'export (site, tunnel, sauvegarde 5h30, reboot 4h30). Pour revenir ensuite au PC : refaire l'étape 4 puis `Enable-ScheduledTask -TaskName "PokeBot"`, `Set-Service cloudflared -StartupType Automatic`, `Start-Service cloudflared`, `pokebot.ps1 demarrer`.

## Ce qui change par rapport au Pi

| Sur le Pi | Sur le PC |
|---|---|
| service systemd `pokebot` | tâche planifiée **PokeBot** + `deploy\windows\superviseur.js` (relance, journal, vérification après démarrage) |
| `journalctl -u pokebot -f` | `pokebot.ps1 journal` |
| `sudo systemctl restart pokebot` | `pokebot.ps1 redemarrer` |
| `bash deploy/mettre-a-jour.sh` | `deploy\windows\mettre-a-jour.ps1` |
| timer 5h30 → clé USB `/mnt/pokebot-sauvegardes` | tâche **PokeBot - sauvegarde** 5h30 → dossier `POKEBOT_USB_DIR` du `.env` (même script, même rotation) |
| reboot quotidien 4h30 | supprimé (inutile sur un PC ; l'entretien nocturne de la base continue) |
| service `cloudflared` (Linux) | service `cloudflared` (Windows), même tunnel |
| Chromium du système | Chrome téléchargé par Puppeteer (ou Chrome/Edge du PC) |
| limites mémoire (384 Mo) | pas de limite (le PC a largement la place) |
