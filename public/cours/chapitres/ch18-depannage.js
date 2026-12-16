COURS.chapitre({
  id: "depannage",
  titre: "Exploitation et dépannage",
  resume: "Comment vérifier que tout va bien, lire les symptômes (erreurs Cloudflare, gels, blocages, SD pleine, session eBay) et les traiter, sur le Pi comme sur le PC Windows.",
  niveau: "intermédiaire",
  duree: "40 min",
  html: `
<p class="chapo">Ce chapitre est une trousse de secours : d'abord les contrôles de routine, puis un tableau « symptôme → cause probable → quoi faire », avec les vraies commandes du projet.</p>
<div class="note"><strong>Si tu débutes</strong>, le réflexe en trois temps : (1) ouvre <strong>Réglages &gt; Santé des tâches</strong> sur le site ; (2) si le site ne s'ouvre pas, note le code d'erreur affiché par Cloudflare (502 ou 530) et cherche-le dans le premier tableau ci-dessous ; (3) après tout redémarrage, vérifie que ça remarche vraiment avant de passer à autre chose. Les commandes sont à copier telles quelles dans un terminal.</div>

<div class="note">Les commandes sont données pour le <strong>Pi</strong> (bash, <code>systemctl</code>, <code>journalctl</code>) et, quand elles existent, pour le <strong>PC Windows</strong> (<code>pokebot.ps1</code>, voir <a href="#/migration-pc">chapitre 17</a>). Sur le PC, tout se lance depuis <code>C:\\pokebot</code>.</div>

<h2>Quatre façons de voir l'état</h2>
<h3>1. La page Réglages &gt; Santé des tâches</h3>
<p>C'est le tableau de bord intégré au site : état de chaque tâche de fond (<code>catalogue</code>, <code>ebay-sweep</code>, <code>suivi</code>, <code>vinted-watches</code>, <code>entretien</code>…), quota eBay du jour, mémoire, place disque, alimentation du Pi, état des sauvegardes, erreurs récentes. C'est le premier endroit à regarder.</p>
<h3>2. Le journal</h3>
<p>Ce que <code>server.js</code> écrit avec <code>console.log</code>. Quelques lignes types et leur sens :</p>
<table>
<tr><th>Ligne du journal</th><th>Signification</th></tr>
<tr><td><code>❤️ en vie · mémoire node … Mo</code></td><td>Signe de vie régulier (avec la mémoire, la place libre et sur le Pi l'alimentation <code>0x0</code> = OK). Si ces lignes s'arrêtent, le programme est figé ou arrêté.</td></tr>
<tr><td><code>⏱ Blocage 850 ms · requêtes : … · tâches de fond : …</code></td><td>Node n'a pas pu travailler pendant 850 ms (au-delà de 300 ms). La ligne dit ce qui tournait à ce moment.</td></tr>
<tr><td><code>🐢 /api/…</code></td><td>Une requête a été lente.</td></tr>
<tr><td><code>🧮 Cotes calculées</code></td><td>Le recalcul des cotes précalculées a eu lieu.</td></tr>
<tr><td><code>🔄 Redémarrage demandé par … via le site</code></td><td>Le bouton Redémarrer a été utilisé.</td></tr>
</table>
<pre data-source="Lire le journal"><code># Pi
journalctl -u pokebot -n 50
journalctl -u pokebot --since "-2 h" --no-pager | grep -E "Blocage|Error|❌" | tail
# PC (le journal est aussi dans C:\\pokebot\\logs\\pokebot-AAAA-MM-JJ.log)
powershell -ExecutionPolicy Bypass -File deploy\\windows\\pokebot.ps1 journal</code></pre>
<h3>3. Le contrôle complet : verifier-site.js</h3>
<p><code>node deploy/verifier-site.js</code> (Pi et PC) vérifie dans l'ordre : le site répond (jusqu'à 4 min d'attente, démarrage lent) ; il tourne avec le code présent sur disque ; chaque fichier JS/CSS est servi en local <strong>et</strong> par l'adresse publique, avec la même empreinte ; chaque fichier est lisible ; les fonctions appelées d'un fichier à l'autre existent (la fiche carte en tête) ; le bot Discord est connecté. En cas de problème il poste sur Discord (le salon <code>PUBLIC_LINK_CHANNEL_ID</code>), au plus une fois par heure. Code de sortie 0 = OK. Options : <code>--sans-discord</code>, <code>--attente=SECONDES</code>.</p>
<p>Il se lance tout seul après chaque démarrage (service <code>pokebot-verif</code> sur le Pi, superviseur sur le PC) et à la fin de chaque mise à jour.</p>
<h3>4. La liste de contrôle sur le Pi</h3>
<p>En lecture seule, via SSH :</p>
<pre data-source="Contrôles du Pi (passation du 15/12)"><code>systemctl is-active pokebot cloudflared                       # active active
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3333/    # 200
git -C ~/pokemon-bot log -1 --oneline                         # même commit que GitHub main
journalctl -b -1 -n 30 --no-pager                             # fin du démarrage précédent (après un gel)
journalctl -k | grep -i undervolt | wc -l                     # alertes de sous-tension
vcgencmd get_throttled                                        # throttled=0x0 attendu
df -h / /mnt/pokebot-sauvegardes ; free -m ; uptime
cat ~/pokemon-bot/sauvegarde-etat.json                        # dernière copie clé / PC
node ~/pokemon-bot/deploy/verifier-site.js</code></pre>
<p>Sur le PC : <code>deploy\\windows\\pokebot.ps1 etat</code> (tourne ? depuis quand ? dernière sauvegarde ?).</p>

<h2>Symptôme → cause → remède</h2>
<h3>Le site est inaccessible</h3>
<table>
<tr><th>Ce que tu vois</th><th>Cause probable</th><th>Quoi faire</th></tr>
<tr><td>Cloudflare, erreur <strong>530 / 1033</strong></td><td>Aucun connecteur du tunnel n'est relié : cloudflared arrêté, ou machine éteinte ou figée.</td><td>Vérifier que la machine est allumée ; <code>systemctl is-active cloudflared</code> (Pi) ou service <code>cloudflared</code> (PC) ; regarder le connecteur dans Cloudflare Zero Trust &gt; Tunnels.</td></tr>
<tr><td>Cloudflare, erreur <strong>502</strong></td><td>Le tunnel marche mais PokéBot ne répond pas sur <code>localhost:3333</code>.</td><td>Journal ; <code>sudo systemctl restart pokebot</code> (Pi) / <code>pokebot.ps1 redemarrer</code> (PC).</td></tr>
<tr><td>Ouvre en local, pas depuis la 4G</td><td>Tunnel ou DNS.</td><td>Même contrôle du connecteur ; le CNAME <code>pokebot</code> a pu disparaître (voir <a href="#/cloudflare">chapitre 14</a>).</td></tr>
<tr><td>Le Pi répond au <em>ping</em> (un simple test « es-tu là ? » envoyé par le réseau, commande <code>ping pokebot.local</code>) mais pas en SSH, journal qui s'arrête net</td><td>Gel complet du Pi (carte SD ou alimentation).</td><td>Débrancher l'alimentation <strong>10 s</strong>, rebrancher, attendre 2 min. Puis <code>journalctl -b -1</code> et <code>vcgencmd get_throttled</code>.</td></tr>
</table>

<h3>Il démarre mal</h3>
<table>
<tr><th>Message au journal</th><th>Cause</th><th>Remède</th></tr>
<tr><td><code>Cannot find module …</code>, <code>Unexpected token</code> dans <code>node_modules</code></td><td>Module npm abîmé (coupure de courant pendant l'écriture).</td><td>Réinstaller : <code>rm -rf node_modules</code> puis <code>PUPPETEER_SKIP_DOWNLOAD=true npm ci --omit=dev</code> (<a href="#/raspberry">chapitre 13</a>). Sur le PC : <code>npm ci</code>.</td></tr>
<tr><td><code>Could not locate the bindings file</code> (sqlite3)</td><td>Partie compilée absente : piège npm 12 des scripts d'installation bloqués.</td><td><code>npm install-scripts approve sqlite3</code> puis <code>npm rebuild sqlite3</code>. Vérifier : <code>node -e "require('sqlite3')"</code>.</td></tr>
<tr><td><code>Database is closed</code> au redémarrage</td><td>Arrêt non propre (anciennes versions).</td><td>Corrigé par l'arrêt propre (PR 23, 24) ; si ça revient, signaler.</td></tr>
<tr><td><code>heap out of memory</code></td><td>Fuite mémoire ou limite de 384 Mo dépassée (une fuite Vinted en a déjà causé une, corrigée).</td><td>Le service redémarre tout seul ; chercher quelle tâche gonfle dans « ❤️ en vie ».</td></tr>
</table>

<h3>Il est lent ou « se fige » par moments</h3>
<p>Cherche les <code>⏱ Blocage</code> au journal : la ligne nomme les requêtes et tâches de fond en cours. Causes déjà rencontrées :</p>
<ul>
  <li><strong>Carte SD lente</strong> (écritures de plusieurs secondes) : seule vraie solution, changer de support (un SSD USB, disque rapide sans pièce mobile, branché en USB) ou de machine.</li>
  <li><strong>Lecture synchrone d'un fichier</strong> (<code>readFileSync</code>) : bloquait 10 s ; corrigée (PR 22), les petits fichiers sont gardés en mémoire.</li>
  <li><strong>Mémoire pleine</strong> du Pi, qui force des lectures sur la SD (<code>free -m</code>).</li>
</ul>
<div class="astuce">Si les gels du Pi sont répétés, la liste de contrôle ci-dessus (alimentation, SD, <code>journalctl -b -1</code>) suffit à départager « alimentation » et « carte SD » avant de racheter du matériel.</div>

<h3>Une fonction ne marche plus</h3>
<table>
<tr><th>Symptôme</th><th>Cause</th><th>Remède</th></tr>
<tr><td>Bandeau rouge « Session eBay expirée »</td><td>Les cookies de <code>ebay-cookies.json</code> ne sont plus valides.</td><td>Là où il y a un écran (le PC) : <code>node login-ebay.js</code>, te connecter, puis redémarrer. Sur l'ancien Pi : se reconnecter sur le PC et renvoyer les cookies par <code>scp</code>.</td></tr>
<tr><td>La fiche d'une carte ne s'ouvre plus après une mise à jour</td><td>Un ancien fichier est servi (cache navigateur ou Cloudflare).</td><td><code>Ctrl+F5</code> ; <code>node deploy/verifier-site.js</code> compare local et public. Les versions automatiques <code>?v=</code> préviennent ce cas.</td></tr>
<tr><td>Plus d'appels eBay dans la journée</td><td>Quota de fond atteint (4 950 par jour dans le code, 4 850 selon CLAUDE.md ; limite eBay 5 000).</td><td>Normal : la tâche reprend le lendemain. Page Santé &gt; quota eBay.</td></tr>
<tr><td>Vinted ne renvoie plus rien</td><td>Vinted a changé son HTML (déjà arrivé en octobre et en décembre).</td><td>Regarder les lignes « Vinted (historique) … N annonce(s) » ; N = 0 signale la panne. Correction par PR.</td></tr>
<tr><td>Alertes Discord en double</td><td>PokéBot tourne sur <strong>deux machines</strong>.</td><td>Arrêter l'une d'elles <strong>tout de suite</strong> (chapitre 17).</td></tr>
<tr><td>Plus de message Discord du tout</td><td>Jeton ou salon incorrect, ou bot déconnecté.</td><td><code>verifier-site.js</code> indique « le bot Discord n'est pas connecté » ; contrôler <code>DISCORD_TOKEN</code> dans <code>.env</code> (sans l'afficher) ; <a href="#/discord">chapitre 11</a>.</td></tr>
</table>

<h3>Le disque se remplit</h3>
<p>Le bot prévient sur Discord quand la carte SD du Pi a moins de 300 Mo libres. Le script <code>liberer-place.sh</code> nettoie ce qui se recrée tout seul (anciennes copies, journal système limité à 50 Mo, caches apt et npm, cache de Chromium, Chrome de Puppeteer) :</p>
<pre data-source="Sur le Pi"><code>bash ~/pokemon-bot/deploy/liberer-place.sh</code></pre>
<p>Il <strong>ne touche jamais</strong> à <code>prices.db</code>, aux réglages ni aux copies de la clé USB. Le <code>VACUUM</code> de l'entretien nocturne est même <em>reporté</em> s'il n'y a pas assez de place (il faut de l'espace pour la copie compactée).</p>

<h3>Les sauvegardes ont du retard</h3>
<ol>
  <li><code>cat ~/pokemon-bot/sauvegarde-etat.json</code> (Pi) ou <code>pokebot.ps1 etat</code> (PC) : dernière copie ? alerte ?</li>
  <li>Clé USB bien branchée et montée ? Dossier OneDrive / lecteur présent sur le PC ?</li>
  <li>Faire une copie à la main : <code>node ~/pokemon-bot/deploy/sauvegarde-quotidienne.js</code> (Pi) ou <code>pokebot.ps1 sauvegarder</code> (PC).</li>
</ol>

<h2>Redémarrer, arrêter, relancer</h2>
<table>
<tr><th>Action</th><th>Pi</th><th>PC Windows</th></tr>
<tr><td>Redémarrer le site</td><td>bouton du site, ou <code>sudo systemctl restart pokebot</code></td><td>bouton du site, ou <code>pokebot.ps1 redemarrer</code></td></tr>
<tr><td>Arrêter</td><td><code>sudo systemctl stop pokebot</code> (et <code>cloudflared</code> pour couper aussi le tunnel)</td><td><code>pokebot.ps1 arreter</code></td></tr>
<tr><td>Redémarrer la machine</td><td><code>sudo reboot</code> (aussi chaque nuit à 4h30)</td><td>redémarrage Windows : la tâche relance PokéBot tout seul</td></tr>
<tr><td>Après un gel complet</td><td>débrancher 10 s</td><td>bouton d'alimentation</td></tr>
</table>
<div class="attention">Après tout redémarrage, <strong>ne considère pas que c'est réparé</strong> : attends la ligne <code>❤️ en vie</code>, lance <code>verifier-site.js</code> et regarde le journal quelques minutes.</div>

<h2>Les règles d'or de l'exploitation</h2>
<ul>
  <li>Une seule machine fait tourner PokéBot à la fois.</li>
  <li>Ne jamais copier <code>prices.db</code> à la main site lancé (passer par <code>sauvegarde-db.js</code>).</li>
  <li>Ne jamais modifier le code directement sur la machine : tout passe par une PR (<a href="#/deploiement">chapitre 16</a>).</li>
  <li>Avant une manipulation risquée, vérifier qu'une sauvegarde de moins de 24 h existe.</li>
  <li>Aucun secret dans un message, un journal collé ou une PR.</li>
</ul>

<details class="quiz"><summary>Question : le site affiche « erreur 502 » de Cloudflare. Que sais-tu déjà ?</summary>
<p>Que le tunnel et la machine fonctionnent (sinon ce serait 530/1033), mais que PokéBot ne répond pas sur <code>localhost:3333</code> : arrêté, en démarrage ou planté. Il faut lire le journal et relancer.</p></details>
<details class="quiz"><summary>Question : tu reçois chaque alerte Discord deux fois. Première hypothèse ?</summary>
<p>Deux instances de PokéBot tournent (par exemple le Pi n'a pas été arrêté après la migration). Il faut en arrêter une immédiatement.</p></details>
`});
