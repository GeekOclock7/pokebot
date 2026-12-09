// ── Vérification automatique du site après une mise à jour ou un redémarrage (9 déc. 2026) ──
// Lancé tout seul après chaque démarrage de PokéBot (service pokebot-verif, installé par
// deploy/installer-verification.sh) et à la fin de deploy/mettre-a-jour.sh.
// Lancement à la main :  node ~/pokemon-bot/deploy/verifier-site.js
//
// Contrôles, du plus simple au plus fin :
//  1. le service pokebot tourne et le site répond (attente jusqu'à 4 min : démarrage lent du Pi 3) ;
//  2. le site tourne bien avec le code présent sur le disque (redémarrage fait après la mise à jour) ;
//  3. la page d'accueil et chaque fichier JS/CSS qu'elle charge s'ouvrent, en local ET par
//     l'adresse publique (Cloudflare), et sont exactement ceux du disque (empreinte identique).
//     Cas du 9 déc. 2026 : Cloudflare servait un ancien common.js, la fiche carte ne s'ouvrait plus ;
//  4. chaque fichier JS est lisible (pas de fichier tronqué) et chaque fonction appelée par un
//     fichier et définie dans un autre existe bien dans les fichiers servis (fiche d'une carte en tête) ;
//  5. le bot Discord est connecté.
// En cas de problème : message dans le salon Discord du lien public (PUBLIC_LINK_CHANNEL_ID),
// le même message au plus une fois par heure. Rien n'est écrit sur la carte SD sauf ce petit témoin.
// Léger pour le Pi : une requête à la fois, ~30 petits fichiers, quelques secondes au total.
// Code de sortie : 0 = tout va bien (avertissements possibles), 1 = problème.
// Options : --sans-discord (n'envoie rien), --attente=SECONDES (défaut 240).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const { execFileSync } = require('child_process');

const APP_DIR = process.env.POKEBOT_DIR || path.join(__dirname, '..');
const PUBLIC_DIR = path.join(APP_DIR, 'public');
try { require(path.join(APP_DIR, 'node_modules', 'dotenv')).config({ path: path.join(APP_DIR, '.env'), quiet: true }); } catch {}

const ARGS = process.argv.slice(2);
const NO_DISCORD = ARGS.includes('--sans-discord');
const WAIT_S = Number((ARGS.find(a => a.startsWith('--attente=')) || '').split('=')[1]) || 240;
const LOCAL = `http://127.0.0.1:${process.env.PORT || 3333}`;
const ALERT_MARK = path.join(os.tmpdir(), 'pokebot-verif-derniere-alerte.json');
// Fonctions sans lesquelles la fiche d'une carte ne s'ouvre pas
const CARD_SHEET = ['openCardSheet', 'openCardSheetBy'];

const errors = [];   // problèmes réels : alerte Discord
const warnings = []; // à savoir, sans alerte
const log = (...a) => console.log(...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha1 = buf => crypto.createHash('sha1').update(buf).digest('hex');
function sh(cmd, args) {
  try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }).trim(); }
  catch (e) { return (e.stdout || '').toString().trim() || null; }
}

async function get(url, opts = {}) {
  const r = await fetch(url, {
    redirect: 'manual',
    headers: { 'User-Agent': 'PokeBot-verification/1.0', 'Accept-Encoding': 'gzip' },
    signal: AbortSignal.timeout(opts.timeout || 20000),
  });
  const body = Buffer.from(await r.arrayBuffer());
  return { status: r.status, headers: r.headers, body, text: () => body.toString('utf8') };
}

// ── Adresse publique : SITE_PUBLIC_URL dans .env, sinon config de cloudflared, sinon lien rapide ──
function publicUrl() {
  const env = (process.env.SITE_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (env) return env;
  for (const f of ['/etc/cloudflared/config.yml', '/etc/cloudflared/config.yaml',
    path.join(os.homedir(), '.cloudflared/config.yml'), path.join(os.homedir(), '.cloudflared/config.yaml')]) {
    try {
      const m = fs.readFileSync(f, 'utf8').match(/^\s*-?\s*hostname:\s*["']?([\w.-]+)/m);
      if (m) return 'https://' + m[1];
    } catch {}
  }
  try {
    const m = fs.readFileSync(path.join(APP_DIR, 'tunnel.log'), 'utf8').match(/https:\/\/[\w-]+\.trycloudflare\.com/g);
    if (m) return m[m.length - 1];
  } catch {}
  return null;
}

// ── 1. Service et réponse du site ──
async function waitForSite() {
  const t0 = Date.now();
  let last = '';
  while (Date.now() - t0 < WAIT_S * 1000) {
    try {
      const r = await get(LOCAL + '/api/auth/me', { timeout: 10000 });
      if (r.status === 200 && /"user"/.test(r.text())) return true;
      last = 'HTTP ' + r.status;
    } catch (e) { last = e.cause?.code || e.message; }
    await sleep(3000);
  }
  const state = sh('systemctl', ['is-active', 'pokebot']);
  errors.push(`Le site ne répond pas après ${WAIT_S >= 120 ? Math.round(WAIT_S / 60) + " min" : WAIT_S + " s"} (${last}${state ? ', service : ' + state : ''}).`);
  const journal = sh('journalctl', ['-u', 'pokebot', '-n', '8', '--no-pager', '-o', 'cat']);
  if (journal) errors.push('Dernières lignes du journal :\n' + journal.split('\n').map(l => '  ' + l.slice(0, 160)).join('\n'));
  return false;
}

// ── 2. Le site tourne-t-il avec le code du disque ? ──
function checkRunningCode() {
  const pid = Number(sh('systemctl', ['show', '-p', 'MainPID', '--value', 'pokebot']));
  if (!pid) return; // pas sous systemd (PC) : rien à comparer
  const age = Number(sh('ps', ['-o', 'etimes=', '-p', String(pid)]));
  if (!age) return;
  const started = Date.now() - age * 1000;
  const newer = fs.readdirSync(APP_DIR).filter(f => f.endsWith('.js') || f === 'package-lock.json')
    .filter(f => { try { return fs.statSync(path.join(APP_DIR, f)).mtimeMs > started + 2000; } catch { return false; } });
  if (newer.length) warnings.push(`Le site tourne encore avec l'ancien code (${newer.join(', ')} modifié depuis son démarrage) : sudo systemctl restart pokebot`);
}

// Fichiers locaux annoncés dans index.html avec ?v=…
function versionedRefs(html) {
  const refs = new Map();
  for (const m of html.matchAll(/\b(?:src|href)="([^":?#]+)\?v=([^"&]*)"/g)) refs.set(m[1], m[2]);
  return refs;
}

// ── 3. Pages et fichiers, en local ou par Cloudflare ──
// Renvoie { url: contenu } des fichiers servis, ou null si l'adresse n'a pas pu être contrôlée.
async function checkSite(base, label, expectedRefs) {
  let home;
  try { home = await get(base + '/'); } catch (e) {
    errors.push(`${label} : la page d'accueil ne s'ouvre pas (${e.cause?.code || e.message}).`);
    return null;
  }
  if (home.status >= 300 && home.status < 400) {
    const to = home.headers.get('location') || '';
    if (/cloudflareaccess\.com|cdn-cgi\/access/.test(to)) { warnings.push(`${label} : protégé par Cloudflare Access, contrôle par cette adresse impossible.`); return null; }
    errors.push(`${label} : la page d'accueil redirige vers ${to.slice(0, 100)}.`);
    return null;
  }
  if (home.status === 403 && home.headers.get('cf-mitigated')) { warnings.push(`${label} : Cloudflare bloque le contrôle automatique (protection anti-robots).`); return null; }
  if (home.status !== 200 || !/<script/i.test(home.text())) {
    errors.push(`${label} : la page d'accueil répond ${home.status} au lieu du site.`);
    return null;
  }
  const html = home.text();
  const refs = versionedRefs(html);
  if (!refs.size) { errors.push(`${label} : la page d'accueil ne charge aucun fichier JS/CSS.`); return null; }
  const served = { 'index.html': html };
  let stale = [];
  for (const [url, v] of refs) {
    const file = path.join(PUBLIC_DIR, path.normalize(url));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) continue;
    let disk;
    try { disk = fs.readFileSync(file); } catch { errors.push(`${label} : ${url} est annoncé par la page mais absent du Pi.`); continue; }
    if (expectedRefs ? expectedRefs.get(url) !== v : v !== sha1(disk).slice(0, 10)) {
      stale.push(`${url} (page d'accueil en cache, version ${v})`);
    }
    let r;
    try { r = await get(`${base}/${url}?v=${v}`); } catch (e) { errors.push(`${label} : ${url} ne se charge pas (${e.cause?.code || e.message}).`); continue; }
    if (r.status !== 200) { errors.push(`${label} : ${url} répond ${r.status}.`); continue; }
    if (sha1(r.body) !== sha1(disk)) {
      const cache = r.headers.get('cf-cache-status');
      stale.push(url + (cache ? ` (cache Cloudflare : ${cache})` : ''));
    }
    if (url.endsWith('.js')) served[url] = r.text();
  }
  if (stale.length) {
    errors.push(`${label} : ${stale.length} fichier(s) différent(s) de la version du Pi : ${stale.join(', ')}.` +
      (label === 'Cloudflare' ? ' À faire : Cloudflare > Caching > Configuration > Purge Everything, puis Ctrl+F5.' : ' Redémarrer PokéBot : sudo systemctl restart pokebot'));
  }
  for (const p of ['/manifest.webmanifest', '/robots.txt']) {
    try { const r = await get(base + p); if (r.status !== 200) errors.push(`${label} : ${p} répond ${r.status}.`); }
    catch (e) { errors.push(`${label} : ${p} ne se charge pas (${e.cause?.code || e.message}).`); }
  }
  log(`  ${label} : page d'accueil + ${refs.size} fichiers contrôlés`);
  return { served, refs };
}

// ── 4. Fichiers JS lisibles et fonctions présentes ──
const DEF_RE = [
  /\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/g,
  /^(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm,
  /\bwindow\.([A-Za-z_$][\w$]*)\s*=/g,
];
function defsOf(code) {
  const s = new Set();
  for (const re of DEF_RE) for (const m of code.matchAll(re)) s.add(m[1]);
  return s;
}
function callsOf(code) {
  const s = new Set();
  for (const m of code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g)) s.add(m[1]);
  return s;
}
function checkFunctions(label, served) {
  const scripts = { ...served };
  const html = scripts['index.html']; delete scripts['index.html'];
  [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m, i) => { scripts[`index.html (script ${i + 1})`] = m[1]; });
  const servedDefs = new Set(), localDefs = new Set();
  for (const [name, code] of Object.entries(scripts)) {
    try { new vm.Script(code, { filename: name }); } catch (e) { errors.push(`${label} : ${name} est illisible (${e.message}).`); }
    defsOf(code).forEach(d => servedDefs.add(d));
    if (!name.startsWith('index.html')) {
      try { defsOf(fs.readFileSync(path.join(PUBLIC_DIR, name), 'utf8')).forEach(d => localDefs.add(d)); } catch {}
    }
  }
  const missing = new Map(); // fonction → fichiers qui l'appellent
  for (const [name, code] of Object.entries(scripts)) {
    for (const c of callsOf(code)) if (localDefs.has(c) && !servedDefs.has(c)) missing.set(c, [...(missing.get(c) || []), name]);
  }
  if (missing.size) {
    const sheet = [...missing.values()].some(files => files.includes('js/fiche.js'));
    errors.push(`${label} : ${sheet ? "la fiche d'une carte ne s'ouvrira pas, " : ''}fonction(s) introuvable(s) : ` +
      [...missing].slice(0, 6).map(([f, files]) => `${f} (appelée par ${files.length > 3 ? files.length + ' fichiers' : files.join(', ')})`).join(' ; ') + '.');
  }
  const noSheet = CARD_SHEET.filter(f => !servedDefs.has(f));
  if (noSheet.length) errors.push(`${label} : la fiche d'une carte ne s'ouvrira pas (${noSheet.join(', ')} absent).`);
}

// ── 5. Bot Discord ──
async function checkDiscord() {
  for (let i = 0; i < 12; i++) {
    try { const r = await get(LOCAL + '/api/discord-status'); if (JSON.parse(r.text()).ready) return; } catch {}
    await sleep(5000);
  }
  if (process.env.DISCORD_TOKEN) warnings.push("Le bot Discord n'est pas connecté 1 min après le démarrage du site.");
}

async function alertDiscord(text) {
  const token = (process.env.DISCORD_TOKEN || '').trim();
  const channel = (process.env.PUBLIC_LINK_CHANNEL_ID || '').trim();
  if (!token || !channel) { log('Alerte Discord impossible : DISCORD_TOKEN ou PUBLIC_LINK_CHANNEL_ID absent de .env'); return; }
  // Le même message au plus une fois par heure (redémarrages en boucle)
  const key = sha1(text);
  try { const m = JSON.parse(fs.readFileSync(ALERT_MARK, 'utf8')); if (m.key === key && Date.now() - m.at < 3600000) { log('Alerte déjà envoyée il y a moins d\'une heure.'); return; } } catch {}
  try {
    const r = await fetch(`https://discord.com/api/v10/channels/${channel}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text.length > 1990 ? text.slice(0, 1985) + '…' : text }),
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    fs.writeFileSync(ALERT_MARK, JSON.stringify({ key, at: Date.now() }));
    log('📨 Alerte envoyée sur Discord.');
  } catch (e) { log('Alerte Discord ratée :', e.message); }
}

(async () => {
  const commit = sh('git', ['-C', APP_DIR, 'log', '-1', '--format=%h %s']) || '';
  log(`🔎 Vérification du site${commit ? ` (version ${commit.slice(0, 70)})` : ''}…`);
  if (await waitForSite()) {
    checkRunningCode();
    const local = await checkSite(LOCAL, 'Site local', null);
    const pub = publicUrl();
    let viaCf = null;
    if (!pub) warnings.push("Adresse publique inconnue : contrôle par Cloudflare sauté (ajouter SITE_PUBLIC_URL=https://… dans .env).");
    else if (local) viaCf = await checkSite(pub, 'Cloudflare', local.refs);
    const best = viaCf || local;
    if (best) checkFunctions(viaCf ? 'Cloudflare' : 'Site local', best.served);
    await checkDiscord();
  }
  for (const w of warnings) log('⚠️  ' + w);
  for (const e of errors) log('❌ ' + e);
  if (!errors.length) { log('✅ Site vérifié : tout fonctionne.'); process.exit(0); }
  if (!NO_DISCORD) {
    await alertDiscord(`🚨 **PokéBot : problème détecté après le démarrage du site**${commit ? ` (version ${commit.slice(0, 60)})` : ''}\n` +
      errors.map(e => '• ' + e).join('\n') + (warnings.length ? '\n' + warnings.map(w => '⚠️ ' + w).join('\n') : ''));
  }
  process.exit(1);
})().catch(e => { console.error('Vérification impossible :', e); process.exit(1); });
