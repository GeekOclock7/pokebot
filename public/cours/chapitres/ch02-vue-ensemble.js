COURS.chapitre({
  id: "vue-ensemble",
  titre: "PokéBot en une heure : la vue d'ensemble",
  resume: "Le but, les sections du site, les fichiers du dépôt, les données et les machines : la carte complète avant de zoomer.",
  niveau: "débutant",
  duree: "30 min",
  html: `
<p class="chapo">Ce chapitre est la carte du territoire. Chaque pièce citée ici a son propre chapitre ensuite : si un mot n'est pas encore clair, c'est normal, il sera expliqué plus loin (et le <a href="#/glossaire">glossaire</a> le résume en une phrase).</p>
<div class="note"><strong>Où en est-on ?</strong> Ce cours est écrit mi-décembre 2026, au moment où PokéBot déménage du Raspberry Pi (le petit ordinateur qui l'a hébergé depuis octobre) vers un PC portable Windows. Les chapitres décrivent donc les deux machines : le Pi tel qu'il a fonctionné (<a href="#/raspberry">chapitre 13</a>) et le PC tel que la migration le prépare (<a href="#/migration-pc">chapitre 17</a>). Le code, lui, est le même sur les deux.</div>

<h2>Le problème que PokéBot résout</h2>
<p>Tu revends des cartes Pokémon sur le marché français. Les sites de cotes existants sont rarement à jour pour le marché FR et mélangent langues, états et cartes gradées (une carte <em>gradée</em> a été notée par un organisme spécialisé, comme PSA, puis scellée dans une coque : elle se vend bien plus cher). PokéBot construit <strong>son propre historique de ventes</strong> (eBay et Vinted) puis en tire trois choses :</p>
<ol>
  <li><strong>combien vaut une carte</strong> : la <em>cote</em>, par variante (Normale, Reverse…, voir le <a href="#/glossaire">glossaire</a>) et par état ;</li>
  <li><strong>où sont les bonnes affaires</strong> : annonces sous la cote, alertes Vinted, retours en stock (<em>restock</em>) de produits dans les boutiques ;</li>
  <li><strong>la gestion de ta collection et de tes ventes</strong> : objectifs, stock, ventes, rappels.</li>
</ol>

<h2>Les pièces du puzzle</h2>
<div class="schema"><pre>                        ┌────────────────────────────┐
  eBay (API Browse) ───►│                            │───► Discord (alertes, rapports, /cote)
  Vinted (pages web) ──►│   server.js  (Node.js)     │
  TCGdex (catalogue) ──►│   + cote.js (calcul prix)  │◄──► prices.db (SQLite, ~200 Mo)
                        │   + tâches de fond         │
                        └─────────────▲──────────────┘
                                      │ HTTP (JSON)
                        ┌─────────────┴──────────────┐
                        │ Navigateur : public/       │
                        │ index.html + css + js/     │
                        └────────────────────────────┘</pre></div>
<p>Un seul programme (<code>server.js</code>, ~9 300 lignes, soit l'équivalent d'un livre de 200 pages) fait presque tout : il sert les pages du site, répond à l'API, exécute les tâches de fond et pilote le bot Discord. Ce n'est pas l'architecture qu'on enseigne en école (on découperait en plusieurs services), mais pour un outil personnel sur un Raspberry Pi à 1 Go de mémoire, un seul processus (un seul programme en marche, <a href="#/bases">chapitre 1</a>) est le choix le plus économe.</p>

<h2>Les sections du site</h2>
<table>
<tr><th>Section</th><th>Contenu</th></tr>
<tr><td><strong>Accueil</strong></td><td>Tableau de bord : objectifs, ventes récentes, état.</td></tr>
<tr><td><strong>Cartes</strong></td><td>Analyser une carte (une <em>Analyse</em> = une recherche de prix lancée à la main pour une carte), Cotes et catalogue, Mes analyses, Marché (hausses/baisses), Calculateur de lot.</td></tr>
<tr><td><strong>Veille</strong></td><td>Cartes suivies, Ventes détectées, Sous la cote, Alertes Vinted, Radar restock, Analyses programmées.</td></tr>
<tr><td><strong>Mes cartes</strong></td><td>Objectifs, Mon stock, Mes ventes.</td></tr>
<tr><td><strong>Réglages</strong> (menu du compte)</td><td>Santé des tâches, Serveur (redémarrer), Comptes, Discord.</td></tr>
</table>
<p>Il n'y a qu'un compte administrateur ; les inscriptions sont fermées ; le site demande une connexion partout.</p>

<h2>Les fichiers du dépôt</h2>
<table>
<tr><th>Fichier / dossier</th><th>Rôle</th><th>Chapitre</th></tr>
<tr><td><code>server.js</code></td><td>Le serveur : routes de l'API, tâches de fond, bot Discord.</td><td>3, 6, 10, 11</td></tr>
<tr><td><code>cote.js</code></td><td>Le moteur de cote : le calcul du prix à partir des ventes.</td><td>7</td></tr>
<tr><td><code>image-match.js</code></td><td>Comparaison de photos (avec la bibliothèque OpenCV), faite à part pour ne pas ralentir le site.</td><td>12</td></tr>
<tr><td><code>cardmarket.js</code></td><td>Guide des prix CardMarket republié par TCGdex (comparaison seulement).</td><td>9</td></tr>
<tr><td><code>rapports-series.js</code></td><td>Rapport Discord hebdomadaire par série.</td><td>11</td></tr>
<tr><td><code>reprints.json</code></td><td>Table des réimpressions (Collection Classique, 30 ans…).</td><td>7</td></tr>
<tr><td><code>public/</code></td><td>L'interface : <code>index.html</code>, <code>css/</code>, <code>js/</code> (un fichier par onglet), polices, icônes.</td><td>5</td></tr>
<tr><td><code>deploy/</code></td><td>Scripts et guides pour installer, mettre à jour, sauvegarder, migrer.</td><td>13 à 17</td></tr>
<tr><td><code>package.json</code></td><td>Liste des bibliothèques utilisées et commandes de démarrage.</td><td>3</td></tr>
<tr><td><code>.env.example</code> / <code>.gitignore</code></td><td>Modèle des réglages secrets / ce que Git ne doit jamais envoyer.</td><td>6, 16</td></tr>
</table>

<h2>Les données : qui est où</h2>
<p>Seul le <em>code</em> est sur GitHub. Les <em>données</em> et les <em>secrets</em> restent sur la machine qui fait tourner le site :</p>
<table>
<tr><th>Fichier</th><th>Contenu</th></tr>
<tr><td><code>prices.db</code></td><td>Tout l'historique : annonces suivies, ventes, cotes précalculées, catalogue, objectifs, stock, alertes, comptes…</td></tr>
<tr><td><code>sessions.db</code></td><td>Les sessions de connexion.</td></tr>
<tr><td><code>tracking.json</code>, <code>config.json</code>, <code>tasks.json</code></td><td>Suivi manuel, réglages, analyses programmées.</td></tr>
<tr><td><code>ebay-cookies.json</code></td><td>Session eBay : les « cookies » (petits tickets de connexion, <a href="#/securite">chapitre 6</a>) qui permettent d'ouvrir eBay comme si tu étais connecté.</td></tr>
<tr><td><code>.env</code></td><td>Les secrets : mot de passe admin, jeton Discord, clés eBay. <em>(valeurs jamais recopiées ici)</em></td></tr>
</table>
<div class="securite">Le fichier <code>.gitignore</code> liste tout cela pour que Git refuse de l'envoyer sur GitHub. C'est ce qui permet d'avoir un dépôt public (le code est consultable par tous sur GitHub) sans fuite de données.</div>

<h2>Les machines et services autour</h2>
<div class="flow">
  <div class="box">GitHub<small>le code (référence)</small></div><span class="arrow">→</span>
  <div class="box">Raspberry Pi 3<small>fait tourner le site 24 h/24</small></div><span class="arrow">→</span>
  <div class="box">Cloudflare<small>tunnel + nom de domaine</small></div><span class="arrow">→</span>
  <div class="box">pokebot.geekoclock.fr<small>ton site en ligne</small></div>
</div>
<ul>
  <li><strong>Raspberry Pi 3</strong> (1 Go de RAM) : héberge tout. C'est lui qui est instable en ce moment (alimentation suspectée), d'où le projet de migration vers un PC portable Windows (chapitre 17).</li>
  <li><strong>Cloudflare</strong> : une entreprise qui rend le Pi joignable depuis Internet sans ouvrir ta box (chapitre 14).</li>
  <li><strong>GitHub</strong> : le code de référence ; toute modification passe par une <em>pull request</em>, une proposition de changement que tu relis et acceptes (chapitre 16).</li>
  <li><strong>Discord</strong> : reçoit les alertes et les rapports, accepte les commandes <code>/cote</code> et <code>/manque</code> (chapitre 11).</li>
</ul>

<h2>Les règles du jeu choisies par toi</h2>
<p>Certaines décisions ne sont pas techniques mais structurent tout le code. Elles sont écrites dans le fichier <code>CLAUDE.md</code> sous le titre « décisions fixes » :</p>
<ul>
  <li><strong>Pas de contournement des protections</strong> des sites (pas de navigateur « maquillé » pour se faire passer pour un humain, pas de <em>proxys</em> pour cacher son adresse, pas de <em>scraping</em> (lecture automatique de pages) de CardMarket ou PokéCardex). C'est pour cela qu'eBay est lu par son API officielle. Le Chromium qui ouvre la page « Vendus » d'eBay pour les Analyses est un navigateur ordinaire : l'ancien module « stealth » (furtif), reste du projet de départ, a été retiré le 16 décembre 2026 pour respecter cette règle (détails au <a href="#/ebay">chapitre 8</a>).</li>
  <li><strong>Le Pi doit rester petit et poli</strong> : une seule requête eBay à la fois, 2 onglets Chromium (le navigateur que le serveur pilote tout seul) au plus, tout étalé dans la journée.</li>
  <li><strong>Un seul ordinateur à la fois</strong> fait tourner PokéBot, sinon le bot Discord est connecté deux fois.</li>
  <li><strong>La cote</strong> suit des règles précises : prix affiché, français uniquement, état « Near Mint / Mint / Excellent » (cartes en très bon état), période adaptative, médiane robuste (le prix « du milieu », chapitre 7).</li>
</ul>

<h2>Un exemple de bout en bout</h2>
<p>Suivons une carte, de l'annonce à l'alerte :</p>
<ol>
  <li>Une tâche de fond (<code>ebay-series</code>) interroge l'API eBay pour une série et range les annonces trouvées dans <code>tracked_listings</code> (la table des annonces suivies de la base de données).</li>
  <li>Plus tard, <code>ebay-checks</code> relit ces annonces ; si l'une a disparu, elle est marquée « vendue » et copiée dans <code>sold_items</code>.</li>
  <li><code>cote.js</code> prend les ventes récentes de cette carte, écarte les valeurs aberrantes (les prix anormalement hauts ou bas) et calcule la médiane : c'est la cote, stockée dans <code>card_cotes</code>.</li>
  <li>Une annonce Vinted correspond à une alerte que tu avais créée : son prix est comparé à la cote (verdict 🟢 🟡 🔴).</li>
  <li>Le serveur envoie une alerte avec photo sur Discord.</li>
  <li>Tu ouvres le site : <code>public/js/vinted.js</code> demande <code>/api/vinted-alerts</code> et affiche la liste.</li>
</ol>
<p>Chaque étape sera détaillée dans un chapitre. Retiens surtout le schéma : <strong>des tâches de fond remplissent la base, le calcul de cote la transforme en prix, le site et Discord l'affichent</strong>.</p>

<details class="quiz"><summary>Question : pourquoi tout tient-il dans un seul fichier <code>server.js</code> ?</summary>
<p>Un seul processus consomme moins de mémoire que plusieurs, ce qui compte sur un Pi à 1 Go. Le prix à payer : un fichier énorme, plus dur à lire. D'où l'intérêt de ce cours et de la structure en sections commentées du fichier.</p></details>
<details class="quiz"><summary>Question : quelles données ne sont pas sur GitHub ?</summary>
<p>La base (<code>prices.db</code>), les sessions, les fichiers JSON de réglages, les cookies eBay et le <code>.env</code> : tout ce qui est listé dans <code>.gitignore</code>.</p></details>
`});
