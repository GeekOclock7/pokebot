COURS.exercices({
  id: "vinted-tcg",
  quiz: [
    { q: "Comment PokéBot lit-il les annonces Vinted ?",
      choix: [
        "Par l'API officielle de Vinted, avec une clé",
        "En demandant la page publique de recherche par une simple requête HTTP, et en extrayant les annonces du HTML",
        "En recevant les annonces par e-mail"
      ],
      bonne: 1,
      explication: "Vinted n'a pas d'API publique. C'est du scraping limité aux pages publiques, à faible rythme, sans contournement. Chromium ne sert plus que de repli.",
      sec: 0 },
    { q: "Pourquoi la requête HTTP passe-t-elle avant Chromium pour Vinted ?",
      choix: [
        "Parce qu'elle coûte quelques Mo de mémoire contre des centaines pour Chromium, et que Chromium ne recevait plus d'annonces sur le Pi",
        "Parce que Chromium est interdit par Vinted",
        "Parce que c'est plus joli"
      ],
      bonne: 0,
      explication: "Constat du 1er novembre 2026 : Chromium ne donnait plus aucune annonce sur le Pi, alors qu'une simple requête recevait la page complète.",
      sec: 0 },
    { q: "Le 9 décembre 2026, le journal affichait « 0 de la carte » à chaque recherche Vinted. Quelle était la cause ?",
      choix: [
        "Le quota Vinted était atteint",
        "Vinted avait retiré l'attribut <code>title</code> du lien : le texte de l'annonce n'était plus que dans le <code>alt</code> de la photo",
        "Le Pi était éteint"
      ],
      bonne: 1,
      explication: "Tous les titres lus étaient vides. Le correctif lit le <code>alt</code>. Un site lu sans API peut changer du jour au lendemain : c'est le prix de cette méthode.",
      sec: 0 },
    { q: "Le texte d'une annonce Vinted contient « 12,00 €, 13,40 € ». Quel prix PokéBot garde-t-il ?",
      choix: [
        "13,40 €, le prix avec la protection acheteur",
        "12,00 €, le prix de l'article (prix vendeur)",
        "La moyenne des deux"
      ],
      bonne: 1,
      explication: "La cote veut le prix vendeur (décision fixe). L'expression régulière prend le premier nombre suivi de « € ».",
      sec: 0 },
    { q: "Comment le code écarte-t-il une annonce italienne comme « Carta Pokémon Dracaufeu nuova spedizione » ?",
      choix: [
        "Il regarde le pays du vendeur dans son profil",
        "Il compte les petits mots de chaque langue présents dans le titre ; l'italien l'emporte, l'annonce est écartée",
        "Il ne l'écarte pas"
      ],
      bonne: 1,
      explication: "<code>LANG_WORDS</code> liste des mots courants par langue. Ici : carta, nuova, spedizione pour l'italien, aucun mot français. À égalité, le français est gardé.",
      sec: 0 },
    { q: "TCGdex demande une clé d'API et un compte payant.",
      vf: false,
      explication: "TCGdex est une base ouverte et gratuite, sans clé ni compte. Par politesse, le code fait une pause de 0,4 s entre deux séries lors de la mise à jour du catalogue.",
      sec: 1 },
    { q: "À quoi sert TCGdex dans PokéBot ?",
      choix: [
        "Au catalogue des cartes, aux images officielles, à savoir si une carte existe en français et à ses variantes",
        "À calculer la cote",
        "À envoyer les alertes"
      ],
      bonne: 0,
      explication: "C'est le référentiel : ~20 000 cartes dans <code>auto_series_cards</code>, l'image de référence pour la comparaison de photos, <code>existsInFrench</code>, <code>getCardVariants</code>.",
      sec: 1 },
    { q: "Pourquoi le code fabrique-t-il « SVP044 » pour la promo n° 44 de la série SVP, et pas « 044/225 » ?",
      choix: [
        "Parce que chez TCGdex les promos n'ont pas de total, et « 044/225 » désignerait une autre carte",
        "Pour économiser de la place",
        "Parce qu'eBay l'exige"
      ],
      bonne: 0,
      explication: "C'est le rôle de <code>catalogCardNumber</code>, piège signalé le 21 octobre 2026.",
      sec: 1 },
    { q: "Les prix CardMarket, lus via TCGdex, servent de solution de repli quand une carte n'a pas assez de ventes.",
      vf: false,
      explication: "Décision fixe : « pas de fallback CardMarket dans la cote ». Ce sont des moyennes toutes langues et tous états confondus, affichées en comparaison seulement.",
      sec: 2 }
  ],
  exercices: [
    { type: "commande",
      titre: "Extraire le prix et le nom",
      enonce: "<p>Le <code>alt</code> d'une photo Vinted contient :</p><pre><code>Pikachu 25/165 holo, marque : Pokémon, état : Très bon état, 8,50 €, 9,63 €</code></pre><p>Avec le code du chapitre (<code>match(/(\\d+(?:[.,]\\d+)?)\\s*€/)</code> puis <code>split(',')[0]</code>), quel prix et quel nom obtient-on ?</p>",
      indice: "<p>L'expression régulière s'arrête au <b>premier</b> nombre suivi de « € ». Les nombres « 25 » et « 165 » ne sont pas suivis de « € ».</p>",
      solution: "<p>Prix : <code>8,50</code> est le premier nombre suivi de « € » ; la virgule est remplacée par un point puis <code>parseFloat</code> donne <b>8.5</b>. Le 9,63 € (avec protection acheteur) est ignoré.<br>Nom : tout ce qui est avant la première virgule, soit <b>« Pikachu 25/165 holo »</b>.</p>",
      sec: 0 },
    { type: "comportement",
      titre: "Pourquoi couper la connexion en route ?",
      enonce: "<p><code>fetchVintedLd</code> coupe la connexion dès qu'il a reçu le bloc JSON-LD (vers 110 Ko) au lieu de télécharger toute la fiche (environ 420 Ko). Explique l'intérêt, en pensant au nombre de fiches relues chaque jour et à la machine.</p>",
      solution: "<p>Chaque fiche relue coûte près de 4 fois moins de données et de mémoire. Comme des milliers d'annonces Vinted sont suivies jusqu'à la vente, l'économie se cumule : moins de réseau, moins de mémoire occupée sur un Pi à 1 Go, et des relectures plus rapides. La limite de 2 Mo protège aussi d'une page anormalement grosse.</p>",
      sec: 0 },
    { type: "pratique",
      titre: "Classer les sources",
      enonce: "<p>Pour chaque source (eBay, Vinted, TCGdex, CardMarket), dis : comment PokéBot la lit, et si elle entre dans la cote. Essaie de remplir le tableau sans regarder le récapitulatif du chapitre.</p>",
      solution: "<table><tr><th>Source</th><th>Méthode</th><th>Dans la cote ?</th></tr><tr><td>eBay</td><td>API Browse officielle</td><td>oui</td></tr><tr><td>Vinted</td><td>pages publiques en HTTP, Chromium en secours</td><td>oui</td></tr><tr><td>TCGdex</td><td>API ouverte</td><td>non, c'est le référentiel (catalogue)</td></tr><tr><td>CardMarket</td><td>guide des prix republié par TCGdex</td><td>non, comparaison seulement</td></tr></table>" }
  ]
});
