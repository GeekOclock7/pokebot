/* ── CARTES.JS — cartes drawer, TCGdex browser, tracking pick, suivi, admin ── */

const TCGDEX = 'https://api.tcgdex.net/v2/fr';
let _cbState = { view: 'series', series: null, set: null, cards: [], seriesList: [] };
let _cbSelected = null;

// Cache navigateur pour la liste des séries TCGdex (réponse volumineuse et lente).
// Nettoyage actif au chargement de la page : le cache expiré (>24h) est supprimé
// tout de suite plutôt que d'attendre la prochaine ouverture du tiroir.
const CB_SERIES_CACHE_KEY = 'pb-tcgdex-series-cache';
const CB_SERIES_CACHE_TTL = 24 * 60 * 60 * 1000; // 24h — la liste des séries change rarement
(function cleanupExpiredCbCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(CB_SERIES_CACHE_KEY) || 'null');
    if (cached && Date.now() - cached.fetchedAt >= CB_SERIES_CACHE_TTL) {
      localStorage.removeItem(CB_SERIES_CACHE_KEY);
    }
  } catch { localStorage.removeItem(CB_SERIES_CACHE_KEY); }
})();

/* ── TRACKING PICK ── */
let _trackingPickMode = false;
let _trackingPickList = [];

/* ── DRAWER ── */
function openCartesDrawer() {
  document.getElementById('cartesDrawer').classList.add('open');
  document.getElementById('cartesOverlay').classList.add('open');
  document.body.style.overflow = 'hidden';
  initCartesResize();
  loadCartesBrowser();
}

function closeCartesDrawer() {
  document.getElementById('cartesDrawer').classList.remove('open');
  document.getElementById('cartesOverlay').classList.remove('open');
  document.body.style.overflow = '';
  _cbState.view = 'series'; _cbState.series = null; _cbState.set = null; _cbSelected = null;
  _trackingPickMode = false; _trackingPickList = [];
  const tb = document.getElementById('cb-tracking-bar');
  if (tb) tb.style.display = 'none';
}

document.addEventListener('keydown', e => { if (e.key === 'Escape') closeCartesDrawer(); });

/* ── RESIZE DRAWER ── */
let _resizeInited = false;
function initCartesResize() {
  if (_resizeInited) return;
  _resizeInited = true;
  const handle = document.getElementById('cartesResizeHandle');
  const drawer = document.getElementById('cartesDrawer');
  let startX, startW;
  handle.addEventListener('mousedown', e => {
    startX = e.clientX;
    startW = drawer.offsetWidth;
    handle.classList.add('dragging');
    drawer.style.transition = 'none';
    document.body.classList.add('is-resizing');
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    e.preventDefault();
  });
  function onMove(e) {
    const delta = startX - e.clientX;
    const newW = Math.min(Math.max(startW + delta, 300), window.innerWidth * 0.92);
    drawer.style.width = newW + 'px';
  }
  function onUp() {
    handle.classList.remove('dragging');
    drawer.style.transition = '';
    document.body.classList.remove('is-resizing');
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
  }
}

/* ── BROWSER ── */
async function loadCartesBrowser() {
  const el = document.getElementById('cartesBrowserContent');
  if (!el) return;
  if (_cbState.seriesList.length) { renderCartesBrowser(); return; }

  // Cache navigateur : la réponse TCGdex /series est volumineuse et lente à
  // récupérer, on évite de la re-télécharger à chaque ouverture du tiroir.
  try {
    const cached = JSON.parse(localStorage.getItem(CB_SERIES_CACHE_KEY) || 'null');
    if (cached && Date.now() - cached.fetchedAt < CB_SERIES_CACHE_TTL && Array.isArray(cached.data)) {
      _cbState.seriesList = cached.data;
      renderCartesBrowser();
      return;
    }
  } catch { /* cache corrompu, on retélécharge */ }

  el.innerHTML = '<div style="text-align:center;padding:40px;color:var(--t3);font-size:12px">Chargement des séries… (peut prendre quelques secondes)</div>';
  try {
    const data = await fetch(TCGDEX + '/series').then(r => r.json());
    _cbState.seriesList = Array.isArray(data) ? data.reverse() : [];
    try { localStorage.setItem(CB_SERIES_CACHE_KEY, JSON.stringify({ data: _cbState.seriesList, fetchedAt: Date.now() })); } catch { /* quota localStorage dépassé, tant pis */ }
    renderCartesBrowser();
  } catch(e) { el.innerHTML = '<div style="text-align:center;padding:40px;color:var(--t3)">Impossible de charger TCGdex.<br><small>' + e.message + '</small></div>'; }
}

async function cbOpenSeries(seriesId) {
  const el = document.getElementById('cartesBrowserContent');
  el.innerHTML = '<div style="text-align:center;padding:40px;color:var(--t3);font-size:12px">Chargement…</div>';
  try {
    const data = await fetch(TCGDEX + '/series/' + seriesId).then(r => r.json());
    _cbState.series = data; _cbState.set = null; _cbState.view = 'sets';
    renderCartesBrowser();
  } catch(e) { el.innerHTML = '<div style="padding:20px;color:var(--t3)">Erreur : ' + e.message + '</div>'; }
}

async function cbOpenSet(setId) {
  const el = document.getElementById('cartesBrowserContent');
  el.innerHTML = '<div style="text-align:center;padding:40px;color:var(--t3);font-size:12px">Chargement des cartes…</div>';
  try {
    const data = await fetch(TCGDEX + '/sets/' + setId).then(r => r.json());
    // TCGdex renvoie certains noms avec des tirets comme séparateur interne
    // (ex: "Méga-Darkrai-ex") au lieu d'espaces — pas la vraie orthographe de
    // la carte. Corrigé ici, une fois, pour que tout l'affichage en profite.
    _cbState.set = data;
    _cbState.cards = (data.cards || []).map(c => ({ ...c, name: (c.name || '').replace(/-/g, ' ') }));
    _cbState.view = 'cards';
    renderCartesBrowser();
  } catch(e) { el.innerHTML = '<div style="padding:20px;color:var(--t3)">Erreur : ' + e.message + '</div>'; }
}

// Clé d'une carte du set ouvert dans la sélection « Suivi » (nom + numéro complet)
function cbPickNumber(card) {
  const total = _cbState.set?.cardCount?.official || _cbState.set?.cardCount?.total;
  return cardNumberFor(card.localId, _cbState.set?.id, _cbState.set?.name, total);
}
function cbPickKey(card) { return card.name + '|' + cbPickNumber(card); }

// Filtres de « Tout le set » — sans requête en plus (TCGdex ne donne pas la rareté dans la liste du set)
const CB_SPECIAL_RE = /(^|\s)(ex|EX|GX|V|VMAX|VSTAR|V-UNION|BREAK|LV\.X|TAG TEAM|Prime|LÉGENDE|Méga|M)(\s|$)/;
function cbPickFilter(card, filter) {
  if (filter === 'special') return CB_SPECIAL_RE.test(card.name || '');
  if (filter === 'secret') {
    const official = parseInt(_cbState.set?.cardCount?.official);
    const n = parseInt(card.localId);
    return official > 0 && n > official;
  }
  return true;
}
function cbSelectAllSet() {
  if (_cbState.view !== 'cards' || !_cbState.cards?.length) { toast('Ouvre d\'abord une série dans le catalogue', 'err'); return; }
  const filter = document.getElementById('cbtr-filter')?.value || 'all';
  const have = new Set(_trackingPickList.map(c => c.key));
  let n = 0;
  for (const card of _cbState.cards) {
    if (!cbPickFilter(card, filter)) continue;
    const key = cbPickKey(card);
    if (have.has(key)) continue;
    _trackingPickList.push({ key, name: card.name, number: cbPickNumber(card) });
    have.add(key); n++;
    document.getElementById('cbcard-' + String(card.localId).replace(/[^a-zA-Z0-9_-]/g, '_'))?.classList.add('selected');
  }
  toast(n ? `${n} carte${n > 1 ? 's' : ''} ajoutée${n > 1 ? 's' : ''} à la sélection` : 'Aucune nouvelle carte pour ce filtre');
  cbUpdateTrackingPickBar();
}
function cbClearPick() {
  _trackingPickList = [];
  document.querySelectorAll('.cb-card-item.selected').forEach(el => el.classList.remove('selected'));
  cbUpdateTrackingPickBar();
}

function cbSelectCardById(localId) {
  const card = _cbState.cards.find(c => String(c.localId) === String(localId));
  if (!card) return;
  const safeId = String(localId).replace(/[^a-zA-Z0-9_-]/g, '_');

  if (_trackingPickMode) {
    const numFull = cbPickNumber(card);
    const key   = cbPickKey(card);
    const idx   = _trackingPickList.findIndex(c => c.key === key);
    const el    = document.getElementById('cbcard-' + safeId);
    if (idx >= 0) {
      _trackingPickList.splice(idx, 1);
      el?.classList.remove('selected');
    } else {
      _trackingPickList.push({ key, name: card.name, number: numFull });
      el?.classList.add('selected');
    }
    cbUpdateTrackingPickBar();
    return;
  }

  _cbSelected = card;
  _cbSelectedVariant = '';
  document.querySelectorAll('.cb-card-item').forEach(el => el.classList.remove('selected'));
  document.getElementById('cbcard-' + safeId)?.classList.add('selected');
  const bar = document.getElementById('cb-action-bar');
  if (bar) {
    bar.style.display = 'flex';
    bar.style.flexWrap = 'wrap';
    bar.innerHTML = '<span style="font-size:12px;color:var(--t1)">' + escHtml(card.name) + ' <span style="color:var(--t3)">' + escHtml(cbPickNumber(card)) + '</span></span>'
      + '<span id="cb-variants" style="display:flex;gap:4px;flex-wrap:wrap;font-size:11px;color:var(--t3)">variantes…</span>'
      + '<button class="cb-use-btn" onclick="cbUseCard()">↙ Utiliser dans la recherche</button>';
    cbLoadVariants(card);
  }
}

// Variantes officielles de la carte (TCGdex) : normale, reverse, Poké Ball / Master Ball,
// Cosmos, tampon, 1re édition. Le choix est reporté dans le champ « Variante » de la
// recherche, qui filtre les annonces et donne l'estimation de cette variante.
let _cbSelectedVariant = '';
function cbVariantLabels(detail) {
  const out = [];
  const add = v => { if (!out.includes(v)) out.push(v); };
  // Tampon présent sur toutes les versions (logo de la série 30 ans…) = impression normale
  const list = detail?.variants_detailed || [];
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
  if (!out.length) {
    const f = detail?.variants || {};
    if (f.normal || f.holo) add('Normale');
    if (f.reverse) add('Reverse');
    if (f.wPromo) add('Tampon');
  }
  if (detail?.variants?.firstEdition) add('1re édition');
  // Carte imprimée en holo ET en non holo au même numéro (Noctali 10/90 Indomptable…), 22 nov. 2026
  const plain = t => list.some(v => v.type === t && !v.foil && !v.stamp?.length);
  if (list.length ? plain('Holo') && plain('Normal') : detail?.variants?.holo && detail?.variants?.normal) add('Non holo');
  return out;
}
async function cbLoadVariants(card) {
  const el = document.getElementById('cb-variants');
  if (!el || !card.id) { if (el) el.textContent = ''; return; }
  const detail = await fetch(TCGDEX + '/cards/' + encodeURIComponent(card.id)).then(r => r.json()).catch(() => null);
  if (_cbSelected !== card) return; // une autre carte a été choisie entretemps
  const labels = cbVariantLabels(detail);
  if (labels.length <= 1) { el.textContent = labels[0] ? 'Variante : ' + labels[0] : ''; _cbSelectedVariant = ''; return; }
  el.innerHTML = labels.map(l => `<button class="cb-back-btn cb-variant-chip" data-variant="${escHtml(l)}" onclick="cbPickVariant(this)">${escHtml(l)}</button>`).join('');
}
function cbPickVariant(btn) {
  _cbSelectedVariant = btn.dataset.variant;
  document.querySelectorAll('.cb-variant-chip').forEach(b => { b.style.borderColor = ''; b.style.color = ''; });
  btn.style.borderColor = 'var(--green)'; btn.style.color = 'var(--green)';
}

function cbUpdateTrackingPickBar() {
  const n = _trackingPickList.length;
  const countEl = document.getElementById('cbtr-count');
  const addBtn  = document.getElementById('cbtr-add-btn');
  if (countEl) countEl.textContent = n + ' carte' + (n > 1 ? 's' : '') + ' sélectionnée' + (n > 1 ? 's' : '');
  if (addBtn) addBtn.disabled = n === 0;
  const hint = document.getElementById('cbtr-hint');
  if (hint) {
    const weekly = document.getElementById('cbtr-freq')?.value === 'weekly';
    hint.innerHTML = 'Heure automatique : relevés répartis sur la journée. '
      + (n ? 'Après ajout : ' + trEstimateHtml(n * (weekly ? 1 / 7 : 1)).replace(/^<strong>.*?<\/strong> · /, '') : '');
  }
}

function cbUseCard() {
  if (!_cbSelected) return;
  const card = _cbSelected;
  const set  = _cbState.set;
  const total = set?.cardCount?.official || set?.cardCount?.total;
  const numFull = cardNumberFor(card.localId, set?.id, set?.name, total);

  // déjà nettoyé des tirets dans cbOpenSet() — on retire aussi "X" et "ex" (variantes
  // Méga X/Y et attaques ex modernes) et les accents pour la recherche : eBay a
  // souvent moins de résultats avec ces suffixes/accents exacts que sans.
  const cardName = card.name
    .replace(/\bex\b/g, '').replace(/\bX\b/g, '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ').trim();

  const nameEl = document.getElementById('cardName');
  if (nameEl) nameEl.value = cardName;

  const numEl = document.getElementById('cardNumber');
  if (numEl) numEl.value = numFull;
  // Variante choisie dans le tiroir (sinon « Toutes »)
  const varEl = document.getElementById('variant');
  if (varEl) varEl.value = [...varEl.options].some(o => o.value === _cbSelectedVariant) ? _cbSelectedVariant : '';
  localStorage.setItem('pb-last-card', cardName);
  localStorage.setItem('pb-card-number', numFull);

  if (set) {
    // Oublie la série de la recherche précédente : si celle-ci n'est pas dans la liste (promos…),
    // l'Analyse gardait l'ancienne (« Salameche 044/225 · Rivaux Prédestinés », 21 oct. 2026)
    currentDetectedSerie = null;
    document.getElementById('serieSelect').value = '';
    const setId   = (set.id || '').toLowerCase();
    const setName = (set.name || '');
    let serie = SERIES_DB.find(s => (s.apiId || '').toLowerCase() === setId);
    if (!serie) {
      const norm = setName.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      serie = SERIES_DB.find(s => s.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') === norm)
           || SERIES_DB.find(s => (s.nameEn || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') === norm)
           || SERIES_DB.find(s => {
                const n = s.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
                return n.includes(norm) || norm.includes(n);
              });
    }
    const detected = document.getElementById('serieDetected');
    const info     = document.getElementById('autoMatchInfo');
    if (serie) {
      applySerieToForm(serie);
      if (detected) { detected.textContent = serie.name; detected.style.color = 'var(--green)'; }
      if (info)     { info.textContent = '✓ ' + cardName + ' #' + card.localId + ' · ' + serie.name; info.style.color = 'var(--green)'; }
    } else {
      // Set absent de SERIES_DB — filet de secours identique à la recherche manuelle
      // (applyCardResult dans search.js) : on cherche un salon Discord dont le nom
      // ressemble au set, plutôt que de laisser le salon vide sans rien tenter.
      const norm = setName.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      const slug = norm.replace(/[^a-z0-9]+/g, '-');
      const ch = allCh.find(c => {
        const cn = c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        return cn.includes(slug.slice(0, 8)) || slug.includes(cn.slice(3));
      });
      if (ch) {
        pickCh(ch.id, ch.name);
        document.getElementById('serieSelect').value = '';
        if (detected) { detected.textContent = setName; detected.style.color = 'var(--green)'; }
        if (info)     { info.textContent = '✓ ' + cardName + ' #' + card.localId + ' · ' + setName + ' (salon détecté par nom, hors liste des séries connues)'; info.style.color = 'var(--green)'; }
      } else {
        if (detected) { detected.textContent = setName; detected.style.color = 'var(--fire2)'; }
        if (info)     { info.textContent = '⚠ ' + setName + ' — choisir manuellement'; info.style.color = 'var(--fire2)'; }
      }
    }
  }

  toast('✓ ' + cardName + ' · ' + card.localId + (set ? ' · ' + (set.name || '') : '') + ' chargé');
  const analyseBtn = document.querySelector('.tab-btn');
  if (analyseBtn) analyseBtn.click();

  closeCartesDrawer();
  document.getElementById('sidebarPanel')?.setAttribute('open', ''); // remontre la recherche remplie (utile sur mobile où elle est repliée)
}

function cbFilterCards(val) {
  const q = val.toLowerCase();
  const grid = document.getElementById('cb-cards-grid');
  if (!grid) return;
  const filtered = _cbState.cards.filter(c => (c.name || '').toLowerCase().includes(q) || String(c.localId).includes(q));
  grid.innerHTML = filtered.length ? filtered.map(cbCardHtml).join('') : '<div style="grid-column:1/-1;text-align:center;padding:20px;color:var(--t3)">Aucune carte trouvée</div>';
}

function cbCardHtml(card) {
  const safeId = String(card.localId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const imgUrl = card.image ? card.image + '/low.webp' : null;
  const img = imgUrl ? '<img class="cb-card-img" src="' + imgUrl + '" loading="lazy" onerror="this.style.display=\'none\'">' : '';
  const ph  = '<div class="cb-card-img-placeholder"' + (imgUrl ? ' style="display:none"' : '') + '>🃏</div>';
  const picked = _trackingPickMode && _trackingPickList.some(c => c.key === cbPickKey(card));
  return '<div class="cb-card-item' + (picked ? ' selected' : '') + '" id="cbcard-' + safeId + '" onclick="cbSelectCardById(' + jsArg(card.localId) + ')">'
    + img + ph
    + '<div class="cb-card-info"><div class="cb-card-name">' + escHtml(card.name || '?') + '</div>'
    + '<div class="cb-card-num">' + escHtml(String(card.localId)) + '</div></div></div>';
}

function cbGoSeries() {
  _cbState.view = 'series'; _cbState.series = null; _cbState.set = null; _cbSelected = null;
  renderCartesBrowser();
}

function renderCartesBrowser() {
  const el = document.getElementById('cartesBrowserContent');
  if (!el) return;

  let navBar = '';
  let title = '';
  if (_cbState.view === 'series') {
    title = 'Séries';
  } else if (_cbState.view === 'sets') {
    title = escHtml(_cbState.series?.name || 'Sets');
    navBar = '<button class="cb-back-btn" onclick="cbGoSeries()">← Séries</button>';
  } else if (_cbState.view === 'cards') {
    title = escHtml(_cbState.set?.name || 'Cartes');
    navBar = '<button class="cb-back-btn" onclick="cbOpenSeries(\'' + (_cbState.series?.id || '') + '\')">← ' + escHtml(_cbState.series?.name || 'Retour') + '</button>';
  }

  let body = '';
  if (_cbState.view === 'series') {
    body = '<div class="cb-grid-series">'
      + _cbState.seriesList.map(s => '<div class="cb-set-item" onclick="cbOpenSeries(\'' + s.id + '\')">'
        + '<div class="cb-set-name">' + escHtml(s.name) + '</div>'
        + '<div class="cb-set-count">' + (s.sets?.length || '?') + ' sets</div></div>').join('') + '</div>';
  } else if (_cbState.view === 'sets') {
    const sets = [...(_cbState.series?.sets || [])].reverse();
    body = '<div class="cb-grid-series">'
      + sets.map(s => '<div class="cb-set-item" onclick="cbOpenSet(\'' + s.id + '\')">'
        + '<div class="cb-set-name">' + escHtml(s.name) + '</div>'
        + '<div class="cb-set-count">' + (s.cardCount?.official || s.cardCount?.total || '?') + ' cartes</div></div>').join('') + '</div>';
  } else if (_cbState.view === 'cards') {
    body = '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">'
      + '<input type="text" style="flex:1" placeholder="Filtrer par nom ou numéro…" oninput="cbFilterCards(this.value)">'
      + '<span style="font-size:11px;color:var(--t3);white-space:nowrap">' + _cbState.cards.length + ' cartes</span></div>'
      + '<div class="cb-grid" id="cb-cards-grid">' + _cbState.cards.map(cbCardHtml).join('') + '</div>';
  }

  const navEl = document.getElementById('cbNavBar');
  if (navEl) navEl.innerHTML = '<div class="cb-nav-bar">'
    + '<div class="cb-nav-left">' + navBar + '</div>'
    + '<div class="cb-nav-title">' + title + '</div>'
    + '<div class="cb-nav-right">'
    // Admin : télécharge toute la série (images HD + liste .csv) en un .zip
    + (_cbState.view === 'cards' && _currentUser?.role === 'admin' && _cbState.set?.id
      ? '<a class="cb-back-btn" style="text-decoration:none" href="/api/set-export/' + encodeURIComponent(_cbState.set.id) + '" download title="Toutes les images HD + la liste des cartes (.csv)">⬇ Télécharger la série</a>'
      : '')
    + '</div>'
    + '</div>';

  const actionBar = document.getElementById('cb-action-bar');
  if (actionBar) { actionBar.style.display = 'none'; actionBar.innerHTML = ''; }

  el.innerHTML = body;
}

/* ── HISTORIQUE DE VENTES : cartes surveillées par le Pi ── */
// Suivi + alertes Vinted + cartes analysées à la main (100 dernières, 60 jours)
async function loadHistoryCards() {
  const el = document.getElementById('historyCardsList');
  if (!el) return;
  const d = await fetch('/api/history-cards', { credentials: 'include' }).then(r => r.json()).catch(() => ({ success: false }));
  if (!d.success) { el.innerHTML = '<div class="no-res">Impossible de charger la liste</div>'; return; }
  const ago = t => t ? new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : 'en attente';
  el.innerHTML = `<div style="font-size:11px;color:var(--t3);margin-bottom:6px">${d.cards.length} carte(s) · appels API eBay aujourd'hui : ${d.apiCallsToday} / ${d.apiCap}</div>`
    + d.cards.map((c, i) => `<div style="display:flex;gap:10px;align-items:center;padding:5px 0;border-bottom:1px solid var(--bd);font-size:12px">
        <div style="flex:1;min-width:0;color:var(--t1)">${escHtml(c.name)}${c.number ? ' <span style="color:var(--t3)">· ' + escHtml(c.number) + '</span>' : ''}</div>
        <span style="font-size:11px;color:var(--t3)">${escHtml(c.origin)}</span>
        <span style="font-size:11px;color:var(--t2)">${c.active} annonce(s) suivie(s)</span>
        <span style="font-size:11px;color:var(--green)">${c.sales} vente(s) / 90 j</span>
        <span style="font-size:11px;color:var(--t3)">relevé : ${ago(c.lastScan)}</span>
        <button class="btn-ghost" style="font-size:11px;padding:2px 8px" data-name="${escHtml(c.name)}" data-number="${escHtml(c.number)}" onclick="toggleHistoryChart(this, ${i})">Courbe</button>
        <button class="btn-ghost" style="font-size:11px;padding:2px 8px" data-name="${escHtml(c.name)}" data-number="${escHtml(c.number)}" onclick="toggleTrackedListings(this, ${i})">Voir les annonces</button>
      </div>
      <div id="historyChart${i}"></div>
      <div id="trackedListings${i}"></div>`).join('');
}

function toggleHistoryChart(btn, i) {
  const box = document.getElementById('historyChart' + i);
  if (box.innerHTML) { box.innerHTML = ''; btn.textContent = 'Courbe'; return; }
  btn.textContent = 'Masquer la courbe';
  box.innerHTML = `<div style="margin:6px 0 4px">${coteChartHtml(btn.dataset.name, btn.dataset.number)}</div>`;
  loadCoteCharts(box);
}

// Annonces suivies d'une carte : type, prix, état (en cours, vendue, écartée et pourquoi…)
const LISTING_STATUS = {
  active: ['En cours', 'var(--t2)'], sold: ['Vendue', 'var(--green)'], rejected: ['Écartée', 'var(--red)'],
  unsold: ['Invendue', 'var(--t3)'], gone: ['Retirée', 'var(--t3)'],
};
async function toggleTrackedListings(btn, i) {
  const box = document.getElementById('trackedListings' + i);
  if (box.innerHTML) { box.innerHTML = ''; btn.textContent = 'Voir les annonces'; return; }
  box.innerHTML = '<div class="no-res">Chargement…</div>';
  const d = await fetch(`/api/history-cards/listings?name=${encodeURIComponent(btn.dataset.name)}&number=${encodeURIComponent(btn.dataset.number)}`, { credentials: 'include' })
    .then(r => r.json()).catch(() => ({ success: false }));
  if (!d.success) { box.innerHTML = '<div class="no-res">Impossible de charger les annonces</div>'; return; }
  btn.textContent = 'Masquer';
  if (!d.listings.length) { box.innerHTML = '<div class="no-res" style="font-size:12px">Aucune annonce suivie pour l\'instant</div>'; return; }
  const date = t => t ? new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + ' ' + new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';
  box.innerHTML = `<div style="max-height:400px;overflow:auto;margin:4px 0 8px 12px;border-left:2px solid var(--bd);padding-left:8px">${d.listings.map(l => {
    const [label, color] = LISTING_STATUS[l.status] || [l.status, 'var(--t3)'];
    const href = l.url ? escHtml(l.source === 'vinted' ? l.url : ebayItemLink(l.url)) : '';
    const type = l.source === 'vinted' ? 'Vinted' : l.end_time ? 'eBay enchère' : 'eBay achat immédiat';
    const when = l.status === 'sold' ? 'vendue le ' + date(l.sold_at) : l.end_time && l.status === 'active' ? 'fin ' + date(l.end_time) : 'vue le ' + date(l.last_seen);
    return `<div style="display:flex;gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid var(--bd);font-size:12px">
      ${l.image ? `<img src="${escHtml(ebayThumb(l.image))}" loading="lazy" style="width:32px;height:32px;object-fit:cover;border-radius:2px">` : '<div style="width:32px"></div>'}
      <div style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escHtml(l.title || '')}">${href ? `<a href="${href}" target="_blank" rel="noopener" style="color:var(--t1)">${escHtml(l.title || '')}</a>` : escHtml(l.title || '')}</div>
      <span style="color:var(--t3);white-space:nowrap">${type}${l.bid_count ? ' · ' + l.bid_count + ' enchère(s)' : ''}${l.condition ? ' · ' + escHtml(l.condition) : ''}</span>
      <span style="color:var(--t3);white-space:nowrap">${when}</span>
      <b style="white-space:nowrap">${fmtEur(l.price)}</b>
      <span style="color:${color};white-space:nowrap" title="${escHtml(l.reject_reason || '')}">${label}${l.reject_reason ? ' (' + escHtml(l.reject_reason) + ')' : ''}</span>
      ${href ? `<a href="${href}" target="_blank" rel="noopener" class="btn-ghost" style="font-size:11px;padding:2px 8px;text-decoration:none;white-space:nowrap">Voir l'annonce ↗</a>` : ''}
    </div>`;
  }).join('')}</div>`;
}

/* ── SUIVI AUTOMATIQUE ── */
let _trackingItems = [];
let _trackingStatsMap = {};
let _trackingEditingId = null; // id de la carte dont le panneau d'édition est ouvert (1 seule à la fois)

async function loadTracking() {
  const el = document.getElementById('trackingContent');
  if (!el) return;
  el.innerHTML = '<div class="no-res">Chargement…</div>';
  try {
    const items = await fetch('/api/tracking', { credentials: 'include' }).then(r => r.json());
    const statsMap = {};
    for (const item of items) if (item.lastStats) statsMap[item.id] = item.lastStats;
    _trackingItems = items;
    _trackingStatsMap = statsMap;
    el.innerHTML = `
      <div class="tr-toolbar">
        <div class="tr-estimate" id="tr-estimate">${trEstimateHtml()}</div>
        <div class="tr-toolbar-actions">
          <button class="btn-primary" onclick="trackingPickFromCartes()">Choisir dans le catalogue</button>
          <button class="btn-ghost" onclick="openTrackingPaste()">Coller une liste</button>
        </div>
      </div>
      <div class="series-auto" id="seriesAutoBlock"></div>
      <details class="tracking-add-form" style="margin-bottom:16px" ${items.length ? '' : 'open'}>
        <summary class="tracking-add-title">Ajouter une seule carte, avec ses filtres et alertes de prix</summary>
        <div class="tracking-form-row">
          <div class="auth-field" style="flex:2;min-width:180px">
            <label>Nom de la carte</label>
            <input type="text" id="tr-name" placeholder="Ex: Dracaufeu">
          </div>
          <div class="auth-field" style="min-width:110px">
            <label>N° de carte</label>
            <input type="text" id="tr-number" placeholder="Ex: 4/102">
          </div>
          <div class="auth-field" style="min-width:150px">
            <label>Variante</label>
            <select id="tr-variant" title="Reverse, non holo, tampon… se vendent à des prix différents : le relevé et la cote suivent la variante choisie">${trVariantOptionsHtml()}</select>
          </div>
          <div class="auth-field" style="min-width:130px">
            <label>Pays</label>
            <select id="tr-country">
              <option value="FR">🇫🇷 France</option>
              <option value="DE">🇩🇪 Allemagne</option>
              <option value="IT">🇮🇹 Italie</option>
              <option value="ES">🇪🇸 Espagne</option>
              <option value="UK">🇬🇧 Royaume-Uni</option>
              <option value="US">🇺🇸 États-Unis</option>
            </select>
          </div>
        </div>
        <div class="tracking-form-row">
          <!-- Mêmes filtres que la recherche classique, appliqués à chaque run automatique -->
          <div class="auth-field" style="min-width:130px">
            <label>Langue carte</label>
            <select id="tr-cardLang">
              <option value="">Toutes</option>
              <option value="FR" selected>Français</option>
              <option value="EN">Anglais</option>
              <option value="DE">Allemand</option>
              <option value="IT">Italien</option>
              <option value="ES">Espagnol</option>
              <option value="JP">Japonais</option>
              <option value="KO">Coréen</option>
              <option value="PT">Portugais</option>
            </select>
          </div>
          <div class="auth-field" style="min-width:120px">
            <label>État</label>
            <select id="tr-condition">
              <option value="" selected>Tous</option>
              <option value="1000">Neuve</option>
              <option value="2750">Très bon état</option>
              <option value="3000">Bon état</option>
              <option value="5000">Acceptable</option>
            </select>
          </div>
          <div class="auth-field" style="min-width:140px">
            <label>Tri</label>
            <select id="tr-sortOrder">
              <option value="price_asc">Prix croissant</option>
              <option value="price_desc">Prix décroissant</option>
              <option value="date_desc" selected>Plus récent</option>
              <option value="date_asc">Plus ancien</option>
            </select>
          </div>
          <div class="toggle-row"><span class="toggle-label">Gradées</span><label class="tog"><input type="checkbox" id="tr-graded" onchange="if(!this.checked)document.getElementById('tr-gradedOnly').checked=false"><span class="tog-sl"></span></label></div>
          <div class="toggle-row"><span class="toggle-label">Gradées uniquement</span><label class="tog"><input type="checkbox" id="tr-gradedOnly" onchange="if(this.checked)document.getElementById('tr-graded').checked=true"><span class="tog-sl"></span></label></div>
        </div>
        <div class="tracking-form-row">
          <div class="auth-field">
            <label>Fréquence</label>
            <select id="tr-freq" onchange="trUpdateTimeFields()">
              <option value="daily">Quotidien</option>
              <option value="weekly">Hebdomadaire</option>
            </select>
          </div>
          <label class="toggle-row tr-precise"><span class="tog"><input type="checkbox" id="tr-precise" onchange="trUpdateTimeFields()"><span class="tog-sl"></span></span><span class="toggle-label">Heure précise</span></label>
          <div class="auth-field" id="tr-weekday-wrap" style="display:none">
            <label>Jour</label>
            <select id="tr-weekday" onchange="checkTrackingTimeCollision()">
              <option value="1">Lundi</option><option value="2">Mardi</option><option value="3">Mercredi</option>
              <option value="4">Jeudi</option><option value="5">Vendredi</option><option value="6">Samedi</option><option value="0">Dimanche</option>
            </select>
          </div>
          <div class="auth-field" id="tr-hour-wrap" style="display:none">
            <label>Heure</label>
            <div style="display:flex;gap:6px">
              <select id="tr-hour" style="flex:1" onchange="checkTrackingTimeCollision()">${Array.from({length: 24}, (_, i) => `<option value="${i}" ${i === 9 ? 'selected' : ''}>${String(i).padStart(2, '0')}h</option>`).join('')}</select>
              <select id="tr-minute" style="flex:1" onchange="checkTrackingTimeCollision()">${Array.from({length: 12}, (_, i) => i * 5).map(m => `<option value="${m}">${String(m).padStart(2, '0')}</option>`).join('')}</select>
            </div>
          </div>
          <div style="display:flex;align-items:flex-end">
            <button class="btn-primary" onclick="addTracking()">Ajouter</button>
          </div>
        </div>
        <div class="tr-hint" id="tr-time-hint">Heure automatique : le Pi répartit lui-même les relevés sur la journée.</div>
        <div class="auth-error" id="tr-time-warning" style="color:var(--fire2);margin-bottom:8px"></div>
        <div class="tracking-form-row">
          <div class="auth-field" style="min-width:130px">
            <label>Prix mini (€) <span style="opacity:.4;font-size:11px">(alerte si en dessous)</span></label>
            <input type="number" id="tr-priceMin" placeholder="—" min="0" step="0.5">
          </div>
          <div class="auth-field" style="min-width:130px">
            <label>Prix max (€) <span style="opacity:.4;font-size:11px">(alerte si au-dessus)</span></label>
            <input type="number" id="tr-priceMax" placeholder="—" min="0" step="0.5">
          </div>
          <div class="auth-field" style="min-width:180px">
            <label>Salon alerte <span style="opacity:.4;font-size:11px">(opt.)</span></label>
            <select id="tr-channelId">
              <option value="">— Aucun —</option>
              ${(allCh || []).map(c => `<option value="${escHtml(c.id)}">${c.parentName ? escHtml(c.parentName) + ' / ' : ''}#${escHtml(c.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="auth-error" id="tr-error"></div>
      </details>
      <div class="tr-listbar">
        ${items.length > 0 ? `
        <input type="text" id="tr-search" placeholder="Rechercher une carte…" oninput="filterTracking()"
          style="flex:1;max-width:320px;background:var(--bg2);border:1px solid var(--bd);color:var(--t1);border-radius:6px;padding:8px 12px;font-size:12px;outline:none">
        <span id="tr-search-count" style="font-size:12px;color:var(--t3)">${items.length} carte${items.length > 1 ? 's' : ''}</span>
        <button class="btn-ghost" onclick="trSelectAllVisible()">Tout sélectionner</button>` : '<div style="flex:1"></div>'}
        <button class="btn-ghost" onclick="loadTracking()">Actualiser</button>
      </div>
      <div class="tr-bulkbar" id="trBulkBar" hidden>
        <span class="tr-bulk-count" id="trBulkCount"></span>
        <div class="tr-bulk-actions">
          <button class="btn-ghost" onclick="trBulk('update',{freq:'daily'})">Quotidien</button>
          <button class="btn-ghost" onclick="trBulk('update',{freq:'weekly'})">Hebdo</button>
          <button class="btn-ghost" onclick="trBulk('update',{autoTime:true})">Heure auto</button>
          <button class="btn-ghost" onclick="trBulk('update',{enabled:false})">Pause</button>
          <button class="btn-ghost" onclick="trBulk('update',{enabled:true})">Reprendre</button>
          <button class="btn-danger" onclick="trBulk('delete')">Supprimer</button>
          <button class="btn-ghost" onclick="trClearSelection()" aria-label="Annuler la sélection">✕</button>
        </div>
      </div>
      <div class="tracking-grid" id="trackingGrid">
        ${renderTrackingGridContent()}
      </div>
      <details id="historyCardsBox" style="margin-top:16px" ontoggle="if(this.open)loadHistoryCards()">
        <summary style="cursor:pointer;font-size:12px;color:var(--t2)">Historique de ventes : cartes surveillées par le Pi</summary>
        <div id="historyCardsList" style="margin-top:8px"><div class="no-res">Chargement…</div></div>
      </details>`;
    trUpdateBulkBar();
    trRefreshQuota();
    trLoadSeries();
  } catch(e) { el.innerHTML = `<div class="no-res">Erreur : ${e.message}</div>`; }
}

/* ── Suivi en masse (20 oct. 2026) : estimation, sélection groupée, liste collée ── */
const TR_COMFORT_PER_DAY = 700; // au-delà, le Pi (une recherche de ventes à la fois) n'arrive plus à tout relever
let _trSelected = new Set();
let _trQuota = null;
let _trSeries = null; // suivi automatique des séries (charge par jour)

function trPerDay(items) {
  return items.filter(i => i.enabled !== false).reduce((n, i) => n + (i.freq === 'weekly' ? 1 / 7 : 1), 0);
}
function trEstimateHtml(extraDaily = 0) {
  const n = _trackingItems.length;
  const seriesPerDay = _trSeries?.enabled ? Math.min(_trSeries.perDay, 240) : 0; // page des ventes pour les séries : 240/jour au plus
  const perDay = Math.round(trPerDay(_trackingItems) + extraDaily + seriesPerDay);
  const warn = perDay > TR_COMFORT_PER_DAY
    ? `<div class="tr-warn">C'est beaucoup pour le Pi : passe les grosses listes en hebdo (sélectionne-les puis « Hebdo »).</div>` : '';
  const quota = _trQuota ? ` · API eBay aujourd'hui : ${_trQuota.callsToday.toLocaleString('fr-FR')} / ${_trQuota.cap.toLocaleString('fr-FR')}` : '';
  return `<strong>${n} carte${n > 1 ? 's' : ''} suivie${n > 1 ? 's' : ''}</strong> · 1 relevé par carte (quotidien) ou par semaine (hebdo)${seriesPerDay ? ', plus les séries automatiques' : ''}, soit ≈ ${perDay} relevé${perDay > 1 ? 's' : ''} au total par jour, un à la fois${quota}${warn}`;
}
async function trRefreshQuota() {
  _trQuota = await fetch('/api/ebay-quota', { credentials: 'include' }).then(r => r.json()).catch(() => null);
  if (!_trQuota?.success) _trQuota = null;
  const el = document.getElementById('tr-estimate');
  if (el) el.innerHTML = trEstimateHtml();
}

// Bloc « Séries automatiques » : paliers selon l'âge de la série, cartes et charge par jour
async function trLoadSeries() {
  const el = document.getElementById('seriesAutoBlock');
  if (!el) return;
  const d = await fetch('/api/auto-series', { credentials: 'include' }).then(r => r.json()).catch(() => null);
  if (!d?.success) { el.innerHTML = ''; _trSeries = null; return; }
  _trSeries = d;
  const fmt = n => Math.round(n).toLocaleString('fr-FR');
  const scrapeSeries = d.enabled ? Math.min(d.perDay, 240) : 0; // page des ventes = bonus, 1 carte / 6 min au plus
  const total = d.manualPerDay + scrapeSeries;
  const a = d.api || {};
  const pct = Math.min(100, Math.round(total / d.limitPerDay * 100));
  const over = total > d.limitPerDay;
  el.innerHTML = `
    <details class="series-auto-box" ${localStorage.getItem('pb-series-open') === '1' ? 'open' : ''} ontoggle="localStorage.setItem('pb-series-open', this.open ? '1' : '0')">
      <summary>
        <span class="series-auto-title">Séries automatiques</span>
        <span class="series-auto-sum">${d.enabled ? `${fmt(d.cards)} cartes · ≈ ${fmt(d.perDay)} relevés/jour` : 'en pause'}</span>
      </summary>
      ${d.cards ? '' : `<div class="tr-hint" style="margin-top:10px">${d.catalogBusy ? 'Chargement du catalogue des séries en cours (quelques minutes)…' : 'Le catalogue des séries sera chargé quelques minutes après le démarrage du serveur.'}</div>`}
      <p class="series-auto-desc">Chaque série est parcourue par l'API officielle d'eBay selon son âge : ses annonces sont rattachées aux cartes (nom + numéro), puis revérifiées jusqu'à la vente. La page des ventes eBay sert de complément quand elle n'est pas bloquée. Tes suivis passent toujours avant.</p>
      <div class="series-api">
        <div><strong>${fmt(a.callsToday || 0)}</strong><span>appels de repérage aujourd'hui${(a.setsScanned || 0) < d.tiers.reduce((n, t) => n + t.sets, 0) ? ' (premier tour en cours)' : ` (≈ ${fmt(a.perDay || 0)}/jour)`}</span></div>
        <div><strong>${fmt(a.listingsActive || 0)}</strong><span>annonces suivies</span></div>
        <div><strong>${fmt(a.salesFound || 0)}</strong><span>ventes détectées</span></div>
        <div><strong>${fmt(a.setsScanned || 0)} / ${d.tiers.reduce((n, t) => n + t.sets, 0)}</strong><span>séries déjà parcourues</span></div>
      </div>
      ${a.scanning ? `<div class="tr-hint">En cours : « ${escHtml(a.scanning)} »</div>` : ''}
      ${d.checks ? `<div class="tr-hint">Revérifications aujourd'hui : ${fmt(d.checks.items)} annonces en ${fmt(d.checks.calls)} appels${d.checks.batchDisabled ? ' (lecture une par une)' : ' (par lots de 20)'}${d.checks.queue ? ` · ${fmt(d.checks.queue)} à relire une par une (vente possible)` : ''}.</div>` : ''}
      ${d.rotation ? `<div class="tr-hint">Achats immédiats des séries : chaque série est balayée chaque jour (200 annonces par appel), ${fmt(d.rotation.swept3 || 0)} sur ${fmt(d.rotation.fixed)} revues en ligne depuis moins de 3 jours. Celles qui disparaissent sont relues une par une pour savoir si elles sont vendues : ${fmt(d.rotation.suspectsReady || 0)} à relire${d.rotation.suspects > d.rotation.suspectsReady ? ` (+ ${fmt(d.rotation.suspects - d.rotation.suspectsReady)} en attente de confirmation au prochain balayage)` : ''}${d.rotation.queueDays >= 1 ? `, soit ≈ ${String(d.rotation.queueDays).replace('.', ',')} jours de retard` : ''}. En 24 h : ${fmt(d.rotation.read24)} lectures, ${fmt(d.rotation.sold24 || 0)} ventes détectées. Tes cartes suivies : 2 fois par jour.</div>
      <div class="tr-hint">Enchères : tous les 2 jours, les séries parcourues moins souvent sont relues sur leurs seules enchères (${fmt(d.rotation.auctionDone)} / ${fmt(d.rotation.auctionSets)} sur les 2 derniers jours) ; chaque enchère est lue à sa fin.</div>` : ''}
      ${d.quota ? `<div class="tr-hint">Quota API eBay du jour : ${fmt(d.quota.callsToday)} / ${fmt(d.quota.cap)} (repérage + revérification des annonces, une requête à la fois). Mis à jour chaque minute.</div>` : ''}
      <div class="series-table">
        <div class="series-row series-head"><span>Âge de la série</span><span>Parcours</span><span>Séries</span><span>Cartes</span><span>Cartes/jour</span></div>
        ${d.tiers.map(t => `<div class="series-row"><span>${escHtml(t.label)}</span><span>${escHtml(t.freq)}</span><span>${t.sets}</span><span>${fmt(t.cards)}</span><span>≈ ${fmt(t.perDay)}</span></div>`).join('')}
        <div class="series-row series-foot"><span>Total séries</span><span></span><span>${d.tiers.reduce((n, t) => n + t.sets, 0)}</span><span>${fmt(d.cards)}</span><span>≈ ${fmt(d.perDay)}</span></div>
      </div>
      <div class="series-load">
        <div class="series-load-label">Page des ventes : ≈ ${fmt(total)} recherches/jour (tes suivis ≈ ${fmt(d.manualPerDay)}${d.enabled ? ` + séries ≈ ${fmt(scrapeSeries)}, en complément` : ''}) sur ${fmt(d.limitPerDay)} possibles</div>
        <div class="goal-progress-bar"><div class="goal-progress-fill" style="width:${pct}%;${over ? 'background:var(--red)!important' : ''}"></div></div>
        ${over ? '<div class="tr-warn">Au-delà de la limite : les relevés prendront du retard (rien ne casse).</div>' : ''}
        <div class="tr-hint" style="margin-top:6px">Page des ventes : ${fmt(d.done)} / ${fmt(d.cards)} cartes déjà relevées (les séries récentes d'abord).</div>
      </div>
      <button class="btn-ghost" onclick="trToggleSeries(this)">${d.enabled ? 'Mettre en pause' : 'Reprendre'}</button>
    </details>`;
  const est = document.getElementById('tr-estimate');
  if (est) est.innerHTML = trEstimateHtml();
}
// Rafraîchit le bloc chaque minute, seulement si l'onglet Suivi est affiché et la page visible
setInterval(() => {
  if (document.hidden || document.body.dataset.sec !== 'veille') return;
  const el = document.getElementById('seriesAutoBlock');
  if (el && el.offsetParent !== null) trLoadSeries();
}, 60000);

async function trToggleSeries(btn) {
  btn.disabled = true;
  const r = await fetch('/api/auto-series/toggle', { method: 'POST', credentials: 'include' }).then(r => r.json()).catch(() => null);
  if (r?.success) toast(r.enabled ? '✓ Séries automatiques activées' : 'Séries automatiques en pause'); else toast('Erreur', 'err');
  trLoadSeries();
}

function trUpdateTimeFields() {
  const precise = document.getElementById('tr-precise')?.checked;
  const weekly = document.getElementById('tr-freq')?.value === 'weekly';
  const show = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? '' : 'none'; };
  show('tr-hour-wrap', precise);
  show('tr-weekday-wrap', precise && weekly);
  show('tr-time-hint', !precise);
  const warn = document.getElementById('tr-time-warning');
  if (precise) checkTrackingTimeCollision(); else if (warn) warn.textContent = '';
}

function trToggleSelect(id, on) {
  if (on) _trSelected.add(id); else _trSelected.delete(id);
  trUpdateBulkBar();
}
function trUpdateBulkBar() {
  const bar = document.getElementById('trBulkBar');
  if (!bar) return;
  // une carte supprimée entre-temps ne doit plus compter
  const ids = new Set(_trackingItems.map(i => i.id));
  _trSelected = new Set([..._trSelected].filter(id => ids.has(id)));
  bar.hidden = _trSelected.size === 0;
  const c = document.getElementById('trBulkCount');
  if (c) c.textContent = `${_trSelected.size} sélectionnée${_trSelected.size > 1 ? 's' : ''}`;
}
function trSelectAllVisible() {
  document.querySelectorAll('#trackingGrid .tracking-card').forEach(card => {
    if (card.style.display === 'none') return;
    const cb = card.querySelector('.tr-sel');
    if (cb) { cb.checked = true; _trSelected.add(parseInt(cb.value)); }
  });
  trUpdateBulkBar();
}
function trClearSelection() {
  _trSelected.clear();
  document.querySelectorAll('#trackingGrid .tr-sel').forEach(cb => { cb.checked = false; });
  trUpdateBulkBar();
}
async function trBulk(action, changes) {
  const ids = [..._trSelected];
  if (!ids.length) return;
  if (action === 'delete') {
    const ok = await confirmModal(`Supprimer ${ids.length} carte${ids.length > 1 ? 's' : ''} du suivi ?\n\nL'historique des prix déjà relevés est conservé.`, { okLabel: 'Supprimer', danger: true });
    if (!ok) return;
  }
  const res = await fetch('/api/tracking/bulk', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, action, changes }) }).then(r => r.json()).catch(() => ({ success: false }));
  if (!res.success) { toast(res.error || 'Erreur', 'err'); return; }
  toast(`✓ ${res.count} carte${res.count > 1 ? 's' : ''} ${action === 'delete' ? 'supprimée' + (res.count > 1 ? 's' : '') : 'modifiée' + (res.count > 1 ? 's' : '')}`);
  _trSelected.clear();
  loadTracking();
}

// Ajout en lot (catalogue ou liste collée) — heure automatique
async function trAddBatch(cards, freq, variant = 'Normale') {
  const res = await fetch('/api/tracking/batch', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cards, freq, variant, autoTime: true, country: 'FR', cardLang: 'FR' }) }).then(r => r.json()).catch(() => ({ success: false, error: 'Erreur réseau' }));
  if (!res.success) { toast(res.error || 'Erreur', 'err'); return false; }
  toast(`✓ ${res.added} carte${res.added > 1 ? 's' : ''} ajoutée${res.added > 1 ? 's' : ''} au suivi${res.skipped ? ` · ${res.skipped} déjà suivie${res.skipped > 1 ? 's' : ''} ou vide${res.skipped > 1 ? 's' : ''}` : ''}`);
  if (typeof setSection === 'function' && document.body.dataset.sec !== 'veille') setSection('veille');
  loadTracking();
  return true;
}

/* Coller une liste : une carte par ligne, « Nom numéro » (ou « Nom ; numéro »), variante en option
   à la fin ou n'importe où (« Noctali 10/90 reverse », « … non holo », « … master ball ») */
const TR_LINE_VARIANTS = [
  [/\bmaster\s?ball\b/i, 'Reverse Master Ball'], [/\bpok[eé]\s?ball\b/i, 'Reverse Poké Ball'],
  [/\b(non|pas|sans)[\s-]?holo\b/i, 'Non holo'], [/\b(holo\s+)?cosmos\b/i, 'Holo Cosmos'],
  [/\b(reverse|rev)(\s+holo)?\b/i, 'Reverse'], [/\b(tampon(n[ée]e?)?|stamp(ed)?)\b/i, 'Tampon'],
  [/\b(1(re|ère|st)?\s*[ée]d(ition)?|first\s+edition)\b/i, '1re édition'],
];
function trLineVariant(line) {
  for (const [re, v] of TR_LINE_VARIANTS) if (re.test(line)) return { variant: v, rest: line.replace(re, ' ').replace(/\s+/g, ' ').replace(/[\s;|\t]+$/, '').trim() };
  return { variant: null, rest: line };
}
function trParseList(text) {
  return String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(raw => {
    const { variant, rest: line } = trLineVariant(raw);
    const sep = line.match(/^(.+?)\s*[;\t|]\s*(.+)$/);
    if (sep) return { cardName: sep[1].trim(), cardNumber: sep[2].trim(), variant };
    const p = typeof parseQuickSearch === 'function' ? parseQuickSearch(line) : { name: line, number: '' };
    return { cardName: p.name, cardNumber: p.number, variant };
  });
}
function openTrackingPaste() {
  document.getElementById('trPasteOverlay')?.remove();
  const ov = document.createElement('div');
  ov.className = 'auth-overlay open';
  ov.id = 'trPasteOverlay';
  ov.innerHTML = `
    <div class="auth-modal tr-paste-modal">
      <button class="auth-close" onclick="document.getElementById('trPasteOverlay').remove()" aria-label="Fermer">✕</button>
      <div class="auth-modal-title">Coller une liste de cartes</div>
      <p class="discord-modal-sub">Une carte par ligne : le nom puis le numéro, par exemple « Dracaufeu ex 125/197 ». Pour une variante, ajoute-la sur la ligne (« Noctali 10/90 reverse », « … non holo », « … master ball ») ; sinon c'est la variante choisie en dessous. Les cartes déjà suivies (même variante) sont ignorées.</p>
      <textarea id="trPasteText" rows="9" placeholder="Dracaufeu ex 125/197&#10;Pikachu SWSH050&#10;Noctali 10/90 reverse" oninput="trPastePreview()"></textarea>
      <div class="tr-paste-row">
        <div class="auth-field" style="margin:0"><label>Variante</label>
          <select id="trPasteVariant">${trVariantOptionsHtml()}</select></div>
        <div class="auth-field" style="margin:0"><label>Fréquence</label>
          <select id="trPasteFreq" onchange="trPastePreview()"><option value="daily">Quotidien</option><option value="weekly">Hebdomadaire</option></select></div>
        <div class="tr-hint" id="trPasteInfo" style="flex:1"></div>
      </div>
      <button class="auth-submit" id="trPasteBtn" onclick="trPasteSubmit()">Ajouter au suivi</button>
    </div>`;
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
  document.body.appendChild(ov);
  trPastePreview();
  document.getElementById('trPasteText').focus();
}
function trPastePreview() {
  const cards = trParseList(document.getElementById('trPasteText')?.value);
  const weekly = document.getElementById('trPasteFreq')?.value === 'weekly';
  const info = document.getElementById('trPasteInfo');
  const btn = document.getElementById('trPasteBtn');
  const noNum = cards.filter(c => !c.cardNumber).length;
  const withVar = cards.filter(c => c.variant).length;
  if (info) info.innerHTML = cards.length
    ? `${cards.length} carte${cards.length > 1 ? 's' : ''}${noNum ? ` (dont ${noNum} sans numéro)` : ''}${withVar ? ` · ${withVar} avec variante sur la ligne` : ''} · ${trEstimateHtml(cards.length * (weekly ? 1 / 7 : 1)).replace(/^<strong>.*?<\/strong> · /, 'total ')}`
    : 'Colle ta liste ci-dessus.';
  if (btn) btn.disabled = !cards.length;
}
async function trPasteSubmit() {
  const cards = trParseList(document.getElementById('trPasteText')?.value);
  if (!cards.length) return;
  const btn = document.getElementById('trPasteBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Ajout…'; }
  const ok = await trAddBatch(cards, document.getElementById('trPasteFreq')?.value || 'daily', document.getElementById('trPasteVariant')?.value || 'Normale');
  if (ok) document.getElementById('trPasteOverlay')?.remove();
  else if (btn) { btn.disabled = false; btn.textContent = 'Ajouter au suivi'; }
}

function filterTracking() {
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const q = norm(document.getElementById('tr-search')?.value.trim());
  const cards = document.querySelectorAll('#trackingGrid .tracking-card');
  let visible = 0;
  cards.forEach(card => {
    const txt = norm(card.querySelector('.tracking-card-info')?.textContent);
    const show = !q || txt.includes(q);
    card.style.display = show ? '' : 'none';
    if (show) visible++;
  });
  const countEl = document.getElementById('tr-search-count');
  if (countEl) countEl.textContent = q ? `${visible} / ${cards.length} cartes` : `${cards.length} carte${cards.length > 1 ? 's' : ''}`;
}

function renderTrackingGridContent() {
  if (_trackingItems.length === 0) return '<div class="no-res">Aucune carte suivie</div>';
  return _trackingItems.map(item => renderTrackingCard(item, _trackingStatsMap[item.id])).join('');
}

function renderTrackingGrid() {
  const grid = document.getElementById('trackingGrid');
  if (grid) grid.innerHTML = renderTrackingGridContent();
}

function toggleTrackingEdit(id) {
  _trackingEditingId = (_trackingEditingId === id) ? null : id;
  renderTrackingGrid();
  if (_trackingEditingId !== null) checkTrackingTimeCollision(_trackingEditingId);
}

// Variantes (Reverse, Tampon…) ayant des ventes : « Reverse : 12,50 € (6 ventes, 30 j) »
const TR_VARIANTS = ['Normale', 'Non holo', 'Reverse', 'Reverse Poké Ball', 'Reverse Master Ball', 'Holo Cosmos', 'Tampon', '1re édition'];
// Choix de variante d'une carte suivie (22 nov. 2026)
const TR_VARIANT_OPTIONS = [['Normale', 'Normale (holo si elle existe en holo)'], ['Non holo', 'Non holo'], ['Reverse', 'Reverse'], ['Reverse Poké Ball', 'Reverse Poké Ball'],
  ['Reverse Master Ball', 'Reverse Master Ball'], ['Holo Cosmos', 'Holo Cosmos'], ['Tampon', 'Tampon / promo'], ['1re édition', '1re édition']];
const trVariantOptionsHtml = (sel = 'Normale') => TR_VARIANT_OPTIONS.map(([v, l]) => `<option value="${escHtml(v)}" ${v === sel ? 'selected' : ''}>${escHtml(l)}</option>`).join('');
function trVariantLine(cote, own = 'Normale') {
  const parts = TR_VARIANTS.filter(v => v !== own).map(v => [v, cote?.graded?.[v]?.estimate]).filter(([, e]) => e?.count)
    .map(([v, e]) => `${escHtml(v)} : <b>${fmtEur(e.median)}</b> (${e.count} vente${e.count > 1 ? 's' : ''}, ${e.days} j)`);
  return parts.length ? `<div class="tracking-card-meta tr-variants">${parts.join(' · ')}</div>` : '';
}

// Cote 90 j d'une carte suivie en cases alignées (étape 3 lisibilité, 4 déc. 2026),
// au lieu d'une ligne de 9-10 px : mêmes valeurs que renderCoteLine.
function trCoteStrip(s, ind) {
  // 5 déc. 2026 : sans vente, ordre de grandeur d'après les annonces eBay en ligne de la variante suivie
  const indTxt = ind ? `<small><b>≈ ${fmtEur(ind.value)}</b> indicatif d'après ${ind.asks} annonces eBay en ligne de cette variante (prix médian ${fmtEur(ind.askMedian)}), ordre de grandeur seulement</small>` : '';
  if (!s || !s.count) return `<div class="tr-c90"><div class="tr-c90-lab" style="grid-column:1/-1">Cote 90 j : aucune vente enregistrée${indTxt}</div></div>`;
  const src = s.sources || {};
  const extra = [src.vinted ? `${src.vinted} Vinted` : '', src.ebaypi ? `${src.ebaypi} eBay relevée${src.ebaypi > 1 ? 's' : ''} par le Pi` : ''].filter(Boolean).join(', ');
  const sub = [extra ? `dont ${extra}` : '', s.enough ? '' : 'pas assez de ventes'].filter(Boolean).join(' · ');
  // 9 déc. 2026 : écriture française (« −12,8 % »), comme à l'Accueil
  const trend = t => t == null ? '<span class="c90-nil">—</span>' : `<span style="color:${t > 0 ? 'var(--green)' : t < 0 ? 'var(--red)' : 'var(--t2)'}">${t > 0 ? '+' : t < 0 ? '−' : ''}${String(Math.abs(t)).replace('.', ',')} %</span>`;
  const cell = (k, v) => `<div class="tr-c90-c"><span>${k}</span>${v}</div>`;
  return `<div class="tr-c90">
    <div class="tr-c90-lab">Détail des ventes sur 90 j<small>Near Mint / Mint / Excellent${sub ? ' · ' + sub : ''} · la cote retenue est celle en vert, sur la période récente qui a assez de ventes</small></div>
    ${cell('Min', fmtEur(s.min))}${cell('Méd. 90 j', fmtEur(s.median))}${cell('Max', fmtEur(s.max))}
    ${cell('Ventes', s.count)}${cell('7 j', trend(s.trend7))}${cell('30 j', trend(s.trend30))}
  </div>`;
}

function renderTrackingCard(item, stats) {
  const freq = item.freq === 'weekly' ? (item.autoTime ? 'Hebdo' : ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'][item.weekday ?? 1]) : 'Quotidien';
  const time = item.autoTime ? 'heure auto' : `à ${String(item.hour).padStart(2, '0')}h${String(item.minute ?? 0).padStart(2, '0')}`;
  const lastRun = item.lastRun ? new Date(item.lastRun).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'Jamais';
  const cur = stats?.currency || '€';
  const enabled = item.enabled !== false;
  const editing = _trackingEditingId === item.id;
  const filterBits = [
    item.cardLang ? `Langue ${escHtml(item.cardLang)}` : null,
    item.gradedOnly ? 'Gradées uniquement' : (item.graded ? 'Gradées incl.' : null),
    item.condition ? `État:${escHtml(item.condition)}` : null,
    (item.priceMin != null || item.priceMax != null)
      ? `Alerte ${item.priceMin != null ? 'sous ' + item.priceMin + '€' : ''}${item.priceMin != null && item.priceMax != null ? ' · ' : ''}${item.priceMax != null ? 'au-dessus de ' + item.priceMax + '€' : ''}`
      : null,
  ].filter(Boolean).join(' · ');
  return `<div class="tracking-card" id="trc-${item.id}" style="${enabled ? '' : 'opacity:.5'}">
    <div class="tracking-card-main">
    <label class="tr-check" title="Sélectionner"><input type="checkbox" class="tr-sel" value="${item.id}" ${_trSelected.has(item.id) ? 'checked' : ''} onchange="trToggleSelect(${item.id},this.checked)"></label>
    ${item.cardNumber ? `<img src="/api/card-image?name=${encodeURIComponent(item.cardName)}&number=${encodeURIComponent(item.cardNumber)}" loading="lazy" alt="" onerror="this.remove()" onclick="window.open(this.src+'&size=high','_blank')" style="width:46px;height:64px;object-fit:contain;flex:none;cursor:zoom-in;border-radius:2px">` : ''}
    <div class="tracking-card-info">
      <div class="tracking-card-name">${escHtml(item.cardName)}${item.cardNumber ? ' <span style="color:var(--t3);font-weight:400">· ' + escHtml(item.cardNumber) + '</span>' : ''}${item.variant && item.variant !== 'Normale' ? ' <span class="tr-variant-badge" style="font-size:11px;font-weight:500;color:var(--ice2);border:1px solid currentColor;border-radius:3px;padding:0 5px;margin-left:4px">' + escHtml(item.variant) + '</span>' : ''}${!enabled ? ' <span style="font-size:11px;color:var(--t3);letter-spacing:1px">En pause</span>' : ''}</div>
      <div class="tracking-card-meta">${escHtml(item.country)} · ${freq}, ${time} · Dernier relevé : ${lastRun}${filterBits ? ' · ' + filterBits : ''}</div>
      ${item.variantMissing ? `<div class="tracking-card-meta" style="color:var(--fire2)">Cette carte n'existe pas en ${escHtml(item.variant)} d'après TCGdex (existe en : ${escHtml(item.variantMissing.join(', '))}) : change la variante avec ✎</div>` : ''}
      ${trVariantLine(item.cote, item.variant || 'Normale')}
    </div>
    ${item.cote?.estimate?.count ? `
    <div class="tracking-card-stats" title="Estimation = prix du milieu des ventes réelles de la période la plus récente qui en a assez (3 j si au moins 8 ventes, sinon 7, 14, 30 ou 90 j)">
      <div class="tracking-stat"><div class="tracking-stat-val" style="color:var(--green)">${fmtEur(item.cote.estimate.median)}</div><div class="tracking-stat-lbl">Cote · ventes ${item.cote.estimate.days} j</div></div>
      <div class="tracking-stat"><div class="tracking-stat-val">${Number(item.cote.estimate.min).toFixed(0)}–${Number(item.cote.estimate.max).toFixed(0)} €</div><div class="tracking-stat-lbl">Fourchette</div></div>
      <div class="tracking-stat"><div class="tracking-stat-val">${item.cote.estimate.count}</div><div class="tracking-stat-lbl">Ventes${lowSalesHtml(item.cote.estimate) ? `<br>${lowSalesHtml(item.cote.estimate)}` : ''}</div></div>
      <div class="tracking-stat"><div class="tracking-stat-val" style="font-size:12px;color:${CONFIDENCE_COLOR[item.cote.estimate.confidence?.level] || 'var(--t2)'}">${item.cote.estimate.confidence?.level || '—'}</div><div class="tracking-stat-lbl">Confiance</div></div>
    </div>` : stats?.avg_price != null ? `
    <div class="tracking-card-stats">
      <div class="tracking-stat"><div class="tracking-stat-val">${fmtEur(stats.avg_price, cur)}</div><div class="tracking-stat-lbl">Moy.</div></div>
      <div class="tracking-stat"><div class="tracking-stat-val">${fmtEur(stats.median, cur)}</div><div class="tracking-stat-lbl">Méd.</div></div>
      <div class="tracking-stat"><div class="tracking-stat-val">${stats.count}</div><div class="tracking-stat-lbl">Ventes</div></div>
    </div>` : '<div style="font-size:11px;color:var(--t3);padding:0 8px">Pas encore de vente enregistrée</div>'}
    <div class="tracking-card-actions">
      <button class="acc-btn" onclick="showTrackingHistory(${item.id},${jsArg(item.cardName + (item.cardNumber ? ' ' + item.cardNumber : '') + (item.variant && item.variant !== 'Normale' ? ' · ' + item.variant : ''))},${jsArg(item.cardName)},${jsArg(item.cardNumber || '')})" title="Évolution du prix"><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" style="display:block;margin:auto"><rect x="1" y="6" width="2.5" height="5" rx="0.5"/><rect x="4.75" y="3" width="2.5" height="8" rx="0.5"/><rect x="8.5" y="1" width="2.5" height="10" rx="0.5"/></svg></button>
      <button class="acc-btn" id="trrun-${item.id}" onclick="runTrackingNow(${item.id},this)" title="Analyser maintenant">▶</button>
      <button class="acc-btn" onclick="toggleTrackingEdit(${item.id})" title="Modifier">✎</button>
      <button class="acc-btn" onclick="toggleTracking(${item.id},this)" title="${enabled ? 'Mettre en pause' : 'Activer'}" style="font-size:11px">${enabled ? '⏸' : '▶▶'}</button>
      <button class="acc-btn danger" id="trdel-${item.id}" onclick="deleteTracking(${item.id},this)" title="Supprimer">✕</button>
    </div>
    </div>
    ${item.cote ? trCoteStrip(item.cote, item.indicative) : ''}
    ${renderTrackingThresholdBadge(item, stats)}
    ${editing ? renderTrackingEditForm(item) : ''}
  </div>`;
}

// Reflète l'état ACTUEL (dernier run) par rapport au seuil configuré — pas un
// historique de franchissement, donc disparaît tout seul dès que le prix
// revient dans la plage normale.
function renderTrackingThresholdBadge(item, stats) {
  if (item.priceMin == null && item.priceMax == null) return '';
  const avg = stats?.avg_price;
  if (avg == null) return '';
  const cur = stats?.currency || '€';
  const below = item.priceMin != null && avg < item.priceMin;
  const above = item.priceMax != null && avg > item.priceMax;
  if (!below && !above) return '';
  const threshold = below ? item.priceMin : item.priceMax;
  const label = below ? 'Sous le seuil' : 'Au-dessus du seuil';
  const color = below ? 'var(--green)' : 'var(--fire2)';
  return `<div class="tracking-threshold-badge" style="color:${color};border-color:${color}">
    Alerte : ${label} — ${fmtEur(avg, cur)} (limite ${fmtEur(threshold, cur)})
  </div>`;
}

function renderTrackingEditForm(item) {
  const id = item.id;
  return `
    <div class="tracking-card-edit">
      <div class="auth-field" style="flex:2;min-width:180px">
        <label>Nom de la carte</label>
        <input type="text" id="tre-name-${id}" value="${escHtml(item.cardName)}">
      </div>
      <div class="auth-field" style="min-width:110px">
        <label>N° de carte</label>
        <input type="text" id="tre-number-${id}" value="${escHtml(item.cardNumber || '')}">
      </div>
      <div class="auth-field" style="min-width:150px">
        <label>Variante</label>
        <select id="tre-variant-${id}">${trVariantOptionsHtml(item.variant || 'Normale')}</select>
      </div>
      <div class="auth-field" style="min-width:130px">
        <label>Pays</label>
        <select id="tre-country-${id}">
          ${['FR','DE','IT','ES','UK','US'].map(c => `<option value="${c}" ${item.country===c?'selected':''}>${c}</option>`).join('')}
        </select>
      </div>
      <div class="auth-field" style="min-width:130px">
        <label>Langue carte</label>
        <select id="tre-cardLang-${id}">
          ${[['','Toutes'],['FR','Français'],['EN','Anglais'],['DE','Allemand'],['IT','Italien'],['ES','Espagnol'],['JP','Japonais'],['KO','Coréen'],['PT','Portugais']]
            .map(([v,l]) => `<option value="${v}" ${item.cardLang===v?'selected':''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="auth-field" style="min-width:120px">
        <label>État</label>
        <select id="tre-condition-${id}">
          ${[['','Tous'],['1000','Neuve'],['2750','Très bon état'],['3000','Bon état'],['5000','Acceptable']]
            .map(([v,l]) => `<option value="${v}" ${item.condition===v?'selected':''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="auth-field" style="min-width:140px">
        <label>Tri</label>
        <select id="tre-sortOrder-${id}">
          ${[['price_asc','Prix croissant'],['price_desc','Prix décroissant'],['date_desc','Plus récent'],['date_asc','Plus ancien']]
            .map(([v,l]) => `<option value="${v}" ${(item.sortOrder||'date_desc')===v?'selected':''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="toggle-row"><span class="toggle-label">Gradées</span><label class="tog"><input type="checkbox" id="tre-graded-${id}" ${item.graded?'checked':''} onchange="if(!this.checked)document.getElementById('tre-gradedOnly-${id}').checked=false"><span class="tog-sl"></span></label></div>
      <div class="toggle-row"><span class="toggle-label">Gradées uniquement</span><label class="tog"><input type="checkbox" id="tre-gradedOnly-${id}" ${item.gradedOnly?'checked':''} onchange="if(this.checked)document.getElementById('tre-graded-${id}').checked=true"><span class="tog-sl"></span></label></div>
      <div class="auth-field">
        <label>Fréquence</label>
        <select id="tre-freq-${id}" onchange="document.getElementById('tre-weekday-wrap-${id}').style.display=this.value==='weekly'?'':'none';checkTrackingTimeCollision(${id})">
          <option value="daily" ${item.freq!=='weekly'?'selected':''}>Quotidien</option>
          <option value="weekly" ${item.freq==='weekly'?'selected':''}>Hebdomadaire</option>
        </select>
      </div>
      <div class="auth-field" id="tre-weekday-wrap-${id}" style="${item.freq==='weekly'?'':'display:none'}">
        <label>Jour</label>
        <select id="tre-weekday-${id}" onchange="checkTrackingTimeCollision(${id})">
          ${[['1','Lundi'],['2','Mardi'],['3','Mercredi'],['4','Jeudi'],['5','Vendredi'],['6','Samedi'],['0','Dimanche']]
            .map(([v,l]) => `<option value="${v}" ${String(item.weekday??1)===v?'selected':''}>${l}</option>`).join('')}
        </select>
      </div>
      <label class="toggle-row"><span class="tog"><input type="checkbox" id="tre-auto-${id}" ${item.autoTime ? 'checked' : ''}><span class="tog-sl"></span></span><span class="toggle-label">Heure automatique</span></label>
      <div class="auth-field">
        <label>Heure (si pas automatique)</label>
        <div style="display:flex;gap:6px">
          <select id="tre-hour-${id}" style="flex:1" onchange="checkTrackingTimeCollision(${id})">${Array.from({length: 24}, (_, i) => `<option value="${i}" ${i === (item.hour??9) ? 'selected' : ''}>${String(i).padStart(2, '0')}h</option>`).join('')}</select>
          <select id="tre-minute-${id}" style="flex:1" onchange="checkTrackingTimeCollision(${id})">${Array.from({length: 12}, (_, i) => i * 5).map(m => `<option value="${m}" ${m === (item.minute??0) ? 'selected' : ''}>${String(m).padStart(2, '0')}</option>`).join('')}</select>
        </div>
      </div>
      <div class="auth-error" id="tre-time-warning-${id}" style="flex-basis:100%"></div>
      <div class="auth-field" style="min-width:130px">
        <label>Prix mini (€) <span style="opacity:.4;font-size:11px">(alerte si en dessous)</span></label>
        <input type="number" id="tre-priceMin-${id}" value="${item.priceMin ?? ''}" min="0" step="0.5">
      </div>
      <div class="auth-field" style="min-width:130px">
        <label>Prix max (€) <span style="opacity:.4;font-size:11px">(alerte si au-dessus)</span></label>
        <input type="number" id="tre-priceMax-${id}" value="${item.priceMax ?? ''}" min="0" step="0.5">
      </div>
      <div class="auth-field" style="min-width:180px">
        <label>Salon alerte <span style="opacity:.4;font-size:11px">(opt.)</span></label>
        <select id="tre-channelId-${id}">
          <option value="">— Aucun —</option>
          ${(allCh || []).map(c => `<option value="${escHtml(c.id)}" ${item.channelId===c.id?'selected':''}>${c.parentName ? escHtml(c.parentName) + ' / ' : ''}#${escHtml(c.name)}</option>`).join('')}
        </select>
      </div>
      <div class="tracking-card-edit-actions">
        <button class="btn-ghost" onclick="toggleTrackingEdit(${id})">Annuler</button>
        <button class="btn-primary" onclick="saveTrackingEdit(${id})">Enregistrer</button>
      </div>
      <div class="auth-error" id="tre-error-${id}" style="flex-basis:100%"></div>
    </div>`;
}

async function saveTrackingEdit(id) {
  const errEl = document.getElementById(`tre-error-${id}`);
  const cardName = document.getElementById(`tre-name-${id}`)?.value.trim();
  if (!cardName) { if (errEl) errEl.textContent = 'Nom de carte requis'; return; }
  const body = {
    cardName,
    cardNumber: document.getElementById(`tre-number-${id}`)?.value.trim() || '',
    variant: document.getElementById(`tre-variant-${id}`)?.value || 'Normale',
    country: document.getElementById(`tre-country-${id}`)?.value || 'FR',
    cardLang: document.getElementById(`tre-cardLang-${id}`)?.value || '',
    condition: document.getElementById(`tre-condition-${id}`)?.value || '',
    sortOrder: document.getElementById(`tre-sortOrder-${id}`)?.value || 'price_asc',
    graded: document.getElementById(`tre-graded-${id}`)?.checked || false,
    gradedOnly: document.getElementById(`tre-gradedOnly-${id}`)?.checked || false,
    freq: document.getElementById(`tre-freq-${id}`)?.value || 'daily',
    weekday: parseInt(document.getElementById(`tre-weekday-${id}`)?.value ?? 1),
    hour: parseInt(document.getElementById(`tre-hour-${id}`)?.value ?? 9),
    minute: parseInt(document.getElementById(`tre-minute-${id}`)?.value ?? 0),
    autoTime: !!document.getElementById(`tre-auto-${id}`)?.checked,
    priceMin: document.getElementById(`tre-priceMin-${id}`)?.value || '',
    priceMax: document.getElementById(`tre-priceMax-${id}`)?.value || '',
    channelId: document.getElementById(`tre-channelId-${id}`)?.value || '',
  };
  try {
    const res = await fetch(`/api/tracking/${id}`, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
    if (res.success) {
      toast('✓ Carte modifiée');
      _trackingEditingId = null;
      await loadTracking();
    } else if (errEl) errEl.textContent = res.error || 'Erreur';
  } catch(e) { if (errEl) errEl.textContent = 'Erreur réseau'; }
}

// Avertit (sans bloquer) si l'horaire choisi est déjà pris par une autre carte
// suivie — évite de recréer un amas de cartes programmées à la même minute qui
// se marchent dessus et augmentent le risque de blocage eBay.
function checkTrackingTimeCollision(excludeId) {
  const editing = excludeId !== undefined;
  const prefix = editing ? 'tre-' : 'tr-';
  const suffix = editing ? `-${excludeId}` : '';
  const hourEl = document.getElementById(`${prefix}hour${suffix}`);
  if (!hourEl) return;
  const hour = parseInt(hourEl.value ?? 9);
  const minute = parseInt(document.getElementById(`${prefix}minute${suffix}`)?.value ?? 0);
  const freq = document.getElementById(`${prefix}freq${suffix}`)?.value || 'daily';
  const weekday = parseInt(document.getElementById(`${prefix}weekday${suffix}`)?.value ?? 1);
  const warnEl = document.getElementById(editing ? `tre-time-warning-${excludeId}` : 'tr-time-warning');
  if (!warnEl) return;

  const collision = _trackingItems.find(it => {
    if (editing && it.id === excludeId) return false;
    if (it.autoTime) return false;
    if ((it.hour ?? 9) !== hour || (it.minute ?? 0) !== minute) return false;
    const itWeekly = it.freq === 'weekly';
    if (!itWeekly || freq !== 'weekly') return true; // au moins un des deux tourne tous les jours → se croisent forcément
    return (it.weekday ?? 1) === weekday; // les deux hebdo → collision seulement le même jour
  });

  warnEl.textContent = collision ? `⚠ "${collision.cardName}${collision.cardNumber ? ' ' + collision.cardNumber : ''}" est déjà programmée à cet horaire` : '';
}

async function addTracking() {
  const cardName = document.getElementById('tr-name')?.value.trim();
  const cardNumber = document.getElementById('tr-number')?.value.trim();
  const errEl = document.getElementById('tr-error');
  if (!cardName) { if (errEl) errEl.textContent = 'Nom de carte requis'; return; }
  const body = {
    cardName, cardNumber,
    variant: document.getElementById('tr-variant')?.value || 'Normale',
    autoTime: !document.getElementById('tr-precise')?.checked,
    freq: document.getElementById('tr-freq')?.value || 'daily',
    weekday: parseInt(document.getElementById('tr-weekday')?.value ?? 1),
    hour: parseInt(document.getElementById('tr-hour')?.value ?? 9),
    minute: parseInt(document.getElementById('tr-minute')?.value ?? 0),
    country: document.getElementById('tr-country')?.value || 'FR',
    // Mêmes filtres que la recherche classique
    cardLang: document.getElementById('tr-cardLang')?.value || '',
    condition: document.getElementById('tr-condition')?.value || '',
    sortOrder: document.getElementById('tr-sortOrder')?.value || 'date_desc',
    graded: document.getElementById('tr-graded')?.checked || false,
    gradedOnly: document.getElementById('tr-gradedOnly')?.checked || false,
    priceMin: document.getElementById('tr-priceMin')?.value || '',
    priceMax: document.getElementById('tr-priceMax')?.value || '',
    channelId: document.getElementById('tr-channelId')?.value || '',
  };
  try {
    const res = await fetch('/api/tracking', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
    if (res.success) { toast('✓ Carte ajoutée au suivi'); loadTracking(); }
    else if (errEl) errEl.textContent = res.error || 'Erreur';
  } catch(e) { if (errEl) errEl.textContent = 'Erreur réseau'; }
}

async function runTrackingNow(id, btn) {
  btn.disabled = true; btn.textContent = '⟳';
  try {
    await fetch(`/api/tracking/${id}/run`, { method: 'POST', credentials: 'include' }).then(r => r.json());
    toast('Analyse lancée en arrière-plan !');
  } catch(e) { toast('Erreur réseau', 'err'); }
  setTimeout(() => { if (btn.isConnected) { btn.disabled = false; btn.textContent = '▶'; } }, 3000);
}

function buildPriceChart(rows, cur) {
  const pts = [...rows].reverse();
  if (pts.length < 2) return '';
  const W = 620, H = 160, PL = 48, PR = 12, PT = 12, PB = 28;
  const vals = pts.map(r => r.avg_price || 0);
  const minV = Math.min(...vals), maxV = Math.max(...vals);
  const range = maxV - minV || 1;
  const cx = (i) => PL + (i / (pts.length - 1)) * (W - PL - PR);
  const cy = (v) => PT + (1 - (v - minV) / range) * (H - PT - PB);

  const polyline = pts.map((r, i) => `${cx(i).toFixed(1)},${cy(r.avg_price || 0).toFixed(1)}`).join(' ');
  const area = `${PL},${(H - PB).toFixed(1)} ` + pts.map((r, i) => `${cx(i).toFixed(1)},${cy(r.avg_price || 0).toFixed(1)}`).join(' ') + ` ${cx(pts.length - 1).toFixed(1)},${(H - PB).toFixed(1)}`;

  const yLabels = [minV, minV + range / 2, maxV].map((v) => {
    const y = cy(v);
    return `<text x="${PL - 6}" y="${y + 4}" text-anchor="end" font-size="9" fill="var(--t3)">${fmtEur(v, cur, 0)}</text>
            <line x1="${PL}" y1="${y}" x2="${W - PR}" y2="${y}" stroke="var(--bd)" stroke-width="0.5" stroke-dasharray="3,3"/>`;
  }).join('');

  const step = Math.max(1, Math.floor(pts.length / 5));
  const xLabels = pts.filter((_, i) => i % step === 0 || i === pts.length - 1).map((r) => {
    const origIdx = pts.indexOf(r);
    const x = cx(origIdx);
    const d = r.run_at ? new Date(r.run_at).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) : '';
    return `<text x="${x}" y="${H - 4}" text-anchor="middle" font-size="9" fill="var(--t3)">${d}</text>`;
  }).join('');

  const dots = pts.map((r, i) => {
    const x = cx(i), y = cy(r.avg_price || 0);
    const tip = `${fmtEur(r.avg_price || 0, cur)} · ${r.run_at ? new Date(r.run_at).toLocaleDateString('fr-FR') : ''}`;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="var(--ice2)" stroke="var(--surface)" stroke-width="1.5"><title>${tip}</title></circle>`;
  }).join('');

  return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:${H}px;display:block">
    <defs><linearGradient id="trkg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--ice2)" stop-opacity="0.25"/><stop offset="100%" stop-color="var(--ice2)" stop-opacity="0"/></linearGradient></defs>
    ${yLabels}${xLabels}
    <polygon points="${area}" fill="url(#trkg)"/>
    <polyline points="${polyline}" fill="none" stroke="var(--ice2)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}
  </svg>`;
}

async function showTrackingHistory(id, label, cardName = '', cardNumber = '') {
  const el = document.getElementById('trackingContent');
  if (!el) return;
  el.innerHTML = '<div class="no-res">Chargement…</div>';
  try {
    const rows = await fetch(`/api/tracking/${id}/history`, { credentials: 'include' }).then(r => r.json());
    const cur = rows[0]?.currency || '€';
    // Courbe de la cote (ventes repérées en continu), puis les relevés du Suivi s'il y en a
    // Courbe ouverte sur la variante suivie (Reverse, Non holo…)
    const trItem = (_trackingItems || []).find(i => i.id === id);
    const coteChart = cardName ? coteChartHtml(cardName, cardNumber, trItem?.variant && trItem.variant !== 'Normale' ? trItem.variant : 'raw') : '';
    const chart = rows.length >= 2 ? `
      <div class="listings-card" style="padding:16px 20px;margin-bottom:12px">
        <div style="font-size:11px;color:var(--t3);letter-spacing:1px;margin-bottom:10px">Moyenne des relevés du Suivi</div>
        ${buildPriceChart(rows, cur)}
      </div>` : '';

    el.innerHTML = `
      <div style="margin-bottom:14px;display:flex;align-items:center;gap:10px">
        <button class="btn-test btn-inline" onclick="loadTracking()">← Retour</button>
        <span style="font-family:var(--fm);font-size:11px;color:var(--t2);letter-spacing:1px">HISTORIQUE · ${label}</span>
        <span style="font-size:11px;color:var(--t3);margin-left:auto">${rows.length} relevé${rows.length > 1 ? 's' : ''}</span>
      </div>
      ${coteChart}
      ${rows.length === 0
        ? '<div class="no-res" style="font-size:12px">Aucun relevé du Suivi enregistré (la page des ventes eBay est souvent bloquée sur le Pi). La courbe ci-dessus vient des ventes repérées en continu.</div>'
        : `${chart}<div style="display:flex;flex-direction:column;gap:6px">
            ${rows.map(row => {
              const date = row.run_at ? new Date(row.run_at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
              return `<div class="listings-card" style="display:flex;align-items:center;gap:16px;padding:10px 16px">
                <div style="font-size:11px;color:var(--t3);min-width:110px;flex-shrink:0">${date}</div>
                <div style="display:flex;gap:16px;flex-wrap:wrap">
                  <div class="tracking-stat"><div class="tracking-stat-val">${fmtEur(row.avg_price || 0, cur)}</div><div class="tracking-stat-lbl">Moy.</div></div>
                  <div class="tracking-stat"><div class="tracking-stat-val">${fmtEur(row.median || 0, cur)}</div><div class="tracking-stat-lbl">Méd.</div></div>
                  <div class="tracking-stat"><div class="tracking-stat-val">${fmtEur(row.min_price || 0, cur)}</div><div class="tracking-stat-lbl">Min</div></div>
                  <div class="tracking-stat"><div class="tracking-stat-val">${fmtEur(row.max_price || 0, cur)}</div><div class="tracking-stat-lbl">Max</div></div>
                  <div class="tracking-stat"><div class="tracking-stat-val">${row.count || 0}</div><div class="tracking-stat-lbl">Ventes</div></div>
                </div>
              </div>`;
            }).join('')}
          </div>`
      }`;
    loadCoteCharts(el);
  } catch(e) { el.innerHTML = `<div class="no-res">Erreur : ${e.message}</div>`; }
}

async function toggleTracking(id, btn) {
  btn.disabled = true;
  try {
    const res = await fetch(`/api/tracking/${id}/toggle`, { method: 'POST', credentials: 'include' }).then(r => r.json());
    if (res.success) { toast(res.enabled ? '✓ Suivi activé' : '⏸ Suivi mis en pause'); loadTracking(); }
    else toast(res.error || 'Erreur', 'err');
  } catch(e) { toast('Erreur réseau', 'err'); }
  btn.disabled = false;
}

async function deleteTracking(id, btn) {
  if (btn.dataset.confirm) {
    btn.disabled = true;
    const res = await fetch(`/api/tracking/${id}`, { method: 'DELETE', credentials: 'include' }).then(r => r.json()).catch(() => ({ success: false }));
    if (res.success) { document.getElementById('trc-' + id)?.remove(); toast('✓ Supprimé'); }
    else { toast('Erreur', 'err'); btn.disabled = false; delete btn.dataset.confirm; btn.textContent = '✕'; }
  } else {
    btn.dataset.confirm = '1'; btn.textContent = 'Ok ?'; btn.style.background = 'rgba(255,60,60,.2)';
    setTimeout(() => { if (btn.isConnected && btn.dataset.confirm) { delete btn.dataset.confirm; btn.textContent = '✕'; btn.style.background = ''; } }, 3000);
  }
}

function trackingPickFromCartes() {
  _trackingPickMode = true;
  _trackingPickList = [];
  openCartesDrawer();
  const bar = document.getElementById('cb-tracking-bar');
  if (bar) bar.style.display = 'flex';

  const cbtrHour = document.getElementById('cbtr-hour');
  const cbtrMin  = document.getElementById('cbtr-minute');
  if (cbtrHour && !cbtrHour.options.length)
    cbtrHour.innerHTML = Array.from({length: 24}, (_, i) => `<option value="${i}"${i === 9 ? ' selected' : ''}>${String(i).padStart(2, '0')}h</option>`).join('');
  if (cbtrMin && !cbtrMin.options.length)
    cbtrMin.innerHTML = Array.from({length: 12}, (_, i) => i * 5).map(m => `<option value="${m}">${String(m).padStart(2, '0')}</option>`).join('');

  cbUpdateTrackingPickBar();
  toast('Choisis une série, puis des cartes ou « Tout le set »');
}

async function addTrackingBatch() {
  if (_trackingPickList.length === 0) return;
  const freq = document.getElementById('cbtr-freq')?.value || 'daily';
  const cards = _trackingPickList.map(c => ({ cardName: c.name, cardNumber: c.number }));
  const btn = document.getElementById('cbtr-add-btn');
  if (btn) btn.disabled = true;
  // Envoyé par paquets (500 max par requête côté serveur)
  let ok = true;
  const variant = document.getElementById('cbtr-variant')?.value || 'Normale';
  for (let i = 0; i < cards.length && ok; i += 500) ok = await trAddBatch(cards.slice(i, i + 500), freq, variant);
  if (btn) btn.disabled = false;
  if (!ok) return;
  _trackingPickMode = false;
  _trackingPickList = [];
  closeCartesDrawer();
}

/* ── ADMIN ACCOUNTS ── */
let _accountsPrevTab = null;
let _accountsPrevBtn = null;

function openAdminAccounts() {
  const activeBtn = document.querySelector('.tab-btn.active');
  const activePane = document.querySelector('.tab-pane.active');
  _accountsPrevBtn = activeBtn;
  _accountsPrevTab = activePane?.id?.replace('tab-', '') || null;
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  const pane = document.getElementById('tab-comptes') || document.getElementById('tab-idle-comptes');
  if (pane) pane.classList.add('active');
  loadAdminAccounts();
}

function closeAdminAccounts() {
  if (_accountsPrevTab && _accountsPrevBtn) {
    switchTab(_accountsPrevTab, _accountsPrevBtn);
  } else {
    const firstBtn = document.querySelector('.tab-btn:not([style*="none"])');
    if (firstBtn) firstBtn.click();
  }
  _accountsPrevTab = null; _accountsPrevBtn = null;
}

/* ── ADMIN SERVER (redémarrage + journal en direct) ── */
let _serverPrevTab = null;
let _serverPrevBtn = null;
let _serverLogPoll = null;
let _serverLogLastId = 0;
let _serverRestarting = false;

function openServerPanel() {
  const activeBtn = document.querySelector('.tab-btn.active');
  const activePane = document.querySelector('.tab-pane.active');
  _serverPrevBtn = activeBtn;
  _serverPrevTab = activePane?.id?.replace('tab-', '') || null;
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  const pane = document.getElementById('tab-serveur') || document.getElementById('tab-idle-serveur');
  if (pane) pane.classList.add('active');
  renderServerPanel();
  startServerLogPoll();
}

function closeServerPanel() {
  stopServerLogPoll();
  if (_serverPrevTab && _serverPrevBtn) {
    switchTab(_serverPrevTab, _serverPrevBtn);
  } else {
    const firstBtn = document.querySelector('.tab-btn:not([style*="none"])');
    if (firstBtn) firstBtn.click();
  }
  _serverPrevTab = null; _serverPrevBtn = null;
}

function renderServerPanel() {
  const el = document.getElementById('serverPanelContent');
  if (!el) return;
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
      <h2 class="goals-title" style="margin:0">Serveur</h2>
      <button class="btn-test btn-inline" onclick="closeServerPanel()">← Retour</button>
    </div>
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:14px">
      <button class="btn-primary" id="serverRestartBtn" onclick="triggerServerRestart()">Redémarrer le serveur</button>
      <button class="btn-danger" id="serverStopBtn" onclick="triggerServerStop()">Arrêter le serveur</button>
      <span id="serverRestartStatus" style="font-size:12px;color:var(--t3)"></span>
    </div>
    <div id="serverLogBox" style="background:#0b0d10;border:1px solid var(--bd2);border-radius:6px;padding:10px 12px;height:420px;overflow-y:auto;font-family:'Space Mono',monospace;font-size:12px;line-height:1.6;white-space:pre-wrap;word-break:break-word"></div>`;
}

function startServerLogPoll() {
  stopServerLogPoll();
  _serverLogLastId = 0;
  const box = document.getElementById('serverLogBox');
  if (box) box.innerHTML = '';
  pollServerLogs();
  _serverLogPoll = setInterval(pollServerLogs, 1500);
}

function stopServerLogPoll() {
  if (_serverLogPoll) { clearInterval(_serverLogPoll); _serverLogPoll = null; }
}

async function pollServerLogs() {
  const box = document.getElementById('serverLogBox');
  if (!box) { stopServerLogPoll(); return; }
  try {
    const res = await fetch(`/api/server-logs?since=${_serverLogLastId}`, { credentials: 'include' }).then(r => r.json());
    if (!res.success) return;
    if (res.lines.length) {
      const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
      for (const l of res.lines) {
        const color = l.level === 'error' ? '#ff6b6b' : l.level === 'warn' ? '#e8b339' : '#c8ccd4';
        const time = new Date(l.t).toLocaleTimeString('fr-FR');
        const row = document.createElement('div');
        row.style.color = color;
        row.textContent = `[${time}] ${l.line}`;
        box.appendChild(row);
      }
      while (box.children.length > 500) box.removeChild(box.firstChild);
      if (nearBottom) box.scrollTop = box.scrollHeight;
    }
    _serverLogLastId = res.lastId;
    if (_serverRestarting) {
      _serverRestarting = false;
      const status = document.getElementById('serverRestartStatus');
      if (status) status.textContent = '✓ Serveur relancé';
      const btn = document.getElementById('serverRestartBtn');
      if (btn) btn.disabled = false;
      toast('✓ Serveur redémarré');
    }
  } catch {
    // Connexion refusée pendant le redémarrage — normal, le prochain poll réessaiera
  }
}

async function triggerServerRestart() {
  const ok = await confirmModal(
    "Redémarrer le serveur maintenant ?\n\nLes requêtes en cours seront coupées pendant quelques secondes.",
    { okLabel: 'Redémarrer', danger: true }
  );
  if (!ok) return;
  const btn = document.getElementById('serverRestartBtn');
  const status = document.getElementById('serverRestartStatus');
  if (btn) btn.disabled = true;
  if (status) status.textContent = 'Redémarrage en cours…';
  _serverRestarting = true;
  try {
    await fetch('/api/server-restart', { method: 'POST', credentials: 'include' });
  } catch {
    // Le serveur peut couper la connexion avant de répondre — normal
  }
}

async function triggerServerStop() {
  const ok = await confirmModal(
    "Arrêter le serveur maintenant ?\n\nIl ne redémarrera pas tout seul — il faudra le relancer depuis un terminal (npm start) ou demander à quelqu'un ayant accès à la machine.",
    { okLabel: 'Arrêter', danger: true }
  );
  if (!ok) return;
  const restartBtn = document.getElementById('serverRestartBtn');
  const stopBtn = document.getElementById('serverStopBtn');
  const status = document.getElementById('serverRestartStatus');
  if (restartBtn) restartBtn.disabled = true;
  if (stopBtn) stopBtn.disabled = true;
  if (status) status.textContent = 'Arrêt en cours…';
  try {
    await fetch('/api/server-stop', { method: 'POST', credentials: 'include' });
  } catch {
    // Le serveur peut couper la connexion avant de répondre — normal
  }
  stopServerLogPoll();
  setTimeout(() => {
    const s = document.getElementById('serverRestartStatus');
    if (s) s.textContent = '⏹ Serveur arrêté — relance-le depuis un terminal (npm start) pour y accéder à nouveau';
  }, 800);
}

async function loadAdminAccounts() {
  const el = document.getElementById('adminAccountsContent');
  if (!el) return;
  el.innerHTML = '<div class="no-res">Chargement…</div>';
  try {
    const res = await fetch('/api/auth/users', { credentials: 'include' }).then(r => r.json());
    const users = res.users || [];
    el.innerHTML = `
      <div class="accounts-panel">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <h2 class="goals-title" style="margin:0">Comptes</h2>
          <button class="btn-test btn-inline" onclick="closeAdminAccounts()">← Retour</button>
        </div>
        <div class="accounts-list">
          ${users.map(u => `
            <div class="account-row" id="accrow-${u.id}">
              <div class="account-row-info">
                <div class="account-row-name">${escHtml(u.username)}</div>
                <div class="account-row-meta">${u.role === 'admin' ? 'Administrateur' : 'Utilisateur'}${u.created_at ? ' · créé le ' + new Date(String(u.created_at).replace(' ', 'T')).toLocaleDateString('fr-FR') : ''}</div>
              </div>
              <div class="account-row-actions">
                ${u.role !== 'admin' ? `<button class="acc-btn" onclick="accShowTasks(${u.id},'${escHtml(u.username)}')">Tâches</button>` : ''}
                ${u.role !== 'admin' ? `<button class="acc-btn switch" onclick="accSwitch(${u.id})">Basculer</button>` : ''}
                ${u.role !== 'admin' ? `<button class="acc-btn danger" id="accdel-${u.id}" onclick="accDelete(${u.id})">Supprimer</button>` : ''}
              </div>
            </div>`).join('')}
        </div>
        <div class="accounts-create">
          <div class="accounts-create-title">Créer un compte</div>
          <div class="accounts-create-row">
            <div class="auth-field"><label>Pseudo</label><input type="text" id="accNewUser" placeholder="3 car. min."></div>
            <div class="auth-field"><label>Mot de passe</label><input type="password" id="accNewPass" placeholder="6 car. min." onkeydown="if(event.key==='Enter')accCreate()"></div>
            <button class="btn-primary" onclick="accCreate()">Créer le compte</button>
          </div>
          <div class="auth-error" id="accCreateErr" style="margin-top:6px"></div>
        </div>
      </div>`;
  } catch(e) { el.innerHTML = '<div class="no-res">Erreur de chargement</div>'; }
}

async function accShowTasks(userId, username) {
  const el = document.getElementById('adminAccountsContent');
  if (!el) return;
  el.innerHTML = '<div class="no-res">Chargement…</div>';
  try {
    const tasks = await fetch('/api/tasks/user/' + userId, { credentials: 'include' }).then(r => r.json());
    el.innerHTML = `
      <div class="accounts-panel">
        <div style="margin-bottom:12px;display:flex;align-items:center;gap:10px">
          <button class="btn-test btn-inline" onclick="loadAdminAccounts()">← Retour</button>
          <span style="font-family:var(--fm);font-size:11px;color:var(--t2);letter-spacing:1px">TÂCHES DE ${escHtml(username).toUpperCase()}</span>
        </div>
        ${tasks.length === 0
          ? '<div class="no-res">Aucune tâche planifiée</div>'
          : `<div class="accounts-list">${tasks.map(t => `
            <div class="account-row">
              <div class="account-row-info">
                <div class="account-row-name">${escHtml(t.label || '(sans nom)')}</div>
                <div class="account-row-meta">${(t.cards || []).join(', ') || '–'} · ${t.freq === 'daily' ? 'Quotidien' : 'Hebdo'} ${t.hour}h${String(t.minute).padStart(2, '0')} · ${t.enabled ? 'Actif' : 'En pause'}</div>
              </div>
            </div>`).join('')}
          </div>`}
      </div>`;
  } catch(e) { el.innerHTML = '<div class="no-res">Erreur de chargement</div>'; }
}

async function accSwitch(id) {
  const res = await fetch('/api/auth/switch', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: id }) }).then(r => r.json());
  if (res.success) {
    await checkAuth();
    const firstBtn = document.querySelector('.tab-btn:not(.tab-btn-bdd):not(.tab-btn-admin)');
    if (firstBtn) firstBtn.click();
    toast('✓ Connecté en tant que ' + res.user.username);
  } else toast('⚠ ' + (res.error || 'Erreur'));
}

async function accDelete(id) {
  const btn = document.getElementById('accdel-' + id);
  if (!btn) return;
  if (btn.dataset.confirm) {
    btn.disabled = true; btn.textContent = '…';
    try {
      const res = await fetch('/api/auth/users/' + id, { method: 'DELETE', credentials: 'include' }).then(r => r.json());
      if (res.success) { document.getElementById('accrow-' + id)?.remove(); toast('✓ Compte supprimé'); }
      else { toast('⚠ ' + (res.error || 'Erreur')); btn.disabled = false; btn.textContent = 'Supprimer'; delete btn.dataset.confirm; }
    } catch(e) { toast('⚠ Erreur réseau'); btn.disabled = false; btn.textContent = 'Supprimer'; delete btn.dataset.confirm; }
  } else {
    btn.dataset.confirm = '1'; btn.textContent = 'Confirmer ?'; btn.style.background = 'rgba(255,80,60,.15)';
    setTimeout(() => { if (btn.isConnected && btn.dataset.confirm) { delete btn.dataset.confirm; btn.textContent = 'Supprimer'; btn.style.background = ''; } }, 3000);
  }
}

async function accCreate() {
  const username = document.getElementById('accNewUser')?.value.trim();
  const password = document.getElementById('accNewPass')?.value;
  const errEl = document.getElementById('accCreateErr');
  if (!username || !password) { if (errEl) errEl.textContent = 'Remplis tous les champs'; return; }
  try {
    const res = await fetch('/api/auth/create-user', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) }).then(r => r.json());
    if (res.success) { toast('✓ Compte "' + username + '" créé'); loadAdminAccounts(); }
    else if (errEl) errEl.textContent = res.error || 'Erreur';
  } catch(e) { if (errEl) errEl.textContent = 'Erreur réseau'; }
}
