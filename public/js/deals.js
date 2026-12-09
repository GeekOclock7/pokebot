/* ── DEALS.JS — Veille > « Sous la cote » (bonnes affaires eBay, 5 déc. 2026) ──
   Annonces eBay déjà suivies par le Pi (aucun appel eBay) nettement sous une cote fiable
   (confiance haute ou moyenne) : achat immédiat sous 70 % de la cote, enchère qui finit dans
   moins de 12 h sous 60 %. Calculé par le serveur après les cotes de la nuit puis toutes les 2 h
   (/api/ebay-deals). Filtres : prix mini, série, variante, type d'annonce. */

let _deals = { data: null, loading: false };
// 9 déc. 2026 : prix mini 5 € par défaut (sous 5 €, le port mange la marge)
let _dealsF = { min: '5', gain: '', set: '', variant: '', kind: '', suspects: false };

async function loadDealsTab(force) {
  const el = document.getElementById('dealsContent');
  if (!el || _deals.loading) return;
  _deals.loading = true;
  if (!_deals.data) el.innerHTML = '<div class="no-res">Chargement…</div>';
  const q = new URLSearchParams();
  if (_dealsF.min) q.set('min', _dealsF.min);
  if (_dealsF.gain !== '') q.set('gain', _dealsF.gain);
  if (_dealsF.set) q.set('set', _dealsF.set);
  if (_dealsF.variant) q.set('variant', _dealsF.variant);
  if (_dealsF.kind) q.set('kind', _dealsF.kind);
  if (_dealsF.suspects) q.set('suspects', '1');
  const d = await fetch('/api/ebay-deals?' + q, { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  _deals.loading = false;
  if (!d.success) { el.innerHTML = '<div class="no-res">Impossible de charger la liste</div>'; return; }
  _deals.data = d;
  renderDealsTab();
  // Calcul en cours (1 à 2 min sur le Pi) : on repasse toutes les 10 s tant que l'onglet est ouvert,
  // 3 min au plus (9 déc. 2026 : avant, un seul nouvel essai, puis la page restait sur « quelques secondes »)
  if (d.computing || d.pending) {
    _deals.polls = (_deals.polls || 0) + 1;
    if (_deals.polls <= 18) setTimeout(() => { if (document.getElementById('dealsContent')?.offsetParent) loadDealsTab(true); }, 10000);
  } else _deals.polls = 0;
}
function setDealsFilter(k, v) { _dealsF[k] = v; loadDealsTab(true); }

function _dealsEnd(t) {
  const h = (t - Date.now()) / 3600000;
  return h < 1 ? `fin dans ${Math.max(1, Math.round(h * 60))} min` : `fin dans ${Math.round(h)} h`;
}

function renderDealsTab() {
  const el = document.getElementById('dealsContent');
  const d = _deals.data;
  if (!el || !d) return;
  const t = d.thresholds || { bin: 70, auction: 60, auctionHours: 12 };
  const when = d.at ? new Date(d.at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  const head = `<div class="goals-header">
      <h2 class="goals-title">Sous la cote</h2>
      <button class="btn-ghost" onclick="loadDealsTab(true)">Actualiser</button>
    </div>
    <details class="ct-sub deals-help" style="margin:-4px 0 14px"><summary>Annonces eBay nettement sous la cote, avec le gain après port. Comment c'est calculé</summary>Annonces eBay déjà suivies par le Pi, sous ${t.bin} % d'une cote fiable en achat immédiat, ou sous ${t.auction} % pour une enchère qui finit dans moins de ${t.auctionHours} h. Les gradées, lots, Jumbo et annonces étrangères sont écartés. Seules les annonces revues par le Pi depuis moins de ${t.binFreshH || 24} h (achat immédiat) ou ${t.auctionFreshH || 2} h (enchère) sont montrées ; les autres sont relues en priorité. Le gain estimé est la cote moins le prix, les frais de protection acheteur eBay et ${ctEur(t.shipping ?? 3)} de port.${when ? ' Calcul du ' + when + ', mis à jour toutes les 2 h.' : ''}${d.staleHidden ? ` ${d.staleHidden} annonce${d.staleHidden > 1 ? 's' : ''} en attente de relecture.` : ''}</details>`;
  if (d.pending) { el.innerHTML = head + '<div class="no-res">Les cotes de la nuit ne sont pas encore calculées (environ 30 min après un redémarrage).</div>'; return; }
  if (d.computing) { el.innerHTML = head + '<div class="no-res">Calcul en cours sur le Pi (une à deux minutes). La liste s’affichera toute seule.</div>'; return; }
  const opt = (v, label, cur) => `<option value="${escHtml(v)}"${v === cur ? ' selected' : ''}>${escHtml(label)}</option>`;
  const filters = `<div class="deals-filters">
      <label>Prix mini <input type="number" min="0" step="1" inputmode="decimal" value="${escHtml(_dealsF.min)}" placeholder="0" onchange="setDealsFilter('min', this.value)"></label>
      <label>Gain mini <input type="number" step="1" inputmode="decimal" value="${escHtml(_dealsF.gain)}" placeholder="—" onchange="setDealsFilter('gain', this.value)"></label>
      <label>Série <select onchange="setDealsFilter('set', this.value)">${opt('', 'Toutes', _dealsF.set)}${(d.sets || []).map(s => opt(s.id, s.name, _dealsF.set)).join('')}</select></label>
      <label>Variante <select onchange="setDealsFilter('variant', this.value)">${opt('', 'Toutes', _dealsF.variant)}${(d.variants || []).map(v => opt(v, v, _dealsF.variant)).join('')}</select></label>
      <label>Type <select onchange="setDealsFilter('kind', this.value)">${opt('', 'Tous', _dealsF.kind)}${opt('bin', 'Achat immédiat', _dealsF.kind)}${opt('auction', 'Enchères', _dealsF.kind)}</select></label>
      <label class="toggle-row"><span class="tog"><input type="checkbox" ${_dealsF.suspects ? 'checked' : ''} onchange="setDealsFilter('suspects', this.checked)"><span class="tog-sl"></span></span><span class="toggle-label">Prix suspects (${d.suspects || 0})</span></label>
    </div>`;
  const doubt = (d.doubtful || []).length ? `<div class="ct-sub" style="margin-bottom:10px">${d.doubtful.length} carte${d.doubtful.length > 1 ? 's' : ''} écartée${d.doubtful.length > 1 ? 's' : ''} : au moins 3 annonces sous le seuil, la cote est sans doute trop haute. <button class="acc-link" onclick="_dealsShowDoubt=!_dealsShowDoubt;renderDealsTab()">${_dealsShowDoubt ? 'Masquer' : 'Voir'}</button>${_dealsShowDoubt ? '<div class="deals-doubt">' + d.doubtful.map((x, i) => `<button class="acc-link" onclick="openCardSheetBy(${jsArg(x.card.setId)}, ${jsArg(x.card.number)}, ${jsArg(x.card.name)})">${escHtml(x.card.name)} ${escHtml(x.card.number)}${x.segment !== 'Normale' ? ' · ' + escHtml(x.segment) : ''}</button> <span>cote ${ctEur(x.cote)}, ${x.listings} annonces</span>`).join('<br>') + '</div>' : ''}</div>` : '';
  if (!d.list.length) { el.innerHTML = head + filters + doubt + '<div class="no-res">Aucune annonce sous la cote avec ces filtres</div>'; return; }
  const rows = d.list.map(l => {
    const href = typeof ebayItemLink === 'function' ? ebayItemLink(l.url) : l.url;
    const type = l.auction ? `Enchère · ${_dealsEnd(l.endTime)}${l.bids ? ' · ' + l.bids + ' enchère' + (l.bids > 1 ? 's' : '') : ''}` : 'Achat immédiat';
    const seg = l.segment !== 'Normale' ? ' · ' + escHtml(l.segment) : '';
    return `<div class="ct-listing">
      ${l.image ? `<img src="${escHtml(typeof ebayThumb === 'function' ? ebayThumb(l.image) : l.image)}" loading="lazy" alt="">` : '<div class="ct-listing-noimg"></div>'}
      <div class="ct-listing-main">
        <div class="ct-listing-title" title="${escHtml(l.title || '')}"><a href="${escHtml(href || '')}" target="_blank" rel="noopener">${escHtml(l.title || '')}</a></div>
        <div class="ct-sub"><button class="acc-link" onclick="openCardSheetBy(${jsArg(l.card.setId)}, ${jsArg(l.card.number)}, ${jsArg(l.card.name)})">${escHtml(l.card.name)} ${escHtml(l.card.number)}</button> · ${escHtml(l.card.setName || '')}${seg}</div>
        <div class="ct-sub">${type} · ${l.auction ? goalAgo(l.lastSeen).replace(/^vue/, 'prix lu') : goalAgo(l.lastSeen)} · ${l.pct} % de la cote (${ctEur(l.cote)}, confiance ${escHtml(l.confidence)})${l.suspect ? ' · <b>prix suspect</b>' : ''}</div>
      </div>
      <div class="deal-right"><b class="ct-listing-price">${ctEur(l.price)}</b>${l.gain != null ? `<span class="goal-deal-pct ${l.gain > 0 ? 'good' : ''}" title="Cote − prix − frais acheteur eBay − port estimé">${l.gain > 0 ? '+' : ''}${ctEur(l.gain)} net</span>` : ''}</div>
    </div>`;
  }).join('');
  el.innerHTML = head + filters + doubt + `<div class="ct-sub" style="margin-bottom:8px">${d.total} annonce${d.total > 1 ? 's' : ''}${d.total > d.list.length ? ', les ' + d.list.length + ' premières affichées' : ''}, les moins chères par rapport à la cote d'abord.</div><div class="ct-listings">${rows}</div>`;
}
let _dealsShowDoubt = false;
