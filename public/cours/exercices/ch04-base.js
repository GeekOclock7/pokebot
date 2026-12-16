COURS.exercices({
  id: "base",
  quiz: [
    { q: "Qu'est-ce qui distingue SQLite de MySQL ou PostgreSQL ?",
      choix: [
        "SQLite n'est pas un serveur à part : c'est une bibliothèque qui lit et écrit directement un fichier",
        "SQLite ne comprend pas le langage SQL",
        "SQLite ne fonctionne que sur Windows"
      ],
      bonne: 0,
      explication: "Pas de programme en plus qui tourne en permanence : toute la base tient dans <code>prices.db</code>. Idéal pour un Pi à 1 Go et un seul utilisateur.",
      sec: 0 },
    { q: "Quel verbe SQL utilise-t-on pour marquer une annonce comme vendue ?",
      choix: [
        "SELECT",
        "INSERT",
        "UPDATE",
        "DELETE"
      ],
      bonne: 2,
      explication: "UPDATE modifie une ligne existante. SELECT lit, INSERT ajoute, DELETE supprime.",
      sec: 1 },
    { q: "Dans quelle table se trouvent les ventes qui servent à calculer la cote ?",
      choix: [
        "<code>tracked_listings</code>",
        "<code>sold_items</code>",
        "<code>card_cotes</code>"
      ],
      bonne: 1,
      explication: "<code>sold_items</code> contient les ventes eBay et Vinted. <code>tracked_listings</code> contient les annonces suivies (pas encore forcément vendues), <code>card_cotes</code> le résultat du calcul.",
      sec: 2 },
    { q: "Pourquoi le code écrit-il <code>DELETE FROM analyses WHERE id=?</code> avec un point d'interrogation, au lieu de coller le numéro directement dans le texte ?",
      choix: [
        "Parce que c'est plus court",
        "Pour se protéger de l'injection SQL : la valeur est toujours traitée comme une donnée, jamais comme un morceau de commande",
        "Parce que SQLite ne connaît pas les nombres"
      ],
      bonne: 1,
      explication: "Si on collait le texte tapé par un visiteur, il pourrait glisser du SQL (par exemple « 1 OR 1=1 ») et vider la table. Règle du projet : les valeurs passent toujours par des <code>?</code>.",
      sec: 3 },
    { q: "Situation : tu veux supprimer une analyse dont l'identifiant arrive dans l'adresse (<code>/api/db/12</code>). Quelle écriture est correcte et sûre ?",
      choix: [
        "Coller l'identifiant dans le texte de la requête : <code>'DELETE FROM analyses WHERE id=' + id</code>",
        "Utiliser un point d'interrogation et passer la valeur à part : <code>'DELETE FROM analyses WHERE id=?', [parseInt(id)]</code>",
        "Supprimer la table puis la recréer"
      ],
      bonne: 1,
      explication: "Avec la première écriture, un visiteur pourrait glisser du SQL dans l'adresse (injection). Avec <code>?</code>, la valeur est toujours traitée comme une simple donnée.",
      sec: 3 },
    { q: "Une transaction qui réécrit 20 000 cotes échoue à la moitié. Que contient la base ensuite ?",
      choix: [
        "La moitié des nouvelles cotes et la moitié des anciennes",
        "Exactement les anciennes cotes : le ROLLBACK annule tout depuis BEGIN",
        "Aucune cote, la table est vidée"
      ],
      bonne: 1,
      explication: "C'est le principe du « tout ou rien » : COMMIT garde tout, ROLLBACK annule tout. <code>withDbTransaction</code> lance le ROLLBACK dans son <code>catch</code>.",
      sec: 5 },
    { q: "À quoi sert un index comme <code>idx_tl_vinted_check</code> ?",
      choix: [
        "À sauvegarder la table",
        "À retrouver vite les bonnes lignes sans parcourir les ~265 000 annonces",
        "À compter les annonces"
      ],
      bonne: 1,
      explication: "Comme l'index d'un livre. Son <code>WHERE</code> en fait un index partiel : il ne contient que les annonces Vinted actives, donc il reste petit.",
      sec: 6 },
    { q: "Pourquoi les cotes sont-elles rangées d'avance dans <code>card_cotes</code> ?",
      choix: [
        "Pour que les onglets lisent une valeur prête au lieu de relire les ventes de 20 000 cartes à chaque fois",
        "Parce que les valeurs sont différentes de celles calculées en direct",
        "Pour pouvoir les envoyer sur GitHub"
      ],
      bonne: 0,
      explication: "Calcul complet une fois par nuit, puis toutes les 30 s seulement pour les cartes qui ont eu une nouvelle vente. Les valeurs sont les mêmes ; seul le moment du calcul change.",
      sec: 7 },
    { q: "Dans <code>sold_items</code>, à quoi sert <code>UNIQUE(link)</code> ?",
      choix: [
        "À empêcher deux ventes avec le même lien, donc les doublons",
        "À rendre le lien obligatoire",
        "À trier les ventes par lien"
      ],
      bonne: 0,
      explication: "La même vente peut être retrouvée par une Analyse, par le suivi et par la détection. Avec <code>INSERT OR IGNORE</code>, le deuxième ajout d'un même lien est ignoré et la cote n'est pas faussée.",
      sec: 9 },
    { q: "Avec le mode WAL activé, copier <code>prices.db</code> seul pendant que le site tourne donne une copie fiable.",
      vf: false,
      explication: "En WAL, la base est faite de trois fichiers (<code>prices.db</code>, <code>-wal</code>, <code>-shm</code>) et les dernières écritures peuvent n'être que dans le <code>-wal</code>. On copie avec <code>VACUUM INTO</code> (scripts de sauvegarde) ou après avoir arrêté le service.",
      sec: 9 }
  ],
  exercices: [
    { type: "commande",
      titre: "Prédire le résultat d'une migration",
      enonce: "<p>Au démarrage, le serveur exécute :</p><pre><code>db.run('ALTER TABLE sold_items ADD COLUMN variant TEXT', () =&gt; {});</code></pre><p>Que se passe-t-il au tout premier démarrage après l'ajout de cette ligne ? Et au démarrage suivant, quand la colonne existe déjà ? Le site plante-t-il ?</p>",
      solution: "<p>Au premier démarrage, la colonne <code>variant</code> est ajoutée à la table, sans toucher aux ventes déjà présentes (elles ont une valeur vide). Aux démarrages suivants, SQLite renvoie une erreur « la colonne existe déjà », mais la fonction vide <code>() =&gt; {}</code> l'ignore volontairement : le site démarre normalement. C'est ce qu'on appelle une migration.</p>",
      sec: 2 },
    { type: "code",
      titre: "Choisir le bon outil",
      enonce: "<p>Le serveur a trois outils : <code>dbAll</code>, <code>dbGet</code>, <code>dbRun</code>. Lequel utiliserais-tu pour :</p><ol><li>afficher toute la liste de ton stock ;</li><li>vérifier si un compte avec ce nom existe ;</li><li>supprimer une analyse ?</li></ol>",
      solution: "<ol><li><code>dbAll</code> : il renvoie toutes les lignes trouvées.</li><li><code>dbGet</code> : il renvoie seulement la première ligne (ou rien).</li><li><code>dbRun</code> : pour les écritures (INSERT, UPDATE, DELETE) ; il renvoie le nombre de lignes touchées.</li></ol>",
      sec: 3 },
    { type: "comportement",
      titre: "Le VACUUM reporté",
      enonce: "<p>Un matin, le journal affiche « VACUUM reporté ». Explique ce qu'est un VACUUM et la raison la plus probable de ce report.</p>",
      solution: "<p>Supprimer des lignes laisse des « trous » dans le fichier ; VACUUM réécrit la base entière sans ces trous. Comme il réécrit tout, il a besoin d'environ deux fois la taille de la base en place libre. S'il n'y a pas assez de place sur le disque, le code le reporte plutôt que de risquer de remplir le disque.</p>",
      sec: 8 },
    { type: "commande",
      titre: "Lire le résultat de verifier-base.js",
      enonce: "<p>Après avoir restauré une sauvegarde, tu lances <code>node deploy/verifier-base.js</code>. Que doit afficher le script si tout va bien ? Et que regarde-t-il pour le décider ?</p>",
      solution: "<p>Il doit afficher « OK : base intacte », suivi du nombre de ventes, d'annonces et de la date de la dernière vente. Il lance <code>PRAGMA quick_check</code> sans rien modifier ; si la réponse n'est pas <code>ok</code>, il signale une base abîmée. La date de la dernière vente te permet aussi de vérifier que la copie est récente.</p>",
      sec: 9 }
  ]
});
