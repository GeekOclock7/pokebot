COURS.chapitre({
  id: "base",
  titre: "La base de données SQLite",
  resume: "Ce qu'est SQLite, les tables de prices.db, le langage SQL, le mode WAL, les transactions, l'entretien de nuit et les copies de la base.",
  niveau: "débutant à intermédiaire",
  duree: "40 min",
  html: `
<p class="chapo">Toute la mémoire de PokéBot (ventes, annonces suivies, cotes, objectifs, stock, comptes) tient dans un seul fichier : <code>prices.db</code>. Après ce chapitre, tu sauras ce qu'il contient, comment le serveur lui parle, et pourquoi on ne le copie jamais « à la main ».</p>
<div class="note"><strong>Si tu débutes</strong>, retiens : (1) la base est un fichier, <code>prices.db</code>, rangé en <strong>tables</strong> comme un classeur de tableur ; (2) on lui parle en <strong>SQL</strong>, avec quatre verbes (lire, ajouter, modifier, supprimer) ; (3) on ne la copie jamais avec l'explorateur de fichiers pendant que le site tourne, on passe par les scripts de sauvegarde. Les parties sur le WAL, les transactions et les index peuvent être survolées à la première lecture.</div>

<h2>Une base de données, c'est quoi ?</h2>
<p>Une <strong>base de données</strong> est un rangement organisé en <strong>tables</strong>. Une table ressemble à une feuille de tableur : des <strong>colonnes</strong> fixes (nom, prix, date…) et une <strong>ligne</strong> par élément (une vente, une annonce…). La différence avec un tableur : on peut y chercher très vite parmi des centaines de milliers de lignes, plusieurs programmes peuvent y écrire sans tout abîmer, et une coupure de courant ne laisse pas le fichier à moitié écrit.</p>
<div class="flow">
  <div class="box">server.js<small>pose une question</small></div><span class="arrow">→</span>
  <div class="box">bibliothèque sqlite3<small>traduit</small></div><span class="arrow">→</span>
  <div class="box">prices.db<small>le fichier</small></div>
</div>

<h3>Pourquoi SQLite ?</h3>
<p>La plupart des gros sites utilisent un <em>serveur</em> de base de données à part (MySQL, PostgreSQL), un programme de plus qui tourne en permanence. <strong>SQLite</strong>, lui, n'est pas un serveur : c'est une bibliothèque qui lit et écrit directement un fichier. Pour un Raspberry Pi à 1 Go de mémoire et un seul utilisateur, c'est idéal : rien à installer en plus, rien à administrer, une sauvegarde = une copie de fichier (faite correctement, voir plus bas).</p>
<div class="astuce">SQLite = une base de données entière dans un seul fichier. Dans PokéBot, ce fichier s'appelle <code>prices.db</code> et fait environ 200 Mo.</div>

<h2>Le langage SQL en 5 phrases</h2>
<p>On parle à une base avec le langage <strong>SQL</strong>. Quatre verbes suffisent pour presque tout :</p>
<table>
<tr><th>Verbe</th><th>Rôle</th><th>Exemple en français</th></tr>
<tr><td><code>SELECT</code></td><td>lire</td><td>« Donne-moi les ventes de moins de 200 jours. »</td></tr>
<tr><td><code>INSERT</code></td><td>ajouter</td><td>« Range cette nouvelle vente. »</td></tr>
<tr><td><code>UPDATE</code></td><td>modifier</td><td>« Marque cette annonce comme vendue. »</td></tr>
<tr><td><code>DELETE</code></td><td>supprimer</td><td>« Efface cette analyse. »</td></tr>
</table>
<p>Voici une vraie lecture du serveur, celle qui charge les ventes servant au calcul de la cote (chapitre 7) :</p>
<pre data-source="server.js (loadSoldRowsForCote)"><code>SELECT card_name, card_number, title, price, sold_date, created_at, source, condition, manual, link, variant, offer
FROM sold_items
WHERE created_at &gt; datetime('now', '-200 days') AND (excluded IS NULL OR excluded = 0)</code></pre>
<p>Lecture : « dans la table <code>sold_items</code>, prends ces colonnes, pour les lignes enregistrées il y a moins de 200 jours et que l'admin n'a pas retirées à la main ».</p>
<p>Le cinquième mot à connaître est <code>CREATE TABLE</code> : il décrit une table (ses colonnes et leur type). Les types courants sont <code>INTEGER</code> (nombre entier), <code>REAL</code> (nombre à virgule) et <code>TEXT</code> (texte).</p>

<h2>Les tables de prices.db</h2>
<p>Au démarrage, <code>server.js</code> crée chaque table si elle n'existe pas encore (<code>CREATE TABLE IF NOT EXISTS</code>). Les principales, regroupées par usage :</p>
<table>
<tr><th>Table</th><th>Ce qu'elle contient</th></tr>
<tr><td><code>sold_items</code></td><td>Les <strong>ventes</strong> (eBay et Vinted) : prix, date, titre, lien, état, variante. La matière première de la cote.</td></tr>
<tr><td><code>tracked_listings</code></td><td>Les <strong>annonces suivies</strong> (des centaines de milliers de lignes, dont plus de 100 000 annonces encore en cours de suivi) : leur statut (<code>active</code>, <code>sold</code>, <code>gone</code>, <code>unsold</code>, <code>expired</code>) dit si elles ont été vendues. Voir chapitre 10.</td></tr>
<tr><td><code>card_cotes</code></td><td>Les <strong>cotes calculées d'avance</strong> pour les ~20 000 cartes du catalogue (une ligne par carte, le résultat rangé en JSON).</td></tr>
<tr><td><code>auto_series_sets</code>, <code>auto_series_cards</code></td><td>Le <strong>catalogue</strong> des séries et cartes françaises, venu de TCGdex.</td></tr>
<tr><td><code>analyses</code></td><td>L'historique des Analyses (onglet « Base de données »).</td></tr>
<tr><td><code>goals</code>, <code>goal_cards</code>, <code>goal_snapshots</code></td><td>Les objectifs de collection et leur progression.</td></tr>
<tr><td><code>stock_items</code></td><td>Mon stock : achats, ventes, bénéfices.</td></tr>
<tr><td><code>vinted_watches</code>, <code>vinted_alerts</code></td><td>Les alertes Vinted et les annonces trouvées.</td></tr>
<tr><td><code>restock_watches</code></td><td>Le radar de retours en stock.</td></tr>
<tr><td><code>set_report_config</code>, <code>set_report_channels</code>, <code>set_report_history</code></td><td>Les rapports Discord hebdomadaires par série.</td></tr>
<tr><td><code>users</code>, <code>account_tokens</code>, <code>guest_searches</code></td><td>Les comptes (chapitre 6).</td></tr>
</table>
<p>Voici la table des ventes telle que le code la décrit :</p>
<pre data-source="server.js (création de sold_items)"><code>CREATE TABLE IF NOT EXISTS sold_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_name TEXT NOT NULL,
  card_number TEXT DEFAULT '',
  title TEXT DEFAULT '',
  price REAL NOT NULL,
  …
  source TEXT DEFAULT 'finding',
  created_at TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE(link)
)</code></pre>
<ul>
  <li><code>id INTEGER PRIMARY KEY AUTOINCREMENT</code> : chaque ligne reçoit un numéro unique, attribué automatiquement. C'est la <strong>clé primaire</strong>.</li>
  <li><code>NOT NULL</code> : la colonne est obligatoire (<code>NULL</code> veut dire « vide, aucune valeur »). <code>DEFAULT</code> : la valeur mise si on ne dit rien.</li>
  <li><code>UNIQUE(link)</code> : deux ventes ne peuvent pas avoir le même lien. C'est ce qui empêche les <strong>doublons</strong> quand la même vente est retrouvée deux fois.</li>
</ul>

<h3>Ajouter une colonne sans tout casser</h3>
<p>Le projet a grandi petit à petit. Quand il faut une nouvelle colonne, le code l'ajoute au démarrage avec <code>ALTER TABLE … ADD COLUMN</code>. Si elle existe déjà, SQLite renvoie une erreur, volontairement ignorée (la fonction vide <code>() =&gt; {}</code>) :</p>
<pre data-source="server.js"><code>// manual = 1 : vente incluse à la main par l'admin (l'emporte sur les contrôles automatiques)
db.run(\`ALTER TABLE sold_items ADD COLUMN manual INTEGER DEFAULT 0\`, () =&gt; {});
// 22 nov. 2026 : variante lue sur la fiche eBay (Finition…) quand le titre n'en dit rien
db.run(\`ALTER TABLE sold_items ADD COLUMN variant TEXT\`, () =&gt; {});</code></pre>
<p>Cette astuce s'appelle une <strong>migration</strong> : la base d'une ancienne version se met à niveau toute seule, sans perdre de données. Chaque colonne est datée en commentaire, ce qui raconte l'histoire du projet.</p>

<h2>Comment le serveur parle à la base</h2>
<p>La bibliothèque <code>sqlite3</code> fonctionne avec des « fonctions de rappel » (on lui donne une fonction qu'elle appellera quand la réponse arrive, comme laisser son numéro pour être rappelé). Pour pouvoir écrire <code>await</code> (« attends le résultat », chapitre 3), <code>server.js</code> enveloppe ces appels dans des <strong>promesses</strong> (<code>Promise</code>) : un objet JavaScript qui représente « un résultat qui arrivera plus tard », comme le ticket qu'on te donne au comptoir en attendant ta commande. Trois petits outils font cela :</p>
<pre data-source="server.js"><code>const dbAll = (sql, p=[]) =&gt; new Promise((res,rej) =&gt; db.all(sql, p, (e,r) =&gt; e ? rej(e) : res(r)));
const dbRun = (sql, p=[]) =&gt; new Promise((res,rej) =&gt; db.run(sql, p, function(e) { e ? rej(e) : res(this); }));
const dbGet = (sql, p=[]) =&gt; new Promise((res,rej) =&gt; db.get(sql, p, (e,r) =&gt; e ? rej(e) : res(r)));</code></pre>
<table>
<tr><th>Outil</th><th>Renvoie</th><th>Usage typique</th></tr>
<tr><td><code>dbAll</code></td><td>toutes les lignes trouvées (une liste)</td><td>la liste du stock, des ventes…</td></tr>
<tr><td><code>dbGet</code></td><td>la première ligne seulement</td><td>« ce compte existe-t-il ? »</td></tr>
<tr><td><code>dbRun</code></td><td>des infos sur l'écriture (numéro créé, lignes touchées)</td><td><code>INSERT</code>, <code>UPDATE</code>, <code>DELETE</code></td></tr>
</table>

<h3>Les points d'interrogation : la protection contre l'injection SQL</h3>
<p>Regarde la suppression d'une analyse :</p>
<pre data-source="server.js (route DELETE /api/db/:id)"><code>await dbRun('DELETE FROM analyses WHERE id=?', [parseInt(req.params.id)]);</code></pre>
<p>Le <code>?</code> est une <strong>case à remplir</strong> : la valeur est envoyée à part, dans la liste <code>[…]</code>. SQLite la traite toujours comme une simple donnée, jamais comme un morceau de commande. (<code>req.params.id</code> est le numéro écrit dans l'adresse demandée, par exemple le 12 de <code>/api/db/12</code> ; <code>parseInt</code> le transforme en nombre.)</p>
<div class="securite">Si on collait directement le texte tapé par un visiteur dans la commande SQL, quelqu'un pourrait taper un morceau de SQL (par exemple « 1 OR 1=1 ») et faire effacer toute la table. C'est l'<strong>injection SQL</strong>, une des attaques les plus connues. Règle du projet : les valeurs passent <em>toujours</em> par des <code>?</code>.</div>

<h2>Le mode WAL : lire pendant qu'on écrit</h2>
<p>Juste après l'ouverture de la base, le serveur règle quelques options avec <code>PRAGMA</code> (des commandes de configuration propres à SQLite) :</p>
<pre data-source="server.js (BASE DE DONNÉES)"><code>db.serialize(() =&gt; {
  db.run('PRAGMA journal_mode = WAL', …);
  db.run('PRAGMA synchronous = NORMAL');
  db.run('PRAGMA busy_timeout = 5000');
  db.run('PRAGMA cache_size = -8000');
  db.run('PRAGMA journal_size_limit = 16777216');
});</code></pre>
<ul>
  <li><strong>WAL</strong> (<em>Write-Ahead Log</em>, « journal écrit d'abord ») : les écritures vont d'abord dans un fichier à côté, <code>prices.db-wal</code>, puis sont reversées dans la base de temps en temps (un <strong>point de contrôle</strong>). Avantage : les pages du site peuvent <em>lire</em> pendant que les tâches eBay/Vinted <em>écrivent</em>, et chaque écriture use moins la carte SD. Activé le 1er novembre 2026.</li>
  <li><code>synchronous = NORMAL</code> : un peu moins de synchronisations disque. Sans risque de corruption en WAL ; au pire, la toute dernière écriture avant une coupure de courant est perdue.</li>
  <li><code>busy_timeout = 5000</code> : si la base est occupée, attendre jusqu'à 5 s au lieu d'échouer tout de suite.</li>
  <li><code>cache_size = -8000</code> : environ 8 Mo de mémoire pour garder les pages souvent lues.</li>
  <li><code>journal_size_limit</code> : le fichier <code>-wal</code> est ramené à 16 Mo maximum après chaque point de contrôle (il restait à 32 Mo sur une carte presque pleine).</li>
</ul>
<div class="attention">Avec le WAL, la base n'est plus <em>un</em> fichier mais trois : <code>prices.db</code>, <code>prices.db-wal</code> et <code>prices.db-shm</code>. Les dernières écritures peuvent n'être que dans le <code>-wal</code>. Copier <code>prices.db</code> seul, site lancé, donne donc une copie incomplète, voire abîmée. Voir « Copier la base proprement » plus bas.</div>

<h3>Une deuxième connexion pour les gros parcours</h3>
<p>Une <strong>connexion</strong> est une « ligne téléphonique » ouverte vers la base. (Cette partie est plus technique : elle explique une correction de lenteur, tu peux la survoler.) SQLite ne traite qu'une requête à la fois par connexion. Quand une tâche de fond relisait des centaines de milliers d'annonces, chaque page du site attendait derrière (jusqu'à une minute sur le Pi). Depuis le 6 décembre 2026, ces gros parcours passent par une deuxième connexion, <strong>en lecture seule</strong> :</p>
<pre data-source="server.js (dbBgConn)"><code>_dbBg = new sqlite3.Database(path.join(__dirname, 'prices.db'), sqlite3.OPEN_READONLY, err =&gt; { … });</code></pre>
<p>Les outils <code>dbBgAll</code> / <code>dbBgGet</code> l'utilisent. Grâce au WAL, elle tourne à côté de la connexion principale sans la bloquer. Si elle ne s'ouvre pas, le code se rabat sur la connexion principale.</p>

<h2>Les transactions : tout ou rien</h2>
<p>Une <strong>transaction</strong> groupe plusieurs écritures en un seul bloc : soit tout passe (<code>COMMIT</code>), soit rien n'est gardé (<code>ROLLBACK</code>). C'est indispensable quand on réécrit 20 000 cotes d'un coup : une coupure au milieu ne doit pas laisser une moitié de vieilles valeurs et une moitié de nouvelles.</p>
<pre data-source="server.js (withDbTransaction)"><code>function withDbTransaction(fn) {
  const run = _dbTxChain.then(async () =&gt; {
    await dbRun('BEGIN');
    try { const r = await fn(); await dbRun('COMMIT'); return r; }
    catch (e) { await dbRun('ROLLBACK').catch(() =&gt; {}); throw e; }
  });
  _dbTxChain = run.catch(() =&gt; {});
  return run;
}</code></pre>
<p>Le détail important est <code>_dbTxChain</code> : c'est une <strong>file d'attente</strong>. Deux transactions ne peuvent pas s'ouvrir en même temps sur la même connexion, alors chacune attend que la précédente soit finie. L'outil <code>withDbExclusive</code> utilise la même file pour le <code>VACUUM</code> (voir plus bas), qui tombait parfois au milieu d'une transaction (« cannot VACUUM from within a transaction », 3 décembre 2026).</p>

<h2>Les index : retrouver vite</h2>
<p>Sans aide, chercher « la prochaine annonce Vinted à vérifier » oblige SQLite à parcourir <em>toutes</em> les lignes de <code>tracked_listings</code> (~265 000, annonces terminées comprises). Un <strong>index</strong> est comme l'index d'un livre : une liste triée qui mène directement aux bonnes lignes.</p>
<pre data-source="server.js (index partiels, 6 déc. 2026)"><code>CREATE INDEX IF NOT EXISTS idx_tl_vinted_check ON tracked_listings (checked_at)
  WHERE source = 'vinted' AND status = 'active'</code></pre>
<p>Le <code>WHERE</code> en fait un <strong>index partiel</strong> : il ne contient que les annonces Vinted actives, donc il reste petit. Ces index sont créés 20 s après le démarrage, pour ne pas ralentir le lancement.</p>

<h2>Les cotes calculées d'avance (card_cotes)</h2>
<p>Calculer la cote d'une carte demande de relire ses ventes. Pour 20 000 cartes, c'est long sur un Pi. Depuis le 5 décembre 2026, le serveur fait ce calcul <strong>une fois par nuit</strong> (environ 30 min après le redémarrage de 4h30) et range le résultat dans <code>card_cotes</code>. Ensuite, toutes les 30 s, il recalcule seulement les cartes qui ont eu une nouvelle vente (ou une vente retirée ou incluse à la main).</p>
<pre data-source="server.js (writeCardCotes)"><code>await withDbTransaction(async () =&gt; {
  for (let i = 0; i &lt; cards.length; i++) {
    await dbRun('INSERT OR REPLACE INTO card_cotes (card_key, set_id, num_key, data, updated_at) VALUES (?,?,?,?,?)',
      [cardCoteKey(c), c.set_id, pricesNumKey(c.card_number), JSON.stringify(…), now]);
  }
});</code></pre>
<p><code>INSERT OR REPLACE</code> remplace la ligne si la carte existe déjà. La colonne <code>data</code> contient la cote entière sous forme de texte <strong>JSON</strong> (chapitre 1). Résultat : l'onglet Cotes, les Objectifs, le Marché ou les alertes Vinted lisent une valeur prête au lieu de tout recalculer. Les valeurs sont les mêmes ; seul le moment du calcul change.</p>

<h2>L'entretien de nuit</h2>
<p>Une tâche « entretien » tourne environ 20 min après le démarrage (donc vers 4h50), puis toutes les 24 h :</p>
<ul>
  <li><strong>purge</strong> des annonces terminées vues pour la dernière fois il y a plus de 30 jours (jamais les ventes, ni les annonces écartées ou incluses à la main) ;</li>
  <li><strong>VACUUM</strong> : quand on supprime des lignes, le fichier ne rétrécit pas tout seul, il garde des « trous ». <code>VACUUM</code> réécrit la base entière sans les trous. Le code ne le lance que si cela libère plus de 10 Mo <em>et</em> 10 % de la base, et seulement s'il reste environ deux fois la taille de la base en place libre (sinon : « VACUUM reporté » dans le journal) ;</li>
  <li><strong>alerte Discord</strong> si la carte SD a moins de 300 Mo libres.</li>
</ul>

<h2>Où est le fichier, et comment le copier proprement</h2>
<p>Dans le code, la base est toujours au même endroit : <code>prices.db</code> dans le dossier du programme (<code>path.join(__dirname, 'prices.db')</code>). Sur le Pi, depuis le 13 décembre 2026, le fichier est en réalité stocké sur la <strong>clé USB</strong>, plus rapide que la carte SD ; l'ancienne copie est restée sur la SD sous le nom <code>prices.db.sur-sd</code>. La bascule a été faite par un script posé sur le Pi (<code>~/passer-base-sur-cle.sh</code>). Ce script n'est pas dans le dépôt GitHub : le mécanisme exact (a priori un « lien », un raccourci qui fait pointer <code>prices.db</code> vers la clé) reste à vérifier sur le Pi.</p>
<div class="note">Il y a une deuxième base, plus petite : <code>sessions.db</code>, qui garde les connexions ouvertes (chapitre 6). Ni l'une ni l'autre ne va sur GitHub : <code>*.db</code> est dans <code>.gitignore</code>.</div>

<h3>VACUUM INTO : la seule bonne façon de copier</h3>
<p>Pour copier la base pendant que le site tourne, le projet utilise <code>VACUUM INTO</code>, qui écrit une copie <strong>cohérente</strong> (contenu du <code>-wal</code> compris) dans un nouveau fichier :</p>
<pre data-source="deploy/sauvegarde-db.js"><code>const db = new sqlite3.Database(path.join(__dirname, '..', 'prices.db'));
db.configure('busyTimeout', 30000);
db.run('VACUUM INTO ?', [out], err =&gt; { … });</code></pre>
<p>C'est ce que font la sauvegarde quotidienne sur la clé USB et la copie vers le PC (chapitre 15).</p>

<h3>Vérifier qu'une base est intacte</h3>
<p>Le script <code>deploy/verifier-base.js</code> contrôle un fichier de base sans rien modifier (utile après une restauration ou pour la migration vers le PC) :</p>
<pre data-source="deploy/verifier-base.js"><code>db.get('PRAGMA quick_check', (e, r) =&gt; {
  if (e || !r || r.quick_check !== 'ok') fail(\`base abîmée : …\`);
  …  // puis affiche le nombre de ventes, d'annonces et la date de la dernière vente
});</code></pre>
<p>On le lance avec <code>node deploy/verifier-base.js</code> (ou en donnant le chemin d'une copie). « OK : base intacte » veut dire que tout va bien.</p>
<div class="attention">Ne jamais copier <code>prices.db</code> avec l'explorateur de fichiers ou <code>cp</code> pendant que le site tourne : passer par <code>deploy/sauvegarde-db.js</code> (ou arrêter le service d'abord).</div>

<details class="quiz"><summary>Question : pourquoi <code>UNIQUE(link)</code> dans <code>sold_items</code> ?</summary>
<p>Parce que la même vente peut être retrouvée plusieurs fois (par une Analyse, par le suivi, par la détection des ventes). Avec <code>INSERT OR IGNORE</code>, la deuxième insertion d'un même lien est simplement ignorée : pas de doublon qui fausserait la cote.</p></details>
<details class="quiz"><summary>Question : que se passe-t-il si une transaction échoue au milieu ?</summary>
<p>Le <code>catch</code> lance <code>ROLLBACK</code> : toutes les écritures faites depuis <code>BEGIN</code> sont annulées, la base revient exactement à son état d'avant. C'est le « tout ou rien ».</p></details>
<details class="quiz"><summary>Question : pourquoi deux connexions à la même base ?</summary>
<p>Une connexion ne traite qu'une requête à la fois. Les gros parcours de fond passent par une connexion en lecture seule, pour que les pages du site (sur la connexion principale) n'attendent pas derrière eux. Le mode WAL permet aux deux de travailler en même temps.</p></details>
`});
