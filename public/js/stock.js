/* ── STOCK.JS — Mes cartes > « Mon stock » (5 déc. 2026, remplace Mes tableaux) ──
   Achats, ventes et bénéfice : chaque ligne est une carte du catalogue (ou saisie libre) avec
   variante, état, quantité, prix et date d'achat, et un statut En collection / En vente / Vendue.
   Valeur à la cote lue dans les cotes calculées d'avance (/api/stock) ; une carte sans cote est
   comptée à part (ou à sa valeur saisie à la main), jamais mêlée au total. Export CSV.
   Frais de vente à 0 par défaut (Vinted, et eBay.fr pour un particulier depuis sept. 2026). */

let _stock = { items: [], totals: null, loading: false };
let _stockFilter = 'held';           // held = en collection + en vente ; collection ; vente ; vendue ; all
let _stockQ = '';
let _stockAdd = null;                // { q, results, card } : formulaire d'ajout ouvert
let _stockEdit = null;               // id de la ligne en cours de modification
let _stockSell = null;               // id de la ligne en cours de vente
const STOCK_VARIANTS = ['Normale', 'Reverse', 'Reverse Poké Ball', 'Reverse Master Ball', 'Holo Cosmos', 'Tampon', '1re édition', 'Non holo'];
const STOCK_STATUS_LABEL = { collection: 'En collection', vente: 'En vente', vendue: 'Vendue' };
const stEur = x => x == null ? '—' : Number(x).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const stSigned = x => x == null ? '—' : `<span class="${x > 0 ? 'acc-up' : x < 0 ? 'acc-dn' : ''}">${x > 0 ? '+' : x < 0 ? '−' : ''}${stEur(Math.abs(x))}</span>`;
const stDate = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '';
const stToday = () => new Date().toISOString().slice(0, 10);

async function loadStockTab() {
  const el = document.getElementById('stockContent');
  if (!el || _stock.loading) return;
  _stock.loading = true;
  if (!_stock.totals) el.innerHTML = '<div class="no-res">Chargement…</div>';
  const d = await fetch('/api/stock', { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  _stock.loading = false;
  if (!d.success) { el.innerHTML = '<div class="no-res">Impossible de charger le stock</div>'; return; }
  _stock = { items: d.items, totals: d.totals, loading: false };
  const setIds = [...new Set(d.items.map(i => i.setId).filter(Boolean))];
  if (setIds.length && typeof ctLoadImages === 'function') await ctLoadImages(setIds.filter(s => !_ctImages[s])).catch(() => {});
  renderStockTab();
}
async function stockApi(method, url, body) {
  return fetch(url, { method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    .then(r => r.json()).catch(() => ({ success: false }));
}

function stockTotalsHtml(t) {
  const valParts = [];
  if (t.indicativeCount) valParts.push(`+ ≈ ${stEur(t.indicative)} indicatif (${t.indicativeCount})`);
  if (t.manualCount) valParts.push(`+ ${stEur(t.manual)} saisi à la main (${t.manualCount})`);
  if (t.unpriced) valParts.push(`${t.unpriced} sans cote`);
  return `<div class="acc-grid stock-kpis">
    <div class="acc-card"><div class="acc-k">Valeur à la cote</div><div class="acc-v">${stEur(t.value)}</div>
      <div class="acc-sub">${t.valueCount} ligne${t.valueCount > 1 ? 's' : ''} cotée${t.valueCount > 1 ? 's' : ''} sur ventes${valParts.length ? ' · ' + valParts.join(' · ') : ''}</div></div>
    <div class="acc-card"><div class="acc-k">Coût d'achat</div><div class="acc-v">${stEur(t.buyHeld)}</div>
      <div class="acc-sub">${t.held} carte${t.held > 1 ? 's' : ''} en stock${t.buyMissing ? ` · ${t.buyMissing} sans prix d'achat` : ''}</div></div>
    <div class="acc-card"><div class="acc-k">Plus-value latente</div><div class="acc-v">${stSigned(t.latent)}</div>
      <div class="acc-sub">sur ${t.latentCount} ligne${t.latentCount > 1 ? 's' : ''} cotée${t.latentCount > 1 ? 's' : ''} avec un prix d'achat</div></div>
    <div class="acc-card"><div class="acc-k">Bénéfice réalisé</div><div class="acc-v">${stSigned(t.realized)}</div>
      <div class="acc-sub">${t.sold} vendue${t.sold > 1 ? 's' : ''} · ${stEur(t.revenue)} encaissés${t.avgDaysToSell != null ? ` · vendue en ${t.avgDaysToSell} j en moyenne` : ''}</div></div>
  </div>`;
}

function stockAddHtml() {
  if (!_stockAdd) return `<div class="stock-actions"><button class="btn-primary" onclick="stockOpenAdd()">+ Ajouter une carte</button>
    <a class="btn-ghost" href="/api/stock.csv" download>Exporter en CSV</a></div>`;
  const a = _stockAdd;
  const results = a.card ? '' : (a.results || []).map((c, i) => `<button class="stock-pick" onclick="stockPick(${i})">
      ${ctImageFor(c.setId, c.number) ? `<img src="${escHtml(ctImageFor(c.setId, c.number))}" alt="" loading="lazy">` : ''}
      <span><b>${escHtml(c.name)}</b> ${escHtml(c.number)}<br><span class="ct-sub">${escHtml(c.setName || '')}</span></span></button>`).join('');
  return `<div class="vinted-form stock-form">
    <div class="vinted-add-title">Ajouter une carte</div>
    ${a.card ? `<div class="stock-chosen"><b>${escHtml(a.card.name)}</b> ${escHtml(a.card.number || '')} <span class="ct-sub">${escHtml(a.card.setName || 'saisie libre')}</span> <button class="acc-link" onclick="_stockAdd.card=null;renderStockTab()">Changer</button></div>`
      : `<div class="vinted-form-row"><input type="text" id="stockQ" placeholder="Nom et numéro, ex. Dracaufeu ex 006" value="${escHtml(a.q || '')}" onkeydown="if(event.key==='Enter')stockSearch()">
          <button class="btn-primary" onclick="stockSearch()">Chercher</button></div>
        ${a.searched && !(a.results || []).length ? '<div class="ct-sub">Aucune carte du catalogue. <button class="acc-link" onclick="stockFree()">Saisir sans le catalogue</button></div>' : ''}
        <div class="stock-picks">${results}</div>`}
    ${a.card ? `<div class="stock-grid">
      <label>Variante<select id="stV">${STOCK_VARIANTS.map(v => `<option${v === 'Normale' ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>État<select id="stC"><option value="top">NM / M / E</option><option value="low">Abîmée</option></select></label>
      <label>Quantité<input type="number" id="stQ" value="1" min="1" step="1"></label>
      <label>Prix d'achat unitaire (€)<input type="number" id="stP" min="0" step="0.01" placeholder="opt."></label>
      <label>Date d'achat<input type="date" id="stD" value="${stToday()}"></label>
      <label>Acheté sur / à<input type="text" id="stS" placeholder="Vinted, brocante…"></label>
      <label>Statut<select id="stSt"><option value="collection">En collection</option><option value="vente">En vente</option></select></label>
      ${a.card.free ? `<label>Valeur estimée (€)<input type="number" id="stM" min="0" step="0.01" placeholder="sans cote"></label>` : ''}
    </div>
    <div class="vinted-form-row" style="margin-top:10px"><button class="btn-primary" onclick="stockCreate()">Ajouter au stock</button><button class="btn-ghost" onclick="_stockAdd=null;renderStockTab()">Annuler</button></div>`
      : `<button class="btn-ghost" style="margin-top:8px" onclick="_stockAdd=null;renderStockTab()">Annuler</button>`}
  </div>`;
}
function stockOpenAdd() { _stockAdd = { q: '', results: [] }; renderStockTab(); document.getElementById('stockQ')?.focus(); }
async function stockSearch() {
  const q = document.getElementById('stockQ')?.value.trim();
  if (!q) return;
  _stockAdd.q = q;
  const d = await fetch('/api/stock/search?q=' + encodeURIComponent(q), { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  _stockAdd.results = d.cards || [];
  _stockAdd.searched = true;
  const setIds = [...new Set(_stockAdd.results.map(c => c.setId))].filter(s => !_ctImages[s]);
  if (setIds.length) await ctLoadImages(setIds).catch(() => {});
  renderStockTab();
}
function stockPick(i) { _stockAdd.card = _stockAdd.results[i]; renderStockTab(); }
function stockFree() {
  const q = (_stockAdd.q || '').trim().split(/\s+/);
  const ni = q.map(w => /\d/.test(w)).lastIndexOf(true);
  _stockAdd.card = { free: true, name: q.filter((_, i) => i !== ni).join(' ') || _stockAdd.q, number: ni >= 0 ? q[ni] : '' };
  renderStockTab();
}
async function stockCreate() {
  const c = _stockAdd.card;
  const v = id => document.getElementById(id)?.value;
  const body = { variant: v('stV'), condition: v('stC'), qty: v('stQ'), buyPrice: v('stP'), buyDate: v('stD'), buySource: v('stS'), status: v('stSt') };
  if (c.free) Object.assign(body, { name: c.name, number: c.number, manualValue: v('stM') }); else Object.assign(body, { setId: c.setId, number: c.number });
  const r = await stockApi('POST', '/api/stock', body);
  if (!r.success) { toast(r.error || 'Erreur', 'err'); return; }
  toast('✓ Ajoutée au stock');
  _stockAdd = null;
  loadStockTab();
}

function stockRowHtml(r) {
  const img = r.setId ? ctImageFor(r.setId, r.number) : null;
  const val = r.value != null ? `${r.cote.kind === 'indicatif' ? '≈ ' : ''}${stEur(r.value)}` : r.manualValue != null ? `${stEur(r.manualValue * r.qty)} <span class="ct-sub">(saisie)</span>` : '<span class="ct-sub">pas de cote</span>';
  const latent = r.status !== 'vendue' && r.value != null && r.buyTotal != null && r.cote.kind === 'ventes' ? stSigned(Math.round((r.value - r.buyTotal) * 100) / 100) : '';
  const variant = [r.variant !== 'Normale' ? r.variant : '', r.condition === 'low' ? 'abîmée' : ''].filter(Boolean).join(' · ');
  const name = r.setId ? `<button class="acc-link" onclick="openCardSheetBy(${jsArg(r.setId)}, ${jsArg(r.number)}, ${jsArg(r.name)})">${escHtml(r.name)} ${escHtml(r.number || '')}</button>` : `<b>${escHtml(r.name)}</b> ${escHtml(r.number || '')}`;
  let right;
  if (r.status === 'vendue') {
    right = `<div class="stock-val"><b>${stEur(r.net)}</b><div class="ct-sub">vendue ${stDate(r.sellDate)}${r.sellPlatform ? ' · ' + escHtml(r.sellPlatform) : ''}${r.daysToSell != null ? ` · en ${r.daysToSell} j` : ''}</div>
      <div class="ct-sub">marge ${stSigned(r.margin)}</div></div>`;
  } else {
    right = `<div class="stock-val"><b>${val}</b><div class="ct-sub">${r.qty > 1 ? r.qty + ' × ' : ''}achat ${stEur(r.buyPrice)}${latent ? ' · ' + latent : ''}</div></div>`;
  }
  return `<div class="stock-row stock-${r.status}">
    ${img ? `<img src="${escHtml(img)}" alt="" loading="lazy">` : '<div class="ct-listing-noimg"></div>'}
    <div class="stock-main">
      <div>${name}${r.qty > 1 ? ` <span class="acc-num">×${r.qty}</span>` : ''}</div>
      <div class="ct-sub">${escHtml(r.setName || 'saisie libre')}${variant ? ' · ' + escHtml(variant) : ''}${r.buyDate ? ' · achetée le ' + stDate(r.buyDate) : ''}${r.buySource ? ' (' + escHtml(r.buySource) + ')' : ''}</div>
      <div class="stock-btns">
        <span class="stock-status">${STOCK_STATUS_LABEL[r.status]}</span>
        ${r.status === 'collection' ? `<button class="acc-link" onclick="stockSetStatus(${r.id}, 'vente')">Mettre en vente</button>` : ''}
        ${r.status === 'vente' ? `<button class="acc-link" onclick="stockSetStatus(${r.id}, 'collection')">Retirer de la vente</button>` : ''}
        ${r.status !== 'vendue' ? `<button class="acc-link" onclick="_stockSell=${r.id};_stockEdit=null;renderStockTab()">Vendue…</button>` : `<button class="acc-link" onclick="stockSetStatus(${r.id}, 'collection')">Annuler la vente</button>`}
        <button class="acc-link" onclick="_stockEdit=${_stockEdit === r.id ? 'null' : r.id};_stockSell=null;renderStockTab()">Modifier</button>
        <button class="acc-link stock-del" onclick="stockDelete(${r.id})">Supprimer</button>
      </div>
      ${_stockSell === r.id ? stockSellHtml(r) : ''}
      ${_stockEdit === r.id ? stockEditHtml(r) : ''}
    </div>
    ${right}
  </div>`;
}
function stockSellHtml(r) {
  const suggest = r.value != null ? Math.round(r.value / r.qty * 100) / 100 : '';
  return `<div class="stock-grid stock-inline">
    <label>Prix de vente total (€)<input type="number" id="ssP${r.id}" min="0" step="0.01" value="${suggest}"></label>
    <label>Date<input type="date" id="ssD${r.id}" value="${stToday()}"></label>
    <label>Plateforme<select id="ssF${r.id}"><option value="vinted">Vinted</option><option value="ebay">eBay</option><option value="cardmarket">Cardmarket</option><option value="main propre">En main propre</option><option value="autre">Autre</option></select></label>
    <label>Frais de vente (€)<input type="number" id="ssC${r.id}" min="0" step="0.01" value="0" title="0 sur Vinted et sur eBay.fr pour un particulier (frais payés par l'acheteur)"></label>
    <label>Port à ta charge (€)<input type="number" id="ssS${r.id}" min="0" step="0.01" value="0"></label>
    <div class="vinted-form-row"><button class="btn-primary" onclick="stockSell(${r.id})">Enregistrer la vente</button><button class="btn-ghost" onclick="_stockSell=null;renderStockTab()">Annuler</button></div>
  </div>`;
}
function stockEditHtml(r) {
  return `<div class="stock-grid stock-inline">
    <label>Variante<select id="seV${r.id}">${STOCK_VARIANTS.map(v => `<option${v === r.variant ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
    <label>État<select id="seC${r.id}"><option value="top"${r.condition !== 'low' ? ' selected' : ''}>NM / M / E</option><option value="low"${r.condition === 'low' ? ' selected' : ''}>Abîmée</option></select></label>
    <label>Quantité<input type="number" id="seQ${r.id}" value="${r.qty}" min="1" step="1"></label>
    <label>Prix d'achat unitaire (€)<input type="number" id="seP${r.id}" min="0" step="0.01" value="${r.buyPrice ?? ''}"></label>
    <label>Date d'achat<input type="date" id="seD${r.id}" value="${r.buyDate || ''}"></label>
    <label>Acheté sur / à<input type="text" id="seS${r.id}" value="${escHtml(r.buySource || '')}"></label>
    <label>Valeur saisie (€, si pas de cote)<input type="number" id="seM${r.id}" min="0" step="0.01" value="${r.manualValue ?? ''}"></label>
    <label>Note<input type="text" id="seN${r.id}" value="${escHtml(r.note || '')}"></label>
    ${r.status === 'vendue' ? `<label>Prix de vente (€)<input type="number" id="seSP${r.id}" step="0.01" value="${r.sellPrice ?? ''}"></label>
      <label>Frais (€)<input type="number" id="seSF${r.id}" step="0.01" value="${r.sellFees ?? 0}"></label>
      <label>Port (€)<input type="number" id="seSS${r.id}" step="0.01" value="${r.sellShipping ?? 0}"></label>
      <label>Date de vente<input type="date" id="seSD${r.id}" value="${r.sellDate || ''}"></label>` : ''}
    <div class="vinted-form-row"><button class="btn-primary" onclick="stockSaveEdit(${r.id})">Enregistrer</button><button class="btn-ghost" onclick="_stockEdit=null;renderStockTab()">Annuler</button></div>
  </div>`;
}
async function stockSetStatus(id, status) {
  const body = { status };
  if (status === 'collection') Object.assign(body, { sellPrice: '', sellDate: '', sellFees: '', sellShipping: '' });
  const r = await stockApi('PATCH', `/api/stock/${id}`, body);
  if (!r.success) { toast(r.error || 'Erreur', 'err'); return; }
  loadStockTab();
}
async function stockSell(id) {
  const v = k => document.getElementById(k + id)?.value;
  if (!(parseFloat(v('ssP')) >= 0)) { toast('Prix de vente requis', 'err'); return; }
  const r = await stockApi('PATCH', `/api/stock/${id}`, { status: 'vendue', sellPrice: v('ssP'), sellDate: v('ssD'), sellPlatform: v('ssF'), sellFees: v('ssC'), sellShipping: v('ssS') });
  if (!r.success) { toast(r.error || 'Erreur', 'err'); return; }
  _stockSell = null; toast('✓ Vente enregistrée'); loadStockTab();
}
async function stockSaveEdit(id) {
  const v = k => document.getElementById(k + id)?.value;
  const body = { variant: v('seV'), condition: v('seC'), qty: v('seQ'), buyPrice: v('seP'), buyDate: v('seD'), buySource: v('seS'), manualValue: v('seM'), note: v('seN') };
  if (document.getElementById('seSP' + id)) Object.assign(body, { sellPrice: v('seSP'), sellFees: v('seSF'), sellShipping: v('seSS'), sellDate: v('seSD') });
  const r = await stockApi('PATCH', `/api/stock/${id}`, body);
  if (!r.success) { toast(r.error || 'Erreur', 'err'); return; }
  _stockEdit = null; loadStockTab();
}
async function stockDelete(id) {
  if (!await confirmModal('Supprimer cette ligne du stock ? Son prix d\'achat et sa vente seront perdus.', { okLabel: 'Supprimer', danger: true })) return;
  await stockApi('DELETE', `/api/stock/${id}`);
  loadStockTab();
}

function renderStockTab() {
  const el = document.getElementById('stockContent');
  if (!el || !_stock.totals) return;
  const t = _stock.totals;
  const q = normForStock(_stockQ);
  const list = _stock.items.filter(r => (_stockFilter === 'all' || (_stockFilter === 'held' ? r.status !== 'vendue' : r.status === _stockFilter))
    && (!q || normForStock(r.name + ' ' + r.number + ' ' + (r.setName || '')).includes(q)));
  const count = st => _stock.items.filter(r => st === 'held' ? r.status !== 'vendue' : st === 'all' || r.status === st).length;
  const fbtn = (k, label) => `<button class="goal-filter-btn ${_stockFilter === k ? 'active' : ''}" onclick="_stockFilter='${k}';renderStockTab()">${label} (${count(k)})</button>`;
  el.innerHTML = `<div class="goals-header"><h2 class="goals-title">Mon stock</h2><button class="btn-ghost" onclick="loadStockTab()">Actualiser</button></div>
    <div class="ct-sub" style="margin:-4px 0 14px">Ce que tu possèdes, ce que tu l'as payé et ce que tu as gagné. La valeur vient des cotes sur ventes ; les cartes sans cote sont comptées à part. Frais de vente à 0 par défaut : Vinted et eBay.fr (particulier) ne prélèvent rien au vendeur.</div>
    ${stockTotalsHtml(t)}
    ${stockAddHtml()}
    <div class="goal-actions-row" style="margin-top:14px">
      <div class="goal-filters">${fbtn('held', 'En stock')}${fbtn('collection', 'En collection')}${fbtn('vente', 'En vente')}${fbtn('vendue', 'Vendues')}${fbtn('all', 'Tout')}</div>
      <input type="text" class="stock-search" placeholder="Filtrer…" value="${escHtml(_stockQ)}" oninput="_stockQ=this.value;clearTimeout(window._stT);window._stT=setTimeout(renderStockTabKeepFocus,200)">
    </div>
    <div class="stock-list">${list.length ? list.map(stockRowHtml).join('') : `<div class="goals-empty" style="padding:24px">${_stock.items.length ? 'Aucune carte avec ce filtre' : 'Ton stock est vide. Ajoute une carte, ou coche « obtenue » dans un Objectif.'}</div>`}</div>`;
}
function renderStockTabKeepFocus() {
  renderStockTab();
  const i = document.querySelector('.stock-search');
  if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
}
const normForStock = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
