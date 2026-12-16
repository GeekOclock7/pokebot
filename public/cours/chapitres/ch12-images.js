COURS.chapitre({
  id: "images",
  titre: "La comparaison de photos (OpenCV)",
  resume: "Comment PokéBot vérifie qu'une photo d'annonce montre bien la bonne carte : points-clés ORB, worker séparé, seuils et limites connues.",
  niveau: "intermédiaire",
  duree: "30 min",
  html: `
<p class="chapo">Un titre d'annonce peut mentir ou se tromper, une photo est plus difficile à fausser. PokéBot compare donc la photo d'une annonce à l'image officielle de la carte. Ce chapitre explique la méthode, pourquoi elle tourne dans un « worker » à part, et ce qu'elle ne sait pas faire.</p>
<div class="note"><strong>Si tu débutes</strong>, retiens : PokéBot repère dans la photo d'annonce et dans l'image officielle de la carte des petits détails reconnaissables, puis compte combien se correspondent de façon cohérente. Beaucoup de correspondances = même carte. Ce calcul est lourd, alors il est fait « à côté » du site (dans un <em>worker</em>) pour ne pas le figer. Et la photo n'est qu'un indice parmi d'autres, jamais le seul juge.</div>

<h2>À quoi ça sert</h2>
<p>La comparaison de photos (fichier <code>image-match.js</code>) intervient à deux endroits :</p>
<ul>
  <li><strong>Alertes Vinted</strong> : l'alerte Discord indique « Même visuel que la référence (~72 %) » ou « Visuel différent » (seuil de 50 %, dans <code>buildVintedEmbed</code>) ;</li>
  <li><strong>Contrôle des ventes</strong> : <code>saleRejectReason</code> écarte une vente dont la photo ressemble trop peu à la carte attendue (<a href="#/taches">chapitre 10</a>).</li>
</ul>
<p>La référence est l'image officielle de la carte, récupérée chez TCGdex (<code>getCardImageUrl</code>, en haute définition : <code>…/high.png</code>, <a href="#/vinted-tcg">chapitre 9</a>). Pour une photo eBay, le code demande la version plus grande (<code>s-l500</code>, 500 pixels) en réécrivant son adresse.</p>

<h2>Pourquoi pas un simple « hash » d'image ?</h2>
<p>La première version découpait la photo en zones et calculait un <em>hash</em> (empreinte, <a href="#/glossaire">glossaire</a>) et des couleurs moyennes. Résultat mesuré le 3 octobre 2026 : <strong>56 à 73 % pour tout</strong>, bonnes et mauvaises annonces confondues. La raison : sur Vinted la carte est rarement cadrée comme l'image officielle : elle est penchée, dans une pochette, sur une table, avec un doigt dessus. Comparer deux images « pixel par pixel » échoue dès que le cadrage change.</p>
<div class="note">Deux modèles d'intelligence artificielle généralistes (MobileNet, puis CLIP), des programmes entraînés à reconnaître le contenu des images, ont aussi été essayés puis rejetés : ils distinguaient mal deux illustrations Pokémon différentes (commentaire du code). La méthode retenue est plus « classique » et plus légère.</div>

<h2>Les points-clés : la méthode ORB</h2>
<p><strong>OpenCV</strong> est une bibliothèque de vision par ordinateur (des outils pour faire « voir » et analyser des images à un programme). PokéBot utilise sa version JavaScript compilée en WebAssembly (un format qui permet de faire tourner rapidement, dans Node ou un navigateur, du code écrit à l'origine dans un autre langage) (<code>@techstark/opencv-js</code>, <a href="#/serveur">chapitre 3</a>). La méthode, <strong>ORB</strong> (le nom d'un algorithme, c'est-à-dire d'une méthode de calcul, connu en vision par ordinateur), procède ainsi :</p>
<ol>
  <li><strong>Détecter des points-clés</strong> dans chaque image : des endroits reconnaissables (coins, détails de l'illustration). Chaque point reçoit une « description » numérique (un descripteur) qui reste la même si l'image est tournée ou agrandie.</li>
  <li><strong>Apparier</strong> les points de la référence avec ceux de la photo : pour chaque point, on cherche les 2 plus proches voisins et on ne garde la correspondance que si le meilleur est nettement meilleur que le second (le « test de Lowe », ici ratio 0,75). Cela élimine les correspondances ambiguës.</li>
  <li><strong>Vérifier la cohérence géométrique</strong> : si c'est la même carte, les points appariés se déduisent les uns des autres par une transformation (rotation, échelle, perspective) : l'<strong>homographie</strong>. L'algorithme RANSAC la cherche en ignorant les points aberrants ; les points qui s'y conforment s'appellent les <em>inliers</em> (« ceux qui sont dans le rang »).</li>
  <li><strong>Compter les inliers</strong> : plus il y en a, plus les deux images montrent la même chose.</li>
</ol>
<p>Image mentale : deux photos de la même carte sur une table, l'une de face, l'autre en biais. Tu repères les mêmes détails (un œil, un symbole) dans les deux, et tu constates qu'ils sont tous « décalés de la même façon ». Deux cartes différentes donnent quelques coïncidences isolées, sans cohérence d'ensemble.</p>
<pre data-source="image-match.js : réglages"><code>const MAX_SIDE = 600;           // taille de travail (px) : assez de détails, calcul rapide
const ORB_FEATURES = 1500;      // nombre maximal de points-clés par image
const LOWE_RATIO = 0.75;
const FULL_SCORE_INLIERS = 30;  // 30 points concordants ou plus = 100 %</code></pre>

<h3>Du nombre de points au pourcentage</h3>
<p>Le score est un pourcentage de 0 à 100, le <strong>meilleur de deux mesures</strong> :</p>
<table>
<tr><th>Mesure</th><th>Image de référence utilisée</th><th>100 % à partir de…</th></tr>
<tr><td>Illustration seule</td><td>zone de l'illustration (haut de la carte, hors cadre et texte)</td><td>30 inliers</td></tr>
<tr><td>Carte entière</td><td>l'image complète</td><td>60 inliers</td></tr>
</table>
<p>Le cadre et les textes étant en partie communs à toutes les cartes d'une série, les points trouvés sur la carte entière comptent « double » (il en faut 60 pour atteindre 100 %). Le 21 octobre 2026, avec les images officielles TCGdex (carte entière) comme référence, l'illustration seule ne retrouvait plus rien (70 ventes écartées « photo différente (0 %) » à tort). Mesuré sur 6 cartes : bonne carte entre 19 et 251 points, autre carte 13 au plus. Le code ne découpe l'illustration que si l'image de référence a bien les proportions d'une carte (rapport largeur/hauteur ≈ 0,716), pas pour un coffret.</p>
<pre data-source="image-match.js : imageSimilarityLocal (raccourci)"><code>const full = Math.round(await countInliers(ref.full, cand) * 100 / FULL_CARD_SCORE_INLIERS);   // 60
const art  = ref.crop ? Math.round(await countInliers(ref.crop, cand) * 100 / FULL_SCORE_INLIERS) : 0;   // 30
return Math.min(100, Math.max(full, art));        // meilleur des deux, plafonné à 100
// null (et non 0) = « comparaison impossible » : image illisible, trop petite…</code></pre>
<div class="attention">Le <code>null</code> compte : « je n'ai pas pu comparer » est très différent de « les photos ne se ressemblent pas ». Dans <code>saleRejectReason</code>, un <code>null</code> ne rejette jamais une vente (sauf le cas strict des titres Vinted sans numéro).</div>

<h2>Les images en mémoire : traitement avec sharp</h2>
<p>Avant OpenCV, l'image est préparée avec <code>sharp</code>, une bibliothèque rapide de traitement d'images : redimensionnement à 600 pixels de côté au maximum, passage en niveaux de gris, extraction des pixels bruts. Les points de la <strong>référence</strong> sont gardés en mémoire (<code>_refCache</code>, 300 références au plus, ~100 Ko chacune), pour ne pas les recalculer à chaque annonce de la même carte ; la plus ancienne est libérée explicitement (<code>des.delete()</code>), car la mémoire d'OpenCV n'est pas gérée automatiquement par JavaScript.</p>
<div class="securite">Le téléchargement des images est fait avec <code>maxRedirects: 0</code> : le serveur refuse de suivre une redirection. Sans cela, une adresse d'image publique pourrait rediriger vers une adresse interne du réseau (une attaque appelée <strong>SSRF</strong>), et faire lire au serveur ce qu'un visiteur ne devrait pas voir.</div>

<h2>Le worker : ne pas figer le site</h2>
<p>Le calcul d'OpenCV est <strong>synchrone</strong> : tant qu'il tourne, Node.js, qui n'a qu'un fil, ne fait rien d'autre (<a href="#/serveur">chapitre 3</a>). Sur le Pi, une comparaison bloquait tout le serveur 1 à 1,7 seconde, à chaque vente détectée : le site se figeait. Depuis le 7 novembre 2026, le calcul tourne dans un <strong>worker thread</strong> : un second « fil » de Node, séparé du principal, avec sa propre mémoire. Pour reprendre l'image du chapitre 3 : on embauche un deuxième cuisinier, dans une autre cuisine, rien que pour ce plat long à préparer. Les deux se passent des messages (<code>postMessage</code>) : « voici la commande », « voici le résultat ».</p>
<div class="schema"><pre>  Fil principal (le site)                      Worker (image-match.js)
  ───────────────────────                      ───────────────────────
  imageSimilarity(ref, photo)
    └─ met la tâche en file d'attente
       postMessage({ id, ref, cand }) ───────►  télécharge, décode (sharp), ORB
                                                 appariement, homographie
       ◄──────────── postMessage({ id, score })
  la promesse est résolue avec le score</pre></div>
<p>Le même fichier sert aux deux rôles : en haut il détecte s'il est le fil principal ou le worker (<code>isMainThread</code>), et lance sa propre copie en worker (<code>new Worker(__filename, …)</code>). Règles de gestion, toutes dans le code :</p>
<ul>
  <li><strong>Un seul worker, une comparaison à la fois</strong> (file <code>_queue</code>) : pas de rafale.</li>
  <li><strong>Délai de 60 s</strong> : si une comparaison dure trop, elle est abandonnée et le worker est arrêté puis recréé à la prochaine demande.</li>
  <li><strong>Arrêt après 3 min d'inactivité</strong> (<code>WORKER_IDLE_MS</code>) : OpenCV garde environ 100 Mo ; sur 1 Go de mémoire, cela poussait le reste vers la mémoire d'échange (la carte SD) et figeait le site (constat du 6 décembre 2026). Le worker est relancé à la comparaison suivante.</li>
  <li><strong>Repli</strong> : si le worker plante 5 fois, ou ne peut pas démarrer, le calcul se fait dans le fil principal, comme avant.</li>
</ul>
<p>Les scores sont identiques avec ou sans worker : seul l'endroit du calcul change.</p>

<h2>Les seuils dans le code</h2>
<table>
<tr><th>Seuil</th><th>Valeur</th><th>Où</th><th>Effet</th></tr>
<tr><td>« Même visuel »</td><td>50 %</td><td><code>buildVintedEmbed</code></td><td>texte de l'alerte Discord</td></tr>
<tr><td><code>PHOTO_MIN_SIMILARITY</code></td><td>30 %</td><td><code>saleRejectReason</code></td><td>en dessous, vente écartée (« photo différente »)</td></tr>
<tr><td><code>PHOTO_STRICT_SIMILARITY</code></td><td>60 %</td><td><code>saleRejectReason</code></td><td>exigé pour une annonce Vinted sans numéro dans une série où le nom est ambigu</td></tr>
</table>
<p>Le seuil bas (30 %) est volontaire : les mauvaises cartes tombent vers 0-30 %, mais une bonne carte en <em>toploader</em> (étui rigide en plastique transparent, qui fait des reflets) ou mal cadrée peut descendre vers 45 % (mesuré le 11 octobre 2026). Mieux vaut laisser passer un doute que perdre de vraies ventes.</p>

<h2>Les limites connues</h2>
<ul>
  <li><strong>Cartes dorées, alternatives (illustration différente de la version normale), Set de Base, réimpressions « 30 ans »</strong> : la bonne carte peut tomber à 0-28 %. Le 22 novembre 2026, on a donc décidé que si le titre contient le numéro complet exact (« 141/103 »), la photo seule n'écarte plus la vente, sauf prix anormalement bas (moins de 40 % de la cote, <code>suspiciouslyCheap</code>).</li>
  <li>La passation du 15/12 note aussi que sur les réimpressions 30 ans la comparaison est « inutile » : 7-8 % de ressemblance même pour la bonne carte.</li>
  <li>Une photo de plusieurs cartes, un lot, une photo très sombre ou floue : peu de points, score bas.</li>
  <li>Une annonce sans photo, ou une carte sans image de référence : <code>null</code>, pas de conclusion.</li>
</ul>
<div class="astuce">À retenir : la photo est <strong>un indice parmi d'autres</strong> (titre, numéro, langue, prix), pas un juge. Le code combine ces indices et préfère, quand ils se contredisent, ne pas écarter une vente sur la seule photo.</div>

<details class="quiz"><summary>Question : pourquoi calculer la ressemblance dans un worker plutôt que dans le fil principal ?</summary>
<p>Parce que le calcul d'OpenCV est synchrone : il bloquerait Node.js 1 à 1,7 s sur le Pi, et pendant ce temps le site ne répondrait plus. Dans un worker, le fil principal continue de servir les pages.</p></details>
<details class="quiz"><summary>Question : une photo obtient 0 % ; l'annonce est-elle forcément la mauvaise carte ?</summary>
<p>Non. Cartes dorées ou alternatives, réimpressions 30 ans, cadrage extrême ou lot peuvent donner 0 % pour la bonne carte. C'est pourquoi un titre avec le numéro complet exact peut sauver la vente, et pourquoi un résultat <code>null</code> (comparaison impossible) n'écarte rien.</p></details>
`});
