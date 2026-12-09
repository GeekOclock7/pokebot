/* ── FICHE.JS — fiche d'une carte (5 déc. 2026) ──
   Sortie de cotes.js pour être ouverte de partout (Cotes, Objectifs, Veille, Accueil) :
   openCardSheet(carte) avec une carte au format de /api/prices/* (name, number, setId, setName,
   price, variants, graded, indicative), ou openCardSheetBy(série, numéro, nom) qui la demande
   au serveur (/api/prices/card, cotes calculées d'avance). Rien n'est recherché sur eBay ni Vinted.
   Nouveau : liste des ventes retenues pour la cote, avec Retirer / Remettre (/api/sold/:id/exclude),
   comme dans l'Analyse. */

let _sheetCard = null;

async function openCardSheetBy(setId, number, name) {
  const q = new URLSearchParams({ set: setId || '', number: number || '', name: name || '' });
  const d = await fetch('/api/prices/card?' + q, { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  if (!d.success) { toast(d.error || 'Carte introuvable'); return; }
  openCardSheet(d.card);
}

// Fiche d'une carte : détail de la cote, variantes, gradées, courbe, et accès à l'Analyse
async function openCardSheet(c) {
  if (!c) return;
  _sheetCard = c;
  if (c.setId && typeof ctLoadImages === 'function' && !_ctImages[c.setId]) await ctLoadImages([c.setId]);
  document.getElementById('ctOverlay')?.remove();
  const line = (label, s) => `<tr><td>${escHtml(label)}</td><td class="ct-r"><b>${ctEur(s.median)}</b></td><td class="ct-r">${ctEur(s.min)} – ${ctEur(s.max)}</td><td class="ct-r">${s.count} · ${s.days} j${lowSalesHtml(s) ? `<br>${lowSalesHtml(s)}` : ''}${s.lastAt ? `<br><span class="ct-sub">dernière ${lastSaleText(s.lastAt)}</span>` : ''}</td><td style="color:${CONFIDENCE_COLOR[s.confidence] || 'var(--t2)'}">${escHtml(s.confidence || '')}</td></tr>`;
  const rows = [
    c.price ? line(c.holoSplit ? 'Holo (NM / M / E)' : 'Normale (NM / M / E)', c.price) : '',
    ...Object.entries(c.variants || {}).map(([k, v]) => line(k, v)),
    ...Object.entries(c.graded || {}).map(([k, v]) => line(k + ' (gradée)', v)),
  ].join('');
  const shown = ctShown(c);
  const ind = c.indicative
    ? `<div class="ct-sub" style="margin-top:8px">Indicatif d'après ${c.indicative.asks} annonces eBay en ligne : ${ctEur(c.indicative.value)} (prix médian des annonces ${ctEur(c.indicative.askMedian)}, corrigé de l'écart habituel entre annonce et vente). Ordre de grandeur seulement : ${window._ctIndicativeErr != null ? `en général juste à ${window._ctIndicativeErr} % près (bilan de la nuit)` : 'en général juste à 40-50 % près'}.</div>` : '';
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
        <div class="ct-modal-price">${shown ? (shown.kind !== 'ventes' ? '≈ ' : '') + ctEur(shown.value) : 'Pas de vente enregistrée'}</div>
        ${shown?.kind === 'doute' ? `<div class="ct-sub"><span class="ct-warn">Cote à vérifier</span> : ${c.price.count} vente${c.price.count > 1 ? 's' : ''} à ${ctEur(c.price.median)}, alors que les ${c.indicative.asks} annonces en ligne tournent autour de ${ctEur(c.indicative.askMedian)}. C'est souvent une vente d'une autre carte ou d'une autre version : regarde « Ventes retenues » plus bas et retire-la si besoin. En attendant, le prix affiché vient des annonces.</div>` : ''}
        ${shown?.kind === 'ventes' && lowSalesHtml(c.price) ? `<div class="ct-sub">${lowSalesHtml(c.price, true)}</div>` : ''}
        ${shown?.kind === 'ventes' && c.price?.offers ? `<div class="ct-sub">${offersText(c.price)}</div>` : ''}
        ${shown?.kind === 'indicatif' ? `<div class="ct-sub">Estimation indicative : aucune vente enregistrée, d'après les annonces en ligne</div>` : ''}
        ${c.price?.trend7 != null || c.price?.trend30 != null ? `<div class="ct-sub">Tendance : ${c.price.trend7 != null ? ctPct(c.price.trend7) + ' sur 7 j' : ''}${c.price.trend7 != null && c.price.trend30 != null ? ' · ' : ''}${c.price.trend30 != null ? ctPct(c.price.trend30) + ' sur 30 j' : ''}</div>` : ''}
        <button class="btn-primary" style="margin-top:12px" onclick="sheetAnalyse(_sheetCard)">Lancer une analyse</button>
        <div class="ct-sub" style="margin-top:4px">Annonces eBay et Vinted en cours, CardMarket</div>
        ${shown && c.setId ? `<div class="sheet-vw">
          <select id="sheetVwVariant" aria-label="Version">${['Normale', ...Object.keys(c.variants || {}).filter(k => k !== 'Abîmées')].map(v => `<option value="${escHtml(v)}">${escHtml(v === 'Normale' && c.holoSplit ? 'Holo' : v)}</option>`).join('')}</select>
          <select id="sheetVwPct" aria-label="Prix max">${[60, 70, 80, 90].map(p => `<option value="${p}"${p === 80 ? ' selected' : ''}>${p} % de la cote</option>`).join('')}</select>
          <button class="btn-ghost" onclick="sheetVintedWatch()">Alerte Vinted</button>
        </div>` : ''}
        ${c.setId ? `<div class="sheet-actions">
          <button class="btn-ghost" onclick="sheetTrack()">Suivre la cote</button>
          <button class="btn-ghost" onclick="sheetAddStock()">Ajouter au stock</button>
          <button class="btn-ghost" onclick="sheetGoalPicker()">Ajouter à un objectif</button>
        </div><div id="sheetGoalPick"></div>` : ''}
        <div class="ct-sub" id="sheetLiquidity" style="margin-top:8px"></div>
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
    <div class="ct-listings-head" style="margin-top:18px">
      <div class="ct-modal-sec">Ventes retenues pour la cote (90 j)</div>
    </div>
    <div class="ct-sub" style="margin-bottom:6px">Une vente qui n'est pas cette carte (autre série, autre variante, lot) : « Retirer » la sort de la cote, « Remettre » l'y replace.</div>
    <div id="sheetSales"><div class="no-res">Chargement…</div></div>
  </div>`;
  document.body.appendChild(ov);
  if (typeof loadCoteCharts === 'function') loadCoteCharts(ov);
  ctLoadListings(c);
  sheetLoadSales(c);
  sheetLoadLiquidity(c);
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


// Ventes derrière la cote (90 j), avec Retirer / Remettre
let _sheetSales = { key: '', list: [] };
async function sheetLoadSales(c) {
  const key = c.name + '|' + c.number;
  _sheetSales = { key, list: [] };
  const d = await fetch(`/api/cote/sales?name=${encodeURIComponent(c.name)}&number=${encodeURIComponent(c.number)}`, { credentials: 'include' })
    .then(r => r.json()).catch(() => ({ success: false }));
  if (_sheetSales.key !== key) return;
  const box = document.getElementById('sheetSales');
  if (!box) return;
  if (!d.success) { box.innerHTML = '<div class="no-res">Impossible de charger les ventes</div>'; return; }
  _sheetSales.list = d.sales || [];
  sheetRenderSales();
}
function sheetRenderSales() {
  const box = document.getElementById('sheetSales');
  if (!box) return;
  const list = _sheetSales.list;
  if (!list.length) { box.innerHTML = '<div class="no-res">Aucune vente enregistrée sur 90 jours</div>'; return; }
  const src = s => s.source === 'vinted' ? 'Vinted' : s.source === 'ebay-enchere' ? 'eBay enchère' : s.source === 'ebay-achat' ? 'eBay achat immédiat' : 'eBay';
  box.innerHTML = '<div class="ct-listings">' + list.map((s, i) => {
    const href = s.link ? (s.source === 'vinted' ? s.link : (typeof ebayItemLink === 'function' ? ebayItemLink(s.link) : s.link)) : '';
    const date = s.at ? new Date(s.at).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) : (s.sold_date || '');
    return `<div class="ct-listing${s.excluded ? ' sheet-sale-off' : ''}">
      ${s.img ? `<img src="${escHtml(typeof ebayThumb === 'function' ? ebayThumb(s.img) : s.img)}" loading="lazy" alt="">` : '<div class="ct-listing-noimg"></div>'}
      <div class="ct-listing-main">
        <div class="ct-listing-title" title="${escHtml(s.title || '')}">${href ? `<a href="${escHtml(href)}" target="_blank" rel="noopener">${escHtml(s.title || '')}</a>` : escHtml(s.title || '')}</div>
        <div class="ct-sub">${src(s)} · vendue le ${escHtml(date)}${s.condition ? ' · ' + escHtml(s.condition) : ''}${s.excluded ? ' · <b>retirée de la cote</b>' : ''}</div>
      </div>
      <b class="ct-listing-price">${ctEur(s.price)}</b>
      <button class="btn-ghost" onclick="sheetToggleSale(${i})">${s.excluded ? 'Remettre' : 'Retirer'}</button>
    </div>`;
  }).join('') + '</div>';
}
async function sheetToggleSale(i) {
  const s = _sheetSales.list[i];
  if (!s) return;
  const excluded = !s.excluded;
  const d = await fetch(`/api/sold/${s.id}/exclude`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ excluded }) })
    .then(r => r.json()).catch(() => ({}));
  if (!d.success) { toast('Échec, réessaie'); return; }
  s.excluded = excluded ? 1 : 0;
  sheetRenderSales();
  // Cote recalculée tout de suite (même calcul que le serveur) : en-tête de la fiche mis à jour
  const c = _sheetCard;
  if (c && c.setId) {
    const r = await fetch(`/api/prices/card?set=${encodeURIComponent(c.setId)}&number=${encodeURIComponent(c.number)}&live=1`, { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
    if (r.success && document.getElementById('ctOverlay')) await openCardSheet(r.card);
  }
}
// Remplit la recherche avec la carte et lance l'analyse habituelle
function sheetAnalyse(c) {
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

// Alerte Vinted reliée à la cote (prix max = X % de la cote, recalculé chaque nuit)
async function sheetVintedWatch() {
  const c = _sheetCard;
  if (!c) return;
  const variant = document.getElementById('sheetVwVariant')?.value || 'Normale';
  const cotePct = document.getElementById('sheetVwPct')?.value || 80;
  const src = ctImageFor(c.setId, c.number);
  const r = await fetch('/api/vinted-watches', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cardName: c.name, cardNumber: c.number, coteSet: c.setId, variant, cotePct, referenceImage: src ? src.replace('/low.webp', '/high.webp') : null }) })
    .then(r => r.json()).catch(() => ({}));
  if (r.success) toast(`✓ Alerte Vinted créée : sous ${ctEur(r.maxPrice)}${r.kind === 'indicatif' ? ' (cote indicative)' : ''}`);
  else toast(r.error || 'Erreur', 'err');
}

// Liquidité : ventes sur 30 / 90 j et délai médian mise en ligne → vente (annonces suivies)
async function sheetLoadLiquidity(c) {
  const d = await fetch(`/api/prices/liquidity?name=${encodeURIComponent(c.name)}&number=${encodeURIComponent(c.number)}`, { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  const el = document.getElementById('sheetLiquidity');
  if (!el || _sheetCard !== c || !d.success) return;
  const parts = [`${d.sales30} vente${d.sales30 > 1 ? 's' : ''} sur 30 j, ${d.sales90} sur 90 j (toutes versions et gradées comprises)`];
  if (d.sellDays != null) parts.push(`une annonce suivie part en ${String(d.sellDays).replace('.', ',')} j en médiane (${d.sellDaysCount} annonce${d.sellDaysCount > 1 ? 's' : ''} vendue${d.sellDaysCount > 1 ? 's' : ''}, au moins ce délai)`);
  el.textContent = 'Liquidité : ' + parts.join(' · ');
}
function sheetVariant() { return document.getElementById('sheetVwVariant')?.value || 'Normale'; }
async function sheetTrack() {
  const c = _sheetCard; if (!c) return;
  const r = await fetch('/api/tracking', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cardName: c.name, cardNumber: c.number, variant: sheetVariant() }) }).then(r => r.json()).catch(() => ({}));
  toast(r.success ? '✓ Carte suivie (Veille > Cartes suivies)' : (r.error || 'Erreur'), r.success ? undefined : 'err');
}
async function sheetAddStock() {
  const c = _sheetCard; if (!c) return;
  const r = await fetch('/api/stock', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ setId: c.setId, number: c.number, variant: sheetVariant() }) }).then(r => r.json()).catch(() => ({}));
  if (r.success) { toast('✓ Ajoutée à Mon stock (prix d\'achat à compléter)'); if (typeof _stock !== 'undefined') _stock.totals = null; }
  else toast(r.error || 'Erreur', 'err');
}
async function sheetGoalPicker() {
  const el = document.getElementById('sheetGoalPick');
  if (!el) return;
  if (el.innerHTML) { el.innerHTML = ''; return; }
  const d = await fetch('/api/goals', { credentials: 'include' }).then(r => r.json()).catch(() => ({ goals: [] }));
  const goals = d.goals || [];
  el.innerHTML = goals.length ? `<div class="sheet-actions"><select id="sheetGoalSel">${goals.map(g => `<option value="${g.id}">${escHtml(g.name)}</option>`).join('')}</select>
    <button class="btn-primary" onclick="sheetAddGoal()">Ajouter</button></div>` : '<div class="ct-sub">Aucun objectif : crée-en un dans Mes cartes > Objectifs.</div>';
}
async function sheetAddGoal() {
  const c = _sheetCard; if (!c) return;
  const gid = document.getElementById('sheetGoalSel')?.value;
  const v = sheetVariant();
  const local = String(c.number).split('/')[0];
  const variant = v === 'Reverse' ? 'Reverse' : v === '1re édition' ? '1st Edition' : 'Normal';
  const img = ctImageFor(c.setId, c.number);
  const r = await fetch(`/api/goals/${gid}/cards`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cards: [{ id: `${c.setId}-${local}`, name: c.name, number: c.number, series: c.setName || '', image: img ? img.replace('/low.webp', '/high.webp') : '', variant }] }) })
    .then(r => r.json()).catch(() => ({}));
  if (r.success && r.added) { toast('✓ Ajoutée à l\'objectif'); document.getElementById('sheetGoalPick').innerHTML = ''; }
  else toast(r.success ? 'Déjà dans cet objectif' : (r.error || 'Erreur'), r.success ? undefined : 'err');
}
