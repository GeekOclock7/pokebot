/* ── SEARCH.JS — search, detection, results, channels ── */

let pendingSerieChannel = null;
let currentDetectedSerie = null;
let _serieManual = false; // série choisie à la main dans la liste (gardée tant que la carte ne change pas)
let detectDebounce = null;
let excludedIndexes = new Set();

/* ── CHANNELS ── */
async function loadCh() {
  try {
    const [cfgR, chR] = await Promise.all([fetch(`${API}/api/config`), fetch(`${API}/api/channels`)]);
    const cfg = await cfgR.json(); const chD = await chR.json();
    allCh = chD.channels || []; renderCh(allCh);
    if (cfg.lastChannel) {
      const s = allCh.find(c => c.id === cfg.lastChannel);
      if (s) { selId = s.id; selName = s.name; document.getElementById('chSearch').value = '#' + s.name; setSelDisplay(s.name); }
    }
    if (!allCh.length && !chD.ready && chR.ok) {
      setTimeout(loadCh, 3000);
    }
    if (pendingSerieChannel) {
      applySerieToForm(pendingSerieChannel);
      pendingSerieChannel = null;
    }
  } catch {}
  const lastCard = localStorage.getItem('pb-last-card');
  if (lastCard) document.getElementById('cardName').value = lastCard;
}

function setSelDisplay(n) { document.getElementById('chSel').innerHTML = `<div class="ch-selected">#${escHtml(n)}</div>`; }

function renderCh(list) {
  const el = document.getElementById('chList');
  if (!list.length) { el.innerHTML = '<div style="padding:10px;font-size:12px;color:var(--t3);text-align:center">Aucun salon</div>'; return; }
  let h = '', last = null;
  list.forEach(c => {
    if (c.parentName !== last) { h += `<div class="ch-group">${escHtml(c.parentName || 'Salons')}</div>`; last = c.parentName; }
    h += `<div class="ch-item ${c.id === selId ? 'sel' : ''}" data-ch-id="${escHtml(c.id)}" data-ch-name="${escHtml(c.name)}" onclick="pickCh(this.dataset.chId,this.dataset.chName)"><span class="ch-hash">#</span><span>${escHtml(c.name)}</span></div>`;
  });
  el.innerHTML = h;
}

function filterCh() { const q = document.getElementById('chSearch').value.toLowerCase(); renderCh(q ? allCh.filter(c => c.name.toLowerCase().includes(q)) : allCh); openCh(); }
function openCh() { document.getElementById('chList').classList.add('open'); }

function pickCh(id, name) {
  selId = id; selName = name;
  document.getElementById('chSearch').value = '#' + name;
  document.getElementById('chList').classList.remove('open');
  setSelDisplay(name);
  fetch(`${API}/api/config`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lastChannel: id }) });
}

document.addEventListener('click', e => { if (!e.target.closest('#chWrap')) document.getElementById('chList').classList.remove('open'); });

async function testCh() {
  if (!selId) return toast('Sélectionne un salon', 'err');
  try {
    const d = await fetch(`${API}/api/discord-test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channelId: selId }) }).then(r => r.json());
    d.success ? toast('Message envoyé') : toast(d.error, 'err');
  } catch { toast('Erreur réseau', 'err'); }
}

/* ── SERIE DETECTION ── */
async function detectSerieFromAPI(cardName, numStr) {
  const info     = document.getElementById('autoMatchInfo');
  const detected = document.getElementById('serieDetected');
  info.textContent = '⟳ Recherche en cours…';
  info.style.color = 'var(--t3)';

  try {
    let cardNumber = null;
    if (numStr) {
      const m = numStr.match(/^([A-Za-z]*)(\d+)\s*\/\s*([A-Za-z]*)(\d+)$/);
      if (m) {
        cardNumber = m[1] + m[2];
      } else if (/^[A-Za-z]+\d/.test(normCardNumber(numStr))) {
        cardNumber = normCardNumber(numStr); // TG20, SWSH050, SVP044 sans total
      }
    }

    const normalizeCardName = (n) => n
      .replace(/\s+(GX|EX|V|VMAX|VSTAR|VStar|V-UNION|TAG TEAM|TG|◇|☆)\b/gi, (_, suffix) => '-' + suffix.toUpperCase())
      .replace(/\s+ex\b/g, ' ex');
    const apiName = normalizeCardName(cardName);

    const url = `${API}/api/detect-serie?name=${encodeURIComponent(apiName)}${cardNumber ? '&number=' + encodeURIComponent(numStr) : ''}`;
    const res  = await fetch(url, { headers: { 'Accept': 'application/json' } });
    const data = await res.json();

    if (!data.data || data.data.length === 0) {
      info.textContent = 'Série non trouvée : choisis-la dans les filtres si besoin';
      info.style.color = 'var(--fire2)';
      detected.textContent = '—'; detected.style.color = 'var(--t3)';
      return;
    }

    const seen = new Set();
    const unique = data.data.filter(c => {
      if (seen.has(c.set.id)) return false;
      seen.add(c.set.id); return true;
    });

    if (unique.length === 1) {
      applyCardResult(unique[0], info, detected);
    } else {
      detected.textContent = `${unique.length} sets trouvés`;
      detected.style.color = 'var(--fire2)';
      info.textContent = '';

      const container = document.getElementById('autoMatchInfo');
      container.innerHTML = unique.map(c =>
        `<button onclick="pickCardResult(${JSON.stringify(c).replace(/"/g,'&quot;')})" style="
          display:block;width:100%;text-align:left;margin-bottom:4px;
          background:var(--shbg);border:1px solid var(--bd);border-radius:2px;
          padding:5px 8px;cursor:pointer;font-size:11px;color:var(--t1);
          font-family:var(--fb);transition:border-color .15s
        " onmouseover="this.style.borderColor='var(--bd2)'" onmouseout="this.style.borderColor='var(--bd)'">
          <span style="color:var(--ice2);font-family:var(--fm);font-size:11px">${escHtml(c.set.name)}</span>
          &nbsp;·&nbsp;#${escHtml(c.number)}
        </button>`
      ).join('');
    }
  } catch (err) {
    info.textContent = 'Série non trouvée : choisis-la dans les filtres si besoin';
    info.style.color = 'var(--fire2)';
  }
}

function pickCardResult(card) {
  const info     = document.getElementById('autoMatchInfo');
  const detected = document.getElementById('serieDetected');
  applyCardResult(card, info, detected);
}

function applyCardResult(card, info, detected) {
  const setName  = card.set?.name || '';
  const setApiId = card.set?.id   || '';
  detected.textContent = setName;
  detected.style.color = 'var(--green)';
  info.textContent = `✓ ${card.name} #${card.number} · ${setName}`;
  info.style.color = 'var(--green)';

  let serie = SERIES_DB.find(s => s.apiId === setApiId);

  if (!serie) {
    serie = SERIES_DB.find(s => s.nameEn && s.nameEn.toLowerCase() === setName.toLowerCase());
  }

  if (!serie) {
    const norm = setName.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
    serie = SERIES_DB.find(s => {
      const nFR = s.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
      const nEN = (s.nameEn||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
      return norm === nFR || norm === nEN || norm.includes(nFR) || nFR.includes(norm) || (nEN && (norm.includes(nEN) || nEN.includes(norm)));
    });
  }

  if (serie) {
    applySerieToForm(serie);
  } else {
    const norm = setName.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
    const slug = norm.replace(/[^a-z0-9]+/g,'-');
    const ch = allCh.find(c => {
      const cn = c.name.toLowerCase().replace(/[^a-z0-9]+/g,'-');
      return cn.includes(slug.slice(0,8)) || slug.includes(cn.slice(3));
    });
    if (ch) {
      pickCh(ch.id, ch.name);
      document.getElementById('serieSelect').value = '';
      document.getElementById('serieDetected').textContent = setName;
    } else {
      info.textContent += ' — salon introuvable, choisir manuellement';
      info.style.color = 'var(--fire2)';
    }
  }
}

function populateSerieSelect() {
  const sel = document.getElementById('serieSelect');
  const eras = [...new Set(SERIES_DB.map(s => s.era))];
  sel.innerHTML = '<option value="">Détection automatique</option>';
  eras.forEach(era => {
    const group = document.createElement('optgroup');
    group.label = era;
    SERIES_DB.filter(s => s.era === era).forEach(s => {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.name + ' (' + s.total + ')';
      group.appendChild(opt);
    });
    sel.appendChild(group);
  });
}

function applySerieToForm(serie) {
  if (!serie) return;
  currentDetectedSerie = serie;
  document.getElementById('serieDetected').textContent = serie.name;
  document.getElementById('serieDetected').style.color = 'var(--green)';
  document.getElementById('serieSelect').value = serie.id;

  const tryMatch = (list) => {
    if (serie.channel) {
      const ch = list.find(c => c.name === serie.channel);
      if (ch) return ch;
    }
    const idSlug = serie.id.replace('.', '-');
    let ch = list.find(c => c.name.startsWith(idSlug));
    if (ch) return ch;
    const apiSlug = (serie.apiId || '')
      .replace('pt5', '-5')
      .replace(/([a-z]+)(\d+)/, (_, letters, digits) => letters + digits.padStart(2, '0'));
    if (apiSlug && apiSlug !== serie.apiId) {
      ch = list.find(c => c.name.startsWith(apiSlug));
      if (ch) return ch;
    }
    if (serie.channel) {
      const slug = serie.channel.split('-').slice(0, 2).join('-');
      ch = list.find(c => c.name.startsWith(slug));
      if (ch) return ch;
    }
    const norm = serie.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const normShort = norm.slice(0, 12);
    ch = list.find(c => {
      const cn = c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const cnName = cn.replace(/^[a-z]{1,4}\d{1,3}-\d?-?/, '');
      return cn.includes(normShort) || (cnName.length >= 4 && norm.includes(cnName.slice(0, 8)));
    });
    return ch || null;
  };

  if (allCh.length) {
    const ch = tryMatch(allCh);
    if (ch) { pickCh(ch.id, ch.name); return; }
  }
  pendingSerieChannel = serie;
}

function triggerDetect() {
  currentDetectedSerie = null;
  // Série détectée pour la carte d'avant : oubliée (sinon gardée si la nouvelle n'est pas trouvée)
  if (!_serieManual) document.getElementById('serieSelect').value = '';
  const name = document.getElementById('cardName').value.trim();
  const num  = document.getElementById('cardNumber').value.trim();
  if (!name && !num) return;
  clearTimeout(detectDebounce);
  detectDebounce = setTimeout(() => {
    if (name) detectSerieFromAPI(name, num);
    else {
      const local = detectSerie('', num);
      const detected = document.getElementById('serieDetected');
      const info = document.getElementById('autoMatchInfo');
      if (!local) { detected.textContent = 'Non trouvé'; detected.style.color = 'var(--t3)'; }
      else if (Array.isArray(local)) {
        detected.textContent = local.map(s => s.name).join(' / ');
        detected.style.color = 'var(--fire2)';
        info.textContent = '⚠ Plusieurs séries — choisir manuellement';
        info.style.color = 'var(--fire2)';
      } else { applySerieToForm(local); info.textContent = '✓ Détecté'; info.style.color = 'var(--green)'; }
    }
  }, 600);
}

function onCardNumberInput() {
  localStorage.setItem('pb-card-number', document.getElementById('cardNumber').value.trim());
  triggerDetect();
}

function onCardNameInput() {
  _serieManual = false; // nouvelle carte : la série choisie à la main pour l'ancienne ne vaut plus
  localStorage.setItem('pb-last-card', document.getElementById('cardName').value);
  if (document.getElementById('cardNumber').value.trim()) triggerDetect();
}

function onSerieSelect() {
  const id = document.getElementById('serieSelect').value;
  if (!id) return;
  const serie = SERIES_DB.find(s => s.id === id);
  if (serie) {
    _serieManual = true;
    applySerieToForm(serie);
    document.getElementById('autoMatchInfo').textContent = '✓ Série sélectionnée manuellement';
    document.getElementById('autoMatchInfo').style.color = 'var(--green)';
  }
}

/* ── SPARKLINE ── */
function buildSparkline(prices) {
  if (prices.length < 2) return null;
  const w = 400, h = 60, pad = 4;
  const mn = Math.min(...prices), mx = Math.max(...prices);
  const range = mx - mn || 1;
  const pts = prices.map((p, i) => {
    const x = pad + (i / (prices.length - 1)) * (w - pad * 2);
    const y = h - pad - ((p - mn) / range) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const first = prices[0], last = prices[prices.length - 1];
  const trend = last > first * 1.05 ? 'up' : last < first * 0.95 ? 'down' : 'flat';
  const color = trend === 'up' ? '#34D399' : trend === 'down' ? '#F87171' : '#6BB8E0';
  const trendLabel = trend === 'up' ? '↑ Hausse' : trend === 'down' ? '↓ Baisse' : '→ Stable';
  const svg = `<svg class="sparkline-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <defs><linearGradient id="spg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity="0.2"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    <polygon points="${pts} ${(w - pad).toFixed(1)},${h} ${pad},${h}" fill="url(#spg)"/>
    <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.5"/>
    ${prices.map((p, i) => {
      const x = pad + (i / (prices.length - 1)) * (w - pad * 2), y = h - pad - ((p - mn) / range) * (h - pad * 2);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.5" fill="${color}" opacity="0.7"/>`;
    }).join('')}
  </svg>`;
  return { svg, trend, trendLabel, color };
}

/* ── EXCLUSIONS ── */
function toggleExclude(i) {
  if (excludedIndexes.has(i)) excludedIndexes.delete(i);
  else excludedIndexes.add(i);
  recomputeStats();
}

function recomputeStats() {
  const items = window._lastResultItems || [];
  const cur = items[0]?.currency || '€';
  const activePrices = items.map((r, i) => excludedIndexes.has(i) ? null : r.price).filter(p => p !== null && !isNaN(p));

  const avg = activePrices.length ? (activePrices.reduce((a, b) => a + b, 0) / activePrices.length).toFixed(2) : null;
  const sorted = [...activePrices].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length ? (sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2).toFixed(2) : null;

  const avgEl = document.getElementById('anAvg'), medEl = document.getElementById('anMedian');
  if (avg && avgEl) avgEl.textContent = fmtEur(avg, cur);
  if (median && medEl) medEl.textContent = fmtEur(median, cur);
  const countEl = document.getElementById('anCount');
  if (countEl) countEl.textContent = activePrices.length + ' annonces analysées';

  items.forEach((_, i) => {
    const row = document.getElementById('row-' + i);
    if (!row) return;
    if (excludedIndexes.has(i)) {
      row.style.opacity = '0.35';
      row.style.textDecoration = 'line-through';
      row.querySelector('.excl-btn').textContent = '↩';
      row.querySelector('.excl-btn').title = 'Réintégrer';
    } else {
      row.style.opacity = '1';
      row.style.textDecoration = 'none';
      row.querySelector('.excl-btn').textContent = '✕';
      row.querySelector('.excl-btn').title = 'Exclure de la moyenne';
    }
  });
}

/* ── RENDER RESULTS ── */
function renderResults(data) {
  excludedIndexes = new Set();
  // Variante inexistante pour cette carte : le serveur a cherché sur toutes, on remet le champ
  if (data.variantWarning) { const v = document.getElementById('variant'); if (v) v.value = ''; }
  let items = data.ebay?.results || [];

  const sortOrder = document.getElementById('sortOrder')?.value || 'price_asc';
  if (sortOrder === 'price_asc')  items = [...items].sort((a, b) => a.price - b.price);
  if (sortOrder === 'price_desc') items = [...items].sort((a, b) => b.price - a.price);
  if (sortOrder === 'date_desc')  items = [...items].sort((a, b) => {
    const parse = s => { if (!s) return 0; const p = s.split('/'); return p.length === 3 ? new Date(p[2], p[1] - 1, p[0]).getTime() : 0; };
    return parse(b.date) - parse(a.date);
  });
  if (sortOrder === 'date_asc')   items = [...items].sort((a, b) => {
    const parse = s => { if (!s) return Infinity; const p = s.split('/'); return p.length === 3 ? new Date(p[2], p[1] - 1, p[0]).getTime() : Infinity; };
    return parse(a.date) - parse(b.date);
  });

  window._lastResultItems = items;
  window._lastResults = { ...data, ebay: { ...data.ebay, results: items } };
  const allPrices = items.map(r => r.price).filter(p => !isNaN(p));
  const top5 = allPrices;
  const cur = items[0]?.currency || '€';

  const avg = top5.length ? (top5.reduce((a, b) => a + b, 0) / top5.length).toFixed(2) : null;
  const sorted = [...allPrices].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length ? (sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2).toFixed(2) : null;
  const spark = buildSparkline(allPrices);

  const discHtml = selId
    ? `${data.discord ? `<div class="discord-conf ${data.discord.success ? 'ok' : 'err'}" id="discordConf">${data.discord.success ? `✓ Envoyé dans #${selName}` : '✕ Discord: ' + data.discord.error}</div>` : ''}
       <button class="btn-discord-send" id="discordSendBtn" onclick="sendToDiscord()" style="${data.discord ? 'margin-top:8px' : ''}">${data.discord ? '↻ Renvoyer sur Discord' : 'Envoyer sur Discord'} · #${selName}</button>`
    : (_currentUser?.role === 'admin' ? `<button class="btn-discord-send" onclick="openDiscordSettings()">Envoyer sur Discord…</button>` : '');

  const warningHtml = data.ebay?.warning ? `<div style="margin:0 0 14px;padding:10px 14px;border:1px solid rgba(255,107,53,0.35);border-radius:2px;background:rgba(255,107,53,0.06);font-size:12px;color:var(--fire2);font-family:var(--fh);letter-spacing:0.5px">⚠ ${data.ebay.warning}</div>` : '';

  // Annonces en cours (Browse API, repli quand eBay bloque les ventes) : ce sont des prix demandés
  const isActive = data.ebay?.method === 'browse';
  const daysLabel = parseInt(data.searchParams?.daysBack) >= 9999 ? '∞ toutes les ventes' : data.searchParams?.daysBack + 'j';

  _tabLoaded.clear();

  document.getElementById('contentArea').innerHTML = `
    ${navTabsHtml(false)}

    <div class="tab-pane active" id="tab-analyse">
      <div class="results-header">
        <div><div class="card-name">${escHtml(data.displayName || data.cardName)}</div><div class="card-meta">${data.ebay?.method === 'cardmarket' ? items.length + ' prix · CardMarket 🇪🇺' : isActive ? items.length + ' annonce(s) en cours · eBay ' + data.searchParams?.country : (items.length ? items.length + ' vente(s) trouvée(s)' : 'Aucune vente trouvée') + ' en direct sur eBay ' + data.searchParams?.country + ' (' + daysLabel + ')' + (data.cote ? ' · cote calculée sur ' + (data.cote.raw?.count || 0) + ' vente(s) enregistrée(s) sur 90 j' : '')}</div></div>
        <div class="result-ts">${new Date(data.timestamp).toLocaleString('fr-FR')}</div>
      </div>
      ${data.variantWarning ? `<div style="margin:0 0 14px;padding:10px 14px;border:1px solid var(--bd3);border-radius:10px;color:var(--fire2);font-size:13px">⚠ ${escHtml(data.variantWarning)}</div>` : ''}
      ${avg || data.cote ? `<div class="an-hero">
        ${renderEstimateHero(data.cote, data.searchParams?.variant, data.indicative)}
        <div class="an-refs">
          ${avg ? `<section class="an-ref">
            <div class="an-ref-title">${data.ebay?.method === 'cardmarket' ? 'Prix CardMarket' : isActive ? 'Annonces eBay en cours · comparaison' : 'Ventes eBay trouvées'}</div>
            <div class="an-tiles">
              <div class="an-tile"><div class="an-k">Moyenne</div><div class="an-v" id="anAvg">${fmtEur(avg, cur)}</div></div>
              <div class="an-tile"><div class="an-k">Médiane</div><div class="an-v" id="anMedian">${fmtEur(median, cur)}</div></div>
            </div>
            <div class="an-note"><span id="anCount">${data.ebay?.method === 'cardmarket' ? top5.length + ' cartes' : top5.length + (isActive ? ' annonces en cours' : ' annonces analysées')}</span>${data.ebay?.method === 'cardmarket' ? ' · ' + sorted.length + ' variantes' : isActive ? ' : prix demandés, pas des ventes' : ''}${data.hiddenOther ? ` · ${data.hiddenOther} autre${data.hiddenOther > 1 ? 's' : ''} écartée${data.hiddenOther > 1 ? 's' : ''} (autre version, Jumbo, lot)` : ''}</div>
          </section>` : ''}
          ${data.cote ? renderCardmarketHero(data.cardmarket) : ''}
        </div>
      </div>` : ''}
      ${data.cote ? renderCoteBlock(data.cote, data.cardName, data.searchParams?.cardNumber || '') : ''}
      ${data.cote ? coteChartHtml(data.cardName, data.searchParams?.cardNumber || '', data.searchParams?.variant || 'raw') : ''}

      <div class="results-split">
      <div class="listings-card">
        <div class="listings-head"><div class="listings-title">${{ 'cardmarket': 'Prix marché · CardMarket', 'tcgplayer': 'Prix marché · TCGPlayer', 'browse': 'Annonces actives · eBay', 'browse-sold': 'Ventes terminées · eBay', 'scrape': 'Ventes terminées · eBay', 'finding': 'Ventes récentes · eBay' }[data.ebay?.method] || 'Ventes · eBay'}</div><div style="display:flex;align-items:center;gap:10px">${data.ebay?.url ? `<a href="${escHtml(data.ebay.url)}" rel="noopener" target="_blank" style="display:flex;align-items:center;gap:5px;font-family:var(--fm);font-size:11px;letter-spacing:1px;color:var(--ice3);text-decoration:none;opacity:.7;transition:opacity .2s" onmouseover="this.style.opacity=1" onmouseout="this.style.opacity=.7">Voir sur eBay<svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>` : ''}<span class="badge ${items.length ? 'ok' : 'muted'}">${items.length} résultats</span></div></div>
        ${items.length ? items.map((r, i) => `<div class="listing-row" id="row-${i}"><span class="l-num">${i + 1}</span>${r.img ? `<img class="l-thumb" src="${escHtml(ebayThumb(r.img))}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'l-thumb'}))">` : '<div class="l-thumb"></div>'}<div class="l-info"><div class="l-title">${escHtml(r.title)}</div><div class="l-meta">${escHtml(r.condition || '')}${r.date ? ' · ' + escHtml(r.date) : ''}</div></div><span class="l-price">${r.price != null && !isNaN(r.price) ? fmtEur(r.price, r.currency) : escHtml(r.priceFormatted)}</span>${r.link ? `<a class="l-link" href="${escHtml(ebayItemLink(r.link))}" target="_blank" rel="noopener">↗</a>` : ''}<button class="excl-btn" onclick="toggleExclude(${i})" title="Exclure de la moyenne">✕</button></div>`).join('') : `<div class="no-res">${data.cote ? 'Aucune vente trouvée en direct sur eBay pour cette recherche. La cote ci-dessus vient des ventes déjà enregistrées par PokéBot.' : 'Aucune vente trouvée. Essaie un autre pays ou une période différente.'}</div>`}
      </div>
      ${data.cote ? '<div id="vintedDeals"></div>' : ''}
      </div>
      ${warningHtml}
      ${discHtml}
    </div>

    <div class="tab-pane" id="tab-historique">
      <div style="display:flex;justify-content:flex-end;margin-bottom:10px">
        <button class="btn-test" onclick="showClearHistoryConfirm(this)" style="font-size:11px;padding:5px 12px;letter-spacing:2px">Vider l'historique</button>
      </div>
      <div class="hist-section" id="histSection">${renderHistorySection()}</div>
    </div>

    <div class="tab-pane" id="tab-bdd">
      <div id="bddContent"><div class="no-res">Clique sur cet onglet pour charger la base de données</div></div>
    </div>
    <div class="tab-pane" id="tab-comptes">
      <div id="adminAccountsContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-serveur">
      <div id="serverPanelContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-suivi">
      <div id="trackingContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-taches">
      <div id="tasksContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-goals">
      <div id="goalsContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-vinted">
      <div id="vintedContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-ventes">
      <div id="ventesContent"><div class="no-res">Chargement…</div></div>
    </div>
    ${cataloguePaneHtml(false)}
    <div class="tab-pane" id="tab-radar">
      <div id="radarContent"><div class="no-res">Chargement…</div></div>
    </div>
    `;
  syncMobileTabSelect();
  loadCoteCharts();
  if (data.cote) loadVintedDeals(data.cardName, data.searchParams?.cardNumber || '', median, data.searchParams?.variant || '');
}

/* ── CARDMARKET (moyennes publiées, via TCGdex) ── */
// Estimation = cote 90 j (vraies ventes enregistrées), en premier et bien visible
function renderEstimateHero(cote, variant = '', indicative = null) {
  // Période la plus récente avec assez de ventes (3, 7, 14, 30 ou 90 j), calculée dans cote.js.
  // Variante choisie (Reverse, Tampon…) : sa propre cote ; Normale / Toutes : la cote normale.
  const seg = variant && variant !== 'Normale' ? cote?.graded?.[variant] : cote?.raw;
  const r = seg?.estimate;
  const label = variant && variant !== 'Normale' ? ` ${escHtml(variant)}` : '';
  // 9 déc. 2026 (revue revendeur, Pikachu ex 238/191) : sans vente, un seul repère principal, expliqué.
  // Les prix demandés et CardMarket restent à côté, présentés comme des comparaisons.
  if ((!r || !r.count) && !label && indicative?.value) {
    return `<section class="an-est">
      <div class="an-est-label">Repère principal · ordre de grandeur</div>
      <div class="an-est-val">${fmtEur(indicative.value)}</div>
      <div class="an-est-conf">Aucune vente enregistrée : ce n'est pas une cote.</div>
      <div class="an-note">Calculé sur ${indicative.asks} annonce${indicative.asks > 1 ? 's' : ''} eBay suivie${indicative.asks > 1 ? 's' : ''} par le Pi (prix demandé médian ${fmtEur(indicative.askMedian)}), corrigé de l'écart habituel entre prix demandé et prix vendu. C'est aussi le repère du bloc Vinted.</div>
    </section>`;
  }
  if (!r || !r.count) return label ? `<section class="an-est"><div class="an-est-label">Estimation${label}</div><div class="an-note">Pas encore de vente enregistrée pour cette variante</div></section>` : '';
  const tile = (k, v) => `<div class="an-tile"><div class="an-k">${k}</div><div class="an-v">${v}</div></div>`;
  return `<section class="an-est">
    <div class="an-est-label">Estimation${label} · ventes réelles ${r.days} j</div>
    <div class="an-est-val">${fmtEur(r.median)}</div>
    ${lowSalesHtml(r) ? `<div class="an-est-conf">${lowSalesHtml(r, true)}</div>` : ''}
    <div class="an-est-conf">${confidenceText(r)}</div>
    <div class="an-tiles">
      ${tile('Ventes', r.count)}
      ${tile('Plus bas', fmtEur(r.min))}
      ${tile('Plus haut', fmtEur(r.max))}
      ${r.lastAt ? tile('Dernière vente', lastSaleText(r.lastAt)) : ''}
      ${r.removed ? tile('Écartés', `${r.removed} prix aberrant${r.removed > 1 ? 's' : ''}`) : ''}
    </div>
    ${r.offers ? `<div class="an-note" title="eBay ne publie pas le montant d'une offre acceptée : seul le prix affiché est connu">${offersText(r)}</div>` : ''}
    <div class="an-note" title="Prix fixés par les vendeurs, frais de protection acheteur eBay retirés pour comparer avec Vinted">Prix vendeur, hors frais${cote.lang === 'toutes' ? ' · toutes langues (carte jamais sortie en français)' : ' · cartes FR'}</div>
  </section>`;
}

function renderCardmarketHero(cm) {
  if (!cm || cm.avg7 == null && cm.trend == null) {
    return '<section class="an-ref"><div class="an-ref-title">CardMarket</div><div class="an-note">Pas de prix CardMarket pour cette carte</div></section>';
  }
  const upd = cm.updated ? new Date(cm.updated).toLocaleDateString('fr-FR') : '';
  const tile = (k, v) => `<div class="an-tile"><div class="an-k">${k}</div><div class="an-v">${fmtEur(v)}</div></div>`;
  return `<section class="an-ref">
    <div class="an-ref-title">CardMarket · comparaison</div>
    <div class="an-tiles">
      ${tile('Moy. 7 j', cm.avg7 ?? cm.trend)}
      ${tile('Tendance', cm.trend)}
      ${tile('Moy. 30 j', cm.avg30)}
      ${tile('Dès', cm.low)}
    </div>
    <div class="an-note"><a href="${escHtml(cm.url)}" target="_blank" rel="noopener">${escHtml(cm.cardName)} · ${escHtml(cm.setName)}</a>${upd ? ' · ' + upd : ''}</div>
    <div class="an-note">Comparaison seulement : moyennes CardMarket toutes langues confondues (surtout la version anglaise), pas le prix de la carte française.</div>
  </section>`;
}

/* ── ANNONCES VINTED SOUS LA MÉDIANE (après une Analyse) ── */
// Mémorisé par carte : re-trier les ventes ne relance pas la recherche Vinted.
const _vintedDealsMemo = {};
async function loadVintedDeals(name, number, median, variant = '') {
  const el = document.getElementById('vintedDeals');
  if (!el || !name) return;
  const key = `${name}|${number}|${variant}`;
  el.innerHTML = '<div class="no-res" style="margin-bottom:14px">Recherche des annonces Vinted sous la cote…</div>';
  try {
    const d = _vintedDealsMemo[key] || await fetch(`/api/vinted-deals?name=${encodeURIComponent(name)}&number=${encodeURIComponent(number)}&median=${median || ''}&variant=${encodeURIComponent(variant)}`, { credentials: 'include' }).then(r => r.json());
    if (d.success) _vintedDealsMemo[key] = d;
    const box = document.getElementById('vintedDeals');
    if (box) box.innerHTML = renderVintedDeals(d);
  } catch (e) {
    const box = document.getElementById('vintedDeals');
    if (box) box.innerHTML = `<div class="no-res" style="margin-bottom:14px">Vinted : ${escHtml(e.message)}</div>`;
  }
}

// Toutes les annonces Vinted sous la médiane, de la moins chère à la plus chère,
// à côté des ventes eBay (deux colonnes sur grand écran, l'une sous l'autre sur
// téléphone). Sous 25 % de la médiane, le prix est presque toujours un leurre
// (1 €, "prix à discuter", lot, mauvaise carte) : affiché mais signalé.
const VINTED_SUSPICIOUS_RATIO = 0.25;
function renderVintedDeals(d) {
  const wrap = inner => `<div class="listings-card">${inner}</div>`;
  if (!d.success) return wrap(`<div class="no-res">Vinted : ${escHtml(d.error || 'erreur')}</div>`);
  const suspicious = a => a.price < d.ref * VINTED_SUSPICIOUS_RATIO;
  const nSuspicious = d.deals.filter(suspicious).length;
  const head = `<div class="listings-head"><div class="listings-title">Vinted · sous ${d.reliable === false ? 'le prix repère' : 'la cote'}</div><span class="badge ${d.deals.length ? 'ok' : 'muted'}">${d.deals.length} annonce${d.deals.length > 1 ? 's' : ''}</span></div>
    <div style="padding:6px 14px 10px;font-size:11px;color:var(--t3)">${d.reliable === false ? 'Repère' : 'Cote'} ${fmtEur(d.ref)} (${escHtml(d.refSource)}) · ${d.scanned} annonce${d.scanned > 1 ? 's' : ''} de cette carte en ligne${nSuspicious ? ` · ${nSuspicious} à prix suspect` : ''} · vérifié à ${new Date(d.checkedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</div>`;
  if (!d.deals.length) return wrap(head);
  return wrap(head + d.deals.map(a => `
    <div style="display:flex;align-items:center;gap:10px;padding:8px 14px;border-top:1px solid var(--bd)${suspicious(a) ? ';opacity:.55' : ''}">
      ${a.image ? `<img src="${escHtml(a.image)}" alt="" loading="lazy" style="width:40px;height:40px;object-fit:cover;border-radius:2px">` : ''}
      <div style="flex:1;min-width:0;font-size:12px;color:var(--t1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(a.name || a.title)}</div>
      ${suspicious(a)
        ? '<span title="Moins de 25 % de la médiane : souvent un prix leurre (1 €, à discuter) ou une autre carte" style="font-size:11px;padding:2px 6px;border:1px solid var(--t3);color:var(--t3);border-radius:3px;white-space:nowrap">⚠ Prix suspect</span>'
        : a.verdict?.verdict === 'insufficient' && a.vsRef != null
          ? `<span title="Moins de 5 ventes : écart au prix repère, à prendre avec prudence" style="font-size:11px;padding:2px 6px;border:1px solid var(--t3);color:var(--t3);border-radius:3px;white-space:nowrap">⚪ Peu de ventes · ${a.vsRef > 0 ? '+' : a.vsRef < 0 ? '−' : ''}${Math.abs(a.vsRef)} %</span>`
          : renderVerdictBadge(a.verdict)}
      <span style="font-weight:700;color:var(--t1)">${fmtEur(a.price)}</span>
      <a href="${escHtml(a.url)}" target="_blank" rel="noopener" class="btn-ghost" style="text-decoration:none">Voir ↗</a>
    </div>`).join(''));
}

/* ── SEARCH ── */
async function doSearch() {
  const name = document.getElementById('cardName').value.trim();
  if (!name) return toast('Entre un nom de carte', 'err');
  if (typeof collapseMobileSidebarAfterSearch === 'function') collapseMobileSidebarAfterSearch(); // laisse voir les résultats direct sur mobile
  const cardNumber = document.getElementById('cardNumber').value.trim();
  const serieId = document.getElementById('serieSelect').value;
  const serie = serieId ? SERIES_DB.find(s => s.id === serieId) : currentDetectedSerie;
  const country    = document.getElementById('country').value || 'FR';
  const cardLang   = document.getElementById('cardLang').value || '';
  const maxResults = parseInt(document.getElementById('maxResults').value) || 20;
  const daysBack = 30;
  const gradedOnly = document.getElementById('gradedOnly').checked;
  const graded     = gradedOnly || document.getElementById('graded').checked;
  const condition  = document.getElementById('condition').value;
  const sortOrder  = document.getElementById('sortOrder').value || 'price_asc';
  const variant    = document.getElementById('variant')?.value || '';

  const btn = document.getElementById('goBtn'); btn.disabled = true;
  document.getElementById('goBtnText').innerHTML = '<div class="spinner"></div>';
  document.getElementById('contentArea').innerHTML = '<div class="loading"><div class="loading-ring"></div><div class="loading-label">Analyse des ventes en cours…</div></div>';

  try {
    // Toutes les recherches eBay passent par /api/search : file unique, cache 8 h
    // et pause après blocage côté serveur. L'ancien appel direct /api/ebay-proxy
    // (avant /api/search) contournait ces protections — retiré le 5 oct. 2026.
    const mainData = await fetch(`${API}/api/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cardName: name, cardNumber, serieName: serie?.name || '', serieNamesEn: serie?.namesEn || (serie?.nameEn ? [serie.nameEn] : []), country, cardLang, maxResults, daysBack, graded, gradedOnly, condition, sortOrder, variant, autoSave: document.getElementById('autoSave').checked, channelId: (selId && document.getElementById('autoSendDiscord').checked) ? selId : null }),
    }).then(r => r.json());

    mainData.displayName = name + (cardNumber ? ' — ' + cardNumber : '') + (serie ? ' · ' + serie.name : '');
    const items = mainData.ebay?.results || [];
    const prices = items.map(i => i.price).filter(p => p > 0);
    const avgPrice = prices.length ? (prices.reduce((a, b) => a + b, 0) / prices.length).toFixed(2) : null;
    const currency = items[0]?.currency || '€';
    saveHistory(name, {
      cardNumber: cardNumber || null, country, cardLang: cardLang || null,
      graded, gradedOnly,
      resultCount: items.length,
      avgPrice, currency,
      method: mainData.ebay?.method || null,
    }, mainData);
    renderResults(mainData);
  } catch {
    document.getElementById('contentArea').innerHTML = '<div class="idle"><div class="idle-headline"><div class="idle-title" style="color:rgba(248,113,113,0.6)">Serveur non joignable</div><div class="idle-sub">Vérifie que <span style="color:var(--ice1);font-family:var(--fm)">npm start</span> est lancé</div></div></div>';
  }
  btn.disabled = false; document.getElementById('goBtnText').textContent = 'Analyser';
}

async function sendToDiscord() {
  if (!selId) return toast('Sélectionne un salon', 'err');
  if (!window._lastResults) return toast('Lance une analyse d\'abord', 'err');
  const data = window._lastResults;
  // Respecte les annonces retirées (✕) de la liste — que ce soit le premier
  // envoi ou un renvoi après avoir exclu des lignes.
  const items = (window._lastResultItems || data.ebay?.results || []).filter((_, i) => !excludedIndexes.has(i));
  const btnEl = document.getElementById('discordSendBtn');
  if (btnEl) btnEl.disabled = true;
  try {
    const r = await fetch(`${API}/api/discord-send`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cardName: data.cardName,
        ebayResults: items,
        searchParams: data.searchParams,
        channelId: selId,
      })
    }).then(r => r.json());
    if (r.success) {
      toast(`✓ Envoyé dans #${selName} (${items.length} annonce${items.length > 1 ? 's' : ''})`);
      const confEl = document.getElementById('discordConf');
      if (confEl) { confEl.className = 'discord-conf ok'; confEl.textContent = `✓ Envoyé dans #${selName}`; }
      else if (btnEl) btnEl.insertAdjacentHTML('beforebegin', `<div class="discord-conf ok" id="discordConf">✓ Envoyé dans #${selName}</div>`);
      if (btnEl) { btnEl.textContent = `↻ Renvoyer sur Discord · #${selName}`; btnEl.style.marginTop = '8px'; }
    } else {
      toast('✕ ' + (r.error || 'Erreur'), 'err');
    }
  } catch { toast('Erreur réseau', 'err'); }
  finally { if (btnEl) btnEl.disabled = false; }
}

/* ── GRADED TOGGLE INTERDEPENDENCY ── */
document.getElementById('gradedOnly').addEventListener('change', function() {
  if (this.checked) document.getElementById('graded').checked = true;
});
document.getElementById('graded').addEventListener('change', function() {
  if (!this.checked) document.getElementById('gradedOnly').checked = false;
});

document.addEventListener('keydown', e => { if (e.key === 'Enter' && document.activeElement?.id === 'cardName') doSearch(); /* #quickSearch : voir nav.js */ });
