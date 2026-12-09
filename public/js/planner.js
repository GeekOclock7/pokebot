/* ── PLANNER.JS — tâches planifiées ── */

let _tasksData = [];
let _taskFormCards = [];
let _editingTaskId = null;

const DAYS_FR   = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
const DAYS_FULL = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];

async function loadTasks() {
  const el = document.getElementById('tasksContent');
  if (!el) return;
  try {
    const raw = await fetch(`${API}/api/tasks`).then(r => r.json());
    if (!Array.isArray(raw)) throw new Error(raw.error || 'Non connecté');
    _tasksData = raw;
    renderTasks();
  } catch(e) {
    el.innerHTML = `<div class="no-res">Erreur de chargement : ${e.message}</div>`;
  }
}

function renderTasks() {
  const el = document.getElementById('tasksContent');
  if (!el) return;

  const formHtml = renderTaskForm();
  const listHtml = _tasksData.length === 0
    ? `<div class="no-tasks">Aucune tâche planifiée.<br>Crée ta première tâche ci-dessous.</div>`
    : `<div class="tasks-grid">${_tasksData.map(renderTaskCard).join('')}</div>`;

  el.innerHTML = listHtml + formHtml;
}

function renderTaskCard(task) {
  const freqLabel = task.freq === 'weekly' ? `Hebdo · ${DAYS_FR[task.weekday ?? 1]}` : 'Quotidien';
  const timeLabel = `${String(task.hour).padStart(2, '0')}h${String(task.minute || 0).padStart(2, '0')}`;
  const lastRun = task.lastRun ? `Dernière exécution : ${new Date(task.lastRun).toLocaleString('fr-FR')}` : 'Jamais exécutée';
  const chipsHtml = task.cards.map(c => `<span class="task-chip">${escHtml(c)}</span>`).join('');
  const country = task.country || 'FR';
  const lang = task.cardLang ? ` · ${task.cardLang}` : '';
  const daysBack = task.daysBack || 30;
  const summary = [timeLabel, task.freq === 'weekly' ? DAYS_FR[task.weekday ?? 1] : 'quotidien', `#${escHtml(task.channelName || '?')}`, `${task.cards.length} carte${task.cards.length > 1 ? 's' : ''}`, `${daysBack}j`].join(' · ');
  return `
  <div class="task-card" id="tcard-${task.id}">
    <div class="task-card-head" onclick="toggleTaskCard('${task.id}')">
      <span class="task-label">${escHtml(task.label)}</span>
      <span class="task-summary">${summary}</span>
      <span class="task-badge ${task.freq}">${freqLabel}</span>
      <span class="task-badge ${task.enabled ? 'on' : 'off'}">${task.enabled ? 'Actif' : 'Pausé'}</span>
      <span class="task-card-chevron">▶</span>
    </div>
    <div class="task-body">
      <div class="task-row"><span class="task-row-label">Horaire</span><span>${timeLabel} ${task.freq === 'weekly' ? '· ' + DAYS_FULL[task.weekday ?? 1] : '· tous les jours'}</span></div>
      <div class="task-row"><span class="task-row-label">Canal</span><span>#${escHtml(task.channelName || task.channelId)}</span></div>
      <div class="task-row"><span class="task-row-label">eBay</span><span>${country}${lang} · ${task.maxResults || 20} résultats · <strong style="color:var(--ice1)">${daysBack}j</strong></span></div>
      <div class="task-row"><span class="task-row-label">Cartes (${task.cards.length})</span><div class="task-chips">${chipsHtml}</div></div>
      <div class="last-run">${lastRun}</div>
    </div>
    <div class="task-actions">
      <button class="btn-task run"    onclick="event.stopPropagation();runTaskNow('${task.id}')">▶ Exécuter</button>
      <button class="btn-task"        onclick="event.stopPropagation();showTaskResults('${task.id}')"><svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor" style="vertical-align:-1px;margin-right:4px"><rect x="1" y="6" width="2.5" height="5" rx="0.5"/><rect x="4.75" y="3" width="2.5" height="8" rx="0.5"/><rect x="8.5" y="1" width="2.5" height="10" rx="0.5"/></svg>Résultats</button>
      <button class="btn-task toggle" onclick="event.stopPropagation();toggleTask('${task.id}')">${task.enabled ? '⏸ Pause' : '▶ Activer'}</button>
      <button class="btn-task edit"   onclick="event.stopPropagation();editTask('${task.id}')">✏ Modifier</button>
      <button class="btn-task del" id="del-${task.id}" onclick="event.stopPropagation();deleteTask('${task.id}',this)">✕ Supprimer</button>
    </div>
  </div>`;
}

function renderTaskForm() {
  const editing = _editingTaskId ? _tasksData.find(t => t.id === parseInt(_editingTaskId)) : null;
  const cards = editing ? editing.cards : _taskFormCards;
  const channels = allCh.map(c =>
    `<option value="${escHtml(c.id)}" data-name="${escHtml(c.name)}" ${editing?.channelId === c.id ? 'selected' : ''}>${(c.parentName || c.category) ? escHtml(c.parentName || c.category) + ' / ' : ''}#${escHtml(c.name)}</option>`
  ).join('');

  const cardsHtml = cards.length
    ? cards.map((c, i) => `<div class="task-card-item"><span>${escHtml(c)}</span><button class="task-card-del" onclick="removeTaskCard(${i})">✕</button></div>`).join('')
    : `<div style="font-size:12px;color:var(--t3);text-align:center;padding:8px">Aucune carte ajoutée</div>`;

  return `
  <div class="task-form" id="taskForm">
    <div class="task-form-title">${editing ? '✏ Modifier la tâche' : '+ Nouvelle tâche planifiée'}</div>

    <div class="field">
      <label class="field-label">Nom de la tâche</label>
      <input type="text" id="tf-label" placeholder="ex: Rapport hebdo cartes rares" value="${editing ? escHtml(editing.label) : ''}">
    </div>

    <div class="field-row">
      <div class="field">
        <label class="field-label">Fréquence</label>
        <select id="tf-freq" onchange="onTaskFreqChange()">
          <option value="daily" ${!editing || editing.freq === 'daily' ? 'selected' : ''}>Quotidien</option>
          <option value="weekly" ${editing?.freq === 'weekly' ? 'selected' : ''}>Hebdomadaire</option>
        </select>
      </div>
      <div class="field" id="tf-weekday-wrap" style="${!editing || editing.freq !== 'weekly' ? 'display:none' : ''}">
        <label class="field-label">Jour</label>
        <select id="tf-weekday">
          ${DAYS_FULL.map((d, i) => `<option value="${i}" ${(editing?.weekday ?? 1) === i ? 'selected' : ''}>${d}</option>`).join('')}
        </select>
      </div>
    </div>

    <div class="field-row">
      <div class="field">
        <label class="field-label">Heure</label>
        <div style="display:flex;gap:6px;align-items:center">
          <select id="tf-hour" style="flex:1">
            ${Array.from({length: 24}, (_, i) => `<option value="${i}" ${(editing?.hour ?? 8) === i ? 'selected' : ''}>${String(i).padStart(2, '0')}h</option>`).join('')}
          </select>
          <select id="tf-minute" style="flex:1">
            ${Array.from({length: 12}, (_, i) => i * 5).map(m => `<option value="${m}" ${(editing?.minute ?? 0) === m ? 'selected' : ''}>${String(m).padStart(2, '0')}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field">
        <label class="field-label">Salon Discord</label>
        <select id="tf-channel">
          <option value="">— Choisir —</option>
          ${channels}
        </select>
      </div>
    </div>

    <div class="field-row">
      <div class="field">
        <label class="field-label">Pays eBay</label>
        <select id="tf-country">
          <option value="FR" ${(!editing || editing.country === 'FR') ? 'selected' : ''}>🇫🇷 France</option>
          <option value="DE" ${editing?.country === 'DE' ? 'selected' : ''}>🇩🇪 Allemagne</option>
          <option value="IT" ${editing?.country === 'IT' ? 'selected' : ''}>🇮🇹 Italie</option>
          <option value="ES" ${editing?.country === 'ES' ? 'selected' : ''}>🇪🇸 Espagne</option>
          <option value="UK" ${editing?.country === 'UK' ? 'selected' : ''}>🇬🇧 Royaume-Uni</option>
          <option value="US" ${editing?.country === 'US' ? 'selected' : ''}>🇺🇸 États-Unis</option>
        </select>
      </div>
      <div class="field">
        <label class="field-label">Langue carte</label>
        <select id="tf-lang">
          <option value="" ${editing && !editing.cardLang ? 'selected' : ''}>Toutes</option>
          <option value="FR" ${!editing || editing.cardLang === 'FR' ? 'selected' : ''}>Français</option>
          <option value="EN" ${editing?.cardLang === 'EN' ? 'selected' : ''}>Anglais</option>
          <option value="DE" ${editing?.cardLang === 'DE' ? 'selected' : ''}>Allemand</option>
          <option value="JP" ${editing?.cardLang === 'JP' ? 'selected' : ''}>Japonais</option>
        </select>
      </div>
    </div>

    <div class="field-row">
      <div class="field">
        <label class="field-label">Max résultats</label>
        <select id="tf-maxresults">
          <option value="20" ${(editing?.maxResults ?? 20) === 20 ? 'selected' : ''}>20</option>
          <option value="50" ${editing?.maxResults === 50 ? 'selected' : ''}>50</option>
          <option value="100" ${editing?.maxResults === 100 ? 'selected' : ''}>100</option>
          <option value="200" ${editing?.maxResults === 200 ? 'selected' : ''}>200</option>
        </select>
      </div>
      <div class="field">
        <label class="field-label">Période (jours)</label>
        <select id="tf-daysback">
          <option value="7" ${editing?.daysBack === 7 ? 'selected' : ''}>7 jours</option>
          <option value="14" ${editing?.daysBack === 14 ? 'selected' : ''}>14 jours</option>
          <option value="30" ${(!editing || editing.daysBack === 30) ? 'selected' : ''}>30 jours</option>
          <option value="60" ${editing?.daysBack === 60 ? 'selected' : ''}>60 jours</option>
          <option value="90" ${editing?.daysBack === 90 ? 'selected' : ''}>90 jours</option>
        </select>
      </div>
    </div>

    <div class="toggle-row">
      <span class="toggle-label">Sauvegarder en BDD après chaque exécution</span>
      <label class="tog"><input type="checkbox" id="tf-autosave" ${editing?.autoSave ? 'checked' : ''}><span class="tog-sl"></span></label>
    </div>

    <div class="task-cards-wrap">
      <label class="field-label">Cartes à surveiller</label>
      <div class="task-cards-list" id="tf-cards-list">${cardsHtml}</div>
      <div class="task-add-row" style="margin-top:6px">
        <input type="text" id="tf-card-input" placeholder="Nom de carte…" onkeydown="if(event.key==='Enter'){event.preventDefault();addTaskCard()}">
        <button class="btn-sched-add" onclick="addTaskCard()">+ Ajouter</button>
      </div>
    </div>

    <div style="display:flex;gap:8px;margin-top:4px">
      <button class="btn-go" style="flex:1;padding:11px" onclick="saveTask()">${editing ? 'Enregistrer les modifications' : 'Créer la tâche'}</button>
      ${editing ? `<button class="btn-test" style="width:auto;padding:11px 16px" onclick="cancelEditTask()">Annuler</button>` : ''}
    </div>
  </div>`;
}

function toggleTaskCard(id) {
  const card = document.getElementById('tcard-' + id);
  if (!card) return;
  const isOpen = card.classList.toggle('open');
  card.querySelector('.task-body').style.display = isOpen ? 'flex' : 'none';
  card.querySelector('.task-actions').style.display = isOpen ? 'flex' : 'none';
}

function onTaskFreqChange() {
  const wrap = document.getElementById('tf-weekday-wrap');
  if (wrap) wrap.style.display = document.getElementById('tf-freq')?.value === 'weekly' ? '' : 'none';
}

function addTaskCard() {
  const input = document.getElementById('tf-card-input');
  const val = input?.value.trim();
  if (!val) return;
  const editing = _editingTaskId ? _tasksData.find(t => t.id === parseInt(_editingTaskId)) : null;
  if (editing) {
    editing.cards = [...(editing.cards || []), val];
  } else {
    _taskFormCards = [..._taskFormCards, val];
  }
  input.value = '';
  refreshTaskCardsList();
}

function removeTaskCard(i) {
  const editing = _editingTaskId ? _tasksData.find(t => t.id === parseInt(_editingTaskId)) : null;
  if (editing) {
    editing.cards = editing.cards.filter((_, idx) => idx !== i);
  } else {
    _taskFormCards = _taskFormCards.filter((_, idx) => idx !== i);
  }
  refreshTaskCardsList();
}

function refreshTaskCardsList() {
  const editing = _editingTaskId ? _tasksData.find(t => t.id === parseInt(_editingTaskId)) : null;
  const cards = editing ? editing.cards : _taskFormCards;
  const el = document.getElementById('tf-cards-list');
  if (!el) return;
  el.innerHTML = cards.length
    ? cards.map((c, i) => `<div class="task-card-item"><span>${escHtml(c)}</span><button class="task-card-del" onclick="removeTaskCard(${i})">✕</button></div>`).join('')
    : `<div style="font-size:12px;color:var(--t3);text-align:center;padding:8px">Aucune carte ajoutée</div>`;
}

function getTaskFormData() {
  const chSel = document.getElementById('tf-channel');
  const chOpt = chSel?.options[chSel.selectedIndex];
  const editing = _editingTaskId ? _tasksData.find(t => t.id === parseInt(_editingTaskId)) : null;
  const cards = editing ? editing.cards : _taskFormCards;

  return {
    label: document.getElementById('tf-label')?.value.trim() || 'Tâche planifiée',
    freq: document.getElementById('tf-freq')?.value || 'daily',
    weekday: parseInt(document.getElementById('tf-weekday')?.value ?? 1),
    hour: parseInt(document.getElementById('tf-hour')?.value ?? 8),
    minute: parseInt(document.getElementById('tf-minute')?.value ?? 0),
    channelId: chSel?.value || '',
    channelName: chOpt?.dataset?.name || chOpt?.text || '',
    country: document.getElementById('tf-country')?.value || 'FR',
    cardLang: document.getElementById('tf-lang')?.value || '',
    maxResults: parseInt(document.getElementById('tf-maxresults')?.value) || 20,
    daysBack: parseInt(document.getElementById('tf-daysback')?.value) || 30,
    autoSave: document.getElementById('tf-autosave')?.checked || false,
    cards,
  };
}

async function saveTask() {
  const data = getTaskFormData();
  if (!data.channelId) return toast('Sélectionne un salon Discord', 'err');
  if (!data.cards.length) return toast('Ajoute au moins une carte', 'err');

  try {
    let r;
    if (_editingTaskId) {
      r = await fetch(`${API}/api/tasks/${_editingTaskId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      }).then(r => r.json());
    } else {
      r = await fetch(`${API}/api/tasks`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      }).then(r => r.json());
    }
    if (r.success) {
      toast(_editingTaskId ? 'Tâche modifiée !' : 'Tâche créée !');
      _editingTaskId = null;
      _taskFormCards = [];
      await loadTasks();
    } else {
      toast(r.error || 'Erreur', 'err');
    }
  } catch(e) {
    toast('Erreur réseau', 'err');
  }
}

function editTask(id) {
  _editingTaskId = parseInt(id);
  loadTasks();
  setTimeout(() => document.getElementById('taskForm')?.scrollIntoView({ behavior: 'smooth' }), 100);
}

function cancelEditTask() {
  _editingTaskId = null;
  _taskFormCards = [];
  loadTasks();
}

async function deleteTask(id, btn) {
  if (!btn) return;
  if (btn.dataset.confirm) {
    btn.disabled = true;
    try {
      const r = await fetch(`${API}/api/tasks/${id}`, { method: 'DELETE' }).then(r => r.json());
      if (r.success) { toast('Tâche supprimée'); await loadTasks(); }
      else { toast(r.error || 'Erreur', 'err'); btn.disabled = false; btn.textContent = '✕ Supprimer'; delete btn.dataset.confirm; btn.style.cssText = ''; }
    } catch(e) { toast('Erreur réseau', 'err'); btn.disabled = false; btn.textContent = '✕ Supprimer'; delete btn.dataset.confirm; btn.style.cssText = ''; }
  } else {
    btn.dataset.confirm = '1';
    btn.textContent = 'Confirmer la suppression';
    btn.style.cssText = 'background:rgba(255,60,60,.15);color:var(--fire2);border-color:rgba(255,60,60,.4);font-weight:700';
    setTimeout(() => {
      if (btn.isConnected && btn.dataset.confirm) {
        delete btn.dataset.confirm;
        btn.textContent = '✕ Supprimer';
        btn.style.cssText = '';
      }
    }, 3000);
  }
}

async function toggleTask(id) {
  const task = _tasksData.find(t => t.id === parseInt(id));
  if (!task) return;
  const r = await fetch(`${API}/api/tasks/${id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...task, enabled: !task.enabled })
  }).then(r => r.json());
  if (r.success) { toast(r.task.enabled ? 'Tâche activée' : 'Tâche mise en pause'); await loadTasks(); }
  else toast(r.error || 'Erreur', 'err');
}

async function showTaskResults(id) {
  const task = _tasksData.find(t => String(t.id) === String(id));
  const el = document.getElementById('tasksContent');
  if (!el) return;
  el.innerHTML = '<div class="no-res">Chargement…</div>';
  try {
    const rows = await fetch(`${API}/api/tasks/${id}/results`, { credentials: 'include' }).then(r => r.json());
    const cur = rows[0]?.currency || '€';
    el.innerHTML = `
      <div style="margin-bottom:14px;display:flex;align-items:center;gap:10px">
        <button class="btn-test btn-inline" onclick="renderTasks()">← Retour</button>
        <span style="font-family:var(--fm);font-size:11px;color:var(--t2);letter-spacing:1px">RÉSULTATS · ${escHtml(task?.label || id)}</span>
      </div>
      ${rows.length === 0
        ? '<div class="no-res">Aucun résultat disponible — exécute la tâche d\'abord</div>'
        : rows.map(row => `
          <div class="listings-card" style="margin-bottom:16px">
            <div class="listings-head">
              <div class="listings-title">${escHtml(row.card_entry)}</div>
              <span style="font-size:11px;color:var(--t3)">${row.run_at ? new Date(row.run_at).toLocaleString('fr-FR') : ''}</span>
            </div>
            ${row.avg_price != null ? `
              <div class="avg-hero" style="margin:12px 0">
                <div class="avg-hero-main">
                  <div class="avg-label">Moyenne</div>
                  <div class="avg-val">${fmtEur(row.avg_price, cur)}</div>
                  <div class="avg-count-text">${row.count} vente(s)</div>
                </div>
                <div class="avg-hero-median">
                  <div class="median-label">Médiane</div>
                  <div class="median-val">${fmtEur(row.median, cur)}</div>
                  <div class="avg-count-text">min ${fmtEur(row.min_price, cur)} · max ${fmtEur(row.max_price, cur)}</div>
                </div>
              </div>` : '<div class="no-res" style="padding:10px">Aucune vente trouvée</div>'}
            ${(row.results || []).slice(0, 10).map((r, i) => `
              <div class="listing-row">
                <span class="l-num">${i + 1}</span>
                ${r.img ? `<img class="l-thumb" src="${escHtml(ebayThumb(r.img))}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'l-thumb'}))">` : '<div class="l-thumb"></div>'}
                <div class="l-info"><div class="l-title">${escHtml(r.title || '')}</div><div class="l-meta">${escHtml(r.condition || '')}${r.date ? ' · ' + escHtml(r.date) : ''}</div></div>
                <span class="l-price">${r.price != null && !isNaN(r.price) ? fmtEur(r.price, r.currency) : escHtml(r.priceFormatted || '')}</span>
                ${r.link ? `<a class="l-link" href="${escHtml(ebayItemLink(r.link))}" target="_blank" rel="noopener">↗</a>` : ''}
              </div>`).join('')}
          </div>`).join('')}`;
  } catch(e) { el.innerHTML = `<div class="no-res">Erreur : ${e.message}</div>`; }
}

async function runTaskNow(id) {
  const btn = event.target;
  btn.disabled = true; btn.textContent = '⟳ En cours…';
  try {
    const r = await fetch(`${API}/api/tasks/${id}/run`, { method: 'POST' }).then(r => r.json());
    if (r.success) toast('Exécution lancée en arrière-plan !');
    else toast(r.error || 'Erreur', 'err');
  } catch(e) { toast('Erreur réseau', 'err'); }
  setTimeout(() => { btn.disabled = false; btn.textContent = '▶ Exécuter'; }, 3000);
}
