/* ── GOALS.JS — Objectifs de collection (admin) ── */

let _goals = [];
let _currentGoal = null;
let _goalCards = [];
let _goalSnapshots = [];
let _goalSearchResults = [];
let _goalFilter = 'all'; // 'all' | 'missing' | 'obtained'
// 5 déc. 2026 : valeur des cartes (cotes calculées d'avance) et annonces des cartes manquantes
let _goalPrices = null;   // { byId: Map(goal_card.id → item), totals }
let _goalSort = 'default'; // 'default' | 'price_asc' | 'price_desc'
let _goalDeals = null;    // { listings, total } | 'loading'
let _goalView = 'cards';  // 'cards' | 'deals'

// Libellés courts pour les variantes déjà présentes dans un objectif (données historiques)
const VARIANT_SHORT = { 'Normal': '', 'Reverse Holo': 'REV', 'Holo': 'HOLO', '1st Edition Holo': '1ère ÉD.', 'Unlimited Holo': 'HOLO', 'Holo Rare': 'HOLO', 'Full Art': 'FA', 'Secret Rare': 'SR', '1st Edition': '1ère ÉD.' };

// Traduit un nom de série anglais (API TCG) en son nom français via SERIES_DB.
// Retombe sur le nom d'origine si aucune correspondance (ex: série non répertoriée).
function seriesNameToFr(nameEn) {
  const lower = (nameEn || '').toLowerCase().trim();
  if (!lower || typeof SERIES_DB === 'undefined') return nameEn;
  const entry = SERIES_DB.find(s =>
    (s.nameEn || '').toLowerCase() === lower ||
    (s.namesEn || []).some(n => n.toLowerCase() === lower)
  );
  return entry ? entry.name : nameEn;
}

// Nom de série affiché : la mention « (EN — jamais sortie en FR) » enregistrée avec
// certaines cartes devient un petit badge « EN » pour ne pas couper le texte
function seriesLabelHtml(series) {
  const raw = series || '';
  const isEn = /\(EN\s*[—-][^)]*\)/.test(raw);
  const name = seriesNameToFr(raw.replace(/\s*\(EN\s*[—-][^)]*\)\s*/, '').trim());
  return (isEn ? '<span class="lang-badge" title="Série jamais sortie en France">EN</span>' : '') + escHtml(name);
}

// ── VUE LISTE ──────────────────────────────────────────────────────────────────

async function loadGoals() {
  const res = await fetch('/api/goals', { credentials: 'include' }).then(r => r.json()).catch(() => ({ goals: [] }));
  _goals = res.goals || [];
  renderGoalsList();
  // Ouverture demandée depuis l'Accueil : objectif précis, éventuellement vue « annonces »
  if (_goalOpenAfterLoad) {
    const { id, view } = _goalOpenAfterLoad; _goalOpenAfterLoad = null;
    await openGoal(id);
    if (view === 'deals') setGoalView('deals');
  }
}
let _goalOpenAfterLoad = null;

function renderGoalsList() {
  const el = document.getElementById('goalsContent');
  if (!el) return;

  if (!_goals.length) {
    el.innerHTML = `
      <div class="goals-empty">
        <div style="color:var(--t2);margin-bottom:16px">Aucun objectif pour l'instant</div>
        <button class="btn-primary" onclick="showNewGoalForm()">Créer un objectif</button>
      </div>`;
    return;
  }

  el.innerHTML = `
    <div class="goals-header">
      <h2 class="goals-title">Objectifs de collection</h2>
      <button class="btn-primary" onclick="showNewGoalForm()">+ Nouvel objectif</button>
    </div>
    <div class="goals-grid">
      ${_goals.map(g => {
        const total = g.total || 0;
        const obtained = g.obtained || 0;
        const pct = total ? Math.round((obtained / total) * 100) : 0;
        return `
          <div class="goal-card" onclick="openGoal(${g.id})">
            <div class="goal-card-name">${escHtml(g.name)}</div>
            <div class="goal-card-progress">
              <div class="goal-progress-bar">
                <div class="goal-progress-fill" style="width:${pct}%"></div>
              </div>
              <div class="goal-progress-label">${obtained}/${total} — <strong>${pct}%</strong></div>
            </div>
            <div class="goal-card-date">Créé le ${new Date(g.created_at).toLocaleDateString('fr-FR')}</div>
          </div>`;
      }).join('')}
    </div>`;
}

function showNewGoalForm() {
  const el = document.getElementById('goalsContent');
  if (!el) return;
  el.innerHTML = `
    <div class="goals-header">
      <h2 class="goals-title">Nouvel objectif</h2>
      <button class="btn-ghost" onclick="loadGoals()">← Retour</button>
    </div>
    <div class="goal-form">
      <div class="goal-form-field">
        <label>Nom de l'objectif</label>
        <input type="text" id="newGoalName" placeholder="ex: Tous les Dracaufeu, Compléter EV8…" maxlength="100" onkeydown="if(event.key==='Enter')doCreateGoal()">
      </div>
      <button class="btn-primary" onclick="doCreateGoal()">Créer</button>
      <div class="auth-error" id="newGoalError" style="margin-top:8px"></div>
    </div>`;
  document.getElementById('newGoalName').focus();
}

async function doCreateGoal() {
  const name = document.getElementById('newGoalName').value.trim();
  const errEl = document.getElementById('newGoalError');
  if (!name) { errEl.textContent = 'Donne un nom à l\'objectif'; return; }
  const res = await fetch('/api/goals', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
  }).then(r => r.json()).catch(() => ({ success: false }));
  if (res.success) { await openGoal(res.id); }
  else { errEl.textContent = res.error || 'Erreur'; }
}

// ── VUE DÉTAIL ─────────────────────────────────────────────────────────────────

async function openGoal(id) {
  const res = await fetch(`/api/goals/${id}`, { credentials: 'include' }).then(r => r.json()).catch(() => ({ success: false }));
  if (!res.success) { toast('⚠ Impossible de charger l\'objectif'); return; }
  _currentGoal = res.goal;
  _goalCards = res.cards || [];
  _goalSnapshots = res.snapshots || [];
  _goalFilter = 'all';
  _goalPrices = null; _goalDeals = null; _goalView = 'cards'; _goalStockOffer = null;
  renderGoalDetail();
  loadGoalPrices(id);
}
async function loadGoalPrices(id) {
  const d = await fetch(`/api/goals/${id}/prices`, { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  if (!d.success || _currentGoal?.id !== id) return;
  _goalPrices = { byId: new Map(d.items.map(i => [i.id, i])), totals: d.totals };
  renderGoalDetail();
}
const gEur = x => x == null ? '—' : Number(x).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
function goalCostHtml() {
  if (!_goalPrices) return '<div class="goal-cost"><div class="ct-sub">Calcul du coût pour compléter…</div></div>';
  const t = _goalPrices.totals;
  if (!t.missing) return `<div class="goal-cost"><div class="goal-cost-main">Objectif complet</div>${t.ownedCount ? `<div class="ct-sub">Valeur des cartes obtenues : ${gEur(t.owned)}</div>` : ''}</div>`;
  const parts = [];
  if (t.salesCount) parts.push(`${gEur(t.sales)} pour ${t.salesCount} carte${t.salesCount > 1 ? 's' : ''} cotée${t.salesCount > 1 ? 's' : ''} sur ventes`);
  if (t.indicativeCount) parts.push(`≈ ${gEur(t.indicative)} indicatif pour ${t.indicativeCount} carte${t.indicativeCount > 1 ? 's' : ''} (annonces en ligne)`);
  if (t.unpriced) parts.push(`${t.unpriced} sans cote`);
  return `<div class="goal-cost">
      <div class="goal-cost-k">Reste à acheter</div>
      <div class="goal-cost-main">${gEur(t.sales + t.indicative)}</div>
      <div class="ct-sub">${parts.join(' · ')}</div>
      ${t.ownedCount ? `<div class="ct-sub">Valeur des ${t.ownedCount} cartes obtenues cotées : ${gEur(t.owned)}</div>` : ''}
    </div>`;
}
function goalValueOf(c) { return _goalPrices?.byId.get(c.id) || null; }
function setGoalSort(v) { _goalSort = v; renderGoalDetail(); }
function setGoalView(v) {
  _goalView = v;
  if (v === 'deals' && !_goalDeals) loadGoalDeals(_currentGoal.id);
  renderGoalDetail();
}
async function loadGoalDeals(id) {
  _goalDeals = 'loading';
  const d = await fetch(`/api/goals/${id}/deals`, { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  if (_currentGoal?.id !== id) return;
  _goalDeals = d.success ? d : { listings: [], total: 0, error: true };
  if (_goalView === 'deals') renderGoalDetail();
}
function goalAgo(t) {
  if (!t) return '';
  const h = (Date.now() - t) / 3600000;
  return h < 1 ? 'vue il y a moins d\'1 h' : h < 48 ? `vue il y a ${Math.round(h)} h` : `vue il y a ${Math.round(h / 24)} j`;
}
function goalDealsHtml() {
  if (!_goalDeals || _goalDeals === 'loading') return '<div class="no-res">Recherche des annonces déjà suivies…</div>';
  if (_goalDeals.error) return '<div class="no-res">Impossible de charger les annonces</div>';
  const list = _goalDeals.listings;
  if (!list.length) return '<div class="no-res">Aucune annonce en cours pour les cartes manquantes</div>';
  return `<div class="ct-sub" style="margin-bottom:8px">${_goalDeals.total} annonce${_goalDeals.total > 1 ? 's' : ''} en cours déjà suivies par le Pi (aucune nouvelle recherche), les moins chères par rapport à la cote d'abord. Un prix peut dater de quelques heures.</div>
    <div class="ct-listings">${list.map(l => {
      const href = l.source === 'vinted' ? l.url : (typeof ebayItemLink === 'function' ? ebayItemLink(l.url) : l.url);
      const type = l.source === 'vinted' ? 'Vinted' : l.auction ? 'eBay enchère' : 'eBay achat immédiat';
      const end = l.auction && l.endTime ? ' · fin le ' + new Date(l.endTime).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      const pct = l.pct != null ? `<span class="goal-deal-pct${l.pct <= 85 ? ' good' : l.pct > 115 ? ' high' : ''}">${l.pct} % de la cote${l.kind === 'indicatif' ? ' (indicative)' : ''}</span>` : '<span class="ct-sub">sans cote</span>';
      return `<div class="ct-listing">
        ${l.image ? `<img src="${escHtml(typeof ebayThumb === 'function' && l.source !== 'vinted' ? ebayThumb(l.image) : l.image)}" loading="lazy" alt="">` : '<div class="ct-listing-noimg"></div>'}
        <div class="ct-listing-main">
          <div class="ct-listing-title" title="${escHtml(l.title || '')}"><a href="${escHtml(href || '')}" target="_blank" rel="noopener">${escHtml(l.title || '')}</a></div>
          <div class="ct-sub">${escHtml(l.card.name)} ${escHtml(l.card.number)} · ${escHtml(l.card.setName || '')}${l.variant && l.variant !== 'Normal' ? ' · ' + escHtml(l.variant) : ''}</div>
          <div class="ct-sub">${type}${l.bids ? ' · ' + l.bids + ' enchère(s)' : ''}${end} · ${goalAgo(l.lastSeen)} · ${pct}${l.suspect ? ' · <b>prix suspect</b>' : ''}</div>
        </div>
        <b class="ct-listing-price">${gEur(l.price)}</b>
      </div>`;
    }).join('')}</div>`;
}

function renderGoalDetail() {
  const el = document.getElementById('goalsContent');
  if (!el || !_currentGoal) return;

  const total = _goalCards.length;
  const obtained = _goalCards.filter(c => c.obtained).length;
  const pct = total ? Math.round((obtained / total) * 100) : 0;

  let filtered = _goalCards.filter(c => {
    if (_goalFilter === 'missing') return !c.obtained;
    if (_goalFilter === 'obtained') return c.obtained;
    return true;
  });
  if (_goalSort !== 'default' && _goalPrices) {
    const v = c => goalValueOf(c)?.value;
    const dir = _goalSort === 'price_asc' ? 1 : -1;
    filtered = [...filtered].sort((a, b) => (v(a) == null) - (v(b) == null) || dir * ((v(a) || 0) - (v(b) || 0)));
  }

  el.innerHTML = `
    <div class="goals-header">
      <button class="btn-ghost" onclick="loadGoals()">← Retour</button>
      <button class="btn-danger" onclick="deleteGoal(${_currentGoal.id})">Supprimer</button>
    </div>
    <div class="goal-detail-head">
      <h2 class="goals-title">${escHtml(_currentGoal.name)}</h2>
      <div class="goal-big-progress">
        <div class="goal-progress-bar big">
          <div class="goal-progress-fill" style="width:${pct}%"></div>
        </div>
        <div class="goal-big-label">${obtained} / ${total} cartes — <strong>${pct}%</strong></div>
      </div>
    </div>
    ${goalCostHtml()}
    ${_goalSnapshots.length > 1 ? renderProgressChart() : ''}
    <div class="goal-filters" style="margin-bottom:12px">
      <button class="goal-filter-btn ${_goalView==='cards'?'active':''}" onclick="setGoalView('cards')">Cartes</button>
      <button class="goal-filter-btn ${_goalView==='deals'?'active':''}" onclick="setGoalView('deals')">Annonces des cartes manquantes</button>
    </div>
    ${_goalStockOffer ? `<div class="goal-stock-offer"><span>${escHtml(_goalStockOffer.name)} obtenue. L'ajouter à Mon stock ?</span>
      <button class="btn-primary" onclick="goalAddToStock()">Ajouter</button><button class="btn-ghost" onclick="_goalStockOffer=null;renderGoalDetail()">Non merci</button></div>` : ''}
    ${_goalView === 'deals' ? `<div class="goal-vw-row"><button class="btn-ghost" onclick="goalVintedWatches()">Surveiller sur Vinted les 10 moins chères</button><span class="ct-sub">Une alerte par carte manquante cotée à 3 € ou plus, prix max à 80 % de la cote, recalculé chaque nuit (20 alertes actives au plus)</span></div>` + goalDealsHtml() : `<div class="goal-actions-row">
      <div class="goal-filters">
        <button class="goal-filter-btn ${_goalFilter==='all'?'active':''}" onclick="setGoalFilter('all')">Toutes (${total})</button>
        <button class="goal-filter-btn ${_goalFilter==='missing'?'active':''}" onclick="setGoalFilter('missing')">Manquantes (${total-obtained})</button>
        <button class="goal-filter-btn ${_goalFilter==='obtained'?'active':''}" onclick="setGoalFilter('obtained')">Obtenues (${obtained})</button>
      </div>
      <select class="goal-sort" onchange="setGoalSort(this.value)" aria-label="Tri des cartes">
        <option value="default"${_goalSort==='default'?' selected':''}>Tri : série</option>
        <option value="price_asc"${_goalSort==='price_asc'?' selected':''}>Tri : moins chères d'abord</option>
        <option value="price_desc"${_goalSort==='price_desc'?' selected':''}>Tri : plus chères d'abord</option>
      </select>
      <button class="btn-primary" onclick="showAddCardsPanel()">+ Ajouter des cartes</button>
    </div>
    <div class="goal-cards-grid" id="goalCardsGrid">
      ${filtered.length ? filtered.map(c => renderGoalCard(c)).join('') : '<div class="goals-empty" style="padding:40px">Aucune carte ici</div>'}
    </div>`}`;
}

function renderGoalCard(c) {
  const variant = c.variant || 'Normal';
  return `
    <div class="goal-card-item ${c.obtained ? 'obtained' : ''}" onclick="toggleCard(${jsArg(c.card_id)},${jsArg(c.variant||'Normal')},${c.obtained?0:1})">
      ${c.card_image ? `<img src="${escHtml(c.card_image)}" alt="${escHtml(c.card_name)}" loading="lazy">` : '<div class="goal-card-no-img">?</div>'}
      <div class="goal-card-item-info">
        <div class="goal-card-item-name">${escHtml(c.card_name)}</div>
        <div class="goal-card-item-series">${seriesLabelHtml(c.card_series)}${c.card_number ? ' #'+escHtml(c.card_number) : ''}</div>
        ${variant !== 'Normal' ? `<div class="goal-card-item-variant">${escHtml(variant)}</div>` : ''}
        ${goalCardPriceHtml(c)}
      </div>
      <div class="goal-card-check">${c.obtained ? '✓' : ''}</div>
      <button class="goal-card-remove" title="Retirer de l'objectif" onclick="event.stopPropagation();removeCardFromGoal(${jsArg(c.card_id)},${jsArg(c.variant||'Normal')})">✕</button>
    </div>`;
}

// Valeur de la carte (cote de sa variante, ou indicatif) ; clic = fiche de la carte
function goalCardPriceHtml(c) {
  if (!_goalPrices) return '';
  const v = goalValueOf(c);
  if (!v) return '';
  if (!v.kind) return v.catalog ? `<button class="goal-card-price none" onclick="event.stopPropagation();openCardSheetBy(${jsArg(v.catalog.setId)},${jsArg(v.catalog.number)},${jsArg(v.catalog.name)})" title="Voir la fiche">Pas de cote</button>` : '<div class="goal-card-price none" title="Carte absente du catalogue français">Pas de cote</div>';
  const label = (v.kind === 'indicatif' ? '≈ ' : '') + gEur(v.value);
  const title = v.kind === 'indicatif' ? `Indicatif d'après ${v.asks} annonces en ligne` : `Cote sur ${v.count} vente${v.count > 1 ? 's' : ''} (${v.days} j, confiance ${v.confidence})`;
  return `<button class="goal-card-price${v.kind === 'indicatif' ? ' ind' : ''}" title="${escHtml(title)} · voir la fiche" onclick="event.stopPropagation();openCardSheetBy(${jsArg(v.catalog.setId)},${jsArg(v.catalog.number)},${jsArg(v.catalog.name)})">${label}</button>`;
}

function renderProgressChart() {
  const pts = _goalSnapshots.slice(-20);
  const maxPct = 100;
  const w = 420, h = 80, pad = { l: 24, r: 8, t: 8, b: 20 };
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;

  const xs = pts.map((_, i) => pad.l + (i / (pts.length - 1)) * iw);
  const ys = pts.map(p => pad.t + ih - (p.percent / maxPct) * ih);

  const polyline = xs.map((x, i) => `${x},${ys[i]}`).join(' ');
  const area = `${pad.l},${pad.t + ih} ` + xs.map((x, i) => `${x},${ys[i]}`).join(' ') + ` ${pad.l + iw},${pad.t + ih}`;

  const dateLabels = [pts[0], pts[pts.length - 1]].map((p, i) => {
    const x = i === 0 ? pad.l : pad.l + iw;
    return `<text x="${x}" y="${h - 4}" text-anchor="${i === 0 ? 'start' : 'end'}" fill="var(--t3)" font-size="9">${new Date(p.created_at).toLocaleDateString('fr-FR', {day:'2-digit',month:'2-digit'})}</text>`;
  }).join('');

  return `
    <div class="goal-chart-wrap">
      <div class="goal-chart-label">Progression</div>
      <svg viewBox="0 0 ${w} ${h}" class="goal-chart">
        <polygon points="${area}" fill="rgba(107,184,224,0.12)"/>
        <polyline points="${polyline}" fill="none" stroke="var(--ice2)" stroke-width="2" stroke-linejoin="round"/>
        ${pts.map((p, i) => `<circle cx="${xs[i]}" cy="${ys[i]}" r="3" fill="var(--ice2)"><title>${p.percent}% — ${new Date(p.created_at).toLocaleDateString('fr-FR')}</title></circle>`).join('')}
        ${dateLabels}
        <text x="${pad.l}" y="${pad.t + 9}" fill="var(--t3)" font-size="9">100%</text>
        <text x="${pad.l}" y="${pad.t + ih}" fill="var(--t3)" font-size="9">0%</text>
      </svg>
    </div>`;
}

function setGoalFilter(f) {
  _goalFilter = f;
  renderGoalDetail();
}

async function toggleCard(cardId, variant, obtained) {
  if (!_currentGoal) return;
  await fetch(`/api/goals/${_currentGoal.id}/cards/${encodeURIComponent(cardId)}`, {
    method: 'PATCH', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ obtained, variant })
  }).then(r => r.json()).catch(() => {});
  const card = _goalCards.find(c => c.card_id === cardId && (c.variant || 'Normal') === variant);
  if (card) { card.obtained = obtained; card.obtained_at = obtained ? Date.now() : null; }
  // Carte obtenue : proposer de l'ajouter à Mon stock (prix d'achat à compléter là-bas)
  _goalStockOffer = obtained && card ? { id: card.id, name: card.card_name } : null;
  const total = _goalCards.length;
  const obt = _goalCards.filter(c => c.obtained).length;
  _goalSnapshots.push({ percent: Math.round(obt/total*100), obtained: obt, total, created_at: Date.now() });
  renderGoalDetail();
  _goalDeals = null;                 // la liste des cartes manquantes a changé
  loadGoalPrices(_currentGoal.id);   // total « reste à acheter » recalculé
}

async function removeCardFromGoal(cardId, variant) {
  if (!_currentGoal) return;
  await fetch(`/api/goals/${_currentGoal.id}/cards/${encodeURIComponent(cardId)}`, {
    method: 'DELETE', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ variant })
  }).then(r => r.json()).catch(() => {});
  _goalCards = _goalCards.filter(c => !(c.card_id === cardId && (c.variant || 'Normal') === variant));
  renderGoalDetail();
}

async function deleteGoal(id) {
  if (!await confirmModal('Supprimer cet objectif et toutes ses cartes ?', { okLabel: 'Supprimer', danger: true })) return;
  const res = await fetch(`/api/goals/${id}`, { method: 'DELETE', credentials: 'include' }).then(r => r.json()).catch(() => ({ success: false }));
  if (res.success) { _currentGoal = null; _goalCards = []; loadGoals(); }
  else toast('⚠ Erreur lors de la suppression');
}

// ── PANNEAU AJOUT DE CARTES ────────────────────────────────────────────────────

function showAddCardsPanel() {
  _goalSearchResults = [];
  const el = document.getElementById('goalsContent');
  if (!el) return;
  el.innerHTML = `
    <div class="goals-header">
      <button class="btn-ghost" onclick="openGoal(${_currentGoal.id})">← Retour</button>
    </div>
    <h2 class="goals-title">Ajouter des cartes — ${escHtml(_currentGoal.name)}</h2>
    <div class="goal-search-row">
      <input type="text" id="goalCardSearch" placeholder="Rechercher un Pokémon, ex: Feunard, Dracaufeu…" onkeydown="if(event.key==='Enter')searchGoalCards()">
      <button class="btn-primary" onclick="searchGoalCards()">Rechercher</button>
    </div>
    <div class="goal-search-status-row">
      <div id="goalSearchStatus" style="color:var(--t3);font-size:12px"></div>
      <button class="btn-primary" id="goalAddAllBtn" onclick="addAllSearchResults()" style="display:none">Tout ajouter (recherche entière)</button>
    </div>
    <div id="goalSearchResults" class="goal-search-results"></div>`;
  document.getElementById('goalCardSearch').focus();
}

let _frEnMap = null;
let _tcgKey = null;

async function getFrEnMap() {
  if (_frEnMap) return _frEnMap;
  try { _frEnMap = await fetch('/js/pokemon-fr-en.json').then(r => r.json()); }
  catch { _frEnMap = {}; }
  return _frEnMap;
}

async function getTcgKey() {
  if (_tcgKey !== null) return _tcgKey;
  try { _tcgKey = await fetch('/api/goals/tcg-key', { credentials: 'include' }).then(r => r.json()).then(d => d.key || ''); }
  catch { _tcgKey = ''; }
  return _tcgKey;
}

// ── Recherche de cartes : TCGdex FR, complété par TCGdex EN pour les séries
// jamais sorties en France (ex: Gym Heroes/Challenge, Legendary Collection —
// absentes du catalogue /fr) — même logique que PokeCardex : français par
// défaut, mais rien n'est exclu faute de traduction. ─────────────────────────
const GOALS_FRSETS_CACHE_KEY = 'pb-tcgdex-frsets-cache';
const GOALS_FRSETS_CACHE_TTL = 24 * 60 * 60 * 1000; // 24h — la liste des sets change rarement
let _frSetIdsPromise = null;

async function getFrSetIds() {
  if (_frSetIdsPromise) return _frSetIdsPromise;
  _frSetIdsPromise = (async () => {
    try {
      const cached = JSON.parse(localStorage.getItem(GOALS_FRSETS_CACHE_KEY) || 'null');
      if (cached && Date.now() - cached.fetchedAt < GOALS_FRSETS_CACHE_TTL) return new Set(cached.ids);
    } catch {}
    let ids = [];
    try { ids = (await fetch('https://api.tcgdex.net/v2/fr/sets').then(r => r.json())).map(s => s.id); }
    catch {}
    try { localStorage.setItem(GOALS_FRSETS_CACHE_KEY, JSON.stringify({ ids, fetchedAt: Date.now() })); } catch {}
    return new Set(ids);
  })();
  return _frSetIdsPromise;
}

// Les résultats de recherche TCGdex ne donnent que {id, localId, name} — l'id
// complet est toujours "{idDuSet}-{localId}", donc on déduit le set sans appel
// réseau supplémentaire par carte (essentiel avec 100+ résultats par recherche).
function tcgdexSetIdFromCardId(cardId, localId) {
  const suffix = '-' + localId;
  return cardId.endsWith(suffix) ? cardId.slice(0, -suffix.length) : cardId;
}

// Pokémon TCG Pocket (jeu mobile, pas de vraies cartes papier) — série à part
// ("tcgp") avec des ids de set courts et non-descriptifs (A1, A2, B1…) qu'on
// exclut explicitement des résultats de recherche des objectifs.
let _tcgPocketSetIdsPromise = null;
async function getTcgPocketSetIds() {
  if (_tcgPocketSetIdsPromise) return _tcgPocketSetIdsPromise;
  _tcgPocketSetIdsPromise = (async () => {
    const cacheKey = 'pb-tcgdex-tcgpsets-cache';
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
      if (cached && Date.now() - cached.fetchedAt < GOALS_FRSETS_CACHE_TTL) return new Set(cached.ids);
    } catch {}
    let ids = [];
    try { ids = (await fetch('https://api.tcgdex.net/v2/en/series/tcgp').then(r => r.json())).sets.map(s => s.id); }
    catch {}
    try { localStorage.setItem(cacheKey, JSON.stringify({ ids, fetchedAt: Date.now() })); } catch {}
    return new Set(ids);
  })();
  return _tcgPocketSetIdsPromise;
}

async function searchGoalCards() {
  const q = document.getElementById('goalCardSearch').value.trim();
  if (!q) return;
  const statusEl = document.getElementById('goalSearchStatus');
  const resultsEl = document.getElementById('goalSearchResults');
  statusEl.textContent = 'Recherche en cours…';
  resultsEl.innerHTML = '';

  const [map, frSetIds, tcgPocketSetIds] = await Promise.all([getFrEnMap(), getFrSetIds(), getTcgPocketSetIds()]);
  const enQuery = map[q.toLowerCase().trim()] || q;
  const MAX_CARDS = 300; // filet de sécurité pour les Pokémon très réimprimés (Pikachu, Eevee…)
  const MAX_SETS = 80;   // idem, côté nombre de sets dont on va chercher le détail

  async function searchLocale(locale, name, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const data = await fetch(`https://api.tcgdex.net/v2/${locale}/cards?name=${encodeURIComponent(name)}`, { signal: controller.signal }).then(r => r.json());
      return Array.isArray(data) ? data : [];
    } finally { clearTimeout(timer); }
  }

  let frHits, enHits;
  try {
    try {
      [frHits, enHits] = await Promise.all([searchLocale('fr', q, 20000), searchLocale('en', enQuery, 20000)]);
    } catch {
      statusEl.textContent = 'Recherche lente, nouvel essai…';
      [frHits, enHits] = await Promise.all([searchLocale('fr', q, 30000), searchLocale('en', enQuery, 30000)]);
    }
  } catch(e) {
    statusEl.textContent = `⚠ TCGdex met trop de temps à répondre pour "${q}" — réessaie dans quelques instants.`;
    return;
  }

  // Pokémon TCG Pocket (jeu mobile) exclu d'office — pas des vraies cartes.
  frHits = frHits.filter(c => !tcgPocketSetIds.has(tcgdexSetIdFromCardId(c.id, c.localId)));
  enHits = enHits.filter(c => !tcgPocketSetIds.has(tcgdexSetIdFromCardId(c.id, c.localId)));

  // On ne garde les résultats EN que pour les sets absents du catalogue FR —
  // sinon on doublonnerait les cartes déjà couvertes par la recherche FR.
  const frHitSetIds = new Set(frHits.map(c => tcgdexSetIdFromCardId(c.id, c.localId)));
  const enOnlyHits = enHits.filter(c => {
    const setId = tcgdexSetIdFromCardId(c.id, c.localId);
    return !frSetIds.has(setId) && !frHitSetIds.has(setId);
  });

  let hits = [...frHits.map(c => ({ ...c, locale: 'fr' })), ...enOnlyHits.map(c => ({ ...c, locale: 'en' }))].slice(0, MAX_CARDS);

  // Regroupe par set pour ne récupérer nom/date de sortie qu'une fois par set
  // plutôt qu'une fois par carte (économise beaucoup de requêtes).
  const setKeys = new Map();
  for (const c of hits) {
    const setId = tcgdexSetIdFromCardId(c.id, c.localId);
    setKeys.set(`${c.locale}:${setId}`, { locale: c.locale, setId });
  }
  const setKeyList = Array.from(setKeys.values()).slice(0, MAX_SETS);
  if (setKeyList.length) statusEl.textContent = `Récupération des sets… (${setKeyList.length} set${setKeyList.length > 1 ? 's' : ''})`;

  const setDataMap = new Map();
  await Promise.all(setKeyList.map(async ({ locale, setId }) => {
    try {
      const set = await fetch(`https://api.tcgdex.net/v2/${locale}/sets/${setId}`).then(r => r.json());
      setDataMap.set(`${locale}:${setId}`, { name: set.name || setId, releaseDate: set.releaseDate || '' });
    } catch {}
  }));

  // Détail complet par carte — c'est la seule façon de connaître les variantes
  // réelles (holo, reverse, 1ère édition…) : ni la recherche par nom ni le set
  // en bloc ne les donnent. Chaque variante devient sa propre vignette dans la
  // grille, pour que rien ne soit caché derrière un clic supplémentaire.
  if (hits.length) statusEl.textContent = `Récupération des variantes… (${hits.length} carte${hits.length > 1 ? 's' : ''})`;
  const details = await Promise.all(hits.map(async c => {
    try { return await fetch(`https://api.tcgdex.net/v2/${c.locale}/cards/${c.id}`).then(r => r.json()); }
    catch { return null; }
  }));

  const cards = [];
  hits.forEach((c, i) => {
    const setId = tcgdexSetIdFromCardId(c.id, c.localId);
    const setData = setDataMap.get(`${c.locale}:${setId}`);
    if (!setData) return; // set hors limite (MAX_SETS) ou échec réseau — carte ignorée proprement
    const detail = details[i];
    const image = detail?.image ? detail.image + '/low.webp' : '';
    const flags = detail?.variants || {};
    let variants = Object.entries(TCGDEX_VARIANT_LABELS).filter(([key]) => flags[key]).map(([, label]) => label);
    if (!variants.length) variants = ['Normal']; // filet de sécurité si le détail échoue/ne connaît aucune variante
    const series = setData.name + (c.locale === 'en' ? ' (EN — jamais sortie en FR)' : '');
    // TCGdex renvoie certains noms avec des tirets comme séparateur interne
    // (ex: "Méga-Darkrai-ex") au lieu d'espaces — pas la vraie orthographe.
    const name = (c.name || '').replace(/-/g, ' ');
    for (const variant of variants) {
      cards.push({ id: c.id, variant, name, number: c.localId, series, image, releaseDate: setData.releaseDate });
    }
  });

  // TCGdex ne trie pas les résultats de recherche — tri par date de sortie
  // décroissante (sets les plus récents d'abord), comme avant.
  cards.sort((a, b) => (b.releaseDate || '').localeCompare(a.releaseDate || ''));

  _goalSearchResults = cards;
  const transNote = enQuery.toLowerCase() !== q.toLowerCase() ? ` · <strong>${escHtml(enQuery)}</strong> (EN)` : '';
  statusEl.innerHTML = `${_goalSearchResults.length} carte(s) trouvée(s)${transNote}`;
  const addAllBtn = document.getElementById('goalAddAllBtn');
  if (addAllBtn) addAllBtn.style.display = _goalSearchResults.length ? '' : 'none';
  if (!_goalSearchResults.length) { resultsEl.innerHTML = '<div class="goals-empty" style="padding:30px">Aucun résultat</div>'; return; }

  // Map (pas un objet plain) : les clés numériques comme "151" seraient sinon
  // réordonnées en premier par le moteur JS, cassant le tri par date de sortie.
  const grouped = new Map();
  for (const c of _goalSearchResults) {
    if (!grouped.has(c.series)) grouped.set(c.series, []);
    grouped.get(c.series).push(c);
  }

  // Clé composite id+variante : plusieurs vignettes peuvent partager le même
  // id de carte TCGdex (une par variante réelle), donc "déjà ajoutée" et l'id
  // du DOM doivent distinguer les deux, pas juste le card_id.
  const addedKeys = new Set(_goalCards.map(gc => gc.card_id + '::' + (gc.variant || 'Normal')));

  resultsEl.innerHTML = Array.from(grouped.entries()).map(([series, cards]) => `
    <div class="goal-search-divider">
      <span>${escHtml(series)}</span>
      <button class="goal-select-all-btn" onclick="selectAllInSeries(${jsArg(series)})">Tout ajouter</button>
    </div>
    ${cards.map(c => {
      const domKey = c.id + '__' + c.variant.replace(/[^a-zA-Z0-9]/g, '');
      const already = addedKeys.has(c.id + '::' + c.variant);
      return `
        <div class="goal-search-card ${already ? 'already-added' : ''}" id="gsc-${escHtml(domKey)}"
          title="${escHtml(c.name)} ${c.number ? '#'+escHtml(c.number) : ''} · ${escHtml(c.variant)}${already ? ' — déjà ajoutée' : ' — clique pour ajouter'}"
          onclick="${already ? '' : `quickAddCardVariant(${jsArg(c.id)},${jsArg(c.variant)})`}">
          ${c.image ? `<img src="${escHtml(c.image)}" alt="${escHtml(c.name)}" loading="lazy">` : '<div class="goal-card-no-img">?</div>'}
          ${c.variant !== 'Normal' ? `<div class="goal-search-card-variant">${escHtml(c.variant)}</div>` : ''}
        </div>`;
    }).join('')}`).join('');
}

// Correspondance drapeaux TCGdex → libellés affichés (compatibles avec
// VARIANT_SHORT utilisé pour l'affichage des cartes déjà ajoutées).
const TCGDEX_VARIANT_LABELS = {
  normal: 'Normal', holo: 'Holo', reverse: 'Reverse Holo',
  firstEdition: '1st Edition', wPromo: 'Promo W',
};

// Ajout direct d'une vignette précise (id + variante) — plus besoin de re-vérifier
// les variantes au clic, chaque vignette de la grille EST déjà une variante précise.
async function quickAddCardVariant(cardId, variant) {
  if (!_currentGoal) return;
  const base = _goalSearchResults.find(c => c.id === cardId && c.variant === variant);
  if (!base) return;
  const domKey = cardId + '__' + variant.replace(/[^a-zA-Z0-9]/g, '');
  const cardEl = document.getElementById('gsc-' + domKey);
  const res = await fetch(`/api/goals/${_currentGoal.id}/cards`, {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cards: [base] })
  }).then(r => r.json()).catch(() => ({ success: false }));
  if (res.success) {
    _goalCards.push({ card_id: base.id, variant: base.variant, obtained: 0 });
    if (cardEl) {
      cardEl.classList.add('already-added');
      cardEl.onclick = null;
      cardEl.title = `${base.name}${base.number ? ' #' + base.number : ''} · ${base.variant} — déjà ajoutée`;
    }
    toast(`✓ ${base.name} (${base.variant}) ajoutée`);
  } else {
    toast('⚠ ' + (res.error || 'Erreur'));
  }
}

// Ajoute en une requête un lot de vignettes (chacune avec sa propre variante),
// et met à jour l'UI en conséquence.
async function addCardsBulk(toAdd) {
  if (!_currentGoal || !toAdd.length) return;
  const res = await fetch(`/api/goals/${_currentGoal.id}/cards`, {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cards: toAdd })
  }).then(r => r.json()).catch(() => ({ success: false }));
  if (res.success) {
    toAdd.forEach(c => {
      _goalCards.push({ card_id: c.id, variant: c.variant, obtained: 0 });
      const domKey = c.id + '__' + c.variant.replace(/[^a-zA-Z0-9]/g, '');
      const cardEl = document.getElementById('gsc-' + domKey);
      if (cardEl) { cardEl.classList.add('already-added'); cardEl.onclick = null; }
    });
    toast(`✓ ${res.added} carte(s) ajoutée(s)`);
  } else {
    toast('⚠ ' + (res.error || 'Erreur'));
  }
}

// Ajoute d'un coup toutes les vignettes non déjà présentes d'une série (toutes variantes confondues)
async function selectAllInSeries(series) {
  const addedKeys = new Set(_goalCards.map(gc => gc.card_id + '::' + (gc.variant || 'Normal')));
  const toAdd = _goalSearchResults.filter(c => c.series === series && !addedKeys.has(c.id + '::' + c.variant));
  await addCardsBulk(toAdd);
}

// Ajoute d'un coup toutes les vignettes de la recherche entière (toutes séries et variantes confondues)
async function addAllSearchResults() {
  const addedKeys = new Set(_goalCards.map(gc => gc.card_id + '::' + (gc.variant || 'Normal')));
  const toAdd = _goalSearchResults.filter(c => !addedKeys.has(c.id + '::' + c.variant));
  await addCardsBulk(toAdd);
}

// Alertes Vinted reliées à la cote pour les 10 cartes manquantes les moins chères
async function goalVintedWatches() {
  if (!_currentGoal) return;
  if (!await confirmModal('Créer une alerte Vinted (prix max à 80 % de la cote) pour les 10 cartes manquantes les moins chères (cote de 3 € ou plus) ? Les cartes déjà surveillées sont ignorées.', { okLabel: 'Créer les alertes' })) return;
  const r = await fetch(`/api/goals/${_currentGoal.id}/vinted-watches`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pct: 80, n: 10 }) })
    .then(r => r.json()).catch(() => ({}));
  const n = r.created?.length || 0;
  if (n) toast(`✓ ${n} alerte${n > 1 ? 's' : ''} Vinted créée${n > 1 ? 's' : ''}${r.skipped ? `, ${r.skipped} déjà surveillée${r.skipped > 1 ? 's' : ''}` : ''}${r.error ? ' · ' + r.error : ''}`);
  else toast(r.error || (r.skipped ? 'Ces cartes sont déjà surveillées' : 'Aucune carte manquante avec une cote'), r.error ? 'err' : undefined);
}

let _goalStockOffer = null;
async function goalAddToStock() {
  const o = _goalStockOffer;
  if (!o) return;
  _goalStockOffer = null;
  renderGoalDetail();
  const r = await fetch('/api/stock', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ goalCardId: o.id }) })
    .then(r => r.json()).catch(() => ({}));
  toast(r.success ? '✓ Ajoutée à Mon stock (prix d\'achat à compléter dans Mon stock)' : (r.error || 'Erreur'), r.success ? undefined : 'err');
}
