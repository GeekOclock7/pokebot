/* ── VENTES DÉTECTÉES (Veille, 20 oct. 2026) ──
   Fil des ventes repérées par le Pi (eBay API, Vinted) et annonces suivies.
   Tout est paginé côté serveur (50 lignes) : /api/detected/{stats,sales,listings}. */
const _det = { view: 'sales', page: 0, q: '', source: '', status: '', type: '', sort: 'recent' };
let _detTimer = null;

function detFmtPrice(p) { return p != null ? Number(p).toFixed(2).replace('.', ',') + ' €' : '—'; }
function detFmtDate(ms) {
  if (!ms) return '—';
  const d = new Date(ms);
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}
function detEndsIn(ms) {
  if (!ms) return '';
  const s = (ms - Date.now()) / 1000;
  if (s <= 0) return 'terminée';
  if (s < 3600) return `fin dans ${Math.round(s / 60)} min`;
  if (s < 86400) return `fin dans ${Math.round(s / 3600)} h`;
  return `fin dans ${Math.round(s / 86400)} j`;
}
const DET_SOURCE = { ebay: 'eBay', vinted: 'Vinted' };

async function loadDetectedTab() {
  const el = document.getElementById('detectedContent');
  if (!el) return;
  el.innerHTML = `
    <div class="det-stats" id="detStats"><div class="no-res">Chargement…</div></div>
    <div class="det-toolbar">
      <div class="det-seg" role="tablist">
        <button class="det-seg-btn ${_det.view === 'sales' ? 'active' : ''}" onclick="detSetView('sales')">Ventes</button>
        <button class="det-seg-btn ${_det.view === 'listings' ? 'active' : ''}" onclick="detSetView('listings')">Annonces suivies</button>
      </div>
      <input type="text" id="detQ" placeholder="Carte, numéro ou série…" value="${escHtml(_det.q)}" oninput="detSearch(this.value)">
      <select id="detSource" onchange="detSet('source', this.value)">
        <option value="">eBay + Vinted</option><option value="ebay">eBay</option><option value="vinted">Vinted</option>
      </select>
      <select id="detStatus" onchange="detSet('status', this.value)" ${_det.view === 'sales' ? '' : 'hidden'}>
        <option value="">Retenues + écartées</option><option value="sold">Retenues</option><option value="rejected">Écartées</option>
      </select>
      <select id="detType" onchange="detSet('type', this.value)" ${_det.view === 'listings' ? '' : 'hidden'}>
        <option value="">Enchères + achat immédiat</option><option value="auction">Enchères</option><option value="fixed">Achat immédiat</option>
      </select>
      <select id="detSort" onchange="detSet('sort', this.value)" ${_det.view === 'listings' ? '' : 'hidden'}>
        <option value="recent">Plus récentes</option><option value="price_desc">Prix décroissant</option>
        <option value="price_asc">Prix croissant</option><option value="end_asc">Fin d'enchère la plus proche</option>
      </select>
    </div>
    <div id="detList"><div class="no-res">Chargement…</div></div>`;
  ['detSource', 'detStatus', 'detType', 'detSort'].forEach(id => {
    const s = document.getElementById(id);
    const key = { detSource: 'source', detStatus: 'status', detType: 'type', detSort: 'sort' }[id];
    if (s) s.value = _det[key];
  });
  detLoadStats();
  detLoadList();
}

async function detLoadStats() {
  const el = document.getElementById('detStats');
  if (!el) return;
  const d = await fetch('/api/detected/stats', { credentials: 'include' }).then(r => r.json()).catch(() => null);
  if (!d?.success) { el.innerHTML = ''; return; }
  const fmt = n => Number(n || 0).toLocaleString('fr-FR');
  el.innerHTML = `
    <div><strong>${fmt(d.salesToday)}</strong><span>ventes aujourd'hui</span></div>
    <div><strong>${fmt(d.salesWeek)}</strong><span>ventes sur 7 jours</span></div>
    <div><strong>${fmt(d.rejectedWeek)}</strong><span>écartées sur 7 jours</span></div>
    <div><strong>${fmt(d.active)}</strong><span>annonces suivies (${fmt(d.auctions)} enchères)</span></div>`;
}

function detSetView(v) { _det.view = v; _det.page = 0; loadDetectedTab(); }
function detSet(k, v) { _det[k] = v; _det.page = 0; detLoadList(); }
function detSearch(v) {
  clearTimeout(_detTimer);
  _detTimer = setTimeout(() => { _det.q = v.trim(); _det.page = 0; detLoadList(); }, 350);
}
function detGo(page) { _det.page = Math.max(0, page); detLoadList(); document.getElementById('detectedContent')?.scrollIntoView({ block: 'start' }); }

async function detLoadList() {
  const el = document.getElementById('detList');
  if (!el) return;
  el.style.opacity = '.55';
  const p = new URLSearchParams({ page: _det.page, q: _det.q, source: _det.source });
  if (_det.view === 'sales') p.set('status', _det.status); else { p.set('type', _det.type); p.set('sort', _det.sort); }
  const d = await fetch(`/api/detected/${_det.view}?${p}`, { credentials: 'include' }).then(r => r.json()).catch(() => null);
  el.style.opacity = '';
  if (!d?.success) { el.innerHTML = '<div class="no-res">Impossible de charger la liste</div>'; return; }
  if (!d.rows.length) { el.innerHTML = `<div class="no-res">${_det.q ? 'Aucun résultat pour cette recherche' : _det.view === 'sales' ? 'Aucune vente détectée pour l\'instant' : 'Aucune annonce suivie'}</div>`; return; }
  const pages = Math.max(1, Math.ceil(d.total / d.pageSize));
  const rows = d.rows.map(r => _det.view === 'sales' ? detSaleRow(r) : detListingRow(r)).join('');
  el.innerHTML = `
    <div class="det-count">${d.total.toLocaleString('fr-FR')} ${_det.view === 'sales' ? 'vente(s)' : 'annonce(s)'} · page ${d.page + 1} / ${pages}</div>
    <div class="listings-card det-list">${rows}</div>
    <div class="det-pager">
      <button class="btn-ghost" ${d.page <= 0 ? 'disabled' : ''} onclick="detGo(${d.page - 1})">← Précédente</button>
      <span>Page ${d.page + 1} / ${pages}</span>
      <button class="btn-ghost" ${d.page + 1 >= pages ? 'disabled' : ''} onclick="detGo(${d.page + 1})">Suivante →</button>
    </div>`;
}

function detThumb(r) {
  return r.image ? `<img class="l-thumb" src="${escHtml(typeof ebayThumb === 'function' && r.source === 'ebay' ? ebayThumb(r.image) : r.image)}" loading="lazy" alt="" onerror="this.style.visibility='hidden'">` : '<div class="l-thumb"></div>';
}
function detMeta(r, extra) {
  return [r.serie, r.variant && r.variant !== 'Normale' ? r.variant : '', DET_SOURCE[r.source] || r.source, extra].filter(Boolean).map(escHtml).join(' · ');
}
function detSaleRow(r) {
  const rejected = r.status === 'rejected';
  return `<div class="listing-row det-row ${rejected ? 'det-rejected' : ''}">
    ${detThumb(r)}
    <div class="l-info">
      <div class="l-title">${escHtml(r.card_name)} <span class="det-num">${escHtml(r.card_number || '')}</span></div>
      <div class="l-meta">${detMeta(r, detFmtDate(r.sold_at))}${rejected ? ` · <span class="det-reason">écartée : ${escHtml(r.reject_reason || '?')}</span>` : ''}${r.manual === 1 ? ` · <span class="det-manual" title="Écartée au départ (${escHtml(r.reject_reason || '?')}), comptée à la main">ajoutée à la main</span>` : r.manual === 2 ? ' · <span class="det-reason">écartée à la main</span>' : ''}</div>
      <div class="l-meta det-title" title="${escHtml(r.title || '')}">${escHtml(r.title || '')}</div>
    </div>
    <span class="l-price">${detFmtPrice(r.price)}</span>
    ${r.url ? `<a class="l-link" href="${escHtml(r.url)}" target="_blank" rel="noopener" title="Ouvrir l'annonce">↗</a>` : ''}
    ${r.manual === 2 ? `<button class="btn-ghost det-act" onclick="detAct('unexclude', ${r.id}, this, 'Vente de nouveau comptée')" title="Annuler l'écart manuel">Annuler</button>`
      : rejected ? `<button class="btn-ghost det-act" onclick="detInclude(${r.id}, this)" title="Compter quand même cette vente dans la cote">Inclure</button>`
      : r.manual ? `<button class="btn-ghost det-act" onclick="detUninclude(${r.id}, this)" title="Annuler l'inclusion manuelle">Retirer</button>`
      : `<button class="btn-ghost det-act" onclick="detAct('exclude', ${r.id}, this, 'Vente écartée de la cote')" title="Ne plus compter cette vente (gradée, autre langue…)">Écarter</button>`}
  </div>`;
}
async function detAct(action, id, btn, okMsg) {
  btn.disabled = true;
  const r = await fetch(`/api/detected/${id}/${action}`, { method: 'POST', credentials: 'include' }).then(x => x.json()).catch(() => null);
  if (r?.success) { toast('✓ ' + okMsg); detLoadList(); detLoadStats(); } else { toast(r?.error || 'Erreur', 'err'); btn.disabled = false; }
}
// Décision manuelle de l'admin : compter une vente écartée, ou annuler
async function detInclude(id, btn) {
  btn.disabled = true;
  const r = await fetch(`/api/detected/${id}/include`, { method: 'POST', credentials: 'include' }).then(x => x.json()).catch(() => null);
  if (r?.success) { toast('✓ Vente comptée dans la cote'); detLoadList(); detLoadStats(); } else { toast(r?.error || 'Erreur', 'err'); btn.disabled = false; }
}
async function detUninclude(id, btn) {
  btn.disabled = true;
  const r = await fetch(`/api/detected/${id}/uninclude`, { method: 'POST', credentials: 'include' }).then(x => x.json()).catch(() => null);
  if (r?.success) { toast('Vente de nouveau écartée'); detLoadList(); detLoadStats(); } else { toast(r?.error || 'Erreur', 'err'); btn.disabled = false; }
}
function detListingRow(r) {
  const auction = !!r.end_time;
  const extra = auction ? `enchère${r.bid_count ? ` · ${r.bid_count} offre${r.bid_count > 1 ? 's' : ''}` : ''} · ${detEndsIn(r.end_time)}` : 'achat immédiat';
  return `<div class="listing-row det-row">
    ${detThumb(r)}
    <div class="l-info">
      <div class="l-title">${escHtml(r.card_name)} <span class="det-num">${escHtml(r.card_number || '')}</span>${r.prio ? ' <span class="det-prio" title="Carte de ton Suivi, revue toutes les 12 h">Suivi</span>' : ''}</div>
      <div class="l-meta">${detMeta(r, extra)}</div>
      <div class="l-meta det-title" title="${escHtml(r.title || '')}">${escHtml(r.title || '')}</div>
    </div>
    <span class="l-price">${detFmtPrice(r.price)}</span>
    ${r.url ? `<a class="l-link" href="${escHtml(r.url)}" target="_blank" rel="noopener" title="Ouvrir l'annonce">↗</a>` : ''}
  </div>`;
}
