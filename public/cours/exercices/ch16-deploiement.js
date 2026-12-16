COURS.exercices({
  id: "deploiement",
  quiz: [
    { q: "Quelle est la différence entre Git et GitHub ?",
      choix: [
        "Aucune, c'est le même logiciel",
        "Git est un programme qui enregistre l'historique d'un dossier ; GitHub est un site qui héberge une copie de ce dossier",
        "GitHub est la version payante de Git"
      ],
      bonne: 1,
      explication: "Git tourne sur ta machine (les commits). GitHub héberge le dépôt <code>GeekOclock7/pokebot</code> et offre les pull requests.",
      sec: 0 },
    { q: "Qu'est-ce qu'une pull request (PR) ?",
      choix: [
        "Une demande de fusionner une branche dans <code>main</code>, avec la liste des changements à relire",
        "Une commande qui télécharge le code",
        "Une sauvegarde de la base"
      ],
      bonne: 0,
      explication: "C'est le point de contrôle : tu vois exactement ce qui change avant que ça arrive sur le site, puis tu fusionnes sur GitHub.",
      sec: 0 },
    { q: "Dans <code>.gitignore</code>, que veut dire la ligne <code>!.env.example</code> ?",
      choix: [
        "Ne jamais envoyer <code>.env.example</code>",
        "Une exception : le modèle sans valeurs est, lui, publié",
        "Supprimer <code>.env.example</code>"
      ],
      bonne: 1,
      explication: "Les lignes au-dessus excluent <code>.env</code> et <code>.env.*</code> ; le <code>!</code> fait une exception pour le modèle, qui ne contient que les noms.",
      sec: 2 },
    { q: "Une fois la PR fusionnée sur GitHub, le site en ligne est mis à jour automatiquement.",
      vf: false,
      explication: "GitHub ne fait rien tourner. C'est toi qui lances <code>mettre-a-jour.sh</code> (Pi) ou <code>mettre-a-jour.ps1</code> (PC) sur la machine du site. Rien n'arrive sans ton feu vert.",
      sec: 3 },
    { q: "Que fait <code>mettre-a-jour.sh</code> si <code>node --check</code> trouve une erreur de syntaxe dans un fichier ?",
      choix: [
        "Il redémarre quand même",
        "Il revient tout seul au commit d'avant avec <code>git reset --hard</code>",
        "Il supprime le fichier"
      ],
      bonne: 1,
      explication: "Il a mémorisé « où il était » avec <code>git rev-parse HEAD</code> avant la mise à jour. C'est un des garde-fous, puisque le dépôt n'a pas de tests automatiques.",
      sec: 3 },
    { q: "Une mise à jour ne change que des fichiers de <code>public/</code>. Faut-il redémarrer le serveur ?",
      choix: [
        "Oui, toujours",
        "Non : le script ne le propose pas, il suffit de recharger la page (Ctrl+F5)",
        "Il faut redémarrer le Pi"
      ],
      bonne: 1,
      explication: "Le serveur relit et sert les fichiers de <code>public/</code> tels qu'ils sont sur le disque ; c'est le navigateur qui doit les recharger.",
      sec: 3 },
    { q: "Tu as envoyé un jeton sur GitHub puis l'as supprimé dans le commit suivant. Est-ce suffisant ?",
      choix: [
        "Oui, il a disparu",
        "Non : il reste lisible dans l'historique ; il faut le changer chez le service",
        "Oui, si le dépôt est privé"
      ],
      bonne: 1,
      explication: "L'historique garde chaque version de chaque fichier. Il faut révoquer le jeton, en générer un nouveau, et le mettre dans <code>.env</code>.",
      sec: 5 },
    { q: "Pourquoi <code>mettre-a-jour.sh</code> refuse-t-il de continuer si un fichier de code a été modifié directement sur la machine ?",
      choix: [
        "Parce que la mise à jour écraserait cette modification sans prévenir",
        "Parce que Git est cassé",
        "Parce que la base est ouverte"
      ],
      bonne: 0,
      explication: "Toute modification de code doit passer par une PR pour être conservée.",
      sec: 5 },
    { q: "Situation : tu corriges une faute directement dans un fichier sur le PC qui héberge le site, « juste une lettre ». Quelle conséquence à la prochaine mise à jour ?",
      choix: [
        "Aucune",
        "<code>mettre-a-jour</code> refuse de continuer (ou ton changement serait perdu) : toute modification de code doit passer par une PR",
        "Le site se met à jour deux fois"
      ],
      bonne: 1,
      explication: "La machine du site doit rester identique à <code>main</code>. Une modification locale est un écart que le script refuse d'écraser en silence.",
      sec: 5 }
  ],
  exercices: [
    { type: "commande",
      titre: "Lire la sortie de mettre-a-jour.sh",
      enonce: "<p>Tu lances <code>bash ~/pokemon-bot/deploy/mettre-a-jour.sh</code> et il affiche simplement « Déjà à jour ». Que s'est-il passé ? Et s'il affiche « ❌ Erreur dans server.js : retour à la version d'avant (a1b2c3d) » ?</p>",
      solution: "<p>« Déjà à jour » : <code>git fetch</code> n'a trouvé aucun nouveau commit sur <code>main</code>. Soit la PR n'a pas encore été fusionnée, soit la machine est déjà à jour. Rien n'a changé.</p><p>« ❌ Erreur dans server.js… » : les nouveautés ont été appliquées, mais <code>node --check</code> a trouvé une erreur de syntaxe. Le script a remis le code au commit <code>a1b2c3d</code> (celui d'avant) avec <code>git reset --hard</code> et s'est arrêté. Le site continue avec l'ancienne version ; il faut corriger le code par une nouvelle PR.</p>",
      sec: 3 },
    { type: "comportement",
      titre: "Remettre le chemin dans l'ordre",
      enonce: "<p>Remets dans l'ordre les étapes d'une modification, de l'idée au site en ligne : fusion dans <code>main</code> ; création d'une branche ; lancement de <code>mettre-a-jour</code> sur la machine ; commits ; ouverture d'une pull request ; relecture des changements ; lecture du journal après redémarrage.</p>",
      solution: "<ol><li>Création d'une branche (copie de <code>main</code>).</li><li>Commits (messages en français).</li><li>Ouverture d'une pull request.</li><li>Relecture des changements.</li><li>Fusion dans <code>main</code> (par toi, sur GitHub).</li><li>Lancement de <code>mettre-a-jour</code> sur la machine du site.</li><li>Lecture du journal après redémarrage (surtout si <code>server.js</code> a changé).</li></ol>" },
    { type: "code",
      titre: "Où mettre un nouveau réglage ?",
      enonce: "<p>On veut que le salon Discord des alertes du Pi soit configurable, au lieu d'être écrit en dur dans <code>server.js</code>. Où met-on la valeur, où met-on le nom du réglage, et comment le code le lit-il ?</p>",
      solution: "<p>La valeur va dans le <code>.env</code> de la machine du site (jamais dans le code ni dans la PR). Le nom, sans valeur, va dans <code>.env.example</code>, publié sur GitHub, pour que la prochaine installation sache qu'il existe. Le code le lit avec <code>process.env.NOM</code>. C'est exactement ce qui a été fait pour <code>PUBLIC_LINK_CHANNEL_ID</code>.</p>" }
  ]
});
