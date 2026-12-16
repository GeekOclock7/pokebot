COURS.exercices({
  id: "sauvegardes",
  quiz: [
    { q: "Lequel de ces éléments n'a pas besoin d'être dans les sauvegardes quotidiennes ?",
      choix: [
        "<code>prices.db</code>",
        "<code>node_modules/</code>",
        "<code>tracking.json</code>"
      ],
      bonne: 1,
      explication: "<code>node_modules/</code> se recrée avec <code>npm ci</code> à partir de <code>package-lock.json</code>. Le code, lui, est déjà sur GitHub. Les données n'existent qu'à un seul endroit.",
      sec: 0 },
    { q: "En mode WAL, où se trouvent les toutes dernières écritures, pas encore reversées dans la base ?",
      choix: [
        "Dans <code>prices.db-wal</code>",
        "Dans <code>prices.db-shm</code>",
        "Sur GitHub"
      ],
      bonne: 0,
      explication: "<code>-wal</code> contient les écritures récentes, <code>-shm</code> est un index de travail. Copier <code>prices.db</code> seul pendant que le site tourne donne une copie incomplète.",
      sec: 1 },
    { q: "Quelle commande SQLite fait une copie complète et cohérente de la base, même pendant que le site écrit dedans ?",
      choix: [
        "<code>COPY prices.db</code>",
        "<code>VACUUM INTO 'fichier'</code>",
        "<code>SELECT * INTO backup</code>"
      ],
      bonne: 1,
      explication: "En prime, la copie est compactée. C'est ce qu'utilisent <code>sauvegarde-db.js</code> et <code>sauvegarde-quotidienne.js</code>.",
      sec: 1 },
    { q: "Pourquoi le script vérifie-t-il que la clé USB est « vraiment montée » avant d'écrire ?",
      choix: [
        "Parce que si elle ne l'est pas, le dossier <code>/mnt/pokebot-sauvegardes</code> existe quand même, mais sur la carte SD",
        "Pour vérifier qu'elle n'est pas pleine",
        "Parce que Linux l'exige"
      ],
      bonne: 0,
      explication: "Sans ce contrôle, la sauvegarde partirait sur la carte SD sans qu'on le sache : elle disparaîtrait avec la carte. Le script lit <code>/proc/self/mounts</code>.",
      sec: 2 },
    { q: "Combien de copies quotidiennes la rotation garde-t-elle avant de ne garder qu'une copie par semaine ?",
      choix: [
        "7",
        "14",
        "30"
      ],
      bonne: 1,
      explication: "<code>KEEP = { days: 14, weeks: 12, months: 12 }</code> : 14 jours, puis une par semaine sur 12 semaines, puis une par mois sur 12 mois. Environ 38 dossiers, ~500 Mo.",
      sec: 2 },
    { q: "Que fait le script si la dernière copie hors de la carte SD a plus de 48 h ?",
      choix: [
        "Il efface les anciennes copies",
        "Il envoie une alerte sur Discord (une fois par jour au plus)",
        "Il arrête le site"
      ],
      bonne: 1,
      explication: "Une sauvegarde qui échoue en silence est le pire cas. L'état est aussi écrit dans <code>sauvegarde-etat.json</code>, lu par la page Santé des tâches.",
      sec: 2 },
    { q: "Situation : la clé USB de sauvegarde s'est débranchée. Pourquoi est-ce important que le script vérifie le point de montage ?",
      choix: [
        "Pour ne pas écrire sans le savoir sur la carte SD, en croyant que la copie est sur la clé",
        "Pour économiser de la batterie",
        "Pour éviter une alerte Discord"
      ],
      bonne: 0,
      explication: "Le dossier <code>/mnt/pokebot-sauvegardes</code> existe même sans clé. Sans le contrôle, la « sauvegarde » partirait sur le même support que l'original.",
      sec: 2 },
    { q: "Une copie de la base sur la même carte SD protège bien contre la mort de la carte.",
      vf: false,
      explication: "L'original et la copie disparaissent ensemble. Une bonne sauvegarde est sur un autre support : clé USB, puis OneDrive sur le PC.",
      sec: 4 },
    { q: "Pendant une restauration, pourquoi supprimer <code>prices.db-wal</code> et <code>prices.db-shm</code> ?",
      choix: [
        "Pour gagner de la place",
        "Parce qu'ils contiennent des écritures de l'ancienne base, que SQLite essaierait d'appliquer à la base restaurée",
        "Parce qu'ils contiennent des secrets"
      ],
      bonne: 1,
      explication: "Au mieux des données incohérentes, au pire une base abîmée.",
      sec: 4 }
  ],
  exercices: [
    { type: "commande",
      titre: "Appliquer la rotation",
      enonce: "<p>Nous sommes le 16 décembre 2026. La rotation garde 14 jours, puis une copie par semaine sur 12 semaines, puis une par mois sur 12 mois. Les copies suivantes existent-elles encore : (a) celle du 10 décembre ; (b) celle du 25 novembre ; (c) celle du 3 novembre ?</p>",
      solution: "<p>(a) Oui : le 10 décembre est dans les 14 derniers jours, toutes les copies sont gardées.<br>(b) Peut-être : on est au-delà de 14 jours, seule une copie par semaine est gardée. Elle existe si c'est celle retenue pour sa semaine.<br>(c) Peut-être aussi : il reste une copie par semaine sur 12 semaines, donc une copie de cette semaine-là existe, mais pas forcément celle du 3 précisément.</p><p>Retiens l'idée : plus on remonte, moins il y a de copies, mais on peut toujours revenir à une date proche.</p>",
      sec: 2 },
    { type: "comportement",
      titre: "Pourquoi la base est-elle copiée avant une mise à jour ?",
      enonce: "<p><code>mettre-a-jour.sh</code> fait une sauvegarde avant de mettre le code à jour si la dernière copie a plus de 24 h. Pourquoi est-ce une bonne idée ? Pense à ce que fait le serveur au démarrage (chapitre 4).</p>",
      solution: "<p>Au démarrage, le nouveau code peut modifier la base (migrations <code>ALTER TABLE</code>, nouvelles tables). Si la nouvelle version a un problème, on veut pouvoir revenir à la base d'avant, telle qu'elle était juste avant la mise à jour. Une copie de moins de 24 h limite la perte à moins d'une journée.</p>",
      sec: 2 },
    { type: "commande",
      titre: "Restaurer la sauvegarde d'hier",
      enonce: "<p>Sur le Pi, tu veux remettre la sauvegarde du 14 décembre 2026. Écris les quatre commandes, dans l'ordre, et dis à quoi sert chacune.</p>",
      indice: "<p>Le dossier du jour s'appelle <code>AAAA-MM-JJ</code>, et la copie est compressée en <code>prices.db.gz</code>.</p>",
      solution: "<ol><li><code>sudo systemctl stop pokebot</code> : arrêter le site, on ne remplace pas une base ouverte.</li><li><code>gunzip -c /mnt/pokebot-sauvegardes/pokebot/2026-12-14/prices.db.gz &gt; ~/pokemon-bot/prices.db</code> : décompresser la copie à la place de la base.</li><li><code>rm -f ~/pokemon-bot/prices.db-wal ~/pokemon-bot/prices.db-shm</code> : supprimer les fichiers WAL de l'ancienne base.</li><li><code>sudo systemctl start pokebot</code> : relancer.</li></ol><p>Ensuite, <code>node deploy/verifier-base.js</code> doit répondre « OK : base intacte » avec une dernière vente du 14/12.</p>",
      sec: 4 }
  ]
});
