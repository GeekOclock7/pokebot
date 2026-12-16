COURS.exercices({
  id: "terminal",
  quiz: [
    { q: "Que vaut <code>~</code> dans <code>~/pokemon-bot</code> sous Linux ?",
      choix: [
        "Le dossier personnel de l'utilisateur",
        "La racine du disque",
        "Le dossier temporaire"
      ],
      bonne: 0,
      explication: "<code>~/pokemon-bot</code> est le dossier <code>pokemon-bot</code> dans le dossier personnel.",
      sec: 0 },
    { q: "Dans un terminal, quand une commande est-elle exécutée ?",
      choix: [
        "Dès que tu la tapes",
        "Quand tu appuies sur Entrée",
        "Au prochain redémarrage"
      ],
      bonne: 1,
      explication: "Tant que tu n'as pas appuyé sur Entrée, rien ne se passe : tu peux relire et corriger. <code>Ctrl+C</code> interrompt une commande en cours.",
      sec: 2 },
    { q: "Quelle commande entre dans le dossier <code>F:\\Bot pokemon</code> depuis PowerShell ?",
      choix: [
        "<code>cd F:\\Bot pokemon</code>",
        "<code>cd \"F:\\Bot pokemon\"</code>",
        "<code>cd F:/Bot/pokemon</code>"
      ],
      bonne: 1,
      explication: "Un nom avec un espace se met entre guillemets. Sans eux, le terminal croit que « pokemon » est une autre consigne.",
      sec: 2 },
    { q: "Que fait le signe <code>|</code> dans <code>journalctl -u pokebot | grep Error</code> ?",
      choix: [
        "Il envoie le résultat de la première commande à la seconde",
        "Il lance les deux commandes l'une après l'autre sans lien",
        "Il supprime les lignes d'erreur"
      ],
      bonne: 0,
      explication: "Le journal est passé à <code>grep</code>, qui ne garde que les lignes contenant « Error ».",
      sec: 3 },
    { q: "Le signe <code>&gt;</code> à la fin d'une commande ajoute du texte à la fin d'un fichier sans rien effacer.",
      vf: false,
      explication: "<code>&gt;</code> écrit le résultat dans le fichier en <em>remplaçant</em> son contenu. C'est pourquoi la restauration de la base (<code>… &gt; prices.db</code>) exige d'arrêter le site et d'avoir une sauvegarde.",
      sec: 3 },
    { q: "Laquelle de ces commandes est en lecture seule ?",
      choix: [
        "<code>cat sauvegarde-etat.json</code>",
        "<code>rm -rf node_modules</code>",
        "<code>sudo systemctl stop pokebot</code>"
      ],
      bonne: 0,
      explication: "<code>cat</code> affiche un fichier. La seconde efface un dossier sans corbeille, la troisième arrête le site.",
      sec: 4 },
    { q: "Une commande copiée dans un message d'inconnu semble utile. Que fais-tu ?",
      choix: [
        "Je la lance pour voir",
        "Je demande d'abord ce qu'elle fait, et je ne la lance que si je le comprends",
        "Je la lance en administrateur pour être sûr qu'elle marche"
      ],
      bonne: 1,
      explication: "Une commande destructive ou qui installe un programme peut faire des dégâts. Les commandes du cours viennent du dépôt et sont expliquées dans leur chapitre.",
      sec: 4 },
    { q: "Tu vois « Permission denied » en lançant une commande sur le Pi. Que signifie-t-il le plus probablement ?",
      choix: [
        "Le fichier n'existe pas",
        "Il manque des droits : la commande doit sans doute être précédée de <code>sudo</code>",
        "Le mot de passe est faux"
      ],
      bonne: 1,
      explication: "<code>sudo</code> lance une commande en administrateur. Ne l'ajoute pas à une commande dont tu ne connais pas l'effet.",
      sec: 6 }
  ],
  exercices: [
    { type: "commande",
      titre: "Décomposer une commande",
      enonce: "<p>Décompose cette commande en programme, options et arguments, et dis ce qu'elle fait :</p><pre><code>tail -n 20 sauvegarde-etat.json</code></pre><p>Est-elle en lecture seule ?</p>",
      solution: "<p>Programme : <code>tail</code> (afficher la fin d'un fichier). Option : <code>-n 20</code> (20 lignes). Argument : <code>sauvegarde-etat.json</code> (le fichier). Elle affiche les 20 dernières lignes du fichier. Oui, c'est de la lecture seule.</p>",
      sec: 3 },
    { type: "comportement",
      titre: "Classer les commandes",
      enonce: "<p>Classe chaque commande dans « lecture seule », « agit sur le site » ou « destructive » : (1) <code>ls -la</code> ; (2) <code>pokebot.ps1 redemarrer</code> ; (3) <code>git reset --hard a1b2c3d</code> ; (4) <code>df -h</code> ; (5) <code>sudo systemctl restart cloudflared</code> ; (6) <code>rm -rf node_modules</code>.</p>",
      solution: "<ol><li>Lecture seule.</li><li>Agit sur le site (redémarre PokéBot).</li><li>Destructive : remet les fichiers de code à un ancien état et efface les modifications locales (c'est le retour arrière du chapitre 16, à faire en connaissance de cause).</li><li>Lecture seule (place disque).</li><li>Agit sur le site (coupe puis rétablit le tunnel : le site est brièvement inaccessible).</li><li>Destructive en principe, mais réversible ici : <code>node_modules</code> se recrée avec <code>npm ci</code>. Ne jamais appliquer <code>rm -rf</code> à autre chose sans certitude.</li></ol>",
      sec: 4 },
    { type: "pratique",
      titre: "Un premier tour dans le terminal",
      enonce: "<p>Ouvre PowerShell. Sans rien modifier : (1) affiche le dossier courant ; (2) va dans le dossier du site (<code>C:\\pokebot</code> ou celui où tu l'as installé) ; (3) liste son contenu ; (4) affiche le contenu de <code>package.json</code> ; (5) remonte d'un dossier. Écris les commandes utilisées.</p>",
      solution: "<pre><code>pwd\ncd C:\\pokebot\nls\ncat package.json\ncd ..</code></pre><p>Tu dois voir <code>server.js</code>, <code>cote.js</code>, <code>public</code>, <code>deploy</code>… dans la liste, et dans <code>package.json</code> la ligne <code>\"start\": \"node server.js\"</code>. Si le terminal répond qu'un chemin n'existe pas, vérifie l'orthographe avec <code>pwd</code> et la touche <code>Tab</code>.</p>" }
  ]
});
