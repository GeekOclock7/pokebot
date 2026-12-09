/* ── RADAR.JS — Radar de restock (produits scellés chez les revendeurs) ──
   Lecture seule : vérifie périodiquement si une page produit indique "en
   stock" ou "rupture", et ping Discord dès qu'un produit repasse dispo.
   Aucun achat automatique. */

let _radarWatches = [];
let _radarChannels = null;

let _radarSearchSites = null;

async function loadRadarTab() {
  const [wRes, sRes] = await Promise.all([
    fetch('/api/restock-watches', { credentials: 'include' }).then(r => r.json()).catch(() => ({ watches: [] })),
    _radarSearchSites ? Promise.resolve({ sites: _radarSearchSites }) : fetch('/api/restock-search-sites', { credentials: 'include' }).then(r => r.json()).catch(() => ({ sites: [] })),
  ]);
  _radarWatches = wRes.watches || [];
  _radarSearchSites = sRes.sites || [];
  renderRadarTab();
}

async function searchRadarProducts() {
  const q = document.getElementById('rdSearchQ')?.value.trim();
  const site = document.getElementById('rdSearchSite')?.value;
  const errEl = document.getElementById('rdSearchError');
  const resEl = document.getElementById('rdSearchResults');
  errEl.textContent = '';
  if (!q) { errEl.textContent = 'Tape un mot-clé'; return; }
  resEl.innerHTML = '<div class="no-res">Recherche en cours…</div>';
  try {
    const res = await fetch(`/api/restock-search?site=${encodeURIComponent(site)}&q=${encodeURIComponent(q)}`, { credentials: 'include' }).then(r => r.json());
    if (!res.success) { resEl.innerHTML = ''; errEl.textContent = res.error || 'Erreur'; return; }
    if (!res.results.length) { resEl.innerHTML = '<div class="goals-empty" style="padding:16px">Aucun résultat</div>'; return; }
    resEl.innerHTML = `<div style="display:flex;flex-direction:column;gap:6px;margin-top:10px">${res.results.map((r, i) => `
      <div style="display:flex;align-items:center;gap:10px;background:var(--shbg);border:1px solid var(--bd);border-radius:4px;padding:8px 10px">
        ${r.image ? `<img src="${escHtml(r.image)}" style="width:36px;height:36px;object-fit:contain;border-radius:3px;flex-shrink:0;background:#fff">` : ''}
        <div style="flex:1;min-width:0;font-size:12px;color:var(--t1)">${escHtml(r.title)}${r.price ? ` <span style="color:var(--t3)">· ${escHtml(r.price)}</span>` : ''}</div>
        <button class="btn-ghost" onclick='useRadarSearchResult(${JSON.stringify(r.title)}, ${JSON.stringify(r.url)})'>+ Utiliser</button>
      </div>`).join('')}</div>`;
  } catch { errEl.textContent = 'Erreur réseau'; }
}

function useRadarSearchResult(title, url) {
  const labelEl = document.getElementById('rdLabel');
  const urlEl = document.getElementById('rdUrl');
  if (labelEl) labelEl.value = title;
  if (urlEl) urlEl.value = url;
  urlEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  toast('✓ Champs remplis — vérifie et clique "Ajouter au radar"');
}

async function refreshRadarTab(btn) {
  if (btn) { btn.disabled = true; btn.textContent = '⟳ …'; }
  await loadRadarTab();
  toast('✓ Actualisé');
}

async function getRadarChannels() {
  if (_radarChannels) return _radarChannels;
  try {
    const r = await fetch('/api/channels', { credentials: 'include' }).then(x => x.json());
    _radarChannels = r.channels || [];
  } catch { _radarChannels = []; }
  return _radarChannels;
}

function renderRadarTab() {
  const el = document.getElementById('radarContent');
  if (!el) return;
  el.innerHTML = `
    <div class="goals-header">
      <h2 class="goals-title">Radar de restock</h2>
      <button class="btn-ghost" onclick="refreshRadarTab(this)">⟳ Actualiser</button>
    </div>
    <div style="font-size:12px;color:var(--t3);margin:-6px 0 14px">Surveille une page produit (ETB, display, coffret...) chez un revendeur et te ping sur Discord dès qu'elle repasse en stock. Détection par mots-clés — pas garanti à 100% sur tous les sites.</div>

    <div class="vinted-form" style="max-width:640px">
      <div class="goal-form-field"><label>Chercher un produit <span style="opacity:.4;font-size:11px">(optionnel — sinon colle le lien toi-même plus bas)</span></label></div>
      <div class="vinted-form-row" style="grid-template-columns:1fr 160px auto">
        <input type="text" id="rdSearchQ" placeholder="Ex: ETB Méga-Évolution" onkeydown="if(event.key==='Enter')searchRadarProducts()">
        <select id="rdSearchSite"></select>
        <button class="btn-primary" onclick="searchRadarProducts()">Chercher</button>
      </div>
      <div class="auth-error" id="rdSearchError" style="margin-top:6px"></div>
      <div id="rdSearchResults"></div>
    </div>

    <div class="vinted-form" style="max-width:640px;margin-top:14px">
      <div class="goal-form-field"><label>Nom</label><input type="text" id="rdLabel" placeholder="Ex: ETB Méga-Évolution"></div>
      <div class="goal-form-field" style="margin-top:12px"><label>Lien du produit</label><input type="text" id="rdUrl" placeholder="https://www.amazon.fr/dp/..."></div>
      <div class="vinted-form-row" style="margin-top:12px">
        <div class="goal-form-field" style="margin:0"><label>Vérifier toutes les (minutes) <span style="opacity:.4;font-size:11px">(1 au moins)</span></label><input type="number" id="rdInterval" value="3" min="1" step="1"></div>
        <div class="goal-form-field" style="margin:0"><label>Salon Discord <span style="opacity:.4;font-size:11px">(opt.)</span></label><select id="rdChannel"><option value="">— Aucun —</option></select></div>
      </div>
      <button class="btn-primary" style="margin-top:14px" onclick="createRadarWatch()">+ Ajouter au radar</button>
      <div class="auth-error" id="rdError" style="margin-top:8px"></div>
    </div>

    <div class="vinted-section-title" style="margin-top:22px">Produits surveillés (${_radarWatches.length})</div>
    <div class="vinted-watches-list" id="radarWatchesList">
      ${_radarWatches.length ? _radarWatches.map(renderRadarWatch).join('') : '<div class="goals-empty" style="padding:24px">Aucun produit surveillé</div>'}
    </div>`;
  populateRadarChannelSelect();
  const siteSel = document.getElementById('rdSearchSite');
  if (siteSel) siteSel.innerHTML = (_radarSearchSites || []).map(s => `<option value="${escHtml(s.id)}">${escHtml(s.label)}</option>`).join('');
}

async function populateRadarChannelSelect() {
  const channels = await getRadarChannels();
  const opts = channels.map(c => `<option value="${escHtml(c.id)}">${c.parentName ? escHtml(c.parentName) + ' / ' : ''}#${escHtml(c.name)}</option>`).join('');
  const sel = document.getElementById('rdChannel');
  if (sel) sel.innerHTML = '<option value="">— Aucun —</option>' + opts;
  if (_radarEditingId !== null) {
    const selE = document.getElementById(`rdEditChannel${_radarEditingId}`);
    const w = _radarWatches.find(x => x.id === _radarEditingId);
    if (selE && w) {
      selE.innerHTML = '<option value="">— Aucun —</option>' + opts;
      if (w.channel_id) selE.value = w.channel_id;
    }
  }
}

function radarStatusInfo(w) {
  if (!w.last_checked_at) return { label: 'Jamais vérifié', color: 'var(--t3)' };
  const when = new Date(w.last_checked_at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  if (w.last_status === 'in_stock') return { label: `En stock (vérifié ${when})`, color: 'var(--green)' };
  if (w.last_status === 'invitation_only') return { label: `Sur invitation — pas d'achat direct (vérifié ${when})`, color: '#f5a623' };
  if (w.last_status === 'out_of_stock') return { label: `Rupture (vérifié ${when})`, color: 'var(--fire2)' };
  return { label: `Statut inconnu (vérifié ${when})`, color: 'var(--t3)' };
}

let _radarEditingId = null;

function renderRadarWatch(w) {
  const editing = _radarEditingId === w.id;
  const status = radarStatusInfo(w);
  return `
    <div class="vinted-watch-row ${w.enabled ? '' : 'disabled'}">
      <div class="vinted-watch-main" onclick="toggleRadarEdit(${w.id})">
        <div class="vinted-watch-leftinfo">
          <div class="goal-card-no-img"></div>
          <div class="vinted-watch-info">
            <div class="vinted-watch-name">${escHtml(w.label)}</div>
            <div class="vinted-watch-meta" style="color:${status.color}">${status.label} · toutes les ${formatVintedInterval(w.check_interval_seconds)}${w.channel_id ? ' · Discord actif' : ''}</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center" onclick="event.stopPropagation()">
          <a href="${escHtml(w.url)}" target="_blank" rel="noopener" class="btn-ghost">Voir ↗</a>
          <button class="btn-ghost" onclick="checkRadarWatchNow(${w.id},this)">Vérifier</button>
          <button class="btn-ghost" onclick="toggleRadarWatch(${w.id})">${w.enabled ? '⏸' : '▶'}</button>
          <button class="btn-ghost" onclick="deleteRadarWatch(${w.id})">✕</button>
        </div>
      </div>
      ${editing ? renderRadarWatchEdit(w) : ''}
    </div>`;
}

function renderRadarWatchEdit(w) {
  return `
    <div class="vinted-watch-edit" onclick="event.stopPropagation()">
      <div class="goal-form-field"><label>Nom</label><input type="text" id="rdEditLabel${w.id}" value="${escHtml(w.label)}"></div>
      <div class="goal-form-field"><label>Lien</label><input type="text" id="rdEditUrl${w.id}" value="${escHtml(w.url)}"></div>
      <div class="goal-form-field"><label>Vérifier toutes les (minutes)</label><input type="number" id="rdEditInterval${w.id}" value="${Math.max(1, Math.round((w.check_interval_seconds || 180) / 60))}" min="1" step="1"></div>
      <div class="goal-form-field"><label>Salon Discord</label><select id="rdEditChannel${w.id}"><option value="">— Aucun —</option></select></div>
      <div class="tracking-card-edit-actions">
        <button class="btn-ghost" onclick="toggleRadarEdit(${w.id})">Annuler</button>
        <button class="btn-test" style="font-size:11px;padding:8px 16px;letter-spacing:1px" onclick="saveRadarWatchEdit(${w.id})">Enregistrer</button>
      </div>
      <div class="auth-error" id="rdEditError${w.id}" style="flex-basis:100%"></div>
    </div>`;
}

function toggleRadarEdit(id) {
  _radarEditingId = (_radarEditingId === id) ? null : id;
  renderRadarTab();
}

async function createRadarWatch() {
  const label = document.getElementById('rdLabel')?.value.trim();
  const url = document.getElementById('rdUrl')?.value.trim();
  // Saisie en minutes (9 déc. 2026), envoyée en secondes comme avant
  const checkIntervalSeconds = Math.max(60, Math.round(parseFloat(document.getElementById('rdInterval')?.value || '3') * 60));
  const channelId = document.getElementById('rdChannel')?.value;
  const errEl = document.getElementById('rdError');
  errEl.textContent = '';
  if (!label || !url) { errEl.textContent = 'Nom et lien requis'; return; }
  try {
    const res = await fetch('/api/restock-watches', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ label, url, checkIntervalSeconds, channelId })
    }).then(r => r.json());
    if (!res.success) { errEl.textContent = res.error || 'Erreur'; return; }
    toast('✓ Produit ajouté au radar');
    loadRadarTab();
  } catch { errEl.textContent = 'Erreur réseau'; }
}

async function saveRadarWatchEdit(id) {
  const errEl = document.getElementById(`rdEditError${id}`);
  const label = document.getElementById(`rdEditLabel${id}`)?.value.trim();
  const url = document.getElementById(`rdEditUrl${id}`)?.value.trim();
  if (!label || !url) { if (errEl) errEl.textContent = 'Nom et lien requis'; return; }
  const body = {
    label, url,
    checkIntervalSeconds: Math.max(60, Math.round(parseFloat(document.getElementById(`rdEditInterval${id}`)?.value || '3') * 60)),
    channelId: document.getElementById(`rdEditChannel${id}`)?.value,
  };
  try {
    const res = await fetch(`/api/restock-watches/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(body) }).then(r => r.json());
    if (res.success) { toast('✓ Modifié'); _radarEditingId = null; loadRadarTab(); }
    else if (errEl) errEl.textContent = res.error || 'Erreur';
  } catch { if (errEl) errEl.textContent = 'Erreur réseau'; }
}

async function toggleRadarWatch(id) {
  try {
    const res = await fetch(`/api/restock-watches/${id}/toggle`, { method: 'PATCH', credentials: 'include' }).then(r => r.json());
    if (res.success) loadRadarTab(); else toast(res.error || 'Erreur', 'err');
  } catch { toast('Erreur réseau', 'err'); }
}

async function checkRadarWatchNow(id, btn) {
  if (btn) { btn.disabled = true; btn.textContent = '⟳ …'; }
  try {
    const res = await fetch(`/api/restock-watches/${id}/check`, { method: 'POST', credentials: 'include' }).then(r => r.json());
    if (res.success) {
      const labels = { in_stock: '✓ En stock', invitation_only: 'Sur invitation (pas d\'achat direct)', out_of_stock: '✓ Toujours en rupture', unknown: '⚠ Statut inconnu (page bloquée ?)' };
      toast(labels[res.status] || '✓ Vérifié');
      loadRadarTab();
    } else toast(res.error || 'Erreur', 'err');
  } catch { toast('Erreur réseau', 'err'); }
}

async function deleteRadarWatch(id) {
  const ok = await confirmModal('Retirer ce produit du radar ?', { okLabel: 'Retirer', danger: true });
  if (!ok) return;
  try {
    const res = await fetch(`/api/restock-watches/${id}`, { method: 'DELETE', credentials: 'include' }).then(r => r.json());
    if (res.success) { toast('✓ Retiré'); loadRadarTab(); }
    else toast(res.error || 'Erreur', 'err');
  } catch { toast('Erreur réseau', 'err'); }
}
