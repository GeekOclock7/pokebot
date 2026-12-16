COURS.exercices({
  id: "depannage",
  quiz: [
    { q: "Quel est le premier endroit à regarder quand quelque chose semble ne pas aller ?",
      choix: [
        "Le code de <code>server.js</code>",
        "La page Réglages &gt; Santé des tâches du site",
        "Le tableau de bord GitHub"
      ],
      bonne: 1,
      explication: "Elle montre l'état de chaque tâche, le quota eBay, la mémoire, la place disque, l'alimentation, les sauvegardes et les erreurs récentes.",
      sec: 0 },
    { q: "Les lignes « ❤️ en vie » s'arrêtent dans le journal. Qu'est-ce que ça veut dire ?",
      choix: [
        "Que tout va bien",
        "Que le programme est figé ou arrêté",
        "Que le quota eBay est atteint"
      ],
      bonne: 1,
      explication: "C'est le signe de vie régulier. Après un plantage, la dernière ligne dit jusqu'à quand tout allait bien.",
      sec: 0 },
    { q: "Le code de sortie de <code>verifier-site.js</code> est 0. Qu'est-ce que ça veut dire ?",
      choix: [
        "Aucun test n'a été fait",
        "Tous les contrôles sont OK",
        "Le site est arrêté"
      ],
      bonne: 1,
      explication: "Par convention, 0 = succès. En cas de problème, il poste aussi sur Discord, au plus une fois par heure.",
      sec: 0 },
    { q: "Que signifie une ligne <code>⏱ Blocage 850 ms</code> ?",
      choix: [
        "Une requête eBay a pris 850 ms",
        "Node n'a pas pu travailler pendant 850 ms ; la ligne dit ce qui tournait à ce moment",
        "Le site redémarre dans 850 ms"
      ],
      bonne: 1,
      explication: "Une ligne est écrite au-delà de 300 ms. Causes déjà rencontrées : carte SD lente, lecture synchrone de fichier, mémoire pleine.",
      sec: 1 },
    { q: "Au démarrage, le journal affiche <code>Cannot find module 'cheerio-select'</code>. Cause la plus probable ?",
      choix: [
        "Un module npm abîmé par une coupure de courant",
        "Le quota eBay atteint",
        "Un problème de tunnel"
      ],
      bonne: 0,
      explication: "Réparation : arrêter, <code>rm -rf node_modules</code>, <code>PUPPETEER_SKIP_DOWNLOAD=true npm ci --omit=dev</code>, relancer (sur le PC : <code>npm ci</code>).",
      sec: 1 },
    { q: "Plus aucun appel eBay depuis ce matin 7 h, la page Santé indique 4 950. Que faut-il faire ?",
      choix: [
        "Redémarrer le serveur",
        "Rien : le quota de fond est atteint, ça reprend vers 9 h avec la nouvelle journée eBay",
        "Changer les clés eBay"
      ],
      bonne: 1,
      explication: "Les tâches de fond s'arrêtent à 4 950 pour garder une réserve aux Analyses. Redémarrer n'y changerait rien.",
      sec: 1 },
    { q: "Le script <code>liberer-place.sh</code> supprime les plus vieilles ventes de <code>prices.db</code> pour faire de la place.",
      vf: false,
      explication: "Il ne touche jamais à <code>prices.db</code>, aux réglages ni aux copies de la clé USB. Il nettoie ce qui se recrée tout seul : anciennes copies, journal système, caches apt, npm et Chromium.",
      sec: 1 },
    { q: "Situation : le site affiche une erreur 502 de Cloudflare, et <code>systemctl is-active cloudflared</code> répond « active ». Que fais-tu ?",
      choix: [
        "Je redémarre cloudflared",
        "Je regarde PokéBot lui-même : journal, puis redémarrage du service <code>pokebot</code> ; le tunnel fonctionne",
        "Je change le DNS"
      ],
      bonne: 1,
      explication: "502 : le tunnel marche mais rien ne répond sur <code>localhost:3333</code>. C'est PokéBot qui est arrêté, planté ou en démarrage.",
      sec: 1 },
    { q: "Après un redémarrage, quand peut-on considérer que c'est réparé ?",
      choix: [
        "Dès que la commande de redémarrage est terminée",
        "Après avoir vu la ligne « ❤️ en vie », lancé <code>verifier-site.js</code> et regardé le journal quelques minutes",
        "Le lendemain matin"
      ],
      bonne: 1,
      explication: "Un redémarrage qui « réussit » peut cacher un serveur qui replante une minute plus tard.",
      sec: 2 }
  ],
  exercices: [
    { type: "comportement",
      titre: "Établir un diagnostic",
      enonce: "<p>Pour chaque symptôme, donne la cause probable et le premier geste :</p><ol><li>Chaque alerte Vinted arrive deux fois sur Discord.</li><li>Bandeau rouge « Session eBay expirée » sur le site.</li><li>Les lignes « Vinted (historique) … 0 annonce(s) » se répètent depuis hier.</li><li>Cloudflare affiche 530 et le Pi répond au <code>ping</code> mais pas en SSH.</li></ol>",
      solution: "<ol><li>PokéBot tourne sur deux machines : en arrêter une tout de suite.</li><li>Les cookies de <code>ebay-cookies.json</code> ne sont plus valides : sur le PC, <code>node login-ebay.js</code>, se connecter, puis redémarrer PokéBot.</li><li>Vinted a probablement changé son HTML (déjà arrivé en octobre et en décembre) : il faut une correction du code, par PR.</li><li>Gel complet du Pi (carte SD ou alimentation) : débrancher 10 s, rebrancher, attendre 2 min, puis <code>journalctl -b -1</code> et <code>vcgencmd get_throttled</code>.</li></ol>",
      sec: 1 },
    { type: "commande",
      titre: "Lire la liste de contrôle",
      enonce: "<p>Tu lances la liste de contrôle sur le Pi et tu obtiens : <code>systemctl is-active pokebot cloudflared</code> → <code>active</code> puis <code>inactive</code> ; <code>curl … http://127.0.0.1:3333/</code> → <code>200</code>. Que vois-tu depuis ton téléphone en 4G, et que fais-tu ?</p>",
      solution: "<p>PokéBot tourne et répond en local (200), mais <code>cloudflared</code> est arrêté : le tunnel n'a plus de connecteur. Depuis la 4G, Cloudflare affiche une erreur 530 (ou 1033). Il faut relancer le tunnel : <code>sudo systemctl start cloudflared</code>, puis vérifier que le connecteur repasse « Healthy » et que l'adresse publique s'ouvre en 4G.</p>",
      sec: 1 },
    { type: "pratique",
      titre: "Réciter les règles d'or",
      enonce: "<p>Sans regarder, cite les cinq règles d'or de l'exploitation. Pour chacune, donne en une phrase la panne qu'elle évite.</p>",
      solution: "<ol><li>Une seule machine fait tourner PokéBot : sinon double bot Discord et deux bases différentes.</li><li>Ne jamais copier <code>prices.db</code> à la main site lancé : sinon copie incomplète ou abîmée (WAL).</li><li>Ne jamais modifier le code directement sur la machine : sinon la mise à jour l'écrase, ou refuse de tourner.</li><li>Avant une manipulation risquée, une sauvegarde de moins de 24 h : pour pouvoir revenir en arrière.</li><li>Aucun secret dans un message, un journal collé ou une PR : un secret vu doit être changé.</li></ol>" }
  ]
});
