COURS.chapitre({
  id: "cote",
  titre: "La cote : comment un prix est calculé",
  resume: "Du titre d'une vente à la cote affichée : tri des ventes, variantes et états, prix vendeur, médiane robuste, période adaptative, confiance, verdict, estimation indicative et calcul d'avance.",
  niveau: "intermédiaire",
  duree: "50 min",
  html: `
<p class="chapo">La cote est le cœur de PokéBot : « combien vaut cette carte, aujourd'hui, en français ? ». Ce chapitre suit le calcul pas à pas, avec le vrai code de <code>cote.js</code>, jusqu'au verdict « bonne affaire / prix juste / trop cher ».</p>
<div class="note"><strong>Si tu débutes</strong>, retiens : la cote est le <strong>prix du milieu</strong> (la médiane) des ventes récentes de la carte, après avoir retiré ce qui n'est pas comparable (autre carte, autre langue, lot, prix aberrant). PokéBot regarde d'abord les 3 derniers jours, et élargit la période (7, 14, 30, 90 jours) tant qu'il n'y a pas assez de ventes. Les blocs de code montrent comment, mais les exemples chiffrés suffisent à comprendre.</div>
<h2>Le vocabulaire des cartes</h2>
<p>Quelques mots du monde des cartes reviennent dans tout le chapitre :</p>
<table>
<tr><th>Mot</th><th>Sens</th></tr>
<tr><td><strong>Variante</strong></td><td>Une version d'impression de la même carte. <em>Normale</em> ; <em>Reverse</em> (le fond de la carte brille, pas l'illustration) ; <em>Reverse Poké Ball / Master Ball</em> (motif de Poké Ball en reflet) ; <em>Holo</em> (l'illustration brille) ; <em>Holo Cosmos</em> (reflet à motif d'étoiles) ; <em>Tampon / promo</em> (carte marquée d'un logo, distribuée lors d'un événement) ; <em>1re édition</em> (premier tirage, marqué d'un logo).</td></tr>
<tr><td><strong>État</strong></td><td>L'usure de la carte : <em>Mint</em> (parfaite), <em>Near Mint</em> (quasi parfaite), <em>Excellent</em>, puis <em>Very Good</em>, <em>Good</em>, <em>Poor</em> (de plus en plus abîmée).</td></tr>
<tr><td><strong>Gradée</strong></td><td>Carte envoyée à un organisme de notation (<strong>PSA</strong>, <strong>BGS</strong>, <strong>CGC</strong>, Collect Aura…) qui lui donne une note sur 10 puis la scelle dans une coque en plastique. Une « PSA 10 » vaut souvent plusieurs fois la carte brute.</td></tr>
<tr><td><strong>Raw</strong></td><td>« Brute » en anglais : une carte <em>non</em> gradée.</td></tr>
<tr><td><strong>Lot</strong></td><td>Une annonce qui vend plusieurs cartes ensemble : son prix ne dit rien du prix d'une seule carte.</td></tr>
<tr><td><strong>Réimpression</strong></td><td>Une ancienne carte réimprimée plus tard (Collection Classique, 25 ans, 30 ans…), souvent avec le même numéro.</td></tr>
</table>

<h2>Le principe</h2>
<p>PokéBot n'invente aucun prix et n'en recopie aucun d'un autre site de cotes. Il part des <strong>ventes réelles</strong> qu'il a enregistrées lui-même (table <code>sold_items</code>, chapitre 4) et en tire un prix typique. Tout le calcul est dans un fichier court, <code>cote.js</code> (~440 lignes), qui ne fait <em>aucun appel réseau</em> : on lui donne une liste de ventes, il rend des chiffres. C'est ce qui le rend facile à tester et à comprendre.</p>
<div class="flow">
  <div class="box">Ventes brutes<small>sold_items</small></div><span class="arrow">→</span>
  <div class="box">1. Bonne carte, bonne langue</div><span class="arrow">→</span>
  <div class="box">2. Ventes utilisables</div><span class="arrow">→</span>
  <div class="box">3. Segment<small>variante, état, gradée</small></div><span class="arrow">→</span>
  <div class="box">4. Prix vendeur</div><span class="arrow">→</span>
  <div class="box">5. Médiane robuste<small>période adaptative</small></div>
</div>
<p>Ces règles viennent des <strong>décisions fixes</strong> de l'utilisateur, écrites dans le fichier de consignes <code>CLAUDE.md</code> (<a href="#/bienvenue">chapitre 0</a>) : elles ne se changent pas sans son accord.</p>

<h2>Étape 1 : retrouver les ventes de la bonne carte</h2>
<p>Une vente est rangée sous le nom et le numéro de la recherche qui l'a trouvée, avec des écritures variables (« latias &amp; latios gx » / « Latias et Latios GX », « tg20 » / « TG20/195 »). La fonction <code>sameCard</code> décide si une vente concerne la carte demandée :</p>
<ul>
  <li>le <strong>numéro</strong> doit concorder (« 006 » et « 6 » sont le même numéro) et, si les deux ont un total, le total aussi (« 6/165 » ≠ « 6/108 », deux séries différentes) ;</li>
  <li>avec un même numéro, le <strong>premier mot du nom</strong> doit concorder (sans les préfixes « M » / « Méga ») ;</li>
  <li>une promo au numéro sans total (« 30 ») ne se mélange pas avec une carte « 30/82 ».</li>
</ul>
<div class="attention">Cette règle a été durcie plusieurs fois : une cote fausse vient presque toujours d'une vente de <em>la mauvaise carte</em> (autre série, autre version, lot) qui s'est glissée dans la liste. Les commentaires datés de <code>sameCard</code> racontent chaque cas réel.</div>
<h3>Réimpressions et langue (côté server.js)</h3>
<p>Avant d'appeler <code>cote.js</code>, <code>server.js</code> fait deux tris supplémentaires (fonction <code>coteRowsFor</code>) :</p>
<ul>
  <li><strong>Réimpressions</strong> : les cartes « Collection Classique » (25 ans, 30 ans, Célébrations) portent le numéro de la carte d'origine. Le fichier <code>reprints.json</code> relie chaque réimpression à son original ; une vente va à la réimpression seulement si son titre contient le numéro d'origine, le nom ET un mot comme « 30 ans » ou « classic ». Les cas douteux sont ignorés.</li>
  <li><strong>Langue</strong> : français uniquement, <em>sauf</em> si la carte n'a jamais existé en français (d'après TCGdex), auquel cas toutes les langues sont prises. Le filtre <code>filterByLang</code> lit les mots du titre (« FR », « français », « japonaise »…).</li>
</ul>

<h2>Étape 2 : écarter ce qui ne dit rien du prix d'UNE carte</h2>
<pre data-source="cote.js (isUsableSale)"><code>const LOT_RE = /\\b(lots?|bundle|x\\s?[2-9]|[2-9]\\s?x|[2-9]\\s?(cartes|cards|exemplaires)|set\\s+de(?!\\s+base)|collection\\s+de)\\b/i;
const FAKE_RE = /\\b(proxy|fake|custom|r[ée]plique|replica|fan\\s?art|orica|contrefa[cç]on)\\b/i;
…
const isUsableSale = title =&gt; !LOT_RE.test(title || '') &amp;&amp; !FAKE_RE.test(title || '') &amp;&amp; !PLUS_LOT_RE.test(title || '');</code></pre>
<p>Ces <strong>expressions régulières</strong> (des motifs de recherche dans un texte : par exemple <code>lots?</code> veut dire « lot ou lots », et <code>[2-9]</code> « un chiffre de 2 à 9 ») écartent les lots (« lot de 10 », « x3 »), les fausses cartes (« proxy », « custom ») et les ventes de plusieurs cartes reliées par « + ». Une vente <em>incluse à la main</em> par l'admin (<code>manual = 1</code>) est gardée même si son titre ressemble à un lot : la décision humaine l'emporte sur les contrôles automatiques.</p>
<p>Autre garde-fou : une même annonce à plusieurs exemplaires compte pour au plus <strong>2 ventes</strong> (<code>MAX_SALES_PER_LISTING</code>), pour qu'un gros vendeur ne fasse pas la cote à lui seul.</p>

<h2>Étape 3 : ranger dans le bon segment</h2>
<p>Une même carte se vend à des prix très différents selon sa version et son état. Mélanger les deux fausserait tout. Chaque vente est donc rangée dans un <strong>segment</strong> :</p>
<table>
<tr><th>Segment</th><th>Qui y va ?</th></tr>
<tr><td><code>raw</code> (la « cote principale »)</td><td>Version Normale, état Near Mint / Mint / Excellent (ou état inconnu), non gradée.</td></tr>
<tr><td>Une variante</td><td>Reverse, Reverse Poké Ball, Reverse Master Ball, Holo Cosmos, Tampon / promo, 1re édition (et « Non holo » pour les cartes imprimées en holo ET non holo).</td></tr>
<tr><td><code>Abîmées</code></td><td>État Very Good, Good, Poor, « bon état », « satisfaisant », « abîmée »…</td></tr>
<tr><td><code>PSA 10</code>, <code>BGS 9.5</code>…</td><td>Cartes gradées : un segment par organisme et par note.</td></tr>
</table>
<pre data-source="cote.js (segmentOf)"><code>function segmentOf(grade, condition = '', variant = 'Normale') {
  if (!grade &amp;&amp; variant &amp;&amp; variant !== 'Normale') return variant;
  if (!grade &amp;&amp; conditionGroup(condition) === 'low') return DAMAGED_SEGMENT;
  if (!grade) return 'raw';
  return grade.grade ? grade.grader + ' ' + grade.grade : grade.grader + ' (note ?)';
}</code></pre>
<p>La variante est devinée dans le <strong>titre</strong> de la vente par <code>variantOf</code>, une série de motifs testés dans un ordre précis : d'abord « 1re édition », puis « tampon », « Master Ball », « cosmos »… et « Normale » si rien ne correspond. Les gradées sont repérées par <code>detectGrade</code> : organisme (PSA, BGS, CGC, Collect Aura…) suivi d'une note, en écartant les faux amis (« ACE SPEC », « TAG TEAM » ne sont pas des organismes de notation).</p>
<div class="note">Tampon « 30th anniversary » = version normale (décision de l'utilisateur). L'état vient du champ « État de la carte » de l'annonce eBay, ou de « état : … » dans le titre Vinted.</div>

<h2>Étape 4 : ramener au prix vendeur</h2>
<p>Depuis le 1<sup>er</sup> septembre 2026, eBay.fr inclut dans le prix <em>affiché</em> des « frais de protection acheteur » pour les vendeurs particuliers (0,10 € + 7 % jusqu'à 20 €, + 4 % de 20 à 300 €, + 2 % de 300 à 4 000 €). Vinted, lui, affiche le prix de l'article sans frais. Pour comparer des pommes avec des pommes, PokéBot retire ces frais des ventes eBay.</p>
<pre data-source="cote.js (ebayBuyerFee, sellerPrice)"><code>function ebayBuyerFee(x) {
  return 0.10 + 0.07 * Math.min(x, 20) + 0.04 * Math.max(0, Math.min(x, 300) - 20) + 0.02 * Math.max(0, Math.min(x, 4000) - 300);
}
const isRoundPrice = x =&gt; [0, 49, 50, 90, 95, 98, 99].includes(Math.round(x * 100) % 100);
function sellerPrice(price, source) {
  if (source === 'vinted' || isRoundPrice(price)) return price;
  let lo = 0, hi = price;
  for (let i = 0; i &lt; 50; i++) { const m = (lo + hi) / 2; (m + ebayBuyerFee(m) &lt; price) ? lo = m : hi = m; }
  return round2(lo);
}</code></pre>
<p>Le calcul inverse (de « prix affiché » vers « prix du vendeur ») se fait par <strong>dichotomie</strong> : on coupe l'intervalle en deux 50 fois jusqu'à trouver le prix <code>m</code> tel que <code>m + frais(m)</code> = prix affiché. Exemple vérifié avec le vrai code : un prix affiché de <strong>26,70 €</strong> sur eBay redevient <strong>25,00 €</strong> ; le même prix sur Vinted reste 26,70 €. Un prix déjà « rond » (se terminant par ,00 / ,49 / ,50 / ,90 / ,95 / ,98 / ,99) est gardé tel quel : c'est probablement un vendeur pro, sans frais ajoutés.</p>
<div class="note">Décision fixe : la cote garde le prix <em>affiché</em> pour les offres acceptées (eBay ne publie pas le montant réellement payé). Ces ventes sont seulement comptées et signalées (<code>offer</code>, <code>offers</code>), pas corrigées.</div>

<h2>Étape 5 : la médiane robuste</h2>
<h3>Pourquoi la médiane et pas la moyenne ?</h3>
<p>La <strong>moyenne</strong> additionne tout et divise : une seule vente aberrante (une carte vendue 300 € par erreur parmi des ventes à 12 €) la tire fortement. La <strong>médiane</strong> est la valeur du milieu une fois les prix rangés : une valeur extrême ne la bouge presque pas.</p>
<pre data-source="cote.js (median)"><code>function median(prices) {
  if (!prices.length) return null;
  const s = [...prices].sort((x, y) =&gt; x - y), mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}</code></pre>
<h3>Écarter les prix aberrants</h3>
<p>Avant de calculer, on retire les prix trop éloignés, par une méthode appelée MAD (<em>Median Absolute Deviation</em>, « écart absolu médian ») : elle mesure de combien les prix s'écartent « en général » de la médiane, puis écarte ceux qui s'en éloignent beaucoup plus que les autres. Le nombre 1,4826 est une constante statistique classique qui rend cette mesure comparable à l'écart-type habituel ; pas besoin de la retenir.</p>
<pre data-source="cote.js (trimOutliers)"><code>function trimOutliers(prices) {
  if (prices.length &lt; 5) return { kept: prices, removed: 0 };
  const med = median(prices);
  const mad = median(prices.map(p =&gt; Math.abs(p - med)));
  const tol = Math.max(3 * 1.4826 * mad, 0.35 * med);
  const kept = prices.filter(p =&gt; Math.abs(p - med) &lt;= tol);
  return { kept, removed: prices.length - kept.length };
}</code></pre>
<p>Lecture : on calcule la médiane, puis la médiane des écarts à cette médiane (le MAD). Un prix est écarté s'il s'éloigne de plus de <code>3 × 1,4826 × MAD</code> <em>et</em> de plus de 35 % de la médiane : la marge de 35 % évite de couper des variations normales quand tous les prix sont très proches. Les ventes incluses à la main ne sont jamais retirées (<code>trimKeepManual</code>).</p>

<h2>Étape 6 : la période adaptative</h2>
<p>Une carte qui vient de sortir change de prix chaque semaine : une médiane sur 90 jours serait en retard. Une carte rare se vend peu : sur 7 jours il n'y aurait rien. PokéBot choisit donc <strong>la période la plus récente qui contient assez de ventes</strong> :</p>
<pre data-source="cote.js (constantes et estimateFor)"><code>const ESTIMATE_WINDOWS = [3, 7, 14, 30, 90];
const WINDOW_MIN_SALES = { 3: 8 };       // 3 jours : au moins 8 ventes
const MIN_SALES = 5;                     // autres périodes : au moins 5 ventes
…
function estimateFor(sales, now, upTo = Infinity) {
  for (const days of ESTIMATE_WINDOWS) {
    const all = sales.filter(s =&gt; s.at &gt; now - days * DAY_MS &amp;&amp; s.at &lt;= upTo);
    if (all.length &gt;= (WINDOW_MIN_SALES[days] || MIN_SALES) || days === COTE_DAYS) {
      const { kept: p, removed } = trimKeepManual(all);
      …
      return p.length ? { days, count: p.length, removed, median: round2(median(p)), … reliable: p.length &gt;= MIN_SALES } : null;
    }
  }
  return null;
}</code></pre>
<p>La boucle essaie 3 jours (il faut au moins 8 ventes : 5 ventes sur 3 jours donneraient une médiane instable), puis 7, 14, 30 et enfin 90 jours (où elle s'arrête quoi qu'il arrive). Le résultat porte donc deux informations : le prix (<code>median</code>) et la période utilisée (<code>days</code>), affichée dans l'interface.</p>

<h3>Un exemple complet (calculé avec le vrai code)</h3>
<p>Cinq ventes en 5 jours : 10 €, 11 €, 12 €, 12 € et 30 €.</p>
<ol>
  <li>3 jours : seulement 3 ventes, il en faut 8 → on passe.</li>
  <li>7 jours : 5 ventes, assez pour choisir cette période.</li>
  <li>Médiane de départ = 12 €, MAD = 1, tolérance = <code>max(3 × 1,4826 × 1 ; 0,35 × 12)</code> ≈ 4,45 € : le 30 € est écarté.</li>
  <li>Il reste 4 ventes (10, 11, 12, 12) : médiane <strong>11,50 €</strong>.</li>
</ol>
<p>Le résultat réel de <code>computeCote</code> : <code>days: 7, count: 4, removed: 1, median: 11.5, reliable: false</code>. Notre carte n'a plus que 4 ventes <em>après</em> retrait : le nombre de ventes décide de la période <em>avant</em> le retrait des aberrants, mais la fiabilité se juge <em>après</em>. Résultat : un prix est donné, marqué « cote peu fiable ».</p>

<h2>Étape 7 : confiance, tendance, peu fiable</h2>
<ul>
  <li><strong>Cote peu fiable</strong> : moins de 5 ventes retenues (<code>reliable: false</code>). Le prix s'affiche mais avec cette mise en garde, et aucun verdict n'est donné.</li>
  <li><strong>Indice de confiance</strong> (<code>confidenceOf</code>) : <em>haute</em> si au moins 10 ventes, prix resserrés (écart interquartile ≤ 25 % de la médiane ; l'<em>écart interquartile</em> est la largeur de la fourchette qui contient la moitié centrale des prix, une fois retirés le quart le moins cher et le quart le plus cher) et période ≤ 30 jours ; <em>moyenne</em> si au moins 5 ventes et écart ≤ 40 % ; sinon <em>faible</em>.</li>
  <li><strong>Tendance</strong> (<code>trend</code>) : variation de la médiane des 7 (ou 30) derniers jours par rapport aux 7 (ou 30) jours d'avant, en pourcentage ; vide s'il y a moins de 2 ventes dans l'une des deux périodes.</li>
  <li><strong>Min / médiane / max sur 90 jours</strong> : affichés à côté de l'estimation, avec l'origine des ventes (eBay, Vinted, relevés du Pi).</li>
</ul>

<h2>Le verdict sur une annonce</h2>
<p>Quand une annonce (eBay ou Vinted) est trouvée, <code>verdictFor</code> compare son prix à l'<em>estimation</em> du bon segment, pas à la médiane 90 jours :</p>
<pre data-source="cote.js (verdictFor)"><code>const GOOD_DEAL_MAX = 0.85;      // &lt; 85 % de la médiane → bonne affaire
const TOO_EXPENSIVE_MIN = 1.15;  // &gt; 115 % de la médiane → trop cher
…
if (!ref || ref.count &lt; MIN_SALES || !ref.median || !(price &gt; 0)) {
  return { …, verdict: 'insufficient', label: 'Pas assez de ventes', emoji: '⚪' };
}
const ratio = price / ref.median;
if (ratio &lt; GOOD_DEAL_MAX) return { …, verdict: 'good', label: 'Bonne affaire', emoji: '🟢' };
if (ratio &gt; TOO_EXPENSIVE_MIN) return { …, verdict: 'expensive', label: 'Trop cher', emoji: '🔴' };
return { …, verdict: 'fair', label: 'Prix juste', emoji: '🟡' };</code></pre>
<table>
<tr><th>Prix de l'annonce / médiane</th><th>Verdict</th></tr>
<tr><td>moins de 85 %</td><td>🟢 Bonne affaire</td></tr>
<tr><td>85 % à 115 %</td><td>🟡 Prix juste</td></tr>
<tr><td>plus de 115 %</td><td>🔴 Trop cher</td></tr>
<tr><td>moins de 5 ventes</td><td>⚪ Pas assez de ventes</td></tr>
</table>
<p>Suite de l'exemple : sur notre cote à 11,50 € (4 ventes), une annonce à 9 € donne… <code>insufficient</code> (« Pas assez de ventes »), vérifié avec le vrai code. Avec une cinquième vente retenue, 9 € ferait 78 % de la médiane : bonne affaire. Côté Vinted, une annonce à moins de 25 % de la médiane est de plus signalée « ⚠ Prix suspect » (souvent une erreur de prix, un lot ou une carte abîmée).</p>
<div class="note">Le verdict d'une gradée compare avec le segment du <em>même organisme et de la même note</em> (PSA 10 contre PSA 10), jamais avec la cote raw.</div>

<h2>Quand il n'y a (presque) pas de ventes</h2>
<h3>Le prix « indicatif »</h3>
<p>Une carte sans cote fiable n'est pas pour autant sans prix. PokéBot garde en mémoire des centaines de milliers d'annonces eBay (<a href="#/taches">chapitre 10</a>). Pour chaque carte, il prend la <strong>médiane des prix demandés</strong> (au moins 3 annonces, en écartant gradées, lots et accessoires) et la multiplie par un <strong>coefficient</strong> : les prix demandés sont en général plus hauts que les prix de vente. Ce coefficient (~0,5 selon les mesures du 22 novembre 2026) est <em>appris chaque nuit</em> sur les ventes eBay des 90 derniers jours, par tranche de prix (bornes 1, 2, 5, 10, 20, 50, 100 €), avec 0,7 par défaut tant qu'il n'y a pas assez de ventes (<code>refreshAskStats</code>, <code>indicativeFor</code>).</p>
<p>C'est un ordre de grandeur, pas une cote : à l'écran il est affiché à part (« indicatif »), jamais à la place d'une cote fondée sur des ventes. L'erreur médiane mesurée est de l'ordre de 49 % (contre 25 à 31 % pour une cote sur au moins 5 ventes).</p>
<h3>Le garde-fou « cote à vérifier »</h3>
<p>Une cote faite sur 1 ou 2 ventes peut venir d'une vente d'une autre carte. Si elle est plus de 3 fois au-dessus ou en dessous du prix des annonces en ligne (au moins 5 annonces), <code>coteDoubt</code> la marque <strong>« à vérifier »</strong> : la cote n'est pas modifiée, mais l'ordre de grandeur des annonces la remplace pour les tris, le calculateur de lot et les totaux (onglet « Cotes à vérifier », <code>verif.js</code>).</p>
<div class="attention">Décision fixe : <strong>pas de fallback CardMarket</strong> dans la cote (un <em>fallback</em> est une solution de repli : ici, prendre le prix CardMarket quand il n'y a pas assez de ventes). Les prix CardMarket (republiés par TCGdex) sont affichés en comparaison seulement, jamais mélangés au calcul.</div>

<h2>Calculé d'avance : card_cotes</h2>
<p>Calculer la cote de chaque carte à la demande serait trop lent sur le Pi. Le même calcul tourne donc <strong>d'avance</strong> (chapitre 4) :</p>
<ul>
  <li><strong>chaque nuit</strong> (~5h, 30 min après le redémarrage de 4h30), les ~20 000 cartes du catalogue sont recalculées (<code>refreshAllCardCotes</code>, par série, avec une pause de 200 ms entre deux séries pour laisser souffler le Pi) ;</li>
  <li><strong>carte par carte</strong>, toutes les 30 s, pour celles qui ont reçu une vente, ou dont une vente a été retirée ou incluse à la main (<code>refreshDirtyCardCotes</code>) ;</li>
  <li>le résultat va dans la table <code>card_cotes</code> ; l'onglet Cotes, les Objectifs, le Marché, les « Sous la cote » et les alertes Vinted le <em>lisent</em>.</li>
</ul>
<p>La table n'est utilisée que si elle a moins de 30 h (<code>CARD_COTES_MAX_AGE_MS</code>) ; au-delà, le calcul se fait en direct.</p>

<h2>L'évolution de la cote : la courbe</h2>
<p>La courbe d'une carte (<code>coteHistory</code>, ajoutée le 28 octobre 2026) rejoue l'histoire : pour chaque jour (chaque semaine si les ventes couvrent plus de 4 mois), elle recalcule l'estimation <em>telle qu'elle aurait été ce jour-là</em>, avec les seules ventes connues à cette date, par le même <code>estimateFor</code>. Il n'y a donc aucune règle de calcul propre à la courbe : elle montre ce que la cote affichait réellement. Les ventes sont tracées en nuage de points (400 au plus par segment).</p>
<pre data-source="cote.js (historyFor, extrait)"><code>for (let t = d.getTime(); t &gt;= first; t -= step) {
  const est = estimateFor(sorted, t, t);
  if (est) points.push({ at: t, median: est.median, count: est.count, days: est.days });
}</code></pre>
<p>Le dessin lui-même est fait dans le navigateur en SVG (un format d'image décrit par des formes : traits, points, courbes) (<code>coteChartHtml</code>, <code>buildCoteChartSvg</code> dans <code>common.js</code>).</p>

<h2>Comment vérifier une cote douteuse</h2>
<ol>
  <li>Ouvre la fiche de la carte et clique pour voir les <strong>ventes retenues</strong> (<code>toggleCoteSales</code>) : repère un lot, une autre version, une langue étrangère.</li>
  <li>Retire la vente fautive : elle est marquée <code>excluded = 1</code> (pas supprimée) et la cote est recalculée dans la minute. À l'inverse, une vente écartée à tort peut être incluse à la main (<code>manual = 1</code>), ce qui l'emporte sur les contrôles automatiques.</li>
  <li>Regarde la période (<code>days</code>) et le nombre de ventes : peu de ventes = cote fragile.</li>
  <li>Si la cote est « à vérifier », compare avec le prix indicatif des annonces.</li>
</ol>
<div class="astuce">(Pour aller plus loin.) Pour tester <code>cote.js</code> seul, il n'y a rien à lancer côté serveur : <code>node -e "const c = require('./cote'); …"</code> avec une liste de ventes factices suffit (c'est ainsi qu'a été vérifié l'exemple de ce chapitre).</div>

<details class="quiz"><summary>Question : pourquoi 3 jours exigent-ils 8 ventes alors que les autres périodes n'en exigent que 5 ?</summary>
<p>Parce qu'une médiane sur 5 ventes en 3 jours est instable (deux ventes lointaines suffisent à la déplacer). Avec 8, la période la plus courte reste utilisée pour les cartes qui se vendent beaucoup, sans sacrifier la stabilité.</p></details>
<details class="quiz"><summary>Question : une carte a 4 ventes retenues. Que voit-on et que ne voit-on pas ?</summary>
<p>On voit un prix (la médiane des 4 ventes) marqué « cote peu fiable ». On ne voit pas de verdict sur les annonces : en dessous de 5 ventes, <code>verdictFor</code> répond « Pas assez de ventes » (⚪).</p></details>
<details class="quiz"><summary>Question : pourquoi retirer les frais de protection acheteur des ventes eBay ?</summary>
<p>Parce que le prix affiché par eBay les inclut, alors que Vinted affiche le prix de l'article seul. Sans cette correction, une même carte semblerait plus chère sur eBay que sur Vinted, et les verdicts sur les annonces Vinted seraient faussés.</p></details>
`});
