COURS.chapitre({
  id: "raspberry",
  titre: "Le Raspberry Pi : Linux, systemd et ses limites",
  resume: "Le petit ordinateur qui a hébergé PokéBot : Linux, les services systemd, les timers de 4h30 et 5h30, les limites mémoire et pourquoi il a fini par geler.",
  niveau: "débutant à intermédiaire",
  duree: "45 min",
  html: `
<p class="chapo">Pendant deux mois, tout PokéBot a tourné sur un Raspberry Pi 3 posé chez toi. Après ce chapitre, tu sauras comment Linux le fait démarrer tout seul, comment le lire quand il va mal, et pourquoi on l'a quitté pour un PC portable.</p>
<div class="note"><strong>Si tu débutes</strong>, retiens : (1) le Pi est un petit ordinateur sous <strong>Linux</strong> qu'on pilote à distance avec des commandes tapées dans un terminal ; (2) <strong>systemd</strong> est le programme de Linux qui démarre PokéBot tout seul et le relance s'il plante ; (3) le Pi a fini par geler à cause de sa carte mémoire lente et de son alimentation fragile. Les tableaux de commandes servent de pense-bête : tu n'as pas à les retenir. Si le terminal est nouveau pour toi, lis d'abord l'annexe <a href="#/terminal">Le terminal : premiers pas</a>.</div>

<h2>Un ordinateur de la taille d'une carte de crédit</h2>
<p>Le <strong>Raspberry Pi 3</strong> est un vrai ordinateur, très petit et très économe : il consomme quelques watts, contre 30 à 60 pour un PC. Il a été choisi pour pouvoir rester allumé 24 h/24 sans laisser le PC tourner (le Suivi des prix de 8h passe ainsi tous les jours).</p>
<table>
<tr><th>Pièce</th><th>Sur le Pi de PokéBot</th><th>Ce que ça implique</th></tr>
<tr><td>Mémoire vive (RAM)</td><td>1 Go</td><td>Node + Chromium doivent tenir dedans : tout est étalé, 2 onglets Chromium max.</td></tr>
<tr><td>Processeur</td><td>4 cœurs ARM lents (ARM est une famille de processeurs économes, celle des téléphones, différente de celle des PC)</td><td>Une Analyse prend plus de temps que sur le PC.</td></tr>
<tr><td>Stockage</td><td>Carte microSD de 8 Go (~87 % pleine)</td><td>Lente, et fragile en cas de coupure de courant.</td></tr>
<tr><td>Clé USB 4 Go</td><td>Montée sur <code>/mnt/pokebot-sauvegardes</code></td><td>Sauvegardes, et depuis le 13/12 la base elle-même.</td></tr>
<tr><td>Alimentation</td><td>5 V, 2,5 A demandés</td><td>Trop faible = sous-tensions, gels, fichiers abîmés.</td></tr>
</table>
<p>Il n'a ni écran ni clavier : on le pilote à distance par <strong>SSH</strong> (voir <a href="#/bases">chapitre 1</a>), avec le nom d'hôte (le nom de la machine sur le réseau) <code>pokebot.local</code>. Le code est rangé dans <code>~/pokemon-bot</code> (le <code>~</code> veut dire « mon dossier personnel »).</p>

<h2>Linux en dix minutes</h2>
<p>Le Pi utilise <strong>Raspberry Pi OS Lite 64 bits</strong>, une variante de <strong>Debian</strong>, elle-même une distribution de <strong>Linux</strong> (une <em>distribution</em> est une version « prête à l'emploi » de Linux, avec ses programmes et ses réglages). « Lite » veut dire sans bureau graphique : seulement le terminal, ce qui économise la mémoire.</p>
<h3>Les chemins</h3>
<p>Sous Linux, il n'y a pas de lettres de lecteur (<code>C:</code>, <code>F:</code>). Tout part d'une seule racine <code>/</code>, et les séparateurs sont des <code>/</code> (pas des <code>\\</code> comme sous Windows). Les dossiers qui comptent pour PokéBot :</p>
<table>
<tr><th>Chemin</th><th>Contenu</th></tr>
<tr><td><code>~/pokemon-bot</code></td><td>Le code (copie git de GitHub), le <code>.env</code> et les données.</td></tr>
<tr><td><code>/etc/systemd/system/</code></td><td>Les fichiers de services (le « démarrage automatique »).</td></tr>
<tr><td><code>/mnt/pokebot-sauvegardes</code></td><td>La clé USB.</td></tr>
<tr><td><code>/var/log/journal</code></td><td>Le journal système, conservé entre deux redémarrages.</td></tr>
<tr><td><code>/tmp</code></td><td>Fichiers temporaires, effacés au redémarrage.</td></tr>
</table>
<h3>sudo et les droits</h3>
<p>Un utilisateur normal ne peut pas modifier le système. <code>sudo</code> devant une commande la lance « en administrateur » après avoir demandé le mot de passe. Les scripts de <code>deploy/</code> l'utilisent pour installer des paquets ou des services.</p>
<div class="note">Claude n'a jamais eu <code>sudo</code> sur le Pi : redémarrages, installations système et commandes <code>sudo</code> restaient à faire par toi. C'est une protection volontaire.</div>
<h3>apt : le magasin de logiciels</h3>
<p><code>apt</code> installe les programmes du système, appelés <strong>paquets</strong>, depuis un catalogue en ligne (comme un magasin d'applications, mais en ligne de commande). Le début de <code>install-pi.sh</code> le montre :</p>
<pre data-source="deploy/install-pi.sh"><code>sudo apt-get update
sudo apt-get install -y chromium build-essential python3 curl ca-certificates</code></pre>
<p>Chromium (le navigateur que pilote Puppeteer), les outils de compilation (pour les modules natifs comme <code>sqlite3</code>), puis Node.js 24 et <code>cloudflared</code> sont installés de la même façon.</p>

<h2>systemd : le chef d'orchestre du démarrage</h2>
<p>Quand Linux démarre, un programme appelé <strong>systemd</strong> lance tout le reste. Tu peux sauter le détail des lignes du fichier ci-dessous : l'important est le tableau qui le traduit. On lui décrit chaque programme à faire tourner dans un petit fichier texte, un <strong>service</strong> (fichier <code>.service</code>). systemd le démarre au bon moment, le relance s'il plante et note tout ce qu'il écrit dans le journal.</p>
<p>Voici le service de PokéBot, tel qu'il est dans le dépôt :</p>
<pre data-source="deploy/pokebot.service (raccourci)"><code>[Unit]
Description=PokéBot (site + bot Discord)
After=network-online.target

[Service]
User=__APP_USER__
WorkingDirectory=__APP_DIR__
ExecStart=/usr/bin/node server.js
Restart=on-failure
RestartSec=5
KillMode=mixed
TimeoutStopSec=30
Environment=NODE_ENV=production
Environment=NODE_OPTIONS=--max-old-space-size=384
MemoryHigh=550M
MemoryMax=700M
MemorySwapMax=150M

[Install]
WantedBy=multi-user.target</code></pre>
<table>
<tr><th>Ligne</th><th>Ce qu'elle veut dire</th></tr>
<tr><td><code>After=network-online.target</code></td><td>Attendre que le réseau soit prêt avant de démarrer.</td></tr>
<tr><td><code>__APP_USER__</code>, <code>__APP_DIR__</code></td><td>Des « trous » remplacés par ton utilisateur et ton dossier quand <code>install-pi.sh</code> copie le fichier dans <code>/etc/systemd/system/</code> (commande <code>sed</code>).</td></tr>
<tr><td><code>ExecStart</code></td><td>La commande lancée : exactement <code>node server.js</code>.</td></tr>
<tr><td><code>Restart=on-failure</code></td><td>Relancer si le programme s'arrête avec une erreur (code différent de 0).</td></tr>
<tr><td><code>KillMode=mixed</code></td><td>À l'arrêt, prévenir d'abord Node seul (le signal SIGTERM, un message du système qui veut dire « merci de t'arrêter ») pour qu'il ferme proprement Chromium et les bases (voir <a href="#/serveur">chapitre 3</a>).</td></tr>
<tr><td><code>NODE_OPTIONS=--max-old-space-size=384</code></td><td>Node ne garde pas plus de 384 Mo d'objets JavaScript.</td></tr>
<tr><td><code>MemoryHigh</code> / <code>MemoryMax</code> / <code>MemorySwapMax</code></td><td>Plafonds pour Node + Chromium ensemble. Au-delà, c'est PokéBot qui redémarre au lieu de figer tout le Pi.</td></tr>
<tr><td><code>WantedBy=multi-user.target</code></td><td>« Démarre-moi à chaque allumage normal du Pi ».</td></tr>
</table>

<h3>Le code 75 : redémarrer depuis le site</h3>
<p>Le bouton <em>Redémarrer</em> de Réglages &gt; Serveur ne relance rien lui-même : il ferme proprement le serveur puis quitte avec un code spécial, 75. Comme ce n'est pas 0, systemd considère que c'est un « échec » et relance. Un <em>Arrêter</em> quitte avec 0 : systemd laisse alors le site arrêté.</p>
<pre data-source="server.js (route /api/server-restart, raccourci)"><code>await shutdown('redémarrage depuis le site');
// Lancé par systemd (Pi) ou par deploy/windows/superviseur.js (PC Windows) : ils relancent
// tout seuls sur code ≠ 0
if (process.env.INVOCATION_ID || process.env.POKEBOT_SUPERVISE) {
  return setTimeout(() => process.exit(75), 100);
}</code></pre>
<p><code>INVOCATION_ID</code> est une variable que systemd donne à chaque programme qu'il lance : c'est ainsi que <code>server.js</code> sait qu'il est surveillé.</p>

<h3>Les commandes systemctl à connaître</h3>
<table>
<tr><th>Commande</th><th>Effet</th></tr>
<tr><td><code>systemctl status pokebot</code></td><td>État du service (actif ? depuis quand ? dernières lignes).</td></tr>
<tr><td><code>systemctl is-active pokebot cloudflared</code></td><td>Réponse courte : <code>active</code> ou non.</td></tr>
<tr><td><code>sudo systemctl restart pokebot</code></td><td>Redémarrer le site.</td></tr>
<tr><td><code>sudo systemctl stop pokebot</code> / <code>start</code></td><td>Arrêter / démarrer.</td></tr>
<tr><td><code>sudo systemctl enable</code> / <code>disable</code></td><td>Activer / couper le démarrage automatique (<code>--now</code> agit tout de suite en plus).</td></tr>
<tr><td><code>sudo systemctl daemon-reload</code></td><td>Relire les fichiers <code>.service</code> après les avoir modifiés.</td></tr>
</table>

<h3>journalctl : lire le journal</h3>
<p>Tout ce que <code>server.js</code> écrit avec <code>console.log</code> atterrit dans le journal de systemd :</p>
<pre data-source="Lire le journal sur le Pi"><code>journalctl -u pokebot -f                      # en direct (Ctrl+C pour quitter)
journalctl -u pokebot -n 50                   # les 50 dernières lignes
journalctl -u pokebot --since "-2 h" | grep -E "Blocage|Error"
journalctl -b -1 -n 30                        # la fin du démarrage PRÉCÉDENT (après un gel)</code></pre>
<p>(<code>|</code> envoie le résultat d'une commande à la suivante, et <code>grep</code> ne garde que les lignes qui contiennent un mot.) Le dernier est précieux : par défaut, Raspberry Pi OS garde le journal en mémoire seulement, donc il disparaît au redémarrage. <code>protections-pi.sh</code> le rend <strong>persistant</strong> (écrit dans <code>/var/log/journal</code>) pour pouvoir lire ce qui s'est passé juste avant un gel.</p>

<h2>Les timers : des tâches à heure fixe</h2>
<p>Un <strong>timer</strong> systemd est l'équivalent d'un réveil : il lance un service à une heure donnée. Le Pi en avait plusieurs :</p>
<table>
<tr><th>Service ou timer</th><th>Rôle</th><th>Installé par</th></tr>
<tr><td><code>pokebot</code></td><td>Le site + le bot Discord.</td><td><code>install-pi.sh</code></td></tr>
<tr><td><code>cloudflared</code></td><td>Le tunnel nommé vers l'adresse publique (<a href="#/cloudflare">chapitre 14</a>).</td><td>commande donnée par Cloudflare</td></tr>
<tr><td><code>pokebot-tunnel</code> + garde</td><td>L'ancien lien rapide <code>trycloudflare.com</code>, désactivé depuis le tunnel nommé.</td><td><code>install-pi.sh</code></td></tr>
<tr><td><code>pokebot-redemarrage.timer</code></td><td>Arrêt propre puis redémarrage du Pi chaque jour à <strong>4h30</strong>.</td><td><code>installer-redemarrage.sh</code></td></tr>
<tr><td><code>pokebot-sauvegarde.timer</code></td><td>Copie de la base sur la clé USB à <strong>5h30</strong> (<a href="#/sauvegardes">chapitre 15</a>).</td><td><code>installer-sauvegarde.sh</code></td></tr>
<tr><td><code>pokebot-verif</code></td><td>Après chaque démarrage de PokéBot, <code>verifier-site.js</code> contrôle le site et alerte sur Discord.</td><td><code>installer-verification.sh</code></td></tr>
</table>
<pre data-source="deploy/installer-redemarrage.sh (le timer écrit par le script)"><code>[Timer]
OnCalendar=*-*-* 04:30:00
Persistent=false</code></pre>
<p><code>OnCalendar=*-*-* 04:30:00</code> se lit « n'importe quelle année, n'importe quel mois, n'importe quel jour, à 4h30 ». <code>Persistent=false</code> : si le Pi était éteint à 4h30, il ne rattrape pas ce redémarrage en s'allumant.</p>
<div class="astuce">L'ordre de la nuit est pensé : redémarrage à 4h30 (mémoire remise à zéro), entretien de la base vers 4h50 (tâche <code>entretien</code> de <code>server.js</code>, 20 min après le démarrage), sauvegarde à 5h30, puis Suivi des prix à 8h.</div>

<h2>Les protections contre les plantages</h2>
<p>Le script <code>deploy/protections-pi.sh</code>, lancé une fois, ajoute trois filets :</p>
<ol>
  <li><strong>Journal persistant</strong> (vu plus haut).</li>
  <li><strong>Limites mémoire</strong> du service (les lignes <code>Memory…</code>).</li>
  <li><strong>Chien de garde matériel</strong> (<em>watchdog</em>) : une petite puce du Pi attend un « signe de vie » de systemd toutes les 15 secondes. Si le système se fige complètement et ne le donne plus, la puce redémarre le Pi.</li>
</ol>
<pre data-source="deploy/protections-pi.sh"><code>printf '[Manager]\\nRuntimeWatchdogSec=15\\nRebootWatchdogSec=2min\\n' | sudo tee /etc/systemd/system.conf.d/watchdog.conf</code></pre>
<div class="attention">En pratique, le chien de garde n'a pas toujours fonctionné : le 14/12, un gel n'a pas été relancé et il a fallu débrancher le Pi à la main. La cause n'a pas été élucidée.</div>
<p>À cela s'ajoute <strong>1 Go de mémoire d'échange</strong> (<em>swap</em>) créée par <code>install-pi.sh</code> : quand la RAM est pleine, Linux range une partie de la mémoire sur la carte SD. C'est un dépannage, pas une solution : la SD est des centaines de fois plus lente que la RAM. D'où <code>MemorySwapMax=150M</code>, qui empêche PokéBot d'y déborder et de ralentir tout le Pi.</p>

<h2>Les limites qui ont fini par gagner</h2>
<h3>La carte SD, lente et fragile</h3>
<p>Une carte microSD est faite pour des photos, pas pour une base de données qui écrit sans arrêt. Le diagnostic du 12/12 a mesuré des écritures de ~4,5 s. Comme Node n'a qu'un fil (<a href="#/serveur">chapitre 3</a>), une lecture qui attend la SD gèle tout le site : ce sont les « ⏱ Blocage » de 10 à 35 s du journal.</p>
<p>Plusieurs corrections ont été faites dans le code (plus de lecture synchrone, moins d'écritures, mesure de chaque minute coupée par la PR 28) puis, le 13/12, la base a été déplacée sur la clé USB. Ça n'a pas suffi.</p>
<h3>L'alimentation</h3>
<p>Un câble trop long ou une alimentation trop faible font chuter la tension sous les 5 V quand le Pi travaille fort (Chromium, écriture). Le Pi le signale :</p>
<pre data-source="Diagnostic de l'alimentation sur le Pi"><code>vcgencmd get_throttled              # throttled=0x0 = aucun souci depuis le démarrage
journalctl -k | grep -i undervolt   # les alertes de sous-tension du noyau</code></pre>
<p>Le <strong>noyau</strong> (<em>kernel</em>) est le cœur de Linux, la partie qui parle directement au matériel.</p>
<p><code>server.js</code> lit aussi <code>vcgencmd get_throttled</code> et l'affiche dans la ligne « ❤️ en vie » du journal et sur la page Santé des tâches.</p>
<div class="attention">Une sous-tension pendant une écriture coupe le fichier net. Le 06/12, la carte SD a été corrompue et des modules npm abîmés (<code>content-disposition</code>, <code>cheerio-select</code>) : PokéBot ne démarrait plus. Le 13/12, le Pi a enregistré 1 081 sous-tensions en une journée.</div>
<h3>Le bilan</h3>
<p>Au 15/12 : plusieurs gels complets, des blocages jusqu'à 35 s, des sauvegardes en retard. D'où la décision du 16/12 de passer sur un PC portable Windows, qui a beaucoup plus de mémoire, un vrai disque et une alimentation fiable (<a href="#/migration-pc">chapitre 17</a>).</p>

<h2>Réparer des modules npm abîmés</h2>
<p>C'est la panne la plus fréquente après une coupure. Le symptôme au journal : <code>Cannot find module …</code>, <code>Unexpected token</code> dans un fichier de <code>node_modules</code>, ou <code>Could not locate the bindings file</code> pour sqlite3. La réparation, tirée de <code>GUIDE-RASPBERRY.md</code> :</p>
<pre data-source="deploy/GUIDE-RASPBERRY.md"><code>sudo systemctl stop pokebot
cd ~/pokemon-bot
rm -rf node_modules
PUPPETEER_SKIP_DOWNLOAD=true npm ci --omit=dev
node -e "require('sqlite3'); console.log('sqlite3 OK')"
sudo systemctl start pokebot</code></pre>
<ul>
  <li><code>PUPPETEER_SKIP_DOWNLOAD=true</code> : ne pas télécharger le Chrome de Puppeteer, inutile sur le Pi qui a son Chromium (et pas prévu pour ARM).</li>
  <li><code>--omit=dev</code> : ne pas installer les outils de développement.</li>
  <li>La dernière ligne vérifie que la partie compilée de <code>sqlite3</code> se charge.</li>
</ul>
<div class="attention"><strong>Piège npm 12</strong> : depuis npm 12, les scripts d'installation des modules sont bloqués par défaut. Or <code>sqlite3</code> en a besoin pour récupérer son fichier <code>.node</code> compilé. Le <code>package.json</code> l'autorise désormais dans son champ <code>allowScripts</code> ; sinon : <code>npm install-scripts approve sqlite3</code> puis <code>npm rebuild sqlite3</code>.</div>

<details class="quiz"><summary>Question : pourquoi le bouton « Redémarrer » du site quitte-t-il avec le code 75 plutôt que 0 ?</summary>
<p>Parce que le service a <code>Restart=on-failure</code> : systemd ne relance que si le code est différent de 0. Le code 75 déclenche donc la relance, alors qu'un « Arrêter » (code 0) laisse le site arrêté.</p></details>
<details class="quiz"><summary>Question : à quoi sert <code>MemoryMax=700M</code> si le Pi a 1 Go ?</summary>
<p>À garder de la marge pour Linux, SSH et le reste. Si PokéBot (Node + Chromium) s'emballe, c'est lui seul qui est arrêté et relancé, au lieu que tout le Pi se fige.</p></details>
`});
