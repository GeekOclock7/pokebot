COURS.chapitre({
  id: "bienvenue",
  titre: "Bienvenue et mode d'emploi",
  resume: "À quoi sert ce cours, comment le lire, et les conventions utilisées.",
  niveau: "débutant",
  duree: "5 min",
  html: `
<p class="chapo">Ce cours a un but : qu'à la fin, tu comprennes <strong>tout</strong> ce qui fait tourner PokéBot, du clic sur le site jusqu'à la petite carte électronique qui l'héberge, sans zone d'ombre.</p>

<h2>Pour qui, et pour quoi faire</h2>
<p>Tu utilises PokéBot tous les jours, mais le code a été écrit au fil de dizaines de conversations avec Claude (une intelligence artificielle qui écrit du code à ta demande). Résultat : un projet de plus de 22 000 lignes dont tu connais le comportement, pas forcément le fonctionnement interne. Ce cours comble cet écart.</p>
<p>Il part de zéro quand il le faut (ce qu'est un serveur, une base de données, une API), puis descend dans le vrai code du projet. Chaque notion est expliquée <em>avec un exemple tiré de PokéBot</em>, pas avec un exemple abstrait.</p>

<h2>Tu n'as jamais programmé ? Lis ceci d'abord</h2>
<p>Ce cours est écrit pour être suivi sans aucune connaissance en informatique. Quelques conseils pour ne pas décrocher :</p>
<ul>
  <li><strong>Les blocs de code sont facultatifs.</strong> Le texte autour dit toujours, en français, ce que fait le code. À la première lecture, tu peux sauter les blocs gris et ne lire que les explications.</li>
  <li><strong>Un mot inconnu ?</strong> Le <a href="#/glossaire">glossaire</a> l'explique en une phrase et dit dans quel chapitre il est détaillé. La recherche en haut de page marche aussi.</li>
  <li><strong>Les chapitres marqués « intermédiaire »</strong> vont plus loin dans le code. Chacun commence par un encadré « Si tu débutes » qui résume l'essentiel en quelques lignes : si tu ne lis que ça, tu as déjà compris l'idée.</li>
  <li><strong>Les dates</strong> (par exemple « 9 décembre 2026 ») viennent des commentaires du code et de l'historique du projet : elles disent quand une correction a été faite, et souvent pourquoi.</li>
</ul>
<p>Quelques noms reviennent souvent, autant les connaître tout de suite :</p>
<table>
<tr><th>Nom</th><th>Ce que c'est</th></tr>
<tr><td><strong>Le dépôt</strong> (<code>GeekOclock7/pokebot</code>)</td><td>Le dossier qui contient tout le code de PokéBot, avec l'historique de ses modifications. Il est rangé sur <strong>GitHub</strong>, un site qui héberge du code (<a href="#/deploiement">chapitre 16</a>).</td></tr>
<tr><td><strong>Le Pi</strong></td><td>Le Raspberry Pi, le petit ordinateur qui fait tourner le site chez toi (<a href="#/raspberry">chapitre 13</a>).</td></tr>
<tr><td><strong>CLAUDE.md</strong></td><td>Un fichier de consignes pour Claude : il liste les règles du projet et tes « décisions fixes » (ce qui ne se change pas sans ton accord).</td></tr>
<tr><td><strong>La passation</strong></td><td>Le fichier <code>passation/PASSATION.md</code> : le carnet de bord du projet (état actuel, travaux en cours, points à clarifier). Quand le cours dit « la passation du 15/12 note… », il cite ce carnet.</td></tr>
<tr><td><strong>Une PR</strong> (PR 28, PR 29…)</td><td>Une « pull request » : une proposition de modification du code, numérotée, que tu relis puis acceptes sur GitHub (<a href="#/deploiement">chapitre 16</a>).</td></tr>
</table>

<h2>Comment lire</h2>
<ul>
  <li><strong>Dans l'ordre</strong> la première fois : les chapitres 1 à 3 posent le vocabulaire utilisé partout ensuite.</li>
  <li><strong>Dans le désordre</strong> ensuite : chaque chapitre précise ce qu'il suppose connu. Utilise la recherche en haut de page.</li>
  <li>Tu peux t'arrêter après le chapitre 2 si tu veux juste la vue d'ensemble.</li>
  <li>Dès que tu rencontres une commande à taper ou un morceau de code qui te bloque, passe par les deux annexes faites pour ça : <a href="#/terminal">Le terminal : premiers pas</a> et <a href="#/lire-code">Lire le JavaScript de PokéBot</a>. Elles se lisent en 30 à 40 minutes chacune, et tu peux les faire avant le chapitre 3.</li>
</ul>

<h2>Comment apprendre vraiment</h2>
<p>Lire ne suffit pas : on croit comprendre, puis on ne sait plus l'expliquer. Voici une méthode simple, qui s'appuie sur les questions « Vérifie-toi » glissées dans chaque chapitre, après chaque section, et sur les exercices.</p>
<ol>
  <li><strong>Lis un chapitre</strong>, sans chercher à tout retenir. Note les mots qui t'échappent.</li>
  <li><strong>Réponds au quiz</strong> sans rouvrir le chapitre. Les erreurs sont utiles : la correction explique et renvoie au passage concerné.</li>
  <li><strong>Fais au moins un exercice</strong> en cherchant avant d'ouvrir la solution. Écrire ta réponse, même en une phrase, compte plus que la lire.</li>
  <li><strong>Reviens quelques jours plus tard</strong> sur les questions ratées : c'est ainsi que les connaissances restent.</li>
  <li><strong>Termine par le bilan</strong> : des situations réelles qui mélangent tous les chapitres.</li>
</ol>
<p>Compte environ 20 heures pour tout le cours, étalées sur plusieurs semaines. Un chapitre par séance est un bon rythme.</p>

<h2>Les encadrés</h2>
<div class="note">Une information utile pour comprendre le reste.</div>
<div class="astuce">La phrase à retenir si tu ne devais en garder qu'une.</div>
<div class="attention">Un piège réel rencontré dans ce projet (souvent la cause d'une vraie panne passée).</div>
<div class="securite">Un point de sécurité : où se trouve un secret, ce qu'il ne faut jamais faire.</div>

<h2>Les extraits de code</h2>
<p>Les blocs de code viennent du vrai dépôt <code>GeekOclock7/pokebot</code>. Au-dessus de chaque bloc, le nom du fichier indique d'où il vient. Les lignes qui commencent par <code>//</code> ou <code>#</code> sont des <strong>commentaires</strong> : des notes en français pour les humains, que l'ordinateur ignore. Ils sont parfois raccourcis (marqué par <code>…</code>) pour rester lisibles. Les numéros de ligne changent à chaque modification du projet : cherche plutôt le nom de la fonction dans le fichier.</p>
<pre data-source="Exemple : server.js"><code>const PORT = process.env.PORT || 3333;</code></pre>
<p>Traduction : « le numéro de porte du site (le <em>port</em>) est celui indiqué dans les réglages de la machine, ou 3333 s'il n'y en a pas ». Le <a href="#/bases">chapitre 1</a> explique comment lire ce genre de ligne.</p>

<div class="securite">
  <strong>Aucun secret dans ce cours.</strong> Tu y trouveras <em>où</em> sont rangés les mots de passe et les clés (le fichier <code>.env</code>, un simple fichier texte de réglages présent uniquement sur la machine du site), jamais leur valeur. Le dossier peut donc être partagé ou mis en ligne sans risque de ce côté.
</div>

<h2>Plan du cours</h2>
<table>
<tr><th>Partie</th><th>Ce que tu y apprends</th></tr>
<tr><td>Pour commencer</td><td>Le vocabulaire du web, PokéBot vu de haut, puis deux annexes à lire dans la foulée : le terminal (A) et le JavaScript de PokéBot (B).</td></tr>
<tr><td>Le cœur du programme</td><td>Serveur, base de données, interface, comptes, calcul de la cote.</td></tr>
<tr><td>Les données de l'extérieur</td><td>eBay, Vinted, TCGdex, tâches de fond, Discord, comparaison d'images.</td></tr>
<tr><td>Faire tourner le tout</td><td>Raspberry Pi, Cloudflare, sauvegardes, GitHub, migration vers le PC, dépannage.</td></tr>
<tr><td>Annexes</td><td>Le glossaire, à consulter quand un mot t'échappe.</td></tr>
<tr><td>Pour finir</td><td>Un bilan avec des mises en situation et une liste de compétences.</td></tr>
</table>

<details class="quiz"><summary>Petit test : où sont les mots de passe de PokéBot ?</summary>
<p>Dans un fichier <code>.env</code> (sur le Pi et sur le PC), jamais dans le code ni sur GitHub. Le fichier <code>.gitignore</code> empêche de l'envoyer par erreur. Chapitre 6 pour le détail.</p></details>
`});
