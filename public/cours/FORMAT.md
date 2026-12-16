# Format commun du cours PokéBot

Site statique : `index.html` + `assets/` + `chapitres/` + `exercices/`. Chemins relatifs, aucune dépendance externe, aucune requête réseau, marche en double-cliquant sur `index.html` (file://) comme sous `/cours/` d'un serveur.

## Ajouter un chapitre
1. Dans `assets/plan.js`, vérifier que l'entrée du chapitre existe (id, fichier, titre ; garder l'ordre). Le champ `etat` n'est plus déterminant : tout fichier présent est chargé, un fichier absent est grisé.
2. Créer `chapitres/chNN-slug.js` (nom indiqué dans `plan.js`) :

```js
COURS.chapitre({
  id: "meme-id-que-dans-plan",
  titre: "Titre",
  resume: "Une phrase pour la carte de l'accueil et la recherche.",
  niveau: "débutant | intermédiaire",
  duree: "30 min",
  html: `...HTML du chapitre...`
});
```
Le HTML est dans un gabarit JavaScript : **pas de backtick ni de `${`** dans le contenu (utiliser `<code>`).

## Gabarit d'un chapitre
`<p class="chapo">` (1 à 2 phrases : ce que tu sauras après) → plusieurs `<h2>` (pas de h1, le titre est ajouté) → `<h3>` au besoin → un ou deux `<details class="quiz">` à la fin (question dans `<summary>`, réponse dedans).

## Quiz et exercices d'un chapitre
Chaque chapitre a un fichier `exercices/chNN-slug.js` (même nom que dans `chapitres/`, facultatif). Le moteur l'intègre dans la page du chapitre : chaque question ou exercice qui porte un champ `sec` (numéro de la section `<h2>` après laquelle il apparaît, 0 = première section) est placé à la fin de cette section, sous un encadré « Vérifie-toi » pour les questions ; les autres vont à la fin, suivis du bilan du quiz. Les questions et exercices avec `sec` doivent être rangés par `sec` croissant dans le fichier (les numéros affichés suivent l'ordre du fichier). Le moteur garde la progression dans le navigateur (`localStorage`, clé `cours-progression`). La page `#/progression` récapitule les scores.

```js
COURS.exercices({
  id: "meme-id-que-le-chapitre",
  quiz: [
    // QCM : bonne = position de la bonne réponse dans choix (0 = la première)
    { q: "Question ?", choix: ["…", "…", "…"], bonne: 1, explication: "Pourquoi, avec renvoi au chapitre." },
    // Vrai ou faux : vf = true si l'affirmation est vraie
    { q: "Affirmation.", vf: false, explication: "…" }
  ],
  exercices: [
    // type : code (trouver dans le code), commande (prédire le résultat),
    // comportement (expliquer), pratique ; indice facultatif ; HTML permis
    { type: "commande", titre: "…", enonce: "<p>…</p>", indice: "<p>…</p>", solution: "<p>…</p>" }
  ]
});
```
- Chaînes JavaScript ordinaires entre guillemets doubles : pas de backtick ; échapper `<` en `&lt;` dans le code cité.
- Les choix d'un QCM sont mélangés à l'affichage (toujours dans le même ordre pour une question donnée) : écrire `bonne` selon l'ordre du fichier.
- Questions dans l'ordre du chapitre, progressives, ancrées dans le vrai projet, sans piège gratuit. Chaque correction explique et renvoie au passage concerné. Un chapitre est « acquis » à partir de 80 % de bonnes réponses.
- Modifier une question change son ordre de choix mais pas le score déjà gardé ; supprimer ou insérer une question décale les réponses enregistrées de ce chapitre (l'utilisateur peut cliquer « Recommencer le quiz »).

## Éléments disponibles
- Encadrés : `<div class="note">`, `astuce` (à retenir), `attention` (piège réel du projet), `securite`.
- Code réel : `<pre data-source="fichier.js"><code>…</code></pre>` (échapper `<` en `&lt;`, `&` en `&amp;`). Citer le vrai code du dépôt `GeekOclock7/pokebot` (branche main), raccourci par `…`, jamais de numéros de ligne figés : nommer la fonction.
- Schéma ASCII : `<div class="schema"><pre>…</pre></div>`.
- Flux en boîtes : `<div class="flow"><div class="box">A<small>sous-titre</small></div><span class="arrow">→</span>…</div>` ; ajouter `col` pour vertical.
- Tableaux `<table>`, listes classiques.

## Règles de fond
- Français, tutoiement, ton pédagogique. Notion de base expliquée à la première apparition, exemple tiré du vrai code.
- **Aucun secret** : jamais de clé, mot de passe, jeton, ID Discord, valeur de .env, IP publique. Dire seulement *où* ils se trouvent.
- Vérifier chaque affirmation dans le code ou les guides (`deploy/`, CLAUDE.md, passation) ; signaler ce qui est incertain.
- Renvoyer vers les autres chapitres par `<a href="#/id">…</a>`.

## Numérotation et annexes
Dans `assets/plan.js`, une entrée peut porter `num: "A"` : ce libellé remplace le numéro dans le sommaire et le fil d'Ariane, et l'entrée ne décale pas la numérotation des chapitres (les renvois « chapitre N » du texte restent valables). Elle peut être placée n'importe où dans le plan, par exemple dans le parcours de lecture : les annexes A et B sont après le chapitre 2.
