COURS.chapitre({
  id: "cloudflare",
  titre: "Cloudflare, le tunnel et le réseau",
  resume: "Comment un ordinateur posé chez toi devient joignable par une adresse publique sans ouvrir la box : DNS, tunnel Cloudflare nommé, HTTPS, cache et réglages côté serveur.",
  niveau: "intermédiaire",
  duree: "35 min",
  html: `
<p class="chapo">Ton site tourne sur une machine de ta maison, derrière ta box. Pourtant tu l'ouvres depuis ton téléphone en 4G. Ce chapitre explique le chemin parcouru par une demande, et le rôle de Cloudflare dans ce chemin.</p>
<div class="note"><strong>Si tu débutes</strong>, retiens : ta box bloque toute connexion venue d'Internet. Pour contourner ce blocage sans danger, la machine du site ouvre elle-même un « tuyau » permanent vers <strong>Cloudflare</strong> (une entreprise qui gère des serveurs partout dans le monde). Les visiteurs tapent <code>pokebot.geekoclock.fr</code>, arrivent chez Cloudflare, qui fait passer leurs demandes dans ce tuyau. C'est le <strong>tunnel</strong>.</div>

<h2>Le problème : une machine cachée derrière la box</h2>
<p>Chez toi, la box reçoit une seule adresse IP publique, celle que voit Internet. Les appareils de la maison (PC, Pi, téléphone en Wi-Fi) ont des adresses <strong>privées</strong>, du type <code>192.168.1.x</code>, qui n'ont de sens qu'à l'intérieur. La box fait le tri : elle laisse <em>sortir</em> les demandes de la maison et ramène les réponses, mais elle <strong>refuse</strong> par défaut toute connexion qui arrive de l'extérieur.</p>
<p>Il y a donc deux façons de rendre un site accessible :</p>
<table>
<tr><th>Méthode</th><th>Principe</th><th>Inconvénients</th></tr>
<tr><td>Ouvrir un port (redirection)</td><td>On dit à la box : « tout ce qui arrive sur le port 443 (le port standard du HTTPS) va au Pi ».</td><td>Ton IP publique est exposée, le Pi reçoit directement les attaques, il faut gérer soi-même HTTPS et une IP qui peut changer.</td></tr>
<tr><td><strong>Un tunnel</strong> (choix de PokéBot)</td><td>Le Pi ouvre lui-même une connexion <em>sortante</em> vers Cloudflare et la garde ouverte. Les visiteurs arrivent chez Cloudflare, qui fait passer leurs demandes dans ce tuyau.</td><td>On dépend de Cloudflare.</td></tr>
</table>
<p>Comme la connexion part de la maison, la box la laisse passer sans aucun réglage : <strong>aucun port n'est ouvert</strong>.</p>

<h2>Le chemin d'une demande</h2>
<div class="flow col">
  <div class="box">Ton téléphone tape <code>https://pokebot.geekoclock.fr</code><small>il demande au DNS où se trouve ce nom</small></div><span class="arrow">↓</span>
  <div class="box">Le DNS (géré par Cloudflare) répond : « chez Cloudflare »<small>la vraie adresse de la maison n'apparaît jamais</small></div><span class="arrow">↓</span>
  <div class="box">Un serveur Cloudflare reçoit la demande en HTTPS<small>il déchiffre, applique ses protections, regarde son cache</small></div><span class="arrow">↓</span>
  <div class="box">Il la fait passer dans le tunnel<small>connexion ouverte par le programme cloudflared chez toi</small></div><span class="arrow">↓</span>
  <div class="box">cloudflared la remet à <code>http://localhost:3333</code><small>c'est-à-dire à server.js, sur la même machine</small></div>
</div>
<p>La réponse refait le chemin inverse. Pour <code>server.js</code>, toutes les demandes semblent venir de la machine elle-même (<code>localhost</code>) : il faut un réglage pour retrouver la vraie adresse du visiteur (voir plus bas).</p>

<h3>Le DNS, l'annuaire d'Internet</h3>
<p>Le <strong>DNS</strong> traduit un nom (<code>pokebot.geekoclock.fr</code>) en adresse. Le domaine <code>geekoclock.fr</code> a été confié à Cloudflare, qui gère donc son annuaire. Pour le tunnel, l'entrée est un <strong>CNAME</strong> (un alias, comme un renvoi d'adresse postale) : « <code>pokebot</code> est un autre nom pour <code>&lt;identifiant-du-tunnel&gt;.cfargotunnel.com</code> », avec le « nuage orange » activé (le trafic passe par Cloudflare au lieu d'aller directement à une adresse).</p>
<div class="note">Cloudflare crée ce CNAME tout seul quand on ajoute un <em>Public hostname</em> au tunnel. Si la route est modifiée après coup, il faut parfois l'ajouter à la main (c'est décrit dans <code>GUIDE-RASPBERRY.md</code>).</div>

<h2>Le tunnel nommé et cloudflared</h2>
<p><strong>cloudflared</strong> est le petit programme de Cloudflare qui maintient le tunnel. Sur le Pi, il tournait comme un service systemd appelé <code>cloudflared</code> ; sur le PC Windows, c'est un service Windows du même nom (<a href="#/migration-pc">chapitre 17</a>).</p>
<p>Un tunnel <strong>nommé</strong> (ici « pokebot ») est enregistré dans ton compte Cloudflare, avec :</p>
<ul>
  <li>un <strong>jeton</strong> secret, donné à cloudflared à l'installation (<code>cloudflared service install &lt;jeton&gt;</code>) : c'est lui qui prouve que ta machine a le droit de servir ce tunnel ;</li>
  <li>une ou plusieurs <strong>routes</strong> (<em>Public hostname</em>) : sous-domaine <code>pokebot</code>, domaine <code>geekoclock.fr</code>, service <code>HTTP</code> → <code>localhost:3333</code>.</li>
</ul>
<p>On le gère dans le tableau de bord (le site d'administration de ton compte Cloudflare) : <strong>dash.cloudflare.com &gt; Zero Trust &gt; Networks &gt; Tunnels</strong>. Chaque machine qui fait tourner cloudflared avec ce jeton y apparaît comme un <strong>connecteur</strong>, « Healthy » s'il est relié.</p>
<div class="securite">Le jeton du tunnel est un secret : qui l'a peut brancher sa propre machine sur ton adresse. Sur le Pi, il est dans la configuration système de cloudflared (<code>/etc/systemd/system/cloudflared.service</code>, ligne <code>--token</code>) ; dans le tableau de bord Cloudflare, il apparaît dans la commande d'installation. Ne le colle nulle part ailleurs que dans cette commande.</div>
<div class="attention">Deux connecteurs actifs sur le même tunnel (Pi <em>et</em> PC), et Cloudflare répartit les visites entre les deux : chaque machine aurait sa propre base et son propre bot Discord. C'est pourquoi le script de migration arrête cloudflared sur le Pi avant que le PC ne prenne le relais.</div>

<h2>Un peu d'histoire : trois façons d'être en ligne</h2>
<table>
<tr><th>Période</th><th>Méthode</th><th>Pourquoi on en a changé</th></tr>
<tr><td>Octobre 2026 (arrivée sur le Pi)</td><td><strong>Tailscale Funnel</strong> (un service concurrent qui faisait la même chose ; adresse en <code>.ts.net</code>)</td><td>Remplacé lors de l'audit sécurité de novembre par une adresse sur ton propre domaine. Plusieurs commentaires de <code>server.js</code> parlent encore de « l'adresse Tailscale ».</td></tr>
<tr><td>Prévu par <code>install-pi.sh</code></td><td><strong>Lien rapide</strong> <code>trycloudflare.com</code> (service <code>pokebot-tunnel</code>)</td><td>Gratuit et sans compte, mais <strong>le lien change à chaque redémarrage</strong> : il fallait le retrouver avec <code>lien.sh</code>. Une « garde » (<code>garde-tunnel.sh</code>, toutes les 2 min) le relançait quand Cloudflare l'oubliait.</td></tr>
<tr><td>Depuis le 10/11</td><td><strong>Tunnel nommé</strong> sur <code>pokebot.geekoclock.fr</code> (service <code>cloudflared</code>)</td><td>Adresse fixe, HTTPS fourni, pas de port ouvert. Funnel coupé, <code>pokebot-tunnel</code> désactivé.</td></tr>
</table>
<pre data-source="deploy/pokebot-tunnel.service (l'ancien lien rapide)"><code>ExecStart=/usr/bin/cloudflared tunnel --no-autoupdate --url http://localhost:3333 --logfile __APP_DIR__/tunnel.log</code></pre>

<h2>HTTPS sans y penser</h2>
<p><strong>HTTPS</strong> chiffre la conversation entre le navigateur et le serveur (le cadenas). Il faut pour cela un <strong>certificat</strong> : une sorte de carte d'identité numérique du site, délivrée par un organisme reconnu, qui prouve au navigateur qu'il parle bien au vrai <code>pokebot.geekoclock.fr</code>. Avec le tunnel, c'est Cloudflare qui le fournit et le renouvelle : le navigateur parle en HTTPS à Cloudflare, puis le trafic voyage chiffré dans le tunnel jusqu'à cloudflared, qui le remet en simple HTTP à <code>localhost:3333</code> sur la même machine.</p>

<h2>Ce que server.js doit savoir quand il est derrière Cloudflare</h2>
<h3>trust proxy : retrouver le vrai visiteur</h3>
<p>Un intermédiaire comme Cloudflare s'appelle un <strong>proxy</strong> (ou <em>reverse proxy</em>). Il ajoute à chaque demande un en-tête (une information annexe, <a href="#/bases">chapitre 1</a>) <code>X-Forwarded-For</code> avec l'adresse du vrai visiteur, et <code>X-Forwarded-Proto: https</code>. Express ne les croit que si on le lui dit :</p>
<pre data-source="server.js"><code>// trust proxy seulement si on est derrière un vrai reverse proxy (ngrok, Cloudflare, etc.)
// En dev local pur, désactiver pour éviter le spoofing de X-Forwarded-For
const BEHIND_PROXY = process.env.BEHIND_PROXY === '1' || process.env.NODE_ENV === 'production';
if (BEHIND_PROXY) app.set('trust proxy', 1);</code></pre>
<p>Pourquoi c'est important :</p>
<ul>
  <li>les <strong>limites de requêtes</strong> (600/min pour le site, 40/min sur l'API sans être connecté, 8 tentatives de connexion par fenêtre) comptent par adresse IP : sans <code>trust proxy</code>, tous les visiteurs auraient la même (celle de cloudflared) ;</li>
  <li><code>req.secure</code> devient vrai pour une visite en HTTPS, ce qui active l'en-tête <code>Strict-Transport-Security</code> (le navigateur refusera ensuite le HTTP simple) et le cookie de session <code>secure: 'auto'</code> (envoyé seulement en HTTPS).</li>
</ul>
<div class="note">Le service systemd et la tâche Windows lancent le site avec <code>NODE_ENV=production</code> : <code>trust proxy</code> est donc actif en production sans rien ajouter au <code>.env</code>.</div>

<h3>Le cache de Cloudflare et le piège du 9 décembre</h3>
<p>Cloudflare garde une copie des fichiers statiques (scripts, CSS) pour les servir plus vite. Le 9/12, il servait encore un <strong>ancien</strong> <code>common.js</code> après une mise à jour : la fiche d'une carte ne s'ouvrait plus. Deux corrections en sont nées :</p>
<ol>
  <li><strong>Versions automatiques</strong> (PR 18) : dans <code>index.html</code>, chaque <code>src="js/x.js?v=…"</code> est remplacé à l'envoi par une <em>empreinte</em> du contenu. Un fichier modifié a donc toujours une nouvelle adresse, que ni le navigateur ni Cloudflare n'ont en cache.</li>
  <li><strong>Vérification après démarrage</strong> (PR 19) : <code>deploy/verifier-site.js</code> télécharge chaque fichier en local <em>et</em> par l'adresse publique (<code>SITE_PUBLIC_URL</code> du <code>.env</code>) et vérifie qu'ils sont identiques.</li>
</ol>
<pre data-source="server.js (commentaire de la section « Fichiers du site »)"><code>// Un fichier demandé avec ?v=… (scripts d'index.html) est
// gardé un an par le navigateur et par Cloudflare. Le reste (index.html,
// pokemon-fr-en.json) est revérifié à chaque visite (réponse 304 si inchangé).</code></pre>

<h2>L'accès depuis la maison</h2>
<p>Sur le réseau de la maison, on peut aussi ouvrir le site sans passer par Internet : <code>http://pokebot.local:3333</code> pour le Pi (le nom <code>.local</code> est annoncé sur le réseau par la machine elle-même), ou <code>http://127.0.0.1:3333</code> depuis la machine qui héberge. Sur le PC Windows, l'installation ouvre le port 3333 dans le pare-feu, <strong>seulement pour les réseaux privés</strong> :</p>
<pre data-source="deploy/windows/installer-windows.ps1"><code>New-NetFirewallRule -DisplayName 'PokeBot 3333' -Direction Inbound -Protocol TCP -LocalPort 3333 -Action Allow -Profile Private</code></pre>
<div class="astuce">Le cookie de connexion est propre à chaque adresse : il faut se connecter une fois sur <code>pokebot.local</code> et une fois sur l'adresse publique.</div>

<h2>Quand ça ne répond pas</h2>
<table>
<tr><th>Ce que tu vois</th><th>Ce que ça veut dire</th></tr>
<tr><td>Page Cloudflare « erreur 530 » ou « 1033 »</td><td>Cloudflare n'a aucun connecteur relié : cloudflared est arrêté, ou la machine est éteinte ou figée.</td></tr>
<tr><td>Page Cloudflare « erreur 502 »</td><td>Le tunnel marche, mais rien ne répond sur <code>localhost:3333</code> : PokéBot est arrêté ou en train de démarrer.</td></tr>
<tr><td>Le site s'ouvre en local mais pas depuis la 4G</td><td>Problème côté tunnel : regarder l'état du connecteur dans le tableau de bord et le service <code>cloudflared</code>.</td></tr>
</table>
<p>Les commandes pour vérifier sont rassemblées dans le <a href="#/depannage">chapitre 18</a>.</p>

<details class="quiz"><summary>Question : pourquoi le tunnel n'oblige-t-il pas à ouvrir un port sur la box ?</summary>
<p>Parce que c'est cloudflared, chez toi, qui ouvre la connexion vers Cloudflare (une connexion sortante, que la box laisse passer). Les visiteurs ne se connectent jamais directement à ta maison : ils parlent à Cloudflare, qui relaie dans ce tuyau.</p></details>
<details class="quiz"><summary>Question : que se passerait-il sans <code>app.set('trust proxy', 1)</code> ?</summary>
<p>Toutes les demandes sembleraient venir de cloudflared (même adresse) : un seul visiteur un peu actif ferait atteindre la limite de requêtes à tout le monde, et <code>req.secure</code> resterait faux, donc pas d'en-tête HSTS ni de cookie réservé au HTTPS.</p></details>
`});
