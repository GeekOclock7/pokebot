COURS.chapitre({
  id: "bienvenue",
  titre: "Bienvenue et mode d'emploi",
  resume: "À quoi sert ce cours, comment le lire, et les conventions utilisées.",
  niveau: "débutant",
  duree: "5 min",
  html: `
<p class="chapo">Ce cours a un but : qu'à la fin, tu comprennes <strong>tout</strong> ce qui fait tourner PokéBot, du clic sur le site jusqu'à la petite carte électronique qui l'héberge, sans zone d'ombre.</p>

<h2>Pour qui, et pour quoi faire</h2>
<p>Tu utilises PokéBot tous les jours, mais le code a été écrit au fil de dizaines de conversations avec Claude. Résultat : un projet de plus de 22 000 lignes dont tu connais le comportement, pas forcément le fonctionnement interne. Ce cours comble cet écart.</p>
<p>Il part de zéro quand il le faut (ce qu'est un serveur, une base de données, une API), puis descend dans le vrai code du projet. Chaque notion est expliquée <em>avec un exemple tiré de PokéBot</em>, pas avec un exemple abstrait.</p>

<h2>Comment lire</h2>
<ul>
  <li><strong>Dans l'ordre</strong> la première fois : les chapitres 1 à 3 posent le vocabulaire utilisé partout ensuite.</li>
  <li><strong>Dans le désordre</strong> ensuite : chaque chapitre précise ce qu'il suppose connu. Utilise la recherche en haut de page.</li>
  <li>Tu peux t'arrêter après le chapitre 2 si tu veux juste la vue d'ensemble.</li>
</ul>

<h2>Les encadrés</h2>
<div class="note">Une information utile pour comprendre le reste.</div>
<div class="astuce">La phrase à retenir si tu ne devais en garder qu'une.</div>
<div class="attention">Un piège réel rencontré dans ce projet (souvent la cause d'une vraie panne passée).</div>
<div class="securite">Un point de sécurité : où se trouve un secret, ce qu'il ne faut jamais faire.</div>

<h2>Les extraits de code</h2>
<p>Les blocs de code viennent du vrai dépôt <code>GeekOclock7/pokebot</code>. Au-dessus de chaque bloc, le nom du fichier indique d'où il vient. Ils sont parfois raccourcis (marqué par <code>…</code>) pour rester lisibles. Les numéros de ligne changent à chaque modification du projet : cherche plutôt le nom de la fonction dans le fichier.</p>
<pre data-source="Exemple : server.js"><code>const PORT = process.env.PORT || 3333;</code></pre>

<div class="securite">
  <strong>Aucun secret dans ce cours.</strong> Tu y trouveras <em>où</em> sont rangés les mots de passe et les clés (le fichier <code>.env</code>), jamais leur valeur. Le dossier peut donc être partagé ou mis en ligne sans risque de ce côté.
</div>

<h2>Plan du cours</h2>
<table>
<tr><th>Partie</th><th>Ce que tu y apprends</th></tr>
<tr><td>Pour commencer</td><td>Le vocabulaire du web, puis PokéBot vu de haut.</td></tr>
<tr><td>Le cœur du programme</td><td>Serveur, base de données, interface, comptes, calcul de la cote.</td></tr>
<tr><td>Les données de l'extérieur</td><td>eBay, Vinted, TCGdex, tâches de fond, Discord, comparaison d'images.</td></tr>
<tr><td>Faire tourner le tout</td><td>Raspberry Pi, Cloudflare, sauvegardes, GitHub, migration vers le PC, dépannage.</td></tr>
<tr><td>Annexes</td><td>Glossaire.</td></tr>
</table>

<details class="quiz"><summary>Petit test : où sont les mots de passe de PokéBot ?</summary>
<p>Dans un fichier <code>.env</code> (sur le Pi et sur le PC), jamais dans le code ni sur GitHub. Le fichier <code>.gitignore</code> empêche de l'envoyer par erreur. Chapitre 6 pour le détail.</p></details>
`});
