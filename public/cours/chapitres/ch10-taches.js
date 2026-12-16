COURS.chapitre({
  id: "taches",
  titre: "Les tâches de fond et la détection des ventes",
  resume: "Comment PokéBot travaille tout seul toute la journée, et surtout comment il détecte qu'une annonce eBay ou Vinted est devenue une vente.",
  niveau: "intermédiaire",
  duree: "50 min",
  html: `
<p class="chapo">C'est le chapitre le plus important du cours pour comprendre PokéBot : ici se fabrique l'historique de ventes dont dépend toute la cote. Tu sauras ce que font les tâches de fond, comment elles s'enchaînent, et comment une annonce devient une « vente détectée ».</p>
<div class="note"><strong>Si tu débutes</strong>, retiens la logique en trois temps : (1) <strong>repérer</strong> : des tâches automatiques cherchent des annonces sur eBay et Vinted et les notent dans la base ; (2) <strong>relire</strong> : plus tard, elles revérifient ces annonces pour voir si elles ont disparu ou ont été achetées ; (3) <strong>contrôler</strong> : avant d'enregistrer une vente, PokéBot vérifie que c'est bien la bonne carte (langue, numéro, photo). Les ventes retenues servent ensuite au calcul de la cote.</div>

<h2>Une tâche de fond, c'est quoi ?</h2>
<p>Une <strong>tâche de fond</strong> est un travail que le serveur fait tout seul, sans que personne ne clique : chercher des annonces, relire une fiche, mettre à jour le catalogue. En Node.js, on les programme avec <code>setInterval(fonction, délai)</code> : « appelle cette fonction toutes les N millisecondes » (<a href="#/serveur">chapitre 3</a>).</p>
<pre data-source="server.js (extraits)"><code>setInterval(healthTask('ebay-cards',  scanNextEbayCard),   EBAY_SCAN_EVERY_MS);    // 150 s
setInterval(healthTask('vinted-sales', checkVintedSales),   VINTED_CHECK_EVERY_MS); // 30 s
setInterval(healthTask('ebay-checks',  checkNextEbaySale),  5000);                  // toutes les 5 s (rythme réel : voir chapitre 8)</code></pre>
<p>Chaque fonction fait <strong>une petite unité de travail</strong> (une carte, une page, une annonce) puis rend la main. Jamais de grande boucle : sur un Raspberry Pi à 1 Go, mieux vaut mille petits gestes espacés qu'une rafale (règle du projet, CLAUDE.md).</p>

<h2>healthTask : un suivi de santé autour de chaque tâche</h2>
<p><code>healthTask(clé, fonction)</code> enveloppe la fonction réelle. Elle ne change pas ce qu'elle fait, mais note : quand elle est passée, combien de temps elle a duré, son dernier message, ses erreurs. Ces informations alimentent la page <strong>Réglages &gt; Santé des tâches</strong>.</p>
<pre data-source="server.js : healthTask (très raccourci)"><code>function healthTask(key, fn) {
  return function (...args) {
    if (_shutdownPhase) return;                 // arrêt en cours : on ne démarre plus rien
    const c = _healthCrawler(key);              // fiche de santé de cette tâche
    …
    r = _healthCtx.run(store, () =&gt; fn.apply(this, args));   // on lance la vraie fonction
    …                                           // puis on note la durée et les erreurs
  };
}</code></pre>
<p>Astuce technique (facultative) : pour savoir <em>à quelle tâche</em> appartient un message d'erreur (<code>console.error</code>), le code utilise <code>AsyncLocalStorage</code>, un mécanisme de Node qui « étiquette » tout ce qui découle d'un appel, même après des attentes asynchrones. Ainsi les tâches n'ont pas besoin d'être modifiées pour être suivies.</p>
<p>La page Santé donne à chaque tâche un statut : <em>ok</em>, <em>attente</em>, <em>pause</em> (quota eBay atteint, séries en pause), <em>erreur</em>, <em>inactif</em>, <em>bloquée</em> (un passage dure depuis plus de 30 min), <em>arrêtée</em>… L'état est gardé dans <code>health-state.json</code> pour survivre au redémarrage.</p>

<h3>Deux filets de sécurité</h3>
<ul>
  <li><strong>Le témoin « ❤️ en vie »</strong> : toutes les 2 minutes, une ligne au journal (mémoire, quota eBay, dernière tâche eBay). Après un plantage, on voit jusqu'à quand tout allait bien.</li>
  <li><strong>Le chien de garde</strong> (<em>watchdog</em>, un surveillant automatique) : si aucune tâche eBay n'a abouti depuis 15 minutes alors qu'il reste du quota, le serveur considère qu'il est bloqué et s'arrête volontairement (<code>process.exit(1)</code>) ; le service systemd le relance (<a href="#/raspberry">chapitre 13</a>).</li>
</ul>

<h2>Le catalogue des tâches</h2>
<table>
<tr><th>Nom (page Santé)</th><th>Rythme</th><th>Rôle</th></tr>
<tr><td><code>catalogue</code></td><td>2 min après le démarrage, puis 1×/jour</td><td>Liste des séries et cartes via TCGdex (<a href="#/vinted-tcg">chapitre 9</a>)</td></tr>
<tr><td><code>ebay-cards</code></td><td>1 carte / 2 min 30</td><td>Relevé eBay des cartes suivies</td></tr>
<tr><td><code>ebay-series</code></td><td>1 page / min</td><td>Repérage des annonces par série</td></tr>
<tr><td><code>ebay-sweep</code></td><td>1 page / 30 s</td><td>Balayage des séries pour repérer les annonces disparues</td></tr>
<tr><td><code>ebay-checks</code></td><td>tick toutes les 5 s, relecture selon le budget</td><td>Relecture des annonces pour détecter les ventes</td></tr>
<tr><td><code>vinted-watches</code></td><td>tick 15 s, intervalle propre à chaque alerte</td><td>Alertes Vinted</td></tr>
<tr><td><code>vinted-cards</code></td><td>1 recherche / 5 min</td><td>Historique Vinted des cartes suivies, des séries, du catalogue</td></tr>
<tr><td><code>vinted-sales</code></td><td>1 annonce / 30 s</td><td>Vérification des ventes Vinted</td></tr>
<tr><td><code>suivi</code>, <code>suivi-auto</code></td><td>chaque minute / 30 s</td><td>Suivi des prix du matin et relevés automatiques</td></tr>
<tr><td><code>restock</code></td><td>tick 30 s</td><td>Radar de retours en stock des boutiques</td></tr>
<tr><td><code>entretien</code></td><td>20 min après le démarrage, puis 1×/jour</td><td>Purge des vieilles annonces, VACUUM, caches, alerte disque</td></tr>
</table>
<p>Un <strong>tick</strong> (« tic » d'horloge) est un réveil régulier de la tâche : à chaque tick, elle regarde s'il y a quelque chose à faire, et souvent se rendort aussitôt.</p>
<div class="note">Il existe d'autres boucles qui ne passent pas par <code>healthTask</code> : recalcul des cotes, rapports Discord, rappels de ventes, priorités des annonces (toutes les 30 min), bilan de précision de la cote (toutes les 24 h), etc.</div>

<h2>Le cycle de vie d'une annonce</h2>
<p>Toute la détection de ventes repose sur une table, <code>tracked_listings</code>, où chaque annonce suivie a un <strong>statut</strong> :</p>
<div class="schema"><pre>                  ┌──► sold      (vente confirmée → table sold_items → cote)
                  ├──► rejected  (vente écartée par un contrôle, avec la raison)
  active ─────────┼──► unsold    (enchère ou stock épuisé sans vente)
 (en ligne)       ├──► gone      (annonce supprimée : 404)
                  └──► expired   (suivie depuis plus de 60 jours)</pre></div>
<p>Champs utiles : <code>source</code> (ebay/vinted), <code>listing_id</code>, <code>card_name</code>, <code>card_number</code>, <code>price</code>, <code>first_seen</code>, <code>last_seen</code>, <code>checked_at</code> (dernière relecture), <code>end_time</code> (fin d'une enchère), <code>prio</code> (1 = carte que tu suis, 0 = repérée par série), <code>sold_qty</code>, <code>gone_suspect</code>…</p>

<h3>Étape 1 : repérer les annonces</h3>
<p>Trois chemins alimentent la table, tous via la fonction <code>upsertListing</code> (mot-valise anglais <em>update</em> + <em>insert</em> : « ajoute l'annonce si elle est nouvelle, sinon mets-la à jour ») :</p>
<ol>
  <li><code>ebay-cards</code> : pour chaque carte suivie, une recherche eBay ; une carte relevée au plus toutes les 2 h ;</li>
  <li><code>ebay-series</code> : une recherche par série, des pages de 200 annonces. Chaque annonce est rattachée à sa carte par son <strong>numéro</strong> (« 125/197 ») <em>et</em> son nom ; lots, fausses cartes, gradées et titres sans numéro sont ignorés. Les séries sont revisitées selon leur âge (<code>SERIES_TIERS</code>) : dernière série chaque jour, moins de 6 mois chaque semaine, moins d'un an toutes les 2 semaines, au-delà chaque mois ;</li>
  <li>les recherches Vinted (<a href="#/vinted-tcg">chapitre 9</a>).</li>
</ol>

<h3>Étape 2 : relire pour savoir si c'est vendu</h3>
<p><code>checkNextEbaySale</code> choisit <strong>une seule</strong> chose à faire à chaque passage, dans cet ordre de priorité :</p>
<ol>
  <li><strong>Enchères terminées</strong> (<code>end_time</code> dépassé ; une <em>enchère</em> se termine à une heure fixe au plus offrant, alors qu'un <em>achat immédiat</em> a un prix fixe) : lecture individuelle ; si <code>estimatedSoldQuantity &gt; 0</code>, c'est une vente au prix final ;</li>
  <li><strong>File des relectures individuelles</strong> (<code>_ebaySingleQueue</code>) : annonces qu'un lot a signalées comme possiblement vendues ;</li>
  <li><strong>Annonces « disparues »</strong> (voir plus bas) ;</li>
  <li><strong>Achats immédiats</strong>, d'abord ceux de tes cartes suivies (2 fois par jour), puis ceux à plusieurs exemplaires (tous les 5 jours), puis la rotation des séries : la relecture la plus ancienne d'abord, pas avant 3,5 jours.</li>
</ol>
<p>Pour un achat immédiat, <code>applyFixedPriceState</code> applique les règles :</p>
<table>
<tr><th>Ce que dit eBay</th><th>Décision</th></tr>
<tr><td>Épuisée et quantité vendue &gt; 0</td><td><strong>Vente</strong> (date de fin eBay si connue, sinon maintenant)</td></tr>
<tr><td>Épuisée sans quantité vendue</td><td>« unsold »</td></tr>
<tr><td>Toujours en vente, quantité vendue en hausse depuis la lecture précédente</td><td><strong>Vente partielle</strong> (un exemplaire d'une annonce à plusieurs)</td></tr>
<tr><td>Erreur 404</td><td>« gone » (supprimée), ignorée</td></tr>
</table>
<p>Pour une vente partielle, le lien enregistré est suffixé de <code>#v&lt;quantité&gt;</code> : la table <code>sold_items</code> exige un lien unique (<code>UNIQUE(link)</code>), et ce suffixe garde une ligne par exemplaire vendu.</p>

<h3>Les annonces « disparues » : détecter sans relire 100 000 annonces</h3>
<p>Il y a plus de 100 000 annonces en cours de suivi, et seulement quelques milliers de lectures possibles par jour (quota, <a href="#/ebay">chapitre 8</a>). Comment savoir lesquelles relire en priorité ? L'idée, introduite le 21-22 novembre 2026 :</p>
<ol>
  <li>Le <strong>balayage</strong> (<code>ebay-sweep</code>) parcourt une série entière, page après page, et note sur chaque annonce vue la date du balayage (<code>sweep_seen</code>).</li>
  <li>À la fin d'un balayage <em>complet</em>, les annonces vues au balayage précédent mais pas à celui-ci sont marquées <strong>« disparues »</strong> (<code>gone_suspect</code>) : vendues, retirées… ou simplement mal classées par eBay.</li>
  <li>Une disparue n'est relue que si le balayage suivant confirme son absence (<code>sweep_miss &gt;= 2</code>) ou au bout de 30 heures (<code>SUSPECT_CONFIRM_MS</code>).</li>
</ol>
<p>Pourquoi ce délai de confirmation ? Le 22 novembre, on a mesuré que <strong>69 % des « disparues » réapparaissaient</strong> au balayage suivant : les deux tiers des lectures étaient gaspillées. Garde-fous du balayage : s'il est incomplet (trop de résultats), ou si le nombre de résultats chute de plus de 30 % (<code>total &lt; prevTotal * 0.7</code>), aucune annonce n'est marquée disparue. Les séries de plus de 10 000 résultats (limite eBay) sont découpées en tranches de prix (<code>SWEEP_PRICE_SLICES</code>).</p>
<div class="astuce">Retiens la logique générale : <strong>trier d'abord, lire ensuite</strong>. Chercher beaucoup coûte peu (200 annonces par appel), relire une annonce coûte un appel entier. On cherche donc largement pour repérer ce qui a changé, et on ne relit que les candidats.</div>

<h2>Du statut « vendu » à une vente retenue : les contrôles</h2>
<p>Quand une relecture conclut à une vente, <code>recordListingSale</code> ne l'enregistre pas aveuglément. Elle appelle d'abord <code>saleRejectReason</code>, qui renvoie <em>la raison d'un rejet</em> ou <code>null</code> si tout va bien :</p>
<ol>
  <li><strong>Carte gradée</strong> (titre, description Vinted, état ou fiche eBay : société de notation, n° de certification). Les gradées sont une cote à part, pas mélangées aux cartes non gradées ;</li>
  <li><strong>Langue</strong> : titre, description, champ « Langue » de la fiche eBay, si la carte existe en français ;</li>
  <li><strong>Prix élevé sans mention du français</strong> : plus de 2 fois la médiane de la même version, la langue étant non confirmée, la vente est écartée dans le doute ;</li>
  <li><strong>Numéro</strong> : le champ « Numéro de carte » de la fiche eBay doit correspondre (le titre qui porte le bon numéro l'emporte, car les vendeurs se trompent dans les fiches) ;</li>
  <li><strong>Photo</strong> : l'image de l'annonce est comparée à l'image officielle (<a href="#/images">chapitre 12</a>). Sous 30 % de ressemblance (<code>PHOTO_MIN_SIMILARITY</code>) la vente est écartée, sauf si le titre porte le numéro complet exact et que le prix n'est pas anormalement bas (moins de 40 % de la cote). Sur Vinted, un titre sans numéro dans une série où le nom est ambigu exige 60 % (<code>PHOTO_STRICT_SIMILARITY</code>).</li>
</ol>
<p>Une vente écartée reste en base avec le statut <code>rejected</code> et sa raison, visible dans <strong>Veille &gt; Ventes détectées</strong>, où tu peux la réintégrer (« Inclure »). Sinon, elle est insérée dans <code>sold_items</code> avec sa source : <code>ebay-enchere</code>, <code>ebay-achat</code> ou <code>vinted</code>, puis le cache des prix de ce numéro est invalidé (la copie de calcul gardée en mémoire est jetée, pour forcer un nouveau calcul) afin que la cote en tienne compte.</p>
<pre data-source="server.js : recordListingSale (raccourci)"><code>const reason = await saleRejectReason({ ...row, condition }, aspects);
if (reason) {
  await dbRun("UPDATE tracked_listings SET status = 'rejected', reject_reason = ? … WHERE id = ?", […]);
  return;
}
await dbRun('UPDATE tracked_listings SET status = ?, sold_at = ? … WHERE id = ?', ['sold', …]);
await dbRun('INSERT OR IGNORE INTO sold_items (card_name, card_number, title, price, …) VALUES (…)', […]);   // INSERT OR IGNORE : jamais en double</code></pre>
<div class="attention">Les enchères réservent un cas délicat. Si eBay ne rend plus l'enchère, il ne reste que le <em>dernier prix vu par le Pi</em>. Or une enchère monte surtout à la fin : si ce prix a été vu plus de 6 h (<code>AUCTION_STALE_HOURS</code>) avant la fin, il n'est pas le prix de vente. Depuis le 5 décembre 2026, la vente est alors écartée avec la raison « prix final non confirmé ».</div>

<h2>Détecter une vente sur Vinted</h2>
<p>Vinted n'a pas de « quantité vendue ». <code>checkVintedSales</code> relit <strong>une annonce toutes les 30 s</strong> (≈ 2 880 par jour), chaque annonce au plus deux fois par jour (<code>VINTED_RECHECK_MS</code> = 12 h), en lisant sa fiche par simple requête HTTP. <code>checkVintedItemLight</code> en tire un verdict :</p>
<table>
<tr><th>Ce que montre la page</th><th>Verdict</th><th>Suite</th></tr>
<tr><td>Badge « Vendu »</td><td>sold</td><td>vente enregistrée</td></tr>
<tr><td>Données produit : disponibilité autre que « en stock »</td><td>sold</td><td>vente enregistrée</td></tr>
<tr><td>Achat impossible, sans badge, ni réservée ni masquée</td><td>maybe-sold</td><td>vendue seulement si c'est encore vrai <strong>24 h plus tard</strong> (<code>nobuy_since</code>)</td></tr>
<tr><td>404/410, ou renvoyé hors des fiches</td><td>removed</td><td>statut « gone »</td></tr>
<tr><td>Description en langue étrangère</td><td>foreign</td><td>écartée si la carte existe en français</td></tr>
<tr><td>Encore en vente</td><td>available</td><td>on efface une éventuelle alerte « achat impossible »</td></tr>
</table>
<p>La règle des 24 h évite de compter comme vente une annonce simplement mise en pause ou réservée. Avant d'enregistrer, le code relit aussi le prix actuel de la fiche (<code>refreshVintedRowPrice</code>) : en octobre, une Mew vendue 100 € avait été enregistrée à 170 €, son prix au moment où elle avait été vue pour la dernière fois.</p>
<div class="note">Vinted étant relu 2 fois par jour au plus, une annonce vendue entre deux lectures est datée au moment où on la voit vendue. Pour Vinted, c'est une approximation assumée.</div>
<p>Plafond : 5 500 annonces Vinted actives suivies (<code>VINTED_MAX_ACTIVE</code>). À 30 s par lecture, deux jours suffisent à relire chacune ; au-delà, la tournée de repérage s'arrête. Le 12 décembre 2026, la cadence est passée de 40 à 30 s et le plafond de 4 000 à 5 500 (PR 28, voir <a href="#/deploiement">chapitre 16</a> pour ce qu'est une PR).</p>

<h2>Le rôle de l'entretien nocturne</h2>
<p><code>dailyDbMaintenance</code> tourne 20 min après le démarrage de 4 h 30 puis toutes les 24 h :</p>
<ul>
  <li><strong>purge</strong> des annonces terminées (expirées, disparues, invendues) vues pour la dernière fois il y a plus de 30 jours : jamais les ventes, ni les annonces écartées ou incluses à la main ;</li>
  <li><strong>VACUUM</strong> (réécriture compacte de la base, <a href="#/base">chapitre 4</a>) seulement si l'espace récupérable dépasse 10 Mo et 10 % de la base, et s'il reste deux fois la taille de la base de libre ;</li>
  <li><strong>ménage des caches</strong> (Chromium fermé, cache npm) ;</li>
  <li><strong>alerte Discord</strong> si la carte SD a moins de 300 Mo libres.</li>
</ul>

<h2>Et la cote ?</h2>
<p>Les ventes retenues sont lues par <code>cote.js</code> pour calculer la médiane (<a href="#/cote">chapitre 7</a>). Le serveur précalcule les cotes (« 🧮 Cotes calculées d'avance ») et chaque nuit un <strong>bilan de précision</strong> (<code>computePrecision</code>) compare les cotes aux ventes récentes pour mesurer leur écart.</p>

<details class="quiz"><summary>Question : pourquoi ne pas relire toutes les annonces suivies chaque jour pour voir si elles sont vendues ?</summary>
<p>Parce qu'il y a plus de 100 000 annonces en cours et environ 4 950 appels eBay par jour, sachant qu'une relecture coûte un appel. On balaie donc les séries (200 annonces par appel), on repère celles qui ont disparu, et on ne relit que ces candidates, après confirmation d'un second balayage.</p></details>
<details class="quiz"><summary>Question : une annonce Vinted devient « achat impossible » sans badge « Vendu ». Est-elle comptée comme vendue tout de suite ?</summary>
<p>Non. Elle passe en « maybe-sold » et le moment est noté. Elle n'est comptée vendue que si, au moins 24 h plus tard, l'achat est toujours impossible.</p></details>
<details class="quiz"><summary>Question : où voir pourquoi une vente a été écartée ?</summary>
<p>Dans Veille &gt; Ventes détectées : chaque vente écartée (<code>status = 'rejected'</code>) porte sa raison (carte gradée, langue, photo différente, numéro, prix final non confirmé…) et peut être réintégrée à la main.</p></details>
`});
