/* ── NAVIGATION PAR SECTIONS (réorganisation du 20 oct. 2026) ──
   4 sections : Prix, Collection, Veille, Ventes. Chaque onglet (.tab-btn) porte
   data-sec ; la section active est posée sur <body data-sec="…"> et le CSS
   n'affiche que les onglets de cette section. Planifier, Serveur, Comptes et
   Discord passent par le menu du compte (section « menu » : aucun onglet visible).
   Ce fichier se charge après les autres : il enveloppe switchTab() et les
   ouvertures de panneaux admin sans modifier leur logique. */

const NAV_SECTIONS = ['prix', 'collection', 'veille', 'ventes'];
let _navLastTab = {};
try { _navLastTab = JSON.parse(localStorage.getItem('pb-nav-tabs') || '{}') || {}; } catch {}

function _navTabId(btn) {
  return (btn?.getAttribute('onclick') || '').match(/switchTab\('([^']+)'/)?.[1] || '';
}
function _navVisible(el) { return el && getComputedStyle(el).display !== 'none'; }

// Met à jour l'interface (boutons de section, onglets visibles) sans changer d'onglet
function applySectionUI(sec) {
  document.body.dataset.sec = sec;
  if (NAV_SECTIONS.includes(sec)) { try { localStorage.setItem('pb-section', sec); } catch {} }
  document.querySelectorAll('.sec-btn').forEach(b => {
    const on = b.dataset.sec === sec;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  const tabs = document.querySelector('.tabs');
  if (tabs) {
    const visible = [...tabs.querySelectorAll('.tab-btn')].filter(_navVisible);
    tabs.classList.toggle('tabs-single', visible.length <= 1);
  }
  updateFiltersCount();
}

// Change de section et ouvre son dernier onglet utilisé (ou le premier disponible)
function setSection(sec) {
  if (!NAV_SECTIONS.includes(sec)) sec = 'prix';
  document.body.dataset.sec = sec; // d'abord, pour que le CSS révèle les onglets de la section
  const btns = [...document.querySelectorAll(`.tabs .tab-btn[data-sec="${sec}"]`)].filter(_navVisible);
  let btn = btns.find(b => b.classList.contains('active'))
         || btns.find(b => _navTabId(b).replace(/^idle-/, '') === _navLastTab[sec])
         || btns[0];
  if (btn) {
    const id = _navTabId(btn);
    // Le catalogue s'ouvre dans un tiroir : on n'ouvre pas le tiroir tout seul en changeant de section
    if (id.endsWith('catalogue')) switchTab(id, btn); else btn.click();
  }
  applySectionUI(sec);
  window.scrollTo({ top: 0 });
}

// switchTab : la section suit l'onglet choisi (retour d'un panneau, relance depuis l'historique…)
const _navOrigSwitchTab = switchTab;
switchTab = function(id, btn) {
  _navOrigSwitchTab(id, btn);
  const active = btn || document.querySelector('.tab-btn.active');
  const sec = active?.dataset?.sec;
  if (sec) {
    _navLastTab[sec] = (id || '').replace(/^idle-/, '');
    try { localStorage.setItem('pb-nav-tabs', JSON.stringify(_navLastTab)); } catch {}
    applySectionUI(sec);
  }
};

// Plus de <select> d'onglets sur mobile : la barre du bas + les onglets de section le remplacent
syncMobileTabSelect = function() { document.getElementById('mobileTabSelect')?.remove(); };

// Après chaque rendu du contenu : résultats → Prix ; écran d'accueil → dernière section
const _navOrigIdle = showIdleWithTabs;
showIdleWithTabs = function() {
  _navOrigIdle();
  let saved = 'prix';
  try { saved = localStorage.getItem('pb-section') || 'prix'; } catch {}
  setSection(saved);
};
const _navOrigRender = renderResults;
renderResults = function(data) {
  _navOrigRender(data);
  applySectionUI('prix');
  window.scrollTo({ top: 0 });
};

// Rôle connu (après /api/auth/me) : si la section ouverte est réservée à l'admin, retour à Prix
const _navOrigAuth = applyAuthUI;
applyAuthUI = function() {
  _navOrigAuth();
  const sec = document.body.dataset.sec;
  const secBtn = document.querySelector(`.sec-btn[data-sec="${sec}"]`);
  if (sec !== 'menu' && secBtn && !_navVisible(secBtn)) setSection('prix');
  else if (NAV_SECTIONS.includes(sec)) setSection(sec);
};

// Panneaux du menu du compte : aucun onglet de section n'est actif
['openServerPanel', 'openAdminAccounts'].forEach(name => {
  const orig = window[name];
  if (typeof orig !== 'function') return;
  window[name] = function(...args) { const r = orig.apply(this, args); applySectionUI('menu'); window.scrollTo({ top: 0 }); return r; };
});

function openPlanner() {
  document.getElementById('userMenu')?.remove();
  const id = document.getElementById('tab-idle-taches') ? 'idle-taches' : 'taches';
  const pane = document.getElementById('tab-' + id);
  if (pane && !pane.querySelector('.page-title')) {
    pane.insertAdjacentHTML('afterbegin', '<h2 class="goals-title page-title">Tâches planifiées</h2>');
  }
  _navOrigSwitchTab(id);
  applySectionUI('menu');
  if (!_tabLoaded.has(id)) { _tabLoaded.add(id); loadTasks(); }
  window.scrollTo({ top: 0 });
}

/* ── Réglages Discord (salon + envoi auto), sortis du formulaire de recherche ── */
function openDiscordSettings() {
  document.getElementById('userMenu')?.remove();
  document.getElementById('discordOverlay')?.classList.add('open');
}
function closeDiscordSettings() {
  document.getElementById('discordOverlay')?.classList.remove('open');
  document.getElementById('chList')?.classList.remove('open');
}

/* ── Champ de recherche unique : « Dracaufeu ex 125/197 » → nom + numéro ──
   Les vrais champs #cardName / #cardNumber restent (cachés) : tout le code
   existant continue de les lire et de les remplir. */
// Numéro reconnu en fin de saisie : 125/197, TG12/TG30, SWSH050, SV049, GG05…
// « SVP 044 », « TG 20 » (préfixe connu séparé par une espace) aussi. Le numéro est ensuite
// normalisé (normCardNumber : TG20/30 → TG20, SVP 044 → SVP044 ; 152/128 inchangé).
const _QS_NUM_RE = /^(.*\S)\s+((?:[A-Za-z]{0,5}\d{1,4}[a-z]?\/[A-Za-z]{0,5}\d{1,4})|(?:[A-Za-z]{2,5}\d{1,4}[a-z]?)|(?:(?:SVP|MEP|SWSH|SM|XY|BW|TG|GG|SV|RC|DP|HGSS)[\s-]\d{1,4}))$/i;
let _qsWriting = false;

function parseQuickSearch(v) {
  const s = (v || '').replace(/\s+/g, ' ').trim();
  const m = s.match(_QS_NUM_RE);
  return m ? { name: m[1], number: normCardNumber(m[2]) } : { name: s, number: '' };
}

function onQuickSearchInput() {
  const { name, number } = parseQuickSearch(document.getElementById('quickSearch').value);
  const nameEl = document.getElementById('cardName');
  const numEl = document.getElementById('cardNumber');
  _qsWriting = true;
  const numChanged = numEl.value !== number;
  nameEl.value = name;
  numEl.value = number;
  _qsWriting = false;
  localStorage.setItem('pb-last-card', name);
  if (numChanged) onCardNumberInput(); else onCardNameInput();
  if (!number) localStorage.setItem('pb-card-number', '');
}

function syncQuickSearch() {
  if (_qsWriting) return;
  const qs = document.getElementById('quickSearch');
  if (!qs) return;
  const name = document.getElementById('cardName')?.value.trim() || '';
  const num = document.getElementById('cardNumber')?.value.trim() || '';
  qs.value = [name, num].filter(Boolean).join(' ');
}

// Toute écriture par le code dans #cardName / #cardNumber (catalogue, historique…) met à jour le champ visible
['cardName', 'cardNumber'].forEach(id => {
  const el = document.getElementById(id);
  if (!el) return;
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  Object.defineProperty(el, 'value', {
    get() { return desc.get.call(this); },
    set(v) { desc.set.call(this, v); syncQuickSearch(); },
  });
});

document.getElementById('quickSearch')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); doSearch(); }
});

/* ── Filtres repliables ── */
function toggleFilters(force) {
  const panel = document.getElementById('filtersPanel');
  const btn = document.getElementById('filtersBtn');
  if (!panel || !btn) return;
  const open = typeof force === 'boolean' ? force : panel.hidden;
  panel.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
}

// Nombre de filtres différents des réglages par défaut, affiché sur le bouton
function updateFiltersCount() {
  const v = id => document.getElementById(id);
  let n = 0;
  if (v('serieSelect')?.value) n++;
  if (v('condition')?.value) n++;
  if ((v('cardLang')?.value ?? 'FR') !== 'FR') n++;
  if (v('variant')?.value) n++;
  if (v('sortOrder') && v('sortOrder').value !== 'price_asc') n++;
  if (v('graded')?.checked || v('gradedOnly')?.checked) n++;
  const badge = v('filtersCount');
  if (badge) badge.textContent = n ? String(n) : '';
}
document.getElementById('filtersPanel')?.addEventListener('change', updateFiltersCount);

const _navOrigDoSearch = doSearch;
doSearch = function(...args) { updateFiltersCount(); return _navOrigDoSearch.apply(this, args); };

/* ── Téléphone (7 nov. 2026) : onglets qui défilent ──
   L'onglet actif est ramené à l'écran, et le fondu à droite (mobile.css)
   disparaît quand on est au bout de la barre. */
function _navTabsScrollUI() {
  const tabs = document.querySelector('.tabs');
  if (!tabs) return;
  const upd = () => tabs.classList.toggle('tabs-end', tabs.scrollLeft + tabs.clientWidth >= tabs.scrollWidth - 4);
  if (!tabs._pbScroll) { tabs._pbScroll = true; tabs.addEventListener('scroll', upd, { passive: true }); }
  const act = [...tabs.querySelectorAll('.tab-btn.active')].find(_navVisible);
  if (act && tabs.scrollWidth > tabs.clientWidth) {
    const l = act.offsetLeft - tabs.offsetLeft, r = l + act.offsetWidth;
    if (l < tabs.scrollLeft || r > tabs.scrollLeft + tabs.clientWidth) tabs.scrollLeft = Math.max(0, l - 16);
  }
  upd();
}
const _navOrigApplyUI = applySectionUI;
applySectionUI = function(sec) { _navOrigApplyUI(sec); _navTabsScrollUI(); };
