COURS.exercices({
  id: "serveur",
  quiz: [
    { q: "Qu'est-ce que Node.js ?",
      choix: [
        "Un langage de programmation différent du JavaScript",
        "Un programme qui exécute du JavaScript hors du navigateur, avec accès aux fichiers et au réseau",
        "Une base de données"
      ],
      bonne: 1,
      explication: "Node.js fait tourner <code>server.js</code>. Il ajoute au JavaScript ce qu'un navigateur n'a pas : lire des fichiers, ouvrir un port, lancer d'autres programmes.",
      sec: 0 },
    { q: "Que fait la commande <code>npm start</code> dans le dossier de PokéBot ?",
      choix: [
        "Elle installe les bibliothèques",
        "Elle exécute <code>node server.js</code>, comme indiqué dans <code>package.json</code>",
        "Elle met le site à jour depuis GitHub"
      ],
      bonne: 1,
      explication: "Dans <code>package.json</code>, <code>\"start\": \"node server.js\"</code>. En production, c'est le service systemd (Pi) ou la tâche planifiée (Windows) qui lance le serveur.",
      sec: 0 },
    { q: "Node exécute le code JavaScript sur un seul fil. Quel est le risque ?",
      choix: [
        "Aucun, Node fait plusieurs choses à la fois automatiquement",
        "Un calcul long ou une lecture synchrone de fichier bloque tout le site pendant ce temps",
        "Le site ne peut avoir qu'un seul utilisateur"
      ],
      bonne: 1,
      explication: "C'est la cause des blocages de 10 à 35 s constatés sur le Pi : un <code>readFileSync</code> sur une carte SD lente gelait toutes les autres demandes. D'où l'asynchrone (<code>async</code>/<code>await</code>) et les corrections comme <code>readTextCached</code>.",
      sec: 0 },
    { q: "Situation : la page des cotes met 30 secondes à s'ouvrir, mais toutes les autres pages répondent normalement. Tu sais que Node n'a qu'un seul fil. Quelle hypothèse est la plus cohérente ?",
      choix: [
        "Le fichier est trop long à télécharger",
        "Une opération longue et bloquante (par exemple une lecture synchrone) occupe le fil quand cette page est demandée",
        "Le port est mauvais"
      ],
      bonne: 1,
      explication: "Pendant qu'une opération synchrone tourne, Node ne peut rien faire d'autre : c'est la cause des blocages vus sur le Pi. Mais comme les autres pages marchent, c'est probablement propre à cette route ou aux données qu'elle lit (voir chapitres 4 et 18).",
      sec: 0 },
    { q: "Le dossier <code>node_modules/</code> est enregistré sur GitHub pour que chaque machine ait les mêmes bibliothèques.",
      vf: false,
      explication: "<code>node_modules/</code> est énorme et listé dans <code>.gitignore</code>. C'est <code>package-lock.json</code> qui fige les versions, et <code>npm ci</code> recrée le dossier à l'identique.",
      sec: 1 },
    { q: "Pourquoi <code>sqlite3</code> ou <code>sharp</code> peuvent-ils casser quand on recopie <code>node_modules</code> d'un PC vers le Pi ?",
      choix: [
        "Parce qu'ils contiennent du code natif, compilé pour un type de processeur précis",
        "Parce qu'ils sont payants",
        "Parce qu'ils ne marchent qu'avec Discord"
      ],
      bonne: 0,
      explication: "Le code natif est déjà traduit en langage machine : celui d'un PC n'est pas celui du Pi. Il faut réinstaller avec <code>npm ci</code> sur chaque machine.",
      sec: 1 },
    { q: "Dans <code>app.get('/api/stock', requireAdmin, async (req, res) => { … })</code>, quel est le rôle de <code>requireAdmin</code> ?",
      choix: [
        "C'est une garde : sans être connecté en administrateur, la demande est refusée avant d'atteindre la route",
        "Il crée un compte administrateur",
        "Il trie le stock"
      ],
      bonne: 0,
      explication: "Les gardes s'écrivent devant la fonction de la route. Presque toutes les routes de l'API sont en <code>requireAdmin</code>.",
      sec: 2 },
    { q: "Dans quel ordre une demande traverse-t-elle la chaîne de middlewares de PokéBot ?",
      choix: [
        "Route, puis session, puis en-têtes de sécurité",
        "En-têtes de sécurité, fichiers de <code>public/</code>, compression, session et garde, puis la route",
        "Compression, route, session"
      ],
      bonne: 1,
      explication: "Chaque middleware peut modifier, refuser ou passer la demande au suivant avec <code>next()</code>. La garde <code>requireAuth</code>/<code>requireAdmin</code> vient après la session, juste avant la route.",
      sec: 2 },
    { q: "Pourquoi le serveur suit-il une procédure d'arrêt propre (attendre les tâches, fermer Chromium, puis les bases) ?",
      choix: [
        "Pour éviter les erreurs « Database is closed » au redémarrage automatique de 4h30",
        "Pour envoyer un message d'au revoir sur Discord",
        "Parce que systemd l'exige"
      ],
      bonne: 0,
      explication: "Sans cette procédure, des tâches encore en cours écrivaient dans une base déjà fermée à chaque redémarrage automatique.",
      sec: 4 }
  ],
  exercices: [
    { type: "commande",
      titre: "Prédire le port utilisé",
      enonce: "<p>Le serveur contient <code>const PORT = process.env.PORT || 3333;</code>. Sur quel port écoute-t-il dans chacun de ces cas ?</p><ol><li>Le fichier <code>.env</code> ne contient pas de ligne <code>PORT</code>.</li><li>Le fichier <code>.env</code> contient <code>PORT=8080</code>.</li></ol><p>Et que voit-on dans le journal juste après le démarrage ?</p>",
      solution: "<ol><li>3333 (la valeur par défaut après <code>||</code>).</li><li>8080.</li></ol><p>Juste après l'ouverture du port, <code>app.listen</code> écrit <code>PokéBot démarré sur http://localhost:3333</code> (ou <code>:8080</code>), puis connecte le bot Discord avec <code>initDiscord()</code>.</p>",
      sec: 4 },
    { type: "code",
      titre: "Se repérer dans server.js",
      enonce: "<p>Tu ouvres <code>server.js</code> (plus de 9 000 lignes). Quel texte tapes-tu dans la recherche (Ctrl+F) pour trouver :</p><ol><li>les routes de l'API ;</li><li>la création des tables de la base ;</li><li>les tâches de fond ;</li><li>les réglages lus dans <code>.env</code> ?</li></ol>",
      solution: "<ol><li><code>app.get(</code> et <code>app.post(</code>.</li><li><code>CREATE TABLE</code>.</li><li><code>healthTask(</code>.</li><li><code>process.env.</code></li></ol><p>Les grandes sections sont aussi ouvertes par des commentaires <code>// ── TITRE (date) ──</code>.</p>",
      sec: 5 },
    { type: "comportement",
      titre: "package.json ou package-lock.json ?",
      enonce: "<p>Le <code>package.json</code> indique <code>\"discord.js\": \"^14.15.3\"</code>. Explique ce que veut dire le <code>^</code>, et pourquoi le guide demande <code>npm ci</code> plutôt que <code>npm install</code> pour installer PokéBot sur une nouvelle machine.</p>",
      solution: "<p><code>^14.15.3</code> veut dire « une version compatible avec 14.15.3 » : une 14.x plus récente serait acceptée. <code>package-lock.json</code>, lui, fige la version exacte réellement installée. <code>npm ci</code> installe exactement les versions du lock, ce qui garantit que le Pi, le PC et GitHub ont le même résultat.</p>" }
  ]
});
