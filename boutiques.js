// File des annonces eBay « disparues » : repérer les boutiques qui retirent tout leur stock d'un coup.
// Mesuré sur la base du 13 déc. 2026 (23 000 relectures) : 75 % des disparues relues étaient des annonces
// retirées (404), presque toutes par paquets de plusieurs centaines venant d'une même boutique (congés,
// fermeture). Après 5 retraits de suite, le reste du paquet attend : une seule annonce est relue toutes
// les 12 h, et la première réponse différente (vendue, encore en ligne…) relance la lecture normale.
// En rejouant ces relectures : 45 % d'appels en moins, 4 ventes sur 4 196 remises à plus tard.
const MISSES_TO_PAUSE = 5;
const PROBE_EVERY_MS = 12 * 3600000;

// eBay ne nous donne pas le vendeur des annonces déjà en base : on le reconnaît au début du numéro
// d'annonce et au modèle de titre (deux premiers mots et dernier mot, chiffres ignorés).
function shopKey(row) {
  const num = String(row.listing_id || '').split('|')[1] || '';
  const words = String(row.title || '').replace(/[\d/]+/g, '#').split(/\s+/).filter(Boolean);
  return `${num.slice(0, 3)}|${words.slice(0, 2).join(' ')}|${words[words.length - 1] || ''}`;
}

function createShopFilter() {
  const shops = new Map(); // clé → { run: retraits de suite, last: dernière lecture }
  return {
    // kind : résultat d'applyFixedPriceState ('gone', 'sold', 'active'… ; 'error' = rien appris)
    record(row, kind, at = Date.now()) {
      if (kind === 'error') return;
      const key = shopKey(row);
      const s = shops.get(key) || { run: 0, last: 0 };
      s.run = kind === 'gone' ? s.run + 1 : 0;
      s.last = at;
      shops.set(key, s);
    },
    isPaused(row, now = Date.now()) {
      const s = shops.get(shopKey(row));
      return !!s && s.run >= MISSES_TO_PAUSE && now - s.last < PROBE_EVERY_MS;
    },
  };
}

module.exports = { shopKey, createShopFilter, MISSES_TO_PAUSE, PROBE_EVERY_MS };
