COURS.exercices({
  id: "front",
  quiz: [
    { q: "Lequel des trois langages du navigateur décide des couleurs et des tailles ?",
      choix: [
        "HTML",
        "CSS",
        "JavaScript"
      ],
      bonne: 1,
      explication: "HTML = la structure (les murs), CSS = l'apparence (la peinture), JavaScript = le comportement (l'électricité). Dans PokéBot, le CSS est dans <code>public/css/app.css</code> et <code>mobile.css</code>.",
      sec: 0 },
    { q: "PokéBot utilise le framework React pour construire son interface.",
      vf: false,
      explication: "Aucun framework : c'est du JavaScript « natif », envoyé tel quel au navigateur, sans étape de compilation.",
      sec: 0 },
    { q: "Pourquoi <code>common.js</code> est-il chargé en premier dans <code>index.html</code> ?",
      choix: [
        "Parce qu'il est le plus petit",
        "Parce qu'il définit les outils partagés (comme <code>escHtml</code>) dont les autres fichiers ont besoin",
        "Parce que c'est l'ordre alphabétique"
      ],
      bonne: 1,
      explication: "Les scripts partagent le même espace de noms et s'exécutent dans l'ordre. <code>nav.js</code>, lui, vient en dernier parce qu'il enveloppe des fonctions des autres fichiers.",
      sec: 1 },
    { q: "Tu cliques pour la deuxième fois sur l'onglet Cotes. Les données sont-elles rechargées depuis le serveur ?",
      choix: [
        "Oui, à chaque clic",
        "Non : <code>_tabLoaded</code> retient que l'onglet est déjà chargé (chargement paresseux)",
        "Non, elles ne sont jamais chargées"
      ],
      bonne: 1,
      explication: "La première ouverture lance le chargement, les suivantes non. Cela évite de tout charger au démarrage et ménage le Pi.",
      sec: 2 },
    { q: "Dans <code>fetch('/api/stock', { credentials: 'include' })</code>, que fait <code>credentials: 'include'</code> ?",
      choix: [
        "Il envoie le cookie de connexion avec la demande",
        "Il chiffre la demande",
        "Il inclut tout le stock dans la demande"
      ],
      bonne: 0,
      explication: "Sans le cookie de session, le serveur répondrait « Non connecté » (chapitre 6).",
      sec: 4 },
    { q: "Pourquoi faut-il passer un titre d'annonce eBay par <code>escHtml</code> avant de l'afficher avec <code>innerHTML</code> ?",
      choix: [
        "Pour le traduire en français",
        "Parce qu'il est écrit par un inconnu et pourrait contenir du HTML ou un script que le navigateur exécuterait",
        "Pour qu'il prenne moins de place"
      ],
      bonne: 1,
      explication: "<code>escHtml</code> transforme <code>&lt;</code> en <code>&amp;lt;</code> et ainsi de suite : le texte s'affiche tel quel au lieu d'être interprété. C'est la protection contre le XSS (chapitre 6).",
      sec: 4 },
    { q: "Situation : tu écris du code qui affiche le titre d'une annonce avec <code>innerHTML</code>. Un vendeur a mis <code>&lt;script&gt;…&lt;/script&gt;</code> dans son titre. Que dois-tu faire ?",
      choix: [
        "Rien, le navigateur ignore les scripts dans les titres",
        "Passer le titre par <code>escHtml</code> avant de l'afficher",
        "Afficher le titre en majuscules"
      ],
      bonne: 1,
      explication: "Sans échappement, le script s'exécuterait dans ton navigateur, connecté en admin (XSS). <code>escHtml</code> transforme les chevrons en texte inoffensif (chapitres 5 et 6).",
      sec: 4 },
    { q: "Dans <code>app.css</code>, la variable <code>--fire</code> est…",
      choix: [
        "rouge, comme son nom l'indique",
        "bleue : c'est un reste de l'ancien style redéfini lors de la refonte du 19 octobre 2026",
        "orange"
      ],
      bonne: 1,
      explication: "La refonte a redéfini les anciennes variables plutôt que tout réécrire : les noms ne correspondent plus toujours à la couleur. <code>--fire</code> est l'accent bleu.",
      sec: 5 },
    { q: "Tu passes ton PC en thème sombre. Ton téléphone passe aussi en sombre.",
      vf: false,
      explication: "Le thème est rangé dans le <code>localStorage</code> de chaque navigateur (clé <code>pb-theme</code>), pas sur le serveur. Chaque appareil garde le sien.",
      sec: 6 },
    { q: "Comment le serveur force-t-il le navigateur à recharger un fichier JavaScript modifié ?",
      choix: [
        "Il remplace automatiquement le <code>?v=…</code> de son adresse par une empreinte (hash) du contenu",
        "Il faut changer le numéro <code>?v=</code> à la main à chaque modification",
        "Il désactive le cache pour tous les fichiers"
      ],
      bonne: 0,
      explication: "Depuis le 9 décembre 2026, <code>versionedIndexHtml</code> calcule une empreinte par fichier : un fichier modifié a une nouvelle adresse, donc le navigateur le recharge. Les numéros écrits à la main ne servent plus.",
      sec: 6 }
  ],
  exercices: [
    { type: "code",
      titre: "Trouver le code d'un onglet",
      enonce: "<p>Tu veux modifier ce qui s'affiche dans l'onglet « Mes ventes ». Quel fichier ouvres-tu ? Même question pour « Radar restock » et « Calculateur de lot ». Comment l'aurais-tu trouvé sans le tableau du chapitre ?</p>",
      solution: "<p>« Mes ventes » : <code>public/js/ventes.js</code>. « Radar restock » : <code>public/js/radar.js</code>. « Calculateur de lot » : <code>public/js/lot.js</code>.</p><p>Méthode : repère le nom de l'onglet dans <code>index.html</code> ou <code>nav.js</code>, puis ouvre le fichier du même nom. Chaque fichier commence par un commentaire qui dit son rôle.</p>",
      sec: 3 },
    { type: "comportement",
      titre: "Une modification invisible",
      enonce: "<p>Une PR qui change <code>public/js/stock.js</code> vient d'être fusionnée et le serveur a été mis à jour. Sur ton PC, l'onglet Mon stock a toujours l'ancien comportement. Donne, dans l'ordre, les deux vérifications à faire.</p>",
      solution: "<ol><li>Recharger la page en forçant (Ctrl+F5 sur PC) : le navigateur utilisait peut-être une ancienne copie en cache.</li><li>Si ça ne suffit pas, vérifier que le serveur a bien redémarré sur le dernier code (chapitre 16). Comme le <code>?v=</code> est calculé à partir du contenu, un serveur à jour donne forcément une nouvelle adresse au fichier modifié.</li></ol>",
      sec: 6 },
    { type: "commande",
      titre: "Prédire l'affichage d'escHtml",
      enonce: "<p>Un vendeur Vinted a nommé son annonce : <code>Pikachu &lt;b&gt;RARE&lt;/b&gt;</code>. Que donne <code>escHtml</code> sur ce texte, et qu'est-ce que tu vois à l'écran ? Que verrais-tu sans <code>escHtml</code> ?</p>",
      solution: "<p><code>escHtml</code> renvoie <code>Pikachu &amp;lt;b&amp;gt;RARE&amp;lt;/b&amp;gt;</code>. À l'écran, tu vois le texte exact avec les chevrons : <code>Pikachu &lt;b&gt;RARE&lt;/b&gt;</code>. Sans <code>escHtml</code>, le navigateur interpréterait la balise et afficherait « RARE » en gras. Ici c'est inoffensif, mais avec une balise <code>&lt;script&gt;</code> ce serait du code exécuté chez toi.</p>" }
  ]
});
