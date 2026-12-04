/* ── AUTH.JS — authentification ── */

async function checkAuth() {
  const res = await fetch('/api/auth/me', { credentials: 'include' }).then(r => r.json()).catch(() => ({ user: null }));
  _currentUser = res.user;
  applyAuthUI();
}

function applyAuthUI() {
  const zone = document.getElementById('authZone');
  if (!zone) return;
  const role = _currentUser?.role || 'guest';
  document.body.dataset.role = role;
  if (_currentUser) {
    const isAdmin = role === 'admin';
    zone.innerHTML = `<button class="auth-user-btn" onclick="showUserMenu()">
      <span>${escHtml(_currentUser.username)}</span>
      <span class="auth-role-badge ${role}">${isAdmin ? 'Admin' : 'Membre'}</span>
    </button>`;
  } else {
    zone.innerHTML = '<button class="auth-btn" id="authBtn" onclick="showAuthModal()">Se connecter</button>';
  }
  refreshEbayStatusBanner();
  _tasksData = [];
  const tasksEl = document.getElementById('tasksContent');
  if (tasksEl) {
    if (_currentUser) loadTasks();
    else tasksEl.innerHTML = '<div class="no-res">Connecte-toi pour voir tes tâches planifiées</div>';
  }
}

function clearAuthForms() {
  ['loginUsername', 'loginPassword', 'regUsername', 'regPassword'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  document.getElementById('authError').textContent = '';
}

function showAuthModal() {
  clearAuthForms();
  document.getElementById('authOverlay').classList.add('open');
}

function hideAuthModal() {
  document.getElementById('authOverlay').classList.remove('open');
  clearAuthForms();
}

function switchAuthTab(tab) {
  document.getElementById('authFormLogin').style.display   = tab === 'login'    ? '' : 'none';
  document.getElementById('authFormRegister').style.display = tab === 'register' ? '' : 'none';
  document.getElementById('tabLogin').classList.toggle('active',    tab === 'login');
  document.getElementById('tabRegister').classList.toggle('active', tab === 'register');
  document.getElementById('authError').textContent = '';
}

async function doLogin() {
  const username = document.getElementById('loginUsername').value.trim();
  const password = document.getElementById('loginPassword').value;
  const errEl = document.getElementById('authError');
  if (!username || !password) { errEl.textContent = 'Remplis tous les champs'; return; }
  const res = await fetch('/api/auth/login', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) }).then(r => r.json());
  if (res.success) { localStorage.clear(); sessionStorage.clear(); location.replace(location.pathname); }
  else errEl.textContent = res.error;
}

async function doRegister() {
  const username = document.getElementById('regUsername').value.trim();
  const password = document.getElementById('regPassword').value;
  const errEl = document.getElementById('authError');
  if (!username || !password) { errEl.textContent = 'Remplis tous les champs'; return; }
  const res = await fetch('/api/auth/register', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) }).then(r => r.json());
  if (res.success) { _currentUser = res.user; hideAuthModal(); applyAuthUI(); toast('✓ Compte créé — bienvenue ' + username + ' !'); }
  else errEl.textContent = res.error;
}

async function doLogout() {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
  localStorage.clear();
  sessionStorage.clear();
  // replace() évite la restauration des champs par le navigateur (contrairement à reload)
  location.replace(location.pathname);
}

// ── MULTI-COMPTE ─────────────────────────────────────────────────────────────
// Les comptes liés sont stockés dans localStorage : [{id, username, role, token}]
// Le token (90j) permet de switcher sans re-saisir le mot de passe.

function getLinkedAccounts() {
  try { return JSON.parse(localStorage.getItem('pb-linked-accounts') || '[]'); } catch { return []; }
}
function saveLinkedAccounts(list) {
  localStorage.setItem('pb-linked-accounts', JSON.stringify(list));
}
function removeLinkedAccount(id) {
  saveLinkedAccounts(getLinkedAccounts().filter(a => a.id !== id));
}

function showUserMenu() {
  const existing = document.getElementById('userMenu');
  if (existing) { existing.remove(); return; }
  const isAdmin = _currentUser.role === 'admin';
  const linked = getLinkedAccounts().filter(a => a.id !== _currentUser.id);
  const menu = document.createElement('div');
  menu.className = 'user-menu';
  menu.id = 'userMenu';

  // Comptes liés accessibles en un clic
  let accountsSection = '';
  if (linked.length) {
    accountsSection = linked.map(a => `
      <div style="display:flex;align-items:center">
        <button class="user-menu-item" style="flex:1" onclick="doSwitchToken(${jsArg(a.token)})">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          ${escHtml(a.username)}${a.role === 'admin' ? ' <span class="auth-role-badge admin">Admin</span>' : ''}
        </button>
        <button class="user-del-btn" title="Retirer ce compte" onclick="unlinkAccount(${a.id})">✕</button>
      </div>`).join('');
  }

  let items = `
    <button class="user-menu-item" onclick="openPlanner()">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
      Planifier
    </button>`;
  if (isAdmin) items += `
    <button class="user-menu-item" onclick="openDiscordSettings()">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
      Réglages Discord
    </button>
    <div class="user-menu-sep"></div>`;
  if (isAdmin) items += `
    <button class="user-menu-item" onclick="document.getElementById('userMenu')?.remove();openAdminAccounts()">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
      Gérer les comptes
    </button>
    <button class="user-menu-item" onclick="document.getElementById('userMenu')?.remove();openHealthPanel()">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
      Santé des tâches
    </button>
    <button class="user-menu-item" onclick="document.getElementById('userMenu')?.remove();openServerPanel()">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="8" rx="2"/><rect x="2" y="13" width="20" height="8" rx="2"/><line x1="6" y1="7" x2="6.01" y2="7"/><line x1="6" y1="17" x2="6.01" y2="17"/></svg>
      Serveur
    </button>`;
  if (_currentUser.impersonating) items += `
    <button class="user-menu-item" onclick="switchBack()">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H10"/></svg>
      Revenir au compte admin
    </button>`;
  items += `
    <button class="user-menu-item" onclick="showAddLinkedAccountForm()">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      Ajouter un compte
    </button>
    <button class="user-menu-item" onclick="confirmRevokeTokens()" title="Invalide tous les accès rapides créés vers ce compte depuis d'autres appareils">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
      Révoquer les accès liés
    </button>
    <button class="user-menu-item" onclick="doLogout();document.getElementById('userMenu')?.remove()">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
      Se déconnecter
    </button>`;
  if (!isAdmin && !_currentUser.impersonating) items += `
    <button class="user-menu-item" style="color:var(--fire2)" onclick="showDeleteAccountForm()">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
      Supprimer mon compte
    </button>`;

  menu.innerHTML = `
    <div class="user-menu-head">
      <div class="user-menu-name">${escHtml(_currentUser.username)}</div>
      <div class="user-menu-role">${isAdmin ? 'Administrateur' : 'Utilisateur'}</div>
    </div>
    ${accountsSection ? `<div class="user-menu-list">${accountsSection}</div><div class="user-menu-sep"></div>` : ''}
    ` + items;

  menu.addEventListener('click', e => e.stopPropagation());
  document.getElementById('authZone').appendChild(menu);
  setTimeout(() => {
    document.addEventListener('click', function closeMenu(e) {
      if (!menu.contains(e.target) && !e.target.closest('.auth-user-btn')) {
        menu.remove();
        document.removeEventListener('click', closeMenu);
      }
    });
  }, 0);
}

async function confirmRevokeTokens() {
  document.getElementById('userMenu')?.remove();
  const ok = await confirmModal('Invalider tous les accès rapides créés vers ton compte depuis d\'autres appareils/navigateurs ?\n\nTu resteras connecté ici, mais les autres appareils devront ressaisir ton mot de passe pour y accéder à nouveau.', { okLabel: 'Révoquer', danger: true });
  if (!ok) return;
  const res = await fetch('/api/auth/revoke-tokens', { method: 'POST', credentials: 'include' }).then(r => r.json()).catch(() => ({ success: false }));
  if (res.success) toast(`✓ ${res.revoked} accès révoqué(s)`);
  else toast('⚠ ' + (res.error || 'Erreur'));
}

function showAddLinkedAccountForm() {
  const menu = document.getElementById('userMenu');
  if (!menu) return;
  menu.innerHTML = `
    <div class="user-menu-head"><div class="user-menu-name">Ajouter un compte</div><div class="user-menu-role">connexion unique — switch libre ensuite</div></div>
    <div style="padding:12px 14px">
      <div class="auth-field"><label>Nom d'utilisateur</label><input type="text" id="laUsername" placeholder="Pseudo" autocomplete="username"></div>
      <div class="auth-field"><label>Mot de passe</label><input type="password" id="laPassword" placeholder="••••••" autocomplete="current-password" onkeydown="if(event.key==='Enter')doAddLinkedAccount()"></div>
      <button class="auth-submit" onclick="doAddLinkedAccount()">Ajouter</button>
      <div class="auth-error" id="laError"></div>
    </div>`;
  document.getElementById('laUsername').focus();
}

async function doAddLinkedAccount() {
  const username = document.getElementById('laUsername').value.trim();
  const password = document.getElementById('laPassword').value;
  const errEl = document.getElementById('laError');
  if (!username || !password) { errEl.textContent = 'Remplis tous les champs'; return; }
  const res = await fetch('/api/auth/add-linked-account', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  }).then(r => r.json()).catch(() => ({ success: false, error: 'Erreur réseau' }));
  if (res.success) {
    const accounts = getLinkedAccounts().filter(a => a.id !== res.account.id);
    accounts.push(res.account);
    saveLinkedAccounts(accounts);
    toast('✓ Compte "' + res.account.username + '" ajouté');
    document.getElementById('userMenu')?.remove();
  } else {
    errEl.textContent = res.error || 'Erreur';
  }
}

async function doSwitchToken(token) {
  const res = await fetch('/api/auth/switch-token', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token })
  }).then(r => r.json()).catch(() => ({ success: false, error: 'Erreur réseau' }));
  if (res.success) {
    // Retirer le compte cible (il devient courant) et ajouter le compte d'origine
    let accounts = getLinkedAccounts().filter(a => a.id !== res.user.id);
    if (res.fromAccount) {
      accounts = accounts.filter(a => a.id !== res.fromAccount.id);
      accounts.push(res.fromAccount);
    }
    saveLinkedAccounts(accounts);
    location.replace(location.pathname);
  } else {
    toast('⚠ ' + (res.error || 'Erreur — reconnecte ce compte'));
  }
}

function unlinkAccount(id) {
  removeLinkedAccount(id);
  document.getElementById('userMenu')?.remove();
  showUserMenu();
}

function showCreateUserForm() {
  const menu = document.getElementById('userMenu');
  if (!menu) return;
  menu.innerHTML = `
    <div class="user-menu-head"><div class="user-menu-name">Créer un compte</div><div class="user-menu-role">sans déconnexion</div></div>
    <div style="padding:12px 14px">
      <div class="auth-field"><label>Pseudo</label><input type="text" id="cuUsername" placeholder="3 caractères min."></div>
      <div class="auth-field"><label>Mot de passe</label><input type="password" id="cuPassword" placeholder="6 caractères min." onkeydown="if(event.key==='Enter')doCreateUser()"></div>
      <button class="auth-submit" onclick="doCreateUser()">Créer</button>
      <div class="auth-error" id="cuError"></div>
    </div>`;
  document.getElementById('cuUsername').focus();
}

async function doCreateUser() {
  const username = document.getElementById('cuUsername').value.trim();
  const password = document.getElementById('cuPassword').value;
  const errEl = document.getElementById('cuError');
  if (!username || !password) { errEl.textContent = 'Remplis tous les champs'; return; }
  const res = await fetch('/api/auth/create-user', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) }).then(r => r.json());
  if (res.success) { toast('✓ Compte "' + username + '" créé'); showUserMenu(); }
  else errEl.textContent = res.error || 'Erreur';
}

async function switchAccount(id) {
  const res = await fetch('/api/auth/switch', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: id }) }).then(r => r.json());
  if (res.success) { location.reload(); }
  else toast('⚠ ' + (res.error || 'Erreur'));
}

async function switchBack() {
  const res = await fetch('/api/auth/switch-back', { method: 'POST', credentials: 'include' }).then(r => r.json());
  if (res.success) { location.reload(); }
  else toast('⚠ ' + (res.error || 'Erreur'));
}

function showDeleteAccountForm() {
  const menu = document.getElementById('userMenu');
  if (!menu) return;
  menu.innerHTML = `
    <div class="user-menu-head"><div class="user-menu-name">Supprimer mon compte</div><div class="user-menu-role" style="color:var(--fire2)">action irréversible</div></div>
    <div style="padding:12px 14px">
      <div class="auth-field"><label>Mot de passe</label><input type="password" id="delPassword" placeholder="Confirme ton mot de passe"></div>
      <button id="delSubmitBtn" class="auth-submit" style="background:var(--red);color:#fff">Supprimer définitivement</button>
      <div class="auth-error" id="delError"></div>
    </div>`;
  const pwInput = document.getElementById('delPassword');
  const submitBtn = document.getElementById('delSubmitBtn');
  const errEl = document.getElementById('delError');
  async function doDelete(e) {
    e.stopPropagation();
    const password = pwInput.value;
    if (!password) { errEl.textContent = 'Mot de passe requis'; return; }
    submitBtn.disabled = true; submitBtn.textContent = '…';
    try {
      const res = await fetch('/api/auth/delete-account', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) }).then(r => r.json());
      if (res.success) { menu.remove(); _currentUser = null; applyAuthUI(); toast('Compte supprimé'); }
      else { errEl.textContent = res.error || 'Erreur'; submitBtn.disabled = false; submitBtn.textContent = 'Supprimer définitivement'; }
    } catch(err) { errEl.textContent = 'Erreur réseau'; submitBtn.disabled = false; submitBtn.textContent = 'Supprimer définitivement'; }
  }
  submitBtn.addEventListener('click', doDelete);
  pwInput.addEventListener('keydown', e => { if (e.key === 'Enter') doDelete(e); });
  pwInput.focus();
}

function adminDeleteUser(id, btn) {
  btn.style.display = 'none';
  const row = btn.parentElement;
  const conf = document.createElement('span');
  conf.style.cssText = 'display:flex;gap:4px;flex-shrink:0';
  const yesBtn = document.createElement('button');
  yesBtn.className = 'user-del-btn';
  yesBtn.style.cssText = 'color:var(--fire2);font-weight:600';
  yesBtn.textContent = 'Oui';
  yesBtn.onclick = (e) => { e.stopPropagation(); adminDeleteUserConfirm(id, conf); };
  const noBtn = document.createElement('button');
  noBtn.className = 'user-del-btn';
  noBtn.textContent = 'Non';
  noBtn.onclick = (e) => { e.stopPropagation(); conf.remove(); btn.style.display = ''; };
  conf.appendChild(yesBtn);
  conf.appendChild(noBtn);
  row.appendChild(conf);
}

async function adminDeleteUserConfirm(id, confEl) {
  const yesBtn = confEl?.querySelector('button');
  if (yesBtn) { yesBtn.disabled = true; yesBtn.textContent = '…'; }
  try {
    const res = await fetch('/api/auth/users/' + id, { method: 'DELETE', credentials: 'include' }).then(r => r.json());
    if (res.success) { toast('✓ Compte supprimé'); showUserMenu(); }
    else { toast('⚠ ' + (res.error || 'Erreur')); showUserMenu(); }
  } catch(e) { toast('⚠ Erreur réseau'); }
}

/* ── INIT AUTH ── */
// Override switchTab to enforce admin-only BDD
const _origSwitchTab = window.switchTab;
window.switchTab = function(name, btn) {
  if (!_currentUser || _currentUser.role !== 'admin') {
    const adminTabs = ['bdd', 'idle-bdd', 'goals', 'idle-goals'];
    if (adminTabs.includes(name)) { toast('Accès réservé aux admins'); return; }
  }
  if (_origSwitchTab) _origSwitchTab(name, btn);
};

checkAuth();
