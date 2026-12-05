/* ── COTES.JS — onglet « Cotes » (section Prix, 28 oct. 2026) ──
   Le prix de chaque carte, série par série, sans lancer d'analyse : la cote est lue
   dans l'historique de ventes déjà en base (/api/prices/*), aucune recherche eBay ni
   Vinted. Les annonces actives et la comparaison CardMarket restent dans l'Analyse
   (bouton « Lancer une analyse » sur la fiche d'une carte). Images : TCGdex, comme le catalogue. */

let _ct = { sets: [], setId: '', cards: [], mode: 'set', query: '', filter: '', sort: 'num', onlyPriced: true, loading: false };
const _ctImages = {}; // set_id → { numéro en minuscules → url image }
try {
  const saved = JSON.parse(localStorage.getItem('pb-cotes') || '{}');
  if (saved.setId) _ct.setId = saved.setId;
  if (saved.sort) _ct.sort = saved.sort;
  if (typeof saved.onlyPriced === 'boolean') _ct.onlyPriced = saved.onlyPriced;
} catch {}
const _ctSave = () => { try { localStorage.setItem('pb-cotes', JSON.stringify({ setId: _ct.setId, sort: _ct.sort, onlyPriced: _ct.onlyPriced })); } catch {} };

const ctEur = x => x == null ? '—' : Number(x).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const ctPct = x => (x > 0 ? '+' : '') + String(x).replace('.', ',') + ' %';
// Prix affiché d'une carte (22 nov. 2026) : cote sur ventes, sinon (aucune vente) ordre de grandeur
// tiré des annonces eBay en ligne, marqué « indicatif »
function ctShown(c) {
  if (c.price) return { value: c.price.median, kind: 'ventes' };
  if (c.indicative) return { value: c.indicative.value, kind: 'indicatif' };
  return null;
}
const ctNumKey = n => String(n || '').toLowerCase().split('/')[0].trim().replace(/^0+(?=\d)/, '');

async function loadCotesTab() {
  const el = document.getElementById('cotesContent');
  if (!el) return;
  if (!_ct.sets.length) {
    el.innerHTML = '<div class="no-res">Chargement des séries…</div>';
    const d = await fetch('/api/prices/sets', { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
    if (!d.success || !d.sets?.length) { el.innerHTML = '<div class="no-res">Impossible de charger les séries</div>'; return; }
    _ct.sets = d.sets;
    if (!_ct.sets.some(s => s.id === _ct.setId)) _ct.setId = _ct.sets[0].id;
  }
  renderCotesShell();
  if (_ct.mode === 'search' && _ct.query) ctSearchAll(_ct.query); else ctLoadSet(_ct.setId);
}

function renderCotesShell() {
  const el = document.getElementById('cotesContent');
  if (!el) return;
  const opts = _ct.sets.map(s => `<option value="${escHtml(s.id)}"${s.id === _ct.setId ? ' selected' : ''}>${escHtml(s.name)}${s.releaseDate ? ' · ' + escHtml(s.releaseDate.slice(0, 4)) : ''}</option>`).join('');
  el.innerHTML = `
    <div class="ct-head">
      <div>
        <h2 class="goals-title page-title" style="margin:0">Cotes et catalogue</h2>
        <div class="ct-sub">Prix estimé de chaque carte d'après les ventes déjà enregistrées (cartes FR, Near Mint / Mint / Excellent, prix vendeur hors frais). Rien n'est recherché sur eBay ni Vinted : pour les annonces en cours et CardMarket, lance une analyse depuis la fiche de la carte.</div>
      </div>
      <button class="btn-ghost ct-cat-btn" onclick="openCartesDrawer()" title="Parcourir les séries pour analyser une carte, la suivre, l'ajouter à un objectif ou coller une liste">Ouvrir le catalogue</button>
    </div>
    <div class="ct-toolbar">
      <select id="ctSet" onchange="ctPickSet(this.value)" aria-label="Série">${opts}</select>
      <input id="ctFilter" type="search" placeholder="Filtrer par nom ou numéro…" value="${escHtml(_ct.filter)}" oninput="ctOnFilter(this.value)">
      <select id="ctSort" onchange="_ct.sort=this.value;_ctSave();renderCotesGrid()" aria-label="Tri">
        <option value="num"${_ct.sort === 'num' ? ' selected' : ''}>Tri : numéro</option>
        <option value="desc"${_ct.sort === 'desc' ? ' selected' : ''}>Tri : prix décroissant</option>
        <option value="asc"${_ct.sort === 'asc' ? ' selected' : ''}>Tri : prix croissant</option>
        <option value="sales"${_ct.sort === 'sales' ? ' selected' : ''}>Tri : nombre de ventes</option>
      </select>
      <label class="ct-check"><input type="checkbox" ${_ct.onlyPriced ? 'checked' : ''} onchange="_ct.onlyPriced=this.checked;_ctSave();renderCotesGrid()"> Avec un prix seulement</label>
    </div>
    <div id="ctSearchHint"></div>
    <div id="ctSummary" class="ct-sub" style="margin:6px 0 10px"></div>
    <div id="ctPrecision" class="ct-sub" style="margin:-4px 0 10px"></div>
    <div id="ctGrid"><div class="no-res">Chargement…</div></div>`;
  ctUpdateSearchHint();
  ctLoadPrecision();
}

// Bilan de précision (calculé chaque nuit) : la cote de la veille comparée aux ventes des 7 derniers jours
async function ctLoadPrecision() {
  const d = await fetch('/api/cote/precision', { credentials: 'include' }).then(r => r.json()).catch(() => null);
  const el = document.getElementById('ctPrecision');
  if (!el || !d?.success || !d.at) return;
  const g = d.groups || {};
  const part = (label, x) => x?.n ? `<div class="ct-acc-t"><span>${label}</span><b>écart médian ${x.medianErr} %</b><small>${x.n} ventes</small></div>` : '';
  const merge = (...xs) => { const ok = xs.filter(x => x?.n); if (!ok.length) return null;
    const n = ok.reduce((a, x) => a + x.n, 0); return { n, medianErr: Math.round(ok.reduce((a, x) => a + x.medianErr * x.n, 0) / n) }; };
  const parts = [part('5 ventes ou plus', merge(g.haute, g.moyenne, g.faible)), part('1 à 4 ventes', g.peu), part('indicatif', g.indicatif)].filter(Boolean);
  el.innerHTML = parts.length ? `<div class="ct-acc-h">Justesse mesurée sur les ventes des 7 derniers jours (cote de la veille comparée au prix obtenu)</div><div class="ct-acc">${parts.join('')}</div>` : '';
}

function ctPickSet(id) {
  _ct.setId = id; _ct.mode = 'set'; _ct.filter = ''; _ctSave();
  const f = document.getElementById('ctFilter'); if (f) f.value = '';
  ctUpdateSearchHint();
  ctLoadSet(id);
}

function ctOnFilter(v) {
  _ct.filter = v;
  if (_ct.mode === 'search' && !v.trim()) { _ct.mode = 'set'; ctLoadSet(_ct.setId); }
  ctUpdateSearchHint();
  renderCotesGrid();
}

// Lien « chercher dans toutes les séries » sous la barre, dès 2 lettres tapées
function ctUpdateSearchHint() {
  const el = document.getElementById('ctSearchHint');
  if (!el) return;
  const q = _ct.filter.trim();
  if (_ct.mode === 'search') {
    el.innerHTML = `<div class="ct-sub">Résultats dans toutes les séries pour « ${escHtml(_ct.query)} » · <a href="#" onclick="ctPickSet(_ct.setId);return false">revenir à la série</a></div>`;
  } else {
    el.innerHTML = q.length >= 2 ? `<div class="ct-sub"><a href="#" onclick="ctSearchAll(_ct.filter.trim());return false">Chercher « ${escHtml(q)} » dans toutes les séries</a></div>` : '';
  }
}

async function ctLoadSet(setId) {
  const grid = document.getElementById('ctGrid');
  if (grid) grid.innerHTML = '<div class="no-res">Calcul des cotes de la série…</div>';
  const d = await fetch('/api/prices/set/' + encodeURIComponent(setId), { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  if (_ct.mode !== 'set' || _ct.setId !== setId) return; // autre série choisie entre-temps
  if (!d.success) { if (grid) grid.innerHTML = '<div class="no-res">Impossible de charger les cotes</div>'; return; }
  _ct.cards = d.cards || [];
  _ct.at = d.at;
  renderCotesGrid();
  ctLoadImages([setId]);
}

async function ctSearchAll(q) {
  if (!q || q.length < 2) return;
  _ct.mode = 'search'; _ct.query = q; _ct.filter = '';
  const f = document.getElementById('ctFilter'); if (f) f.value = '';
  ctUpdateSearchHint();
  const grid = document.getElementById('ctGrid');
  if (grid) grid.innerHTML = '<div class="no-res">Recherche…</div>';
  const d = await fetch('/api/prices/search?q=' + encodeURIComponent(q), { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  if (_ct.mode !== 'search' || _ct.query !== q) return;
  if (!d.success) { if (grid) grid.innerHTML = '<div class="no-res">Recherche impossible</div>'; return; }
  _ct.cards = d.cards || [];
  _ct.more = !!d.more;
  _ct.at = Date.now();
  renderCotesGrid();
  ctLoadImages([...new Set(_ct.cards.map(c => c.setId))].slice(0, 20));
}

// Images des cartes : fiche de la série sur TCGdex (même source que le catalogue)
async function ctLoadImages(setIds) {
  for (const id of setIds) {
    if (_ctImages[id]) continue;
    try {
      const set = await fetch(TCGDEX + '/sets/' + encodeURIComponent(id)).then(r => r.json());
      const total = set.cardCount?.official || set.cardCount?.total;
      const map = {};
      for (const c of set.cards || []) {
        if (!c.image) continue;
        map[cardNumberFor(c.localId, set.id, set.name, total).toLowerCase()] = c.image + '/low.webp';
        map['#' + ctNumKey(c.localId)] = map['#' + ctNumKey(c.localId)] || c.image + '/low.webp';
      }
      _ctImages[id] = map;
    } catch { _ctImages[id] = {}; }
  }
  document.querySelectorAll('#ctGrid img[data-ct-img]').forEach(img => {
    const src = ctImageFor(img.dataset.set, img.dataset.num);
    if (src) { img.src = src; img.removeAttribute('data-ct-img'); img.style.visibility = ''; }
  });
}
function ctImageFor(setId, number) {
  const m = _ctImages[setId];
  if (!m) return null;
  return m[String(number || '').toLowerCase()] || m['#' + ctNumKey(number)] || null;
}

function ctVisibleCards() {
  const q = _ct.filter.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  let list = _ct.cards.map((c, i) => ({ ...c, _i: i }));
  if (_ct.mode === 'set' && q) list = list.filter(c => (c.name + ' ' + c.number).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q));
  if (_ct.onlyPriced) list = list.filter(c => ctShown(c) || Object.keys(c.variants || {}).length);
  const p = c => ctShown(c)?.value ?? -1;
  const numOf = c => { const m = String(c.number).match(/\d+/); return m ? parseInt(m[0], 10) : 0; };
  if (_ct.sort === 'desc') list.sort((a, b) => p(b) - p(a));
  else if (_ct.sort === 'asc') list.sort((a, b) => (p(a) < 0 ? 1e9 : p(a)) - (p(b) < 0 ? 1e9 : p(b)));
  else if (_ct.sort === 'sales') list.sort((a, b) => (b.price?.count || 0) - (a.price?.count || 0));
  else if (_ct.mode === 'set') list.sort((a, b) => numOf(a) - numOf(b) || String(a.number).localeCompare(String(b.number)));
  return list;
}

function renderCotesGrid() {
  const grid = document.getElementById('ctGrid');
  if (!grid) return;
  const list = ctVisibleCards();
  const priced = _ct.cards.filter(c => c.price).length;
  const other = _ct.cards.filter(c => !c.price && c.indicative).length;
  const sum = document.getElementById('ctSummary');
  if (sum) sum.textContent = `${priced} carte${priced > 1 ? 's' : ''} avec des ventes, ${other} avec un prix indicatif (annonces), sur ${_ct.cards.length}`
    + (_ct.more ? ' (120 premiers résultats)' : '')
    + (_ct.at ? ` · calculé à ${new Date(_ct.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : '');
  if (!list.length) {
    grid.innerHTML = `<div class="no-res">${_ct.cards.length && _ct.onlyPriced ? 'Aucune vente enregistrée pour ces cartes pour l\'instant. Décoche « Avec un prix seulement » pour les voir toutes.' : 'Aucune carte'}</div>`;
    return;
  }
  grid.innerHTML = '<div class="ct-grid">' + list.map(ctCardHtml).join('') + '</div>';
}

function ctCardHtml(c) {
  const src = ctImageFor(c.setId, c.number);
  const img = `<img class="ct-img" alt="" loading="lazy" ${src ? `src="${escHtml(src)}"` : `data-ct-img="1" data-set="${escHtml(c.setId)}" data-num="${escHtml(c.number)}" style="visibility:hidden"`} onerror="this.style.visibility='hidden'">`;
  const p = c.price;
  const shown = ctShown(c);
  const weak = false; // (étape 4 lisibilité) plus d'orange : seul « peu fiable » reste signalé
  const meta = !shown ? '' : shown.kind === 'indicatif' ? `indicatif · ${c.indicative.asks} annonces en ligne`
    : `${p.count} vente${p.count > 1 ? 's' : ''} · ${p.days} j${p.count < 5 ? ' · <span class="ct-warn">peu fiable</span>' : ''}`;
  const trend = p?.trend30 != null ? `<span class="ct-trend ${p.trend30 > 0 ? 'up' : p.trend30 < 0 ? 'down' : ''}">${ctPct(p.trend30)} / 30 j</span>` : '';
  const vars = Object.entries(c.variants || {}).map(([k, v]) => `<span class="ct-var">${escHtml(k)} ${ctEur(v.median)}</span>`).join('');
  return `<div class="ct-card" onclick="ctOpen(${c._i})" title="Voir le détail">
    ${img}
    <div class="ct-info">
      <div class="ct-name">${escHtml(c.name)}</div>
      <div class="ct-num">${escHtml(c.number)}${_ct.mode === 'search' ? ' · ' + escHtml(c.setName || '') : ''}</div>
      <div class="ct-price${shown ? '' : ' none'}">${shown ? (shown.kind === 'indicatif' ? '≈ ' : '') + ctEur(shown.value) : 'Pas de vente'}</div>
      ${shown ? `<div class="ct-meta${weak ? ' weak' : ''}">${meta}</div>` : ''}
      ${trend}
      ${vars ? `<div class="ct-vars">${vars}</div>` : ''}
    </div>
  </div>`;
}

// Fiche d'une carte : détail de la cote, variantes, gradées, courbe, et accès à l'Analyse
function ctOpen(i) {
  const c = _ct.cards[i];
  if (!c) return;
  document.getElementById('ctOverlay')?.remove();
  const line = (label, s) => `<tr><td>${escHtml(label)}</td><td class="ct-r"><b>${ctEur(s.median)}</b></td><td class="ct-r">${ctEur(s.min)} – ${ctEur(s.max)}</td><td class="ct-r">${s.count} · ${s.days} j</td><td style="color:${CONFIDENCE_COLOR[s.confidence] || 'var(--t2)'}">${escHtml(s.confidence || '')}</td></tr>`;
  const rows = [
    c.price ? line(c.holoSplit ? 'Holo (NM / M / E)' : 'Normale (NM / M / E)', c.price) : '',
    ...Object.entries(c.variants || {}).map(([k, v]) => line(k, v)),
    ...Object.entries(c.graded || {}).map(([k, v]) => line(k + ' (gradée)', v)),
  ].join('');
  const shown = ctShown(c);
  const ind = c.indicative
    ? `<div class="ct-sub" style="margin-top:8px">Indicatif d'après ${c.indicative.asks} annonces eBay en ligne : ${ctEur(c.indicative.value)} (prix médian des annonces ${ctEur(c.indicative.askMedian)}, corrigé de l'écart habituel entre annonce et vente). Ordre de grandeur seulement : en général à ± 50 % du prix réellement obtenu.</div>` : '';
  const src = ctImageFor(c.setId, c.number);
  const ov = document.createElement('div');
  ov.id = 'ctOverlay';
  ov.className = 'ct-overlay';
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  ov.innerHTML = `<div class="ct-modal" role="dialog" aria-label="${escHtml(c.name)}">
    <button class="ct-close" onclick="document.getElementById('ctOverlay').remove()" aria-label="Fermer">✕</button>
    <div class="ct-modal-head">
      ${src ? `<img src="${escHtml(src.replace('/low.webp', '/high.webp'))}" onerror="this.src='${escHtml(src)}'" alt="">` : ''}
      <div>
        <div class="ct-modal-name">${escHtml(c.name)}</div>
        <div class="ct-sub">${escHtml(c.number)} · ${escHtml(c.setName || '')}</div>
        <div class="ct-modal-price">${shown ? (shown.kind === 'indicatif' ? '≈ ' : '') + ctEur(shown.value) : 'Pas de vente enregistrée'}</div>
        ${shown?.kind === 'indicatif' ? `<div class="ct-sub">Estimation indicative : aucune vente enregistrée, d'après les annonces en ligne</div>` : ''}
        ${c.price?.trend7 != null || c.price?.trend30 != null ? `<div class="ct-sub">Tendance : ${c.price.trend7 != null ? ctPct(c.price.trend7) + ' sur 7 j' : ''}${c.price.trend7 != null && c.price.trend30 != null ? ' · ' : ''}${c.price.trend30 != null ? ctPct(c.price.trend30) + ' sur 30 j' : ''}</div>` : ''}
        <button class="btn-primary" style="margin-top:12px" onclick="ctAnalyse(${i})">Lancer une analyse</button>
        <div class="ct-sub" style="margin-top:4px">Annonces eBay et Vinted en cours, CardMarket</div>
      </div>
    </div>
    ${ind}
    ${rows ? `<table class="ct-table"><thead><tr><th>Version</th><th class="ct-r">Cote</th><th class="ct-r">Fourchette</th><th class="ct-r">Ventes</th><th>Confiance</th></tr></thead><tbody>${rows}</tbody></table>` : ''}
    ${typeof coteChartHtml === 'function' ? coteChartHtml(c.name, c.number) : ''}
    <div class="ct-listings-head">
      <div class="ct-modal-sec">Annonces suivies par le Pi</div>
      <div class="ct-chips" id="ctListChips"></div>
    </div>
    <div class="ct-sub" style="margin-bottom:6px">Annonces déjà trouvées et suivies par le Pi (aucune nouvelle recherche). État relu au fil des vérifications : un prix ou un statut peut dater de quelques jours.</div>
    <div id="ctListings"><div class="no-res">Chargement…</div></div>
  </div>`;
  document.body.appendChild(ov);
  if (typeof loadCoteCharts === 'function') loadCoteCharts(ov);
  ctLoadListings(c);
}

// Annonces suivies d'une carte (table tracked_listings, même source que l'Historique de ventes)
let _ctListings = { key: '', list: [], filter: 'active' };
async function ctLoadListings(c) {
  const key = c.name + '|' + c.number;
  _ctListings = { key, list: [], filter: 'active' };
  const d = await fetch(`/api/history-cards/listings?name=${encodeURIComponent(c.name)}&number=${encodeURIComponent(c.number)}`, { credentials: 'include' })
    .then(r => r.json()).catch(() => ({ success: false }));
  if (_ctListings.key !== key || !document.getElementById('ctListings')) return;
  if (!d.success) { document.getElementById('ctListings').innerHTML = '<div class="no-res">Impossible de charger les annonces</div>'; return; }
  _ctListings.list = d.listings || [];
  if (!_ctListings.list.some(l => l.status === 'active')) _ctListings.filter = 'all';
  ctRenderListings();
}
function ctRenderListings() {
  const box = document.getElementById('ctListings'), chips = document.getElementById('ctListChips');
  if (!box) return;
  const all = _ctListings.list, active = all.filter(l => l.status === 'active');
  if (chips) chips.innerHTML = all.length ? [['active', 'En cours · ' + active.length], ['all', 'Toutes · ' + all.length]].map(([k, label]) =>
    `<button class="btn-ghost${_ctListings.filter === k ? ' on' : ''}" onclick="_ctListings.filter='${k}';ctRenderListings()">${label}</button>`).join('') : '';
  let list = _ctListings.filter === 'active' ? active : all;
  if (_ctListings.filter === 'active') list = [...list].sort((a, b) => a.price - b.price);
  if (!list.length) { box.innerHTML = `<div class="no-res">${all.length ? 'Aucune annonce en cours' : 'Aucune annonce suivie pour cette carte pour l\'instant'}</div>`; return; }
  const date = t => t ? new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) : '';
  box.innerHTML = '<div class="ct-listings">' + list.map(l => {
    const [label, color] = (typeof LISTING_STATUS !== 'undefined' && LISTING_STATUS[l.status]) || [l.status, 'var(--t3)'];
    const href = l.url ? (l.source === 'vinted' ? l.url : ebayItemLink(l.url)) : '';
    const type = l.source === 'vinted' ? 'Vinted' : l.end_time ? 'eBay enchère' : 'eBay achat immédiat';
    const when = l.status === 'sold' ? 'vendue le ' + date(l.sold_at) : l.end_time && l.status === 'active' ? 'fin le ' + date(l.end_time) : 'vue le ' + date(l.last_seen);
    return `<div class="ct-listing">
      ${l.image ? `<img src="${escHtml(ebayThumb(l.image))}" loading="lazy" alt="">` : '<div class="ct-listing-noimg"></div>'}
      <div class="ct-listing-main">
        <div class="ct-listing-title" title="${escHtml(l.title || '')}">${href ? `<a href="${escHtml(href)}" target="_blank" rel="noopener">${escHtml(l.title || '')}</a>` : escHtml(l.title || '')}</div>
        <div class="ct-sub">${type}${l.bid_count ? ' · ' + l.bid_count + ' enchère(s)' : ''}${l.condition ? ' · ' + escHtml(l.condition) : ''} · ${when}${_ctListings.filter === 'all' ? ` · <span style="color:${color}" title="${escHtml(l.reject_reason || '')}">${label}${l.reject_reason ? ' (' + escHtml(l.reject_reason) + ')' : ''}</span>` : ''}</div>
      </div>
      <b class="ct-listing-price">${ctEur(l.price)}</b>
    </div>`;
  }).join('') + '</div>';
}

// Remplit la recherche avec la carte et lance l'analyse habituelle
function ctAnalyse(i) {
  const c = _ct.cards[i];
  if (!c) return;
  document.getElementById('ctOverlay')?.remove();
  // Oublie la série et la variante de la recherche précédente (comme le catalogue)
  if (typeof currentDetectedSerie !== 'undefined') currentDetectedSerie = null;
  const serieSel = document.getElementById('serieSelect'); if (serieSel) serieSel.value = '';
  const varSel = document.getElementById('variant'); if (varSel) varSel.value = '';
  const qs = document.getElementById('quickSearch');
  if (qs && typeof onQuickSearchInput === 'function') { qs.value = c.name + ' ' + c.number; onQuickSearchInput(); }
  else {
    const n = document.getElementById('cardName'), num = document.getElementById('cardNumber');
    if (n) n.value = c.name;
    if (num) num.value = c.number;
  }
  if (typeof doSearch === 'function') doSearch();
}

document.addEventListener('keydown', e => { if (e.key === 'Escape') document.getElementById('ctOverlay')?.remove(); });
