/* ── BDD.JS — base de données ── */

let bddData = [];
let bddPage = 1;
const BDD_PER_PAGE = 25;
let bddFilterQuery = '';
let bddGrouped = false;

async function loadBDD() {
  const el = document.getElementById('bddContent');
  if (!el) return;
  el.innerHTML = '<div class="loading-label" style="padding:20px;text-align:center">Chargement…</div>';
  try {
    const r = await fetch(`${API}/api/db`).then(r => r.json());
    bddData = r.data || [];
    bddPage = 1; bddFilterQuery = '';
    renderBDD();
  } catch { el.innerHTML = '<div class="no-res">Erreur de chargement</div>'; }
}

function bddRelDate(str) {
  if (!str) return '—';
  const d = new Date(str.replace(' ', 'T'));
  const diff = (Date.now() - d) / 1000;
  if (diff < 60) return 'à l\'instant';
  if (diff < 3600) return `il y a ${Math.floor(diff / 60)}min`;
  if (diff < 86400) return `il y a ${Math.floor(diff / 3600)}h`;
  if (diff < 86400 * 7) return `il y a ${Math.floor(diff / 86400)}j`;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
}

function bddGetFiltered() {
  const ql = bddFilterQuery.toLowerCase();
  let data = ql ? bddData.filter(r =>
    r.card_name.toLowerCase().includes(ql) ||
    (r.serie || '').toLowerCase().includes(ql) ||
    (r.note || '').toLowerCase().includes(ql)
  ) : bddData;
  if (bddGrouped) {
    const seen = new Map();
    [...data].reverse().forEach(row => {
      const key = (row.card_name + '|' + (row.card_number || '')).toLowerCase();
      if (!seen.has(key)) seen.set(key, { ...row, _count_entries: 1 });
      else seen.get(key)._count_entries++;
    });
    data = [...seen.values()].reverse();
  }
  return data;
}

function renderBDD() {
  const el = document.getElementById('bddContent');
  if (!el) return;

  const saveBtn = window._lastResults?.ebay?.results?.length
    ? `<button class="btn-test" onclick="saveCurrentToBDD()" style="margin-left:auto">Sauvegarder la dernière analyse${window._lastResults?.cardName ? ' (' + escHtml(window._lastResults.cardName) + ')' : ''}</button>`
    : '';

  if (!bddData.length) {
    el.innerHTML = `<div style="display:flex;align-items:center;gap:10px;margin-bottom:16px">${saveBtn}</div><div class="no-res">Aucune analyse sauvegardée</div>`;
    return;
  }

  const filtered = bddGetFiltered();
  const totalPages = Math.max(1, Math.ceil(filtered.length / BDD_PER_PAGE));
  if (bddPage > totalPages) bddPage = totalPages;
  const pageData = filtered.slice((bddPage - 1) * BDD_PER_PAGE, bddPage * BDD_PER_PAGE);

  const rows = pageData.map(row => {
    const hasSerie = row.serie && row.serie !== '—';
    const entriesLabel = row._count_entries > 1
      ? `<span style="font-size:11px;color:var(--t3);background:var(--bg2);border:1px solid var(--bd);border-radius:10px;padding:1px 5px;margin-left:6px">${row._count_entries}×</span>`
      : '';
    return `
    <tr class="bdd-row" id="bdd-row-${row.id}" style="border-bottom:1px solid rgba(255,255,255,0.04);transition:background 0.1s" onmouseenter="this.style.background='rgba(255,255,255,0.03)'" onmouseleave="this.style.background=''">
      <td style="padding:8px 10px">
        <div style="font-size:13px;color:var(--t1);font-weight:500">${escHtml(row.card_name)}${entriesLabel}</div>
        <div style="margin-top:2px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          ${row.card_number ? `<span style="font-size:11px;color:var(--t3)">#${escHtml(row.card_number)}</span>` : ''}
          ${hasSerie ? `<span style="font-size:11px;color:var(--ice2);opacity:0.7">${escHtml(row.serie)}</span>` : ''}
          ${row.note ? `<span style="font-size:11px;color:var(--t3);font-style:italic;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escHtml(row.note)}">${escHtml(row.note)}</span>` : ''}
        </div>
      </td>
      <td style="padding:8px 10px;text-align:right;white-space:nowrap">
        <div style="font-family:var(--fm);font-size:14px;color:var(--t1);font-weight:600">${fmtEur(row.median, row.currency)}</div>
        <div style="font-size:11px;color:var(--t3)">${row.source === 'cote' ? 'cote sur ventes' : row.source === 'annonces' ? 'prix demandés' : 'moy. ' + fmtEur(row.avg_price, row.currency)}</div>
      </td>
      <td style="padding:8px 10px;text-align:center">
        <span style="font-size:12px;color:var(--t3);background:var(--bg2);border:1px solid var(--bd);border-radius:10px;padding:2px 7px">${row.count || 0} ${row.source === 'annonces' ? 'annonce' + ((row.count || 0) > 1 ? 's' : '') : row.source === 'cote' || row.source === 'ventes' ? 'vente' + ((row.count || 0) > 1 ? 's' : '') : 'résultats'}</span>
      </td>
      <td style="padding:8px 10px;white-space:nowrap">
        <div style="font-size:13px;color:var(--t2)">${bddRelDate(row.created_at)}${row.created_at ? ` <span style="color:var(--t3)">· ${row.created_at.substring(0, 10).split('-').reverse().join('/')}</span>` : ''}</div>
      </td>
      <td style="padding:8px 10px">
        <div style="display:flex;gap:4px;justify-content:flex-end">
          <button onclick="showBDDChart(${jsArg(row.card_name)})" title="Historique prix" class="btn-ghost bdd-act">Courbe</button>
          <button onclick="editBDDRow(${row.id})" title="Modifier" class="btn-ghost bdd-act">Modifier</button>
          <button onclick="deleteBDDRow(${row.id})" title="Supprimer" aria-label="Supprimer" class="btn-ghost bdd-act bdd-del">✕</button>
        </div>
      </td>
    </tr>`;
  }).join('');

  const uniqueCards = new Set(bddData.map(r => (r.card_name + '|' + (r.card_number || '')).toLowerCase())).size;

  const btnStyle = 'background:transparent;border:1px solid var(--bd);color:var(--t2);padding:4px 10px;border-radius:3px;cursor:pointer;font-size:12px;font-family:var(--fm)';
  const btnDisabled = 'background:transparent;border:1px solid var(--bd);color:var(--t3);padding:4px 10px;border-radius:3px;font-size:12px;font-family:var(--fm);opacity:0.4;cursor:default';
  const pagination = totalPages <= 1 ? '' : `
    <div style="display:flex;align-items:center;justify-content:center;gap:8px;margin-top:14px;flex-wrap:wrap">
      <button onclick="bddPage=1;renderBDD()" ${bddPage === 1 ? 'disabled style="' + btnDisabled + '"' : 'style="' + btnStyle + '"'}>«</button>
      <button onclick="bddPage--;renderBDD()" ${bddPage === 1 ? 'disabled style="' + btnDisabled + '"' : 'style="' + btnStyle + '"'}>‹</button>
      <span style="font-size:12px;color:var(--t2);min-width:80px;text-align:center">Page ${bddPage} / ${totalPages}</span>
      <button onclick="bddPage++;renderBDD()" ${bddPage === totalPages ? 'disabled style="' + btnDisabled + '"' : 'style="' + btnStyle + '"'}>›</button>
      <button onclick="bddPage=${totalPages};renderBDD()" ${bddPage === totalPages ? 'disabled style="' + btnDisabled + '"' : 'style="' + btnStyle + '"'}>»</button>
    </div>`;

  el.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;flex-wrap:wrap">
      <input type="text" placeholder="Filtrer…" value="${escHtml(bddFilterQuery)}" oninput="filterBDD(this.value)" style="flex:1;min-width:150px;max-width:240px">
      <span style="font-size:12px;color:var(--t3)">${filtered.length} résultat(s) · ${uniqueCards} carte(s) unique(s)</span>
      <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--t2);cursor:pointer">
        <input type="checkbox" ${bddGrouped ? 'checked' : ''} onchange="bddGrouped=this.checked;bddPage=1;renderBDD()" style="cursor:pointer">
        Grouper par carte
      </label>
      ${saveBtn}
    </div>
    <div style="overflow-x:auto">
      <table id="bddTable" style="width:100%;border-collapse:collapse">
        <thead>
          <tr style="border-bottom:1px solid var(--bd)">
            <th style="padding:6px 10px;text-align:left;font-family:var(--fm);font-size:11px;letter-spacing:1px;text-transform:uppercase;color:var(--t3);font-weight:400">Carte</th>
            <th style="padding:6px 10px;text-align:right;font-family:var(--fm);font-size:11px;letter-spacing:1px;text-transform:uppercase;color:var(--t3);font-weight:400">Prix</th>
            <th style="padding:6px 10px;text-align:center;font-family:var(--fm);font-size:11px;letter-spacing:1px;text-transform:uppercase;color:var(--t3);font-weight:400">Ventes</th>
            <th style="padding:6px 10px;text-align:left;font-family:var(--fm);font-size:11px;letter-spacing:1px;text-transform:uppercase;color:var(--t3);font-weight:400">Date</th>
            <th style="padding:6px 10px;text-align:right;font-family:var(--fm);font-size:11px;letter-spacing:1px;text-transform:uppercase;color:var(--t3);font-weight:400"></th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    ${pagination}
    <div id="bddChart" style="margin-top:20px"></div>
    <div id="bddEditForm" style="margin-top:16px"></div>`;
}

function filterBDD(q) {
  bddFilterQuery = q;
  bddPage = 1;
  renderBDD();
}

async function deleteBDDRow(id) {
  if (!await confirmModal('Supprimer cette entrée ?', { okLabel: 'Supprimer', danger: true })) return;
  await fetch(`${API}/api/db/${id}`, { method: 'DELETE' });
  bddData = bddData.filter(r => r.id !== id);
  renderBDD();
  toast('Entrée supprimée');
}

function editBDDRow(id) {
  const row = bddData.find(r => r.id === id);
  if (!row) return;
  document.getElementById('bddEditForm').innerHTML = `
    <div style="background:var(--abg);border:1px solid var(--bd);border-radius:4px;padding:16px">
      <div style="font-family:var(--fm);font-size:11px;letter-spacing:2px;color:var(--ice2);margin-bottom:12px">MODIFIER #${id}</div>
      <div class="field-row" style="margin-bottom:10px">
        <div class="field"><label class="field-label">Nom</label><input type="text" id="edit-name" value="${escHtml(row.card_name)}"></div>
        <div class="field"><label class="field-label">Numéro</label><input type="text" id="edit-number" value="${escHtml(row.card_number || '')}"></div>
      </div>
      <div class="field-row" style="margin-bottom:10px">
        <div class="field"><label class="field-label">Série</label><input type="text" id="edit-serie" value="${escHtml(row.serie || '')}"></div>
        <div class="field"><label class="field-label">Moyenne</label><input type="text" id="edit-avg" value="${escHtml(String(row.avg_price || ''))}"></div>
      </div>
      <div class="field-row" style="margin-bottom:10px">
        <div class="field"><label class="field-label">Médiane</label><input type="text" id="edit-median" value="${escHtml(String(row.median || ''))}"></div>
        <div class="field"><label class="field-label">Note</label><input type="text" id="edit-note" value="${escHtml(row.note || '')}"></div>
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn-test" onclick="saveBDDEdit(${id})">Enregistrer</button>
        <button class="btn-test" onclick="document.getElementById('bddEditForm').innerHTML=''">Annuler</button>
      </div>
    </div>`;
  document.getElementById('bddEditForm').scrollIntoView({ behavior: 'smooth' });
}

async function saveBDDEdit(id) {
  const body = {
    card_name:   document.getElementById('edit-name').value,
    card_number: document.getElementById('edit-number').value,
    serie:       document.getElementById('edit-serie').value,
    avg_price:   document.getElementById('edit-avg').value,
    median:      document.getElementById('edit-median').value,
    note:        document.getElementById('edit-note').value,
  };
  const r = await fetch(`${API}/api/db/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  if (r.success) {
    toast('Modifié');
    document.getElementById('bddEditForm').innerHTML = '';
    await loadBDD();
  } else toast(r.error, 'err');
}

async function saveCurrentToBDD() {
  if (!window._lastResults?.ebay?.results?.length) return toast('Lance une analyse d\'abord', 'err');
  const d = window._lastResults;
  const body = {
    card_name: d.cardName,
    card_number: d.searchParams?.cardNumber || '',
    serie: d.displayName?.split('·')[1]?.trim() || '',
    results: d.ebay.results,
    note: ''
  };
  const r = await fetch(`${API}/api/db/save`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  if (r.success) { toast('Sauvegardé !'); loadBDD(); }
  else toast(r.error || 'Erreur', 'err');
}

async function showBDDChart(cardName) {
  const r = await fetch(`${API}/api/db/card/${encodeURIComponent(cardName)}`).then(r => r.json());
  const data = r.data || [];
  if (data.length < 2) return toast('Pas assez de données pour un graphique (min. 2)');

  const el = document.getElementById('bddChart');
  const w = 600, h = 120, pad = 30;
  const avgs = data.map(d => d.avg_price).filter(v => v > 0);
  const meds = data.map(d => d.median).filter(v => v > 0);
  const allVals = [...avgs, ...meds];
  const mn = Math.min(...allVals), mx = Math.max(...allVals);
  const range = mx - mn || 1;
  const dates = data.map(d => d.created_at?.substring(0, 10));
  const n = data.length;

  const polyAvg = data.map((d, i) => {
    const x = pad + (i / (n - 1)) * (w - pad * 2);
    const y = h - pad - ((d.avg_price - mn) / range) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  const polyMed = data.map((d, i) => {
    const x = pad + (i / (n - 1)) * (w - pad * 2);
    const y = h - pad - ((d.median - mn) / range) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  const cur = data[0]?.currency || '€';
  el.innerHTML = `
    <div style="background:var(--abg);border:1px solid var(--bd);border-radius:4px;padding:14px">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <div style="font-size:13px;font-weight:600;color:var(--t1)">Évolution · ${cardName}</div>
        <div style="display:flex;gap:12px;font-size:11px">
          <span style="color:var(--ice2)">── Moyenne</span>
          <span style="color:var(--fire2)">── Médiane</span>
        </div>
      </div>
      <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto">
        <line x1="${pad}" y1="${pad}" x2="${pad}" y2="${h - pad}" stroke="var(--bd)" stroke-width="0.5"/>
        <line x1="${pad}" y1="${h - pad}" x2="${w - pad}" y2="${h - pad}" stroke="var(--bd)" stroke-width="0.5"/>
        <text x="${pad - 4}" y="${pad + 4}" fill="var(--t3)" font-size="8" text-anchor="end">${fmtEur(mx, cur, 0)}</text>
        <text x="${pad - 4}" y="${h - pad + 4}" fill="var(--t3)" font-size="8" text-anchor="end">${fmtEur(mn, cur, 0)}</text>
        <polyline points="${polyAvg}" fill="none" stroke="var(--ice2)" stroke-width="1.5"/>
        <polyline points="${polyMed}" fill="none" stroke="var(--fire2)" stroke-width="1.5" stroke-dasharray="4 2"/>
        ${data.map((d, i) => {
          const x = pad + (i / (n - 1)) * (w - pad * 2);
          const y = h - pad - ((d.avg_price - mn) / range) * (h - pad * 2);
          return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="var(--ice2)" data-tip="${dates[i]} : ${fmtEur(d.avg_price, cur)}"/>`;
        }).join('')}
      </svg>
      <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--t3);margin-top:4px;padding:0 ${pad}px">
        <span>${dates[0]}</span><span>${dates[dates.length - 1]}</span>
      </div>
    </div>`;
  el.scrollIntoView({ behavior: 'smooth' });
}
