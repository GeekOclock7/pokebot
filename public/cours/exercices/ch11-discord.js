COURS.exercices({
  id: "discord",
  quiz: [
    { q: "Pourquoi PokéBot utilise-t-il un bot plutôt qu'un webhook ?",
      choix: [
        "Un webhook est payant",
        "Un webhook est à sens unique ; un bot peut écrire dans plusieurs salons et réagir aux boutons et aux commandes",
        "Discord n'accepte plus les webhooks"
      ],
      bonne: 1,
      explication: "Les boutons 📤 Transférer, ✅ Fait et les commandes <code>/cote</code> et <code>/manque</code> exigent un bot connecté en permanence.",
      sec: 0 },
    { q: "Dans ce chapitre, que désigne le mot « guild » dans le code ?",
      choix: [
        "Le programme <code>server.js</code>",
        "Un serveur Discord : ton espace Discord avec ses salons",
        "Un salon Discord"
      ],
      bonne: 1,
      explication: "Attention au double sens de « serveur » : le serveur Discord (guild) n'est pas le serveur PokéBot (le programme).",
      sec: 1 },
    { q: "Le site est lancé en même temps sur le Pi et sur le PC. Que se passe-t-il côté Discord ?",
      choix: [
        "Rien de particulier",
        "Le bot se connecte deux fois : chaque message part en double et les boutons sont traités deux fois",
        "Discord bloque le compte"
      ],
      bonne: 1,
      explication: "D'où la règle répétée partout : jamais le serveur sur le PC et le Pi en même temps.",
      sec: 1 },
    { q: "Pourquoi le bouton 📤 Transférer vérifie-t-il la permission « Gérer les messages » ?",
      choix: [
        "Pour que n'importe qui voyant le message ne puisse pas cliquer et le déplacer",
        "Parce que Discord l'impose pour tous les boutons",
        "Pour pouvoir supprimer le salon"
      ],
      bonne: 0,
      explication: "Le bouton porte un <code>customId</code> du type <code>vinted_transfer_42</code> ; au clic, le serveur vérifie d'abord qui clique.",
      sec: 3 },
    { q: "La commande <code>/cote</code> lance une recherche eBay à chaque utilisation.",
      vf: false,
      explication: "Aucun appel eBay ni Vinted : la réponse est lue en base, dans les cotes précalculées (<code>cardCotesFor</code>). Instantané, et gratuit en quota.",
      sec: 4 },
    { q: "Pourquoi le bot répond-il d'abord avec <code>deferReply</code> ?",
      choix: [
        "Parce que Discord exige une réponse en 3 secondes : le bot dit « je réfléchis », calcule, puis complète avec <code>editReply</code>",
        "Pour cacher la réponse aux autres membres",
        "Pour économiser le quota"
      ],
      bonne: 0,
      explication: "La réponse est aussi privée (<code>ephemeral: true</code>) : toi seul la vois, même dans un salon public.",
      sec: 4 },
    { q: "Comment le bot trouve-t-il le salon des cotes qui bougent ?",
      choix: [
        "Grâce à un identifiant de salon écrit dans le code",
        "En comparant les noms des salons après normalisation (minuscules, sans accents ni symboles) à cotes-qui-bougent puis seuils-de-prix",
        "Il le demande à chaque fois sur le site"
      ],
      bonne: 1,
      explication: "Avantage : si tu recrées le salon avec le même nom, rien à reconfigurer.",
      sec: 5 },
    { q: "Le bot lit tous les messages écrits par les membres du serveur Discord.",
      vf: false,
      explication: "Il ne demande que l'intent <code>Guilds</code> (la structure du serveur). Les clics et les commandes arrivent comme des « interactions », pas comme des messages. Moins on demande, moins on expose.",
      sec: 7 },
    { q: "Par défaut, que fait le script <code>deploy/preparer-discord.js</code> si tu le lances sans option ?",
      choix: [
        "Il crée tous les salons manquants",
        "Il fait une simulation : il montre ce qu'il créerait sans rien changer",
        "Il supprime les salons inutiles"
      ],
      bonne: 1,
      explication: "Il faut l'option <code>--appliquer</code> pour créer vraiment. Il ne supprime ni ne renomme jamais rien.",
      sec: 7 }
  ],
  exercices: [
    { type: "comportement",
      titre: "Le jeton a fuité",
      enonce: "<p>Tu as envoyé par erreur une capture d'écran de ton <code>.env</code> où l'on voit <code>DISCORD_TOKEN</code>. Que peut faire quelqu'un avec ce jeton, et quelles sont les étapes pour corriger ?</p>",
      solution: "<p>Un jeton de bot donne le contrôle complet du bot : la personne pourrait se connecter à sa place, poster dans tes salons, etc. Étapes : (1) régénérer le jeton sur le portail Discord Developer (l'ancien devient inutilisable) ; (2) mettre le nouveau dans <code>.env</code> sur la machine du site ; (3) redémarrer PokéBot. Supprimer la capture ne suffit pas : un secret vu une seule fois doit être considéré comme connu.</p>",
      sec: 1 },
    { type: "commande",
      titre: "Prédire ce que comprend /cote",
      enonce: "<p>Le bot prend le dernier mot contenant un chiffre comme numéro, et le reste comme nom. Que comprend-il pour : (1) <code>/cote Dracaufeu ex 006</code> ; (2) <code>/cote Pikachu 25/165</code> ; (3) <code>/cote Mew</code> ?</p>",
      solution: "<ol><li>Nom « dracaufeu ex », numéro « 006 ».</li><li>Nom « pikachu », numéro « 25/165 ».</li><li>Aucun mot ne contient de chiffre : nom « mew », pas de numéro. Le bot cherchera donc par nom seul et proposera sans doute plusieurs cartes possibles.</li></ol>",
      sec: 4 },
    { type: "commande",
      titre: "Normaliser un nom de salon",
      enonce: "<p>La fonction <code>n</code> met en minuscules, retire les accents, puis supprime tout ce qui n'est pas lettre ou chiffre. Que donne-t-elle pour « 📈 Cotes-qui-bougent » et pour « Séries Écarlate » ?</p>",
      solution: "<p>« 📈 Cotes-qui-bougent » → <code>cotesquibougent</code> (l'emoji, l'espace et les tirets disparaissent).<br>« Séries Écarlate » → <code>seriesecarlate</code>.<br>Comme la liste attendue est normalisée de la même façon, « cotes-qui-bougent » donne aussi <code>cotesquibougent</code> : les deux correspondent.</p>",
      sec: 5 }
  ]
});
