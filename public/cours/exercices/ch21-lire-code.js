COURS.exercices({
  id: "lire-code",
  quiz: [
    { q: "Une liste vaut <code>[3, 7, 14]</code>. Que vaut <code>liste[0]</code> ?",
      choix: [
        "3",
        "7",
        "14"
      ],
      bonne: 0,
      explication: "On compte à partir de 0 : <code>liste[0]</code> est le premier élément.",
      sec: 0 },
    { q: "Dans <code>(req, res) =&gt; { … }</code>, que représente <code>req</code> ?",
      choix: [
        "La réponse à envoyer",
        "La demande reçue du navigateur",
        "Une requête SQL"
      ],
      bonne: 1,
      explication: "<code>req</code> = request (la demande), <code>res</code> = response (la réponse à construire).",
      sec: 2 },
    { q: "Dans <code>const PORT = process.env.PORT || 3333;</code>, que fait <code>||</code> ?",
      choix: [
        "Il choisit le réglage de la machine, ou 3333 s'il n'existe pas",
        "Il additionne les deux valeurs",
        "Il compare les deux valeurs"
      ],
      bonne: 0,
      explication: "<code>||</code> se lit « ou sinon » : si le premier est vide, on prend le second.",
      sec: 3 },
    { q: "Que fait <code>obj?.champ</code> si <code>obj</code> n'existe pas ?",
      choix: [
        "Il plante avec une erreur",
        "Il renvoie « rien » sans erreur",
        "Il crée l'objet"
      ],
      bonne: 1,
      explication: "C'est un accès prudent : <code>req.session?.userId</code> évite une erreur quand il n'y a pas de session.",
      sec: 3 },
    { q: "Que renvoie <code>ventes.filter(s =&gt; s.price &gt; 10)</code> ?",
      choix: [
        "Toutes les ventes, triées",
        "Seulement les ventes dont le prix dépasse 10",
        "Le nombre de ventes"
      ],
      bonne: 1,
      explication: "<code>filter</code> garde les éléments pour lesquels la mini-fonction donne vrai.",
      sec: 4 },
    { q: "Que fait <code>await</code> dans <code>const lignes = await dbAll('SELECT …');</code> ?",
      choix: [
        "Il attend le résultat de la base avant de passer à la ligne suivante",
        "Il annule la requête",
        "Il rend la requête plus rapide"
      ],
      bonne: 0,
      explication: "<code>await</code> ne s'écrit que dans une fonction <code>async</code> (chapitre 3).",
      sec: 5 },
    { q: "Dans un bloc <code>try … catch (e)</code>, quand le code du <code>catch</code> s'exécute-t-il ?",
      choix: [
        "Toujours",
        "Seulement si une erreur est arrivée dans le <code>try</code>",
        "Jamais, c'est un commentaire"
      ],
      bonne: 1,
      explication: "C'est ainsi que <code>withDbTransaction</code> fait son <code>ROLLBACK</code> en cas d'erreur (chapitre 4).",
      sec: 5 },
    { q: "Dans une chaîne entre accents graves, <code>$&#123;PORT&#125;</code> est…",
      choix: [
        "écrit tel quel",
        "remplacé par la valeur de <code>PORT</code>",
        "un commentaire"
      ],
      bonne: 1,
      explication: "Avec <code>PORT</code> égal à 3333, le texte devient « … localhost:3333 ».",
      sec: 7 }
  ],
  exercices: [
    { type: "comportement",
      titre: "Lire un filtre",
      enonce: "<p>Que fait cette ligne du chapitre 7 ?</p><pre><code>const all = sales.filter(s =&gt; s.at &gt; now - days * DAY_MS &amp;&amp; s.at &lt;= upTo);</code></pre><p>Que contient <code>all</code> si <code>days</code> vaut 7 ?</p>",
      solution: "<p>Elle garde les ventes dont la date est plus récente que « maintenant moins 7 jours » (<code>DAY_MS</code> = un jour en millisecondes) <em>et</em> pas plus récente que la limite <code>upTo</code>. <code>all</code> contient donc les ventes des 7 derniers jours.</p>",
      sec: 4 },
    { type: "comportement",
      titre: "Traduire une fonction",
      enonce: "<p>Voici une fonction du chapitre 6, simplifiée. Traduis-la en français, ligne par ligne, puis résume-la en une phrase.</p><pre><code>function requireAdmin(req, res, next) {\n  if (!req.session?.userId || req.session.role !== 'admin')\n    return res.status(403).json({ error: 'Accès refusé' });\n  next();\n}</code></pre>",
      indice: "<p><code>!</code> veut dire « pas », <code>||</code> « ou », <code>!==</code> « différent de ».</p>",
      solution: "<p>« Si la session n'a pas d'identifiant d'utilisateur, ou si le rôle n'est pas administrateur, réponds 403 avec le message Accès refusé et arrête-toi. Sinon, passe à l'étape suivante (<code>next()</code>). » Résumé : cette garde ne laisse passer que l'administrateur connecté.</p>" },
    { type: "pratique",
      titre: "Lire une vraie route",
      enonce: "<p>Ouvre <code>server.js</code>, cherche <code>app.get('/api/db'</code> et lis la fonction. Réponds : qui a le droit d'y accéder ? D'où viennent les données ? Quelle est la forme de la réponse ?</p>",
      solution: "<p>La route est en <code>requireAdmin</code> : seul l'administrateur connecté y accède. Les données viennent d'une lecture de la base (<code>dbAll</code> ou équivalent) dans la table <code>analyses</code>. La réponse est envoyée en JSON (<code>res.json</code>). Si ton extrait diffère, c'est normal : le code évolue, la méthode (nom, garde, base, réponse) reste la même.</p>" }
  ]
});
