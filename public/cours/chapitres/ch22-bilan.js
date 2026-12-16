COURS.chapitre({
  id: "bilan",
  titre: "Bilan : ce que tu sais faire maintenant",
  resume: "La carte des connaissances du cours, une liste de compétences à cocher honnêtement, et des mises en situation qui mélangent tous les chapitres.",
  niveau: "intermédiaire",
  duree: "45 min",
  html: `
<p class="chapo">Savoir réciter un chapitre n'est pas le but. Le but est de pouvoir, face à un problème réel de PokéBot, dire ce qui se passe, où regarder et ce qu'on peut faire sans risque. Ce chapitre sert à le vérifier.</p>

<h2>La carte d'ensemble</h2>
<p>Si tu as suivi le cours, tu peux maintenant relier toutes les pièces :</p>
<div class="schema"><pre>eBay / Vinted / TCGdex ──► tâches de fond (ch. 10) ──► prices.db (ch. 4)
                                                        │
                                          cote.js : médiane robuste (ch. 7)
                                                        │
         navigateur (ch. 5) ◄── routes Express + sécurité (ch. 3, 6) ──► Discord (ch. 11)

 tout cela tourne sur une machine (Pi ch. 13 / PC ch. 17), jointe par Cloudflare (ch. 14),
 sauvegardée (ch. 15), mise à jour par GitHub (ch. 16) et dépannée avec la page Santé (ch. 18)</pre></div>

<h2>Liste de compétences</h2>
<p>Relis chaque ligne et réponds honnêtement « je sais l'expliquer à quelqu'un d'autre » ou « pas encore ». Pour les « pas encore », le chapitre à relire est entre parenthèses.</p>
<h3>Comprendre</h3>
<ul>
<li>Expliquer la différence entre client et serveur, front et back (1).</li>
<li>Dire pourquoi un secret n'est jamais dans <code>public/</code> ni sur GitHub (1, 6, 16).</li>
<li>Expliquer comment un mot de passe est stocké et pourquoi un cookie ne contient pas ton rôle (6).</li>
<li>Décrire comment une annonce devient une vente, puis une cote (4, 7, 10).</li>
<li>Expliquer pourquoi la médiane résiste mieux que la moyenne aux prix aberrants (7).</li>
<li>Expliquer pourquoi PokéBot ne lit pas les ventes terminées d'eBay et comment il s'en passe (8, 10).</li>
<li>Expliquer le quota eBay : 5 000, 4 950, journée du Pacifique (8).</li>
<li>Dire à quoi sert un tunnel et ce que signifient les erreurs 502 et 530 (14).</li>
<li>Expliquer pourquoi on ne copie pas <code>prices.db</code> à la main (4, 15).</li>
<li>Décrire le chemin d'une modification, de la branche à la machine du site (16).</li>
</ul>
<h3>Agir (sans rien casser)</h3>
<ul>
<li>Ouvrir un terminal, se placer dans le bon dossier et lire un fichier (terminal).</li>
<li>Classer une commande : lecture seule, agit sur le site, ou destructive (terminal).</li>
<li>Lire le journal et trouver une ligne « Blocage » ou une erreur (13, 18).</li>
<li>Faire le tour de la page Santé des tâches et dire quelle ligne est inquiétante (10, 18).</li>
<li>Vérifier qu'une sauvegarde est récente et saine (15).</li>
<li>Lire une fonction JavaScript et la résumer en une phrase (lire le code).</li>
</ul>
<h3>Décider</h3>
<ul>
<li>Savoir quand il faut s'arrêter et demander (secret fuité, base abîmée, deux machines allumées).</li>
<li>Savoir ce qu'il faut vérifier avant une manipulation risquée : une sauvegarde de moins de 24 h (15, 18).</li>
<li>Savoir quelles décisions ne se changent pas sans ton accord : <code>CLAUDE.md</code> (2).</li>
</ul>

<div class="note"><p>Si tu n'as pas pu cocher au moins les trois quarts, ce n'est pas un échec : relis les chapitres indiqués et refais leur quiz. La page « Ma progression » te montre où tu en es.</p></div>

<h2>Comment les mises en situation fonctionnent</h2>
<p>Le quiz ci-dessous ne répète pas les chapitres : chaque question décrit une situation, comme dans la vraie vie, et il faut choisir la bonne explication ou le bon geste. Chaque correction renvoie au chapitre où la réponse se construit. Les exercices qui suivent sont plus ouverts : écris d'abord ta réponse, sur papier ou dans ta tête, puis compare.</p>

<h2>Et après ?</h2>
<ul>
<li><strong>Lis le vrai code, par petits morceaux.</strong> Ouvre <code>server.js</code>, cherche <code>app.get(</code> et lis une route en suivant la méthode du chapitre « Lire le JavaScript de PokéBot ».</li>
<li><strong>Observe le site en marche.</strong> Une fois par semaine, ouvre la page Santé des tâches et le journal : tu apprendras à reconnaître ce qui est normal.</li>
<li><strong>Pose des questions précises.</strong> Plutôt que « ça ne marche pas », donne : ce que tu vois, depuis quand, le message d'erreur exact et ce que tu as déjà essayé. Cette habitude est la compétence la plus utile de tout le cours.</li>
<li><strong>Revois les quiz après quelques jours.</strong> On retient bien mieux en revenant sur un sujet après une pause qu'en tout relisant d'une traite.</li>
</ul>
<p>Ce cours décrit PokéBot au 16 décembre 2026 ; le code évolue. Quand une page ne correspond plus au code, c'est le code qui fait foi.</p>
`});
