# Format commun du cours PokéBot

Site statique : `index.html` + `assets/` + `chapitres/`. Chemins relatifs, aucune dépendance externe, aucune requête réseau, marche en double-cliquant sur `index.html` (file://) comme sous `/cours/` d'un serveur.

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
