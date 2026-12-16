COURS.exercices({
  id: "ebay",
  quiz: [
    { q: "Le serveur envoie <code>EBAY_CLIENT_SECRET</code> à chaque appel à l'API.",
      vf: false,
      explication: "Il l'échange d'abord contre un jeton OAuth temporaire (environ deux heures), gardé en mémoire et redemandé une minute avant l'expiration. Chaque appel porte ce jeton dans l'en-tête <code>Authorization: Bearer …</code>.",
      sec: 1 },
    { q: "Pourquoi toutes les tâches de fond passent-elles par la seule fonction <code>ebayBrowseGet</code> ?",
      choix: [
        "Pour avoir un seul endroit où compter les appels et refuser quand le quota est atteint",
        "Parce qu'eBay n'accepte qu'une fonction par programme",
        "Pour aller plus vite"
      ],
      bonne: 0,
      explication: "Elle vérifie <code>ebayBackgroundQuotaLeft()</code>, compte l'appel <i>avant</i> de le faire (<code>countEbayApiCall</code>), puis appelle eBay.",
      sec: 2 },
    { q: "Que montre l'API Browse d'eBay ?",
      choix: [
        "Les annonces en cours (et le détail d'une annonce précise)",
        "Toutes les ventes terminées des 90 derniers jours",
        "Les prix CardMarket"
      ],
      bonne: 0,
      explication: "<code>item_summary/search</code> cherche des annonces en cours, <code>item/{id}</code> lit une annonce précise. Les ventes passées (Marketplace Insights) sont réservées aux partenaires d'eBay.",
      sec: 3 },
    { q: "Comment PokéBot sait-il qu'une annonce eBay s'est vendue ?",
      choix: [
        "Il lit la page « Vendus » d'eBay chaque nuit",
        "Il relit plus tard l'annonce suivie avec <code>item/{id}</code> : si <code>estimatedSoldQuantity</code> est supérieur à 0, c'est une vente",
        "eBay lui envoie un e-mail"
      ],
      bonne: 1,
      explication: "C'est l'idée centrale du projet : construire soi-même l'historique en suivant les annonces (<code>tracked_listings</code>), puis les relire (détails au chapitre 10).",
      sec: 3 },
    { q: "À quelle heure de Paris le compteur du quota eBay repart-il à zéro ?",
      choix: [
        "À minuit",
        "Vers 9 h, car eBay compte en heure du Pacifique (Californie)",
        "À 4h30, au redémarrage du Pi"
      ],
      bonne: 1,
      explication: "Le code calcule la « journée eBay » dans le fuseau <code>America/Los_Angeles</code> depuis le 9 novembre 2026, et se recale toutes les 30 min sur le compteur officiel (<code>syncEbayQuota</code>).",
      sec: 4 },
    { q: "Pourquoi les tâches de fond s'arrêtent-elles à 4 950 appels alors qu'eBay en autorise 5 000 ?",
      choix: [
        "Pour garder une réserve de 50 appels aux Analyses que tu lances à la main",
        "Parce qu'eBay compte mal",
        "Par erreur, c'est un reste d'une ancienne version"
      ],
      bonne: 0,
      explication: "<code>EBAY_API_DAILY_CAP = 4950</code>, valeur confirmée le 16 décembre 2026. <code>searchEbayBrowse</code> (Analyse manuelle) n'est pas bloquée par ce plafond : c'est elle qui utilise la réserve.",
      sec: 4 },
    { q: "Une Analyse manuelle consomme 200 appels d'un coup. Que fait le rythme des relectures <code>ebay-checks</code> ?",
      choix: [
        "Il ne change pas",
        "Il ralentit tout seul, car <code>ebayCheckGapMs</code> recalcule le budget restant",
        "Il s'arrête jusqu'au lendemain"
      ],
      bonne: 1,
      explication: "<code>ebayCheckGapMs</code> divise le temps restant avant 9 h par le budget restant. Moins de budget = un écart plus grand entre deux relectures.",
      sec: 5 },
    { q: "À quoi sert la variable <code>_ebayBgBusy</code> ?",
      choix: [
        "C'est un verrou : une seule requête eBay de fond à la fois",
        "Elle compte les ventes",
        "Elle mémorise le jeton OAuth"
      ],
      bonne: 0,
      explication: "Comme un bâton de parole : <code>bgAcquire</code> le prend (ou passe son tour s'il est déjà pris), <code>bgRelease</code> le rend dès la réponse reçue. L'écriture en base se fait après, sans bloquer.",
      sec: 5 },
    { q: "Situation : tu lances 40 Analyses à la main dans la même journée. Que se passe-t-il pour les tâches de fond ?",
      choix: [
        "Rien, elles ont leur propre quota",
        "Elles ont moins de budget : leur compteur commun grimpe et elles ralentissent (ou s'arrêtent à 4 950)",
        "Le quota eBay augmente automatiquement"
      ],
      bonne: 1,
      explication: "Tous les appels comptent sur la même limite de 5 000 par jour. Les relectures recalculent leur rythme sur le budget restant (<code>ebayCheckGapMs</code>).",
      sec: 5 },
    { q: "Le Chromium qui ouvre la page « Vendus » d'eBay utilise un module « furtif » pour passer inaperçu.",
      vf: false,
      explication: "Le module <code>puppeteer-extra-plugin-stealth</code> a été retiré le 16 décembre 2026 (PR 31) pour respecter la règle « pas de navigateur maquillé ». C'est un Chromium ordinaire ; si eBay bloque, pause d'une heure et repli sur l'API Browse.",
      sec: 6 }
  ],
  exercices: [
    { type: "code",
      titre: "Retrouver le quota dans le code",
      enonce: "<p>Dans <code>server.js</code>, quel texte chercherais-tu pour trouver : (1) le plafond des tâches de fond ; (2) le fichier où le compteur est sauvegardé ; (3) la fonction qui se recale sur le compteur d'eBay ? Pourquoi le compteur n'est-il écrit que tous les 10 appels ?</p>",
      solution: "<ol><li><code>EBAY_API_DAILY_CAP</code> (vaut 4950).</li><li><code>EBAY_QUOTA_FILE</code>, qui pointe vers <code>ebay-quota.json</code>.</li><li><code>syncEbayQuota</code> (toutes les 30 min, via l'API Analytics qui ne consomme pas le quota Browse).</li></ol><p>Écrire à chaque appel userait et ralentirait la carte SD du Pi. Après un redémarrage, le compteur reprend donc à 10 appels près, puis se recale.</p>",
      sec: 4 },
    { type: "commande",
      titre: "Calculer le rythme des relectures",
      enonce: "<p>Il est 21 h à Paris. Les tâches ont déjà fait 3 150 appels aujourd'hui, et 600 appels sont réservés à <code>ebay-cards</code>, <code>ebay-series</code> et <code>ebay-sweep</code>. Toutes les combien de secondes <code>ebay-checks</code> relit-il une annonce ?</p>",
      indice: "<p>La journée eBay se termine vers 9 h à Paris. Budget = 4 950 − déjà faits − réservés. Écart = temps restant ÷ budget, mais jamais moins de 10 s.</p>",
      solution: "<p>De 21 h à 9 h, il reste 12 h = 43 200 s. Budget = 4 950 − 3 150 − 600 = 1 200 relectures. Écart = 43 200 / 1 200 = <b>36 s</b>. C'est plus que le minimum de 10 s, donc c'est ce rythme qui s'applique.</p>",
      sec: 5 },
    { type: "commande",
      titre: "Que se passe-t-il au plafond ?",
      enonce: "<p>Il est 8 h, les tâches de fond ont fait 4 950 appels. Que renvoie <code>ebayCheckGapMs()</code> ? Que se passe-t-il si une tâche appelle <code>ebayBrowseGet</code> ? Et si tu lances une Analyse à la main ?</p>",
      solution: "<p>Le budget est nul ou négatif : <code>ebayCheckGapMs</code> renvoie <code>Infinity</code>, les relectures attendent. <code>ebayBrowseGet</code> lève l'erreur « quota eBay du jour atteint » sans appeler eBay. Ton Analyse manuelle, elle, peut encore passer : <code>searchEbayBrowse</code> compte ses appels mais n'est pas bloquée par le plafond de 4 950 ; elle utilise la réserve de 50. Vers 9 h, la journée eBay repart à zéro.</p>" }
  ]
});
