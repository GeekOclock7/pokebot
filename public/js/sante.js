/* ── SANTE.JS — page « Santé des tâches » (menu du compte, admin, 7 nov. 2026) ──
   État de chaque tâche de fond (crawlers eBay / Vinted / radar / catalogue / entretien),
   date de dernière mise à jour des données, état du Pi et erreurs récentes. Lu sur
   GET /api/health (réponse gardée 30 s côté serveur), relu toutes les 60 s tant que la
   page est ouverte et visible. Adresse directe : …/#sante (pratique en favori sur le téléphone).
   Ce fichier crée lui-même son volet (rien à ajouter dans common.js) et ses styles. */

let _hl = { prevTab: null, prevBtn: null, timer: null, data: null, filter: '', loading: false };

(function injectHealthCss() {
  if (document.getElementById('hlCss')) return;
  const css = `
.hl-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px}
.hl-head .goals-title{margin:0;margin-right:auto}
.hl-upd{font-size:12px;color:var(--t3)}
.hl-banner{display:flex;align-items:center;gap:10px;padding:12px 14px;border:1px solid var(--bd);border-radius:8px;background:var(--surface);margin-bottom:18px;font-size:14px;color:var(--t1)}
.hl-banner b{font-weight:600}
.hl-sec{font-size:13px;font-weight:600;color:var(--t2);margin:22px 0 10px;text-transform:none;letter-spacing:0}
.hl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px}
.hl-card{border:1px solid var(--bd);border-radius:8px;background:var(--surface);padding:12px 14px;min-width:0}
.hl-card.st-erreur,.hl-card.st-arret,.hl-card.st-bloque{border-color:color-mix(in srgb,var(--red) 45%,var(--bd))}
.hl-card.st-inactif,.hl-card.st-alerte{border-color:color-mix(in srgb,var(--fire2) 45%,var(--bd))}
.hl-top{display:flex;align-items:center;gap:8px;min-width:0}
.hl-name{font-size:14px;font-weight:600;color:var(--t1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hl-src{margin-left:auto;font-size:11px;color:var(--t3);border:1px solid var(--bd);border-radius:10px;padding:1px 8px;white-space:nowrap}
.hl-dot{width:9px;height:9px;border-radius:50%;flex:0 0 9px;background:var(--t3)}
.hl-dot.hd-ok{background:var(--green)}
.hl-dot.hd-warn{background:var(--fire2)}
.hl-dot.hd-bad{background:var(--red)}
.hl-dot.hd-idle{background:var(--t3)}
.hl-state{font-size:12px;margin-top:6px;color:var(--t2)}
.hl-state .s-ok{color:var(--green)}.hl-state .s-warn{color:var(--fire2)}.hl-state .s-bad{color:var(--red)}
.hl-line{font-size:12px;color:var(--t2);margin-top:6px;overflow-wrap:anywhere}
.hl-line .k{color:var(--t3)}
.hl-msg{font-size:12px;color:var(--t3);margin-top:4px;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.hl-err{font-size:12px;color:var(--red);margin-top:6px;overflow-wrap:anywhere}
.hl-desc{font-size:11px;color:var(--t3);margin-top:6px}
.hl-table{border:1px solid var(--bd);border-radius:8px;background:var(--surface);overflow:hidden}
.hl-row{display:flex;gap:12px;align-items:baseline;padding:9px 14px;border-bottom:1px solid var(--bd);font-size:13px}
.hl-row:last-child{border-bottom:0}
.hl-row .l{color:var(--t2);flex:1 1 auto;min-width:0}
.hl-row .v{color:var(--t1);text-align:right;white-space:nowrap}
.hl-row .v small{display:block;color:var(--t3);font-size:11px}
.hl-row .v.s-warn{color:var(--fire2)}.hl-row .v.s-bad{color:var(--red)}.hl-row .v.s-ok{color:var(--green)}
.hl-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px}
.hl-tile{border:1px solid var(--bd);border-radius:8px;background:var(--surface);padding:10px 12px;min-width:0}
.hl-tile .t{font-size:11px;color:var(--t3)}
.hl-tile .n{font-size:16px;font-weight:600;color:var(--t1);margin-top:3px;overflow-wrap:anywhere}
.hl-tile .d{font-size:11px;color:var(--t3);margin-top:2px}
.hl-tile .n.s-warn{color:var(--fire2)}.hl-tile .n.s-bad{color:var(--red)}
.hl-errbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px}
.hl-errbar select{height:32px;width:auto;flex:0 1 320px;border:1px solid var(--ibd);border-radius:4px;background:var(--ibg);color:var(--t1);font-size:13px;padding:0 8px;max-width:100%}
.hl-errs{border:1px solid var(--bd);border-radius:8px;background:var(--surface)}
.hl-e{padding:9px 14px;border-bottom:1px solid var(--bd);font-size:12px}
.hl-e:last-child{border-bottom:0}
.hl-e-top{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;color:var(--t3)}
.hl-e-top b{color:var(--t2);font-weight:600}
.hl-e-n{border:1px solid var(--bd);border-radius:10px;padding:0 6px;font-size:11px}
.hl-e-line{color:var(--t1);margin-top:3px;overflow-wrap:anywhere;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
.hl-e.warn .hl-e-line{color:var(--t2)}
.hl-empty{padding:16px 14px;color:var(--t3);font-size:13px}
@media (max-width:600px){
  .hl-grid{grid-template-columns:1fr}
  .hl-tiles{grid-template-columns:1fr 1fr}
  .hl-row{padding:9px 12px}
  .hl-card{padding:11px 12px}
  .hl-desc{display:none}
}`;
  const st = document.createElement('style');
  st.id = 'hlCss'; st.textContent = css;
  document.head.appendChild(st);
})();

const HL_STATUS = {
  ok:      { dot: 'hd-ok',   cls: 's-ok',   txt: 'OK' },
  attente: { dot: 'hd-idle', cls: '',       txt: 'En attente' },
  pause:   { dot: 'hd-idle', cls: '',       txt: 'En pause' },
  inactif: { dot: 'hd-warn', cls: 's-warn', txt: 'Inactive' },
  alerte:  { dot: 'hd-warn', cls: 's-warn', txt: 'Erreurs fréquentes' },
  erreur:  { dot: 'hd-bad',  cls: 's-bad',  txt: 'Erreur' },
  bloque:  { dot: 'hd-bad',  cls: 's-bad',  txt: 'Bloquée' },
  arret:   { dot: 'hd-bad',  cls: 's-bad',  txt: 'Arrêtée' },
};

// « il y a 3 min » ; accepte ms, ISO ou « AAAA-MM-JJ HH:MM:SS » (heure locale du Pi)
function hlTime(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v;
  const s = String(v);
  const t = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s) ? new Date(s.replace(' ', 'T')).getTime() : new Date(s).getTime();
  return Number.isFinite(t) ? t : null;
}
function hlAgo(v) {
  const t = hlTime(v);
  if (!t) return 'jamais';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return s < 5 ? "à l'instant" : `il y a ${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `il y a ${h} h${m % 60 && h < 10 ? ' ' + String(m % 60).padStart(2, '0') : ''}`;
  return `il y a ${Math.round(h / 24)} j`;
}
function hlDate(v) {
  const t = hlTime(v);
  if (!t) return '';
  const d = new Date(t), today = new Date();
  const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `aujourd'hui ${hm}`;
  const y = new Date(today); y.setDate(today.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `hier ${hm}`;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + ' ' + hm;
}
function hlDur(ms) {
  if (ms == null) return '';
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 1000);
  return s < 120 ? `${s} s` : `${Math.round(s / 60)} min`;
}
function hlUptime(sec) {
  const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
  return d ? `${d} j ${h} h` : h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}
const hlAgeCls = (v, warnH, badH) => {
  const t = hlTime(v);
  if (!t) return 's-bad';
  const h = (Date.now() - t) / 3600000;
  return h > badH ? 's-bad' : h > warnH ? 's-warn' : '';
};

function openHealthPanel() {
  document.getElementById('userMenu')?.remove();
  const area = document.getElementById('contentArea');
  if (!area) return;
  let pane = document.getElementById('tab-sante');
  if (!pane) {
    pane = document.createElement('div');
    pane.className = 'tab-pane'; pane.id = 'tab-sante';
    pane.innerHTML = '<div id="healthContent"><div class="no-res">Chargement…</div></div>';
    area.appendChild(pane);
  }
  if (!pane.classList.contains('active')) {
    const activeBtn = document.querySelector('.tab-btn.active');
    const activePane = document.querySelector('.tab-pane.active');
    _hl.prevBtn = activeBtn;
    _hl.prevTab = activePane?.id?.replace('tab-', '') || null;
  }
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  pane.classList.add('active');
  if (typeof applySectionUI === 'function') applySectionUI('menu');
  window.scrollTo({ top: 0 });
  try { if (location.hash !== '#sante') history.replaceState(null, '', '#sante'); } catch {}
  renderHealth();
  loadHealth();
  clearInterval(_hl.timer);
  _hl.timer = setInterval(() => {
    if (!document.getElementById('healthContent') || !document.getElementById('tab-sante')?.classList.contains('active')) { stopHealthPoll(); return; }
    if (!document.hidden) loadHealth();
  }, 60000);
}
function stopHealthPoll() {
  clearInterval(_hl.timer); _hl.timer = null;
  try { if (location.hash === '#sante') history.replaceState(null, '', location.pathname + location.search); } catch {}
}
function closeHealthPanel() {
  stopHealthPoll();
  if (_hl.prevTab && _hl.prevBtn && document.body.contains(_hl.prevBtn)) switchTab(_hl.prevTab, _hl.prevBtn);
  else {
    const firstBtn = document.querySelector('.tab-btn:not([style*="none"])');
    if (firstBtn) firstBtn.click();
  }
  _hl.prevTab = null; _hl.prevBtn = null;
}

async function loadHealth(fresh) {
  if (_hl.loading) return;
  _hl.loading = true;
  const btn = document.getElementById('hlRefresh');
  if (btn) btn.disabled = true;
  try {
    const d = await fetch('/api/health' + (fresh ? '?fresh=1' : ''), { credentials: 'include' }).then(r => r.json());
    if (d && d.success) _hl.data = d;
    else if (!_hl.data) _hl.error = 'Impossible de lire l’état du serveur';
  } catch { if (!_hl.data) _hl.error = 'Serveur injoignable'; }
  _hl.loading = false;
  renderHealth();
}

async function clearHealthErrors() {
  const ok = typeof confirmModal === 'function'
    ? await confirmModal('Vider la liste des erreurs récentes ? Les tâches ne sont pas touchées.', { okLabel: 'Vider' })
    : true;
  if (!ok) return;
  const d = await fetch('/api/health/clear-errors', { method: 'POST', credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  if (d.success) { if (typeof toast === 'function') toast('Erreurs effacées'); loadHealth(true); }
  else if (typeof toast === 'function') toast('Échec', 'err');
}

function hlSetFilter(v) { _hl.filter = v; renderHealth(); }

function renderHealth() {
  const el = document.getElementById('healthContent');
  if (!el) return;
  const d = _hl.data;
  const head = `<div class="hl-head">
      <h2 class="goals-title">Santé des tâches</h2>
      <span class="hl-upd">${d ? 'Relu ' + hlAgo(d.at) : ''}</span>
      <button class="btn-ghost" id="hlRefresh" onclick="loadHealth(true)" ${_hl.loading ? 'disabled' : ''}>Actualiser</button>
      <button class="btn-test btn-inline" onclick="closeHealthPanel()">← Retour</button>
    </div>`;
  if (!d) { el.innerHTML = head + `<div class="no-res">${_hl.error ? escHtml(_hl.error) : 'Chargement…'}</div>`; return; }

  const crawlers = d.crawlers || [];
  const bad = crawlers.filter(c => ['erreur', 'arret', 'bloque'].includes(c.status));
  const warn = crawlers.filter(c => ['inactif', 'alerte'].includes(c.status));
  const sys = d.system || {};
  const thr = parseInt(sys.throttled || '0', 16) || 0;
  let banner;
  if (bad.length) banner = `<span class="hl-dot hd-bad"></span><span><b>${bad.length} tâche${bad.length > 1 ? 's' : ''} en erreur</b> : ${bad.map(c => escHtml(c.label)).join(', ')}</span>`;
  else if (warn.length) banner = `<span class="hl-dot hd-warn"></span><span><b>${warn.length} tâche${warn.length > 1 ? 's' : ''} à surveiller</b> : ${warn.map(c => escHtml(c.label)).join(', ')}</span>`;
  else banner = `<span class="hl-dot hd-ok"></span><span><b>Tout tourne normalement</b> · ${crawlers.filter(c => c.status === 'ok').length} tâches actives</span>`;

  const cards = crawlers.map(c => {
    const st = HL_STATUS[c.status] || HL_STATUS.ok;
    const work = c.running ? 'en cours' : c.lastWorkAt ? `${hlAgo(c.lastWorkAt)}${c.lastDurMs != null ? ' · ' + hlDur(c.lastDurMs) : ''}` : 'aucune depuis le démarrage';
    const err = c.lastError && c.lastErrorAt && (Date.now() - c.lastErrorAt < 24 * 3600000)
      ? `<div class="hl-err" title="${escHtml(hlDate(c.lastErrorAt))}">${escHtml(hlAgo(c.lastErrorAt))} : ${escHtml(c.lastError)}</div>` : '';
    return `<div class="hl-card st-${c.status}">
      <div class="hl-top"><span class="hl-dot ${st.dot}"></span><span class="hl-name" title="${escHtml(c.label)}">${escHtml(c.label)}</span><span class="hl-src">${escHtml(c.src)}</span></div>
      <div class="hl-state"><span class="${st.cls}">${st.txt}</span>${c.reason && c.status !== 'ok' ? ' · ' + escHtml(c.reason) : ''}</div>
      <div class="hl-line"><span class="k">Dernière activité :</span> ${escHtml(work)}${c.errors24 ? ` · <span class="${c.errors24 >= 10 ? 's-warn' : ''}" style="color:var(--fire2)">${c.errors24} erreur${c.errors24 > 1 ? 's' : ''} / 24 h</span>` : ''}</div>
      ${c.lastMsg ? `<div class="hl-msg" title="${escHtml(c.lastMsg)}">${escHtml(c.lastMsg)}</div>` : ''}
      ${err}
      <div class="hl-desc">${escHtml(c.desc || '')}</div>
    </div>`;
  }).join('');

  // Dernières mises à jour des données
  const dt = d.data || {};
  const row = (label, v, cls = '', extra = '') => `<div class="hl-row"><span class="l">${label}</span><span class="v ${cls}">${escHtml(v ? hlAgo(v) : 'jamais')}<small>${escHtml(extra || (v ? hlDate(v) : ''))}</small></span></div>`;
  const bk = dt.backup;
  let backupRows = '';
  if (bk) {
    const age = bk.ageHorsSdH;
    const cls = !bk.ok || bk.erreur ? 's-bad' : age != null && age > 48 ? 's-bad' : age != null && age > 30 ? 's-warn' : 's-ok';
    backupRows += row('Dernière copie de la base hors carte SD', bk.horsSdAt, cls, bk.erreur ? 'Erreur : ' + bk.erreur : (bk.horsSdAt ? hlDate(bk.horsSdAt) : ''));
    if (bk.usb) backupRows += `<div class="hl-row"><span class="l">Clé USB</span><span class="v ${bk.usb.presente ? '' : 's-warn'}">${bk.usb.presente ? 'branchée' : 'absente'}<small>${bk.usb.presente && bk.usb.libre_mo != null ? Math.round(bk.usb.libre_mo).toLocaleString('fr-FR') + ' Mo libres' : ''}</small></span></div>`;
  }
  if (dt.pcBackupAt || !bk) backupRows += row('Dernière sauvegarde vers le PC', dt.pcBackupAt, hlAgeCls(dt.pcBackupAt, 12, 48));
  const sd = dt.sdDisk;
  if (sd) {
    const sdCls = sd.freeMb < 300 ? 's-bad' : sd.freeMb < 600 ? 's-warn' : 's-ok';
    backupRows += `<div class="hl-row"><span class="l">Place libre sur la carte SD</span><span class="v ${sdCls}">${sd.freeMb.toLocaleString('fr-FR')} Mo<small>sur ${sd.totalMb.toLocaleString('fr-FR')} Mo · base ${sd.dbMb.toLocaleString('fr-FR')} Mo</small></span></div>`;
  }

  const dataRows = [
    row('Nouvelle annonce eBay trouvée', dt.ebay?.newListingAt, hlAgeCls(dt.ebay?.newListingAt, 3, 12)),
    row('Vente eBay détectée', dt.ebay?.saleAt, hlAgeCls(dt.ebay?.saleAt, 12, 48)),
    row('Nouvelle annonce Vinted trouvée', dt.vinted?.newListingAt, hlAgeCls(dt.vinted?.newListingAt, 12, 48)),
    row('Vente Vinted détectée', dt.vinted?.saleAt, hlAgeCls(dt.vinted?.saleAt, 24, 72)),
    row('Vente enregistrée (Analyse / Suivi)', dt.soldItemAt, hlAgeCls(dt.soldItemAt, 24, 72)),
    row('Série repérée sur eBay', dt.seriesScanAt, hlAgeCls(dt.seriesScanAt, 6, 24), dt.seriesScanning ? 'en cours : ' + dt.seriesScanning : ''),
    row('Catalogue TCGdex relu en entier', dt.catalogAt, hlAgeCls(dt.catalogAt, 8 * 24, 15 * 24), dt.catalogBusy ? 'mise à jour en cours' : ''),
  ].join('');

  // Système
  const tile = (t, n, dsc = '', cls = '') => `<div class="hl-tile"><div class="t">${t}</div><div class="n ${cls}">${n}</div>${dsc ? `<div class="d">${dsc}</div>` : ''}</div>`;
  let power = 'OK', powerCls = '', powerD = 'rien depuis le démarrage';
  if (sys.throttled == null) { power = '—'; powerD = 'non disponible'; }
  else if (thr & 0x1) { power = 'Sous-tension'; powerCls = 's-bad'; powerD = 'en ce moment'; }
  else if (thr & 0x4) { power = 'Bridé'; powerCls = 's-bad'; powerD = 'processeur ralenti en ce moment'; }
  else if (thr & 0x50000) { power = 'Sous-tension'; powerCls = 's-warn'; powerD = 'depuis le démarrage (' + escHtml(sys.throttled) + ')'; }
  const disk = sys.disk;
  const diskPct = disk ? Math.round(100 - disk.freeMb / disk.totalMb * 100) : null;
  const q = sys.ebayQuota || {};
  const qPct = q.cap ? Math.round(q.callsToday / q.cap * 100) : 0;
  const tiles = [
    tile('En ligne depuis', escHtml(hlUptime(Math.round((Date.now() - sys.startedAt) / 1000))), 'Pi allumé depuis ' + escHtml(hlUptime(sys.osUptimeS || 0))),
    tile('Mémoire', `${sys.memAvailMb ?? '—'} Mo libres`, `node ${sys.nodeMb} Mo / ${sys.memTotalMb} Mo`, sys.memAvailMb != null && sys.memAvailMb < 120 ? 's-warn' : ''),
    tile('Carte SD', disk ? `${disk.freeMb.toLocaleString('fr-FR')} Mo libres` : '—', disk ? `utilisée à ${diskPct} %` : '', disk && disk.freeMb < 500 ? 's-bad' : disk && diskPct >= 88 ? 's-warn' : ''),
    tile('Base de données', sys.dbMb != null ? `${sys.dbMb} Mo` : '—', 'prices.db'),
    tile('Alimentation', power, powerD, powerCls),
    tile('Quota eBay du jour', `${(q.callsToday || 0).toLocaleString('fr-FR')} / ${(q.cap || 0).toLocaleString('fr-FR')}`, `${qPct} % · dernière tâche eBay ${escHtml(hlAgo(sys.lastEbayWorkAt))}`, qPct >= 100 ? 's-warn' : ''),
    tile('Bot Discord', sys.discord ? 'Connecté' : 'Déconnecté', '', sys.discord ? '' : 's-bad'),
    tile('Charge du processeur', (sys.load || []).map(x => String(x).replace('.', ',')).join(' · ') || '—', '1 · 5 · 15 min (4 cœurs)', (sys.load?.[1] || 0) > 3.5 ? 's-warn' : ''),
  ];
  if (sys.pauses?.length) tiles.push(tile('Pause anti-blocage', sys.pauses.map(p => escHtml(p.method)).join(', '),
    'jusqu’à ' + sys.pauses.map(p => new Date(p.until).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })).join(', '), 's-warn'));
  if (!sys.seriesAuto) tiles.push(tile('Séries automatiques', 'En pause', 'réglable dans Suivi des prix', 's-warn'));

  // Erreurs récentes
  const errs = (d.errors || []).filter(e => !_hl.filter || (e.key || '_') === _hl.filter);
  const keys = [...new Map((d.errors || []).map(e => [e.key || '_', e.label])).entries()];
  const errList = errs.length ? errs.map(e => `<div class="hl-e ${e.level === 'warn' ? 'warn' : ''}">
      <div class="hl-e-top"><span title="${escHtml(hlDate(e.t))}">${escHtml(hlDate(e.t))}</span><b>${escHtml(e.label)}</b>${e.level === 'warn' ? '<span>avertissement</span>' : ''}${e.n > 1 ? `<span class="hl-e-n" title="depuis ${escHtml(hlDate(e.first))}">× ${e.n}</span>` : ''}</div>
      <div class="hl-e-line">${escHtml(e.line)}</div>
    </div>`).join('') : '<div class="hl-empty">Aucune erreur récente.</div>';

  el.innerHTML = head + `
    <div class="hl-banner">${banner}</div>
    <div class="hl-sec">Tâches de fond</div>
    <div class="hl-grid">${cards}</div>
    <div class="hl-sec">Dernières mises à jour des données</div>
    <div class="hl-table">${dataRows}</div>
    <div class="hl-sec">Sauvegardes</div>
    <div class="hl-table">${backupRows}</div>
    <div class="hl-sec">Raspberry Pi</div>
    <div class="hl-tiles">${tiles.join('')}</div>
    <div class="hl-sec">Erreurs récentes</div>
    <div class="hl-errbar">
      <select onchange="hlSetFilter(this.value)" aria-label="Filtrer par tâche">
        <option value="">Toutes les tâches (${(d.errors || []).length})</option>
        ${keys.map(([k, l]) => `<option value="${escHtml(k)}" ${k === _hl.filter ? 'selected' : ''}>${escHtml(l)}</option>`).join('')}
      </select>
      ${(d.errors || []).length ? '<button class="btn-ghost" onclick="clearHealthErrors()">Vider la liste</button>' : ''}
    </div>
    <div class="hl-errs">${errList}</div>`;
}

// …/#sante : ouvre la page dès que le compte admin est connu (favori sur le téléphone)
(function healthFromHash() {
  if (location.hash !== '#sante') return;
  let tries = 0;
  const t = setInterval(() => {
    tries++;
    const ready = typeof _currentUser !== 'undefined' && _currentUser && document.getElementById('contentArea')?.querySelector('.tabs');
    if (ready) { clearInterval(t); if (_currentUser.role === 'admin') openHealthPanel(); }
    else if (tries > 40) clearInterval(t);
  }, 250);
})();
