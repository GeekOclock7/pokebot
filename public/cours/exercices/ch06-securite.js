COURS.exercices({
  id: "securite",
  quiz: [
    { q: "Quelle est la différence entre authentification et autorisation ?",
      choix: [
        "Aucune, c'est la même chose",
        "L'authentification vérifie qui tu es, l'autorisation vérifie ce que tu as le droit de faire",
        "L'authentification concerne Discord, l'autorisation le site"
      ],
      bonne: 1,
      explication: "Carte d'identité contre badge d'accès. Dans PokéBot, la connexion fait l'authentification, et <code>requireAdmin</code> l'autorisation.",
      sec: 0 },
    { q: "Que contient la colonne <code>password_hash</code> de la table <code>users</code> ?",
      choix: [
        "Le mot de passe chiffré, qu'on peut déchiffrer avec la bonne clé",
        "Le résultat d'un hachage bcrypt : impossible de revenir au mot de passe",
        "Le mot de passe en clair"
      ],
      bonne: 1,
      explication: "Le hachage est à sens unique (le fruit et le jus). Pour vérifier une connexion, <code>bcrypt.compare</code> hache le mot de passe saisi et compare les deux résultats.",
      sec: 1 },
    { q: "Le cookie de session contient ton pseudo et ton rôle d'administrateur.",
      vf: false,
      explication: "Le cookie ne contient qu'un identifiant aléatoire et illisible. <code>userId</code>, <code>username</code> et <code>role</code> sont rangés côté serveur, dans <code>sessions.db</code>.",
      sec: 2 },
    { q: "Que se passerait-il si <code>SESSION_SECRET</code> changeait dans le <code>.env</code> ?",
      choix: [
        "Rien",
        "Tous les cookies existants deviendraient invalides : tout le monde serait déconnecté",
        "Le mot de passe admin changerait"
      ],
      bonne: 1,
      explication: "Le secret sert à signer les cookies. Avec un nouveau secret, les anciennes signatures ne sont plus reconnues.",
      sec: 2 },
    { q: "Un compte connecté mais qui n'est pas administrateur appelle <code>/api/db</code>. Quel code reçoit-il ?",
      choix: [
        "401 « Non connecté »",
        "403 « Accès refusé »",
        "404 « Introuvable »"
      ],
      bonne: 1,
      explication: "Le serveur sait qui il est (donc pas 401), mais son rôle ne donne pas le droit : <code>requireAdmin</code> renvoie 403.",
      sec: 3 },
    { q: "Cacher un bouton d'admin dans l'interface suffit à empêcher un visiteur d'utiliser la fonction.",
      vf: false,
      explication: "Quelqu'un peut appeler l'adresse <code>/api/…</code> directement, sans passer par le bouton. La vraie protection est la garde côté serveur, sur la route.",
      sec: 3 },
    { q: "Situation : un visiteur non connecté devine l'adresse <code>/api/stock</code> et la tape dans son navigateur. Qu'obtient-il ?",
      choix: [
        "La liste du stock, car l'adresse est publique",
        "Une réponse 401 « Non connecté » ou 403 selon le cas : la garde côté serveur refuse",
        "La page d'accueil de PokéBot"
      ],
      bonne: 1,
      explication: "Cacher un bouton ne protège rien : c'est la garde <code>requireAuth</code>/<code>requireAdmin</code> sur la route qui compte.",
      sec: 3 },
    { q: "Pourquoi le serveur répond-il « Identifiants incorrects » que ce soit le pseudo ou le mot de passe qui soit faux ?",
      choix: [
        "Pour simplifier le code",
        "Pour qu'un attaquant ne puisse pas deviner quels pseudos existent",
        "Parce que le serveur ne sait pas lequel est faux"
      ],
      bonne: 1,
      explication: "C'est la protection contre l'énumération. Le serveur compare même le mot de passe à un hachage factice (<code>_dummyHash</code>) pour que la durée de réponse soit identique.",
      sec: 5 },
    { q: "Combien de tentatives de connexion une même adresse IP peut-elle faire par fenêtre de 15 minutes ?",
      choix: [
        "3",
        "8",
        "40"
      ],
      bonne: 1,
      explication: "<code>AUTH_RATE_LIMIT = 8</code>. S'y ajoutent la limite globale (<code>hitLimit</code>) et le verrou par pseudo (10 échecs en 15 min, quelle que soit l'adresse).",
      sec: 5 },
    { q: "Que dit la ligne <code>\"connect-src 'self' https://api.tcgdex.net\"</code> de la Content-Security-Policy ?",
      choix: [
        "Les appels réseau de la page ne peuvent aller que vers le site lui-même et vers TCGdex",
        "Le site ne peut être ouvert que depuis TCGdex",
        "TCGdex peut lire les données du site"
      ],
      bonne: 0,
      explication: "La CSP est une liste blanche : tout ce qui n'y est pas est refusé par le navigateur. <code>'self'</code> veut dire « le site lui-même ».",
      sec: 6 },
    { q: "Tu as collé par erreur le jeton du bot Discord dans un message. Que faut-il faire ?",
      choix: [
        "Supprimer le message, ça suffit",
        "Régénérer le jeton chez Discord et mettre le nouveau dans <code>.env</code>",
        "Redémarrer le serveur"
      ],
      bonne: 1,
      explication: "Un secret publié une seule minute doit être considéré comme connu. Le supprimer ne suffit pas : il faut le changer chez le service concerné.",
      sec: 9 }
  ],
  exercices: [
    { type: "comportement",
      titre: "Le mot de passe qui ne change pas",
      enonce: "<p>Tu modifies <code>ADMIN_PASSWORD</code> dans le <code>.env</code> du PC et tu redémarres PokéBot. Ton ancien mot de passe marche toujours, le nouveau non. Explique pourquoi en t'appuyant sur le code de création du compte admin.</p>",
      indice: "<p>Regarde la condition <code>if (!row)</code> dans le code de création du compte.</p>",
      solution: "<p>Le code cherche d'abord un utilisateur de rôle <code>admin</code>. Il ne crée le compte (et ne lit <code>ADMIN_PASSWORD</code>) que s'il n'en trouve aucun (<code>if (!row)</code>). Comme le compte existe déjà dans <code>users</code> avec l'ancien hachage, le <code>.env</code> n'est plus utilisé. Pour changer le mot de passe, il faut passer par l'interface (Réglages &gt; Comptes).</p>" },
    { type: "code",
      titre: "Lire une garde",
      enonce: "<p>Voici la garde <code>requireAuth</code> :</p><pre><code>function requireAuth(req, res, next) {\n  if (!req.session?.userId) return res.status(401).json({ error: 'Non connecté' });\n  next();\n}</code></pre><p>Traduis-la en français, ligne par ligne. Que se passe-t-il si on oublie la ligne <code>next();</code> ?</p>",
      solution: "<p>« Si la session ne contient pas d'identifiant d'utilisateur, réponds 401 avec le message Non connecté et arrête-toi. Sinon, passe à l'étape suivante (la route). »</p><p>Sans <code>next()</code>, une demande valide ne serait jamais transmise à la route : le navigateur attendrait une réponse qui ne vient pas (la page reste en chargement).</p>" },
    { type: "pratique",
      titre: "Où est ce secret ?",
      enonce: "<p>Pour chacun, dis où il est rangé (sans jamais l'ouvrir pour le recopier) : le jeton du bot Discord ; la session eBay ; les identifiants du tunnel Cloudflare ; la clé SSH qui permet d'entrer sur le Pi ; les hachages des mots de passe.</p>",
      solution: "<ul><li>Jeton Discord : fichier <code>.env</code> de la machine du site.</li><li>Session eBay : <code>ebay-cookies.json</code>.</li><li>Tunnel Cloudflare : configuration système de <code>cloudflared</code> sur le Pi.</li><li>Clé SSH : dossier <code>.ssh</code> du PC.</li><li>Hachages : table <code>users</code> de <code>prices.db</code>.</li></ul><p>Tous sont exclus de GitHub par <code>.gitignore</code> ou ne sont jamais dans le dossier du code.</p>" }
  ]
});
