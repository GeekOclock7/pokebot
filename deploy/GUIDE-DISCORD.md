# Guide : préparer le serveur Discord pour PokéBot

Ce guide part de ton serveur Discord existant. Tu ne perds rien : on ajoute seulement ce qui manque, et tu gardes tes salons actuels.

## Ce qui existe déjà côté PokéBot

- PokéBot a **déjà son bot Discord** (discord.js, dans `server.js`). Il se connecte avec `DISCORD_TOKEN` et `DISCORD_GUILD_ID` du `.env`.
- **Aucun webhook** n'est utilisé : tout passe par le bot. Rien à créer de ce côté.
- Le bot n'a pas de salon « en dur ». **Tu choisis chaque salon depuis le site**, dans des listes déroulantes. Seule exception : `PUBLIC_LINK_CHANNEL_ID` dans le `.env` (lien du site et alertes du Pi).
- Ce que le bot envoie aujourd'hui :

| Message du bot | Où se règle le salon |
|---|---|
| Alertes Vinted (annonce + photo + verdict, bouton **📤 Transférer**, ping optionnel) | Veille > Alertes Vinted, champ « Salon Discord » de chaque alerte |
| Annonces gardées avec **📤 Transférer** | Veille > Alertes Vinted, « salon définitif » |
| Retours en stock (Radar) | Veille > Radar restock, champ « Salon Discord » de chaque boutique |
| Seuils de prix des cartes suivies (sous le min, au-dessus du max) | Veille > Cartes suivies, salon de chaque carte |
| Cotes qui bougent (cartes suivies et manquantes des objectifs, plus de 15 % sur 7 jours) | Automatique : salon nommé `#cotes-qui-bougent`, à défaut `#seuils-de-prix` |
| Rappels pour relancer tes annonces (bouton **✅ Fait**) | Mes cartes > Mes ventes, rappels, « Salon Discord » |
| Analyses de prix (bouton « Envoyer sur Discord ») | Menu du compte > Réglages > Discord |
| Analyses programmées | Veille > Analyses programmées, salon de chaque tâche |
| Nouveau lien du site, alertes Pi (disque plein, sauvegarde ratée) | `.env` : `PUBLIC_LINK_CHANNEL_ID` |
| Commandes `/cote` et `/manque` (réponse visible de toi seul) | N'importe quel salon où le bot est présent |

## Structure recommandée

Garde tes salons actuels. Ajoute seulement les catégories et salons qui manquent.

**ACCUEIL** (tout le monde)
- `#annonces` : nouveautés du site. Seul toi écris.
- `#discussion` : discussion libre.

**ALERTES** (Membre lit, seul le bot écrit ; les boutons restent cliquables)
- `#vinted-alertes` : toutes les annonces Vinted trouvées. C'est ton « tri ».
- `#bonnes-affaires` : celles que tu gardes avec 📤 Transférer (salon définitif).
- `#restock` : retours en stock du Radar.
- `#seuils-de-prix` : cartes suivies qui passent un seuil.
- `#cotes-qui-bougent` : cartes suivies ou manquantes des objectifs dont la cote bouge de plus de 15 % sur 7 jours (trouvé par son nom, rien à régler sur le site).
- `#rappels-ventes` : rappels pour relancer tes annonces Vinted.

**ANALYSES** (Membre lit)
- `#analyses` : analyses envoyées depuis le site et envois programmés.
- `#commandes` : pour taper `/cote` et `/manque`.

**SITE** (privé : toi et le bot)
- `#etat-du-site` : lien du site, alertes du Pi (disque, sauvegardes). C'est le salon de `PUBLIC_LINK_CHANNEL_ID`.
- `#test-bot` : essais (bouton « Tester » des réglages).

Pourquoi séparer `#vinted-alertes` et `#bonnes-affaires` : le premier se remplit vite. Tu tries là, et le second ne garde que ce qui vaut le coup.

> Les crawlers (eBay, Vinted, séries) n'envoient pas encore d'alerte Discord quand ils tombent en erreur. Leur état se voit sur la page Santé des tâches du site. Ce sera facile à brancher sur `#etat-du-site` plus tard si tu le souhaites.

## Rôles

- **Toi (propriétaire)** : tu vois tout, rien à faire.
- **Rôle du bot** : créé automatiquement quand le bot a rejoint le serveur (il porte le nom du bot). Ne le supprime pas.
- **Membre** (facultatif) : pour des amis qui peuvent lire les alertes sans écrire dedans. Si tu es seul sur le serveur, tu peux l'ignorer.

Les commandes `/cote` et `/manque` ne répondent qu'à toi (ton ID Discord renseigné dans Alertes Vinted > « Ton ID Discord »). Un membre ne peut donc pas s'en servir pour lire tes données.

## Permissions du bot

Dans **Paramètres du serveur > Rôles > (rôle du bot)**, il lui faut au minimum :

- Voir les salons
- Envoyer des messages
- Intégrer des liens (pour les cartes avec photo)
- Voir les anciens messages
- Utiliser les commandes de l'application

Il n'a pas besoin d'être administrateur.

## Méthode A : à la main (5 à 10 minutes)

1. **Créer le rôle Membre** (facultatif) : Paramètres du serveur > Rôles > Créer un rôle > nom « Membre ». Ne coche aucune permission spéciale.
2. **Créer les catégories** : clic droit sur la liste des salons > Créer une catégorie. Fais ACCUEIL, ALERTES, ANALYSES, SITE (saute celles qui existent).
3. **Régler une catégorie avant d'y créer les salons** (les salons créés dedans héritent de ses réglages) : clic droit sur la catégorie > Modifier la catégorie > Permissions.
   - ALERTES et ANALYSES : `@everyone` → Voir les salons ❌. Ajoute « Membre » → Voir les salons ✅, Envoyer des messages ❌. Ajoute le bot → Voir les salons ✅, Envoyer des messages ✅, Intégrer des liens ✅.
   - SITE : active « Catégorie privée ». Ajoute seulement le bot.
   - ACCUEIL : rien à changer.
4. **Créer les salons** : bouton « + » à côté de chaque catégorie, type « Texte ». Pour `#annonces`, dans Permissions : `@everyone` → Envoyer des messages ❌. Pour `#commandes` : « Membre » → Envoyer des messages ✅.
5. Passe à « Brancher les salons sur le site » plus bas.

## Méthode B : script automatique (facultatif)

Le script `preparer-discord.js` crée tout seul ce qui manque, avec les bonnes permissions. Il **ne supprime et ne modifie rien** : un salon ou une catégorie qui porte déjà le nom (même avec un emoji ou des majuscules) est laissé tel quel.

Le script ne demande pas ton token et ne l'enregistre nulle part. Il lit le `DISCORD_TOKEN` déjà présent dans ton `.env`, et passe par l'API web de Discord sans « reconnecter » le bot. PokéBot peut donc continuer à tourner pendant ce temps.

1. Copie `preparer-discord.js` dans le dossier `deploy` du bot (`F:\Bot pokemon\pokemon-bot-TOUT\pokemon-bot-TOUT\pokemon-bot\deploy\`), s'il n'y est pas déjà.
2. Donne **temporairement** au rôle du bot : « Gérer les salons » et « Gérer les rôles ». Dans la liste des rôles, glisse le rôle du bot **au-dessus** de « Membre » s'il existe déjà.
3. Ouvre un terminal dans le dossier du bot (celui qui contient `.env`), puis lance la simulation :
   ```
   node deploy/preparer-discord.js
   ```
   Il affiche ce qui existe déjà (✓) et ce qu'il créerait (+). Rien n'est créé à cette étape.
4. Si la liste te convient, lance la création :
   ```
   node deploy/preparer-discord.js --appliquer
   ```
   À la fin, il affiche la ligne `PUBLIC_LINK_CHANNEL_ID=…` à mettre dans le `.env`.
5. **Retire** « Gérer les salons » et « Gérer les rôles » au bot.

Si tu veux changer les noms, enlever un salon ou en ajouter un, modifie la liste `STRUCTURE` en haut du script.

Erreurs possibles :
- « le bot n'a pas le droit » : l'étape 2 manque, ou le rôle du bot est sous « Membre ».
- « token refusé » : le `DISCORD_TOKEN` du `.env` est faux ou a été régénéré.
- « DISCORD_TOKEN ou DISCORD_GUILD_ID absent » : tu n'es pas dans le dossier du bot.

## Brancher les salons sur le site

1. Si tu as changé de salon pour l'état du site : dans le `.env` **du Pi**, mets `PUBLIC_LINK_CHANNEL_ID=` l'ID de `#etat-du-site` (clic droit sur le salon > Copier l'identifiant ; active le Mode développeur dans Paramètres > Avancés si l'option n'apparaît pas).
2. **Redémarre PokéBot sur le Pi.** Le site ne relit la liste des salons qu'au démarrage, et le `.env` n'est lu qu'à ce moment-là.
3. Sur le site, choisis les salons :
   - Veille > Alertes Vinted : chaque alerte → `#vinted-alertes` ; salon définitif → `#bonnes-affaires` ; « Ton ID Discord » rempli si tu veux être pingé.
   - Veille > Radar restock : chaque boutique → `#restock`.
   - Veille > Cartes suivies : cartes avec seuil → `#seuils-de-prix`.
   - Mes cartes > Mes ventes, rappels : → `#rappels-ventes`.
   - Veille > Analyses programmées : → `#analyses`.
   - Réglages > Discord : salon des analyses → `#analyses`.
4. Vérifie avec le bouton « Tester » dans Réglages > Discord (choisis `#test-bot`) : le bot doit écrire « PokéBot connecté ! ».

Rappel : ne lance jamais le serveur PokéBot sur le PC et sur le Pi en même temps, sinon le bot répond deux fois. Le script de préparation, lui, peut tourner depuis le PC sans risque.
