COURS.chapitre({
  id: "serveur",
  titre: "Le serveur : Node.js, npm et Express",
  resume: "Ce qu'est Node.js, comment npm installe les bibliothèques, comment Express reçoit les demandes, et comment server.js est organisé.",
  niveau: "débutant à intermédiaire",
  duree: "40 min",
  html: `
<p class="chapo">Tout le « cerveau » de PokéBot est un programme JavaScript qui tourne sur Node.js. Ce chapitre explique de quoi il est fait et comment il démarre.</p>
<div class="note"><strong>Si tu débutes</strong>, retiens trois idées : (1) <code>server.js</code> est un programme écrit en JavaScript, et <strong>Node.js</strong> est le logiciel qui le fait tourner ; (2) il s'appuie sur des <strong>bibliothèques</strong> (du code écrit par d'autres) que l'outil <strong>npm</strong> télécharge ; (3) la bibliothèque <strong>Express</strong> lui permet de recevoir les demandes du navigateur et d'y répondre. Le reste du chapitre détaille ces trois points.</div>

<h2>JavaScript hors du navigateur : Node.js</h2>
<p>À l'origine, le JavaScript ne tournait que dans les navigateurs. <strong>Node.js</strong> est un programme qui sait exécuter du JavaScript <em>sans navigateur</em>, avec en plus des capacités qu'un navigateur n'a pas : lire des fichiers, ouvrir un port réseau, lancer d'autres programmes. PokéBot demande Node 22 ou plus (le Pi utilise Node 24). Le fichier <code>package.json</code>, la « carte d'identité » du projet, le précise :</p>
<pre data-source="package.json"><code>"engines": { "node": ">=22" },
"main": "server.js",
"scripts": {
  "start": "node server.js"
}</code></pre>
<p>Pour lancer le site à la main, on tape <code>npm start</code> dans un terminal, qui exécute <code>node server.js</code>. En <strong>production</strong> (c'est-à-dire pour le vrai site, celui que tu utilises, par opposition à un essai), c'est le service <code>systemd</code> (chapitre 13) ou la tâche planifiée Windows (chapitre 17) qui le fait.</p>

<h3>Un seul fil, beaucoup d'attente : l'asynchrone</h3>
<p>Node exécute le code JavaScript sur <strong>un seul fil</strong> (<em>thread</em>) : une seule instruction à la fois. Image : un restaurant avec <strong>un seul cuisinier</strong>. Il ne peut couper qu'un légume à la fois, mais il ne reste pas planté devant le four : il lance la cuisson, passe à la commande suivante, et revient quand la minuterie sonne. Pour ne pas rester bloqué pendant une lecture de disque ou une requête réseau, il utilise l'<strong>asynchrone</strong> : on lance l'opération, on continue, et on est prévenu quand elle est finie. Dans le code, cela se voit aux mots <code>async</code> / <code>await</code> :</p>
<pre data-source="Forme typique d'une route de server.js (simplifiée)"><code>app.get('/api/stock', requireAdmin, async (req, res) => {
  const lignes = await dbAll('SELECT * FROM stock_items');  // on attend la base…
  res.json(lignes);                                         // …puis on répond
});</code></pre>
<div class="attention">Un seul fil, c'est aussi un risque : un calcul long, ou une lecture synchrone de fichier (<code>readFileSync</code>) sur une carte SD lente, <strong>bloque tout le site</strong>. C'est exactement la cause des « blocages de 10 à 35 s » constatés sur le Pi. Le code contient plusieurs corrections : fichiers petits gardés en mémoire (<code>readTextCached</code>), lectures de la base sur une connexion séparée, etc.</div>
<p>Pour aider, <code>server.js</code> commence par agrandir le nombre de « fils d'aide » de Node (des commis de cuisine qui s'occupent des lectures de disque et de la base pendant que le cuisinier principal continue) :</p>
<pre data-source="server.js (première ligne de code)"><code>process.env.UV_THREADPOOL_SIZE = process.env.UV_THREADPOOL_SIZE || '16';</code></pre>
<p>Par défaut, Node n'a que 4 fils d'aide : une longue lecture de la base pouvait les occuper tous et geler même les petites pages (le commentaire du code raconte un cas à 40–80 s).</p>

<h2>npm et les dépendances</h2>
<p>PokéBot ne réinvente pas la roue : il s'appuie sur des <strong>bibliothèques</strong> écrites par d'autres, que <strong>npm</strong> (le gestionnaire de paquets de Node) télécharge. La liste est dans <code>package.json</code> :</p>
<table>
<tr><th>Bibliothèque</th><th>À quoi elle sert</th></tr>
<tr><td><code>express</code></td><td>Recevoir les demandes HTTP et y répondre.</td></tr>
<tr><td><code>sqlite3</code></td><td>Lire/écrire la base <code>prices.db</code>.</td></tr>
<tr><td><code>express-session</code>, <code>connect-sqlite3</code></td><td>Sessions de connexion, rangées dans <code>sessions.db</code>.</td></tr>
<tr><td><code>bcryptjs</code></td><td>Stocker les mots de passe de façon irréversible.</td></tr>
<tr><td><code>axios</code>, <code>cheerio</code></td><td>Appeler des sites/APIs (axios) et lire leurs pages HTML (cheerio).</td></tr>
<tr><td><code>puppeteer</code></td><td>Piloter un vrai navigateur Chromium sans écran (page « Vendus » d'eBay, repli Vinted, radar de restock). Navigateur ordinaire, sans module « furtif » depuis le 16 décembre 2026.</td></tr>
<tr><td><code>discord.js</code></td><td>Le bot Discord.</td></tr>
<tr><td><code>sharp</code>, <code>@techstark/opencv-js</code></td><td>Traitement et comparaison d'images.</td></tr>
<tr><td><code>dotenv</code></td><td>Charger le fichier <code>.env</code> (secrets).</td></tr>
<tr><td><code>cors</code></td><td>Règles d'accès entre sites.</td></tr>
</table>
<ul>
  <li>Le dossier <code>node_modules/</code> contient toutes ces bibliothèques téléchargées. Il est énorme, <strong>non versionné</strong> (il n'est pas enregistré sur GitHub : il est listé dans <code>.gitignore</code>, <a href="#/deploiement">chapitre 16</a>) et recréé par la commande <code>npm ci</code>.</li>
  <li><code>package-lock.json</code> fige les versions exactes : <code>npm ci</code> installe exactement celles-ci, ce qui garantit que le Pi, le PC et GitHub ont les mêmes.</li>
  <li><code>devDependencies</code> (nodemon) ne servent qu'au développement, c'est-à-dire pendant qu'on écrit le code, pas pour faire tourner le vrai site.</li>
</ul>
<div class="note">Certaines bibliothèques (<code>sqlite3</code>, <code>sharp</code>) contiennent du <strong>code natif</strong> : du code déjà traduit (« compilé ») en langage machine pour un type de processeur précis. Il n'est donc pas le même sur le Pi et sur un PC. Si l'installation est abîmée, le site plante au démarrage : c'est pourquoi les guides (Raspberry, Windows) contiennent une étape de réparation « modules npm abîmés » et un piège spécifique à npm 12 / sqlite3.</div>

<h2>Express : recevoir une demande, envoyer une réponse</h2>
<p><strong>Express</strong> est la bibliothèque qui transforme Node en serveur web. On y déclare des <strong>routes</strong> : « quand une demande de telle méthode arrive sur tel chemin, exécute cette fonction ». <code>server.js</code> en contient environ 120.</p>
<pre data-source="server.js (extrait)"><code>app.get('/robots.txt', (req, res) =>
  res.type('text/plain').send('User-agent: *\nDisallow: /\n'));</code></pre>
<p>Cette route répond aux robots d'indexation (les programmes de Google et compagnie qui parcourent le web pour remplir leurs résultats de recherche) « n'indexez rien » : le site est personnel. La forme est toujours la même : <code>app.METHODE(chemin, [garde...], fonction)</code>, où la fonction reçoit <code>req</code> (la demande) et <code>res</code> (la réponse à construire).</p>

<h3>Les middlewares : une chaîne de contrôle</h3>
<p>Avant d'arriver à la route, une demande traverse une chaîne de petites fonctions appelées <strong>middlewares</strong>, chacune pouvant la modifier, la refuser ou la passer à la suivante avec <code>next()</code>. Dans PokéBot, la chaîne, dans l'ordre :</p>
<div class="flow col">
  <div class="box">1. En-têtes de sécurité (consignes au navigateur, <a href="#/securite">chapitre 6</a>)</div><span class="arrow">↓</span>
  <div class="box">2. Fichiers du site (<code>public/</code>) compressés et mis en cache</div><span class="arrow">↓</span>
  <div class="box">3. Compression des réponses JSON de plus de 2 Ko (format gzip, comme un fichier .zip)</div><span class="arrow">↓</span>
  <div class="box">4. Session (qui es-tu ?) puis garde <code>requireAuth</code> / <code>requireAdmin</code></div><span class="arrow">↓</span>
  <div class="box">5. La route elle-même (<code>/api/...</code>)</div>
</div>
<p>Les gardes <code>requireAuth</code> (connecté) et <code>requireAdmin</code> (administrateur) s'écrivent devant la fonction de la route. Presque toutes les routes de l'API sont en <code>requireAdmin</code> : sans être connecté en admin, on ne reçoit rien (chapitre 6).</p>

<h3>Servir le front</h3>
<p>Une ligne suffit à envoyer tout le dossier <code>public/</code> :</p>
<pre data-source="server.js"><code>app.use(express.static(PUBLIC_DIR, { cacheControl: false }));</code></pre>
<p>Express envoie alors <code>index.html</code>, <code>js/*.js</code>, <code>css/app.css</code>… tels quels au navigateur. Juste avant, un middleware maison compresse ces fichiers en gzip et gère le cache (les copies gardées par le navigateur, <a href="#/front">chapitre 5</a>) pour économiser le Pi et la bande passante.</p>

<h2>Le fichier .env et process.env</h2>
<p>Les réglages qui diffèrent d'une machine à l'autre, ou qui sont secrets, sont lus dans les <strong>variables d'environnement</strong> (des réglages nommés que le système donne au programme au démarrage), accessibles en JavaScript par <code>process.env.NOM</code>. En local, la bibliothèque <code>dotenv</code> les charge depuis un fichier <code>.env</code> (ligne <code>require('dotenv').config()</code>).</p>
<pre data-source="server.js"><code>const PORT = process.env.PORT || 3333;   // le port, 3333 si .env n'en dit rien</code></pre>
<p>Le modèle <code>.env.example</code> du dépôt liste les noms attendus (identifiant admin, jeton Discord, clés eBay, adresse publique du site…) <strong>sans valeurs</strong>. Le vrai <code>.env</code> n'existe que sur la machine qui héberge le site.</p>
<div class="securite">Règle d'or : un secret n'est jamais écrit dans le code ni dans un message. Il vit dans <code>.env</code> (ignoré par Git). Si un secret fuit, on le <em>change</em> chez le service concerné, on ne se contente pas de le supprimer du fichier.</div>

<h2>Le démarrage, étape par étape</h2>
<p>Quand <code>node server.js</code> est lancé, voici ce qui se passe, dans l'ordre du fichier :</p>
<ol>
  <li><strong>Réglage de Node</strong> (16 fils d'aide) puis chargement des bibliothèques (<code>require</code>) et du <code>.env</code>.</li>
  <li><strong>Journal en mémoire</strong> : tout <code>console.log/warn/error</code> est aussi recopié dans une liste de 500 lignes, affichée dans Réglages &gt; Serveur.</li>
  <li><strong>Santé des tâches</strong> : l'outil <code>healthTask</code> est prêt, l'état précédent est relu depuis <code>health-state.json</code>.</li>
  <li><strong>Ouverture de la base</strong> <code>prices.db</code>, mode WAL (<a href="#/base">chapitre 4</a>), création des tables manquantes (<code>CREATE TABLE IF NOT EXISTS</code>) et ajout des colonnes nouvelles.</li>
  <li><strong>Middlewares et routes</strong> déclarés.</li>
  <li><strong>Tâches de fond</strong> programmées avec <code>setInterval</code>, qui veut dire « répète ceci toutes les N millisecondes » (certaines après un délai, pour laisser le serveur respirer ; <a href="#/taches">chapitre 10</a>).</li>
  <li><strong>Écoute du port</strong> : <code>app.listen(PORT, …)</code>, puis connexion du bot Discord (<code>initDiscord()</code>).</li>
</ol>
<pre data-source="server.js (fin du fichier)"><code>const httpServer = app.listen(PORT, async () => {
  console.log('PokéBot démarré sur http://localhost:' + PORT);
  await initDiscord();
});</code></pre>
<p>À l'arrêt, le serveur suit une procédure propre : plus de nouvelle tâche, attente de celles en cours (5 s max), fermeture de Chromium, puis fermeture des bases. Sans cela, des erreurs « Database is closed » apparaissaient à chaque redémarrage automatique de 4h30 (<a href="#/raspberry">chapitre 13</a>).</p>

<h2>Comment lire server.js sans se perdre</h2>
<p>Les extraits de code de ce chapitre utilisent des briques de JavaScript (fonctions, flèches <code>=&gt;</code>, <code>await</code>, <code>||</code>) expliquées une à une dans l'annexe <a href="#/lire-code">Lire le JavaScript de PokéBot</a> : lis-la si une ligne te résiste.</p>
<p>Le fichier est long mais bien balisé : des commentaires en <code>// ── TITRE (date) ──</code> ouvrent chaque grande section, avec la date et la raison. Cherche :</p>
<ul>
  <li><code>app.get(</code> / <code>app.post(</code> : les routes ;</li>
  <li><code>CREATE TABLE</code> : les tables ;</li>
  <li><code>healthTask(</code> : les tâches de fond ;</li>
  <li><code>process.env.</code> : les réglages.</li>
</ul>
<div class="astuce">Les commentaires du code sont en français et datés : ils racontent <em>pourquoi</em> chaque morceau existe (une panne, une décision). C'est l'historique du projet, directement dans le fichier.</div>

<details class="quiz"><summary>Question : quelle différence entre <code>package.json</code> et <code>package-lock.json</code> ?</summary>
<p>Le premier liste les bibliothèques voulues avec des versions « souples » (<code>^14.15.3</code> = compatible). Le second fige les versions exactes réellement installées, pour que toutes les machines aient le même résultat.</p></details>
<details class="quiz"><summary>Question : pourquoi une lecture de fichier <em>synchrone</em> peut-elle geler le site ?</summary>
<p>Node n'a qu'un fil d'exécution : tant que <code>readFileSync</code> attend la carte SD, plus aucune autre demande n'est traitée. Les versions asynchrones laissent Node s'occuper du reste pendant l'attente.</p></details>
`});
