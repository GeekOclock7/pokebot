COURS.chapitre({
  id: "front",
  titre: "L'interface : HTML, CSS et JavaScript",
  resume: "Comment la page de PokéBot est construite : index.html, les sections et onglets, app.css et les thèmes, les fichiers JavaScript par onglet, les appels à l'API et le cache.",
  niveau: "débutant à intermédiaire",
  duree: "40 min",
  html: `
<p class="chapo">Tout ce que tu vois dans ton navigateur vient du dossier <code>public/</code>. Après ce chapitre, tu sauras quel fichier dessine quoi, comment un clic devient une demande au serveur, et pourquoi une modification apparaît (ou pas) chez toi.</p>
<div class="note"><strong>Si tu débutes</strong>, retiens : (1) la page est construite avec trois langages, HTML (le squelette), CSS (l'apparence) et JavaScript (les réactions aux clics) ; (2) quand tu cliques sur un onglet, le JavaScript demande les données au serveur puis remplit la page ; (3) si une modification n'apparaît pas, c'est souvent une vieille copie gardée en mémoire (le <strong>cache</strong>) : <code>Ctrl+F5</code> recharge tout.</div>

<h2>Les trois langages du navigateur</h2>
<p>Un navigateur comprend trois langages, chacun avec son rôle :</p>
<table>
<tr><th>Langage</th><th>Rôle</th><th>Comparaison</th><th>Dans PokéBot</th></tr>
<tr><td><strong>HTML</strong></td><td>la structure : titres, boutons, champs, tableaux</td><td>les murs d'une maison</td><td><code>public/index.html</code></td></tr>
<tr><td><strong>CSS</strong></td><td>l'apparence : couleurs, tailles, placement</td><td>la peinture et la déco</td><td><code>public/css/app.css</code>, <code>public/mobile.css</code></td></tr>
<tr><td><strong>JavaScript</strong></td><td>le comportement : réagir aux clics, demander des données, mettre la page à jour</td><td>l'électricité</td><td><code>public/js/*.js</code> (un fichier par onglet)</td></tr>
</table>
<p>PokéBot n'utilise <strong>aucun framework</strong> (une grosse boîte à outils toute faite pour construire des interfaces, comme React ou Vue) : c'est du JavaScript « natif », tel que le navigateur le comprend directement. Avantage : rien à transformer avant l'envoi (pas d'étape de « compilation »), les fichiers sont envoyés tels quels. Inconvénient : il faut un peu de rigueur pour que les fichiers ne se marchent pas dessus.</p>

<h2>Une seule page : index.html</h2>
<p>Le HTML est fait de <strong>balises</strong> : des mots entre chevrons, comme <code>&lt;header&gt;</code> (l'en-tête) ou <code>&lt;div&gt;</code> (une boîte), qui ouvrent et ferment chaque élément de la page. Le site est une <strong>application d'une seule page</strong> : le navigateur charge <code>index.html</code> une fois, puis le JavaScript remplace des morceaux de la page au lieu de charger une nouvelle page à chaque clic. Le fichier contient :</p>
<ul>
  <li>l'<strong>en-tête</strong> (<code>&lt;header&gt;</code>) : logo, boutons de section, recherche, bouton de thème, voyant Discord, zone de connexion ;</li>
  <li>le <strong>panneau de recherche</strong> (champ « Carte et numéro », filtres repliables, bouton Analyser) ;</li>
  <li>la <strong>zone de contenu</strong> <code>&lt;div class="content" id="contentArea"&gt;</code>, que le JavaScript remplit ;</li>
  <li>des <strong>fenêtres</strong> cachées (connexion, réglages Discord, tiroir « Cartes »…), affichées au besoin ;</li>
  <li>en bas, la liste des <strong>scripts</strong> à charger, dans l'ordre.</li>
</ul>
<pre data-source="public/index.html (fin du fichier, raccourci)"><code>&lt;script src="js/common.js?v=45"&gt;&lt;/script&gt;
&lt;script src="js/history.js?v=5"&gt;&lt;/script&gt;
&lt;script src="js/search.js?v=34"&gt;&lt;/script&gt;
…
&lt;script src="js/accueil.js?v=4"&gt;&lt;/script&gt;
&lt;script src="js/rapports.js?v=1"&gt;&lt;/script&gt;
&lt;script src="js/nav.js?v=8"&gt;&lt;/script&gt;</code></pre>
<p>L'ordre compte : <code>common.js</code> vient en premier car il définit les outils partagés ; <code>nav.js</code> vient en dernier car il « enveloppe » les fonctions des autres fichiers. Tous ces scripts partagent le même espace de noms (ils voient tous les mêmes noms, comme des pièces sans cloisons) : une fonction déclarée dans <code>common.js</code> (par exemple <code>escHtml</code>) est utilisable partout. Le <code>?v=45</code> à la fin de chaque adresse est expliqué plus bas, dans la partie sur le cache.</p>
<div class="note">Le <code>&lt;head&gt;</code> contient aussi <code>&lt;meta name="robots" content="noindex, nofollow"&gt;</code> (le site ne doit pas apparaître dans Google), un <code>manifest.webmanifest</code> et des icônes : depuis le 5 décembre 2026, le site peut être « installé » sur l'écran d'accueil du téléphone comme une appli. Il n'y a volontairement pas de mise en cache hors ligne : les prix affichés viennent toujours du serveur.</div>

<h2>Sections et onglets</h2>
<p>Depuis la réorganisation du 5 décembre 2026, l'interface a 4 sections (plus les Réglages du menu du compte), chacune avec ses onglets :</p>
<table>
<tr><th>Section (nom interne)</th><th>Onglets</th></tr>
<tr><td>Accueil (<code>accueil</code>)</td><td>tableau de bord</td></tr>
<tr><td>Cartes (<code>prix</code>)</td><td>Analyser, Cotes et catalogue, Mes analyses, Marché, Calculateur de lot</td></tr>
<tr><td>Veille (<code>veille</code>)</td><td>Cartes suivies, Ventes détectées, Sous la cote, Alertes Vinted, Radar restock, Analyses programmées</td></tr>
<tr><td>Mes cartes (<code>collection</code>)</td><td>Objectifs, Mon stock, Mes ventes</td></tr>
<tr><td>Réglages (<code>reglages</code>)</td><td>Santé des tâches, Serveur, Comptes, Discord</td></tr>
</table>
<p>Le mécanisme est simple : la section active est écrite sur la balise <code>&lt;body&gt;</code> (la balise qui contient toute la page visible), et le CSS n'affiche que les onglets de cette section. Le <code>localStorage</code> qui apparaît dans le code est la petite mémoire du navigateur, expliquée plus bas.</p>
<pre data-source="public/js/nav.js (applySectionUI)"><code>function applySectionUI(sec) {
  document.body.dataset.sec = sec;                      // &lt;body data-sec="veille"&gt;
  if (NAV_SECTIONS.includes(sec) &amp;&amp; sec !== 'reglages') { try { localStorage.setItem('pb-section', sec); } catch {} }
  …
}</code></pre>
<p>Les noms internes <code>prix</code> et <code>collection</code> sont restés (alors que les boutons affichent « Cartes » et « Mes cartes ») pour ne pas casser le CSS et les préférences déjà enregistrées.</p>

<h3>Changer d'onglet</h3>
<p>Un onglet est un bouton <code>.tab-btn</code> et un panneau <code>.tab-pane</code> (le point devant le nom désigne une <strong>classe</strong> : une étiquette posée sur des éléments HTML pour les retrouver et les styler en groupe). La fonction <code>switchTab</code> retire la classe <code>active</code> partout, puis la pose sur l'onglet voulu :</p>
<pre data-source="public/js/common.js (switchTab)"><code>function switchTab(id, btn) {
  document.querySelectorAll('.tab-pane').forEach(p =&gt; p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b =&gt; b.classList.remove('active'));
  document.getElementById('tab-' + id)?.classList.add('active');
  …
}</code></pre>
<p>Vocabulaire : <code>document</code> représente la page ; <code>querySelectorAll('.tab-pane')</code> trouve tous les éléments qui ont la classe <code>tab-pane</code> ; <code>getElementById</code> en trouve un par son identifiant. Cet arbre d'éléments que le JavaScript manipule s'appelle le <strong>DOM</strong>.</p>

<h3>Charger un onglet seulement quand on l'ouvre</h3>
<p>Charger les données de tous les onglets au démarrage serait lent (et fatigant pour le Pi). Une liste <code>_tabLoaded</code> retient les onglets déjà chargés : la première ouverture lance le chargement, les suivantes non.</p>
<pre data-source="public/js/nav.js"><code>if (!_tabLoaded.has(pid)) { _tabLoaded.add(pid); loadCotesTab(); }</code></pre>
<p>C'est le <strong>chargement paresseux</strong> (<em>lazy loading</em>).</p>

<h2>Un fichier JavaScript par onglet</h2>
<p>Chaque onglet a son fichier dans <code>public/js/</code>. Les principaux :</p>
<table>
<tr><th>Fichier</th><th>Rôle</th></tr>
<tr><td><code>common.js</code></td><td>Outils partagés : <code>API</code>, liste des séries <code>SERIES_DB</code>, <code>escHtml</code>, <code>fmtEur</code>, <code>toast</code>, <code>confirmModal</code>, thème, onglets, blocs de cote et courbe.</td></tr>
<tr><td><code>nav.js</code></td><td>Sections, onglets, souvenir du dernier onglet ouvert.</td></tr>
<tr><td><code>search.js</code></td><td>L'Analyse d'une carte.</td></tr>
<tr><td><code>cartes.js</code>, <code>cotes.js</code>, <code>fiche.js</code></td><td>Catalogue, onglet Cotes, fiche d'une carte.</td></tr>
<tr><td><code>planner.js</code></td><td>Cartes suivies (Suivi des prix).</td></tr>
<tr><td><code>detected.js</code>, <code>deals.js</code>, <code>vinted.js</code>, <code>radar.js</code></td><td>Ventes détectées, Sous la cote, Alertes Vinted, Radar restock.</td></tr>
<tr><td><code>goals.js</code>, <code>stock.js</code>, <code>ventes.js</code></td><td>Objectifs, Mon stock, Mes ventes.</td></tr>
<tr><td><code>market.js</code>, <code>lot.js</code>, <code>accueil.js</code></td><td>Marché, Calculateur de lot, tableau de bord.</td></tr>
<tr><td><code>sante.js</code>, <code>rapports.js</code>, <code>auth.js</code></td><td>Santé des tâches, rapports Discord par série, connexion et comptes.</td></tr>
<tr><td><code>history.js</code>, <code>bdd.js</code></td><td>Mes analyses (historique et « Base de données »).</td></tr>
</table>
<div class="astuce">Pour trouver le code d'un onglet : repère son nom dans <code>index.html</code> ou <code>nav.js</code>, puis ouvre le fichier du même nom. Chaque fichier commence par un commentaire qui explique son rôle et sa date.</div>

<h2>Parler au serveur : fetch et JSON</h2>
<p>Pour obtenir des données, le JavaScript envoie une demande HTTP à l'API du serveur (chapitres 1 et 3) avec <code>fetch</code>, puis lit la réponse JSON. Exemple réel, le chargement de l'onglet « Mon stock » :</p>
<pre data-source="public/js/stock.js (loadStockTab)"><code>async function loadStockTab() {
  const el = document.getElementById('stockContent');
  …
  el.innerHTML = '&lt;div class="no-res"&gt;Chargement…&lt;/div&gt;';
  const d = await fetch('/api/stock', { credentials: 'include' }).then(r =&gt; r.json()).catch(() =&gt; ({}));
  if (!d.success) { el.innerHTML = '&lt;div class="no-res"&gt;Impossible de charger le stock&lt;/div&gt;'; return; }
  _stock = { items: d.items, totals: d.totals, loading: false };
  …
}</code></pre>
<div class="flow">
  <div class="box">Clic sur « Mon stock »<small>stock.js</small></div><span class="arrow">→</span>
  <div class="box">GET /api/stock<small>avec le cookie de session</small></div><span class="arrow">→</span>
  <div class="box">server.js lit la base<small>répond en JSON</small></div><span class="arrow">→</span>
  <div class="box">stock.js écrit le HTML<small>innerHTML</small></div>
</div>
<ul>
  <li><code>credentials: 'include'</code> : envoie le cookie de connexion avec la demande (sans lui, le serveur répondrait « Non connecté », chapitre 6).</li>
  <li><code>innerHTML</code> : remplace le contenu d'un élément par du HTML construit en texte.</li>
  <li><code>d.success</code> : la réponse du serveur contient un champ <code>success</code> (« réussite ») qui vaut vrai ou faux ; <code>!d.success</code> se lit « si ce n'est pas une réussite ».</li>
  <li>La constante <code>API</code> de <code>common.js</code> vaut <code>window.location.origin</code> : l'adresse du site lui-même, qu'on soit sur <code>pokebot.local:3333</code> ou sur l'adresse publique.</li>
</ul>

<h3>Le piège de innerHTML : échapper les textes</h3>
<p>Un titre d'annonce eBay ou Vinted est écrit par un inconnu. S'il contenait du HTML (une balise <code>&lt;script&gt;</code>, par exemple) et qu'on le collait tel quel dans <code>innerHTML</code>, le navigateur l'exécuterait. D'où l'outil <code>escHtml</code>, utilisé partout avant d'afficher un texte venu de l'extérieur :</p>
<pre data-source="public/js/common.js (escHtml)"><code>function escHtml(str) {
  return String(str||'').replace(/&amp;/g,'&amp;amp;').replace(/&lt;/g,'&amp;lt;').replace(/&gt;/g,'&amp;gt;').replace(/"/g,'&amp;quot;').replace(/'/g,'&amp;#039;');
}</code></pre>
<p>Il remplace les caractères spéciaux du HTML par leur version « texte » : <code>&lt;</code> devient <code>&amp;lt;</code>, qui s'affiche comme un simple chevron. On reparle de cette attaque (le <strong>XSS</strong>) au <a href="#/securite">chapitre 6</a>. (Dans le code ci-dessus, <code>.replace(/&amp;/g, …)</code> veut dire « remplace partout le caractère &amp; par… » : la partie entre barres obliques est une <em>expression régulière</em>, un motif de recherche dans un texte.)</p>

<h3>localStorage : la petite mémoire du navigateur</h3>
<p>Certaines préférences restent dans ton navigateur, pas sur le serveur : le thème (<code>pb-theme</code>), la dernière section (<code>pb-section</code>), la dernière carte tapée, les filtres. C'est le <strong>localStorage</strong>, une petite mémoire propre à chaque navigateur et à chaque site. C'est pourquoi ton téléphone et ton PC peuvent avoir des thèmes différents.</p>

<h2>Le CSS : variables et thèmes clair/sombre</h2>
<p>Le style vient de <code>css/app.css</code>, plus <code>mobile.css</code> pour les petits écrans. Les couleurs ne sont pas écrites partout en dur : elles sont rangées dans des <strong>variables CSS</strong> (des noms qui remplacent une valeur ; les codes comme <code>#2563EB</code> sont des couleurs écrites en hexadécimal, ici un bleu) (les noms qui commencent par <code>--</code>), avec un jeu de valeurs par thème :</p>
<pre data-source="public/css/app.css (refonte visuelle B, 19 oct. 2026)"><code>html.light {
  --bg:#F6F6F7; --surface:#FFFFFF; --t1:#18181B; …
  --fire:#2563EB;   /* accent bleu */
}
html.dark {
  --bg:#0B0B0D; --surface:#141417; --t1:#E4E4E7; …
  --fire:#3B82F6;
}</code></pre>
<p>Changer de thème revient donc à changer <em>une</em> classe sur la balise <code>&lt;html&gt;</code> : toutes les couleurs suivent.</p>
<pre data-source="public/js/common.js (toggleTheme)"><code>function toggleTheme() {
  const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
  applyTheme(next); localStorage.setItem('pb-theme', next);
}</code></pre>
<p>Le style suit une décision fixe de l'utilisateur : appli « pro », gris neutres, un seul accent bleu, police Inter, ni néon ni emojis dans l'interface. La police Inter est servie par le site lui-même (<code>public/fonts/</code>), pas par Google : aucune requête vers l'extérieur.</p>
<div class="note">Le fichier <code>app.css</code> contient encore les couches de l'ancien style (variables <code>--plasma</code>, <code>--ice1</code>, <code>--fire</code>…) : la refonte du 19 octobre 2026 les <em>redéfinit</em> plutôt que de tout réécrire. Les noms ne correspondent donc plus toujours à la couleur (<code>--fire</code> est bleu).</div>

<h3>Le mobile</h3>
<p><code>mobile.css</code> utilise des <strong>media queries</strong> : des règles qui ne s'appliquent que sous une certaine largeur d'écran (<code>@media (max-width:600px)</code>). Sur téléphone, la rangée d'onglets est remplacée par une liste déroulante, construite automatiquement à partir des boutons par <code>syncMobileTabSelect</code> dans <code>common.js</code>.</p>

<h2>Quand une modification n'apparaît pas : le cache</h2>
<p>Le navigateur et Cloudflare gardent des copies des fichiers pour aller plus vite : c'est le <strong>cache</strong>. Problème classique : on modifie <code>common.js</code>, mais le navigateur continue d'utiliser l'ancienne copie.</p>
<p>La solution du projet : les adresses des scripts portent un <code>?v=…</code>. Depuis le 9 décembre 2026, le serveur remplace automatiquement ce numéro par une <strong>empreinte</strong> du contenu du fichier au moment d'envoyer <code>index.html</code>. Une empreinte (ou <em>hash</em>) est un court code calculé à partir du contenu : le moindre changement dans le fichier donne une empreinte complètement différente, comme une empreinte digitale. (Le code qui suit est avancé : retiens seulement l'idée.)</p>
<pre data-source="server.js (versionedIndexHtml)"><code>// index.html avec chaque src="x?v=…" / href="x?v=…" local remplacé par l'empreinte de x
function versionedIndexHtml(file) {
  …
  return readTextCached(file).replace(/\\b(src|href)="([^":?#]+)\\?v=[^"]*"/g, (m, attr, url) =&gt; {
    …
    const v = fileVersion(target);   // 10 premiers caractères du SHA-1 du fichier
    return v ? attr + '="' + url + '?v=' + v + '"' : m;
  });
}</code></pre>
<p>Un fichier modifié a donc une nouvelle empreinte, donc une nouvelle adresse, et le navigateur est obligé de le recharger. Les fichiers avec <code>?v=</code> sont gardés un an en cache ; <code>index.html</code>, lui, est revérifié à chaque visite. Les numéros écrits dans <code>index.html</code> ne servent plus à rien, il n'y a plus à les changer à la main (un oubli avait fait servir un ancien <code>common.js</code> par Cloudflare).</p>
<div class="astuce">Si une page semble « ancienne » après une mise à jour : recharge la page (sur PC, Ctrl+F5). Si ça ne suffit pas, vérifie que le serveur a bien redémarré sur le dernier code (chapitre 16).</div>

<h3>Compression</h3>
<p>Le serveur envoie aussi les fichiers de <code>public/</code> compressés en <strong>gzip</strong> (environ 4 fois moins lourds), et garde la version compressée en mémoire. Utile sur le Pi et sur une connexion mobile.</p>

<details class="quiz"><summary>Question : pourquoi <code>nav.js</code> est-il chargé en dernier ?</summary>
<p>Parce qu'il enveloppe des fonctions définies par les autres fichiers (<code>switchTab</code>, les ouvertures de panneaux). Elles doivent donc déjà exister quand il se charge.</p></details>
<details class="quiz"><summary>Question : à quoi sert <code>escHtml</code> ?</summary>
<p>À afficher un texte venu de l'extérieur (titre d'annonce, nom tapé par quelqu'un) comme du texte, sans que le navigateur interprète d'éventuelles balises HTML ou scripts cachés dedans.</p></details>
<details class="quiz"><summary>Question : tu passes en thème sombre sur ton PC. Pourquoi ton téléphone reste-t-il clair ?</summary>
<p>Le choix du thème est rangé dans le <code>localStorage</code> du navigateur (clé <code>pb-theme</code>), pas sur le serveur. Chaque appareil garde le sien.</p></details>
`});
