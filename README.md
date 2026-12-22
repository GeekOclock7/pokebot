# PokéBot

**Estimation de prix et veille de marché pour les cartes Pokémon françaises, auto-hébergée sur un Raspberry Pi.**

![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-WAL-003B57?logo=sqlite&logoColor=white)
![Puppeteer](https://img.shields.io/badge/Puppeteer-25-40B5A4?logo=puppeteer&logoColor=white)
![discord.js](https://img.shields.io/badge/discord.js-14-5865F2?logo=discord&logoColor=white)
![Raspberry Pi](https://img.shields.io/badge/Raspberry%20Pi-3-A22846?logo=raspberrypi&logoColor=white)
![Tous droits réservés](https://img.shields.io/badge/licence-tous%20droits%20r%C3%A9serv%C3%A9s-lightgrey)

> *TL;DR (EN): a self-hosted Node.js app that builds its own sales history from eBay and Vinted, computes a robust market price for every French Pokémon card (~20 000 cards), tracks ~100 000 listings in the background on a 1 GB Raspberry Pi, and pushes deals and restock alerts to Discord.*

Les sites de cotes existants sont rarement à jour pour le marché français et mélangent langues, états et cartes gradées. PokéBot construit **son propre historique de ventes** (eBay + Vinted), relu en continu par un Raspberry Pi, et en tire une cote par carte, par variante et par état, avec sa courbe d'évolution.

<p align="center">
  <img src="docs/screenshots/cotes.png" alt="Onglet Cotes : prix de chaque carte d'une série" width="100%">
</p>

| Fiche d'une carte (cote, fourchette, confiance, courbe) | Sur téléphone |
|---|---|
| <img src="docs/screenshots/fiche-carte.png" alt="Fiche d'une carte avec la courbe de la cote"> | <img src="docs/screenshots/mobile-fiche.png" alt="Fiche d'une carte sur téléphone" width="260"> |

<sub>Captures prises sur une instance de démonstration remplie de ventes fictives ; les illustrations des cartes sont remplacées par des visuels génériques.</sub>

---

## Fonctionnalités

### Prix
- **Analyse d'une carte** : ventes terminées et annonces en cours (eBay, Vinted), comparaison avec le guide des prix CardMarket (publié par TCGdex), filtres par état, langue, variante (Reverse, Holo Cosmos, 1re édition…) et cartes gradées (PSA, PCA, BGS, CGC, Collect Aura…).
- **Cote par carte** calculée uniquement à partir des ventes enregistrées : médiane robuste (écart absolu médian), période adaptative 7/14/30/90 jours jusqu'à avoir au moins 5 ventes, prix vendeur hors frais de protection acheteur, indice de confiance et fourchette.
- **Courbe d'évolution** de la cote, recalculée jour par jour avec les mêmes règles.
- **Onglet Cotes** : toute une série d'un coup, sans aucune requête externe (~130 ms par série).
- **Bilan de précision** nocturne : chaque vente des 7 derniers jours est comparée à la cote de la veille.

### Veille
- **Repérage automatique** de tout le catalogue français (TCGdex, ~20 000 cartes, 184 séries) via l'API Browse d'eBay, puis relecture tournante des annonces pour détecter les ventes.
- **Ventes détectées** : chaque vente rattachée à une carte passe par une comparaison d'image (OpenCV.js + sharp) et des filtres de titre (lots, langues, gradées, réimpressions) ; inclusion ou exclusion manuelle en un clic.
- **Alertes Vinted** : recherches à prix maximum, avec photo de référence et boutons d'action directement dans Discord.
- **Radar de restock** des boutiques surveillées.
- **Gestion des réimpressions** (Collection Classique, 30 ans…) via [`reprints.json`](reprints.json).

### Collection et ventes
- Objectifs de collection avec progression, catalogue par série, tableaux personnels (tri, filtre, export CSV, glisser-déposer).
- Suivi de mes ventes.

### Exploitation
- **Page Santé** : état de chaque tâche de fond, quota eBay du jour, mémoire, disque, alimentation du Pi, erreurs récentes.
- **Bot Discord** : alertes, rappels, envoi des analyses dans un salon.
- Comptes utilisateurs (bcrypt, sessions SQLite), recherche invité limitée, interface responsive (barre de navigation en bas sur téléphone), thème clair/sombre.

## Architecture

```mermaid
flowchart LR
    subgraph Sources
        EB[eBay Browse API<br>+ pages de ventes]
        VI[Vinted]
        TC[TCGdex<br>catalogue FR]
        CM[Guide des prix CardMarket<br>via TCGdex]
    end
    subgraph Pi["Raspberry Pi 3 (1 Go)"]
        T[Tâches de fond<br>quota 4 950 appels/jour] --> DB[(SQLite WAL<br>prices.db)]
        IM[Comparaison d'images<br>OpenCV.js] --> DB
        DB --> C[Moteur de cote<br>cote.js]
        C --> API[API Express<br>100+ routes]
    end
    EB --> T
    VI --> T
    TC --> T
    CM --> API
    API --> WEB[Interface web<br>JS sans framework]
    API --> DS[Bot Discord]
    WEB -.Tailscale Funnel.-> U((Navigateur))
```

### Contraintes et choix techniques
- **Tout tient sur un Pi 3 à 1 Go de RAM** : requêtes étalées dans le temps, une seule requête eBay à la fois, deux onglets Chromium au maximum, heap Node plafonné à 384 Mo. Une fuite mémoire (pages Vinted retenues en mémoire) a été trouvée et corrigée en lisant les profils de consommation.
- **Budget d'API** : les tâches de fond partagent un quota de 4 950 appels/jour (limite eBay : 5 000) ; la relecture des ~100 000 annonces suivies est priorisée selon l'âge de la série et le type d'annonce (enchères, achat immédiat).
- **SQLite en WAL** avec `synchronous=NORMAL`, purge et `VACUUM` nocturnes, sauvegarde quotidienne vers un PC et copie locale.
- **Performance réseau** : compression gzip, cache long sur les fichiers versionnés (`?v=` remplacé automatiquement par une empreinte du fichier, rien à changer à la main), page d'accueil réduite de 110 à 23 Ko.
- **Pas de framework front** : JavaScript natif découpé par onglet dans [`public/js/`](public/js).

## Structure du dépôt

```
server.js             API Express, tâches de fond, bot Discord
cote.js               moteur de cote (médiane robuste, variantes, gradées, courbe)
image-match.js        comparaison d'images (OpenCV.js + sharp)
boutiques.js          relectures eBay : boutiques qui retirent tout leur stock
cardmarket.js         guide des prix CardMarket via TCGdex (comparaison)
reprints.json         table des réimpressions
set-export.js         export d'une série (images + CSV)
login-ebay.js         connexion eBay (cookies pour les pages de ventes)
public/               interface web (index.html, css/, js/ par onglet)
deploy/               installation et exploitation sur Raspberry Pi
docs/screenshots/     captures du README
```

## Installation

Prérequis : Node.js 24 (Node 22 fonctionne aussi), et un Chromium si les fonctions de navigateur sont utilisées.

```bash
git clone https://github.com/GeekOclock7/pokebot.git
cd pokebot
npm install
cp .env.example .env   # puis remplir les valeurs
npm start              # http://localhost:3333
```

Variables principales de `.env` (voir [`.env.example`](.env.example)) :

| Variable | Rôle |
|---|---|
| `SESSION_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Sessions et compte administrateur (obligatoires en production) |
| `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` | Clés de l'API Browse d'eBay (compte développeur eBay) |
| `DISCORD_TOKEN`, `DISCORD_GUILD_ID` | Bot Discord (facultatif) |
| `CHROME_PATH` | Chromium du système (sur le Pi : `/usr/bin/chromium`) |
| `ALLOW_REGISTER`, `ALLOW_GUEST_SEARCH` | Ouverture des inscriptions et de la recherche invité |

Sans clés eBay ni token Discord, l'application démarre quand même : l'interface, la cote et les tableaux fonctionnent sur les données déjà en base.

### Raspberry Pi

Le dossier [`deploy/`](deploy) contient l'installation complète en service systemd, l'exposition via Tailscale Funnel, le redémarrage automatique, les sauvegardes et un script pour libérer de la place sur la carte SD. Voir [`deploy/GUIDE-RASPBERRY.md`](deploy/GUIDE-RASPBERRY.md) et [`deploy/SAUVEGARDES.md`](deploy/SAUVEGARDES.md).

## Données et éthique

- Les données de ventes viennent d'API officielles (eBay Browse API, TCGdex) et de pages publiques consultées à faible fréquence.
- Requêtes étalées et à faible fréquence, quota eBay respecté, pas de proxys tournants. CardMarket n'est jamais lu directement : seules les moyennes republiées par TCGdex servent de comparaison, jamais dans la cote.
- Les secrets (`.env`), les bases SQLite, les sauvegardes et les données personnelles ne sont pas dans ce dépôt.

## Licence

© 2026 GeekOclock, tous droits réservés. Le code est publié pour consultation uniquement : aucune licence n'est accordée, toute copie, modification, redistribution ou utilisation, même partielle, est interdite sans autorisation écrite.

Pokémon et les noms de cartes sont des marques de leurs propriétaires respectifs ; ce projet n'est ni affilié ni approuvé par The Pokémon Company, Nintendo, eBay ou Vinted.
