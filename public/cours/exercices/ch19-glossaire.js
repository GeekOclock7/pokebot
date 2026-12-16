COURS.exercices({
  id: "glossaire",
  quiz: [
    { q: "Révision : que veut dire « localhost » ?",
      choix: [
        "« Cette machine-ci »",
        "Le serveur de Cloudflare",
        "L'adresse publique du site"
      ],
      bonne: 0,
      explication: "<code>http://127.0.0.1:3333</code> ouvre le site depuis la machine qui l'héberge, sans passer par le réseau (chapitre 1).",
      sec: 0 },
    { q: "Révision : un middleware, c'est…",
      choix: [
        "une fonction placée avant la route, qui peut modifier, refuser ou passer la demande",
        "un fichier de la base de données",
        "un service systemd"
      ],
      bonne: 0,
      explication: "Exemple : <code>requireAdmin</code>, qui refuse la demande si tu n'es pas administrateur (chapitres 3 et 6).",
      sec: 1 },
    { q: "Révision : une transaction en base de données…",
      choix: [
        "garde tout ou rien : si une étape échoue, toutes les écritures sont annulées",
        "est une vente enregistrée",
        "est un paiement eBay"
      ],
      bonne: 0,
      explication: "<code>BEGIN</code>, puis <code>COMMIT</code> si tout va bien, <code>ROLLBACK</code> sinon (chapitre 4).",
      sec: 2 },
    { q: "Révision : la médiane de 3 €, 5 €, 6 €, 8 € et 50 € vaut…",
      choix: [
        "14,40 €",
        "6 €",
        "50 €"
      ],
      bonne: 1,
      explication: "C'est la valeur du milieu une fois les prix rangés. 14,40 € serait la moyenne, tirée vers le haut par le 50 € (chapitre 7).",
      sec: 2 },
    { q: "Révision : le scraping, c'est lire les pages d'un site par son API officielle.",
      vf: false,
      explication: "Le scraping, c'est lire automatiquement les pages faites pour les humains et en extraire les informations, comme PokéBot le fait pour Vinted, qui n'a pas d'API publique (chapitre 9).",
      sec: 2 },
    { q: "Révision : un point de montage est…",
      choix: [
        "le dossier où apparaît le contenu d'une clé USB sous Linux",
        "l'endroit où on visse le Pi",
        "un commit important"
      ],
      bonne: 0,
      explication: "Pour PokéBot : <code>/mnt/pokebot-sauvegardes</code>. Si la clé n'est pas montée, le dossier est sur la carte SD (chapitre 15).",
      sec: 3 },
    { q: "Révision : un code de sortie 0, c'est…",
      choix: [
        "« tout va bien »",
        "« relance-moi »",
        "« erreur grave »"
      ],
      bonne: 0,
      explication: "Pour PokéBot, 75 = « relance-moi » (bouton Redémarrer). Tout code différent de 0 fait relancer le service par systemd ou le superviseur (chapitres 13 et 17).",
      sec: 4 },
    { q: "Révision : <code>node --check fichier.js</code>…",
      choix: [
        "lance le fichier",
        "vérifie la syntaxe du fichier sans l'exécuter",
        "met le fichier à jour depuis GitHub"
      ],
      bonne: 1,
      explication: "<code>mettre-a-jour.sh</code> l'utilise sur chaque fichier et revient en arrière tout seul en cas d'erreur (chapitre 16).",
      sec: 5 },
    { q: "Révision : un timer systemd décrit…",
      choix: [
        "quoi lancer et comment le surveiller",
        "quand lancer un service (par exemple chaque jour à 5h30)",
        "la mémoire maximale"
      ],
      bonne: 1,
      explication: "Le service décrit quoi lancer ; le timer décrit quand (chapitre 13).",
      sec: 7 },
    { q: "Révision : une carte « raw » est…",
      choix: [
        "une carte abîmée",
        "une carte brute, non gradée",
        "une carte japonaise"
      ],
      bonne: 1,
      explication: "La cote principale (segment <code>raw</code>) concerne la version Normale, non gradée, en bon état (chapitre 7).",
      sec: 7 }
  ],
  exercices: [
    { type: "pratique",
      titre: "Expliquer avec tes mots",
      enonce: "<p>Sans regarder le glossaire, explique chacun de ces mots en une phrase, avec un exemple tiré de PokéBot : <b>port</b>, <b>jeton</b>, <b>quota</b>, <b>tunnel</b>, <b>WAL</b>, <b>pull request</b>. Puis compare avec le glossaire.</p>",
      solution: "<ul><li><b>Port</b> : le numéro de porte d'un programme sur une machine ; PokéBot écoute sur le 3333.</li><li><b>Jeton</b> : un laissez-passer numérique ; le jeton OAuth eBay (2 h), ou <code>DISCORD_TOKEN</code>, le « mot de passe » du bot.</li><li><b>Quota</b> : le nombre d'appels autorisés par jour ; 5 000 pour l'API Browse d'eBay.</li><li><b>Tunnel</b> : la connexion ouverte par <code>cloudflared</code> vers Cloudflare, où passent les visites, sans port ouvert sur la box.</li><li><b>WAL</b> : le mode de SQLite où les dernières écritures sont dans <code>prices.db-wal</code> avant d'être reversées dans la base.</li><li><b>Pull request</b> : la demande de fusionner une branche dans <code>main</code>, que tu relis avant d'accepter.</li></ul><p>Si une définition t'a résisté, le glossaire donne le chapitre où la retrouver.</p>" },
    { type: "comportement",
      titre: "Relier les mots qui vont ensemble",
      enonce: "<p>Associe chaque mot de gauche à celui de droite qui joue le même rôle sur l'autre machine ou dans l'autre outil :</p><table><tr><th>Pi / Linux</th><th>PC / Windows</th></tr><tr><td>1. systemd</td><td>A. winget</td></tr><tr><td>2. apt</td><td>B. PowerShell</td></tr><tr><td>3. bash</td><td>C. tâche planifiée « PokeBot - sauvegarde »</td></tr><tr><td>4. timer de 5h30</td><td>D. superviseur.js lancé par une tâche planifiée</td></tr></table>",
      solution: "<p>1 → D (systemd est remplacé par le superviseur), 2 → A (installateurs de logiciels), 3 → B (terminaux), 4 → C (la sauvegarde quotidienne à 5h30). Le chapitre 17 donne le tableau complet.</p>" }
  ]
});
