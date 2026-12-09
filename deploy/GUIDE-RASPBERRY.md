# Héberger PokéBot sur le Raspberry Pi 3

Le Pi tourne 24 h/24 : plus besoin de laisser le PC allumé, le Suivi de 8h passe tous les jours.

**À savoir avant de commencer**
- Le Pi 3 est petit (1 Go de RAM, processeur lent) : le site marche, mais une Analyse ou une vérification Vinted prendra plus de temps que sur le PC.
- **Un seul ordinateur à la fois** : une fois le Pi lancé, ne relance plus le serveur sur le PC (le bot Discord serait connecté deux fois).
- Il faut une carte microSD d'au moins 16 Go et l'alimentation officielle du Pi (**5 V 2,5 A**, câble court). Une alimentation ou un câble trop faible fait planter Chromium et peut abîmer des fichiers sur la carte SD (voir « PokéBot ne démarre plus » plus bas).

---

## Étape 1 — Préparer la carte SD (sur le PC)

1. Installe **Raspberry Pi Imager** depuis raspberrypi.com/software.
2. Choisis : appareil **Raspberry Pi 3**, système **Raspberry Pi OS (other) → Raspberry Pi OS Lite (64-bit)**, puis ta carte SD.
3. Clique sur **Modifier les réglages** :
   - nom d'hôte : `pokebot`
   - nom d'utilisateur et mot de passe : choisis-les (note-les)
   - Wi-Fi : ton réseau et son mot de passe (sauf si le Pi est branché en câble)
   - onglet **Services** : coche **Activer SSH** (avec mot de passe)
4. Écris la carte, mets-la dans le Pi, branche-le, attends 2-3 minutes.

## Étape 2 — Vérifier que le Pi répond (sur le PC)

Dans PowerShell :

```
ssh TONUSER@pokebot.local
```

Réponds `yes` à la première question, puis ton mot de passe. Si tu vois `TONUSER@pokebot:~ $`, c'est bon. Tape `exit` pour revenir.

## Étape 3 — Préparer l'envoi (Claude le fait)

Dis à Claude dans le fil : **« prépare l'envoi pour le Pi »**. Il va :
- copier ta session eBay du PC dans le paquet (le Pi n'a pas d'écran pour se connecter à eBay),
- créer `DOSSIER_DU_PROJET\pokebot-pi.tar.gz` (le projet sans les gros dossiers inutiles).

## Étape 4 — Copier et installer (sur le PC puis le Pi)

Dans PowerShell, sur le PC :

```
scp "DOSSIER_DU_PROJET\pokebot-pi.tar.gz" TONUSER@pokebot.local:~
ssh TONUSER@pokebot.local
```

Puis, sur le Pi :

```
mkdir -p ~/pokemon-bot && tar -xzf ~/pokebot-pi.tar.gz -C ~/pokemon-bot && rm ~/pokebot-pi.tar.gz
cd ~/pokemon-bot && bash deploy/install-pi.sh
```

L'installation dure 15 à 30 minutes sur un Pi 3. À la fin, elle affiche le **lien public** (`https://…trycloudflare.com`).

## Mettre à jour le code (depuis GitHub)

Depuis le 8 déc. 2026, GitHub (`GeekOclock7/pokebot`, branche `main`) est la seule référence du code : plus de copie de fichiers à la main.

**Une seule fois**, pour relier le dossier du Pi à GitHub (sur le Pi, via `ssh`) :

```
curl -fsSL https://raw.githubusercontent.com/GeekOclock7/pokebot/main/deploy/passer-a-git.sh -o /tmp/passer-a-git.sh
bash /tmp/passer-a-git.sh
```

Le script vérifie qu'une sauvegarde de la base a moins de 24 h, garde une copie du code actuel, recopie les ID Discord dans `.env`, puis remplace le code par celui de GitHub (les données ne bougent pas).

**Ensuite, à chaque mise à jour** :

```
bash ~/pokemon-bot/deploy/mettre-a-jour.sh
```

Il montre les nouveautés, télécharge, vérifie le code (et revient en arrière tout seul en cas d'erreur), puis propose de redémarrer si besoin. Les réglages propres au Pi (ID Discord, mots de passe, clés eBay) restent dans `.env`, jamais sur GitHub.

**Vérification automatique du site** : après chaque démarrage de PokéBot (mise à jour, bouton Redémarrer, redémarrage du Pi à 4h30, relance après un plantage), le Pi contrôle tout seul que le site marche : il répond, chaque fichier JS/CSS servi en local **et par Cloudflare** est bien la dernière version, et les fonctions dont la fiche d'une carte a besoin sont présentes. En cas de problème, message dans le salon Discord du lien public. Installé tout seul à la première mise à jour (ou `bash ~/pokemon-bot/deploy/installer-verification.sh`). Le relancer à la main : `node ~/pokemon-bot/deploy/verifier-site.js`. L'adresse publique contrôlée est `SITE_PUBLIC_URL` dans `.env`.

## Au quotidien

- Le site et le tunnel démarrent tout seuls quand le Pi s'allume.
- **Le lien change à chaque redémarrage du Pi.** Pour le retrouver : `ssh TONUSER@pokebot.local` puis `bash ~/pokemon-bot/deploy/lien.sh`.
- Le bouton **Redémarrer** du panneau Serveur marche aussi sur le Pi.
- Voir ce qui se passe : `journalctl -u pokebot -f` (Ctrl+C pour quitter).
- Tout arrêter : `sudo systemctl stop pokebot pokebot-tunnel` ; relancer : `sudo systemctl start pokebot pokebot-tunnel`.

## Si la session eBay expire (bandeau rouge « Session eBay expirée »)

Le Pi n'a pas d'écran pour se reconnecter. Sur le PC : relance `login-ebay.js`, connecte-toi, puis demande à Claude de « renvoyer la session eBay au Pi » (il exporte les cookies, tu les copies avec `scp` dans `~/pokemon-bot/`, puis `sudo systemctl restart pokebot`).

## PokéBot ne démarre plus après une coupure ou un `npm install`

**Symptôme** : `journalctl -u pokebot -n 50` montre une erreur au démarrage, par exemple `Cannot find module …`, `Unexpected token` dans un fichier de `node_modules`, ou `Could not locate the bindings file` (sqlite3).

**Cause la plus fréquente : l'alimentation.** Une alim trop faible ou un câble long et fin provoque des chutes de tension (éclair jaune à l'écran, `vcgencmd get_throttled` différent de `throttled=0x0`). Les écritures sur la carte SD sont alors coupées net et des modules npm se retrouvent abîmés : en décembre 2026, `content-disposition` et `cheerio-select` étaient corrompus. Remède durable : alim officielle 5 V 2,5 A et câble court.

**Réparer les modules abîmés** (sur le Pi, via SSH) :

```
sudo systemctl stop pokebot
cd ~/pokemon-bot
rm -rf node_modules
PUPPETEER_SKIP_DOWNLOAD=true npm ci --omit=dev
node -e "require('sqlite3'); console.log('sqlite3 OK')"
sudo systemctl start pokebot
```

Pour un seul module abîmé, plus rapide : `rm -rf node_modules/NOM_DU_MODULE && PUPPETEER_SKIP_DOWNLOAD=true npm ci --omit=dev` (npm ci réinstalle tout proprement d'après `package-lock.json`).

### Piège : npm 12 bloque les scripts d'installation

Depuis npm 12, les scripts d'installation des modules sont **bloqués par défaut**. Or `sqlite3` a besoin du sien pour récupérer sa partie compilée (le fichier `.node`). Sans lui, `npm install` réussit en apparence mais PokéBot plante au démarrage avec `Could not locate the bindings file`. npm l'annonce à la fin de l'installation :

```
npm warn install-scripts 2 packages had install scripts blocked because they are not covered by allowScripts:
npm warn install-scripts   sqlite3@6.0.1 (install: prebuild-install -r napi || node-gyp rebuild)
```

Le `package.json` du projet autorise désormais `sqlite3` (et `puppeteer`) dans le champ `allowScripts`, et `install-pi.sh` vérifie que sqlite3 se charge. Si le message réapparaît quand même (nouveau module, vieux `package.json` sur le Pi) :

```
cd ~/pokemon-bot
npm install-scripts approve sqlite3
npm rebuild sqlite3
node -e "require('sqlite3'); console.log('sqlite3 OK')"
sudo systemctl restart pokebot
```

`npm install-scripts ls` liste les modules dont le script a été bloqué. N'approuve que des modules que tu connais.

## Adresse sur exemple.fr (tunnel Cloudflare nommé)

Le DNS de exemple.fr est géré par Cloudflare : on passe par un tunnel nommé, sans ouvrir de port sur la box. HTTPS est fourni par Cloudflare. L'adresse Tailscale (https://pokebot.TON-TAILNET.ts.net) continue de marcher à côté.

1. dash.cloudflare.com → Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared → nom « pokebot ».
2. Choisir Debian / arm64, copier la commande `sudo cloudflared service install <jeton>` et la lancer sur le Pi (SSH). Le tunnel passe « Healthy ».
3. Public hostname : sous-domaine `pokebot`, domaine `exemple.fr`, type HTTP, URL `localhost:3333`. Cloudflare crée l'enregistrement DNS tout seul.
4. Tester https://pokebot.exemple.fr (connexion à refaire une fois, le cookie est propre à chaque adresse).

Le service s'appelle `cloudflared` (et non `pokebot-tunnel`, qui reste désactivé). Arrêt : `sudo systemctl stop cloudflared`.

Si la route est modifiée après coup, Cloudflare ne recrée pas le DNS : ajouter à la main un CNAME `pokebot` → `1c9b947c-256a-449b-aa8c-8321095a08e1.cfargotunnel.com` (nuage orange).
