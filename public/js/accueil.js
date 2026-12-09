/* ── ACCUEIL.JS — tableau de bord (réorganisation du 5 déc. 2026) ──
   Résumé de la journée, construit UNIQUEMENT avec des routes déjà existantes
   (aucune recherche eBay/Vinted, rien de nouveau côté serveur) :
     /api/detected/stats   ventes détectées (aujourd'hui, 7 j, écartées, annonces suivies)
     /api/vinted-alerts    annonces Vinted trouvées par les alertes, avec leur verdict
     /api/vinted-watches   alertes Vinted actives
     /api/tracking         cartes suivies et leur cote 90 j (tendance 7 j / 30 j)
     /api/restock-watches  radar restock
     /api/health           santé des tâches, place sur la carte SD, quota eBay
     /api/ebay-deals       Sous la cote (9 déc. 2026)
     /api/goals-summary    objectifs : reste à acheter, annonces à 85 % de la cote ou moins
   Admin seulement pour ces routes. Les membres et invités voient la recherche et
   leurs recherches récentes (historique local). Relu au plus une fois par minute. */

let _acc = { at: 0, data: null, busy: false };

async function loadAccueil(force) {
  const el = document.getElementById('accueilContent');
  if (!el) return;
  const admin = typeof _currentUser !== 'undefined' && _currentUser?.role === 'admin';
  if (!admin) { renderAccueil(el, null); return; }
  if (_acc.data && !force && Date.now() - _acc.at < 60000) { renderAccueil(el, _acc.data); return; }
  if (_acc.busy) return;
  _acc.busy = true;
  if (!_acc.data) el.innerHTML = '<div class="no-res">Chargement…</div>';
  const get = u => fetch(u, { credentials: 'include' }).then(r => r.ok ? r.json() : null).catch(() => null);
  // Une requête après l'autre : le Pi n'aime pas les rafales
  const data = {};
  data.detected = await get('/api/detected/stats');
  data.tracking = await get('/api/tracking');
  data.alerts   = await get('/api/vinted-alerts');
  data.watches  = await get('/api/vinted-watches');
  data.radar    = await get('/api/restock-watches');
  data.health   = await get('/api/health');
  data.deals    = await get('/api/ebay-deals?min=5');
  // Objectifs en dernier et sans bloquer le reste : leur calcul peut prendre plusieurs secondes sur le Pi
  data.goals    = _acc.data?.goals || 'loading';
  _acc = { at: Date.now(), data, busy: true };
  if (document.getElementById('accueilContent')) renderAccueil(document.getElementById('accueilContent'), data);
  data.goals    = await get('/api/goals-summary');
  _acc.busy = false;
  if (document.getElementById('accueilContent') && _acc.data === data) renderAccueil(document.getElementById('accueilContent'), data);
  // Résumé calculé en arrière-plan : on repasse le chercher une fois, 20 s plus tard
  if (data.goals?.pending) setTimeout(async () => {
    if (_acc.data !== data) return;
    const g = await get('/api/goals-summary');
    if (!g || g.pending) return;
    data.goals = g;
    if (document.getElementById('accueilContent') && _acc.data === data) renderAccueil(document.getElementById('accueilContent'), data);
  }, 20000);
}

function _accNum(n) { return n == null ? '—' : Number(n).toLocaleString('fr-FR'); }
function _accTrend(t) {
  if (t == null) return '<span class="acc-nil">—</span>';
  const cls = t > 0 ? 'acc-up' : t < 0 ? 'acc-dn' : '';
  return `<span class="${cls}">${t > 0 ? '+' : t < 0 ? '−' : ''}${Math.abs(t).toLocaleString('fr-FR')} %</span>`;
}
// Ouvre un onglet d'une section (ex. accGo('veille', 'vinted'))
function accGo(sec, tab) {
  if (sec === 'reglages') { if (tab === 'sante') openHealthPanel(); else openSettings(); return; }
  document.body.dataset.sec = sec;
  const btn = [...document.querySelectorAll(`.tabs .tab-btn[data-sec="${sec}"]`)].find(b => _navTabId(b) === tab);
  if (btn) { btn.click(); applySectionUI(sec); window.scrollTo({ top: 0 }); } else setSection(sec);
}

function _accRecent() {
  const list = (typeof history !== 'undefined' && Array.isArray(history) ? history : []).slice(0, 5);
  if (!list.length) return '<div class="acc-empty">Aucune recherche récente. Tape une carte dans la barre de recherche pour lancer une analyse.</div>';
  return list.map(h => {
    const price = h.avgPrice != null ? fmtEur(Math.abs(parseFloat(h.avgPrice)), h.currency) : '—';
    const label = escHtml(h.name) + (h.cardNumber ? ` <span class="acc-num">${escHtml(h.cardNumber)}</span>` : '');
    const open = h.ts && _histData[h.ts] ? `histShow(${h.ts})` : `histRelaunch(${jsArg(h.name)},${h.ts})`;
    return `<button class="acc-row" onclick="${open}"><span class="acc-row-name">${label}</span><span class="acc-row-val">${price}</span><span class="acc-row-sub">${histRelDate(h.ts)}</span></button>`;
  }).join('');
}

function accGoGoal(id, view) {
  _goalOpenAfterLoad = { id, view };
  accGo('collection', 'goals');
}
function _accGoals(g) {
  const head = `<div class="acc-k">Objectifs : cartes à chercher <button class="acc-link" onclick="accGo('collection','goals')">Tout voir</button></div>`;
  if (g === 'loading') return `<section class="acc-card acc-wide">${head}<div class="acc-empty">Calcul du reste à acheter…</div></section>`;
  if (g?.pending) return `<section class="acc-card acc-wide">${head}<div class="acc-empty">Calcul en cours. Juste après un redémarrage du serveur, il peut prendre quelques minutes.</div></section>`;
  if (!g?.success) return '';
  const goals = (g.goals || []).filter(x => x.totals?.missing);
  const eur = x => Number(x).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  return `<section class="acc-card acc-wide">${head}
      ${goals.length ? `<div class="acc-table acc-goals"><div class="acc-tr acc-th"><span>Objectif</span><span>Reste à acheter</span><span title="Annonces en cours à 85 % de la cote ou moins">Affaires</span></div>
      ${goals.slice(0, 6).map(x => {
        const t = x.totals, total = t.sales + t.indicative;
        const tip = `${t.missing} carte${t.missing > 1 ? 's' : ''} manquante${t.missing > 1 ? 's' : ''}` + (t.indicativeCount ? `, dont ${t.indicativeCount} en indicatif` : '') + (t.unpriced ? `, ${t.unpriced} sans cote` : '');
        const best = x.best ? `<span class="acc-goal-best">Meilleure : ${escHtml(x.best.card?.name || '')} à ${eur(x.best.price)}, ${x.best.pct} % de la cote</span>` : '';
        return `<button class="acc-tr acc-tr-btn" onclick="accGoGoal(${jsArg(x.id)}, ${x.deals ? "'deals'" : "'cards'"})">
            <span class="acc-row-name">${escHtml(x.name)} <span class="acc-num">${t.missing} manquante${t.missing > 1 ? 's' : ''}</span></span>
            <span class="acc-row-val" title="${escHtml(tip)}">${total ? (t.indicativeCount ? '≈ ' : '') + eur(total) : '—'}</span>
            <span>${x.deals ? `<b>${_accNum(x.deals)}</b>` : '<span class="acc-nil">0</span>'}</span>
            ${best}
          </button>`;
      }).join('')}</div>` : '<div class="acc-empty">Aucun objectif en cours.</div>'}
    </section>`;
}

function renderAccueil(el, d) {
  const when = d ? new Date(_acc.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';
  const head = `<div class="goals-header acc-head">
      <h2 class="goals-title page-title" style="margin:0">Accueil</h2>
      ${d ? `<div class="acc-upd">Mis à jour à ${when} <button class="btn-ghost" onclick="loadAccueil(true)">Actualiser</button></div>` : ''}
    </div>`;
  const recent = `<section class="acc-card acc-wide">
      <div class="acc-k">Recherches récentes <button class="acc-link" onclick="openMesAnalyses('hist')">Tout voir</button></div>
      ${_accRecent()}
    </section>`;
  if (!d) {
    el.innerHTML = head + `<div class="acc-grid">
      <section class="acc-card acc-wide">
        <div class="acc-k">Analyser une carte</div>
        <p class="acc-sub">Tape le nom d'une carte et son numéro (ex. Dracaufeu ex 125/197) dans la barre de recherche pour voir ses prix de vente récents.</p>
        <button class="btn-primary" style="margin-top:10px" onclick="hdrSearchGo()">Rechercher une carte</button>
      </section>${recent}</div>`;
    return;
  }

  // Ventes détectées
  const ds = d.detected?.success ? d.detected : null;
  const detected = `<button class="acc-card acc-click" onclick="accGo('veille','detected')">
      <div class="acc-k">Ventes détectées aujourd'hui</div>
      <div class="acc-v">${ds ? _accNum(ds.salesToday) : '—'}</div>
      <div class="acc-sub">${ds ? `${_accNum(ds.salesWeek)} sur 7 jours · ${_accNum(ds.rejectedWeek)} écartées · ${_accNum(ds.active)} annonces suivies (dont ${_accNum(ds.auctions)} enchères)` : 'Indisponible'}</div>
    </button>`;

  // Alertes Vinted
  const alerts = d.alerts?.alerts || [];
  const good = alerts.filter(a => a.verdict?.verdict === 'good');
  const nWatch = (d.watches?.watches || []).length;
  const vinted = `<button class="acc-card acc-click" onclick="accGo('veille','vinted')">
      <div class="acc-k">Vinted sous la cote</div>
      <div class="acc-v">${d.alerts ? _accNum(good.length) : '—'}</div>
      <div class="acc-sub">${d.alerts ? `${_accNum(alerts.length)} annonce${alerts.length > 1 ? 's' : ''} trouvée${alerts.length > 1 ? 's' : ''} · ${_accNum(nWatch)} alerte${nWatch > 1 ? 's' : ''} active${nWatch > 1 ? 's' : ''}` : 'Indisponible'}</div>
      ${good.slice(0, 3).map(a => `<div class="acc-line"><span>${escHtml(a.card_name || a.title || '')}</span><b>${fmtEur(a.price)}</b></div>`).join('')}
    </button>`;

  // Cartes suivies : celles qui bougent le plus sur 7 jours en premier
  const tr = Array.isArray(d.tracking) ? d.tracking : [];
  const rows = tr.map(t => ({ t, c: t.cote || {} }))
    .sort((a, b) => Math.abs(b.c.trend7 ?? -1) - Math.abs(a.c.trend7 ?? -1));
  const tracked = `<section class="acc-card acc-wide">
      <div class="acc-k">Cartes suivies (${tr.length}) <button class="acc-link" onclick="accGo('veille','suivi')">Tout voir</button></div>
      ${rows.length ? `<div class="acc-table"><div class="acc-tr acc-th"><span>Carte</span><span>Estimation</span><span>7 j</span><span>30 j</span></div>
      ${rows.slice(0, 8).map(({ t, c }) => {
        const est = c.estimate?.median ?? c.median;
        const ind = est == null && t.indicative ? t.indicative.value : null;
        const variant = t.variant && t.variant !== 'Normale' ? ` · ${escHtml(t.variant)}` : '';
        return `<div class="acc-tr"><span class="acc-row-name">${escHtml(t.cardName)} <span class="acc-num">${escHtml(t.cardNumber || '')}${variant}</span></span><span class="acc-row-val"${ind != null ? ' title="Indicatif : pas encore de vente, d\'après les annonces en ligne"' : ''}>${est != null ? fmtEur(est) : ind != null ? '≈ ' + fmtEur(ind) : '—'}${est != null && c.estimate && lowSalesHtml(c.estimate) ? ` <small>${lowSalesHtml(c.estimate)}</small>` : ''}</span><span>${_accTrend(c.trend7)}</span><span>${_accTrend(c.trend30)}</span></div>`;
      }).join('')}</div>` : '<div class="acc-empty">Aucune carte suivie.</div>'}
    </section>`;

  // Radar restock
  const rw = d.radar?.watches || [];
  const inStock = rw.filter(w => w.last_status === 'in_stock');
  const radar = `<button class="acc-card acc-click" onclick="accGo('veille','radar')">
      <div class="acc-k">Radar restock</div>
      <div class="acc-v">${d.radar ? _accNum(inStock.length) : '—'}</div>
      <div class="acc-sub">${d.radar ? `en stock sur ${_accNum(rw.length)} produit${rw.length > 1 ? 's' : ''} surveillé${rw.length > 1 ? 's' : ''}` : 'Indisponible'}</div>
      ${inStock.slice(0, 3).map(w => `<div class="acc-line"><span>${escHtml(w.label || w.url || '')}</span></div>`).join('')}
    </button>`;

  // Serveur
  const h = d.health?.success ? d.health : null;
  const cr = h?.crawlers || [];
  const bad = cr.filter(c => ['erreur', 'arret', 'bloque'].includes(c.status));
  const sd = h?.data?.sdDisk || h?.system?.disk;
  const q = h?.system?.ebayQuota;
  // 9 déc. 2026 : moins de 1 Go libre sur la carte SD = tuile en orange, et c'est écrit en premier
  const sdLow = sd && sd.freeMb < 1024;
  const server = `<button class="acc-card acc-click${bad.length ? ' acc-bad' : sdLow ? ' acc-warn' : ''}" onclick="accGo('reglages','sante')">
      <div class="acc-k">Serveur</div>
      <div class="acc-v acc-v-sm">${!h ? '—' : bad.length ? `${bad.length} tâche${bad.length > 1 ? 's' : ''} en erreur` : sdLow ? 'Carte SD presque pleine' : 'Tâches OK'}</div>
      <div class="acc-sub">${h ? [
        `${cr.filter(c => c.status === 'ok').length} OK, ${cr.filter(c => !['ok', 'erreur', 'arret', 'bloque'].includes(c.status)).length} en attente ou en pause`,
        sd ? `SD : ${(sd.freeMb / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Go libres` : '',
        q ? `eBay : ${_accNum(q.callsToday)} / ${_accNum(q.cap)} appels` : '',
      ].filter(Boolean).join(' · ') : 'Indisponible'}</div>
      ${bad.slice(0, 3).map(c => `<div class="acc-line"><span>${escHtml(c.label)}</span></div>`).join('')}
    </button>`;

  // 9 déc. 2026 (revues du jour) : « Sous la cote » (bonnes affaires eBay) en tête ; les tuiles des
  // fonctions mises de côté (alertes Vinted, radar) n'apparaissent que si elles servent
  const dl = d.deals?.success ? d.deals : null;
  const dealsList = (dl?.list || []).filter(x => x.gain == null || x.gain > 0);
  const deals = `<button class="acc-card acc-click" onclick="accGo('veille','deals')">
      <div class="acc-k">Sous la cote</div>
      <div class="acc-v">${dl && !dl.pending && !dl.computing ? _accNum(dealsList.length) : '—'}</div>
      <div class="acc-sub">${dl?.pending || dl?.computing ? 'Calcul en cours' : dl ? 'annonces eBay à 5 € ou plus, sous la cote, avec un gain après port' : 'Indisponible'}</div>
      ${dealsList.slice(0, 3).map(x => `<div class="acc-line"><span>${escHtml(x.card?.name || '')} ${escHtml(x.card?.number || '')}</span><b>${fmtEur(x.price)}</b></div>`).join('')}
    </button>`;
  const showVinted = nWatch > 0 || alerts.length > 0, showRadar = rw.length > 0;
  el.innerHTML = head + `<div class="acc-grid">${detected}${deals}${showVinted ? vinted : ''}${showRadar ? radar : ''}${server}${_accGoals(d.goals)}${tracked}${recent}</div>`;
}
