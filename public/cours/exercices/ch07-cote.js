COURS.exercices({
  id: "cote",
  quiz: [
    { q: "Une carte « gradée », c'est…",
      choix: [
        "une carte notée sur 10 par un organisme (PSA, CGC…) puis scellée dans une coque",
        "une carte dont l'illustration brille",
        "une carte réimprimée pour un anniversaire"
      ],
      bonne: 0,
      explication: "Une carte non gradée se dit « raw » (brute). L'illustration qui brille, c'est une Holo ; la réimpression d'anniversaire, une Collection Classique.",
      sec: 0 },
    { q: "D'où viennent les prix utilisés par <code>cote.js</code> ?",
      choix: [
        "Des ventes réelles enregistrées par PokéBot lui-même dans <code>sold_items</code>",
        "Du site CardMarket, recopié chaque nuit",
        "D'une moyenne des sites de cotes existants"
      ],
      bonne: 0,
      explication: "PokéBot n'invente ni ne recopie aucun prix. CardMarket est affiché en comparaison seulement : pas de fallback CardMarket dans la cote (décision fixe).",
      sec: 1 },
    { q: "Pour <code>sameCard</code>, une vente de « Dracaufeu 6/108 » compte-t-elle pour la carte « Dracaufeu 6/165 » ?",
      choix: [
        "Oui, le numéro 6 est le même",
        "Non : si les deux ont un total, le total doit concorder aussi",
        "Oui, si le nom est le même"
      ],
      bonne: 1,
      explication: "6/165 et 6/108 sont deux séries différentes. Une cote fausse vient presque toujours d'une vente de la mauvaise carte qui s'est glissée dans la liste.",
      sec: 2 },
    { q: "Une vente titrée « Lot de 3 cartes Pikachu » est-elle utilisée pour la cote ?",
      choix: [
        "Oui, divisée par 3",
        "Non, <code>isUsableSale</code> l'écarte (motif <code>LOT_RE</code>)",
        "Oui, telle quelle"
      ],
      bonne: 1,
      explication: "Le prix d'un lot ne dit rien du prix d'une seule carte. Exception : une vente incluse à la main par l'admin (<code>manual = 1</code>) est gardée, la décision humaine l'emporte.",
      sec: 3 },
    { q: "Une Reverse et une Normale de la même carte sont mélangées dans le calcul de la cote principale.",
      vf: false,
      explication: "Chaque vente est rangée dans un segment (<code>segmentOf</code>) : <code>raw</code> pour la Normale en bon état, un segment par variante, un pour les abîmées, un par organisme et note pour les gradées.",
      sec: 4 },
    { q: "Pourquoi PokéBot retire-t-il des frais aux prix des ventes eBay, mais pas à ceux de Vinted ?",
      choix: [
        "Parce qu'eBay.fr inclut des frais de protection acheteur dans le prix affiché, alors que Vinted affiche le prix de l'article seul",
        "Parce qu'eBay est plus cher par principe",
        "Parce que Vinted ne publie pas ses prix"
      ],
      bonne: 0,
      explication: "<code>sellerPrice</code> ramène au prix vendeur. Exemple vérifié : 26,70 € affiché sur eBay redevient 25,00 € ; sur Vinted il reste 26,70 €. Un prix rond (,00 / ,50 / ,99…) est gardé tel quel.",
      sec: 5 },
    { q: "Ventes : 10 €, 11 €, 12 €, 12 € et 300 €. Pourquoi la médiane est-elle plus fiable que la moyenne ici ?",
      choix: [
        "La moyenne vaut 69 € à cause du 300 €, alors que la médiane reste à 12 €",
        "La médiane est toujours plus élevée",
        "La moyenne ne marche pas avec des centimes"
      ],
      bonne: 0,
      explication: "Une seule valeur extrême tire fortement la moyenne. La médiane est la valeur du milieu une fois les prix rangés : elle bouge à peine. Et en plus, <code>trimOutliers</code> écarte le 300 €.",
      sec: 6 },
    { q: "Dans quel ordre la période adaptative essaie-t-elle les durées ?",
      choix: [
        "90, 30, 14, 7 puis 3 jours",
        "3, 7, 14, 30 puis 90 jours : la plus récente qui contient assez de ventes",
        "Toujours 30 jours"
      ],
      bonne: 1,
      explication: "<code>ESTIMATE_WINDOWS = [3, 7, 14, 30, 90]</code>. Il faut 8 ventes sur 3 jours, 5 sur les autres périodes ; à 90 jours, la boucle s'arrête quoi qu'il arrive.",
      sec: 7 },
    { q: "Une annonce coûte 80 % de la cote (fiable). Quel verdict ?",
      choix: [
        "🟢 Bonne affaire",
        "🟡 Prix juste",
        "🔴 Trop cher"
      ],
      bonne: 0,
      explication: "Moins de 85 % : bonne affaire ; de 85 % à 115 % : prix juste ; plus de 115 % : trop cher. Avec moins de 5 ventes retenues : ⚪ Pas assez de ventes.",
      sec: 9 },
    { q: "Situation : une carte a 3 ventes à 10 €, 11 € et 12 € sur 7 jours. Peut-on afficher un verdict « bonne affaire » sur une annonce à 8 € ?",
      choix: [
        "Oui, 8 est sous 85 % de 11",
        "Non : avec moins de 5 ventes retenues, la cote est peu fiable et le verdict est « Pas assez de ventes »",
        "Oui, mais seulement sur Vinted"
      ],
      bonne: 1,
      explication: "Le verdict exige au moins 5 ventes retenues (<code>MIN_SALES</code>). Une conclusion sur 3 ventes serait trop fragile.",
      sec: 9 },
    { q: "Une carte n'a aucune vente mais beaucoup d'annonces eBay en cours. Le prix « indicatif » affiché remplace la cote dans les calculs comme si c'était une vraie cote.",
      vf: false,
      explication: "Le prix indicatif (médiane des prix demandés × un coefficient appris, ~0,5) est un ordre de grandeur, affiché à part. Son erreur médiane est de l'ordre de 49 %, contre 25 à 31 % pour une cote sur au moins 5 ventes.",
      sec: 10 }
  ],
  exercices: [
    { type: "code",
      titre: "Lire segmentOf",
      enonce: "<pre><code>function segmentOf(grade, condition = '', variant = 'Normale') {\n  if (!grade &amp;&amp; variant &amp;&amp; variant !== 'Normale') return variant;\n  if (!grade &amp;&amp; conditionGroup(condition) === 'low') return DAMAGED_SEGMENT;\n  if (!grade) return 'raw';\n  return grade.grade ? grade.grader + ' ' + grade.grade : grade.grader + ' (note ?)';\n}</code></pre><p>Dans quel segment va : (a) une Reverse non gradée ; (b) une Normale en état « Good » ; (c) une Normale Near Mint ; (d) une PSA 10 ?</p>",
      solution: "<p>(a) <code>Reverse</code> (première ligne : pas de note, variante autre que Normale). (b) le segment des abîmées (<code>DAMAGED_SEGMENT</code>), car « Good » fait partie des états bas. (c) <code>raw</code>, la cote principale. (d) <code>PSA 10</code> (organisme + note). Les lignes sont testées dans l'ordre : la première qui correspond décide.</p>",
      sec: 4 },
    { type: "commande",
      titre: "Calculer une cote à la main",
      enonce: "<p>Une carte Normale, française, non gradée, a eu ces ventes Vinted : il y a 1 jour 20 € ; il y a 2 jours 21 € et 22 € ; il y a 4 jours 22 € ; il y a 5 jours 23 € ; il y a 6 jours 24 € et 60 €.</p><ol><li>Quelle période est choisie ?</li><li>Le 60 € est-il gardé ?</li><li>Quelle est la cote, et est-elle fiable ?</li></ol>",
      indice: "<p>Sur 3 jours, combien de ventes ? Il en faut 8. Pour les aberrants : la tolérance vaut au moins 35 % de la médiane.</p>",
      solution: "<ol><li>3 jours : seulement 3 ventes (il en faut 8), on passe. 7 jours : 7 ventes, c'est assez. Période = <b>7 jours</b>.</li><li>Médiane de départ des 7 prix rangés (20, 21, 22, 22, 23, 24, 60) = 22 €. Le 60 € s'éloigne de 38 €, bien plus que la tolérance (au moins 35 % de 22 € ≈ 7,70 €) : il est <b>écarté</b>.</li><li>Il reste 20, 21, 22, 22, 23, 24 : médiane = (22 + 22) / 2 = <b>22 €</b>. 6 ventes retenues, donc au moins 5 : la cote est <b>fiable</b>.</li></ol><p>Résultat vérifié avec le vrai <code>computeCote</code> : <code>days: 7, count: 6, removed: 1, median: 22, reliable: true</code>.</p>",
      sec: 7 },
    { type: "commande",
      titre: "Prédire les verdicts",
      enonce: "<p>Avec la cote de 22 € de l'exercice précédent, quel verdict donne <code>verdictFor</code> pour une annonce à 17 €, à 24 € et à 26 € ?</p>",
      solution: "<ul><li>17 € : 17 / 22 ≈ 77 %, moins de 85 % → 🟢 <b>Bonne affaire</b>.</li><li>24 € : ≈ 109 %, entre 85 et 115 % → 🟡 <b>Prix juste</b>.</li><li>26 € : ≈ 118 %, plus de 115 % → 🔴 <b>Trop cher</b>.</li></ul><p>Résultats vérifiés avec le vrai code.</p>",
      sec: 9 },
    { type: "pratique",
      titre: "Enquêter sur une cote douteuse",
      enonce: "<p>La fiche d'une carte affiche une cote de 85 € alors que tu t'attendais à environ 15 €. Décris les étapes pour trouver la cause et la corriger depuis l'interface, sans toucher au code.</p>",
      solution: "<ol><li>Ouvrir la liste des ventes retenues sur la fiche (<code>toggleCoteSales</code>) et chercher l'intrus : lot, autre version, autre série, langue étrangère, gradée mal détectée.</li><li>Regarder la période (<code>days</code>) et le nombre de ventes : sur 1 ou 2 ventes, une seule erreur suffit à fausser la cote (et elle sera peut-être marquée « à vérifier »).</li><li>Retirer la vente fautive : elle est marquée <code>excluded = 1</code> (pas supprimée) et la cote est recalculée dans la minute.</li><li>Comparer au prix indicatif des annonces pour l'ordre de grandeur.</li></ol>" }
  ]
});
