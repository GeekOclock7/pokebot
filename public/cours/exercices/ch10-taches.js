COURS.exercices({
  id: "taches",
  quiz: [
    { q: "Que fait <code>setInterval(fonction, 30000)</code> ?",
      choix: [
        "Elle appelle la fonction une seule fois, dans 30 secondes",
        "Elle appelle la fonction toutes les 30 secondes",
        "Elle arrête la fonction après 30 secondes"
      ],
      bonne: 1,
      explication: "Le délai est en millisecondes : 30 000 ms = 30 s. C'est ainsi que <code>vinted-sales</code> vérifie une annonce toutes les 30 s.",
      sec: 0 },
    { q: "Pourquoi chaque tâche fait-elle une petite unité de travail puis rend la main, au lieu d'une grande boucle ?",
      choix: [
        "Parce que sur un Pi à 1 Go, mille petits gestes espacés valent mieux qu'une rafale",
        "Parce que JavaScript n'accepte pas les boucles",
        "Pour que le code soit plus court"
      ],
      bonne: 0,
      explication: "C'est une règle du projet (CLAUDE.md). Une grande boucle monopoliserait le seul fil de Node et la mémoire du Pi.",
      sec: 0 },
    { q: "Que fait <code>healthTask(clé, fonction)</code> ?",
      choix: [
        "Elle change ce que fait la tâche pour la rendre plus rapide",
        "Elle enveloppe la tâche pour noter ses passages, sa durée et ses erreurs, affichés dans Santé des tâches",
        "Elle redémarre le Pi"
      ],
      bonne: 1,
      explication: "Elle ne change pas le travail de la tâche. Elle note aussi de ne plus rien démarrer quand un arrêt est en cours (<code>_shutdownPhase</code>).",
      sec: 1 },
    { q: "Aucune tâche eBay n'a abouti depuis 15 minutes alors qu'il reste du quota. Que fait le chien de garde ?",
      choix: [
        "Il envoie un e-mail",
        "Il arrête volontairement le serveur (<code>process.exit(1)</code>) pour que le service le relance",
        "Rien, il attend"
      ],
      bonne: 1,
      explication: "Le serveur se considère bloqué. systemd (Pi) ou la tâche planifiée (PC) le relance aussitôt.",
      sec: 1 },
    { q: "Quel statut prend une annonce eBay qui renvoie une erreur 404 lors d'une relecture ?",
      choix: [
        "sold",
        "gone",
        "expired"
      ],
      bonne: 1,
      explication: "404 = annonce supprimée, statut « gone », ignorée. « expired » concerne les annonces suivies depuis plus de 60 jours.",
      sec: 3 },
    { q: "Pourquoi le balayage attend-il une confirmation avant de relire une annonce « disparue » ?",
      choix: [
        "Parce que 69 % des « disparues » réapparaissaient au balayage suivant : sans confirmation, les deux tiers des lectures étaient gaspillées",
        "Parce qu'eBay interdit de relire une annonce le même jour",
        "Pour laisser au vendeur le temps de l'expédier"
      ],
      bonne: 0,
      explication: "Une disparue n'est relue que si le balayage suivant confirme (<code>sweep_miss &gt;= 2</code>) ou au bout de 30 h. Logique générale : trier d'abord (200 annonces par appel), lire ensuite (1 appel par annonce).",
      sec: 3 },
    { q: "Pourquoi le lien d'une vente partielle eBay est-il suffixé de <code>#v</code> suivi de la quantité ?",
      choix: [
        "Pour que le lien soit plus joli",
        "Parce que <code>sold_items</code> exige un lien unique : le suffixe garde une ligne par exemplaire vendu",
        "Pour indiquer la version de la carte"
      ],
      bonne: 1,
      explication: "Sans le suffixe, le deuxième exemplaire vendu de la même annonce serait ignoré par <code>INSERT OR IGNORE</code> à cause de <code>UNIQUE(link)</code>.",
      sec: 3 },
    { q: "Une vente détectée mais écartée par un contrôle (photo trop différente, par exemple) est supprimée de la base.",
      vf: false,
      explication: "Elle reste avec le statut <code>rejected</code> et sa raison, visible dans Veille &gt; Ventes détectées, où tu peux la réintégrer (« Inclure »).",
      sec: 4 },
    { q: "Une enchère n'est plus rendue par eBay, et le dernier prix vu date de 10 h avant la fin. Que se passe-t-il ?",
      choix: [
        "La vente est enregistrée au dernier prix vu",
        "La vente est écartée avec la raison « prix final non confirmé »",
        "L'enchère est relue jusqu'à ce qu'eBay réponde"
      ],
      bonne: 1,
      explication: "Une enchère monte surtout à la fin : un prix vu plus de 6 h avant (<code>AUCTION_STALE_HOURS</code>) n'est pas le prix de vente. Règle en place depuis le 5 décembre 2026.",
      sec: 4 },
    { q: "Situation : une vente détectée a une photo à 12 % de ressemblance, mais son titre contient le numéro complet exact de la carte et son prix est proche de la cote. Est-elle écartée ?",
      choix: [
        "Oui, 12 % est sous le seuil de 30 %",
        "Non : le numéro complet exact dans le titre l'emporte sur la photo seule, sauf prix anormalement bas",
        "Oui, toujours"
      ],
      bonne: 1,
      explication: "Cartes alternatives, dorées et réimpressions donnent de faibles scores pour la bonne carte. La photo est un indice, pas un juge (chapitres 10 et 12).",
      sec: 4 },
    { q: "Une annonce Vinted devient « achat impossible », sans badge « Vendu ». Que fait PokéBot ?",
      choix: [
        "Il l'enregistre tout de suite comme vendue",
        "Il la passe en « maybe-sold » et ne la compte vendue que si c'est encore vrai 24 h plus tard",
        "Il la supprime"
      ],
      bonne: 1,
      explication: "La règle des 24 h évite de compter une annonce simplement mise en pause ou réservée.",
      sec: 5 }
  ],
  exercices: [
    { type: "commande",
      titre: "Lire la page Santé",
      enonce: "<p>Dans Réglages &gt; Santé des tâches, tu vois : <code>ebay-checks</code> en « pause », <code>vinted-sales</code> en « ok », <code>catalogue</code> « bloquée ». Que veut dire chaque statut, et lequel mérite que tu agisses ?</p>",
      solution: "<ul><li><code>ebay-checks</code> « pause » : normal si le quota eBay du jour est atteint (ou les séries en pause). Ça repart vers 9 h.</li><li><code>vinted-sales</code> « ok » : tout va bien.</li><li><code>catalogue</code> « bloquée » : un passage dure depuis plus de 30 min. C'est celle qui mérite d'être regardée : ouvre le journal (Réglages &gt; Serveur) pour voir son dernier message ou son erreur (TCGdex injoignable, par exemple).</li></ul>",
      sec: 1 },
    { type: "comportement",
      titre: "Suivre une annonce jusqu'à la cote",
      enonce: "<p>Une annonce « Achat immédiat » de Lucario 125/197 est trouvée par <code>ebay-series</code>. Trois jours plus tard, elle n'apparaît plus au balayage, puis toujours pas au suivant. Décris toutes les étapes jusqu'à ce que son prix compte dans la cote, en nommant les tables et les fonctions.</p>",
      solution: "<ol><li><code>ebay-series</code> l'enregistre via <code>upsertListing</code> dans <code>tracked_listings</code>, statut <code>active</code>.</li><li><code>ebay-sweep</code> ne la voit plus : elle est marquée <code>gone_suspect</code>. Le balayage suivant confirme (<code>sweep_miss &gt;= 2</code>).</li><li><code>checkNextEbaySale</code> la relit avec <code>item/{id}</code> ; <code>applyFixedPriceState</code> voit qu'elle est épuisée avec une quantité vendue supérieure à 0 : c'est une vente.</li><li><code>recordListingSale</code> appelle <code>saleRejectReason</code> (gradée, langue, numéro, photo…). Si tout va bien, statut <code>sold</code> et insertion dans <code>sold_items</code> (source <code>ebay-achat</code>).</li><li>Le cache est invalidé et la carte est recalculée dans <code>card_cotes</code> au prochain passage (toutes les 30 s).</li></ol>",
      sec: 3 },
    { type: "pratique",
      titre: "Où vérifier une vente écartée ?",
      enonce: "<p>Tu sais qu'un Mew a été vendu sur Vinted, mais il n'apparaît pas dans la cote. Où regardes-tu dans l'interface, quelles raisons peux-tu y trouver, et comment le faire compter si le contrôle s'est trompé ?</p>",
      solution: "<p>Dans Veille &gt; Ventes détectées. Les ventes écartées portent leur raison : carte gradée, langue étrangère, photo trop différente, numéro qui ne correspond pas, prix final non confirmé… Si le contrôle s'est trompé, le bouton « Inclure » la réintègre (elle passe en <code>manual = 1</code>, ce qui l'emporte sur les contrôles automatiques).</p>" }
  ]
});
