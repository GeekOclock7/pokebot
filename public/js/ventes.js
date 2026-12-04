/* ── VENTES.JS — Export en lecture seule d'une fiche Vinted pour recréation manuelle ──
   Ne fait AUCUNE action sur Vinted (pas de suppression, pas de republication) —
   juste de la lecture, pour éviter de retaper titre/description/prix à la main. */

let _ventesExport = null;
let _ventesReminders = [];
let _ventesChannels = null;

async function loadVentesTab() {
  renderVentesTab();
  await loadVentesReminders();
}

function renderVentesTab() {
  const el = document.getElementById('ventesContent');
  if (!el) return;
  el.innerHTML = `
    <div class="goals-header">
      <h2 class="goals-title">Vinted</h2>
      <button class="btn-ghost" onclick="loadVentesTab()">⟳ Actualiser</button>
    </div>
    <div class="vinted-form">
      <div class="goal-form-field"><label>Lien de ton annonce Vinted</label></div>
      <div class="vinted-form-row" style="grid-template-columns:1fr auto">
        <input type="text" id="ventesUrl" placeholder="https://www.vinted.fr/items/…" onkeydown="if(event.key==='Enter')extractVentesItem()">
        <button class="btn-primary" onclick="extractVentesItem()">Extraire</button>
      </div>
      <div class="auth-error" id="ventesError" style="margin-top:8px"></div>
    </div>
    <div id="ventesResult"></div>

    <div class="vinted-section-title" style="margin-top:26px">Rappels — remettre en avant</div>
    <div style="font-size:11px;color:var(--t3);margin:-4px 0 12px">Un rappel n'agit jamais sur Vinted — il te prévient juste (sur Discord et/ou ici) qu'il est temps de relancer ton annonce toi-même.</div>
    <div class="vinted-form" style="max-width:620px">
      <div class="goal-form-field"><label>Lien de l'annonce</label></div>
      <div class="vinted-form-row" style="grid-template-columns:2fr 1fr">
        <input type="text" id="vrUrl" placeholder="https://www.vinted.fr/items/…">
        <div class="goal-form-field" style="margin:0"><label>Tous les (jours)</label><input type="number" id="vrInterval" value="3" min="1" max="30"></div>
      </div>
      <div class="vinted-form-row" style="margin-top:12px">
        <div class="goal-form-field" style="margin:0"><label>Salon Discord <span style="opacity:.4;font-size:9px">(opt. — sinon rappel visible ici seulement)</span></label><select id="vrChannel"><option value="">— Aucun —</option></select></div>
        <button class="btn-primary" style="align-self:end" onclick="createVentesReminder()">+ Ajouter le rappel</button>
      </div>
      <div class="auth-error" id="vrError" style="margin-top:8px"></div>
    </div>
    <div id="ventesRemindersList" style="margin-top:14px"></div>`;
  populateVentesChannelSelect();
}

async function getVentesChannels() {
  if (_ventesChannels) return _ventesChannels;
  try {
    const r = await fetch('/api/channels', { credentials: 'include' }).then(x => x.json());
    _ventesChannels = r.channels || [];
  } catch { _ventesChannels = []; }
  return _ventesChannels;
}

async function populateVentesChannelSelect() {
  const channels = await getVentesChannels();
  const opts = channels.map(c => `<option value="${escHtml(c.id)}">${c.parentName ? escHtml(c.parentName) + ' / ' : ''}#${escHtml(c.name)}</option>`).join('');
  const sel = document.getElementById('vrChannel');
  if (sel) sel.innerHTML = '<option value="">— Aucun —</option>' + opts;
}

async function loadVentesReminders() {
  try {
    const res = await fetch('/api/vinted-reminders', { credentials: 'include' }).then(r => r.json());
    _ventesReminders = res.reminders || [];
  } catch { _ventesReminders = []; }
  renderVentesRemindersList();
}

function reminderDueInfo(r) {
  const intervalMs = (r.interval_days || 3) * 86400000;
  if (!r.last_reminded_at) return { due: true, label: 'jamais envoyé — dû maintenant' };
  const nextAt = r.last_reminded_at + intervalMs;
  const now = Date.now();
  if (nextAt <= now) return { due: true, label: 'dû maintenant' };
  const daysLeft = Math.ceil((nextAt - now) / 86400000);
  return { due: false, label: `dans ${daysLeft} jour${daysLeft > 1 ? 's' : ''}` };
}

function renderVentesRemindersList() {
  const el = document.getElementById('ventesRemindersList');
  if (!el) return;
  if (!_ventesReminders.length) {
    el.innerHTML = '<div class="goals-empty" style="padding:20px">Aucun rappel configuré</div>';
    return;
  }
  el.innerHTML = _ventesReminders.map(r => {
    const info = reminderDueInfo(r);
    return `
    <div style="display:flex;align-items:center;gap:10px;background:var(--shbg);border:1px solid var(--bd);border-radius:4px;padding:8px 12px;margin-bottom:6px">
      ${r.image ? `<img src="${escHtml(r.image)}" style="width:36px;height:48px;object-fit:cover;border-radius:3px;flex-shrink:0">` : ''}
      <div style="flex:1;min-width:0">
        <a href="${escHtml(r.item_url)}" target="_blank" rel="noopener" style="color:var(--t1);text-decoration:none;font-size:12px;font-weight:600">${escHtml(r.title || r.item_url)}</a>
        <div class="vinted-watch-meta">Tous les ${r.interval_days} jour${r.interval_days > 1 ? 's' : ''} · <span style="color:${info.due ? 'var(--fire2)' : 'var(--t3)'}">${info.due ? '🔔 ' : '⏱ '}${info.label}</span>${r.channel_id ? ' · Discord actif' : ''}${!r.enabled ? ' · en pause' : ''}</div>
      </div>
      <button class="btn-ghost" onclick="extractFromReminder(${jsArg(r.item_url)})" title="Extraire les infos de cette annonce">Extraire</button>
      <button class="btn-ghost" onclick="markVentesReminderDone(${r.id})">✅ Fait</button>
      <button class="btn-ghost" onclick="deleteVentesReminder(${r.id})" title="Supprimer">✕</button>
    </div>`;
  }).join('');
}

async function createVentesReminder() {
  const url = document.getElementById('vrUrl').value.trim();
  const intervalDays = document.getElementById('vrInterval').value;
  const channelId = document.getElementById('vrChannel').value;
  const errEl = document.getElementById('vrError');
  errEl.textContent = '';
  if (!url) { errEl.textContent = 'Colle le lien de ton annonce'; return; }
  try {
    const res = await fetch('/api/vinted-reminders', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ url, intervalDays, channelId })
    }).then(r => r.json());
    if (!res.success) { errEl.textContent = res.error || 'Erreur'; return; }
    document.getElementById('vrUrl').value = '';
    toast('✓ Rappel ajouté');
    loadVentesReminders();
  } catch { errEl.textContent = 'Erreur réseau'; }
}

async function markVentesReminderDone(id) {
  try {
    const res = await fetch(`/api/vinted-reminders/${id}/done`, { method: 'POST', credentials: 'include' }).then(r => r.json());
    if (res.success) { toast('✓ Rappel repoussé'); loadVentesReminders(); }
    else toast(res.error || 'Erreur', 'err');
  } catch { toast('Erreur réseau', 'err'); }
}

async function deleteVentesReminder(id) {
  const ok = await confirmModal('Supprimer ce rappel ?', { okLabel: 'Supprimer', danger: true });
  if (!ok) return;
  try {
    const res = await fetch(`/api/vinted-reminders/${id}`, { method: 'DELETE', credentials: 'include' }).then(r => r.json());
    if (res.success) { toast('✓ Supprimé'); loadVentesReminders(); }
    else toast(res.error || 'Erreur', 'err');
  } catch { toast('Erreur réseau', 'err'); }
}

function extractFromReminder(url) {
  document.getElementById('ventesUrl').value = url;
  document.getElementById('ventesUrl').scrollIntoView({ behavior: 'smooth', block: 'center' });
  extractVentesItem();
}

async function extractVentesItem() {
  const url = document.getElementById('ventesUrl').value.trim();
  const errEl = document.getElementById('ventesError');
  const resultEl = document.getElementById('ventesResult');
  errEl.textContent = '';
  resultEl.innerHTML = '';
  if (!url) { errEl.textContent = 'Colle le lien de ton annonce'; return; }
  resultEl.innerHTML = '<div class="no-res">Extraction en cours…</div>';
  const res = await fetch(`/api/vinted-item-export?url=${encodeURIComponent(url)}`, { credentials: 'include' })
    .then(r => r.json()).catch(() => ({ success: false }));
  if (!res.success) {
    resultEl.innerHTML = '';
    errEl.textContent = res.error || 'Erreur réseau';
    return;
  }
  _ventesExport = res;
  renderVentesResult(res);
}

function renderVentesResult(d) {
  const el = document.getElementById('ventesResult');
  if (!el) return;
  const priceStr = d.price != null ? `${Number(d.price).toFixed(2)} ${d.currency === 'EUR' ? '€' : d.currency}` : '';
  el.innerHTML = `
    <div class="vinted-form" style="margin-top:14px;max-width:620px">
      <div class="goal-form-field">
        <label>Titre</label>
        <div style="display:flex;gap:8px">
          <input type="text" id="vxTitle" value="${escHtml(d.title)}" readonly style="flex:1">
          <button class="btn-ghost" onclick="copyVentesField('vxTitle')">Copier</button>
        </div>
      </div>
      <div class="goal-form-field" style="margin-top:12px">
        <label>Description</label>
        <textarea id="vxDesc" readonly rows="4" style="width:100%;background:var(--shbg);border:1px solid var(--bd2);border-radius:3px;color:var(--t1);padding:8px 10px;font-size:13px;font-family:inherit;resize:vertical;box-sizing:border-box">${escHtml(d.description)}</textarea>
        <button class="btn-ghost" style="margin-top:6px" onclick="copyVentesField('vxDesc')">Copier</button>
      </div>
      <div class="vinted-form-row" style="margin-top:12px">
        <div class="goal-form-field"><label>Prix</label><input type="text" id="vxPrice" value="${escHtml(priceStr)}" readonly></div>
        <div class="goal-form-field"><label>État</label><input type="text" id="vxCond" value="${escHtml(d.condition || '')}" readonly></div>
      </div>
      <div class="goal-form-field" style="margin-top:12px"><label>Catégorie</label><input type="text" value="${escHtml(d.category || '')}" readonly></div>
      ${d.images?.length ? `
      <div class="goal-form-field" style="margin-top:12px">
        <label>Photos (${d.images.length})</label>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
          ${d.images.map(src => `<a href="${escHtml(src)}" target="_blank" rel="noopener" title="Ouvrir en grand"><img src="${escHtml(src)}" loading="lazy" style="width:80px;aspect-ratio:3/4;object-fit:cover;border-radius:4px;border:1px solid var(--bd2)"></a>`).join('')}
        </div>
        <div style="font-size:10px;color:var(--t3);margin-top:6px">Clique sur une photo pour l'ouvrir en grand, puis clic droit → Enregistrer l'image pour la retélécharger.</div>
      </div>` : ''}
      <div style="font-size:10px;color:var(--t3);margin-top:14px">Ces infos sont juste extraites pour toi — rien n'est envoyé à Vinted. Recrée l'annonce toi-même en copiant/collant.</div>
    </div>`;
}

function copyVentesField(id) {
  const fieldEl = document.getElementById(id);
  if (!fieldEl) return;
  navigator.clipboard.writeText(fieldEl.value).then(() => toast('✓ Copié')).catch(() => toast('⚠ Impossible de copier', 'err'));
}
