COURS.exercices({
  id: "raspberry",
  quiz: [
    { q: "Combien de mémoire vive (RAM) a le Raspberry Pi 3 de PokéBot ?",
      choix: [
        "1 Go",
        "8 Go",
        "16 Go"
      ],
      bonne: 0,
      explication: "1 Go, d'où les règles d'économie partout dans le code : un seul processus, 2 onglets Chromium au plus, tout étalé. Les 8 Go, c'est la carte microSD.",
      sec: 0 },
    { q: "Sous Linux, que veut dire <code>~</code> dans <code>~/pokemon-bot</code> ?",
      choix: [
        "La racine du disque",
        "Mon dossier personnel",
        "Le dossier temporaire"
      ],
      bonne: 1,
      explication: "<code>~/pokemon-bot</code> = le dossier <code>pokemon-bot</code> dans le dossier personnel de l'utilisateur. La racine du disque, elle, s'écrit <code>/</code>.",
      sec: 1 },
    { q: "Claude avait les droits <code>sudo</code> sur le Pi pour pouvoir redémarrer les services.",
      vf: false,
      explication: "Claude n'a jamais eu <code>sudo</code> : redémarrages, installations système et commandes <code>sudo</code> restaient à faire par toi. Protection volontaire.",
      sec: 1 },
    { q: "Dans le service systemd, que fait <code>Restart=on-failure</code> ?",
      choix: [
        "Il redémarre le Pi chaque nuit",
        "Il relance PokéBot si le programme s'arrête avec un code différent de 0",
        "Il relance PokéBot même quand tu cliques sur Arrêter"
      ],
      bonne: 1,
      explication: "Un arrêt avec le code 0 (« Arrêter » sur le site) laisse le service arrêté.",
      sec: 2 },
    { q: "Pourquoi le bouton « Redémarrer » du site quitte-t-il avec le code 75 ?",
      choix: [
        "Parce que 75 est différent de 0 : systemd le prend pour un échec et relance le serveur",
        "Parce que 75 secondes est le délai de redémarrage",
        "Par hasard"
      ],
      bonne: 0,
      explication: "Le serveur ne se relance pas lui-même : il ferme proprement puis quitte en 75, et c'est systemd (ou le superviseur Windows) qui relance.",
      sec: 2 },
    { q: "Quelle commande affiche le journal de PokéBot en direct ?",
      choix: [
        "<code>systemctl status pokebot</code>",
        "<code>journalctl -u pokebot -f</code>",
        "<code>sudo systemctl restart pokebot</code>"
      ],
      bonne: 1,
      explication: "<code>-u pokebot</code> = le journal de ce service, <code>-f</code> = suivre en direct (Ctrl+C pour quitter). <code>status</code> montre l'état et seulement les dernières lignes.",
      sec: 2 },
    { q: "Situation : tu cliques sur « Arrêter » dans Réglages &gt; Serveur et le site ne revient pas tout seul. Est-ce un bug ?",
      choix: [
        "Oui, systemd devrait toujours relancer",
        "Non : « Arrêter » quitte avec le code 0, que systemd ne considère pas comme un échec ; il faut démarrer le service à la main",
        "Oui, c'est le watchdog"
      ],
      bonne: 1,
      explication: "Seul un code différent de 0 déclenche la relance (<code>Restart=on-failure</code>). « Redémarrer » utilise le code 75 exprès.",
      sec: 2 },
    { q: "Comment se lit <code>OnCalendar=*-*-* 04:30:00</code> ?",
      choix: [
        "Le 4 du mois à 30 minutes",
        "Tous les jours à 4h30",
        "Toutes les 4 h 30 min"
      ],
      bonne: 1,
      explication: "« N'importe quelle année, n'importe quel mois, n'importe quel jour, à 4h30 ». C'est le timer du redémarrage quotidien.",
      sec: 3 },
    { q: "Pourquoi la carte microSD a-t-elle causé des « blocages » de 10 à 35 s ?",
      choix: [
        "Parce qu'elle est lente (écritures de ~4,5 s mesurées) et que Node n'a qu'un fil : une lecture qui attend la SD gèle tout le site",
        "Parce qu'elle était pleine de photos",
        "Parce que Cloudflare la ralentissait"
      ],
      bonne: 0,
      explication: "Plusieurs corrections ont été faites, puis la base a été déplacée sur la clé USB le 13/12. Ça n'a pas suffi : avec l'alimentation, ça a mené à la migration vers le PC.",
      sec: 5 },
    { q: "La commande <code>vcgencmd get_throttled</code> répond <code>throttled=0x0</code>. Qu'est-ce que ça veut dire ?",
      choix: [
        "Aucun souci d'alimentation ni de surchauffe depuis le démarrage",
        "Le Pi est en panne",
        "La carte SD est pleine"
      ],
      bonne: 0,
      explication: "Toute autre valeur signale un problème depuis le démarrage (sous-tension, par exemple). Le 13/12, le Pi a enregistré 1 081 sous-tensions en une journée.",
      sec: 5 }
  ],
  exercices: [
    { type: "commande",
      titre: "Diagnostiquer après un gel",
      enonce: "<p>Le Pi a gelé cette nuit et tu l'as rebranché. Quelles commandes tapes-tu (en SSH) pour : (1) voir si PokéBot et le tunnel tournent ; (2) lire la fin du journal d'<b>avant</b> le gel ; (3) vérifier s'il y a eu des sous-tensions ?</p>",
      solution: "<ol><li><code>systemctl is-active pokebot cloudflared</code> (ou <code>systemctl status pokebot</code> pour plus de détails).</li><li><code>journalctl -b -1 -n 30</code> : <code>-b -1</code> = le démarrage précédent. Ça ne marche que parce que <code>protections-pi.sh</code> a rendu le journal persistant.</li><li><code>vcgencmd get_throttled</code> et <code>journalctl -k | grep -i undervolt</code>.</li></ol>",
      sec: 2 },
    { type: "comportement",
      titre: "Lire les plafonds mémoire",
      enonce: "<p>Le service contient <code>MemoryMax=700M</code> et <code>MemorySwapMax=150M</code>. Le Pi a 1 Go. Explique ce que fait chaque ligne et ce qui se passe si PokéBot (Node + Chromium) dépasse 700 Mo.</p>",
      solution: "<p><code>MemoryMax=700M</code> plafonne PokéBot (Node et Chromium ensemble) à 700 Mo, pour laisser de la marge à Linux, SSH et le reste. <code>MemorySwapMax=150M</code> l'empêche de déborder beaucoup sur la mémoire d'échange (la carte SD, des centaines de fois plus lente). S'il dépasse, c'est PokéBot seul qui est arrêté puis relancé par systemd, au lieu que tout le Pi se fige.</p>",
      sec: 2 },
    { type: "commande",
      titre: "Remettre la nuit dans l'ordre",
      enonce: "<p>Remets dans l'ordre, avec l'heure, ce qui se passe chaque nuit sur le Pi : la sauvegarde sur la clé USB ; le Suivi des prix ; le redémarrage du Pi ; l'entretien de la base (purge, VACUUM) ; le calcul d'avance de toutes les cotes.</p>",
      solution: "<ol><li>4h30 : redémarrage du Pi (<code>pokebot-redemarrage.timer</code>), mémoire remise à zéro.</li><li>Vers 4h50 : entretien de la base (20 min après le démarrage).</li><li>Vers 5h : calcul d'avance de toutes les cotes (30 min après le démarrage, chapitre 7).</li><li>5h30 : sauvegarde sur la clé USB (<code>pokebot-sauvegarde.timer</code>).</li><li>8h : Suivi des prix.</li></ol>",
      sec: 3 },
    { type: "commande",
      titre: "Réparer les modules npm",
      enonce: "<p>Après une coupure, le journal affiche <code>Could not locate the bindings file</code> pour sqlite3. Dans quel ordre tapes-tu les commandes de réparation, et que vérifie la ligne <code>node -e \"require('sqlite3'); …\"</code> ?</p>",
      solution: "<ol><li><code>sudo systemctl stop pokebot</code></li><li><code>cd ~/pokemon-bot</code></li><li><code>rm -rf node_modules</code></li><li><code>PUPPETEER_SKIP_DOWNLOAD=true npm ci --omit=dev</code></li><li><code>node -e \"require('sqlite3'); console.log('sqlite3 OK')\"</code></li><li><code>sudo systemctl start pokebot</code></li></ol><p>La ligne de test vérifie que la partie compilée (native) de sqlite3 se charge. Si elle échoue avec npm 12, c'est le piège des scripts d'installation bloqués : <code>npm install-scripts approve sqlite3</code> puis <code>npm rebuild sqlite3</code>.</p>",
      sec: 6 }
  ]
});
