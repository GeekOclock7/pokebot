/* ── RAPPORTS.JS — Réglages > Discord > « Rapports par série » (7 déc. 2026) ──
   Un rapport hebdomadaire posté dans le salon Discord de chaque série. Le salon est retrouvé
   par son nom dans les catégories « Bloc … » ; ici on voit l'association, on la corrige si
   besoin, on choisit le jour et l'heure, et on peut envoyer un essai dans #test-bot. */

let _sr = { data: null, channels: [], filter: 'all', testCh: null };
const SR_DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

async function loadSetReports() {
  const el = document.getElementById('setReportsContent');
  if (!el) return;
  if (!_sr.data) el.innerHTML = '<div class="no-res">Chargement…</div>';
  const [d, ch] = await Promise.all([
    fetch('/api/set-reports', { credentials: 'include' }).then(r => r.json()).catch(() => ({})),
    fetch('/api/channels', { credentials: 'include' }).then(r => r.json()).catch(() => ({})),
  ]);
  if (!d.success) { el.innerHTML = '<div class="no-res">Impossible de charger les rapports par série</div>'; return; }
  _sr.data = d; _sr.channels = ch.channels || [];
  if (_sr.testCh === null) _sr.testCh = (_sr.channels.find(c => /test-bot/.test(c.name)) || {}).id || '';
  renderSetReports();
}

function _srChannelOptions(selected) {
  let html = '', group = null;
  for (const c of _sr.channels) {
    const g = c.parentName || 'Sans catégorie';
    if (g !== group) { if (group !== null) html += '</optgroup>'; html += `<optgroup label="${escHtml(g)}">`; group = g; }
    html += `<option value="${escHtml(c.id)}"${c.id === selected ? ' selected' : ''}>#${escHtml(c.name)}</option>`;
  }
  return html + (group !== null ? '</optgroup>' : '');
}

function renderSetReports() {
  const el = document.getElementById('setReportsContent');
  const d = _sr.data;
  if (!el || !d) return;
  const c = d.config || {};
  const found = d.sets.filter(s => s.channelId).length, missing = d.sets.filter(s => !s.how).length;
  const f = _sr.filter;
  const rows = d.sets.filter(s => f === 'all' || (f === 'missing' ? !s.how : s.how === f));
  const run = d.running ? `<div class="ct-sub" style="margin:8px 0">Envoi en cours : ${d.running.done} / ${d.running.total} (${d.running.sent} envoyés, ${d.running.skipped} sans données).</div>` : '';
  const last = c.lastRun ? new Date(c.lastRun).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'jamais';
  el.innerHTML = `
    <h3 class="goals-title" style="margin:28px 0 8px">Rapports par série</h3>
    <p class="discord-modal-sub">Chaque semaine, un rapport dans le salon de chaque série : valeur du set et son évolution, ventes de la semaine, hausses et baisses, cartes les plus vendues et les plus chères. Les salons sont retrouvés par leur nom dans les catégories « Bloc ». ${found} séries sur ${d.sets.length} ont un salon${missing ? `, ${missing} sans salon trouvé` : ''}.</p>
    ${d.ready ? '' : '<div class="ct-sub" style="margin:6px 0">Bot Discord non connecté : la liste des salons est vide.</div>'}
    <div class="toggle-row" style="margin-top:10px">
      <span class="toggle-label">Envoyer chaque semaine</span>
      <label class="tog"><input type="checkbox" id="srEnabled" ${c.enabled ? 'checked' : ''} onchange="saveSetReportsConfig()"><span class="tog-sl"></span></label>
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;margin-top:10px">
      <label><span class="field-label">Jour</span><select id="srDay" onchange="saveSetReportsConfig()">${SR_DAYS.map((n, i) => `<option value="${i}"${i === c.weekday ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label><span class="field-label">Heure</span><select id="srHour" onchange="saveSetReportsConfig()">${Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === c.hour ? ' selected' : ''}>${h} h</option>`).join('')}</select></label>
      <label class="toggle-row" style="gap:8px"><span class="toggle-label">Sauter les séries sans cote ni vente</span>
        <label class="tog"><input type="checkbox" id="srSkip" ${c.skipEmpty ? 'checked' : ''} onchange="saveSetReportsConfig()"><span class="tog-sl"></span></label></label>
    </div>
    <div class="ct-sub" style="margin-top:6px">Dernier envoi : ${last}. Envoi étalé : un salon toutes les 20 secondes.</div>
    ${run}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
      <button class="btn-ghost" onclick="runSetReportsNow()" ${d.running ? 'disabled' : ''}>Envoyer maintenant à toutes les séries</button>
      <button class="btn-ghost" onclick="loadSetReports()">Actualiser</button>
    </div>
    <label style="display:block;margin-top:10px"><span class="field-label">Salon des essais</span>
      <select onchange="_sr.testCh=this.value"><option value="">Salon de la série</option>${_srChannelOptions(_sr.testCh)}</select></label>
    <div class="goal-filters" style="margin:14px 0 8px">
      ${[['all', 'Toutes'], ['auto', 'Trouvées'], ['manuel', 'Choisies à la main'], ['missing', 'Sans salon'], ['off', 'Désactivées']]
        .map(([k, l]) => `<button class="goal-filter-btn ${f === k ? 'active' : ''}" onclick="_sr.filter='${k}';renderSetReports()">${l}</button>`).join('')}
    </div>
    <div class="sr-list">${rows.length ? rows.map(s => `
      <div class="sr-row" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid var(--bd)">
        <span style="flex:1 1 200px"><b>${escHtml(s.setName)}</b><span class="ct-sub"> ${escHtml(s.setId)} · ${s.cards} cartes${s.lastSent ? ' · envoyé le ' + new Date(s.lastSent).toLocaleDateString('fr-FR') : ''}</span></span>
        <select style="flex:1 1 220px" onchange="setSetReportChannel(${jsArg(s.setId)}, this.value)">
          <option value="__auto"${s.how === 'auto' || !s.how ? ' selected' : ''}>${s.how === 'auto' ? 'Auto : #' + escHtml(s.channelName) : 'Auto : aucun salon trouvé'}</option>
          <option value="__off"${s.how === 'off' ? ' selected' : ''}>Ne pas envoyer</option>
          ${_srChannelOptions(s.how === 'manuel' ? s.channelId : null)}
        </select>
        <button class="btn-ghost" onclick="testSetReport(${jsArg(s.setId)})" ${s.channelId ? '' : 'disabled'} title="Envoie le rapport de cette série dans le salon des essais (rien n’est enregistré)">Essai</button>
      </div>`).join('') : '<div class="acc-empty">Aucune série</div>'}</div>`;
}

async function saveSetReportsConfig() {
  const body = {
    enabled: document.getElementById('srEnabled').checked,
    weekday: +document.getElementById('srDay').value, hour: +document.getElementById('srHour').value,
    skipEmpty: document.getElementById('srSkip').checked,
  };
  const d = await fetch('/api/set-reports/config', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json()).catch(() => ({}));
  toast(d.success ? 'Réglage enregistré' : (d.error || 'Erreur'), d.success ? 'ok' : 'err');
  if (d.success) loadSetReports();
}

async function setSetReportChannel(setId, value) {
  const channelId = value === '__auto' ? null : value === '__off' ? '' : value;
  const d = await fetch('/api/set-reports/channel', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ setId, channelId }) }).then(r => r.json()).catch(() => ({}));
  toast(d.success ? 'Salon enregistré' : (d.error || 'Erreur'), d.success ? 'ok' : 'err');
  loadSetReports();
}

// Essai : dans le salon des essais (#test-bot par défaut), sinon dans celui de la série. N'enregistre rien.
async function testSetReport(setId) {
  const channelId = _sr.testCh || undefined;
  toast('Envoi de l’essai…', 'ok');
  const d = await fetch('/api/set-reports/test', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ setId, channelId }) }).then(r => r.json()).catch(() => ({}));
  toast(d.success ? 'Essai envoyé' : (d.error || 'Erreur'), d.success ? 'ok' : 'err');
}

async function runSetReportsNow() {
  const d = await fetch('/api/set-reports/run', { method: 'POST', credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  toast(d.success ? 'Envoi lancé (un salon toutes les 20 s)' : (d.error || 'Erreur'), d.success ? 'ok' : 'err');
  setTimeout(loadSetReports, 1500);
}
