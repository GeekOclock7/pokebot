COURS.exercices({
  id: "vue-ensemble",
  quiz: [
    { q: "Quelles sont les deux sources de ventes à partir desquelles PokéBot construit son historique ?",
      choix: [
        "CardMarket et PokéCardex",
        "eBay et Vinted",
        "TCGdex et Discord"
      ],
      bonne: 1,
      explication: "L'historique de ventes vient d'eBay et de Vinted. TCGdex sert de catalogue, CardMarket seulement de comparaison, et PokéCardex n'est pas lu (décision fixe).",
      sec: 3 },
    { q: "Quel fichier contient le moteur de calcul de la cote ?",
      choix: [
        "<code>cote.js</code>",
        "<code>cardmarket.js</code>",
        "<code>public/js/cotes.js</code>"
      ],
      bonne: 0,
      explication: "<code>cote.js</code> calcule le prix à partir des ventes (chapitre 7). <code>cardmarket.js</code> ne sert qu'à comparer avec le guide CardMarket.",
      sec: 3 },
    { q: "La base <code>prices.db</code> est envoyée sur GitHub avec le code pour servir de sauvegarde.",
      vf: false,
      explication: "Seul le code va sur GitHub. La base, les sessions, les réglages JSON, les cookies eBay et le <code>.env</code> restent sur la machine du site, et <code>.gitignore</code> les exclut.",
      sec: 4 },
    { q: "Pourquoi un seul ordinateur à la fois doit-il faire tourner PokéBot ?",
      choix: [
        "Sinon le bot Discord est connecté deux fois",
        "Sinon Cloudflare facture deux abonnements",
        "Sinon la base de données est effacée"
      ],
      bonne: 0,
      explication: "C'est une des décisions fixes de <code>CLAUDE.md</code> : deux machines allumées en même temps feraient tourner deux bots Discord (et deux fois les tâches de fond).",
      sec: 6 },
    { q: "eBay est lu par son API officielle plutôt qu'en lisant ses pages avec un navigateur maquillé. Pourquoi ?",
      choix: [
        "Parce que l'API est plus jolie",
        "Parce que contourner les protections des sites fait partie des choses refusées dans les décisions fixes",
        "Parce que le Pi n'a pas de navigateur"
      ],
      bonne: 1,
      explication: "Pas de contournement des protections : pas de navigateur furtif, pas de proxys, pas de scraping de CardMarket ou PokéCardex. Le module « stealth » a d'ailleurs été retiré le 16 décembre 2026.",
      sec: 6 },
    { q: "Pourquoi presque tout le programme tient-il dans un seul fichier <code>server.js</code> qui tourne comme un seul processus ?",
      choix: [
        "Parce que Node.js interdit d'avoir plusieurs fichiers",
        "Parce qu'un seul processus consomme moins de mémoire, ce qui compte sur un Pi à 1 Go",
        "Parce que GitHub limite le nombre de fichiers"
      ],
      bonne: 1,
      explication: "C'est un choix d'économie pour le Pi. Le prix à payer : un très long fichier, d'où ses sections commentées et ce cours.",
      sec: 7 },
    { q: "Dans l'exemple de bout en bout, que fait la tâche <code>ebay-checks</code> ?",
      choix: [
        "Elle cherche de nouvelles annonces par série",
        "Elle relit les annonces suivies ; si l'une a disparu, elle la marque vendue et la copie dans <code>sold_items</code>",
        "Elle envoie les alertes sur Discord"
      ],
      bonne: 1,
      explication: "<code>ebay-series</code> trouve les annonces et les range dans <code>tracked_listings</code> ; <code>ebay-checks</code> détecte ensuite celles qui ont disparu et les enregistre comme ventes.",
      sec: 7 }
  ],
  exercices: [
    { type: "code",
      titre: "Quel fichier ouvrir ?",
      enonce: "<p>Pour chaque besoin, dis quel fichier ou dossier du dépôt tu ouvrirais :</p><ol><li>Voir la liste des bibliothèques utilisées.</li><li>Changer la couleur d'un bouton de l'interface.</li><li>Comprendre pourquoi une réimpression de la Collection Classique est traitée à part.</li><li>Trouver le script qui sauvegarde la base chaque jour.</li></ol>",
      solution: "<ol><li><code>package.json</code>.</li><li>Le dossier <code>public/</code>, plus précisément <code>public/css/</code> (chapitre 5).</li><li><code>reprints.json</code>, la table des réimpressions, utilisée par le calcul de cote (chapitre 7).</li><li>Le dossier <code>deploy/</code> (chapitres 13 à 17 ; la sauvegarde est au chapitre 15).</li></ol>",
      sec: 3 },
    { type: "comportement",
      titre: "Ce qui ne part pas sur GitHub",
      enonce: "<p>Le dépôt est public. Cite au moins quatre fichiers qui ne doivent jamais s'y retrouver, et dis ce qui garantit qu'ils n'y partent pas par erreur.</p>",
      solution: "<p><code>prices.db</code>, <code>sessions.db</code>, <code>tracking.json</code> / <code>config.json</code> / <code>tasks.json</code>, <code>ebay-cookies.json</code> et <code>.env</code>. C'est le fichier <code>.gitignore</code> qui les liste : Git refuse alors de les envoyer.</p>",
      sec: 4 },
    { type: "comportement",
      titre: "Remettre les étapes dans l'ordre",
      enonce: "<p>Remets dans l'ordre le trajet d'une carte, de l'annonce à l'alerte :</p><ol type='A'><li><code>cote.js</code> calcule la médiane et la range dans <code>card_cotes</code>.</li><li>Une annonce Vinted correspond à une de tes alertes et son prix est comparé à la cote.</li><li><code>ebay-series</code> range des annonces dans <code>tracked_listings</code>.</li><li>Le serveur envoie une alerte avec photo sur Discord.</li><li><code>ebay-checks</code> voit qu'une annonce a disparu et la copie dans <code>sold_items</code>.</li></ol>",
      solution: "<p><b>C → E → A → B → D</b>. Des tâches de fond remplissent la base (C, E), le calcul de cote la transforme en prix (A), puis la comparaison et l'alerte l'utilisent (B, D). C'est le schéma à retenir de ce chapitre.</p>",
      sec: 7 }
  ]
});
