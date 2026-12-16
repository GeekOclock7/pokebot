COURS.exercices({
  id: "migration-pc",
  quiz: [
    { q: "Pendant la migration, qu'est-ce qui change et qu'est-ce qui reste identique ?",
      choix: [
        "Tout change : nouveau code, nouvelle adresse",
        "Seule la machine change : même code, même tunnel, même adresse publique",
        "L'adresse change, le code reste"
      ],
      bonne: 1,
      explication: "L'adresse <code>pokebot.geekoclock.fr</code> est portée par le tunnel Cloudflare : il suffit de le brancher sur la nouvelle machine.",
      sec: 0 },
    { q: "Quel programme remplace systemd sur le PC Windows ?",
      choix: [
        "Le superviseur <code>deploy\\windows\\superviseur.js</code>, lancé par une tâche planifiée",
        "Docker",
        "Rien, il faut lancer <code>node server.js</code> à la main"
      ],
      bonne: 0,
      explication: "Le superviseur relance <code>server.js</code> s'il plante ou sur le code 75, écrit le journal, lance <code>verifier-site.js</code> et écoute <code>pokebot.ps1</code> en local.",
      sec: 2 },
    { q: "Comment le serveur sait-il qu'il est lancé par le superviseur Windows ?",
      choix: [
        "Grâce à la variable <code>POKEBOT_SUPERVISE</code>",
        "Grâce à <code>INVOCATION_ID</code>",
        "Il ne le sait pas"
      ],
      bonne: 0,
      explication: "<code>INVOCATION_ID</code> est donnée par systemd sur le Pi ; <code>POKEBOT_SUPERVISE</code> par le superviseur sur le PC. Dans les deux cas, « Redémarrer » quitte en 75 pour être relancé.",
      sec: 2 },
    { q: "Windows n'a pas de SIGTERM. Comment le superviseur demande-t-il un arrêt propre ?",
      choix: [
        "Il tue le programme net",
        "Il envoie le message <code>'arret'</code> par le canal de messages de Node (IPC), que <code>server.js</code> écoute",
        "Il redémarre Windows"
      ],
      bonne: 1,
      explication: "<code>process.on('message', m => { if (m === 'arret') gracefulShutdown(…) })</code> : <code>server.js</code> ferme alors proprement ses tâches, Chromium et les bases.",
      sec: 2 },
    { q: "Quel point de la migration n'a jamais été testé sur le vrai PC ?",
      choix: [
        "La copie de la base",
        "Le démarrage de PokéBot sans qu'une session Windows soit ouverte",
        "L'installation de Node"
      ],
      bonne: 1,
      explication: "Plan B prévu : <code>installer-windows.ps1 -Session</code> avec la connexion automatique de Windows (<code>netplwiz</code>).",
      sec: 3 },
    { q: "Que fait <code>migration-pi.sh exporter</code> en premier ?",
      choix: [
        "Il efface le Pi",
        "Il arrête et désactive les services du Pi, et note lesquels étaient actifs pour pouvoir revenir en arrière",
        "Il copie la base sans arrêter le site"
      ],
      bonne: 1,
      explication: "Rien n'est effacé. Ensuite : copie de la base par <code>VACUUM INTO</code> et contrôle, ajout des fichiers hors GitHub (<code>.env</code>, cookies…), archive sur la clé USB.",
      sec: 4 },
    { q: "Pourquoi l'archive de migration doit-elle être supprimée des deux côtés une fois la migration validée ?",
      choix: [
        "Parce qu'elle prend trop de place",
        "Parce qu'elle contient le <code>.env</code>, donc les secrets",
        "Parce qu'elle ralentit le PC"
      ],
      bonne: 1,
      explication: "On la copie par <code>scp</code> (connexion chiffrée), puis on la supprime quand elle ne sert plus.",
      sec: 4 },
    { q: "Pour revenir au Pi après la migration, dans quel ordre faut-il faire les choses ?",
      choix: [
        "D'abord réactiver le Pi, ensuite arrêter le PC",
        "D'abord arrêter le PC (PokéBot, tâche, cloudflared), ensuite réactiver le Pi",
        "L'ordre n'a pas d'importance"
      ],
      bonne: 1,
      explication: "L'inverse recréerait le double bot Discord et deux connecteurs sur le même tunnel.",
      sec: 5 },
    { q: "On peut installer PokéBot dans un dossier OneDrive pour qu'il soit sauvegardé automatiquement.",
      vf: false,
      explication: "OneDrive synchronise les fichiers en continu, y compris <code>prices.db</code> ouverte : la base peut être abîmée. Le script refuse et exige <code>C:\\pokebot</code>. Les sauvegardes, fichiers fermés, peuvent aller dans OneDrive.",
      sec: 6 }
  ],
  exercices: [
    { type: "commande",
      titre: "Vérifier que la migration a réussi",
      enonce: "<p>Le PC a pris le relais. Liste les vérifications à faire, et ce que chacune doit afficher ou montrer.</p>",
      solution: "<ul><li><code>pokebot.ps1 etat</code> : « PokeBot tourne », « Site local : répond », tunnel Running.</li><li><code>node deploy\\verifier-site.js</code> : se termine par ✅ (site local, adresse publique, bot Discord).</li><li>Téléphone en 4G (pas en Wi-Fi) : l'adresse publique s'ouvre.</li><li>Discord : <code>/cote</code> répond. Site : Réglages &gt; Santé des tâches.</li><li>Tableau de bord Cloudflare : connecteur du PC « Healthy », celui du Pi « Down ».</li><li>Redémarrer Windows sans ouvrir de session, attendre 2 min, tester depuis le téléphone.</li><li>Le lendemain : <code>pokebot.ps1 etat</code> montre une sauvegarde faite à 5h30.</li></ul>",
      sec: 4 },
    { type: "pratique",
      titre: "Traduire du Pi au PC",
      enonce: "<p>Tu avais l'habitude de ces commandes sur le Pi. Quelle est leur équivalent sur le PC (depuis <code>C:\\pokebot</code>) ?</p><ol><li><code>journalctl -u pokebot -f</code></li><li><code>sudo systemctl restart pokebot</code></li><li><code>bash deploy/mettre-a-jour.sh</code></li><li><code>systemctl status pokebot</code></li></ol>",
      solution: "<ol><li><code>pokebot.ps1 journal</code> (les fichiers sont dans <code>C:\\pokebot\\logs\\</code>).</li><li><code>pokebot.ps1 redemarrer</code> (le bouton du site marche aussi).</li><li><code>deploy\\windows\\mettre-a-jour.ps1</code>.</li><li><code>pokebot.ps1 etat</code>.</li></ol><p>Les scripts <code>.ps1</code> se lancent avec <code>powershell -ExecutionPolicy Bypass -File …</code>.</p>" },
    { type: "comportement",
      titre: "Pourquoi exporter au dernier moment ?",
      enonce: "<p>Pourquoi le guide fait-il préparer tout le PC (étapes 1 à 3) pendant que le Pi reste en ligne, et n'exporte-t-il les données qu'à l'étape 4 ? Que perdrait-on à exporter la veille ?</p>",
      solution: "<p>Le Pi continue d'enregistrer des ventes tant qu'il tourne. En préparant le PC d'abord, la coupure du site se limite à environ 20 minutes (export, import, démarrage, tunnel). Exporter la veille ferait perdre une journée de ventes détectées, et laisserait le Pi tourner avec des données qui ne seraient plus copiées.</p>" }
  ]
});
