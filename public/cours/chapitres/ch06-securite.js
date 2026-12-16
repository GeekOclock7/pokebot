COURS.chapitre({
  id: "securite",
  titre: "Comptes, sessions et sécurité",
  resume: "Comment on se connecte (mots de passe hachés, cookie de session), qui a le droit de quoi, les limites anti-force brute, les en-têtes de sécurité et où vivent les secrets.",
  niveau: "intermédiaire",
  duree: "40 min",
  html: `
<p class="chapo">PokéBot est joignable depuis Internet. Ce chapitre explique comment le site sait qui tu es, pourquoi un inconnu ne peut rien lire ni lancer, et quelles protections s'empilent les unes sur les autres. Aucun secret n'est cité ici : on dit seulement <em>où</em> ils se trouvent.</p>
<div class="note"><strong>Si tu débutes</strong>, retiens : (1) ton mot de passe n'est jamais stocké tel quel, seulement une version « brouillée » impossible à inverser ; (2) une fois connecté, ton navigateur garde un <strong>cookie</strong>, un ticket qui prouve au serveur que c'est toi ; (3) presque toutes les pages de données exigent d'être connecté en administrateur ; (4) les secrets (mots de passe, clés) vivent dans le fichier <code>.env</code>, jamais dans le code. Le reste du chapitre détaille les protections une par une.</div>

<h2>Le problème : un site public, des données privées</h2>
<p>Le site est accessible par une adresse publique (via le tunnel Cloudflare, chapitre 14). N'importe qui peut donc taper cette adresse. Or PokéBot contient ton stock, tes achats, tes alertes, et il utilise <em>ton</em> quota eBay et <em>ton</em> bot Discord. Il faut donc :</p>
<ol>
  <li>vérifier <strong>qui</strong> demande (<em>authentification</em> : prouver son identité, comme montrer sa carte d'identité) ;</li>
  <li>vérifier ce qu'il a <strong>le droit</strong> de faire (<em>autorisation</em> : avoir le bon badge pour entrer dans telle pièce) ;</li>
  <li>ralentir ceux qui essaient de deviner un mot de passe ;</li>
  <li>limiter les dégâts si quelque chose passe à travers.</li>
</ol>

<h2>Le mot de passe n'est jamais stocké</h2>
<p>Dans la table <code>users</code>, il n'y a pas de colonne « mot de passe » mais <code>password_hash</code>. Un <strong>hachage</strong> est une transformation à sens unique : à partir du mot de passe on calcule une longue suite de caractères, mais à partir de cette suite on ne peut pas retrouver le mot de passe. PokéBot utilise pour cela la bibliothèque <code>bcryptjs</code> (chapitre 3).</p>
<pre data-source="server.js (création du compte admin au démarrage)"><code>db.get('SELECT id FROM users WHERE role = ?', ['admin'], async (err, row) =&gt; {
  if (!row) {
    const hash = await bcrypt.hash(ADMIN_PASS, 10);
    db.run('INSERT OR IGNORE INTO users (username, password_hash, role) VALUES (?, ?, ?)', [ADMIN_USER, hash, 'admin']);
    …
  }
});</code></pre>
<p>Pour vérifier une connexion, on ne « déchiffre » rien : on hache le mot de passe saisi et on compare le résultat avec celui de la base (<code>bcrypt.compare</code>). Exemple d'image : c'est comme passer un fruit au mixeur, on obtient toujours le même jus avec le même fruit, mais on ne peut pas reconstituer le fruit à partir du jus. Le <code>10</code> est le « coût » : bcrypt est volontairement <em>lent</em>, pour que tester des millions de mots de passe soit très long pour un pirate.</p>
<div class="securite">Si quelqu'un volait <code>prices.db</code>, il n'obtiendrait que des hachages, pas les mots de passe. Mais attention : la base ne doit jamais quitter tes machines (elle est dans <code>.gitignore</code>).</div>
<p>L'identifiant et le mot de passe du <strong>premier</strong> compte admin viennent du fichier <code>.env</code> (<code>ADMIN_USERNAME</code>, <code>ADMIN_PASSWORD</code>). Le compte est créé une seule fois, au premier démarrage, si aucun admin n'existe. Changer ensuite <code>ADMIN_PASSWORD</code> dans <code>.env</code> ne change donc <em>pas</em> le mot de passe déjà enregistré dans la base.</p>
<div class="attention">En production (le vrai site, réglage <code>NODE_ENV=production</code>), le serveur refuse de démarrer sans <code>SESSION_SECRET</code> ni <code>ADMIN_PASSWORD</code> : mieux vaut un site arrêté qu'un site avec un secret par défaut devinable. En développement, il génère des valeurs aléatoires.</div>

<h2>La session : rester connecté sans retaper son mot de passe</h2>
<p>HTTP n'a pas de mémoire : chaque demande est indépendante (chapitre 1). Pour « rester connecté », le serveur utilise une <strong>session</strong> :</p>
<div class="flow">
  <div class="box">Tu envoies pseudo + mot de passe<small>POST /api/auth/login</small></div><span class="arrow">→</span>
  <div class="box">Le serveur vérifie, crée une session<small>rangée dans sessions.db</small></div><span class="arrow">→</span>
  <div class="box">Il te renvoie un cookie<small>un identifiant aléatoire</small></div><span class="arrow">→</span>
  <div class="box">Ton navigateur le renvoie à chaque demande<small>donc le serveur te reconnaît</small></div>
</div>
<p>Un <strong>cookie</strong> est un petit texte que le navigateur garde et renvoie automatiquement au même site. Il ne contient pas ton pseudo ni ton rôle, seulement un identifiant illisible ; le reste (<code>userId</code>, <code>username</code>, <code>role</code>) est rangé côté serveur, dans <code>sessions.db</code>.</p>
<pre data-source="server.js (réglage de la session)"><code>app.use(session({
  store: sessionStore,
  secret: process.env.SESSION_SECRET || require('crypto').randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 30 * 24 * 60 * 60 * 1000, httpOnly: true, sameSite: 'lax', secure: 'auto' },
}));</code></pre>
<table>
<tr><th>Réglage</th><th>Effet</th></tr>
<tr><td><code>secret</code></td><td>Sert à signer le cookie, pour qu'on ne puisse pas en fabriquer un faux. Il vient de <code>SESSION_SECRET</code> dans <code>.env</code>.</td></tr>
<tr><td><code>maxAge</code> (30 jours)</td><td>Durée de connexion avant de devoir se reconnecter.</td></tr>
<tr><td><code>httpOnly</code></td><td>Le JavaScript de la page ne peut pas lire le cookie : un script injecté ne peut pas le voler.</td></tr>
<tr><td><code>sameSite: 'lax'</code></td><td>Le cookie n'est pas envoyé lors de demandes déclenchées par un autre site (protection contre les demandes forgées, le <em>CSRF</em>).</td></tr>
<tr><td><code>secure: 'auto'</code></td><td>Cookie envoyé seulement en HTTPS quand la connexion est en HTTPS.</td></tr>
</table>
<div class="note">Le secret de session est la raison pour laquelle <code>SESSION_SECRET</code> doit rester stable : s'il change, tous les cookies existants deviennent invalides et tout le monde est déconnecté.</div>

<h3>Une session plus économe pour la carte SD</h3>
<p>Chaque appel <code>/api</code> relisait la session dans <code>sessions.db</code> et réécrivait sa date d'expiration, avec une synchronisation disque à chaque fois. Depuis le 7 décembre 2026, un morceau de code maison (la « classe » <code>PokebotSessionStore</code>, c'est-à-dire un modèle d'objet JavaScript) garde les sessions 5 minutes en mémoire (100 au plus) et ne réécrit l'expiration qu'<em>une fois par heure</em> et par session. La durée de 30 jours ne change pas.</p>

<h3>Une nouvelle session à chaque connexion</h3>
<pre data-source="server.js (connexion)"><code>await regenerateSession(req);       // nouvel identifiant de session
req.session.userId = user.id;
req.session.username = user.username;
req.session.role = user.role;</code></pre>
<p>Avant de remplir la session, le serveur en crée une <strong>nouvelle</strong>. Ainsi, un attaquant qui aurait fait deviner un ancien identifiant à la victime ne profite pas de sa connexion (c'est la protection contre la <em>fixation de session</em>).</p>

<h2>Qui a le droit de quoi : requireAuth et requireAdmin</h2>
<p>Deux « gardes » (middlewares, chapitre 3) se placent devant les routes :</p>
<pre data-source="server.js (MIDDLEWARES AUTH)"><code>function requireAuth(req, res, next) {
  if (!req.session?.userId) return res.status(401).json({ error: 'Non connecté' });
  next();
}
function requireAdmin(req, res, next) {
  if (!req.session?.userId || req.session.role !== 'admin') return res.status(403).json({ error: 'Accès refusé' });
  next();
}</code></pre>
<table>
<tr><th>Code</th><th>Signification</th></tr>
<tr><td><code>401</code></td><td>« Non connecté » : le serveur ne sait pas qui tu es.</td></tr>
<tr><td><code>403</code></td><td>« Accès refusé » : il sait qui tu es, mais tu n'as pas le droit.</td></tr>
</table>
<p>Presque toute l'API est en <code>requireAdmin</code>. Exemple : la liste des analyses enregistrées.</p>
<pre data-source="server.js"><code>app.get('/api/db', requireAdmin, async (req, res) =&gt; { … });</code></pre>
<div class="attention">La vraie protection est <em>toujours côté serveur</em>. Cacher un bouton dans l'interface (ce que fait le CSS pour les onglets d'admin) ne protège rien : quelqu'un peut appeler l'adresse <code>/api/…</code> directement. C'est la garde sur la route qui compte.</div>

<h2>Inscriptions fermées, un seul compte admin</h2>
<p>La route <code>/api/auth/register</code> existe encore, mais elle est fermée par défaut :</p>
<pre data-source="server.js"><code>const ALLOW_REGISTER = process.env.ALLOW_REGISTER === '1';
const ALLOW_GUEST_SEARCH = process.env.ALLOW_GUEST_SEARCH === '1';
…
if (!ALLOW_REGISTER) return res.status(403).json({ success: false, error: 'Inscriptions fermées' });</code></pre>
<p>Pour les rouvrir, il faudrait mettre <code>ALLOW_REGISTER=1</code> dans <code>.env</code>. De même, les recherches eBay sans compte (« invité », limitées à 5) sont coupées par défaut : sinon un inconnu pourrait lancer des recherches eBay depuis <em>ton</em> adresse et consommer <em>ton</em> quota. Si tu as besoin d'un autre compte, l'admin le crée depuis Réglages &gt; Comptes (<code>/api/auth/create-user</code>).</p>
<p>Le code garde aussi des protections pour plusieurs comptes : le compte admin ne peut pas être supprimé, la suppression d'un compte efface ses objectifs, alertes Vinted et jetons (<code>cleanupUserData</code>), et la suppression de son propre compte demande le mot de passe.</p>

<h3>Changer de compte (admin)</h3>
<p>L'admin peut « se mettre à la place » d'un autre compte sans mot de passe (<code>/api/auth/switch</code>) ; la session garde alors <code>adminId</code> pour pouvoir revenir (<code>/api/auth/switch-back</code>). Il existe aussi des <strong>jetons de comptes liés</strong> (table <code>account_tokens</code>) : après avoir saisi une fois le mot de passe d'un autre compte, un jeton aléatoire valable 90 jours permet de basculer sans le retaper. <code>/api/auth/revoke-tokens</code> les annule tous (appareil perdu ou partagé). Les jetons expirés sont supprimés toutes les heures.</p>

<h2>Freiner les devineurs de mot de passe</h2>
<p>Une attaque par <strong>force brute</strong> consiste à essayer des milliers de mots de passe, un par un, en espérant tomber sur le bon. PokéBot empile trois freins :</p>
<table>
<tr><th>Frein</th><th>Règle</th><th>Où</th></tr>
<tr><td>Limite globale par adresse</td><td>600 requêtes/min pour tout le site ; sur <code>/api</code> : 240/min si connecté, 40/min sinon.</td><td><code>hitLimit</code></td></tr>
<tr><td>Limite d'authentification par adresse IP</td><td>8 tentatives par fenêtre de 15 min.</td><td><code>authRateLimit</code></td></tr>
<tr><td>Verrou par pseudo</td><td>10 échecs en 15 min sur un même pseudo bloquent les connexions à ce pseudo, quelle que soit l'adresse.</td><td><code>_loginFails</code></td></tr>
</table>
<pre data-source="server.js (limiteur d'authentification)"><code>const AUTH_RATE_LIMIT = 8;            // tentatives max par fenêtre
const AUTH_RATE_WINDOW = 15 * 60_000;  // fenêtre de 15 minutes</code></pre>
<p>Le troisième frein vise les attaques réparties sur plein d'adresses. Les sessions déjà ouvertes ne sont pas touchées. Chaque échec est écrit dans le journal, <em>sans</em> le pseudo saisi (on ne veut pas y retrouver de mots de passe tapés à la place du pseudo). Les compteurs sont gardés en mémoire : ils repartent à zéro au redémarrage.</p>
<h3>Des détails qui ferment des fuites</h3>
<ul>
  <li><strong>Message identique</strong> : « Identifiants incorrects », que le pseudo n'existe pas ou que le mot de passe soit faux. Sinon, un pirate pourrait lister les pseudos existants (<em>énumération</em>).</li>
  <li><strong>Même durée de réponse</strong> : quand le pseudo n'existe pas, le serveur compare quand même le mot de passe à un hachage factice (<code>_dummyHash</code>). Sinon, une réponse plus rapide trahirait « pseudo inconnu ».</li>
  <li><strong>Longueurs bornées</strong> : pseudo ≤ 60 caractères, mot de passe ≤ 128 à la connexion (sinon un mot de passe de 10 Mo ferait travailler bcrypt pour rien).</li>
</ul>

<h2>Les en-têtes de sécurité</h2>
<p>Chaque réponse du serveur porte des en-têtes (chapitre 1) qui donnent des consignes au navigateur :</p>
<pre data-source="server.js (en-têtes)"><code>res.setHeader('X-Frame-Options', 'DENY');
res.setHeader('X-Content-Type-Options', 'nosniff');
res.setHeader('Referrer-Policy', 'same-origin');
res.setHeader('Content-Security-Policy', CSP_HEADER);
res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
res.setHeader('X-Robots-Tag', 'noindex, nofollow');
if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');</code></pre>
<table>
<tr><th>En-tête</th><th>Ce qu'il empêche</th></tr>
<tr><td><code>X-Frame-Options: DENY</code></td><td>Afficher PokéBot dans un cadre d'un autre site (piège du « clic caché »).</td></tr>
<tr><td><code>X-Content-Type-Options: nosniff</code></td><td>Que le navigateur « devine » qu'un fichier est autre chose que ce qu'annonce le serveur.</td></tr>
<tr><td><code>Referrer-Policy: same-origin</code></td><td>Dire aux autres sites (eBay, Vinted…) d'où tu viens.</td></tr>
<tr><td><code>Permissions-Policy</code></td><td>L'accès à la caméra, au micro, à la position…</td></tr>
<tr><td><code>Cross-Origin-Opener-Policy</code></td><td>Qu'une page d'un autre site ouverte depuis PokéBot agisse sur l'onglet PokéBot.</td></tr>
<tr><td><code>X-Robots-Tag</code> et <code>/robots.txt</code></td><td>L'indexation par les moteurs de recherche.</td></tr>
<tr><td><code>Strict-Transport-Security</code></td><td>Revenir en HTTP non chiffré une fois venu en HTTPS.</td></tr>
</table>

<h3>La Content-Security-Policy (CSP)</h3>
<p>C'est la plus puissante : une <strong>liste blanche</strong> (la liste de ce qui est autorisé, tout le reste étant interdit) de ce que la page a le droit de charger. <code>'self'</code> veut dire « le site lui-même ».</p>
<pre data-source="server.js (CSP_HEADER)"><code>"default-src 'self'",
"script-src 'self' 'unsafe-inline'",
"font-src 'self' data:",
"img-src 'self' data: blob: https:",
"connect-src 'self' https://api.tcgdex.net",
"object-src 'none'",
"frame-ancestors 'none'",</code></pre>
<p>Lecture : les scripts viennent uniquement du site lui-même, les appels réseau vont seulement vers le site et vers TCGdex, aucun plugin (module ajouté au navigateur, comme l'ancien Flash), aucun cadre. Si un pirate arrivait à glisser un <code>&lt;script src="https://autre-site…"&gt;</code> dans une page, le navigateur le refuserait.</p>
<div class="note"><code>'unsafe-inline'</code> reste autorisé pour les scripts, car le code de l'interface utilise des <code>onclick="…"</code> écrits directement dans le HTML (chapitre 5). C'est un compromis connu : la protection est bonne mais pas maximale.</div>

<h2>Le XSS : le texte des autres est dangereux</h2>
<p>Les titres d'annonces viennent d'eBay et de Vinted, donc de vendeurs inconnus. Si un titre contenait du code et qu'on l'affichait tel quel, ce code s'exécuterait dans <em>ton</em> navigateur, connecté en admin : c'est le <strong>XSS</strong> (<em>cross-site scripting</em>). Deux défenses se cumulent : l'échappement systématique dans l'interface (<code>escHtml</code>, chapitre 5) et la CSP ci-dessus.</p>
<p>Côté serveur, une autre règle : le navigateur ne doit pas voir les détails techniques d'une erreur (noms de tables, chemins de fichiers). La fonction <code>publicError</code> les filtre :</p>
<pre data-source="server.js (publicError)"><code>if (!msg || TECHNICAL_ERROR.test(msg) || /^(E[A-Z]+|SQLITE)/.test(String(e?.code || ''))) {
  console.error('Erreur interne :', msg);
  return 'Erreur interne (détails dans le journal du Pi)';
}</code></pre>
<p>Le détail va dans le journal (visible dans Réglages &gt; Serveur), l'utilisateur ne reçoit qu'un message générique. Même idée que « Identifiants incorrects » : ne rien apprendre à un attaquant.</p>

<h2>Le bot Discord a aussi ses droits</h2>
<p>Les commandes <code>/cote</code> et <code>/manque</code> sont réservées à l'admin. Le serveur accepte un utilisateur Discord s'il est lié à un compte admin (table <code>vinted_ping_config</code>) ou s'il a la permission « Administrateur » du serveur Discord (<code>discordSiteUser</code>). Les réponses ne sont visibles que par lui. Détails au chapitre 11.</p>

<h2>Où vivent les secrets (sans jamais les recopier)</h2>
<p>Un <strong>secret</strong> est une valeur qui donne un accès : mot de passe, clé, jeton. La règle du projet : <em>jamais dans le code, jamais sur GitHub, jamais dans un message</em>.</p>
<table>
<tr><th>Secret</th><th>Où il se trouve</th></tr>
<tr><td>Secret de session, compte admin, jeton du bot Discord, clés eBay</td><td>Le fichier <code>.env</code> du Pi (et celui du dossier code du PC). Noms attendus : voir <code>.env.example</code>, qui est versionné <em>sans valeurs</em>.</td></tr>
<tr><td>Session eBay (cookies)</td><td><code>ebay-cookies.json</code>, ignoré par Git.</td></tr>
<tr><td>Hachages des mots de passe</td><td>Table <code>users</code> de <code>prices.db</code>, ignorée par Git.</td></tr>
<tr><td>Identifiants du tunnel Cloudflare</td><td>Configuration système de <code>cloudflared</code> sur le Pi.</td></tr>
<tr><td>Clé SSH vers le Pi</td><td>Dossier <code>.ssh</code> du PC.</td></tr>
</table>
<p>Le fichier <code>.gitignore</code> bloque <code>.env</code>, <code>*.db</code>, <code>ebay-cookies.json</code>, <code>config.json</code>, <code>tasks.json</code>, les sauvegardes et les journaux, justement pour qu'un <code>git add</code> distrait ne les envoie pas sur GitHub.</p>
<div class="securite">Si un secret fuit (collé dans un message, envoyé sur GitHub par erreur dans un <em>commit</em>, <a href="#/deploiement">chapitre 16</a>), le supprimer du fichier ne suffit pas : il faut le <strong>changer</strong> chez le service concerné (régénérer le jeton Discord, la clé eBay, changer <code>SESSION_SECRET</code>…). Un secret publié une seule minute doit être considéré comme connu.</div>
<div class="attention">D'anciennes archives du PC (<code>pokemon-bot-TOUT.zip</code>, <code>pokebot-pi.tar.gz</code>) contiennent un <code>.env</code> en clair. À ne jamais envoyer ni partager ; à supprimer quand elles ne servent plus.</div>

<h2>Ce qui reste fragile (à savoir, pas à paniquer)</h2>
<ul>
  <li>Les compteurs de limites sont en mémoire : un redémarrage les remet à zéro.</li>
  <li><code>'unsafe-inline'</code> dans la CSP (voir plus haut).</li>
  <li>Le mot de passe minimal à la création d'un compte n'est que de 6 caractères : choisis un long mot de passe pour le compte admin.</li>
  <li>Il n'y a pas de double authentification (un code reçu par SMS ou par une application, en plus du mot de passe). La protection repose sur le mot de passe, les limites et le fait que les inscriptions sont fermées.</li>
</ul>

<details class="quiz"><summary>Question : pourquoi le message d'erreur est-il le même si le pseudo n'existe pas ou si le mot de passe est faux ?</summary>
<p>Pour qu'un attaquant ne puisse pas deviner quels pseudos existent. Le serveur compare même un hachage factice pour que la durée de réponse soit identique dans les deux cas.</p></details>
<details class="quiz"><summary>Question : quelle différence entre une erreur 401 et une erreur 403 ?</summary>
<p>401 : le serveur ne sait pas qui tu es (pas connecté). 403 : il sait qui tu es, mais ton rôle ne donne pas le droit (par exemple un compte « user » qui demande une route réservée à l'admin).</p></details>
<details class="quiz"><summary>Question : tu changes <code>ADMIN_PASSWORD</code> dans <code>.env</code> et tu redémarres. Pourquoi l'ancien mot de passe marche-t-il encore ?</summary>
<p>Parce que le compte admin n'est créé qu'une seule fois, quand aucun admin n'existe encore. Son hachage est déjà dans la table <code>users</code> ; <code>.env</code> n'est relu que pour un premier démarrage sur base vide.</p></details>
`});
