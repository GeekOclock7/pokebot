/* ── HISTORY.JS — history, favorites, rapport auto ── */

let _histExpanded = null;

function saveHistory(name, meta={}, mainData=null) {
  const ts = Date.now();
  history = history.filter(h => h.name !== name);
  history.unshift({ name, ts, ...meta });
  if (history.length > 30) history.pop();
  localStorage.setItem('pb-history', JSON.stringify(history));
  if (mainData) {
    _histData[ts] = mainData;
    const keys = history.map(h => h.ts + '');
    for (const k of Object.keys(_histData)) if (!keys.includes(k)) delete _histData[k];
    try { localStorage.setItem('pb-history-data', JSON.stringify(_histData)); } catch(e) {}
  }
}

function clearHistory() {
  history = []; _histData = {};
  localStorage.setItem('pb-history', JSON.stringify(history));
  localStorage.removeItem('pb-history-data');
  refreshHistoryPanel();
}

function showClearHistoryConfirm(btn) {
  if (btn.dataset.confirm) {
    clearHistory();
    delete btn.dataset.confirm;
    btn.textContent = 'Vider l\'historique';
    btn.style.color = '';
    return;
  }
  btn.dataset.confirm = '1';
  btn.textContent = 'Confirmer ?';
  btn.style.color = 'var(--fire2)';
  setTimeout(() => {
    if (btn.dataset.confirm) {
      delete btn.dataset.confirm;
      btn.textContent = 'Vider l\'historique';
      btn.style.color = '';
    }
  }, 3000);
}

function toggleFav(name) {
  if (favorites.includes(name)) favorites = favorites.filter(f => f !== name);
  else favorites.push(name);
  localStorage.setItem('pb-favorites', JSON.stringify(favorites));
}

function isFav(name) { return favorites.includes(name); }

function histToggle(ts) {
  _histExpanded = _histExpanded === ts ? null : ts;
  refreshHistoryPanel();
}

function histRelaunch(name, ts) {
  const h = history.find(h => h.ts === ts);
  document.getElementById('cardName').value = name;
  if (h?.cardNumber) document.getElementById('cardNumber').value = h.cardNumber;
  if (h?.country) document.getElementById('country').value = h.country;
  if (h?.graded != null) document.getElementById('graded').checked = h.graded;
  if (h?.gradedOnly != null) document.getElementById('gradedOnly').checked = h.gradedOnly;
  switchTab('analyse', document.querySelector('.tab-btn'));
  doSearch();
}

function histShow(ts) {
  const data = _histData[ts];
  if (!data) { toast('Données non disponibles (ancienne entrée)', 'err'); return; }
  switchTab('analyse', document.querySelector('.tab-btn'));
  renderResults(data);
}

function histRelDate(ts) {
  if (!ts) return '';
  const diff = (Date.now() - ts) / 1000;
  if (diff < 60) return 'à l\'instant';
  if (diff < 3600) return `il y a ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `il y a ${Math.floor(diff / 3600)} h`;
  if (diff < 86400 * 7) return `il y a ${Math.floor(diff / 86400)} j`;
  return new Date(ts).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
}

function renderHistorySection() {
  if (!history.length) return '<div class="hist-empty">Aucune recherche récente</div>';
  const COUNTRY_FLAG = { FR: '🇫🇷', US: '🇺🇸', UK: '🇬🇧', DE: '🇩🇪', IT: '🇮🇹', ES: '🇪🇸', CA: '🇨🇦', AU: '🇦🇺' };
  const METHOD_LABEL = { browse: 'Browse', finding: 'Finding', scrape: 'Scrape', 'playwright-sold': 'Playwright', proxy: 'Proxy', cardmarket: 'CardMarket' };
  return history.map(h => {
    const hasData = h.ts && _histData[h.ts];
    const price = h.avgPrice != null ? Math.abs(parseFloat(h.avgPrice)) : null;
    const priceStr = price != null ? `${(h.currency || '€')}${price.toFixed(2)}` : '—';
    const tags = [];
    if (h.country) tags.push(`<span class="hist-tag">${COUNTRY_FLAG[h.country] || h.country}</span>`);
    if (h.cardNumber) tags.push(`<span class="hist-tag">#${escHtml(h.cardNumber)}</span>`);
    if (h.gradedOnly) tags.push(`<span class="hist-tag">Grad. only</span>`);
    else if (h.graded) tags.push(`<span class="hist-tag">Gradées</span>`);
    if (h.resultCount != null) tags.push(`<span class="hist-tag">${h.resultCount} vente${h.resultCount !== 1 ? 's' : ''}</span>`);
    if (h.method) tags.push(`<span class="hist-tag hist-tag--source">${METHOD_LABEL[h.method] || h.method}</span>`);
    return `
    <div class="hist-item">
      <div class="hist-item-left">
        <div class="hist-item-name">${escHtml(h.name)}</div>
        ${tags.length ? `<div class="hist-item-meta">${tags.join('')}</div>` : ''}
      </div>
      <div class="hist-item-price">${priceStr}</div>
      <div class="hist-item-right">
        <span class="hist-item-date">${histRelDate(h.ts)}</span>
        <div class="hist-item-btns">
          <button class="hist-act-btn" onclick="histShow(${h.ts})" ${hasData ? '' : 'disabled title="Données non disponibles"'}>Afficher</button>
          <button class="hist-act-btn hist-act-btn--fire" onclick="histRelaunch(${jsArg(h.name)},${h.ts})">Relancer</button>
        </div>
      </div>
    </div>`;
  }).join('');
}

function refreshHistoryPanel() {
  const el = document.getElementById('histSection');
  if (el) el.innerHTML = renderHistorySection();
}

/* ── RAPPORT AUTO ── */
function renderSchedCards() {
  const el = document.getElementById('schedCardsList');
  if (!el) return;
  if (!schedCards.length) { el.innerHTML = '<div class="hist-empty">Aucune carte</div>'; return; }
  el.innerHTML = schedCards.map((c, i) => `
    <div class="sched-card-item">
      <span>${c}</span>
      <button class="sched-card-remove" onclick="schedRemoveCard(${i})">×</button>
    </div>`).join('');
}

function schedAddCard() {
  const v = document.getElementById('schedCardInput').value.trim();
  if (!v) return;
  if (!schedCards.includes(v)) { schedCards.push(v); localStorage.setItem('pb-sched-cards', JSON.stringify(schedCards)); }
  document.getElementById('schedCardInput').value = '';
  renderSchedCards();
}

function schedRemoveCard(i) {
  schedCards.splice(i, 1);
  localStorage.setItem('pb-sched-cards', JSON.stringify(schedCards));
  renderSchedCards();
}

function saveSchedule() {
  if (!selId) return toast('Sélectionne un salon Discord d\'abord', 'err');
  if (!schedCards.length) return toast('Ajoute au moins une carte', 'err');
  const sched = {
    channelId: selId, channelName: selName,
    freq: document.getElementById('schedFreq').value,
    hour: document.getElementById('schedHour').value,
    cards: schedCards
  };
  localStorage.setItem('pb-schedule', JSON.stringify(sched));
  fetch(`${API}/api/schedule`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sched)
  }).then(r => r.json()).then(d => {
    document.getElementById('schedStatus').textContent = d.success ? '✓ Rapport programmé' : '✕ ' + d.error;
  }).catch(() => {
    document.getElementById('schedStatus').textContent = '✓ Sauvegardé localement';
  });
}
