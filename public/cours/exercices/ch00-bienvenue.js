COURS.exercices({
  id: "bienvenue",
  quiz: [
    { q: "Dans un bloc de code du cours, que signifie une ligne qui commence par <code>//</code> ?",
      choix: [
        "C'est une instruction importante que l'ordinateur exécute en premier",
        "C'est un commentaire : une note pour les humains, ignorée par l'ordinateur",
        "C'est une ligne supprimée du projet"
      ],
      bonne: 1,
      explication: "Les lignes qui commencent par <code>//</code> (ou <code>#</code> dans les scripts) sont des commentaires. Dans PokéBot, ils sont en français et racontent souvent pourquoi un morceau de code existe.",
      sec: 1 },
    { q: "Qu'est-ce que la « passation » dont parle souvent le cours ?",
      choix: [
        "Le fichier <code>passation/PASSATION.md</code>, le carnet de bord du projet",
        "La procédure pour donner le site à quelqu'un d'autre",
        "Le nom de la tâche qui sauvegarde la base"
      ],
      bonne: 0,
      explication: "La passation est le carnet de bord : état actuel, travaux en cours, points à clarifier. Quand le cours écrit « la passation du 15/12 note… », il cite ce fichier.",
      sec: 1 },
    { q: "Dans un chapitre « intermédiaire », tu peux ne lire que l'encadré « Si tu débutes » et avoir déjà compris l'idée principale.",
      vf: true,
      explication: "C'est le rôle de cet encadré en tête des chapitres intermédiaires : résumer l'essentiel en quelques lignes. Le reste approfondit.",
      sec: 1 },
    { q: "Un encadré « Attention » signale…",
      choix: [
        "une information facultative",
        "un piège réel rencontré dans ce projet, souvent la cause d'une vraie panne passée",
        "un secret à ne pas recopier"
      ],
      bonne: 1,
      explication: "« Attention » = piège réel du projet. Les secrets et ce qu'il ne faut jamais faire sont dans les encadrés « Sécurité ».",
      sec: 4 },
    { q: "Le cours cite des numéros de ligne précis pour que tu retrouves le code facilement.",
      vf: false,
      explication: "Les numéros de ligne changent à chaque modification du projet. Le cours nomme plutôt la fonction ou le fichier : cherche ce nom dans le fichier (Ctrl+F).",
      sec: 5 },
    { q: "Où sont rangés les mots de passe et les clés de PokéBot ?",
      choix: [
        "Dans <code>server.js</code>, en haut du fichier",
        "Sur GitHub, dans un dossier privé",
        "Dans le fichier <code>.env</code>, présent seulement sur la machine qui fait tourner le site"
      ],
      bonne: 2,
      explication: "Les secrets vivent dans <code>.env</code>, sur le Pi ou le PC. Le fichier <code>.gitignore</code> empêche Git de l'envoyer sur GitHub. Le cours dit où ils sont, jamais leur valeur.",
      sec: 5 }
  ],
  exercices: [
    { type: "comportement",
      titre: "Traduire la ligne du port",
      enonce: "<p>Sans relire le chapitre 1, essaie de dire en français ce que fait cette ligne, citée dans le mode d'emploi :</p><pre><code>const PORT = process.env.PORT || 3333;</code></pre>",
      indice: "<p><code>||</code> se lit « ou sinon ».</p>",
      solution: "<p>« Le port du site est celui indiqué dans les réglages de la machine (le fichier <code>.env</code>) ; s'il n'y en a pas, c'est 3333. » Le chapitre 1, section « Lire une ligne de code sans paniquer », la décompose mot à mot.</p>",
      sec: 5 },
    { type: "pratique",
      titre: "Trouver ton chemin dans le cours",
      enonce: "<p>Sans lire les chapitres, en utilisant seulement la recherche (touche <code>/</code>) et le sommaire, trouve dans quel chapitre est expliqué :</p><ol><li>ce qu'est une PR ;</li><li>le Raspberry Pi ;</li><li>le fichier <code>.gitignore</code>.</li></ol>",
      solution: "<ol><li>Les PR : chapitre 16 (GitHub, les PR et le déploiement).</li><li>Le Pi : chapitre 13.</li><li><code>.gitignore</code> : chapitre 6 pour les secrets, chapitre 16 pour Git. Le glossaire (chapitre 19) le résume aussi en une phrase.</li></ol><p>Le but n'est pas de retenir les numéros, mais de savoir retrouver une information vite.</p>" }
  ]
});
