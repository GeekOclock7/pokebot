/* ── TABLEAU.JS — onglet « Mes tableaux » (section Collection, 5 nov. 2026) ──
   Petits tableurs perso, plusieurs tableaux nommés (créer / renommer / supprimer,
   routes /api/sheets). Une ligne = un nom de carte, un prix, une note, tous tapés
   à la main. Rien n'est recherché ni calculé à part le total. Chaque cellule est
   enregistrée sur le Pi (table perso_sheet de prices.db, routes /api/sheet) dès
   qu'on la quitte, ou après une courte pause de frappe.
   Clavier : Entrée = ligne suivante (en bas : crée une ligne et repart du nom), flèches haut/bas =
   ligne précédente/suivante, Tab = cellule suivante. */

let _sh = { sheets: [], cur: null, rows: [], loaded: false, filter: '', sort: '', dir: 1, lastDeleted: null, renaming: false, confirmDel: false };
try {
  const saved = JSON.parse(localStorage.getItem('pb-sheet') || '{}');
  if (saved.sort) { _sh.sort = saved.sort; _sh.dir = saved.dir === -1 ? -1 : 1; }
  if (saved.cur) _sh.cur = Number(saved.cur);
} catch {}
const _shSavePrefs = () => { try { localStorage.setItem('pb-sheet', JSON.stringify({ sort: _sh.sort, dir: _sh.dir, cur: _sh.cur })); } catch {} };
const _shTimers = {};      // id ligne → minuterie d'enregistrement
const _shPending = {};     // id ligne → champs à envoyer
let _shInFlight = 0, _shError = '';
const SH_COLS = ['name', 'price', 'note'];

// « 12,5 » → 12.5 ; vide → null ; texte non numérique → NaN
function shParsePrice(v) {
  const t = String(v ?? '').replace(/[\s  €]/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}
const shFmtPrice = n => n == null || n === '' ? '' : Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const shFmtEur = n => Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

async function loadSheetTab() {
  const el = document.getElementById('sheetContent');
  if (!el) return;
  if (!_sh.loaded) {
    el.innerHTML = '<div class="no-res">Chargement…</div>';
    const d = await fetch('/api/sheets', { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
    if (!d.success || !d.sheets?.length) { el.innerHTML = '<div class="no-res">Impossible de charger les tableaux</div>'; return; }
    _sh.sheets = d.sheets;
    if (!_sh.sheets.some(x => x.id === _sh.cur)) _sh.cur = _sh.sheets[0].id;
    if (!await shLoadRows()) { el.innerHTML = '<div class="no-res">Impossible de charger le tableau</div>'; return; }
    _sh.loaded = true;
  }
  renderSheetShell();
}

async function shLoadRows() {
  const d = await fetch('/api/sheet?sheet=' + _sh.cur, { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  if (!d.success) return false;
  _sh.rows = d.rows || [];
  return true;
}

const shCurSheet = () => _sh.sheets.find(x => x.id === _sh.cur);

// Garde le nombre de lignes / total de l'onglet du tableau à jour sans recharger
function shSyncCurStats() {
  const cur = shCurSheet();
  if (!cur) return;
  cur.count = _sh.rows.length;
  cur.total = _sh.rows.reduce((t, r) => t + (r.price || 0), 0);
  const chip = document.querySelector(`.sh-tab[data-sheet="${cur.id}"] .sh-tab-n`);
  if (chip) chip.textContent = cur.count;
}

async function shPickSheet(id) {
  if (id === _sh.cur) return;
  await shFlushAll();
  _sh.cur = id; _sh.filter = ''; _sh.lastDeleted = null; _sh.renaming = false; _sh.confirmDel = false;
  _shSavePrefs();
  if (!await shLoadRows()) { _shError = 'Impossible de charger le tableau'; }
  renderSheetShell();
}

async function shNewSheet() {
  await shFlushAll();
  const d = await fetch('/api/sheets', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({})
  }).then(r => r.json()).catch(() => ({}));
  if (!d.success) { _shError = d.error || 'Impossible de créer le tableau'; shUpdateStatus(); return; }
  _shError = '';
  _sh.sheets.push({ id: d.id, name: d.name, count: 0, total: null });
  _sh.cur = d.id; _sh.rows = []; _sh.filter = ''; _sh.lastDeleted = null; _sh.confirmDel = false;
  _sh.renaming = true; // on propose tout de suite de le nommer
  _shSavePrefs();
  renderSheetShell();
}

function shStartRename() { _sh.renaming = true; _sh.confirmDel = false; renderSheetShell(); }

async function shSaveRename(input, cancel) {
  if (!_sh.renaming) return;
  _sh.renaming = false;
  const cur = shCurSheet();
  const name = (input?.value || '').replace(/\s+/g, ' ').trim();
  if (!cancel && cur && name && name !== cur.name) {
    const d = await fetch('/api/sheets/' + cur.id, {
      method: 'PUT', credentials: 'include',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name })
    }).then(r => r.json()).catch(() => ({}));
    if (d.success) { cur.name = d.name; _shError = ''; } else _shError = 'Impossible de renommer le tableau';
  }
  renderSheetShell();
}

function shRenameKey(e, input) {
  if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
  else if (e.key === 'Escape') { e.preventDefault(); input.dataset.cancel = '1'; input.blur(); }
}

async function shDeleteSheet() {
  const cur = shCurSheet();
  if (!cur) return;
  if (!_sh.confirmDel) { _sh.confirmDel = true; renderSheetShell(); return; }
  _sh.confirmDel = false;
  const d = await fetch('/api/sheets/' + cur.id, { method: 'DELETE', credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  if (!d.success) { _shError = 'Impossible de supprimer le tableau'; renderSheetShell(); return; }
  _shError = '';
  for (const r of _sh.rows) { clearTimeout(_shTimers[r.id]); delete _shPending[r.id]; }
  _sh.loaded = false; _sh.cur = null; _sh.lastDeleted = null;
  await loadSheetTab(); // recharge la liste (un tableau vide est recréé s'il n'en reste aucun)
  _shSavePrefs();
}

function renderSheetShell() {
  const el = document.getElementById('sheetContent');
  if (!el) return;
  const cur = shCurSheet();
  el.innerHTML = `
    <div class="ct-head">
      <h2 class="goals-title page-title" style="margin:0">Mes tableaux</h2>
      <div class="ct-sub">Tes tableaux perso : tape le nom d'une carte et son prix. Tout est enregistré automatiquement. Entrée passe à la ligne suivante (et en crée une à la fin), les flèches haut/bas changent de ligne. Pour déplacer une ligne : glisse-la par son numéro, ou utilise ↑ ↓ (Alt + ↑ ↓ au clavier).</div>
    </div>
    <div class="sh-tabs" role="tablist">
      ${_sh.sheets.map(x => `<button class="sh-tab${x.id === _sh.cur ? ' on' : ''}" data-sheet="${x.id}" role="tab" aria-selected="${x.id === _sh.cur}" onclick="shPickSheet(${x.id})">${escHtml(x.name)} <span class="sh-tab-n">${x.count || 0}</span></button>`).join('')}
      <button class="sh-tab sh-tab-add" onclick="shNewSheet()">+ Nouveau tableau</button>
    </div>
    <div class="sh-sheet-head">
      ${_sh.renaming
        ? `<input id="shRename" class="sh-rename" value="${escHtml(cur?.name || '')}" maxlength="80" aria-label="Nom du tableau" onkeydown="shRenameKey(event,this)" onblur="shSaveRename(this, this.dataset.cancel==='1')">`
        : `<span class="sh-sheet-name">${escHtml(cur?.name || '')}</span>
           <button class="btn-ghost" onclick="shStartRename()">Renommer</button>
           ${_sh.confirmDel
             ? `<button class="btn-ghost sh-danger" onclick="shDeleteSheet()">Confirmer : supprimer « ${escHtml(cur?.name || '')} » et ses ${_sh.rows.length} ligne${_sh.rows.length > 1 ? 's' : ''}</button>
                <button class="btn-ghost" onclick="_sh.confirmDel=false;renderSheetShell()">Annuler</button>`
             : `<button class="btn-ghost" onclick="shDeleteSheet()">Supprimer ce tableau</button>`}`}
    </div>
    <div class="ct-toolbar">
      <button class="btn-primary" onclick="shAddRow()">+ Ajouter une ligne</button>
      <input id="shFilter" type="search" placeholder="Filtrer…" value="${escHtml(_sh.filter)}" oninput="_sh.filter=this.value;renderSheetBody()">
      <button class="btn-ghost" onclick="shExportCsv()">Exporter (CSV)</button>
      <span id="shStatus" class="sh-status" aria-live="polite"></span>
    </div>
    <div class="sh-wrap">
      <table class="sh-table">
        <colgroup><col class="sh-c-n"><col class="sh-c-name"><col class="sh-c-price"><col class="sh-c-note"><col class="sh-c-del"></colgroup>
        <thead><tr>
          <th class="sh-n">#</th>
          ${shTh('name', 'Nom de la carte')}
          ${shTh('price', 'Prix (€)', 'sh-r')}
          ${shTh('note', 'Note')}
          <th></th>
        </tr></thead>
        <tbody id="shBody"></tbody>
        <tfoot><tr>
          <td></td><td id="shCount" class="sh-foot"></td><td id="shTotal" class="sh-foot sh-r"></td><td colspan="2"></td>
        </tr></tfoot>
      </table>
    </div>`;
  renderSheetBody();
  shUpdateStatus();
  if (_sh.renaming) { const i = document.getElementById('shRename'); i?.focus(); i?.select(); }
}

function shTh(col, label, cls = '') {
  const arrow = _sh.sort === col ? (_sh.dir === 1 ? ' ▲' : ' ▼') : '';
  return `<th class="sh-sortable ${cls}" onclick="shSortBy('${col}')" title="Trier">${label}${arrow}</th>`;
}

function shSortBy(col) {
  // 1er clic croissant, 2e décroissant, 3e retour à l'ordre de saisie
  if (_sh.sort !== col) { _sh.sort = col; _sh.dir = 1; }
  else if (_sh.dir === 1) _sh.dir = -1;
  else { _sh.sort = ''; _sh.dir = 1; }
  _shSavePrefs();
  renderSheetShell();
}

function shVisibleRows() {
  let rows = _sh.rows.slice();
  const f = _sh.filter.trim().toLowerCase();
  if (f) rows = rows.filter(r => (r.name || '').toLowerCase().includes(f) || (r.note || '').toLowerCase().includes(f) || shFmtPrice(r.price).includes(f));
  if (_sh.sort) {
    const c = _sh.sort, d = _sh.dir;
    rows.sort((a, b) => {
      if (c === 'price') {
        if (a.price == null && b.price == null) return 0;
        if (a.price == null) return 1;           // vides toujours en bas
        if (b.price == null) return -1;
        return (a.price - b.price) * d;
      }
      const x = (a[c] || ''), y = (b[c] || '');
      if (!x && y) return 1;
      if (x && !y) return -1;
      return x.localeCompare(y, 'fr', { sensitivity: 'base', numeric: true }) * d;
    });
  }
  return rows;
}

function renderSheetBody() {
  const body = document.getElementById('shBody');
  if (!body) return;
  const rows = shVisibleRows();
  if (!_sh.rows.length) {
    body.innerHTML = `<tr><td colspan="5" class="sh-empty">Ce tableau est vide. Clique sur « Ajouter une ligne » pour commencer.</td></tr>`;
  } else if (!rows.length) {
    body.innerHTML = `<tr><td colspan="5" class="sh-empty">Aucune ligne ne correspond au filtre.</td></tr>`;
  } else {
    body.innerHTML = rows.map((r, i) => `
      <tr data-id="${r.id}">
        <td class="sh-n${_sh.sort ? '' : ' sh-grip'}" ${_sh.sort ? '' : 'onmousedown="this.parentNode.draggable=true" title="Glisser pour déplacer la ligne"'}><span class="sh-num">${i + 1}</span><span class="sh-grip-ico" aria-hidden="true">⠿</span></td>
        <td><input class="sh-cell" data-col="name" value="${escHtml(r.name || '')}" maxlength="200" aria-label="Nom de la carte" oninput="shOnInput(this)" onblur="shFlush(${r.id})" onkeydown="shOnKey(event,this)"></td>
        <td><input class="sh-cell sh-r" data-col="price" value="${escHtml(shFmtPrice(r.price))}" inputmode="decimal" aria-label="Prix" oninput="shOnInput(this)" onblur="shOnPriceBlur(this);shFlush(${r.id})" onkeydown="shOnKey(event,this)"></td>
        <td><input class="sh-cell" data-col="note" value="${escHtml(r.note || '')}" maxlength="500" aria-label="Note" oninput="shOnInput(this)" onblur="shFlush(${r.id})" onkeydown="shOnKey(event,this)"></td>
        <td class="sh-del-cell"><span class="sh-actions">
          <button class="sh-mv" data-mv="up" onclick="shMoveStep(${r.id},-1,this)" ${_sh.sort || i === 0 ? 'disabled' : ''} title="${_sh.sort ? 'Enlève le tri pour déplacer les lignes' : 'Monter la ligne (Alt + ↑)'}" aria-label="Monter la ligne">↑</button>
          <button class="sh-mv" data-mv="down" onclick="shMoveStep(${r.id},1,this)" ${_sh.sort || i === rows.length - 1 ? 'disabled' : ''} title="${_sh.sort ? 'Enlève le tri pour déplacer les lignes' : 'Descendre la ligne (Alt + ↓)'}" aria-label="Descendre la ligne">↓</button>
          <button class="sh-del" onclick="shDeleteRow(${r.id})" title="Supprimer la ligne" aria-label="Supprimer la ligne">×</button>
        </span></td>
      </tr>`).join('');
    shBindDrag(body);
  }
  shUpdateTotals();
}

function shUpdateTotals() {
  shSyncCurStats();
  const rows = shVisibleRows();
  const priced = rows.filter(r => r.price != null);
  const total = priced.reduce((s, r) => s + r.price, 0);
  const c = document.getElementById('shCount'), t = document.getElementById('shTotal');
  const filtered = _sh.filter.trim() ? ` (filtre : ${rows.length} sur ${_sh.rows.length})` : '';
  if (c) c.textContent = `${_sh.rows.length} ligne${_sh.rows.length > 1 ? 's' : ''}${filtered}`;
  if (t) t.textContent = priced.length ? `Total ${shFmtEur(total)}` : '';
}

function shRowById(id) { return _sh.rows.find(r => r.id === id); }

function shOnInput(input) {
  const tr = input.closest('tr');
  const id = Number(tr?.dataset.id);
  const row = shRowById(id);
  if (!row) return;
  const col = input.dataset.col;
  let v = input.value;
  if (col === 'price') {
    const n = shParsePrice(v);
    input.classList.toggle('sh-bad', Number.isNaN(n));
    if (Number.isNaN(n)) return; // on n'enregistre pas un prix illisible
    v = n;
  }
  row[col] = v;
  (_shPending[id] ||= {})[col] = v;
  if (col === 'price') shUpdateTotals();
  clearTimeout(_shTimers[id]);
  _shTimers[id] = setTimeout(() => shFlush(id), 900);
  shUpdateStatus('Modifications non enregistrées…');
}

function shOnPriceBlur(input) {
  const n = shParsePrice(input.value);
  if (!Number.isNaN(n)) { input.value = shFmtPrice(n); input.classList.remove('sh-bad'); }
}

async function shFlush(id) {
  clearTimeout(_shTimers[id]);
  const fields = _shPending[id];
  if (!fields) return;
  delete _shPending[id];
  _shInFlight++;
  shUpdateStatus();
  try {
    const d = await fetch('/api/sheet/' + id, {
      method: 'PUT', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fields)
    }).then(r => r.json());
    if (!d.success) throw new Error(d.error || 'Erreur');
    _shError = '';
  } catch {
    // On remet les champs en attente pour réessayer à la prochaine modification
    _shPending[id] = { ...fields, ...(_shPending[id] || {}) };
    _shError = 'Échec de l\'enregistrement, réessai dans quelques secondes';
    clearTimeout(_shTimers[id]);
    _shTimers[id] = setTimeout(() => shFlush(id), 5000);
  } finally {
    _shInFlight--;
    shUpdateStatus();
  }
}

async function shFlushAll() {
  await Promise.all(Object.keys(_shPending).map(id => shFlush(Number(id))));
}

function shUpdateStatus(msg) {
  const el = document.getElementById('shStatus');
  if (!el) return;
  el.classList.toggle('err', !!_shError);
  if (_shError) { el.textContent = _shError; return; }
  if (msg) { el.textContent = msg; return; }
  if (_shInFlight) { el.textContent = 'Enregistrement…'; return; }
  if (Object.keys(_shPending).length) { el.textContent = 'Modifications non enregistrées…'; return; }
  if (_sh.lastDeleted) {
    el.innerHTML = `Ligne supprimée · <a href="#" onclick="shUndoDelete();return false">Annuler</a>`;
    return;
  }
  el.textContent = _sh.loaded ? 'Tout est enregistré' : '';
}

async function shAddRow(afterFocusCol = 'name') {
  const d = await fetch('/api/sheet', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sheet_id: _sh.cur })
  }).then(r => r.json()).catch(() => ({}));
  if (!d.success) { _shError = d.error || 'Impossible d\'ajouter une ligne'; shUpdateStatus(); return; }
  _shError = '';
  const pos = Math.max(0, ..._sh.rows.map(r => r.position || 0)) + 1;
  _sh.rows.push({ id: d.id, position: pos, name: '', price: null, note: '' });
  // Une nouvelle ligne doit être visible : on enlève le filtre, le tri la garde en bas (vide)
  if (_sh.filter) { _sh.filter = ''; const f = document.getElementById('shFilter'); if (f) f.value = ''; }
  renderSheetBody();
  shUpdateStatus();
  document.querySelector(`#shBody tr[data-id="${d.id}"] .sh-cell[data-col="${afterFocusCol}"]`)?.focus();
}

async function shDeleteRow(id) {
  const row = shRowById(id);
  if (!row) return;
  clearTimeout(_shTimers[id]);
  delete _shPending[id];
  const d = await fetch('/api/sheet/' + id, { method: 'DELETE', credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  if (!d.success) { _shError = 'Impossible de supprimer la ligne'; shUpdateStatus(); return; }
  _shError = '';
  _sh.rows = _sh.rows.filter(r => r.id !== id);
  _sh.lastDeleted = { ...row, sheet_id: _sh.cur };
  renderSheetBody();
  shUpdateStatus();
}

async function shUndoDelete() {
  const row = _sh.lastDeleted;
  if (!row) return;
  _sh.lastDeleted = null;
  if (row.sheet_id !== _sh.cur) { shUpdateStatus(); return; }
  const d = await fetch('/api/sheet', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sheet_id: row.sheet_id, position: row.position, name: row.name, price: row.price, note: row.note })
  }).then(r => r.json()).catch(() => ({}));
  if (!d.success) { _shError = 'Impossible de rétablir la ligne'; shUpdateStatus(); return; }
  _sh.rows.push({ ...row, id: d.id });
  _sh.rows.sort((a, b) => (a.position - b.position) || (a.id - b.id));
  renderSheetBody();
  shUpdateStatus();
}

function shOnKey(e, input) {
  const tr = input.closest('tr');
  const col = input.dataset.col;
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    if (!_sh.sort) shMoveStep(Number(tr.dataset.id), e.key === 'ArrowUp' ? -1 : 1, input);
    return;
  }
  const focusRow = r => { r?.querySelector(`.sh-cell[data-col="${col}"]`)?.focus(); };
  if (e.key === 'Enter') {
    e.preventDefault();
    const next = tr.nextElementSibling;
    if (next?.dataset.id) focusRow(next);
    else { input.blur(); shAddRow('name'); } // nouvelle ligne : on repart du nom
  } else if (e.key === 'ArrowDown' && tr.nextElementSibling?.dataset.id) {
    e.preventDefault(); focusRow(tr.nextElementSibling);
  } else if (e.key === 'ArrowUp' && tr.previousElementSibling?.dataset.id) {
    e.preventDefault(); focusRow(tr.previousElementSibling);
  }
}

/* ── Déplacer les lignes (ordre de saisie, donc seulement sans tri) ── */
const shByPos = (a, b) => (a.position - b.position) || (a.id - b.id);

// Place la ligne id juste avant (after=false) ou après (after=true) la ligne targetId
async function shMoveRelative(id, targetId, after) {
  if (id === targetId || _sh.sort) return;
  const row = shRowById(id);
  if (!row) return;
  const others = _sh.rows.filter(r => r.id !== id).sort(shByPos);
  const ti = others.findIndex(r => r.id === targetId);
  if (ti < 0) return;
  const prev = after ? others[ti] : others[ti - 1];
  const next = after ? others[ti + 1] : others[ti];
  let pos = prev && next ? (prev.position + next.position) / 2 : prev ? prev.position + 1 : next.position - 1;
  const order = others.slice();
  order.splice(after ? ti + 1 : ti, 0, row);
  const renumber = (prev && pos <= prev.position) || (next && pos >= next.position);
  if (renumber) order.forEach((r, i) => { r.position = i + 1; }); else row.position = pos;
  _sh.rows.sort(shByPos);
  _sh.lastDeleted = null;
  renderSheetBody();
  _shInFlight++; shUpdateStatus();
  try {
    const d = renumber
      ? await fetch(`/api/sheets/${_sh.cur}/order`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: order.map(r => r.id) }) }).then(r => r.json())
      : await fetch('/api/sheet/' + id, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ position: pos }) }).then(r => r.json());
    _shError = d.success ? '' : 'Impossible de déplacer la ligne';
  } catch { _shError = 'Impossible de déplacer la ligne'; }
  finally { _shInFlight--; shUpdateStatus(); }
}

// Flèches ↑ ↓ (et Alt + ↑ ↓) : échange avec la ligne visible voisine, le focus suit la ligne
async function shMoveStep(id, dir, srcEl) {
  const vis = shVisibleRows();
  const i = vis.findIndex(r => r.id === id);
  const target = vis[i + dir];
  if (i < 0 || !target) return;
  const col = srcEl?.dataset?.col, mv = srcEl?.dataset?.mv;
  const p = shMoveRelative(id, target.id, dir > 0);
  const tr = document.querySelector(`#shBody tr[data-id="${id}"]`);
  (col ? tr?.querySelector(`.sh-cell[data-col="${col}"]`) : tr?.querySelector(`.sh-mv[data-mv="${mv}"]:not(:disabled)`) || tr?.querySelector('.sh-del'))?.focus();
  await p;
}

// Glisser-déposer par la poignée (colonne #)
let _shDragId = null;
function shBindDrag(body) {
  body.querySelectorAll('tr[data-id]').forEach(tr => {
    tr.addEventListener('dragstart', e => {
      _shDragId = Number(tr.dataset.id);
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', String(_shDragId)); } catch {}
      tr.classList.add('sh-dragging');
    });
    tr.addEventListener('dragend', () => {
      tr.draggable = false; _shDragId = null;
      body.querySelectorAll('.sh-drop-before,.sh-drop-after,.sh-dragging').forEach(x => x.classList.remove('sh-drop-before', 'sh-drop-after', 'sh-dragging'));
    });
    tr.addEventListener('mouseup', () => { if (_shDragId == null) tr.draggable = false; });
    tr.addEventListener('dragover', e => {
      if (_shDragId == null) return;
      e.preventDefault();
      const r = tr.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
      body.querySelectorAll('.sh-drop-before,.sh-drop-after').forEach(x => x.classList.remove('sh-drop-before', 'sh-drop-after'));
      if (Number(tr.dataset.id) !== _shDragId) tr.classList.add(after ? 'sh-drop-after' : 'sh-drop-before');
    });
    tr.addEventListener('drop', e => {
      e.preventDefault();
      if (_shDragId == null) return;
      const r = tr.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
      const id = _shDragId; _shDragId = null;
      shMoveRelative(id, Number(tr.dataset.id), after);
    });
  });
}

// Export CSV (séparateur « ; » et virgule décimale : s'ouvre directement dans Excel FR)
function shExportCsv() {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const lines = [['Nom', 'Prix', 'Note'].map(q).join(';')]
    .concat(shVisibleRows().map(r => [q(r.name), r.price == null ? '' : String(r.price).replace('.', ','), q(r.note)].join(';')));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const base = (shCurSheet()?.name || 'tableau').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'tableau';
  a.download = `${base}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// Ne pas perdre une saisie en quittant la page : envoi immédiat de ce qui reste
window.addEventListener('beforeunload', () => {
  for (const id of Object.keys(_shPending)) {
    try {
      fetch('/api/sheet/' + id, { method: 'PUT', credentials: 'include', keepalive: true,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(_shPending[id]) });
    } catch {}
  }
});
