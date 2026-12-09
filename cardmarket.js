/* ── cardmarket.js ──────────────────────────────────────────────────────────
 * Prix CardMarket d'une carte, via TCGdex (API ouverte qui republie chaque jour
 * le guide des prix CardMarket). Le site cardmarket.com lui-même est derrière
 * une vérification anti-bot Cloudflare (testé le 5 oct. 2026) : on ne le lit pas
 * directement, donc pas d'annonces une par une, seulement les moyennes publiées.
 * ────────────────────────────────────────────────────────────────────────── */

const axios = require('axios');

const TCGDEX = 'https://api.tcgdex.net/v2';
const CACHE_TTL_MS = 6 * 60 * 60_000; // le guide des prix change une fois par jour
const _cache = new Map(); // key -> { at, data }

const num = n => (typeof n === 'number' && n > 0 ? Math.round(n * 100) / 100 : null);

// Cherche la carte (nom + numéro, ex "Jirachi" + "155/128") en FR puis en EN,
// et garde celle dont le set a le bon nombre de cartes ("/128") si précisé.
async function findCard(cardName, cardNumber, enName, { needPricing = true } = {}) {
  const [rawNum, rawTotal] = String(cardNumber || '').split('/');
  const localId = (rawNum || '').trim().replace(/^0+(?=\d)/, '');
  const total = rawTotal ? parseInt(rawTotal, 10) : null;
  if (!localId) return null;
  // Par nom ; sinon par numéro seul, filtré sur le mot principal du nom sans
  // accents ("Electhor" doit trouver "Électhor", "M Dracaufeu EX" → "M-Dracaufeu-EX")
  const fold = x => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const mainWord = n => fold(n).split(/[^a-z0-9]+/)
    .filter(w => w.length >= 3 && !['ex', 'gx', 'vmax', 'vstar'].includes(w))
    .sort((x, y) => y.length - x.length)[0] || '';
  const searches = [
    ['fr', { name: cardName, localId }], ['en', { name: enName || cardName, localId }],
    ['fr', { localId }, mainWord(cardName)], ['en', { localId }, mainWord(enName || cardName)],
  ];
  // Numéros écrits sur 3 chiffres chez TCGdex ("001" pour la carte 1/165) : la recherche
  // par numéro ne les trouve pas toujours, on cherche alors par nom seul
  if (/^\d{1,2}$/.test(localId)) searches.push(['fr', { name: cardName }], ['en', { name: enName || cardName }]);
  for (const [lang, params, word] of searches) {
    const list = (await axios.get(`${TCGDEX}/${lang}/cards`, { params, timeout: 10000 }).catch(() => ({ data: [] }))).data;
    const candidates = (Array.isArray(list) ? list : []).filter(c =>
      String(c.localId).replace(/^0+(?=\d)/, '').toLowerCase() === localId.toLowerCase()
      && (!word || fold(c.name).includes(word)));
    for (const c of candidates.slice(0, 15)) {
      const card = (await axios.get(`${TCGDEX}/${lang}/cards/${c.id}`, { timeout: 10000 }).catch(() => ({ data: null }))).data;
      if (!card || (needPricing && !card.pricing?.cardmarket)) continue;
      // Numéros à lettres (TG20/195…) : sous-série dont le total diffère du "/195"
      if (total && /^\d+$/.test(localId) && card.set?.cardCount?.official && card.set.cardCount.official !== total) continue;
      return card;
    }
  }
  return null;
}

async function getCardmarketPrice(cardName, cardNumber, enName) {
  const key = `${cardName}|${cardNumber}`.toLowerCase();
  const hit = _cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;

  const card = await findCard(cardName, cardNumber, enName);
  let data = null;
  if (card) {
    const cm = card.pricing.cardmarket;
    data = {
      cardName: card.name, setName: card.set?.name || '', localId: card.localId,
      avg7: num(cm.avg7), avg30: num(cm.avg30), avg1: num(cm.avg1),
      trend: num(cm.trend), low: num(cm.low),
      updated: cm.updated || null,
      url: `https://www.cardmarket.com/fr/Pokemon/Products/Search?searchString=${encodeURIComponent(card.name)}`,
    };
  }
  _cache.set(key, { at: Date.now(), data });
  return data;
}

// Image officielle de la carte (TCGdex), pour vérifier la photo d'une vente
const _imageCache = new Map();
async function getCardImageUrl(cardName, cardNumber, enName) {
  const key = `${cardName}|${cardNumber}`.toLowerCase();
  if (!_imageCache.has(key)) {
    const card = await findCard(cardName, cardNumber, enName, { needPricing: false });
    _imageCache.set(key, card?.image ? `${card.image}/high.png` : null);
  }
  return _imageCache.get(key);
}

// La carte existe-t-elle en français ? (choix du user, 19 oct. 2026 : cote sur les
// cartes françaises uniquement, sauf pour celles qui n'ont jamais été imprimées en
// français — exclusivités japonaises, promos anglaises…). Les identifiants TCGdex sont
// communs à toutes les langues : on trouve la carte (FR ou EN), puis on regarde si sa
// fiche française existe. Renvoie true / false, ou null si on ne sait pas (carte
// introuvable, TCGdex injoignable) — dans ce cas on reste sur le français par prudence.
const _frCache = new Map();
async function existsInFrench(cardName, cardNumber, enName) {
  const key = `${cardName}|${cardNumber}`.toLowerCase();
  if (_frCache.has(key)) return _frCache.get(key);
  let result = null;
  try {
    const card = await findCard(cardName, cardNumber, enName, { needPricing: false });
    if (card?.id) {
      const fr = await axios.get(`${TCGDEX}/fr/cards/${encodeURIComponent(card.id)}`, { timeout: 10000, validateStatus: s => s < 500 });
      result = fr.status === 200 && !!fr.data?.name;
    }
  } catch { result = null; }
  _frCache.set(key, result);
  return result;
}

// Variantes officielles d'une carte (TCGdex), avec les mêmes noms que cote.js / le
// tiroir Cartes : Normale, Reverse, Reverse Poké Ball, Reverse Master Ball, Holo Cosmos,
// Tampon, 1re édition, Non holo. Renvoie [] si la carte est introuvable (on ne sait pas).
const _variantCache = new Map();
async function getCardVariants(cardName, cardNumber, enName) {
  const key = `${cardName}|${cardNumber}`.toLowerCase();
  if (_variantCache.has(key)) return _variantCache.get(key);
  const out = [];
  const add = v => { if (!out.includes(v)) out.push(v); };
  try {
    const card = await findCard(cardName, cardNumber, enName, { needPricing: false });
    // Un tampon présent sur TOUTES les versions (ex. logo « 30th anniversary » de la série
    // 30 ans) fait partie de l'impression normale : ce n'est une variante « Tampon » que
    // s'il existe aussi une version sans tampon.
    const list = card?.variants_detailed || [];
    const someUnstamped = list.some(v => !v.stamp?.length);
    for (const v of list) {
      const foil = String(v.foil || '').toLowerCase();
      if (v.stamp?.length && someUnstamped) add('Tampon');
      else if (/master\s?ball/.test(foil)) add('Reverse Master Ball');
      else if (/pok[eé]\s?ball/.test(foil)) add('Reverse Poké Ball');
      else if (/cosmos/.test(foil)) add('Holo Cosmos');
      else if (v.type === 'Reverse') add('Reverse');
      else add('Normale');
    }
    if (card && !out.length) {
      const f = card.variants || {};
      if (f.normal || f.holo) add('Normale');
      if (f.reverse) add('Reverse');
      if (f.wPromo) add('Tampon');
    }
    if (card?.variants?.firstEdition) add('1re édition');
    // 22 nov. 2026 : carte imprimée en holo ET en non holo au même numéro (Noctali 10/90
    // Indomptable…) : la version non holo est une variante à part (avant : fondue dans Normale)
    const plainHolo = list.some(v => v.type === 'Holo' && !v.foil && !v.stamp?.length);
    const plainNormal = list.some(v => v.type === 'Normal' && !v.foil && !v.stamp?.length);
    if (card && (list.length ? plainHolo && plainNormal : card.variants?.holo && card.variants?.normal)) add('Non holo');
    // 9 déc. 2026 : carte imprimée seulement en holo : une « non holo » est une erreur d'impression,
    // comptée à part elle aussi (sinon elle fausse la cote normale)
    else if (card && (list.length ? plainHolo && !plainNormal : card.variants?.holo && !card.variants?.normal)) add('Non holo');
  } catch { /* TCGdex injoignable : on ne sait pas */ }
  _variantCache.set(key, out);
  return out;
}

module.exports = { getCardmarketPrice, getCardImageUrl, existsInFrench, getCardVariants };
