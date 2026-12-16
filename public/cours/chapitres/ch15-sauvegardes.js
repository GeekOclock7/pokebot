COURS.chapitre({
  id: "sauvegardes",
  titre: "Les sauvegardes",
  resume: "Pourquoi on ne copie pas prices.db comme un fichier ordinaire, comment VACUUM INTO fait une copie propre, où vont les sauvegardes, comment elles tournent, et comment restaurer.",
  niveau: "débutant à intermédiaire",
  duree: "35 min",
  html: `
<p class="chapo">Le code est sur GitHub, il se récupère en deux minutes. Les données, elles, n'existent qu'à un seul endroit : deux mois d'historique de ventes. Ce chapitre explique comment PokéBot les met à l'abri, et comment les récupérer le jour où il le faut.</p>
<div class="note"><strong>Si tu débutes</strong>, retiens : (1) chaque nuit à 5h30, une copie de la base est faite sur un autre support (clé USB, puis dossier du PC) ; (2) on garde les copies récentes de près et les anciennes de plus loin ; (3) on ne copie jamais la base « à la main » pendant que le site tourne, car on obtiendrait une copie abîmée.</div>

<h2>Ce qu'il faut sauver (et ce qui n'en a pas besoin)</h2>
<table>
<tr><th>Élément</th><th>Où est la copie de secours</th></tr>
<tr><td>Le code (<code>server.js</code>, <code>public/</code>…)</td><td>GitHub, qui garde aussi tout l'historique (<a href="#/deploiement">chapitre 16</a>). Rien à faire.</td></tr>
<tr><td><code>node_modules/</code></td><td>Rien : <code>npm ci</code> le recrée à partir de <code>package-lock.json</code>.</td></tr>
<tr><td><strong><code>prices.db</code></strong> (~200 Mo)</td><td>Les sauvegardes quotidiennes : c'est l'objet de ce chapitre.</td></tr>
<tr><td><code>tracking.json</code>, <code>tasks.json</code>, <code>config.json</code></td><td>Copiés avec la base, dans le même dossier.</td></tr>
<tr><td><code>.env</code>, <code>ebay-cookies.json</code></td><td><strong>Pas</strong> dans les sauvegardes quotidiennes (ce sont des secrets). Une copie existe sur l'ancien PC ; l'archive de migration les emporte (<a href="#/migration-pc">chapitre 17</a>).</td></tr>
</table>

<h2>Pourquoi on ne copie pas prices.db « à la main »</h2>
<p>SQLite (voir <a href="#/base">chapitre 4</a>) fonctionne en mode <strong>WAL</strong> (<em>Write-Ahead Log</em>, « journal écrit d'abord »). Les modifications récentes ne sont pas encore dans <code>prices.db</code> : elles s'accumulent dans un fichier voisin, <code>prices.db-wal</code>, et sont reversées dans la base de temps en temps.</p>
<div class="schema"><pre>  prices.db        ← l'essentiel des données (état d'il y a quelques minutes)
  prices.db-wal    ← les dernières écritures, pas encore reversées
  prices.db-shm    ← un index de travail du WAL (mémoire partagée)</pre></div>
<p>Si tu copies <code>prices.db</code> seul pendant que le site tourne, tu obtiens une base <strong>incomplète, voire incohérente</strong> : une moitié d'écriture copiée, l'autre pas.</p>
<div class="attention">Règle du projet : ne jamais copier <code>prices.db</code> à la main pendant que le site est lancé. On passe par <code>VACUUM INTO</code> (scripts <code>sauvegarde-db.js</code> ou <code>sauvegarde-quotidienne.js</code>).</div>

<h3>VACUUM INTO : la copie propre</h3>
<p><code>VACUUM INTO 'fichier'</code> est une commande SQL de SQLite qui écrit une copie <strong>complète et cohérente</strong> de la base dans un nouveau fichier, même pendant que d'autres écrivent dedans. En prime, la copie est compactée (sans les trous laissés par les données supprimées). Le plus petit script du dossier <code>deploy/</code> le montre :</p>
<pre data-source="deploy/sauvegarde-db.js (raccourci)"><code>const out = process.argv[2] || '/tmp/pokebot-sauvegarde.db';
const db = new sqlite3.Database(path.join(__dirname, '..', 'prices.db'));
db.configure('busyTimeout', 30000);
db.run('VACUUM INTO ?', [out], err => {
  if (err) { console.error(err.message); process.exit(1); }
  db.close();
});</code></pre>
<p><code>busyTimeout</code> dit à SQLite : « si la base est occupée par une écriture, attends jusqu'à 30 s au lieu d'abandonner tout de suite ».</p>

<h2>La sauvegarde quotidienne de 5h30</h2>
<p>Le script <code>deploy/sauvegarde-quotidienne.js</code> est lancé chaque jour à 5h30 : par le timer systemd <code>pokebot-sauvegarde.timer</code> sur le Pi, par la tâche planifiée <strong>PokeBot - sauvegarde</strong> sur le PC Windows. C'est le même script sur les deux machines.</p>
<div class="flow col">
  <div class="box">1. La destination est-elle présente ?<small>Pi : la clé USB est-elle vraiment montée ? PC : le lecteur est-il branché ?</small></div><span class="arrow">↓</span>
  <div class="box">2. VACUUM INTO directement dans le dossier du jour<small>AAAA-MM-JJ/ — rien n'est écrit sur la carte SD</small></div><span class="arrow">↓</span>
  <div class="box">3. Compression gzip (comme un .zip)<small>prices.db.gz, ~13 à 15 Mo au lieu de ~200 Mo</small></div><span class="arrow">↓</span>
  <div class="box">4. Copie de tracking.json, tasks.json, config.json</div><span class="arrow">↓</span>
  <div class="box">5. Rotation des anciennes copies</div><span class="arrow">↓</span>
  <div class="box">6. Contrôle de fraîcheur et état écrit dans sauvegarde-etat.json<small>alerte Discord si rien depuis 48 h</small></div>
</div>

<h3>Une clé « vraiment montée »</h3>
<p>Sous Linux, une clé USB n'apparaît dans un dossier (<code>/mnt/pokebot-sauvegardes</code>) que si elle est <strong>montée</strong> (« branchée » logiciellement au système : c'est l'équivalent de la lettre de lecteur <code>E:</code> qui apparaît sous Windows). Si elle ne l'est pas, le dossier existe quand même… mais il est sur la carte SD. Le script vérifie donc dans la liste des montages du système avant d'écrire :</p>
<pre data-source="deploy/sauvegarde-quotidienne.js (fonction usbMounted, raccourci)"><code>// La clé est « présente » seulement si /mnt/pokebot-sauvegardes est un vrai point de
// montage (sinon on écrirait sur la carte SD sans le savoir).
const target = USB_DIR.replace(/\\/+$/, '');
try { fs.readdirSync(target); } catch {} // déclenche le montage automatique
return fs.readFileSync('/proc/self/mounts', 'utf8').split('\\n')
  .some(l => { const p = l.split(' '); return p[1] === target &amp;&amp; p[2] !== 'autofs'; });</code></pre>
<p>La clé est montée <em>à la demande</em> et démontée après 2 minutes sans usage : en cas de coupure de courant, elle n'est presque jamais en train d'écrire. Sur Windows, la même fonction vérifie seulement que le lecteur du dossier existe.</p>

<h3>La rotation : garder beaucoup sans tout garder</h3>
<p>Garder une copie par jour pour toujours remplirait la clé. Le script applique une <strong>rotation</strong> (on jette les plus vieilles copies selon une règle, pour faire de la place aux nouvelles) :</p>
<pre data-source="deploy/sauvegarde-quotidienne.js"><code>const KEEP = { days: 14, weeks: 12, months: 12 };</code></pre>
<ul>
  <li>toutes les copies des <strong>14 derniers jours</strong> ;</li>
  <li>une par <strong>semaine</strong> sur 12 semaines ;</li>
  <li>une par <strong>mois</strong> sur 12 mois.</li>
</ul>
<p>Soit environ 38 dossiers. On peut ainsi revenir à hier, à il y a trois semaines ou à il y a six mois, pour ~500 Mo au total.</p>

<h3>L'alerte des 48 heures</h3>
<p>Une sauvegarde qui échoue en silence est le pire cas. Le script regarde la date de la dernière copie <strong>hors de la carte SD</strong> (clé USB ou PC) ; si elle a plus de 48 h, il envoie un message sur Discord (une fois par jour au plus). L'état est écrit dans <code>sauvegarde-etat.json</code>, que lit la page Réglages &gt; Santé des tâches.</p>
<pre data-source="Voir l'état des sauvegardes (Pi)"><code>cat ~/pokemon-bot/sauvegarde-etat.json
ls /mnt/pokebot-sauvegardes/pokebot/ | tail -3</code></pre>
<div class="note"><code>mettre-a-jour.sh</code> utilise ce même fichier : avant de mettre à jour le code, si la dernière copie a plus de 24 h, il en fait une.</div>

<h2>Les copies au fil du temps</h2>
<table>
<tr><th>Copie</th><th>Où</th><th>Quand</th><th>État</th></tr>
<tr><td>Sur la carte SD (<code>~/pokemon-bot/sauvegardes/</code>)</td><td>Pi</td><td>faite par <code>server.js</code></td><td><strong>Supprimée le 04/12</strong> : carte de 8 Go pleine, et inutile si la carte meurt.</td></tr>
<tr><td>Clé USB du Pi (<code>/mnt/pokebot-sauvegardes/pokebot/AAAA-MM-JJ/</code>)</td><td>Pi</td><td>5h30</td><td>Depuis le 07/11. Depuis le 13/12, la base elle-même est aussi sur la clé.</td></tr>
<tr><td>PC (<code>F:\\Bot pokemon\\sauvegardes-pi\\</code>)</td><td>ancien PC</td><td>toutes les 6 h si allumé</td><td><code>sauvegarde-pi.ps1</code> se connecte au Pi par SSH, y lance <code>sauvegarde-db.js</code> et rapatrie la copie. À désactiver après la migration.</td></tr>
<tr><td>PC portable (<code>OneDrive\\PokeBot-sauvegardes</code> ou <code>C:\\PokeBot-sauvegardes</code>)</td><td>PC portable</td><td>5h30</td><td>Après la migration : dossier choisi par <code>POKEBOT_USB_DIR</code> dans le <code>.env</code>.</td></tr>
</table>
<div class="attention">Petit écart à connaître : <code>SAUVEGARDES.md</code> annonce pour la copie vers l'ancien PC une rotation « 7 j / 30 j / 26 sem. / 12 mois », mais le script <code>sauvegarde-pi.ps1</code> garde en réalité <strong>les 30 copies les plus récentes</strong> (soit environ 7 jours à raison de 4 par jour).</div>
<div class="astuce">Une bonne sauvegarde est <strong>ailleurs</strong> que l'original. Une copie sur la même carte SD ne protège de rien si la carte meurt. C'est pour cela que la clé USB puis OneDrive ont été préférés.</div>

<h2>Restaurer une sauvegarde</h2>
<p>Restaurer, c'est remettre une copie à la place de la base. La procédure de <code>SAUVEGARDES.md</code>, pour le Pi :</p>
<pre data-source="deploy/SAUVEGARDES.md"><code>sudo systemctl stop pokebot
gunzip -c /mnt/pokebot-sauvegardes/pokebot/AAAA-MM-JJ/prices.db.gz > ~/pokemon-bot/prices.db
rm -f ~/pokemon-bot/prices.db-wal ~/pokemon-bot/prices.db-shm
sudo systemctl start pokebot</code></pre>
<ol>
  <li><strong>Arrêter le site</strong> : on ne remplace pas une base ouverte.</li>
  <li><strong>Décompresser</strong> la copie voulue à la place de <code>prices.db</code> (<code>gunzip -c</code> écrit le résultat décompressé, <code>&gt;</code> l'envoie dans le fichier).</li>
  <li><strong>Supprimer les fichiers WAL</strong> de l'ancienne base : sinon SQLite essaierait d'y appliquer des écritures qui ne la concernent pas.</li>
  <li>Remettre au besoin <code>tracking.json</code> / <code>tasks.json</code> / <code>config.json</code> du même dossier, puis <strong>relancer</strong>.</li>
</ol>
<p>Sur le PC Windows, <code>deploy\\windows\\importer-donnees.ps1 -Source &lt;dossier ou archive&gt;</code> fait tout cela et contrôle le résultat.</p>
<h3>Vérifier qu'une copie est saine</h3>
<p><code>deploy/verifier-base.js</code> (ajouté pour la migration) ouvre une base en lecture seule, lance le contrôle d'intégrité de SQLite et compte ventes et annonces :</p>
<pre data-source="deploy/verifier-base.js (raccourci)"><code>db.get('PRAGMA quick_check', (e, r) => {
  if (e || !r || r.quick_check !== 'ok') fail('base abîmée : …');
  db.get('SELECT (SELECT COUNT(*) FROM sold_items) AS ventes, (SELECT COUNT(*) FROM tracked_listings) AS annonces, …', …</code></pre>
<p>Résultat attendu : <code>OK : base intacte : … ventes, … annonces suivies, dernière vente enregistrée le …</code>.</p>

<details class="quiz"><summary>Question : pourquoi faut-il supprimer <code>prices.db-wal</code> après avoir remis une ancienne base ?</summary>
<p>Parce que ce fichier contient des écritures récentes de l'<em>ancienne</em> base. Au démarrage, SQLite essaierait de les appliquer à la base restaurée, qui ne leur correspond pas : au mieux des données incohérentes, au pire une base abîmée.</p></details>
<details class="quiz"><summary>Question : une copie de la base sur la même carte SD, est-ce une sauvegarde ?</summary>
<p>Contre une erreur de manipulation, un peu. Contre une carte SD qui meurt ou se corrompt (le vrai risque du Pi), non : l'original et la copie disparaissent ensemble. Une sauvegarde doit être sur un autre support.</p></details>
`});
