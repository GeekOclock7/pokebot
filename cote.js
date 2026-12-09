/* ── cote.js ────────────────────────────────────────────────────────────────
 * Cote d'une carte à partir des ventes eBay déjà collectées (table sold_items) :
 * min / médiane / max sur 90 jours, tendance 7 j et 30 j, cartes gradées
 * séparées par organisme + note, et verdict sur un prix d'annonce.
 * Aucune source externe : uniquement les ventes stockées par PokéBot.
 * ────────────────────────────────────────────────────────────────────────── */

const COTE_DAYS = 90;
const MIN_SALES = 5;          // en dessous : "pas assez de ventes", pas de verdict
const GOOD_DEAL_MAX = 0.85;   // < 85 % de la médiane → bonne affaire
const TOO_EXPENSIVE_MIN = 1.15; // > 115 % de la médiane → trop cher
const DAY_MS = 86400000;
// 8 déc. 2026 (demande du user, cartes récentes en retard) : période de 3 j en tête, mais seulement
// avec au moins 8 ventes (5 ventes sur 3 j = trop peu pour une médiane stable). Une carte qui vient
// de sortir et se vend beaucoup suit ainsi la baisse au lieu de garder ~3-4 j de retard (médiane 7 j).
const ESTIMATE_WINDOWS = [3, 7, 14, 30, 90];
const WINDOW_MIN_SALES = { 3: 8 };

// ─── Date de vente ──────────────────────────────────────────────────────────
// eBay FR : "Vendu le  20 sept. 2026" ; eBay US : "Sold  Sep 20, 2026".
const MONTHS = {
  janv: 0, jan: 0, fevr: 1, fev: 1, feb: 1, mars: 2, mar: 2, avr: 3, apr: 3, mai: 4, may: 4,
  juin: 5, jun: 5, juil: 6, jul: 6, aout: 7, aug: 7, sept: 8, sep: 8, oct: 9, nov: 10, dec: 11,
};
function parseSoldDate(soldDate, createdAt) {
  const s = String(soldDate || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let m = s.match(/(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})/);          // 20 sept. 2026
  if (m && MONTHS[m[2]] !== undefined) return new Date(+m[3], MONTHS[m[2]], +m[1]).getTime();
  m = s.match(/([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/);             // sep 20, 2026
  if (m && MONTHS[m[1]] !== undefined) return new Date(+m[3], MONTHS[m[1]], +m[2]).getTime();
  m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);                   // 20/09/2026
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]).getTime();
  // Pas de date de vente lisible : date d'enregistrement en base (au plus tard)
  const c = createdAt ? new Date(String(createdAt).replace(' ', 'T')).getTime() : NaN;
  return isNaN(c) ? null : c;
}

// ─── Cartes gradées ─────────────────────────────────────────────────────────
// Renvoie { grader, grade } (grade peut être null) ou null pour une carte raw.
// Organismes de notation (19 oct. 2026 : ajout de Collect Aura, AGS, SGC,
// EGS, GMA, MNT, PGS, AiGrading — une "Collect Aura 10" vendue 260 € faussait la cote raw ;
// pas ACE ni TAG : confondus avec les cartes "ACE SPEC" et "TAG TEAM")
const GRADERS = { psa: 'PSA', pca: 'PCA', bgs: 'BGS', beckett: 'BGS', cgc: 'CGC', ccc: 'CCC',
  'collect aura': 'Collect Aura', collectaura: 'Collect Aura', ags: 'AGS', sgc: 'SGC',
  egs: 'EGS', gma: 'GMA', mnt: 'MNT', pgs: 'PGS', aigrading: 'AiGrading', 'ai grading': 'AiGrading',
  // 21 oct. 2026 : SFG, AOG, MTG Grading
  sfg: 'SFG', aog: 'AOG', 'mtg grading': 'MTG Grading', mtggrading: 'MTG Grading' };
const GRADER_RE = 'PSA|PCA|BGS|Beckett|CGC|CCC|Collect\\s?Aura|AGS|SGC|EGS|GMA|MNT|PGS|AI\\s?Grading|SFG|AOG|MTG\\s?Grading';
const graderName = s => GRADERS[s.toLowerCase().replace(/\s+/g, ' ')] || GRADERS[s.toLowerCase().replace(/\s+/g, '')] || s.toUpperCase();
function detectGrade(title) {
  const t = String(title || '');
  const m = t.match(new RegExp(`\\b(${GRADER_RE})(?![a-z])[\\s:\\-]*(?:gem\\s*mint|gem\\s*mt|mint|nm[\\s-]*mt|pristine|black\\s*label)?[\\s:\\-]*(10|[1-9](?:[.,]5)?)(?![\\d/])`, 'i'));
  if (m) return { grader: graderName(m[1]), grade: m[2].replace(',', '.') };
  // « CA 10 », « (CA) 9.5 » = Collect Aura (seulement suivi d'une note : « CA » seul est trop ambigu)
  const ca = t.match(/\b\(?CA\)?[\s:\-]*(10|[1-9](?:[.,]5)?)(?![\d/.,])/);
  if (ca) return { grader: 'Collect Aura', grade: ca[1].replace(',', '.') };
  const g = t.match(new RegExp(`\\b(${GRADER_RE})(?![a-z])`, 'i'));
  if (g) return { grader: graderName(g[1]), grade: null };
  if (/\b(grad[ée]e?s?|graded|grading|slab|slabb?[ée]e?|gem\s*mint\s*10)\b/i.test(t) || /grading\b/i.test(t)) return { grader: 'Autre', grade: null };
  // « pop 189 », « population », « pop report », « note 10 », « 10/10 », « 9.5 » (20 oct. 2026)
  if (/\b(pop(ulation)?[\s:]*\d+|pop\s*report|note\s*(10|[1-9]([.,]5)?)\b|10\s*\/\s*10)\b/i.test(t)
      || /(^|\s)9[.,]5(\s|$)/.test(t)) return { grader: 'Autre', grade: null };
  return null;
}
// État d'une carte non gradée, en 2 groupes (choix du user, 11 oct. 2026) :
// - 'top' : Near Mint, Mint, Excellent (eBay) ; Neuf, Très bon état (Vinted) ; état inconnu
// - 'low' : le reste (Very Good, Good, Poor, Bon état, Satisfaisant, abîmée…)
// eBay : champ "État de la carte" de l'annonce ; Vinted : "état : …" dans le titre.
const DAMAGED_SEGMENT = 'Abîmées';
function conditionFromText(text) {
  const m = String(text || '').match(/[ée]tat\s*:\s*([^,]+)/i);
  return m ? m[1].trim() : '';
}
function conditionGroup(condition) {
  const s = String(condition || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!s) return 'top';
  if (/near mint|\bmint\b|excellent|neuf|tres bon/.test(s)) return 'top';
  if (/very good|\bgood\b|poor|bon etat|satisfaisant|abim|played|jouee/.test(s)) return 'low';
  return 'top';
}
// Variantes d'une même carte (même numéro) qui se vendent à des prix différents
// (demande du user, 19 oct. 2026). Reconnues dans le titre de l'annonce ; une carte sans
// mention est la version normale. Les reverse "Poké Ball" / "Master Ball" des séries
// Écarlate et Violet sont séparées : la Master Ball vaut souvent bien plus.
const VARIANTS = ['Normale', 'Reverse', 'Reverse Poké Ball', 'Reverse Master Ball', 'Holo Cosmos', 'Tampon', '1re édition'];
function variantOf(title) {
  const t = String(title || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  // + abréviations "ED1", "Ed.1", "1ED", "1er ED", "1st ed", "1ere éd." (56 titres ratés, 20 oct. 2026)
  if (/\b(1(st|ere|re|er)?\s*edition|first\s+edition|edition\s*1|1(st|ere|re|er)?\s*ed|ed\.?\s*1)\b/.test(t)) return '1re édition';
  if (/\b(stamp(ed)?|tampon(nee?)?s?|staff|prerelease|avant[\s-]?premiere)\b/.test(t)) return 'Tampon';
  if (/\bmaster\s?ball\b/.test(t)) return 'Reverse Master Ball';
  if (/\bcosmos\b/.test(t)) return 'Holo Cosmos';
  if (/\bpoke\s?ball\b/.test(t) && /\b(reverse|rev|holo)\b/.test(t)) return 'Reverse Poké Ball';
  if (/\b(reverse|rev\s?holo|holo\s?reverse|inverse)\b/.test(t)) return 'Reverse';
  return 'Normale';
}

// « Non holo » (22 nov. 2026) : certaines cartes existent en holo ET en non holo au même
// numéro (ex. Noctali 10/90 Indomptable). Variante séparée SEULEMENT pour ces cartes-là
// (option { nonHolo: true }, d'après TCGdex) : ailleurs, « non holo » = version normale.
const NON_HOLO = 'Non holo';
function isNonHoloText(text) {
  const t = String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return /\b(non|pas|sans)[\s-]?holo(graphique|graphic)?s?\b|\bnonholo\b/.test(t);
}

// Variante lue sur la fiche eBay (22 nov. 2026) : champ « Finition » / « Caractéristiques »,
// utilisé seulement quand le titre ne dit rien (titre « Normale »). Enregistré dans sold_items.variant.
function variantFromAspects(aspects = {}) {
  const v = Object.entries(aspects || {}).filter(([k]) => /finition|finish|caract[ée]ristique|features|sp[ée]cialit[ée]|type de carte/i.test(k))
    .map(([, x]) => String(x || '')).join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!v) return null;
  if (/\b1(st|ere|re|er)?\s*edition|first\s+edition/.test(v)) return '1re édition';
  if (/master\s?ball/.test(v)) return 'Reverse Master Ball';
  if (/poke\s?ball/.test(v)) return 'Reverse Poké Ball';
  if (/cosmos/.test(v)) return 'Holo Cosmos';
  if (/\b(reverse|inverse)\b/.test(v)) return 'Reverse';
  if (/\b(stamp(ed)?|tampon)/.test(v)) return 'Tampon';
  if (isNonHoloText(v)) return NON_HOLO; // compté à part seulement pour les cartes holo + non holo
  return null;
}
// Variante d'une vente enregistrée : titre d'abord, sinon fiche eBay
function variantOfRow(r, opts = {}) {
  const t = variantOf(r.title);
  if (t !== 'Normale') return t;
  if (r.variant && VARIANTS.includes(r.variant)) return r.variant;
  if (opts.nonHolo && (isNonHoloText(r.title) || r.variant === NON_HOLO)) return NON_HOLO;
  return t;
}
// Variante d'une annonce (titre seul) ; « Non holo » seulement si la carte existe aussi en holo
function listingVariant(title, opts = {}) {
  const t = variantOf(title);
  return t === 'Normale' && opts.nonHolo && isNonHoloText(title) ? NON_HOLO : t;
}

function segmentOf(grade, condition = '', variant = 'Normale') {
  if (!grade && variant && variant !== 'Normale') return variant;
  if (!grade && conditionGroup(condition) === 'low') return DAMAGED_SEGMENT;
  if (!grade) return 'raw';
  return grade.grade ? `${grade.grader} ${grade.grade}` : `${grade.grader} (note ?)`;
}

// ─── Correspondance carte ───────────────────────────────────────────────────
// Les ventes sont stockées sous le nom/numéro de la recherche qui les a trouvées,
// avec des variantes ("latias & latios gx" / "Latias et Latios GX", "tg20" / "TG20/195").
function normName(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' et ').replace(/[^a-z0-9]+/g, ' ').trim();
}
function splitNumber(n) {
  const [num, total] = String(n || '').toLowerCase().split('/');
  const clean = x => (x || '').trim().replace(/^0+(?=\d)/, '');
  return { num: clean(num), total: clean(total) || null };
}
// « 6 » contre « 006 » : l'un a un zéro de tête, l'autre non (numéros purement chiffrés)
function padDiffers(n1, n2) {
  const raw = n => String(n || '').toLowerCase().split('/')[0].trim();
  const x = raw(n1), y = raw(n2);
  if (!/^\d+$/.test(x) || !/^\d+$/.test(y) || x === y) return false;
  return (x.length > 1 && x[0] === '0') !== (y.length > 1 && y[0] === '0');
}
const NAME_PREFIX_WORDS = new Set(['m', 'mega']);
function firstNameWord(name) {
  const words = normName(name).split(' ').filter(Boolean);
  return words.find(w => !NAME_PREFIX_WORDS.has(w)) || words[0] || '';
}
// 9 déc. 2026 : promos au numéro sans total (Wizards Black Star « 5 », Promo Nintendo « 30 »).
// Un numéro sans « / » fait seulement de chiffres = une carte sans total : une vente « 5/82 » ou
// « 26/83 » est une AUTRE carte (Dracolosse obscur 5/82 cotait le Dracolosse promo n° 5). Et entre
// deux numéros sans total, le nom doit être le même (« Pikachu » ≠ « Pikachu volant »).
// Sens inverse : une vente rangée sous un numéro sans total ne compte pour une carte « n/total »
// que si son titre n'est pas celui d'une promo et ne porte pas un autre total.
const PROMO_TITLE_RE = /\b(promo|black\s?star|wizards?\s+promo|nintendo\s+promo)\b/i;
function titleTotalFor(title, num) {
  const re = /(?:^|[^a-z0-9])([a-z]*\d+[a-z]?)\s*\/\s*([a-z]*\d+)/gi;
  let m;
  while ((m = re.exec(String(title || '')))) {
    if (m[1].toLowerCase().replace(/^0+(?=\d)/, '') === num) return m[2].toLowerCase().replace(/^0+(?=\d)/, '');
  }
  return null;
}
function sameCard(rowName, rowNumber, cardName, cardNumber, rowTitle) {
  const a = splitNumber(rowNumber), b = splitNumber(cardNumber);
  if (b.num) {
    if (a.num !== b.num) return false;
    if (a.total && b.total && a.total !== b.total) return false;
    if (!b.total && /^\d+$/.test(b.num)) {
      if (a.total) return false;
      if (normName(rowName) !== normName(cardName)) return false;
      if (rowTitle && titleTotalFor(rowTitle, b.num)) return false;
      return true;
    }
    if (!a.total && b.total && /^\d+$/.test(a.num) && rowTitle) {
      if (PROMO_TITLE_RE.test(rowTitle)) return false;
      const t = titleTotalFor(rowTitle, b.num);
      if (t && t !== b.total) return false;
    }
    // 5 déc. 2026 : même numéro et même total mais écrit « 6 » d'un côté et « 006 » de l'autre,
    // avec des noms différents = deux séries différentes de même total (Dracaufeu 6/165 Expédition
    // ≠ Dracaufeu ex 006/165 de 151). Le même nom (« Dracaufeu ex 6/165 » tapé à la main) reste groupé.
    if (padDiffers(rowNumber, cardNumber) && normName(rowName) !== normName(cardName)) return false;
    // Même numéro : il suffit que le 1er mot du nom concorde (ex: "latias"). 9 déc. 2026 : sans
    // les préfixes « M » / « Méga », sinon M Rayquaza EX 105/108 et M Roucarnage EX 105/108 (deux
    // séries de 108 cartes) partageaient leurs ventes.
    return firstNameWord(rowName) === firstNameWord(cardName);
  }
  return normName(rowName) === normName(cardName);
}
// Même résultat que cards.some(c => sameCard(nom, numéro, c.name, c.number)), mais rapide
// sur des milliers d'annonces : une carte avec numéro ne peut concorder qu'avec une annonce
// du même numéro, une carte sans numéro qu'avec une annonce du même nom normalisé.
function sameCardMatcher(cards) {
  const byNum = new Map(), names = new Set();
  for (const c of cards) {
    const num = splitNumber(c.number).num;
    if (num) { if (!byNum.has(num)) byNum.set(num, []); byNum.get(num).push(c); }
    else names.add(normName(c.name));
  }
  return (rowName, rowNumber, rowTitle) => {
    if (names.size && names.has(normName(rowName))) return true;
    const list = byNum.get(splitNumber(rowNumber).num);
    return !!list && list.some(c => sameCard(rowName, rowNumber, c.name, c.number, rowTitle));
  };
}

// ─── Statistiques ───────────────────────────────────────────────────────────
function median(prices) {
  if (!prices.length) return null;
  const s = [...prices].sort((x, y) => x - y), mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
const round2 = x => x == null ? null : Math.round(x * 100) / 100;

// Variation de la médiane des N derniers jours par rapport aux N jours d'avant.
// null si moins de 2 ventes dans l'une des deux périodes.
function trend(sales, days, now) {
  const recent = sales.filter(s => s.at > now - days * DAY_MS).map(s => s.price);
  const before = sales.filter(s => s.at <= now - days * DAY_MS && s.at > now - 2 * days * DAY_MS).map(s => s.price);
  if (recent.length < 2 || before.length < 2) return null;
  const a = median(recent), b = median(before);
  return b ? Math.round((a - b) / b * 1000) / 10 : null;
}

// ─── Prix comparables (19 oct. 2026) ────────────────────────────────────────
// Depuis le 1er sept. 2026, eBay.fr inclut dans le prix affiché les « frais de protection
// acheteurs » des vendeurs particuliers : 0,10 € + 7 % jusqu'à 20 € + 4 % de 20 à 300 €
// + 2 % de 300 à 4 000 €. Vinted, lui, nous donne le prix de l'article sans frais. Pour
// comparer les deux, on ramène les ventes eBay au prix fixé par le vendeur. Un prix déjà
// rond (vendeur pro, sans frais) est gardé ; vérifié sur les données : 67 ventes sur 131
// redeviennent rondes une fois les frais retirés (25,00 € → 26,85 € affichés).
function ebayBuyerFee(x) {
  return 0.10 + 0.07 * Math.min(x, 20) + 0.04 * Math.max(0, Math.min(x, 300) - 20) + 0.02 * Math.max(0, Math.min(x, 4000) - 300);
}
const isRoundPrice = x => [0, 49, 50, 90, 95, 98, 99].includes(Math.round(x * 100) % 100);
function sellerPrice(price, source) {
  if (source === 'vinted' || isRoundPrice(price)) return price;
  let lo = 0, hi = price;
  for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; (m + ebayBuyerFee(m) < price) ? lo = m : hi = m; }
  return round2(lo);
}
// Ventes qui ne disent rien du prix d'UNE carte : lots, plusieurs exemplaires, fausses cartes
// « set de » sauf « Set de Base » (21 oct. 2026 : le nom de la 1re série faisait passer ses
// annonces pour des lots — 130 sur 200 écartées, ventes du Set de Base hors de la cote)
const LOT_RE = /\b(lots?|bundle|x\s?[2-9]|[2-9]\s?x|[2-9]\s?(cartes|cards|exemplaires)|set\s+de(?!\s+base)|collection\s+de)\b/i;
const FAKE_RE = /\b(proxy|fake|custom|r[ée]plique|replica|fan\s?art|orica|contrefa[cç]on)\b/i;
// 9 déc. 2026 : « 2 DRACAUFEU EX Promo SVP161 + SVP196 » (deux cartes) : un nombre 2-9 en tête de titre
// suivi d'un « + » plus loin, ou deux numéros reliés par « + »
const PLUS_LOT_RE = /^\s*[2-9]\s+[^\d].*\+|(^|[^a-z0-9])[a-z]*\d+(\/\d+)?\s*\+\s*([a-z]{2,}\d{2,}|\d+\s*\/\s*\d+)/i;
const isUsableSale = title => !LOT_RE.test(title || '') && !FAKE_RE.test(title || '') && !PLUS_LOT_RE.test(title || '');

// Prix aberrants : écart à la médiane > 3 « écarts médians » (MAD), avec une marge d'au
// moins 35 % pour ne pas couper les variations normales (méthode robuste, insensible
// aux valeurs extrêmes, contrairement à la moyenne ± écart-type).
function trimOutliers(prices) {
  if (prices.length < 5) return { kept: prices, removed: 0 };
  const med = median(prices);
  const mad = median(prices.map(p => Math.abs(p - med)));
  const tol = Math.max(3 * 1.4826 * mad, 0.35 * med);
  const kept = prices.filter(p => Math.abs(p - med) <= tol);
  return { kept, removed: prices.length - kept.length };
}
// Indice de confiance : nombre de ventes, resserrement des prix (écart interquartile
// rapporté à la médiane) et fraîcheur de la période utilisée
function confidenceOf(prices, days) {
  if (prices.length < 3) return { level: 'faible', reason: 'trop peu de ventes' };
  const s = [...prices].sort((a, b) => a - b);
  const q = f => s[Math.floor((s.length - 1) * f)];
  const spread = (q(0.75) - q(0.25)) / median(s);
  const pct = Math.round(spread * 100);
  if (s.length >= 10 && spread <= 0.25 && days <= 30) return { level: 'haute', spread: pct };
  if (s.length >= 5 && spread <= 0.4) return { level: 'moyenne', spread: pct };
  return { level: 'faible', spread: pct, reason: s.length < 5 ? 'peu de ventes' : 'prix très dispersés' };
}

// Retrait des prix aberrants, sauf pour les ventes incluses à la main (décision de l'admin)
function trimKeepManual(list) {
  const auto = trimOutliers(list.filter(s => !s.manual).map(s => s.price));
  return { kept: [...auto.kept, ...list.filter(s => s.manual).map(s => s.price)], removed: auto.removed };
}
function estimateFor(sales, now, upTo = Infinity) {
  for (const days of ESTIMATE_WINDOWS) {
    const all = sales.filter(s => s.at > now - days * DAY_MS && s.at <= upTo);
    if (all.length >= (WINDOW_MIN_SALES[days] || MIN_SALES) || days === COTE_DAYS) {
      const { kept: p, removed } = trimKeepManual(all);
      // Date de la vente la plus récente de la période (affichée : « dernière vente il y a N j »)
      const lastAt = all.reduce((m, s) => Math.max(m, s.at), 0) || null;
      // 8 déc. 2026 : ventes d'annonces qui acceptaient les offres (prix réel peut-être plus bas,
      // eBay ne le publie pas) et cote « peu fiable » sous MIN_SALES ventes, affichée partout
      const offers = all.filter(s => s.offer).length;
      return p.length ? { days, count: p.length, removed, median: round2(median(p)), min: round2(Math.min(...p)), max: round2(Math.max(...p)),
        confidence: confidenceOf(p, days), lastAt, offers, reliable: p.length >= MIN_SALES } : null;
    }
  }
  return null;
}
function statsFor(sales, now) {
  const in90 = sales.filter(s => s.at > now - COTE_DAYS * DAY_MS);
  const prices = trimKeepManual(in90).kept;
  // Origine des ventes : 'vinted' et 'ebay-enchere' / 'ebay-achat' viennent de l'historique
  // construit par PokéBot (Pi), le reste des ventes eBay lues sur le site depuis le PC
  const sources = {};
  for (const s of in90) {
    const k = s.source === 'vinted' ? 'vinted' : /^ebay-(enchere|achat)$/.test(s.source) ? 'ebaypi' : 'ebay';
    sources[k] = (sources[k] || 0) + 1;
  }
  // Estimation sur la période la plus récente qui a assez de ventes (choix du user,
  // 18 oct. 2026) : les cartes qui viennent de sortir changent de prix chaque semaine,
  // une médiane sur 90 j serait en retard. 3 j si ≥ 8 ventes (8 déc.), 7 j si ≥ 5 ventes, sinon 14, 30, puis 90 j.
  return {
    sources,
    estimate: estimateFor(sales, now),
    count: prices.length,
    enough: prices.length >= MIN_SALES,
    min: prices.length ? round2(Math.min(...prices)) : null,
    median: round2(median(prices)),
    max: prices.length ? round2(Math.max(...prices)) : null,
    trend7: trend(sales, 7, now),
    trend30: trend(sales, 30, now),
  };
}

// Cote complète d'une carte : raw + chaque segment gradé trouvé.
// soldRows = lignes de sold_items (card_name, card_number, title, price, sold_date, created_at).
// 22 nov. 2026 : une annonce à plusieurs exemplaires (ventes « …#v3 », « …#v4 »…) compte pour
// au plus MAX_SALES_PER_LISTING ventes (les plus récentes) : un vendeur en gros ne fait plus la cote à lui seul.
const MAX_SALES_PER_LISTING = 2;
// sold_items.offer (8 déc. 2026) : 1 = l'annonce acceptait les offres (eBay « Meilleure offre ») :
// le prix payé a pu être plus bas, sans moyen de le savoir (eBay ne publie pas le montant accepté) ;
// 2 = « offre acceptée » affichée par eBay. Dans les deux cas la vente GARDE le prix affiché dans la cote
// (choix du user, 8 déc. 2026) : elle est seulement comptée et signalée.
const OFFER_POSSIBLE = 1, OFFER_ACCEPTED = 2;
function salesBySegment(soldRows, cardName, cardNumber, opts = {}) {
  const bySegment = {};
  const items = [];
  for (const r of soldRows) {
    if (!r.price || r.price <= 0 || !sameCard(r.card_name, r.card_number, cardName, cardNumber, r.title)) continue;
    if (!r.manual && !isUsableSale(r.title)) continue; // inclusion manuelle : gardée même si le titre ressemble à un lot
    const at = parseSoldDate(r.sold_date, r.created_at);
    if (at == null) continue;
    items.push({ r, at });
  }
  items.sort((a, b) => b.at - a.at);
  const perListing = new Map();
  for (const { r, at } of items) {
    const base = r.link ? String(r.link).split('#')[0] : '';
    if (base && !r.manual) {
      const n = (perListing.get(base) || 0) + 1;
      perListing.set(base, n);
      if (n > MAX_SALES_PER_LISTING) continue;
    }
    const seg = segmentOf(detectGrade(r.title), r.condition || conditionFromText(r.title), variantOfRow(r, opts));
    (bySegment[seg] = bySegment[seg] || []).push({ price: sellerPrice(r.price, r.source || ''), at, source: r.source || '', manual: !!r.manual,
      offer: Number(r.offer) === OFFER_POSSIBLE || Number(r.offer) === OFFER_ACCEPTED });
  }
  return bySegment;
}
// Estimation de la version normale telle qu'elle était juste avant le jour « at » (bilan de précision)
function estimateBefore(soldRows, cardName, cardNumber, at) {
  const before = soldRows.filter(r => { const t = parseSoldDate(r.sold_date, r.created_at); return t != null && t < at; });
  const raw = salesBySegment(before, cardName, cardNumber).raw || [];
  return estimateFor(raw, at, at - 1);
}
function computeCote(soldRows, cardName, cardNumber, now = Date.now(), opts = {}) {
  const bySegment = salesBySegment(soldRows, cardName, cardNumber, opts);
  const segments = {};
  for (const [seg, sales] of Object.entries(bySegment)) segments[seg] = statsFor(sales, now);
  const raw = segments.raw || statsFor([], now);
  delete segments.raw;
  return { days: COTE_DAYS, minSales: MIN_SALES, raw, graded: segments };
}

// ─── Évolution de la cote (28 oct. 2026) ────────────────────────────────────
// Pour chaque jour (chaque semaine si les ventes couvrent plus de 4 mois), l'estimation
// telle qu'elle aurait été calculée ce jour-là : mêmes règles que la cote (période
// adaptative 7/14/30/90 j, prix aberrants écartés), avec les seules ventes connues à cette
// date. Marche pour toutes les cartes, suivies ou non. + les ventes elles-mêmes (nuage de points).
const HISTORY_MAX_SALES = 400;
function historyFor(sales, now) {
  if (!sales.length) return { points: [], sales: [] };
  const sorted = [...sales].sort((a, b) => a.at - b.at);
  const first = sorted[0].at;
  const step = now - first > 120 * DAY_MS ? 7 * DAY_MS : DAY_MS;
  const d = new Date(now); d.setHours(23, 59, 59, 999);
  const points = [];
  for (let t = d.getTime(); t >= first; t -= step) {
    const est = estimateFor(sorted, t, t);
    if (est) points.push({ at: t, median: est.median, count: est.count, days: est.days });
  }
  points.reverse();
  return { points, sales: sorted.slice(-HISTORY_MAX_SALES).map(s => ({ at: s.at, price: s.price, source: s.source })) };
}
// { segments: { raw: { points, sales }, Reverse: {…}, 'PSA 10': {…} } }, segments par nombre de ventes
function coteHistory(soldRows, cardName, cardNumber, now = Date.now(), opts = {}) {
  const bySegment = salesBySegment(soldRows, cardName, cardNumber, opts);
  const segments = {};
  for (const [seg, sales] of Object.entries(bySegment).sort((a, b) => (b[0] === 'raw') - (a[0] === 'raw') || b[1].length - a[1].length))
    segments[seg] = historyFor(sales, now);
  return { minSales: MIN_SALES, segments };
}

// Verdict d'une annonce : compare son prix à la médiane du bon segment
// (raw, ou même organisme + même note pour une gradée).
function verdictFor(cote, price, title, condition = '', opts = {}) {
  const seg = segmentOf(detectGrade(title), condition || conditionFromText(title), listingVariant(title, opts));
  const stats = seg === 'raw' ? cote.raw : cote.graded[seg];
  // Comparé à l'estimation (période récente), pas à la médiane 90 j
  const ref = stats?.estimate;
  const base = { segment: seg, count: ref?.count || 0, median: ref?.median ?? null, days: ref?.days || null };
  if (!ref || ref.count < MIN_SALES || !ref.median || !(price > 0)) {
    return { ...base, verdict: 'insufficient', label: 'Pas assez de ventes', emoji: '⚪' };
  }
  const ratio = price / ref.median;
  const pct = Math.round(ratio * 100);
  if (ratio < GOOD_DEAL_MAX) return { ...base, ratio: pct, verdict: 'good', label: 'Bonne affaire', emoji: '🟢' };
  if (ratio > TOO_EXPENSIVE_MIN) return { ...base, ratio: pct, verdict: 'expensive', label: 'Trop cher', emoji: '🔴' };
  return { ...base, ratio: pct, verdict: 'fair', label: 'Prix juste', emoji: '🟡' };
}

module.exports = { computeCote, coteHistory, verdictFor, detectGrade, variantOf, variantFromAspects, listingVariant, isNonHoloText, NON_HOLO, estimateBefore, VARIANTS, sellerPrice, isUsableSale, ebayBuyerFee, parseSoldDate, OFFER_POSSIBLE, OFFER_ACCEPTED, sameCard, sameCardMatcher, firstNameWord, splitNumber, normName, conditionFromText, conditionGroup, DAMAGED_SEGMENT, COTE_DAYS, MIN_SALES };
