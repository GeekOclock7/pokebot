COURS.chapitre({
  id: "vinted-tcg",
  titre: "Vinted, TCGdex et CardMarket",
  resume: "Comment PokéBot lit les pages publiques de Vinted, d'où vient le catalogue des cartes (TCGdex), et pourquoi CardMarket n'est affiché qu'en comparaison.",
  niveau: "intermédiaire",
  duree: "35 min",
  html: `
<p class="chapo">eBay n'est pas la seule source. Ce chapitre présente les trois autres : Vinted (des annonces et des ventes), TCGdex (le catalogue de toutes les cartes françaises) et CardMarket (des prix de comparaison, lus indirectement).</p>
<div class="note"><strong>Si tu débutes</strong>, retiens : (1) Vinted n'a pas de porte officielle pour programmes, alors PokéBot lit ses pages publiques comme le ferait un visiteur, lentement ; (2) <strong>TCGdex</strong> est une base gratuite de toutes les cartes Pokémon, qui sert de catalogue de référence ; (3) les prix CardMarket sont affichés pour comparer, mais n'entrent jamais dans la cote.</div>

<h2>Vinted : lire une page comme un visiteur</h2>
<p>Vinted n'offre pas d'API publique. PokéBot fait donc ce que ferait ton navigateur : il demande la page de recherche, reçoit du <strong>HTML</strong> (le texte de la page, voir <a href="#/bases">chapitre 1</a>), et en extrait les annonces. On appelle ça du <em>scraping</em> (« grattage » de page). Il reste limité à des pages publiques, à faible rythme, sans contournement de protection.</p>

<h3>Une simple requête HTTP, Chromium en secours</h3>
<p>Au début, les pages étaient ouvertes dans Chromium (un vrai navigateur, piloté par le serveur, sans fenêtre visible). Le 1er novembre 2026, on a constaté que sur le Pi la page ouverte dans Chromium ne donnait plus aucune annonce, alors qu'une simple requête HTTP recevait la page complète. Depuis, l'ordre est inversé :</p>
<pre data-source="server.js : scrapeVintedSearch (raccourci)"><code>async function scrapeVintedSearch(query) {
  // adresse : https://www.vinted.fr/catalog?search_text=…&amp;order=newest_first (plus récentes d'abord)
  try {
    const res = await axios.get(url, { timeout: 30000, responseType: 'text', … });
    const items = parseVintedSearchHtml(String(res.data || ''));
    if (items.length) return vintedItemsFromRaw(items);
    console.warn(…'page reçue sans annonce, essai avec Chromium');
  } catch (e) { … }
  return scrapeVintedSearchBrowser(url);     // repli : Chromium
}</code></pre>
<p>Une requête HTTP coûte quelques Mo de mémoire ; Chromium en coûte des centaines. Sur un Pi à 1 Go, la différence est énorme.</p>

<h3>Trouver les annonces dans le HTML</h3>
<p>Chaque annonce de la page porte des repères stables, les attributs <code>data-testid</code> (posés par Vinted pour ses propres tests) : <code>product-item-id-123--overlay-link</code> pour le lien, <code>product-item-id-123--image--img</code> pour la photo. Le code les cherche avec des <strong>expressions régulières</strong> (des « motifs » de texte : par exemple <code>\d+</code> veut dire « un ou plusieurs chiffres »).</p>
<div class="attention"><strong>Piège réel (9 décembre 2026).</strong> Vinted a retiré l'attribut <code>title</code> du lien de l'annonce. Le texte « Nom, marque : …, état : …, 12,00 €, 13,40 € » n'existait plus que dans le <code>alt</code> de la photo (le texte de remplacement de l'image). Résultat : tous les titres lus étaient vides et le journal affichait « 0 de la carte » à chaque recherche pendant trois jours. Le correctif lit maintenant le <code>alt</code>. Un site qu'on lit sans API peut changer du jour au lendemain : c'est le prix de cette méthode.</div>
<p>Le premier prix du texte est le prix de l'article ; le second inclut la protection acheteur de Vinted. La cote veut le prix vendeur (décision fixe), donc le code garde le premier :</p>
<pre data-source="server.js : vintedItemsFromRaw"><code>const priceMatch = it.title.match(/(\d+(?:[.,]\d+)?)\s*€/);   // premier nombre suivi de « € »
const price = priceMatch ? parseFloat(priceMatch[1].replace(',', '.')) : null;
const name = it.title.split(',')[0].trim();                    // le nom : avant la 1re virgule</code></pre>

<h3>Lire une fiche d'annonce sans tout télécharger</h3>
<p>Pour savoir si une annonce est vendue, il faut ouvrir sa fiche. Une fiche Vinted pèse environ 420 Ko (kilooctets : 1 000 Ko font 1 Mo), mais les données utiles (bloc <strong>JSON-LD</strong>, un résumé normalisé du produit que les sites publient pour les moteurs de recherche) arrivent vers 110 Ko. <code>fetchVintedLd</code> reçoit la page morceau par morceau (<em>stream</em>) et <strong>coupe la connexion</strong> dès que le bloc est complet (ou au-delà de 2 Mo).</p>
<p>Quand l'annonce est vendue, il n'y a plus de bloc JSON-LD ; le code cherche alors des indices dans la page : un badge titré « Vendu », et les drapeaux <code>can_buy</code>, <code>is_reserved</code>, <code>is_hidden</code>. Les règles exactes de décision (dont la règle des 24 h) sont au <a href="#/taches">chapitre 10</a>.</p>
<div class="note">Le 21 octobre 2026, une <strong>fuite mémoire</strong> (de la mémoire occupée puis jamais rendue, qui s'accumule jusqu'à saturer) faisait planter le serveur toutes les 1 h 35 (« heap out of memory » : « plus de mémoire disponible ») : la description extraite gardait en mémoire toute la page (~3 Mo) à laquelle elle était rattachée. Le code en fait maintenant une copie indépendante (<code>Buffer.from(desc, 'utf8').toString('utf8')</code>). Un détail invisible, mais vital sur 1 Go.</div>

<h3>Seulement les annonces françaises</h3>
<p>vinted.fr montre aussi des annonces d'Italie, d'Espagne ou d'Allemagne, dont le titre ne dit pas la langue (« Carta Pokémon… »). Le code devine la langue du <em>vendeur</em> d'après ses petits mots courants : il compte, pour chaque langue, combien de mots d'une liste propre apparaissent dans le titre.</p>
<pre data-source="server.js : guessLang (raccourci)"><code>const LANG_WORDS = {
  fr: ['le', 'les', 'des', 'du', 'et', 'pour', 'avec', 'tres', 'bon', 'etat', 'neuf', 'vends', 'envoi', …],
  it: ['lo', 'gli', 'di', 'della', 'per', 'spedizione', 'carta', 'nuova', …],
  …
};
// le score le plus haut gagne ; à égalité, on garde le français</code></pre>
<p>Exemple : « Carta Pokémon Dracaufeu nuova spedizione » contient trois mots italiens (carta, nuova, spedizione) et aucun français : annonce écartée. Si le titre ne suffit pas, la description de l'annonce est lue et jugée de la même façon.</p>

<h3>Les alertes Vinted</h3>
<p>Une alerte (table <code>vinted_watches</code>) dit : « préviens-moi si cette carte passe sous tel prix ». La tâche <code>vinted-watches</code> se réveille toutes les 15 s, mais chaque alerte n'est relue que lorsque son propre intervalle est écoulé, avec 3 s de pause entre deux recherches. Pour chaque nouvelle annonce sous le seuil :</p>
<div class="flow">
  <div class="box">Recherche Vinted<small>plus récentes d'abord</small></div><span class="arrow">→</span>
  <div class="box">Bonne carte ?<small>nom, numéro, français</small></div><span class="arrow">→</span>
  <div class="box">Photo comparée<small>chapitre 12</small></div><span class="arrow">→</span>
  <div class="box">Verdict<small>prix ÷ cote</small></div><span class="arrow">→</span>
  <div class="box">Discord<small>chapitre 11</small></div>
</div>
<p>Le verdict vient de <code>verdictFor</code> dans <code>cote.js</code> : le prix est divisé par l'estimation récente de la carte.</p>
<table>
<tr><th>Rapport prix / cote</th><th>Verdict</th></tr>
<tr><td>moins de 85 % (<code>GOOD_DEAL_MAX = 0.85</code>)</td><td>🟢 Bonne affaire</td></tr>
<tr><td>de 85 à 115 %</td><td>🟡 Prix juste</td></tr>
<tr><td>plus de 115 % (<code>TOO_EXPENSIVE_MIN = 1.15</code>)</td><td>🔴 Trop cher</td></tr>
<tr><td>moins de 5 ventes</td><td>⚪ Pas assez de ventes</td></tr>
</table>
<p>Dans « Sous la cote », une annonce à moins de 25 % de la cote est marquée suspecte (<code>suspect: l.price &lt; 0.25 * it.value</code>) : trop belle pour être vraie, souvent une autre carte ou une arnaque.</p>
<p>Les annonces lues par les alertes servent aussi d'historique : elles sont enregistrées dans <code>tracked_listings</code> (<code>recordVintedListings</code>) et suivies jusqu'à la vente. D'autres tâches cherchent sur Vinted sans alerte : <code>vinted-cards</code> (cartes suivies, puis séries, puis tout le catalogue, une recherche toutes les 5 min au plus), plafonnée à 5 500 annonces Vinted suivies.</p>

<h2>TCGdex : le catalogue de toutes les cartes</h2>
<p><strong>TCGdex</strong> est une base de données ouverte et gratuite des cartes Pokémon, avec une API publique (<code>api.tcgdex.net/v2/fr/…</code>). Pas de clé, pas de compte. PokéBot s'en sert pour :</p>
<ul>
  <li><strong>le catalogue</strong> : toutes les séries françaises et leurs cartes (~20 000 cartes, 184 séries), dans la table <code>auto_series_cards</code> ;</li>
  <li><strong>l'image officielle</strong> de chaque carte, référence pour la comparaison de photos (<a href="#/images">chapitre 12</a>) ;</li>
  <li><strong>savoir si une carte existe en français</strong> (<code>existsInFrench</code>) : la cote est en français seulement, sauf pour une carte jamais sortie en FR ;</li>
  <li><strong>les variantes officielles</strong> (Normale, Reverse, Reverse Poké Ball, 1re édition…) avec <code>getCardVariants</code>.</li>
</ul>

<h3>La mise à jour du catalogue</h3>
<p>La tâche <code>catalogue</code> tourne 2 min après le démarrage puis une fois par jour. Elle ne relit que les séries nouvelles, et tout le catalogue une fois par semaine (pour prendre en compte les corrections de TCGdex).</p>
<pre data-source="server.js : refreshSeriesCatalog (raccourci)"><code>const sets = (await axios.get('https://api.tcgdex.net/v2/fr/sets', { timeout: 30000 })).data || [];
for (const brief of sets) {
  if (!full &amp;&amp; known.has(brief.id)) continue;            // série déjà connue : sautée (sauf passage complet)
  const d = (await axios.get(…'/v2/fr/sets/' + brief.id…)).data;
  if (!d?.releaseDate || d.serie?.id === 'tcgp') continue;  // Pocket : cartes numériques, pas de ventes eBay
  await withDbTransaction(async () =&gt; { … une ligne par carte … });   // une transaction par série
  await new Promise(r =&gt; setTimeout(r, 400));               // 0,4 s de pause entre deux séries
}</code></pre>
<p>Deux idées à retenir : une <strong>transaction</strong> par série (toutes les écritures d'un coup, bien plus rapide sur la carte SD, voir <a href="#/base">chapitre 4</a>), et une <strong>pause</strong> entre les requêtes, par politesse envers un service gratuit et pour ménager le Pi.</p>
<div class="attention">Les numéros des promos sont un piège connu : chez TCGdex, la carte n° 44 de la série « SVP » n'a pas de total. Le code fabrique « SVP044 » (et « MEP… »), jamais « 044/225 », qui serait une autre carte (fonction <code>catalogCardNumber</code>, signalé le 21 octobre 2026).</div>
<p>Le navigateur appelle aussi TCGdex directement, par exemple pour l'autocomplétion des noms (les suggestions qui apparaissent pendant que tu tapes) dans Objectifs ou Alertes Vinted. C'est pourquoi la politique de sécurité du site (CSP) autorise <code>connect-src https://api.tcgdex.net</code> (<a href="#/securite">chapitre 6</a>).</p>

<h2>CardMarket : en comparaison seulement</h2>
<p>CardMarket est la grande place de marché européenne des cartes. Son site est protégé par une vérification anti-robots (fournie par Cloudflare, testé le 5 octobre 2026). PokéBot ne le lit <strong>pas</strong> : décision fixe, pas de contournement.</p>
<p>En revanche, TCGdex republie chaque jour le <strong>guide des prix</strong> de CardMarket dans la fiche de chaque carte (champ <code>pricing.cardmarket</code>). Le fichier <code>cardmarket.js</code> le récupère :</p>
<pre data-source="cardmarket.js : getCardmarketPrice (raccourci)"><code>const CACHE_TTL_MS = 6 * 60 * 60_000;      // le guide change une fois par jour : 6 h de cache
…
const cm = card.pricing.cardmarket;
data = { avg7: num(cm.avg7), avg30: num(cm.avg30), avg1: num(cm.avg1),
         trend: num(cm.trend), low: num(cm.low), updated: cm.updated || null, … };</code></pre>
<p>Ce sont des moyennes (7 jours, 30 jours, tendance, prix le plus bas), pas des ventes une par une, toutes langues et tous états mélangés. Elles sont affichées à côté de la cote pour comparer, mais <strong>n'entrent jamais dans son calcul</strong> (décision fixe : « pas de fallback CardMarket dans la cote »).</p>

<h3>Retrouver la bonne carte chez TCGdex</h3>
<p><code>findCard</code> (dans <code>cardmarket.js</code>) cherche la carte par nom et numéro, en français puis en anglais, puis par numéro seul en vérifiant le mot principal du nom sans accents (« Electhor » doit trouver « Électhor »). Si le numéro a un total (« 155/128 »), la série doit avoir 128 cartes officielles. Les résultats sont gardés en mémoire (<code>_cache</code>, <code>_imageCache</code>…) pour ne pas redemander la même chose.</p>

<h2>Récapitulatif des sources</h2>
<table>
<tr><th>Source</th><th>Méthode</th><th>Sert à</th><th>Entre dans la cote ?</th></tr>
<tr><td>eBay</td><td>API Browse officielle (<a href="#/ebay">chapitre 8</a>)</td><td>annonces, ventes détectées</td><td>oui</td></tr>
<tr><td>Vinted</td><td>pages publiques en HTTP, Chromium en secours</td><td>annonces, ventes détectées, alertes</td><td>oui</td></tr>
<tr><td>TCGdex</td><td>API ouverte</td><td>catalogue, images, langues, variantes</td><td>non (c'est le référentiel)</td></tr>
<tr><td>CardMarket</td><td>guide des prix republié par TCGdex</td><td>comparaison affichée</td><td><strong>non</strong></td></tr>
</table>

<details class="quiz"><summary>Question : pourquoi PokéBot lit-il Vinted par simple requête HTTP plutôt qu'avec Chromium ?</summary>
<p>Parce que c'est beaucoup plus léger (quelques Mo contre des centaines sur un Pi à 1 Go), et que depuis le 1er novembre 2026 Chromium ne recevait plus d'annonces sur le Pi alors que la requête HTTP recevait la page complète. Chromium ne sert plus que de repli.</p></details>
<details class="quiz"><summary>Question : les prix CardMarket peuvent-ils remplacer la cote quand une carte n'a pas assez de ventes ?</summary>
<p>Non. C'est une décision fixe : CardMarket (via TCGdex) est affiché en comparaison seulement. Une carte sans assez de ventes reçoit un prix « indicatif » calculé à partir des annonces eBay, ou la mention « cote peu fiable » (<a href="#/cote">chapitre 7</a>).</p></details>
`});
