COURS.chapitre({
  id: "deploiement",
  titre: "GitHub, les PR et le déploiement",
  resume: "Git et GitHub expliqués avec le vrai dépôt : branches, pull requests, ce qui ne doit jamais être envoyé, et comment une modification arrive sur la machine qui héberge le site.",
  niveau: "débutant à intermédiaire",
  duree: "35 min",
  html: `
<p class="chapo">Depuis le 8 décembre, une modification de PokéBot suit toujours le même chemin : une branche, une pull request sur GitHub, une fusion, puis une mise à jour sur la machine du site. Ce chapitre explique chaque maillon.</p>
<div class="note"><strong>Si tu débutes</strong>, retiens : (1) le code de référence est sur GitHub ; (2) toute modification est d'abord <em>proposée</em> (une pull request), tu la relis et tu l'acceptes ; (3) ensuite seulement, tu lances une commande sur la machine du site pour qu'elle récupère la nouvelle version. Rien n'arrive sur le site sans ton feu vert.</div>

<h2>Git et GitHub : deux choses différentes</h2>
<ul>
  <li><strong>Git</strong> est un programme installé sur ta machine. Il enregistre l'<em>historique</em> d'un dossier : chaque enregistrement, un <strong>commit</strong>, est une photo des fichiers avec un message, un auteur et une date. On peut revenir à n'importe quel commit.</li>
  <li><strong>GitHub</strong> est un site qui héberge une copie de ce dossier (un <strong>dépôt</strong>, <em>repository</em>) et offre des outils pour travailler à plusieurs ou avec une IA. Le dépôt de PokéBot s'appelle <code>GeekOclock7/pokebot</code>.</li>
</ul>
<p>Le dépôt est <strong>public en consultation</strong> (pour ton portfolio) mais <strong>sans licence</strong> (une <em>licence</em> est le texte qui dit ce que les autres ont le droit de faire du code) : le README précise « tous droits réservés », donc personne n'a le droit de le réutiliser.</p>

<h3>Les mots à connaître</h3>
<table>
<tr><th>Mot</th><th>Sens</th><th>Exemple PokéBot</th></tr>
<tr><td>commit</td><td>Un enregistrement de l'historique. Il est désigné par une empreinte (<em>hash</em>), une suite de chiffres et de lettres dont on ne montre souvent que les 7 premiers caractères.</td><td><code>08e6367</code> « Préparer la migration du site du Raspberry Pi vers un PC portable Windows ».</td></tr>
<tr><td>branche</td><td>Une ligne de travail parallèle, pour modifier sans toucher à la version officielle.</td><td><code>main</code> est la branche officielle ; chaque fil de travail crée la sienne (<code>claude/…</code>).</td></tr>
<tr><td>pull request (PR)</td><td>La demande de fusionner une branche dans <code>main</code>, avec la liste des changements à relire.</td><td>PR 28, PR 29…</td></tr>
<tr><td>merge (fusion)</td><td>Intégrer la branche dans <code>main</code>.</td><td>« Merge pull request #29 from … ».</td></tr>
<tr><td>clone</td><td>Copier un dépôt GitHub sur une machine.</td><td><code>git clone … C:\\pokebot</code></td></tr>
<tr><td>pull / fetch</td><td>Récupérer les nouveautés de GitHub (<code>fetch</code> télécharge, <code>pull</code> télécharge puis applique).</td><td>fait par <code>mettre-a-jour.sh</code></td></tr>
</table>

<h2>Le chemin d'une modification</h2>
<div class="flow">
  <div class="box">1. Branche<small>copie de main</small></div><span class="arrow">→</span>
  <div class="box">2. Commits<small>en français</small></div><span class="arrow">→</span>
  <div class="box">3. Pull request<small>relecture</small></div><span class="arrow">→</span>
  <div class="box">4. Fusion dans main<small>toi, sur GitHub</small></div><span class="arrow">→</span>
  <div class="box">5. mettre-a-jour<small>sur la machine du site</small></div>
</div>
<p>Pourquoi une PR plutôt que de modifier <code>main</code> directement ? Parce qu'elle sert de <strong>point de contrôle</strong> : tu vois exactement ce qui change avant que ça arrive sur le site en ligne, et le titre et la description racontent le pourquoi. Dans l'historique du dépôt, chaque fusion est un petit résumé de ce qui a été fait.</p>
<div class="note">Règle du projet : <strong>toute modification</strong> passe par GitHub, les messages de commit sont en français, et le code de référence est toujours <code>main</code>. L'ancienne méthode (copier les fichiers du PC vers le Pi avec <code>scp</code>) est abandonnée depuis le 08/12.</div>

<h2>Ce qui ne doit jamais aller sur GitHub</h2>
<p>Le fichier <code>.gitignore</code> liste ce que Git doit ignorer. C'est ce qui protège les secrets et les données d'un dépôt public :</p>
<pre data-source=".gitignore (extrait)"><code># Secrets : jamais sur GitHub
.env
.env.*
!.env.example
ebay-cookies.json

# Bases de données et données perso
*.db
*.db-shm
*.db-wal
tasks.json
tracking.json
config.json

# Sauvegardes et journaux
backup/
*.log
*.tar.gz
*.zip</code></pre>
<ul>
  <li><code>!.env.example</code> : le point d'exclamation fait une <em>exception</em> : le modèle sans valeurs est, lui, publié.</li>
  <li>Les dossiers <code>backup/</code> sont les sauvegardes de code faites <em>avant</em> chaque modification (<code>backup/&lt;nom&gt;-AAAAMMJJ-HHMM</code>), propres à ta machine.</li>
  <li>Les fichiers d'état écrits par le Pi (<code>sauvegarde-etat.json</code>, <code>.derniere-sauvegarde-pc</code>) et ceux de la migration (<code>logs/</code>) sont aussi ignorés.</li>
</ul>
<div class="securite">Une fois qu'un secret a été envoyé sur GitHub, le supprimer dans un commit suivant ne suffit pas : il reste dans l'historique. Il faut le <strong>changer chez le service</strong> (nouveau jeton Discord, nouvelle clé eBay…). D'anciennes archives du PC (<code>pokemon-bot-TOUT.zip</code>, <code>pokebot-pi.tar.gz</code>) contiennent un <code>.env</code> en clair : elles ne doivent jamais être publiées.</div>

<h2>Du dépôt à la machine qui héberge le site</h2>
<p>Un dépôt GitHub ne fait rien tourner : c'est une <em>bibliothèque</em>. La machine du site en possède une <strong>copie git</strong> (<code>~/pokemon-bot</code> sur le Pi, <code>C:\\pokebot</code> sur le PC), et la met à jour à la demande.</p>

<h3>Une seule fois : relier le dossier à GitHub</h3>
<p>Le 8 décembre, le script <code>deploy/passer-a-git.sh</code> a fait basculer le Pi de « fichiers copiés à la main » à « copie git ». Il vérifie qu'une sauvegarde de moins de 24 h existe, range l'ancien code dans une archive (retour arrière), recopie dans <code>.env</code> les identifiants Discord qui étaient écrits en dur dans l'ancien <code>server.js</code>, puis remplace le code par celui de GitHub. Les données ne bougent pas (elles ne sont pas sur GitHub).</p>

<h3>À chaque mise à jour : mettre-a-jour.sh</h3>
<p>Sur le Pi, la commande est <code>bash ~/pokemon-bot/deploy/mettre-a-jour.sh</code> ; sur le PC Windows, <code>deploy\\windows\\mettre-a-jour.ps1</code>. Elle est lancée <strong>par toi</strong> (jamais automatiquement), et fait, dans l'ordre :</p>
<ol>
  <li><strong>Refuse de continuer</strong> si des fichiers de code ont été modifiés directement sur la machine (ils seraient écrasés).</li>
  <li><strong>Télécharge</strong> (<code>git fetch</code>) et affiche les nouveautés. S'il n'y en a pas : « Déjà à jour », fin.</li>
  <li><strong>Sauvegarde la base</strong> si la dernière copie hors carte SD a plus de 24 h.</li>
  <li><strong>Applique</strong> les nouveautés avec <code>git merge --ff-only</code>.</li>
  <li><strong>Réinstalle les modules npm</strong> seulement si <code>package.json</code> ou <code>package-lock.json</code> ont changé.</li>
  <li><strong>Vérifie la syntaxe</strong> de tous les fichiers JavaScript avec <code>node --check</code> et <strong>revient en arrière tout seul</strong> en cas d'erreur.</li>
  <li><strong>Propose de redémarrer</strong>, sauf si seuls <code>public/</code> ou la documentation ont changé (le navigateur recharge ces fichiers : <code>Ctrl+F5</code>).</li>
  <li><strong>Lance la vérification du site</strong> (<a href="#/depannage">chapitre 18</a>).</li>
</ol>
<pre data-source="deploy/mettre-a-jour.sh (extraits)"><code>git fetch -q origin main
AVANT="$(git rev-parse HEAD)"
…
git merge -q --ff-only origin/main
…
for f in *.js deploy/*.js; do
  if ! node --check "$f"; then
    echo "❌ Erreur dans $f : retour à la version d'avant ($(git rev-parse --short "$AVANT"))."
    git reset -q --hard "$AVANT"
    exit 1
  fi
done</code></pre>
<table>
<tr><th>Commande git</th><th>Ce qu'elle fait ici</th></tr>
<tr><td><code>git fetch origin main</code></td><td>Télécharge l'état de <code>main</code> sans toucher aux fichiers.</td></tr>
<tr><td><code>git rev-parse HEAD</code></td><td>Donne l'identifiant (hash) du commit actuel : sert à mémoriser « où j'étais » avant la mise à jour.</td></tr>
<tr><td><code>git merge --ff-only</code></td><td>Avance simplement jusqu'au dernier commit de GitHub (<em>fast-forward</em>) ; refuse s'il faudrait fusionner deux histoires différentes.</td></tr>
<tr><td><code>git reset --hard &lt;hash&gt;</code></td><td>Remet tous les fichiers de code tels qu'ils étaient à ce commit : c'est le retour arrière.</td></tr>
</table>
<div class="astuce"><code>mettre-a-jour.sh</code> termine en affichant la commande exacte de retour arrière : <code>git -C ~/pokemon-bot reset --hard &lt;ancien commit&gt; &amp;&amp; sudo systemctl restart pokebot</code>.</div>
<div class="attention">Les scripts de <code>deploy/</code> se lancent avec <code>bash …</code> : le droit d'exécution se perd à la copie, taper simplement <code>./mettre-a-jour.sh</code> peut échouer.</div>

<h2>Les réglages propres à la machine : le .env</h2>
<p>Le code est identique partout, mais certains réglages dépendent de la machine ou sont secrets : ils vivent dans le fichier <code>.env</code>, lu par <code>server.js</code> au démarrage (<a href="#/serveur">chapitre 3</a>). Le modèle <code>.env.example</code>, sur GitHub, ne contient que les <em>noms</em>. Exemples de réglages qui ont déjà migré du code vers <code>.env</code> : <code>DISCORD_GUILD_ID</code>, <code>PUBLIC_LINK_CHANNEL_ID</code> (le salon des alertes), <code>SITE_PUBLIC_URL</code>, <code>CHROME_PATH</code> (Chromium du Pi), <code>POKEBOT_USB_DIR</code> (destination des sauvegardes sur le PC).</p>
<div class="securite">Règle : un identifiant ou un secret n'est <strong>jamais</strong> écrit dans le code ni dans une PR. On le met dans <code>.env</code> de la machine concernée.</div>

<h2>Un bémol : GitHub ne vérifie pas tout</h2>
<p>Le dépôt n'a pas de tests automatiques ni de dossier <code>.github</code> : rien ne contrôle une PR avant la fusion, à part la relecture. Les garde-fous sont dans le déploiement lui-même : <code>node --check</code> avec retour arrière automatique, puis <code>verifier-site.js</code> après le redémarrage. D'où la prudence : une PR qui touche <code>server.js</code> est toujours suivie de la lecture du journal.</p>
<div class="note">Une session de travail Claude « dans le cloud » (sur un ordinateur distant d'Anthropic, pas chez toi) <strong>n'a pas de réseau vers la machine du site</strong> : elle ne peut que modifier le code (PR). C'est toi qui lances la mise à jour, et c'est précisément le but : tu gardes la main sur ce qui arrive sur le site en production.</div>

<details class="quiz"><summary>Question : pourquoi <code>mettre-a-jour.sh</code> refuse-t-il de s'exécuter si un fichier de code a été modifié sur la machine ?</summary>
<p>Parce que la mise à jour remplace les fichiers par ceux de GitHub : ta modification locale serait perdue sans prévenir. Mieux vaut s'arrêter et demander. Toute modification de code doit passer par une PR pour être conservée.</p></details>
<details class="quiz"><summary>Question : tu as envoyé par erreur un jeton sur GitHub, puis tu l'as supprimé dans un commit suivant. Est-ce réglé ?</summary>
<p>Non. Le jeton reste lisible dans les anciens commits. Il faut le révoquer et en générer un nouveau chez le service concerné (Discord, eBay, Cloudflare…), puis mettre le nouveau dans <code>.env</code>.</p></details>
`});
