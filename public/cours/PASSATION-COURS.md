# Passation : le cours PokéBot, pour la future plateforme de cours

Document destiné à une IA (ou une personne) qui découvre le sujet. Il ne contient aucun secret et il n'en faut jamais dans le cours (pas de mot de passe, jeton, clé d'API, contenu de `.env`, adresse privée).

## 1. Contexte et objectif

GeekOclock (GitHub `GeekOclock7`, francophone, tutoiement) a un projet, PokéBot : un site de cotes et d'annonces de cartes Pokémon (Node.js, Express, SQLite, bot Discord, hébergé sur un Raspberry Pi puis un PC Windows). Il ne savait pas programmer ; un cours a été écrit pour qu'il comprenne tout ce qui fait tourner le projet.

Prochaine étape décidée par lui : une **nouvelle plateforme de cours** qui centralise les notions de tous ses projets personnels :
- un onglet **Général** : les notions sans contexte (réseau, HTTP, base de données, terminal, lire du JavaScript, Git, sauvegardes…) ;
- un onglet **par projet** : ce qui est propre au projet (pour PokéBot : le calcul de la cote, eBay, Vinted, Discord, le Pi…).
Le cours PokéBot actuel ne disparaît pas : les futures modifications du projet devront devenir des cours si nécessaire, mais tout sera centralisé dans la plateforme.

## 2. Où sont les fichiers

- Copie de travail de l'utilisateur : `F:\Bot pokemon\Cours` (à ouvrir en double-cliquant `index.html`).
- Dans le dépôt `geekoclock7/pokebot` : `public/cours/` (même contenu, servi par `server.js` sous `/cours`, réservé au compte admin ; onglet « Cours » du menu du compte).
- Historique : PR 30 (onglet Cours, 20 chapitres), 31 (retrait d'un module sans rapport et quota eBay 4 950), 32 (quiz, exercices, progression), 33 (relecture « débutant », annexes terminal et lecture du code, bilan), 34 (questions et exercices intégrés au fil des chapitres ; ouverte à la date de rédaction).
- Pour mettre le site à jour après une fusion : commande `mettre-a-jour` sur la machine, puis Ctrl+F5 dans le navigateur. Seuls des fichiers de `public/` changent, aucun redémarrage du serveur n'est nécessaire.

## 3. Moteur et structure

Site statique, **sans dépendance externe ni requête réseau**, chemins relatifs, fonctionne en `file://` comme sous un serveur.

```
index.html
assets/cours.js     moteur : routage par hash (#/id), sommaire, recherche, thème, quiz, exercices, progression
assets/cours.css    styles
assets/plan.js      window.COURS_PLAN : ordre, titres, fichiers, libellés
chapitres/chNN-slug.js   COURS.chapitre({id, titre, resume, niveau, duree, html})
exercices/chNN-slug.js   COURS.exercices({id, quiz:[…], exercices:[…]})  (facultatif, même nom)
FORMAT.md           spécification à lire en premier
```

Points techniques à connaître (détails dans `FORMAT.md`) :
- Le HTML d'un chapitre est dans un gabarit JavaScript : **pas de backtick ni de `${`** (écrire `&#96;` et `$&#123;`), `\\` pour une barre oblique inverse.
- `plan.js` : entrées `{partie}` (titres de groupes) et `{id, fichier, titre, etat, num?}`. Le numéro affiché est la position parmi les entrées sans `num` ; `num: "A"` affiche une lettre et ne décale rien. Beaucoup de textes disent « chapitre N » en dur : ne pas renuméroter sans tout relire.
- Quiz : questions à choix `{q, choix:[…], bonne:<index>, explication}` ou vrai/faux `{q, vf:true|false, explication}`. L'ordre des choix est mélangé de façon déterministe à l'affichage. Champ `sec` (numéro de section `<h2>`, 0 = première) : la question s'affiche après cette section sous un encadré « Vérifie-toi » ; sans `sec`, elle va en fin de chapitre. Un seul bilan (score, « Recommencer ») en bas.
- Exercices : `{type: code|commande|comportement|pratique, titre, enonce, indice?, solution, sec?}` ; solution et indice repliés ; case « J'ai fait cet exercice ».
- Progression : `localStorage`, clé `cours-progression` : `{ id: { rep, faits, best, dernier, date } }`. Seuil « Acquis » : 80 %. Page `#/progression` (récapitulatif, effacement avec confirmation), score dans le sommaire. Thème clair/sombre : clé `cours-theme`.
- Les annexes A (terminal) et B (JavaScript de PokéBot) sont placées après le chapitre 2 ; le bilan est signalé par ✓.

## 4. Les chapitres : général ou propre à PokéBot ?

Idée de répartition pour la plateforme. « Général » = notion réutilisable, à extraire de ce qui est écrit autour de PokéBot ; « PokéBot » = reste dans l'onglet du projet. Beaucoup de chapitres mélangent les deux : prévoir de découper, en gardant PokéBot comme exemple concret.

| Fichier | Sujet | Classement |
|---|---|---|
| ch00 | Bienvenue, mode d'emploi, méthode pour apprendre | Général (méthode) + plan PokéBot |
| ch01 | Bases du web : client/serveur, IP, port, HTTP, HTML/CSS/JS, API/JSON, BDD, processus, terminal | Général |
| ch02 | Vue d'ensemble de PokéBot | PokéBot |
| A (ch20) | Le terminal pour débutants | Général |
| B (ch21) | Lire du JavaScript (valeurs, fonctions, async, regex…) | Général (exemples PokéBot) |
| ch03 | Node.js, npm, Express, `.env` | Général pour les notions, PokéBot pour le démarrage de `server.js` |
| ch04 | SQLite, SQL, WAL, transactions, index | Général (notions) + tables de `prices.db` |
| ch05 | Front : HTML/CSS/JS, fetch, thèmes, cache navigateur | Général + structure du site |
| ch06 | Mots de passe, sessions, droits, XSS, en-têtes | Général (notions) + règles du projet |
| ch07 | Calcul de la cote (médiane, segments, confiance) | PokéBot |
| ch08 | eBay : API, OAuth, quota | Général (API/OAuth/quota) + PokéBot |
| ch09 | Vinted, TCGdex, CardMarket | PokéBot |
| ch10 | Tâches de fond, détection des ventes | Général (tâches de fond) + PokéBot |
| ch11 | Bot Discord | Général (bot vs webhook) + PokéBot |
| ch12 | Comparaison d'images (ORB, sharp, worker) | PokéBot (notions image générales possibles) |
| ch13 | Raspberry Pi, Linux, systemd, timers | Général (Linux/systemd) + PokéBot |
| ch14 | Cloudflare, tunnel, HTTPS | Général + PokéBot |
| ch15 | Sauvegardes | Général (principes) + PokéBot |
| ch16 | Git, GitHub, PR, déploiement | Général + PokéBot |
| ch17 | Migration vers un PC Windows (superviseur, tâches planifiées) | PokéBot (Windows en général) |
| ch18 | Exploitation et dépannage | Général (méthode) + PokéBot |
| ch19 | Glossaire | Général, à fusionner et enrichir |
| ch22 | Bilan : mises en situation, liste de compétences | PokéBot |

Totaux à la date de rédaction : 23 chapitres, 217 questions, 71 exercices.

## 5. Choix de style (importants pour l'utilisateur)

- Il déteste le style « vibecodé » : interface **sobre**, sans emojis dans l'interface, sans effets gratuits. Une seule couleur d'accent, bordures fines, typographie lisible.
- Tout en **français**, tutoiement, ton direct. Pas de jargon sans définition ; premier emploi d'un mot technique expliqué.
- Les exemples sont ancrés dans le vrai projet (vrais fichiers, vraies fonctions, vrais chiffres) et ont été vérifiés dans le code. Garder cette règle : ne jamais inventer un comportement.
- Questions progressives, sans piège gratuit, avec correction expliquée ; exercices avec solution masquée.
- Aucune dépendance externe, aucun réseau, aucun secret.

## 6. Points faibles connus

- Aucun test avec un vrai débutant : la relecture « débutant » a été faite par une IA.
- Chapitres 4 (mode WAL) et 7 (statistiques) denses.
- Les exercices ne sont pas corrigés automatiquement (auto-évaluation).
- Le rangement des questions par section (champ `sec`) a été fait automatiquement par recoupement de mots ; relu dans l'ensemble, pas question par question.
- Les renvois « chapitre N » sont écrits en dur dans les textes.
- Progression propre à chaque navigateur (la copie `F:` et le site ont chacune la leur).

## 7. Pistes pour la plateforme

- Progression côté serveur (par compte) pour la partager entre appareils ; garder le repli `localStorage`.
- Deux niveaux de contenu : onglet Général (notions) et onglets par projet, avec liens croisés (« la notion générale » ↔ « son usage dans le projet »).
- Remplacer les « chapitre N » en dur par des liens par identifiant.
- Garder le format `COURS.chapitre` / `COURS.exercices` ou le migrer vers des fichiers de contenu (Markdown) avec un script de génération, à condition de conserver la sobriété et le fonctionnement hors ligne.
- Règle de maintenance voulue par l'utilisateur : toute modification future d'un projet qui apporte une notion nouvelle devient un cours (ou une mise à jour de cours).
- Reprendre telles quelles les fonctions utiles du moteur : recherche par section, thème, bilan, page de progression.
