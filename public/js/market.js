/* ── MARKET.JS — Cartes > « Marché » (5 déc. 2026) ──
   Tendances lues dans les cotes calculées d'avance et les ventes déjà en base (/api/market,
   recalculé une fois par heure au plus) : hausses et baisses sur 7 et 30 jours (cotes fiables,
   5 ventes ou plus), cartes et séries les plus vendues sur 30 jours, cartes qui se vendent le plus
   vite. Les alertes de variation (cartes suivies et manquantes des objectifs, plus de 15 % sur
   7 jours) sont postées dans le salon Discord #cotes-qui-bougent (à défaut #seuils-de-prix)
   après le calcul des cotes de la nuit. */

let _market = { data: null, period: '7', loading: false };

async function loadMarketTab(force) {
  const el = document.getElementById('marketContent');
  if (!el || _market.loading) return;
  _market.loading = true;
  if (!_market.data) el.innerHTML = '<div class="no-res">Calcul des tendances…</div>';
  const d = await fetch('/api/market' + (force ? '?force=1' : ''), { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  _market.loading = false;
  if (!d.success) { el.innerHTML = '<div class="no-res">Impossible de charger le marché</div>'; return; }
  _market.data = d;
  const setIds = [...new Set([...(d.up7 || []), ...(d.down7 || []), ...(d.up30 || []), ...(d.down30 || []), ...(d.topCards || []), ...(d.fastest || [])].map(c => c.setId).filter(Boolean))];
  if (typeof ctLoadImages === 'function') await ctLoadImages(setIds.filter(s => !_ctImages[s])).catch(() => {});
  renderMarketTab();
}

function _mkCard(c, right) {
  const img = c.setId ? ctImageFor(c.setId, c.number) : null;
  const open = c.setId ? `openCardSheetBy(${jsArg(c.setId)}, ${jsArg(c.number)}, ${jsArg(c.name)})` : '';
  return `<button class="mk-row"${open ? ` onclick="${escHtml(open)}"` : ' disabled'}>
    ${img ? `<img src="${escHtml(img)}" alt="" loading="lazy">` : '<span class="mk-noimg"></span>'}
    <span class="mk-name"><span>${escHtml(c.name)} <span class="acc-num">${escHtml(c.number || '')}</span></span><span class="ct-sub">${escHtml(c.setName || '')}</span></span>
    <span class="mk-right">${right}</span></button>`;
}
function _mkTrend(t) { return `<b class="${t > 0 ? 'acc-up' : 'acc-dn'}">${t > 0 ? '+' : '−'}${Math.abs(t).toLocaleString('fr-FR')} %</b>`; }

function renderMarketTab() {
  const el = document.getElementById('marketContent');
  const d = _market.data;
  if (!el || !d) return;
  const head = `<div class="goals-header"><h2 class="goals-title">Marché</h2><button class="btn-ghost" onclick="loadMarketTab(true)">Actualiser</button></div>`;
  if (d.pending) { el.innerHTML = head + '<div class="no-res">Les cotes de la nuit ne sont pas encore calculées (environ 30 min après un redémarrage).</div>'; return; }
  const when = new Date(d.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const p = _market.period;
  const up = p === '7' ? d.up7 : d.up30, down = p === '7' ? d.down7 : d.down30;
  const list = (xs, fn, empty) => xs.length ? xs.map(fn).join('') : `<div class="acc-empty">${empty}</div>`;
  const trendRow = c => _mkCard(c, `${_mkTrend(c.trend)}<span class="ct-sub">${ctEur(c.median)} · ${c.count} ventes</span>`);
  el.innerHTML = head + `<div class="ct-sub" style="margin:-4px 0 14px">Tendances calculées sur les cotes fiables (confiance haute ou moyenne, 5 ventes ou plus, 2 € ou plus) et sur les ventes déjà en base. ${d.reliable} cartes ont une cote fiable. Mis à jour à ${when}, au plus une fois par heure. Les cartes suivies et celles qui manquent à tes objectifs qui bougent de plus de 15 % sur 7 jours sont postées dans le salon Discord #cotes-qui-bougent.</div>
    <div class="goal-filters" style="margin-bottom:12px">
      <button class="goal-filter-btn ${p === '7' ? 'active' : ''}" onclick="_market.period='7';renderMarketTab()">7 jours</button>
      <button class="goal-filter-btn ${p === '30' ? 'active' : ''}" onclick="_market.period='30';renderMarketTab()">30 jours</button>
    </div>
    <div class="mk-grid">
      <section class="acc-card"><div class="acc-k">Plus fortes hausses (${p} j)</div>${list(up, trendRow, 'Aucune hausse de 5 % ou plus')}</section>
      <section class="acc-card"><div class="acc-k">Plus fortes baisses (${p} j)</div>${list(down, trendRow, 'Aucune baisse de 5 % ou plus')}</section>
      <section class="acc-card"><div class="acc-k">Cartes les plus vendues (30 j)</div>${list(d.topCards, c => _mkCard(c, `<b>${c.sales} ventes</b><span class="ct-sub">${ctEur(c.avg)} en moyenne</span>`), 'Aucune vente')}</section>
      <section class="acc-card"><div class="acc-k">Séries les plus vendues (30 j)</div>${list(d.topSets, s => `<div class="mk-row mk-set"><span class="mk-name">${escHtml(s.setName || s.setId)}<span class="ct-sub">${s.cards} carte${s.cards > 1 ? 's' : ''} différentes</span></span><span class="mk-right"><b>${s.sales} ventes</b></span></div>`, 'Aucune vente')}</section>
      <section class="acc-card mk-wide"><div class="acc-k">Cartes qui se vendent le plus vite (60 j)</div>
        <div class="ct-sub" style="margin-bottom:6px">Délai médian entre le premier passage du Pi sur une annonce et sa vente, au moins 3 ventes. Une annonce déjà en ligne avant ce passage a pris plus de temps : c'est un minimum.</div>
        ${list(d.fastest, c => _mkCard(c, `<b>${String(c.days).replace('.', ',')} j</b><span class="ct-sub">${c.sold} vendues</span>`), 'Pas assez de ventes suivies')}</section>
    </div>`;
}
