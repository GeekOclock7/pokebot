COURS.chapitre({
  id: "bases",
  titre: "Les notions de base d'un site web",
  resume: "Client, serveur, HTTP, API, JSON, base de données, processus, terminal : le vocabulaire commun.",
  niveau: "débutant",
  duree: "25 min",
  html: `
<p class="chapo">Avant de lire une seule ligne de PokéBot, il faut huit idées. Elles reviennent dans tous les chapitres suivants. Chacune est illustrée par ce que fait PokéBot.</p>

<h2>1. Client et serveur</h2>
<p>Un site web, c'est toujours une conversation entre deux programmes :</p>
<ul>
  <li>le <strong>client</strong> : ton navigateur (Chrome, Safari sur téléphone…). Il affiche des choses et envoie des demandes ;</li>
  <li>le <strong>serveur</strong> : un programme qui tourne en permanence sur une machine, qui reçoit les demandes et répond.</li>
</ul>
<div class="flow">
  <div class="box">Ton navigateur<small>client</small></div><span class="arrow">⇄</span>
  <div class="box">Internet</div><span class="arrow">⇄</span>
  <div class="box">Le Raspberry Pi<small>serveur PokéBot</small></div>
</div>
<p>Un « serveur » n'est donc pas forcément une grosse machine : c'est avant tout un <em>programme qui attend des demandes</em>. Le Raspberry Pi 3 (une carte de la taille d'une carte bancaire) en est un.</p>
<div class="astuce">Serveur = un programme qui écoute. La machine qui l'héberge est une autre question.</div>

<h2>2. Adresse IP, port et nom de domaine</h2>
<ul>
  <li>L'<strong>adresse IP</strong> identifie une machine sur un réseau (exemple : <code>192.168.1.128</code>, l'adresse du Pi chez toi).</li>
  <li>Le <strong>port</strong> identifie le programme visé sur cette machine. Une machine héberge plusieurs services : chacun écoute sur son numéro. PokéBot écoute sur le port <code>3333</code>.</li>
  <li>Le <strong>nom de domaine</strong> est un surnom lisible : <code>pokebot.geekoclock.fr</code> pointe vers ton site, <code>pokebot.local</code> vers le Pi dans ta maison.</li>
</ul>
<p>Donc <code>http://pokebot.local:3333</code> veut dire : « la machine appelée pokebot.local, le programme au port 3333 ».</p>
<p><code>localhost</code> (ou <code>127.0.0.1</code>) signifie « cette machine-ci ». Sur le Pi, <code>http://127.0.0.1:3333</code> atteint PokéBot sans passer par le réseau.</p>

<h2>3. HTTP : le langage de la conversation</h2>
<p>Navigateur et serveur se parlent avec un protocole appelé <strong>HTTP</strong> (<strong>HTTPS</strong> quand c'est chiffré, le cadenas du navigateur). Une demande contient :</p>
<ul>
  <li>une <strong>méthode</strong> : <code>GET</code> (lire), <code>POST</code> (envoyer/créer), <code>PUT</code> (modifier), <code>DELETE</code> (supprimer) ;</li>
  <li>un <strong>chemin</strong> : <code>/api/stock</code>, <code>/api/goals/12</code>…</li>
  <li>des <strong>en-têtes</strong> (informations annexes : ta session, la langue…) et parfois un <strong>corps</strong> (les données envoyées).</li>
</ul>
<p>La réponse contient un <strong>code de statut</strong> : <code>200</code> = OK, <code>304</code> = rien de changé, <code>401</code> = non connecté, <code>403</code> = interdit, <code>404</code> = introuvable, <code>429</code> = trop de demandes, <code>500</code> = bug du serveur, <code>502/530</code> = le serveur derrière Cloudflare ne répond pas (ce que tu vois quand le Pi est gelé).</p>
<pre data-source="Exemple : une demande vue du côté de PokéBot"><code>GET /api/stock HTTP/1.1
Cookie: connect.sid=…   (ta session : prouve que tu es connecté)

→ réponse : 200 OK, corps = la liste de ton stock au format JSON</code></pre>

<h2>4. Les trois langages d'une page web</h2>
<table>
<tr><th>Langage</th><th>Rôle</th><th>Dans PokéBot</th></tr>
<tr><td><strong>HTML</strong></td><td>La structure : titres, boutons, tableaux.</td><td><code>public/index.html</code></td></tr>
<tr><td><strong>CSS</strong></td><td>L'apparence : couleurs, tailles, thèmes clair/sombre.</td><td><code>public/css/app.css</code>, <code>mobile.css</code></td></tr>
<tr><td><strong>JavaScript</strong></td><td>Le comportement : réagir aux clics, demander des données au serveur, remplir la page.</td><td><code>public/js/*.js</code> (un fichier par onglet)</td></tr>
</table>
<p>Ces trois fichiers sont <strong>envoyés tels quels</strong> à ton navigateur, qui les exécute <em>chez toi</em>. C'est ce qu'on appelle le <strong>front</strong> (ou « côté client »). Le code qui reste sur le Pi (<code>server.js</code>…) s'appelle le <strong>back</strong> (ou « côté serveur »).</p>
<div class="attention">Tout ce qui est dans <code>public/</code> est lisible par n'importe quel visiteur. On n'y met donc <strong>jamais</strong> de secret : les clés eBay, le jeton Discord et les mots de passe ne sont que côté serveur.</div>

<h2>5. API et JSON</h2>
<p>Une <strong>API</strong> est une porte d'entrée prévue pour les <em>programmes</em> (pas pour les humains) : on envoie une demande précise, on reçoit des données. Deux sortes d'API interviennent dans PokéBot :</p>
<ul>
  <li>l'<strong>API de PokéBot lui-même</strong> : le front demande à <code>/api/stock</code> la liste du stock ;</li>
  <li>des <strong>API externes</strong> : PokéBot demande à eBay (API Browse) ou à TCGdex des informations sur des cartes.</li>
</ul>
<p>Les données voyagent au format <strong>JSON</strong> : du texte structuré, lisible par un humain et par un programme.</p>
<pre data-source="Exemple de JSON (inventé, de la forme d'une réponse de PokéBot)"><code>{
  "card_name": "Dracaufeu",
  "card_number": "4/102",
  "price": 245.0,
  "currency": "€"
}</code></pre>
<p>Les accolades <code>{ }</code> contiennent des paires « nom : valeur », les crochets <code>[ ]</code> des listes.</p>

<h2>6. Base de données</h2>
<p>Un programme qui s'arrête perd tout ce qu'il a en mémoire. Pour garder les ventes, les cotes, ton stock, il faut les écrire sur disque : c'est le rôle de la <strong>base de données</strong>. PokéBot utilise <strong>SQLite</strong> : toute la base tient dans un seul fichier, <code>prices.db</code> (environ 200 Mo), sans programme séparé à installer.</p>
<p>Une base est faite de <strong>tables</strong>, comme des feuilles de tableur : chaque ligne est un enregistrement, chaque colonne une information. On l'interroge avec le langage <strong>SQL</strong> :</p>
<pre data-source="Exemple de requête SQL (simplifiée)"><code>SELECT card_name, price FROM sold_items WHERE card_name = 'Pikachu' ORDER BY sold_date DESC LIMIT 10;</code></pre>
<p>Traduction : « donne-moi le nom et le prix des 10 dernières ventes de Pikachu ». Le chapitre 4 détaille les tables de PokéBot.</p>

<h2>7. Processus, service, tâche de fond</h2>
<ul>
  <li>Un <strong>processus</strong> est un programme en cours d'exécution. Quand tu lances <code>node server.js</code>, un processus Node.js naît.</li>
  <li>Un <strong>service</strong> est un processus que le système démarre tout seul au démarrage de la machine et relance s'il plante. Sur le Pi, PokéBot et le tunnel Cloudflare sont des services (gérés par <code>systemd</code>, chapitre 13).</li>
  <li>Une <strong>tâche de fond</strong> est un travail que le serveur fait seul, sans que personne le demande : vérifier des annonces Vinted toutes les 30 secondes, recalculer des cotes… Le chapitre 10 les décrit.</li>
</ul>

<h2>8. Terminal, ligne de commande, SSH</h2>
<p>Le <strong>terminal</strong> (PowerShell sur Windows, bash sur le Pi) permet de donner des ordres en tapant du texte. Le Pi n'a ni écran ni clavier branchés : tu le pilotes avec <strong>SSH</strong>, qui ouvre un terminal sur le Pi depuis ton PC.</p>
<pre data-source="Se connecter au Pi (depuis PowerShell)"><code>ssh geekoclock@pokebot.local</code></pre>
<p>Après connexion, tout ce que tu tapes s'exécute <em>sur le Pi</em>. C'est ainsi que sont lancés les scripts <code>.sh</code> du dossier <code>deploy/</code>.</p>

<h2>Récapitulatif en un schéma</h2>
<div class="schema"><pre>Navigateur (HTML + CSS + JavaScript, le « front »)
      │  demandes HTTP : GET /api/stock …
      ▼
Serveur Node.js (server.js, le « back »)
      │  ├─ lit / écrit ───────────► prices.db (SQLite)
      │  ├─ appelle ───────────────► eBay, Vinted, TCGdex (APIs externes)
      │  └─ envoie des messages ───► Discord
      ▼
Réponse JSON → le JavaScript du navigateur remplit la page</pre></div>

<details class="quiz"><summary>Question : pourquoi la clé eBay ne peut-elle pas être dans <code>public/js/search.js</code> ?</summary>
<p>Parce que tout fichier de <code>public/</code> est envoyé au navigateur de n'importe quel visiteur, qui peut le lire. La clé reste dans <code>.env</code>, lue uniquement par <code>server.js</code> ; c'est le serveur qui appelle eBay et renvoie seulement le résultat.</p></details>
<details class="quiz"><summary>Question : que veut dire une erreur 530 sur pokebot.geekoclock.fr ?</summary>
<p>Cloudflare est joignable, mais il n'arrive plus à joindre le serveur derrière lui : en pratique, le Pi est éteint ou figé. Voir les chapitres 14 et 18.</p></details>
`});
