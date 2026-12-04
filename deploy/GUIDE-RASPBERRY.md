# Héberger PokéBot sur le Raspberry Pi 3

Le Pi tourne 24 h/24 : plus besoin de laisser le PC allumé, le Suivi de 8h passe tous les jours.

**À savoir avant de commencer**
- Le Pi 3 est petit (1 Go de RAM, processeur lent) : le site marche, mais une Analyse ou une vérification Vinted prendra plus de temps que sur le PC.
- **Un seul ordinateur à la fois** : une fois le Pi lancé, ne relance plus le serveur sur le PC (le bot Discord serait connecté deux fois).
- Il faut une carte microSD d'au moins 16 Go et l'alimentation officielle du Pi (une alimentation trop faible fait planter Chromium).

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

## Au quotidien

- Le site et le tunnel démarrent tout seuls quand le Pi s'allume.
- **Le lien change à chaque redémarrage du Pi.** Pour le retrouver : `ssh TONUSER@pokebot.local` puis `bash ~/pokemon-bot/deploy/lien.sh`.
- Le bouton **Redémarrer** du panneau Serveur marche aussi sur le Pi.
- Voir ce qui se passe : `journalctl -u pokebot -f` (Ctrl+C pour quitter).
- Tout arrêter : `sudo systemctl stop pokebot pokebot-tunnel` ; relancer : `sudo systemctl start pokebot pokebot-tunnel`.

## Si la session eBay expire (bandeau rouge « Session eBay expirée »)

Le Pi n'a pas d'écran pour se reconnecter. Sur le PC : relance `login-ebay.js`, connecte-toi, puis demande à Claude de « renvoyer la session eBay au Pi » (il exporte les cookies, tu les copies avec `scp` dans `~/pokemon-bot/`, puis `sudo systemctl restart pokebot`).

## Adresse sur exemple.fr (tunnel Cloudflare nommé)

Le DNS de exemple.fr est géré par Cloudflare : on passe par un tunnel nommé, sans ouvrir de port sur la box. HTTPS est fourni par Cloudflare. L'adresse Tailscale (https://pokebot.TON-TAILNET.ts.net) continue de marcher à côté.

1. dash.cloudflare.com → Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared → nom « pokebot ».
2. Choisir Debian / arm64, copier la commande `sudo cloudflared service install <jeton>` et la lancer sur le Pi (SSH). Le tunnel passe « Healthy ».
3. Public hostname : sous-domaine `pokebot`, domaine `exemple.fr`, type HTTP, URL `localhost:3333`. Cloudflare crée l'enregistrement DNS tout seul.
4. Tester https://pokebot.exemple.fr (connexion à refaire une fois, le cookie est propre à chaque adresse).

Le service s'appelle `cloudflared` (et non `pokebot-tunnel`, qui reste désactivé). Arrêt : `sudo systemctl stop cloudflared`.

Si la route est modifiée après coup, Cloudflare ne recrée pas le DNS : ajouter à la main un CNAME `pokebot` → `1c9b947c-256a-449b-aa8c-8321095a08e1.cfargotunnel.com` (nuage orange).
