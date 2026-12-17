# Passer PokéBot du Raspberry Pi au PC portable (Debian dans Windows)

Le PC portable remplace le Pi. PokéBot tourne dans **Debian**, un Linux installé *à l'intérieur* de Windows grâce à **WSL** (« sous-système Windows pour Linux »). C'est presque le même système que sur le Pi : mêmes commandes, mêmes services, même mise à jour. Windows reste libre pour tes autres projets : Debian est limitée en mémoire et en processeur.

Le site, le bot Discord, les tâches de fond, la sauvegarde de 5h30 et le tunnel Cloudflare passent sur le PC. L'adresse `https://pokebot.geekoclock.fr` ne change pas.

Compte environ **1 h 30**, dont **20 min de coupure** du site.

## Avant de commencer : les mots à connaître

- **PowerShell (admin)** : la fenêtre de commandes de Windows. Pour l'ouvrir : menu Démarrer, tape `PowerShell`, **clic droit > Exécuter en tant qu'administrateur**, puis « Oui ».
- **Le terminal Debian** : la fenêtre de commandes de Linux. Pour l'ouvrir : menu Démarrer, tape `Debian`, clique dessus. L'invite ressemble à `geekoclock@NOM-DU-PC:~$`.
- **Coller une commande** : copie-la ici, puis dans la fenêtre fais **clic droit** (ou Ctrl+Maj+V dans Debian), puis **Entrée**.
- **Mot de passe dans Debian** : quand tu le tapes, **rien ne s'affiche** (ni étoiles, ni points). C'est normal : tape-le puis Entrée.
- Chaque étape dit **où** taper : 🪟 = PowerShell (admin), 🐧 = terminal Debian, 🍓 = sur le Pi (connexion `ssh`).

## Faut-il rebrancher le Pi ?

**Oui, mais seulement le jour J, pendant l'étape 6** (environ 15 minutes). La base à jour est sur la clé USB du Pi. Avec le Pi allumé, une seule commande récupère **tout** : la base, le `.env` (mots de passe et clés), la session eBay et les réglages.

- **S'il plante pendant l'export**, ce n'est pas grave : l'export ne fait que lire la base, il ne modifie rien sur le Pi. Débranche-le 10 secondes, rebranche, attends 2 minutes et relance la même commande.
- **S'il ne démarre plus du tout**, va au « Plan B » de l'étape 6 : on récupère la base sur la clé USB elle-même.

**Règle d'or : jamais PokéBot sur deux machines en même temps** (bot Discord en double, visites partagées au hasard entre les deux). L'export arrête le Pi et l'empêche de redémarrer tout seul.

---

## Étape 1 — Préparer le PC (10 min)

1. Fais les **mises à jour Windows** (Paramètres > Windows Update) et redémarre une fois.
2. Branche le PC sur **secteur**, si possible en **câble réseau** (plus stable que le Wi-Fi).
3. Si le fabricant propose une **limite de charge de la batterie** (souvent 80 %, dans Lenovo Vantage, MyASUS, Dell Power Manager…), active-la : la batterie vivra bien plus longtemps branchée en permanence.

## Étape 2 — Installer Debian (15 min, un redémarrage)

🪟 Dans PowerShell (admin) :

```
wsl --install -d Debian
```

- Si on te demande de **redémarrer le PC**, fais-le. Après le redémarrage, la fenêtre Debian s'ouvre seule (sinon : menu Démarrer > Debian).
- Debian demande un **nom d'utilisateur** : tape `geekoclock`. Puis un **mot de passe** (deux fois, rien ne s'affiche) : choisis-en un et **note-le**, il servira à chaque `sudo`.
- Quand tu vois `geekoclock@…:~$`, Debian est prête.

> Si Windows dit que la **virtualisation** n'est pas activée : il faut l'activer dans le BIOS du PC (souvent « Intel VT-x » ou « AMD SVM »). Écris-moi, je t'explique pour ton modèle.

## Étape 3 — Régler Windows pour PokéBot (2 min)

🪟 Dans PowerShell (admin), colle ces deux lignes :

```
irm https://raw.githubusercontent.com/GeekOclock7/pokebot/main/deploy/wsl/preparer-windows.ps1 -OutFile $env:TEMP\preparer-windows.ps1
powershell -ExecutionPolicy Bypass -File $env:TEMP\preparer-windows.ps1
```

Ce script :
- **limite Debian** en mémoire et en processeurs selon ton PC (ex. 4 Go sur un PC de 16 Go), pour que tes autres projets Windows tournent normalement à côté. Les réglages sont dans le fichier `C:\Users\TON-NOM\.wslconfig` ;
- empêche Windows d'**arrêter Debian** quand personne ne s'en sert ;
- active **systemd** dans Debian (ce qui démarre les services tout seuls, comme sur le Pi) ;
- coupe la **mise en veille** (secteur et batterie) et rend la **fermeture du capot** sans effet ;
- ouvre le port 3333 pour la maison (`http://NOM-DU-PC:3333` depuis ton téléphone en Wi-Fi) ;
- crée la tâche **PokeBot WSL**, qui allume Debian (donc PokéBot) **au démarrage de Windows, sans ouvrir de session**.

Il finit par « Terminé ».

## Étape 4 — Récupérer le code (2 min)

🐧 Rouvre Debian (menu Démarrer > Debian) et colle :

```
sudo apt update && sudo apt install -y git
git clone https://github.com/GeekOclock7/pokebot.git ~/pokemon-bot
```

(`sudo` demande ton mot de passe Debian.) Le code est maintenant dans `~/pokemon-bot`, **le même dossier que sur le Pi**.

## Étape 5 — Installer PokéBot (10-15 min, le site du Pi reste en ligne)

🐧 Dans Debian :

```
bash ~/pokemon-bot/deploy/wsl/installer-wsl.sh
```

Il installe Node.js 24, Chromium, cloudflared et les modules (avec la vérification du piège npm/sqlite3 vu sur le Pi), vérifie que **Chromium démarre avec son bac à sable**, et crée les services comme sur le Pi : `pokebot`, `pokebot-verif` et la sauvegarde de **5h30**.

Comme les données ne sont pas encore là, il finit par **« PokéBot n'est PAS démarré »** : c'est normal.

> S'il dit « systemd vient d'être activé » : ferme Debian, tape 🪟 `wsl --shutdown` dans PowerShell, rouvre Debian et relance la même commande.

## Étape 6 — Copier les données du Pi (15 min, coupure du site)

**6a. 🍓 Rebranche le Pi**, attends 2 minutes. 🪟 Dans PowerShell (pas besoin d'admin cette fois), connecte-toi :

```
ssh geekoclock@pokebot.local
```

(si ça ne répond pas : `ssh geekoclock@192.168.1.128`). Tape le mot de passe du Pi. 🍓 Puis colle :

```
curl -fsSL https://raw.githubusercontent.com/GeekOclock7/pokebot/main/deploy/migration-pi.sh -o /tmp/migration-pi.sh
curl -fsSL https://raw.githubusercontent.com/GeekOclock7/pokebot/main/deploy/verifier-base.js -o /tmp/verifier-base.js
bash /tmp/migration-pi.sh exporter
```

Réponds `o`. Le script arrête PokéBot et le tunnel sur le Pi (sans rien effacer), copie la base et la **contrôle**, ajoute tout ce qui n'est pas sur GitHub (`.env`, session eBay, connexions, réglages), et range tout dans **une archive sur la clé USB**. À la fin, il affiche **les deux commandes exactes** à lancer sur le PC. **Laisse cette fenêtre ouverte.**

**6b. 🐧 Dans Debian**, colle la première commande affichée par le Pi (elle ressemble à ceci, avec l'adresse et la date du jour) :

```
scp geekoclock@192.168.1.128:/mnt/pokebot-sauvegardes/migration/pokebot-migration-AAAAMMJJ-HHMM.tar.gz ~/
```

Réponds `yes` à la première question, puis le mot de passe **du Pi**.

**6c. 🐧 Importe**, avec la deuxième commande affichée :

```
bash ~/pokemon-bot/deploy/wsl/importer-donnees.sh ~/pokebot-migration-AAAAMMJJ-HHMM.tar.gz
```

Il doit afficher `OK : base intacte : … ventes, … annonces suivies` et ne rien signaler comme manquant. Il propose ensuite de **supprimer l'archive du PC** (elle contient tes mots de passe) : réponds `o`.

### Plan B : le Pi ne démarre plus

1. Éteins le Pi, retire sa **clé USB** et branche-la sur le PC portable. Note sa lettre dans l'Explorateur (ex. `E:`).
2. 🐧 Rends-la visible dans Debian (remplace `e` et `E:` par la lettre) :
   ```
   sudo mkdir -p /mnt/e && sudo mount -t drvfs E: /mnt/e
   ls /mnt/e
   ```
3. **Si tu vois `prices.db`** (la base active, à jour jusqu'au dernier arrêt du Pi), écris-moi avant d'aller plus loin : il faut la copier avec précaution, je te guide.
   **Sinon**, prends la dernière sauvegarde : `ls /mnt/e/pokebot/`, puis :
   ```
   bash ~/pokemon-bot/deploy/wsl/importer-donnees.sh /mnt/e/pokebot/AAAA-MM-JJ
   ```
4. Les sauvegardes ne contiennent pas les secrets. Copie à la main le **`.env`** et **`ebay-cookies.json`** de l'ancien PC (`F:\Bot pokemon\pokemon-bot-TOUT\pokemon-bot-TOUT\pokemon-bot\`) dans Debian : dans l'Explorateur Windows, ouvre `\\wsl$\Debian\home\geekoclock\pokemon-bot` et colle-les dedans. Le script te dit ce qui manque.
5. Une fois le Pi réparé, il ne doit plus lancer PokéBot : `sudo systemctl disable --now pokebot cloudflared`.

## Étape 7 — Démarrer PokéBot (2 min)

🐧 Relance l'installation : maintenant que les données sont là, elle règle les sauvegardes et démarre le site.

```
bash ~/pokemon-bot/deploy/wsl/installer-wsl.sh
```

- Les sauvegardes de 5h30 vont dans ton dossier **OneDrive\PokeBot-sauvegardes** s'il existe (copie hors du PC, automatique), sinon dans `C:\PokeBot-sauvegardes`.
- Ouvre **http://localhost:3333** dans le navigateur de Windows : tu dois retrouver tes données (en principe déjà connecté).

## Étape 8 — Remettre l'accès depuis internet (5 min)

Le Pi passait par un **tunnel Cloudflare** (aucun port ouvert sur la box). On branche le même tunnel sur le PC, donc l'adresse ne change pas.

1. Sur **dash.cloudflare.com** : **Zero Trust** > **Networks** > **Tunnels** > tunnel **pokebot** > **Configure** (ou « Edit »).
2. Dans « Install and run a connector », choisis **Debian** et **64-bit**. Copie **seulement la dernière commande**, celle qui commence par `sudo cloudflared service install` (elle contient ton jeton : ne la partage avec personne).
3. 🐧 Colle-la dans Debian. Après quelques secondes, le connecteur du PC apparaît **Healthy** ; celui du Pi est « Down » (normal, il est arrêté). Rien d'autre à changer.

Si tu ne trouves pas la commande : 🍓 sur le Pi, `grep -o 'eyJ[A-Za-z0-9_=-]*' /etc/systemd/system/cloudflared.service` affiche le jeton. 🐧 Dans Debian : `sudo cloudflared service install LE-JETON`. Ne le recopie nulle part ailleurs.

## Étape 9 — Vérifier (10 min)

🐧 Dans Debian :

```
systemctl is-active pokebot cloudflared pokebot-sauvegarde.timer
node ~/pokemon-bot/deploy/verifier-site.js
```

- La première commande doit afficher trois fois `active`.
- La seconde doit finir par ✅ : elle contrôle le site en local **et** via `https://pokebot.geekoclock.fr`, ainsi que le bot Discord.
- Depuis ton **téléphone en 4G** (Wi-Fi coupé) : `https://pokebot.geekoclock.fr` s'ouvre.
- Sur Discord, `/cote` répond. Dans le site, Réglages > **Santé des tâches** : les tâches sont OK.
- **Test du démarrage automatique** : redémarre Windows **sans ouvrir de session** (reste sur l'écran de connexion), attends 3 minutes, puis ouvre le site depuis le téléphone en 4G. S'il répond, c'est bon.
  - S'il ne répond pas : ouvre ta session, puis 🪟 `powershell -ExecutionPolicy Bypass -File $env:TEMP\preparer-windows.ps1 -Session` (Debian démarre alors à l'ouverture de session). Active aussi la **connexion automatique** de Windows, pour que la session s'ouvre seule après une coupure : touche Windows + R, tape `netplwiz`, décoche « Les utilisateurs doivent entrer un nom d'utilisateur et un mot de passe ». Si la case n'existe pas : Paramètres > Comptes > Options de connexion, désactive « Pour une sécurité renforcée, autoriser uniquement Windows Hello… », puis réessaie.
- **Le lendemain** : 🐧 `cat ~/pokemon-bot/sauvegarde-etat.json` doit montrer une copie faite à 5h30.

## Étape 10 — Ranger le Pi et l'ancien PC

- 🍓 Sur le Pi (fenêtre de l'étape 6, ou `ssh geekoclock@pokebot.local`) : **supprime l'archive** de la clé (elle contient le `.env`), puis éteins le Pi proprement :
  ```
  rm /mnt/pokebot-sauvegardes/migration/pokebot-migration-*.tar.gz
  sudo poweroff
  ```
  Garde le Pi éteint mais intact **quelques jours** : c'est le retour arrière.
- **Ancien PC** (`F:\Bot pokemon`) : 🪟 `Disable-ScheduledTask -TaskName "PokeBot - sauvegarde Pi"` (sinon il cherchera le Pi toutes les 6 h et préviendra sur Discord). Ne lance plus jamais `server.js` dessus.

---

## Au quotidien

🐧 Ouvre Debian (menu Démarrer > Debian). **Les commandes sont les mêmes que sur le Pi** :

| Pour… | Commande |
|---|---|
| voir si tout tourne | `systemctl is-active pokebot cloudflared` |
| voir le journal en direct | `journalctl -u pokebot -f` (Ctrl+C pour quitter) |
| redémarrer / arrêter / démarrer | `sudo systemctl restart pokebot` / `stop` / `start` (le bouton Redémarrer du site marche aussi) |
| **mettre à jour depuis GitHub** | `bash ~/pokemon-bot/deploy/mettre-a-jour.sh` |
| sauvegarder tout de suite | `node ~/pokemon-bot/deploy/sauvegarde-quotidienne.js` |
| vérifier le site | `node ~/pokemon-bot/deploy/verifier-site.js` |

- **Voir les fichiers depuis Windows** : dans l'Explorateur, `\\wsl$\Debian\home\geekoclock\pokemon-bot`. Ne mets jamais le site dans un dossier Windows (`/mnt/c/…`) : c'est lent et la base s'y abîme.
- **Fermer la fenêtre Debian n'arrête pas PokéBot.** Il tourne en arrière-plan tant que Windows est allumé.
- **La session eBay expire** : 🐧 `cd ~/pokemon-bot && node login-ebay.js`. Une fenêtre Chromium s'ouvre sur le bureau de Windows : connecte-toi, puis `sudo systemctl restart pokebot`. Si aucune fenêtre ne s'ouvre, écris-moi.
- **Tes autres projets** : Windows garde le reste de la mémoire et des processeurs. Pour donner plus ou moins à Debian, ouvre `C:\Users\TON-NOM\.wslconfig` avec le Bloc-notes, change `memory=` ou `processors=`, enregistre, puis 🪟 `wsl --shutdown` et `Start-ScheduledTask -TaskName "PokeBot WSL"` (PokéBot redémarre en 1 à 2 minutes).
- **Attention à `wsl --shutdown`** : cette commande arrête aussi PokéBot. Relance-le ensuite avec `Start-ScheduledTask -TaskName "PokeBot WSL"`.
- Windows redémarre seul après une mise à jour : Debian et PokéBot repartent tout seuls.
- Claude peut travailler directement sur le PC portable (Remote Control), sans passer par SSH.

## Retour arrière (si le PC pose problème)

1. 🐧 Sur le PC, dans Debian : arrête tout, et garde si tu veux les données accumulées sur le PC :
   ```
   sudo systemctl disable --now pokebot cloudflared pokebot-sauvegarde.timer
   node ~/pokemon-bot/deploy/sauvegarde-db.js ~/base-du-pc.db
   scp ~/base-du-pc.db geekoclock@192.168.1.128:~/
   ```
   (la 2e et la 3e ligne sont facultatives : sans elles, le Pi repart avec sa base d'avant l'export).
2. 🍓 Sur le Pi (rebranché) : refais les deux `curl` de l'étape 6a, puis `bash /tmp/migration-pi.sh reactiver` (ou `bash /tmp/migration-pi.sh reactiver ~/base-du-pc.db` pour reprendre la base du PC).

Le Pi repart exactement comme avant l'export : site, tunnel, sauvegarde 5h30, reboot 4h30.

## Ce qui change par rapport au Pi

| Sur le Pi | Sur le PC (Debian dans WSL) |
|---|---|
| Raspberry Pi OS | Debian, dans Windows (WSL 2) |
| démarre en branchant le Pi | démarre avec Windows (tâche **PokeBot WSL**) |
| `~/pokemon-bot`, services `pokebot`, `pokebot-verif`, `cloudflared` | identiques |
| limites mémoire 384 Mo / 700 Mo | 1,5 Go / 3 Go, et Debian entière bornée par `.wslconfig` |
| sauvegarde 5h30 sur la clé USB | sauvegarde 5h30 dans OneDrive (ou `C:\PokeBot-sauvegardes`) ; si le PC était éteint, faite au démarrage suivant |
| reboot quotidien 4h30 | supprimé (inutile sur un PC ; l'entretien nocturne de la base continue) |
| `ssh geekoclock@pokebot.local` | ouvrir Debian dans le menu Démarrer |
| `http://pokebot.local:3333` à la maison | `http://localhost:3333` sur le PC, `http://NOM-DU-PC:3333` à la maison |

*Une autre méthode, sans Debian (Windows seul, `deploy/windows/`), existe dans le dépôt. Elle n'est plus utilisée.*
