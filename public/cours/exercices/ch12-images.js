COURS.exercices({
  id: "images",
  quiz: [
    { q: "À quoi est comparée la photo d'une annonce ?",
      choix: [
        "À la photo d'une autre annonce de la même carte",
        "À l'image officielle de la carte, récupérée chez TCGdex",
        "À une image dessinée par l'admin"
      ],
      bonne: 1,
      explication: "La référence vient de TCGdex (<code>getCardImageUrl</code>, en haute définition). Pour eBay, le code demande la photo en 500 pixels.",
      sec: 0 },
    { q: "Pourquoi la première méthode, à base de hash et de couleurs moyennes, a-t-elle été abandonnée ?",
      choix: [
        "Elle donnait 56 à 73 % pour tout, bonnes et mauvaises annonces confondues, car les cartes sont rarement cadrées comme l'image officielle",
        "Elle était trop lente",
        "Elle demandait une connexion à Google"
      ],
      bonne: 0,
      explication: "Carte penchée, dans une pochette, un doigt dessus : comparer « pixel par pixel » échoue dès que le cadrage change.",
      sec: 1 },
    { q: "Dans la méthode ORB, qu'est-ce qu'un « inlier » ?",
      choix: [
        "Un pixel de la photo",
        "Un point apparié qui respecte la transformation géométrique commune (l'homographie) trouvée par RANSAC",
        "Une photo bien cadrée"
      ],
      bonne: 1,
      explication: "Si c'est la même carte, les points appariés sont « tous décalés de la même façon ». Deux cartes différentes ne donnent que des coïncidences isolées. On compte les inliers pour faire le score.",
      sec: 2 },
    { q: "Combien d'inliers faut-il sur la zone de l'illustration pour atteindre 100 % ?",
      choix: [
        "10",
        "30",
        "60"
      ],
      bonne: 1,
      explication: "<code>FULL_SCORE_INLIERS = 30</code> pour l'illustration ; 60 pour la carte entière, car le cadre et les textes sont en partie communs à toutes les cartes d'une série.",
      sec: 2 },
    { q: "Un score <code>null</code> veut dire que les deux photos ne se ressemblent pas du tout.",
      vf: false,
      explication: "<code>null</code> veut dire « comparaison impossible » (image illisible, trop petite, absente). Dans <code>saleRejectReason</code>, un <code>null</code> n'écarte jamais une vente (sauf le cas strict des titres Vinted sans numéro).",
      sec: 2 },
    { q: "Pourquoi les images sont-elles téléchargées avec <code>maxRedirects: 0</code> ?",
      choix: [
        "Pour aller plus vite",
        "Pour qu'une adresse d'image ne puisse pas rediriger le serveur vers une adresse interne du réseau (attaque SSRF)",
        "Parce que TCGdex l'exige"
      ],
      bonne: 1,
      explication: "Sans cela, une image publique pourrait faire lire au serveur une adresse que les visiteurs ne doivent pas voir.",
      sec: 3 },
    { q: "Pourquoi la comparaison tourne-t-elle dans un worker thread ?",
      choix: [
        "Parce que le calcul d'OpenCV est synchrone : dans le fil principal, il figeait tout le site 1 à 1,7 s à chaque comparaison",
        "Parce qu'OpenCV ne marche pas dans Node",
        "Pour que le résultat soit plus précis"
      ],
      bonne: 0,
      explication: "Le deuxième cuisinier dans une autre cuisine. Les scores sont identiques avec ou sans worker : seul l'endroit du calcul change.",
      sec: 4 },
    { q: "Pourquoi le worker est-il arrêté après 3 minutes sans comparaison ?",
      choix: [
        "Pour libérer les ~100 Mo qu'OpenCV garde, qui poussaient le reste vers la mémoire d'échange sur la carte SD",
        "Parce que Discord le demande",
        "Pour remettre le quota à zéro"
      ],
      bonne: 0,
      explication: "<code>WORKER_IDLE_MS</code>, constat du 6 décembre 2026. Il est relancé à la comparaison suivante.",
      sec: 4 },
    { q: "Pourquoi le seuil de rejet d'une vente n'est-il que de 30 % ?",
      choix: [
        "Parce qu'une bonne carte en toploader ou mal cadrée peut descendre vers 45 % : mieux vaut laisser passer un doute que perdre de vraies ventes",
        "Parce qu'OpenCV ne dépasse jamais 30 %",
        "C'est une erreur à corriger"
      ],
      bonne: 0,
      explication: "Les mauvaises cartes tombent vers 0-30 %. Le seuil de 50 % ne sert qu'au texte « Même visuel » des alertes Discord ; 60 % est exigé dans le cas strict.",
      sec: 5 }
  ],
  exercices: [
    { type: "commande",
      titre: "Calculer un score",
      enonce: "<p>Pour une annonce, le code trouve 24 inliers sur la carte entière et 18 sur la zone de l'illustration. Quel score obtient-on ? La vente passe-t-elle le contrôle à 30 % ? L'alerte Discord dira-t-elle « Même visuel » ?</p>",
      indice: "<p>Carte entière : inliers × 100 / 60. Illustration : inliers × 100 / 30. On garde le meilleur, plafonné à 100.</p>",
      solution: "<p>Carte entière : 24 × 100 / 60 = 40 %. Illustration : 18 × 100 / 30 = 60 %. Score = le meilleur des deux = <b>60 %</b>. C'est au-dessus de 30 %, la vente passe le contrôle photo. Et au-dessus de 50 %, l'alerte affiche « Même visuel que la référence (~60 %) ».</p>",
      sec: 2 },
    { type: "code",
      titre: "Retrouver les réglages",
      enonce: "<p>Dans quel fichier et sous quels noms trouves-tu : la taille de travail des images ; le nombre maximal de points-clés ; le seuil de rejet des ventes ; le délai d'inactivité du worker ?</p>",
      solution: "<ul><li>Taille de travail : <code>MAX_SIDE = 600</code> dans <code>image-match.js</code>.</li><li>Points-clés : <code>ORB_FEATURES = 1500</code>, même fichier.</li><li>Seuil de rejet : <code>PHOTO_MIN_SIMILARITY</code> (30 %), utilisé par <code>saleRejectReason</code> dans <code>server.js</code>.</li><li>Inactivité : <code>WORKER_IDLE_MS</code> (3 min), dans <code>image-match.js</code>.</li></ul>",
      sec: 2 },
    { type: "comportement",
      titre: "La bonne carte à 0 %",
      enonce: "<p>Une vente de Dracaufeu 4/102 réimpression « 30 ans », titrée « Dracaufeu 4/102 30 ans FR », obtient 7 % de ressemblance. Prix : proche de la cote. Est-elle écartée ? Explique pourquoi.</p>",
      solution: "<p>Non. Les réimpressions 30 ans donnent 7-8 % même pour la bonne carte (passation du 15/12). Depuis le 22 novembre 2026, si le titre contient le numéro complet exact (ici « 4/102 ») et que le prix n'est pas anormalement bas (pas moins de 40 % de la cote, <code>suspiciouslyCheap</code>), la photo seule n'écarte plus la vente. La photo est un indice parmi d'autres, pas un juge.</p>",
      sec: 6 }
  ]
});
