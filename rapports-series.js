// rapports-series.js : rapport hebdomadaire posté dans le salon Discord de CHAQUE série (7 déc. 2026).
//
// Fonctions pures (sans base ni Discord), utilisées par server.js :
//  - matchSetChannels : retrouve le salon d'une série par son NOM (pas d'ID en dur). Le serveur
//    Discord a un salon par série dans des catégories « Bloc … », nommé « <code>-<nom de la série> »
//    (ex. #sl11-5-destinées-occultes, #ev03-5-151, #ev10-5-foudre-noire-et-flamme-b). Accents,
//    majuscules, emojis et nom coupé sont tolérés ; le code (ev03-5) sert de complément.
//    Une association faite à la main sur le site l'emporte toujours.
//  - buildSetReport : contenu du rapport à partir des cotes calculées d'avance et des ventes.

const STOP = new Set(['et', 'de', 'des', 'du', 'la', 'le', 'les', 'l', 'd', 'a', 'pokemon', 'jcc', 'tcg']);
const slug = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const words = s => slug(s).split('-').filter(w => w && !STOP.has(w));

// Code en tête du nom de salon : « ev03-5-151 » → { code: 'ev03-5', rest: '151' }
const CODE_RE = /^([a-z]{1,5})(\d{1,3})(?:-(5))?(?:-|$)/;
function splitChannelName(name) {
  const s = slug(name);
  const m = s.match(CODE_RE);
  if (!m) return { code: null, rest: s };
  const code = `${m[1]}${String(Number(m[2]))}${m[3] ? '.5' : ''}`;
  return { code, rest: s.slice(m[0].length) };
}
// Code TCGdex → code des salons : sv03.5 → ev3.5, swsh12.5 → eb12.5, sm115 → sl11.5, bw1 → nb1
const PREFIX = { sv: 'ev', swsh: 'eb', sm: 'sl', bw: 'nb', me: 'me', xy: 'xy', dp: 'dp', pl: 'pl', hgss: 'hs' };
const HALF = { sm: ['35', '75', '115'], swsh: ['35', '45', '125'] };   // ids TCGdex sans point
function setCode(setId) {
  const m = String(setId || '').toLowerCase().match(/^([a-z]+)0*(\d+)(?:\.(\d))?[a-z]?$/);
  if (!m || !PREFIX[m[1]]) return null;
  let [, p, n, half] = m;
  if (!half && HALF[p]?.includes(n)) { half = '5'; n = n.slice(0, -1); }
  return `${PREFIX[p]}${Number(n)}${half ? '.5' : ''}`;
}

// Note de ressemblance série ↔ salon (0 = aucun lien)
function scoreMatch(set, ch) {
  const setSlug = words(set.setName).join('-');
  const { code, rest } = splitChannelName(ch.name);
  const chSlug = words(rest).join('-');
  let s = 0;
  if (setSlug && chSlug) {
    if (setSlug === chSlug) s = 100;
    // Nom de salon coupé (« foudre-noire-et-flamme-b ») ou série dont le nom est contenu
    else if (chSlug.length >= 8 && setSlug.startsWith(chSlug)) s = 90;
    else if (setSlug.length >= 8 && chSlug.startsWith(setSlug)) s = 85;
    else {
      const a = new Set(words(set.setName)), b = new Set(words(rest));
      const common = [...a].filter(w => b.has(w)).length;
      const union = new Set([...a, ...b]).size;
      // Tous les mots du salon présents dans la série (« 151 » ↔ « Écarlate et Violet 151 »)
      // Série contenue dans le salon, dernier mot du salon éventuellement coupé
      // (« Flamme Blanche » ↔ « foudre-noire-et-flamme-b », salon commun à deux séries)
      const bl = words(rest), last = bl[bl.length - 1] || '';
      const inChannel = w => b.has(w) || (last.length >= 1 && w !== last && w.startsWith(last));
      if (b.size && common === b.size) s = 70;
      else if (a.size && [...a].every(inChannel)) s = 65;
      else if (union && common / union >= 0.6) s = 60;
    }
  }
  const c = setCode(set.setId);
  if (c && code) s += c === code ? 40 : -30;   // codes connus des deux côtés mais différents : douteux
  return s;
}

// sets : [{ setId, setName }] ; channels : [{ id, name, parentName }]
// → Map setId → { channel, score, how: 'auto' } (série absente = pas de salon trouvé)
function matchSetChannels(sets, channels) {
  const blocs = channels.filter(c => /bloc/i.test(c.parentName || ''));
  const pool = blocs.length ? blocs : channels;
  const out = new Map();
  for (const set of sets) {
    let best = null, second = 0;
    for (const ch of pool) {
      const sc = scoreMatch(set, ch);
      if (!best || sc > best.score) { second = best ? best.score : 0; best = { channel: ch, score: sc }; }
      else if (sc > second) second = sc;
    }
    // Assez proche et sans ex-æquo (sinon : à associer à la main sur le site)
    if (best && best.score >= 60 && best.score > second) out.set(set.setId, { ...best, how: 'auto' });
  }
  return out;
}

// ── Contenu du rapport ──────────────────────────────────────────────────────────────────────
const RELIABLE = new Set(['haute', 'moyenne']);
const MIN_SALES = 5;
const r2 = x => Math.round(x * 100) / 100;
const eur = x => x == null ? '—' : Number(x).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const pct = x => (x > 0 ? '+' : '') + String(Math.round(x * 10) / 10).replace('.', ',') + ' %';
const label = c => `${c.name} ${c.number || ''}`.trim();

// cotes : données de card_cotes de la série ([{ name, number, price: { median, count, confidence, trend7 } }])
// sales : ventes non gradées de la série sur 14 jours ([{ name, number, price, at }])
// previous : { values: { 'nom|numéro': médiane } } du rapport précédent, ou null
function buildSetReport({ setName, totalCards, cotes, sales, previous, now = Date.now() }) {
  const priced = cotes.filter(c => c.price && c.price.median != null);
  const value = r2(priced.reduce((a, c) => a + c.price.median, 0));
  const values = {};
  for (const c of priced) values[label(c)] = c.price.median;
  // Évolution de la valeur sur les cartes cotées aux deux rapports (une carte nouvellement cotée
  // ne fait pas « monter » le set)
  let valueChange = null;
  if (previous?.values) {
    let before = 0, after = 0, n = 0;
    for (const [k, v] of Object.entries(values)) {
      if (previous.values[k] != null) { before += previous.values[k]; after += v; n++; }
    }
    if (n >= 3 && before > 0) valueChange = { pct: Math.round((after - before) / before * 1000) / 10, diff: r2(after - before), cards: n };
  }
  const reliable = priced.filter(c => RELIABLE.has(c.price.confidence) && c.price.count >= MIN_SALES && c.price.trend7 != null);
  const up = reliable.filter(c => c.price.trend7 >= 5).sort((a, b) => b.price.trend7 - a.price.trend7).slice(0, 5);
  const down = reliable.filter(c => c.price.trend7 <= -5).sort((a, b) => a.price.trend7 - b.price.trend7).slice(0, 5);
  const top = [...priced].sort((a, b) => b.price.median - a.price.median).slice(0, 5);

  const week = now - 7 * 86400000;
  const recent = sales.filter(s => s.at > week), prevWeek = sales.filter(s => s.at <= week);
  const bySold = new Map();
  for (const s of recent) {
    const k = label(s);
    const g = bySold.get(k) || bySold.set(k, { k, prices: [] }).get(k);
    g.prices.push(s.price);
  }
  const med = ps => { const x = [...ps].sort((a, b) => a - b), m = Math.floor(x.length / 2); return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2; };
  const mostSold = [...bySold.values()].sort((a, b) => b.prices.length - a.prices.length || med(b.prices) - med(a.prices)).slice(0, 5);
  const bestSales = [...recent].sort((a, b) => b.price - a.price).slice(0, 3);

  const empty = !priced.length && !recent.length;
  const fields = [];
  fields.push({ name: 'Valeur du set', inline: true, value:
    priced.length ? `**${eur(value)}**\n${priced.length} cartes cotées sur ${totalCards}` : '_Aucune carte cotée_' });
  fields.push({ name: 'Sur 7 jours', inline: true, value:
    valueChange ? `**${pct(valueChange.pct)}** (${valueChange.diff >= 0 ? '+' : ''}${eur(valueChange.diff)})\nsur ${valueChange.cards} cartes`
      : previous ? '_Pas assez de cartes comparables_' : '_Première mesure_' });
  const total = r2(recent.reduce((a, s) => a + s.price, 0));
  fields.push({ name: 'Ventes', inline: true, value:
    `**${recent.length}** cette semaine (${prevWeek.length} la précédente)${recent.length ? `\n${eur(total)} au total` : ''}` });
  const list = (arr, fn) => arr.length ? arr.map(fn).join('\n').slice(0, 1024) : '_Rien à signaler_';
  fields.push({ name: '📈 Hausses (7 j)', inline: false, value: list(up, c => `${label(c)} : **${pct(c.price.trend7)}**, ${eur(c.price.median)}`) });
  fields.push({ name: '📉 Baisses (7 j)', inline: false, value: list(down, c => `${label(c)} : **${pct(c.price.trend7)}**, ${eur(c.price.median)}`) });
  fields.push({ name: 'Plus vendues', inline: false, value: list(mostSold, g => `${g.k} : ${g.prices.length} vente${g.prices.length > 1 ? 's' : ''}, médiane ${eur(med(g.prices))}`) });
  fields.push({ name: 'Plus belles ventes', inline: true, value: list(bestSales, s => `${label(s)} : ${eur(s.price)}`) });
  fields.push({ name: 'Cartes les plus chères', inline: true, value: list(top, c => `${label(c)} : ${eur(c.price.median)} (${c.price.count} v.)`) });

  return {
    empty,
    title: `Rapport de la semaine · ${setName}`,
    description: `Cotes sur ventes eBay françaises (médiane, hors frais acheteur). Hausses et baisses : cartes à cote fiable (${MIN_SALES} ventes ou plus).`,
    fields,
    snapshot: { values, value, at: now },
  };
}

module.exports = { slug, splitChannelName, setCode, scoreMatch, matchSetChannels, buildSetReport };
