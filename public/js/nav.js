/* ── NAVIGATION PAR SECTIONS ──
   Réorganisation du 5 déc. 2026 (remplace celle du 20 oct.) : 4 sections + Réglages.
     accueil     Accueil (tableau de bord, accueil.js)
     prix        « Cartes » : Analyser, Cotes et catalogue, Mes analyses (Historique + Base de données)
     veille      Cartes suivies, Ventes détectées, Cotes à vérifier, Alertes Vinted, Radar restock, Analyses programmées
     collection  « Mes cartes » : Objectifs, Mon stock (remplace Mes tableaux, 5 déc. 2026), Mes ventes
     reglages    menu du compte > Réglages : Santé des tâches, Serveur, Comptes, Discord
   Les identifiants internes « prix » et « collection » sont gardés (CSS, préférences enregistrées).
   Chaque onglet (.tab-btn) porte data-sec ; la section active est posée sur <body data-sec="…">
   et le CSS n'affiche que les onglets de cette section.
   Ce fichier se charge après les autres : il enveloppe switchTab() et les ouvertures de
   panneaux sans modifier leur logique. */

const NAV_SECTIONS = ['accueil', 'prix', 'veille', 'collection', 'reglages'];
const NAV_OLD_SECTIONS = { ventes: 'collection', menu: 'accueil' };
let _navLastTab = {};
try { _navLastTab = JSON.parse(localStorage.getItem('pb-nav-tabs') || '{}') || {}; } catch {}

function _navTabId(btn) {
  if (!btn) return '';
  if (btn.dataset.tab) return btn.dataset.tab;
  return ((btn.getAttribute('onclick') || '').match(/switchTab\('([^']+)'/)?.[1] || '').replace(/^idle-/, '');
}
function _navVisible(el) { return el && getComputedStyle(el).display !== 'none'; }
function _navIsAdmin() { return typeof _currentUser !== 'undefined' && _currentUser?.role === 'admin'; }
// Identifiant du volet selon l'écran affiché (accueil : ids préfixés « idle- »)
function _navPid(id) {
  const idle = !!document.getElementById('tab-idle-main');
  const special = { analyse: idle ? 'idle-main' : 'analyse', hist: idle ? 'idle-hist' : 'historique' };
  if (special[id]) return special[id];
  return idle ? 'idle-' + id : id;
}
function _navBtn(dataTab) { return document.querySelector(`.tabs .tab-btn[data-tab="${dataTab}"]`); }

// Met à jour l'interface (boutons de section, onglets visibles) sans changer d'onglet
function applySectionUI(sec) {
  document.body.dataset.sec = sec;
  if (NAV_SECTIONS.includes(sec) && sec !== 'reglages') { try { localStorage.setItem('pb-section', sec); } catch {} }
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
  sec = NAV_OLD_SECTIONS[sec] || sec;
  if (!NAV_SECTIONS.includes(sec)) sec = 'accueil';
  // Section réservée à l'admin (Veille, Mes cartes, Réglages) pour un invité : retour à l'accueil
  const secBtn = document.querySelector(`.sec-btn[data-sec="${sec}"]`);
  if (secBtn && !_navVisible(secBtn)) sec = 'accueil';
  if (sec === 'reglages' && !_navIsAdmin()) sec = 'accueil';
  document.body.dataset.sec = sec; // d'abord, pour que le CSS révèle les onglets de la section
  const btns = [...document.querySelectorAll(`.tabs .tab-btn[data-sec="${sec}"]`)].filter(_navVisible);
  const btn = btns.find(b => b.classList.contains('active'))
         || btns.find(b => _navTabId(b) === _navLastTab[sec])
         || btns[0];
  if (btn) btn.click();
  applySectionUI(sec);
  window.scrollTo({ top: 0 });
}

function _navRemember(sec, key) {
  if (!sec || !key) return;
  _navLastTab[sec] = key;
  try { localStorage.setItem('pb-nav-tabs', JSON.stringify(_navLastTab)); } catch {}
}

// switchTab : la section suit l'onglet choisi (retour d'un panneau, relance depuis l'historique…)
const _navOrigSwitchTab = switchTab;
switchTab = function(id, btn) {
  _navOrigSwitchTab(id, btn);
  // Veille > Analyses programmées : titre de la page (le volet n'en a pas)
  if (/(^|-)taches$/.test(id || '')) {
    const pane = document.getElementById('tab-' + id);
    if (pane && !pane.querySelector('.page-title')) pane.insertAdjacentHTML('afterbegin', '<h2 class="goals-title page-title">Analyses programmées</h2>');
  }
  const active = btn || document.querySelector('.tab-btn.active');
  const sec = active?.dataset?.sec;
  // Onglet ouvert dans Cartes (9 déc. 2026) : la barre d'Analyse n'est affichée que dans Analyser
  if (sec === 'prix') document.body.dataset.ptab = _navTabId(active) || (id || '').replace(/^idle-/, '');
  if (sec) {
    _navRemember(sec, _navTabId(active) || (id || '').replace(/^idle-/, ''));
    applySectionUI(sec);
  }
};

// Plus de <select> d'onglets sur mobile : la barre du bas + les onglets de section le remplacent
syncMobileTabSelect = function() { document.getElementById('mobileTabSelect')?.remove(); };

// Au démarrage : Accueil (ou la page Santé si l'adresse se termine par #sante)
const _navOrigIdle = showIdleWithTabs;
showIdleWithTabs = function() {
  _navOrigIdle();
  setSection('accueil');
};
// Résultats d'une analyse → section Cartes
const _navOrigRender = renderResults;
renderResults = function(data) {
  _navOrigRender(data);
  document.body.dataset.ptab = 'analyse';
  applySectionUI('prix');
  window.scrollTo({ top: 0 });
};

// Rôle connu (après /api/auth/me) : si la section ouverte est réservée à l'admin, retour à l'accueil
const _navOrigAuth = applyAuthUI;
applyAuthUI = function() {
  _navOrigAuth();
  const sec = document.body.dataset.sec;
  const secBtn = document.querySelector(`.sec-btn[data-sec="${sec}"]`);
  if (sec === 'reglages') { if (!_navIsAdmin()) setSection('accueil'); }
  else if (secBtn && !_navVisible(secBtn)) setSection('accueil');
  else if (sec === 'accueil' && typeof loadAccueil === 'function') loadAccueil(true);
  else if (sec === 'prix') applySectionUI(sec); // ne pas relancer l'onglet : une analyse peut être affichée
  else if (NAV_SECTIONS.includes(sec)) setSection(sec);
};

/* ── Réglages (menu du compte) : Santé, Serveur, Comptes, Discord en onglets ── */
function _navMarkSetting(id) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  _navBtn(id)?.classList.add('active');
  _navRemember('reglages', id);
  applySectionUI('reglages');
  window.scrollTo({ top: 0 });
}
[['openServerPanel', 'serveur'], ['openAdminAccounts', 'comptes'], ['openHealthPanel', 'sante']].forEach(([name, id]) => {
  const orig = window[name];
  if (typeof orig !== 'function') return;
  window[name] = function(...args) { const r = orig.apply(this, args); _navMarkSetting(id); return r; };
});

function openSettings() {
  document.getElementById('userMenu')?.remove();
  setSection('reglages');
}

function openPlanner() {
  document.getElementById('userMenu')?.remove();
  // Admin : « Analyses programmées » est un onglet de la section Veille
  const vbtn = _navBtn('taches') || [...document.querySelectorAll('.tabs .tab-btn[data-sec="veille"]')].find(b => _navTabId(b) === 'taches');
  if (_navIsAdmin() && vbtn) { document.body.dataset.sec = 'veille'; vbtn.click(); applySectionUI('veille'); window.scrollTo({ top: 0 }); return; }
  // Membre : page seule, sans onglet
  const id = document.getElementById('tab-idle-taches') ? 'idle-taches' : 'taches';
  const pane = document.getElementById('tab-' + id);
  if (pane && !pane.querySelector('.page-title')) {
    pane.insertAdjacentHTML('afterbegin', '<h2 class="goals-title page-title">Analyses programmées</h2>');
  }
  _navOrigSwitchTab(id);
  applySectionUI('menu');
  if (!_tabLoaded.has(id)) { _tabLoaded.add(id); loadTasks(); }
  window.scrollTo({ top: 0 });
}

/* ── Réglages Discord : onglet de Réglages (le bloc du salon est déplacé dans le volet) ── */
function openDiscordSettings() {
  document.getElementById('userMenu')?.remove();
  const pane = document.getElementById('tab-' + _navPid('discord'));
  const slot = pane?.querySelector('#discordPaneSlot');
  const block = document.getElementById('discordBlock');
  if (!pane || !slot || !block) { document.getElementById('discordOverlay')?.classList.add('open'); return; }
  if (block.parentNode !== slot) slot.appendChild(block);
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
  pane.classList.add('active');
  _navMarkSetting('discord');
  if (typeof loadSetReports === 'function') loadSetReports();   // rapports par série (rapports.js)
}
function closeDiscordSettings() {
  document.getElementById('discordOverlay')?.classList.remove('open');
  document.getElementById('chList')?.classList.remove('open');
}

/* ── Cartes > Cotes et catalogue : l'onglet Cotes + accès direct au catalogue (tiroir) ── */
function openCotesCatalogue(btn) {
  // Les cotes sont réservées à l'admin : les membres et invités ont le catalogue seul (comme avant)
  if (!_navIsAdmin()) { switchTab(_navPid('catalogue'), btn || _navBtn('cotes')); return; }
  const pid = _navPid('cotes');
  switchTab(pid, btn || _navBtn('cotes'));
  if (!_tabLoaded.has(pid)) { _tabLoaded.add(pid); loadCotesTab(); }
}

/* ── Cartes > Mes analyses : Base de données (« Enregistrées ») + Historique (« Récentes ») ── */
function openMesAnalyses(view, btn) {
  if (!view) { try { view = localStorage.getItem('pb-analyses-view'); } catch {} }
  if (!_navIsAdmin()) view = 'hist';          // la Base de données est réservée à l'admin
  if (view !== 'hist') view = 'bdd';
  try { localStorage.setItem('pb-analyses-view', view); } catch {}
  const pid = _navPid(view);
  const pane = document.getElementById('tab-' + pid);
  if (pane && !pane.querySelector('.anal-seg')) {
    pane.insertAdjacentHTML('afterbegin', `<div class="anal-head">
      <h2 class="goals-title page-title" style="margin:0">Mes analyses</h2>
      <div class="anal-seg" role="tablist" aria-label="Vue">
        <button type="button" role="tab" data-v="bdd" onclick="openMesAnalyses('bdd')">Enregistrées</button>
        <button type="button" role="tab" data-v="hist" onclick="openMesAnalyses('hist')">Recherches récentes</button>
      </div></div>`);
  }
  pane?.querySelectorAll('.anal-seg button').forEach(b => {
    const on = b.dataset.v === view;
    b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on));
  });
  switchTab(pid, btn || _navBtn('analyses'));
  if (view === 'bdd' && !_tabLoaded.has(pid)) { _tabLoaded.add(pid); loadBDD(); }
}

/* ── Recherche dans l'en-tête (toutes les sections sauf Cartes, qui a sa grande barre) ── */
// 9 déc. 2026 (revue collectionneur) : la recherche de l'en-tête ouvre d'abord la fiche de la carte
// (gratuite, instantanée, lue dans le catalogue). Plusieurs cartes possibles : liste dans Cotes et
// catalogue. Carte absente du catalogue : Analyse eBay, comme avant (qui reste le bouton d'Analyser).
async function hdrSearchCatalog(v) {
  if (!_navIsAdmin() || typeof openCardSheet !== 'function') return false;
  let { name, number } = parseQuickSearch(v);
  // « ronflex 143 » : numéro seul en fin de saisie (sans « /total »)
  const m = !number && name.match(/^(.*\S)\s+(\d{1,3})$/);
  if (m) { name = m[1]; number = m[2]; }
  if (!name || name.length < 2) return false;
  const d = await fetch('/api/prices/search?q=' + encodeURIComponent(name), { credentials: 'include' }).then(r => r.json()).catch(() => null);
  if (!d?.success || !d.cards?.length) return false;
  const nk = x => String(x || '').toLowerCase().split('/')[0].trim().replace(/^([a-z]*)0+(?=\d)/, '$1');
  const norm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  let hits = number ? d.cards.filter(c => nk(c.number) === nk(number)) : d.cards.filter(c => norm(c.name) === norm(name));
  if (!hits.length) return false;
  if (hits.length === 1) { openCardSheet(hits[0]); return true; }
  setSection('prix');
  // Mode recherche posé AVANT l'ouverture de l'onglet : son premier chargement lance alors cette
  // recherche au lieu de la dernière série vue
  if (typeof _ct !== 'undefined') { _ct.mode = 'search'; _ct.query = name; _ct.numFilter = number || ''; }
  const pid = _navPid('cotes');
  if (_tabLoaded.has(pid)) { switchTab(pid, _navBtn('cotes')); ctSearchAll(name, number); }
  else openCotesCatalogue();
  return true;
}
async function hdrSearchGo() {
  const inp = document.getElementById('hdrSearch');
  const v = (inp?.value || '').trim();
  const qs = document.getElementById('quickSearch');
  const openAnalyse = () => { setSection('prix');
    const b = [...document.querySelectorAll('.tabs .tab-btn[data-sec="prix"]')].find(x => /'(idle-main|analyse)'/.test(x.getAttribute('onclick') || ''));
    if (b) b.click(); };
  if (!v) { openAnalyse(); setTimeout(() => qs?.focus(), 50); return; }
  if (await hdrSearchCatalog(v).catch(() => false)) { inp.value = ''; inp.blur(); return; }
  qs.value = v;
  onQuickSearchInput();
  inp.value = '';
  inp.blur();
  setSection('prix');
  // Analyser s'ouvre dans Cartes ; la recherche affiche ensuite les résultats
  const abtn = [...document.querySelectorAll('.tabs .tab-btn[data-sec="prix"]')].find(b => /'(idle-main|analyse)'/.test(b.getAttribute('onclick') || ''));
  if (abtn) abtn.click();
  doSearch();
}
document.getElementById('hdrSearch')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); hdrSearchGo(); }
});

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

/* ── Cours (16 déc. 2026) : lien « Cours » dans la barre des sections, admin seulement ──
   Ouvre le site de cours (public/cours/, servi par server.js au compte admin connecté)
   dans un nouvel onglet, pour ne pas quitter la page en cours. Ce n'est pas une section :
   pas de data-sec, jamais marqué actif. */
(function addCoursLink() {
  const nav = document.getElementById('secNav');
  if (!nav || nav.querySelector('.sec-cours')) return;
  nav.insertAdjacentHTML('beforeend',
    '<a class="sec-btn sec-admin sec-cours" href="/cours/" target="_blank" rel="noopener" title="Cours : comment fonctionne PokéBot">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M4 19.5V5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z"/><path d="M6 21h13v-3"/><path d="M9 7h6"/></svg><span>Cours</span></a>');
})();
