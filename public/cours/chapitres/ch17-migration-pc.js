COURS.chapitre({
  id: "migration-pc",
  titre: "La migration vers le PC portable Windows",
  resume: "Pourquoi et comment PokéBot quitte le Raspberry Pi pour un PC portable : l'équivalent Windows de systemd, l'export des données, le tunnel, les vérifications et le retour arrière.",
  niveau: "intermédiaire",
  duree: "45 min",
  html: `
<p class="chapo">Le 16 décembre, la PR 29 a préparé le passage du site du Raspberry Pi à un PC portable Windows allumé en permanence. Ce chapitre explique pourquoi, ce que chaque script remplace, et l'ordre exact des opérations, en pensant surtout à ce qui peut mal tourner.</p>
<div class="note"><strong>Si tu débutes</strong>, retiens : (1) on garde le même code et la même adresse, seule la machine change ; (2) le PC remplace les outils Linux du Pi par leurs équivalents Windows (tâches planifiées, PowerShell) ; (3) l'ordre est crucial : on arrête le Pi <em>avant</em> de démarrer le PC, jamais les deux en même temps ; (4) on garde le Pi intact quelques jours pour pouvoir revenir en arrière.</div>

<div class="note">Ce chapitre décrit la migration <strong>telle que préparée</strong> par le guide <code>deploy/GUIDE-MIGRATION-PC.md</code> et la PR 29. Les scripts Windows ont été vérifiés par analyse de syntaxe et par des tests avec de faux services, mais <strong>pas encore exécutés sur un vrai Windows</strong> (c'est écrit dans la PR). Le guide prévoit un plan B pour le point le plus incertain (le démarrage sans session ouverte).</div>

<h2>Pourquoi quitter le Pi</h2>
<p>Au 15 décembre, le Pi avait des gels complets, des blocages du site jusqu'à 35 s, des sous-tensions à répétition et des sauvegardes en retard (<a href="#/raspberry">chapitre 13</a>). Un PC portable a une alimentation fiable, un vrai disque, beaucoup plus de mémoire, et sa batterie sert d'onduleur de poche en cas de coupure (un <em>onduleur</em> est une batterie de secours qui prend le relais quand le courant saute).</p>
<p>Le principe : <strong>le même code, le même tunnel, la même adresse publique</strong>. Seule la machine change. L'adresse <code>https://pokebot.geekoclock.fr</code> ne bouge pas, car c'est le tunnel Cloudflare qui la porte (<a href="#/cloudflare">chapitre 14</a>) : il suffit de brancher le tunnel sur la nouvelle machine.</p>
<div class="attention">Règle d'or du projet : <strong>jamais PokéBot sur deux machines en même temps</strong>. Deux serveurs, c'est deux bots Discord connectés (alertes en double) et Cloudflare qui répartit les visites entre deux bases différentes. Les scripts sont conçus pour l'éviter (l'export arrête le Pi et l'empêche de redémarrer).</div>

<h2>Pi → PC : qui remplace qui</h2>
<table>
<tr><th>Sur le Pi (Linux)</th><th>Sur le PC (Windows)</th></tr>
<tr><td>service systemd <code>pokebot</code></td><td>tâche planifiée <strong>PokeBot</strong> qui lance le <strong>superviseur</strong> <code>deploy\\windows\\superviseur.js</code></td></tr>
<tr><td><code>journalctl -u pokebot -f</code></td><td><code>pokebot.ps1 journal</code> ; fichiers dans <code>C:\\pokebot\\logs\\</code> (14 jours gardés)</td></tr>
<tr><td><code>sudo systemctl restart pokebot</code></td><td><code>pokebot.ps1 redemarrer</code></td></tr>
<tr><td><code>bash deploy/mettre-a-jour.sh</code></td><td><code>deploy\\windows\\mettre-a-jour.ps1</code></td></tr>
<tr><td>timer 5h30 → clé USB</td><td>tâche <strong>PokeBot - sauvegarde</strong> 5h30 → dossier <code>POKEBOT_USB_DIR</code> du <code>.env</code> (même script, même rotation)</td></tr>
<tr><td>reboot quotidien à 4h30</td><td>supprimé : inutile sur un PC (l'entretien nocturne de la base continue)</td></tr>
<tr><td>service <code>cloudflared</code> Linux</td><td>service <code>cloudflared</code> Windows, <strong>même tunnel</strong></td></tr>
<tr><td>Chromium du système</td><td>Chrome téléchargé par Puppeteer (ou Chrome/Edge du PC)</td></tr>
<tr><td>limites de mémoire (384 Mo)</td><td>aucune limite</td></tr>
</table>

<h2>Le superviseur : systemd fait maison</h2>
<p>Windows n'a pas de systemd. Plutôt que d'installer un outil tiers, le projet fournit un petit programme Node, <code>deploy/windows/superviseur.js</code>, qui reprend ses rôles :</p>
<ul>
  <li>lancer <code>server.js</code> comme <strong>programme enfant</strong> (un programme lancé et surveillé par un autre, son « parent ») et le relancer s'il plante (code ≠ 0) ou si on clique sur « Redémarrer » dans le site (code 75, voir chapitre 13) ; un « Arrêter » (code 0) le laisse arrêté ;</li>
  <li>écrire le journal dans <code>logs\\pokebot-AAAA-MM-JJ.log</code> ;</li>
  <li>lancer <code>verifier-site.js</code> après chaque démarrage (alerte Discord en cas de problème) ;</li>
  <li>écouter des ordres de <code>pokebot.ps1</code> sur <code>http://127.0.0.1:3334</code> (<code>/etat</code>, <code>/redemarrer</code>, <code>/arreter</code>), <strong>seulement en local</strong>, jamais depuis Internet.</li>
</ul>
<p>Le serveur sait qu'il est supervisé grâce à la variable <code>POKEBOT_SUPERVISE</code>, comme il reconnaît systemd par <code>INVOCATION_ID</code> :</p>
<pre data-source="server.js (route /api/server-restart)"><code>if (process.env.INVOCATION_ID || process.env.POKEBOT_SUPERVISE) {
  console.log(process.env.INVOCATION_ID ? '🚀 Relance par systemd…' : '🚀 Relance par le superviseur…');
  return setTimeout(() => process.exit(75), 100);
}</code></pre>
<h3>L'arrêt propre sans SIGTERM</h3>
<p>Sous Linux, systemd demande l'arrêt avec le signal SIGTERM, et <code>server.js</code> ferme alors proprement ses tâches, Chromium et les bases. Windows n'a pas de SIGTERM : un programme y est simplement tué net. Le superviseur parle donc à son enfant par le <strong>canal de messages de Node</strong> (IPC), et <code>server.js</code> écoute :</p>
<pre data-source="server.js (fin du fichier, raccourci)"><code>process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
if (process.send) {   // lancé par le superviseur
  process.on('message', m => { if (m === 'arret') gracefulShutdown('arrêt demandé par le superviseur'); });
}</code></pre>
<p>Autres adaptations dans <code>server.js</code> : <code>vcgencmd</code> (la sonde de tension du Pi) n'est lue que sous Linux, et <code>sauvegarde-quotidienne.js</code> lit le <code>.env</code> <em>avant</em> de choisir le dossier de sauvegarde, et sait reconnaître un lecteur Windows. Le tout sans changer le comportement sur le Pi.</p>

<h2>Les tâches planifiées Windows</h2>
<p>L'équivalent des services et des timers s'appelle le <strong>Planificateur de tâches</strong>. <code>installer-windows.ps1</code> en crée deux :</p>
<pre data-source="deploy/windows/installer-windows.ps1 (extraits)"><code>$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable 
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
…
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited</code></pre>
<ul>
  <li><code>-AtStartup</code> : au démarrage de Windows, <strong>sans qu'une session soit ouverte</strong> (pas besoin de se connecter à l'écran).</li>
  <li><code>S4U</code> : la tâche tourne sous ton compte Windows sans que ton mot de passe soit enregistré (limite : elle ne peut pas ouvrir de dossier partagé protégé sur le réseau, sans conséquence ici).</li>
  <li>Tourne aussi sur batterie, sans limite de durée, relancée jusqu'à 999 fois à 1 minute d'écart.</li>
</ul>
<p>La seconde tâche, <strong>PokeBot - sauvegarde</strong>, lance <code>sauvegarde-quotidienne.js</code> chaque jour à 5h30 (<a href="#/sauvegardes">chapitre 15</a>).</p>
<div class="attention">Point incertain, jamais testé sur le vrai PC : le démarrage sans session. Si le site ne répond pas après un redémarrage à froid, le plan B est <code>installer-windows.ps1 -Session</code> (PokéBot démarre à l'ouverture de session), combiné à la <strong>connexion automatique</strong> de Windows (réglable avec l'outil <code>netplwiz</code>, à taper dans le menu Démarrer).</div>
<h3>Le reste de l'installation</h3>
<ul>
  <li><strong>Pas de veille</strong>, sur secteur comme sur batterie, et <strong>rien à la fermeture du capot</strong> (<code>powercfg</code>) : un portable qui s'endort n'héberge plus rien.</li>
  <li><strong>Pare-feu</strong> : port 3333 ouvert aux seuls réseaux privés (accès depuis la maison par <code>http://NOM-DU-PC:3333</code>).</li>
  <li><strong>Modules npm</strong> installés puis <code>sqlite3</code> et <code>sharp</code> contrôlés, avec réparation du piège npm 12 vu sur le Pi.</li>
  <li><strong>Refus d'installer dans OneDrive</strong> : OneDrive synchronise les fichiers en continu et abîme une base SQLite ouverte. Le dossier doit être <code>C:\\pokebot</code>.</li>
</ul>
<div class="astuce">Les scripts <code>.ps1</code> sont écrits sans accents dans leurs messages et se lancent avec <code>powershell -ExecutionPolicy Bypass -File …</code> : sans cette option, Windows refuse par défaut d'exécuter un script téléchargé.</div>

<h2>Le déroulé, étape par étape</h2>
<p>Durée totale : environ 1 h, dont <strong>20 minutes de coupure</strong> du site. L'ordre est étudié pour que le Pi reste en ligne le plus longtemps possible.</p>
<div class="flow col">
  <div class="box">0. Rebrancher le Pi dès maintenant<small>il continue d'enregistrer les ventes ; sauvegarde de 5h30 comme filet</small></div><span class="arrow">↓</span>
  <div class="box">1-3. Préparer le PC (le Pi reste en ligne)<small>Windows à jour, winget (Node, Git, cloudflared), git clone dans C:\\pokebot, installer-windows.ps1</small></div><span class="arrow">↓</span>
  <div class="box">4. Exporter depuis le Pi puis importer sur le PC<small>coupure du site : le Pi s'arrête, les données sont copiées</small></div><span class="arrow">↓</span>
  <div class="box">5. Démarrer PokeBot sur le PC<small>relancer installer-windows.ps1</small></div><span class="arrow">↓</span>
  <div class="box">6. Brancher le tunnel Cloudflare sur le PC<small>commande « Windows » de la page du tunnel</small></div><span class="arrow">↓</span>
  <div class="box">7. Vérifier<small>pokebot.ps1 etat, verifier-site.js, téléphone en 4G, test du redémarrage</small></div><span class="arrow">↓</span>
  <div class="box">8. Ranger<small>désactiver l'ancienne sauvegarde, garder le Pi éteint quelques jours</small></div>
</div>

<h3>Étapes 1 à 3 : préparer sans couper</h3>
<pre data-source="deploy/GUIDE-MIGRATION-PC.md (PowerShell administrateur)"><code>winget install --id OpenJS.NodeJS.LTS -e
winget install --id Git.Git -e
winget install --id Cloudflare.cloudflared -e
git clone https://github.com/GeekOclock7/pokebot.git C:\\pokebot
cd C:\\pokebot
powershell -ExecutionPolicy Bypass -File deploy\\windows\\installer-windows.ps1</code></pre>
<p><code>winget</code> est l'installateur de logiciels de Windows, l'équivalent de <code>apt</code>. Il faut <strong>fermer puis rouvrir</strong> PowerShell après, pour que Windows retrouve les nouveaux programmes (<code>node -v</code> doit répondre 22 ou plus). Le script finit par « PokeBot n'est PAS démarré » : normal, les données ne sont pas encore là.</p>

<h3>Étape 4 : exporter, copier, importer</h3>
<p>Sur le Pi, on télécharge deux scripts depuis GitHub (le Pi n'a pas encore la version avec la migration ; les commandes exactes sont dans <code>GUIDE-MIGRATION-PC.md</code>) puis :</p>
<pre data-source="Sur le Pi, via SSH"><code>bash /tmp/migration-pi.sh exporter</code></pre>
<p>Le script <code>migration-pi.sh</code> :</p>
<ol>
  <li><strong>Arrête et désactive</strong> les services du Pi (<code>pokebot</code>, <code>cloudflared</code>, les timers de sauvegarde, de reboot et de garde) <em>et note lesquels étaient actifs</em> dans <code>.services-avant-migration</code>, pour pouvoir les réactiver à l'identique. Rien n'est effacé.</li>
  <li><strong>Copie la base</strong> avec <code>VACUUM INTO</code> puis la <strong>contrôle</strong> avec <code>verifier-base.js</code> (<a href="#/sauvegardes">chapitre 15</a>).</li>
  <li><strong>Ajoute ce qui n'est pas sur GitHub</strong> : <code>.env</code>, <code>ebay-cookies.json</code>, sessions de connexion, <code>tracking.json</code>, <code>config.json</code>, <code>tasks.json</code>, fichiers témoins.</li>
  <li><strong>Range tout dans une archive</strong> <code>pokebot-migration-AAAAMMJJ-HHMM.tar.gz</code> sur la clé USB et affiche la commande exacte de copie vers le PC.</li>
</ol>
<div class="securite">Cette archive contient le <code>.env</code> : donc les secrets. On la copie par <code>scp</code> (connexion chiffrée) puis on la <strong>supprime</strong> des deux côtés quand la migration est validée.</div>
<p>Sur le PC, <code>scp</code> rapatrie l'archive dans <code>C:\\pokebot-import</code>, puis <code>importer-donnees.ps1 -Source …</code> la déballe. Le script refuse de continuer si PokéBot tourne déjà, <strong>déplace</strong> (sans effacer) les données déjà présentes dans <code>backup\\avant-import-…</code>, remet chaque fichier à sa place et contrôle la base. Il doit afficher « OK : base intacte : … ventes, … annonces suivies » et rien dans « manque ».</p>
<h3>Plan B : le Pi ne démarre plus</h3>
<p>On part de la sauvegarde la plus récente (la clé USB du Pi branchée sur le PC, ou <code>F:\\Bot pokemon\\sauvegardes-pi\\</code>). On perd ce qui s'est passé depuis. Les sauvegardes ne contiennent pas les secrets : <code>.env</code> et <code>ebay-cookies.json</code> sont à copier depuis l'ancien PC, et le script indique ce qui manque.</p>

<h3>Étape 6 : le tunnel</h3>
<p>Dans le tableau de bord Cloudflare (Zero Trust &gt; Networks &gt; Tunnels &gt; <strong>pokebot</strong> &gt; Configure), on choisit « Windows » et on copie la commande <code>cloudflared.exe service install …</code> ; elle contient le jeton, donc elle ne se partage pas. Après l'avoir collée dans PowerShell administrateur, le connecteur du PC passe « Healthy » et celui du Pi « Down » (normal). <strong>Rien d'autre à changer</strong> : la route pointe toujours vers <code>localhost:3333</code>.</p>

<h3>Étape 7 : vérifier vraiment</h3>
<pre data-source="Sur le PC"><code>powershell -ExecutionPolicy Bypass -File deploy\\windows\\pokebot.ps1 etat
node deploy\\verifier-site.js</code></pre>
<ul>
  <li><code>etat</code> : « PokeBot tourne », « Site local : répond », tunnel <code>Running</code>.</li>
  <li><code>verifier-site.js</code> finit par ✅ : il contrôle le site en local, par l'adresse publique, et le bot Discord.</li>
  <li><strong>Depuis le téléphone en 4G</strong> (pas en Wi-Fi de la maison) : l'adresse publique s'ouvre.</li>
  <li>Sur Discord : <code>/cote</code> répond. Dans le site : Réglages &gt; Santé des tâches.</li>
  <li><strong>Redémarrer Windows sans ouvrir de session</strong>, attendre 2 minutes, puis tester depuis le téléphone : c'est le test du point incertain.</li>
  <li>Le lendemain : <code>pokebot.ps1 etat</code> doit montrer une sauvegarde faite à 5h30.</li>
</ul>

<h2>Le retour arrière</h2>
<p>La migration est réversible tant que le Pi est intact, d'où le conseil de le garder éteint « quelques jours ». Pour revenir :</p>
<ol>
  <li><strong>Arrêter le PC</strong> : <code>pokebot.ps1 arreter</code>, <code>Disable-ScheduledTask -TaskName "PokeBot"</code>, <code>Stop-Service cloudflared</code> (et le désactiver).</li>
  <li>Si le PC a enregistré des données utiles : <code>node deploy\\sauvegarde-db.js C:\\pokebot-retour.db</code>, puis copie vers le Pi.</li>
  <li>Sur le Pi : <code>bash /tmp/migration-pi.sh reactiver</code> (ou avec le fichier de base du PC en argument). Les services repartent <strong>exactement comme avant l'export</strong>, d'après le fichier <code>.services-avant-migration</code>.</li>
</ol>
<div class="attention">Même en retour arrière, l'ordre est impératif : <strong>d'abord arrêter le PC, ensuite réactiver le Pi</strong>. L'inverse recrée le double bot Discord.</div>

<h2>Ce que ça change au quotidien</h2>
<p>Les commandes se lancent depuis <code>C:\\pokebot</code>. Les plus utiles :</p>
<table>
<tr><th>Pour…</th><th>Commande</th></tr>
<tr><td>savoir si tout tourne</td><td><code>…\\pokebot.ps1 etat</code></td></tr>
<tr><td>suivre le journal</td><td><code>…\\pokebot.ps1 journal</code></td></tr>
<tr><td>redémarrer, arrêter, démarrer</td><td><code>…\\pokebot.ps1 redemarrer</code> / <code>arreter</code> / <code>demarrer</code> (le bouton du site marche aussi)</td></tr>
<tr><td>sauvegarder tout de suite</td><td><code>…\\pokebot.ps1 sauvegarder</code></td></tr>
<tr><td>mettre à jour depuis GitHub</td><td><code>…\\mettre-a-jour.ps1</code></td></tr>
</table>
<ul>
  <li>Session eBay expirée : le PC a un écran, donc <code>node login-ebay.js</code> directement, puis <code>pokebot.ps1 redemarrer</code> (plus de renvoi de cookies au Pi).</li>
  <li>Windows redémarre seul après une mise à jour : la tâche « au démarrage » relance PokéBot.</li>
  <li>Les secrets restent dans <code>C:\\pokebot\\.env</code>.</li>
  <li>Une session Claude peut désormais travailler <em>directement</em> sur le dossier du site du PC (fonction « Remote Control » de Claude, qui pilote ton ordinateur avec ton accord), sans passer par SSH.</li>
  <li>Batterie : activer, si le constructeur le propose, la limite de charge à ~80 % (le PC sera branché en permanence).</li>
</ul>

<details class="quiz"><summary>Question : pourquoi exporter depuis le Pi juste avant de démarrer le PC, et pas la veille ?</summary>
<p>Parce que le Pi continue d'enregistrer des ventes tant qu'il tourne. L'export arrête le Pi puis copie tout : aucune donnée n'est perdue. Exporter la veille ferait perdre une journée de ventes détectées.</p></details>
<details class="quiz"><summary>Question : pourquoi le site ne doit-il pas être dans un dossier OneDrive ?</summary>
<p>OneDrive synchronise les fichiers en continu en arrière-plan, y compris <code>prices.db</code> pendant qu'elle est ouverte et écrite : la base peut être abîmée. Le script d'installation refuse donc de s'installer dans OneDrive. (Les <em>sauvegardes</em>, elles, peuvent aller dans OneDrive : ce sont des fichiers fermés.)</p></details>
`});
