COURS.chapitre({
  id: "lire-code",
  titre: "Lire le JavaScript de PokéBot",
  resume: "Les briques du langage qu'on croise dans server.js et public/js : constantes, fonctions, conditions, listes, objets, async/await, expressions régulières.",
  niveau: "débutant",
  duree: "40 min",
  html: `
<p class="chapo">Pas besoin d'écrire du code pour comprendre PokéBot, mais il faut savoir <em>lire</em> les extraits des chapitres. Ce chapitre donne le petit dictionnaire qui manque : à la fin, tu peux lire une fonction de <code>server.js</code> et dire ce qu'elle fait.</p>

<div class="note"><p><strong>Si tu débutes</strong> : on lit du code comme une recette. On repère d'abord le nom de la fonction (ce qu'elle fait), puis ce qu'elle reçoit (les ingrédients), puis ce qu'elle renvoie (le plat). Les détails viennent ensuite.</p></div>

<h2>Les valeurs</h2>
<table>
<tr><th>Type</th><th>Exemple</th><th>À lire</th></tr>
<tr><td>Nombre</td><td><code>3333</code>, <code>0.85</code></td><td>Un nombre. Le point est la virgule décimale.</td></tr>
<tr><td>Texte (chaîne)</td><td><code>'Pikachu'</code> ou <code>"Pikachu"</code></td><td>Du texte entre guillemets simples ou doubles.</td></tr>
<tr><td>Booléen</td><td><code>true</code>, <code>false</code></td><td>Vrai ou faux.</td></tr>
<tr><td>Rien</td><td><code>null</code>, <code>undefined</code></td><td>« Aucune valeur ». <code>if (!row)</code> teste justement « il n'y a rien ».</td></tr>
<tr><td>Liste (tableau)</td><td><code>[3, 7, 14, 30, 90]</code></td><td>Plusieurs valeurs rangées dans l'ordre, entre crochets.</td></tr>
<tr><td>Objet</td><td><code>{ days: 7, count: 4 }</code></td><td>Des paires « nom : valeur » entre accolades, comme le JSON du chapitre 1.</td></tr>
</table>
<p>Pour lire une valeur dans un objet, on met un point : <code>est.median</code> = « la valeur nommée <code>median</code> de <code>est</code> ». Pour une liste : <code>liste[0]</code> est le <em>premier</em> élément (on compte à partir de 0) et <code>liste.length</code> le nombre d'éléments.</p>

<h2>Les noms : const et let</h2>
<pre><code>const GOOD_DEAL_MAX = 0.85;   // ne changera plus
let n = 0;                      // peut changer : n++ ajoute 1</code></pre>
<p>Les noms en MAJUSCULES sont des réglages fixes. Un nom comme <code>escHtml</code> ou <code>checkNextEbaySale</code> se lit en mots : « échapper le HTML », « vérifier la prochaine vente eBay ».</p>

<h2>Les fonctions</h2>
<p>Une fonction est une recette nommée. Deux écritures équivalentes existent :</p>
<pre><code>function median(prices) { … return resultat; }
const median = (prices) =&gt; { … return resultat; };</code></pre>
<p>La flèche <code>=&gt;</code> se lit « donne ». <code>(req, res) =&gt; { … }</code> signifie « une fonction qui reçoit la demande <code>req</code> et la réponse <code>res</code> ». <code>return</code> est ce que la fonction renvoie. Une fonction sans nom, passée à une autre, s'appelle un <strong>rappel</strong> (callback) : « fais ceci quand tu auras fini ».</p>
<pre data-source="chapitre 3"><code>app.get('/robots.txt', (req, res) =&gt; res.type('text/plain').send('User-agent: *\\nDisallow: /\\n'));</code></pre>
<p>Lecture : « quand une demande GET arrive sur <code>/robots.txt</code>, réponds du texte : <em>User-agent: *</em>, saut de ligne, <em>Disallow: /</em> ». Le <code>\\n</code> est un saut de ligne. Les points enchaînent les appels : <code>res.type(...)</code> règle le type, puis <code>.send(...)</code> envoie.</p>

<h2>Les conditions</h2>
<table>
<tr><th>Écriture</th><th>Se lit</th></tr>
<tr><td><code>if (x) { … } else { … }</code></td><td>Si x est vrai… sinon…</td></tr>
<tr><td><code>!x</code></td><td>Non x (« pas »).</td></tr>
<tr><td><code>a &amp;&amp; b</code></td><td>a ET b.</td></tr>
<tr><td><code>a || b</code></td><td>a OU b ; aussi « a, sinon b » : <code>process.env.PORT || 3333</code>.</td></tr>
<tr><td><code>===</code>, <code>!==</code></td><td>Égal, différent (strictement).</td></tr>
<tr><td><code>&lt;</code>, <code>&gt;</code>, <code>&gt;=</code></td><td>Plus petit, plus grand, plus grand ou égal.</td></tr>
<tr><td><code>cond ? a : b</code></td><td>Si cond, alors a, sinon b.</td></tr>
<tr><td><code>obj?.champ</code></td><td>Le champ de obj, <em>s'il existe</em> (sinon rien, sans erreur).</td></tr>
</table>
<p>Exemple réel du chapitre 7 :</p>
<pre data-source="cote.js"><code>if (ratio &lt; GOOD_DEAL_MAX) return { verdict: 'good', label: 'Bonne affaire' };
if (ratio &gt; TOO_EXPENSIVE_MIN) return { verdict: 'expensive', label: 'Trop cher' };
return { verdict: 'fair', label: 'Prix juste' };</code></pre>
<p>Lecture : « si le rapport est sous 0,85, renvoie <em>bonne affaire</em> ; sinon, s'il dépasse 1,15, renvoie <em>trop cher</em> ; sinon, renvoie <em>prix juste</em> ». La première condition qui est vraie arrête la fonction (<code>return</code>).</p>

<h2>Les listes : filter, map, find</h2>
<p>Au lieu de boucler à la main, le code demande à une liste de se transformer :</p>
<table>
<tr><th>Écriture</th><th>Se lit</th></tr>
<tr><td><code>ventes.filter(s =&gt; s.price &gt; 0)</code></td><td>Garde les ventes dont le prix est positif.</td></tr>
<tr><td><code>ventes.map(s =&gt; s.price)</code></td><td>Fabrique une liste des prix.</td></tr>
<tr><td><code>ventes.find(s =&gt; s.id === 4)</code></td><td>Trouve la première vente dont l'id est 4.</td></tr>
<tr><td><code>liste.includes(7)</code></td><td>Vrai si 7 est dans la liste.</td></tr>
<tr><td><code>for (const s of ventes) { … }</code></td><td>Pour chaque vente <code>s</code>, fais…</td></tr>
</table>
<p><code>s =&gt; s.price &gt; 0</code> est une mini-fonction : « pour un élément s, donne <em>s.price &gt; 0</em> ». Exemple du chapitre 7 : <code>sales.filter(s =&gt; s.at &gt; now - days * DAY_MS)</code> garde les ventes plus récentes que <code>days</code> jours.</p>

<h2>Le temps long : async, await, try, catch</h2>
<p>Lire la base ou appeler eBay prend du temps. <code>await</code> signifie « attends ce résultat avant de continuer » ; il ne s'écrit que dans une fonction marquée <code>async</code> (chapitre 3).</p>
<pre data-source="chapitre 6"><code>const hash = await bcrypt.hash(ADMIN_PASS, 10);</code></pre>
<p>« Calcule le hachage du mot de passe, attends le résultat, range-le dans <code>hash</code> ».</p>
<pre><code>try {
  const r = await fn();
  await dbRun('COMMIT');
} catch (e) {
  await dbRun('ROLLBACK');
}</code></pre>
<p><code>try</code> : « essaie ». <code>catch</code> : « si une erreur arrive, fais ceci à la place ». C'est exactement la protection « tout ou rien » des transactions (chapitre 4). <code>throw</code> signale une erreur.</p>

<h2>Charger du code : require, module.exports</h2>
<p><code>const express = require('express');</code> = « charge la bibliothèque express ». <code>module.exports = { computeCote, verdictFor };</code> en bas de <code>cote.js</code> = « voici les fonctions que les autres fichiers ont le droit d'utiliser ». Côté navigateur, les fichiers de <code>public/js/</code> n'utilisent pas ça : ils partagent le même espace (chapitre 5).</p>

<h2>Les textes avec des trous : les accents graves</h2>
<p>Un texte écrit entre <strong>accents graves</strong> (&#96;comme ceci&#96;) peut contenir des morceaux calculés, marqués <code>$&#123; … &#125;</code> :</p>
<pre><code>console.log(&#96;PokéBot démarré sur http://localhost:$&#123;PORT&#125;&#96;);</code></pre>
<p>Si <code>PORT</code> vaut 3333, le message est « PokéBot démarré sur http://localhost:3333 ». On dit aussi qu'on <em>concatène</em> avec <code>+</code> : <code>'/api/db/' + id</code> colle deux textes.</p>

<h2>Les expressions régulières</h2>
<p>Entre deux barres obliques, un motif de recherche : <code>/\\bproxy\\b/i</code> cherche le mot « proxy » (<code>\\b</code> : limite de mot ; <code>i</code> : sans distinguer majuscules et minuscules). Quelques signes : <code>\\d</code> un chiffre, <code>+</code> « un ou plusieurs », <code>?</code> « facultatif », <code>|</code> « ou », <code>[2-9]</code> un chiffre de 2 à 9, <code>( )</code> un groupe retenu. Tu n'as pas besoin de les écrire : quand une regex apparaît, le texte autour la traduit.</p>

<h2>Une méthode pour lire une fonction inconnue</h2>
<ol>
<li><strong>Le nom et le commentaire</strong> au-dessus (en français, souvent datés) disent le but.</li>
<li><strong>Les paramètres</strong> entre parenthèses sont les ingrédients ; <code>return</code> est le résultat.</li>
<li><strong>Repère les conditions</strong> (<code>if</code>) : ce sont les règles.</li>
<li><strong>Repère les appels</strong> (<code>dbAll</code>, <code>axios.get</code>, <code>res.json</code>) : ce sont les effets sur le monde (base, réseau, réponse).</li>
<li>Pour un nom inconnu, <strong>cherche-le</strong> dans le projet (<code>Ctrl+Maj+F</code>) : sa définition ou le chapitre du cours qui en parle.</li>
<li>Reformule en une phrase. Si tu n'y arrives pas, ne force pas : note la question.</li>
</ol>

<details class="quiz"><summary>Question : que fait <code>const n = items.filter(i =&gt; i.status === 'active').length;</code> ?</summary>
<p>Elle garde seulement les éléments dont le statut est « active », puis compte combien il y en a (<code>.length</code>) : <code>n</code> est le nombre d'annonces actives.</p></details>
`});
