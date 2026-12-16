COURS.exercices({
  id: "cloudflare",
  quiz: [
    { q: "Pourquoi un visiteur sur Internet ne peut-il pas joindre directement la machine du site chez toi ?",
      choix: [
        "Parce que la box refuse par défaut toute connexion qui arrive de l'extérieur",
        "Parce que le Pi n'a pas de carte réseau",
        "Parce que Discord bloque les visites"
      ],
      bonne: 0,
      explication: "Les appareils de la maison ont des adresses privées (192.168.1.x). La box laisse sortir les demandes et revenir les réponses, mais refuse ce qui arrive de l'extérieur.",
      sec: 0 },
    { q: "Avec le tunnel Cloudflare, il faut ouvrir le port 443 sur la box.",
      vf: false,
      explication: "C'est <code>cloudflared</code>, chez toi, qui ouvre une connexion <i>sortante</i> vers Cloudflare et la garde ouverte. La box la laisse passer sans réglage : aucun port n'est ouvert.",
      sec: 0 },
    { q: "Que répond le DNS quand ton téléphone demande où se trouve <code>pokebot.geekoclock.fr</code> ?",
      choix: [
        "L'adresse IP publique de ta maison",
        "« Chez Cloudflare » : la vraie adresse de la maison n'apparaît jamais",
        "L'adresse 127.0.0.1"
      ],
      bonne: 1,
      explication: "L'entrée DNS est un CNAME (un alias) vers l'identifiant du tunnel chez Cloudflare, avec le « nuage orange » activé.",
      sec: 1 },
    { q: "Où <code>cloudflared</code> remet-il la demande, une fois sortie du tunnel ?",
      choix: [
        "À <code>http://localhost:3333</code>, c'est-à-dire à <code>server.js</code> sur la même machine",
        "À la box",
        "À GitHub"
      ],
      bonne: 0,
      explication: "C'est la route (Public hostname) du tunnel : sous-domaine pokebot → service HTTP <code>localhost:3333</code>.",
      sec: 2 },
    { q: "Qu'arrive-t-il si le Pi et le PC font tourner <code>cloudflared</code> avec le même jeton en même temps ?",
      choix: [
        "Le site va deux fois plus vite",
        "Cloudflare répartit les visites entre les deux : chaque machine a sa propre base et son propre bot",
        "Rien, le second est ignoré"
      ],
      bonne: 1,
      explication: "D'où l'ordre de la migration : arrêter <code>cloudflared</code> sur le Pi avant que le PC prenne le relais.",
      sec: 2 },
    { q: "Qui fournit et renouvelle le certificat HTTPS de <code>pokebot.geekoclock.fr</code> ?",
      choix: [
        "Toi, chaque année",
        "Cloudflare",
        "Le Raspberry Pi"
      ],
      bonne: 1,
      explication: "Le navigateur parle en HTTPS à Cloudflare ; le trafic voyage chiffré dans le tunnel jusqu'à <code>cloudflared</code>, qui le remet en HTTP simple à <code>localhost:3333</code>.",
      sec: 4 },
    { q: "Sans <code>app.set('trust proxy', 1)</code>, que se passerait-il avec les limites de requêtes ?",
      choix: [
        "Rien",
        "Tous les visiteurs auraient la même adresse (celle de <code>cloudflared</code>) : un seul visiteur actif ferait atteindre la limite à tout le monde",
        "Les limites seraient désactivées"
      ],
      bonne: 1,
      explication: "Les limites comptent par adresse IP. <code>trust proxy</code> fait croire Express à l'en-tête <code>X-Forwarded-For</code>, qui porte la vraie adresse du visiteur. Il rend aussi <code>req.secure</code> vrai en HTTPS.",
      sec: 5 },
    { q: "Cloudflare affiche « erreur 502 ». Qu'est-ce que ça veut dire ?",
      choix: [
        "Le tunnel marche, mais rien ne répond sur <code>localhost:3333</code> : PokéBot est arrêté ou en train de démarrer",
        "Aucun connecteur n'est relié au tunnel",
        "Ton mot de passe est faux"
      ],
      bonne: 0,
      explication: "Avec 530 ou 1033, c'est le tunnel lui-même qui n'a aucun connecteur relié (<code>cloudflared</code> arrêté, machine éteinte ou figée).",
      sec: 7 }
  ],
  exercices: [
    { type: "comportement",
      titre: "Dessiner le trajet d'une demande",
      enonce: "<p>Sans regarder le chapitre, écris les étapes d'une demande, de ton téléphone en 4G qui tape <code>https://pokebot.geekoclock.fr</code> jusqu'à <code>server.js</code>. Indique où la conversation est chiffrée.</p>",
      solution: "<ol><li>Le téléphone demande au DNS où est <code>pokebot.geekoclock.fr</code> ; le DNS (géré par Cloudflare) répond « chez Cloudflare ».</li><li>Le téléphone envoie sa demande en HTTPS à un serveur Cloudflare (chiffré).</li><li>Cloudflare déchiffre, applique ses protections, regarde son cache.</li><li>Il fait passer la demande dans le tunnel ouvert par <code>cloudflared</code> (chiffré aussi).</li><li><code>cloudflared</code> la remet en HTTP simple à <code>http://localhost:3333</code>, sur la même machine : <code>server.js</code> répond.</li></ol>",
      sec: 1 },
    { type: "commande",
      titre: "Diagnostiquer selon le message",
      enonce: "<p>Pour chaque situation, dis ce qui ne va pas et ce que tu vérifies en premier : (1) Cloudflare affiche « erreur 1033 » ; (2) Cloudflare affiche « erreur 502 » juste après une mise à jour ; (3) le site s'ouvre sur <code>pokebot.local:3333</code> mais pas en 4G.</p>",
      solution: "<ol><li>Aucun connecteur relié : la machine est éteinte ou figée, ou <code>cloudflared</code> est arrêté. Vérifier que la machine répond, puis le service <code>cloudflared</code>.</li><li>Le tunnel marche mais PokéBot ne répond pas encore : il est probablement en train de redémarrer. Attendre une minute ; sinon regarder le journal de PokéBot.</li><li>PokéBot tourne, le problème est côté tunnel : regarder l'état du connecteur (« Healthy ? ») dans le tableau de bord Cloudflare et le service <code>cloudflared</code>.</li></ol>",
      sec: 7 },
    { type: "comportement",
      titre: "Se connecter deux fois ?",
      enonce: "<p>Tu es connecté au site sur <code>pokebot.geekoclock.fr</code>. Tu ouvres <code>http://pokebot.local:3333</code> sur le même PC, et le site te demande de te connecter. Bug ?</p>",
      solution: "<p>Non. Le cookie de connexion est propre à chaque adresse : le navigateur ne renvoie pas à <code>pokebot.local</code> le cookie reçu de <code>pokebot.geekoclock.fr</code>. Il faut se connecter une fois sur chaque adresse.</p>" }
  ]
});
