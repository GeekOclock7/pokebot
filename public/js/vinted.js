/* ── VINTED.JS — Alertes de prix Vinted (admin) ── */

let _vintedWatches = [];
let _vintedAlerts = [];
let _vintedChannels = null;
let _vwSelectedCard = null; // {id, name, number, series, image} — choisi via recherche TCG
let _vwManualMode = false;
let _vwSearchResults = [];
let _vintedShowDismissed = false; // false = annonces actives, true = annonces masquées
let _vintedTransferChannel = null; // {channelId, channelName} — salon "définitif" cible du bouton Transférer
let _vintedAlertsFilterWatchId = null; // null = toutes les annonces, sinon filtré sur une seule alerte active
let _vintedPingConfig = null; // {discordUserId} — ID Discord à mentionner quand le ping est activé sur une alerte

// Fréquence en secondes — champ libre (mini 15s, même borne que le serveur),
// avec juste un affichage lisible (s/min/h/j) au lieu d'un menu à presets.
function formatVintedInterval(sec) {
  sec = Number(sec) || 900;
  if (sec < 60) return `${sec} s`;
  if (sec < 3600) { const m = sec / 60; return `${Number.isInteger(m) ? m : m.toFixed(1)} min`; }
  if (sec < 86400) { const h = sec / 3600; return `${Number.isInteger(h) ? h : h.toFixed(1)} h`; }
  const d = sec / 86400;
  return `${Number.isInteger(d) ? d : d.toFixed(1)} j`;
}

async function loadVintedTab() {
  const [w, a, t, p] = await Promise.all([
    fetch('/api/vinted-watches', { credentials: 'include' }).then(r => r.json()).catch(() => ({ watches: [] })),
    fetch(`/api/vinted-alerts${_vintedShowDismissed ? '?dismissed=1' : ''}`, { credentials: 'include' }).then(r => r.json()).catch(() => ({ alerts: [] })),
    fetch('/api/vinted-transfer-channel', { credentials: 'include' }).then(r => r.json()).catch(() => ({})),
    fetch('/api/vinted-ping-config', { credentials: 'include' }).then(r => r.json()).catch(() => ({}))
  ]);
  _vintedWatches = w.watches || [];
  _vintedAlerts = a.alerts || [];
  _vintedTransferChannel = t.channelId ? t : null;
  _vintedPingConfig = p.discordUserId ? p : null;
  renderVintedTab();
}

async function refreshVintedTab(btn) {
  if (btn) { btn.disabled = true; btn.textContent = '⟳ …'; }
  await loadVintedTab();
  toast('✓ Actualisé');
  // btn est recréé par le re-render de loadVintedTab, pas besoin de le réactiver
}

function toggleVintedDismissedView() {
  _vintedShowDismissed = !_vintedShowDismissed;
  loadVintedTab();
}

async function getVintedChannels() {
  if (_vintedChannels) return _vintedChannels;
  try {
    const r = await fetch('/api/channels', { credentials: 'include' }).then(x => x.json());
    _vintedChannels = r.channels || [];
  } catch { _vintedChannels = []; }
  return _vintedChannels;
}

// Alertes reliées à la cote (5 déc. 2026) : prix max = X % de la cote, recalculé chaque nuit
const VW_COTE_PCTS = [50, 60, 70, 80, 90, 100];
function vwCotePctOptions(cur) {
  return `<option value="">Prix max fixe</option>` + VW_COTE_PCTS.map(p => `<option value="${p}"${cur == p ? ' selected' : ''}>${p} % de la cote</option>`).join('');
}
function vwCoteMeta(w) {
  if (!w.cote_pct) return '';
  const kind = w.cote_kind === 'indicatif' ? ' indicative' : '';
  return ` (${w.cote_pct} % de la cote${kind} ${fmtEur(w.cote_value)}${w.cote_variant && w.cote_variant !== 'Normale' ? ', ' + escHtml(w.cote_variant) : ''}, recalculé chaque nuit)`;
}

function renderVintedTab() {
  const el = document.getElementById('vintedContent');
  if (!el) return;
  // Vide par défaut — ne s'affiche qu'après avoir cliqué sur "Annonces trouvées"
  // d'une alerte active, pour ne pas tout mélanger.
  const filteredAlerts = _vintedAlertsFilterWatchId !== null
    ? _vintedAlerts.filter(a => a.watch_id === _vintedAlertsFilterWatchId)
    : [];
  const _vintedAlertsFilterWatchName = _vintedAlertsFilterWatchId !== null
    ? (_vintedWatches.find(w => w.id === _vintedAlertsFilterWatchId)?.card_name || null)
    : null;
  el.innerHTML = `
    <div class="goals-header">
      <h2 class="goals-title">Alertes Vinted</h2>
      <button class="btn-ghost" onclick="refreshVintedTab(this)">⟳ Actualiser</button>
    </div>
    <div class="vinted-forms-row">
      <div class="vinted-form">
        <div class="goal-form-field"><label>Carte à surveiller</label></div>
        <div id="vwPickerZone">${_vwManualMode ? renderVwManualInputs() : renderVwSearchZone()}</div>

        <div class="vinted-form-row" style="margin-top:14px;grid-template-columns:1fr 1fr 1fr">
          <div class="goal-form-field"><label>Prix mini (€) <span style="opacity:.4;font-size:11px">(opt.)</span></label><input type="number" id="vwMinPrice" placeholder="0" min="0" step="0.5"></div>
          <div class="goal-form-field"><label>Prix max (€)</label><input type="number" id="vwMaxPrice" placeholder="50" min="0" step="0.5"></div>
          <div class="goal-form-field"><label>Salon Discord <span style="opacity:.4;font-size:11px">(opt.)</span></label><select id="vwChannel"><option value="">— Aucun —</option></select></div>
        </div>
        <div class="goal-form-field"><label>Ou prix max relié à la cote <span style="opacity:.4;font-size:11px">(recalculé chaque nuit, carte du catalogue, toutes les 15 min au plus)</span></label><select id="vwCotePct" onchange="document.getElementById('vwMaxPrice').disabled=!!this.value">${vwCotePctOptions('')}</select></div>
        <div class="vinted-form-row">
          <div class="goal-form-field"><label>Fréquence de recherche (sec) <span style="opacity:.4;font-size:11px">(mini 15)</span></label><input type="number" id="vwCheckInterval" value="900" min="15" step="1"></div>
          <div class="toggle-row"><span class="toggle-label">Me ping sur Discord</span><label class="tog"><input type="checkbox" id="vwPingOnAlert"><span class="tog-sl"></span></label></div>
        </div>
        <button class="btn-primary" onclick="createVintedWatch()">+ Ajouter l'alerte</button>
        <div class="auth-error" id="vwError" style="margin-top:8px"></div>
      </div>

      <div class="vinted-form">
        <div class="vinted-add-title">Réglages</div>
        <div class="goal-form-field"><label>Salon définitif <span style="opacity:.4;font-size:11px">(cible du bouton « Transférer » sur une alerte)</span></label></div>
        <div class="vinted-form-row">
          <select id="vwTransferChannel"><option value="">— Non configuré —</option></select>
          <button class="btn-primary" onclick="saveVintedTransferChannel()">Enregistrer</button>
        </div>
        <div class="auth-error" id="vwTransferError" style="margin-top:6px"></div>

        <div class="goal-form-field" style="margin-top:16px"><label>Ton ID Discord <span style="opacity:.4;font-size:11px">(mentionné quand « Me ping » est activé sur une alerte — clic droit sur ton profil → Copier l'ID, mode développeur requis)</span></label></div>
        <div class="vinted-form-row">
          <input type="text" id="vwPingUserId" placeholder="ex: 123456789012345678" value="${escHtml(_vintedPingConfig?.discordUserId || '')}">
          <button class="btn-primary" onclick="saveVintedPingConfig()">Enregistrer</button>
        </div>
        <div class="auth-error" id="vwPingError" style="margin-top:6px"></div>
      </div>
    </div>

    <div class="vinted-section-title">Alertes (${_vintedWatches.length}, dont ${_vintedWatches.filter(w => w.enabled).length} actives sur 20 au maximum)</div>
    <div class="vinted-watches-list" id="vintedWatchesList">
      ${_vintedWatches.length ? _vintedWatches.map(renderVintedWatch).join('') : '<div class="goals-empty" style="padding:24px">Aucune alerte configurée</div>'}
    </div>

    <div class="goals-header" style="margin-bottom:10px">
      <div class="vinted-section-title" style="margin-bottom:0">
        ${_vintedShowDismissed ? 'Annonces masquées' : 'Annonces trouvées'}${_vintedAlertsFilterWatchName ? ` — ${escHtml(_vintedAlertsFilterWatchName)} (${filteredAlerts.length})` : ''}
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <span id="vintedCheckAllStatus" style="font-size:11px;color:var(--t3)"></span>
        ${!_vintedShowDismissed && filteredAlerts.length ? `<button class="btn-ghost" id="vintedCheckAllBtn" onclick="checkAllVintedAlerts()">Tout vérifier (${filteredAlerts.length})</button>` : ''}
        ${_vintedAlertsFilterWatchId !== null ? '<button class="btn-ghost" onclick="filterVintedAlertsByWatch(null)">✕ Fermer</button>' : ''}
        ${_vintedAlertsFilterWatchId !== null ? `<button class="btn-ghost" onclick="toggleVintedDismissedView()">${_vintedShowDismissed ? '← Retour aux annonces actives' : 'Voir les annonces masquées'}</button>` : ''}
      </div>
    </div>
    <div class="vinted-alerts-list" id="vintedAlertsList">
      ${_vintedAlertsFilterWatchId === null
        ? `<div class="goals-empty" style="padding:24px">Clique sur « Annonces trouvées » sur une alerte active ci-dessus pour voir ses résultats ici</div>`
        : (filteredAlerts.length
            ? filteredAlerts.map(a => renderVintedAlert(a, _vintedShowDismissed)).join('')
            : `<div class="goals-empty" style="padding:24px">${_vintedShowDismissed ? 'Aucune annonce masquée pour cette carte' : 'Rien pour l\'instant — les annonces sous le seuil apparaîtront ici'}</div>`)}
    </div>`;

  populateVintedChannelSelect();
}

async function populateVintedChannelSelect() {
  const channels = await getVintedChannels();
  const opts = channels.map(c =>
    `<option value="${escHtml(c.id)}">${c.parentName ? escHtml(c.parentName) + ' / ' : ''}#${escHtml(c.name)}</option>`
  ).join('');

  const sel = document.getElementById('vwChannel');
  if (sel) sel.innerHTML = '<option value="">— Aucun —</option>' + opts;

  const selT = document.getElementById('vwTransferChannel');
  if (selT) {
    selT.innerHTML = '<option value="">— Non configuré —</option>' + opts;
    if (_vintedTransferChannel?.channelId) selT.value = _vintedTransferChannel.channelId;
  }

  if (_vintedEditingWatchId !== null) {
    const selE = document.getElementById(`vwEditChannel${_vintedEditingWatchId}`);
    const w = _vintedWatches.find(x => x.id === _vintedEditingWatchId);
    if (selE && w) {
      selE.innerHTML = '<option value="">— Aucun —</option>' + opts;
      if (w.channel_id) selE.value = w.channel_id;
    }
  }
}

async function saveVintedTransferChannel() {
  const errEl = document.getElementById('vwTransferError');
  const sel = document.getElementById('vwTransferChannel');
  const channelId = sel.value;
  if (!channelId) { errEl.textContent = 'Choisis un salon'; return; }
  const channelName = sel.options[sel.selectedIndex].textContent;
  const res = await fetch('/api/vinted-transfer-channel', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelId, channelName })
  }).then(r => r.json()).catch(() => ({ success: false }));
  if (res.success) {
    errEl.textContent = '';
    _vintedTransferChannel = { channelId, channelName };
    toast('✓ Salon définitif enregistré');
  } else {
    errEl.textContent = res.error || 'Erreur';
  }
}

async function saveVintedPingConfig() {
  const errEl = document.getElementById('vwPingError');
  const discordUserId = document.getElementById('vwPingUserId').value.trim();
  if (!/^\d{5,25}$/.test(discordUserId)) { errEl.textContent = 'ID Discord invalide (uniquement des chiffres)'; return; }
  const res = await fetch('/api/vinted-ping-config', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ discordUserId })
  }).then(r => r.json()).catch(() => ({ success: false }));
  if (res.success) {
    errEl.textContent = '';
    _vintedPingConfig = { discordUserId };
    toast('✓ ID Discord enregistré');
  } else {
    errEl.textContent = res.error || 'Erreur';
  }
}

// ── SÉLECTION DE CARTE (recherche TCG → nom/numéro/image fiables pour le
// filtrage texte et la comparaison d'image) ou saisie manuelle en secours ──
function renderVwSearchZone() {
  if (_vwSelectedCard) {
    const c = _vwSelectedCard;
    return `
      <div class="vinted-selected-card">
        ${c.image ? `<img src="${escHtml(c.image)}" alt="${escHtml(c.name)}">` : ''}
        <div class="vinted-selected-card-info">
          <div class="vinted-watch-name">${escHtml(c.name)}${c.number ? ' <span class="vinted-watch-num">#' + escHtml(c.number) + '</span>' : ''}</div>
          <div class="vinted-watch-meta">${escHtml(c.series || '')}</div>
        </div>
        <button class="btn-ghost" onclick="clearVwSelectedCard()">Changer</button>
      </div>`;
  }
  return `
    <div class="goal-search-row">
      <input type="text" id="vwCardSearch" placeholder="Rechercher un Pokémon, ex: Dracaufeu…" onkeydown="if(event.key==='Enter')searchVintedCard()">
      <button class="btn-primary" onclick="searchVintedCard()">Rechercher</button>
    </div>
    <div id="vwSearchStatus" style="color:var(--t3);font-size:12px;padding:6px 0"></div>
    <div id="vwSearchResults" class="goal-search-results"></div>
    <button class="btn-ghost" style="margin-top:8px" onclick="toggleVwManualMode(true)">Saisir manuellement à la place</button>`;
}

function renderVwManualInputs() {
  return `
    <div class="goal-form-field"><label>Nom de la carte</label><input type="text" id="vwCardName" placeholder="ex: Dracaufeu ex"></div>
    <div class="goal-form-field"><label>N° <span style="opacity:.4;font-size:11px">(opt.)</span></label><input type="text" id="vwCardNumber" placeholder="234/091"></div>
    <div style="font-size:11px;color:var(--t3);margin:4px 0 8px">⚠ Pas de comparaison d'image possible en saisie manuelle (pas d'image de référence)</div>
    <button class="btn-ghost" onclick="toggleVwManualMode(false)">Rechercher la carte à la place</button>`;
}

function toggleVwManualMode(manual) {
  _vwManualMode = manual;
  _vwSelectedCard = null;
  document.getElementById('vwPickerZone').innerHTML = manual ? renderVwManualInputs() : renderVwSearchZone();
}

function clearVwSelectedCard() {
  _vwSelectedCard = null;
  document.getElementById('vwPickerZone').innerHTML = renderVwSearchZone();
}

// Même logique que la recherche de l'onglet Objectifs : TCGdex FR en priorité,
// complété par TCGdex EN uniquement pour les séries jamais sorties en France
// (Gym, Legendary Collection…) — réutilise les helpers déjà définis dans
// goals.js (chargé avant ce fichier), pas besoin de dupliquer cette logique.
async function searchVintedCard() {
  const q = document.getElementById('vwCardSearch').value.trim();
  if (!q) return;
  const statusEl = document.getElementById('vwSearchStatus');
  const resultsEl = document.getElementById('vwSearchResults');
  statusEl.textContent = 'Recherche en cours…';
  resultsEl.innerHTML = '';

  const [map, frSetIds, tcgPocketSetIds] = await Promise.all([getFrEnMap(), getFrSetIds(), getTcgPocketSetIds()]);
  const enQuery = map[q.toLowerCase().trim()] || q;
  const MAX_CARDS = 200;
  const MAX_SETS = 60;

  async function searchLocale(locale, name, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const data = await fetch(`https://api.tcgdex.net/v2/${locale}/cards?name=${encodeURIComponent(name)}`, { signal: controller.signal }).then(r => r.json());
      return Array.isArray(data) ? data : [];
    } finally { clearTimeout(timer); }
  }

  let frHits, enHits;
  try {
    try {
      [frHits, enHits] = await Promise.all([searchLocale('fr', q, 20000), searchLocale('en', enQuery, 20000)]);
    } catch {
      statusEl.textContent = 'Recherche lente, nouvel essai…';
      [frHits, enHits] = await Promise.all([searchLocale('fr', q, 30000), searchLocale('en', enQuery, 30000)]);
    }
  } catch(e) {
    statusEl.textContent = `⚠ TCGdex met trop de temps à répondre pour "${q}" — réessaie dans quelques instants.`;
    return;
  }

  frHits = frHits.filter(c => !tcgPocketSetIds.has(tcgdexSetIdFromCardId(c.id, c.localId)));
  enHits = enHits.filter(c => !tcgPocketSetIds.has(tcgdexSetIdFromCardId(c.id, c.localId)));

  const frHitSetIds = new Set(frHits.map(c => tcgdexSetIdFromCardId(c.id, c.localId)));
  const enOnlyHits = enHits.filter(c => {
    const setId = tcgdexSetIdFromCardId(c.id, c.localId);
    return !frSetIds.has(setId) && !frHitSetIds.has(setId);
  });

  const hits = [...frHits.map(c => ({ ...c, locale: 'fr' })), ...enOnlyHits.map(c => ({ ...c, locale: 'en' }))].slice(0, MAX_CARDS);

  const setKeys = new Map();
  for (const c of hits) {
    const setId = tcgdexSetIdFromCardId(c.id, c.localId);
    setKeys.set(`${c.locale}:${setId}`, { locale: c.locale, setId });
  }
  const setKeyList = Array.from(setKeys.values()).slice(0, MAX_SETS);
  if (setKeyList.length) statusEl.textContent = `Récupération des sets… (${setKeyList.length})`;

  const setDataMap = new Map();
  await Promise.all(setKeyList.map(async ({ locale, setId }) => {
    try {
      const set = await fetch(`https://api.tcgdex.net/v2/${locale}/sets/${setId}`).then(r => r.json());
      const cardsByLocalId = new Map((set.cards || []).map(sc => [String(sc.localId), sc]));
      setDataMap.set(`${locale}:${setId}`, { name: set.name || setId, total: set.cardCount?.official || null, releaseDate: set.releaseDate || '', cardsByLocalId });
    } catch {}
  }));

  // number stocké en "X/Y" (numéro + total du set, ex: "7/123") quand dispo — permet
  // au serveur de distinguer deux cartes qui partagent le même numéro dans des sets
  // différents (ex: 7/123 vs 7/167), plutôt que de matcher sur le numéro seul.
  _vwSearchResults = [];
  for (const c of hits) {
    const setId = tcgdexSetIdFromCardId(c.id, c.localId);
    const setData = setDataMap.get(`${c.locale}:${setId}`);
    if (!setData) continue; // set hors limite (MAX_SETS) ou échec réseau — carte ignorée proprement
    const cardImg = setData.cardsByLocalId.get(String(c.localId));
    // TCGdex renvoie certains noms avec des tirets comme séparateur interne
    // (ex: "Méga-Darkrai-ex") au lieu d'espaces — en plus d'être moche à
    // l'affichage, ça casserait la recherche Vinted (les vendeurs écrivent
    // "Méga Darkrai EX" avec des espaces, pas des tirets).
    _vwSearchResults.push({
      id: c.id, name: (c.name || '').replace(/-/g, ' '), number: cardNumberFor(c.localId, setId, setData.name, setData.total),
      series: setData.name + (c.locale === 'en' ? ' (EN)' : ''),
      image: cardImg?.image ? cardImg.image + '/low.webp' : '',
      locale: c.locale, releaseDate: setData.releaseDate,
    });
  }

  // TCGdex ne trie pas les résultats de recherche — tri par date de sortie
  // décroissante (sets les plus récents d'abord), comme dans l'onglet Objectifs.
  _vwSearchResults.sort((a, b) => (b.releaseDate || '').localeCompare(a.releaseDate || ''));

  const transNote = enQuery.toLowerCase() !== q.toLowerCase() ? ` · <strong>${escHtml(enQuery)}</strong> (EN)` : '';
  statusEl.innerHTML = `${_vwSearchResults.length} carte(s) trouvée(s)${transNote}`;
  if (!_vwSearchResults.length) { resultsEl.innerHTML = '<div class="goals-empty" style="padding:20px">Aucun résultat</div>'; return; }

  resultsEl.innerHTML = _vwSearchResults.map(c => `
    <div class="vinted-pick-card" onclick="pickVwCard(${jsArg(c.id)})" title="${escHtml(c.name)} ${c.number ? '#'+escHtml(c.number) : ''}">
      ${c.image ? `<img src="${escHtml(c.image)}" alt="${escHtml(c.name)}" loading="lazy">` : '<div class="goal-card-no-img">?</div>'}
      <div class="vinted-pick-card-name">${escHtml(c.name)}</div>
      <div class="vinted-pick-card-num">${c.number ? '#'+escHtml(c.number) : ''} ${escHtml(c.series || '')}</div>
    </div>`).join('');
}

// Map EN→FR (inverse du dictionnaire FR→EN déjà utilisé pour la recherche) —
// nécessaire car Vinted est un site français : les vendeurs écrivent "Dracaufeu",
// pas "Charizard", donc le nom stocké/recherché doit être en français.
let _enFrMap = null;
async function getEnFrMap() {
  if (_enFrMap) return _enFrMap;
  const frEn = await getFrEnMap();
  _enFrMap = {};
  for (const [fr, en] of Object.entries(frEn)) {
    if (en && !_enFrMap[en.toLowerCase()]) _enFrMap[en.toLowerCase()] = fr;
  }
  return _enFrMap;
}

// Ne traduit que les mots qui correspondent à un nom de Pokémon connu — les
// suffixes comme "ex", "GX", "V", "Mega", "&" restent inchangés (identiques en FR).
async function translateCardNameToFr(enName) {
  const map = await getEnFrMap();
  return enName.replace(/[A-Za-z]+/g, word => {
    const fr = map[word.toLowerCase()];
    return fr ? fr.charAt(0).toUpperCase() + fr.slice(1) : word;
  });
}

async function pickVwCard(cardId) {
  const card = _vwSearchResults.find(c => c.id === cardId);
  if (!card) return;
  // Déjà en français pour les cartes trouvées via TCGdex /fr — la traduction mot à
  // mot ne sert plus que pour le repli EN (séries jamais sorties en France), où le
  // nom du Pokémon existe en français même si cette impression précise n'y existe pas.
  const name = card.locale === 'en' ? await translateCardNameToFr(card.name) : card.name;
  _vwSelectedCard = { ...card, name };
  document.getElementById('vwPickerZone').innerHTML = renderVwSearchZone();
}

let _vintedEditingWatchId = null; // id du watch dont le panneau d'édition est ouvert (1 seul à la fois)

function toggleVintedWatchEdit(id) {
  _vintedEditingWatchId = (_vintedEditingWatchId === id) ? null : id;
  renderVintedTab();
}

function renderVintedWatch(w) {
  const editing = _vintedEditingWatchId === w.id;
  const img = w.reference_image
    ? `<img src="${escHtml(w.reference_image)}" alt="${escHtml(w.card_name)}" loading="lazy">`
    : '<div class="goal-card-no-img">?</div>';
  const alertCount = _vintedAlerts.filter(a => a.watch_id === w.id).length;
  const isFiltered = _vintedAlertsFilterWatchId === w.id;
  return `
    <div class="vinted-watch-row ${w.enabled ? '' : 'disabled'}">
      <div class="vinted-watch-main" onclick="toggleVintedWatchEdit(${w.id})">
        <div class="vinted-watch-leftinfo">
          ${img}
          <div class="vinted-watch-info">
            <div class="vinted-watch-name">${escHtml(w.card_name)}${w.card_number ? ' <span class="vinted-watch-num">#' + escHtml(w.card_number) + '</span>' : ''}</div>
            <div class="vinted-watch-meta">${w.min_price != null ? `entre ${fmtEur(w.min_price)} et ${fmtEur(w.max_price)}` : `sous ${fmtEur(w.max_price)}`}${vwCoteMeta(w)} · toutes les ${formatVintedInterval(w.check_interval_seconds)}${w.channel_id ? ' · Discord actif' : ''}${w.ping_on_alert ? ' · 📣 Ping actif' : ''}</div>
          </div>
        </div>
        <div class="vinted-watch-actions" onclick="event.stopPropagation()">
          <button class="acc-btn ${isFiltered ? 'switch active' : 'switch'}" onclick="filterVintedAlertsByWatch(${isFiltered ? 'null' : w.id})">${isFiltered ? '✕ ' : ''}Annonces trouvées (${alertCount})</button>
          <button class="acc-btn switch" onclick="toggleVintedWatch(${w.id})">${w.enabled ? 'Pause' : 'Reprendre'}</button>
          <button class="acc-btn danger" onclick="deleteVintedWatch(${w.id})">Suppr</button>
        </div>
      </div>
      ${editing ? renderVintedWatchEdit(w) : ''}
    </div>`;
}

// Filtre la liste "Annonces trouvées" plus bas sur un seul watch (au lieu de
// tout mélanger) — id=null réaffiche toutes les cartes.
function filterVintedAlertsByWatch(id) {
  _vintedAlertsFilterWatchId = id;
  renderVintedTab();
  if (id !== null) document.getElementById('vintedAlertsList')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderVintedWatchEdit(w) {
  const img = w.reference_image || '';
  return `
    <div class="vinted-watch-edit" onclick="event.stopPropagation()">
      <div class="vinted-watch-edit-img" id="vwEditImgWrap${w.id}" style="${img ? '' : 'display:none'}">
        <img id="vwEditImagePreview${w.id}" src="${escHtml(img)}" alt=""
          onerror="this.closest('.vinted-watch-edit-img').style.display='none'"
          onload="this.closest('.vinted-watch-edit-img').style.display=''">
      </div>
      <div class="goal-form-field"><label>Nom de la carte</label><input type="text" id="vwEditName${w.id}" value="${escHtml(w.card_name)}"></div>
      <div class="goal-form-field"><label>N° <span style="opacity:.4;font-size:11px">(opt.)</span></label><input type="text" id="vwEditNumber${w.id}" value="${escHtml(w.card_number || '')}"></div>
      <div class="goal-form-field"><label>Prix mini (€) <span style="opacity:.4;font-size:11px">(opt.)</span></label><input type="number" id="vwEditMinPrice${w.id}" value="${w.min_price ?? ''}" min="0" step="0.5"></div>
      <div class="goal-form-field"><label>Prix max (€)</label><input type="number" id="vwEditPrice${w.id}" value="${w.max_price}" min="0" step="0.5"${w.cote_pct ? ' disabled' : ''}></div>
      <div class="goal-form-field"><label>Prix max relié à la cote</label><select id="vwEditCotePct${w.id}" onchange="document.getElementById('vwEditPrice${w.id}').disabled=!!this.value">${vwCotePctOptions(w.cote_pct || '')}</select></div>
      <div class="goal-form-field"><label>Salon Discord</label><select id="vwEditChannel${w.id}"><option value="">— Aucun —</option></select></div>
      <div class="goal-form-field"><label>Fréquence (sec) <span style="opacity:.4;font-size:11px">(mini 15)</span></label><input type="number" id="vwEditCheckInterval${w.id}" value="${w.check_interval_seconds || 900}" min="15" step="1"></div>
      <div class="toggle-row"><span class="toggle-label">Me ping sur Discord</span><label class="tog"><input type="checkbox" id="vwEditPingOnAlert${w.id}" ${w.ping_on_alert ? 'checked' : ''}><span class="tog-sl"></span></label></div>
      <div class="goal-form-field vinted-watch-edit-full">
        <label>Image de référence (URL) <span style="opacity:.4;font-size:11px">(pour la comparaison visuelle — optionnel, laisser vide pour effacer)</span></label>
        <input type="text" id="vwEditImage${w.id}" value="${escHtml(img)}" placeholder="https://…"
          oninput="const p=document.getElementById('vwEditImagePreview${w.id}');p.src=this.value">
      </div>
      <div class="vinted-watch-edit-actions">
        <button class="btn-ghost" onclick="toggleVintedWatchEdit(${w.id})">Annuler</button>
        <button class="btn-primary" onclick="saveVintedWatchEdit(${w.id})">Enregistrer</button>
      </div>
    </div>`;
}

async function saveVintedWatchEdit(id) {
  const cardName = document.getElementById(`vwEditName${id}`).value.trim();
  const cardNumber = document.getElementById(`vwEditNumber${id}`).value.trim();
  const minPrice = document.getElementById(`vwEditMinPrice${id}`).value;
  const maxPrice = document.getElementById(`vwEditPrice${id}`).value;
  const channelId = document.getElementById(`vwEditChannel${id}`).value;
  const referenceImage = document.getElementById(`vwEditImage${id}`).value.trim();
  const checkIntervalSeconds = document.getElementById(`vwEditCheckInterval${id}`).value;
  const pingOnAlert = document.getElementById(`vwEditPingOnAlert${id}`).checked;
  const cotePct = document.getElementById(`vwEditCotePct${id}`).value;
  if (!cardName || (!maxPrice && !cotePct)) { toast('Nom et prix max requis', 'err'); return; }
  if (pingOnAlert && !_vintedPingConfig?.discordUserId) { toast("Renseigne d'abord ton ID Discord pour activer le ping", 'err'); return; }
  const res = await fetch(`/api/vinted-watches/${id}`, {
    method: 'PATCH', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cardName, cardNumber, minPrice, maxPrice, channelId, referenceImage, checkIntervalSeconds, pingOnAlert, cotePct })
  }).then(r => r.json()).catch(() => ({ success: false }));
  if (res.success) {
    const bits = [];
    if (cotePct && res.maxPrice) bits.push(`prix max ${fmtEur(res.maxPrice)}`);
    if (res.pruned) bits.push(`${res.pruned} masquée${res.pruned > 1 ? 's' : ''} (hors fourchette)`);
    if (res.restored) bits.push(`${res.restored} restaurée${res.restored > 1 ? 's' : ''}`);
    toast(bits.length ? `✓ Alerte modifiée · ${bits.join(' · ')}` : '✓ Alerte modifiée');
    _vintedEditingWatchId = null;
    await loadVintedTab();
  } else {
    toast(res.error || 'Erreur', 'err');
  }
}

function renderVintedAlert(a, dismissed) {
  const date = new Date(a.found_at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const simBadge = (a.similarity !== null && a.similarity !== undefined)
    ? `<span class="vinted-sim-badge" title="Points de l'image de référence retrouvés dans la photo — 50 % et plus : même visuel" style="${a.similarity >= 50 ? 'color:var(--green)' : 'color:var(--t3)'}">${a.similarity >= 50 ? 'Même visuel' : 'Visuel différent'} ~${a.similarity}%</span>` : '';
  const actionBtn = dismissed
    ? `<button class="btn-ghost" onclick="restoreVintedAlert(${a.id})">↩ Restaurer</button>`
    : `<button class="btn-ghost" onclick="dismissVintedAlert(${a.id})">Masquer</button>`;
  return `
    <div class="vinted-alert-card">
      ${a.image ? `<img src="${escHtml(a.image)}" alt="${escHtml(a.title)}" loading="lazy">` : '<div class="goal-card-no-img">?</div>'}
      <div class="vinted-alert-info">
        <div class="vinted-alert-title">${escHtml(a.title)}</div>
        <div class="vinted-alert-meta">pour « ${escHtml(a.card_name)} » · ${date}</div>
        <div class="vinted-alert-row">
          <span class="vinted-alert-price">${fmtEur(a.price)}</span>
          ${renderVerdictBadge(a.verdict)}
          ${simBadge}
          <a href="${escHtml(a.url)}" target="_blank" rel="noopener" class="btn-primary" style="text-decoration:none">Voir sur Vinted ↗</a>
          <button class="btn-ghost" id="vintedCheckBtn${a.id}" onclick="checkVintedAlertAvailability(${a.id})">Vérifier</button>
          <span id="vintedCheckStatus${a.id}" style="font-size:11px"></span>
          ${actionBtn}
        </div>
      </div>
    </div>`;
}

let _vintedCheckAllRunning = false;

async function checkAllVintedAlerts() {
  if (_vintedCheckAllRunning) return;
  const ids = (_vintedAlertsFilterWatchId !== null ? _vintedAlerts.filter(a => a.watch_id === _vintedAlertsFilterWatchId) : []).map(a => a.id);
  if (!ids.length) return;
  _vintedCheckAllRunning = true;
  const btn = document.getElementById('vintedCheckAllBtn');
  const status = document.getElementById('vintedCheckAllStatus');
  if (btn) btn.disabled = true;
  let removedCount = 0;
  for (let i = 0; i < ids.length; i++) {
    if (status) status.textContent = `Vérification ${i + 1}/${ids.length}…`;
    const result = await checkVintedAlertAvailability(ids[i]);
    if (result === 'sold' || result === 'removed') {
      // Masque directement (sans re-render, ça viderait le panneau en cours de
      // boucle) — un seul rafraîchissement global une fois tout terminé.
      try {
        await fetch(`/api/vinted-alerts/${ids[i]}/dismiss`, { method: 'PATCH', credentials: 'include' });
        removedCount++;
      } catch {}
    }
    // Pause aléatoire entre chaque annonce pour ne pas enchaîner les requêtes
    // trop vite — pas de délai après la dernière.
    if (i < ids.length - 1) {
      const wait = 10000 + Math.random() * 5000;
      await new Promise(r => setTimeout(r, wait));
    }
  }
  if (status) status.textContent = `✓ ${ids.length} vérifiée${ids.length > 1 ? 's' : ''}${removedCount ? ` · ${removedCount} masquée${removedCount > 1 ? 's' : ''} (vendue/supprimée)` : ''}`;
  if (btn) btn.disabled = false;
  _vintedCheckAllRunning = false;
  if (removedCount) await loadVintedTab();
}

// Retourne le statut ('available'/'sold'/'removed') pour permettre à
// checkAllVintedAlerts() de décider s'il faut masquer l'annonce ; null si erreur.
async function checkVintedAlertAvailability(id) {
  const btn = document.getElementById(`vintedCheckBtn${id}`);
  const status = document.getElementById(`vintedCheckStatus${id}`);
  if (btn) btn.disabled = true;
  if (status) { status.style.color = 'var(--t3)'; status.textContent = '⟳ Vérification…'; }
  try {
    const res = await fetch(`/api/vinted-alerts/${id}/check`, { method: 'POST', credentials: 'include' }).then(r => r.json());
    if (!res.success) { if (status) { status.style.color = 'var(--fire2)'; status.textContent = '⚠ ' + (res.error || 'Erreur'); } return null; }
    const labels = {
      available: ['Toujours disponible', 'var(--green)'],
      sold: ['Vendue', 'var(--fire2)'],
      removed: ['Supprimée', 'var(--fire2)'],
    };
    const [text, color] = labels[res.status] || ['⚠ Statut inconnu', 'var(--t3)'];
    if (status) { status.style.color = color; status.textContent = text; }
    return res.status;
  } catch {
    if (status) { status.style.color = 'var(--fire2)'; status.textContent = '⚠ Erreur réseau'; }
    return null;
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function createVintedWatch() {
  const errEl = document.getElementById('vwError');
  let cardName, cardNumber, referenceImage;
  if (_vwManualMode) {
    cardName = document.getElementById('vwCardName').value.trim();
    cardNumber = document.getElementById('vwCardNumber').value.trim();
    referenceImage = null;
  } else {
    if (!_vwSelectedCard) { errEl.textContent = 'Choisis une carte via la recherche (ou passe en saisie manuelle)'; return; }
    cardName = _vwSelectedCard.name;
    cardNumber = _vwSelectedCard.number;
    referenceImage = _vwSelectedCard.image;
  }
  const minPrice = document.getElementById('vwMinPrice').value;
  const maxPrice = document.getElementById('vwMaxPrice').value;
  const channelId = document.getElementById('vwChannel').value;
  const checkIntervalSeconds = document.getElementById('vwCheckInterval').value;
  const pingOnAlert = document.getElementById('vwPingOnAlert').checked;
  const cotePct = document.getElementById('vwCotePct').value;
  if (!cardName || (!maxPrice && !cotePct)) { errEl.textContent = 'Nom de carte et prix max (ou % de la cote) requis'; return; }
  if (pingOnAlert && !_vintedPingConfig?.discordUserId) { errEl.textContent = "Renseigne d'abord ton ID Discord ci-dessous pour activer le ping"; return; }
  const res = await fetch('/api/vinted-watches', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cardName, cardNumber, minPrice, maxPrice, channelId, referenceImage, checkIntervalSeconds, pingOnAlert, cotePct })
  }).then(r => r.json()).catch(() => ({ success: false }));
  if (res.success) {
    toast(res.maxPrice ? `✓ Alerte créée, prix max ${fmtEur(res.maxPrice)}` : '✓ Alerte créée');
    _vwSelectedCard = null;
    _vwManualMode = false;
    await loadVintedTab();
  } else {
    errEl.textContent = res.error || 'Erreur';
  }
}

async function toggleVintedWatch(id) {
  const r = await fetch(`/api/vinted-watches/${id}/toggle`, { method: 'PATCH', credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  if (r.error) toast(r.error, 'err');
  await loadVintedTab();
}

async function deleteVintedWatch(id) {
  if (!await confirmModal('Supprimer cette alerte et son historique de résultats ?', { okLabel: 'Supprimer', danger: true })) return;
  await fetch(`/api/vinted-watches/${id}`, { method: 'DELETE', credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  toast('✓ Alerte supprimée');
  await loadVintedTab();
}

async function dismissVintedAlert(id) {
  await fetch(`/api/vinted-alerts/${id}/dismiss`, { method: 'PATCH', credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  _vintedAlerts = _vintedAlerts.filter(a => a.id !== id);
  renderVintedTab();
}

async function restoreVintedAlert(id) {
  await fetch(`/api/vinted-alerts/${id}/restore`, { method: 'PATCH', credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  _vintedAlerts = _vintedAlerts.filter(a => a.id !== id);
  renderVintedTab();
}
