COURS.exercices({
  id: "bases",
  quiz: [
    { q: "Dans PokéBot, qui est le « client » ?",
      choix: [
        "Le Raspberry Pi",
        "Ton navigateur (Chrome, Safari sur téléphone…)",
        "Discord"
      ],
      bonne: 1,
      explication: "Le client est le programme qui affiche et envoie des demandes : ton navigateur. Le serveur est le programme PokéBot qui tourne sur le Pi et répond.",
      sec: 0 },
    { q: "Un serveur est forcément une grosse machine dans un centre de données.",
      vf: false,
      explication: "Un serveur est avant tout un programme qui attend des demandes. Le Raspberry Pi 3, de la taille d'une carte bancaire, fait tourner le serveur PokéBot.",
      sec: 0 },
    { q: "Dans l'adresse <code>http://pokebot.local:3333</code>, que désigne <code>3333</code> ?",
      choix: [
        "Le port : le programme visé sur la machine",
        "L'adresse IP du Pi",
        "Le numéro de version du site"
      ],
      bonne: 0,
      explication: "<code>pokebot.local</code> désigne la machine, <code>3333</code> le port sur lequel PokéBot écoute. Une même machine peut héberger plusieurs services, chacun sur son port.",
      sec: 1 },
    { q: "Tu ouvres le site et tu reçois un code 401. Que se passe-t-il le plus probablement ?",
      choix: [
        "Le serveur a un bug",
        "Tu n'es pas connecté",
        "La page n'existe pas"
      ],
      bonne: 1,
      explication: "401 = non connecté. Repère simple : 2xx ça va, 4xx la demande pose problème (401 pas connecté, 403 interdit, 404 introuvable), 5xx le serveur a un problème.",
      sec: 2 },
    { q: "Quelle méthode HTTP sert à lire des données, par exemple la liste du stock ?",
      choix: [
        "POST",
        "DELETE",
        "GET"
      ],
      bonne: 2,
      explication: "GET lit, POST envoie ou crée, PUT modifie, DELETE supprime. Le front fait <code>GET /api/stock</code> pour obtenir ton stock.",
      sec: 2 },
    { q: "Dans ce JSON, quel est le prix ? <code>{ \"card_name\": \"Dracaufeu\", \"price\": 245.0 }</code>",
      choix: [
        "Dracaufeu",
        "245.0",
        "card_name"
      ],
      bonne: 1,
      explication: "Un objet JSON est fait de paires « nom : valeur ». Le nom <code>price</code> a pour valeur <code>245.0</code>.",
      sec: 4 },
    { q: "Que fait cette requête SQL ? <code>SELECT card_name, price FROM sold_items WHERE card_name = 'Pikachu' ORDER BY sold_date DESC LIMIT 10;</code>",
      choix: [
        "Elle supprime les 10 plus vieilles ventes de Pikachu",
        "Elle donne le nom et le prix des 10 ventes de Pikachu les plus récentes",
        "Elle ajoute Pikachu à la table des ventes"
      ],
      bonne: 1,
      explication: "SELECT = choisir des colonnes, FROM = dans quelle table, WHERE = filtre, ORDER BY … DESC = du plus récent au plus ancien, LIMIT 10 = au maximum 10 lignes. Une requête SELECT ne modifie rien.",
      sec: 5 },
    { q: "Quelle est la différence entre un processus et un service ?",
      choix: [
        "Aucune, ce sont deux mots pour la même chose",
        "Un service est un processus que le système démarre tout seul et relance s'il plante",
        "Un processus tourne sur le Pi, un service sur Discord"
      ],
      bonne: 1,
      explication: "Tout programme en marche est un processus. Un service est un processus géré par le système (systemd sur le Pi) : démarré au boot, relancé en cas de plantage.",
      sec: 6 },
    { q: "Les fichiers du dossier <code>public/</code> peuvent contenir une clé eBay, puisqu'il faut être connecté pour utiliser le site.",
      vf: false,
      explication: "Tout ce qui est dans <code>public/</code> est envoyé tel quel au navigateur et peut être lu. Les clés restent côté serveur, dans <code>.env</code>.",
      sec: 9 }
  ],
  exercices: [
    { type: "commande",
      titre: "Lire une commande SSH",
      enonce: "<p>Que fait cette commande, tapée dans PowerShell sur ton PC ?</p><pre><code>ssh geekoclock@pokebot.local</code></pre><p>Et après la connexion, sur quelle machine s'exécute la commande <code>ls</code> que tu tapes ?</p>",
      solution: "<p>Elle ouvre un terminal sécurisé (chiffré) sur la machine <code>pokebot.local</code>, c'est-à-dire le Pi, en tant qu'utilisateur <code>geekoclock</code>. Une fois connecté, tout ce que tu tapes s'exécute <b>sur le Pi</b>, pas sur ton PC : <code>ls</code> liste donc les fichiers du Pi.</p>",
      sec: 7 },
    { type: "comportement",
      titre: "Une erreur 530",
      enonce: "<p>Tu ouvres <code>pokebot.geekoclock.fr</code> depuis ton téléphone en 4G et tu obtiens une page Cloudflare « erreur 530 ». Explique en deux phrases ce que ça veut dire, et pourquoi ce n'est probablement pas un bug dans <code>server.js</code>.</p>",
      indice: "<p>Regarde dans quelle famille est 530 (2xx, 4xx, 5xx) et qui répond : le Pi ou Cloudflare ?</p>",
      solution: "<p>Cloudflare est joignable et c'est lui qui répond, mais il n'arrive plus à joindre le serveur derrière lui. En pratique, le Pi est éteint, figé, ou le tunnel est coupé. Un bug de <code>server.js</code> donnerait plutôt une page qui s'affiche avec une erreur 500 : là, la demande n'arrive même pas jusqu'à PokéBot. Les chapitres 14 et 18 détaillent le diagnostic.</p>",
      sec: 9 },
    { type: "comportement",
      titre: "Front ou back ?",
      enonce: "<p>Classe ces fichiers en « front » (envoyé au navigateur) ou « back » (reste sur la machine du site) : <code>server.js</code>, <code>public/index.html</code>, <code>public/js/search.js</code>, <code>cote.js</code>, <code>public/css/app.css</code>, <code>.env</code>.</p>",
      solution: "<p><b>Front</b> : <code>public/index.html</code>, <code>public/js/search.js</code>, <code>public/css/app.css</code> (tout ce qui est dans <code>public/</code>).<br><b>Back</b> : <code>server.js</code>, <code>cote.js</code>, <code>.env</code>. Règle simple : ce qui est dans <code>public/</code> est lisible par le visiteur, le reste non.</p>" }
  ]
});
