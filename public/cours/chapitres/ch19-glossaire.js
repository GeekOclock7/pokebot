COURS.chapitre({
  id: "glossaire",
  titre: "Glossaire",
  resume: "Tous les mots techniques du cours en une ligne chacun, classés par thème, avec le chapitre où les retrouver.",
  niveau: "débutant",
  duree: "à consulter",
  html: `
<p class="chapo">Un mot t'échappe ? Il est ici, expliqué en une phrase, avec un renvoi vers le chapitre qui le détaille. La barre de recherche en haut permet aussi de chercher un terme dans tout le cours.</p>

<h2>Le web et le réseau</h2>
<table>
<tr><th>Mot</th><th>Définition</th><th>Chapitre</th></tr>
<tr><td>Client / serveur</td><td>Le client (ton navigateur) fait une demande ; le serveur (<code>server.js</code>) répond.</td><td><a href="#/bases">1</a></td></tr>
<tr><td>HTTP / HTTPS</td><td>Le langage des demandes et réponses sur le web ; HTTPS est la version chiffrée (cadenas).</td><td><a href="#/bases">1</a>, <a href="#/cloudflare">14</a></td></tr>
<tr><td>Adresse IP</td><td>L'adresse numérique d'une machine sur un réseau. Privée (<code>192.168.x.x</code>) à la maison, publique côté Internet.</td><td><a href="#/bases">1</a></td></tr>
<tr><td>Port</td><td>Le « numéro de porte » d'un programme sur une machine. PokéBot écoute sur le <strong>3333</strong>.</td><td><a href="#/bases">1</a></td></tr>
<tr><td>localhost / 127.0.0.1</td><td>« Cette machine-ci ». <code>http://127.0.0.1:3333</code> ouvre le site depuis la machine qui l'héberge.</td><td><a href="#/bases">1</a></td></tr>
<tr><td>Nom de domaine</td><td>Le nom lisible d'un site (<code>geekoclock.fr</code>).</td><td><a href="#/bases">1</a></td></tr>
<tr><td>DNS</td><td>L'annuaire qui traduit un nom de domaine en adresse.</td><td><a href="#/cloudflare">14</a></td></tr>
<tr><td>CNAME</td><td>Une entrée DNS qui dit « ce nom est un alias d'un autre nom ».</td><td><a href="#/cloudflare">14</a></td></tr>
<tr><td>Proxy / reverse proxy</td><td>Un intermédiaire entre le visiteur et le serveur. Cloudflare en est un.</td><td><a href="#/cloudflare">14</a></td></tr>
<tr><td>Tunnel</td><td>Une connexion ouverte depuis la maison vers Cloudflare, dans laquelle passent les visites : aucun port à ouvrir sur la box.</td><td><a href="#/cloudflare">14</a></td></tr>
<tr><td>cloudflared</td><td>Le programme qui maintient le tunnel (service du même nom sur le Pi et sur Windows).</td><td><a href="#/cloudflare">14</a></td></tr>
<tr><td>trust proxy</td><td>Réglage d'Express pour croire les en-têtes du proxy et retrouver la vraie adresse du visiteur.</td><td><a href="#/cloudflare">14</a></td></tr>
<tr><td>Pare-feu</td><td>Le filtre qui autorise ou refuse les connexions entrantes d'une machine.</td><td><a href="#/migration-pc">17</a></td></tr>
<tr><td>API</td><td>Une « porte » par laquelle un programme parle à un autre (ex. l'API Browse d'eBay, ou les routes <code>/api/…</code> du site).</td><td><a href="#/bases">1</a>, <a href="#/ebay">8</a></td></tr>
<tr><td>JSON</td><td>Le format texte utilisé pour échanger des données structurées.</td><td><a href="#/bases">1</a></td></tr>
<tr><td>Cookie / session</td><td>Un petit fichier gardé par le navigateur qui prouve que tu es connecté ; la session est rangée côté serveur (<code>sessions.db</code>).</td><td><a href="#/securite">6</a></td></tr>
<tr><td>Protocole</td><td>Un ensemble de règles communes qui permettent à deux programmes de se comprendre (HTTP, SSH…).</td><td><a href="#/bases">1</a></td></tr>
<tr><td>Cache</td><td>Une copie gardée pour aller plus vite (navigateur, Cloudflare, mémoire du serveur). Peut servir un fichier périmé.</td><td><a href="#/cloudflare">14</a></td></tr>
</table>

<h2>Le serveur et le code</h2>
<table>
<tr><th>Mot</th><th>Définition</th><th>Chapitre</th></tr>
<tr><td>Node.js</td><td>Le programme qui exécute du JavaScript hors d'un navigateur ; il fait tourner <code>server.js</code>.</td><td><a href="#/serveur">3</a></td></tr>
<tr><td>npm / <code>npm ci</code></td><td>Le gestionnaire de bibliothèques de Node ; <code>npm ci</code> réinstalle exactement les versions de <code>package-lock.json</code>.</td><td><a href="#/serveur">3</a></td></tr>
<tr><td><code>node_modules</code></td><td>Le dossier des bibliothèques téléchargées. Jamais sur GitHub, recréé par <code>npm ci</code>.</td><td><a href="#/serveur">3</a></td></tr>
<tr><td>Express</td><td>La bibliothèque qui transforme Node en serveur web (routes, middlewares).</td><td><a href="#/serveur">3</a></td></tr>
<tr><td>Route</td><td>Une règle « pour cette demande sur ce chemin, exécute cette fonction ».</td><td><a href="#/serveur">3</a></td></tr>
<tr><td>Middleware</td><td>Une fonction placée avant la route qui peut modifier, refuser ou passer la demande.</td><td><a href="#/serveur">3</a></td></tr>
<tr><td>Asynchrone (<code>async</code> / <code>await</code>)</td><td>Lancer une opération longue sans bloquer le reste ; Node n'a qu'un seul fil d'exécution.</td><td><a href="#/serveur">3</a></td></tr>
<tr><td>Blocage</td><td>Moment où Node ne peut rien faire d'autre (ligne <code>⏱ Blocage</code> du journal).</td><td><a href="#/depannage">18</a></td></tr>
<tr><td><code>.env</code></td><td>Le fichier des réglages et secrets propres à une machine. Jamais sur GitHub ; modèle : <code>.env.example</code>.</td><td><a href="#/serveur">3</a></td></tr>
<tr><td><code>process.env</code></td><td>Comment le JavaScript lit les variables d'environnement.</td><td><a href="#/serveur">3</a></td></tr>
<tr><td>Puppeteer</td><td>Bibliothèque qui pilote un navigateur Chromium sans écran.</td><td><a href="#/serveur">3</a></td></tr>
<tr><td>Chromium</td><td>Le navigateur libre sur lequel Chrome est basé ; sur le Pi, celui du système.</td><td><a href="#/raspberry">13</a></td></tr>
<tr><td>Bibliothèque</td><td>Du code écrit par d'autres, qu'on réutilise (Express, sqlite3…).</td><td><a href="#/serveur">3</a></td></tr>
<tr><td>Script</td><td>Un fichier qui contient une liste de commandes ou d'instructions à exécuter d'un coup (<code>.sh</code> sous Linux, <code>.ps1</code> sous Windows, <code>.js</code> pour Node).</td><td><a href="#/bases">1</a></td></tr>
<tr><td>Production</td><td>Le vrai site, celui que tu utilises au quotidien, par opposition à un essai ou un test.</td><td><a href="#/serveur">3</a></td></tr>
<tr><td>Commentaire (dans le code)</td><td>Une note pour les humains, ignorée par l'ordinateur (lignes qui commencent par <code>//</code> ou <code>#</code>).</td><td><a href="#/bienvenue">0</a></td></tr>
<tr><td>Fil (thread) / worker</td><td>Un « fil » est une ligne de travail dans un programme ; Node n'en a qu'un principal. Un worker est un second fil mis à part pour un calcul lourd.</td><td><a href="#/serveur">3</a>, <a href="#/images">12</a></td></tr>
<tr><td>Promesse (<code>Promise</code>)</td><td>Un objet qui représente un résultat qui arrivera plus tard ; <code>await</code> attend qu'il arrive.</td><td><a href="#/base">4</a></td></tr>
<tr><td>Expression régulière</td><td>Un motif de recherche dans un texte (par exemple « un ou plusieurs chiffres »).</td><td><a href="#/cote">7</a></td></tr>
<tr><td>Passation</td><td>Le carnet de bord du projet (<code>passation/PASSATION.md</code>) : état actuel, travaux en cours, points à clarifier.</td><td><a href="#/bienvenue">0</a></td></tr>
<tr><td><code>CLAUDE.md</code></td><td>Le fichier de consignes de Claude : règles du projet et décisions fixes de l'utilisateur.</td><td><a href="#/bienvenue">0</a></td></tr>
<tr><td>Tâche de fond</td><td>Un traitement programmé par le serveur (balayage eBay, Vinted, entretien…), suivi dans Santé des tâches.</td><td><a href="#/taches">10</a></td></tr>
</table>

<h2>Les données</h2>
<table>
<tr><th>Mot</th><th>Définition</th><th>Chapitre</th></tr>
<tr><td>SQLite</td><td>Une base de données contenue dans un seul fichier (<code>prices.db</code>).</td><td><a href="#/base">4</a></td></tr>
<tr><td>Table / requête SQL</td><td>Un tableau de la base / une question posée à la base (<code>SELECT …</code>).</td><td><a href="#/base">4</a></td></tr>
<tr><td>Hachage / hash</td><td>Une transformation à sens unique qui donne une courte « empreinte » à partir d'un contenu (mot de passe, fichier, commit). Impossible à inverser.</td><td><a href="#/securite">6</a>, <a href="#/front">5</a></td></tr>
<tr><td>Index (base de données)</td><td>Une liste triée qui permet à la base de retrouver vite des lignes, comme l'index d'un livre.</td><td><a href="#/base">4</a></td></tr>
<tr><td>Transaction</td><td>Un groupe d'écritures en base : tout passe, ou rien (si une étape échoue).</td><td><a href="#/base">4</a></td></tr>
<tr><td>WAL</td><td>Mode de SQLite où les dernières écritures sont dans <code>prices.db-wal</code> avant d'être reversées dans la base.</td><td><a href="#/sauvegardes">15</a></td></tr>
<tr><td><code>VACUUM INTO</code></td><td>Commande SQLite qui écrit une copie cohérente et compacte de la base, même en service.</td><td><a href="#/sauvegardes">15</a></td></tr>
<tr><td>Cote</td><td>Le prix estimé d'une carte, par variante et par état, calculé depuis l'historique de ventes (médiane robuste).</td><td><a href="#/cote">7</a></td></tr>
<tr><td>Médiane</td><td>La valeur du milieu d'une liste triée : moins sensible aux prix extrêmes que la moyenne.</td><td><a href="#/cote">7</a></td></tr>
<tr><td>TCGdex</td><td>La source libre du catalogue des cartes (français).</td><td><a href="#/vinted-tcg">9</a></td></tr>
<tr><td>Appel (d'API)</td><td>Une question posée à un service (par exemple à eBay) ; on les compte, car le quota en limite le nombre par jour.</td><td><a href="#/ebay">8</a></td></tr>
<tr><td>Jeton (token)</td><td>Un laissez-passer numérique temporaire, ou le « mot de passe » d'un bot. À traiter comme un secret.</td><td><a href="#/ebay">8</a>, <a href="#/discord">11</a></td></tr>
<tr><td>Scraping</td><td>Lire automatiquement les pages d'un site pour en extraire des informations.</td><td><a href="#/vinted-tcg">9</a></td></tr>
<tr><td>Quota</td><td>Le nombre d'appels autorisés par jour auprès d'un service (eBay : limite 5 000).</td><td><a href="#/ebay">8</a></td></tr>
</table>

<h2>Le Raspberry Pi et Linux</h2>
<table>
<tr><th>Mot</th><th>Définition</th><th>Chapitre</th></tr>
<tr><td>Raspberry Pi</td><td>Petit ordinateur à faible coût ; le Pi 3 a 1 Go de RAM et une carte microSD.</td><td><a href="#/raspberry">13</a></td></tr>
<tr><td>Linux / Debian</td><td>Le système d'exploitation du Pi (Raspberry Pi OS est une variante de Debian).</td><td><a href="#/raspberry">13</a></td></tr>
<tr><td>Terminal / bash</td><td>La fenêtre où l'on tape des commandes ; bash est le langage de commandes de Linux.</td><td><a href="#/bases">1</a></td></tr>
<tr><td>Chemin (path)</td><td>L'adresse d'un fichier ou d'un dossier : <code>C:\\pokebot\\server.js</code> sous Windows, <code>~/pokemon-bot/server.js</code> sous Linux.</td><td><a href="#/terminal">20</a></td></tr>
<tr><td>Dossier courant</td><td>Le dossier dans lequel se trouve le terminal ; les commandes agissent par défaut dessus. <code>pwd</code> l'affiche, <code>cd</code> en change.</td><td><a href="#/terminal">20</a></td></tr>
<tr><td>Tube (<code>|</code>) et redirection (<code>&gt;</code>)</td><td>Le tube envoie le résultat d'une commande à la suivante ; <code>&gt;</code> écrit le résultat dans un fichier en le remplaçant.</td><td><a href="#/terminal">20</a></td></tr>
<tr><td>Fonction fléchée (<code>=&gt;</code>)</td><td>Une petite fonction écrite en une ligne : <code>s =&gt; s.price &gt; 0</code> se lit « pour s, donne : le prix de s est positif ».</td><td><a href="#/lire-code">21</a></td></tr>
<tr><td>SSH</td><td>Ouvrir un terminal sur une autre machine à travers le réseau, de façon chiffrée.</td><td><a href="#/bases">1</a></td></tr>
<tr><td><code>scp</code></td><td>Copier un fichier d'une machine à l'autre par SSH.</td><td><a href="#/migration-pc">17</a></td></tr>
<tr><td><code>sudo</code></td><td>Lancer une commande avec les droits d'administrateur.</td><td><a href="#/raspberry">13</a></td></tr>
<tr><td><code>apt</code></td><td>Le gestionnaire de logiciels de Debian.</td><td><a href="#/raspberry">13</a></td></tr>
<tr><td>systemd / service</td><td>Le programme qui démarre et surveille les autres sous Linux ; un service est un programme qu'il gère.</td><td><a href="#/raspberry">13</a></td></tr>
<tr><td>Timer</td><td>Un « réveil » systemd qui lance un service à heure fixe (4h30, 5h30).</td><td><a href="#/raspberry">13</a></td></tr>
<tr><td><code>journalctl</code></td><td>La commande qui lit le journal de systemd.</td><td><a href="#/raspberry">13</a></td></tr>
<tr><td>Watchdog</td><td>« Chien de garde » : redémarre la machine si elle ne donne plus de signe de vie.</td><td><a href="#/raspberry">13</a></td></tr>
<tr><td>Swap</td><td>Mémoire d'échange sur le disque, bien plus lente que la RAM.</td><td><a href="#/raspberry">13</a></td></tr>
<tr><td>Noyau (kernel)</td><td>Le cœur de Linux, qui parle directement au matériel.</td><td><a href="#/raspberry">13</a></td></tr>
<tr><td>Sous-tension (undervolt)</td><td>Alimentation en dessous de 5 V : source de gels et de fichiers abîmés. Lue avec <code>vcgencmd get_throttled</code>.</td><td><a href="#/raspberry">13</a></td></tr>
<tr><td>Point de montage</td><td>Le dossier où apparaît le contenu d'une clé USB (<code>/mnt/pokebot-sauvegardes</code>).</td><td><a href="#/sauvegardes">15</a></td></tr>
</table>

<h2>Windows</h2>
<table>
<tr><th>Mot</th><th>Définition</th><th>Chapitre</th></tr>
<tr><td>PowerShell</td><td>Le terminal de Windows ; les scripts <code>.ps1</code> de <code>deploy\\windows</code> s'y lancent.</td><td><a href="#/migration-pc">17</a></td></tr>
<tr><td>Tâche planifiée</td><td>L'équivalent Windows d'un service ou d'un timer (« PokeBot », « PokeBot - sauvegarde »).</td><td><a href="#/migration-pc">17</a></td></tr>
<tr><td>Superviseur</td><td><code>deploy/windows/superviseur.js</code> : relance PokéBot, tient le journal, joue le rôle de systemd.</td><td><a href="#/migration-pc">17</a></td></tr>
<tr><td>IPC</td><td>Canal de messages entre deux programmes de la même machine (ici superviseur ↔ <code>server.js</code>).</td><td><a href="#/migration-pc">17</a></td></tr>
<tr><td><code>winget</code></td><td>L'installateur de logiciels de Windows.</td><td><a href="#/migration-pc">17</a></td></tr>
<tr><td>OneDrive</td><td>Synchronisation en ligne de Microsoft : à éviter pour une base ouverte, bien pour des sauvegardes fermées.</td><td><a href="#/migration-pc">17</a></td></tr>
</table>

<h2>GitHub et le déploiement</h2>
<table>
<tr><th>Mot</th><th>Définition</th><th>Chapitre</th></tr>
<tr><td>Git</td><td>Le programme qui enregistre l'historique d'un dossier de code.</td><td><a href="#/deploiement">16</a></td></tr>
<tr><td>GitHub</td><td>Le site qui héberge le dépôt <code>GeekOclock7/pokebot</code>.</td><td><a href="#/deploiement">16</a></td></tr>
<tr><td>Dépôt (repository)</td><td>Le dossier de code et son historique.</td><td><a href="#/deploiement">16</a></td></tr>
<tr><td>Commit</td><td>Un enregistrement de l'historique, avec un message.</td><td><a href="#/deploiement">16</a></td></tr>
<tr><td>Branche</td><td>Une ligne de travail parallèle ; <code>main</code> est la branche officielle.</td><td><a href="#/deploiement">16</a></td></tr>
<tr><td>Pull request (PR)</td><td>La demande de fusionner une branche dans <code>main</code>, relue avant fusion.</td><td><a href="#/deploiement">16</a></td></tr>
<tr><td>Merge</td><td>Fusion d'une branche dans une autre.</td><td><a href="#/deploiement">16</a></td></tr>
<tr><td>Clone / fetch / pull</td><td>Copier un dépôt / télécharger ses nouveautés / les télécharger et les appliquer.</td><td><a href="#/deploiement">16</a></td></tr>
<tr><td><code>.gitignore</code></td><td>La liste de ce que Git doit ne jamais enregistrer (secrets, bases, sauvegardes).</td><td><a href="#/deploiement">16</a></td></tr>
<tr><td>Déploiement</td><td>Faire arriver une nouvelle version du code sur la machine qui héberge le site.</td><td><a href="#/deploiement">16</a></td></tr>
<tr><td>Retour arrière (rollback)</td><td>Revenir à la version précédente, ici avec <code>git reset --hard</code>.</td><td><a href="#/deploiement">16</a></td></tr>
<tr><td><code>node --check</code></td><td>Vérifie la syntaxe d'un fichier JavaScript sans l'exécuter.</td><td><a href="#/deploiement">16</a></td></tr>
<tr><td>Empreinte (hash)</td><td>Un identifiant calculé à partir du contenu : identifie un commit, ou une version de fichier (<code>?v=…</code>).</td><td><a href="#/cloudflare">14</a></td></tr>
</table>

<h2>Sauvegardes et exploitation</h2>
<table>
<tr><th>Mot</th><th>Définition</th><th>Chapitre</th></tr>
<tr><td>Sauvegarde</td><td>Une copie des données sur un autre support que l'original.</td><td><a href="#/sauvegardes">15</a></td></tr>
<tr><td>Rotation</td><td>Garder les copies récentes de près et les anciennes de plus loin (14 jours, 12 semaines, 12 mois).</td><td><a href="#/sauvegardes">15</a></td></tr>
<tr><td>Restauration</td><td>Remettre une sauvegarde à la place de la base.</td><td><a href="#/sauvegardes">15</a></td></tr>
<tr><td>Migration</td><td>Déplacer le site d'une machine à une autre (Pi → PC portable).</td><td><a href="#/migration-pc">17</a></td></tr>
<tr><td>Journal (log)</td><td>Le texte écrit par le programme au fil de son travail.</td><td><a href="#/depannage">18</a></td></tr>
<tr><td>Code de sortie</td><td>Le nombre qu'un programme renvoie en s'arrêtant : 0 = tout va bien ; 75 = « relance-moi » pour PokéBot.</td><td><a href="#/raspberry">13</a></td></tr>
<tr><td>Santé des tâches</td><td>La page Réglages qui montre l'état des tâches de fond, du quota, de la mémoire, du disque et des sauvegardes.</td><td><a href="#/depannage">18</a></td></tr>
<tr><td>Gel</td><td>La machine ne répond plus du tout (autre chose qu'un simple blocage du site).</td><td><a href="#/depannage">18</a></td></tr>
</table>

<h2>Les mots du métier</h2>
<table>
<tr><th>Mot</th><th>Définition</th></tr>
<tr><td>Variante</td><td>Version d'une carte : Normale, Reverse, Reverse Poké Ball / Master Ball, Holo Cosmos, Tampon/promo, 1re édition…</td></tr>
<tr><td>Gradée</td><td>Carte notée et mise sous coque par un organisme ; cotée à part.</td></tr>
<tr><td>Near Mint / Mint / Excellent</td><td>États groupés de la cote principale ; l'autre groupe est « Abîmées ».</td></tr>
<tr><td>Cote « peu fiable »</td><td>Moins de 5 ventes dans la période : affichée avec réserve.</td></tr>
<tr><td>Prix indicatif</td><td>Estimation tirée des annonces (sans vente) quand aucune vente n'existe.</td></tr>
<tr><td>Verdict Vinted</td><td>Pastille d'une alerte selon le prix par rapport à la cote : &lt; 85 % 🟢, 85–115 % 🟡, &gt; 115 % 🔴, ⚪ si peu de ventes.</td></tr>
<tr><td>Restock</td><td>Retour en stock d'un produit surveillé (Radar restock).</td></tr>
<tr><td>Raw</td><td>Carte « brute », non gradée.</td></tr>
<tr><td>Lot</td><td>Annonce qui vend plusieurs cartes ensemble : écartée du calcul de cote.</td></tr>
<tr><td>Analyse</td><td>Une recherche de prix lancée à la main depuis le site pour une carte.</td></tr>
<tr><td>Enchère / achat immédiat</td><td>Enchère : la vente se termine à une heure fixe au plus offrant. Achat immédiat : prix fixe.</td></tr>
</table>

<details class="quiz"><summary>Question : quelle différence entre Git et GitHub ?</summary>
<p>Git est le programme local qui tient l'historique ; GitHub est le site qui héberge une copie du dépôt et offre les pull requests.</p></details>
<details class="quiz"><summary>Question : à quoi sert un timer par rapport à un service ?</summary>
<p>Le service décrit <em>quoi</em> lancer et comment le surveiller ; le timer décrit <em>quand</em> le lancer (par exemple chaque jour à 5h30).</p></details>
`});
