COURS.chapitre({
  id: "ebay",
  titre: "eBay : l'API Browse et le quota",
  resume: "Comment PokéBot parle à eBay par son API officielle, ce qu'eBay ne donne pas, et comment les 5 000 appels par jour sont partagés entre les tâches.",
  niveau: "intermédiaire",
  duree: "40 min",
  html: `
<p class="chapo">eBay est la source principale des prix de PokéBot. Après ce chapitre, tu sauras comment le serveur obtient le droit d'interroger eBay, ce qu'il lui demande, et pourquoi tout est compté appel par appel.</p>
<div class="note"><strong>Si tu débutes</strong>, retiens : (1) PokéBot interroge eBay par sa porte officielle pour programmes (l'API), avec des identifiants rangés dans <code>.env</code> ; (2) cette porte ne montre que les annonces <em>en cours</em>, pas les ventes passées : PokéBot doit donc repérer les annonces puis vérifier plus tard si elles se sont vendues ; (3) eBay autorise 5 000 appels par jour, et toutes les tâches se partagent ce budget. Un <em>appel</em> = une question posée à eBay.</div>

<h2>Une API, c'est quoi déjà ?</h2>
<p>Une <strong>API</strong> (interface de programmation) est une « porte d'entrée pour programmes » : au lieu d'afficher une page faite pour un humain, le site renvoie des données brutes en JSON (voir <a href="#/bases">chapitre 1</a>). eBay propose plusieurs API officielles. PokéBot utilise surtout l'<strong>API Browse</strong> (« parcourir »), qui permet de :</p>
<ul>
  <li><strong>chercher</strong> des annonces en cours : <code>item_summary/search</code> (jusqu'à 200 résultats par page) ;</li>
  <li><strong>lire une annonce</strong> précise : <code>item/{id}</code>, avec son prix, son état, et surtout la <em>quantité vendue</em>.</li>
</ul>
<p>C'est la voie officielle : eBay sait qui appelle, et accepte. Pas de navigateur maquillé, pas de contournement (décision fixe du projet, écrite dans le fichier de consignes <code>CLAUDE.md</code>).</p>

<h2>Prouver qui on est : le jeton OAuth</h2>
<p>Pour utiliser l'API, il faut un compte <strong>eBay Developer</strong>, qui fournit deux identifiants : <code>EBAY_CLIENT_ID</code> et <code>EBAY_CLIENT_SECRET</code>. Ils vivent dans le fichier <code>.env</code> de la machine qui héberge le site, jamais dans le code (<a href="#/serveur">chapitre 3</a>).</p>
<p>Ces identifiants ne sont pas envoyés à chaque requête. Le serveur les échange d'abord contre un <strong>jeton</strong> (<em>token</em>, un laissez-passer numérique) temporaire, selon la méthode standard <strong>OAuth « client credentials »</strong> (OAuth est la norme la plus répandue pour délivrer ce genre de laissez-passer) : « je suis l'application X, voici mon secret, donne-moi un laissez-passer ». Le jeton dure environ deux heures ; il est gardé en mémoire et redemandé une minute avant son expiration.</p>
<pre data-source="server.js : getEbayToken (raccourci)"><code>async function getEbayToken() {
  if (_ebayToken &amp;&amp; Date.now() &lt; _ebayTokenExpiry) return _ebayToken;   // encore valable : on le réutilise
  …
  const res = await axios.post('https://api.ebay.com/identity/v1/oauth2/token',
    'grant_type=client_credentials&amp;scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope', …);
  _ebayToken = res.data.access_token;
  _ebayTokenExpiry = Date.now() + (res.data.expires_in - 60) * 1000;      // marge d'une minute
  return _ebayToken;
}</code></pre>
<p>Ensuite, chaque appel porte l'en-tête <code>Authorization: Bearer &lt;jeton&gt;</code> (« le porteur de ce jeton est autorisé ») et précise le marché visé, <code>EBAY_FR</code>.</p>
<div class="securite">Le jeton et les deux identifiants donnent accès au compte développeur. S'ils fuitent, on les régénère sur le portail eBay Developer, puis on met à jour <code>.env</code>. Ils ne doivent jamais apparaître dans un message, une capture ou un commit.</div>

<h2>La porte unique des tâches de fond : ebayBrowseGet</h2>
<p>Toutes les tâches automatiques passent par une seule petite fonction. C'est voulu : un seul endroit pour compter les appels et refuser quand le quota est atteint.</p>
<pre data-source="server.js : ebayBrowseGet (simplifié)"><code>async function ebayBrowseGet(apiPath, params = null) {
  if (!ebayBackgroundQuotaLeft()) throw new Error('quota eBay du jour atteint');
  countEbayApiCall();                       // compté AVANT l'appel
  const token = await getEbayToken();
  // adresse : https://api.ebay.com/buy/browse/v1/ + apiPath + paramètres
  return (await axios.get(url, { timeout: 20000,
    headers: { Authorization: 'Bearer ' + token, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_FR' } })).data;
}</code></pre>
<p>Une recherche typique demande la catégorie <code>183454</code> (cartes à collectionner), 200 résultats, et filtre au besoin les enchères ou l'achat immédiat. Les résultats passent ensuite au tamis : bon nom, bon numéro, pas gradée, en français si la carte existe en français (<a href="#/cote">chapitre 7</a>).</p>

<h2>Ce qu'eBay ne donne pas : les ventes terminées</h2>
<p>Pour calculer une cote, l'idéal serait la liste des <em>ventes réussies</em>. Or :</p>
<ul>
  <li>l'API Browse ne montre que les annonces <strong>en cours</strong> ;</li>
  <li>l'API des ventes passées (<em>Marketplace Insights</em>) est réservée aux partenaires d'eBay (demande d'accès « en sommeil » d'après la passation, le carnet de bord du projet) ;</li>
  <li>l'ancienne <em>Finding API</em> (<code>findCompletedItems</code>) et la lecture de la page « Vendus » (<code>LH_Sold=1</code>) échouaient à 100 % (erreurs 403/418 : eBay refusait, en reconnaissant un robot). Le code les a coupées : <code>EBAY_FINDING_SCRAPE_ENABLED = false</code>, plus un « disjoncteur » (<code>cbShouldSkip</code>) qui arrête de retenter une méthode qui vient d'échouer ;</li>
  <li>la page des ventes terminées, ouverte avec Chromium et la session eBay (<code>ebay-cookies.json</code>), refuse le Pi presque toujours.</li>
</ul>
<p>D'où l'idée centrale du projet : <strong>PokéBot construit lui-même son historique de ventes</strong>. Il repère des annonces en cours, les garde en mémoire dans la table <code>tracked_listings</code>, puis les relit plus tard. Même terminée, une annonce lue par <code>item/{id}</code> indique <code>estimatedSoldQuantity</code> : si elle est supérieure à 0, c'est une vente. Tout le détail est au <a href="#/taches">chapitre 10</a>.</p>
<div class="note">Le code contient encore les fonctions <code>searchEbayFinding</code> et <code>searchEbayScrape</code> : elles sont désactivées, pas supprimées. Ne t'étonne pas de les croiser en lisant <code>server.js</code>.</div>

<h2>Le quota : 5 000 appels par jour</h2>
<p>eBay limite l'API Browse à <strong>5 000 appels par jour</strong> pour ces clés. Au-delà, il refuse. Toute la conception des tâches eBay découle de ce chiffre.</p>

<h3>Quelle « journée » ?</h3>
<p>Le compteur d'eBay ne repart pas à zéro à minuit à Paris, mais à <strong>minuit heure du Pacifique</strong> (le fuseau horaire de la Californie, où se trouve eBay) (Californie), soit vers <strong>9 h à Paris</strong>. Le code a été corrigé le 9 novembre 2026 après mesure : la « journée eBay » est calculée dans le fuseau <code>America/Los_Angeles</code>.</p>
<pre data-source="server.js : compteur du quota (raccourci)"><code>const EBAY_QUOTA_FILE = path.join(__dirname, 'ebay-quota.json');
const ebayQuotaDay = () =&gt; new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
function countEbayApiCall() {
  const day = ebayQuotaDay();
  if (_ebayApiCount.day !== day) { _ebayApiCount.day = day; _ebayApiCount.n = 0; }   // nouvelle journée eBay
  _ebayApiCount.n++;
  if (_ebayApiCount.n % 10 === 0) fs.writeFile(EBAY_QUOTA_FILE, …);                 // sauvegardé tous les 10 appels
}</code></pre>
<p>Le compteur est écrit dans <code>ebay-quota.json</code> tous les 10 appels (pas à chaque appel : la carte SD du Pi est lente, voir <a href="#/raspberry">chapitre 13</a>). Après un redémarrage, il reprend donc à peu près où il en était.</p>

<h3>Se recaler sur le vrai compteur d'eBay</h3>
<p>Le compteur maison peut dériver (redémarrage, appels faits par une Analyse manuelle…). Toutes les 30 minutes, <code>syncEbayQuota</code> demande à eBay son propre décompte via l'API <em>Analytics</em> (<code>rate_limit</code>), qui, elle, ne consomme pas le quota Browse. Si l'écart est notable, le compteur local est corrigé et le journal affiche « 📏 Quota eBay recalé ».</p>

<h3>Le plafond des tâches de fond : 4 950… ou 4 850 ?</h3>
<p>Les tâches automatiques s'arrêtent net un peu avant 5 000, pour garder une réserve aux <strong>Analyses</strong> que tu lances à la main.</p>
<pre data-source="server.js"><code>// 9 nov. 2026 (choix du user) : 4 950, réserve de 50 pour les Analyses.
const EBAY_API_DAILY_CAP = 4950;              // tâches de fond coupées ici (limite eBay : 5 000)</code></pre>
<div class="attention"><strong>Écart non tranché.</strong> Le code dit <strong>4 950</strong> (<code>EBAY_API_DAILY_CAP</code>), mais CLAUDE.md, dans les décisions fixes, dit <strong>4 850</strong>. La passation du 15/12 note l'écart « à clarifier avec l'utilisateur ». Piste d'explication, non confirmée : un commentaire plus ancien du même fichier parle d'une réserve de « 150 derniers appels » pour les Analyses (5 000 − 150 = 4 850), puis le commentaire du 9 novembre passe à une réserve de 50. CLAUDE.md n'aurait alors pas suivi ce changement. C'est le code qui s'applique sur la machine ; c'est à toi de dire lequel des deux est le bon.</div>
<p>Le contrôle est fait par <code>ebayBackgroundQuotaLeft()</code>, appelée en tête de chaque tâche eBay et dans <code>ebayBrowseGet</code>. La page Réglages &gt; Santé des tâches et la ligne « ❤️ en vie » du journal affichent « API eBay n/4950 ».</p>

<h2>Partager le budget entre les tâches</h2>
<p>Quatre tâches de fond se partagent les ~4 950 appels. Chacune a son rythme maximal ; le reste du budget va aux relectures d'annonces.</p>
<table>
<tr><th>Tâche (nom dans Santé)</th><th>Ce qu'elle fait</th><th>Rythme dans le code</th></tr>
<tr><td><code>ebay-cards</code></td><td>Recherche des cartes suivies (Suivi + alertes Vinted)</td><td>1 recherche toutes les 2 min 30 au plus, chaque carte au plus toutes les 2 h</td></tr>
<tr><td><code>ebay-series</code></td><td>Repérage des annonces par série (catalogue TCGdex)</td><td>1 page par minute au plus, selon l'âge de la série</td></tr>
<tr><td><code>ebay-sweep</code></td><td>Balayage complet des séries (pour repérer les annonces disparues)</td><td>1 page toutes les 30 s au plus, <strong>1 750 pages</strong> par journée eBay (+ jusqu'à 200 pour la dernière série)</td></tr>
<tr><td><code>ebay-checks</code></td><td>Relecture des annonces suivies pour détecter les ventes</td><td>tout le reste, au rythme calculé par <code>ebayCheckGapMs</code></td></tr>
</table>

<h3>Le calcul du rythme des relectures</h3>
<p>Le but fixé le 20 octobre 2026 : « l'API au maximum », c'est-à-dire finir la journée eBay pile au plafond, sans rafale. La fonction <code>ebayCheckGapMs</code> fait une règle de trois :</p>
<pre data-source="server.js : ebayCheckGapMs (raccourci)"><code>function ebayCheckGapMs() {
  const msLeft = msUntilEbayReset();               // temps restant avant 9 h (Paris)
  const reservedScans = …                          // appels à garder pour ebay-cards, ebay-series, ebay-sweep
  const budget = EBAY_API_DAILY_CAP - ebayApiCallsToday() - reservedScans;
  if (budget &lt;= 0) return Infinity;                // plus rien à dépenser : on attend
  return Math.max(EBAY_CHECK_EVERY_MS, msLeft / budget);   // jamais plus d'1 lecture / 10 s
}</code></pre>
<p>Exemple : il reste 12 h (43 200 s), 1 000 appels déjà faits, 800 réservés aux autres tâches. Budget = 4 950 − 1 000 − 800 = 3 150 lectures, soit une toutes les 43 200 / 3 150 ≈ <strong>14 s</strong>. Si une Analyse manuelle consomme d'un coup, le budget baisse et le rythme ralentit tout seul.</p>

<h3>Une seule requête eBay à la fois</h3>
<p>Sur le Pi (1 Go de mémoire), deux requêtes simultanées suffisent à tout ralentir. Les tâches de fond partagent donc un <strong>verrou</strong> (comme le bâton de parole d'une réunion : seul celui qui le tient peut parler) : une variable <code>_ebayBgBusy</code> que l'on « prend » avant l'appel et que l'on « rend » dès la réponse reçue.</p>
<pre data-source="server.js : bgAcquire / bgRelease"><code>function bgAcquire() {
  if (_ebayBgBusy) return null;                 // quelqu'un d'autre parle déjà à eBay : on passe son tour
  const token = Symbol('bg');
  _ebayBgBusy = true; _ebayBgOwner = token;
  return token;
}
function bgRelease(token) {
  if (token &amp;&amp; _ebayBgOwner === token) { _ebayBgBusy = false; _ebayBgOwner = null; }
}</code></pre>
<p>Le verrou ne couvre que l'appel à eBay : l'écriture en base se fait après, sans bloquer la requête suivante (changement du 20 octobre 2026). Le <code>Symbol</code> sert de « ticket » unique : seule la tâche qui a pris le verrou peut le rendre.</p>

<h3>Relire 20 annonces d'un coup ?</h3>
<p>L'API propose <code>getItems</code> (20 annonces par appel), ce qui multiplierait les relectures par 20. Le code sait l'utiliser (<code>ebayItemsState</code>), mais d'après la passation, eBay le refuse à ces clés (erreur 403). Le code le détecte et repasse tout seul à la lecture une par une jusqu'au prochain redémarrage (<code>_ebayBatchDisabled = true</code>, message « getItems refusé par eBay »).</p>

<h2>Les Analyses manuelles</h2>
<p>Quand tu lances une Analyse depuis le site, la recherche suit un ordre précis (fonction <code>_searchEbaySources</code>) :</p>
<ol>
  <li>d'abord la page « Vendus » d'eBay, ouverte dans Chromium (fonction nommée <code>searchEbayPlaywright</code>, même si c'est Puppeteer qui tourne). Ces visites passent par une file d'attente (<code>ebayAcquire</code>) : une seule à la fois, avec un écart tiré au hasard de 15 à 30 s pour une Analyse manuelle et de 30 à 60 s pour une automatique. Après un blocage par eBay, pause d'une heure ;</li>
  <li>en dernier recours, l'API Browse (<code>searchEbayBrowse</code>), qui ne donne que des annonces en cours.</li>
</ol>
<div class="attention"><strong>Écart avec les décisions fixes.</strong> La visite de la page « Vendus » par Chromium utilise les modules <code>puppeteer-extra</code> et <code>puppeteer-extra-plugin-stealth</code> (« furtif »), dont le rôle, d'après le commentaire du code lui-même, est de « contourner la détection eBay ». Or CLAUDE.md interdit le « navigateur maquillé ». Ce chapitre décrit le code tel qu'il est ; c'est à toi de dire s'il faut retirer ce module ou garder cette exception pour les Analyses manuelles.</div>
<p><code>searchEbayBrowse</code> compte ses appels (<code>countEbayApiCall</code>) mais n'est pas bloquée par le plafond des tâches de fond : c'est elle qui utilise la réserve. Les ventes de la cote, elles, viennent de la base (<a href="#/cote">chapitre 7</a>).</p>

<h2>Où sont les réglages et secrets eBay</h2>
<table>
<tr><th>Élément</th><th>Où</th></tr>
<tr><td>Identifiants de l'API (<code>EBAY_CLIENT_ID</code>, <code>EBAY_CLIENT_SECRET</code>)</td><td><code>.env</code> de la machine hôte (modèle sans valeurs : <code>.env.example</code>)</td></tr>
<tr><td>Session eBay pour les pages web</td><td><code>ebay-cookies.json</code> (créé par <code>login-ebay.js</code> / <code>export-ebay-cookies.js</code>, voir GUIDE-RASPBERRY)</td></tr>
<tr><td>Compteur du jour</td><td><code>ebay-quota.json</code> (pas un secret, mais une donnée : hors de GitHub)</td></tr>
<tr><td>Compte eBay Developer</td><td>compte personnel de l'utilisateur</td></tr>
</table>

<details class="quiz"><summary>Question : pourquoi le compteur eBay repart-il à zéro vers 9 h et pas à minuit ?</summary>
<p>Parce qu'eBay remet son quota à zéro à minuit heure du Pacifique, ce qui tombe vers 9 h à Paris. Le code calcule la journée dans le fuseau <code>America/Los_Angeles</code> pour suivre eBay, et se recale toutes les 30 min sur le compteur officiel.</p></details>
<details class="quiz"><summary>Question : comment PokéBot sait-il qu'une carte s'est vendue, puisque l'API ne donne pas les ventes terminées ?</summary>
<p>Il garde les annonces repérées dans <code>tracked_listings</code> et les relit plus tard avec <code>item/{id}</code>. Si eBay indique une quantité vendue supérieure à 0, l'annonce devient une vente (après contrôles), enregistrée dans <code>sold_items</code>.</p></details>
`});
