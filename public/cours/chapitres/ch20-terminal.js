COURS.chapitre({
  id: "terminal",
  titre: "Le terminal : premiers pas",
  resume: "Ouvrir un terminal, se déplacer dans les dossiers, lire un fichier, comprendre une commande copiée, et savoir quelles commandes sont sans danger.",
  niveau: "débutant",
  duree: "30 min",
  html: `
<p class="chapo">Les chapitres 13 à 18 te donnent des commandes à taper. Ce chapitre t'apprend à les taper sans crainte : où ouvrir le terminal, comment s'y repérer, comment lire une commande avant de la lancer, et lesquelles ne peuvent rien casser.</p>

<div class="note"><p><strong>Si tu débutes</strong> : un terminal est une fenêtre où l'on écrit une consigne, puis on appuie sur Entrée. L'ordinateur l'exécute et répond par du texte. Rien ne se passe tant que tu n'as pas appuyé sur Entrée, et tu peux toujours interrompre une commande en cours avec <code>Ctrl+C</code>.</p></div>

<h2>Où est-on ? Le dossier courant</h2>
<p>Un terminal est toujours « placé » dans un <strong>dossier</strong>, appelé dossier courant. Les commandes agissent par défaut sur ce dossier. Le début de la ligne te dit où tu es :</p>
<div class="schema"><pre>PS C:\\pokebot&gt;            (PowerShell, sur le PC Windows : on est dans C:\\pokebot)
geekoclock@pokebot:~/pokemon-bot $   (bash, sur le Pi : on est dans ~/pokemon-bot)</pre></div>
<p><code>PS</code> signifie PowerShell. Sous Linux, <code>~</code> veut dire « mon dossier personnel ». Un <strong>chemin</strong> est l'adresse d'un fichier ou d'un dossier : <code>C:\\pokebot\\server.js</code> sous Windows (séparateur <code>\\</code>), <code>~/pokemon-bot/server.js</code> sous Linux (séparateur <code>/</code>).</p>

<h2>Ouvrir un terminal</h2>
<table>
<tr><th>Où</th><th>Comment</th></tr>
<tr><td>Sur le PC Windows</td><td>Menu Démarrer, taper « PowerShell », Entrée. Pour les opérations d'installation (service <code>cloudflared</code>, tâches planifiées), choisir « Exécuter en tant qu'administrateur » : le guide le précise quand c'est nécessaire.</td></tr>
<tr><td>Sur le Pi (ou une autre machine Linux)</td><td>Depuis ton PC : <code>ssh geekoclock@pokebot.local</code> (chapitre 1). Le mot de passe ne s'affiche pas quand tu le tapes : c'est normal.</td></tr>
</table>

<h2>Les sept commandes qui suffisent pour lire</h2>
<table>
<tr><th>Pour…</th><th>Linux (Pi)</th><th>PowerShell (PC)</th></tr>
<tr><td>voir où je suis</td><td><code>pwd</code></td><td><code>pwd</code></td></tr>
<tr><td>lister le dossier</td><td><code>ls</code> (ou <code>ls -la</code> pour tout voir, taille et date)</td><td><code>ls</code> (ou <code>dir</code>)</td></tr>
<tr><td>entrer dans un dossier</td><td><code>cd pokemon-bot</code></td><td><code>cd C:\\pokebot</code></td></tr>
<tr><td>remonter d'un dossier</td><td><code>cd ..</code></td><td><code>cd ..</code></td></tr>
<tr><td>afficher un fichier</td><td><code>cat sauvegarde-etat.json</code></td><td><code>cat sauvegarde-etat.json</code></td></tr>
<tr><td>voir la fin d'un fichier</td><td><code>tail -n 50 fichier.log</code></td><td><code>Get-Content fichier.log -Tail 50</code></td></tr>
<tr><td>chercher un mot dans un fichier</td><td><code>grep Blocage fichier.log</code></td><td><code>Select-String Blocage fichier.log</code></td></tr>
</table>
<p>Ces commandes <strong>lisent</strong> seulement : elles ne modifient rien.</p>

<h3>Trois astuces qui évitent la moitié des erreurs</h3>
<ul>
<li><strong>Tab complète</strong> : tape les premières lettres d'un nom (<code>cd pok</code>) puis la touche <code>Tab</code> : le terminal écrit le reste. Si tu n'as pas de faute de frappe, c'est que le nom existe.</li>
<li><strong>Flèche du haut</strong> rappelle la commande précédente, pour la corriger ou la relancer.</li>
<li><strong>Les espaces</strong> : un nom avec un espace se met entre guillemets. Ton dossier <code>F:\\Bot pokemon</code> s'écrit <code>cd "F:\\Bot pokemon"</code>. Sans guillemets, le terminal croit que « pokemon » est une deuxième consigne.</li>
</ul>

<h2>Lire une commande avant de la lancer</h2>
<p>Une commande se découpe en : le <strong>programme</strong>, des <strong>options</strong> (qui commencent par <code>-</code> ou <code>--</code>) et des <strong>arguments</strong> (sur quoi agir). Exemple tiré du chapitre 13 :</p>
<pre data-source="Pi, chapitre 13"><code>journalctl -u pokebot -n 50</code></pre>
<ul>
<li><code>journalctl</code> : le programme qui lit le journal ;</li>
<li><code>-u pokebot</code> : l'option « unité » (le service) suivie de son nom ;</li>
<li><code>-n 50</code> : « 50 lignes ».</li>
</ul>
<p>Quelques signes qui reviennent :</p>
<table>
<tr><th>Signe</th><th>Sens</th><th>Exemple</th></tr>
<tr><td><code>|</code> (tube)</td><td>Envoie le résultat d'une commande à la suivante.</td><td><code>journalctl -u pokebot | grep Error</code> : le journal, ne gardant que les lignes avec « Error »</td></tr>
<tr><td><code>&gt;</code></td><td>Écrit le résultat <em>dans un fichier</em> (en remplaçant son contenu !).</td><td><code>gunzip -c copie.gz &gt; prices.db</code></td></tr>
<tr><td><code>sudo</code></td><td>Lance la commande en administrateur (Linux).</td><td><code>sudo systemctl restart pokebot</code></td></tr>
<tr><td><code>\\</code> en fin de ligne (Linux)</td><td>La commande continue à la ligne suivante.</td><td></td></tr>
<tr><td><code>#</code></td><td>Commentaire : le reste de la ligne est ignoré.</td><td></td></tr>
</table>
<p>Le même programme s'écrit parfois différemment sous Linux et sous Windows. Par exemple <code>PUPPETEER_SKIP_DOWNLOAD=true npm ci</code> (chapitre 13) est de la syntaxe bash : cette façon de donner un réglage devant une commande n'existe pas telle quelle sous PowerShell. Copie donc les commandes <em>de la bonne machine</em>.</p>

<h2>Les trois familles de commandes</h2>
<p>Avant de coller une commande, demande-toi dans quelle famille elle est.</p>
<table>
<tr><th>Famille</th><th>Exemples du projet</th><th>Réflexe</th></tr>
<tr><td><strong>Lecture seule</strong> : ne change rien</td><td><code>ls</code>, <code>cat</code>, <code>pwd</code>, <code>systemctl status pokebot</code>, <code>journalctl -u pokebot -n 50</code>, <code>df -h</code>, <code>free -m</code>, <code>pokebot.ps1 etat</code>, <code>pokebot.ps1 journal</code>, <code>git log -1</code>, <code>node deploy/verifier-base.js</code></td><td>Lance sans crainte.</td></tr>
<tr><td><strong>Agit sur le site</strong> : réversible</td><td><code>sudo systemctl restart pokebot</code>, <code>pokebot.ps1 redemarrer</code>, <code>mettre-a-jour.sh</code>, <code>sauvegarde-quotidienne.js</code> (crée une copie)</td><td>Comprends l'effet, vérifie ensuite que le site remarche.</td></tr>
<tr><td><strong>Destructive ou difficile à défaire</strong></td><td><code>rm -rf …</code> (efface sans corbeille), <code>git reset --hard</code>, une commande avec <code>&gt; prices.db</code> (remplace la base), <code>migration-pi.sh exporter</code> (arrête le Pi), <code>Remove-Item</code></td><td>Vérifie qu'une sauvegarde récente existe, relis la commande, et n'agis pas sans savoir exactement ce qu'elle fait.</td></tr>
</table>
<div class="attention"><p>Une commande copiée sur Internet ou dans un message ne s'exécute pas « pour voir ». Si tu ne sais pas ce qu'elle fait, demande d'abord (à Claude, par exemple) : « que fait cette commande ? ». Les commandes du cours viennent du dépôt et sont expliquées ligne par ligne dans leur chapitre.</p></div>

<h2>Lire le code sur ton PC</h2>
<p>Le code de PokéBot est un ensemble de fichiers texte. Tu peux les ouvrir avec le Bloc-notes, mais un éditeur de code comme Visual Studio Code est bien plus confortable : il colore le code, propose <code>Ctrl+F</code> (chercher dans le fichier) et <code>Ctrl+Maj+F</code> (chercher dans tout le dossier). Pour trouver où quelque chose est fait, cherche son nom (<code>requireAdmin</code>, <code>EBAY_API_DAILY_CAP</code>…). Le chapitre « Lire le JavaScript de PokéBot » explique ce que tu y verras.</p>
<div class="astuce"><p><strong>Ouvrir ne veut pas dire modifier.</strong> Lire un fichier ne risque rien. Mais on ne modifie jamais le code directement sur la machine du site : toute modification passe par une pull request (chapitre 16).</p></div>

<h2>Que faire quand ça ne marche pas</h2>
<ul>
<li><strong>« n'est pas reconnu » / « command not found »</strong> : faute de frappe, ou programme non installé, ou mauvais dossier. Vérifie avec <code>pwd</code> d'abord.</li>
<li><strong>« Permission denied » / « Accès refusé »</strong> : il manque les droits administrateur (<code>sudo</code> sous Linux, PowerShell en administrateur sous Windows).</li>
<li><strong>Rien ne s'affiche</strong> : la commande tourne peut-être (par exemple <code>journalctl -f</code> attend de nouvelles lignes). <code>Ctrl+C</code> pour l'interrompre.</li>
<li><strong>Copier un message d'erreur</strong> tel quel (sans mot de passe ni jeton) est le meilleur moyen de se faire aider.</li>
</ul>

<details class="quiz"><summary>Question : tu es dans <code>C:\\pokebot</code> et tu tapes <code>cd ..</code>. Où es-tu ?</summary>
<p>Dans <code>C:\\</code>, le dossier parent. <code>..</code> désigne toujours le dossier au-dessus.</p></details>
`});
