COURS.chapitre({
  id: "bases",
  titre: "Les notions de base d'un site web",
  resume: "Client, serveur, HTTP, API, JSON, base de données, processus, terminal : le vocabulaire commun.",
  niveau: "débutant",
  duree: "25 min",
  html: `
<p class="chapo">Avant de lire une seule ligne de PokéBot, il faut neuf idées. Elles reviennent dans tous les chapitres suivants. Chacune est illustrée par ce que fait PokéBot.</p>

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
<p>Un « serveur » n'est donc pas forcément une grosse machine : c'est avant tout un <em>programme qui attend des demandes</em>. Le Raspberry Pi 3 (un ordinateur complet de la taille d'une carte bancaire) en est un.</p>
<div class="astuce">Serveur = un programme qui écoute. La machine qui l'héberge est une autre question.</div>

<h2>2. Adresse IP, port et nom de domaine</h2>
<ul>
  <li>L'<strong>adresse IP</strong> identifie une machine sur un réseau (exemple : <code>192.168.1.128</code>, l'adresse du Pi chez toi).</li>
  <li>Le <strong>port</strong> identifie le programme visé sur cette machine. Une machine héberge plusieurs services : chacun écoute sur son numéro. PokéBot écoute sur le port <code>3333</code>.</li>
  <li>Le <strong>nom de domaine</strong> est un surnom lisible : <code>pokebot.geekoclock.fr</code> pointe vers ton site, <code>pokebot.local</code> vers le Pi dans ta maison (ce nom en <code>.local</code> est annoncé par le Pi lui-même sur le Wi-Fi de la maison ; il ne marche pas depuis l'extérieur).</li>
</ul>
<p>Donc <code>http://pokebot.local:3333</code> veut dire : « la machine appelée pokebot.local, le programme au port 3333 ».</p>
<p><code>localhost</code> (ou <code>127.0.0.1</code>) signifie « cette machine-ci ». Sur le Pi, <code>http://127.0.0.1:3333</code> atteint PokéBot sans passer par le réseau.</p>

<h2>3. HTTP : le langage de la conversation</h2>
<p>Navigateur et serveur se parlent avec un <strong>protocole</strong> (un ensemble de règles communes, comme une langue partagée) appelé <strong>HTTP</strong>. <strong>HTTPS</strong> est la même chose, mais <em>chiffrée</em> : la conversation est brouillée pour que personne ne puisse la lire en route. C'est le cadenas affiché par le navigateur. Une demande contient :</p>
<ul>
  <li>une <strong>méthode</strong> : <code>GET</code> (lire), <code>POST</code> (envoyer/créer), <code>PUT</code> (modifier), <code>DELETE</code> (supprimer) ;</li>
  <li>un <strong>chemin</strong> : <code>/api/stock</code>, <code>/api/goals/12</code>…</li>
  <li>des <strong>en-têtes</strong> (informations annexes : ta session, la langue…) et parfois un <strong>corps</strong> (les données envoyées).</li>
</ul>
<p>La réponse contient un <strong>code de statut</strong> : <code>200</code> = OK, <code>304</code> = rien de changé, <code>401</code> = non connecté, <code>403</code> = interdit, <code>404</code> = introuvable, <code>429</code> = trop de demandes, <code>500</code> = bug du serveur, <code>502/530</code> = le serveur derrière Cloudflare ne répond pas (ce que tu vois quand le Pi est gelé). <strong>Cloudflare</strong> est le service qui rend ton site joignable depuis Internet ; il est expliqué au <a href="#/cloudflare">chapitre 14</a>.</p>
<p>Pas besoin de retenir tous ces codes : retiens juste que <strong>2xx = ça va</strong>, <strong>4xx = la demande pose problème</strong> (pas connecté, interdit, introuvable), <strong>5xx = le serveur a un problème</strong>.</p>
<pre data-source="Exemple : une demande vue du côté de PokéBot"><code>GET /api/stock HTTP/1.1
Cookie: connect.sid=…   (ton ticket de connexion : prouve que tu es connecté, voir chapitre 6)

→ réponse : 200 OK, corps = la liste de ton stock au format JSON</code></pre>

<h2>4. Les trois langages d'une page web</h2>
<table>
<tr><th>Langage</th><th>Rôle</th><th>Dans PokéBot</th></tr>
<tr><td><strong>HTML</strong></td><td>La structure : titres, boutons, tableaux.</td><td><code>public/index.html</code></td></tr>
<tr><td><strong>CSS</strong></td><td>L'apparence : couleurs, tailles, thèmes clair/sombre.</td><td><code>public/css/app.css</code>, <code>mobile.css</code></td></tr>
<tr><td><strong>JavaScript</strong></td><td>Le comportement : réagir aux clics, demander des données au serveur, remplir la page.</td><td><code>public/js/*.js</code> (un fichier par onglet)</td></tr>
</table>
<p>Ces fichiers sont <strong>envoyés tels quels</strong> à ton navigateur, qui les exécute <em>chez toi</em>. C'est ce qu'on appelle le <strong>front</strong> (ou « côté client »). Le code qui reste sur le Pi (<code>server.js</code>…) s'appelle le <strong>back</strong> (ou « côté serveur »).</p>
<div class="attention">Tout ce qui est dans <code>public/</code> est lisible par n'importe quel visiteur. On n'y met donc <strong>jamais</strong> de secret : les clés eBay, le jeton Discord et les mots de passe ne sont que côté serveur.</div>

<h2>5. API et JSON</h2>
<p>Une <strong>API</strong> (de l'anglais <em>Application Programming Interface</em>, « interface de programmation ») est une porte d'entrée prévue pour les <em>programmes</em> (pas pour les humains) : on envoie une demande précise, on reçoit des données. Deux sortes d'API interviennent dans PokéBot :</p>
<ul>
  <li>l'<strong>API de PokéBot lui-même</strong> : le front demande à <code>/api/stock</code> la liste du stock ;</li>
  <li>des <strong>API externes</strong> : PokéBot demande à eBay (API Browse) ou à TCGdex des informations sur des cartes.</li>
</ul>
<p>Les données voyagent au format <strong>JSON</strong> (prononcé « djeï-sonne ») : du texte structuré, lisible par un humain et par un programme.</p>
<pre data-source="Exemple de JSON (inventé, de la forme d'une réponse de PokéBot)"><code>{
  "card_name": "Dracaufeu",
  "card_number": "4/102",
  "price": 245.0,
  "currency": "€"
}</code></pre>
<p>Les accolades <code>{ }</code> contiennent des paires « nom : valeur », les crochets <code>[ ]</code> des listes.</p>

<h2>6. Base de données</h2>
<p>Un programme qui s'arrête perd tout ce qu'il a en mémoire. Pour garder les ventes, les cotes, ton stock, il faut les écrire sur disque : c'est le rôle de la <strong>base de données</strong>. PokéBot utilise <strong>SQLite</strong> : toute la base tient dans un seul fichier, <code>prices.db</code> (environ 200 Mo, soit 200 mégaoctets : à peu près le poids de 50 photos de téléphone), sans programme séparé à installer.</p>
<p>Une base est faite de <strong>tables</strong>, comme des feuilles de tableur : chaque ligne est un enregistrement, chaque colonne une information. On l'interroge avec le langage <strong>SQL</strong> (prononcé « èss-ku-èl »), fait de mots anglais : <code>SELECT</code> = choisir, <code>FROM</code> = depuis, <code>WHERE</code> = là où, <code>ORDER BY</code> = trier par, <code>DESC</code> = du plus récent au plus ancien, <code>LIMIT</code> = au maximum :</p>
<pre data-source="Exemple de requête SQL (simplifiée)"><code>SELECT card_name, price FROM sold_items WHERE card_name = 'Pikachu' ORDER BY sold_date DESC LIMIT 10;</code></pre>
<p>Traduction : « donne-moi le nom et le prix des 10 dernières ventes de Pikachu ». Le chapitre 4 détaille les tables de PokéBot.</p>

<h2>7. Processus, service, tâche de fond</h2>
<ul>
  <li>Un <strong>processus</strong> est un programme en cours d'exécution. Quand tu lances <code>node server.js</code>, un processus Node.js naît.</li>
  <li>Un <strong>service</strong> est un processus que le système démarre tout seul au démarrage de la machine et relance s'il plante. Sur le Pi, PokéBot et le tunnel Cloudflare sont des services (gérés par <code>systemd</code>, le « chef d'orchestre » du démarrage sous Linux, <a href="#/raspberry">chapitre 13</a>).</li>
  <li>Une <strong>tâche de fond</strong> est un travail que le serveur fait seul, sans que personne le demande : vérifier des annonces Vinted toutes les 30 secondes, recalculer des cotes… Le chapitre 10 les décrit.</li>
</ul>

<h2>8. Terminal, ligne de commande, SSH</h2>
<p>Le <strong>terminal</strong> (PowerShell sur Windows, bash sur le Pi) est une fenêtre où l'on donne des ordres à l'ordinateur en tapant du texte, au lieu de cliquer. Le Pi fonctionne sous <strong>Linux</strong>, un système d'exploitation (l'équivalent de Windows) très répandu sur les serveurs. Le Pi n'a ni écran ni clavier branchés : tu le pilotes avec <strong>SSH</strong> (<em>Secure Shell</em>, « terminal sécurisé »), qui ouvre un terminal sur le Pi depuis ton PC, à travers le réseau, de façon chiffrée.</p>
<pre data-source="Se connecter au Pi (depuis PowerShell)"><code>ssh geekoclock@pokebot.local</code></pre>
<p>Lecture : « ouvre un terminal sécurisé sur la machine <code>pokebot.local</code>, en tant qu'utilisateur <code>geekoclock</code> ».</p>
<p>Après connexion, tout ce que tu tapes s'exécute <em>sur le Pi</em>. Si tu n'as jamais ouvert de terminal, l'annexe <a href="#/terminal">Le terminal : premiers pas</a> t'apprend à t'y repérer et à distinguer les commandes sans danger des autres. C'est ainsi que sont lancés les scripts <code>.sh</code> du dossier <code>deploy/</code> (un <strong>script</strong> est un fichier qui contient une liste de commandes à exécuter d'un coup ; <code>.sh</code> pour Linux, <code>.ps1</code> pour Windows).</p>

<h2>9. Lire une ligne de code sans paniquer</h2>
<p>Tu croiseras beaucoup d'extraits de code. Pas besoin de savoir programmer pour en saisir l'idée : il suffit de reconnaître quelques briques.</p>
<table>
<tr><th>Brique</th><th>Ce que c'est</th><th>Exemple</th></tr>
<tr><td><strong>Variable</strong> / constante</td><td>Une boîte avec un nom, qui contient une valeur. <code>const</code> = une boîte dont la valeur ne change plus.</td><td><code>const PORT = 3333;</code></td></tr>
<tr><td><strong>Fonction</strong></td><td>Une recette nommée : une suite d'instructions qu'on peut lancer (« appeler ») quand on veut, en lui donnant des ingrédients entre parenthèses.</td><td><code>median(prix)</code> calcule la médiane des prix donnés</td></tr>
<tr><td><strong>Condition</strong></td><td>« Si… alors… ». <code>if</code> veut dire « si ».</td><td><code>if (!row) …</code> = « s'il n'y a pas de ligne, alors… » (le <code>!</code> veut dire « pas »)</td></tr>
<tr><td><strong>Bibliothèque</strong></td><td>Du code écrit par d'autres, qu'on réutilise au lieu de tout réécrire.</td><td><code>express</code>, <code>sqlite3</code> (<a href="#/serveur">chapitre 3</a>)</td></tr>
<tr><td><strong>Commentaire</strong></td><td>Une note pour les humains, ignorée par l'ordinateur.</td><td><code>// le port, 3333 par défaut</code></td></tr>
</table>
<p>Exemple réel, mot à mot :</p>
<pre data-source="server.js"><code>const PORT = process.env.PORT || 3333;</code></pre>
<ul>
  <li><code>const PORT =</code> : « je crée une boîte nommée PORT, qui vaut… » ;</li>
  <li><code>process.env.PORT</code> : « … le réglage PORT de la machine (lu dans le fichier <code>.env</code>)… » ;</li>
  <li><code>|| 3333</code> : « … ou, s'il n'existe pas, 3333 » (<code>||</code> se lit « ou sinon ») ;</li>
  <li><code>;</code> : fin de l'instruction, comme un point à la fin d'une phrase.</li>
</ul>
<div class="astuce">Pour aller plus loin dans la lecture du code, voir l'annexe <a href="#/lire-code">Lire le JavaScript de PokéBot</a>. Face à un bloc de code, lis d'abord les noms (ils sont souvent parlants : <code>loadStockTab</code> = « charger l'onglet stock ») et les commentaires en français. C'est suffisant pour suivre le cours.</div>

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
