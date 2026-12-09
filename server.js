// ─── VITESSE SUR LE PI (6 déc. 2026) ─────────────────────────────────────────────
// Node n'a que 4 fils pour la base SQLite, la lecture des fichiers, la compression et les
// sessions. Une longue lecture de la base (relevés eBay/Vinted) occupait les 4 : même
// /api/discord-status attendait 40 à 80 s. 16 fils (quelques Mo de mémoire en plus) :
// une lecture lente n'empêche plus le reste du site de répondre. À fixer avant tout require.
process.env.UV_THREADPOOL_SIZE = process.env.UV_THREADPOOL_SIZE || '16';
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const cheerio = require('cheerio');
const path = require('path');
const fs = require('fs');
const dns = require('dns');
const net = require('net');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const sharp = require('sharp');
const SqliteStore = require('connect-sqlite3')(session);
const { spawn } = require('child_process');
require('dotenv').config();

// ── Journal serveur en mémoire (pour afficher un "terminal" admin sur le site) ──
const SERVER_LOG_MAX = 500;
const _serverLog = [];
let _serverLogSeq = 0;
function _pushServerLog(level, args) {
  const line = args.map(a => {
    if (typeof a === 'string') return a;
    try { return JSON.stringify(a); } catch { return String(a); }
  }).join(' ');
  _serverLog.push({ id: ++_serverLogSeq, t: Date.now(), level, line });
  if (_serverLog.length > SERVER_LOG_MAX) _serverLog.shift();
}
for (const _level of ['log', 'warn', 'error']) {
  const _orig = console[_level].bind(console);
  console[_level] = (...args) => { _pushServerLog(_level, args); _orig(...args); };
}

// ── Santé des crawlers (page « Santé » du menu du compte, 7 nov. 2026) ──────────
// Chaque tâche de fond lancée par setInterval passe par healthTask(clé, fonction) : on note
// le dernier passage, le dernier passage « utile » (qui a écrit au journal ou duré ≥ 200 ms ;
// les passages qui sortent tout de suite parce que rien n'est dû ne comptent pas), le
// dernier message, et les erreurs écrites au journal PENDANT ce passage (console.error/warn
// rattachés à la tâche grâce à AsyncLocalStorage, sans toucher au code des tâches).
// Erreurs hors tâche (routes, démarrage) : rangées sous « Général ».
// État gardé dans health-state.json (écrit au plus toutes les 2 min, et à l'arrêt) pour
// retrouver les erreurs récentes après le redémarrage de 4h30. Rien n'est envoyé ailleurs.
const { AsyncLocalStorage: _HealthALS } = require('async_hooks');
const _healthCtx = new _HealthALS();
const HEALTH_FILE = path.join(__dirname, 'health-state.json');
const HEALTH_ERRORS_MAX = 150;
const _health = { crawlers: {}, errors: [], dirty: false, startedAt: Date.now() };
try {
  const saved = JSON.parse(fs.readFileSync(HEALTH_FILE, 'utf8'));
  for (const [k, c] of Object.entries(saved.crawlers || {})) {
    _health.crawlers[k] = { key: k, ticks: 0, active: new Map(),
      lastWorkAt: c.lastWorkAt || null, lastDurMs: c.lastDurMs || null, lastWorkErr: !!c.lastWorkErr,
      lastMsg: c.lastMsg || '', lastMsgAt: c.lastMsgAt || null,
      lastError: c.lastError || '', lastErrorAt: c.lastErrorAt || null, errHours: c.errHours || {} };
  }
  if (Array.isArray(saved.errors)) _health.errors = saved.errors.slice(-HEALTH_ERRORS_MAX);
} catch { /* premier démarrage ou fichier illisible : on repart de zéro */ }

function _healthCrawler(key) {
  return _health.crawlers[key] || (_health.crawlers[key] = { key, ticks: 0, active: new Map(),
    lastWorkAt: null, lastDurMs: null, lastWorkErr: false, lastMsg: '', lastMsgAt: null,
    lastError: '', lastErrorAt: null, errHours: {} });
}
function _healthLine(args) {
  const line = args.map(a => {
    if (typeof a === 'string') return a;
    if (a instanceof Error) return a.message;
    try { return JSON.stringify(a); } catch { return String(a); }
  }).join(' ').replace(/\s+/g, ' ').trim();
  return line.length > 300 ? line.slice(0, 297) + '…' : line;
}
function _healthOnLog(level, args) {
  const store = _healthCtx.getStore();
  const now = Date.now();
  const c = store ? _healthCrawler(store.key) : null;
  if (store) store.logged = true;
  if (level === 'log') {
    if (c) { c.lastMsg = _healthLine(args); c.lastMsgAt = now; _health.dirty = true; }
    return;
  }
  const line = _healthLine(args);
  if (!line) return;
  const key = store ? store.key : null;
  if (c && level === 'error') {
    store.err = true;
    c.lastError = line; c.lastErrorAt = now;
    const h = Math.floor(now / 3600000);
    c.errHours[h] = (c.errHours[h] || 0) + 1;
    for (const k of Object.keys(c.errHours)) if (h - k >= 24) delete c.errHours[k];
  }
  // Même message répété (même tâche) dans les 5 dernières entrées : on compte au lieu d'empiler
  const same = _health.errors.slice(-5).reverse().find(e => e.key === key && e.line === line && now - e.t < 6 * 3600000);
  if (same) { same.n = (same.n || 1) + 1; same.t = now; }
  else {
    _health.errors.push({ t: now, first: now, level, key, line, n: 1 });
    if (_health.errors.length > HEALTH_ERRORS_MAX) _health.errors.shift();
  }
  _health.dirty = true;
}
for (const _level of ['log', 'warn', 'error']) {
  const _prev = console[_level];
  console[_level] = (...args) => { try { _healthOnLog(_level, args); } catch {} _prev(...args); };
}
let _healthTickSeq = 0;
function healthTask(key, fn) {
  return function (...args) {
    const c = _healthCrawler(key);
    const id = ++_healthTickSeq;
    const t0 = Date.now();
    const store = { key, logged: false, err: false };
    c.lastTickAt = t0; c.ticks++; c.active.set(id, t0);
    const done = () => {
      c.active.delete(id);
      const dur = Date.now() - t0;
      if (store.logged || store.err || dur >= 200) {
        c.lastWorkAt = Date.now(); c.lastDurMs = dur; c.lastWorkErr = store.err; _health.dirty = true;
      }
    };
    let r;
    try { r = _healthCtx.run(store, () => fn.apply(this, args)); }
    catch (e) { _healthCtx.run(store, () => console.error(`Tâche ${key} :`, e.message)); done(); throw e; }
    if (r && typeof r.then === 'function') {
      r.then(done, e => { _healthCtx.run(store, () => console.error(`Tâche ${key} :`, e?.message || e)); done(); });
    } else done();
    return r;
  };
}
function healthSave(sync) {
  if (!_health.dirty) return;
  _health.dirty = false;
  const crawlers = {};
  for (const [k, c] of Object.entries(_health.crawlers)) {
    const { active, ticks, lastTickAt, ...keep } = c;
    crawlers[k] = keep;
  }
  const data = JSON.stringify({ savedAt: Date.now(), crawlers, errors: _health.errors });
  if (sync) { try { fs.writeFileSync(HEALTH_FILE, data); } catch {} }
  else fs.writeFile(HEALTH_FILE, data, () => {});
}
setInterval(() => healthSave(false), 2 * 60000);
process.on('exit', () => healthSave(true)); // arrêt, redémarrage depuis le site, plantage

// Avertissement si les variables critiques sont absentes (souvent dû à un fichier _env au lieu de .env)
if (!process.env.DISCORD_TOKEN && !process.env.EBAY_CLIENT_ID) {
  console.warn('⚠️  Aucune variable d\'environnement chargée. Vérifie que le fichier s\'appelle ".env" (et non "_env").');
}
const _isProd = process.env.NODE_ENV === 'production';
if (!process.env.SESSION_SECRET) {
  console.error('🚨 SESSION_SECRET non défini' + (_isProd ? ' — démarrage bloqué en production. Définis SESSION_SECRET dans .env' : ' (dev : secret aléatoire, les sessions ne survivent pas à un redémarrage)'));
  if (_isProd) process.exit(1);
}
if (!process.env.ADMIN_PASSWORD) {
  console.error('🚨 ADMIN_PASSWORD non défini' + (_isProd ? ' — démarrage bloqué en production. Définis ADMIN_PASSWORD dans .env' : ' (dev : mot de passe aléatoire affiché à la création du compte admin)'));
  if (_isProd) process.exit(1);
}

const { Client, GatewayIntentBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } = require('discord.js');
const sqlite3 = require('sqlite3').verbose();

const app = express();
app.disable('x-powered-by'); // évite de révéler la stack technique dans les en-têtes

// ─── DÉTECTEUR DE BLOCAGES (7 nov. 2026) ─────────────────────────────────────────
// Le 7 nov., le site s'est figé ~20 s sans tâche de fond identifiable. Un minuteur de
// 100 ms mesure son propre retard : au-delà de 300 ms, le fil principal était bloqué, et on
// écrit au journal « ⏱ Blocage » avec les requêtes HTTP en cours (ou finies pendant le
// blocage) et les tâches de fond actives. Chaque requête /api de plus de 500 ms : « 🐢 ».
// Chemin seul (jamais les paramètres), rien d'écrit ailleurs que dans le journal.
const _inflight = new Map();          // id → { label, t0 }
const _recentDone = [];               // 20 dernières requêtes finies : { label, t0, t1 }
let _inflightSeq = 0;
app.use((req, res, next) => {
  const id = ++_inflightSeq, t0 = Date.now(), label = `${req.method} ${req.path.slice(0, 80)}`;
  _inflight.set(id, { label, t0 });
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    _inflight.delete(id);
    const t1 = Date.now();
    _recentDone.push({ label, t0, t1 });
    if (_recentDone.length > 20) _recentDone.shift();
    if (t1 - t0 > 500 && req.path.startsWith('/api/')) console.log(`🐢 ${label} ${t1 - t0} ms (${res.statusCode})`);
  };
  res.on('finish', end);
  res.on('close', end);
  next();
});
{
  const TICK = 100;
  let last = performance.now();
  setInterval(() => {
    const now = performance.now(), lag = now - last - TICK;
    last = now;
    if (lag <= 300) return;
    const t = Date.now(), since = t - lag - TICK;
    const reqs = [..._inflight.values()].map(r => `${r.label} (en cours depuis ${t - r.t0} ms)`)
      .concat(_recentDone.filter(r => r.t1 >= since).map(r => `${r.label} (finie, ${r.t1 - r.t0} ms)`));
    const tasks = Object.values(_health.crawlers).filter(c => c.active && c.active.size).map(c => c.key);
    console.log(`⏱ Blocage ${Math.round(lag)} ms · requêtes : ${reqs.join(', ') || 'aucune'} · tâches de fond : ${tasks.join(', ') || 'aucune'}`);
    if (lag > _blockWorst) _blockWorst = lag;
  }, TICK).unref();
}
// ── Boîte noire des blocages (6 déc. 2026) ──────────────────────────────────────────
// Le journal disait QUAND le Pi se figeait, pas QUOI. Un relevé d'activité V8 léger (1 point
// toutes les 20 ms) tourne par fenêtres de 60 s ; si la fenêtre a contenu un blocage de plus de
// 1,5 s, les fonctions qui ont occupé le processeur sont écrites au journal (« 🔬 »).
// « (garbage collector) » = nettoyage mémoire ; peu de calcul pendant un long blocage = attente
// du système (mémoire d'échange, carte SD). Rien n'est envoyé ailleurs. PROFIL_BLOCAGES=0 : coupé.
var _blockWorst = 0;
if (process.env.PROFIL_BLOCAGES !== '0') {
  try {
    const inspector = require('inspector');
    const ses = new inspector.Session();
    ses.connect();
    const post = (m, p) => new Promise((ok, ko) => ses.post(m, p || {}, (e, r) => e ? ko(e) : ok(r)));
    const start = () => post('Profiler.enable').then(() => post('Profiler.setSamplingInterval', { interval: 20000 }))
      .then(() => post('Profiler.start')).then(() => { _blockWorst = 0; });
    start().catch(() => {});
    setInterval(async () => {
      try {
        if (_blockWorst <= 1500) { await post('Profiler.stop'); await start(); return; }
        const worst = _blockWorst;
        const { profile } = await post('Profiler.stop');
        await start();
        const self = new Map(); let busy = 0, total = 0;
        const byId = new Map(profile.nodes.map(n => [n.id, n]));
        profile.samples.forEach((id, i) => {
          const dt = (profile.timeDeltas[i] || 0) / 1000, n = byId.get(id), f = n.callFrame;
          total += dt;
          if (f.functionName === '(idle)') return;
          busy += dt;
          const k = `${f.functionName || '(anonyme)'} ${String(f.url).split(/[\/\\]/).pop()}${f.lineNumber >= 0 ? ':' + (f.lineNumber + 1) : ''}`;
          self.set(k, (self.get(k) || 0) + dt);
        });
        const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, ms]) => `${k} ${Math.round(ms)} ms`);
        console.log(`🔬 Fenêtre de 60 s avec un blocage de ${Math.round(worst)} ms : calcul ${Math.round(busy)} ms`
          + ` sur ${Math.round(total)} ms · ${top.join(' · ')}`);
      } catch { /* relevé indisponible : rien à faire */ }
    }, 60000).unref();
  } catch (e) { console.error('boîte noire des blocages :', e.message); }
}
// trust proxy seulement si on est derrière un vrai reverse proxy (ngrok, Cloudflare, etc.)
// En dev local pur, désactiver pour éviter le spoofing de X-Forwarded-For
const BEHIND_PROXY = process.env.BEHIND_PROXY === '1' || process.env.NODE_ENV === 'production';
if (BEHIND_PROXY) app.set('trust proxy', 1);
// ─── LIMITE DE REQUÊTES GLOBALE (demande du user, 19 oct. 2026) ──────────────
// Le site est public (adresse Tailscale) : un même visiteur ne peut pas inonder le Pi.
// Fenêtre glissante d'une minute par adresse IP, en mémoire :
// - tout le site (pages, images, scripts) : 600 requêtes / min ;
// - /api pour un visiteur connecté : 240 / min ; non connecté : 40 / min.
// Les limites plus strictes déjà en place (connexion, Analyse) s'ajoutent à celles-ci.
const _globalHits = new Map(); // clé → { count, resetAt }
function hitLimit(key, max, windowMs = 60_000) {
  const now = Date.now();
  let e = _globalHits.get(key);
  if (!e || now > e.resetAt) e = { count: 0, resetAt: now + windowMs };
  e.count++;
  _globalHits.set(key, e);
  return e.count > max ? Math.ceil((e.resetAt - now) / 1000) : 0;
}
setInterval(() => { const now = Date.now(); for (const [k, e] of _globalHits) if (now > e.resetAt) _globalHits.delete(k); }, 120_000);
function tooMany(res, retryAfter) {
  res.status(429).set('Retry-After', retryAfter).json({ error: `Trop de requêtes — réessaie dans ${retryAfter} s` });
}
app.use((req, res, next) => {
  const wait = hitLimit('all:' + (req.ip || 'inconnu'), 600);
  if (wait) return tooMany(res, wait);
  next();
});
app.use(cors({ origin: ['http://localhost:3333', 'http://127.0.0.1:3333'] }));
const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://api.tcgdex.net",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
app.use(express.json());
app.use((req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  // Sécurité (10 nov. 2026) : le navigateur ne charge des scripts que depuis le site lui-même,
  // n'appelle que le site et TCGdex, et refuse cadres, plugins et formulaires vers l'extérieur.
  // 'unsafe-inline' reste nécessaire (onclick et styles écrits dans les pages).
  res.setHeader('Content-Security-Policy', CSP_HEADER);
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  // 7 déc. 2026 : une page d'un autre site ouverte depuis PokéBot (lien eBay, Vinted…) ne peut pas
  // agir sur l'onglet PokéBot.
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('ngrok-skip-browser-warning', 'true');
  // Site perso : jamais référencé par les moteurs de recherche (voir aussi /robots.txt)
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  // HTTPS obligatoire pour le navigateur une fois venu en HTTPS (adresse Tailscale)
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  next();
});
app.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'));

// ─── FICHIERS DU SITE : COMPRESSION + CACHE NAVIGATEUR (1er nov. 2026) ─────────
// Le Pi 3 et l'adresse Tailscale sont lents : les fichiers de public/ sont envoyés
// compressés en gzip (≈ 4 fois moins lourds), version compressée gardée en mémoire et
// refaite si le fichier change. Un fichier demandé avec ?v=… (scripts d'index.html) est
// gardé un an par le navigateur et par Cloudflare. Le reste (index.html,
// pokemon-fr-en.json) est revérifié à chaque visite (réponse 304 si inchangé).
// Versions automatiques (9 déc. 2026) : les numéros ?v= écrits dans index.html sont
// remplacés à l'envoi par une empreinte du contenu du fichier. Un fichier modifié a donc
// toujours une nouvelle adresse, plus besoin de changer les numéros à la main (un oubli
// avait fait servir un ancien common.js par Cloudflare).
// Placé avant la session : aucun fichier de public/ n'en a besoin, et un visiteur connecté
// ne déclenche plus une lecture de sessions.db par script chargé.
const zlib = require('zlib');
const PUBLIC_DIR = path.join(__dirname, 'public');
const GZIP_EXT = new Set(['.html', '.js', '.css', '.json', '.svg']);
const _gzipCache = new Map(); // chemin → { mtimeMs, size, gz: Promise<Buffer> }
const _hashCache = new Map(); // chemin → { mtimeMs, size, hash }
function fileVersion(file) {
  try {
    const st = fs.statSync(file);
    let hit = _hashCache.get(file);
    if (!hit || hit.mtimeMs !== st.mtimeMs || hit.size !== st.size) {
      const hash = require('crypto').createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 10);
      hit = { mtimeMs: st.mtimeMs, size: st.size, hash };
      _hashCache.set(file, hit);
    }
    return hit.hash;
  } catch { return null; }
}
// index.html avec chaque src="x?v=…" / href="x?v=…" local remplacé par l'empreinte de x
function versionedIndexHtml(file) {
  const dir = path.dirname(file);
  return fs.readFileSync(file, 'utf8').replace(/\b(src|href)="([^":?#]+)\?v=[^"]*"/g, (m, attr, url) => {
    const target = path.join(dir, path.normalize(url));
    if (!target.startsWith(PUBLIC_DIR + path.sep)) return m;
    const v = fileVersion(target);
    return v ? `${attr}="${url}?v=${v}"` : m;
  });
}
app.use((req, res, next) => {
  if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api/')) return next();
  let rel;
  try { rel = decodeURIComponent(req.path); } catch { return next(); }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(PUBLIC_DIR, path.normalize(rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return next();
  if (file === path.join(PUBLIC_DIR, 'index.html')) {
    let html;
    try { html = Buffer.from(versionedIndexHtml(file)); } catch { return next(); }
    const etag = `W/"${require('crypto').createHash('sha1').update(html).digest('hex').slice(0, 16)}"`;
    res.set({ 'Cache-Control': 'no-cache', 'ETag': etag, 'Vary': 'Accept-Encoding' });
    res.type('html');
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return res.send(html);
    res.set('Content-Encoding', 'gzip');
    return res.send(zlib.gzipSync(html, { level: 9 }));
  }
  fs.stat(file, async (err, st) => {
    if (err || !st.isFile()) return next();
    res.setHeader('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache');
    const ext = path.extname(file).toLowerCase();
    if (!GZIP_EXT.has(ext)) return next();
    res.append('Vary', 'Accept-Encoding');
    if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return next();
    let hit = _gzipCache.get(file);
    if (!hit || hit.mtimeMs !== st.mtimeMs || hit.size !== st.size) {
      hit = { mtimeMs: st.mtimeMs, size: st.size, gz: fs.promises.readFile(file).then(b => new Promise((ok, ko) => zlib.gzip(b, { level: 9 }, (e, z) => e ? ko(e) : ok(z)))) };
      _gzipCache.set(file, hit);
    }
    let gz;
    try { gz = await hit.gz; } catch { _gzipCache.delete(file); return next(); }
    res.type(ext).set({
      'Content-Encoding': 'gzip',
      'ETag': `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}-gz"`,
      'Last-Modified': st.mtime.toUTCString(),
    });
    res.send(gz); // express répond 304 tout seul si If-None-Match / If-Modified-Since concorde
  });
});
app.use(express.static(PUBLIC_DIR, { cacheControl: false }));

// Réponses JSON de l'API de plus de 2 Ko compressées en gzip (listes d'annonces, cotes…)
app.use('/api', (req, res, next) => {
  if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return next();
  const json = res.json.bind(res);
  let pending = false;
  res.json = body => {
    if (pending) return res; // déjà en cours d'envoi
    const text = JSON.stringify(body);
    if (text === undefined || Buffer.byteLength(text) < 2048) return json(body);
    pending = true;
    zlib.gzip(text, (err, gz) => {
      if (res.headersSent) return;
      if (err) { res.json = json; return json(body); }
      res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip' }).append('Vary', 'Accept-Encoding');
      res.send(gz);
    });
    return res;
  };
  next();
});

// ─── SESSIONS : MOINS D'ÉCRITURES SUR LA CARTE SD (7 déc. 2026) ─────────────────────
// Avant : chaque appel /api d'un visiteur connecté (une dizaine par page) relisait sa session
// dans sessions.db ET réécrivait sa date d'expiration (« touch »), avec une synchronisation
// complète de la carte SD à chaque fois (base en mode journal classique).
// Maintenant : sessions.db en mode WAL, sessions gardées 5 min en mémoire (100 max, vidées à
// chaque modification ou déconnexion), et date d'expiration réécrite au plus une fois par heure
// et par session. La durée de connexion (30 jours) ne change pas.
const SESSION_MEM_TTL = 5 * 60_000;
const SESSION_TOUCH_EVERY = 60 * 60_000;
class PokebotSessionStore extends SqliteStore {
  constructor(opts) {
    super(opts);
    this._mem = new Map();     // sid → { at, sess } (copie JSON, jamais l'objet vivant)
    this._touched = new Map(); // sid → date de la dernière écriture de l'expiration
    setInterval(() => {
      const now = Date.now();
      for (const [k, e] of this._mem) if (now - e.at > SESSION_MEM_TTL) this._mem.delete(k);
      for (const [k, t] of this._touched) if (now - t > SESSION_TOUCH_EVERY) this._touched.delete(k);
    }, 10 * 60_000).unref();
  }
  get(sid, fn) {
    const hit = this._mem.get(sid);
    if (hit && Date.now() - hit.at < SESSION_MEM_TTL) {
      let sess;
      try { sess = JSON.parse(hit.sess); } catch { sess = null; }
      if (sess && (!sess.cookie?.expires || new Date(sess.cookie.expires).getTime() > Date.now())) return fn(null, sess);
      this._mem.delete(sid);
    }
    super.get(sid, (err, sess) => {
      if (!err && sess) {
        if (this._mem.size >= 100) this._mem.delete(this._mem.keys().next().value);
        this._mem.set(sid, { at: Date.now(), sess: JSON.stringify(sess) });
      }
      fn(err, sess);
    });
  }
  set(sid, sess, fn) {
    this._mem.delete(sid);
    this._touched.set(sid, Date.now());
    super.set(sid, sess, fn);
  }
  destroy(sid, fn) {
    this._mem.delete(sid);
    this._touched.delete(sid);
    super.destroy(sid, fn);
  }
  touch(sid, sess, fn) {
    const last = this._touched.get(sid) || 0;
    if (Date.now() - last < SESSION_TOUCH_EVERY) return fn && fn(null, true);
    this._touched.set(sid, Date.now());
    super.touch(sid, sess, fn);
  }
}
const sessionStore = new PokebotSessionStore({ db: 'sessions.db', dir: __dirname, concurrentDb: true });
app.use(session({
  store: sessionStore,
  // Pas de secret écrit en dur : sans SESSION_SECRET (dev uniquement, la prod refuse de démarrer), secret aléatoire
  secret: process.env.SESSION_SECRET || require('crypto').randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 30 * 24 * 60 * 60 * 1000, httpOnly: true, sameSite: 'lax', secure: 'auto' },
}));
app.use('/api', (req, res, next) => {
  const logged = !!req.session?.userId;
  const wait = hitLimit(`api:${logged ? 'u' + req.session.userId : req.ip || 'inconnu'}`, logged ? 240 : 40);
  if (wait) return tooMany(res, wait);
  next();
});

// ─── BASE DE DONNÉES ──────────────────────────────────────────────────────────
const db = new sqlite3.Database(path.join(__dirname, 'prices.db'), err => {
  if (err) console.error('BDD erreur:', err.message);
  else console.log('✅ Base de données SQLite prête');
});
// Mode WAL (1er nov. 2026) : les lectures du site ne sont plus bloquées pendant que les
// tâches eBay/Vinted écrivent, et chaque écriture coûte moins sur la carte SD.
// synchronous=NORMAL est sans risque de corruption en WAL (au pire la dernière écriture
// avant une coupure de courant est perdue). Les copies de la base passent par VACUUM INTO,
// qui inclut le contenu du journal -wal.
db.serialize(() => {
  db.run('PRAGMA journal_mode = WAL', err => err && console.error('BDD WAL:', err.message));
  db.run('PRAGMA synchronous = NORMAL');
  db.run('PRAGMA busy_timeout = 5000');
  db.run('PRAGMA cache_size = -8000');
  // 7 déc. 2026 : le fichier prices.db-wal restait à sa plus grande taille (32 Mo vus le 4 déc.)
  // sur une carte SD presque pleine ; il est maintenant ramené à 16 Mo max après chaque
  // point de contrôle. Aucun effet sur les données.
  db.run('PRAGMA journal_size_limit = 16777216');
});
// Petits index partiels (6 déc. 2026) pour deux lectures faites toutes les 5 à 40 s, qui parcouraient
// toutes les annonces en ligne (~265 000) faute d'index adapté : prochaine annonce Vinted à vérifier,
// et annonces eBay à plusieurs exemplaires à relire. Utilisés seulement une fois créés.
const _idxReady = { vintedCheck: false, multiQty: false };
setTimeout(() => {
  db.run(`CREATE INDEX IF NOT EXISTS idx_tl_vinted_check ON tracked_listings (checked_at) WHERE source = 'vinted' AND status = 'active'`,
    e => { if (e) console.error('index Vinted :', e.message); else _idxReady.vintedCheck = true;
      db.run(`CREATE INDEX IF NOT EXISTS idx_tl_multi_qty ON tracked_listings (checked_at)
              WHERE source = 'ebay' AND status = 'active' AND end_time IS NULL AND prio = 0 AND avail_qty > 1`,
        e2 => { if (e2) console.error('index exemplaires :', e2.message); else _idxReady.multiQty = true; }); });
}, 20000);

db.run(`CREATE TABLE IF NOT EXISTS analyses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_name TEXT NOT NULL, card_number TEXT DEFAULT '', serie TEXT DEFAULT '',
  avg_price REAL, median REAL, min_price REAL, max_price REAL,
  count INTEGER DEFAULT 0, currency TEXT DEFAULT '€',
  source TEXT DEFAULT 'ebay', note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now','localtime'))
)`);

// Table des ventes individuelles (Finding API / Playwright)
db.run(`CREATE TABLE IF NOT EXISTS sold_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_name TEXT NOT NULL,
  card_number TEXT DEFAULT '',
  title TEXT DEFAULT '',
  price REAL NOT NULL,
  currency TEXT DEFAULT '€',
  sold_date TEXT DEFAULT '',
  link TEXT DEFAULT '',
  img TEXT DEFAULT '',
  condition TEXT DEFAULT '',
  country TEXT DEFAULT 'FR',
  source TEXT DEFAULT 'finding',
  created_at TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE(link)
)`);
// Vente retirée à la main depuis la liste des ventes (Analyse) : ignorée par la cote
db.run(`ALTER TABLE sold_items ADD COLUMN excluded INTEGER DEFAULT 0`, () => {});
// manual = 1 : vente incluse à la main par l'admin (l'emporte sur les contrôles automatiques)
db.run(`ALTER TABLE sold_items ADD COLUMN manual INTEGER DEFAULT 0`, () => {});
// 22 nov. 2026 : variante lue sur la fiche eBay (Finition…) quand le titre n'en dit rien
db.run(`ALTER TABLE sold_items ADD COLUMN variant TEXT`, () => {});
// 8 déc. 2026 : offres eBay (voir cote.js OFFER_POSSIBLE / OFFER_ACCEPTED). 1 = l'annonce acceptait
// les offres (Browse API buyingOptions BEST_OFFER), 2 = « offre acceptée » lue sur la page des ventes
db.run(`ALTER TABLE sold_items ADD COLUMN offer INTEGER`, () => {});

// Résultats des tâches planifiées (consultation sans Discord)
db.run(`CREATE TABLE IF NOT EXISTS task_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL,
  card_entry TEXT NOT NULL,
  results_json TEXT DEFAULT '[]',
  avg_price REAL, median REAL, min_price REAL, max_price REAL,
  count INTEGER DEFAULT 0, currency TEXT DEFAULT '€',
  run_at TEXT DEFAULT (datetime('now','localtime'))
)`);

// Stocker les ventes individuelles sans doublons (UNIQUE sur link)
// Toutes les ventes sont gardées : la langue est triée au calcul de la cote (français
// uniquement, sauf pour une carte qui n'existe pas en français — voir coteRowsFor).
// Vente eBay conclue par une offre : eBay barre le prix affiché et cache le montant payé (8 déc. 2026)
const OFFER_ACCEPTED_RE = /offre\s+(directe\s+)?accept|best\s+offer\s+accepted/i;
async function storeSoldItems(cardName, cardNumber, items, source='finding') {
  let stored = 0;
  for (const item of items) {
    if (!item.link || !item.price) continue;
    try {
      await dbRun(
        `INSERT OR IGNORE INTO sold_items (card_name, card_number, title, price, currency, sold_date, link, img, condition, country, source, offer)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [cardName, cardNumber||'', item.title||'', item.price, item.currency||'€',
         item.date||'', item.link, item.img||'', item.condition||'', item.country||'FR', source, item.offerAccepted ? 2 : null]
      );
      stored++;
    } catch(err) { console.error(`💾 BDD storeSoldItems erreur (${item.link}):`, err.message); }
  }
  if (stored > 0) { console.log(`💾 BDD: ${stored} ventes stockées pour "${cardName}"`); invalidatePricesCache(cardNumber || ''); }
  return stored;
}

const dbAll = (sql, p=[]) => new Promise((res,rej) => db.all(sql, p, (e,r) => e ? rej(e) : res(r)));
// ── Connexion de lecture pour les gros parcours de fond (6 déc. 2026) ──────────────────────
// SQLite ne traite qu'une requête à la fois par connexion : pendant qu'une tâche de fond relisait
// des centaines de milliers d'annonces, chaque page du site attendait derrière (jusqu'à 1 min sur
// le Pi). Ces lectures passent par une 2e connexion en lecture seule : en mode WAL, elles tournent
// à côté de celles du site sans le bloquer et voient les mêmes données. Si elle ne s'ouvre pas,
// repli sur la connexion principale (comportement d'avant).
let _dbBg = null, _dbBgFailed = false;
function dbBgConn() {
  if (_dbBg || _dbBgFailed) return _dbBg;
  try {
    _dbBg = new sqlite3.Database(path.join(__dirname, 'prices.db'), sqlite3.OPEN_READONLY, err => {
      if (err) { console.error('BDD lecture de fond :', err.message); _dbBgFailed = true; _dbBg = null; }
    });
    _dbBg.run('PRAGMA busy_timeout = 5000');
    _dbBg.run('PRAGMA cache_size = -2000');
  } catch (e) { _dbBgFailed = true; _dbBg = null; }
  return _dbBg;
}
const dbBgGet = (sql, p = []) => dbBgAll(sql, p).then(r => r[0]);
const dbBgAll = (sql, p = []) => {
  const c = dbBgConn();
  if (!c) return dbAll(sql, p);
  return new Promise((res, rej) => c.all(sql, p, (e, r) => e ? (/SQLITE_(CANTOPEN|NOTADB|CORRUPT|READONLY)/.test(e.message) ? dbAll(sql, p).then(res, rej) : rej(e)) : res(r)));
};

// Message d'erreur renvoyé aux pages : les détails techniques (base de données,
// chemins de fichiers, erreurs réseau internes, bugs JS) restent dans le journal
// du Pi ; seuls les messages prévus pour l'utilisateur sont transmis (18 oct. 2026).
const TECHNICAL_ERROR = /SQLITE|ENOENT|EACCES|EPERM|ECONN|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|EPIPE|Cannot read|Cannot set|is not a function|is not defined|is not iterable|undefined|null|Unexpected token|JSON|\/home\/|[A-Za-z]:\\|node_modules|at .+:\d+/i;
function publicError(e) {
  const msg = String(e?.message || e || '');
  // Codes système/SQLite (ENOENT, SQLITE_BUSY…) ; les codes Discord numériques restent visibles
  if (!msg || TECHNICAL_ERROR.test(msg) || /^(E[A-Z]+|SQLITE)/.test(String(e?.code || ''))) {
    console.error('Erreur interne :', msg);
    return 'Erreur interne (détails dans le journal du Pi)';
  }
  return msg;
}

const dbRun = (sql, p=[]) => new Promise((res,rej) => db.run(sql, p, function(e) { e ? rej(e) : res(this); }));
const dbGet = (sql, p=[]) => new Promise((res,rej) => db.get(sql, p, (e,r) => e ? rej(e) : res(r)));

// ─── COTE (min/médiane/max 90 j, tendance, gradées, verdict) ──────────────────
// Calculée à partir des seules ventes eBay stockées dans sold_items (voir cote.js).
const { computeCote, coteHistory, verdictFor, detectGrade, variantOf, variantFromAspects, listingVariant, NON_HOLO, estimateBefore, VARIANTS, parseSoldDate, sameCard, sameCardMatcher, firstNameWord, splitNumber, normName, conditionFromText } = require('./cote');
const { imageSimilarity } = require('./image-match');
const { getCardmarketPrice, getCardImageUrl, existsInFrench, getCardVariants } = require('./cardmarket');
const loadSoldRowsForCote = () => dbAll(
  `SELECT card_name, card_number, title, price, sold_date, created_at, source, condition, manual, link, variant, offer FROM sold_items
   WHERE created_at > datetime('now', '-200 days') AND (excluded IS NULL OR excluded = 0)`);
// Ventes retenues pour une carte : cartes françaises uniquement (choix du user, 19 oct.
// 2026), sauf si la carte n'a jamais été imprimée en français (TCGdex) — alors toutes
// les langues. Si TCGdex ne connaît pas la carte et qu'il n'y a aucune vente française,
// on prend aussi toutes les langues (exclusivités japonaises absentes de TCGdex).
// ── RÉIMPRESSIONS (20 oct. 2026) ──────────────────────────────────────────────────
// Les cartes des « Collection Classique » (25 ans : Célébrations, 30 ans) portent le
// NUMÉRO D'ORIGINE imprimé (ex. Pikachu et Zekrom GX 33/181) : sans règle, leurs ventes
// étaient comptées pour la carte d'origine. reprints.json relie chaque réimpression à
// sa/ses carte(s) d'origine (TCGdex, complété par les titres en base). Une annonce/vente
// va à la réimpression seulement si son titre contient un numéro d'origine relié, le nom
// de la carte ET un mot de réimpression (30 ans, 30th, Classic, Célébrations, reprint…).
// « 30 ans » seul (série principale 30ᵉ Anniversaire, autres numéros) ne déplace rien.
const REPRINTS = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'reprints.json'), 'utf8')); } catch { return []; } })();
const RP_KW_30 = /\b(30\s?(e|è|ème|eme|th)?\s?(ans|anniv\w*)|30th|30eme)\b/i;
const RP_KW_25 = /\b(25\s?(e|è|ème|eme|th)?\s?(ans|anniv\w*)|25th)\b/i;
const RP_KW_CEL = /\bc[ée]l[ée]brations?\b/i; // nom de la série des 25 ans, mais aussi employé pour les 30 ans
const RP_KW_ANY = /\b(classi(c|que)|reprint|r[ée][ée]dition|r[ée]impression)\b/i;
const rpNum = x => { const [n, t] = String(x || '').split('/'); return `${String(n || '').toLowerCase().replace(/^0+(?=\d)/, '')}/${String(t || '').toLowerCase().replace(/^0+(?=\d)/, '')}`; };
const rpFirstWord = name => normalizeForMatch(name).split(' ').find(w => w.length >= 3 && !['ex', 'gx', 'les', 'des'].includes(w)) || '';
const RP_BY_ORIG = new Map(); // numéro d'origine normalisé → réimpressions
for (const e of REPRINTS) for (const o of e.originals || []) {
  const k = rpNum(o); (RP_BY_ORIG.get(k) || RP_BY_ORIG.set(k, []).get(k)).push(e);
}
// Réimpression visée par un titre, d'après le numéro trouvé dans le titre (ou celui de la carte) :
// une entrée de reprints.json, 'ambiguous' (mot générique, deux réimpressions possibles), ou null.
// Résultat gardé en mémoire par (titre, numéro) : le calcul des cotes repose la même question
// des milliers de fois (6 déc. 2026). Fonction pure de ses deux arguments : mêmes réponses.
const _rpTargetMemo = new Map();
function reprintTargetOf(title, cardNumber = '') {
  if (!REPRINTS.length || !title) return null;
  const mk = title + '\u0001' + cardNumber;
  if (_rpTargetMemo.has(mk)) return _rpTargetMemo.get(mk);
  if (_rpTargetMemo.size > 30000) _rpTargetMemo.clear();
  const r = reprintTargetOfRaw(title, cardNumber);
  _rpTargetMemo.set(mk, r);
  return r;
}
function reprintTargetOfRaw(title, cardNumber) {
  const found = String(title).match(/([A-Za-z]*\d+)\s*\/\s*([A-Za-z]*\d+)/);
  const num = found ? rpNum(`${found[1]}/${found[2]}`) : (cardNumber ? rpNum(cardNumber) : null);
  const cands = num ? RP_BY_ORIG.get(num) : null;
  if (!cands) return null;
  const nt = normalizeForMatch(title);
  // Nom sans mot de 3 lettres (« N ») : le nom entier, en mot isolé (5 nov. 2026)
  const named = cands.filter(e => { const w = rpFirstWord(e.name);
    if (w) return wordOrSynonymPresent(nt, w);
    const full = normalizeForMatch(e.name); return !!full && new RegExp(`(^| )${full}( |$)`).test(nt); });
  if (!named.length) return null;
  const is30 = RP_KW_30.test(title), is25 = RP_KW_25.test(title), generic = RP_KW_ANY.test(title);
  if (is30 && !is25) return named.find(e => e.year === 30) || null;
  if (is25 && !is30) return named.find(e => e.year === 25) || null;
  if (is30 && is25) return 'ambiguous';
  if (RP_KW_CEL.test(title)) return named.find(e => e.year === 25) || (named.length === 1 ? named[0] : 'ambiguous');
  if (generic) return named.length === 1 ? named[0] : 'ambiguous';
  return null;
}
// 6 déc. 2026 : index par numéro (avant : toute la liste relue pour chacune des 20 000 cartes du calcul des cotes).
// Même résultat : première entrée de reprints.json (dans l'ordre du fichier) au même numéro et au même premier mot.
const RP_BY_NUM = new Map();
for (const e of REPRINTS) { const k = rpNum(e.number); (RP_BY_NUM.get(k) || RP_BY_NUM.set(k, []).get(k)).push(e); }
const reprintEntryFor = (cardName, cardNumber) => {
  const list = RP_BY_NUM.get(rpNum(cardNumber));
  if (!list) return undefined;
  const w = rpFirstWord(cardName);
  return list.find(e => rpFirstWord(e.name) === w);
};
const hasReprintOf = cardNumber => RP_BY_ORIG.has(rpNum(cardNumber));

// french : true si l'on sait déjà que la carte existe en français (catalogue TCGdex FR)
async function coteRowsFor(rows, cardName, cardNumber, { french = null } = {}) {
  const rpEntry = cardNumber ? reprintEntryFor(cardName, cardNumber) : null;
  let mine;
  if (rpEntry) {
    // Cote d'une réimpression : ses propres ventes + celles de l'origine qui la désignent
    mine = rows.filter(r => sameCard(r.card_name, r.card_number, cardName, cardNumber, r.title)
      || (reprintTargetOf(r.title, r.card_number) === rpEntry));
  } else {
    mine = rows.filter(r => sameCard(r.card_name, r.card_number, cardName, cardNumber || '', r.title));
    if (cardNumber && hasReprintOf(cardNumber)) {
      // Carte rééditée : on retire les ventes de réimpression (ou douteuses)…
      mine = mine.filter(r => r.manual || !reprintTargetOf(r.title, r.card_number));
      // …et, garde-fou, celles à moins de 40 % de la médiane (souvent des réimpressions mal titrées)
      const ps = mine.map(r => r.price).filter(p => p > 0).sort((a, b) => a - b);
      if (ps.length >= 5) {
        const med = ps[Math.floor(ps.length / 2)];
        mine = mine.filter(r => r.manual || !(r.price > 0) || r.price >= 0.4 * med);
      }
    }
  }
  const fr = filterByLang(mine, 'FR', r => r.title);
  for (const r of mine) if (r.manual && !fr.includes(r)) fr.push(r); // inclusion manuelle : gardée quelle que soit la langue
  const exists = french ?? await existsInFrench(cardName, cardNumber || '', translateCardName(cardName)).catch(() => null);
  if (exists === false || (exists === null && !fr.length)) return { rows: mine, lang: 'toutes' };
  return { rows: fr, lang: 'FR' };
}
// La carte a-t-elle une version française ? (false seulement si TCGdex dit non)
const frenchOnlyFor = async (name, number) =>
  (await existsInFrench(name, number || '', translateCardName(name)).catch(() => null)) !== false;
async function getCote(cardName, cardNumber, rows = null, opts = {}) {
  const { rows: mine, lang } = await coteRowsFor(rows || await loadSoldRowsForCote(), cardName, cardNumber);
  return { ...computeCote(mine, cardName, cardNumber || '', Date.now(), opts), lang };
}
// 22 nov. 2026 : variantes proposées (Suivi, Analyse) = celles de la cote + « Non holo »,
// séparée seulement pour les cartes imprimées en holo ET en non holo (d'après TCGdex).
const VARIANT_CHOICES = [...VARIANTS, NON_HOLO];
async function coteOptsFor(cardName, cardNumber) {
  const known = await getCardVariants(cardName, cardNumber || '', translateCardName(cardName)).catch(() => []);
  return { known, nonHolo: known.includes(NON_HOLO) };
}
// Segment de la cote correspondant à une variante (Normale = cote principale)
const EMPTY_COTE_SEGMENT = computeCote([], '', '').raw;
const coteSegment = (cote, variant) => (!variant || variant === 'Normale') ? cote.raw : (cote.graded[variant] || EMPTY_COTE_SEGMENT);

// ─── TABLE UTILISATEURS ───────────────────────────────────────────────────────
db.run(`CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT DEFAULT 'user',
  created_at TEXT DEFAULT (datetime('now','localtime'))
)`, () => {
  db.run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_nocase ON users (username COLLATE NOCASE)`);
});

// Tokens longue durée pour le multi-compte (switch sans re-saisir le mdp)
db.run(`CREATE TABLE IF NOT EXISTS account_tokens (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
)`);
// Nettoyage des tokens expirés toutes les heures
setInterval(() => db.run('DELETE FROM account_tokens WHERE expires_at < ?', [Date.now()]), 60 * 60 * 1000);

// Créer le compte admin au démarrage si inexistant
const ADMIN_USER = process.env.ADMIN_USERNAME || 'admin';
// Pas de mot de passe par défaut : sans ADMIN_PASSWORD (dev uniquement), mot de passe aléatoire affiché une fois
const ADMIN_PASS = process.env.ADMIN_PASSWORD || require('crypto').randomBytes(9).toString('base64url');
db.get('SELECT id FROM users WHERE role = ?', ['admin'], async (err, row) => {
  if (!row) {
    const hash = await bcrypt.hash(ADMIN_PASS, 10);
    db.run('INSERT OR IGNORE INTO users (username, password_hash, role) VALUES (?, ?, ?)', [ADMIN_USER, hash, 'admin']);
    console.log(`✅ Compte admin créé — login: ${ADMIN_USER}` + (process.env.ADMIN_PASSWORD ? '' : ` · mot de passe (dev) : ${ADMIN_PASS}`));
  }
});

// ─── MIDDLEWARES AUTH ─────────────────────────────────────────────────────────
function requireAuth(req, res, next) {
  if (!req.session?.userId) return res.status(401).json({ error: 'Non connecté' });
  next();
}
function requireAdmin(req, res, next) {
  if (!req.session?.userId || req.session.role !== 'admin') return res.status(403).json({ error: 'Accès refusé' });
  next();
}

// Compteur de recherches pour les guests (par IP, max 5) — reset quotidien
db.run(`CREATE TABLE IF NOT EXISTS guest_searches (
  ip TEXT PRIMARY KEY,
  count INTEGER DEFAULT 0,
  reset_at INTEGER DEFAULT 0
)`);

// ── OBJECTIFS DE COLLECTION ───────────────────────────────────────────────────
db.run(`CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000)
)`);
db.run(`CREATE TABLE IF NOT EXISTS goal_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  goal_id INTEGER NOT NULL,
  card_id TEXT NOT NULL,
  card_name TEXT NOT NULL,
  card_number TEXT,
  card_series TEXT,
  card_image TEXT,
  card_release_date TEXT,
  variant TEXT DEFAULT 'Normal',
  obtained INTEGER DEFAULT 0,
  obtained_at INTEGER,
  UNIQUE(goal_id, card_id, variant)
)`, () => {
  // Migrations : ajouter les colonnes si elles n'existent pas encore
  db.run(`ALTER TABLE goal_cards ADD COLUMN variant TEXT DEFAULT 'Normal'`, () => {});
  db.run(`ALTER TABLE goal_cards ADD COLUMN card_release_date TEXT`, () => {});
});
// Onglet « Mes tableaux » (5 nov. 2026) : tableaux perso saisis à la main (nom de carte, prix, note),
// plusieurs tableaux nommés. Rien n'est calculé ni recherché. Dans prices.db → suit les sauvegardes.
db.run(`CREATE TABLE IF NOT EXISTS perso_sheets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL DEFAULT 'Mon tableau',
  position REAL NOT NULL DEFAULT 0,
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000)
)`);
db.run(`CREATE TABLE IF NOT EXISTS perso_sheet (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  sheet_id INTEGER,
  position REAL NOT NULL DEFAULT 0,
  name TEXT NOT NULL DEFAULT '',
  price REAL,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000),
  updated_at INTEGER DEFAULT (strftime('%s','now') * 1000)
)`, () => {
  db.run(`ALTER TABLE perso_sheet ADD COLUMN sheet_id INTEGER`, () => {
    db.run(`CREATE INDEX IF NOT EXISTS idx_perso_sheet_sheet ON perso_sheet(sheet_id, position)`, () => {});
  });
});
db.run(`CREATE TABLE IF NOT EXISTS goal_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  goal_id INTEGER NOT NULL,
  percent REAL NOT NULL,
  total INTEGER NOT NULL,
  obtained INTEGER NOT NULL,
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000)
)`);

// ── ALERTES VINTED ────────────────────────────────────────────────────────────
db.run(`CREATE TABLE IF NOT EXISTS vinted_watches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  card_name TEXT NOT NULL,
  card_number TEXT,
  max_price REAL NOT NULL,
  min_price REAL,
  channel_id TEXT,
  reference_image TEXT,
  reference_hash TEXT,
  reference_color TEXT,
  enabled INTEGER DEFAULT 1,
  check_interval_minutes INTEGER DEFAULT 15,
  check_interval_seconds INTEGER DEFAULT 900,
  last_checked_at INTEGER,
  ping_on_alert INTEGER DEFAULT 0,
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000)
)`, () => {
  db.run(`ALTER TABLE vinted_watches ADD COLUMN reference_image TEXT`, () => {});
  db.run(`ALTER TABLE vinted_watches ADD COLUMN reference_hash TEXT`, () => {});
  db.run(`ALTER TABLE vinted_watches ADD COLUMN reference_color TEXT`, () => {});
  db.run(`ALTER TABLE vinted_watches ADD COLUMN min_price REAL`, () => {});
  db.run(`ALTER TABLE vinted_watches ADD COLUMN check_interval_minutes INTEGER DEFAULT 15`, () => {});
  db.run(`ALTER TABLE vinted_watches ADD COLUMN last_checked_at INTEGER`, () => {});
  db.run(`ALTER TABLE vinted_watches ADD COLUMN ping_on_alert INTEGER DEFAULT 0`, () => {});
  // Granularité passée de la minute à la seconde (pour permettre des fréquences
  // du genre "30 secondes") — nouvelle colonne, reprend l'ancienne pour les
  // watches déjà configurés au lieu d'écraser leur réglage avec un défaut fixe.
  db.run(`ALTER TABLE vinted_watches ADD COLUMN check_interval_seconds INTEGER`, () => {
    db.run(`UPDATE vinted_watches SET check_interval_seconds = COALESCE(check_interval_minutes, 15) * 60 WHERE check_interval_seconds IS NULL`);
  });
});
// ID Discord de l'utilisateur à mentionner quand une alerte Vinted a le ping
// activé — un par compte, comme le salon "définitif".
db.run(`CREATE TABLE IF NOT EXISTS vinted_ping_config (
  user_id INTEGER PRIMARY KEY,
  discord_user_id TEXT NOT NULL
)`);
db.run(`CREATE TABLE IF NOT EXISTS vinted_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  watch_id INTEGER NOT NULL,
  vinted_item_id TEXT NOT NULL,
  title TEXT,
  price REAL,
  url TEXT,
  image TEXT,
  similarity INTEGER,
  dismissed INTEGER DEFAULT 0,
  auto_dismissed INTEGER DEFAULT 0,
  found_at INTEGER DEFAULT (strftime('%s','now') * 1000),
  UNIQUE(watch_id, vinted_item_id)
)`, () => {
  db.run(`ALTER TABLE vinted_alerts ADD COLUMN similarity INTEGER`, () => {});
  db.run(`ALTER TABLE vinted_alerts ADD COLUMN dismissed INTEGER DEFAULT 0`, () => {});
  db.run(`ALTER TABLE vinted_alerts ADD COLUMN auto_dismissed INTEGER DEFAULT 0`, () => {});
});
// Salon Discord "définitif" vers lequel transférer une annonce Vinted validée
// (bouton sur l'alerte) — un par utilisateur, comme le reste des réglages Vinted.
db.run(`CREATE TABLE IF NOT EXISTS vinted_transfer_config (
  user_id INTEGER PRIMARY KEY,
  channel_id TEXT NOT NULL,
  channel_name TEXT
)`);
// Rappels pour remettre en avant une annonce Vinted (relist manuel — on ne
// touche jamais Vinted nous-mêmes, voir la décision prise sur l'automatisation).
// Si un salon est configuré, le bot ping tout seul à échéance ; sinon la liste
// sur le site affiche juste l'échéance et un bouton "Marquer fait" manuel.
db.run(`CREATE TABLE IF NOT EXISTS vinted_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  item_url TEXT NOT NULL,
  title TEXT,
  image TEXT,
  interval_days INTEGER DEFAULT 3,
  channel_id TEXT,
  enabled INTEGER DEFAULT 1,
  last_reminded_at INTEGER,
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000)
)`);
// Radar de restock — surveille une page produit (ETB, display, coffret...)
// chez un revendeur et ping Discord dès qu'elle repasse "en stock". Lecture
// seule (aucun achat auto) : juste un check périodique du texte de la page.
db.run(`CREATE TABLE IF NOT EXISTS restock_watches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  channel_id TEXT,
  check_interval_seconds INTEGER DEFAULT 180,
  enabled INTEGER DEFAULT 1,
  last_checked_at INTEGER,
  last_status TEXT,
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000)
)`);

// Nettoyage quotidien des compteurs expirés
setInterval(() => {
  db.run('DELETE FROM guest_searches WHERE reset_at < ?', [Date.now()]);
}, 60 * 60 * 1000); // toutes les heures

async function checkGuestLimit(req, res, next) {
  if (req.session?.userId) return next(); // connecté → pas de limite
  if (!ALLOW_GUEST_SEARCH) return res.status(401).json({ error: 'Connecte-toi pour lancer une analyse' });
  const ip = req.ip || 'unknown';
  try {
    const now = Date.now();
    const resetAt = now + 30 * 24 * 60 * 60 * 1000; // expire dans 30 jours
    const row = await dbGet('SELECT count, reset_at FROM guest_searches WHERE ip = ?', [ip]);
    if (!row || now > row.reset_at) {
      // Pas d'entrée ou expirée → première recherche du jour
      await dbRun('INSERT OR REPLACE INTO guest_searches (ip, count, reset_at) VALUES (?, 1, ?)', [ip, resetAt]);
      return next();
    }
    if (row.count >= 5) {
      const retryAfter = Math.ceil((row.reset_at - now) / 1000);
      return res.status(429).set('Retry-After', String(retryAfter)).json({ error: 'Limite de 5 recherches atteinte ce mois-ci. Créez un compte pour continuer.', guestLimit: true });
    }
    await dbRun('UPDATE guest_searches SET count = count + 1 WHERE ip = ?', [ip]);
    next();
  } catch(e) {
    console.error('checkGuestLimit erreur:', e.message);
    next(); // en cas d'erreur BDD, ne pas bloquer la recherche
  }
}

function computeStats(results) {
  const prices = results.map(r=>r.price).filter(p=>!isNaN(p) && p > 0);
  if (!prices.length) return null;
  const sorted = [...prices].sort((a,b)=>a-b);
  const mid = Math.floor(sorted.length/2);
  return {
    avg:    parseFloat((prices.reduce((a,b)=>a+b,0)/prices.length).toFixed(2)),
    median: parseFloat((sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2).toFixed(2)),
    min: sorted[0], max: sorted[sorted.length-1],
    count: prices.length, currency: results[0]?.currency || '€',
  };
}

// ─── ROUTES AUTH ─────────────────────────────────────────────────────────────
// Le site est exposé sur Internet via le tunnel : inscriptions libres et recherches
// eBay anonymes fermées par défaut (un inconnu pourrait sinon lancer des recherches
// eBay depuis ton IP). Rouvrir avec ALLOW_REGISTER=1 / ALLOW_GUEST_SEARCH=1 dans .env.
const ALLOW_REGISTER = process.env.ALLOW_REGISTER === '1';
const ALLOW_GUEST_SEARCH = process.env.ALLOW_GUEST_SEARCH === '1';

// Nouvel identifiant de session à chaque connexion (évite la fixation de session)
const regenerateSession = req => new Promise((resolve, reject) => req.session.regenerate(err => err ? reject(err) : resolve()));

app.post('/api/auth/register', authRateLimit, async (req, res) => {
  if (!ALLOW_REGISTER) return res.status(403).json({ success: false, error: 'Inscriptions fermées' });
  const { username, password } = req.body;
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) return res.json({ success: false, error: 'Champs manquants' });
  if (username.length < 3) return res.json({ success: false, error: 'Pseudo trop court (3 car. min)' });
  if (username.length > 30) return res.json({ success: false, error: 'Pseudo trop long (30 car. max)' });
  if (password.length < 6) return res.json({ success: false, error: 'Mot de passe trop court (6 car. min)' });
  if (password.length > 128) return res.json({ success: false, error: 'Mot de passe trop long' });
  try {
    const exists = await dbGet('SELECT id FROM users WHERE username = ? COLLATE NOCASE', [username]);
    if (exists) return res.json({ success: false, error: 'Pseudo déjà pris' });
    const hash = await bcrypt.hash(password, 10);
    const result = await dbRun('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)', [username, hash, 'user']);
    await regenerateSession(req);
    req.session.userId = result.lastID;
    req.session.username = username;
    req.session.role = 'user';
    res.json({ success: true, user: { id: result.lastID, username, role: 'user' } });
  } catch(e) { console.error('register:', publicError(e)); res.json({ success: false, error: 'Erreur lors de l\'inscription' }); }
});

// Sécurité (10 nov. 2026) : en plus de la limite par adresse IP (authRateLimit), 10 échecs en
// 15 min sur un même pseudo bloquent les connexions à ce pseudo jusqu'à la fin de la fenêtre,
// quelle que soit l'adresse (attaque répartie sur beaucoup d'adresses). Les sessions déjà
// ouvertes ne sont pas touchées. Chaque échec est écrit au journal (sans le pseudo saisi).
const _loginFails = new Map(); // pseudo en minuscules → { count, resetAt }
const LOGIN_FAIL_MAX = 10;
const LOGIN_FAIL_WINDOW = 15 * 60_000;
setInterval(() => { const now = Date.now(); for (const [k, e] of _loginFails) if (now > e.resetAt) _loginFails.delete(k); }, 300_000);
let _dummyHash = null; // comparé quand le pseudo n'existe pas : même durée de réponse que pour un vrai compte
function loginFailed(req, key) {
  const now = Date.now();
  let e = _loginFails.get(key);
  if (!e || now > e.resetAt) e = { count: 0, resetAt: now + LOGIN_FAIL_WINDOW };
  e.count++;
  if (_loginFails.size < 5000 || _loginFails.has(key)) _loginFails.set(key, e);
  console.warn(`🔐 Connexion refusée depuis ${req.ip || 'adresse inconnue'} (${e.count} échec(s) sur ce pseudo en 15 min)`);
}

app.post('/api/auth/login', authRateLimit, async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) return res.json({ success: false, error: 'Champs manquants' });
  if (username.length > 60 || password.length > 128) return res.json({ success: false, error: 'Identifiants incorrects' });
  const failKey = username.trim().toLowerCase();
  const locked = _loginFails.get(failKey);
  if (locked && Date.now() <= locked.resetAt && locked.count >= LOGIN_FAIL_MAX) {
    const retryAfter = Math.ceil((locked.resetAt - Date.now()) / 1000);
    return res.status(429).set('Retry-After', String(retryAfter)).json({ success: false, error: `Trop de tentatives — réessaie dans ${Math.ceil(retryAfter / 60)} min` });
  }
  try {
    const user = await dbGet('SELECT * FROM users WHERE username = ? COLLATE NOCASE', [username]);
    if (!user) {
      if (!_dummyHash) _dummyHash = await bcrypt.hash(require('crypto').randomBytes(16).toString('hex'), 10);
      await bcrypt.compare(password, _dummyHash);
      loginFailed(req, failKey);
      return res.json({ success: false, error: 'Identifiants incorrects' });
    }
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) { loginFailed(req, failKey); return res.json({ success: false, error: 'Identifiants incorrects' }); }
    _loginFails.delete(failKey);
    await regenerateSession(req);
    req.session.userId = user.id;
    req.session.username = user.username;
    req.session.role = user.role;
    res.json({ success: true, user: { id: user.id, username: user.username, role: user.role } });
  } catch(e) { console.error('login:', publicError(e)); res.json({ success: false, error: 'Erreur lors de la connexion' }); }
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(err => { if (err) console.error('session destroy error:', err); res.json({ success: true }); });
});

app.get('/api/auth/me', (req, res) => {
  if (!req.session?.userId) return res.json({ user: null });
  res.json({ user: { id: req.session.userId, username: req.session.username, role: req.session.role, impersonating: !!req.session.adminId } });
});

// ─── CHANGEMENT DE COMPTE (admin uniquement) ─────────────────────────────────
// L'admin peut basculer sur n'importe quel compte sans mot de passe ;
// session.adminId garde la trace du compte d'origine pour le retour.
app.get('/api/auth/users', async (req, res) => {
  const allowed = req.session?.role === 'admin' || !!req.session?.adminId;
  if (!allowed) return res.status(403).json({ error: 'Accès refusé' });
  try {
    res.json({ users: await dbAll('SELECT id, username, role, created_at FROM users ORDER BY username COLLATE NOCASE') });
  } catch(e) { res.json({ users: [], error: publicError(e) }); }
});

app.post('/api/auth/switch', async (req, res) => {
  const allowed = req.session?.role === 'admin' || !!req.session?.adminId;
  if (!allowed) return res.status(403).json({ error: 'Accès refusé' });
  try {
    const uid = parseInt(req.body.userId);
    if (!uid || isNaN(uid) || uid < 1) return res.json({ success: false, error: 'ID invalide' });
    const user = await dbGet('SELECT id, username, role FROM users WHERE id = ?', [uid]);
    if (!user) return res.json({ success: false, error: 'Compte introuvable' });
    if (user.role === 'admin') delete req.session.adminId;
    else if (!req.session.adminId) req.session.adminId = req.session.userId;
    req.session.userId = user.id;
    req.session.username = user.username;
    req.session.role = user.role;
    res.json({ success: true, user });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// Ajouter un compte lié : vérifie username+mdp, génère un token longue durée, retourne l'info du compte
app.post('/api/auth/add-linked-account', authRateLimit, requireAuth, async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.json({ success: false, error: 'Champs manquants' });
  try {
    const user = await dbGet('SELECT * FROM users WHERE username = ? COLLATE NOCASE', [username.trim()]);
    if (user && user.id === req.session.userId) return res.json({ success: false, error: 'C\'est ton compte actuel' });
    // Message générique volontaire (même si le compte n'existe pas) pour ne pas
    // permettre l'énumération des pseudos existants via ce formulaire.
    const ok = user ? await bcrypt.compare(password, user.password_hash) : false;
    if (!user || !ok) return res.json({ success: false, error: 'Identifiants incorrects' });
    // Générer un token aléatoire valable 90 jours
    const token = require('crypto').randomBytes(32).toString('hex');
    const expiresAt = Date.now() + 90 * 24 * 60 * 60 * 1000;
    await dbRun('INSERT OR REPLACE INTO account_tokens (token, user_id, expires_at) VALUES (?, ?, ?)', [token, user.id, expiresAt]);
    res.json({ success: true, account: { id: user.id, username: user.username, role: user.role, token } });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// Switcher vers un compte lié via token (sans re-saisir le mdp)
app.post('/api/auth/switch-token', requireAuth, async (req, res) => {
  const { token } = req.body;
  if (!token) return res.json({ success: false, error: 'Token manquant' });
  try {
    const row = await dbGet('SELECT * FROM account_tokens WHERE token = ? AND expires_at > ?', [token, Date.now()]);
    if (!row) return res.json({ success: false, error: 'Token invalide ou expiré' });
    const toUser = await dbGet('SELECT id, username, role FROM users WHERE id = ?', [row.user_id]);
    if (!toUser) return res.json({ success: false, error: 'Compte introuvable' });
    // Générer un token pour le compte d'origine (pour pouvoir revenir)
    const fromUser = await dbGet('SELECT id, username, role FROM users WHERE id = ?', [req.session.userId]);
    const fromToken = require('crypto').randomBytes(32).toString('hex');
    const expiresAt = Date.now() + 90 * 24 * 60 * 60 * 1000;
    await dbRun('INSERT OR REPLACE INTO account_tokens (token, user_id, expires_at) VALUES (?, ?, ?)', [fromToken, fromUser.id, expiresAt]);
    req.session.userId = toUser.id;
    req.session.username = toUser.username;
    req.session.role = toUser.role;
    res.json({ success: true, user: toUser, fromAccount: { id: fromUser.id, username: fromUser.username, role: fromUser.role, token: fromToken } });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// Révoque tous les tokens de switch donnant accès au compte courant (ex: appareil perdu/partagé).
// Après ça, tout autre navigateur ayant un token vers ce compte devra re-saisir le mot de passe.
app.post('/api/auth/revoke-tokens', requireAuth, async (req, res) => {
  try {
    const result = await dbRun('DELETE FROM account_tokens WHERE user_id = ?', [req.session.userId]);
    res.json({ success: true, revoked: result.changes || 0 });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// Création de compte par l'admin — ne touche pas à la session courante
app.post('/api/auth/create-user', requireAdmin, async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.json({ success: false, error: 'Champs manquants' });
  if (username.length < 3) return res.json({ success: false, error: 'Pseudo trop court (3 car. min)' });
  if (password.length < 6) return res.json({ success: false, error: 'Mot de passe trop court (6 car. min)' });
  try {
    const exists = await dbGet('SELECT id FROM users WHERE username = ? COLLATE NOCASE', [username]);
    if (exists) return res.json({ success: false, error: 'Pseudo déjà pris' });
    const hash = await bcrypt.hash(password, 10);
    const result = await dbRun('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)', [username, hash, 'user']);
    res.json({ success: true, user: { id: result.lastID, username, role: 'user' } });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// Nettoie tout ce qui reste liés à un compte supprimé (objectifs, tokens de switch)
async function cleanupUserData(userId) {
  try {
    const goals = await dbAll('SELECT id FROM goals WHERE user_id = ?', [userId]);
    for (const g of goals) {
      await dbRun('DELETE FROM goal_cards WHERE goal_id = ?', [g.id]);
      await dbRun('DELETE FROM goal_snapshots WHERE goal_id = ?', [g.id]);
    }
    await dbRun('DELETE FROM goals WHERE user_id = ?', [userId]);
    await dbRun('DELETE FROM account_tokens WHERE user_id = ?', [userId]);
    await dbRun('DELETE FROM vinted_alerts WHERE watch_id IN (SELECT id FROM vinted_watches WHERE user_id = ?)', [userId]);
    await dbRun('DELETE FROM vinted_watches WHERE user_id = ?', [userId]);
    await dbRun('DELETE FROM vinted_transfer_config WHERE user_id = ?', [userId]);
    await dbRun('DELETE FROM vinted_ping_config WHERE user_id = ?', [userId]);
  } catch(e) { console.error('cleanupUserData:', e.message); }
}

// Suppression de son propre compte (mot de passe requis) — le compte admin est protégé
app.post('/api/auth/delete-account', requireAuth, async (req, res) => {
  try {
    const user = await dbGet('SELECT * FROM users WHERE id = ?', [req.session.userId]);
    if (!user) return res.json({ success: false, error: 'Compte introuvable' });
    if (user.role === 'admin') return res.json({ success: false, error: 'Le compte admin ne peut pas être supprimé' });
    const ok = await bcrypt.compare(req.body.password || '', user.password_hash);
    if (!ok) return res.json({ success: false, error: 'Mot de passe incorrect' });
    await dbRun('DELETE FROM users WHERE id = ?', [user.id]);
    // Supprimer aussi ses tâches planifiées, objectifs et tokens de switch
    saveTasksToDisk(loadTasksFromDisk().filter(t => t.userId !== user.id));
    await cleanupUserData(user.id);
    req.session.destroy(err => { if (err) console.error('session destroy error:', err); res.json({ success: true }); });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// Suppression d'un compte par l'admin
app.delete('/api/auth/users/:id', requireAdmin, async (req, res) => {
  try {
    const target = await dbGet('SELECT * FROM users WHERE id = ?', [parseInt(req.params.id)]);
    if (!target) return res.json({ success: false, error: 'Compte introuvable' });
    if (target.role === 'admin') return res.json({ success: false, error: 'Impossible de supprimer un compte admin' });
    await dbRun('DELETE FROM users WHERE id = ?', [target.id]);
    saveTasksToDisk(loadTasksFromDisk().filter(t => t.userId !== target.id));
    await cleanupUserData(target.id);
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.post('/api/auth/switch-back', async (req, res) => {
  if (!req.session?.adminId) return res.status(403).json({ error: 'Pas de compte admin d\'origine' });
  try {
    const admin = await dbGet('SELECT id, username, role FROM users WHERE id = ?', [req.session.adminId]);
    if (!admin) return res.json({ success: false, error: 'Compte admin introuvable' });
    req.session.userId = admin.id;
    req.session.username = admin.username;
    req.session.role = admin.role;
    delete req.session.adminId;
    res.json({ success: true, user: admin });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// ─── ROUTES BDD ───────────────────────────────────────────────────────────────
// ─── ROUTES SOLD ITEMS ────────────────────────────────────────────────────────
app.get('/api/sold', requireAdmin, async (req, res) => {
  try {
    const { card, limit=100 } = req.query;
    const sql = card
      ? 'SELECT * FROM sold_items WHERE card_name LIKE ? ORDER BY created_at DESC LIMIT ?'
      : 'SELECT * FROM sold_items ORDER BY created_at DESC LIMIT ?';
    const params = card ? [`%${card}%`, parseInt(limit)] : [parseInt(limit)];
    res.json({ success: true, data: await dbAll(sql, params) });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.get('/api/sold/stats/:name', requireAuth, async (req, res) => {
  try {
    const rows = await dbAll(
      'SELECT price, currency, sold_date, source FROM sold_items WHERE card_name LIKE ? ORDER BY created_at DESC',
      [`%${req.params.name}%`]
    );
    if (!rows.length) return res.json({ success: false, error: 'Aucune vente trouvée' });
    const s = computeStats(rows);
    res.json({ success: true, card: req.params.name, count: rows.length, stats: s, recent: rows.slice(0, 5) });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// GET /img/ebay?u=<url> → vignette eBay servie par PokéBot (les images en lien
// direct ne s'affichaient plus chez le user le 5 oct. 2026, alors que le serveur
// les récupère sans souci). Seul i.ebayimg.com est autorisé (pas un proxy ouvert),
// en petite taille (s-l140), gardées en mémoire.
// Sécurité (10 nov. 2026) : réservé aux visiteurs connectés, et cache borné à 24 Mo au total
// (avant : ouvert à tous, 2 000 images de 2 Mo possibles = de quoi saturer la mémoire du Pi).
const _ebayImgCache = new Map(); // url -> { type, data }
let _ebayImgBytes = 0;
const EBAY_IMG_CACHE_MAX_BYTES = 24 * 1024 * 1024;
app.get('/img/ebay', requireAuth, async (req, res) => {
  let url;
  try { url = new URL(String(req.query.u || '')); } catch { return res.status(400).end(); }
  if (url.protocol !== 'https:' || url.hostname !== 'i.ebayimg.com') return res.status(400).end();
  url.pathname = url.pathname.replace(/s-l\d+\./, 's-l140.');
  const key = url.toString();
  let hit = _ebayImgCache.get(key);
  if (!hit) {
    try {
      const r = await axios.get(key, { responseType: 'arraybuffer', timeout: 10000, maxRedirects: 0, maxContentLength: 2_000_000 });
      const type = String(r.headers['content-type'] || '');
      if (!type.startsWith('image/')) return res.status(502).end();
      hit = { type, data: Buffer.from(r.data) };
      if (!_ebayImgCache.has(key)) { _ebayImgCache.set(key, hit); _ebayImgBytes += hit.data.length; }
      while (_ebayImgCache.size > 2000 || (_ebayImgBytes > EBAY_IMG_CACHE_MAX_BYTES && _ebayImgCache.size > 1)) {
        const oldest = _ebayImgCache.keys().next().value;
        _ebayImgBytes -= _ebayImgCache.get(oldest).data.length;
        _ebayImgCache.delete(oldest);
      }
    } catch { return res.status(502).end(); }
  }
  res.set('Content-Type', hit.type).set('Cache-Control', 'private, max-age=86400').send(hit.data);
});

// GET /api/cote?name=&number=[&price=&title=] → cote 90 j (+ verdict si un prix est fourni)
// GET /api/card-image?name=&number= → redirige vers l'image officielle (TCGdex, petite taille)
app.get('/api/card-image', requireAuth, async (req, res) => {
  const name = typeof req.query.name === 'string' ? req.query.name.slice(0, 200) : '';
  const number = typeof req.query.number === 'string' ? req.query.number.slice(0, 30) : '';
  const url = name && number ? await getCardImageUrl(name, number, translateCardName(name)).catch(() => null) : null;
  if (!url) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=86400');
  res.redirect(req.query.size === 'high' ? url : url.replace(/\/high\.png$/, '/low.webp'));
});

app.get('/api/cote', requireAdmin, async (req, res) => {
  const { name, number, price, title } = req.query;
  if (!name || typeof name !== 'string' || name.length > 200) return res.status(400).json({ success: false, error: 'name requis' });
  try {
    const cote = await getCote(name, typeof number === 'string' ? number.slice(0, 30) : '');
    const p = parseFloat(price);
    res.json({ success: true, cote, verdict: p > 0 ? verdictFor(cote, p, String(title || name).slice(0, 300)) : null });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// GET /api/set-export/:setId → .zip de toute une série TCGdex (images HD + cartes.csv),
// bouton "Télécharger la série" du navigateur Cartes (voir set-export.js)
const { exportSetZip } = require('./set-export');
app.get('/api/set-export/:setId', requireAdmin, async (req, res) => {
  if (!/^[a-zA-Z0-9._-]{1,30}$/.test(req.params.setId)) return res.status(400).json({ error: 'setId invalide' });
  try {
    const r = await exportSetZip(req.params.setId, res);
    console.log(`📦 Export série ${req.params.setId} : ${r.images}/${r.cards} images`);
  } catch(e) {
    console.error('set-export:', e.message);
    if (!res.headersSent) res.status(502).json({ error: publicError(e) }); else res.end();
  }
});

// GET /api/cote/sales?name=&number= → ventes (90 j) derrière la cote, pour les vérifier
app.get('/api/cote/sales', requireAdmin, async (req, res) => {
  const name = typeof req.query.name === 'string' ? req.query.name.slice(0, 200) : '';
  const number = typeof req.query.number === 'string' ? req.query.number.slice(0, 30) : '';
  if (!name) return res.status(400).json({ success: false, error: 'name requis' });
  try {
    const rows = await dbAll(`SELECT id, card_name, card_number, title, price, sold_date, created_at, link, img, source, excluded, condition, offer
                              FROM sold_items WHERE created_at > datetime('now', '-200 days')`);
    const since = Date.now() - 90 * 86400000;
    const sales = (await coteRowsFor(rows, name, number)).rows
      .map(r => ({ ...r, at: parseSoldDate(r.sold_date, r.created_at) }))
      .filter(r => r.at && r.at > since)
      .sort((a, b) => b.at - a.at);
    res.json({ success: true, sales });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// GET /api/cote/history?name=&number= → évolution de la cote d'une carte, suivie ou non
// (courbe de l'Analyse, du Suivi des prix et de l'Historique de ventes), sur 1 an
app.get('/api/cote/history', requireAdmin, async (req, res) => {
  const name = typeof req.query.name === 'string' ? req.query.name.slice(0, 200) : '';
  const number = typeof req.query.number === 'string' ? req.query.number.slice(0, 30) : '';
  if (!name) return res.status(400).json({ success: false, error: 'name requis' });
  try {
    const rows = await dbAll(`SELECT card_name, card_number, title, price, sold_date, created_at, source, condition, manual, link, variant, offer FROM sold_items
                              WHERE created_at > datetime('now', '-365 days') AND (excluded IS NULL OR excluded = 0)`);
    const { rows: mine, lang } = await coteRowsFor(rows, name, number);
    // Carte imprimée en holo ET en non holo : courbe « Non holo » séparée (TCGdex, en cache)
    const opts = number ? { nonHolo: (await coteOptsFor(name, number)).nonHolo } : {};
    res.json({ success: true, lang, ...coteHistory(mine, name, number, Date.now(), opts) });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// ─── ONGLET « COTES » (28 oct. 2026) ──────────────────────────────────────────
// Prix de chaque carte du catalogue sans lancer d'analyse (demande du user) : la cote est
// lue dans l'historique de ventes déjà en base, aucune recherche eBay ni Vinted. Les annonces
// actives eBay/Vinted et la comparaison CardMarket restent réservées à l'Analyse.
// Une série à la fois (catalogue TCGdex FR des séries automatiques) ; les ventes sont lues
// une fois puis rangées par numéro (5 min), pour ne pas comparer chaque carte à toute la base.
const pricesNumKey = n => String(n || '').toLowerCase().split('/')[0].trim().replace(/^0+(?=\d)/, '');
let _pricesRows = null;        // { at, rows, byNum }
const _pricesSetCache = new Map(); // set_id → { at, data }
// Une vente retirée/remise/incluse à la main : l'onglet Cotes doit en tenir compte tout de suite
let _historyCountsCache = null; // /api/history-cards : comptes groupés (60 s), voir plus bas
function invalidatePricesCache(cardNumber) {
  _pricesRows = null; _pricesSetCache.clear(); _historyCountsCache = null;
  if (typeof _suspectsCache !== 'undefined') _suspectsCache = null;
  // Cotes calculées d'avance : la carte touchée est recalculée ; sans carte connue, calcul complet
  if (cardNumber !== undefined) markCardCotesDirty(cardNumber);
  else _cardCotesFullNeeded = true;
}
// Catalogue complet (20 000 cartes) pour la recherche de l'onglet Cotes : gardé 60 s avec
// les noms déjà normalisés (avant : relu et normalisé à chaque frappe). Vidé après une mise
// à jour du catalogue (refreshSeriesCatalog).
let _pricesCatalog = null; // { at, rows: [{ ...carte, norm }] }
async function pricesCatalog() {
  if (_pricesCatalog && Date.now() - _pricesCatalog.at < 60_000) return _pricesCatalog.rows;
  const rows = await dbAll(`SELECT card_name, card_number, set_id, set_name, release_date FROM auto_series_cards ORDER BY release_date DESC`);
  for (const r of rows) r.norm = normalizeForMatch(r.card_name);
  _pricesCatalog = { at: Date.now(), rows };
  return rows;
}
// Laisse passer les autres requêtes entre deux calculs de cote (fil principal non bloqué)
const yieldLoop = () => new Promise(r => setImmediate(r));
async function pricesSoldRows() {
  if (_pricesRows && Date.now() - _pricesRows.at < 5 * 60_000) return _pricesRows;
  const rows = await loadSoldRowsForCote();
  const byNum = new Map();
  for (const r of rows) { const k = pricesNumKey(r.card_number); (byNum.get(k) || byNum.set(k, []).get(k)).push(r); }
  _pricesRows = { at: Date.now(), rows, byNum };
  return _pricesRows;
}
const pricesSeg = s => s?.estimate ? {
  median: s.estimate.median, min: s.estimate.min, max: s.estimate.max, count: s.estimate.count,
  days: s.estimate.days, confidence: s.estimate.confidence?.level || null, trend7: s.trend7, trend30: s.trend30,
  lastAt: s.estimate.lastAt || null, offers: s.estimate.offers || 0,
} : null;
// ── ESTIMATION INDICATIVE PAR LES ANNONCES (22 nov. 2026, choix du user) ─────────────────────
// Moins de 5 ventes : pas de cote fiable. Les annonces eBay en ligne déjà suivies (achats immédiats,
// ~260 000) donnent un ordre de grandeur : prix médian des annonces × un coefficient par tranche de
// prix, appris chaque nuit sur toutes les ventes eBay des 90 derniers jours (vente / prix médian des
// annonces de la carte, ~0,5). Mesuré le 22/11 (bilan de précision, cartes sans aucune vente) : écart
// médian 49 %, 23 % des ventes à moins de 25 % ; à comparer à 42 % pour une cote sur 1 à 4 ventes et
// 25-31 % pour une cote sur ≥ 5 ventes. Un ordre de grandeur, pas une cote.
// Affichée à part (« indicatif »), jamais à la place d'une cote sur ventes. Mélanger ventes et
// annonces (cote mixte) a été essayé : pas plus juste que les ventes seules, abandonné.
const ASK_MIN_LISTINGS = 3;
const ASK_BANDS = [1, 2, 5, 10, 20, 50, 100];   // bornes des tranches (€, prix médian des annonces)
const ASK_DEFAULT_RATIO = 0.7;
let _askStats = { at: 0, map: new Map(), ratio: ASK_DEFAULT_RATIO, bands: null, calibrated: 0 };
const askKey = (name, number) => `${firstNameWord(name)}|${String(number || '').toLowerCase().split('/').map(x => x.trim().replace(/^0+(?=\d)/, '')).join('/')}`;
const askBand = x => { const i = ASK_BANDS.findIndex(b => x < b); return i < 0 ? ASK_BANDS.length : i; };
const ASK_STATS_FILE = path.join(__dirname, 'ask-stats.json');
try { const j = JSON.parse(fs.readFileSync(ASK_STATS_FILE, 'utf8')); _askStats = { ..._askStats, ratio: j.ratio || ASK_DEFAULT_RATIO, bands: j.bands || null, calibrated: j.calibrated || 0 }; } catch {}
async function refreshAskStats() {
  const t0 = Date.now();
  // 9 déc. 2026 : lecture par paquets de 3 000 avec le titre, pour écarter les gradées, les lots et
  // les accessoires (« Pochette 3x3 9-Sections Insert » à 17 €, « Gem Mint 10 » à 370 € faisaient
  // le prix indicatif d'Électhor ex). Avant : une ligne par carte avec tous les prix, sans titre.
  const map = new Map();
  for (let last = 0; ;) {
    const rows = await dbBgAll(`SELECT rowid AS rid, card_name, card_number, title, price FROM tracked_listings
                                WHERE rowid > ? AND +source = 'ebay' AND +status = 'active' AND end_time IS NULL AND +price > 0
                                ORDER BY rowid LIMIT 3000`, [last]);
    if (!rows.length) break;
    for (const r of rows) {
      const t = r.title || '';
      if (detectGrade(t) || !isUsableSale(t) || OVERSIZE_RE.test(t)) continue;
      const k = askKey(r.card_name, r.card_number);
      const prev = map.get(k);
      if (prev) prev.push(r.price); else map.set(k, [r.price]);
    }
    last = rows[rows.length - 1].rid;
    await new Promise(res => setTimeout(res, 20));
  }
  const stats = new Map();
  for (const [k, ps] of map) {
    if (ps.length < ASK_MIN_LISTINGS) continue;
    ps.sort((a, b) => a - b);
    stats.set(k, { med: ps[Math.floor((ps.length - 1) / 2)], n: ps.length });
  }
  await yieldLoop();
  // Calibrage sur les ventes eBay des 90 derniers jours (prix vendeur, version normale)
  const data = await pricesSoldRows();
  const since = Date.now() - 90 * 86400000;
  const ratios = Array.from({ length: ASK_BANDS.length + 1 }, () => []);
  let k = 0;
  for (const r of data.rows) {
    if (!/^ebay/.test(r.source || '') || !(r.price > 0) || !isUsableSale(r.title) || detectGrade(r.title) || variantOf(r.title) !== 'Normale') continue;
    if (++k % 500 === 0) await yieldLoop();
    const t = parseSoldDate(r.sold_date, r.created_at);
    if (!t || t < since) continue;
    const a = stats.get(askKey(r.card_name, r.card_number));
    if (a) ratios[askBand(a.med)].push(require('./cote').sellerPrice(r.price, r.source) / a.med);
  }
  const med = xs => { const s = [...xs].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const all = ratios.flat();
  const ratio = all.length >= 30 ? med(all) : ASK_DEFAULT_RATIO;
  const bands = ratios.map(r => r.length >= 30 ? Math.round(med(r) * 100) / 100 : null);
  _askStats = { at: Date.now(), map: stats, ratio, bands, calibrated: all.length };
  fs.writeFile(ASK_STATS_FILE, JSON.stringify({ at: _askStats.at, ratio, bands, calibrated: all.length }), () => {});
  console.log(`📐 Annonces en ligne : ${stats.size} cartes avec ≥ ${ASK_MIN_LISTINGS} annonces, coefficient vente/annonce ${ratio.toFixed(2)}`
    + ` (${all.length} ventes de calibrage, par tranche : ${bands.map(b => b ?? '—').join(' / ')}) en ${Math.round((Date.now() - t0) / 1000)} s`);
}
setTimeout(() => { refreshAskStats().catch(e => console.error('statistiques annonces:', e.message));
  setInterval(() => refreshAskStats().catch(e => console.error('statistiques annonces:', e.message)), 24 * 3600000); }, 10 * 60000);
function indicativeFor(name, number) {
  const a = _askStats.map.get(askKey(name, number));
  if (!a) return null;
  const k = _askStats.bands?.[askBand(a.med)] || _askStats.ratio || ASK_DEFAULT_RATIO;
  return { value: Math.round(a.med * k * 100) / 100, asks: a.n, askMedian: a.med };
}
// Cartes du catalogue imprimées en holo ET en non holo au même numéro (22 nov. 2026) : liste
// demandée à TCGdex (un filtre = ~500 candidates, puis leur fiche une par une toutes les 2 s,
// une fois par semaine) et gardée dans non-holo-cards.json. Clés « set_id|numéro du catalogue ».
const NON_HOLO_FILE = path.join(__dirname, 'non-holo-cards.json');
let _nonHoloCatalog = { at: 0, keys: new Set() };
try { const j = JSON.parse(fs.readFileSync(NON_HOLO_FILE, 'utf8')); _nonHoloCatalog = { at: j.at || 0, keys: new Set(j.keys || []) }; } catch {}
let _nonHoloBusy = false;
async function refreshNonHoloCatalog() {
  if (_nonHoloBusy) return;
  _nonHoloBusy = true;
  try {
    const t0 = Date.now();
    const list = (await axios.get('https://api.tcgdex.net/v2/fr/cards', { params: { 'variants.holo': true, 'variants.normal': true }, timeout: 30000 })).data;
    if (!Array.isArray(list) || !list.length) return;
    const keys = [];
    let read = 0;
    for (const brief of list) {
      await new Promise(r => setTimeout(r, 2000));
      const card = (await axios.get(`https://api.tcgdex.net/v2/fr/cards/${encodeURIComponent(brief.id)}`, { timeout: 10000 }).catch(() => ({ data: null }))).data;
      if (!card?.set?.id) continue;
      read++;
      const d = card.variants_detailed || [];
      const plain = t => d.some(v => v.type === t && !v.foil && !v.stamp?.length);
      if (d.length && !(plain('Holo') && plain('Normal'))) continue; // holo spécial (tinsel, cosmos…) : pas une vraie version holo
      let lid = String(card.localId || ''); try { lid = decodeURIComponent(lid); } catch {}
      keys.push(`${card.set.id}|${catalogCardNumber(card.set.id, card.set.name, lid, card.set.cardCount?.official)}`.toLowerCase());
    }
    if (read < list.length * 0.8) { console.error(`cartes holo + non holo : seulement ${read}/${list.length} fiches lues, liste gardée`); return; }
    _nonHoloCatalog = { at: Date.now(), keys: new Set(keys) };
    fs.writeFile(NON_HOLO_FILE, JSON.stringify({ at: _nonHoloCatalog.at, keys }), () => {});
    _pricesSetCache.clear();
    console.log(`🃏 Cartes holo + non holo : ${keys.length} (sur ${list.length} candidates TCGdex) en ${Math.round((Date.now() - t0) / 60000)} min`);
  } finally { _nonHoloBusy = false; }
}
setTimeout(() => {
  const due = () => Date.now() - _nonHoloCatalog.at > 7 * 86400000;
  if (due()) refreshNonHoloCatalog().catch(e => console.error('cartes holo + non holo:', e.message));
  setInterval(() => { if (due()) refreshNonHoloCatalog().catch(e => console.error('cartes holo + non holo:', e.message)); }, 24 * 3600000);
}, 12 * 60000);
// Cartes imprimées SEULEMENT en holo (9 déc. 2026) : une vente « non holo » de ces cartes est une
// erreur d'impression (Sulfura 146/165 de 151 « NON HOLO » vendue 39,98 € alors que la carte vaut
// ~2 €), comptée à part comme pour les cartes holo + non holo. Liste TCGdex en UNE requête (champs
// id + localId), relue chaque semaine, gardée dans holo-only-cards.json. Clés « set_id|numéro ».
const HOLO_ONLY_FILE = path.join(__dirname, 'holo-only-cards.json');
const holoOnlyKey = (setId, num) => `${String(setId || '').toLowerCase()}|${String(num || '').split('/')[0].trim()
  .replace(/^(svp|mep)(?=\d)/i, '').replace(/^0+(?=\d)/, '').toLowerCase()}`;
let _holoOnly = { at: 0, keys: new Set() };
try { const j = JSON.parse(fs.readFileSync(HOLO_ONLY_FILE, 'utf8')); _holoOnly = { at: j.at || 0, keys: new Set(j.keys || []) }; } catch {}
async function refreshHoloOnlyCatalog() {
  const list = (await axios.get('https://api.tcgdex.net/v2/fr/cards', { params: { 'variants.holo': true, 'variants.normal': false }, timeout: 60000 })).data;
  if (!Array.isArray(list) || list.length < 1000) return; // réponse incomplète : liste gardée
  const keys = [];
  for (const b of list) {
    const raw = String(b.localId || '');
    if (!raw || !String(b.id || '').endsWith('-' + raw)) continue;
    let lid = raw; try { lid = decodeURIComponent(raw); } catch {}
    keys.push(holoOnlyKey(b.id.slice(0, b.id.length - raw.length - 1), lid));
  }
  _holoOnly = { at: Date.now(), keys: new Set(keys) };
  fs.writeFile(HOLO_ONLY_FILE, JSON.stringify({ at: _holoOnly.at, keys }), () => {});
  _pricesSetCache.clear();
  console.log(`🃏 Cartes seulement en holo : ${keys.length}`);
}
setTimeout(() => {
  const due = () => Date.now() - _holoOnly.at > 7 * 86400000;
  const run = () => { if (due()) refreshHoloOnlyCatalog().catch(e => console.error('cartes seulement en holo:', e.message)); };
  run(); setInterval(run, 24 * 3600000);
}, 13 * 60000);
const isNonHoloCatalogCard = (setId, number) => _nonHoloCatalog.keys.has(`${setId}|${number}`.toLowerCase())
  || _holoOnly.keys.has(holoOnlyKey(setId, number));
// Garde-fou (9 déc. 2026) : cote sur 1 ou 2 ventes plus de 3 fois au-dessus ou en dessous du prix
// des annonces eBay en ligne (au moins 5) : presque toujours une vente d'une autre carte, version
// ou d'un lot. La cote n'est pas changée, mais elle est signalée « à vérifier » et l'ordre de
// grandeur des annonces la remplace pour les tris, le calculateur de lot et les totaux.
const DOUBT_MAX_SALES = 2, DOUBT_RATIO = 3;
function coteDoubt(price, ind) {
  if (!price || !(price.median > 0) || price.count > DOUBT_MAX_SALES) return null;
  if (!ind || ind.asks < 5 || !(ind.askMedian > 0)) return null;
  const r = price.median / ind.askMedian;
  return r > DOUBT_RATIO || r < 1 / DOUBT_RATIO ? { ratio: Math.round(r * 100) / 100, askMedian: ind.askMedian, asks: ind.asks } : null;
}
async function pricesForCards(cards) {
  const data = await pricesSoldRows();
  const out = [];
  for (const c of cards) {
    await yieldLoop();
    const num = c.card_number || '';
    // Réimpression : ses ventes peuvent être rangées sous le numéro d'origine → toute la base
    const subset = num && !reprintEntryFor(c.card_name, num) ? (data.byNum.get(pricesNumKey(num)) || []) : data.rows;
    // Carte du catalogue TCGdex FR : elle existe en français, pas besoin de demander à TCGdex
    const { rows: mine } = subset.length ? await coteRowsFor(subset, c.card_name, num, { french: true }) : { rows: [] };
    const holoSplit = isNonHoloCatalogCard(c.set_id, num);
    const cote = computeCote(mine, c.card_name, num, Date.now(), { nonHolo: holoSplit });
    const variants = {}, graded = {};
    for (const [seg, st] of Object.entries(cote.graded)) {
      const p = pricesSeg(st);
      if (!p) continue;
      if (VARIANT_CHOICES.includes(seg) || seg === 'Abîmées') variants[seg] = p; else graded[seg] = p;
    }
    const price = pricesSeg(cote.raw);
    const indicative = indicativeFor(c.card_name, num);
    const doubt = coteDoubt(price, indicative);
    out.push({ name: c.card_name, number: num, setId: c.set_id, setName: c.set_name, price, variants, graded, indicative, ...(holoSplit ? { holoSplit } : {}), ...(doubt ? { doubt } : {}) });
  }
  return out;
}

// ── COTES CALCULÉES D'AVANCE (5 déc. 2026) ────────────────────────────────────────────────────
// La cote de chaque carte du catalogue (~20 000) est calculée chaque nuit (~5h, 30 min après le
// redémarrage de 4h30) et gardée dans la table card_cotes, puis recalculée carte par carte à chaque
// vente enregistrée, retirée ou incluse. Même calcul que l'onglet Cotes (pricesForCards) : les
// valeurs sont identiques, seul le moment du calcul change. L'estimation indicative (annonces)
// n'est pas stockée : elle est relue à l'affichage (indicativeFor, en mémoire).
// Sert à l'onglet Cotes (instantané), aux Objectifs (coût pour compléter), aux bonnes affaires,
// aux cotes à vérifier, à la page Marché et aux alertes Vinted reliées à la cote.
db.run(`CREATE TABLE IF NOT EXISTS card_cotes (
  card_key TEXT PRIMARY KEY,
  set_id TEXT NOT NULL,
  num_key TEXT,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
)`, () => db.run('CREATE INDEX IF NOT EXISTS idx_card_cotes_set ON card_cotes(set_id)', () =>
          db.run('CREATE INDEX IF NOT EXISTS idx_card_cotes_num ON card_cotes(num_key)', () => {})));
const CARD_COTES_MAX_AGE_MS = 30 * 3600000;     // au-delà, la table n'est plus utilisée (calcul en direct)
let _cardCotesFullAt = 0;                        // fin du dernier calcul complet
let _cardCotesBusy = false;
let _cardCotesFullNeeded = false;               // changement en masse : calcul complet sous 1 min
const _cardCotesDirty = new Set();               // num_key des cartes à recalculer (ventes du jour)
const cardCoteKey = c => `${c.set_id}|${String(c.card_number || '').toLowerCase()}|${normName(c.card_name)}`;
const stripIndicative = ({ indicative, ...rest }) => rest;
// Réimpressions : leurs ventes peuvent être rangées sous le numéro d'origine. Numéro d'origine → cartes.
function reprintCardsForNumKey(k) {
  const out = [];
  for (const e of (typeof REPRINTS !== 'undefined' ? REPRINTS : [])) {
    if (pricesNumKey(e.number) === k || (e.originals || []).some(o => pricesNumKey(o) === k)) out.push(e);
  }
  return out;
}
async function writeCardCotes(cards) {
  const computed = await pricesForCards(cards);
  const now = Date.now();
  await withDbTransaction(async () => {
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      await dbRun('INSERT OR REPLACE INTO card_cotes (card_key, set_id, num_key, data, updated_at) VALUES (?,?,?,?,?)',
        [cardCoteKey(c), c.set_id, pricesNumKey(c.card_number), JSON.stringify(stripIndicative(computed[i])), now]);
    }
  });
  return computed.length;
}
async function refreshAllCardCotes() {
  if (_cardCotesBusy) return;
  _cardCotesBusy = true;
  const t0 = Date.now();
  try {
    _cardCotesDirty.clear();
    const sets = await dbAll('SELECT DISTINCT set_id FROM auto_series_cards');
    let n = 0;
    for (const { set_id } of sets) {
      const cards = await dbAll('SELECT card_name, card_number, set_id, set_name FROM auto_series_cards WHERE set_id = ?', [set_id]);
      n += await writeCardCotes(cards);
      await new Promise(r => setTimeout(r, 200));   // le Pi garde la main pour le reste
    }
    // Cartes sorties du catalogue : retirées de la table
    await dbRun('DELETE FROM card_cotes WHERE updated_at < ?', [t0]);
    _cardCotesFullAt = Date.now(); _allCotesCache = null; // cotes neuves : relues au prochain besoin
    setTimeout(() => refreshEbayDeals(), 60000);   // bonnes affaires eBay sur les cotes du jour
    setTimeout(() => refreshCoteWatches().catch(e => console.error('alertes Vinted / cote:', e.message)), 90000);
    setTimeout(() => refreshMarket().catch(e => console.error('marché:', e.message)), 150000); // page Marché prête d'avance
    if (_goalsSummary) _goalsSummary.at = 0;
    setTimeout(() => sendMarketAlerts().catch(e => console.error('alertes de variation:', e.message)), 120000);
    console.log(`🧮 Cotes calculées d'avance : ${n} cartes, ${sets.length} séries, en ${Math.round((Date.now() - t0) / 1000)} s`);
  } finally { _cardCotesBusy = false; }
}
// Recalcul des seules cartes touchées par une vente (toutes les 30 s, par lot)
async function refreshDirtyCardCotes() {
  if (_cardCotesBusy || !_cardCotesDirty.size) return;
  _cardCotesBusy = true;
  try {
    const keys = [..._cardCotesDirty]; _cardCotesDirty.clear();
    const seen = new Set(), cards = [];
    for (const k of keys) {
      const rows = await dbAll(`SELECT card_name, card_number, set_id, set_name FROM auto_series_cards
                                WHERE lower(ltrim(trim(substr(card_number, 1, instr(card_number || '/', '/') - 1)), '0')) = ?`, [k]);
      for (const e of reprintCardsForNumKey(k)) {
        const r = await dbGet('SELECT card_name, card_number, set_id, set_name FROM auto_series_cards WHERE set_id = ? AND card_number = ?', [e.set, e.number]);
        if (r) rows.push(r);
      }
      for (const r of rows) { const ck = cardCoteKey(r); if (!seen.has(ck)) { seen.add(ck); cards.push(r); } }
    }
    if (cards.length) await writeCardCotes(cards);
  } catch (e) { console.error('cotes calculées (recalcul):', e.message); }
  finally { _cardCotesBusy = false; }
}
function markCardCotesDirty(cardNumber) {
  const k = pricesNumKey(cardNumber);
  if (k) _cardCotesDirty.add(k);
}
// Table utilisable : calcul complet de moins de 30 h (sinon on recalcule en direct, comme avant)
const cardCotesFresh = () => Date.now() - _cardCotesFullAt < CARD_COTES_MAX_AGE_MS;
// Cotes de la table pour une liste de cartes du catalogue (+ indicatif relu en mémoire).
// Carte absente de la table (catalogue mis à jour depuis) : calculée en direct.
async function cardCotesFor(cards) {
  if (!cards.length) return [];
  const out = new Array(cards.length);
  const missing = [];
  const keys = cards.map(cardCoteKey);
  const map = new Map();
  if (cardCotesFresh()) {
    for (let i = 0; i < keys.length; i += 400) {
      const part = keys.slice(i, i + 400);
      const rows = await dbAll(`SELECT card_key, data FROM card_cotes WHERE card_key IN (${part.map(() => '?').join(',')})`, part);
      for (const r of rows) map.set(r.card_key, r.data);
    }
  }
  cards.forEach((c, i) => {
    const d = map.get(keys[i]);
    if (d) {
      const k = JSON.parse(d), indicative = indicativeFor(c.card_name, c.card_number || '');
      const doubt = coteDoubt(k.price, indicative);
      out[i] = { ...k, indicative, doubt: doubt || undefined };
    }
    else missing.push(i);
  });
  if (missing.length) {
    const live = await pricesForCards(missing.map(i => cards[i]));
    missing.forEach((i, j) => { out[i] = live[j]; });
  }
  return out;
}
// Toute la table (cotes à vérifier, bonnes affaires, marché) : [{ card, data }]
// 9 déc. 2026 : lue sur la connexion de fond (la connexion principale reste libre pour les pages :
// Objectifs et Stock restaient sur « Chargement… » pendant les gros calculs), découpée en paquets,
// et gardée 5 min : Cotes à vérifier, Sous la cote et Marché la relisaient chacun en entier.
let _allCotesCache = null, _allCotesPending = null;
async function allCardCotes() {
  if (_allCotesCache && Date.now() - _allCotesCache.at < 5 * 60_000) return _allCotesCache.list;
  if (_allCotesPending) return _allCotesPending;
  _allCotesPending = (async () => {
    const rows = await dbBgAll(`SELECT data FROM card_cotes`);
    const list = new Array(rows.length);
    for (let i = 0; i < rows.length; i++) {
      if (i % 500 === 0) await yieldLoop();
      list[i] = JSON.parse(rows[i].data);
    }
    _allCotesCache = { at: Date.now(), list };
    return list;
  })().finally(() => { _allCotesPending = null; });
  return _allCotesPending;
}
setTimeout(async () => {
  // Après un redémarrage (4h30) : la table de la veille reste valable ; calcul complet ~30 min après
  const last = await dbGet('SELECT MIN(updated_at) AS oldest, COUNT(*) AS n FROM card_cotes').catch(() => null);
  if (last?.n) _cardCotesFullAt = last.oldest;
  // Table vide (premier démarrage) : calcul complet après 3 min, sinon le site recalcule tout en direct
  setTimeout(() => refreshAllCardCotes().catch(e => console.error('cotes calculées:', e.message)), (last?.n ? 30 : 3) * 60000);
  setInterval(() => refreshAllCardCotes().catch(e => console.error('cotes calculées:', e.message)), 24 * 3600000);
  setInterval(() => {
    if (_cardCotesFullNeeded && !_cardCotesBusy) { _cardCotesFullNeeded = false; refreshAllCardCotes().catch(e => console.error('cotes calculées:', e.message)); }
    else refreshDirtyCardCotes();
  }, 30000);
}, 5000);
// GET /api/prices/sets → séries du catalogue (plus récentes d'abord)
let _setCoverage = null;
const SET_NAME_FIXES = { 'Tempète Plasma': 'Tempête Plasma', 'Dragons Éxaltés': 'Dragons Exaltés', 'Rivaux Émergeants': 'Rivaux Émergents',
  'Duels au Sommets': 'Duels au Sommet', 'Majesté Des Dragons': 'Majesté des Dragons' };
app.get('/api/prices/sets', requireAdmin, async (req, res) => {
  try {
    const sets = await dbAll(`SELECT set_id AS id, set_name AS name, release_date AS releaseDate, COUNT(*) AS cards
                              FROM auto_series_cards GROUP BY set_id ORDER BY release_date DESC, set_name`);
    // Coquilles du catalogue TCGdex corrigées à l'affichage seulement (les recherches gardent le nom d'origine)
    for (const st of sets) st.name = SET_NAME_FIXES[st.name] || st.name;
    // Couverture (9 déc. 2026) : nombre de cartes de chaque série avec une cote sur ventes (cotes calculées
    // d'avance), gardé 10 min
    if (!_setCoverage || Date.now() - _setCoverage.at > 10 * 60_000) {
      // 9 déc. 2026 : même chiffre que la barre de la série (« 59/207 » dans la liste contre « 51 / 207 »
      // dans la barre) : les cotes « à vérifier » ne comptent plus comme cotées.
      const rows = await dbAll(`SELECT set_id, json_extract(data, '$.name') AS name, json_extract(data, '$.number') AS number,
                                json_extract(data, '$.price.median') AS median, json_extract(data, '$.price.count') AS count
                                FROM card_cotes WHERE json_extract(data, '$.price') IS NOT NULL`).catch(() => []);
      const map = new Map();
      for (const r of rows) {
        if (coteDoubt({ median: r.median, count: r.count }, indicativeFor(r.name, r.number))) continue;
        map.set(r.set_id, (map.get(r.set_id) || 0) + 1);
      }
      _setCoverage = { at: Date.now(), map };
    }
    for (const st of sets) st.priced = _setCoverage.map.size ? (_setCoverage.map.get(st.id) ?? 0) : null;
    res.json({ success: true, sets });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// GET /api/prices/set/:setId → cote de chaque carte de la série (cache 10 min)
app.get('/api/prices/set/:setId', requireAdmin, async (req, res) => {
  const setId = String(req.params.setId || '');
  if (!/^[a-zA-Z0-9._-]{1,30}$/.test(setId)) return res.status(400).json({ success: false, error: 'série invalide' });
  try {
    const hit = _pricesSetCache.get(setId);
    if (hit && Date.now() - hit.at < 10 * 60_000) return res.json(hit.data);
    const cards = await dbAll(`SELECT card_name, card_number, set_id, set_name FROM auto_series_cards WHERE set_id = ?`, [setId]);
    const data = { success: true, setId, at: Date.now(), cards: await cardCotesFor(cards) };
    _pricesSetCache.set(setId, { at: Date.now(), data });
    if (_pricesSetCache.size > 30) _pricesSetCache.delete(_pricesSetCache.keys().next().value);
    res.json(data);
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// GET /api/prices/card?set=&number= → cote d'une carte du catalogue (fiche carte ouverte de partout)
app.get('/api/prices/card', requireAdmin, async (req, res) => {
  const set = String(req.query.set || '').slice(0, 30), number = String(req.query.number || '').slice(0, 30);
  const name = String(req.query.name || '').slice(0, 200);
  try {
    let card = set ? await dbGet('SELECT card_name, card_number, set_id, set_name FROM auto_series_cards WHERE set_id = ? AND card_number = ?', [set, number]) : null;
    // Sans série : 1re carte du catalogue au même numéro et au même nom
    if (!card && name) {
      const k = pricesNumKey(number);
      const rows = await dbAll(`SELECT card_name, card_number, set_id, set_name FROM auto_series_cards
                                WHERE lower(ltrim(trim(substr(card_number, 1, instr(card_number || '/', '/') - 1)), '0')) = ?`, [k]);
      card = rows.find(r => sameCard(r.card_name, r.card_number, name, number)) || null;
    }
    if (!card) return res.json({ success: false, error: 'Carte absente du catalogue' });
    // live=1 : recalcul immédiat (après Retirer / Remettre une vente dans la fiche)
    res.json({ success: true, card: (req.query.live ? await pricesForCards([card]) : await cardCotesFor([card]))[0] });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// GET /api/prices/liquidity?name=&number= → fiche carte (C2) : ventes par mois et délai moyen entre
// la mise en ligne d'une annonce suivie et sa vente (tracked_listings, déjà en base)
app.get('/api/prices/liquidity', requireAdmin, async (req, res) => {
  const name = String(req.query.name || '').slice(0, 200), number = String(req.query.number || '').slice(0, 30);
  if (!name) return res.json({ success: false, error: 'name requis' });
  try {
    const data = await pricesSoldRows();
    const subset = number ? (data.byNum.get(pricesNumKey(number)) || []) : [];
    const { rows } = subset.length ? await coteRowsFor(subset, name, number, { french: true }) : { rows: [] };
    const now = Date.now();
    const ats = rows.map(r => parseSoldDate(r.sold_date, r.created_at)).filter(Boolean);
    const k = pricesNumKey(number);
    const sold = k ? (await dbAll(`SELECT card_name, card_number, title, first_seen, sold_at FROM tracked_listings
                                  WHERE +status = 'sold' AND sold_at > ? AND first_seen > 0
                                  AND lower(ltrim(trim(substr(card_number, 1, instr(card_number || '/', '/') - 1)), '0')) = ?`, [now - 180 * 86400000, k]))
      .filter(r => sameCard(r.card_name, r.card_number, name, number, r.title) && !detectGrade(r.title || '')) : [];
    // Annonce déjà en ligne au premier passage du Pi : le délai réel est plus long (minimum)
    const days = sold.map(r => (r.sold_at - r.first_seen) / 86400000).filter(d => d >= 0).sort((a, b) => a - b);
    res.json({ success: true,
      sales30: ats.filter(t => t > now - 30 * 86400000).length, sales90: ats.filter(t => t > now - 90 * 86400000).length,
      sellDays: days.length ? Math.round(days[Math.floor((days.length - 1) / 2)] * 10) / 10 : null, sellDaysCount: days.length });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// ── COTES À VÉRIFIER (5 déc. 2026) ──────────────────────────────────────────────────────────
// Cartes dont la cote sur ventes est très loin du prix des annonces eBay en ligne (plus de 3 fois
// plus haut ou plus bas, au moins 5 annonces) : souvent une vente rattachée à la mauvaise carte
// (autre série, autre variante, lot). Rien n'est changé automatiquement : la liste mène à la fiche
// de la carte, où chaque vente peut être retirée ou remise. Lu dans les cotes calculées d'avance.
const SUSPECT_RATIO = 3;
let _suspectsCache = null; // { at, list }
app.get('/api/cote/suspects', requireAdmin, async (req, res) => {
  try {
    if (_suspectsCache && Date.now() - _suspectsCache.at < 10 * 60_000 && !req.query.force) return res.json({ success: true, ..._suspectsCache });
    if (!cardCotesFresh()) return res.json({ success: true, at: null, list: [], pending: true });
    const list = [];
    for (const c of await allCardCotes()) {
      if (!c.price || !(c.price.median > 0)) continue;
      const ind = indicativeFor(c.name, c.number);
      if (!ind || ind.asks < 5 || !(ind.askMedian > 0)) continue;
      const r = c.price.median / ind.askMedian;
      if (r > SUSPECT_RATIO || r < 1 / SUSPECT_RATIO) list.push({ ...c, indicative: ind, ratio: Math.round(r * 100) / 100 });
    }
    // Les plus gros écarts sur les cartes les plus chères d'abord
    list.sort((a, b) => Math.max(b.price.median, b.indicative.askMedian) * Math.abs(Math.log(b.ratio))
                      - Math.max(a.price.median, a.indicative.askMedian) * Math.abs(Math.log(a.ratio)));
    _suspectsCache = { at: Date.now(), list: list.slice(0, 300), total: list.length };
    res.json({ success: true, ..._suspectsCache });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// GET /api/prices/search?q= → cartes de toutes les séries dont le nom contient q (120 max)
app.get('/api/prices/search', requireAdmin, async (req, res) => {
  const q = normalizeForMatch(typeof req.query.q === 'string' ? req.query.q.slice(0, 60) : '');
  if (q.length < 2) return res.json({ success: true, cards: [] });
  try {
    const cards = (await pricesCatalog()).filter(c => c.norm.includes(q)).slice(0, 120)
      .map(({ norm, ...c }) => c);
    res.json({ success: true, cards: await cardCotesFor(cards), more: cards.length === 120 });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// ── BILAN DE PRÉCISION (22 nov. 2026) ──────────────────────────────────────────────────────
// Chaque nuit : pour chaque vente (version normale) des 7 derniers jours, la cote telle qu'elle
// était la veille de cette vente, comparée au prix obtenu. Écart médian et part à moins de 25 %,
// par niveau de confiance, + l'estimation indicative pour les cartes sans cote. precision.json.
const PRECISION_FILE = path.join(__dirname, 'precision.json');
async function computePrecision() {
  const data = await pricesSoldRows();
  const since = Date.now() - 7 * 86400000;
  const recent = data.rows.filter(r => { const t = parseSoldDate(r.sold_date, r.created_at); return t && t > since; });
  const groups = { haute: [], moyenne: [], faible: [], peu: [], indicatif: [] };
  let checked = 0;
  for (const r of recent) {
    if (!(r.price > 0) || !isUsableSale(r.title) || detectGrade(r.title) || variantOf(r.title) !== 'Normale') continue;
    await yieldLoop();
    const at = parseSoldDate(r.sold_date, r.created_at);
    const num = r.card_number || '';
    const subset = data.byNum.get(pricesNumKey(num)) || [];
    const { rows: mine } = await coteRowsFor(subset, r.card_name, num, { french: true });
    const est = estimateBefore(mine, r.card_name, num, at);
    const sold = require('./cote').sellerPrice(r.price, r.source || '');
    const err = x => Math.abs(x - sold) / sold;
    checked++;
    const ind = indicativeFor(r.card_name, num);
    if (est && est.count >= 5) groups[est.confidence?.level || 'faible'].push(err(est.median));
    else if (est && est.count >= 1) groups.peu.push(err(est.median));  // 1 à 4 ventes
    else if (ind) groups.indicatif.push(err(ind.value));                 // aucune vente : annonces
  }
  const sum = xs => { const s = [...xs].sort((a, b) => a - b);
    return { n: s.length, medianErr: s.length ? Math.round(s[Math.floor(s.length / 2)] * 100) : null,
             within25: s.length ? Math.round(s.filter(x => x <= 0.25).length / s.length * 100) : null }; };
  const res = { at: Date.now(), sales: checked, groups: Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, sum(v)])) };
  fs.writeFile(PRECISION_FILE, JSON.stringify(res), () => {});
  console.log(`🎯 Bilan de précision (7 j, ${checked} ventes) : ` + Object.entries(res.groups).filter(([, g]) => g.n)
    .map(([k, g]) => `${k} ${g.n} ventes, écart médian ${g.medianErr} %, ${g.within25} % à moins de 25 %`).join(' · '));
  return res;
}
setTimeout(() => { computePrecision().catch(e => console.error('bilan de précision:', e.message));
  setInterval(() => computePrecision().catch(e => console.error('bilan de précision:', e.message)), 24 * 3600000); }, 25 * 60000);
app.get('/api/cote/precision', requireAdmin, (req, res) => {
  try { res.json({ success: true, ...JSON.parse(fs.readFileSync(PRECISION_FILE, 'utf8')) }); }
  catch { res.json({ success: true, at: null }); }
});
app.post('/api/sold/:id/exclude', requireAdmin, async (req, res) => {
  try {
    await dbRun('UPDATE sold_items SET excluded = ? WHERE id = ?', [req.body?.excluded === false ? 0 : 1, parseInt(req.params.id, 10)]);
    const sold = await dbGet('SELECT card_number FROM sold_items WHERE id = ?', [parseInt(req.params.id, 10)]);
    invalidatePricesCache(sold ? sold.card_number || '' : undefined);
    res.json({ success: true });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});

// GET /api/history-cards/listings?name=&number= → annonces suivies d'une carte (toutes
// sauf les expirées), les plus récentes d'abord, avec leur état
app.get('/api/history-cards/listings', requireAdmin, async (req, res) => {
  const name = typeof req.query.name === 'string' ? req.query.name.slice(0, 200) : '';
  const number = typeof req.query.number === 'string' ? req.query.number.slice(0, 30) : '';
  if (!name) return res.status(400).json({ success: false, error: 'name requis' });
  try {
    // Numéro connu : seulement les annonces de ce numéro (même règle que sameCard), au lieu de
    // relire les ~100 000 annonces suivies à chaque appel (fiche de l'onglet Cotes, 28 oct. 2026)
    const num = String(number).toLowerCase().split('/')[0].trim().replace(/^0+/, '');
    const rows = await dbAll(`SELECT id, source, card_name, card_number, title, price, url, image, bid_count, end_time,
                                     first_seen, last_seen, status, sold_at, reject_reason, condition
                              FROM tracked_listings WHERE status != 'expired'${num ? ` AND lower(ltrim(trim(substr(card_number, 1, instr(card_number || '/', '/') - 1)), '0')) = ?` : ''}
                              ORDER BY last_seen DESC`, num ? [num] : []);
    // Carte française : annonces écrites dans une autre langue masquées (« Moltres … Japonaise »)
    const fr = await frenchOnlyFor(name, number).catch(() => false);
    // 9 déc. 2026 : accessoires (pochettes, sleeves…) retirés de la fiche
    res.json({ success: true, listings: rows.filter(r => sameCard(r.card_name, r.card_number, name, number, r.title) && !(fr && isForeignTitle(r.title))
      && !OVERSIZE_RE.test(r.title || '')).slice(0, 300) });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});

// GET /api/history-cards → cartes dont le Pi construit l'historique de ventes
app.get('/api/history-cards', requireAdmin, async (req, res) => {
  try {
    const cards = await followedCards();
    const tracking = new Set(loadTracking().map(t => `${normalizeForMatch(t.cardName)}|${t.cardNumber || ''}`));
    const watches = new Set((await dbAll('SELECT card_name, card_number FROM vinted_watches WHERE enabled = 1')).map(w => `${normalizeForMatch(w.card_name)}|${w.card_number || ''}`));
    // Comptes groupés (GROUP BY sur ~130 000 annonces : 1,2 s sur le Pi) gardés 60 s, et rangés
    // par numéro / par nom normalisé : sameCard ne peut concorder qu'avec une ligne du même
    // numéro (carte numérotée) ou du même nom normalisé (carte sans numéro) — mêmes résultats
    // qu'avant, sans comparer chaque carte suivie à chacun des ~22 000 groupes.
    if (!_historyCountsCache || Date.now() - _historyCountsCache.at > 60_000) {
      const listings = await dbAll(`SELECT card_name, card_number, status, COUNT(*) n FROM tracked_listings GROUP BY 1, 2, 3`);
      const sold = await dbAll(`SELECT card_name, card_number, COUNT(*) n FROM sold_items WHERE (excluded IS NULL OR excluded = 0)
                                AND created_at > datetime('now', '-90 days') GROUP BY 1, 2`);
      const index = rows => {
        const byNum = new Map(), byName = new Map();
        for (const r of rows) {
          const k = splitNumber(r.card_number).num, nk = normName(r.card_name);
          (byNum.get(k) || byNum.set(k, []).get(k)).push(r);
          (byName.get(nk) || byName.set(nk, []).get(nk)).push(r);
        }
        return { byNum, byName };
      };
      _historyCountsCache = { at: Date.now(), listings: index(listings.filter(r => r.status === 'active')), sold: index(sold) };
    }
    const { listings, sold } = _historyCountsCache;
    const candidates = (idx, c) => {
      const num = splitNumber(c.number).num;
      return (num ? idx.byNum.get(num) : idx.byName.get(normName(c.name))) || [];
    };
    const out = cards.map(c => {
      const key = `${normalizeForMatch(c.name)}|${c.number}`;
      const mine = r => sameCard(r.card_name, r.card_number, c.name, c.number, r.title);
      return {
        name: c.name, number: c.number,
        origin: tracking.has(key) ? 'Suivi' : watches.has(key) ? 'Alerte Vinted' : 'Analyse',
        active: candidates(listings, c).filter(mine).reduce((a, r) => a + r.n, 0),
        sales: candidates(sold, c).filter(mine).reduce((a, r) => a + r.n, 0),
        lastScan: _ebayCardLastScan.get(key) || null,
      };
    });
    res.json({ success: true, cards: out, apiCallsToday: _ebayApiCount.n, apiCap: EBAY_API_DAILY_CAP });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});

app.get('/api/detect-serie', requireAuth, rateLimit, async (req, res) => {
  const { name, number } = req.query;
  if (typeof name !== 'string' || !name || name.length > 200 || (number !== undefined && (typeof number !== 'string' || number.length > 30))) return res.status(400).json({ error: 'name requis' });

  // 9 déc. 2026 : d'abord le catalogue FRANÇAIS du Pi (TCGdex, ~20 000 cartes). Avant, seule la base
  // anglaise pokemontcg.io était interrogée, avec le nom français : « Dracaufeu ex 125/197 » n'était
  // jamais trouvé (« Non trouvé via API »), et l'appel finissait parfois en erreur.
  try {
    const cards = await findCatalogCards(`${name} ${number || ''}`.trim());
    const words = normName(name).split(' ').filter(Boolean);
    const exact = cards.filter(c => { const n = normName(c.card_name).split(' '); return words.every(w => n.includes(w)); });
    const list = (exact.length ? exact : cards).slice(0, 20);
    if (list.length) return res.json({ data: list.map(c => ({ id: `${c.set_id}-${c.card_number}`, name: c.card_name, number: c.card_number,
      set: { id: c.set_id, name: c.set_name, releaseDate: c.release_date } })), source: 'catalogue' });
  } catch (e) { console.error('détection de série (catalogue):', e.message); }

  try {
    // Normaliser le nom
    const apiName = name
      .replace(/\s+(GX|EX|V|VMAX|VSTAR|VStar|V-UNION)\b/gi, (_, s) => '-' + s.toUpperCase())
      .replace(/\s+ex\b/g, ' ex');

    let cardNumber = null;
    if (number) {
      const m = number.match(/^([A-Za-z]*)(\d+)\s*\/\s*([A-Za-z]*)(\d+)$/);
      if (m) cardNumber = m[1] + m[2];
      // Numéro à préfixe sans total (TG20, SWSH050, SVP044) ; promos SVP/MEP numérotées « 044 »
      else if (/^[A-Za-z]+\d/.test(normalizeCardNumber(number))) {
        const n = normalizeCardNumber(number);
        const pm = n.match(/^(SVP|MEP)(\d+)$/i);
        cardNumber = pm ? pm[2] : n;
      }
    }

    let q = `name:"${apiName}"`;
    if (cardNumber) q += ` number:${cardNumber}`;

    const url = `https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent(q)}&select=id,name,number,set&orderBy=-set.releaseDate&pageSize=20`;
    const response = await axios.get(url, {
      headers: { 'X-Api-Key': process.env.POKEMONTCG_API_KEY || '', 'Accept': 'application/json' },
      timeout: 10000
    });

    res.json(response.data);
  } catch (err) {
    console.error('détection de série (pokemontcg.io):', err.message);
    res.json({ data: [] }); // pas trouvé : le choix manuel reste possible, sans « Erreur interne »
  }
});

app.get('/api/db', requireAdmin, async (req, res) => {
  try { res.json({ success:true, data: await dbAll('SELECT * FROM analyses ORDER BY created_at DESC') }); }
  catch(e) { res.json({ success:false, error:publicError(e) }); }
});
app.get('/api/db/card/:name', requireAdmin, async (req, res) => {
  try { res.json({ success:true, data: await dbAll('SELECT * FROM analyses WHERE card_name LIKE ? ORDER BY created_at ASC', [`%${req.params.name}%`]) }); }
  catch(e) { res.json({ success:false, error:publicError(e) }); }
});
app.post('/api/db/save', requireAdmin, async (req, res) => {
  try {
    const { card_name, card_number, serie, results, note } = req.body;
    if (!card_name || !results?.length) return res.status(400).json({ error:'card_name et results requis' });
    const s = computeStats(results);
    if (!s) return res.status(400).json({ error:'Pas de prix valides' });
    const info = await dbRun('INSERT INTO analyses (card_name,card_number,serie,avg_price,median,min_price,max_price,count,currency,source,note) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [card_name, card_number||'', serie||'', s.avg, s.median, s.min, s.max, s.count, s.currency, 'ebay', note||'']);
    res.json({ success:true, id:info.lastID, stats:s });
  } catch(e) { res.json({ success:false, error:publicError(e) }); }
});
app.put('/api/db/:id', requireAdmin, async (req, res) => {
  try {
    const { card_name, card_number, serie, avg_price, median, note } = req.body;
    if (!card_name) return res.json({ success:false, error:'Nom requis' });
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.json({ success:false, error:'ID invalide' });
    await dbRun('UPDATE analyses SET card_name=?,card_number=?,serie=?,avg_price=?,median=?,note=? WHERE id=?',
      [String(card_name).slice(0,200), String(card_number||'').slice(0,50), String(serie||'').slice(0,100), parseFloat(avg_price)||0, parseFloat(median)||0, String(note||'').slice(0,500), id]);
    res.json({ success:true });
  } catch(e) { res.json({ success:false, error:publicError(e) }); }
});
app.delete('/api/db/:id', requireAdmin, async (req, res) => {
  try { await dbRun('DELETE FROM analyses WHERE id=?', [parseInt(req.params.id)]); res.json({ success:true }); }
  catch(e) { res.json({ success:false, error:publicError(e) }); }
});
let config = {};
try { config = require('./config.json'); } catch {}

const DISCORD_TOKEN = process.env.DISCORD_TOKEN || config.discordToken;
const GUILD_ID = process.env.DISCORD_GUILD_ID || config.guildId;
// Réglages propres à cette installation : dans .env (pas sur GitHub). Sans eux, le bot
// tourne mais sans commandes du serveur Discord ni lien public posté (8 déc. 2026).
if (DISCORD_TOKEN) {
  for (const k of ['DISCORD_GUILD_ID', 'PUBLIC_LINK_CHANNEL_ID']) {
    if (!process.env[k] && !(k === 'DISCORD_GUILD_ID' && config.guildId)) console.warn(`⚠️ ${k} absent de .env : voir .env.example`);
  }
}
const EBAY_CLIENT_ID = process.env.EBAY_CLIENT_ID;
const EBAY_CLIENT_SECRET = process.env.EBAY_CLIENT_SECRET;
const POKEMONTCG_API_KEY = process.env.POKEMONTCG_API_KEY;

const CURRENCY_BY_COUNTRY = {
  FR:'€', DE:'€', IT:'€', ES:'€', US:'$', UK:'£', CA:'CA$', AU:'AU$'
};
const EBAY_GLOBAL_ID = {
  FR:'EBAY-FR', DE:'EBAY-DE', IT:'EBAY-IT', ES:'EBAY-ES',
  US:'EBAY-US', UK:'EBAY-GB', CA:'EBAY-ENCA', AU:'EBAY-AU'
};
const EBAY_DOMAIN = {
  US:'ebay.com', FR:'ebay.fr', DE:'ebay.de', UK:'ebay.co.uk',
  IT:'ebay.it', ES:'ebay.es', CA:'ebay.ca', AU:'ebay.com.au'
};

// ─── CONSTANTES DE FILTRAGE (partagées par toutes les sources) ────────────────
// Mots entiers seulement (19 oct. 2026) : avant, 'ace' attrapait « Glace », « Place »,
// 'ags' « tags »… et ces annonces disparaissaient des résultats comme si elles étaient gradées.
const GRADED_KEYWORDS = ['psa', 'bgs', 'cgc', 'ccc', 'ags', 'sgc', 'pca', 'bvg', 'fcg', 'egs', 'beckett', 'collect aura', 'aigrading', 'gem mint', 'gem-mint', 'grade 10', 'grade 9', 'graded', 'gradée', 'gradé', 'notée'];
const _kwRe = new Map();
function hasKeyword(text, kw) {
  if (!_kwRe.has(kw)) {
    const esc = kw.trim().replace(/[.*+?^${}()|[\]\\]/g, ch => '\\' + ch);
    _kwRe.set(kw, new RegExp(`(^|[^a-z0-9à-ÿ])${esc}($|[^a-z0-9à-ÿ])`, 'i'));
  }
  return _kwRe.get(kw).test(text);
}
// Retire "non grad*" / "non graded" / "non gradée" avant de chercher les mots-clés graded
// pour éviter que "Non gradée" (= pas gradée) soit détecté comme gradé
function gradHaystack(title, condition) {
  return ((title||'') + ' ' + (condition||'')).toLowerCase().replace(/\bnon[\s-]+grad\S*/g, '');
}
function isGraded(title, condition) { const h = gradHaystack(title, condition); return GRADED_KEYWORDS.some(kw => hasKeyword(h, kw)); }
// (sans 'sleeve' ni 'présentation' : « envoi sous sleeve », « présentation soignée » sont des cartes)
const NON_CARD_KEYWORDS = ['case', 'binder', 'album', 'deck box', 'deckbox', 'playmat', 'booster box', 'booster pack', 'etb', 'elite trainer', 'tin', 'figurine', 'plush', 'peluche', 'poster', 'pin ', 'coin ', 'lot ', 'bundle', 'collection box', 'art card', 'extended art case', 'vitrine', 'display', 'showcase', 'prestige display', 'frame', 'cadre'];
// Coffret d'origine cité dans le titre (21 oct. 2026) : « Salamèche Promo SVP 044 ETB EV03
// sous blister » est la carte promo sortie du coffret, pas le coffret. Gardée si le titre porte
// le numéro exact de la carte cherchée et ne parle pas d'un coffret complet / non ouvert.
const BOX_ORIGIN_KEYWORDS = new Set(['etb', 'elite trainer', 'collection box', 'bundle', 'tin']);
const WHOLE_BOX_RE = /\b(complet|compl[eè]te|entier|enti[eè]re|non ouvert|jamais ouvert|display|booster box|full box|sealed box|coffret (dresseur )?scell[ée])\b/i;
function titleHasCardNumber(title, cardNumber) {
  const n = normalizeCardNumber(cardNumber);
  if (!n) return false;
  if (/^[A-Za-z]+\d/.test(n)) return prefixedNumberRe(n).test(title);
  const [a, b] = n.split('/').map(x => x.replace(/^0+(?=\d)/, ''));
  if (!b || !/^\d+$/.test(a)) return false;
  return new RegExp(`(^|[^0-9])0*${a}\\s*/\\s*0*${b}(?![0-9])`).test(title);
}
function isNonCardListing(title, cardNumber) {
  const hits = NON_CARD_KEYWORDS.filter(kw => hasKeyword(title, kw));
  if (!hits.length) return false;
  if (hits.every(kw => BOX_ORIGIN_KEYWORDS.has(kw)) && titleHasCardNumber(title, cardNumber) && !WHOLE_BOX_RE.test(title)) return false;
  return true;
}
const STOP_WORDS = new Set(['the','and','for','une','les','des','carte','card','pokemon','pokémon']);

// ─── FILTRE LANGUE ─────────────────────────────────────────────────────────────
// Mots présents dans les titres eBay selon la langue d'édition de la carte
const LANG_KEYWORDS = {
  FR: [
    'française', 'francaise', 'français', 'francais',
    'edition française', 'édition française', 'vf', 'version française',
    'fr ', ' fr)', ' fr]', '/fr', 'fr/', '(fr)',
    'langue française', 'lang fr', 'french', 'french version',
    'carte française', 'carte fr',
    'carte pokémon', 'carte pokemon', 'pokémon française',
    'occasion', 'neuf sous blister', 'état neuf', 'très bon état',
    'bon état', 'état correct',
  ],
  EN: [
    'english', 'anglais', 'eng', 'international',
    ' en ', '(en)', '/en', 'en/', ' en)',
    'english version', 'english card', 'lang en',
    'uk version', 'us version', 'american', 'british',
    'near mint', 'lightly played', 'moderately played', 'heavily played',
    'nm/m', 'nm+', ' lp ', ' mp ', ' hp ',
    'pack fresh', 'mint condition', 'raw card',
    // Noms de sets exclusivement anglais (sets récents/courants)
    'white flare', 'black bolt', 'journey together',
    'surging sparks', 'prismatic evolutions', 'stellar crown',
    'twilight masquerade', 'paradise drift', 'shrouded fable',
    'night wanderer', 'paldean fates', 'temporal forces',
    'paradox rift', 'obsidian flames', 'paldea evolved',
    'scarlet & violet base', 'crown zenith', 'silver tempest',
    'lost origin', 'astral radiance', 'brilliant stars',
    'fusion strike', 'evolving skies', 'chilling reign',
    'battle styles', 'shining fates', 'vivid voltage',
    // "pokemon card" sans accent → indicateur anglais (français écrit "carte pokemon")
    'pokemon card', 'pokémon card single',
    // Sets Méga-Évolution anglais, raretés et formules anglaises
    'pitch black', 'phantasmal flames', 'ascended heroes', 'perfect order', 'chaos rising',
    'special illustration rare', 'illustration rare', 'black star promo', 'xy promos', 'pokemon tcg', 'pokémon tcg',
    'consign with us',
  ],
  DE: [
    'deutsche', 'deutschen', 'deutsch', 'allemand', 'german',
    'ger ', '(de)', ' de)', '/de', 'de/',
    'german version', 'german card', 'lang de',
  ],
  IT: [
    'italiana', 'italiano', 'italien', 'italian',
    'ita ', '(it)', ' it)', '/it', 'it/',
    'italian version', 'italian card', 'lang it',
    'anniversario', 'schede', 'scheda', 'carta pokemon', 'carta pokémon', ' rara ',
  ],
  ES: [
    'española', 'espanola', 'espanol', 'español', 'spanish',
    'castilian', 'esp ', '(es)', ' es)', '/es', 'es/',
    'spanish version', 'spanish card', 'lang es',
  ],
  JP: [
    'japonaise', 'japonais', 'japanese', 'japan',
    'jap ', '(jp)', ' jp)', '/jp', 'jp/',
    'japanese version', 'japanese card', 'lang jp',
    '日本語', '日本版', 'japonés',
  ],
  KO: [
    'coréenne', 'coreenne', 'coreen', 'korean', 'korea',
    'kor ', '(ko)', ' ko)', '/ko', 'ko/',
    'korean version', 'korean card', 'lang ko',
    '한국어', '한국판',
  ],
  PT: [
    'portuguesa', 'portugaise', 'portuguese', 'portugal',
    'por ', '(pt)', ' pt)', '/pt', 'pt/',
    'portuguese version', 'portuguese card', 'lang pt',
    'português', 'versão portuguesa',
  ],
};

/**
 * Filtre les résultats selon la langue souhaitée.
 * Si aucune langue n'est spécifiée (cardLang='') → on ne filtre pas.
 * Stratégie : inclure les items qui mentionnent la bonne langue OU qui ne mentionnent
 * aucune langue explicite (les vendeurs n'écrivent pas toujours la langue dans le titre).
 */
// "70 HP" = carte anglaise (le français écrit "PV")
const NOT_FR_PATTERNS = [/\b\d{2,3}\s?hp\b/i];
// Annonces Vinted en français uniquement (demande du user, 18 oct. 2026). vinted.fr
// montre aussi des annonces d'Italie, d'Espagne, d'Allemagne… dont le titre ne dit
// pas la langue ("Carta Pokémon …"). On juge sur le titre écrit par le vendeur
// (it.name), pas sur le texte ajouté par Vinted ("état : Très bon état", toujours en
// français), et on devine la langue du vendeur à ses petits mots courants.
// Mots propres à chaque langue (les mots ambigus comme "de", "la", "carte" sont exclus)
const LANG_WORDS = {
  fr: ['le', 'les', 'des', 'du', 'et', 'pour', 'avec', 'tres', 'bon', 'etat', 'neuf', 'neuve', 'vends', 'envoi', 'jamais', 'sous', 'protege', 'francaise', 'francais', 'fr', 'vf', 'galerie', 'dresseur', 'dresseurs', 'scelle'],
  it: ['lo', 'gli', 'di', 'della', 'delle', 'dello', 'del', 'per', 'spedizione', 'carta', 'nuova', 'nuovo', 'perfette', 'condizioni', 'italiano', 'italiana', 'ita', 'tempesta', 'argentata', 'stato', 'ottime', 'scheda', 'inglese', 'giapponese'],
  es: ['el', 'los', 'las', 'para', 'envio', 'carta', 'cartas', 'nueva', 'nuevo', 'perfecto', 'estado', 'espanol', 'espanola', 'esp', 'tarjeta', 'aniversario', 'rara', 'lote', 'ingles', 'japones'],
  de: ['der', 'die', 'das', 'und', 'mit', 'fur', 'versand', 'karte', 'karten', 'neu', 'zustand', 'sehr', 'gut', 'deutsch', 'sammelkarte', 'einzelkarte', 'jahre', 'englisch', 'japanisch'],
  en: ['the', 'and', 'with', 'shipping', 'card', 'cards', 'new', 'condition', 'trainer', 'gallery', 'english', 'eng', 'silver', 'tempest', 'brilliant', 'stars', 'lost', 'origin', 'crown', 'zenith', 'evolving', 'skies', 'anniversary', 'price', 'pvt', 'sit', 'offer', 'offers', 'ship', 'shipped', 'cond'],
};
function guessLang(text) {
  const words = new Set(String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z]+/));
  const score = {};
  for (const [lang, list] of Object.entries(LANG_WORDS)) score[lang] = list.filter(w => words.has(w)).length;
  const [best, n] = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  if (!n || score.fr >= n) return n && score.fr ? 'fr' : null; // à égalité, on garde le français
  return best;
}
// Annonce à écarter : titre (ou description) dont la langue devinée n'est pas le français
const isForeignListing = text => { const l = guessLang(text); return !!l && l !== 'fr'; };
function vintedFrenchOnly(items) {
  return filterByLang(items, 'FR', it => it.name || it.title)
    .filter(it => !isForeignListing(it.name || it.title || ''));
}

// Description d'une annonce Vinted, lue dans la page (simple requête HTTP, sans
// Chromium : léger pour le Pi). Gardée en mémoire par annonce.
// Fiche d'annonce Vinted lue par simple requête HTTP (sans Chromium) : on ne télécharge
// que le début de la page, jusqu'aux données produit (ld+json, ~110 Ko sur ~420 Ko).
// Renvoie { status: code HTTP, ld: objet produit ou null, url: adresse finale }.
const _vintedPageDesc = new Map(); // url de l'annonce → description lue lors de la dernière visite
const _vintedPagePrice = new Map(); // url de l'annonce → prix vendeur lu lors de la dernière visite
// Prix lu sur la page lors de la vérification qui vient d'avoir lieu : mis à jour en base
// (les baisses de prix n'étaient vues que si l'annonce repassait dans une recherche)
async function refreshVintedRowPrice(row) {
  const p = _vintedPagePrice.get(row.url);
  if (!(p > 0) || p === row.price) return row;
  await dbRun('UPDATE tracked_listings SET price = ? WHERE id = ?', [p, row.id]);
  console.log(`🏷️ Prix Vinted relu "${row.card_name}" : ${Number(row.price).toFixed(2)} → ${p.toFixed(2)} €`);
  return { ...row, price: p };
}
async function fetchVintedLd(url) {
  const res = await axios.get(url, { timeout: 20000, responseType: 'stream', maxRedirects: 3,
    validateStatus: s => s < 500, headers: { 'User-Agent': 'PokeBot/1.0 (usage perso)', Accept: 'text/html' } });
  const finalUrl = res.request?.res?.responseUrl || url;
  if (res.status >= 400) { res.data.destroy(); return { status: res.status, ld: null, url: finalUrl }; }
  // 7 nov. 2026 : avant, chaque morceau reçu relançait indexOf sur TOUTE la page déjà lue (coût
  // au carré sur une page de 2 Mo sans ld+json : annonce vendue, page de session) et recollait
  // la chaîne. Maintenant : morceaux gardés dans un tableau (un seul join), recherche dans la
  // partie nouvelle + un recouvrement de la longueur du motif, positions mémorisées. Mêmes
  // morceaux, même point d'arrêt, donc même texte et même résultat qu'avant.
  const MARK = 'application/ld+json', END = '</script>', OVER = Math.max(MARK.length, END.length) - 1;
  const parts = [];
  let len = 0, tail = '', markAt = -1, endFrom = -1;
  await new Promise(resolve => {
    res.data.on('data', chunk => {
      const s = chunk.toString('utf8');
      const base = len - tail.length, win = tail + s; // win = fin de l'ancien texte + nouveau morceau
      parts.push(s); len += s.length;
      if (markAt < 0) { const k = win.indexOf(MARK); if (k >= 0) { markAt = base + k; endFrom = markAt; } }
      let closed = false;
      if (markAt >= 0) {
        closed = win.indexOf(END, Math.max(0, endFrom - base)) >= 0;
        if (!closed) endFrom = Math.max(markAt, len - (END.length - 1));
      }
      tail = win.slice(-OVER);
      if (closed || len > 2_000_000) { res.data.destroy(); resolve(); }
    });
    res.data.on('end', resolve); res.data.on('error', resolve); res.data.on('close', resolve);
  });
  const html = parts.join('');
  // Le bloc ld+json commence au plus 14 caractères avant la 1re mention de « application/ld+json »
  const m = markAt < 0 ? null : html.slice(Math.max(0, markAt - 14)).match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  let ld = null;
  try { ld = m ? JSON.parse(m[1]) : null; } catch {}
  // Annonce vendue (vérifié le 20 oct. 2026 sur une vraie vente) : plus de bloc ld+json, mais
  // un badge « buyer_item_status » titré « Vendu », et "can_buy":false / "is_reserved" / "is_hidden"
  const flat = ld ? '' : html.split('\\"').join('"');
  const flag = k => { const x = flat.match(new RegExp(`"${k}":(true|false)`)); return x ? x[1] === 'true' : null; };
  const bi = flat.indexOf('"name":"buyer_item_status"');
  const soldBadge = bi >= 0 && /"title":"(Vendu|Sold)"/.test(flat.slice(Math.max(0, bi - 300), bi));
  // Vinted répond parfois 200 au lieu de 404 pour une annonce supprimée : on lit le texte.
  // Seulement si la page n'a pas de données d'annonce (les traductions incluses dans toute
  // page contiennent aussi « n'existe plus » : une annonce vendue passait pour supprimée).
  const notFound = !ld && flag('can_buy') === null && /Page not found|Page introuvable|n'existe plus/i.test(html);
  // Description (pour la langue et les gradées) : dans ld+json, sinon dans les données de la page
  let desc = ld?.description || '';
  if (!desc) { const dm = flat.match(/"data":\{"description":"((?:[^"\\]|\\.){0,3000})"/); if (dm) desc = dm[1].replace(/\\n/g, ' '); }
  // Copie indépendante (21 oct. 2026) : extraite de la page, la description gardait toute la
  // page en mémoire (~3 Mo par annonce vendue relue → plantage « heap out of memory » / 1h35)
  if (desc) desc = Buffer.from(desc, 'utf8').toString('utf8');
  if (desc) { _vintedPageDesc.set(url, desc); if (_vintedPageDesc.size > 2000) _vintedPageDesc.delete(_vintedPageDesc.keys().next().value); }
  // Prix vendeur actuel, hors frais (20 oct. 2026 : une Mew vendue 100 € était enregistrée à
  // 170 €, son prix quand elle a été vue la dernière fois dans une recherche). En vente :
  // ld+json ; vendue : bloc de l'annonce {"value":{"id":"…",…,"price":{"amount":"100",…}}
  let price = Number(ld?.offers?.price) || null;
  const itemId = (finalUrl.match(/\/items\/(\d+)/) || url.match(/\/items\/(\d+)/) || [])[1];
  if (!price && itemId) {
    const vi = flat.indexOf(`"value":{"id":"${itemId}"`);
    const pm = vi >= 0 && flat.slice(vi, vi + 1500).match(/"price":\{"amount":"(\d+(?:\.\d+)?)","currency_code":"EUR"\}/);
    if (pm) price = Number(pm[1]);
  }
  if (price > 0) _vintedPagePrice.set(url, price); else _vintedPagePrice.delete(url);
  if (_vintedPagePrice.size > 2000) _vintedPagePrice.delete(_vintedPagePrice.keys().next().value);
  return { status: notFound ? 404 : res.status, ld, url: finalUrl, price,
           soldBadge, canBuy: flag('can_buy'), reserved: flag('is_reserved'), hidden: flag('is_hidden') };
}

const _vintedDescCache = new Map(); // id -> description
async function isForeignVintedItem(it) {
  const id = String(it.id || '');
  if (!_vintedDescCache.has(id)) {
    const { ld } = await fetchVintedLd(it.url);
    _vintedDescCache.set(id, ld?.description || '');
    if (_vintedDescCache.size > 3000) _vintedDescCache.delete(_vintedDescCache.keys().next().value);
  }
  return isForeignListing(_vintedDescCache.get(id));
}

// Vérification de vente Vinted légère (sans Chromium) : 'sold' | 'available' |
// 'removed' | 'foreign' | 'unknown' — mêmes règles que checkVintedItemAvailability().
async function checkVintedItemLight(url) {
  const { status, ld, url: finalUrl, soldBadge, canBuy, reserved, hidden } = await fetchVintedLd(url);
  if ([404, 410].includes(status)) return 'removed';
  if (soldBadge) return 'sold'; // badge « Vendu » affiché sur l'annonce
  // Achat impossible sans badge (vente probable, mais aussi possible : vendeur absent, annonce
  // bloquée…) : vendue seulement si c'est encore le cas 24 h plus tard (voir checkVintedSales)
  if (!ld && /\/items\//.test(finalUrl) && canBuy === false && reserved === false && hidden === false) return 'maybe-sold';
  // Renvoyé hors des fiches (catalogue, accueil) : annonce supprimée ; page de session : à revoir
  if (!ld) return /\/items\/|session-refresh/.test(finalUrl) ? 'unknown' : 'removed';
  const availability = ld?.offers?.availability || '';
  if (availability && !/InStock/i.test(availability)) return 'sold';
  if (isForeignListing(ld.description)) return 'foreign';
  return 'available';
}

const STRONG_FR_RE = /\b(fran[çc]aise?|fran[çc]ais|vf|french|fr)\b/i;
// 9 déc. 2026 : + « UK », italien/espagnol écrits dans leur langue, et codes de séries japonaises
// (« sv2a », « s12a », « sm12a ») : annonces « EV08 UK », « scintille folgoranti », « Sv2a » vues en Analyse
const FOREIGN_LANG_RE = /\b(japonaise?|japan(ese)?|jap|jpn|jp|anglaise?|english|uk|italien(ne)?|italian|italiano|italiana|inglese|giapponese|folgoranti|allemande?|german|deutsch|espagnole?|spanish|espa[ñn]ol|carta|cor[ée]enne?|korean|chinoise?|chinese|portugaise?|portuguese|sv\d{1,2}a|s\d{1,2}a|sm\d{1,2}[ab])\b/i;
const isForeignTitle = title => FOREIGN_LANG_RE.test(title || '') && !STRONG_FR_RE.test(title || '');
function filterByLang(items, cardLang, getTitleFn, extraExclusions = []) {
  if (!cardLang || !LANG_KEYWORDS[cardLang]) return items;
  const wantedKws = LANG_KEYWORDS[cardLang];
  // Tous les mots-clés des langues qu'on ne veut PAS
  const otherKws = [
    ...Object.entries(LANG_KEYWORDS)
      .filter(([lang]) => lang !== cardLang)
      .flatMap(([, kws]) => kws),
    ...extraExclusions.map(s => s.toLowerCase()),
  ];

  const extraExcl = extraExclusions.map(s => s.toLowerCase()).filter(Boolean);

  return items.filter(item => {
    // Espaces autour : "ita" ou "fr" en fin/début de titre comptent aussi
    const title = ` ${(getTitleFn(item) || '').toLowerCase()} `;
    // Exclusions de set prioritaires (ex: "white flare" = carte EN) — avant tout autre check
    if (extraExcl.length && extraExcl.some(kw => title.includes(kw))) return false;
    if (cardLang === 'FR' && NOT_FR_PATTERNS.some(re => re.test(title))) return false;
    // 9 déc. 2026 : langue étrangère écrite en toutes lettres (« Carte Pokemon Japonaise ») sans mention
    // claire du français : exclue. Avant, « carte pokemon » suffisait à la faire passer pour française.
    if (cardLang === 'FR' && isForeignTitle(title)) return false;
    // Si le titre mentionne explicitement la bonne langue → OK
    if (wantedKws.some(kw => title.includes(kw))) return true;
    // Si le titre mentionne explicitement une autre langue → exclu
    if (otherKws.some(kw => kw && title.includes(kw))) return false;
    // Pas de mention de langue → on garde (vendeur n'a pas précisé)
    return true;
  });
}

/**
 * Construit les mots de recherche et la fonction matchesCard pour un nom/numéro de carte.
 * Partagé par tous les scrapers pour éviter la duplication.
 */
function norm(str) {
  return (str||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[-_]/g,' ');
}
function buildCardFilter(cardName, cardNumber) {
  const nameWords = norm(cardName).split(/\s+/).filter(w => w.length >= 3 && !STOP_WORDS.has(w));
  cardNumber = normalizeCardNumber(cardNumber); // TG20/30 → TG20, « SVP 044 » → SVP044
  const prefRe = /^[A-Za-z]+\d/.test(cardNumber) ? prefixedNumberRe(cardNumber) : null;
  const numClean = cardNumber ? cardNumber.replace(/\/.*/, '').replace(/^0+(?=\d)/, '').toLowerCase() : '';
  const numFull  = cardNumber ? cardNumber.toLowerCase() : '';
  const noZeros = x => x.split('/').map(p => p.replace(/^0+(?=\d)/, '')).join('/'); // 044/225 = 44/225
  // Format "12/108" : exiger "12/108" exact OU "12" isolé (pas dans XY121, pas dans 12/83)
  const numIsXY  = /^\d+\/\d+$/.test(numFull);
  // "12" doit être entouré de non-alphanumériques (ni précédé ni suivi de lettre/chiffre ou "/")
  const numStandaloneRe = numIsXY ? new RegExp('(?<![a-z0-9])' + numClean + '(?![a-z0-9/])') : null;
  function matchesCard(title) {
    const t = norm(title);
    const nameOk = nameWords.every(w => t.includes(w));
    let numOk;
    if (!numClean) {
      numOk = true;
    } else if (numIsXY) {
      // Si le titre contient un autre numéro X/Y explicite, il prime sur la correspondance standalone
      const titleNumMatch = t.match(/(?<![a-z0-9])(\d+\/\d+)(?![a-z0-9])/);
      if (titleNumMatch) {
        numOk = noZeros(titleNumMatch[1]) === noZeros(numFull);
      } else {
        numOk = t.includes(numFull) || numStandaloneRe.test(t);
      }
    } else if (prefRe) {
      numOk = prefRe.test(t);
    } else {
      numOk = t.includes(numClean) || t.includes(numFull);
    }
    return nameOk && numOk;
  }
  return { nameWords, numClean, matchesCard };
}

// ─── DISCORD ──────────────────────────────────────────────────────────────────
let discordClient = null;
let discordReady = false;

async function initDiscord() {
  if (!DISCORD_TOKEN) { console.log('⚠️  Pas de token Discord'); return; }
  discordClient = new Client({ intents: [GatewayIntentBits.Guilds] });
  discordClient.once('clientReady', async () => {
    discordReady = true;
    console.log(`✅ Bot Discord connecté : ${discordClient.user.tag}`);
    await refreshChannels();
    registerSlashCommands().catch(e => console.error('commandes Discord:', e.message));
  });
  discordClient.on('error', err => console.error('Discord error:', err.message));
  discordClient.on('interactionCreate', handleVintedTransferButton);
  discordClient.on('interactionCreate', handleVintedReminderDoneButton);
  discordClient.on('interactionCreate', handleSlashCommand);
  try { await discordClient.login(DISCORD_TOKEN); }
  catch (err) { console.error('❌ Discord login échoué:', err.message); }
}

// ── COMMANDES DISCORD /cote ET /manque (B7, 5 déc. 2026) ─────────────────────────────────────
// Réponses lues en base (cotes calculées d'avance, objectifs), aucun appel eBay ni Vinted.
// Réservées au compte Discord renseigné dans Alertes Vinted > « Ton ID Discord » (ou à un
// administrateur du serveur Discord) ; réponse visible de toi seul.
const SLASH_COMMANDS = [
  { name: 'cote', description: "Cote d'une carte (ex. : Dracaufeu ex 006)",
    options: [{ type: 3, name: 'carte', description: 'Nom et numéro de la carte', required: true }] },
  { name: 'manque', description: "Cartes manquantes d'un objectif et coût pour le compléter",
    options: [{ type: 3, name: 'objectif', description: "Nom de l'objectif (vide = tous)", required: false }] },
];
async function registerSlashCommands() {
  if (!GUILD_ID) return;
  const guild = await discordClient.guilds.fetch(GUILD_ID);
  await guild.commands.set(SLASH_COMMANDS);
  console.log('💬 Commandes Discord /cote et /manque enregistrées');
}
// Compte du site lié à l'utilisateur Discord (admin uniquement), sinon null
async function discordSiteUser(interaction) {
  const row = await dbGet(`SELECT u.id FROM vinted_ping_config c JOIN users u ON u.id = c.user_id
                           WHERE c.discord_user_id = ? AND u.role = 'admin'`, [interaction.user.id]).catch(() => null);
  if (row) return row.id;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return (await dbGet(`SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1`).catch(() => null))?.id || null;
  }
  return null;
}
const dEur = x => x == null ? '—' : Number(x).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const dCut = (txt, max = 1900) => txt.length > max ? txt.slice(0, max - 1) + '…' : txt;
// Cartes du catalogue pour un texte « Dracaufeu ex 006 » (numéro = dernier mot avec un chiffre)
async function findCatalogCards(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const numIdx = words.map(w => /\d/.test(w)).lastIndexOf(true);
  const number = numIdx >= 0 ? words[numIdx] : '';
  const nameWords = normName(words.filter((_, i) => i !== numIdx).join(' ')).split(' ').filter(Boolean);
  let rows;
  if (number) {
    rows = await dbAll(`SELECT card_name, card_number, set_id, set_name, release_date FROM auto_series_cards
                        WHERE lower(ltrim(trim(substr(card_number, 1, instr(card_number || '/', '/') - 1)), '0')) = ?`, [pricesNumKey(number)]);
    // « 006/165 » : même total exigé
    const tot = number.includes('/') ? number.split('/')[1].replace(/^0+(?=\d)/, '').toLowerCase() : '';
    if (tot) rows = rows.filter(r => String(r.card_number).split('/')[1]?.replace(/^0+(?=\d)/, '').toLowerCase() === tot);
  } else {
    if (!nameWords.length) return [];
    rows = await dbAll(`SELECT card_name, card_number, set_id, set_name, release_date FROM auto_series_cards WHERE card_name LIKE ? LIMIT 400`, [`%${nameWords[0].slice(0, 40)}%`]);
  }
  const want = nameWords.join(' ');
  return rows.filter(r => { const n = normName(r.card_name); return nameWords.every(w => n.split(' ').includes(w) || n.includes(w)); })
    .sort((a, b) => (normName(b.card_name) === want) - (normName(a.card_name) === want) || String(b.release_date || '').localeCompare(String(a.release_date || '')));
}
function coteLine(label, p) {
  return `${label} : **${dEur(p.median)}** (confiance ${p.confidence || '?'}, ${p.count} vente${p.count > 1 ? 's' : ''} sur ${p.days} j${p.count < 5 ? ', ⚠ cote peu fiable' : ''})`
    + (p.trend30 != null ? `, ${p.trend30 > 0 ? '+' : ''}${String(p.trend30).replace('.', ',')} % sur 30 j` : '');
}
async function slashCote(text) {
  const cards = await findCatalogCards(text);
  if (!cards.length) return `Aucune carte du catalogue pour « ${text} ». Essaie le nom et le numéro, par exemple : Dracaufeu ex 006.`;
  const top = cards.slice(0, 5);
  const cotes = await cardCotesFor(top);
  const c = top[0], k = cotes[0];
  const lines = [`**${c.card_name} ${c.card_number}** · ${c.set_name}`];
  if (k?.price) lines.push(coteLine(k.holoSplit ? 'Holo' : 'Cote', k.price));
  for (const [seg, p] of Object.entries(k?.variants || {})) lines.push(coteLine(seg, p));
  if (!k?.price && k?.indicative) lines.push(`${Object.keys(k?.variants || {}).length ? 'Pas de vente en bon état (version normale)' : 'Pas de vente enregistrée'}. Indicatif ≈ **${dEur(k.indicative.value)}** d'après ${k.indicative.asks} annonces eBay en ligne (ordre de grandeur).`);
  else if (!k?.price && !Object.keys(k?.variants || {}).length) lines.push('Pas de vente enregistrée ni assez d\'annonces pour une estimation.');
  // 3 dernières ventes retenues
  const data = await pricesSoldRows();
  const subset = data.byNum.get(pricesNumKey(c.card_number)) || [];
  const { rows: mine } = subset.length ? await coteRowsFor(subset, c.card_name, c.card_number, { french: true }) : { rows: [] };
  const last = mine.map(r => ({ ...r, at: parseSoldDate(r.sold_date, r.created_at) })).filter(r => r.at).sort((a, b) => b.at - a.at).slice(0, 3);
  if (last.length) lines.push('Dernières ventes : ' + last.map(r => `${dEur(r.price)} (${new Date(r.at).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })}${r.source === 'vinted' ? ', Vinted' : ''})`).join(' · '));
  if (top.length > 1) {
    lines.push('', 'Autres cartes possibles :');
    top.slice(1).forEach((o, i) => {
      const p = cotes[i + 1]?.price, ind = cotes[i + 1]?.indicative;
      lines.push(`• ${o.card_name} ${o.card_number} · ${o.set_name} : ${p ? dEur(p.median) : ind ? '≈ ' + dEur(ind.value) : 'pas de cote'}`);
    });
    if (cards.length > 5) lines.push(`… et ${cards.length - 5} autre${cards.length - 5 > 1 ? 's' : ''}, précise le numéro.`);
  }
  return dCut(lines.join('\n'));
}
async function slashManque(userId, text) {
  const goals = await dbAll('SELECT id, name FROM goals WHERE user_id = ? ORDER BY created_at DESC', [userId]);
  if (!goals.length) return 'Aucun objectif sur le site.';
  const q = normName(text || '');
  if (!q) {
    const lines = ['**Tes objectifs**'];
    for (const g of goals.slice(0, 10)) {
      const { totals: t } = await goalPrices(g.id);
      lines.push(t.missing ? `• ${g.name} : ${t.missing} manquante${t.missing > 1 ? 's' : ''}, reste ${t.indicativeCount ? '≈ ' : ''}${dEur(t.sales + t.indicative)}${t.unpriced ? ` (+ ${t.unpriced} sans cote)` : ''}` : `• ${g.name} : complet`);
    }
    lines.push('', 'Détail : /manque <nom de l\'objectif>');
    return dCut(lines.join('\n'));
  }
  const g = goals.find(x => normName(x.name) === q) || goals.find(x => normName(x.name).includes(q));
  if (!g) return `Aucun objectif « ${text} ». Objectifs : ${goals.map(x => x.name).join(', ')}`;
  const { items, totals: t } = await goalPrices(g.id);
  if (!t.missing) return `**${g.name}** : objectif complet.`;
  const deals = (await goalDeals(g.id)).filter(d => !d.suspect && d.pct != null && d.pct <= 85);
  const miss = items.filter(i => !i.obtained).sort((a, b) => (a.value ?? 1e9) - (b.value ?? 1e9));
  const lines = [`**${g.name}** : ${t.missing} carte${t.missing > 1 ? 's' : ''} manquante${t.missing > 1 ? 's' : ''}, reste à acheter ${t.indicativeCount ? '≈ ' : ''}**${dEur(t.sales + t.indicative)}**${t.unpriced ? ` (+ ${t.unpriced} sans cote)` : ''}`];
  for (const i of miss.slice(0, 15)) {
    const name = i.catalog ? `${i.catalog.name} ${i.catalog.number}` : i.cardId;
    const v = i.variant && !/^(normal|holo)$/i.test(i.variant) ? ` (${i.variant})` : '';
    lines.push(`• ${name}${v} : ${i.value ? (i.kind === 'indicatif' ? '≈ ' : '') + dEur(i.value) : 'pas de cote'}`);
  }
  if (miss.length > 15) lines.push(`… et ${miss.length - 15} autres`);
  if (deals.length) {
    lines.push('', `${deals.length} annonce${deals.length > 1 ? 's' : ''} en cours à 85 % de la cote ou moins, dont :`);
    for (const d of deals.slice(0, 3)) lines.push(`• ${d.card?.name} à ${dEur(d.price)} (${d.pct} %, ${d.source === 'vinted' ? 'Vinted' : d.auction ? 'enchère eBay' : 'eBay'}) <${d.url}>`);
  }
  return dCut(lines.join('\n'));
}
async function handleSlashCommand(interaction) {
  if (!interaction.isChatInputCommand?.() || !['cote', 'manque'].includes(interaction.commandName)) return;
  try {
    const userId = await discordSiteUser(interaction);
    if (!userId) {
      await interaction.reply({ content: "Commande réservée au compte Discord renseigné sur le site (Veille > Alertes Vinted > Ton ID Discord).", ephemeral: true });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    const content = interaction.commandName === 'cote'
      ? await slashCote(interaction.options.getString('carte') || '')
      : await slashManque(userId, interaction.options.getString('objectif') || '');
    await interaction.editReply({ content });
  } catch (e) {
    console.error(`commande /${interaction.commandName}:`, e.message);
    const msg = { content: '⚠️ Erreur : ' + publicError(e), ephemeral: true };
    if (interaction.deferred || interaction.replied) await interaction.editReply(msg).catch(() => {});
    else await interaction.reply(msg).catch(() => {});
  }
}

// Clic sur le bouton "📤 Transférer" d'une alerte Vinted : copie l'annonce
// dans le salon définitif configuré par l'utilisateur propriétaire de l'alerte,
// marque l'alerte comme traitée (dismissed, pour ne pas qu'elle ressurgisse) et
// retire le message original du salon d'alertes (transfert = déplacement).
async function handleVintedTransferButton(interaction) {
  if (!interaction.isButton() || !interaction.customId.startsWith('vinted_transfer_')) return;
  const alertId = parseInt(interaction.customId.slice('vinted_transfer_'.length), 10);
  if (isNaN(alertId)) return;
  // Seul un membre avec un vrai pouvoir de modération sur le salon peut transférer/
  // masquer l'alerte — sans ça, n'importe qui voyant le message pouvait cliquer.
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
    await interaction.reply({ content: "⚠️ Tu n'as pas la permission de faire ça.", ephemeral: true }).catch(() => {});
    return;
  }
  try {
    await interaction.deferUpdate();
    const alert = await dbGet(
      `SELECT va.*, vw.card_name AS watchName, vw.card_number AS watchNumber, vw.user_id AS userId
       FROM vinted_alerts va JOIN vinted_watches vw ON vw.id = va.watch_id
       WHERE va.id = ?`, [alertId]
    );
    if (!alert) return; // déjà transférée/supprimée entre-temps
    alert.verdict = await getCote(alert.watchName, alert.watchNumber).then(c => verdictFor(c, alert.price, alert.title)).catch(() => null);
    const cfg = await dbGet('SELECT channel_id, channel_name FROM vinted_transfer_config WHERE user_id = ?', [alert.userId]);
    if (!cfg?.channel_id) {
      await interaction.followUp({ content: "⚠️ Aucun salon définitif configuré — configure-le depuis l'onglet Alertes du site.", ephemeral: true });
      return;
    }
    const targetChannel = await discordClient.channels.fetch(cfg.channel_id).catch(() => null);
    if (!targetChannel) {
      await interaction.followUp({ content: '⚠️ Salon définitif introuvable (supprimé ?) — reconfigure-le depuis le site.', ephemeral: true });
      return;
    }
    await targetChannel.send({ embeds: [buildVintedEmbed(alert)] });
    await dbRun('UPDATE vinted_alerts SET dismissed = 1 WHERE id = ?', [alertId]);
    await interaction.message.delete().catch(() => {});
  } catch (e) { console.error('handleVintedTransferButton:', e.message); }
}

let cachedChannels = [];

async function refreshChannels() {
  if (!discordClient || !discordReady) return cachedChannels;
  try {
    const guild = await discordClient.guilds.fetch(GUILD_ID);
    await guild.channels.fetch();

    // Récupérer la position réelle de chaque catégorie
    const categoryPositions = {};
    guild.channels.cache
      .filter(c => c.type === 4) // GUILD_CATEGORY
      .forEach(c => { categoryPositions[c.id] = c.rawPosition; });

    cachedChannels = guild.channels.cache
      .filter(c => [0,5].includes(c.type) && !c.isThread())
      .map(c => ({
        id: c.id,
        name: c.name,
        type: c.type,
        parentName: c.parent?.name || null,
        parentId: c.parentId || null,
        parentPosition: c.parentId ? (categoryPositions[c.parentId] ?? 999) : -1,
        position: c.rawPosition
      }))
      .sort((a, b) => {
        // 1. Salons sans catégorie en premier (parentPosition = -1)
        if (a.parentPosition !== b.parentPosition) return a.parentPosition - b.parentPosition;
        // 2. Dans la même catégorie : ordre Discord
        return a.position - b.position;
      });
    console.log(`✅ ${cachedChannels.length} salons chargés`);
    return cachedChannels;
  } catch (err) { console.error('Erreur salons:', err.message); return cachedChannels; }
}

// Vérifie qu'un channelId envoyé par le client correspond bien à un salon du
// serveur Discord configuré (GUILD_ID) — sans ça, n'importe quel ID de salon
// était accepté tel quel, y compris sur un tout autre serveur où le bot serait présent.
async function isValidGuildChannel(channelId) {
  if (!channelId) return false;
  let list = cachedChannels;
  if (!list.length) list = await refreshChannels();
  return list.some(c => c.id === channelId);
}

async function sendDiscordBot(channelId, { cardName, ebayResults, searchParams }) {
  if (!discordClient || !discordReady) return { success:false, error:'Bot non connecté' };
  const results = ebayResults || [];
  const allPrices = results.map(r=>r.price).filter(p=>!isNaN(p) && p > 0);

  const avg = allPrices.length ? (allPrices.reduce((a,b)=>a+b,0)/allPrices.length).toFixed(2) : null;
  const sorted = [...allPrices].sort((a,b)=>a-b);
  const mid = Math.floor(sorted.length/2);
  const median = sorted.length ? (sorted.length%2 ? sorted[mid] : ((sorted[mid-1]+sorted[mid])/2)).toFixed(2) : null;
  const currency = results[0]?.currency || '€';
  const img = results.find(r=>r.img)?.img || null;

  try {
    const channel = await discordClient.channels.fetch(channelId);
    if (!channel) return { success:false, error:'Salon introuvable' };

    const embed = new EmbedBuilder()
      .setTitle(`🃏 ${cardName}`)
      .setColor(0xFFCB05)
      .setTimestamp()
      .setFooter({ text:`PokéBot • eBay • ${results.length} annonces analysées` });

    if (img) embed.setThumbnail(img);

    if (avg) {
      embed.addFields(
        { name:'📊 Moyenne',        value:`**${currency}${avg}**`,    inline:true },
        { name:'📈 Médiane',        value:`**${currency}${median}**`, inline:true },
        { name:'🔢 Nb annonces',    value:`**${results.length}**`,    inline:true }
      );
    } else {
      embed.addFields({ name:'📦 Résultats', value:'_Aucun résultat_' });
    }

    if ([15,16].includes(channel.type)) {
      await channel.threads.create({ name:`🃏 ${cardName}`, message:{ embeds:[embed] } });
    } else {
      await channel.send({ embeds:[embed] });
    }
    return { success:true };
  } catch (err) { return { success:false, error:publicError(err) }; }
}

// ─── EBAY OAUTH TOKEN ─────────────────────────────────────────────────────────
let _ebayToken = null;
let _ebayTokenExpiry = 0;

async function getEbayToken() {
  if (_ebayToken && Date.now() < _ebayTokenExpiry) return _ebayToken;
  const creds = Buffer.from(`${EBAY_CLIENT_ID}:${EBAY_CLIENT_SECRET}`).toString('base64');
  const res = await axios.post('https://api.ebay.com/identity/v1/oauth2/token',
    'grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope',
    {
      headers: {
        'Authorization': `Basic ${creds}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      timeout: 10000,
    }
  );
  _ebayToken = res.data.access_token;
  _ebayTokenExpiry = Date.now() + (res.data.expires_in - 60) * 1000;
  console.log('✅ Token eBay OAuth obtenu');
  return _ebayToken;
}

// ─── TRADUCTION NOMS FR → EN (pour PokémonTCG API) ───────────────────────────
// L'API PokémonTCG ne connaît que les noms anglais.
// On garde une table des mots-clés les plus courants dans les noms français.
const FR_TO_EN_WORDS = {
  'brillant': 'shining', 'brillante': 'shining',
  'obscur': 'dark', 'obscure': 'dark',
  'chromatique': 'shiny',
  'légendaire': 'legend',
  'équipe': 'team',
  'ex': 'ex', 'gx': 'gx', 'v': 'v', 'vmax': 'vmax', 'vstar': 'vstar',
  'mega': 'mega', 'méga': 'mega',
  'primo': 'prism star',
  'étoile': 'star',
  'delta': 'delta',
  'inversé': 'reverse',
  'holographique': 'holo', 'holo': 'holo',
  'rare': 'rare',
  'ultra': 'ultra',
  'secret': 'secret',
};

// Table des noms de Pokémon FR → EN les plus courants (ceux dont le nom diffère)
const POKEMON_FR_TO_EN = {
  'électhor': 'zapdos', 'sulfura': 'moltres', 'artikodin': 'articuno',
  'ronflex': 'snorlax', 'évoli': 'eevee', 'evoli': 'eevee',
  'scarabrute': 'scyther', 'lippoutou': 'jigglypuff',
  'bulbizarre': 'bulbasaur', 'herbizarre': 'ivysaur', 'florizarre': 'venusaur',
  'salamèche': 'charmander', 'reptincel': 'charmeleon', 'dracaufeu': 'charizard',
  'carapuce': 'squirtle', 'carabaffe': 'wartortle', 'tortank': 'blastoise',
  'métamorph': 'ditto', 'leveinard': 'chansey', 'kangaskhan': 'kangaskhan',
  'smogo': 'koffing', 'weezing': 'weezing', 'magicarpe': 'magikarp',
  'léviator': 'gyarados', 'lokhlass': 'lapras', 'kangourex': 'kangaskhan',
  'minidraco': 'dratini', 'draco': 'dragonair', 'dracolosse': 'dragonite',
  'mewtwo': 'mewtwo', 'mew': 'mew',
  'chenipan': 'caterpie', 'chrysacier': 'metapod', 'papilusion': 'butterfree',
  'aspicot': 'weedle', 'coconfort': 'kakuna', 'dardargnan': 'beedrill',
  'roucool': 'pidgey', 'roucoups': 'pidgeotto', 'roucarnage': 'pidgeot',
  'rattata': 'rattata', 'rattatac': 'raticate',
  'piafabec': 'spearow', 'rapasdepic': 'fearow',
  'abo': 'ekans', 'arbok': 'arbok',
  'pikachu': 'pikachu', 'raichu': 'raichu',
  'sabelette': 'sandshrew', 'sablaireau': 'sandslash',
  'nidoran': 'nidoran', 'nidorina': 'nidorina', 'nidoqueen': 'nidoqueen',
  'nidorino': 'nidorino', 'nidoking': 'nidoking',
  'mélofée': 'clefairy', 'melodelfe': 'clefable',
  'goupix': 'vulpix', 'feunard': 'ninetales',
  'rondoudou': 'jigglypuff', 'grodoudou': 'wigglytuff',
  'nosferapti': 'zubat', 'nosferalto': 'golbat',
  'mystherbe': 'oddish', 'ortide': 'gloom', 'rafflesia': 'vileplume',
  'paras': 'paras', 'parasect': 'parasect',
  'mimitoss': 'venonat', 'aéromite': 'venomoth',
  'taupiqueur': 'diglett', 'triopikeur': 'dugtrio',
  'miaouss': 'meowth', 'persian': 'persian',
  'psykokwak': 'psyduck', 'akwakwak': 'golduck',
  'férosinge': 'mankey', 'colossinge': 'primeape',
  'caninos': 'growlithe', 'arcanin': 'arcanine',
  'abra': 'abra', 'kadabra': 'kadabra', 'alakazam': 'alakazam',
  'machoc': 'machop', 'machopeur': 'machoke', 'mackogneur': 'machamp',
  'chetiflor': 'bellsprout', 'boustiflor': 'weepinbell', 'empiflor': 'victreebel',
  'tentacool': 'tentacool', 'tentacruel': 'tentacruel',
  'racaillou': 'geodude', 'gravalanch': 'graveler', 'grolem': 'golem',
  'ponyta': 'ponyta', 'galopa': 'rapidash',
  'ramoloss': 'slowpoke', 'flagadoss': 'slowbro',
  'magneti': 'magnemite', 'magneton': 'magneton',
  'canarticho': "farfetch'd", 'doduo': 'doduo', 'dodrio': 'dodrio',
  'otaria': 'seel', 'lamantine': 'dewgong',
  'tadmorv': 'grimer', 'grotadmorv': 'muk',
  'kokiyas': 'shellder', 'cloyster': 'cloyster',
  'fantominus': 'gastly', 'spectrum': 'haunter', 'ectoplasma': 'gengar',
  'onix': 'onix', 'soporifik': 'drowzee', 'hypnomade': 'hypno',
  'krabby': 'krabby', 'krabboss': 'kingler',
  'voltorbe': 'voltorb', 'électrode': 'electrode',
  'noeunoeuf': 'exeggcute', 'noadkoko': 'exeggutor',
  'osselait': 'cubone', 'ossatueur': 'marowak',
  'kicklee': 'hitmonlee', 'tygnon': 'hitmonchan',
  'excelangue': 'lickitung', 'sapereau': 'koffing',
  'rhinocorne': 'rhyhorn', 'rhinoféros': 'rhydon',
  'saquedeneu': 'tangela', 'tauros': 'tauros',
  'hypotrempe': 'horsea', 'hypocean': 'seadra',
  'poissirène': 'goldeen', 'poissoroy': 'seaking',
  'stari': 'staryu', 'staross': 'starmie',
  'morpheo': "mr. mime", 'insécateur': 'scyther',
  'élektek': 'electabuzz', 'magmar': 'magmar',
  'scarabrute': 'pinsir', 'tauros': 'tauros',
  'métamorph': 'ditto',
  'évoli': 'eevee', 'aquali': 'vaporeon', 'voltali': 'jolteon', 'pyroli': 'flareon',
  'porygon': 'porygon', 'amonita': 'omanyte', 'amonistar': 'omastar',
  'kabuto': 'kabuto', 'kabutops': 'kabutops', 'ptéra': 'aerodactyl',
  // Gen 2+
  'magnézone': 'magnezone', 'lucario': 'lucario', 'garchomp': 'garchomp',
  'rayquaza': 'rayquaza', 'groudon': 'groudon', 'kyogre': 'kyogre',
  'lugia': 'lugia', 'ho-oh': 'ho-oh', 'suicune': 'suicune',
  'entei': 'entei', 'raikou': 'raikou', 'tyranocif': 'tyranitar',
  'méga-rayquaza': 'mega rayquaza', 'méga rayquaza': 'mega rayquaza',
};

function translateCardName(frName) {
  if (!frName) return frName;
  let name = frName.toLowerCase().trim();

  // Remplacer les noms de Pokémon connus
  for (const [fr, en] of Object.entries(POKEMON_FR_TO_EN)) {
    if (name.includes(fr)) {
      name = name.replace(fr, en);
    }
  }

  // Remplacer les mots-clés FR → EN
  for (const [fr, en] of Object.entries(FR_TO_EN_WORDS)) {
    name = name.replace(new RegExp(`\\b${fr}\\b`, 'gi'), en);
  }

  // Capitaliser chaque mot
  return name.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

// ─── POKÉMON TCG API (fallback prix TCGPlayer) ────────────────────────────────
async function searchPokemonTCG({ cardName, cardNumber }) {
  if (!POKEMONTCG_API_KEY) throw new Error('Pas de clé PokémonTCG');

  // Nettoyer le numéro : "56/73" → "56", "025" → "25"
  const cleanNumber = cardNumber
    ? cardNumber.replace(/\/.*/, '').replace(/^0+(?=\d)/, '')
    : '';

  // Traduire le nom FR → EN si nécessaire
  const enName = translateCardName(cardName);
  console.log(`🔤 TCG : "${cardName}" → "${enName}"`);

  async function fetchCards(q) {
    const res = await axios.get('https://api.pokemontcg.io/v2/cards', {
      params: { q, pageSize: 5, orderBy: '-set.releaseDate' },
      headers: { 'X-Api-Key': POKEMONTCG_API_KEY },
      timeout: 10000,
    });
    return res.data.data || [];
  }

  let cards = [];

  // 1. Avec nom traduit + numéro
  if (cleanNumber) {
    try {
      cards = await fetchCards(`name:"${enName}" number:"${cleanNumber}"`);
      console.log(`🔍 TCG [${enName} #${cleanNumber}] : ${cards.length} carte(s)`);
    } catch {}
  }

  // 2. Nom traduit seul
  if (!cards.length) {
    cards = await fetchCards(`name:"${enName}"`);
    console.log(`🔍 TCG [${enName}] : ${cards.length} carte(s)`);
  }

  // 3. Si toujours rien et le nom a changé, essai avec le premier mot du nom anglais
  if (!cards.length && enName !== cardName) {
    const firstWord = enName.split(' ')[0];
    cards = await fetchCards(`name:"${firstWord}"`);
    console.log(`🔍 TCG [${firstWord}] : ${cards.length} carte(s)`);
  }

  if (!cards.length) throw new Error('Carte non trouvée dans PokémonTCG API');

  const card = cards[0];
  const tcgPrices = card.tcgplayer?.prices || {};
  const sets = Object.entries(tcgPrices);
  if (!sets.length) throw new Error('Pas de prix TCGPlayer pour cette carte');

  const results = [];
  for (const [variant, p] of sets) {
    const variantLabel = variant === 'normal' ? '' : ` (${variant})`;
    const priceVal = p.market || p.mid || p.low;
    if (!priceVal) continue;
    results.push({
      title: `${card.name}${variantLabel} — ${card.set?.name || ''} · ${card.number || ''}`,
      price: priceVal,
      currency: '$',
      priceFormatted: `$${priceVal.toFixed(2)}`,
      date: 'TCGPlayer market',
      link: card.tcgplayer?.url || '',
      img: card.images?.small || '',
      condition: `Low: $${p.low?.toFixed(2)||'?'} · Mid: $${p.mid?.toFixed(2)||'?'} · High: $${p.high?.toFixed(2)||'?'}`,
      country: 'US',
      source: 'tcgplayer',
    });
  }

  console.log(`✅ PokémonTCG API : ${results.length} prix TCGPlayer pour "${enName}"`);
  return { results, cardImg: card.images?.large || card.images?.small || '' };
}

// ─── EBAY BROWSE API — ventes actives ET sold items ──────────────────────────
async function searchEbayBrowse({ cardName, cardNumber, country, maxResults, graded, gradedOnly=false, cardLang='', condition='', priceMin=null, priceMax=null, sortOrder='price', serieNamesEn=[] }) {
  const marketplaceId = EBAY_GLOBAL_ID[country] || 'EBAY-FR';
  const currency = CURRENCY_BY_COUNTRY[country] || '€';
  const token = await getEbayToken();

  const numForQuery = queryNumber(cardNumber);
  const q1 = [cardName, numForQuery].filter(Boolean).join(' ');

  async function browseQuery(marketplace, queryStr) {
    const params = new URLSearchParams({
      q: queryStr,
      category_ids: '183454',
      sort: sortOrder || 'price',
      limit: '200',
      fieldgroups: 'MATCHING_ITEMS',
    });

    // Combiner les filtres en un seul paramètre filter
    const filters = [];
    if (condition) filters.push(`conditionIds:{${condition}}`);
    if (priceMin !== null || priceMax !== null) {
      const min = priceMin ?? 0;
      const max = priceMax ?? 99999;
      filters.push(`price:[${min}..${max}]`);
    }
    if (filters.length) params.append('filter', filters.join(','));

    countEbayApiCall(); // compté aussi pour le plafond journalier
    const res = await axios.get(`https://api.ebay.com/buy/browse/v1/item_summary/search?${params}`, {
      timeout: 20000,
      headers: {
        'Authorization': `Bearer ${token}`,
        'X-EBAY-C-MARKETPLACE-ID': marketplace,
        'Accept': 'application/json',
      },
    });
    const all = res.data?.itemSummaries || [];
    if (all.length) console.log(`  Browse (${marketplace}) bruts[0]: "${all[0]?.title}"`);
    return all;
  }

  // Essai 1 : marketplace cible
  let items = await browseQuery(marketplaceId, q1);

  // Essai 2 : sans filtre pays → retry EBAY-US si 0
  if (!items.length && country !== 'US') {
    console.log(`🔄 Browse 0 résultats sur ${marketplaceId}, retry EBAY-US…`);
    items = await browseQuery('EBAY-US', q1);
    console.log(`  Browse EBAY-US fallback : ${items.length} bruts`);
  }

  const { nameWords, numClean, matchesCard } = buildCardFilter(cardName, cardNumber);

  let filtered = items.filter(item => matchesCard(item.title || ''));
  console.log(`  Browse filtre nom [${nameWords.join('+')}] num[${numClean}] : ${filtered.length}/${items.length} passés`);

  if (!filtered.length && numClean) {
    filtered = items.filter(item => nameWords.every(w => (item.title||'').toLowerCase().includes(w)));
    console.log(`  Browse retry nom seul : ${filtered.length} passés`);
  }
  if (!filtered.length) { filtered = items; }

  if (gradedOnly) {
    filtered = filtered.filter(item => isGraded(item.title, item.condition));
  } else if (!graded) {
    filtered = filtered.filter(item => !isGraded(item.title, item.condition));
  }
  filtered = filtered.filter(item => !isNonCardListing(item.title || '', cardNumber));
  filtered = filterByLang(filtered, cardLang, item => item.title, serieNamesEn);
  filtered.sort((a, b) => parseFloat(a.price?.value||0) - parseFloat(b.price?.value||0));

  const results = filtered.map(item => {
    const price = parseFloat(item.price?.value || 0);
    const itemCurrency = item.price?.currency || 'EUR';
    const cur = itemCurrency === 'EUR' ? '€' : itemCurrency === 'GBP' ? '£' : itemCurrency === 'USD' ? '$' : currency;
    // Exclure les enchères en cours (buyingOptions = AUCTION sans FIXED_PRICE)
    const buyingOptions = item.buyingOptions || [];
    const isAuctionOnly = buyingOptions.includes('AUCTION') && !buyingOptions.includes('FIXED_PRICE');
    if (isAuctionOnly) return null; // ← exclure enchères en cours
    return {
      title: item.title || '',
      price, currency: cur,
      priceFormatted: `${cur}${price.toFixed(2)}`,
      date: '',
      link: item.itemWebUrl || '',
      img: item.image?.imageUrl || (item.thumbnailImages?.[0]?.imageUrl) || '',
      condition: item.condition || '',
      country,
      isSold: false,    // annonce active, pas une vente terminée
      isAuction: buyingOptions.includes('AUCTION'),
    };
  }).filter(r => r && r.price > 0);

  console.log(`✅ Browse API : ${items.length} bruts → ${filtered.length} filtrés → ${results.length} résultats`);
  return { results, isSold: false };
}

// ─── EBAY FINDING API — ventes terminées ─────────────────────────────────────
// Finding API est parfois en 503 sur EBAY-FR. On essaie le pays demandé puis EBAY-US en fallback.
// Catégories : 183454 (Trading Cards FR/DE/IT...), 2536 (Trading Card Games US)
async function searchEbayFinding({ cardName, cardNumber, country, maxResults, daysBack, graded, cardLang='', signal=null, serieNamesEn=[] }) {
  const currency = CURRENCY_BY_COUNTRY[country] || '€';
  const numForQuery = queryNumber(cardNumber);
  const q = [cardName, numForQuery, graded ? 'PSA BGS CGC' : ''].filter(Boolean).join(' ');

  // Liste des endpoints à essayer dans l'ordre
  const primaryId = EBAY_GLOBAL_ID[country] || 'EBAY-FR';
  const combos = primaryId !== 'EBAY-US'
    ? [{ globalId: primaryId, catId: '183454' }, { globalId: 'EBAY-US', catId: '2536' }, { globalId: 'EBAY-US', catId: '183454' }]
    : [{ globalId: 'EBAY-US', catId: '2536' }, { globalId: 'EBAY-US', catId: '183454' }];

  let root = null;
  for (const combo of combos) {
    let url = `https://svcs.ebay.com/services/search/FindingService/v1`;
    url += `?OPERATION-NAME=findCompletedItems`;
    url += `&SERVICE-VERSION=1.0.0`;
    url += `&SECURITY-APPNAME=${encodeURIComponent(EBAY_CLIENT_ID)}`;
    url += `&RESPONSE-DATA-FORMAT=JSON`;
    url += `&GLOBAL-ID=${combo.globalId}`;
    url += `&keywords=${encodeURIComponent(q)}`;
    url += `&categoryId=${combo.catId}`;
    url += `&itemFilter(0).name=SoldItemsOnly&itemFilter(0).value=true`;
    url += `&sortOrder=EndTimeSoonest`;
    url += `&paginationInput.entriesPerPage=${Math.min(maxResults * 5, 100)}`;
    url += `&outputSelector(0)=PictureURLLarge`;
    if (daysBack < 9999) {
      const from = new Date(Date.now() - daysBack * 86400000).toISOString();
      url += `&itemFilter(1).name=EndTimeFrom&itemFilter(1).value=${encodeURIComponent(from)}`;
    }
    console.log(`🔍 Finding API : ${q} (${combo.globalId} cat=${combo.catId})`);
    try {
      const res = await axios.get(url, { timeout: 15000, signal, headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': '*/*' } });
      const r = res.data?.findCompletedItemsResponse?.[0];
      const ack = r?.ack?.[0];
      const total = parseInt(r?.paginationOutput?.[0]?.totalEntries?.[0] || '0');
      const items = (r?.searchResult?.[0]?.item || []).length;
      console.log(`  Finding ${combo.globalId} ack=${ack} total=${total} items=${items}`);
      if (ack === 'Success' || ack === 'Warning') { root = r; break; }
    } catch (err) {
      console.log(`  Finding ${combo.globalId} échoué: ${err.response?.status || err.message}`);
    }
  }

  if (!root) throw new Error('Finding API: tous les endpoints ont échoué (503/erreur)');

  const rawItems = root?.searchResult?.[0]?.item || [];

  // Filtre strict : TOUS les mots du nom ET le numéro de carte doivent être dans le titre
  const { nameWords, numClean, matchesCard } = buildCardFilter(cardName, cardNumber);

  let filtered = rawItems.filter(item => matchesCard(item.title?.[0] || ''));
  console.log(`  Finding filtre nom [${nameWords.join('+')}] num[${numClean}] : ${filtered.length}/${rawItems.length} passés`);

  // Si 0 résultats avec nom+numéro → essai avec nom seul (le numéro n'est pas toujours dans le titre)
  if (!filtered.length && numClean) {
    filtered = rawItems.filter(item => {
      const t = (item.title?.[0] || '').toLowerCase();
      return nameWords.every(w => t.includes(w));
    });
    console.log(`  Finding retry nom seul : ${filtered.length} passés`);
  }

  // Pas de fallback "tout accepter" — si 0 résultats, on renvoie vide

  if (!graded) {
    filtered = filtered.filter(item => !isGraded(item.title?.[0], item.condition?.[0]));
  } else {
    const gradedOnly = filtered.filter(item => isGraded(item.title?.[0], item.condition?.[0]));
    if (gradedOnly.length > 0) filtered = gradedOnly;
  }

  // Filtre langue
  filtered = filterByLang(filtered, cardLang, item => item.title?.[0] || '', serieNamesEn);

  // Filtre ventes réussies : sellingState doit être EndedWithSales (enchère) ou Completed (prix fixe)
  // Si le champ est absent on garde l'item (SoldItemsOnly=true côté API suffit)
  const soldFiltered = filtered.filter(item => {
    const state = item.sellingStatus?.[0]?.sellingState?.[0];
    if (!state) return true; // champ absent → on fait confiance au filtre SoldItemsOnly de l'API
    return state === 'EndedWithSales' || state === 'Completed';
  });
  // Appliquer seulement si ça ne vide pas tout
  if (soldFiltered.length > 0) filtered = soldFiltered;

  const results = filtered.slice(0, maxResults).map(item => {
    const priceVal = item.sellingStatus?.[0]?.currentPrice?.[0]?.['__value__'];
    const price = parseFloat(priceVal || 0);
    const title = item.title?.[0] || '';
    const link = item.viewItemURL?.[0] || '';
    const img = item.pictureURLLarge?.[0] || item.galleryURL?.[0] || '';
    const endTime = item.listingInfo?.[0]?.endTime?.[0] || '';
    const cond = item.condition?.[0]?.conditionDisplayName?.[0] || '';
    return {
      title, price, currency,
      priceFormatted: `${currency}${price.toFixed(2)}`,
      date: endTime ? new Date(endTime).toLocaleDateString('fr-FR') : '',
      link, img, condition: cond, country,
      isSold: true,   // ✅ vente réussie (SoldItemsOnly=true côté API)
    };
  }).filter(r => r.price > 0);

  const states = rawItems.map(i => i.sellingStatus?.[0]?.sellingState?.[0] || 'n/a').slice(0,5);
  console.log(`✅ Finding API : ${rawItems.length} bruts → ${filtered.length} filtrés → ${results.length} résultats pour "${q}" | states: ${states.join(',')}`);
  return results;
}

// ─── EBAY SCRAPE — ventes terminées & vendues (LH_Sold=1) ────────────────────
// Scraping direct de la page eBay "objets vendus" — ne nécessite aucun scope OAuth.
// Contournement fiable quand Finding API est en 503.
async function searchEbayScrape({ cardName, cardNumber, country, maxResults, daysBack, graded, cardLang='', signal=null, serieNamesEn=[] }) {
  const domain = EBAY_DOMAIN[country] || 'ebay.fr';
  const currency = CURRENCY_BY_COUNTRY[country] || '€';

  const numForQuery = queryNumber(cardNumber);
  const q = [cardName, numForQuery, graded ? 'PSA BGS CGC' : ''].filter(Boolean).join(' ');

  // LH_Sold=1 seul = ventes réussies uniquement (sans LH_Complete qui inclut les invendus)
  const url = `https://www.${domain}/sch/i.html?_nkw=${encodeURIComponent(q)}&LH_Sold=1&_sacat=183454&_sop=13`;
  console.log(`🔍 eBay Scrape ventes terminées : ${url}`);

  const response = await axios.get(url, {
    timeout: 15000,
    signal,
    decompress: true,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
      'Accept-Language': 'fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7',
      'Accept-Encoding': 'gzip, deflate, br',
      'Referer': `https://www.${domain}/sch/i.html`,
      'sec-ch-ua': '"Google Chrome";v="125", "Chromium";v="125", "Not.A/Brand";v="24"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'same-origin',
      'Sec-Fetch-User': '?1',
      'Upgrade-Insecure-Requests': '1',
      'Cache-Control': 'max-age=0',
      'Connection': 'keep-alive',
    },
    maxRedirects: 5,
  });

  // Détection blocage eBay : CAPTCHA ou page vide
  const html = response.data;
  if (typeof html === 'string' && (html.includes('captcha') || html.includes('robot') || html.includes('blocked'))) {
    throw new Error('eBay scrape bloqué (CAPTCHA détecté)');
  }

  const $ = cheerio.load(html);

  // Vérifier qu'on a bien une vraie page de résultats
  const totalText = $('.srp-controls__count-heading').text().trim();
  if (totalText) console.log(`📊 eBay Scrape : ${totalText}`);

  const { nameWords, numClean, matchesCard: matchesCardScrape } = buildCardFilter(cardName, cardNumber);

  const rawResults = [];

  // Nouveau design eBay FR : li.s-card
  const newDesignItems = $('li.s-card');
  if (newDesignItems.length > 0) {
    console.log(`  eBay Scrape : nouveau design (li.s-card) — ${newDesignItems.length} éléments`);
    newDesignItems.each((i, el) => {
      const titleEl = $(el).find('.s-card__title .su-styled-text:not(.clipped), .s-card__title span:first-child');
      const title = titleEl.first().text().trim();
      if (!title || /shop on ebay|annonce sponsoris/i.test(title)) return;

      const priceRaw = $(el).find('.s-card__price').text().trim();
      const priceClean = priceRaw.replace(/[A-Za-z€$£\s]/g, '').trim();
      let priceNorm;
      if (/^\d{1,3}(\.\d{3})*(,\d{2})?$/.test(priceClean)) {
        priceNorm = priceClean.replace(/\./g, '').replace(',', '.');
      } else if (/^\d{1,3}(,\d{3})*(\.\d{2})?$/.test(priceClean)) {
        priceNorm = priceClean.replace(/,/g, '');
      } else {
        priceNorm = priceClean.replace(',', '.');
      }
      const price = parseFloat(priceNorm);
      if (isNaN(price) || price <= 0) return;

      const date = $(el).find('.s-card__caption span').text().trim();
      const link = $(el).find('a.s-card__link').attr('href') || '';
      const img = $(el).find('img.s-card__image, .s-card__media-wrapper img').attr('src') || '';
      const cond = $(el).find('.s-card__subtitle').text().trim().split('|')[0].trim();

      rawResults.push({ title, price, date, link, img, condition: cond, offerAccepted: OFFER_ACCEPTED_RE.test($(el).text()) });
    });
  }

  // Ancien design eBay : li.s-item (fallback)
  if (rawResults.length === 0) {
    console.log(`  eBay Scrape : ancien design (li.s-item)`);
    $('.s-item').each((i, el) => {
      const title = $(el).find('.s-item__title').text().trim();
      if (!title || title === 'Shop on eBay') return;

      const priceText = $(el).find('.s-item__price').first().text().trim();
      const price = parseFloat(priceText.replace(/[^0-9.,]/g, '').replace(/,(?=\d{3}([.,]|$))/g, '').replace(',', '.'));
      if (isNaN(price) || price <= 0) return;

      const date = $(el).find('.s-item__ended-date, .s-item__listingDate, .s-item__caption--signal, .POSITIVE').text().trim();
      const link = $(el).find('a.s-item__link').attr('href') || '';
      const img = $(el).find('.s-item__image-img').attr('src') || $(el).find('.s-item__image-img').attr('data-src') || '';
      const cond = $(el).find('.SECONDARY_INFO').text().trim();

      rawResults.push({ title, price, date, link, img, condition: cond, offerAccepted: OFFER_ACCEPTED_RE.test($(el).text()) });
    });
  }

  // Filtre nom strict
  let filtered = rawResults.filter(item => matchesCardScrape(item.title));
  if (!filtered.length && numClean) {
    filtered = rawResults.filter(item => nameWords.every(w => item.title.toLowerCase().includes(w)));
  }

  // Filtre gradées
  if (!graded) {
    filtered = filtered.filter(item => !isGraded(item.title, item.condition));
  } else {
    const gradedOnly = filtered.filter(item => isGraded(item.title, item.condition));
    if (gradedOnly.length > 0) filtered = gradedOnly;
  }

  // Filtre langue
  filtered = filterByLang(filtered, cardLang, item => item.title, serieNamesEn);

  const results = filtered.slice(0, maxResults).map(item => ({
    ...item,
    currency,
    priceFormatted: `${currency}${item.price.toFixed(2)}`,
    country,
    isSold: true,   // ✅ vente réussie confirmée (LH_Sold=1)
  }));
  console.log(`✅ eBay Scrape : ${rawResults.length} bruts → ${filtered.length} filtrés → ${results.length} résultats`);
  return results;
}

// ─── TCGDEX API — prix CardMarket en € (source principale) ───────────────────
async function searchTCGdex({ cardName, cardNumber, maxResults=10 }) {
  const enName = translateCardName(cardName);

  async function fetchCards(params) {
    const qs = new URLSearchParams(params).toString();
    const res = await axios.get(`https://api.tcgdex.net/v2/en/cards?${qs}`, { timeout: 10000 });
    return Array.isArray(res.data) ? res.data : [];
  }

  async function fetchCardDetail(id) {
    const res = await axios.get(`https://api.tcgdex.net/v2/en/cards/${id}`, { timeout: 10000 });
    return res.data;
  }

  let cards = [];
  const numClean = cardNumber ? cardNumber.replace(/\/.*/, '').replace(/^0+(?=\d)/, '') : '';

  // 1. Nom FR + numéro
  if (numClean) {
    try { cards = await fetchCards({ name: cardName, localId: numClean }); } catch {}
    if (!cards.length) {
      try { cards = await fetchCards({ name: enName, localId: numClean }); } catch {}
    }
  }
  // 2. Nom EN + numéro
  if (!cards.length && numClean) {
    try { cards = await fetchCards({ name: enName, localId: numClean }); } catch {}
  }
  // 3. Nom FR seul
  if (!cards.length) { try { cards = await fetchCards({ name: cardName }); } catch {} }
  // 4. Nom EN seul
  if (!cards.length) { try { cards = await fetchCards({ name: enName }); } catch {} }
  // 5. Premier mot significatif du nom EN (ex: "Shining Rayquaza" → "Rayquaza" si 0 résultats)
  if (!cards.length) {
    const words = enName.split(' ').filter(w => w.length > 3);
    for (const w of words) {
      try { cards = await fetchCards({ name: w }); } catch {}
      if (cards.length) break;
    }
  }

  if (!cards.length) throw new Error(`TCGdex : carte "${cardName}" non trouvée`);

  const details = await Promise.all(
    cards.slice(0, maxResults).map(c => fetchCardDetail(c.id).catch(() => null))
  );

  const results = [];
  for (const card of details) {
    if (!card) continue;
    const cm = card.pricing?.cardmarket;
    if (!cm) continue;
    const trend = cm.trend || cm.avg7 || cm.avg30 || cm.avg;
    const avg30 = cm.avg30 || cm.avg;
    const low   = cm.low;
    if (!trend && !avg30) continue;
    const mainPrice = trend || avg30;
    const cardImg = card.image ? `${card.image}/high.webp` : '';
    const cardLink = `https://www.cardmarket.com/fr/Pokemon/Products/Singles?searchString=${encodeURIComponent(card.name)}`;
    results.push({
      title: `${card.name} — ${card.set?.name || ''} · ${card.localId || ''}`,
      price: mainPrice,
      currency: '€',
      priceFormatted: `€${mainPrice.toFixed(2)}`,
      date: cm.updated ? new Date(cm.updated).toLocaleDateString('fr-FR') : 'CardMarket',
      link: cardLink,
      img: cardImg,
      condition: [
        `Tendance: €${(trend||0).toFixed(2)}`,
        `Moy.30j: €${(avg30||0).toFixed(2)}`,
        `Bas: €${(low||0).toFixed(2)}`,
      ].join(' · '),
      country: 'EU',
      source: 'cardmarket',
    });
  }

  if (!results.length) throw new Error('TCGdex : aucun prix CardMarket disponible');
  console.log(`✅ TCGdex/CardMarket : ${results.length} résultats pour "${cardName}"`);
  return { results, cardImg: results[0]?.img || '' };
}

// ─── PUPPETEER STEALTH — ventes terminées & vendues (méthode principale) ──────
// Utilise puppeteer-extra + stealth plugin pour contourner la détection eBay.
// Scrape LH_Sold=1&LH_Complete=1 = uniquement les ventes réussies.

let _puppeteerAvail = null;

// Circuit breaker : skip les méthodes qui échouent en boucle.
// Finding API / Scrape échouent à 100% depuis le début de la session (403/418
// systématiques) — chaque tentative ajoute des requêtes eBay inutiles qui ne
// font qu'aggraver le blocage anti-bot sans jamais rien retourner. Seuil à 1
// échec (au lieu de 3) et cooldown à 20 min (au lieu de 5) pour couper le
// gaspillage : dès qu'une méthode échoue une fois, on ne la retente pas avant
// 20 min, ce qui divise fortement le volume de requêtes par recherche.
const _cbFails = new Map(); // method -> { fails, resetAt }
const CB_THRESHOLD = 1;
const CB_COOLDOWN_MS = 20 * 60_000;
function cbShouldSkip(method) {
  const e = _cbFails.get(method);
  if (!e) return false;
  if (Date.now() > e.resetAt) { _cbFails.delete(method); return false; }
  return e.fails >= CB_THRESHOLD;
}
function cbRecord(method, ok, cooldownMs = CB_COOLDOWN_MS) {
  if (ok) { _cbFails.delete(method); return; }
  const prev = _cbFails.get(method) || { fails: 0, resetAt: Date.now() + cooldownMs };
  prev.fails++;
  prev.resetAt = Date.now() + cooldownMs; // repousse le cooldown à chaque nouvel échec
  _cbFails.set(method, prev);
}

async function checkPlaywright() {
  if (_puppeteerAvail !== null) return _puppeteerAvail;
  try {
    require('puppeteer-extra');
    require('puppeteer-extra-plugin-stealth');
    _puppeteerAvail = true;
    console.log('✅ Puppeteer stealth disponible');
  } catch {
    _puppeteerAvail = false;
    console.warn('⚠️  Puppeteer stealth non installé. Lance: npm install puppeteer puppeteer-extra puppeteer-extra-plugin-stealth');
  }
  return _puppeteerAvail;
}

const _UA_LIST = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
];
function randUA() { return _UA_LIST[Math.floor(Math.random() * _UA_LIST.length)]; }
function randDelay(min=800, max=2200) { return new Promise(r => setTimeout(r, min + Math.random() * (max - min))); }

// ── Browser singleton ── Chromium reste ouvert entre les recherches ──────────
let _browser = null;
let _browserLaunching = null;

// Après un arrêt "sale" (kill forcé, verrou supprimé à la main), Chrome marque
// son profil comme "Crashed" et restaure automatiquement tous les onglets
// ouverts au prochain lancement — d'où l'accumulation d'onglets observée.
// On force le profil à se déclarer "fermé proprement" avant chaque lancement
// pour désactiver cette restauration.
function sanitizeChromeProfile(userDataDir) {
  try {
    const prefsPath = path.join(userDataDir, 'Default', 'Preferences');
    if (!fs.existsSync(prefsPath)) return;
    const prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
    if (prefs.profile) {
      prefs.profile.exit_type = 'Normal';
      prefs.profile.exited_cleanly = true;
    }
    if (prefs.session) {
      prefs.session.restore_on_startup = 5; // 5 = ne rien restaurer (nouvelle page vierge)
    }
    fs.writeFileSync(prefsPath, JSON.stringify(prefs));
  } catch (e) {
    console.warn('⚠️  sanitizeChromeProfile:', e.message);
  }
}

// Chromium fermé après quelques minutes sans utilisation pour rendre sa mémoire
// (plusieurs centaines de Mo, beaucoup sur le Raspberry Pi 3 et son 1 Go) ; il est
// relancé automatiquement à la prochaine recherche.
const BROWSER_IDLE_CLOSE_MS = 3 * 60 * 1000;
let _browserLastUse = 0;
setInterval(async () => {
  if (!_browser || _browserLaunching || Date.now() - _browserLastUse < BROWSER_IDLE_CLOSE_MS) return;
  try {
    const pages = await _browser.pages();
    if (pages.length > 1) return; // une page est encore ouverte : en cours d'utilisation
    const b = _browser; _browser = null;
    await b.close();
    console.log('💤 Chromium fermé (inactif)');
  } catch {}
}, 60 * 1000);

async function getBrowser() {
  _browserLastUse = Date.now();
  if (_browser) {
    try { await _browser.pages(); return _browser; }
    catch {
      // La référence est morte, mais le PROCESSUS Chrome peut encore tourner et
      // tenir le verrou du profil — on tente de le fermer avant de l'abandonner,
      // sinon le prochain lancement échoue avec "Failed to launch" (verrou pris).
      try { await _browser.close(); } catch {}
      _browser = null;
    }
  }
  if (_browserLaunching) return _browserLaunching;
  const puppeteer = require('puppeteer-extra');
  const StealthPlugin = require('puppeteer-extra-plugin-stealth');
  puppeteer.use(StealthPlugin());
  const userDataDir = path.join(__dirname, '.puppeteer-profile');
  // Trouver Chrome disponible dans le cache puppeteer
  const cacheRoot = path.join(process.env.USERPROFILE || process.env.HOME || '', '.cache', 'puppeteer', 'chrome');
  let executablePath;
  // 1. Cache puppeteer
  if (fs.existsSync(cacheRoot)) {
    const versions = fs.readdirSync(cacheRoot).filter(d => d.startsWith('win64-') && !d.endsWith('.zip'));
    for (const v of versions.sort().reverse()) {
      const candidate = path.join(cacheRoot, v, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(candidate)) { executablePath = candidate; break; }
    }
  }
  // 2. Chrome système Windows (fallback)
  if (!executablePath) {
    const systemPaths = [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ];
    for (const p of systemPaths) {
      if (fs.existsSync(p)) { executablePath = p; console.log(`✅ Chrome système trouvé : ${p}`); break; }
    }
  }
  // 3. Linux (Raspberry Pi…) : Chromium du système — le Chrome de Puppeteer n'existe
  // pas pour ARM. CHROME_PATH dans .env permet de forcer un autre chemin.
  if (!executablePath) {
    for (const p of [process.env.CHROME_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].filter(Boolean)) {
      if (fs.existsSync(p)) { executablePath = p; console.log(`✅ Chromium système trouvé : ${p}`); break; }
    }
  }
  if (!executablePath) console.warn('⚠️  Aucun Chrome/Edge trouvé — Puppeteer utilisera son propre binaire');
  // headless testé sans succès contre le mur anti-bot eBay (même blocage) — on
  // revient à headless pour éviter l'ouverture de fenêtres visibles pour rien.
  sanitizeChromeProfile(userDataDir);
  _browserLaunching = puppeteer.launch({
    headless: true,
    userDataDir,
    ...(executablePath ? { executablePath } : {}),
    args: [
      '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
      '--disable-blink-features=AutomationControlled',
      '--disable-features=IsolateOrigins,site-per-process',
      '--flag-switches-begin', '--disable-site-isolation-trials', '--flag-switches-end',
      '--no-restore-last-session', '--no-first-run',
      // Raspberry Pi : pas de carte graphique (pilote vc4, piste des arrêts brutaux du 12 oct. 2026)
      // et moins de processus Chromium en parallèle, pour limiter les pics de charge
      // Cache disque de Chromium limité à 32 Mo (4 déc. 2026 : profil à 358 Mo sur une carte SD pleine)
      ...(process.platform === 'linux' && process.arch === 'arm64' ? ['--disable-gpu', '--renderer-process-limit=2', '--disk-cache-size=33554432'] : []),
    ],
    ignoreDefaultArgs: ['--enable-automation'],
  }).then(async b => {
    _browser = b; _browserLaunching = null;
    // Fermer tout onglet restauré/résiduel (défense en profondeur, en plus du
    // sanitize des Preferences) pour ne garder que le navigateur nu.
    try {
      const pages = await b.pages();
      if (pages.length > 1) {
        console.log(`🧹 ${pages.length} onglet(s) au démarrage — fermeture des résiduels`);
        for (const p of pages.slice(1)) await p.close().catch(() => {});
      }
    } catch {}
    await importEbayCookies(b);
    return b;
  }).catch(e => { _browserLaunching = null; throw e; });
  return _browserLaunching;
}

// Session eBay venant d'un autre ordinateur : le profil Chrome de Windows est
// chiffré pour ce PC et ne se copie pas. export-ebay-cookies.js écrit les cookies
// eBay dans ebay-cookies.json ; au démarrage du navigateur on les charge une fois,
// puis le fichier est supprimé (il contient la session eBay).
const EBAY_COOKIES_FILE = path.join(__dirname, 'ebay-cookies.json');
async function importEbayCookies(browser) {
  if (!fs.existsSync(EBAY_COOKIES_FILE)) return;
  try {
    const cookies = JSON.parse(fs.readFileSync(EBAY_COOKIES_FILE, 'utf8'));
    const page = await browser.newPage();
    await page.setCookie(...cookies);
    await page.close();
    fs.unlinkSync(EBAY_COOKIES_FILE);
    console.log(`🍪 ${cookies.length} cookies eBay importés (fichier supprimé)`);
  } catch (e) { console.error('Import cookies eBay:', e.message); }
}

// ── VINTED (alertes de prix) ──────────────────────────────────────────────────
// Vinted rend ses résultats de recherche directement dans le HTML (pas d'API
// interne exploitable simplement), triés par date via order=newest_first —
// on lit juste le DOM comme un visiteur, comme pour PokéCardex.
// 1er nov. 2026 : sur le Pi, la page ouverte dans Chromium ne donnait AUCUNE annonce
// (« 0 annonce lue » depuis le 21/10), alors qu'une simple requête HTTP reçoit la page
// complète (96 annonces, mêmes data-testid). On lit donc d'abord le HTML directement
// (pas de Chromium : plus léger sur 1 Go de RAM) ; Chromium ne sert plus que de repli.
const _htmlDecode = s => String(s || '')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const _tagAttr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? _htmlDecode(m[1]) : null; };
function parseVintedSearchHtml(html) {
  // 9 déc. 2026 : Vinted a retiré l'attribut title du lien de l'annonce ; le texte « Nom, marque: …,
  // état: …, 12.00 €, 13.40 € » n'est plus que dans le alt de la photo. Sans lui, toutes les annonces
  // lues avaient un titre vide : « 0 de la carte » sur chaque recherche (journal du Pi, 07-09/12).
  const imgs = new Map(), alts = new Map();
  for (const tag of html.match(/<img\b[^>]*data-testid="product-item-id-\d+--image--img"[^>]*>/g) || []) {
    const id = (tag.match(/product-item-id-(\d+)--image--img/) || [])[1];
    if (id && !imgs.has(id)) { imgs.set(id, _tagAttr(tag, 'src')); alts.set(id, _tagAttr(tag, 'alt') || ''); }
  }
  const seen = new Set(), items = [];
  for (const tag of html.match(/<a\b[^>]*data-testid="product-item-id-\d+--overlay-link"[^>]*>/g) || []) {
    const id = (tag.match(/product-item-id-(\d+)--overlay-link/) || [])[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    let href = _tagAttr(tag, 'href') || `/items/${id}`;
    if (href.startsWith('/')) href = 'https://www.vinted.fr' + href;
    items.push({ id, url: href.split('?')[0], title: _tagAttr(tag, 'title') || alts.get(id) || '', image: imgs.get(id) || null });
  }
  return items;
}
function vintedItemsFromRaw(items) {
  // Le titre est du type "Nom carte, marque: Pokémon, état: X, 12,00 €, 13,40 € Protection..."
  // Le premier prix est le prix de l'article (avant frais de protection acheteur).
  return items.map(it => {
    const priceMatch = it.title.match(/(\d+(?:[.,]\d+)?)\s*€/);
    const price = priceMatch ? parseFloat(priceMatch[1].replace(',', '.')) : null;
    const name = it.title.split(',')[0].trim();
    return { id: it.id, url: it.url, image: it.image, title: it.title, name, price };
  });
}
async function scrapeVintedSearch(query) {
  const url = `https://www.vinted.fr/catalog?search_text=${encodeURIComponent(query)}&order=newest_first`;
  try {
    const res = await axios.get(url, { timeout: 30000, responseType: 'text', maxContentLength: 15 * 1024 * 1024,
      headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
                 'Accept-Language': 'fr-FR,fr;q=0.9' } });
    const items = parseVintedSearchHtml(String(res.data || ''));
    if (items.length) return vintedItemsFromRaw(items);
    console.warn(`⚠️ Recherche Vinted "${query}" : page reçue (${String(res.data || '').length} octets) sans annonce, essai avec Chromium`);
  } catch (e) {
    console.warn(`⚠️ Recherche Vinted "${query}" par HTTP impossible (${e.response?.status || e.message}), essai avec Chromium`);
  }
  return scrapeVintedSearchBrowser(url);
}
async function scrapeVintedSearchBrowser(url) {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    // Images, polices et vidéos non téléchargées : seule l'adresse des photos est lue
    // dans la page. Indispensable sur Raspberry Pi 3, où "networkidle2" dépassait 30 s.
    await page.setRequestInterception(true);
    page.on('request', r => ['image', 'font', 'media'].includes(r.resourceType()) ? r.abort().catch(() => {}) : r.continue().catch(() => {}));
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('a[data-testid$="--overlay-link"]', { timeout: 30000 }).catch(() => {});
    const items = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('a[data-testid$="--overlay-link"]'));
      return links.map(a => {
        const testId = a.getAttribute('data-testid') || '';
        const idMatch = testId.match(/product-item-id-(\d+)/);
        const id = idMatch ? idMatch[1] : null;
        if (!id) return null;
        const imgEl = document.querySelector(`[data-testid="product-item-id-${id}--image--img"]`);
        return { id, url: a.href.split('?')[0], title: a.getAttribute('title') || (imgEl && imgEl.getAttribute('alt')) || '', image: imgEl ? imgEl.src : null };
      }).filter(Boolean);
    });
    if (!items.length) {
      const diag = await page.evaluate(() => ({ title: document.title, items: document.querySelectorAll('a[href*="/items/"]').length })).catch(() => null);
      console.warn(`⚠️ Recherche Vinted (Chromium) sans annonce : titre « ${diag?.title || '?'} », ${diag?.items ?? '?'} lien(s) /items/`);
    }
    return vintedItemsFromRaw(items);
  } finally {
    await page.close().catch(() => {});
  }
}

// Lecture seule d'une fiche article Vinted (la tienne) — extrait titre, description,
// prix, état, catégorie et photos, pour pouvoir recréer l'annonce à la main en
// quelques copier-coller plutôt qu'en retapant tout depuis zéro. Ne fait AUCUNE
// action sur Vinted (pas de suppression, pas de republication automatique) —
// juste de la lecture, comme scrapeVintedSearch() déjà utilisé pour les alertes.
async function scrapeVintedItem(itemUrl) {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.goto(itemUrl, { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise(r => setTimeout(r, 1500));
    const data = await page.evaluate(() => {
      let ld = null;
      try {
        const script = document.querySelector('script[type="application/ld+json"]');
        if (script) ld = JSON.parse(script.textContent);
      } catch {}

      // Condition en français lisible ("Très bon état"...) — le JSON-LD ne donne
      // qu'une valeur générique schema.org (UsedCondition), pas le libellé Vinted.
      let condition = '';
      const stateLabel = Array.from(document.querySelectorAll('*')).find(el =>
        el.children.length === 0 && /^état$/i.test(el.textContent.trim())
      );
      if (stateLabel) {
        const next = stateLabel.parentElement?.nextElementSibling || stateLabel.nextElementSibling;
        if (next) condition = next.textContent.trim();
      }

      // Photos de la galerie — exclut les petites vignettes (avatar vendeur, etc.)
      // via la taille dans l'URL (les vraies photos d'annonce sont en grand format).
      const images = Array.from(document.querySelectorAll('img'))
        .map(img => img.src)
        .filter(src => /images\d*\.vinted\.net/.test(src) && !/\/\d+x\d+\//.test(src));

      return {
        title: ld?.name || document.querySelector('h1')?.textContent?.trim() || '',
        description: ld?.description || '',
        price: ld?.offers?.price ?? null,
        currency: ld?.offers?.priceCurrency || 'EUR',
        brand: ld?.brand?.name || '',
        category: ld?.category || '',
        condition,
        images: [...new Set(images)].slice(0, 20),
      };
    });
    return data;
  } finally {
    await page.close().catch(() => {});
  }
}

// Vérifie si une annonce est encore en ligne et disponible (ni vendue, ni
// supprimée) — lecture seule, aucune action sur Vinted. Une annonce
// supprimée/vendue-et-retirée renvoie la page "Page not found" de Vinted (le
// cas le plus fréquent) ; une annonce laissée visible mais marquée vendue a
// une disponibilité JSON-LD différente de "InStock".
async function checkVintedItemAvailability(itemUrl) {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    // Page lente ou qui n'a pas chargé (fréquent sur le Pi) → 'unknown', on réessaiera.
    // Avant le 17 oct. 2026 ce cas valait 'removed' : 532 annonces encore en vente
    // avaient été classées « retirées » à tort.
    const response = await page.goto(itemUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => null);
    if (!response) return 'unknown';
    // Diagnostic (17 oct. 2026) : le Pi classait encore « retirées » des annonces en vente
    const why = async () => `HTTP ${response.status()} → ${page.url()} « ${(await page.title().catch(() => '')).slice(0, 60)} »`;
    if ([404, 410].includes(response.status())) { console.log('🧾 Vinted retirée ?', await why()); return 'removed'; }
    if (response.status() >= 400) { console.log('🧾 Vinted inconnue :', await why()); return 'unknown'; }
    // Session Vinted périmée : Vinted passe par /session-refresh, qui renouvelle la
    // session puis renvoie de lui-même sur l'annonce — on attend ce retour.
    if (page.url().includes('/session-refresh')) {
      await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      // Pas revenu sur l'annonce (renvoyé à l'accueil) : la session est neuve, on la rouvre une fois
      if (!new URL(page.url()).pathname.startsWith('/items/')) {
        await page.goto(itemUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => null);
      }
      // Toujours bloqué sur /session-refresh : la session Vinted gardée par Chromium est
      // abîmée (constaté le 18 oct. 2026) → on oublie les cookies Vinted et on revient
      // comme un simple visiteur, ce qui affiche l'annonce normalement.
      if (page.url().includes('/session-refresh')) {
        const cookies = await page.cookies('https://www.vinted.fr').catch(() => []);
        if (cookies.length) await page.deleteCookie(...cookies).catch(() => {});
        console.log(`🧾 Session Vinted réinitialisée (${cookies.length} cookie(s))`);
        await page.goto(itemUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => null);
      }
    }
    await new Promise(r => setTimeout(r, 800));
    const result = await page.evaluate(() => {
      const script = document.querySelector('script[type="application/ld+json"]');
      if (!script) return { found: false, onItem: location.pathname.startsWith('/items/') };
      try {
        const ld = JSON.parse(script.textContent);
        return { found: true, availability: ld?.offers?.availability || null, description: ld?.description || '' };
      } catch { return { found: false, onItem: true }; }
    });
    // Renvoyé hors de la fiche (catalogue, accueil) : l'annonce n'existe plus
    if (!result.found) { console.log('🧾 Vinted sans fiche :', await why()); return 'unknown'; }
    if (result.availability && !/InStock/i.test(result.availability)) return 'sold';
    // Description écrite dans une autre langue : vendeur étranger (annonces FR uniquement)
    if (isForeignListing(result.description)) return 'foreign';
    return 'available';
  } finally {
    await page.close().catch(() => {});
  }
}

// Anti-SSRF : l'image de référence Vinted est une URL saisie par l'utilisateur
// (admin) et récupérée côté serveur — sans ça, on pourrait faire fetcher au
// serveur n'importe quelle adresse interne/privée (localhost, réseau local...).
// On résout le nom d'hôte et on rejette toute IP privée/réservée avant d'accepter
// l'URL ; cropToCardArt désactive aussi les redirections pour éviter qu'une IP
// publique légitime au moment de la validation ne redirige ensuite vers l'interne.
function isPrivateOrReservedIp(ip) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) ip = mapped[1];
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224; // multicast/réservé
  }
  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    return low === '::1' || low === '::' || low.startsWith('fe80:') || low.startsWith('fc') || low.startsWith('fd') || low.startsWith('::ffff:127.');
  }
  return true; // ni v4 ni v6 reconnu → on ne prend pas de risque
}

async function isSafePublicHttpsUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    if (['localhost'].includes(parsed.hostname.toLowerCase())) return false;
    const { address } = await dns.promises.lookup(parsed.hostname);
    return !isPrivateOrReservedIp(address);
  } catch { return false; }
}

// Ressemblance d'image des alertes Vinted : voir image-match.js (points-clés ORB,
// OpenCV) — a remplacé le 3 oct. 2026 la découpe fixe + hash + couleurs moyennes,
// qui donnait 56-73 % à toutes les annonces, bonnes ou mauvaises.
//
// NOTE : deux modèles de reconnaissance d'image généralistes (MobileNet v2 en
// similarité image-image, puis CLIP en similarité image-image ET en
// classification zero-shot texte-image) ont été testés et rejetés — les deux
// échouent nettement à distinguer deux illustrations Pokémon différentes (ex:
// CLIP classait une vraie photo de Tortank comme "Charizard" à 84.9%, alors
// qu'un test de contrôle sur une photo réelle (tigre) donnait 99.96% de bonne
// réponse — donc pas un bug d'intégration, un vrai manque de généralisation de
// ces modèles sur ce domaine stylisé/illustré).

// Numéro à mettre dans une recherche eBay/Vinted : pour les cartes à préfixe de lettres
// (galeries TG/GG, SV/SH « Shiny Vault », RC…), seulement « TG20 » — les vendeurs n'écrivent
// presque jamais « TG20/30 » (20 oct. 2026, remarque du user). Les autres restent « 125/197 ».
// Règle du user (21 oct. 2026) : lettres du début GARDÉES, « /total » RETIRÉ, chiffres tels
// quels (TG20/30 → TG20, GG35/GG70 → GG35, SV107/SV122 → SV107, SWSH050 → SWSH050,
// « SVP 044 » → SVP044). L'ancien remplissage à 2 chiffres changeait SWSH001 en SWSH01.
function normalizeCardNumber(num) {
  const s = String(num || '').trim();
  const m = s.match(/^([A-Za-z]{1,5})[\s-]*(\d{1,4}[a-z]?)(?:\s*\/\s*[A-Za-z]*\d+)?$/);
  return m ? m[1].toUpperCase() + m[2] : s;
}
function queryNumber(num) {
  return normalizeCardNumber(num);
}
// Numéro à préfixe (déjà normalisé) dans un titre : « TG20 », « TG 20 », « TG020 », pas « TG2 »
// ni « TG201 ». Promos à numéro nu sur TCGdex (SVP 044, MEP 001) : les vendeurs écrivent aussi
// « promo 044 », « #044 », « 044 SVP ».
const PROMO_NUM_PREFIXES = new Set(['svp', 'mep']);
function prefixedNumberRe(num) {
  const m = String(num || '').toLowerCase().match(/^([a-z]+)0*(\d+)([a-z]?)$/);
  if (!m) return null;
  const [, p, d, suf] = m;
  const base = `(^|[^a-z0-9])${p}\\s?-?\\s?0*${d}${suf}(?![0-9])`;
  if (!PROMO_NUM_PREFIXES.has(p)) return new RegExp(base, 'i');
  return new RegExp(`${base}|(^|[^a-z0-9])(promo|#|n°|no\\.)\\s?-?\\s?0*${d}(?![0-9])|(^|[^a-z0-9/])0*${d}\\s?-?\\s?(${p}|promo)(?![a-z])`, 'i');
}
function normalizeForMatch(s) {
  return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Pour les watches sans numéro de carte (ETB, coffrets, produits scellés…), les
// vendeurs Vinted écrivent le même produit de façons très variables ("ETB" vs
// "Elite Trainer Box" vs "Coffret Dresseur d'Élite", "30 ans" vs "30ème
// anniversaire") — un mot attendu est donc considéré présent si le titre
// contient soit le mot exact, soit un de ses synonymes connus.
const WORD_SYNONYMS = {
  etb: ['etb', 'elite trainer box', 'coffret dresseur d elite'],
  ans: ['ans', 'anniversaire', 'anniversary'],
  nostenfert: ['nostenfer'], // coquille TCGdex (« Nostenfert G ») : les vendeurs écrivent « Nostenfer »
};
// 9 déc. 2026 : un mot du nom doit être un MOT du titre, plus un bout de mot. Avant, « mew » était
// trouvé dans « Mewtwo » (ventes de Mewtwo ex 151/165 rangées sous Mew ex 151/165). Toléré : le
// suffixe de carte collé par le vendeur (« DracaufeuEX », « Mewtwo-GX » est déjà séparé).
const GLUED_CARD_SUFFIXES = ['ex', 'gx', 'vmax', 'vstar', 'v'];
function tokenPresent(normTitle, word) {
  if (!word || !normTitle.includes(word)) return false;
  if ((' ' + normTitle + ' ').includes(' ' + word + ' ')) return true;
  if (word.includes(' ')) return false; // expression de plusieurs mots : telle quelle seulement
  return normTitle.split(' ').some(t => t.length > word.length
    && ((t.startsWith(word) && GLUED_CARD_SUFFIXES.includes(t.slice(word.length)))
      || (GLUED_CARD_SUFFIXES.includes(word) && word.length >= 2 && t.endsWith(word))));
}
function wordOrSynonymPresent(normTitle, word) {
  if (tokenPresent(normTitle, word)) return true;
  const syns = WORD_SYNONYMS[word];
  return syns ? syns.some(s => tokenPresent(normTitle, s)) : false;
}
// Ancienne règle (bout de mot), gardée pour repérer une seule fois les ventes rattachées à tort
function wordOrSynonymPresentLoose(normTitle, word) {
  if (normTitle.includes(word)) return true;
  const syns = WORD_SYNONYMS[word];
  return syns ? syns.some(s => normTitle.includes(s)) : false;
}

// Vérifie que le titre de l'annonce contient bien le nom de la carte (tous les
// mots significatifs, synonymes inclus) et, si précisé, le bon numéro — filtre
// le gros des faux positifs dus à la recherche floue de Vinted (mauvaise carte,
// lot, coquille).
function titleMatchesCard(title, cardName, cardNumber) {
  const normTitle = normalizeForMatch(title);
  const allWords = normalizeForMatch(cardName).split(' ').filter(Boolean);
  // Nom d'une seule lettre (« N ») : la lettre seule, en mot isolé (avant : aucun mot vérifié,
  // une « Pikachu 21/30 » passait pour « N 021/30 »)
  const nameWords = allWords.some(w => w.length >= 2) ? allWords.filter(w => w.length >= 2) : allWords;
  if (!nameWords.every(w => wordOrSynonymPresent(normTitle, w))) return false;
  cardNumber = normalizeCardNumber(cardNumber); // TG20/30 → TG20 : le total d'une galerie ne départage rien
  if (cardNumber) {
    const parts = String(cardNumber).split('/');
    const wantedNum = parts[0].replace(/^0+(?=\d)/, '').toLowerCase();
    const wantedTotal = parts[1] ? parts[1].replace(/^0+(?=\d)/, '').toLowerCase() : null;
    // IMPORTANT : on cherche le motif "X/Y" dans le titre BRUT — normalizeForMatch
    // remplace le "/" par un espace, donc le chercher dans normTitle ne matche
    // jamais (c'était le bug : cette vérif n'a jamais réellement filtré personne).
    // Préfixe de lettres optionnel : gère aussi bien "7/123" que "SV51/SV94"
    // (numérotation des secrets/promos).
    // Numéro fait de lettres/symboles (Zarbi A, !, ?, Lithographie ONE, Mew B…) : le symbole
    // doit apparaître seul dans le titre (« Zarbi A », « Unown ! », « A/28 »)
    if (!/\d/.test(wantedNum)) {
      const sym = wantedNum.replace(/%3f/i, '?');
      const esc = sym.replace(/[.*+?^${}()|[\]\\!]/g, '\\$&');
      return new RegExp(`(^|[^a-z0-9])${esc}(?![a-z0-9])`, 'i').test(title)
        || (sym === '?' && /\b(interrogation|question)\b/i.test(title)) || (sym === '!' && /\bexclamation\b/i.test(title));
    }
    const found = title.match(/([A-Za-z]*\d+[A-Za-z]?)\s*\/\s*([A-Za-z]*\d+)/);
    const prefixed = /^[a-z]+\d+$/.test(wantedNum); // galerie TG/GG, SV, RC… : « TG20 » seul suffit
    const suffixed = /^[a-z]*\d+[a-z]$/.test(wantedNum); // carte alternative « 88a/106 »
    const pnorm = x => x.toLowerCase().replace(/\s+/g, '').replace(/^([a-z]+)0*(\d)/, '$1$2');
    // Numéro à préfixe présent tel quel (« TG20 », « TG 20/30 », « SVP 044 ») : le total ne compte pas
    if (prefixed && prefixedNumberRe(wantedNum).test(title)) return true;
    if (found) {
      const foundNum = pnorm(found[1].replace(/^0+(?=\d)/, ''));
      // « 88/106 » accepté pour une « 88a/106 » (le nom a déjà été vérifié), jamais « 88b »
      const sameBase = suffixed && foundNum === pnorm(wantedNum).slice(0, -1);
      if (foundNum !== pnorm(wantedNum) && !sameBase) return false; // numéro présent mais différent
      // 9 déc. 2026 : carte sans total (promo Wizards « 5 », Promo Nintendo « 30 ») et titre « 5/82 » :
      // c'est une autre carte (Dracolosse obscur 5/82 ≠ Dracolosse promo n° 5)
      if (!wantedTotal && /^\d+$/.test(wantedNum)) return false;
      // Même numéro mais set différent (ex: 7/123 vs 7/167) — seulement vérifiable
      // si on connaît le total attendu. Galeries : « TG30 » et « 30 » valent le même total.
      if (wantedTotal) {
        const foundTotal = found[2].replace(/^0+(?=\d)/, '').toLowerCase();
        const digits = x => x.replace(/^[a-z]+/, '').replace(/^0+(?=\d)/, '');
        if (prefixed ? digits(foundTotal) !== digits(wantedTotal) : foundTotal !== wantedTotal) return false;
      }
    } else if (prefixed) {
      // « TG20 » ou « TG 20 » sans total : accepté, mais pas « TG2 » ni « TG201 »
      if (!prefixedNumberRe(wantedNum).test(title)) return false;
    }
  }
  return true;
}

// Nom de la carte dans le titre, règle stricte (mot entier) ou ancienne règle (bout de mot)
function nameInTitle(title, cardName, loose = false) {
  const normTitle = normalizeForMatch(title);
  const all = normalizeForMatch(cardName).split(' ').filter(Boolean);
  if (loose) return all.filter(w => w.length >= 2).every(w => wordOrSynonymPresentLoose(normTitle, w));
  const words = all.some(w => w.length >= 2) ? all.filter(w => w.length >= 2) : all;
  return words.every(w => wordOrSynonymPresent(normTitle, w));
}
// Repassage UNIQUE (9 déc. 2026) : ventes et annonces rattachées à une carte alors que le titre ne
// contient son nom qu'en bout de mot (« Mewtwo » pour Mew, « Pikachu 21/30 » pour N). Ventes
// retirées de la cote (Remettre possible depuis la fiche), annonces écartées. Une fois, au calme.
const NAME_EXACT_FLAG = path.join(__dirname, '.nom-exact-20261209');
setTimeout(async () => {
  if (fs.existsSync(NAME_EXACT_FLAG)) return;
  try {
    const wrong = r => r.title && !nameInTitle(r.title, r.card_name) && !nameInTitle(r.title, translateCardName(r.card_name))
      && (nameInTitle(r.title, r.card_name, true) || nameInTitle(r.title, translateCardName(r.card_name), true));
    const sales = await dbBgAll(`SELECT id, card_name, title, price FROM sold_items WHERE (excluded IS NULL OR excluded = 0) AND (manual IS NULL OR manual = 0)`);
    let nSales = 0;
    for (let i = 0; i < sales.length; i++) {
      if (i % 300 === 0) await yieldLoop();
      const r = sales[i];
      if (!wrong(r)) continue;
      await dbRun('UPDATE sold_items SET excluded = 1 WHERE id = ?', [r.id]);
      nSales++;
      console.log(`🚫 Vente retirée (nom) : "${r.card_name}" ${Number(r.price).toFixed(2)} € — ${r.title}`);
    }
    const listings = await dbBgAll(`SELECT id, card_name, title FROM tracked_listings WHERE status IN ('active', 'sold') AND (manual IS NULL OR manual = 0)`);
    let nList = 0;
    for (let i = 0; i < listings.length; i++) {
      if (i % 300 === 0) await yieldLoop();
      const r = listings[i];
      if (!wrong(r)) continue;
      await dbRun("UPDATE tracked_listings SET status = 'rejected', reject_reason = ? WHERE id = ?", ['autre carte (nom)', r.id]);
      nList++;
    }
    fs.writeFileSync(NAME_EXACT_FLAG, new Date().toISOString());
    if (nSales) { _pricesSetCache.clear(); _cardCotesFullNeeded = true; }
    console.log(`✅ Repassage des noms : ${nSales} vente(s) retirée(s) de la cote sur ${sales.length}, ${nList} annonce(s) écartée(s) sur ${listings.length}`);
  } catch (e) { console.error('repassage des noms:', e.message); }
}, 9 * 60000);

// Repassage UNIQUE (9 déc. 2026) : annonces eBay en cours de cartes du catalogue FR dont le titre dit
// clairement une autre langue (« Carte Pokemon Japonaise ») : écartées du suivi, de l'indicatif et des
// bonnes affaires. Les cartes hors catalogue (jamais sorties en FR) ne sont pas touchées.
const FOREIGN_CLEAN_FLAG = path.join(__dirname, '.langue-etrangere-20261209');
setTimeout(async () => {
  if (fs.existsSync(FOREIGN_CLEAN_FLAG)) return;
  try {
    const rows = await dbBgAll(`SELECT t.id, t.title FROM tracked_listings t
                                JOIN auto_series_cards c ON c.card_name = t.card_name AND c.card_number = t.card_number
                                WHERE t.status = 'active' AND (t.manual IS NULL OR t.manual = 0)`);
    let n = 0;
    for (let i = 0; i < rows.length; i++) {
      if (i % 500 === 0) await yieldLoop();
      if (!isForeignTitle(` ${String(rows[i].title || '').toLowerCase()} `)) continue;
      await dbRun("UPDATE tracked_listings SET status = 'rejected', reject_reason = ? WHERE id = ?", ['langue étrangère', rows[i].id]);
      n++;
    }
    fs.writeFileSync(FOREIGN_CLEAN_FLAG, new Date().toISOString());
    console.log(`✅ Annonces en langue étrangère : ${n} écartée(s) sur ${rows.length} annonces en cours`);
  } catch (e) { console.error('repassage langue étrangère:', e.message); }
}, 11 * 60000);

// "🟢 Bonne affaire — 72 % de la médiane eBay 90 j (58,14 €, 8 ventes)"
function formatVerdictLine(v) {
  const seg = v.segment !== 'raw' ? ` ${v.segment}` : '';
  if (v.verdict === 'insufficient') return `${v.emoji} ${v.label}${seg} pour donner une cote (${v.count} vente${v.count > 1 ? 's' : ''} sur ${v.days || 90} j)`;
  return `${v.emoji} **${v.label}** — ${v.ratio} % de l'estimation ${v.days} j${seg} (${v.median.toFixed(2)} €, ${v.count} ventes)`;
}

// Factorisé : utilisé à l'envoi initial de l'alerte ET lors du transfert vers
// le salon définitif (bouton), pour garder un rendu identique aux deux endroits.
function buildVintedEmbed(alert) {
  const name = alert.name || alert.title || 'Annonce Vinted';
  const embed = new EmbedBuilder()
    .setTitle(`🔔 ${name}`)
    .setURL(alert.url)
    .setColor(0x09B1BA)
    .setDescription(`**${Number(alert.price).toFixed(2)} €**${alert.watchName ? ` — sous le seuil fixé pour « ${alert.watchName} »` : ''}${alert.verdict ? `\n${formatVerdictLine(alert.verdict)}` : ''}${alert.similarity !== null && alert.similarity !== undefined ? `\n🖼️ ${alert.similarity >= 50 ? 'Même visuel que la référence' : 'Visuel différent de la référence'} (~${alert.similarity}%)` : ''}`)
    .setTimestamp()
    .setFooter({ text: 'PokéBot • Alerte Vinted' });
  if (alert.image) embed.setThumbnail(alert.image);
  return embed;
}

async function sendVintedAlertToDiscord(channelId, alert) {
  if (!discordClient || !discordReady || !channelId) return;
  try {
    const channel = await discordClient.channels.fetch(channelId);
    if (!channel) return;
    const embed = buildVintedEmbed(alert);
    // Bouton "Transférer" : envoie une copie de l'annonce vers le salon
    // définitif configuré par l'utilisateur, puis retire l'alerte de ce
    // salon-ci (elle a été traitée) — le customId porte l'id de la ligne
    // vinted_alerts pour que le handler d'interaction retrouve tout.
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`vinted_transfer_${alert.id}`)
        .setLabel('📤 Transférer')
        .setStyle(ButtonStyle.Primary)
    );
    // Ping optionnel (activable par alerte) — mentionne l'ID Discord configuré
    // par l'utilisateur propriétaire du watch, si renseigné.
    let content;
    if (alert.pingOnAlert && alert.userId) {
      const cfg = await dbGet('SELECT discord_user_id FROM vinted_ping_config WHERE user_id = ?', [alert.userId]);
      if (cfg?.discord_user_id) content = `<@${cfg.discord_user_id}>`;
    }
    await channel.send({ content, embeds: [embed], components: [row] });
  } catch(e) { console.error('sendVintedAlertToDiscord:', e.message); }
}

// Tourne toutes les 15s, mais chaque watch n'est réellement scrapé que lorsque
// son propre intervalle (check_interval_seconds, réglable par alerte, jusqu'à
// 30s) est écoulé — permet d'avoir des fréquences différentes par carte au
// lieu d'un intervalle global unique pour tout le monde.
let _vintedChecking = false;
const _vintedForeignIds = new Set(); // annonces d'alerte écartées (vendeur étranger), pour ne pas relire leur fiche
async function checkVintedWatches() {
  if (_vintedChecking || _vintedCardScanning) return; // le passage précédent (ou un relevé historique) n'est pas fini
  _vintedChecking = true;
  try {
    const watches = await dbAll('SELECT * FROM vinted_watches WHERE enabled = 1');
    const now = Date.now();
    for (const w of watches) {
      const intervalMs = (w.check_interval_seconds || 900) * 1000;
      if (w.last_checked_at && (now - w.last_checked_at) < intervalMs) continue; // pas encore dû

      try {
        await dbRun('UPDATE vinted_watches SET last_checked_at = ? WHERE id = ?', [Date.now(), w.id]);
        const query = w.card_number ? `${w.card_name} ${queryNumber(w.card_number)}` : w.card_name;
        const items = await withTimeout(scrapeVintedSearch(query), 120000, 'recherche Vinted');
        console.log(`🔎 Vinted "${query}" : ${items.length} annonce(s) lue(s), ${items.filter(it => titleMatchesCard(it.title, w.card_name, w.card_number)).length} de la carte`);
        await recordVintedListings(w, items).catch(e => console.error('historique Vinted:', e.message));
        const matches = (await frenchOnlyFor(w.card_name, w.card_number) ? vintedFrenchOnly(items) : items).filter(it =>
          it.price !== null && it.price <= w.max_price
          && (w.min_price == null || it.price >= w.min_price)
          && titleMatchesCard(it.title, w.card_name, w.card_number)
        );
        // Cote de la carte calculée une fois par passage (seulement s'il y a des annonces)
        const cote = matches.length ? await getCote(w.card_name, w.card_number).catch(() => null) : null;
        // Annonces déjà connues : on ne recalcule pas leur image à chaque passage
        const known = new Set(matches.length ? (await dbAll('SELECT vinted_item_id FROM vinted_alerts WHERE watch_id = ?', [w.id])).map(r => String(r.vinted_item_id)) : []);
        for (const m of matches) {
          if (known.has(String(m.id)) || _vintedForeignIds.has(String(m.id))) continue;
          try {
            // Titre sans langue claire : on lit la description (vendeur étranger → pas d'alerte)
            if (await frenchOnlyFor(w.card_name, w.card_number) && await isForeignVintedItem(m).catch(() => false)) { _vintedForeignIds.add(String(m.id)); continue; }
            // Ressemblance par points-clés (image-match.js) — 50 % et plus : même visuel
            let similarity = null;
            if (w.reference_image && m.image) {
              similarity = await imageSimilarity(w.reference_image, m.image)
                .catch(e => { console.error('image similarity:', e.message); return null; });
            }
            const result = await dbRun(
              'INSERT OR IGNORE INTO vinted_alerts (watch_id, vinted_item_id, title, price, url, image, similarity) VALUES (?, ?, ?, ?, ?, ?, ?)',
              [w.id, m.id, m.name.slice(0, 150), m.price, m.url, m.image, similarity]
            );
            if (result.changes > 0) {
              const verdict = cote ? verdictFor(cote, m.price, m.name || m.title) : null;
              await sendVintedAlertToDiscord(w.channel_id, { ...m, id: result.lastID, watchName: w.card_name, similarity, verdict, pingOnAlert: !!w.ping_on_alert, userId: w.user_id });
            }
          } catch(e) { console.error('vinted alert insert error:', e.message); }
        }
      } catch(e) { console.error(`vinted watch check error (${w.card_name}):`, e.message); }
      await new Promise(r => setTimeout(r, 3000)); // throttle entre chaque recherche
    }
  } catch(e) { console.error('checkVintedWatches error:', e.message); }
  finally { _vintedChecking = false; }
}
setInterval(healthTask('vinted-watches', checkVintedWatches), 15 * 1000); // tick toutes les 15s — chaque watch gère son propre intervalle
setTimeout(healthTask('vinted-watches', checkVintedWatches), 30000); // 1er check différé pour laisser le serveur démarrer

// ─── HISTORIQUE DE VENTES (Vinted + enchères eBay) ────────────────────────────
// Le Raspberry Pi ne peut pas lire les ventes terminées d'eBay (navigateur refusé,
// API des ventes réservée aux partenaires). On reconstitue donc nos propres ventes :
// - Vinted : chaque annonce vue par la veille est suivie ; quand Vinted l'affiche
//   "vendue", c'est une vente (au prix affiché). Supprimée = ignorée.
// - eBay : annonces des cartes suivies (enchères et achat immédiat) via la Browse API
//   officielle. Même terminée, eBay y indique la quantité vendue : > 0 = vente.
// Les ventes vont dans sold_items (source 'vinted' / 'ebay-enchere' / 'ebay-achat')
// et donc dans la cote.
db.run(`CREATE TABLE IF NOT EXISTS tracked_listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  card_name TEXT NOT NULL, card_number TEXT DEFAULT '',
  title TEXT, price REAL, currency TEXT DEFAULT '€', url TEXT, image TEXT,
  bid_count INTEGER, end_time INTEGER,
  first_seen INTEGER, last_seen INTEGER, checked_at INTEGER,
  status TEXT DEFAULT 'active',
  sold_at INTEGER, reject_reason TEXT,
  UNIQUE(source, listing_id)
)`);
db.run(`ALTER TABLE tracked_listings ADD COLUMN reject_reason TEXT`, () => {});
db.run(`ALTER TABLE tracked_listings ADD COLUMN condition TEXT`, () => {});
// prio : 1 = carte du Suivi / alerte / Analyse, 0 = annonce trouvée par le repérage des séries
db.run(`ALTER TABLE tracked_listings ADD COLUMN prio INTEGER DEFAULT 1`, () => {});
// Vinted : date du premier relevé « achat impossible » sans badge Vendu (règle des 24 h)
db.run(`ALTER TABLE tracked_listings ADD COLUMN nobuy_since INTEGER`, () => {});
// manual = 1 : vente écartée par les contrôles puis incluse à la main (Ventes détectées)
db.run(`ALTER TABLE tracked_listings ADD COLUMN manual INTEGER DEFAULT 0`, () => {});
// 9 nov. 2026 : sold_qty = dernière quantité vendue lue (annonces à plusieurs exemplaires) ;
// sweep_seen / sweep_set = début du dernier balayage de série où l'annonce figurait ;
// gone_suspect = date où elle a disparu d'un balayage complet (à relire en priorité)
db.run(`ALTER TABLE tracked_listings ADD COLUMN sold_qty INTEGER`, () => {});
db.run(`ALTER TABLE tracked_listings ADD COLUMN avail_qty INTEGER`, () => {}); // exemplaires encore en vente (plusieurs = relue plus souvent)
db.run(`ALTER TABLE tracked_listings ADD COLUMN sweep_seen INTEGER`, () => {});
db.run(`ALTER TABLE tracked_listings ADD COLUMN sweep_set TEXT`, () =>
  db.run(`CREATE INDEX IF NOT EXISTS idx_tl_sweep ON tracked_listings (sweep_set, sweep_seen)`, () => {}));
db.run(`ALTER TABLE tracked_listings ADD COLUMN gone_suspect INTEGER`, () =>
  db.run(`CREATE INDEX IF NOT EXISTS idx_tl_gone_suspect ON tracked_listings (gone_suspect) WHERE gone_suspect IS NOT NULL`, () => {}));
// 22 nov. 2026 : nombre de balayages complets de suite où l'annonce « disparue » est restée absente
// (1 = vue disparaître une fois, 2 = absence confirmée par le balayage suivant)
db.run(`ALTER TABLE tracked_listings ADD COLUMN sweep_miss INTEGER`, () => {});
// source : 'vinted' | 'ebay' ; status : active | sold | gone | unsold | expired

const LISTING_MAX_AGE_MS = 60 * 86400000;     // suivi abandonné après 60 jours
// Tout est étalé sur la journée, une requête à la fois (Raspberry Pi 3 + quota de
// l'API eBay de 5 000 appels/jour) :
//   recherches eBay ≤ 576/j + lectures d'annonces au rythme calculé par ebayCheckGapMs()
//   pour finir la journée pile au plafond (20 oct. 2026 : « l'API au maximum »),
//   une seule requête de fond à la fois, et arrêt net à EBAY_API_DAILY_CAP
//   (les Analyses manuelles gardent les 150 derniers appels)
const VINTED_RECHECK_MS = 12 * 3600000;       // chaque annonce Vinted vérifiée 2 fois/jour (19 oct. 2026 : plus de ventes)
const VINTED_CHECK_EVERY_MS = 40 * 1000;      // 1 vérification Vinted toutes les 40 s (requête légère, ≈ 2 100/jour)
const EBAY_CARD_RESCAN_MS = 2 * 3600000;      // chaque carte relevée au plus toutes les 2 h
const EBAY_SCAN_EVERY_MS = 150 * 1000;        // 1 recherche eBay (1 carte) toutes les 2 min 30
const EBAY_FIXED_RECHECK_MS = 12 * 3600000;   // achat immédiat d'une carte suivie (Suivi, alerte) : relu 2 fois/jour
// Achats immédiats des séries (21 oct. 2026) : relus à tour de rôle, la plus ancienne relecture
// d'abord (jamais relue = date de découverte, lue sans attendre). Relue pas avant 3,5 jours ; en pratique le quota donne
// un tour complet bien plus long (≈ 93 000 annonces pour ≈ 3 500 lectures/jour → ≈ 25 jours).
const EBAY_SERIES_FIXED_RECHECK_MS = 3.5 * 86400000;
const EBAY_MULTI_QTY_RECHECK_MS = 5 * 86400000;   // 9 nov. 2026 : annonces à plusieurs exemplaires
const SWEEP_FRESH_MS = 3 * 86400000;              // vue par un balayage depuis moins de 3 j = encore en ligne
const EBAY_CHECK_EVERY_MS = 10 * 1000;        // lectures d'annonces : jamais plus d'1 toutes les 10 s (rythme réel : ebayCheckGapMs)
// 9 nov. 2026 (choix du user) : 4 950, réserve de 50 pour les Analyses.
const EBAY_API_DAILY_CAP = 4950;              // tâches de fond coupées ici (limite eBay : 5 000)

// Compteur des appels à l'API eBay du jour. 9 nov. 2026 : eBay remet son quota à zéro à
// minuit heure du Pacifique (9h à Paris, mesuré via l'API rate_limit : reset 08:00Z), pas
// à minuit à Paris : le compteur suit désormais la journée eBay. Sauvegardé tous les 10 appels.
const EBAY_QUOTA_FILE = path.join(__dirname, 'ebay-quota.json');
const _ebayApiCount = (() => { try { return JSON.parse(fs.readFileSync(EBAY_QUOTA_FILE, 'utf8')); } catch { return { day: '', n: 0 }; } })();
const ebayQuotaDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
function countEbayApiCall() {
  const day = ebayQuotaDay();
  if (_ebayApiCount.day !== day) { _ebayApiCount.day = day; _ebayApiCount.n = 0; }
  _ebayApiCount.n++;
  if (_ebayApiCount.n % 10 === 0) fs.writeFile(EBAY_QUOTA_FILE, JSON.stringify(_ebayApiCount), () => {});
}
function ebayBackgroundQuotaLeft() {
  return _ebayApiCount.day !== ebayQuotaDay() || _ebayApiCount.n < EBAY_API_DAILY_CAP;
}
function ebayApiCallsToday() {
  return _ebayApiCount.day === ebayQuotaDay() ? _ebayApiCount.n : 0;
}
// Millisecondes restantes avant la remise à zéro eBay (minuit heure du Pacifique)
function msUntilEbayReset() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })
    .formatToParts(new Date()).reduce((o, p) => (o[p.type] = parseInt(p.value, 10), o), {});
  return Math.max(60000, (86400 - ((parts.hour || 0) * 3600 + (parts.minute || 0) * 60 + (parts.second || 0))) * 1000);
}
// Recalage sur le compteur réel d'eBay (API Analytics rate_limit, ne consomme pas le quota Browse) :
// au démarrage puis toutes les 30 min. Prend en compte les appels faits hors du compteur.
async function syncEbayQuota() {
  if (!EBAY_CLIENT_ID) return;
  try {
    const token = await getEbayToken();
    const r = await axios.get('https://api.ebay.com/developer/analytics/v1_beta/rate_limit/', {
      params: { api_name: 'browse' }, headers: { Authorization: `Bearer ${token}` }, timeout: 15000 });
    const rate = (r.data.rateLimits || []).flatMap(a => a.resources || []).find(x => x.name === 'buy.browse')?.rates?.[0];
    if (!rate || !(rate.limit > 0)) return;
    const used = rate.limit - rate.remaining;
    const day = ebayQuotaDay();
    if (_ebayApiCount.day !== day) { _ebayApiCount.day = day; _ebayApiCount.n = 0; }
    if (used > _ebayApiCount.n + 5 || used < _ebayApiCount.n - 50) {
      console.log(`📏 Quota eBay recalé : ${_ebayApiCount.n} → ${used} appels (restant eBay ${rate.remaining}/${rate.limit})`);
      _ebayApiCount.n = used;
      fs.writeFile(EBAY_QUOTA_FILE, JSON.stringify(_ebayApiCount), () => {});
    }
  } catch (e) { console.error('quota eBay (rate_limit):', e.response?.status || e.message); }
}
setTimeout(() => { syncEbayQuota(); setInterval(syncEbayQuota, 30 * 60000); }, 20000);
// Écart entre deux lectures d'annonces pour consommer le quota restant de façon
// régulière jusqu'à minuit : (plafond − appels déjà faits − part réservée aux relevés
// de cartes) réparti sur le temps restant. Jamais moins de EBAY_CHECK_EVERY_MS.
function ebayCheckGapMs() {
  const msLeft = msUntilEbayReset();
  // Relevés des cartes suivies : 1 par carte toutes les 2 h (au plus 1 toutes les 2 min 30) ;
  // avant le 21 oct. 2026, on réservait toujours le maximum (576/jour) même avec 2 cartes suivies
  const reservedScans = Math.ceil(Math.min(msLeft / EBAY_SCAN_EVERY_MS, (_followedCardCount ?? 576) * msLeft / EBAY_CARD_RESCAN_MS))
    + Math.ceil((_seriesApiPerDay || 0) * msLeft / 86400000) // repérage des séries (+ passage enchères)
    + sweepReserve(msLeft);                                    // balayages des séries (9 nov. 2026)
  const budget = EBAY_API_DAILY_CAP - ebayApiCallsToday() - reservedScans;
  if (budget <= 0) return Infinity;
  return Math.max(EBAY_CHECK_EVERY_MS, msLeft / budget);
}
// Une seule requête eBay de fond à la fois (relevés + lectures d'annonces).
// Le verrou ne couvre QUE l'appel à eBay : il est rendu dès la réponse reçue, l'écriture
// en base se fait ensuite sans bloquer la requête suivante (20 oct. 2026).
let _ebayBgBusy = false;
let _followedCardCount = null; // cartes suivies (Suivi + alertes), mis à jour par scanNextEbayCard
let _ebayBgOwner = null;
let _ebayLastCheckAt = 0;
function bgAcquire() {
  if (_ebayBgBusy) return null;
  const token = Symbol('bg');
  _ebayBgBusy = true; _ebayBgOwner = token;
  return token;
}
function bgRelease(token) {
  if (token && _ebayBgOwner === token) { _ebayBgBusy = false; _ebayBgOwner = null; }
}
// Transactions SQLite une par une (repérage des séries, catalogue) : plus rapide sur la carte SD
let _dbTxChain = Promise.resolve();
function withDbTransaction(fn) {
  const run = _dbTxChain.then(async () => {
    await dbRun('BEGIN');
    try { const r = await fn(); await dbRun('COMMIT'); return r; }
    catch (e) { await dbRun('ROLLBACK').catch(() => {}); throw e; }
  });
  _dbTxChain = run.catch(() => {});
  return run;
}

const ddmmyyyy = ms => { const d = new Date(ms); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`; };

async function upsertListing(l) {
  const now = Date.now();
  // Réimpression désignée par le titre : rangée sous la réimpression ; cas douteux : ignorée
  const rpT = reprintTargetOf(l.title, l.cardNumber);
  if (rpT === 'ambiguous') return;
  if (rpT && rpNum(rpT.number) !== rpNum(l.cardNumber)) l = { ...l, cardName: rpT.name, cardNumber: rpT.number };
  await dbRun(
    `INSERT INTO tracked_listings (source, listing_id, card_name, card_number, title, price, currency, url, image, bid_count, end_time, first_seen, last_seen, condition, prio)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(source, listing_id) DO UPDATE SET
       title = excluded.title, price = excluded.price, image = excluded.image,
       bid_count = excluded.bid_count, end_time = excluded.end_time, last_seen = excluded.last_seen,
       condition = COALESCE(excluded.condition, tracked_listings.condition),
       prio = MAX(tracked_listings.prio, excluded.prio),
       gone_suspect = NULL, sweep_miss = NULL
     WHERE tracked_listings.status = 'active'`,
    [l.source, l.listingId, l.cardName, l.cardNumber || '', l.title, l.price, l.currency || '€', l.url, l.image || null,
     l.bidCount ?? null, l.endTime ?? null, now, now, l.condition || null, l.prio ?? 1]
  );
}

// Vérifie qu'une vente concerne bien la carte avant de la compter :
// - fiche eBay : champ "Langue" (si rempli) = français, "Numéro de carte" (si rempli) = le bon
// - photo de l'annonce comparée à l'image officielle de la carte (TCGdex, points-clés)
// Renvoie la raison du rejet, ou null si la vente est retenue.
// Seuil bas exprès : les mauvaises cartes tombent vers 0-30 %, une bonne carte en
// toploader ou mal cadrée peut descendre vers 45 % (mesuré le 11 oct. 2026)
const PHOTO_MIN_SIMILARITY = 30;
// Mention explicite du français dans le titre ou la description
const EXPLICIT_FR_RE = /\b(fr|fra|vf|fran[cç]ais|fran[cç]aise|version\s+fran[cç]aise)\b/i;
// 9 déc. 2026 : + « UK », « italiano/italiana », « español », « carta » (carte en italien/espagnol),
// « inglese », « giapponese » (annonces « EV08 UK » et « scintille folgoranti » vues dans les Analyses)
const FOREIGN_WORD_RE = /\b(japonaise?|japan(ese)?|jap|jpn|anglaise?|english|eng|uk|italien(ne)?|italian|italiano|italiana|ita|inglese|giapponese|allemande?|german|deutsch|espagnole?|spanish|esp|espa[ñn]ol|carta|cor[ée]enne?|korean|chinoise?|chinese|portugaise?|portuguese)\b/i;
// Vinted, titre SANS numéro (21 oct. 2026, choix du user) : « Mew ex 30 ans » peut être 066, 152
// ou 158/128. Accepté seulement si la carte est la seule de ce nom dans sa série (catalogue) ;
// sinon il faut une photo très ressemblante (≥ PHOTO_STRICT_SIMILARITY).
const PHOTO_STRICT_SIMILARITY = 60;
function vintedTitleHasNumber(title, cardNumber) {
  const t = String(title || '');
  if (/[A-Za-z]*\d+[A-Za-z]?\s*\/\s*[A-Za-z]*\d+/.test(t)) return true; // « 152/128 » (un mauvais numéro est déjà refusé)
  const n = normalizeCardNumber(cardNumber).split('/')[0];
  if (/^[a-z]+\d+$/i.test(n)) return !!prefixedNumberRe(n)?.test(t);   // « TG20 »
  const d = n.replace(/^0+(?=\d)/, '');
  return /\d/.test(d) ? new RegExp(`(^|[^\\d])0*${d}(?![\\d])`).test(t) : true; // « Mew ex 152 » ; symboles : vérifiés ailleurs
}
const _nameAmbiguous = new Map();
async function nameAmbiguousInSet(cardName, cardNumber) {
  const key = `${normalizeForMatch(cardName)}|${cardNumber}`;
  if (_nameAmbiguous.has(key)) return _nameAmbiguous.get(key);
  const rows = await dbAll(`SELECT set_id, card_name, card_number FROM auto_series_cards WHERE card_key LIKE ?`, [`${normalizeForMatch(cardName)}|%`]);
  const sets = new Set(rows.filter(r => sameCard(r.card_name, r.card_number, cardName, cardNumber)).map(r => r.set_id));
  // Carte absente du catalogue : on ne peut rien dire, on garde l'ancienne règle
  const ambiguous = sets.size > 0 && [...sets].some(s => rows.filter(r => r.set_id === s).length > 1);
  _nameAmbiguous.set(key, ambiguous);
  return ambiguous;
}
async function photoSimilarityFor(row) {
  if (!row.card_number || !row.image) return null;
  const ref = await getCardImageUrl(row.card_name, row.card_number, translateCardName(row.card_name)).catch(() => null);
  if (!ref) return null;
  const photo = String(row.image).replace(/(i\.ebayimg\.com\/.*\/s-l)\d+\./, '$1500.'); // photo eBay en plus grand
  return imageSimilarity(ref, photo).catch(() => null);
}
// Champ « Langue » de la fiche eBay : français écrit en toutes lettres ou en abrégé
// (8 nov. 2026 : « FR » et « French » étaient pris pour une autre langue → vente écartée à tort)
const isFrenchLangAspect = v => /fran|french|^\s*fra?\s*$|\bfr\b/i.test(String(v));
async function saleRejectReason(row, aspects = {}) {
  // Gradées : titre + description (Vinted) — « PSA 10 », « pop 189 », « gradée », « slab »…
  const desc = row.source === 'vinted' ? (_vintedPageDesc.get(row.url) || '') : '';
  const text = `${row.title || ''} ${desc}`;
  // 9 déc. 2026 : dans la description Vinted, seulement une société de notation AVEC une note (« PSA 10 ») ;
  // un mot vague (« 9,5 », « pop », « gradée ? ») y écartait des cartes non gradées (Papilusion V 177/189)
  if (detectGrade(row.title || '')) return 'carte gradée';
  if (desc && detectGrade(desc)?.grade && detectGrade(desc).grader !== 'Autre') return 'carte gradée';
  // eBay (21 oct. 2026) : état « Gradée / Graded » ou fiche avec société de notation / n° de certification
  if (/\bgrad(e|ée|ed)\b/i.test(row.condition || '')) return 'carte gradée';
  if (Object.entries(aspects).some(([k, v]) => /soci[ée]t[ée] de (classement|notation)|professional grader|grading company|certification/i.test(k)
      && v && !/^(non|no|aucune?|n\/?a|ungraded|sans)\b/i.test(String(v).trim()))) return 'carte gradée';
  // Langue : titre (mots-clés), description (langue détectée), si la carte existe en français
  if (await frenchOnlyFor(row.card_name, row.card_number)) {
    if (!filterByLang([{ t: row.title || '' }], 'FR', x => x.t).length) return 'langue (titre)';
    // Langue étrangère écrite en toutes lettres (titre ou description) sans mention du français
    if (FOREIGN_WORD_RE.test(text) && !EXPLICIT_FR_RE.test(text)) return 'langue (autre langue indiquée)';
    if (desc && isForeignListing(desc)) return 'langue (description)';
    // Carte chère sans mention du français : écartée dans le doute (plus de 2× la médiane)
    if (!EXPLICIT_FR_RE.test(text) && row.price > 0) {
      // 9 déc. 2026 : comparé à la cote de la même version (une 1re édition à la cote 1re édition, pas à la
      // cote normale : Machoc/Fantominus 1re édition écartés « 3,5× / 16,5× la médiane »)
      const v = variantOf(row.title || '');
      const cote = await getCote(row.card_name, row.card_number).catch(() => null);
      const med = (v === 'Normale' ? cote?.raw : cote?.graded?.[v])?.estimate?.median;
      if (med && row.price > 2 * med) return `prix élevé (${Math.round(row.price / med * 10) / 10}× la médiane), langue non confirmée`;
    }
  }
  const lang = aspects['Langue'] || aspects['Language'];
  if (lang && !isFrenchLangAspect(lang) && await frenchOnlyFor(row.card_name, row.card_number)) return `langue : ${lang}`;
  const num = aspects['Numéro de carte'] || aspects['Card Number'];
  if (num && row.card_number) {
    const clean = x => String(x).toLowerCase().split('/')[0].replace(/[^a-z0-9]/g, '').replace(/^0+(?=\d)/, '');
    // 9 déc. 2026 : le titre qui porte le bon numéro l'emporte sur la fiche (Énergie Plante « 99/102 » au
    // titre, « 97/102 » dans la fiche eBay : erreur du vendeur dans la fiche)
    const titleHasNum = titleMatchesCard(row.title || '', row.card_name, row.card_number) && new RegExp(`(^|[^0-9])0*${clean(row.card_number)}\\s*/`).test(row.title || '');
    if (clean(num) && clean(num) !== clean(row.card_number) && !titleHasNum) return `numéro : ${num}`;
  }
  const strict = row.source === 'vinted' && row.card_number && !vintedTitleHasNumber(row.title, row.card_number)
    && await nameAmbiguousInSet(row.card_name, row.card_number).catch(() => false);
  const sim = await photoSimilarityFor(row);
  if (strict && (sim === null || sim < PHOTO_STRICT_SIMILARITY))
    return `numéro absent, plusieurs « ${row.card_name} » dans la série (photo ${sim === null ? 'non comparable' : sim + ' %'})`;
  if (sim !== null && sim < PHOTO_MIN_SIMILARITY) {
    // 22 nov. 2026 : la comparaison photo se trompe souvent (cartes dorées, alternatives, Set de Base,
    // 30 ans : bonne carte à 0-28 %). Titre avec le numéro complet exact (« 141/103 ») : la photo seule
    // n'écarte plus la vente, sauf prix anormalement bas (< 40 % de la cote).
    if (titleHasFullNumber(row.title, row.card_number) && !(await suspiciouslyCheap(row))) return null;
    return `photo différente (${sim} %)`;
  }
  return null;
}
// « 141/103 », « 234/091 », « TG20/TG30 » dans le titre, pour le numéro de la carte (zéros de tête facultatifs)
function titleHasFullNumber(title, cardNumber) {
  const [a, b] = String(cardNumber || '').toLowerCase().split('/').map(x => (x || '').trim());
  if (!a || !b) return false;
  const part = x => /^\d+$/.test(x) ? `0*${x.replace(/^0+(?=\d)/, '')}` : x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^0-9a-z])${part(a)}\\s*/\\s*${part(b)}(?![0-9])`, 'i').test(String(title || ''));
}
async function suspiciouslyCheap(row) {
  const med = (await getCote(row.card_name, row.card_number).catch(() => null))?.raw?.estimate?.median;
  return !!(med && row.price > 0 && row.price < 0.4 * med);
}
// Repassage UNIQUE (22 nov. 2026) des ventes écartées « photo différente » dont le titre porte le
// numéro complet exact : réintégrées (la photo était le dernier contrôle), sauf prix < 40 % de la cote.
const PHOTO_NUM_REEVAL_FLAG = path.join(__dirname, '.photo-numero-reeval-20261122');
async function reevalPhotoRejectsWithNumber() {
  if (fs.existsSync(PHOTO_NUM_REEVAL_FLAG)) return;
  const rows = await dbAll(`SELECT * FROM tracked_listings WHERE status = 'rejected' AND reject_reason LIKE 'photo différente%'
                            AND (manual IS NULL OR manual = 0)`);
  let restored = 0, kept = 0;
  for (const row of rows) {
    await yieldLoop();
    if (!titleHasFullNumber(row.title, row.card_number) || await suspiciouslyCheap(row)) { kept++; continue; }
    await dbRun("UPDATE tracked_listings SET status = 'sold', reject_reason = NULL WHERE id = ?", [row.id]);
    await dbRun(`INSERT OR IGNORE INTO sold_items (card_name, card_number, title, price, currency, sold_date, link, img, condition, country, source)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [row.card_name, row.card_number || '', row.title || '', row.price, row.currency || '€', ddmmyyyy(row.sold_at || Date.now()), row.url, row.image || '', row.condition || '', 'FR', detSaleSource(row)]);
    await dbRun('UPDATE sold_items SET excluded = 0 WHERE (link = ? OR link GLOB ?) AND card_name = ?', [row.url, row.url + '#v*', row.card_name]);
    restored++;
  }
  fs.writeFileSync(PHOTO_NUM_REEVAL_FLAG, JSON.stringify({ at: new Date().toISOString(), restored, kept }));
  if (restored) invalidatePricesCache();
  console.log(`📷 Ventes écartées par la photo mais au numéro exact : ${restored} réintégrée(s), ${kept} laissée(s) écartée(s)`);
}
setTimeout(() => reevalPhotoRejectsWithNumber().catch(e => console.error('repassage photo/numéro:', e.message)), 8 * 60000);

// Repassage UNIQUE (21 oct. 2026) des ventes écartées « photo différente (X %) » avec la
// nouvelle comparaison (carte entière, image-match.js). La photo était le dernier contrôle de
// saleRejectReason : tous les autres (gradée, langue, numéro…) étaient déjà passés. Une vente
// toutes les 20 s ; référence TCGdex indisponible → réessayée 2 fois puis laissée écartée.
const PHOTO_REEVAL_FLAG = path.join(__dirname, '.photo-reeval-20261021');
let _photoReevalQueue = null, _photoReevalBusy = false;
const _photoReevalStats = { checked: 0, restored: 0, still: 0, noRef: 0 }, _photoReevalTries = new Map();
async function reevalNextPhotoReject() {
  if (_photoReevalBusy || fs.existsSync(PHOTO_REEVAL_FLAG)) return;
  _photoReevalBusy = true;
  try {
    if (_photoReevalQueue === null) {
      // Tous les scores (choix du user) : 17 % et 27 % passaient aussi à 100 % au test
      _photoReevalQueue = (await dbAll(`SELECT id FROM tracked_listings WHERE status = 'rejected'
        AND reject_reason LIKE 'photo différente%' AND (manual IS NULL OR manual = 0) ORDER BY id`)).map(r => r.id);
      console.log(`📷 Repassage des ventes écartées « photo différente » : ${_photoReevalQueue.length} à revoir`);
    }
    const id = _photoReevalQueue.shift();
    if (id === undefined) {
      fs.writeFileSync(PHOTO_REEVAL_FLAG, new Date().toISOString());
      const st = _photoReevalStats;
      console.log(`✅ Repassage photo terminé : ${st.checked} revue(s), ${st.restored} réintégrée(s), ${st.still} toujours écartée(s), ${st.noRef} sans image de référence`);
      return;
    }
    const row = await dbGet('SELECT * FROM tracked_listings WHERE id = ?', [id]);
    if (!row || row.status !== 'rejected' || !row.image) return;
    const ref = await getCardImageUrl(row.card_name, row.card_number, translateCardName(row.card_name)).catch(() => null);
    if (!ref) {
      const n = (_photoReevalTries.get(id) || 0) + 1;
      _photoReevalTries.set(id, n);
      if (n < 3) _photoReevalQueue.push(id); else _photoReevalStats.noRef++;
      return;
    }
    const photo = String(row.image).replace(/(i\.ebayimg\.com\/.*\/s-l)\d+\./, '$1500.');
    const sim = await withTimeout(imageSimilarity(ref, photo), 60000, 'photo').catch(() => null);
    _photoReevalStats.checked++;
    if (sim !== null && sim < PHOTO_MIN_SIMILARITY) {
      await dbRun('UPDATE tracked_listings SET reject_reason = ? WHERE id = ?', [`photo différente (${sim} %)`, row.id]);
      _photoReevalStats.still++;
      return;
    }
    await dbRun("UPDATE tracked_listings SET status = 'sold', reject_reason = NULL WHERE id = ?", [row.id]);
    await dbRun(`INSERT OR IGNORE INTO sold_items (card_name, card_number, title, price, currency, sold_date, link, img, condition, country, source)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [row.card_name, row.card_number || '', row.title || '', row.price, row.currency || '€', ddmmyyyy(row.sold_at || Date.now()), row.url, row.image || '', row.condition || '', 'FR', detSaleSource(row)]);
    await dbRun('UPDATE sold_items SET excluded = 0 WHERE (link = ? OR link GLOB ?) AND card_name = ?', [row.url, row.url + '#v*', row.card_name]);
    _photoReevalStats.restored++;
    console.log(`📷 Vente réintégrée : "${row.card_name}" ${Number(row.price).toFixed(2)} € (photo ${sim === null ? 'non comparable' : sim + ' %'})`);
  } catch (e) { console.error('repassage photo:', e.message); }
  finally { _photoReevalBusy = false; }
}
setTimeout(() => setInterval(reevalNextPhotoReject, 20000), 6 * 60000);

// Repassage UNIQUE (8 nov. 2026) des ventes écartées « langue : FR / French » à cause du
// champ Langue mal lu. Chaque vente repasse les contrôles (sans ce champ) ; une toutes les 20 s.
const LANG_FR_REEVAL_FLAG = path.join(__dirname, '.langue-fr-reeval-20261108');
let _langFrQueue = null, _langFrBusy = false;
const _langFrStats = { restored: 0, still: 0 };
async function reevalNextLangFrReject() {
  if (_langFrBusy || fs.existsSync(LANG_FR_REEVAL_FLAG)) return;
  _langFrBusy = true;
  try {
    if (_langFrQueue === null) {
      _langFrQueue = (await dbAll(`SELECT id, reject_reason FROM tracked_listings WHERE status = 'rejected'
        AND reject_reason LIKE 'langue : %' AND (manual IS NULL OR manual = 0) ORDER BY id`))
        .filter(r => isFrenchLangAspect(r.reject_reason.slice('langue : '.length))).map(r => r.id);
      console.log(`🔁 Repassage des ventes écartées « langue : FR » : ${_langFrQueue.length} à revoir`);
    }
    const id = _langFrQueue.shift();
    if (id === undefined) {
      fs.writeFileSync(LANG_FR_REEVAL_FLAG, new Date().toISOString());
      console.log(`✅ Repassage « langue : FR » terminé : ${_langFrStats.restored} réintégrée(s), ${_langFrStats.still} toujours écartée(s)`);
      return;
    }
    const row = await dbGet('SELECT * FROM tracked_listings WHERE id = ?', [id]);
    if (!row || row.status !== 'rejected') return;
    const reason = await saleRejectReason(row, {}).catch(() => null);
    if (reason) {
      await dbRun('UPDATE tracked_listings SET reject_reason = ? WHERE id = ?', [reason, row.id]);
      _langFrStats.still++;
      return;
    }
    await dbRun("UPDATE tracked_listings SET status = 'sold', reject_reason = NULL WHERE id = ?", [row.id]);
    await dbRun(`INSERT OR IGNORE INTO sold_items (card_name, card_number, title, price, currency, sold_date, link, img, condition, country, source)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [row.card_name, row.card_number || '', row.title || '', row.price, row.currency || '€', ddmmyyyy(row.sold_at || Date.now()), row.url, row.image || '', row.condition || '', 'FR', detSaleSource(row)]);
    await dbRun('UPDATE sold_items SET excluded = 0 WHERE (link = ? OR link GLOB ?) AND card_name = ?', [row.url, row.url + '#v*', row.card_name]);
    _langFrStats.restored++;
    console.log(`🔁 Vente réintégrée (langue FR) : "${row.card_name}" ${Number(row.price).toFixed(2)} €`);
  } catch (e) { console.error('repassage langue FR:', e.message); }
  finally { _langFrBusy = false; }
}
setTimeout(() => setInterval(reevalNextLangFrReject, 20000), 4 * 60000);

// Repassage UNIQUE (21 oct. 2026) des ventes Vinted retenues dont le titre n'a pas de numéro, avec la
// nouvelle règle (carte seule de ce nom dans sa série, sinon photo ≥ 60 %). Une vente toutes les 20 s.
const NONUM_REEVAL_FLAG = path.join(__dirname, '.vinted-sans-numero-20261021');
let _nonumQueue = null, _nonumBusy = false;
const _nonumStats = { checked: 0, rejected: 0 };
async function reevalNextNonumSale() {
  if (_nonumBusy || fs.existsSync(NONUM_REEVAL_FLAG)) return;
  _nonumBusy = true;
  try {
    if (_nonumQueue === null) {
      const rows = await dbAll(`SELECT id, title, card_number FROM tracked_listings WHERE source = 'vinted' AND status = 'sold'
                                AND (manual IS NULL OR manual = 0) AND card_number != ''`);
      _nonumQueue = rows.filter(r => !vintedTitleHasNumber(r.title, r.card_number)).map(r => r.id);
      console.log(`🔢 Repassage des ventes Vinted sans numéro dans le titre : ${_nonumQueue.length} à revoir`);
    }
    const id = _nonumQueue.shift();
    if (id === undefined) {
      fs.writeFileSync(NONUM_REEVAL_FLAG, new Date().toISOString());
      console.log(`✅ Repassage Vinted sans numéro terminé : ${_nonumStats.checked} revue(s), ${_nonumStats.rejected} écartée(s)`);
      return;
    }
    const row = await dbGet(`SELECT * FROM tracked_listings WHERE id = ? AND status = 'sold'`, [id]);
    if (!row || !await nameAmbiguousInSet(row.card_name, row.card_number)) return;
    _nonumStats.checked++;
    const sim = await withTimeout(photoSimilarityFor(row), 60000, 'photo').catch(() => null);
    if (sim !== null && sim >= PHOTO_STRICT_SIMILARITY) return;
    const reason = `numéro absent, plusieurs « ${row.card_name} » dans la série (photo ${sim === null ? 'non comparable' : sim + ' %'})`;
    await dbRun("UPDATE tracked_listings SET status = 'rejected', reject_reason = ? WHERE id = ?", [reason, row.id]);
    await dbRun('UPDATE sold_items SET excluded = 1 WHERE (link = ? OR link GLOB ?) AND card_name = ? AND (manual IS NULL OR manual = 0)', [row.url, row.url + '#v*', row.card_name]);
    _nonumStats.rejected++;
    console.log(`🚫 Vente Vinted écartée : "${row.card_name}" ${Number(row.price).toFixed(2)} € — ${row.title} (${reason})`);
  } catch (e) { console.error('repassage Vinted sans numéro:', e.message); }
  finally { _nonumBusy = false; }
}
setTimeout(() => setInterval(reevalNextNonumSale, 20000), 8 * 60000);

async function recordListingSale(row, price, soldAt, source, aspects = {}, condition = '', bestOffer = false) {
  condition = condition || row.condition || '';
  const reason = await saleRejectReason({ ...row, condition }, aspects);
  if (reason) {
    await dbRun("UPDATE tracked_listings SET status = 'rejected', reject_reason = ?, sold_at = ?, price = ?, condition = ? WHERE id = ?", [reason, soldAt, price, condition || null, row.id]);
    console.log(`🚫 Vente ${source} écartée : "${row.card_name}" ${price.toFixed(2)} € (${reason})`);
    return;
  }
  await dbRun('UPDATE tracked_listings SET status = ?, sold_at = ?, price = ?, condition = ? WHERE id = ?', ['sold', soldAt, price, condition || null, row.id]);
  const r = await dbRun(
    `INSERT OR IGNORE INTO sold_items (card_name, card_number, title, price, currency, sold_date, link, img, condition, country, source, variant, offer)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [row.card_name, row.card_number || '', row.title || '', price, row.currency || '€', ddmmyyyy(soldAt), row.url, row.image || '', condition, 'FR', source,
     variantFromAspects(aspects), bestOffer ? 1 : null]
  );
  if (r.changes) { console.log(`💰 Vente ${source} : "${row.card_name}" ${price.toFixed(2)} €`); invalidatePricesCache(row.card_number || ''); }
}

// Repassage UNIQUE (9 déc. 2026) : ventes écartées « prix élevé, langue non confirmée » alors que le prix
// était comparé à la cote de la version normale (1re édition, Reverse…). Relues avec la nouvelle règle
// (cote de la même version) ; gardées si plus rien ne les écarte. Une fois, 8 min après le démarrage.
const PRICE_VARIANT_FLAG = path.join(__dirname, '.prix-eleve-version-20261209');
setTimeout(async () => {
  if (fs.existsSync(PRICE_VARIANT_FLAG)) return;
  try {
    const rows = await dbAll(`SELECT * FROM tracked_listings WHERE status = 'rejected' AND (manual IS NULL OR manual = 0)
                              AND reject_reason LIKE 'prix élevé%' AND sold_at > ?`, [Date.now() - 90 * 86400000]);
    let kept = 0;
    for (const row of rows) {
      if (variantOf(row.title || '') === 'Normale') continue;
      await yieldLoop();
      await recordListingSale(row, row.price, row.sold_at, row.source === 'vinted' ? 'vinted' : row.end_time ? 'ebay-enchere' : 'ebay-achat');
      const after = await dbGet('SELECT status FROM tracked_listings WHERE id = ?', [row.id]);
      if (after?.status === 'sold') kept++;
    }
    fs.writeFileSync(PRICE_VARIANT_FLAG, JSON.stringify({ at: new Date().toISOString(), checked: rows.length, kept }));
    console.log(`🔁 Ventes « prix élevé » d'une autre version relues : ${kept} gardée(s) sur ${rows.length}`);
  } catch (e) { console.error('repassage prix élevé / version:', e.message); }
}, 8 * 60000);

// Annonces Vinted de la carte (hors gradées et hors langues étrangères), quel que soit le prix max de l'alerte
async function recordVintedListings(w, items) {
  const forCard = items.filter(it => it.price > 0 && it.id && titleMatchesCard(it.title, w.card_name, w.card_number) && !detectGrade(it.title));
  const cardItems = await frenchOnlyFor(w.card_name, w.card_number) ? vintedFrenchOnly(forCard) : forCard;
  for (const it of cardItems) {
    await upsertListing({ source: 'vinted', listingId: String(it.id), cardName: w.card_name, cardNumber: w.card_number,
      title: (it.name || it.title || '').slice(0, 200), price: it.price, url: it.url, image: it.image,
      condition: conditionFromText(it.title) || null });
  }
}

// Une promesse qui ne se termine jamais (page Chromium figée…) bloquerait la tâche
// de fond pour toujours : on abandonne au bout de ms.
function withTimeout(promise, ms, label) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${label} : délai dépassé (${ms / 1000} s)`)), ms); })])
    .finally(() => clearTimeout(t));
}

// Vérification des ventes Vinted : une annonce toutes les 5 min (≈ 290/jour), jamais
// en même temps qu'une recherche de la veille Vinted (un seul Chromium à la fois).
let _vintedSalesChecking = false;
// Relecture UNIQUE (20 oct. 2026) des annonces Vinted classées « supprimées » avant la
// correction : une vente passait pour une suppression. Même rythme que la revérification
// (elle prend sa place, une annonce par tour), fichier repère une fois terminée.
const VINTED_RECHECK_FLAG = path.join(__dirname, '.vinted-gone-recheck-20261020');
let _vintedGoneQueue = null;
const _vintedGoneStats = { sold: 0, removed: 0, back: 0, other: 0 };
async function nextVintedGoneRow() {
  if (fs.existsSync(VINTED_RECHECK_FLAG)) return null;
  if (_vintedGoneQueue === null) {
    _vintedGoneQueue = (await dbAll(`SELECT id FROM tracked_listings WHERE source = 'vinted' AND status = 'gone'
                                     AND (reject_reason IS NULL OR reject_reason != 'relu-20oct')`)).map(r => r.id);
    console.log(`🔁 Relecture des annonces Vinted classées supprimées : ${_vintedGoneQueue.length} à relire`);
  }
  while (_vintedGoneQueue.length) {
    const row = await dbGet(`SELECT * FROM tracked_listings WHERE id = ? AND status = 'gone'`, [_vintedGoneQueue.shift()]);
    if (row) return row;
  }
  fs.writeFileSync(VINTED_RECHECK_FLAG, new Date().toISOString());
  const st = _vintedGoneStats;
  console.log(`✅ Relecture Vinted terminée : ${st.sold} vendue(s) récupérée(s), ${st.removed} vraiment supprimée(s), ${st.back} encore en vente (remise(s) en suivi), ${st.other} autre(s)`);
  return null;
}
async function recheckVintedGone(row) {
  _vintedPagePrice.delete(row.url);
  const status = await withTimeout(checkVintedItemLight(row.url), 45000, 'relecture Vinted').catch(() => null);
  if (status) row = await refreshVintedRowPrice(row);
  console.log(`🔁 Relecture Vinted "${row.card_name}" : ${status || 'échec'}`);
  if (status === 'sold') {
    // vendue entre le dernier passage « en vente » et le classement en supprimée
    await recordListingSale(row, row.price, row.checked_at || row.last_seen || Date.now(), 'vinted');
    _vintedGoneStats.sold++;
  } else if (status === 'removed') {
    await dbRun("UPDATE tracked_listings SET reject_reason = 'relu-20oct' WHERE id = ?", [row.id]);
    _vintedGoneStats.removed++;
  } else if (status === 'available' || status === 'maybe-sold') {
    await dbRun("UPDATE tracked_listings SET status = 'active', checked_at = ?, nobuy_since = ? WHERE id = ?",
                [Date.now(), status === 'maybe-sold' ? Date.now() : null, row.id]);
    _vintedGoneStats.back++;
  } else {
    await dbRun("UPDATE tracked_listings SET reject_reason = 'relu-20oct' WHERE id = ?", [row.id]);
    _vintedGoneStats.other++;
  }
}

// ── Repassage UNIQUE (20 oct. 2026) des ventes retenues des 30 derniers jours avec les
// règles renforcées (gradées, langue, prix élevé douteux). Les décisions manuelles sont
// respectées. eBay : d'après le titre, tout de suite ; Vinted : page relue (description),
// une annonce par tour de la revérification Vinted. Fichier repère à la fin.
const SALES_REEVAL_FLAG = path.join(__dirname, '.sales-reeval-20261020-v2');
let _reevalVintedQueue = null;
let _reevalReady = false; // la file Vinted n'est lue qu'une fois remplie et la partie eBay finie
const _reevalStats = { checked: 0, rejected: 0, examples: [] };
async function reevalReject(row, reason) {
  await dbRun("UPDATE tracked_listings SET status = 'rejected', reject_reason = ? WHERE id = ?", [reason, row.id]);
  await dbRun('UPDATE sold_items SET excluded = 1 WHERE (link = ? OR link GLOB ?) AND card_name = ? AND (manual IS NULL OR manual = 0)', [row.url, row.url + '#v*', row.card_name]);
  _reevalStats.rejected++;
  if (_reevalStats.examples.length < 8) _reevalStats.examples.push(`${row.card_name} ${row.price} € (${reason})`);
  console.log(`🚫 Repassage : "${row.card_name}" ${Number(row.price).toFixed(2)} € écartée (${reason})`);
}
async function startSalesReeval() {
  if (fs.existsSync(SALES_REEVAL_FLAG) || _reevalVintedQueue !== null) return;
  const since = 0; // toutes les ventes retenues (les ventes Vinted relues peuvent dater de plus de 30 j)
  const rows = await dbAll(`SELECT * FROM tracked_listings WHERE status = 'sold' AND (manual IS NULL OR manual = 0) AND sold_at >= ?`, [since]);
  _reevalVintedQueue = rows.filter(r => r.source === 'vinted').map(r => r.id);
  for (const row of rows) {
    if (row.source === 'vinted') continue;
    _reevalStats.checked++;
    const reason = await saleRejectReason(row, {}).catch(() => null);
    if (reason) await reevalReject(row, reason);
  }
  _reevalReady = true;
  console.log(`🔁 Repassage des ventes : ${rows.length - _reevalVintedQueue.length} eBay vérifiées, ${_reevalVintedQueue.length} Vinted à relire`);
}
setTimeout(() => startSalesReeval().catch(e => console.error('repassage ventes:', e.message)), 90 * 1000);
async function nextReevalVintedRow() {
  if (!_reevalReady || !_reevalVintedQueue || fs.existsSync(SALES_REEVAL_FLAG)) return null;
  while (_reevalVintedQueue.length) {
    const row = await dbGet(`SELECT * FROM tracked_listings WHERE id = ? AND status = 'sold' AND (manual IS NULL OR manual = 0)`, [_reevalVintedQueue.shift()]);
    if (row) return row;
  }
  fs.writeFileSync(SALES_REEVAL_FLAG, new Date().toISOString());
  console.log(`✅ Repassage des ventes terminé : ${_reevalStats.checked} vérifiées, ${_reevalStats.rejected} écartée(s)${_reevalStats.examples.length ? ' — ex. ' + _reevalStats.examples.join(' ; ') : ''}`);
  return null;
}

let _vintedExpireAt = 0;
async function checkVintedSales() {
  // Lecture légère par requête HTTP (19 oct. 2026) : plus besoin d'attendre Chromium
  if (_vintedSalesChecking) return;
  _vintedSalesChecking = true;
  try {
    const reRow = await nextReevalVintedRow();
    if (reRow) {
      await withTimeout(fetchVintedLd(reRow.url), 45000, 'repassage Vinted').catch(() => null); // lit la description
      _reevalStats.checked++;
      const reason = await saleRejectReason(reRow, {}).catch(() => null);
      if (reason) await reevalReject(reRow, reason);
      return;
    }
    const goneRow = await nextVintedGoneRow();
    if (goneRow) { await recheckVintedGone(goneRow); return; }
    const now = Date.now();
    // Écriture faite toutes les 40 s avant ; toutes les 10 min suffisent (annonces de plusieurs mois)
    if (now - _vintedExpireAt > 10 * 60000) {
      _vintedExpireAt = now;
      await dbRun(`UPDATE tracked_listings SET status = 'expired' WHERE status = 'active' AND first_seen < ?`, [now - LISTING_MAX_AGE_MS]);
    }
    let row = await dbGet(
      `SELECT * FROM tracked_listings ${_idxReady.vintedCheck ? 'INDEXED BY idx_tl_vinted_check' : ''} WHERE source = 'vinted' AND status = 'active'
       AND (checked_at IS NULL OR checked_at < ?) AND first_seen < ?
       ORDER BY checked_at IS NOT NULL, checked_at LIMIT 1`, [now - VINTED_RECHECK_MS, now - VINTED_RECHECK_MS]);
    if (!row) return;
    await dbRun('UPDATE tracked_listings SET checked_at = ? WHERE id = ?', [Date.now(), row.id]);
    _vintedPagePrice.delete(row.url);
    const status = await withTimeout(checkVintedItemLight(row.url), 45000, 'vérif Vinted').catch(() => null);
    console.log(`🧾 Vérif Vinted "${row.card_name}" : ${status || 'échec'}`);
    if (status) row = await refreshVintedRowPrice(row);
    if (status === 'sold') await recordListingSale(row, row.price, Date.now(), 'vinted'); // description lue par fetchVintedLd
    else if (status === 'maybe-sold') {
      // 1er relevé : on note l'heure ; 2e relevé au moins 24 h plus tard, toujours pareil : vendue
      if (row.nobuy_since && Date.now() - row.nobuy_since >= 24 * 3600000) await recordListingSale(row, row.price, row.nobuy_since, 'vinted');
      else if (!row.nobuy_since) await dbRun('UPDATE tracked_listings SET nobuy_since = ? WHERE id = ?', [Date.now(), row.id]);
    }
    else if (status === 'available' && row.nobuy_since) await dbRun('UPDATE tracked_listings SET nobuy_since = NULL WHERE id = ?', [row.id]);
    else if (status === 'removed') await dbRun("UPDATE tracked_listings SET status = 'gone' WHERE id = ?", [row.id]);
    else if (status === 'foreign' && await frenchOnlyFor(row.card_name, row.card_number)) {
      await dbRun("UPDATE tracked_listings SET status = 'rejected', reject_reason = 'annonce non française' WHERE id = ?", [row.id]);
    }
  } catch (e) { console.error('checkVintedSales:', e.message); }
  finally { _vintedSalesChecking = false; }
}
setInterval(healthTask('vinted-sales', checkVintedSales), VINTED_CHECK_EVERY_MS);

// ── Relecture UNIQUE (20 oct. 2026) du prix des ventes Vinted déjà enregistrées (retenues et
// écartées) : jusqu'ici le prix gardé était celui de la dernière recherche où l'annonce était
// apparue, pas le prix final (Mew 152/128 enregistrée à 170 € au lieu de 100 €). Une page
// toutes les 45 s, jamais en même temps qu'une vérification Vinted ; le prix est corrigé dans
// le suivi et dans les ventes de la cote. Fichier témoin quand c'est fini.
// Reprenable (21 oct. 2026) : chaque annonce relue est notée dans vinted_price_rechecks, une
// relance repart où elle s'était arrêtée. Les ventes enregistrées après le déploiement du
// 21 oct. 00h41 ont déjà leur prix relu à la vérification : pas à relire.
const VINTED_PRICE_FIX_FLAG = path.join(__dirname, '.vinted-prix-relus-20261020');
const VINTED_PRICE_FIX_BEFORE = new Date('2026-10-21T00:41:00+02:00').getTime();
db.run(`CREATE TABLE IF NOT EXISTS vinted_price_rechecks (
  listing_id INTEGER PRIMARY KEY, checked_at INTEGER, old_price REAL, new_price REAL
)`);
let _vintedPriceFixQueue = null;
async function fixNextVintedSalePrice() {
  if (_vintedSalesChecking || fs.existsSync(VINTED_PRICE_FIX_FLAG)) return;
  _vintedSalesChecking = true;
  try {
    if (_vintedPriceFixQueue === null) {
      _vintedPriceFixQueue = (await dbAll(`SELECT id FROM tracked_listings WHERE source = 'vinted'
                                           AND status IN ('sold', 'rejected') AND sold_at IS NOT NULL AND sold_at < ?
                                           AND id NOT IN (SELECT listing_id FROM vinted_price_rechecks)
                                           ORDER BY sold_at DESC`, [VINTED_PRICE_FIX_BEFORE])).map(r => r.id);
      const done = (await dbGet('SELECT COUNT(*) n FROM vinted_price_rechecks')).n;
      console.log(`🏷️ Relecture du prix des ventes Vinted : ${_vintedPriceFixQueue.length} à relire (${done} déjà relue(s))`);
    }
    const id = _vintedPriceFixQueue.shift();
    if (id === undefined) {
      fs.writeFileSync(VINTED_PRICE_FIX_FLAG, new Date().toISOString());
      const st = await dbGet(`SELECT COUNT(*) checked, SUM(new_price IS NULL) noPrice,
                              SUM(new_price IS NOT NULL AND ABS(new_price - old_price) >= 0.005) fixed FROM vinted_price_rechecks`);
      console.log(`✅ Relecture des prix Vinted terminée : ${st.checked} relue(s), ${st.fixed || 0} prix corrigé(s), ${st.noPrice || 0} sans prix lisible`);
      return;
    }
    const row = await dbGet('SELECT * FROM tracked_listings WHERE id = ?', [id]);
    if (!row) return;
    _vintedPagePrice.delete(row.url);
    await withTimeout(fetchVintedLd(row.url), 45000, 'prix Vinted').catch(() => null);
    const p = _vintedPagePrice.get(row.url);
    await dbRun('INSERT OR REPLACE INTO vinted_price_rechecks (listing_id, checked_at, old_price, new_price) VALUES (?, ?, ?, ?)',
                [row.id, Date.now(), row.price, p > 0 ? p : null]);
    if (!(p > 0)) return;
    if (Math.abs(p - row.price) < 0.005) return;
    await dbRun('UPDATE tracked_listings SET price = ? WHERE id = ?', [p, row.id]);
    const r = await dbRun("UPDATE sold_items SET price = ? WHERE link = ? AND source = 'vinted'", [p, row.url]);
    console.log(`🏷️ Prix de vente Vinted corrigé "${row.card_name}" : ${Number(row.price).toFixed(2)} → ${p.toFixed(2)} €${r.changes ? '' : ' (vente écartée)'}`);
  } catch (e) { console.error('relecture prix Vinted:', e.message); }
  finally { _vintedSalesChecking = false; }
}
setTimeout(() => setInterval(fixNextVintedSalePrice, 45000), 5 * 60000);

// Cartes analysées à la main : surveillées en arrière-plan 60 jours (200 max), sans
// apparaître dans le Suivi — seulement si elles ne sont pas déjà suivies (Suivi ou
// alerte Vinted). Liste vidée UNE fois le 20 oct. 2026 pour repartir propre (fichier repère).
const HISTORY_CARDS_PURGE_FLAG = path.join(__dirname, '.history-cards-purge-20261020-v2');
db.run(`CREATE TABLE IF NOT EXISTS history_cards (
  card_key TEXT PRIMARY KEY, card_name TEXT NOT NULL, card_number TEXT DEFAULT '', last_analysed INTEGER
)`, () => {
  if (fs.existsSync(HISTORY_CARDS_PURGE_FLAG)) return;
  db.run('DELETE FROM history_cards', err => {
    if (err) return console.error('vidage history_cards:', err.message);
    fs.writeFileSync(HISTORY_CARDS_PURGE_FLAG, new Date().toISOString());
    console.log('🧹 Cartes ajoutées par des Analyses : liste vidée (une seule fois)');
  });
});
const HISTORY_CARDS_MAX = 200;
const HISTORY_CARD_TTL_MS = 60 * 86400000;
async function rememberAnalysedCard(name, number) {
  if (!name) return;
  // Déjà suivie (Suivi ou alerte Vinted) : rien à ajouter
  if (loadTracking().some(t => sameCard(t.cardName, t.cardNumber || '', name, number || ''))) return;
  const watches = await dbAll('SELECT card_name, card_number FROM vinted_watches').catch(() => []);
  if (watches.some(w => sameCard(w.card_name, w.card_number || '', name, number || ''))) return;
  const key = `${normalizeForMatch(name)}|${String(number || '').toLowerCase()}`;
  await dbRun(`INSERT INTO history_cards (card_key, card_name, card_number, last_analysed) VALUES (?,?,?,?)
               ON CONFLICT(card_key) DO UPDATE SET last_analysed = excluded.last_analysed`, [key, name, number || '', Date.now()]);
}

// Cartes suivies = Suivi + alertes Vinted + cartes analysées récemment (sans doublon)
async function followedCards() {
  const analysed = []; // les cartes analysées ne sont plus surveillées à part (séries automatiques)
  const list = [
    ...loadTracking().filter(t => t.enabled !== false).map(t => ({ name: t.cardName, number: t.cardNumber || '' })),
    ...(await dbAll('SELECT card_name, card_number FROM vinted_watches WHERE enabled = 1')).map(w => ({ name: w.card_name, number: w.card_number || '' })),
    ...analysed.map(a => ({ name: a.card_name, number: a.card_number || '' })),
  ];
  const seen = new Set();
  return list.filter(c => { const k = `${normalizeForMatch(c.name)}|${c.number}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

async function ebayBrowseGet(apiPath, params = null) {
  if (!ebayBackgroundQuotaLeft()) throw new Error('quota eBay du jour atteint');
  countEbayApiCall();
  const token = await getEbayToken();
  const url = `https://api.ebay.com/buy/browse/v1/${apiPath}${params ? '?' + new URLSearchParams(params) : ''}`;
  return (await axios.get(url, { timeout: 20000, headers: { Authorization: `Bearer ${token}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_FR' } })).data;
}

// Relevé des annonces eBay, étalé : UNE carte toutes les 3 min (≤ 480 recherches/jour),
// celle relevée il y a le plus longtemps, et seulement si son dernier relevé date
// de plus de 6 h. La Browse API donne, même après la fin d'une annonce, la quantité
// vendue (estimatedSoldQuantity) : c'est ce qui permet de savoir si elle a été vendue.
const _ebayCardLastScan = new Map(); // "nom|numéro" -> date du dernier relevé
let _ebayListingScanning = false;
async function scanNextEbayCard() {
  if (_ebayListingScanning || _ebayBgBusy || !EBAY_CLIENT_ID || !ebayBackgroundQuotaLeft()) return;
  const lock = bgAcquire();
  if (!lock) return;
  _ebayListingScanning = true;
  try {
    const now = Date.now();
    const followed = await followedCards();
    _followedCardCount = followed.length;
    const cards = followed
      .map(c => ({ ...c, key: `${normalizeForMatch(c.name)}|${c.number}` }))
      .filter(c => now - (_ebayCardLastScan.get(c.key) || 0) > EBAY_CARD_RESCAN_MS)
      .sort((a, b) => (_ebayCardLastScan.get(a.key) || 0) - (_ebayCardLastScan.get(b.key) || 0));
    const c = cards[0];
    if (!c) return;
    _ebayCardLastScan.set(c.key, now);
    const data = await ebayBrowseGet('item_summary/search', {
      q: [c.name, queryNumber(c.number)].filter(Boolean).join(' '), category_ids: '183454', limit: '200',
      filter: 'buyingOptions:{AUCTION|FIXED_PRICE}',
    }).finally(() => bgRelease(lock));
    const cardItems = (data.itemSummaries || []).filter(it => titleMatchesCard(it.title, c.name, c.number) && !detectGrade(it.title));
    const items = await frenchOnlyFor(c.name, c.number) ? filterByLang(cardItems, 'FR', it => it.title) : cardItems;
    for (const it of items) {
      const isAuction = (it.buyingOptions || []).includes('AUCTION');
      const price = parseFloat((isAuction ? it.currentBidPrice : it.price)?.value);
      if (!(price > 0)) continue;
      const itemNum = (String(it.itemId).match(/\|(\d+)\|/) || [])[1] || it.itemId;
      await upsertListing({ source: 'ebay', listingId: it.itemId, cardName: c.name, cardNumber: c.number, title: it.title.slice(0, 200),
        price, currency: '€', url: `https://www.ebay.fr/itm/${itemNum}`, image: it.image?.imageUrl,
        bidCount: isAuction ? (it.bidCount || 0) : null, endTime: isAuction ? (Date.parse(it.itemEndDate) || null) : null });
    }
  } catch (e) { console.error('relevé annonces eBay:', e.response?.status || e.message); }
  finally { _ebayListingScanning = false; bgRelease(lock); _lastEbayWorkAt = Date.now(); }
}
setInterval(healthTask('ebay-cards', scanNextEbayCard), EBAY_SCAN_EVERY_MS);

// ── REPÉRAGE DES ANNONCES PAR SÉRIE (Browse API, 20 oct. 2026) ──────────────────
// Le scrape des ventes terminées est bloqué la plupart du temps : les séries passent
// donc par l'API officielle. Une recherche par série (nom français, catégorie cartes
// Pokémon, eBay France), 200 annonces par appel, quelques pages, au rythme des paliers
// (dernière série chaque jour…). Chaque annonce est rattachée à sa carte par son numéro
// « 125/197 » ET son nom ; lots, fausses cartes, gradées et titres sans numéro ignorés.
// Les annonces entrent ensuite dans la revérification (checkNextEbaySale) avec prio 0 :
// les cartes de l'utilisateur passent avant, puis les plus chères.
const SERIES_SCAN_EVERY_MS = 60 * 1000;   // au plus 1 page de repérage par minute
const SERIES_SCAN_MAX_PAGES_LATEST = 25;  // dernière série : jusqu'à 5 000 annonces (5 nov. 2026 : 30 ans = 6 000 résultats)
// 4 nov. 2026 : 5 → 15 pages. 119 séries sur 184 butaient sur 5 pages (1 000 annonces pour
// 200-280 cartes, ~3 annonces par carte) ; coût ≈ +60 appels/jour, quota largement suffisant.
const SERIES_SCAN_MAX_PAGES = 15;         // autres séries : jusqu'à 3 000 annonces
db.run(`CREATE TABLE IF NOT EXISTS auto_series_sets (
  set_id TEXT PRIMARY KEY, last_scan INTEGER, last_pages INTEGER, last_found INTEGER
)`, () => {
  // Passage hebdomadaire « enchères seulement » (21 oct. 2026)
  db.run(`ALTER TABLE auto_series_sets ADD COLUMN last_auction_scan INTEGER`, () => {});
  db.run(`ALTER TABLE auto_series_sets ADD COLUMN last_auction_pages INTEGER`, () => {});
});
// Passage « enchères seulement » (21 oct. 2026, choix du user) : chaque semaine, toutes les
// séries parcourues moins souvent qu'une fois par semaine sont relues sur leurs seules enchères
// (une enchère ne coûte qu'une lecture, à sa fin, et donne un vrai prix de vente). Étalé sur la
// semaine : une série toutes les 7 j / nombre de séries, pages à 1 par minute, après les parcours dus.
// 22 nov. 2026 : tous les 2 jours (avant : chaque semaine), séries hebdomadaires comprises. 15 % des enchères
// relues sont vendues et beaucoup durent 1 à 5 jours : un passage par semaine en ratait une bonne partie.
const AUCTION_PASS_EVERY_MS = 2 * 86400000;
const AUCTION_PASS_MAX_PAGES = 5;
let _auctionPassLastStart = 0;
let _auctionPassSets = 0;          // séries concernées (pour l'écart entre deux séries)
let _seriesScan = null;          // { setId, setName, offset, page, maxPages, found, cards }
let _seriesApiPerDay = 0;        // estimation (appels/jour) pour le budget des lectures
const SERIES_API_COUNT_FILE = path.join(__dirname, 'series-api-count.json');
const _seriesApiCount = (() => { try { return JSON.parse(fs.readFileSync(SERIES_API_COUNT_FILE, 'utf8')); } catch { return { day: '', n: 0 }; } })();
function saveSeriesApiCount() { fs.writeFile(SERIES_API_COUNT_FILE, JSON.stringify(_seriesApiCount), () => {}); }
const { isUsableSale } = require('./cote');
const cleanNum = x => String(x || '').toLowerCase().replace(/^0+(?=\d)/, '');

async function nextSeriesSetToScan() {
  const latest = await latestSeriesIds();
  const sets = await dbAll(`SELECT c.set_id, MAX(c.set_name) AS set_name, MAX(c.release_date) AS rd,
                                   julianday('now') - julianday(MAX(c.release_date)) AS age, s.last_scan, s.last_pages,
                                   s.last_auction_scan, s.last_auction_pages
                            FROM auto_series_cards c LEFT JOIN auto_series_sets s ON s.set_id = c.set_id
                            WHERE c.release_date <= date('now') GROUP BY c.set_id`);
  const now = Date.now();
  let best = null, perDay = 0, auction = null, auctionSets = 0;
  for (const st of sets) {
    const isLatest = latest.includes(st.set_id);
    const tier = isLatest ? SERIES_TIERS[0] : SERIES_TIERS.find((t, k) => k > 0 && st.age < t.maxDays) || SERIES_TIERS[SERIES_TIERS.length - 1];
    perDay += (st.last_pages || 2) / tier.everyDays;
    const overdue = (now - (st.last_scan || 0)) / (tier.everyDays * 86400000);
    if (overdue >= 1 && (!best || overdue > best.overdue || (overdue === best.overdue && st.rd > best.rd)))
      best = { ...st, overdue, maxPages: isLatest ? SERIES_SCAN_MAX_PAGES_LATEST : SERIES_SCAN_MAX_PAGES };
    // Enchères seulement : séries parcourues moins d'une fois par semaine. Un parcours complet
    // compte aussi (il contient les enchères) : last_auction_scan est posé par les deux.
    if (tier.everyDays * 86400000 > AUCTION_PASS_EVERY_MS) {
      auctionSets++;
      perDay += (st.last_auction_pages || 1) * 86400000 / AUCTION_PASS_EVERY_MS;
      const last = Math.max(st.last_auction_scan || 0, st.last_scan || 0);
      if (now - last >= AUCTION_PASS_EVERY_MS && (!auction || last < auction.lastAuction))
        auction = { ...st, lastAuction: last, maxPages: AUCTION_PASS_MAX_PAGES, auctionOnly: true };
    }
  }
  _seriesApiPerDay = perDay;
  _auctionPassSets = auctionSets;
  if (best) return best;
  // Étalement : une série d'enchères toutes les 7 j / nombre de séries concernées (≈ 1 h pour 170)
  if (auction && now - _auctionPassLastStart >= AUCTION_PASS_EVERY_MS / Math.max(1, auctionSets)) {
    _auctionPassLastStart = now;
    return auction;
  }
  return null;
}

// Nom de série → requête eBay : « 30ᵉ Anniversaire » → « 30e Anniversaire »
// + espace manquant devant un chiffre dans les noms TCGdex (« Collection Classique30ᵉ » → « Collection Classique 30e », 21 oct. 2026)
const seriesQuery = name => String(name || '').replace(/ᵉ/g, 'e').replace(/([a-zà-ÿ])(\d)/gi, '$1 $2').replace(/[«»"’:]/g, ' ').replace(/\s+/g, ' ').trim();
// Requête eBay d'une série : les vendeurs n'écrivent jamais les noms TCGdex des sous-séries.
// Vérifié le 21 oct. 2026 (Browse API) : « Tempête Argentée Galerie de Dresseurs » → 0 résultat,
// « pokemon Tempête Argentée TG » → 419 ; « Destinées Radieuses Coffre Étincelant » → 0,
// « pokemon Destinées Radieuses SV » → 1 135 (SV093/SV122…).
// Série classique (21 oct. 2026) : « pokemon + nom + total imprimé » (« pokemon Set de Base 102 »).
// Mesuré en lecture sur la 1re page (200 annonces), titres de la série : XY 5 → 186,
// Triomphant 13 → 180, Éclipse Cosmique 137 → 170, 30e Anniversaire 115 → 154 ; le nom seul
// (« XY », « Tempête », « Évolutions ») ramène surtout d'autres séries.
function seriesSearchQuery(setId, setName, total = '') {
  if (setId === 'mep') return 'pokemon promo MEP';
  if (setId === 'svp') return 'pokemon promo SVP'; // pas « SVP Black Star Promos »
  // Réimpressions (4 nov. 2026) : les vendeurs écrivent « 30 ans », « 30th », « Classic », « reprint »…
  // rarement le nom TCGdex complet : « pokemon Collection Classique 30e Anniversaire » ne donnait
  // qu'une page (24 annonces, surtout d'un seul vendeur) et « pokemon Célébrations classique » 0.
  // Syntaxe Browse API : (a, b) = a OU b. Le rattachement exige ensuite le numéro, le nom et un mot de réimpression.
  // 5 nov. 2026 : les vendeurs écrivent « Dracaufeu 4/102 Célébrations 25 ans » sans « classique » (41 résultats) ;
  // on exige plutôt un des totals d'origine des réimpressions (reprints.json) : 626 résultats testés.
  if (setId === 'cel25cc' || setId === '30th-c') {
    const totals = [...new Set(REPRINTS.filter(e => e.set === setId).flatMap(e => e.originals.map(o => cleanNum(String(o).split('/')[1]))))]
      .filter(t => /^\d+$/.test(t)).sort((a, b) => a - b);
    const kw = setId === 'cel25cc' ? 'célébrations, celebrations, célébration, celebration, classique, classic'
                                   : '30ans, 30e, 30th, ans, célébration, celebration, classique, classic, reprint';
    return `pokemon (${kw}) (${totals.join(', ')})`;
  }
  // 30 ans (5 nov. 2026) : les vendeurs écrivent surtout « Célébration 30 ans », rarement « 30e Anniversaire » :
  // « pokemon 30e Anniversaire 128 » = 845 résultats, avec les variantes = 6 231
  if (setId === '30th') return 'pokemon 128 (30, 30ans, 30e, 30th, célébration, celebration, anniversaire)';
  const name = seriesQuery(setName);
  const sub = name.match(/^(.+?) (Galerie de Dresseurs|Galerie Galaroise|Coffre Étincelant)$/i);
  if (sub) return `pokemon ${sub[1]} ${/Galaroise/i.test(sub[2]) ? 'GG' : /Coffre/i.test(sub[2]) ? 'SV' : 'TG'}`;
  // Total à 2 chiffres (4 nov. 2026) : les cartes récentes l'impriment « 012/084 » ; « pokemon Nuit Noire 84 »
  // ne trouvait que ~100 annonces (1 page) au lieu de ~800. On cherche les deux écritures.
  if (total && /^\d{1,2}$/.test(total)) return `pokemon ${name} (${total}, ${total.padStart(3, '0')})`;
  return total ? `pokemon ${name} ${total}` : `pokemon ${name}`;
}

// Correspondances numéro → carte(s) d'une série (repérage et balayage, 9 nov. 2026 : sorti de scanNextSeriesPage)
async function buildSeriesMatcher(setId) {
  const st = { set_id: setId };
  const cards = await dbAll('SELECT card_name, card_number FROM auto_series_cards WHERE set_id = ?', [st.set_id]);
  // numéro (sans zéros) + total → carte(s) du set
  const byNum = new Map();
  for (const c of cards) {
    const [n, t] = String(c.card_number).split('/');
    const k = `${cleanNum(n)}/${cleanNum(t)}`;
    (byNum.get(k) || byNum.set(k, []).get(k)).push(c);
  }
  // Série de réimpressions : on accepte aussi les numéros d'origine reliés (reprints.json)
  for (const e of REPRINTS.filter(e => e.set === st.set_id)) for (const o of e.originals) {
    const [n, t] = String(o).split('/');
    const k = `${cleanNum(n)}/${cleanNum(t)}`;
    (byNum.get(k) || byNum.set(k, []).get(k)).push({ card_name: e.name, card_number: e.number, reprintOrig: o });
  }
  // numéro à préfixe (TG20, GG05, SV12, RC3…) → carte(s), pour les titres sans total
  const byPrefix = new Map();
  for (const c of cards) {
    const pm = String(c.card_number).split('/')[0].match(/^([A-Za-z]{2,4})0*(\d{1,3})$/);
    if (pm) { const k = `${pm[1].toLowerCase()}${pm[2]}`; (byPrefix.get(k) || byPrefix.set(k, []).get(k)).push(c); }
  }
  // promos sans total (« 001 ») et numéros en lettres/symboles
  const byPromo = new Map(), symbols = [];
  for (const c of cards) {
    const n = String(c.card_number);
    const pn = n.match(/^(?:SVP|MEP)?(\d+)$/i); // « 001 », ou « SVP044 » / « MEP001 » depuis le 21 oct. 2026
    if (pn) { const k = String(parseInt(pn[1], 10)); (byPromo.get(k) || byPromo.set(k, []).get(k)).push(c); }
    else if (!/\d/.test(n.split('/')[0])) symbols.push(c);
  }
  // Total imprimé le plus fréquent (« 102 » pour 4/102) ; aucun pour les réimpressions (numéros d'origine variés)
  const totals = new Map();
  // (petits produits < 60 cartes : kits, McDonald's… gardent le nom seul)
  if (cards.length >= 60 && !REPRINTS.some(e => e.set === st.set_id)) for (const c of cards) {
    const t = String(c.card_number).split('/')[1];
    if (t && /^\d+$/.test(t)) totals.set(cleanNum(t), (totals.get(cleanNum(t)) || 0) + 1);
  }
  const total = [...totals].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  return { byNum, byPrefix, byPromo, symbols, total };
}

// Résultats d'une recherche de série → annonces rattachées à une carte (prêtes pour upsertListing)
async function matchSeriesItems(sc, items) {
  const toSave = [];
  for (const it of items) {
    const title = it.title || '';
    if (!isUsableSale(title) || detectGrade(title)) continue;
    const m = title.match(/([A-Za-z]*\d+[A-Za-z]?)\s*\/\s*([A-Za-z]*\d+)/);
    let cands = null;
    if (m) {
      cands = sc.byNum.get(`${cleanNum(m[1])}/${cleanNum(m[2])}`);
      // Galerie écrite « TG20/TG30 » : on compare aussi sans les lettres du total
      if (!cands && /^[A-Za-z]/.test(m[2])) cands = sc.byNum.get(`${cleanNum(m[1])}/${cleanNum(m[2].replace(/^[A-Za-z]+/, ''))}`);
      // « SV93/SV122 » pour une carte « SV093/122 » : les zéros après les lettres diffèrent
      const pm = !cands && m[1].match(/^([A-Za-z]{2,4})0*(\d{1,3})$/);
      if (pm) cands = sc.byPrefix.get(`${pm[1].toLowerCase()}${pm[2]}`);
    } else {
      // Galerie écrite « TG20 » ou « TG 20 » sans total
      const g = title.match(/(?:^|[^A-Za-z0-9])([A-Za-z]{2,4})\s?0*(\d{1,3})(?!\d)/g) || [];
      for (const tok of g) {
        const mm = tok.match(/([A-Za-z]{2,4})\s?0*(\d{1,3})$/);
        if (mm && sc.byPrefix.has(`${mm[1].toLowerCase()}${mm[2]}`)) { cands = sc.byPrefix.get(`${mm[1].toLowerCase()}${mm[2]}`); break; }
      }
    }
    // Promos sans total (MEP 001) : « MEP 001 », « MEP001 », « #001 », « promo 001 » — jamais un nombre seul
    if (!cands && sc.byPromo.size) {
      const pm = title.match(/(?:mep|svp|promo|#|n°|no\.)\s*-?\s*0*(\d{1,3})(?!\d)/i)
        // numéro AVANT la mention (« Zekrom de N 031 Promo AR - Promo MEP », 21 oct. 2026) — pas « 70/250 »
        || title.match(/(?:^|[^\d/])0*(\d{1,3})\s*-?\s*(?:mep|svp|promo)\b/i);
      if (pm) cands = sc.byPromo.get(pm[1]);
    }
    // Lettres/symboles (Zarbi A/28, !, ?, Lithographie ONE, Mew B…) : le nom + le symbole
    if (!cands && sc.symbols.length) cands = sc.symbols;
    if (!cands) continue; // pas de numéro reconnu dans le titre
    if (!cands) continue;
    const numFor = c => c.reprintOrig || c.card_number; // réimpression : le titre porte le numéro d'origine
    const card = cands.find(c => (titleMatchesCard(title, c.card_name, numFor(c))
                             || titleMatchesCard(title, translateCardName(c.card_name), numFor(c)))
      // Numéro d'origine (4/102) : seulement si le titre désigne bien la réimpression (mot 30 ans/Classic…),
      // sinon c'est la carte d'origine (« Dracaufeu 4/102 Set de base 1999 »)
      && (!c.reprintOrig || reprintTargetOf(title, c.reprintOrig)?.number === c.card_number));
    if (!card) continue;
    if (await frenchOnlyFor(card.card_name, card.card_number) && !filterByLang([it], 'FR', x => x.title).length) continue;
    const isAuction = (it.buyingOptions || []).includes('AUCTION');
    const price = parseFloat((isAuction ? it.currentBidPrice : it.price)?.value);
    if (!(price > 0)) continue;
    const itemNum = (String(it.itemId).match(/\|(\d+)\|/) || [])[1] || it.itemId;
    toSave.push({ source: 'ebay', listingId: it.itemId, cardName: card.card_name, cardNumber: card.card_number, title: title.slice(0, 200),
      price, currency: '€', url: `https://www.ebay.fr/itm/${itemNum}`, image: it.image?.imageUrl, prio: 0,
      bidCount: isAuction ? (it.bidCount || 0) : null, endTime: isAuction ? (Date.parse(it.itemEndDate) || null) : null });
  }
  return toSave;
}

async function scanNextSeriesPage() {
  if (_ebayBgBusy || !EBAY_CLIENT_ID || !ebayBackgroundQuotaLeft() || !loadSeriesAuto().enabled) return;
  const lock = bgAcquire();
  if (!lock) return;
  try {
    if (!_seriesScan) {
      const st = await nextSeriesSetToScan();
      if (!st) return;
      const { byNum, byPrefix, byPromo, symbols, total } = await buildSeriesMatcher(st.set_id);
      _seriesScan = { setId: st.set_id, setName: st.set_name, total, offset: 0, page: 0, maxPages: st.maxPages, found: 0, byNum, byPrefix, byPromo, symbols,
                      auctionOnly: !!st.auctionOnly,
                      sort: !st.auctionOnly && (Math.floor((st.last_scan || 0) / 86400000) % 2 === 1) ? 'newlyListed' : '' };
    }
    const sc = _seriesScan;
    const data = await ebayBrowseGet('item_summary/search', {
      q: seriesSearchQuery(sc.setId, sc.setName, sc.total), category_ids: '183454', limit: '200', offset: String(sc.offset),
      filter: sc.auctionOnly ? 'buyingOptions:{AUCTION}' : 'buyingOptions:{AUCTION|FIXED_PRICE}',
      // Un parcours sur deux par « plus récentes » (4 nov. 2026) : le tri par pertinence renvoie
      // à peu près les mêmes annonces à chaque passage ; les nouvelles s'ajoutent ainsi au suivi.
      ...(sc.sort ? { sort: sc.sort } : {}),
    }).finally(() => bgRelease(lock));
    const day = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
    if (_seriesApiCount.day !== day) { _seriesApiCount.day = day; _seriesApiCount.n = 0; }
    _seriesApiCount.n++;
    saveSeriesApiCount();
    const items = data.itemSummaries || [];
    const toSave = await matchSeriesItems(sc, items);
    if (toSave.length) await withDbTransaction(async () => { for (const l of toSave) await upsertListing(l); });
    sc.found += toSave.length;
    sc.page++; sc.offset += 200;
    const total = data.total || 0;
    if (items.length < 200 || sc.offset >= total || sc.page >= sc.maxPages) {
      if (sc.auctionOnly) {
        await dbRun(`INSERT INTO auto_series_sets (set_id, last_auction_scan, last_auction_pages) VALUES (?,?,?)
                     ON CONFLICT(set_id) DO UPDATE SET last_auction_scan = excluded.last_auction_scan, last_auction_pages = excluded.last_auction_pages`,
                    [sc.setId, Date.now(), sc.page]);
        console.log(`🔨 Enchères série « ${sc.setName} » : ${sc.found} enchère(s) rattachée(s) sur ${sc.page} page(s) (${total} enchères eBay)`);
      } else {
        await dbRun(`INSERT INTO auto_series_sets (set_id, last_scan, last_pages, last_found, last_auction_scan) VALUES (?,?,?,?,?)
                     ON CONFLICT(set_id) DO UPDATE SET last_scan = excluded.last_scan, last_pages = excluded.last_pages, last_found = excluded.last_found,
                                                       last_auction_scan = excluded.last_auction_scan`,
                    [sc.setId, Date.now(), sc.page, sc.found, Date.now()]);
        console.log(`🔎 Repérage série « ${sc.setName} » : ${sc.found} annonce(s) rattachée(s) sur ${sc.page} page(s) (${total} résultats eBay)`);
      }
      _seriesScan = null;
    }
  } catch (e) {
    console.error('repérage séries:', e.response?.status || e.message);
    _seriesScan = null; // on reprendra cette série au prochain tour
  } finally { bgRelease(lock); _lastEbayWorkAt = Date.now(); }
}
setInterval(healthTask('ebay-series', scanNextSeriesPage), SERIES_SCAN_EVERY_MS);

// ── Balayage des séries (9 nov. 2026, demande du user « détecter plus de ventes ») ──────────
// eBay ne donne qu'une annonce par lecture (getItems refusé) : relire 118 000 achats immédiats
// prenait ~30 jours. Une recherche, elle, montre 200 annonces par appel. Chaque série est donc
// parcourue en entier (achats immédiats seulement, plus récentes d'abord, 50 pages max = limite
// eBay de 10 000 résultats) au plus une fois par jour. Une annonce vue au balayage précédent et
// absente de celui-ci est marquée « disparue » (gone_suspect) : checkNextEbaySale la relit en
// priorité, et c'est cette lecture qui décide (vendue / retirée / toujours là). Rien n'est compté
// vendu sur la seule disparition. Pas de marquage si le balayage n'est pas allé au bout, ou si
// eBay renvoie nettement moins de résultats que la fois d'avant (réponse anormale).
const SWEEP_EVERY_MS = 30 * 1000;            // au plus 1 page de balayage toutes les 30 s
// 22 nov. 2026 : 1 500 → 1 750. Un tour complet de toutes les séries demande ~1 620 pages
// (+ ~110 pour 151 et les promos, désormais balayées en entier) : chaque série revue chaque jour.
const SWEEP_DAILY_CALLS = 1750;              // pages de balayage par journée eBay (sur 4 950)
const SWEEP_MAX_PAGES = 50;                  // eBay : offset + limit ≤ 10 000
const SWEEP_SET_INTERVAL_MS = 22 * 3600000;  // une série au plus une fois par jour
const SWEEP_BIG_SET_INTERVAL_MS = 7 * 86400000; // séries > 10 000 résultats (jamais complètes) : 1 fois/semaine
// 8 déc. 2026 (demande du user, cotes des cartes récentes en retard) : la dernière série est balayée
// toutes les 6 h au lieu d'une fois par jour. Une annonce mise en ligne puis vendue entre deux balayages
// n'est jamais vue ; sur une série qui vient de sortir, c'est fréquent. Les pages en plus (3 passages
// de plus par jour, ~25-50 pages chacun) s'ajoutent au plafond quotidien du balayage, dans la limite de
// SWEEP_LATEST_EXTRA_MAX ; le budget des lectures une par une (ebayCheckGapMs) en tient compte via sweepReserve.
const SWEEP_LATEST_INTERVAL_MS = 6 * 3600000;
const SWEEP_LATEST_EXTRA_MAX = 200;          // pages/jour au plus en plus pour la dernière série
let _sweepLatestExtra = 0;                    // pages/jour en plus estimées (d'après son dernier balayage)
const sweepDailyCap = () => SWEEP_DAILY_CALLS + _sweepLatestExtra;
// 22 nov. 2026 : une série de plus de 10 000 résultats (151 : 11 765, promos : 10 635) n'était jamais
// balayée en entier, donc aucune disparition n'y était repérée. Elle est désormais découpée en
// tranches de prix (filtre price de la Browse API), chacune sous la limite eBay des 10 000.
const SWEEP_PRICE_SLICES = ['[..4.99]', '[5..14.99]', '[15..]'];
db.run(`ALTER TABLE auto_series_sets ADD COLUMN last_sweep_start INTEGER`, () => {});
db.run(`ALTER TABLE auto_series_sets ADD COLUMN last_sweep_total INTEGER`, () => {});
db.run(`ALTER TABLE auto_series_sets ADD COLUMN last_sweep_complete INTEGER`, () => {});
let _sweep = null;
let _sweepPagesPerDay = SWEEP_DAILY_CALLS; // besoin estimé (pages/jour) d'après le dernier balayage de chaque série
const _sweepApiCount = { day: '', n: 0 };
function sweepCallsToday() { return _sweepApiCount.day === ebayQuotaDay() ? _sweepApiCount.n : 0; }
// Appels à réserver d'ici la remise à zéro eBay (budget des lectures, ebayCheckGapMs)
function sweepReserve(msLeft) {
  return Math.max(0, Math.min(Math.min(sweepDailyCap(), _sweepPagesPerDay) - sweepCallsToday(), Math.ceil(msLeft / SWEEP_EVERY_MS)));
}
async function nextSetToSweep() {
  const rows = await dbAll(`SELECT c.set_id, MAX(c.set_name) AS set_name, s.last_sweep_start, s.last_sweep_total, s.last_sweep_complete
                            FROM auto_series_cards c LEFT JOIN auto_series_sets s ON s.set_id = c.set_id
                            WHERE c.release_date <= date('now') GROUP BY c.set_id`);
  const now = Date.now();
  const latest = await latestSeriesIds().catch(() => []);
  // Série trop grosse même découpée en tranches de prix (aucune aujourd'hui) : 1 fois/semaine
  const big = r => r.last_sweep_complete === 0 && (r.last_sweep_total || 0) > SWEEP_MAX_PAGES * 200 * SWEEP_PRICE_SLICES.length;
  const isLatest = r => latest.includes(r.set_id) && !big(r);
  const intervalOf = r => big(r) ? SWEEP_BIG_SET_INTERVAL_MS : isLatest(r) ? SWEEP_LATEST_INTERVAL_MS : SWEEP_SET_INTERVAL_MS;
  const pagesOf = r => r.last_sweep_total == null ? 10
      : (r.last_sweep_total > SWEEP_MAX_PAGES * 200 ? Math.ceil((r.last_sweep_total + 1) / 200) + SWEEP_PRICE_SLICES.length
                                                     : Math.ceil((r.last_sweep_total + 1) / 200));
  _sweepLatestExtra = Math.min(SWEEP_LATEST_EXTRA_MAX, Math.ceil(rows.filter(isLatest)
    .reduce((n, r) => n + pagesOf(r) * (SWEEP_SET_INTERVAL_MS / SWEEP_LATEST_INTERVAL_MS - 1), 0)));
  _sweepPagesPerDay = Math.ceil(rows.reduce((n, r) => n + pagesOf(r) * (SWEEP_SET_INTERVAL_MS / intervalOf(r)), 0));
  const due = rows.filter(r => now - (r.last_sweep_start || 0) >= intervalOf(r));
  // Dernière série due : passe avant les autres (sinon elle attendrait la fin du tour de 184 séries)
  return due.find(isLatest) || due.sort((a, b) => (a.last_sweep_start || 0) - (b.last_sweep_start || 0))[0] || null;
}
async function sweepNextSeriesPage() {
  if (_ebayBgBusy || !EBAY_CLIENT_ID || !ebayBackgroundQuotaLeft() || !loadSeriesAuto().enabled) return;
  if (sweepCallsToday() >= sweepDailyCap()) return;
  const lock = bgAcquire();
  if (!lock) return;
  try {
    if (!_sweep) {
      const st = await nextSetToSweep();
      if (!st) return;
      // Plus de 10 000 résultats au dernier passage : balayage par tranches de prix
      const slices = (st.last_sweep_total || 0) > SWEEP_MAX_PAGES * 200 ? SWEEP_PRICE_SLICES : [null];
      _sweep = { setId: st.set_id, setName: st.set_name, ...(await buildSeriesMatcher(st.set_id)),
                 start: Date.now(), offset: 0, page: 0, found: 0, seen: 0,
                 slices, slice: 0, sliceTotals: [], allSlicesEnded: true,
                 prevStart: st.last_sweep_complete ? st.last_sweep_start : null, prevTotal: st.last_sweep_total || 0 };
    }
    const sc = _sweep;
    const priceSlice = sc.slices[sc.slice];
    const data = await ebayBrowseGet('item_summary/search', {
      q: seriesSearchQuery(sc.setId, sc.setName, sc.total), category_ids: '183454', limit: '200', offset: String(sc.offset),
      filter: 'buyingOptions:{FIXED_PRICE}' + (priceSlice ? `,price:${priceSlice},priceCurrency:EUR` : ''), sort: 'newlyListed',
    }).finally(() => bgRelease(lock));
    const day = ebayQuotaDay();
    if (_sweepApiCount.day !== day) { _sweepApiCount.day = day; _sweepApiCount.n = 0; }
    _sweepApiCount.n++;
    const items = data.itemSummaries || [];
    const toSave = await matchSeriesItems(sc, items);
    if (toSave.length) await withDbTransaction(async () => {
      for (const l of toSave) {
        await upsertListing(l);
        await dbRun(`UPDATE tracked_listings SET sweep_seen = ?, sweep_set = ? WHERE source = 'ebay' AND listing_id = ? AND status = 'active'`,
                    [sc.start, sc.setId, l.listingId]);
      }
    });
    sc.seen += toSave.length;
    sc.page++; sc.offset += 200;
    const sliceTotal = data.total || 0;
    const sliceEnd = items.length < 200 || sc.offset >= sliceTotal;
    // Tranche finie (ou limite eBay des 10 000 atteinte) : tranche de prix suivante
    if ((sliceEnd || sc.offset >= SWEEP_MAX_PAGES * 200) && sc.slice < sc.slices.length - 1) {
      sc.sliceTotals[sc.slice] = sliceTotal;
      if (!(sliceEnd && sliceTotal <= SWEEP_MAX_PAGES * 200)) sc.allSlicesEnded = false;
      sc.slice++; sc.offset = 0;
      return;
    }
    sc.sliceTotals[sc.slice] = sliceTotal;
    const total = sc.sliceTotals.reduce((n, t) => n + (t || 0), 0);
    const reachedEnd = sliceEnd;
    if (reachedEnd || sc.offset >= SWEEP_MAX_PAGES * 200 || sc.page >= SWEEP_MAX_PAGES * sc.slices.length) {
      const complete = reachedEnd && sliceTotal <= SWEEP_MAX_PAGES * 200 && sc.allSlicesEnded;
      let suspects = 0, note = '';
      if (!complete) note = ' · incomplet (trop de résultats), pas de recherche de disparues';
      else if (!sc.prevStart) note = ' · 1er balayage complet (référence)';
      else if (sc.prevTotal && total < sc.prevTotal * 0.7) note = ` · résultats en forte baisse (${sc.prevTotal} → ${total}), disparues non marquées`;
      else {
        // Déjà « disparues » et toujours absentes : absence confirmée (relues avant les autres)
        await dbRun(`UPDATE tracked_listings SET sweep_miss = COALESCE(sweep_miss, 1) + 1 WHERE source = 'ebay' AND status = 'active'
                     AND end_time IS NULL AND sweep_set = ? AND gone_suspect IS NOT NULL AND gone_suspect < ? AND COALESCE(sweep_seen, 0) < ?`,
                    [sc.setId, sc.start, sc.start]);
        const r = await dbRun(`UPDATE tracked_listings SET gone_suspect = ?, sweep_miss = 1 WHERE source = 'ebay' AND status = 'active' AND end_time IS NULL
                                AND sweep_set = ? AND sweep_seen >= ? AND sweep_seen < ? AND gone_suspect IS NULL`,
                              [Date.now(), sc.setId, sc.prevStart, sc.start]);
        suspects = r.changes || 0;
      }
      await dbRun(`INSERT INTO auto_series_sets (set_id, last_sweep_start, last_sweep_total, last_sweep_complete) VALUES (?,?,?,?)
                   ON CONFLICT(set_id) DO UPDATE SET last_sweep_start = excluded.last_sweep_start, last_sweep_total = excluded.last_sweep_total,
                                                     last_sweep_complete = excluded.last_sweep_complete`,
                  [sc.setId, sc.start, total, complete ? 1 : 0]);
      console.log(`🧹 Balayage série « ${sc.setName} » : ${sc.seen} annonce(s) vue(s) sur ${sc.page} page(s) (${total} résultats eBay${sc.slices.length > 1 ? `, ${sc.slices.length} tranches de prix` : ''}), ${suspects} disparue(s) à relire${note}`);
      _sweep = null;
    }
  } catch (e) {
    console.error('balayage séries:', e.response?.status || e.message);
    _sweep = null;
  } finally { bgRelease(lock); _lastEbayWorkAt = Date.now(); }
}
setTimeout(() => setInterval(healthTask('ebay-sweep', sweepNextSeriesPage), SWEEP_EVERY_MS), 3 * 60000);
// 22 nov. 2026 : annonces restées « disparues » alors qu'un balayage ou une recherche les a revues
// depuis (24 000 sur 34 700 le 22/11 : la file de relecture était surtout faite d'annonces en ligne).
// Sans effet une fois la file propre (upsertListing les retire désormais au fil de l'eau).
setTimeout(() => dbRun(`UPDATE tracked_listings SET gone_suspect = NULL, sweep_miss = NULL WHERE gone_suspect IS NOT NULL
                        AND (COALESCE(sweep_seen, 0) > gone_suspect OR COALESCE(last_seen, 0) > gone_suspect)`)
  .then(r => { if (r.changes) console.log(`🧹 File des disparues : ${r.changes} annonce(s) revue(s) en ligne depuis, retirée(s) de la file`); })
  .catch(e => console.error('file des disparues:', e.message)), 2 * 60000);

// ── Repérage UNIQUE (20 oct. 2026) des séries à cartes de galerie (TG, GG, SV, RC…) avec
// la nouvelle règle des numéros, sans attendre leur palier : on remet leur date de parcours
// à zéro (elles passent donc en tête de file, au rythme normal d'une page par minute).
// L'état est en base : reprise automatique si le Pi redémarre. Bilan dans le journal.
const GALLERY_RESCAN_FILE = path.join(__dirname, '.gallery-rescan-20261020.json');
const GALLERY_SQL = `SELECT DISTINCT set_id FROM auto_series_cards WHERE card_number GLOB '[A-Za-z]*/*'`;
const galleryListingCount = () => dbGet(`SELECT COUNT(*) AS n FROM tracked_listings WHERE source = 'ebay' AND card_number GLOB '[A-Za-z]*'`).then(r => r.n).catch(() => 0);
async function startGalleryRescan() {
  if (fs.existsSync(GALLERY_RESCAN_FILE)) return;
  const sets = (await dbAll(GALLERY_SQL)).map(r => r.set_id);
  if (!sets.length) return; // catalogue pas encore chargé : on réessaiera au prochain démarrage
  const before = await galleryListingCount();
  await withDbTransaction(async () => {
    for (const id of sets) await dbRun(`INSERT INTO auto_series_sets (set_id, last_scan) VALUES (?, 0)
                                        ON CONFLICT(set_id) DO UPDATE SET last_scan = 0`, [id]);
  });
  fs.writeFileSync(GALLERY_RESCAN_FILE, JSON.stringify({ startedAt: Date.now(), sets, before, done: false }));
  console.log(`🖼️ Repérage des séries à cartes de galerie relancé : ${sets.length} séries, ${before} annonces de galerie rattachées avant`);
}
async function checkGalleryRescanDone() {
  let st; try { st = JSON.parse(fs.readFileSync(GALLERY_RESCAN_FILE, 'utf8')); } catch { return; }
  if (st.done) return;
  const rows = await dbAll(`SELECT set_id, last_scan FROM auto_series_sets WHERE set_id IN (${st.sets.map(() => '?').join(',')})`, st.sets);
  if (rows.length < st.sets.length || rows.some(r => !r.last_scan || r.last_scan < st.startedAt)) return;
  const after = await galleryListingCount();
  st.done = true; st.after = after;
  fs.writeFileSync(GALLERY_RESCAN_FILE, JSON.stringify(st));
  console.log(`✅ Repérage des galeries terminé : ${after} annonces de galerie rattachées (avant : ${st.before}, soit +${after - st.before})`);
}
setTimeout(() => startGalleryRescan().catch(e => console.error('repérage galeries:', e.message)), 4 * 60000);

// Formats particuliers (20 oct. 2026) : promos MEP sans total, numéros « 88a/106 », Zarbi et symboles
const FORMATS_RESCAN_FILE = path.join(__dirname, '.formats-rescan-20261020.json');
const FORMATS_SQL = `SELECT DISTINCT set_id FROM auto_series_cards WHERE card_number GLOB '*[0-9][a-z]/*' OR card_number NOT GLOB '*[0-9]*' OR (instr(card_number, '/') > 1 AND substr(card_number, 1, instr(card_number, '/') - 1) NOT GLOB '*[0-9]*') OR card_number GLOB '[^A-Za-z0-9]*' OR card_number NOT GLOB '*/*' OR instr(card_number, '%3F') > 0`;
// Comptage léger (20 oct. 2026) : l'ancienne jointure nom + numéro sur 88 000 annonces bloquait
// le Pi à 100 % de processeur ; on compte par numéro de carte des séries concernées (sous-requête indexée)
const formatsListingCount = sets => dbGet(`SELECT COUNT(*) AS n FROM tracked_listings WHERE source = 'ebay' AND card_number IN
                                           (SELECT card_number FROM auto_series_cards WHERE set_id IN (${sets.map(() => '?').join(',')}))`, sets).then(r => r.n).catch(() => 0);
db.run(`CREATE INDEX IF NOT EXISTS idx_auto_series_set ON auto_series_cards (set_id)`, () => {});
async function startFormatsRescan() {
  if (fs.existsSync(FORMATS_RESCAN_FILE)) return;
  // « %3F » (TCGdex) → « ? » dans le catalogue déjà enregistré
  const bad = await dbAll(`SELECT card_key, card_name, card_number FROM auto_series_cards WHERE instr(card_number, '%3F') > 0`);
  for (const b of bad) {
    const num = b.card_number.replace(/%3F/gi, '?');
    await dbRun('UPDATE OR IGNORE auto_series_cards SET card_number = ?, card_key = ? WHERE card_key = ?', [num, `${normalizeForMatch(b.card_name)}|${num.toLowerCase()}`, b.card_key]);
  }
  const sets = (await dbAll(FORMATS_SQL)).map(r => r.set_id);
  if (!sets.length) return;
  const before = await formatsListingCount(sets);
  await withDbTransaction(async () => {
    for (const id of sets) await dbRun(`INSERT INTO auto_series_sets (set_id, last_scan) VALUES (?, 0) ON CONFLICT(set_id) DO UPDATE SET last_scan = 0`, [id]);
  });
  fs.writeFileSync(FORMATS_RESCAN_FILE, JSON.stringify({ startedAt: Date.now(), sets, before, done: false }));
  console.log(`🔣 Repérage des séries à numéros particuliers relancé : ${sets.length} séries (${sets.join(', ')}), ${before} annonces rattachées avant`);
}
async function checkFormatsRescanDone() {
  let st; try { st = JSON.parse(fs.readFileSync(FORMATS_RESCAN_FILE, 'utf8')); } catch { return; }
  if (st.done) return;
  const rows = await dbAll(`SELECT set_id, last_scan FROM auto_series_sets WHERE set_id IN (${st.sets.map(() => '?').join(',')})`, st.sets);
  if (rows.length < st.sets.length || rows.some(r => !r.last_scan || r.last_scan < st.startedAt)) return;
  const after = await formatsListingCount(st.sets);
  st.done = true; st.after = after;
  fs.writeFileSync(FORMATS_RESCAN_FILE, JSON.stringify(st));
  console.log(`✅ Repérage des numéros particuliers terminé : ${after} annonces rattachées (avant : ${st.before}, soit +${after - st.before})`);
}
setTimeout(() => startFormatsRescan().catch(e => console.error('repérage formats:', e.message)), 5 * 60000);
setInterval(() => checkFormatsRescanDone().catch(() => {}), 10 * 60000);

// Repérage UNIQUE (21 oct. 2026) des promos SVP et MEP avec leurs nouveaux numéros (SVP044,
// MEP001) : avant, « 044/225 » empêchait tout rattachement des SVP (2 annonces en tout).
// Même principe que les galeries : date de parcours remise à zéro → en tête de file, au rythme
// normal (une page par minute, une requête de fond à la fois, dans le quota API). Lancé après
// la conversion des numéros (1 min 30), sinon les cartes auraient encore l'ancien numéro.
const PROMO_RESCAN_FILE = path.join(__dirname, '.promo-rescan-20261021.json');
const PROMO_RESCAN_SETS = ['svp', 'mep'];
const promoListingCount = () => dbGet(`SELECT COUNT(*) AS n FROM tracked_listings WHERE source = 'ebay'
  AND (card_number GLOB 'SVP[0-9]*' OR card_number GLOB 'MEP[0-9]*')`).then(r => r.n).catch(() => 0);
async function startPromoRescan() {
  if (fs.existsSync(PROMO_RESCAN_FILE)) return;
  if (!fs.existsSync(PROMO_NUMBERS_FLAG)) return; // numéros pas encore convertis : prochain démarrage
  const before = await promoListingCount();
  await withDbTransaction(async () => {
    for (const id of PROMO_RESCAN_SETS) await dbRun(`INSERT INTO auto_series_sets (set_id, last_scan) VALUES (?, 0)
                                                     ON CONFLICT(set_id) DO UPDATE SET last_scan = 0`, [id]);
  });
  fs.writeFileSync(PROMO_RESCAN_FILE, JSON.stringify({ startedAt: Date.now(), sets: PROMO_RESCAN_SETS, before, done: false }));
  console.log(`🎟️ Repérage des promos SVP et MEP relancé : ${before} annonces de promos SVP/MEP rattachées avant`);
}
async function checkPromoRescanDone() {
  let st; try { st = JSON.parse(fs.readFileSync(PROMO_RESCAN_FILE, 'utf8')); } catch { return; }
  if (st.done) return;
  const rows = await dbAll(`SELECT set_id, last_scan FROM auto_series_sets WHERE set_id IN (${st.sets.map(() => '?').join(',')})`, st.sets);
  if (rows.length < st.sets.length || rows.some(r => !r.last_scan || r.last_scan < st.startedAt)) return;
  const after = await promoListingCount();
  st.done = true; st.after = after;
  fs.writeFileSync(PROMO_RESCAN_FILE, JSON.stringify(st));
  console.log(`✅ Repérage des promos terminé : ${after} annonces SVP/MEP rattachées (avant : ${st.before}, soit +${after - st.before})`);
}
setTimeout(() => startPromoRescan().catch(e => console.error('repérage promos:', e.message)), 4 * 60000);

// Repérage UNIQUE (4 nov. 2026) après correction des requêtes : réimpressions (Collection Classique
// 30 ans, Célébrations) et séries récentes à total sur 2 chiffres (« 012/084 »). Date de parcours
// remise à zéro → en tête de file, au rythme normal (1 page/min, quota de fond).
const COVERAGE_RESCAN_FILE = path.join(__dirname, '.coverage-rescan-20261104.json');
async function startCoverageRescan() {
  if (fs.existsSync(COVERAGE_RESCAN_FILE)) return;
  const rows = await dbAll(`SELECT set_id, COUNT(*) AS n, MAX(release_date) AS rd, MAX(card_number) AS num FROM auto_series_cards GROUP BY set_id`);
  if (!rows.length) return;
  const sets = rows.filter(r => r.set_id === '30th-c' || r.set_id === 'cel25cc'
    || (r.n >= 60 && r.rd >= '2020-01-01' && /\/\d{1,2}$/.test(r.num || ''))).map(r => r.set_id);
  await withDbTransaction(async () => {
    for (const id of sets) await dbRun(`INSERT INTO auto_series_sets (set_id, last_scan) VALUES (?, 0) ON CONFLICT(set_id) DO UPDATE SET last_scan = 0`, [id]);
  });
  fs.writeFileSync(COVERAGE_RESCAN_FILE, JSON.stringify({ startedAt: Date.now(), sets }));
  console.log(`🔁 Repérage relancé après correction des requêtes : ${sets.length} séries (${sets.join(', ')})`);
}
setTimeout(() => startCoverageRescan().catch(e => console.error('repérage couverture:', e.message)), 6 * 60000);

// Réimpressions ajoutées à reprints.json le 5 nov. 2026 (Zacian V 138/202, Darkrai & Cresselia, Noctali ☆…) :
// une fois, les annonces déjà rangées sous la carte d'origine mais qui désignent la réimpression
// (« Zacian V 138/202 30 ans ») passent sous la réimpression, puis les deux séries sont relancées.
const REPRINT_FIX_FILE = path.join(__dirname, '.reprints-fix-20261105.json');
async function startReprintFix() {
  if (fs.existsSync(REPRINT_FIX_FILE)) return;
  const nums = new Set();
  for (const e of REPRINTS) for (const o of e.originals || []) {
    const [n, t] = String(o).split('/');
    for (const nn of [n, cleanNum(n), cleanNum(n).padStart(3, '0')]) for (const tt of [t, cleanNum(t), cleanNum(t).padStart(3, '0')]) nums.add(`${nn}/${tt}`);
  }
  const list = [...nums];
  const rows = await dbAll(`SELECT id, title, card_number FROM tracked_listings WHERE card_number IN (${list.map(() => '?').join(',')})`, list);
  let moved = 0;
  await withDbTransaction(async () => {
    for (const r of rows) {
      const rp = reprintTargetOf(r.title, r.card_number);
      if (rp && rp !== 'ambiguous' && rpNum(rp.number) !== rpNum(r.card_number)) {
        await dbRun('UPDATE OR IGNORE tracked_listings SET card_name = ?, card_number = ? WHERE id = ?', [rp.name, rp.number, r.id]);
        moved++;
      }
    }
    for (const id of ['30th-c', 'cel25cc', '30th']) await dbRun(`INSERT INTO auto_series_sets (set_id, last_scan) VALUES (?, 0) ON CONFLICT(set_id) DO UPDATE SET last_scan = 0`, [id]);
  });
  invalidatePricesCache();
  fs.writeFileSync(REPRINT_FIX_FILE, JSON.stringify({ at: Date.now(), checked: rows.length, moved }));
  console.log(`🔁 Réimpressions : ${moved} annonce(s) déplacée(s) de la carte d'origine vers la réimpression (${rows.length} relues), Collections Classiques et 30 ans relancées`);
}
setTimeout(() => startReprintFix().catch(e => console.error('réimpressions:', e.message)), 7 * 60000);
setInterval(() => checkPromoRescanDone().catch(() => {}), 10 * 60000);

// Repérage UNIQUE (21 oct. 2026) des sous-séries mal requêtées jusqu'ici (0 à 15 annonces) :
// galeries TG/GG, Coffres Étincelants SV, Célébrations Collection Classique (voir
// seriesSearchQuery). Même principe que les promos : en tête de file, rythme normal, quota.
const SUBSET_RESCAN_FILE = path.join(__dirname, '.subset-rescan-20261021.json');
const SUBSET_RESCAN_SETS = ['swsh9tg', 'swsh10tg', 'swsh11tg', 'swsh12tg', 'swsh12.5gg', 'swsh4.5sv', 'sma', 'cel25cc'];
const subsetListingCount = () => dbGet(`SELECT COUNT(*) AS n FROM tracked_listings WHERE source = 'ebay' AND card_number IN
  (SELECT card_number FROM auto_series_cards WHERE set_id IN (${SUBSET_RESCAN_SETS.map(() => '?').join(',')}))`, SUBSET_RESCAN_SETS).then(r => r.n).catch(() => 0);
async function startSubsetRescan() {
  if (fs.existsSync(SUBSET_RESCAN_FILE)) return;
  const before = await subsetListingCount();
  await withDbTransaction(async () => {
    for (const id of SUBSET_RESCAN_SETS) await dbRun(`INSERT INTO auto_series_sets (set_id, last_scan) VALUES (?, 0)
                                                      ON CONFLICT(set_id) DO UPDATE SET last_scan = 0`, [id]);
  });
  fs.writeFileSync(SUBSET_RESCAN_FILE, JSON.stringify({ startedAt: Date.now(), sets: SUBSET_RESCAN_SETS, before, done: false }));
  console.log(`🃏 Repérage des sous-séries relancé (galeries TG/GG, Coffres SV, Collection Classique) : ${SUBSET_RESCAN_SETS.length} séries, ${before} annonces avant`);
}
async function checkSubsetRescanDone() {
  let st; try { st = JSON.parse(fs.readFileSync(SUBSET_RESCAN_FILE, 'utf8')); } catch { return; }
  if (st.done) return;
  const rows = await dbAll(`SELECT set_id, last_scan FROM auto_series_sets WHERE set_id IN (${st.sets.map(() => '?').join(',')})`, st.sets);
  if (rows.length < st.sets.length || rows.some(r => !r.last_scan || r.last_scan < st.startedAt)) return;
  const after = await subsetListingCount();
  st.done = true; st.after = after;
  fs.writeFileSync(SUBSET_RESCAN_FILE, JSON.stringify(st));
  console.log(`✅ Repérage des sous-séries terminé : ${after} annonces (avant : ${st.before}, soit +${after - st.before})`);
}
setTimeout(() => startSubsetRescan().catch(e => console.error('repérage sous-séries:', e.message)), 5 * 60000);
setInterval(() => checkSubsetRescanDone().catch(() => {}), 10 * 60000);

// Repérage UNIQUE (21 oct. 2026) des séries au nom trop générique ou mal écrit, avec la nouvelle
// requête « pokemon + nom + total » (voir seriesSearchQuery) et le correctif « Set de Base » ≠ lot :
// elles rattachaient 14 à 300 annonces sur 1 000. Même principe que les sous-séries.
const QUERY_RESCAN_FILE = path.join(__dirname, '.query-rescan-20261021.json');
const QUERY_RESCAN_SETS = ['base1', 'hgss4', 'xy1', 'sm1', 'swsh1', 'sv01', 'bw1', 'dp1', 'dp7', 'pl1', 'pl2', 'xy2', 'xy12', 'ex4', '30th-c'];
const queryRescanCount = () => dbGet(`SELECT COUNT(*) AS n FROM tracked_listings WHERE source = 'ebay' AND card_number IN
  (SELECT card_number FROM auto_series_cards WHERE set_id IN (${QUERY_RESCAN_SETS.map(() => '?').join(',')}))`, QUERY_RESCAN_SETS).then(r => r.n).catch(() => 0);
async function startQueryRescan() {
  if (fs.existsSync(QUERY_RESCAN_FILE)) return;
  const before = await queryRescanCount();
  await withDbTransaction(async () => {
    for (const id of QUERY_RESCAN_SETS) await dbRun(`INSERT INTO auto_series_sets (set_id, last_scan) VALUES (?, 0)
                                                     ON CONFLICT(set_id) DO UPDATE SET last_scan = 0`, [id]);
  });
  fs.writeFileSync(QUERY_RESCAN_FILE, JSON.stringify({ startedAt: Date.now(), sets: QUERY_RESCAN_SETS, before, done: false }));
  console.log(`🔤 Repérage des séries au nom générique relancé (Set de Base, XY, Triomphant…) : ${QUERY_RESCAN_SETS.length} séries, ${before} annonces avant`);
}
async function checkQueryRescanDone() {
  let st; try { st = JSON.parse(fs.readFileSync(QUERY_RESCAN_FILE, 'utf8')); } catch { return; }
  if (st.done) return;
  const rows = await dbAll(`SELECT set_id, last_scan FROM auto_series_sets WHERE set_id IN (${st.sets.map(() => '?').join(',')})`, st.sets);
  if (rows.length < st.sets.length || rows.some(r => !r.last_scan || r.last_scan < st.startedAt)) return;
  const after = await queryRescanCount();
  st.done = true; st.after = after;
  fs.writeFileSync(QUERY_RESCAN_FILE, JSON.stringify(st));
  console.log(`✅ Repérage des séries au nom générique terminé : ${after} annonces (avant : ${st.before}, soit +${after - st.before})`);
}
setTimeout(() => startQueryRescan().catch(e => console.error('repérage noms génériques:', e.message)), 5 * 60000);
setInterval(() => checkQueryRescanDone().catch(() => {}), 10 * 60000);
setInterval(() => checkGalleryRescanDone().catch(() => {}), 10 * 60000);

// Priorité des annonces recalculée toutes les 30 min : seules les cartes encore suivies
// (Suivi, alertes Vinted, cartes analysées) gardent la priorité 1 ; une carte retirée du
// Suivi repasse au même rang que les séries (20 oct. 2026, demande du user).
let _prioSig = null, _prioMaxId = 0, _prioFullAt = 0;
async function refreshListingPriorities() {
  try {
    const followed = await followedCards();
    // ~100 000 annonces sur le Pi : correspondance indexée par numéro (même résultat que
    // followed.some(sameCard)). 7 nov. 2026 : lecture par paquets de 5 000 (la conversion
    // de 100 000 lignes en objets JS bloquait à elle seule le serveur) et on rend la main
    // dès que 20 ms de calcul sont passées (avant : toutes les 2 000 lignes, 1 s de blocage
    // mesuré sur le Pi). Mêmes annonces, mêmes décisions.
    const isFollowed = sameCardMatcher(followed);
    const changes = [];
    // 6 déc. 2026 : relire les ~265 000 annonces (94 Mo sur la carte SD) toutes les 30 min figeait le
    // Pi. La priorité d'une annonce ne dépend que de la liste des cartes suivies : si elle n'a pas
    // changé depuis le dernier passage, seules les annonces ajoutées depuis sont examinées.
    // Liste changée (ou 1er passage après démarrage) : tout est relu, comme avant. Mêmes décisions.
    const sig = JSON.stringify(followed.map(c => [c.name, c.number]));
    // + un passage complet par 24 h (annonces remises en ligne ou renommées entre-temps)
    const full = sig !== _prioSig || Date.now() - _prioFullAt > 24 * 3600000;
    let lastId = full ? 0 : _prioMaxId, slice = performance.now();
    for (;;) {
      // NOT INDEXED : parcours par plage d'id (clé primaire) ; sinon SQLite prend l'index (status)
      // et retrie les 120 000 annonces à chaque paquet (6,8 s au lieu de 0,3 s sur le PC)
      const rows = await dbBgAll(`SELECT id, card_name, card_number, prio FROM tracked_listings NOT INDEXED
                                WHERE source = 'ebay' AND status = 'active' AND id > ? ORDER BY id LIMIT 5000`, [lastId]);
      if (!rows.length) break;
      for (const r of rows) {
        if (performance.now() - slice > 20) { await new Promise(res => setImmediate(res)); slice = performance.now(); }
        const p = isFollowed(r.card_name, r.card_number || '') ? 1 : 0;
        if (r.prio !== p) changes.push([r.id, p]);
      }
      lastId = rows[rows.length - 1].id;
      await new Promise(res => setImmediate(res)); slice = performance.now();
    }
    _prioSig = sig; _prioMaxId = Math.max(_prioMaxId, lastId);
    if (full) _prioFullAt = Date.now();
    if (!changes.length) return;
    await withDbTransaction(async () => { for (const [id, p] of changes) await dbRun('UPDATE tracked_listings SET prio = ? WHERE id = ?', [p, id]); });
    console.log(`↕️ Priorité des annonces mise à jour : ${changes.filter(c => c[1] === 1).length} en priorité, ${changes.filter(c => c[1] === 0).length} au rang des séries`);
  } catch (e) { console.error('priorité annonces:', e.message); }
}
setTimeout(refreshListingPriorities, 3 * 60000);
setInterval(refreshListingPriorities, 30 * 60000);

// Lien public du tunnel (Pi) : il change à chaque redémarrage ou coupure d'internet.
// Chaque nouveau lien est posté dans le salon Discord choisi par le user (15 oct. 2026).
const PUBLIC_LINK_CHANNEL_ID = process.env.PUBLIC_LINK_CHANNEL_ID || '';
const TUNNEL_LOG = path.join(__dirname, 'tunnel.log');
const LAST_LINK_FILE = path.join(__dirname, 'lien-discord.txt');
async function postNewPublicLink() {
  if (!discordClient || !discordReady || !PUBLIC_LINK_CHANNEL_ID || !fs.existsSync(TUNNEL_LOG)) return;
  try {
    const links = fs.readFileSync(TUNNEL_LOG, 'utf8').match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/g);
    const link = links?.[links.length - 1];
    const last = fs.existsSync(LAST_LINK_FILE) ? fs.readFileSync(LAST_LINK_FILE, 'utf8').trim() : '';
    if (!link || link === last) return;
    const channel = await discordClient.channels.fetch(PUBLIC_LINK_CHANNEL_ID);
    await channel.send(`🔗 Nouveau lien PokéBot : ${link}`);
    fs.writeFileSync(LAST_LINK_FILE, link);
    console.log(`🔗 Nouveau lien envoyé sur Discord : ${link}`);
  } catch (e) { console.error('lien Discord:', e.message); }
}
setInterval(postNewPublicLink, 60 * 1000);

// Relevé Vinted des cartes suivies/analysées (choix du user, 12 oct. 2026) : sans alerte
// Discord, juste pour l'historique de ventes. UNE recherche toutes les 5 min au plus,
// chaque carte au plus une fois par 24 h, jamais pendant un autre travail Chromium.
// Les cartes qui ont une alerte Vinted sont déjà lues par checkVintedWatches().
const VINTED_SCAN_EVERY_MS = 5 * 60000; // 9 déc. 2026 : 8 → 5 min (tournée de tout le catalogue, voir plus bas)
const VINTED_CARD_RESCAN_MS = 12 * 3600000;
const _vintedCardLastScan = new Map(); // "nom|numéro" -> date du dernier relevé
let _vintedCardScanning = false;
async function scanNextVintedCard() {
  if (_vintedCardScanning || _vintedChecking || _vintedSalesChecking || _ebayBusy) return;
  _vintedCardScanning = true;
  try {
    const now = Date.now();
    const watched = new Set((await dbAll('SELECT card_name, card_number FROM vinted_watches WHERE enabled = 1'))
      .map(w => `${normalizeForMatch(w.card_name)}|${w.card_number || ''}`));
    const c = (await followedCards())
      .map(c => ({ ...c, key: `${normalizeForMatch(c.name)}|${c.number}` }))
      .filter(c => !watched.has(c.key) && now - (_vintedCardLastScan.get(c.key) || 0) > VINTED_CARD_RESCAN_MS)
      .sort((a, b) => (_vintedCardLastScan.get(a.key) || 0) - (_vintedCardLastScan.get(b.key) || 0))[0];
    if (!c) { if (!(await scanNextVintedSeries())) await scanNextVintedCatalogCard(); return; }
    _vintedCardLastScan.set(c.key, now);
    const query = c.number ? `${c.name} ${queryNumber(c.number)}` : c.name;
    const items = await withTimeout(scrapeVintedSearch(query), 120000, 'relevé Vinted');
    console.log(`🔎 Vinted (historique) "${query}" : ${items.length} annonce(s) lue(s), ${items.filter(it => titleMatchesCard(it.title, c.name, c.number)).length} de la carte`);
    await recordVintedListings({ card_name: c.name, card_number: c.number }, items);
  } catch (e) { console.error('relevé annonces Vinted:', e.message); }
  finally { _vintedCardScanning = false; }
}
setTimeout(() => setInterval(healthTask('vinted-cards', scanNextVintedCard), VINTED_SCAN_EVERY_MS), 4 * 60000); // décalé du relevé eBay

// ── REPÉRAGE VINTED PAR SÉRIE (22 nov. 2026) ──────────────────────────────────────────────
// Jusqu'ici Vinted ne cherchait que les cartes suivies (une poignée) : ~20 nouvelles annonces par
// semaine, ~1 vente Vinted par jour. Quand aucune carte suivie n'est due, le créneau (1 recherche
// toutes les 8 min au plus, même méthode que la veille Vinted : page HTTP, Chromium seulement en
// secours) cherche une série : « pokemon <série> », plus récentes d'abord. Les annonces dont le titre
// porte le numéro de la carte sont rattachées (mêmes règles que eBay) et suivies jusqu'à la vente par
// la revérification Vinted existante. Séries de moins d'un an : chaque jour ; plus anciennes : chaque
// semaine (~50 recherches/jour). Plafond d'annonces Vinted suivies : la revérification (1 toutes les
// 40 s) doit pouvoir relire chacune en ~2 jours.
const VINTED_SERIES_RECENT_MS = 86400000;
const VINTED_SERIES_OLD_MS = 7 * 86400000;
const VINTED_MAX_ACTIVE = 4000;
db.run(`ALTER TABLE auto_series_sets ADD COLUMN last_vinted_scan INTEGER`, () => {});
async function scanNextVintedSeries() {
  if (!loadSeriesAuto().enabled) return false;
  const active = (await dbGet(`SELECT COUNT(*) AS n FROM tracked_listings WHERE source = 'vinted' AND status = 'active'`))?.n || 0;
  if (active >= VINTED_MAX_ACTIVE) return false;
  const rows = await dbAll(`SELECT c.set_id, MAX(c.set_name) AS set_name, julianday('now') - julianday(MAX(c.release_date)) AS age, s.last_vinted_scan
                            FROM auto_series_cards c LEFT JOIN auto_series_sets s ON s.set_id = c.set_id
                            WHERE c.release_date <= date('now') GROUP BY c.set_id`);
  const now = Date.now();
  const due = rows.filter(r => now - (r.last_vinted_scan || 0) >= (r.age < 365 ? VINTED_SERIES_RECENT_MS : VINTED_SERIES_OLD_MS))
    .sort((a, b) => (a.last_vinted_scan || 0) - (b.last_vinted_scan || 0) || a.age - b.age)[0];
  if (!due) return false;
  await dbRun(`INSERT INTO auto_series_sets (set_id, last_vinted_scan) VALUES (?, ?)
               ON CONFLICT(set_id) DO UPDATE SET last_vinted_scan = excluded.last_vinted_scan`, [due.set_id, now]);
  const sc = { setId: due.set_id, ...(await buildSeriesMatcher(due.set_id)) };
  // Requête simple (Vinted ne comprend pas la syntaxe « (a, b) » de l'API eBay)
  const query = /\(/.test(seriesSearchQuery(sc.setId, due.set_name, sc.total)) ? `pokemon ${seriesQuery(due.set_name)}` : seriesSearchQuery(sc.setId, due.set_name, sc.total);
  const items = await withTimeout(scrapeVintedSearch(query), 120000, 'repérage Vinted');
  // Même rattachement que eBay : objets au format attendu par matchSeriesItems
  const asEbay = items.filter(it => it.price > 0 && it.id).map(it => ({ title: it.name || it.title || '', itemId: String(it.id), price: { value: it.price },
    buyingOptions: ['FIXED_PRICE'], image: { imageUrl: it.image }, _v: it }));
  const matched = await matchSeriesItems(sc, asEbay);
  const byId = new Map(asEbay.map(x => [x.itemId, x._v]));
  let saved = 0;
  for (const m of matched) {
    const it = byId.get(m.listingId);
    if (!it || isForeignListing(it.name || it.title || '')) continue;
    await upsertListing({ source: 'vinted', listingId: m.listingId, cardName: m.cardName, cardNumber: m.cardNumber, title: m.title,
      price: it.price, url: it.url, image: it.image, condition: conditionFromText(it.title) || null, prio: 0 });
    saved++;
  }
  console.log(`🔎 Repérage Vinted série « ${due.set_name} » (« ${query} ») : ${items.length} annonce(s) lue(s), ${saved} rattachée(s) à une carte`);
  return true;
}

// ── TOURNÉE VINTED DE TOUT LE CATALOGUE (9 déc. 2026, demande du user) ───────────────────────
// Le user se sert surtout de l'onglet « Cotes et catalogue ». La page des ventes eBay refuse le Pi
// depuis le 11/11 (séries auto et Analyse ne lisent plus aucune vente en direct) : Vinted est la seule
// source de ventes récentes qu'on peut encore aller chercher carte par carte. Quand aucune carte suivie
// ni aucune série n'est due, le même créneau (1 recherche toutes les 5 min au plus, ~240/jour pour le
// catalogue) cherche UNE carte du catalogue : « nom numéro », comme le relevé des cartes suivies.
// Les annonces trouvées sont suivies jusqu'à la vente par la revérification Vinted existante.
// Ordre : la carte la plus en retard. Rythme visé : séries de moins d'un an chaque semaine, plus
// anciennes chaque mois ; une carte qui a déjà une cote fiable (≥ 5 ventes) deux fois moins souvent.
// ~20 000 cartes à ~240/jour : un tour complet du catalogue prend ~3 mois, les séries récentes passent
// en premier. Rien en rafale, pas de Chromium (page HTTP), arrêt si 4 000 annonces Vinted déjà suivies.
const VINTED_CATALOG_RECENT_DAYS = 7, VINTED_CATALOG_OLD_DAYS = 30, VINTED_CATALOG_RELIABLE_FACTOR = 2;
// Carte jamais cherchée : comptée « 2 fois en retard » (et non infiniment), pour que les séries récentes
// déjà vues repassent toutes les ~2 semaines pendant le premier tour du catalogue au lieu d'attendre 3 mois.
// À retard égal, la série la plus récente d'abord.
const VINTED_CATALOG_NEVER_OVERDUE = 2;
// (colonne auto_series_cards.last_vinted_scan : ajoutée juste après la création de la table, plus bas)
let _reliableCoteKeys = { at: 0, keys: new Set() };
async function reliableCoteKeys() {
  if (Date.now() - _reliableCoteKeys.at < 6 * 3600000) return _reliableCoteKeys.keys;
  const rows = await dbAll(`SELECT card_key FROM card_cotes WHERE COALESCE(json_extract(data, '$.price.count'), 0) >= 5`).catch(() => []);
  _reliableCoteKeys = { at: Date.now(), keys: new Set(rows.map(r => r.card_key)) };
  return _reliableCoteKeys.keys;
}
const _vintedCatalogStats = { day: '', searches: 0, matched: 0 };
async function scanNextVintedCatalogCard() {
  if (!loadSeriesAuto().enabled) return false;
  const active = (await dbGet(`SELECT COUNT(*) AS n FROM tracked_listings WHERE source = 'vinted' AND status = 'active'`))?.n || 0;
  if (active >= VINTED_MAX_ACTIVE) return false;
  // Retard = temps depuis la dernière recherche / rythme visé (jamais cherchée = 2)
  const rows = await dbAll(`SELECT card_key, set_id, set_name, release_date, card_name, card_number, last_vinted_scan,
        CASE WHEN last_vinted_scan IS NULL THEN ${VINTED_CATALOG_NEVER_OVERDUE} ELSE (strftime('%s','now') * 1000.0 - last_vinted_scan)
          / ((CASE WHEN julianday('now') - julianday(release_date) < 365 THEN ${VINTED_CATALOG_RECENT_DAYS} ELSE ${VINTED_CATALOG_OLD_DAYS} END) * 86400000.0) END AS overdue
      FROM auto_series_cards WHERE release_date <= date('now') AND card_number != ''
      ORDER BY overdue DESC, release_date DESC LIMIT 200`);
  const reliable = await reliableCoteKeys();
  const c = rows.map(r => ({ ...r, need: r.overdue / (reliable.has(cardCoteKey(r)) ? VINTED_CATALOG_RELIABLE_FACTOR : 1) }))
    .filter(r => r.need >= 1).sort((a, b) => b.need - a.need || String(b.release_date).localeCompare(String(a.release_date)))[0];
  if (!c) return false;
  await dbRun('UPDATE auto_series_cards SET last_vinted_scan = ? WHERE card_key = ?', [Date.now(), c.card_key]);
  const query = `${c.card_name} ${queryNumber(c.card_number)}`;
  const items = await withTimeout(scrapeVintedSearch(query), 120000, 'tournée Vinted');
  const mine = items.filter(it => titleMatchesCard(it.title, c.card_name, c.card_number)).length;
  await recordVintedListings({ card_name: c.card_name, card_number: c.card_number }, items);
  const day = new Date().toISOString().slice(0, 10);
  if (_vintedCatalogStats.day !== day) Object.assign(_vintedCatalogStats, { day, searches: 0, matched: 0 });
  _vintedCatalogStats.searches++; _vintedCatalogStats.matched += mine;
  console.log(`🔎 Tournée Vinted « ${c.set_name} » ${query} : ${items.length} annonce(s) lue(s), ${mine} de la carte`
    + ` (aujourd'hui : ${_vintedCatalogStats.searches} cartes, ${_vintedCatalogStats.matched} annonces)`);
  return true;
}

// Lit une annonce eBay (même terminée) : vendue si eBay indique une quantité vendue
function parseItemState(it, row) {
  const av = (it.estimatedAvailabilities || [])[0] || {};
  const isAuction = (it.buyingOptions || []).includes('AUCTION');
  return {
    found: true,
    hasAvailability: !!(it.estimatedAvailabilities || []).length,
    price: parseFloat((isAuction ? it.currentBidPrice : it.price)?.value) || row.price,
    soldQty: av.estimatedSoldQuantity ?? null,
    outOfStock: av.estimatedAvailabilityStatus === 'OUT_OF_STOCK',
    bidCount: it.bidCount ?? row.bid_count,
    bestOffer: (it.buyingOptions || []).includes('BEST_OFFER'),
    aspects: Object.fromEntries((it.localizedAspects || []).map(a => [a.name, a.value])),
    condition: ((it.conditionDescriptors || []).find(d => /tat de la carte|card condition/i.test(d.name))?.values || [])
      .map(v => v.content).join(' ') || '',
  };
}
// Plusieurs annonces en un seul appel (Browse API getItems, 20 max). Une annonce absente
// de la réponse (terminée, retirée…) ou sans disponibilité n'est PAS jugée ici : elle
// repasse en lecture individuelle (getItem), seule fiable pour une vente.
const EBAY_BATCH_SIZE = 20;
async function ebayItemsState(rows) {
  const data = await ebayBrowseGet('item/', { item_ids: rows.map(r => r.listing_id).join(',') });
  const byId = new Map((data.items || []).map(it => [it.itemId, it]));
  return rows.map(r => { const it = byId.get(r.listing_id); return it ? parseItemState(it, r) : { found: false, missing: true }; });
}
let _ebayBatchStats = { day: '', calls: 0, items: 0, toSingle: 0 };
// Si eBay refuse getItems (accès non autorisé pour ces clés…), on repasse définitivement
// (jusqu'au prochain redémarrage) à la lecture une par une, comme avant.
let _ebayBatchDisabled = false;

async function ebayItemState(row) {
  try {
    const it = await ebayBrowseGet(`item/${encodeURIComponent(row.listing_id)}`);
    const av = (it.estimatedAvailabilities || [])[0] || {};
    const isAuction = (it.buyingOptions || []).includes('AUCTION');
    return {
      found: true,
      price: parseFloat((isAuction ? it.currentBidPrice : it.price)?.value) || row.price,
      soldQty: av.estimatedSoldQuantity ?? null,
      outOfStock: av.estimatedAvailabilityStatus === 'OUT_OF_STOCK',
      endDate: Date.parse(it.itemEndDate) || null,
      availQty: av.estimatedAvailableQuantity ?? null,
      bidCount: it.bidCount ?? row.bid_count,
      bestOffer: (it.buyingOptions || []).includes('BEST_OFFER'),
      aspects: Object.fromEntries((it.localizedAspects || []).map(a => [a.name, a.value])),
      condition: ((it.conditionDescriptors || []).find(d => /tat de la carte|card condition/i.test(d.name))?.values || [])
        .map(v => v.content).join(' ') || '',
    };
  } catch (e) {
    return { found: false, removed: e.response?.status === 404 };
  }
}

// Vente d'UN exemplaire d'une annonce à plusieurs exemplaires (9 nov. 2026) : l'annonce reste
// en ligne, la quantité vendue indiquée par eBay augmente. Lien « …#v<quantité> » pour garder
// une ligne par vente dans sold_items (UNIQUE(link)) ; Écarter/Inclure suivent l'annonce.
async function recordPartialSale(row, st) {
  const price = st.price || row.price;
  const reason = await saleRejectReason({ ...row, condition: st.condition || row.condition || '' }, st.aspects || {});
  if (reason) { console.log(`🚫 Vente partielle écartée : "${row.card_name}" ${price.toFixed(2)} € (${reason})`); return; }
  const r = await dbRun(
    `INSERT OR IGNORE INTO sold_items (card_name, card_number, title, price, currency, sold_date, link, img, condition, country, source, variant, offer)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [row.card_name, row.card_number || '', row.title || '', price, row.currency || '€', ddmmyyyy(Date.now()), `${row.url}#v${st.soldQty}`,
     row.image || '', st.condition || row.condition || '', 'FR', 'ebay-achat', variantFromAspects(st.aspects || {}), st.bestOffer ? 1 : null]);
  if (r.changes) { console.log(`💰 Vente ebay-achat (1 exemplaire, ${st.soldQty} vendus) : "${row.card_name}" ${price.toFixed(2)} €`); invalidatePricesCache(row.card_number || ''); }
}
// Résultat d'une lecture individuelle d'un achat immédiat. Renvoie le type de résultat (statistiques).
//  - épuisée avec quantité vendue → vente (date de fin eBay si connue)
//  - toujours en vente, quantité vendue en hausse depuis la lecture précédente → vente partielle
//    (1re lecture : on retient seulement la quantité, les ventes passées ne sont pas datables)
//  - épuisée sans vente → invendue ; 404 → supprimée
async function applyFixedPriceState(row, st) {
  const now = Date.now();
  await dbRun('UPDATE tracked_listings SET checked_at = ?, gone_suspect = NULL, sweep_miss = NULL WHERE id = ?', [now, row.id]);
  if (!st.found) {
    if (st.removed) { await dbRun("UPDATE tracked_listings SET status = 'gone' WHERE id = ?", [row.id]); return 'gone'; }
    return 'error';
  }
  if (st.outOfStock && st.soldQty > 0) {
    const at = st.endDate && st.endDate <= now && st.endDate > (row.first_seen || 0) ? st.endDate : now;
    await recordListingSale(row, st.price, at, 'ebay-achat', st.aspects, st.condition, !!st.bestOffer);
    return 'sold';
  }
  if (st.outOfStock) { await dbRun("UPDATE tracked_listings SET status = 'unsold' WHERE id = ?", [row.id]); return 'unsold'; }
  let res = 'active';
  if (st.soldQty != null && row.sold_qty != null && st.soldQty > row.sold_qty) { await recordPartialSale(row, st); res = 'partial'; }
  await dbRun('UPDATE tracked_listings SET sold_qty = COALESCE(?, sold_qty), avail_qty = COALESCE(?, avail_qty), price = ?, condition = COALESCE(condition, ?) WHERE id = ?',
              [st.soldQty ?? null, st.availQty ?? null, st.price || row.price, st.condition || null, row.id]);
  return res;
}
const SUSPECT_CONFIRM_MS = 30 * 3600000; // disparue relue sans confirmation au bout de 30 h
let _sweepReadStats = { day: '', reads: 0 };
function countSweepRead(kind) {
  const day = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
  if (_sweepReadStats.day !== day) {
    if (_sweepReadStats.reads) console.log(`📊 Relectures d'annonces disparues du ${_sweepReadStats.day} : ${JSON.stringify(_sweepReadStats)}`);
    _sweepReadStats = { day, reads: 0 };
  }
  _sweepReadStats.reads++; _sweepReadStats[kind] = (_sweepReadStats[kind] || 0) + 1;
}

// Vérification des ventes eBay, étalée : UNE annonce toutes les 40 s (≤ 2 160 lectures/jour).
// En priorité les enchères terminées (quantité vendue > 0 → vente au prix final), sinon
// l'annonce "achat immédiat" la moins récemment relue (au plus 1 fois/jour) : épuisée
// avec une quantité vendue > 0 → vente. Supprimée (404) = ignorée.
let _ebaySalesChecking = false;
const _ebaySingleQueue = []; // ids d'annonces à relire une par une (vente possible, absente du lot)
const AUCTION_STALE_HOURS = 6;
async function checkNextEbaySale() {
  if (_ebaySalesChecking || _ebayBgBusy || !EBAY_CLIENT_ID || !ebayBackgroundQuotaLeft()) return;
  if (Date.now() - _ebayLastCheckAt < ebayCheckGapMs()) return;
  const lock = bgAcquire();
  if (!lock) return;
  _ebaySalesChecking = true; _ebayLastCheckAt = Date.now();
  try {
    const now = Date.now();
    // 1) Enchères terminées : lecture individuelle (prix final + quantité vendue)
    const ended = await dbGet(`SELECT * FROM tracked_listings WHERE source = 'ebay' AND status = 'active'
                               AND end_time IS NOT NULL AND end_time < ? ORDER BY prio DESC, end_time LIMIT 1`, [now - 60000]);
    // 2) Annonces signalées par un lot (vente possible ou absente) : lecture individuelle
    let single = ended;
    let singleKind = ended ? 'enchere' : null;
    while (!single && _ebaySingleQueue.length) {
      const id = _ebaySingleQueue.shift();
      single = await dbGet(`SELECT * FROM tracked_listings WHERE id = ? AND status = 'active'`, [id]);
      singleKind = single ? 'achat' : null;
    }
    // 2 bis) Annonces disparues d'un balayage complet de leur série (9 nov. 2026) : vendue,
    // retirée… ou simplement mal classée par eBay ; une lecture tranche. Avant la rotation.
    // 22 nov. 2026 : 69 % des « disparues » réapparaissaient au balayage suivant (encore en ligne) et
    // les deux tiers des lectures étaient perdues. Une disparue n'est donc lue que si le balayage
    // suivant de sa série confirme l'absence (sweep_miss ≥ 2), ou au bout de 30 h (série pas encore
    // rebalayée). Une annonce revue entre-temps sort de la file (upsertListing). La date de vente
    // vient de la fiche eBay (fin de l'annonce) : ce délai ne la fausse pas.
    if (!single) {
      // « +status » : SQLite passe par l'index partiel idx_tl_gone_suspect (< 1 ms) et non par l'index
      // status/end_time (260 000 lignes triées à chaque lecture, ~50 ms sur PC, bien plus sur le Pi)
      single = await dbGet(`SELECT * FROM tracked_listings WHERE gone_suspect IS NOT NULL AND +status = 'active' AND +end_time IS NULL
                            AND (sweep_miss >= 2 OR gone_suspect < ?) ORDER BY gone_suspect LIMIT 1`, [now - SUSPECT_CONFIRM_MS]);
      singleKind = single ? 'disparue' : null;
    }
    if (single) {
      const st = await ebayItemState(single);
      bgRelease(lock);
      if (singleKind === 'enchere') {
        if (st.found && st.soldQty > 0) await recordListingSale(single, st.price, single.end_time, 'ebay-enchere', st.aspects, st.condition);
        else if (st.found || st.removed) await dbRun("UPDATE tracked_listings SET status = 'unsold' WHERE id = ?", [single.id]);
        else if (single.bid_count > 0 && now - single.end_time > 3600000) {
          // eBay ne rend plus l'enchère : seul reste le dernier prix vu par le Pi. Une enchère monte
          // surtout à la fin : vu plus de 6 h avant la fin, ce prix n'est pas le prix de vente.
          // 5 déc. 2026 : la vente est alors écartée (« Inclure » dans Ventes détectées si besoin).
          const ageH = single.last_seen ? (single.end_time - single.last_seen) / 3600000 : Infinity;
          if (ageH > AUCTION_STALE_HOURS) {
            await dbRun("UPDATE tracked_listings SET status = 'rejected', reject_reason = ?, sold_at = ? WHERE id = ?",
              [`prix final non confirmé (dernier prix vu ${Number.isFinite(ageH) ? Math.round(ageH) + ' h' : 'longtemps'} avant la fin)`, single.end_time, single.id]);
            console.log(`🚫 Vente ebay-enchere écartée : "${single.card_name}" ${Number(single.price).toFixed(2)} € (prix final non confirmé)`);
          } else await recordListingSale(single, single.price, single.end_time, 'ebay-enchere');
        }
      } else {
        const kind = await applyFixedPriceState(single, st);
        if (singleKind === 'disparue') countSweepRead(kind);
      }
      return;
    }
    // 3) Achats immédiats : jusqu'à 20 par appel (getItems)
    // Cartes suivies d'abord (2 fois/jour), puis rotation des séries : la plus ancienne relecture d'abord
    let rows = await dbAll(`SELECT * FROM tracked_listings WHERE source = 'ebay' AND status = 'active' AND end_time IS NULL AND prio = 1
                            AND (checked_at IS NULL OR checked_at < ?) ORDER BY COALESCE(checked_at, first_seen) LIMIT ?`,
                           [now - EBAY_FIXED_RECHECK_MS, EBAY_BATCH_SIZE]);
    // 9 nov. 2026 : annonces à plusieurs exemplaires (une vente ne les fait pas disparaître des
    // recherches) relues tous les 5 jours ; puis celles qu'aucun balayage récent n'a revues
    // (une annonce vue par un balayage il y a moins de 3 jours est encore en ligne) ; puis le reste.
    if (!rows.length) rows = await dbAll(`SELECT * FROM tracked_listings ${_idxReady.multiQty ? 'INDEXED BY idx_tl_multi_qty' : ''}
                                          WHERE source = 'ebay' AND status = 'active' AND end_time IS NULL AND prio = 0
                                          AND avail_qty > 1 AND checked_at < ? ORDER BY checked_at LIMIT ?`,
                                         [now - EBAY_MULTI_QTY_RECHECK_MS, EBAY_BATCH_SIZE]);
    if (!rows.length) rows = await dbAll(`SELECT * FROM tracked_listings WHERE source = 'ebay' AND status = 'active' AND end_time IS NULL AND prio = 0
                                          AND (checked_at IS NULL OR checked_at < ?) AND COALESCE(sweep_seen, 0) < ?
                                          ORDER BY COALESCE(checked_at, first_seen) LIMIT ?`,
                                         [now - EBAY_SERIES_FIXED_RECHECK_MS, now - SWEEP_FRESH_MS, EBAY_BATCH_SIZE]);
    if (!rows.length) rows = await dbAll(`SELECT * FROM tracked_listings WHERE source = 'ebay' AND status = 'active' AND end_time IS NULL AND prio = 0
                                          AND (checked_at IS NULL OR checked_at < ?) ORDER BY COALESCE(checked_at, first_seen) LIMIT ?`,
                                         [now - EBAY_SERIES_FIXED_RECHECK_MS, EBAY_BATCH_SIZE]);
    if (!rows.length) return;
    let states;
    if (_ebayBatchDisabled) {
      // Mode une par une (getItems refusé) : même traitement qu'avant le 20 oct.
      const row = rows[0];
      const st = await ebayItemState(row).finally(() => bgRelease(lock));
      await applyFixedPriceState(row, st);
      return;
    }
    try { states = await ebayItemsState(rows); }
    catch (e) {
      const code = e.response?.status;
      if (code === 400 || code === 403 || code === 404 || code === 405) {
        _ebayBatchDisabled = true;
        console.error(`⚠️ getItems refusé par eBay (${code}) : retour à la lecture une par une`);
      }
      throw e;
    } finally { bgRelease(lock); }
    // Garde-fou : si eBay renvoie les annonces sans aucune info de disponibilité, le lot ne
    // sert à rien → retour à la lecture une par une (au lieu de tout renvoyer en file)
    if (states.some(st => st.found) && !states.some(st => st.found && st.hasAvailability)) {
      _ebayBatchDisabled = true;
      console.error('⚠️ getItems sans info de disponibilité : retour à la lecture une par une');
      return;
    }
    const day = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
    if (_ebayBatchStats.day !== day) _ebayBatchStats = { day, calls: 0, items: 0, toSingle: 0 };
    _ebayBatchStats.calls++; _ebayBatchStats.items += rows.length;
    const t = Date.now();
    await withDbTransaction(async () => {
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i], st = states[i];
        // Vente possible, absente du lot ou sans info de disponibilité : relue seule, au prochain tour
        if (!st.found || !st.hasAvailability || st.outOfStock || (st.soldQty != null && row.sold_qty != null && st.soldQty > row.sold_qty)) {
          if (_ebaySingleQueue.length < 500 && !_ebaySingleQueue.includes(row.id)) { _ebaySingleQueue.push(row.id); _ebayBatchStats.toSingle++; }
          // marquée relue pour ne pas revenir dans le lot suivant (la lecture seule la traitera)
          await dbRun('UPDATE tracked_listings SET checked_at = ? WHERE id = ?', [t, row.id]);
          continue;
        }
        await dbRun('UPDATE tracked_listings SET checked_at = ?, price = ?, condition = COALESCE(condition, ?), sold_qty = COALESCE(?, sold_qty) WHERE id = ?',
                    [t, st.price || row.price, st.condition || null, st.soldQty ?? null, row.id]);
      }
    });
  } catch (e) { console.error('checkNextEbaySale:', e.response?.status || e.message); }
  finally { _ebaySalesChecking = false; bgRelease(lock); _lastEbayWorkAt = Date.now(); }
}
// Vérifié toutes les 5 s si une lecture est due (le rythme réel reste ebayCheckGapMs)
setInterval(healthTask('ebay-checks', checkNextEbaySale), 5000);

// Dernière fois qu'une tâche eBay de fond est allée au bout (même sans rien trouver) ;
// mis à jour dans le finally de scanNextEbayCard / checkNextEbaySale
var _lastEbayWorkAt = Date.now();

// Toutes les 10 min, une ligne dans le journal (mémoire, appels eBay, dernière tâche) :
// après un plantage, le journal dit jusqu'à quand tout allait bien.
const os = require('os');
// Toutes les 2 min (journal conservé sur le Pi) : mémoire réellement disponible, mémoire
// d'échange et alimentation (vcgencmd get_throttled, 0x0 = rien à signaler depuis le
// démarrage), pour voir ce qui précède un plantage.
setInterval(() => {
  const mb = n => Math.round(n / 1048576);
  let mem = '';
  try {
    const mi = Object.fromEntries(fs.readFileSync('/proc/meminfo', 'utf8').split('\n') .map(l => l.split(/:\s+/)).filter(x => x[1]).map(([k, v]) => [k, Math.round(parseInt(v, 10) / 1024)]));
    mem = ` · dispo ${mi.MemAvailable}/${mi.MemTotal} Mo · échange utilisé ${mi.SwapTotal - mi.SwapFree}/${mi.SwapTotal} Mo`;
  } catch { mem = ` · libre ${mb(os.freemem())}/${mb(os.totalmem())} Mo`; }
  const log = power => console.log(`❤️ en vie · mémoire node ${mb(process.memoryUsage().rss)} Mo${mem}${power}`
    + ` · Chromium ${_browser ? 'ouvert' : 'fermé'} · API eBay ${_ebayApiCount.n}/${EBAY_API_DAILY_CAP} · dernière tâche eBay il y a ${Math.round((Date.now() - _lastEbayWorkAt) / 1000)} s`);
  require('child_process').execFile('vcgencmd', ['get_throttled'], { timeout: 5000 }, (err, out) =>
    log(err ? '' : ` · alim ${String(out).trim().replace('throttled=', '')}`));
}, 2 * 60 * 1000);

// Si aucune tâche eBay n'a abouti depuis 15 min alors qu'il reste du quota, le
// processus est sans doute bloqué : on le quitte, systemd le relance proprement.
setInterval(() => {
  if (!EBAY_CLIENT_ID || !ebayBackgroundQuotaLeft()) return;
  if (Date.now() - _lastEbayWorkAt > 15 * 60 * 1000) {
    console.error('🚨 Tâches eBay bloquées depuis 15 min : redémarrage du service');
    process.exit(1);
  }
}, 60 * 1000);

// Entretien quotidien de la base (20 oct. 2026), 20 min après le démarrage (donc vers
// 4h50 après le redémarrage de 4h30) puis toutes les 24 h :
// - purge des annonces terminées (expirées, disparues, invendues) vues pour la dernière
//   fois il y a plus de 30 jours ; jamais les ventes ni les annonces écartées ou manuelles ;
// - VACUUM seulement si la place libérée dépasse 10 Mo et 10 % de la base (la carte SD
//   n'est pas réécrite chaque jour pour rien) et s'il reste assez de place pour le faire ;
// - alerte Discord si la carte SD a moins de 300 Mo libres.
// 4 déc. 2026 : plus de copie de la base sur la carte SD. Elle prenait 2 × 150 Mo sur une
// carte de 8 Go pleine à 89 % et échouait chaque jour (« pas assez de place »). La copie
// quotidienne sur la clé USB (deploy/sauvegarde-quotidienne.js, 5h30, 14 jours + semaines
// + mois) et celle du PC (toutes les 6 h) la remplacent. Les anciennes copies de
// sauvegardes/ sont supprimées dès qu'une copie de moins de 48 h existe sur la clé.
// Le VACUUM passe par la file des transactions (withDbTransaction) : avant, il pouvait
// tomber au milieu d'une transaction d'une autre tâche sur la même connexion
// (« SQLITE_ERROR: cannot VACUUM from within a transaction », 3 déc. 2026).
const LOCAL_BACKUP_DIR = path.join(__dirname, 'sauvegardes');
const PURGE_DEAD_LISTINGS_MS = 30 * 86400000;
const SD_LOW_FREE_MB = 300;
async function alertDiscord(text) {
  try {
    if (!discordClient || !discordReady || !PUBLIC_LINK_CHANNEL_ID) return;
    const channel = await discordClient.channels.fetch(PUBLIC_LINK_CHANNEL_ID);
    await channel.send(text);
  } catch (e) { console.error('alerte Discord:', e.message); }
}
function sdFreeBytes() {
  try { const st = fs.statfsSync(__dirname); return st.bavail * st.bsize; } catch { return null; }
}
// Opération sur la connexion partagée qui ne doit pas tomber dans une transaction ouverte
// (VACUUM) : attend son tour dans la même file que withDbTransaction.
function withDbExclusive(fn) {
  const run = _dbTxChain.then(fn);
  _dbTxChain = run.catch(() => {});
  return run;
}
// Copie de moins de 48 h sur la clé USB ? (écrit par deploy/sauvegarde-quotidienne.js)
function recentUsbBackup() {
  const st = healthReadJson('sauvegarde-etat.json');
  const d = st?.derniere_copie_usb?.date;
  const t = d ? Date.parse(d) : NaN;
  return Number.isFinite(t) && Date.now() - t < 48 * 3600000;
}
function cleanSdBackups() {
  // Copie vers le PC restée en route (sauvegarde-pi.ps1 coupé avant la fin) : ~150 Mo
  try {
    const f = '/tmp/pokebot-sauvegarde.db', st = fs.statSync(f);
    if (Date.now() - st.mtimeMs > 3 * 3600000) { fs.rmSync(f, { force: true }); console.log(`🧹 ${f} oublié supprimé (${Math.round(st.size / 1048576)} Mo)`); }
  } catch {}
  let files = [];
  try { files = fs.readdirSync(LOCAL_BACKUP_DIR).filter(f => /^prices-\d{4}-\d{2}-\d{2}\.db$/.test(f) || f === 'en-cours.db'); } catch { return; }
  // Sans copie récente sur la clé, on garde la plus récente (sans en refaire de nouvelle)
  const keep = recentUsbBackup() ? [] : files.filter(f => f !== 'en-cours.db').sort().slice(-1);
  let freed = 0;
  for (const f of files) {
    if (keep.includes(f)) continue;
    const full = path.join(LOCAL_BACKUP_DIR, f);
    try { freed += fs.statSync(full).size; fs.rmSync(full, { force: true }); } catch {}
  }
  if (freed) console.log(`🧹 Anciennes copies de la base sur la carte SD supprimées : ${Math.round(freed / 1048576)} Mo libérés`);
}
// 9 déc. 2026 : ménage automatique de ce qui se recrée tout seul (comme deploy/liberer-place.sh, sans
// sudo) : caches de Chromium quand il est fermé, Chrome téléchargé par Puppeteer si le Chromium du
// système existe, cache npm, et journal WAL de la base ramené à zéro. Jamais la base ni les réglages.
function dirSize(p) {
  let n = 0;
  try {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const f = path.join(p, e.name);
      if (e.isDirectory()) n += dirSize(f); else { try { n += fs.lstatSync(f).size; } catch {} }
    }
  } catch {}
  return n;
}
function rmFreed(p) {
  const n = dirSize(p);
  if (!n) return 0;
  try { fs.rmSync(p, { recursive: true, force: true }); return n; } catch { return 0; }
}
async function cleanDiskCaches() {
  let freed = 0;
  const home = process.env.HOME || '';
  if (!_browser && !_browserLaunching) {
    const prof = path.join(__dirname, '.puppeteer-profile');
    for (const d of ['Default/Cache', 'Default/Code Cache', 'Default/GPUCache', 'Default/DawnCache', 'Default/DawnGraphiteCache',
      'Default/DawnWebGPUCache', 'Default/Service Worker/CacheStorage', 'Default/Service Worker/ScriptCache',
      'ShaderCache', 'GrShaderCache', 'GraphiteDawnCache', 'component_crx_cache']) freed += rmFreed(path.join(prof, d));
  }
  if (home && ['/usr/bin/chromium', '/usr/bin/chromium-browser'].some(f => fs.existsSync(f))) freed += rmFreed(path.join(home, '.cache', 'puppeteer'));
  if (home) freed += rmFreed(path.join(home, '.npm', '_cacache'));
  try { await withDbExclusive(() => dbRun('PRAGMA wal_checkpoint(TRUNCATE)')); } catch {}
  if (freed > 1048576) console.log(`🧹 Caches supprimés (Chromium, npm) : ${Math.round(freed / 1048576)} Mo libérés`);
}
async function dailyDbMaintenance() {
  try { await cleanDiskCaches(); } catch (e) { console.error('entretien (caches):', e.message); }
  try {
    const r = await dbRun(`DELETE FROM tracked_listings WHERE status IN ('expired', 'gone', 'unsold')
      AND (manual IS NULL OR manual = 0) AND COALESCE(last_seen, first_seen, 0) < ?`, [Date.now() - PURGE_DEAD_LISTINGS_MS]);
    if (r.changes) console.log(`🧹 Purge : ${r.changes} annonce(s) terminée(s) depuis plus de 30 jours supprimée(s)`);
  } catch (e) { console.error('entretien base (purge):', e.message); }
  cleanSdBackups();
  try {
    const free = (await dbGet('PRAGMA freelist_count')).freelist_count;
    const pages = (await dbGet('PRAGMA page_count')).page_count;
    const pageSize = (await dbGet('PRAGMA page_size')).page_size;
    if (free > 2560 && free > pages * 0.1) {
      // VACUUM réécrit toute la base : il faut ~2 fois sa taille de libre sur la carte
      const need = pages * pageSize * 2 + 100 * 1048576, avail = sdFreeBytes();
      if (avail != null && avail < need) {
        console.log(`🧹 VACUUM reporté : ${Math.round(avail / 1048576)} Mo libres, il en faut ${Math.round(need / 1048576)}`);
      } else {
        const t = Date.now();
        await withDbExclusive(() => dbRun('VACUUM'));
        console.log(`🧹 VACUUM : ${Math.round(free * pageSize / 1048576)} Mo récupérés en ${Math.round((Date.now() - t) / 1000)} s`);
      }
    }
  } catch (e) { console.error('entretien base (VACUUM):', e.message); }
  const avail = sdFreeBytes();
  if (avail != null && avail < SD_LOW_FREE_MB * 1048576) {
    const msg = `carte SD presque pleine : ${Math.round(avail / 1048576)} Mo libres`;
    console.error('⚠️ ' + msg);
    alertDiscord(`⚠️ Pi : ${msg}. Lancer \`bash ~/pokemon-bot/deploy/liberer-place.sh\` sur le Pi.`);
  }
}
setTimeout(healthTask('entretien', dailyDbMaintenance), 20 * 60000);
setInterval(healthTask('entretien', dailyDbMaintenance), 24 * 3600000);


// Radar de restock — heuristique générique par mots-clés (pas de scraper par
// site) : on lit le texte visible de la page et on cherche des tournures de
// rupture de stock courantes en FR. Si la page ressemble à un blocage anti-bot
// (captcha...), on renvoie 'unknown' plutôt que de conclure à tort "en stock".
const RESTOCK_OUT_OF_STOCK_PHRASES = [
  'rupture de stock', 'indisponible', 'actuellement indisponible', 'épuisé',
  'produit épuisé', "n'est plus disponible", 'stock épuisé', 'out of stock',
  'temporairement indisponible', 'non disponible', 'sold out', 'unavailable',
];
const RESTOCK_BLOCK_PAGE_PHRASES = [
  'captcha', 'vérifiez que vous êtes un humain', "quelque chose s'est mal passé",
  'saisissez les caractères', 'robot check', 'discuss automated access', 'accès refusé',
];
// "Disponible sur invitation" (fréquent sur Amazon pour les produits Pokémon très
// demandés) contient littéralement "disponible" — sans cette liste à part, la
// carte remonterait à tort en "en stock" alors qu'on ne peut pas l'acheter
// directement, juste demander à faire partie du tirage au sort.
const RESTOCK_INVITATION_PHRASES = [
  'disponible sur invitation', 'demander une invitation', 'sur invitation',
];
async function checkProductStock(url) {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    // Sans ce cookie, une session Puppeteer neuve (pas de cookies) atterrit sur
    // Amazon.fr en ANGLAIS ("Available by invitation" au lieu de "Disponible
    // sur invitation") malgré Accept-Language et navigator.language forcés —
    // seul ce cookie de langue propre à Amazon change vraiment le rendu.
    // Sans effet sur les autres sites (cookie scopé à amazon.fr).
    await page.setCookie({ name: 'lc-acbfr', value: 'fr_FR', domain: '.amazon.fr' }).catch(() => {});
    // networkidle2 (pas juste domcontentloaded) + délai plus long : sur Amazon,
    // le bloc achat/disponibilité ("Disponible sur invitation" notamment) se
    // charge parfois après coup en JS — trop tôt, on le rate et ça remonte "en
    // stock" à tort.
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 25000 });
    await new Promise(r => setTimeout(r, 2000));
    const text = await page.evaluate(() => document.body.innerText.toLowerCase());
    if (RESTOCK_BLOCK_PAGE_PHRASES.some(p => text.includes(p))) return 'unknown';
    if (RESTOCK_INVITATION_PHRASES.some(p => text.includes(p))) return 'invitation_only';
    if (RESTOCK_OUT_OF_STOCK_PHRASES.some(p => text.includes(p))) return 'out_of_stock';
    return 'in_stock';
  } catch(e) {
    return 'unknown';
  } finally {
    await page.close().catch(() => {});
  }
}

// Recherche assistée (radar) — on cherche à ta place sur le site du revendeur
// et on te montre les résultats, tu cliques sur le bon pour l'ajouter. Jamais
// d'ajout automatique à l'aveugle : sélecteurs propres à chaque site, testés
// en direct (pas une heuristique générique comme le check de stock).
const RESTOCK_SEARCH_SITES = {
  amazon: { label: 'Amazon.fr', searchUrl: q => `https://www.amazon.fr/s?k=${encodeURIComponent(q)}` },
  carrefour: { label: 'Carrefour', searchUrl: q => `https://www.carrefour.fr/s?q=${encodeURIComponent(q)}` },
  leclerc: { label: 'E.Leclerc', searchUrl: q => `https://www.e.leclerc/recherche?q=${encodeURIComponent(q)}` },
  auchan: { label: 'Auchan', searchUrl: q => `https://www.auchan.fr/recherche?text=${encodeURIComponent(q)}` },
  missplaybros: { label: 'Missplaybros', searchUrl: q => `https://missplaybros.com/?s=${encodeURIComponent(q)}&post_type=product` },
  kingjouet: { label: 'King Jouet', searchUrl: q => `https://www.king-jouet.com/jeux-jouets/page1.htm?search=${encodeURIComponent(q)}` },
  philibert: { label: 'Philibert', searchUrl: q => `https://www.philibertnet.com/fr/#e210/fullscreen/product/m=and&q=${encodeURIComponent(q)}` },
};

function extractPriceFromText(text) {
  const norm = (text || '').replace(/\s+/g, '');
  const m = norm.match(/(\d+)[,.]?(\d{2})?€/);
  if (!m) return '';
  return m[2] ? `${m[1]},${m[2]} €` : `${m[1]} €`;
}

async function searchRetailerProducts(site, keyword) {
  const cfg = RESTOCK_SEARCH_SITES[site];
  if (!cfg) throw new Error('Revendeur inconnu');
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    if (site === 'amazon') await page.setCookie({ name: 'lc-acbfr', value: 'fr_FR', domain: '.amazon.fr' }).catch(() => {});
    await page.goto(cfg.searchUrl(keyword), { waitUntil: 'domcontentloaded', timeout: 25000 });
    await new Promise(r => setTimeout(r, 1500));
    let raw = [];
    if (site === 'amazon') {
      raw = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll('div[data-component-type="s-search-result"]'));
        return items.map(el => ({
          asin: el.getAttribute('data-asin'),
          title: el.querySelector('h2')?.textContent?.trim() || '',
          price: el.querySelector('.a-price .a-offscreen')?.textContent || '',
          image: el.querySelector('img.s-image')?.src || '',
        })).filter(r => r.asin && r.title).map(r => ({
          title: r.title, price: r.price, image: r.image, url: `https://www.amazon.fr/dp/${r.asin}`,
        }));
      });
    } else if (site === 'carrefour') {
      raw = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a[href*="/p/"]'));
        const seen = new Set(); const out = [];
        for (const a of links) {
          const text = a.textContent.trim();
          if (!text || text === 'Voir' || seen.has(a.href)) continue;
          seen.add(a.href);
          const card = a.closest('article');
          out.push({ title: text, url: a.href.split('?')[0], image: card?.querySelector('img')?.src || '', priceText: card?.textContent || '' });
        }
        return out;
      });
    } else if (site === 'leclerc') {
      raw = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a')).filter(a => /\/fp\//.test(a.href));
        const seen = new Set(); const out = [];
        for (const a of links) {
          const text = a.textContent.trim();
          if (!text || seen.has(a.href)) continue;
          seen.add(a.href);
          const card = a.closest('article');
          out.push({ title: text, url: a.href.split('?')[0], image: card?.querySelector('img')?.src || '', priceText: card?.textContent || '' });
        }
        return out;
      });
    } else if (site === 'auchan') {
      raw = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a')).filter(a => /\/pr-/.test(a.href) && a.textContent.trim().length > 5);
        const seen = new Set(); const out = [];
        for (const a of links) {
          if (seen.has(a.href)) continue;
          seen.add(a.href);
          const text = a.textContent.replace(/\s+/g, ' ').trim();
          out.push({ title: text, url: a.href.split('?')[0], image: a.querySelector('img')?.src || a.closest('article')?.querySelector('img')?.src || '', priceText: text });
        }
        return out;
      });
    } else if (site === 'missplaybros') {
      raw = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a[href*="/produit/"]')).filter(a => a.textContent.trim().length > 3);
        const seen = new Set(); const out = [];
        for (const a of links) {
          if (seen.has(a.href)) continue;
          seen.add(a.href);
          const card = a.closest('.product');
          out.push({ title: a.textContent.trim(), url: a.href, image: card?.querySelector('img')?.src || '', priceText: card?.textContent || '' });
        }
        return out;
      });
    } else if (site === 'kingjouet') {
      raw = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a[href*="/ref-"]')).filter(a => a.textContent.trim().length > 3);
        const seen = new Set(); const out = [];
        for (const a of links) {
          if (seen.has(a.href)) continue;
          seen.add(a.href);
          const card = a.closest('.product');
          out.push({ title: a.textContent.replace(/\s+/g, ' ').trim(), url: a.href, image: card?.querySelector('img')?.src || '', priceText: card?.textContent || '' });
        }
        return out;
      });
    } else if (site === 'philibert') {
      await new Promise(r => setTimeout(r, 1500)); // widget Doofinder — rendu asynchrone, besoin d'un délai supplémentaire
      raw = await page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll('.dfd-card-preset-product'));
        return cards.map(card => {
          const a = card.querySelector('a[href]');
          return {
            title: card.querySelector('[class*="title" i]')?.textContent?.trim() || a?.textContent?.trim() || '',
            url: a?.href || '',
            image: card.querySelector('img')?.src || '',
            price: card.querySelector('[class*="price" i]')?.textContent?.trim() || '',
          };
        }).filter(r => r.url && r.title);
      });
    }
    return raw.slice(0, 15).map(r => ({
      title: String(r.title).slice(0, 150),
      url: r.url,
      image: r.image || null,
      price: r.price || extractPriceFromText(r.priceText),
    }));
  } finally {
    await page.close().catch(() => {});
  }
}

async function sendRestockAlertToDiscord(watch, status) {
  if (!discordClient || !discordReady || !watch.channel_id) return;
  try {
    const channel = await discordClient.channels.fetch(watch.channel_id);
    if (!channel) return;
    const isInvitation = status === 'invitation_only';
    const embed = new EmbedBuilder()
      .setTitle(isInvitation ? '🎟️ Invitation disponible !' : '📦 Restock détecté !')
      .setURL(watch.url)
      .setDescription(isInvitation
        ? `**${watch.label}** — tu peux demander une invitation (pas d'achat direct, tirage au sort Amazon).`
        : `**${watch.label}** est de nouveau disponible.`)
      .setColor(isInvitation ? 0xF5A623 : 0x50C878)
      .setTimestamp()
      .setFooter({ text: 'PokéBot • Radar restock' });
    await channel.send({ embeds: [embed] });
  } catch(e) { console.error('sendRestockAlertToDiscord:', e.message); }
}

// On alerte au passage vers "en stock" OU "sur invitation" — les deux sont des
// actions à faire de ton côté (acheter, ou demander l'invitation) — mais jamais
// en boucle tant que le statut ne change pas, pour ne pas spammer.
function isRestockActionable(status) {
  return status === 'in_stock' || status === 'invitation_only';
}

let _restockChecking = false;
async function checkRestockWatches() {
  if (_restockChecking) return; // le passage précédent n'est pas fini
  _restockChecking = true;
  try {
    const watches = await dbAll('SELECT * FROM restock_watches WHERE enabled = 1');
    const now = Date.now();
    for (const w of watches) {
      const intervalMs = Math.max(60, w.check_interval_seconds || 180) * 1000;
      if (w.last_checked_at && (now - w.last_checked_at) < intervalMs) continue;
      try {
        const status = await checkProductStock(w.url);
        const wasActionable = isRestockActionable(w.last_status);
        await dbRun('UPDATE restock_watches SET last_checked_at = ?, last_status = ? WHERE id = ?', [now, status, w.id]);
        if (isRestockActionable(status) && !wasActionable) await sendRestockAlertToDiscord(w, status);
      } catch(e) { console.error(`restock watch check error (${w.label}):`, e.message); }
      await new Promise(r => setTimeout(r, 3000)); // throttle entre chaque check
    }
  } catch(e) { console.error('checkRestockWatches error:', e.message); }
  finally { _restockChecking = false; }
}
setInterval(healthTask('restock', checkRestockWatches), 30 * 1000); // tick toutes les 30s — chaque watch gère son propre intervalle
setTimeout(healthTask('restock', checkRestockWatches), 45000);

// Rappel "remets ton annonce en avant" — envoie un message Discord avec un
// bouton "✅ Fait" ; ne fait jamais rien sur Vinted lui-même. Retourne true si
// un message a bien été envoyé, pour ne repousser l'échéance que dans ce cas.
async function sendVintedReminderToDiscord(reminder) {
  if (!discordClient || !discordReady || !reminder.channel_id) return false;
  try {
    const channel = await discordClient.channels.fetch(reminder.channel_id);
    if (!channel) return false;
    const embed = new EmbedBuilder()
      .setTitle('🔔 Rappel Vinted')
      .setURL(reminder.item_url)
      .setDescription(`Pense à remettre en avant :\n**${reminder.title || 'ton annonce'}**`)
      .setColor(0x09B1BA)
      .setTimestamp()
      .setFooter({ text: 'PokéBot • Rappel Vinted' });
    if (reminder.image) embed.setThumbnail(reminder.image);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`vinted_reminder_done_${reminder.id}`).setLabel('✅ Fait').setStyle(ButtonStyle.Success)
    );
    await channel.send({ embeds: [embed], components: [row] });
    return true;
  } catch(e) { console.error('sendVintedReminderToDiscord:', e.message); return false; }
}

async function checkVintedReminders() {
  try {
    const reminders = await dbAll('SELECT * FROM vinted_reminders WHERE enabled = 1 AND channel_id IS NOT NULL');
    const now = Date.now();
    for (const r of reminders) {
      const intervalMs = clampReminderDays(r.interval_days) * 86400000;
      if (r.last_reminded_at && (now - r.last_reminded_at) < intervalMs) continue;
      const sent = await sendVintedReminderToDiscord(r);
      if (sent) await dbRun('UPDATE vinted_reminders SET last_reminded_at = ? WHERE id = ?', [now, r.id]);
    }
  } catch(e) { console.error('checkVintedReminders error:', e.message); }
}
setInterval(checkVintedReminders, 30 * 60 * 1000); // toutes les 30 min — pas besoin de plus fréquent, c'est en jours
setTimeout(checkVintedReminders, 40000);

// Clic sur "✅ Fait" d'un rappel Vinted (Discord) : repousse l'échéance, comme
// le bouton équivalent du site.
async function handleVintedReminderDoneButton(interaction) {
  if (!interaction.isButton() || !interaction.customId.startsWith('vinted_reminder_done_')) return;
  const reminderId = parseInt(interaction.customId.slice('vinted_reminder_done_'.length), 10);
  if (isNaN(reminderId)) return;
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
    await interaction.reply({ content: "⚠️ Tu n'as pas la permission de faire ça.", ephemeral: true }).catch(() => {});
    return;
  }
  try {
    await dbRun('UPDATE vinted_reminders SET last_reminded_at = ? WHERE id = ?', [Date.now(), reminderId]);
    const doneRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`vinted_reminder_done_${reminderId}`).setLabel('✅ Fait').setStyle(ButtonStyle.Success).setDisabled(true)
    );
    await interaction.update({ components: [doneRow] });
  } catch (e) { console.error('handleVintedReminderDoneButton:', e.message); }
}

async function searchEbayPlaywright({ cardName, cardNumber='', country='FR', maxResults=60, daysBack=30, graded=false, cardLang='', priceMin=null, priceMax=null, serieNamesEn=[] }) {
  const domain = EBAY_DOMAIN[country] || 'ebay.fr';
  const currency = CURRENCY_BY_COUNTRY[country] || '€';
  const numForQuery = queryNumber(cardNumber);
  const q = [cardName, numForQuery, graded ? 'PSA BGS CGC' : ''].filter(Boolean).join(' ');

  // LH_Sold=1 seul = ventes réussies uniquement
  // LH_Complete=1 sans LH_Sold = toutes les annonces terminées (vendues + invendues) → à exclure
  const params = new URLSearchParams({
    _nkw: q,
    LH_Sold: '1',
    LH_Complete: '1',  // ✅ sold + completed = ventes réussies uniquement
    _sacat: '183454',
    _sop: '13',
    _ipg: '240',
  });
  // Limiter aux vendeurs du pays cible pour éviter les cartes non-FR dans les résultats FR
  if (cardLang === 'FR' || country === 'FR') params.set('LH_PrefLoc', '1');
  if (priceMin) params.set('_udlo', priceMin);
  if (priceMax) params.set('_udhi', priceMax);

  const url = `https://www.${domain}/sch/i.html?${params}`;
  console.log(`🎭 Puppeteer stealth : ${url}`);

  const browser = await getBrowser();

  // eBay bloque de façon intermittente (pas systématique) — un titre de page qui
  // signale un blocage/erreur/mur de connexion n'est pas forcément définitif :
  // on ne retente plus (ça aggrave le blocage) : searchEbay met Puppeteer en pause 1 h.
  const BLOCK_TITLE_RE = /error|désolé|sorry|se connecter|sign in|connexion/i;
  const MAX_ATTEMPTS = 1; // pas de nouvel essai après un blocage : searchEbay met Puppeteer en pause 1 h
  let rawResults = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const page = await browser.newPage();
    rawResults = [];
    let blocked = false;

    // Masquer webdriver + plugins pour tromper la détection eBay
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
      Object.defineProperty(navigator, 'languages', { get: () => ['fr-FR', 'fr', 'en-US', 'en'] });
      window.chrome = { runtime: {} };
    });

    await page.setUserAgent(randUA());
    await page.setViewport({ width: 1366 + Math.floor(Math.random()*200), height: 768 + Math.floor(Math.random()*100) });
    await page.setExtraHTTPHeaders({
      'Accept-Language': country === 'FR' ? 'fr-FR,fr;q=0.9,en;q=0.8' : 'en-US,en;q=0.9',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
      'Upgrade-Insecure-Requests': '1',
      'sec-ch-ua': '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
    });

  try {
    // Warm-up : visiter la home eBay pour établir une session et des cookies
    // (évite l'Error Page sur la recherche directe sans session)
    const hasCookies = (await page.cookies('https://www.' + domain)).length > 0;
    if (!hasCookies) {
      console.log(`  🍪 Pas de session eBay — warm-up sur la home…`);
      await page.goto(`https://www.${domain}`, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
      await randDelay(1200, 2000);
    }

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await randDelay(800, 1500);

    // Vérifier blocage CAPTCHA / page d'erreur / mur de connexion
    const pageTitle = await page.title().catch(() => '');
    console.log(`  Puppeteer page title (tentative ${attempt}/${MAX_ATTEMPTS}): "${pageTitle.substring(0, 60)}"`);
    if (BLOCK_TITLE_RE.test(pageTitle)) {
      blocked = true;
      throw new Error(`eBay Puppeteer : page bloquée (title="${pageTitle}")`);
    }

    // Scroll léger pour déclencher le lazy-load
    for (let i = 0; i < 3; i++) {
      await page.evaluate((step) => window.scrollBy(0, step), 400 + Math.floor(Math.random() * 100)).catch(() => {});
      await randDelay(200, 400);
    }

    // Attendre que les items soient dans le DOM
    const selectors = ['.s-item__title', 'li.s-item', '.srp-results li', '[data-view] li'];
    for (const sel of selectors) {
      try {
        await page.waitForSelector(sel, { timeout: 4000 });
        console.log(`  Sélecteur trouvé : ${sel}`);
        break;
      } catch {}
    }
    await randDelay(300, 600);

    // ── Extraction via page.evaluate (DOM réel, pas HTML statique) ─────────────
    // eBay FR rend ses items via JS : le HTML brut ne contient pas les classes s-item__*
    // On extrait directement depuis le contexte navigateur où tout est rendu.
    const cutoff = daysBack < 9999 ? Date.now() - daysBack * 86400000 : 0;

    // ── Extraction DOM réel — classes eBay FR confirmées depuis ebay_debug.html ──
    // Structure réelle : li.s-card > .s-card__title, .s-card__price, .s-card__caption, a.s-card__link
    const extracted = await page.evaluate(() => {
      // eBay FR new design: li.s-card (pas li.s-item)
      const items = Array.from(document.querySelectorAll('li.s-card, li[id^="item"].s-card'));
      // Debug : on capture l'id, les attributs data-*, et tous les hrefs du premier item
      let debugInfo = 'NO ITEMS';
      if (items[0]) {
        const el0 = items[0];
        const allLinks0 = Array.from(el0.querySelectorAll('a[href]')).map(a => a.href).slice(0, 5);
        const dataAttrs = Array.from(el0.attributes)
          .filter(a => a.name.startsWith('data-') || a.name === 'id')
          .map(a => `${a.name}="${a.value}"`)
          .join(' ');
        debugInfo = `id="${el0.id}" attrs=[${dataAttrs}] links=[${allLinks0.join(', ')}]`;
      }
      return {
        debugHtml: debugInfo,
        items: items.map(el => {
          // Titre : .s-card__title > span.su-styled-text (premier, pas ".clipped")
          const titleEl = el.querySelector('.s-card__title .su-styled-text:not(.clipped), .s-card__title span:first-child');
          const title = titleEl ? titleEl.textContent.trim() : '';

          // Prix : .s-card__price — contenu "200,00 EUR" ou "12,50 EUR"
          const priceEl = el.querySelector('.s-card__price');
          const priceText = priceEl ? priceEl.textContent.trim() : '';

          // Lien : data-listingid est l'ID fiable de l'annonce eBay FR
          const listingId = el.getAttribute('data-listingid') || '';
          const baseUrl = window.location.origin; // https://www.ebay.fr
          const link = listingId
            ? `${baseUrl}/itm/${listingId}`
            : (el.querySelector('a.s-card__link')?.href || '');

          // Image : img.s-card__image
          const imgEl = el.querySelector('img.s-card__image, .s-card__media-wrapper img');
          const img = imgEl ? (imgEl.src || imgEl.getAttribute('data-src') || '') : '';

          // Date vendu : .s-card__caption span[aria-label*="vendu"]
          const dateEl = el.querySelector('.s-card__caption span[aria-label*="vendu"], .s-card__caption span');
          const date = dateEl ? dateEl.textContent.trim() : '';

          // Condition + localisation : .s-card__subtitle (contient "Occasion | Particulier | France" etc.)
          const condEl = el.querySelector('.s-card__subtitle');
          const condFull = condEl ? condEl.textContent.trim() : '';
          const cond = condFull.split('|')[0].trim();

          // 8 déc. 2026 : « Meilleure offre acceptée » / « Offre acceptée » : prix affiché barré, prix payé caché
          const offerAccepted = /offre\s+(directe\s+)?accept|best\s+offer\s+accepted/i.test(el.textContent || '');
          return { title, priceText, link, img, date, cond, condFull, offerAccepted };
        })
      };
    });

    console.log(`  page.evaluate: ${extracted.items.length} s-card trouvés (${extracted.debugHtml})`);
    if (extracted.items.length > 0) {
      const ex = extracted.items[0];
      console.log(`  Exemple[0]: title="${ex.title.substring(0,50)}" price="${ex.priceText}" date="${ex.date}"`);
    }

    // Parser les prix et pousser dans rawResults
    // eBay FR format: "200,00 EUR" ou "12,50 EUR" (virgule décimale, pas de symbole €)
    for (const item of extracted.items) {
      if (!item.title || item.title.length < 5) continue;
      if (/shop on ebay|annonce sponsoris/i.test(item.title)) continue;

      // Nettoyer le prix : "200,00 EUR" → supprimer "EUR"/"€"/"$"/"£" et espaces
      const priceClean = item.priceText.replace(/[A-Za-z€$£\s]/g, '').trim();
      // Format EU: virgule = décimale (200,00 → 200.00), point = milliers (1.200,00 → 1200.00)
      let priceNorm;
      if (/^\d{1,3}(\.\d{3})*(,\d{2})?$/.test(priceClean)) {
        // Format "1.234,56" ou "200,00"
        priceNorm = priceClean.replace(/\./g, '').replace(',', '.');
      } else if (/^\d{1,3}(,\d{3})*(\.\d{2})?$/.test(priceClean)) {
        // Format US "1,234.56"
        priceNorm = priceClean.replace(/,/g, '');
      } else {
        // Fallback: remplacer virgule par point
        priceNorm = priceClean.replace(',', '.');
      }
      const price = parseFloat(priceNorm);
      if (isNaN(price) || price <= 0) continue;

      rawResults.push({ title: item.title, price, date: item.date, link: item.link, img: item.img, condition: item.cond, condFull: item.condFull || '', offerAccepted: !!item.offerAccepted });
    }

    console.log(`🎭 Playwright HTML : ${rawResults.length} annonces brutes`);

    if (rawResults.length === 0) {
      // HTML de secours pour debug : relu seulement s'il n'y a aucun résultat (6 déc. 2026 : avant,
      // la page entière était analysée à chaque recherche, plusieurs secondes de blocage sur le Pi)
      const html = await page.content();
      const $ = cheerio.load(html);
      // Debug : compter les sélecteurs candidats pour diagnostiquer
      const sItemCount     = $('[class*="s-item"]').length;
      const liCount        = $('li[id^="item"]').length;
      const srpCount       = $('.srp-results li').length;
      const listingCount   = $('[data-view]').length;
      console.warn(`⚠️  0 résultats — debug sélecteurs: .s-item*=${sItemCount} li[id^=item]=${liCount} .srp-results li=${srpCount} [data-view]=${listingCount}`);
      // Log un extrait du HTML autour des résultats (chercher "s-item" ou "srp")
      const bodyHtml = $('body').html() || '';
      const srpIdx = bodyHtml.indexOf('srp-results');
      const sitemIdx = bodyHtml.indexOf('s-item');
      console.warn(`  Index "srp-results" dans body: ${srpIdx}, "s-item": ${sitemIdx}`);
      if (sitemIdx > 0) {
        console.warn('  Extrait autour de s-item:', bodyHtml.substring(Math.max(0, sitemIdx-50), sitemIdx+300));
      }

      // Tentative avec sélecteurs alternatifs eBay FR
      const altSelectors = [
        'li.s-item', 'div.s-item', '.srp-results .s-item',
        'li[class*="s-item"]', '[data-viewport] li',
        '.b-list__items_nofooter li', 'ul.b-list__items_nofooter > li',
      ];
      for (const sel of altSelectors) {
        const count = $(sel).length;
        if (count > 0) console.warn(`  Sélecteur alternatif "${sel}" → ${count} éléments`);
      }
    }

  } catch(e) {
    if (blocked && attempt < MAX_ATTEMPTS) {
      console.log(`  ⚠️  Tentative ${attempt} bloquée — nouvel essai dans un instant…`);
      await page.close().catch(() => {});
      await randDelay(2500, 4500);
      continue; // repart sur un nouvel onglet propre
    }
    await page.close().catch(() => {});
    throw e; // dernière tentative épuisée, ou erreur non liée à un blocage → on abandonne cette méthode
  }
  await page.close().catch(() => {});
  break; // tentative réussie (bloquée ou non) — pas besoin de retenter
  }

  // ── Filtres post-scrape ──────────────────────────────────────────────────────
  const { nameWords, numClean, matchesCard } = buildCardFilter(cardName, cardNumber);

  let filtered = rawResults.filter(item => matchesCard(item.title));

  // Fallback : nom seul si le numéro n'est pas dans les titres
  if (!filtered.length && numClean) {
    filtered = rawResults.filter(item => nameWords.every(w => item.title.toLowerCase().includes(w)));
    if (filtered.length) console.log(`  Playwright fallback nom seul : ${filtered.length}`);
  }

  // Filtre gradées / junk
  if (!graded) {
    filtered = filtered.filter(i => !isGraded(i.title, i.condition));
  } else {
    const gradedOnly = filtered.filter(i => isGraded(i.title, i.condition));
    if (gradedOnly.length > 0) filtered = gradedOnly;
  }
  filtered = filtered.filter(i => !isNonCardListing(i.title || '', cardNumber));

  // Filtre langue
  // Titre seul : l'état affiché par eBay.fr ("Occasion"…) est toujours en français et
  // faisait passer toutes les annonces pour françaises (bug constaté le 5 oct. 2026).
  filtered = filterByLang(filtered, cardLang, i => i.title, serieNamesEn);

  // Suppression des outliers (prix < p5 ou > p95) pour améliorer les stats
  if (filtered.length >= 8) {
    const prices = [...filtered].map(i => i.price).sort((a, b) => a - b);
    const p5  = prices[Math.floor(prices.length * 0.05)];
    const p95 = prices[Math.floor(prices.length * 0.95)];
    const before = filtered.length;
    filtered = filtered.filter(i => i.price >= p5 && i.price <= p95);
    if (filtered.length < before) console.log(`  Playwright outliers supprimés : ${before} → ${filtered.length} (p5=${p5} p95=${p95})`);
  }

  // Période choisie (30 j…) : eBay ne la filtre pas lui-même, les ventes plus
  // anciennes sont retirées ici (date illisible → gardée).
  if (daysBack && daysBack < 9999) {
    const minDate = Date.now() - daysBack * 86400000;
    const before = filtered.length;
    filtered = filtered.filter(i => { const at = parseSoldDate(i.date); return at == null || at >= minDate; });
    if (filtered.length < before) console.log(`  Playwright : ${before - filtered.length} vente(s) de plus de ${daysBack} j retirée(s)`);
  }

  // Page eBay triée par "terminées récemment" : on garde les plus récentes
  const results = filtered.slice(0, maxResults).map(item => ({
    ...item,
    currency,
    priceFormatted: `${currency}${item.price.toFixed(2)}`,
    country,
    source: 'playwright-sold',
    isSold: true,   // ✅ vente réussie confirmée (LH_Sold=1)
  }));

  console.log(`✅ Playwright : ${rawResults.length} bruts → ${filtered.length} filtrés → ${results.length} résultats`);
  return results;
}

// Finding API et Scrape échouent à 100% depuis le début (503 / 403, pas lié au
// blocage anti-bot de Playwright — probablement une dépréciation côté eBay).
// Elles n'ont jamais rapporté un seul résultat utile mais font quand même partir
// des requêtes à chaque recherche. Mises en suspens ici (pas supprimées — juste
// remettre à true pour les réactiver si jamais eBay les rétablit un jour).
const EBAY_FINDING_SCRAPE_ENABLED = false;

// ─── CACHE DES VENTES EBAY ────────────────────────────────────────────────────
// Une même recherche (mêmes paramètres) n'est pas renvoyée à eBay pendant 8 h :
// moins de visites = moins de blocages. Seules les vraies ventes (playwright-sold)
// sont gardées — un repli Browse API ne doit pas masquer les ventes pendant 8 h.
// Sauvegardé sur disque pour survivre à un redémarrage du serveur.
const EBAY_CACHE_TTL_MS = 8 * 60 * 60_000;
const EBAY_CACHE_FILE = path.join(__dirname, 'ebay-cache.json');
const _ebayCache = new Map(); // key -> { at, data }
try {
  for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(EBAY_CACHE_FILE, 'utf8')))) {
    if (Date.now() - v.at < EBAY_CACHE_TTL_MS) _ebayCache.set(k, v);
  }
} catch {}
function saveEbayCache() {
  for (const [k, v] of _ebayCache) if (Date.now() - v.at >= EBAY_CACHE_TTL_MS) _ebayCache.delete(k);
  try { fs.writeFileSync(EBAY_CACHE_FILE, JSON.stringify(Object.fromEntries(_ebayCache))); }
  catch (e) { console.error('Cache eBay non sauvegardé:', e.message); }
}

// ─── FILE D'ATTENTE EBAY ──────────────────────────────────────────────────────
// Une seule visite eBay à la fois, tous déclencheurs confondus (Analyse, Suivi,
// Planifier, Rapport auto), avec un écart minimum entre deux visites :
// tiré au hasard : 30-60 s pour les analyses automatiques, 15-30 s pour une Analyse lancée à la main
// (qui passe devant les automatiques pour rester sous le timeout de 90 s).
const EBAY_GAP_AUTO_MS = [30_000, 60_000];
const EBAY_GAP_MANUAL_MS = [15_000, 30_000];
let _ebayBusy = false, _ebayLastEnd = 0, _ebayTimer = null;
const _randGap = ([min, max]) => min + Math.random() * (max - min);
let _ebayAutoGap = _randGap(EBAY_GAP_AUTO_MS), _ebayManualGap = _randGap(EBAY_GAP_MANUAL_MS);
const _ebayWaiters = []; // { manual, resolve }
function _ebayPump() {
  if (_ebayBusy || _ebayTimer || !_ebayWaiters.length) return;
  const idx = Math.max(0, _ebayWaiters.findIndex(w => w.manual));
  const gap = _ebayWaiters[idx].manual ? _ebayManualGap : _ebayAutoGap;
  const wait = _ebayLastEnd + gap - Date.now();
  if (wait > 0) { _ebayTimer = setTimeout(() => { _ebayTimer = null; _ebayPump(); }, wait); return; }
  const [w] = _ebayWaiters.splice(idx, 1);
  _ebayBusy = true;
  w.resolve();
}
function ebayAcquire(manual) {
  return new Promise(resolve => { _ebayWaiters.push({ manual, resolve }); _ebayPump(); });
}
function ebayRelease() {
  _ebayBusy = false;
  _ebayLastEnd = Date.now();
  _ebayAutoGap = _randGap(EBAY_GAP_AUTO_MS);
  _ebayManualGap = _randGap(EBAY_GAP_MANUAL_MS);
  _ebayPump();
}

// Après un blocage eBay, on ne réessaie pas : pause d'une heure sur Puppeteer.
const EBAY_BLOCK_PAUSE_MS = 60 * 60_000;

// État eBay affiché sur le site (bandeau admin) : dernière réussite / dernier blocage.
// "Se connecter" dans le titre = session eBay expirée ; "Error Page" = eBay refuse,
// souvent aussi une session expirée (constaté le 5 oct. 2026).
const _ebayStatus = { lastOkAt: null, lastBlockAt: null, lastBlockTitle: '' };
app.get('/api/ebay-status', requireAdmin, (req, res) => {
  const cb = _cbFails.get('playwright');
  const paused = !!(cb && cb.resetAt > Date.now());
  // Bandeau seulement pendant la pause d'1 h : après, la prochaine recherche retente
  // (sur le Raspberry Pi, eBay refuse le navigateur : sinon le bandeau ne partait jamais)
  const blocked = paused && _ebayStatus.lastBlockAt && (!_ebayStatus.lastOkAt || _ebayStatus.lastBlockAt > _ebayStatus.lastOkAt);
  res.json({
    state: !blocked ? (_ebayStatus.lastOkAt ? 'ok' : 'unknown')
      : (/se connecter|sign in|connexion/i.test(_ebayStatus.lastBlockTitle) ? 'session' : 'blocked'),
    lastOkAt: _ebayStatus.lastOkAt, lastBlockAt: _ebayStatus.lastBlockAt,
    pausedUntil: cb && cb.resetAt > Date.now() ? cb.resetAt : null,
  });
});

// ─── RECHERCHE PRINCIPALE ─────────────────────────────────────────────────────
// Point d'entrée : cache 8 h, puis recherche réelle (_searchEbaySources).
// manual=true pour une Analyse lancée à la main (priorité dans la file).
async function searchEbay({ manual=false, ...opts }) {
  const { cardName, cardNumber='', country='FR', maxResults=20, daysBack=30, graded=false, gradedOnly=false, cardLang='', condition='', priceMin=null, priceMax=null, sortOrder='price', serieNamesEn=[] } = opts;
  const key = JSON.stringify([String(cardName).toLowerCase().trim(), cardNumber, country, maxResults, daysBack, !!graded, !!gradedOnly, cardLang, condition, priceMin, priceMax, sortOrder, serieNamesEn]);
  const hit = _ebayCache.get(key);
  if (hit && Date.now() - hit.at < EBAY_CACHE_TTL_MS) {
    console.log(`💾 Cache eBay : "${cardName}" (${Math.round((Date.now() - hit.at) / 60000)} min)`);
    return { ...hit.data, cached: true, cachedAt: new Date(hit.at).toISOString() };
  }
  const data = await _searchEbaySources({ ...opts, manual });
  if (data.success && data.method === 'playwright-sold' && data.results?.length) {
    _ebayCache.set(key, { at: Date.now(), data });
    saveEbayCache();
  }
  return data;
}

// Uniquement ventes réussies (sold) : Playwright → Finding API → Scrape.
// Browse API (annonces actives) volontairement exclu.
async function _searchEbaySources({ probe=null, cardName, cardNumber='', country='FR', maxResults=20, daysBack=30, graded=false, gradedOnly=false, cardLang='', condition='', priceMin=null, priceMax=null, sortOrder='price', serieNamesEn=[], manual=false }) {

  const enName = translateCardName(cardName);
  const nameIsFR = enName.toLowerCase() !== cardName.toLowerCase();
  const effectiveLang = nameIsFR ? 'FR' : cardLang;
  const queries = nameIsFR ? [cardName, enName] : [cardName];
  const q = [cardName, queryNumber(cardNumber)].filter(Boolean).join(' ');

  const abort = new AbortController();
  const { signal } = abort;

  // ── Étape 1 : Playwright SEUL en premier ────────────────────────────────────
  // Finding/Scrape échouent quasi systématiquement en ce moment (403/418) —
  // les lancer en même temps que Playwright ne fait qu'ajouter une rafale de
  // requêtes simultanées depuis la même IP, ce qui peut aggraver la détection
  // anti-bot sur Playwright aussi. On le tente donc seul, proprement, d'abord.
  if (!cbShouldSkip('playwright') && await checkPlaywright()) {
    await ebayAcquire(manual);
    try {
      // Re-vérifié après l'attente : une autre recherche a pu être bloquée entre-temps
      if (cbShouldSkip('playwright')) throw new Error('pause après blocage eBay');
      const results = await searchEbayPlaywright({ cardName: queries[0], cardNumber, country, maxResults, daysBack, graded, cardLang: effectiveLang, priceMin, priceMax, serieNamesEn });
      if (probe) probe.pwAnswered = true; // la page des ventes a répondu (même avec 0 vente)
      if (results.length > 0) {
        cbRecord('playwright', true);
        _ebayStatus.lastOkAt = Date.now();
        console.log(`✅ Source: playwright-sold (${results.length} ventes réelles)`);
        return { success: true, results, query: [queries[0], cardNumber].filter(Boolean).join(' '), method: 'playwright-sold' };
      }
    } catch (err) {
      console.log(`⚠️  Playwright échoué: ${err.message}`);
      if (/bloqu/i.test(err.message)) {
        _ebayStatus.lastBlockAt = Date.now();
        _ebayStatus.lastBlockTitle = (err.message.match(/title="([^"]*)"/) || [])[1] || '';
        cbRecord('playwright', false, EBAY_BLOCK_PAUSE_MS);
        console.log(`⏸️  eBay a bloqué — pause Puppeteer d'1 h (jusqu'à ${new Date(Date.now() + EBAY_BLOCK_PAUSE_MS).toLocaleTimeString('fr-FR')})`);
      }
      // Ne PAS réinitialiser _browser ici : une recherche bloquée par eBay ne veut
      // pas dire que le navigateur lui-même est cassé — getBrowser() détecte et
      // referme proprement une instance vraiment morte via son propre health-check.
    } finally {
      ebayRelease();
    }
  } else if (cbShouldSkip('playwright')) {
    console.log(`⏭️  Playwright skippé (circuit breaker)`);
  }

  // ── Étape 2 : Finding API + Scrape en repli, en parallèle ──────────────────
  const tasks = [];

  if (!EBAY_FINDING_SCRAPE_ENABLED) {
    console.log(`⏭️  Finding API + Scrape en suspens (échec systématique, inutile de retenter)`);
  } else {
    if (EBAY_CLIENT_ID && !cbShouldSkip('finding')) {
      for (const qName of queries) {
        tasks.push(
          searchEbayFinding({ cardName: qName, cardNumber, country, maxResults, daysBack, graded, cardLang: effectiveLang, signal, serieNamesEn })
            .then(results => results.length > 0 ? { results, query: [qName, cardNumber].filter(Boolean).join(' '), method: 'finding' } : null)
            .catch(err => { if (!signal.aborted) console.log(`⚠️  Finding API échouée pour "${qName}": ${err.message}`); return null; })
        );
      }
    } else if (cbShouldSkip('finding')) {
      console.log(`⏭️  Finding API skippée (circuit breaker)`);
    }

    if (!cbShouldSkip('scrape')) {
      for (const qName of queries) {
        tasks.push(
          searchEbayScrape({ cardName: qName, cardNumber, country, maxResults, daysBack, graded, cardLang: effectiveLang, signal, serieNamesEn })
            .then(results => results.length > 0 ? { results, query: [qName, cardNumber].filter(Boolean).join(' '), method: 'scrape' } : null)
            .catch(err => { if (!signal.aborted) console.log(`⚠️  Scrape échoué pour "${qName}": ${err.message}`); return null; })
        );
      }
    } else {
      console.log(`⏭️  Scrape skippé (circuit breaker)`);
    }
  }

  const winner = tasks.length === 0 ? null : await new Promise(resolve => {
    let done = 0;
    for (const t of tasks) {
      t.then(r => {
        if (r) { abort.abort(); resolve(r); }
        else if (++done === tasks.length) resolve(null);
      });
    }
  });

  if (winner) {
    const method = winner.method;
    if (method === 'finding') cbRecord('finding', true);
    else if (method === 'scrape') cbRecord('scrape', true);
    console.log(`✅ Source: ${method} (${winner.results.length} ventes réelles)`);
    return { success: true, ...winner };
  }

  // Enregistrer les échecs dans le circuit breaker
  cbRecord('finding', false);
  cbRecord('scrape', false);

  // ── Fallback : Browse API (annonces actives) ───────────────────────────────
  for (const qName of queries) {
    try {
      const r = await searchEbayBrowse({ cardName: qName, cardNumber, country, maxResults, graded, gradedOnly, cardLang: effectiveLang, condition, priceMin, priceMax, sortOrder, serieNamesEn });
      if (r.results.length > 0) {
        cbRecord('browse', true);
        console.log(`✅ Source: Browse API "${qName}" (${r.results.length} résultats)`);
        return { success: true, results: r.results, query: [qName, cardNumber].filter(Boolean).join(' '), method: 'browse' };
      }
    } catch (err) {
      cbRecord('browse', false);
      console.log(`⚠️  Browse API échouée pour "${qName}": ${err.message}`);
    }
  }

  return { success: false, results: [], query: q, method: 'none', error: 'Aucun résultat trouvé' };
}

// ─── EBAY BROWSER PROXY ───────────────────────────────────────────────────────
// Plus appelé par le site depuis le 5 oct. 2026 (contournait file/cache/pause eBay) — admin seulement.
app.post('/api/ebay-proxy', requireAdmin, rateLimit, async (req, res) => {
  const { url, cookies, userAgent, currency, country, maxResults } = req.body;
  if (!url || !/^https:\/\/www\.ebay\.(fr|com|de|co\.uk|it|es|ca|com\.au)\//.test(url)) {
    return res.status(400).json({ error: 'URL eBay invalide' });
  }
  try {
    const response = await axios.get(url, {
      timeout: 20000,
      headers: {
        'User-Agent': userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        'Cookie': cookies || '',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'fr-FR,fr;q=0.9,en-US;q=0.8',
        'Accept-Encoding': 'gzip, deflate, br',
        'Referer': `https://www.ebay.fr/`,
        'Upgrade-Insecure-Requests': '1',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'same-origin',
        'Sec-Fetch-User': '?1',
        'Cache-Control': 'no-cache',
      },
      maxRedirects: 3,
    });

    const cur = currency || '€';
    const ctry = country || 'FR';
    const max = parseInt(maxResults) || 50;
    const $ = cheerio.load(response.data);
    const results = [];

    // Détection blocage
    if (response.data.includes('captcha') || response.data.includes('robot') || response.data.includes('blocked')) {
      return res.json({ success: false, results: [], reason: 'blocked' });
    }

    $('.s-item').each((i, el) => {
      if (results.length >= max) return false;
      const title = $(el).find('.s-item__title').text().trim();
      if (!title || title === 'Shop on eBay') return;
      const priceText = $(el).find('.s-item__price').first().text().trim();
      // Gérer séparateur de milliers (1,200.00) et décimal virgule (1.200,00)
      const price = parseFloat(priceText.replace(/[^0-9.,]/g, '').replace(/,(?=\d{3}([.,]|$))/g, '').replace(',', '.'));
      if (isNaN(price) || price <= 0) return;
      const date = $(el).find('.s-item__ended-date,.s-item__listingDate,.s-item__caption--signal,.POSITIVE').text().trim();
      const link = $(el).find('a.s-item__link').attr('href') || '';
      const img = $(el).find('.s-item__image-img').attr('src') || $(el).find('.s-item__image-img').attr('data-src') || '';
      const cond = $(el).find('.SECONDARY_INFO').text().trim();
      results.push({ title, price, currency: cur, priceFormatted: `${cur}${price.toFixed(2)}`, date, link, img, condition: cond, country: ctry });
    });

    console.log(`✅ eBay Proxy (cookies) : ${results.length} résultats`);
    res.json({ success: true, results });
  } catch (err) {
    console.log(`⚠️  eBay Proxy échoué : ${err.response?.status || err.message}`);
    res.json({ success: false, results: [], error: publicError(err), status: err.response?.status });
  }
});

// ─── SUIVI AUTOMATIQUE DE CARTES (admin) ─────────────────────────────────────
const TRACKING_FILE = path.join(__dirname, 'tracking.json');
function loadTracking() {
  try { return JSON.parse(fs.readFileSync(TRACKING_FILE, 'utf8')); } catch { return []; }
}
function saveTracking(items) {
  fs.writeFileSync(TRACKING_FILE, JSON.stringify(items, null, 2));
}
// Cloisonnement par compte — un item sans userId (créé avant ce correctif) reste
// visible/modifiable par n'importe quel admin, comme le fait déjà /api/tasks ;
// un item avec userId n'est accessible qu'à son propriétaire.
function ownsTrackingItem(item, req) {
  return !!item && (!item.userId || item.userId === req.session.userId);
}
const TRACKING_BATCH_MAX = 500;
// 22 nov. 2026 : la variante fait partie de la clé (Noctali 10/90 Normale ET Reverse suivables)
const trackingVariant = item => VARIANT_CHOICES.includes(item?.variant) ? item.variant : 'Normale';
const trackingKey = (name, number, variant = 'Normale') =>
  `${normalizeForMatch(name || '')}|${String(number || '').trim().toLowerCase()}${variant && variant !== 'Normale' ? '|' + variant : ''}`;
const trackingLabel = item => `${item.cardName}${item.cardNumber ? ' ' + item.cardNumber : ''}${trackingVariant(item) !== 'Normale' ? ' (' + trackingVariant(item) + ')' : ''}`;
// Variante demandée pour une carte suivie : vérifiée sur TCGdex ; nonHolo = la carte existe en holo et non holo
async function trackingVariantFields(cardName, cardNumber, variant) {
  variant = VARIANT_CHOICES.includes(variant) ? variant : 'Normale';
  if (!cardNumber) return { variant, nonHolo: false };
  const { known, nonHolo } = await coteOptsFor(cardName, cardNumber);
  if (variant !== 'Normale' && known.length && !known.includes(variant))
    return { error: `Cette carte n'existe pas en « ${variant} » (d'après TCGdex, elle existe en : ${known.join(', ')})` };
  return { variant, nonHolo };
}

// Cartes suivies avant le 22 nov. 2026 : on regarde une fois (TCGdex, une carte toutes les 3 s,
// 3 min après le démarrage) si elles existent en holo ET en non holo, pour séparer la cote « Non holo »
let _trackingVariantsBusy = false;
async function backfillTrackingNonHolo() {
  if (_trackingVariantsBusy) return;
  _trackingVariantsBusy = true;
  try {
  const todo = loadTracking().filter(i => i.nonHolo === undefined && i.cardNumber);
  let n = 0, missing = 0;
  for (const t of todo) {
    const { known, nonHolo } = await coteOptsFor(t.cardName, t.cardNumber);
    const items = loadTracking();
    const it = items.find(i => i.id === t.id);
    if (it && it.nonHolo === undefined && known.length) {
      it.nonHolo = nonHolo; if (nonHolo) n++;
      // Variante ajoutée en lot qui n'existe pas pour cette carte : signalée sur la carte suivie
      const v = trackingVariant(it);
      if (v !== 'Normale' && !known.includes(v)) { it.variantMissing = known; missing++; } else delete it.variantMissing;
      saveTracking(items);
    }
    await new Promise(r => setTimeout(r, 3000));
  }
  if (todo.length) console.log(`🃏 Suivi : variantes vérifiées pour ${todo.length} carte(s), ${n} existe(nt) en holo et non holo${missing ? `, ${missing} variante(s) inexistante(s)` : ''}`);
  } finally { _trackingVariantsBusy = false; }
}
setTimeout(() => backfillTrackingNonHolo().catch(e => console.error('variantes du suivi:', e.message)), 3 * 60000);

// ── VENTES DÉTECTÉES (onglet Veille, 20 oct. 2026) ──────────────────────────────
// Ventes et annonces suivies par le Pi (tracked_listings), paginées côté serveur
// (50 lignes) et indexées pour rester légères avec plus de 50 000 annonces.
db.run(`CREATE INDEX IF NOT EXISTS idx_tl_status_sold ON tracked_listings (status, sold_at)`, () => {});
db.run(`CREATE INDEX IF NOT EXISTS idx_tl_status_price ON tracked_listings (status, price)`, () => {});
db.run(`CREATE INDEX IF NOT EXISTS idx_tl_status_end ON tracked_listings (status, end_time)`, () => {});
db.run(`CREATE INDEX IF NOT EXISTS idx_tl_status_seen ON tracked_listings (status, last_seen)`, () => {});
// Rotation des achats immédiats eBay (checkNextEbaySale) : sans tri de 95 000 lignes à chaque lecture
db.run(`CREATE INDEX IF NOT EXISTS idx_tl_fixed_rotation ON tracked_listings (status, prio, COALESCE(checked_at, first_seen))
        WHERE source = 'ebay' AND end_time IS NULL`, () => {});
// Optimisation du 7 nov. 2026 (mesuré sur une copie de la base, mêmes lignes rendues) :
// - tri « récents » des Ventes détectées (ORDER BY first_seen) : 0,6-0,7 s → < 1 ms
// - fiche carte de l'onglet Cotes (/api/history-cards/listings) : index sur l'expression
//   EXACTE de sa clause WHERE (numéro sans total ni zéros, minuscules) : 110 ms → 13 ms
db.run(`CREATE INDEX IF NOT EXISTS idx_tl_status_first ON tracked_listings (status, first_seen)`, () => {});
db.run(`CREATE INDEX IF NOT EXISTS idx_tl_cardnum ON tracked_listings (lower(ltrim(trim(substr(card_number, 1, instr(card_number || '/', '/') - 1)), '0')))`, () => {});
const DETECTED_PAGE = 50;
// Carte → série (catalogue des séries), en cache 30 min
let _cardSetMap = { at: 0, map: new Map() };
async function cardSetName(name, number) {
  if (Date.now() - _cardSetMap.at > 30 * 60000) {
    const rows = await dbAll('SELECT card_key, set_name FROM auto_series_cards').catch(() => []);
    _cardSetMap = { at: Date.now(), map: new Map(rows.map(r => [r.card_key, r.set_name])) };
  }
  return _cardSetMap.map.get(`${normalizeForMatch(name)}|${String(number || '').toLowerCase()}`) || '';
}
function detectedFilters(q, source) {
  const where = [], params = [];
  if (source === 'ebay' || source === 'vinted') { where.push('source = ?'); params.push(source); }
  const text = String(q || '').trim().slice(0, 80);
  if (text) { where.push('(card_name LIKE ? OR title LIKE ? OR card_number LIKE ?)'); params.push(`%${text}%`, `%${text}%`, `${text}%`); }
  return { where, params };
}
async function detectedRows(rows) {
  const out = [];
  for (const r of rows) out.push({ ...r, serie: await cardSetName(r.card_name, r.card_number), variant: variantOf(r.title) });
  return out;
}
// 9 déc. 2026 : compter les ~260 000 annonces prenait jusqu'à 11 s sur le Pi (Accueil bloqué ~15 s).
// Chiffres gardés 10 min ; passé ce délai, l'ancien résultat est servi et le nouveau compté en fond.
let _detStats = null, _detStatsPending = null;
function refreshDetectedStats() {
  if (!_detStatsPending) _detStatsPending = computeDetectedStats().then(r => { _detStats = { at: Date.now(), r }; })
    .finally(() => { _detStatsPending = null; });
  return _detStatsPending;
}
app.get('/api/detected/stats', requireAdmin, async (req, res) => {
  try {
    if (!_detStats) await refreshDetectedStats();
    else if (Date.now() - _detStats.at > 10 * 60_000) refreshDetectedStats().catch(() => {});
    res.json({ success: true, ..._detStats.r });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
async function computeDetectedStats() {
  {
    const now = Date.now(), day = new Date(); day.setHours(0, 0, 0, 0);
    const r = await dbBgGet(`SELECT
        (SELECT COUNT(*) FROM tracked_listings WHERE status = 'sold' AND sold_at >= ?) AS salesToday,
        (SELECT COUNT(*) FROM tracked_listings WHERE status = 'sold' AND sold_at >= ?) AS salesWeek,
        (SELECT COUNT(*) FROM tracked_listings WHERE status = 'rejected' AND sold_at >= ?) AS rejectedWeek,
        (SELECT COUNT(*) FROM tracked_listings WHERE status = 'active') AS active,
        (SELECT COUNT(*) FROM tracked_listings WHERE status = 'active' AND end_time IS NOT NULL) AS auctions`,
      [day.getTime(), now - 7 * 86400000, now - 7 * 86400000]);
    return r;
  }
}
app.get('/api/detected/sales', requireAdmin, async (req, res) => {
  try {
    const page = Math.max(0, parseInt(req.query.page) || 0);
    const { where, params } = detectedFilters(req.query.q, req.query.source);
    const st = req.query.status === 'sold' ? ["status = 'sold'"] : req.query.status === 'rejected' ? ["status = 'rejected'"] : ["status IN ('sold','rejected')"];
    const w = 'WHERE ' + [...st, ...where].join(' AND ');
    const total = (await dbGet(`SELECT COUNT(*) AS n FROM tracked_listings ${w}`, params)).n;
    const rows = await dbAll(`SELECT id, source, card_name, card_number, title, price, url, image, status, reject_reason, sold_at, condition, end_time, manual
                              FROM tracked_listings ${w} ORDER BY sold_at DESC LIMIT ? OFFSET ?`, [...params, DETECTED_PAGE, page * DETECTED_PAGE]);
    res.json({ success: true, total, page, pageSize: DETECTED_PAGE, rows: await detectedRows(rows) });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// Inclure à la main une vente écartée (ou annuler cette inclusion). La décision manuelle
// l'emporte sur les contrôles (photo, langue, prix aberrant) et reste après redémarrage.
const detSaleSource = row => row.source === 'vinted' ? 'vinted' : row.end_time ? 'ebay-enchere' : 'ebay-achat';
app.post('/api/detected/:id/include', requireAdmin, async (req, res) => {
  try {
    const row = await dbGet('SELECT * FROM tracked_listings WHERE id = ?', [parseInt(req.params.id, 10)]);
    if (!row || row.status !== 'rejected') return res.json({ success: false, error: 'Vente introuvable ou déjà retenue' });
    await dbRun("UPDATE tracked_listings SET status = 'sold', manual = 1 WHERE id = ?", [row.id]);
    await dbRun(`INSERT OR IGNORE INTO sold_items (card_name, card_number, title, price, currency, sold_date, link, img, condition, country, source, manual)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,1)`,
      [row.card_name, row.card_number || '', row.title || '', row.price, row.currency || '€', ddmmyyyy(row.sold_at || Date.now()), row.url, row.image || '', row.condition || '', 'FR', detSaleSource(row)]);
    await dbRun('UPDATE sold_items SET manual = 1, excluded = 0 WHERE (link = ? OR link GLOB ?) AND card_name = ?', [row.url, row.url + '#v*', row.card_name]);
    invalidatePricesCache(row.card_number || '');
    console.log(`✋ Vente incluse à la main : "${row.card_name}" ${Number(row.price).toFixed(2)} € (écartée pour : ${row.reject_reason || '?'})`);
    res.json({ success: true });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// Écarter à la main une vente retenue (manual = 2), ou annuler cet écart
app.post('/api/detected/:id/exclude', requireAdmin, async (req, res) => {
  try {
    const row = await dbGet('SELECT * FROM tracked_listings WHERE id = ?', [parseInt(req.params.id, 10)]);
    if (!row || row.status !== 'sold') return res.json({ success: false, error: 'Vente introuvable ou déjà écartée' });
    await dbRun("UPDATE tracked_listings SET status = 'rejected', manual = 2, reject_reason = COALESCE(reject_reason, 'écartée à la main') WHERE id = ?", [row.id]);
    await dbRun('UPDATE sold_items SET excluded = 1, manual = 0 WHERE (link = ? OR link GLOB ?) AND card_name = ?', [row.url, row.url + '#v*', row.card_name]);
    invalidatePricesCache(row.card_number || '');
    console.log(`✋ Vente écartée à la main : "${row.card_name}" ${Number(row.price).toFixed(2)} €`);
    res.json({ success: true });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.post('/api/detected/:id/unexclude', requireAdmin, async (req, res) => {
  try {
    const row = await dbGet('SELECT * FROM tracked_listings WHERE id = ?', [parseInt(req.params.id, 10)]);
    if (!row || row.manual !== 2) return res.json({ success: false, error: 'Cette vente n\'a pas été écartée à la main' });
    await dbRun("UPDATE tracked_listings SET status = 'sold', manual = 0, reject_reason = NULL WHERE id = ?", [row.id]);
    await dbRun('UPDATE sold_items SET excluded = 0 WHERE (link = ? OR link GLOB ?) AND card_name = ?', [row.url, row.url + '#v*', row.card_name]);
    invalidatePricesCache(row.card_number || '');
    res.json({ success: true });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.post('/api/detected/:id/uninclude', requireAdmin, async (req, res) => {
  try {
    const row = await dbGet('SELECT * FROM tracked_listings WHERE id = ?', [parseInt(req.params.id, 10)]);
    if (!row || !row.manual) return res.json({ success: false, error: 'Cette vente n\'a pas été incluse à la main' });
    await dbRun("UPDATE tracked_listings SET status = 'rejected', manual = 0 WHERE id = ?", [row.id]);
    await dbRun('DELETE FROM sold_items WHERE (link = ? OR link GLOB ?) AND card_name = ? AND manual = 1', [row.url, row.url + '#v*', row.card_name]);
    invalidatePricesCache(row.card_number || '');
    console.log(`↩️ Inclusion manuelle annulée : "${row.card_name}" ${Number(row.price).toFixed(2)} €`);
    res.json({ success: true });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.get('/api/detected/listings', requireAdmin, async (req, res) => {
  try {
    const page = Math.max(0, parseInt(req.query.page) || 0);
    const { where, params } = detectedFilters(req.query.q, req.query.source);
    if (req.query.type === 'auction') where.push('end_time IS NOT NULL');
    if (req.query.type === 'fixed') where.push('end_time IS NULL');
    const order = { price_desc: 'price DESC', price_asc: 'price ASC', end_asc: 'end_time IS NULL, end_time ASC', recent: 'first_seen DESC' }[req.query.sort] || 'first_seen DESC';
    const w = 'WHERE ' + ["status = 'active'", ...where].join(' AND ');
    const total = (await dbGet(`SELECT COUNT(*) AS n FROM tracked_listings ${w}`, params)).n;
    const rows = await dbAll(`SELECT id, source, card_name, card_number, title, price, url, image, bid_count, end_time, first_seen, checked_at, prio
                              FROM tracked_listings ${w} ORDER BY ${order} LIMIT ? OFFSET ?`, [...params, DETECTED_PAGE, page * DETECTED_PAGE]);
    res.json({ success: true, total, page, pageSize: DETECTED_PAGE, rows: await detectedRows(rows) });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});

// Quota eBay du jour (affiché dans l'onglet Suivi)
app.get('/api/ebay-quota', requireAdmin, (req, res) => {
  res.json({ success: true, callsToday: ebayApiCallsToday(), cap: EBAY_API_DAILY_CAP });
});

// Ajout de plusieurs cartes d'un coup (catalogue « tout le set », liste collée).
// Heure automatique par défaut ; les cartes déjà suivies sont ignorées.
app.post('/api/tracking/batch', requireAdmin, async (req, res) => {
  const { cards, freq, weekday, country, cardLang, autoTime, hour, minute } = req.body || {};
  if (!Array.isArray(cards) || !cards.length) return res.json({ success: false, error: 'Aucune carte' });
  if (cards.length > TRACKING_BATCH_MAX) return res.json({ success: false, error: `${TRACKING_BATCH_MAX} cartes maximum par ajout` });
  const items = loadTracking();
  const existing = new Set(items.filter(i => ownsTrackingItem(i, req)).map(i => trackingKey(i.cardName, i.cardNumber, trackingVariant(i))));
  // Variante pour tout le lot, ou par carte (« Noctali 10/90 reverse » dans une liste collée) ;
  // vérifiée ensuite sur TCGdex, une carte toutes les 3 s (backfillTrackingNonHolo)
  const lotVariant = VARIANT_CHOICES.includes(req.body.variant) ? req.body.variant : 'Normale';
  const baseId = Date.now();
  let added = 0, skipped = 0;
  for (const c of cards) {
    const cardName = String(c?.cardName || '').trim().slice(0, 120);
    const cardNumber = String(c?.cardNumber || '').trim().slice(0, 30);
    if (!cardName) { skipped++; continue; }
    const variant = VARIANT_CHOICES.includes(c?.variant) ? c.variant : lotVariant;
    const key = trackingKey(cardName, cardNumber, variant);
    if (existing.has(key)) { skipped++; continue; }
    existing.add(key);
    items.push({
      id: baseId + added, userId: req.session.userId, cardName, cardNumber, variant,
      freq: freq === 'weekly' ? 'weekly' : 'daily', weekday: parseInt(weekday) || 1,
      autoTime: autoTime !== false, hour: Number.isInteger(hour) ? hour : 9, minute: Number.isInteger(minute) ? minute : 0,
      country: country || 'FR', cardLang: cardLang ?? 'FR', graded: false, gradedOnly: false,
      condition: '', sortOrder: 'date_desc', priceMin: null, priceMax: null, channelId: null,
      createdAt: new Date().toISOString(), lastRun: null,
    });
    added++;
  }
  saveTracking(items);
  if (added) setTimeout(() => backfillTrackingNonHolo().catch(e => console.error('variantes du suivi:', e.message)), 5000);
  res.json({ success: true, added, skipped });
});

// Modification / suppression de plusieurs suivis d'un coup
app.post('/api/tracking/bulk', requireAdmin, (req, res) => {
  const { ids, action, changes } = req.body || {};
  if (!Array.isArray(ids) || !ids.length) return res.json({ success: false, error: 'Aucune carte sélectionnée' });
  const idSet = new Set(ids.map(Number));
  const items = loadTracking();
  const mine = i => idSet.has(i.id) && ownsTrackingItem(i, req);
  let count = 0;
  if (action === 'delete') {
    const kept = items.filter(i => { if (mine(i)) { count++; return false; } return true; });
    saveTracking(kept);
    return res.json({ success: true, count });
  }
  if (action !== 'update' || !changes || typeof changes !== 'object') return res.json({ success: false, error: 'Action inconnue' });
  const patch = {};
  if (changes.freq === 'daily' || changes.freq === 'weekly') patch.freq = changes.freq;
  if ('enabled' in changes) patch.enabled = !!changes.enabled;
  if (changes.autoTime === true) patch.autoTime = true;
  for (const i of items) if (mine(i)) { Object.assign(i, patch); count++; }
  saveTracking(items);
  res.json({ success: true, count });
});

// Renvoie chaque item avec ses dernières stats déjà jointes (lastStats) — évite
// au front de faire une requête d'historique par carte à chaque rechargement
// (N+1, sensible dès une dizaine de cartes suivies).
app.get('/api/tracking', requireAdmin, async (req, res) => {
  const items = loadTracking().filter(i => ownsTrackingItem(i, req));
  if (!items.length) return res.json(items);
  try {
    const ids = items.map(i => i.id);
    const placeholders = ids.map(() => '?').join(',');
    const rows = await dbAll(
      `SELECT tr.task_id, tr.avg_price, tr.median, tr.min_price, tr.max_price, tr.count, tr.currency
       FROM task_results tr
       INNER JOIN (SELECT task_id, MAX(run_at) AS max_run_at FROM task_results WHERE task_id IN (${placeholders}) GROUP BY task_id) latest
         ON tr.task_id = latest.task_id AND tr.run_at = latest.max_run_at`,
      ids
    );
    const statsByTask = {};
    for (const r of rows) statsByTask[r.task_id] = r;
    const soldRows = await loadSoldRowsForCote().catch(() => []);
    const out = [];
    for (const i of items) {
      await yieldLoop();
      // Cote de la variante suivie ; graded = les autres segments (Normale compris) pour la ligne d'info
      const c = await getCote(i.cardName, i.cardNumber || '', soldRows, { nonHolo: !!i.nonHolo });
      const v = trackingVariant(i);
      const seg = coteSegment(c, v);
      // 5 déc. 2026 : pas de cote sur ventes pour la variante suivie → ordre de grandeur tiré des
      // annonces en ligne de CETTE variante (même coefficient vente/annonce que l'onglet Cotes)
      const indicative = seg?.estimate ? null
        : await variantIndicative({ card_name: i.cardName, card_number: i.cardNumber || '', nonHolo: !!i.nonHolo }, v);
      out.push({ ...i, variant: v, lastStats: statsByTask[i.id] || null, indicative, cote: { ...seg, graded: { ...c.graded, Normale: c.raw } } });
    }
    res.json(out);
  } catch(e) {
    res.json(items); // en cas d'erreur SQL, retombe sur la liste sans stats plutôt que de planter
  }
});

// GET /api/tracking/:id/history → tous les runs historiques d'un item de suivi
app.get('/api/tracking/:id/history', requireAdmin, async (req, res) => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) return res.json([]);
  const item = loadTracking().find(i => i.id === id);
  if (!ownsTrackingItem(item, req)) return res.json([]);
  try {
    const rows = await dbAll(
      'SELECT id, run_at, avg_price, median, min_price, max_price, count, currency FROM task_results WHERE task_id = ? ORDER BY run_at DESC',
      [id]
    );
    res.json(rows);
  } catch(e) { res.json([]); }
});

app.post('/api/tracking', requireAdmin, async (req, res) => {
  const { cardName, cardNumber, freq, weekday, hour, minute, country, cardLang, graded, gradedOnly, condition, sortOrder, priceMin, priceMax, channelId } = req.body;
  if (!cardName) return res.json({ success: false, error: 'Nom de carte requis' });
  if (channelId && !(await isValidGuildChannel(channelId))) return res.json({ success: false, error: 'Salon Discord invalide' });
  const vf = await trackingVariantFields(String(cardName).trim(), String(cardNumber || '').trim(), req.body.variant);
  if (vf.error) return res.json({ success: false, error: vf.error });
  const items = loadTracking();
  // Une carte (dans une variante donnée) ne peut être ajoutée que si elle n'est pas déjà suivie
  const key = trackingKey(cardName, cardNumber, vf.variant);
  if (items.some(i => ownsTrackingItem(i, req) && trackingKey(i.cardName, i.cardNumber, trackingVariant(i)) === key))
    return res.json({ success: false, error: vf.variant === 'Normale' ? 'Cette carte est déjà suivie' : `Cette carte est déjà suivie en ${vf.variant}` });
  const item = {
    id: Date.now(), userId: req.session.userId, cardName: cardName.trim(), cardNumber: (cardNumber||'').trim(),
    variant: vf.variant, nonHolo: vf.nonHolo,
    freq: freq||'daily', weekday: weekday??1, hour: hour??9, minute: minute??0, country: country||'FR',
    autoTime: req.body.autoTime === true,
    // Mêmes filtres que la recherche classique — appliqués à chaque run automatique.
    cardLang: cardLang||'', graded: !!gradedOnly || !!graded, gradedOnly: !!gradedOnly,
    condition: condition||'', sortOrder: sortOrder||'price_asc', // même liste d'options que la recherche classique (validé côté searchEbay)
    // Prix limite (optionnel) — alerte Discord quand la moyenne d'un run passe
    // sous priceMin ou au-dessus de priceMax (voir runTrackedCard).
    priceMin: priceMin != null && priceMin !== '' ? parseFloat(priceMin) : null,
    priceMax: priceMax != null && priceMax !== '' ? parseFloat(priceMax) : null,
    channelId: channelId ? String(channelId).slice(0, 30) : null,
    createdAt: new Date().toISOString(), lastRun: null,
  };
  items.push(item);
  saveTracking(items);
  res.json({ success: true, item });
});

app.put('/api/tracking/:id', requireAdmin, async (req, res) => {
  const items = loadTracking();
  const idx = items.findIndex(i => i.id === parseInt(req.params.id));
  if (idx === -1 || !ownsTrackingItem(items[idx], req)) return res.json({ success: false, error: 'Entrée introuvable' });
  const body = { ...req.body };
  if (body.channelId && !(await isValidGuildChannel(body.channelId))) return res.json({ success: false, error: 'Salon Discord invalide' });
  if ('priceMin' in body) body.priceMin = body.priceMin != null && body.priceMin !== '' ? parseFloat(body.priceMin) : null;
  if ('priceMax' in body) body.priceMax = body.priceMax != null && body.priceMax !== '' ? parseFloat(body.priceMax) : null;
  delete body.nonHolo; delete body.variantMissing;
  // Nom, numéro ou variante modifiés : variante revérifiée (TCGdex) et doublon refusé
  const next = { ...items[idx], ...body };
  if ('variant' in body || 'cardName' in body || 'cardNumber' in body) {
    const vf = await trackingVariantFields(String(next.cardName || '').trim(), String(next.cardNumber || '').trim(), next.variant);
    if (vf.error) return res.json({ success: false, error: vf.error });
    body.variant = vf.variant; body.nonHolo = vf.nonHolo; body.variantMissing = undefined;
    const key = trackingKey(next.cardName, next.cardNumber, vf.variant);
    if (items.some((i, j) => j !== idx && ownsTrackingItem(i, req) && trackingKey(i.cardName, i.cardNumber, trackingVariant(i)) === key))
      return res.json({ success: false, error: 'Cette carte est déjà suivie dans cette variante' });
  }
  items[idx] = { ...items[idx], ...body, id: items[idx].id, userId: items[idx].userId, createdAt: items[idx].createdAt };
  saveTracking(items);
  res.json({ success: true });
});

app.delete('/api/tracking/:id', requireAdmin, (req, res) => {
  const items = loadTracking();
  const target = items.find(i => i.id === parseInt(req.params.id));
  if (!ownsTrackingItem(target, req)) return res.json({ success: false, error: 'Entrée introuvable' });
  const filtered = items.filter(i => i.id !== target.id);
  saveTracking(filtered);
  res.json({ success: true });
});

// ─── TÂCHES PLANIFIÉES ───────────────────────────────────────────────────────
const TASKS_FILE = path.join(__dirname, 'tasks.json');

function loadTasksFromDisk() {
  try { return JSON.parse(fs.readFileSync(TASKS_FILE, 'utf8')); } catch { return []; }
}
function saveTasksToDisk(tasks) {
  fs.writeFileSync(TASKS_FILE, JSON.stringify(tasks, null, 2));
}

// GET /api/tasks → tableau brut (le front fait directement .json())
app.get('/api/tasks', requireAuth, (req, res) => {
  const userId = req.session.userId;
  const role   = req.session.role;
  const all    = loadTasksFromDisk();
  // Admin voit ses tâches + les tâches sans userId (créées avant le système d'auth)
  res.json(role === 'admin'
    ? all.filter(t => t.userId === userId || !t.userId)
    : all.filter(t => t.userId === userId));
});

// GET /api/tasks/user/:id → tâches d'un user (admin seulement)
app.get('/api/tasks/user/:id', requireAdmin, (req, res) => {
  const userId = parseInt(req.params.id);
  res.json(loadTasksFromDisk().filter(t => t.userId === userId));
});

// POST /api/tasks → créer
app.post('/api/tasks', requireAuth, (req, res) => {
  const role   = req.session.role;
  const userId = req.session.userId;
  const cards  = req.body.cards || [];
  if (!Array.isArray(cards) || cards.some(c => typeof c !== 'string' || c.length > 120)) return res.json({ success: false, error: 'Liste de cartes invalide' });
  const tasks  = loadTasksFromDisk();
  if (role !== 'admin') {
    if (cards.length > 5) return res.json({ success: false, error: 'Limite de 5 cartes par tâche' });
    const userTaskCount = tasks.filter(t => t.userId === userId).length;
    if (userTaskCount >= 3) return res.json({ success: false, error: 'Limite de 3 tâches planifiées atteinte' });
  }
  const task = { ...req.body, id: Date.now(), userId, enabled: true, lastRun: null, createdAt: new Date().toISOString() };
  // Discord réservé à l'admin — un user ne peut pas faire poster le bot
  if (role !== 'admin') { delete task.channelId; delete task.channelName; }
  tasks.push(task);
  saveTasksToDisk(tasks);
  res.json({ success: true, task });
});

// PUT /api/tasks/:id → modifier
app.put('/api/tasks/:id', requireAuth, (req, res) => {
  const tasks  = loadTasksFromDisk();
  const userId = req.session.userId;
  const role   = req.session.role;
  const idx    = tasks.findIndex(t => t.id === parseInt(req.params.id) && (role === 'admin' || t.userId === userId));
  if (idx === -1) return res.json({ success: false, error: 'Tâche introuvable' });
  const cards = req.body.cards || tasks[idx].cards || [];
  if (!Array.isArray(cards) || cards.some(c => typeof c !== 'string' || c.length > 120)) return res.json({ success: false, error: 'Liste de cartes invalide' });
  if (role !== 'admin' && cards.length > 5) return res.json({ success: false, error: 'Limite de 5 cartes par tâche' });
  if (role !== 'admin') { delete req.body.channelId; delete req.body.channelName; }
  tasks[idx] = { ...tasks[idx], ...req.body, id: tasks[idx].id, userId: tasks[idx].userId };
  saveTasksToDisk(tasks);
  res.json({ success: true, task: tasks[idx] });
});

// DELETE /api/tasks/:id → supprimer
app.delete('/api/tasks/:id', requireAuth, (req, res) => {
  let tasks    = loadTasksFromDisk();
  const userId = req.session.userId;
  const role   = req.session.role;
  const before = tasks.length;
  tasks = tasks.filter(t => !(t.id === parseInt(req.params.id) && (role === 'admin' || t.userId === userId)));
  if (tasks.length === before) return res.json({ success: false, error: 'Tâche introuvable' });
  saveTasksToDisk(tasks);
  res.json({ success: true });
});

// GET /api/tasks/:id/results → derniers résultats par carte
app.get('/api/tasks/:id/results', requireAuth, async (req, res) => {
  const taskId = parseInt(req.params.id);
  const userId = req.session.userId;
  const role   = req.session.role;
  const task   = loadTasksFromDisk().find(t => t.id === taskId && (role === 'admin' || t.userId === userId));
  if (!task) return res.status(403).json({ error: 'Tâche introuvable' });
  try {
    const rows = await dbAll(
      `SELECT tr.card_entry, tr.results_json, tr.avg_price, tr.median, tr.min_price, tr.max_price, tr.count, tr.currency, tr.run_at
       FROM task_results tr
       INNER JOIN (
         SELECT card_entry, MAX(run_at) AS max_run FROM task_results WHERE task_id = ? GROUP BY card_entry
       ) latest ON tr.card_entry = latest.card_entry AND tr.run_at = latest.max_run AND tr.task_id = ?
       ORDER BY tr.run_at DESC`,
      [taskId, taskId]
    );
    res.json(rows.map(r => ({ ...r, results: JSON.parse(r.results_json || '[]') })));
  } catch(e) { res.json([]); }
});

// POST /api/tasks/:id/run → exécuter manuellement
app.post('/api/tasks/:id/run', requireAuth, async (req, res) => {
  const tasks  = loadTasksFromDisk();
  const userId = req.session.userId;
  const role   = req.session.role;
  const task   = tasks.find(t => t.id === parseInt(req.params.id) && (role === 'admin' || t.userId === userId));
  if (!task) return res.json({ success: false, error: 'Tâche introuvable' });
  // Un compte non admin ne peut relancer une tâche qu'une fois par heure (recherches eBay)
  if (role !== 'admin' && task.lastRun && Date.now() - new Date(task.lastRun).getTime() < 60 * 60_000) {
    return res.json({ success: false, error: "Tâche déjà lancée il y a moins d'une heure" });
  }
  res.json({ success: true, queued: true });
  queueHeavyOp(() => runTaskCards(task));
});

async function runTaskCards(task) {
  for (const cardEntry of (task.cards || [])) {
    try {
      // Séparer "Méga Amphinobi ex 116/86" → name + number
      const numMatch = cardEntry.match(/^(.+?)\s+(\d+\/\d+|\d+)$/);
      const cardName   = numMatch ? numMatch[1].trim() : cardEntry;
      const cardNumber = numMatch ? numMatch[2] : '';
      const ebayData = await searchEbay({ cardName, cardNumber, country: task.country || 'FR', maxResults: task.maxResults || 20, daysBack: task.daysBack || 30, cardLang: task.cardLang || '' });
      // 0 résultat → rien à enregistrer (évite les lignes à €0 qui polluent l'historique).
      const stats = ebayData.results?.length ? computeStats(ebayData.results) : null;
      if (stats) {
        await dbRun(
          'INSERT INTO task_results (task_id, card_entry, results_json, avg_price, median, min_price, max_price, count, currency) VALUES (?,?,?,?,?,?,?,?,?)',
          [task.id, cardEntry, JSON.stringify(ebayData.results || []), stats.avg, stats.median, stats.min, stats.max, stats.count, stats.currency]
        ).catch(err => console.error('task_results save erreur:', err.message));
      }
      // 5 déc. 2026 : repli Browse API = annonces EN COURS, pas des ventes → jamais dans sold_items
      // (même garde-fou que le Suivi et les séries ; sinon le lien est pris et la vraie vente ignorée)
      const isRealSale = ebayData.method && ebayData.method !== 'browse';
      if (isRealSale && ebayData.results?.length) {
        await storeSoldItems(cardName, cardNumber, ebayData.results, ebayData.method || 'task');
        if (task.autoSave) {
          const stats = computeStats(ebayData.results);
          if (stats) await dbRun(
            'INSERT INTO analyses (card_name,card_number,serie,avg_price,median,min_price,max_price,count,currency,source,note) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            [cardName, cardNumber, '', stats.avg, stats.median, stats.min, stats.max, stats.count, stats.currency, ebayData.method||'task', '']
          ).catch(err => console.error('BDD autoSave erreur:', err.message));
        }
      }
      if (task.channelId && discordReady) {
        await sendDiscordBot(task.channelId, { cardName, ebayResults: ebayData.results || [], searchParams: { country: task.country || 'FR', daysBack: task.daysBack || 30 } });
      }
      await new Promise(r => setTimeout(r, 2000));
    } catch(err) { console.error(`Tâche "${task.label}" carte "${cardName}":`, err.message); }
  }
  // Mettre à jour lastRun
  const t2 = loadTasksFromDisk();
  const i = t2.findIndex(t => t.id === task.id);
  if (i !== -1) { t2[i].lastRun = new Date().toISOString(); saveTasksToDisk(t2); }
  console.log(`✅ Tâche "${task.label}" exécutée`);
}

// Scheduler tâches (vérifie chaque minute)
let _taskSchedulerTimer = null;
function startTaskScheduler() {
  if (_taskSchedulerTimer) clearInterval(_taskSchedulerTimer);
  _taskSchedulerTimer = setInterval(async () => {
    if (!discordReady) return;
    const now = new Date();
    const tasks = loadTasksFromDisk();
    for (const task of tasks) {
      if (!task.enabled) continue;
      if (now.getHours() !== task.hour || now.getMinutes() !== (task.minute ?? 0)) continue;
      if (task.freq === 'weekly' && now.getDay() !== (task.weekday ?? 1)) continue;
      // Éviter double déclenchement dans la même heure
      if (task.lastRun && new Date(task.lastRun) > new Date(now - 30 * 60000)) continue;
      console.log(`📅 Tâche auto "${task.label}" en cours…`);
      queueHeavyOp(() => runTaskCards(task));
    }
  }, 60000);
}
startTaskScheduler();

// File d'attente commune à Suivi ET Planifier : garantit qu'une seule analyse
// (avec ses pages Puppeteer) tourne à la fois, tous déclencheurs confondus
// (auto, manuel), pour éviter d'épuiser la mémoire et faire crasher le serveur.
let _heavyOpQueue = Promise.resolve();
function queueHeavyOp(fn) {
  const run = _heavyOpQueue.then(fn).catch(e => console.error('Erreur file d\'attente analyses:', e.message));
  _heavyOpQueue = run;
  return run;
}
function queueTrackedCardRun(item) {
  return queueHeavyOp(() => runTrackedCard(item));
}

// Alerte "prix limite" sur un Suivi — ne notifie qu'au franchissement du seuil
// (comparé au run précédent), pas à chaque run tant que le prix reste au-delà :
// sinon un suivi quotidien spammerait le salon Discord tous les jours.
async function checkTrackingPriceThreshold(item, stats) {
  const prevRow = await dbGet(
    'SELECT avg_price FROM task_results WHERE task_id = ? ORDER BY run_at DESC LIMIT 1 OFFSET 1',
    [item.id]
  ).catch(() => null);
  const prevAvg = prevRow?.avg_price;
  const belowNow = item.priceMin != null && stats.avg < item.priceMin;
  const aboveNow = item.priceMax != null && stats.avg > item.priceMax;
  const belowBefore = prevAvg != null && item.priceMin != null && prevAvg < item.priceMin;
  const aboveBefore = prevAvg != null && item.priceMax != null && prevAvg > item.priceMax;
  if (belowNow && !belowBefore) await sendTrackingThresholdAlert(item, stats, 'below');
  else if (aboveNow && !aboveBefore) await sendTrackingThresholdAlert(item, stats, 'above');
}

async function sendTrackingThresholdAlert(item, stats, direction) {
  if (!discordClient || !discordReady || !item.channelId) return;
  try {
    const channel = await discordClient.channels.fetch(item.channelId);
    if (!channel) return;
    const threshold = direction === 'below' ? item.priceMin : item.priceMax;
    const embed = new EmbedBuilder()
      .setTitle(direction === 'below' ? '📉 Prix passé sous le seuil' : '📈 Prix passé au-dessus du seuil')
      .setDescription(`**${trackingLabel(item)}**\nMoyenne actuelle : **${stats.currency}${stats.avg}** (seuil : ${stats.currency}${threshold})`)
      .setColor(direction === 'below' ? 0x50C878 : 0xFF6B35)
      .setTimestamp()
      .setFooter({ text: 'PokéBot • Suivi' });
    await channel.send({ embeds: [embed] });
  } catch(e) { console.error('sendTrackingThresholdAlert:', e.message); }
}

// Scheduler suivi automatique
async function runTrackedCard(item) {
  // Sauvegarder lastRun AVANT l'analyse pour éviter double-run si le serveur redémarre
  const items0 = loadTracking();
  const idx0 = items0.findIndex(i => i.id === item.id);
  if (idx0 !== -1) { items0[idx0].lastRun = new Date().toISOString(); saveTracking(items0); }

  try {
    // Mêmes filtres que la recherche classique (même whitelist sortOrder que /api/search).
    const ebayData = await searchEbay({
      cardName: item.cardName, cardNumber: item.cardNumber, country: item.country||'FR',
      maxResults: 30, daysBack: 30,
      cardLang: item.cardLang||'', graded: !!item.graded, gradedOnly: !!item.gradedOnly,
      condition: item.condition||'',
      sortOrder: ['price', 'price_desc', 'date', 'BestMatch', 'EndTimeSoonest'].includes(item.sortOrder) ? item.sortOrder : 'price',
    });
    // Browse API (repli quand Playwright est bloqué) ne donne que des annonces
    // ACTIVES, pas des ventes réussies — un prix demandé n'est pas un prix payé.
    // On ne compte que les vraies ventes dans le suivi, sinon les prix d'annonce
    // viendraient fausser l'historique/la tendance ; tant pis pour un jour vide.
    const isRealSale = ebayData.method && ebayData.method !== 'browse' && ebayData.results?.length;
    // 22 nov. 2026 : variante suivie (Reverse, Non holo…) : relevé calculé sur ses seules ventes ;
    // toutes les ventes trouvées restent enregistrées (elles servent à la cote de chaque variante)
    const variant = trackingVariant(item);
    const coteOpts = { nonHolo: !!item.nonHolo };
    const mineResults = isRealSale ? ebayData.results.filter(it => listingVariant(it.title, coteOpts) === variant) : [];
    if (isRealSale) {
      await storeSoldItems(item.cardName, item.cardNumber, ebayData.results, 'tracking');
      const statsA = computeStats(mineResults);
      if (statsA) await dbRun(
        'INSERT INTO analyses (card_name,card_number,serie,avg_price,median,min_price,max_price,count,currency,source,note) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [item.cardName, item.cardNumber, '', statsA.avg, statsA.median, statsA.min, statsA.max, statsA.count, statsA.currency, 'tracking', variant !== 'Normale' ? variant : '']
      ).catch(() => {});
    }
    // 0 résultat (blocage eBay, uniquement des annonces actives, carte introuvable
    // ce coup-ci...) → on ne sauvegarde pas de ligne d'historique à €0 : ça
    // polluait le graphique et la liste pour rien plutôt que de signaler un vrai run.
    let stats = mineResults.length ? computeStats(mineResults) : null;
    // 1er nov. 2026 (accord du user) : page eBay bloquée → on prend la cote calculée sur
    // les ventes déjà enregistrées par le Pi (même calcul que l'onglet Cotes, aucune requête).
    let fromCote = false;
    if (!stats && !item.graded && !item.gradedOnly) {
      const c = await getCote(item.cardName, item.cardNumber || '', null, coteOpts).catch(() => null);
      const e = c ? coteSegment(c, variant)?.estimate : null;
      if (e && e.count) {
        stats = { avg: e.median, median: e.median, min: e.min, max: e.max, count: e.count, currency: '€' };
        fromCote = true;
      }
    }
    if (stats) {
      await dbRun(
        'INSERT INTO task_results (task_id, card_entry, results_json, avg_price, median, min_price, max_price, count, currency) VALUES (?,?,?,?,?,?,?,?,?)',
        [item.id, trackingLabel(item), null, stats.avg, stats.median, stats.min, stats.max, stats.count, stats.currency]
      ).catch(() => {});
      if (item.channelId && (item.priceMin != null || item.priceMax != null)) {
        await checkTrackingPriceThreshold(item, stats).catch(e => console.error('checkTrackingPriceThreshold:', e.message));
      }
    }
    console.log(`✅ Suivi "${trackingLabel(item)}" exécuté${!stats ? ' (0 résultat, rien à enregistrer)' : fromCote ? ` (page eBay sans vente : cote des ventes enregistrées, ${stats.count} vente(s), médiane ${stats.median} €)` : ''}`);
  } catch(e) { console.error(`Suivi "${item.cardName}" erreur:`, e.message); }
}

setInterval(healthTask('suivi', async () => {
  const now = new Date();
  const toRun = loadTracking().filter(item => {
    if (item.enabled === false || item.autoTime) return false;
    if (now.getHours() !== item.hour || now.getMinutes() !== (item.minute ?? 0)) return false;
    if (item.freq === 'weekly' && now.getDay() !== (item.weekday ?? 1)) return false;
    if (item.lastRun && new Date(item.lastRun) > new Date(now - 30 * 60000)) return false;
    return true;
  });
  for (const item of toRun) {
    console.log(`📅 Suivi auto "${item.cardName}" en cours…`);
    await queueTrackedCardRun(item);
    await new Promise(r => setTimeout(r, 3000));
  }
}), 60000);

// ── SUIVI AUTOMATIQUE DES SÉRIES (20 oct. 2026, règles du user) ─────────────────
// Toutes les cartes de toutes les séries FR (catalogue TCGdex, hors Pocket), relevées
// selon l'âge de leur série : la dernière série sortie chaque jour (quel que soit son âge,
// jusqu'à la suivante), < 6 mois chaque semaine, < 1 an
// toutes les 2 semaines, au-delà chaque mois (21 oct. 2026 ; avant : 2, 3 et 4 mois pour les
// plus vieilles), + passage hebdomadaire des enchères. Une série change de palier toute seule en vieillissant.
// Palier 0 = la dernière série sortie (choisie à part, voir latestSeriesIds), puis les paliers d'âge
const SERIES_TIERS = [
  { maxDays: -1,       everyDays: 1,   label: 'Dernière série', freq: 'tous les jours' },
  { maxDays: 183,      everyDays: 7,   label: 'Moins de 6 mois', freq: 'toutes les semaines' },
  { maxDays: 365,      everyDays: 14,  label: 'Moins d\'1 an', freq: 'toutes les 2 semaines' },
  // 21 oct. 2026 (choix du user) : au-delà d'1 an, tout est parcouru chaque mois
  // (avant : 2, 3 et 4 mois pour les séries de 3-5, 5-10 et plus de 10 ans)
  { maxDays: Infinity, everyDays: 30,  label: 'Plus d\'1 an', freq: 'tous les mois' },
];
const SERIES_AUTO_FILE = path.join(__dirname, 'series-auto.json'); // { enabled, catalogAt }
const RELEVE_LIMIT_PER_DAY = 720; // une carte toutes les 2 min au plus, tous relevés automatiques confondus
function loadSeriesAuto() { try { return { enabled: true, ...JSON.parse(fs.readFileSync(SERIES_AUTO_FILE, 'utf8')) }; } catch { return { enabled: true, catalogAt: 0 }; } }
function saveSeriesAuto(o) { fs.writeFileSync(SERIES_AUTO_FILE, JSON.stringify(o, null, 2)); }

db.run(`CREATE TABLE IF NOT EXISTS auto_series_cards (
  card_key TEXT PRIMARY KEY, set_id TEXT, set_name TEXT, release_date TEXT,
  card_name TEXT NOT NULL, card_number TEXT DEFAULT '',
  last_run INTEGER, last_count INTEGER, last_median REAL
)`, () => { db.run(`CREATE INDEX IF NOT EXISTS idx_auto_series_release ON auto_series_cards (release_date)`);
           db.run(`ALTER TABLE auto_series_cards ADD COLUMN last_vinted_scan INTEGER`, () => {}); }); // tournée Vinted du catalogue (9 déc. 2026) // index après la table (sinon plantage sur une base neuve)

// Catalogue : liste des séries FR puis le détail de chacune (date de sortie + cartes),
// une requête à la fois. Complet au premier passage, puis seulement les séries nouvelles
// chaque jour ; tout est relu une fois par semaine (corrections du catalogue).
let _seriesCatalogBusy = false;
// Numéro d'une carte du catalogue TCGdex. Séries de promos (svp, mep, swshp… : pas de total
// imprimé sur la carte) : jamais de « /total » — « Salamèche 044/225 » n'existe pas, c'est
// « SVP044 » (21 oct. 2026, signalé par le user). Promos à numéro nu : préfixe de la série.
const PROMO_SET_PREFIX = { svp: 'SVP', mep: 'MEP' };
const isPromoSet = (setId, setName) => /promo/i.test(setName || '') || /^[a-z]+p$/i.test(setId || '');
function catalogCardNumber(setId, setName, lid, official) {
  if (isPromoSet(setId, setName)) {
    const p = PROMO_SET_PREFIX[String(setId).toLowerCase()];
    return p && /^\d+$/.test(lid) ? p + lid : lid;
  }
  return official ? `${lid}/${official}` : lid;
}
// Conversion UNIQUE des promos déjà au catalogue (« 044/225 » → « SVP044 ») : le suivi des
// séries (dernier relevé, compteurs) est gardé, seuls le numéro et la clé changent.
// v2 : aussi les promos MEP, déjà sans total (« 001 » → « MEP001 »), oubliées par la 1re version.
const PROMO_NUMBERS_FLAG = path.join(__dirname, '.promo-numbers-20261021-v2');
setTimeout(async () => {
  if (fs.existsSync(PROMO_NUMBERS_FLAG)) return;
  try {
    const rows = await dbAll(`SELECT card_key, set_id, set_name, card_name, card_number FROM auto_series_cards
                              WHERE card_number GLOB '*/*' OR (set_id IN ('svp', 'mep') AND card_number GLOB '[0-9]*')`);
    let n = 0;
    await withDbTransaction(async () => {
      for (const r of rows) {
        if (!isPromoSet(r.set_id, r.set_name)) continue;
        const num = catalogCardNumber(r.set_id, r.set_name, String(r.card_number).split('/')[0], null);
        if (num === r.card_number) continue;
        const key = `${normalizeForMatch(r.card_name)}|${num.toLowerCase()}`;
        const u = await dbRun('UPDATE OR IGNORE auto_series_cards SET card_number = ?, card_key = ? WHERE card_key = ?', [num, key, r.card_key]);
        if (!u.changes) await dbRun('DELETE FROM auto_series_cards WHERE card_key = ?', [r.card_key]); // doublon déjà au bon format
        n++;
      }
    });
    // Annonces suivies et ventes déjà rattachées à ces promos (« 098 », « 044/225 »,
    // « SWSH291/307 ») : même numéro que le catalogue, sinon la cote ne les retrouve plus.
    // Un seul passage en mémoire (pas une requête par carte : le Pi figeait sur ce genre de jointure).
    const promos = await dbAll(`SELECT set_id, set_name, card_name, card_number FROM auto_series_cards
                                WHERE set_id IN ('svp', 'mep') OR set_id GLOB '*[a-z]p' OR set_name LIKE '%promo%'`);
    const newNum = new Map(); // « nom|numéro sans total ni préfixe ajouté » → numéro du catalogue
    for (const p of promos) {
      if (!isPromoSet(p.set_id, p.set_name)) continue;
      const pre = PROMO_SET_PREFIX[String(p.set_id).toLowerCase()];
      const lid = pre && p.card_number.startsWith(pre) ? p.card_number.slice(pre.length) : p.card_number;
      const k = `${p.card_name}|${lid}`;
      newNum.set(k, newNum.has(k) && newNum.get(k) !== p.card_number ? null : p.card_number); // ambigu : on ne touche pas
    }
    let moved = 0;
    for (const table of ['tracked_listings', 'sold_items']) {
      const rows = await dbAll(`SELECT id, card_name, card_number FROM ${table} WHERE card_number IS NOT NULL AND card_number != ''`);
      const todo = [];
      for (const r of rows) {
        const [first, total] = String(r.card_number).split('/');
        // « 001/165 » est une carte de série normale (pas la promo « 001 ») : un total n'est
        // accepté qu'avec un numéro à lettres (SWSH291/307) ou le total des promos SVP (225)
        if (total !== undefined && !/^[A-Za-z]/.test(first) && total !== '225') continue;
        const num = newNum.get(`${r.card_name}|${first}`);
        if (num && num !== r.card_number) todo.push([num, r.id]);
      }
      await withDbTransaction(async () => { for (const t of todo) await dbRun(`UPDATE ${table} SET card_number = ? WHERE id = ?`, t); });
      moved += todo.length;
    }
    fs.writeFileSync(PROMO_NUMBERS_FLAG, new Date().toISOString());
    console.log(`🔢 Numéros des promos corrigés : ${n} carte(s) au catalogue, ${moved} annonce(s)/vente(s) (044/225 → SVP044…)`);
  } catch (e) { console.error('numéros promos:', e.message); }
}, 90 * 1000);

async function refreshSeriesCatalog(force = false) {
  if (_seriesCatalogBusy) return;
  _seriesCatalogBusy = true;
  try {
    const conf = loadSeriesAuto();
    const full = force || !conf.catalogAt || Date.now() - conf.catalogAt > 7 * 86400000;
    const sets = (await axios.get('https://api.tcgdex.net/v2/fr/sets', { timeout: 30000 })).data || [];
    const known = new Set((await dbAll('SELECT DISTINCT set_id FROM auto_series_cards')).map(r => r.set_id));
    let added = 0;
    for (const brief of sets) {
      if (!full && known.has(brief.id)) continue;
      try {
        const d = (await axios.get(`https://api.tcgdex.net/v2/fr/sets/${encodeURIComponent(brief.id)}`, { timeout: 30000 })).data;
        if (!d?.releaseDate || d.serie?.id === 'tcgp') continue; // Pocket : cartes numériques, pas de ventes eBay
        const official = d.cardCount?.official;
        await withDbTransaction(async () => { // une transaction par série : beaucoup plus rapide sur la carte SD du Pi
        for (const c of d.cards || []) {
          const name = String(c.name || '').replace(/-/g, ' ').trim();
          if (!name) continue;
          let lid = String(c.localId); try { lid = decodeURIComponent(lid); } catch {}
          const number = catalogCardNumber(d.id, d.name, lid, official);
          const key = `${normalizeForMatch(name)}|${number.toLowerCase()}`;
          await dbRun(`INSERT INTO auto_series_cards (card_key, set_id, set_name, release_date, card_name, card_number) VALUES (?,?,?,?,?,?)
                       ON CONFLICT(card_key) DO UPDATE SET set_id = excluded.set_id, set_name = excluded.set_name, release_date = excluded.release_date`,
                       [key, d.id, d.name, d.releaseDate, name, number]);
          added++;
        }
        });
      } catch (e) { console.error(`catalogue séries ${brief.id}:`, e.message); }
      await new Promise(r => setTimeout(r, 400));
    }
    if (full) { conf.catalogAt = Date.now(); saveSeriesAuto(conf); }
    console.log(`📚 Catalogue des séries à jour (${full ? 'complet' : 'nouvelles séries'}, ${added} cartes vues)`);
    _seriesStatsCache = null; _latestSeries.at = 0; _pricesCatalog = null;
  } catch (e) { console.error('catalogue séries:', e.message); }
  finally { _seriesCatalogBusy = false; }
}
setTimeout(healthTask('catalogue', () => refreshSeriesCatalog()), 2 * 60000);          // peu après le démarrage
setInterval(healthTask('catalogue', () => refreshSeriesCatalog()), 24 * 3600000);      // puis une fois par jour

// Dernière série sortie = la plus récente du catalogue déjà sortie, hors séries de promos
// (« Promo » dans le nom, ou id en « P » comme svp / swshp) et petits produits (< 60 cartes).
// Les sous-séries sorties le même jour (ex. « Collection Classique 30ᵉ Anniversaire »,
// que TCGdex sépare de « 30ᵉ Anniversaire ») font partie de la même sortie : relevées aussi.
// Reste la série du jour jusqu'à ce qu'une nouvelle sorte. Recalculée toutes les 10 min.
let _latestSeries = { at: 0, ids: [], name: null };
async function latestSeriesIds() {
  if (Date.now() - _latestSeries.at < 10 * 60000) return _latestSeries.ids;
  const notPromo = `set_name NOT LIKE '%promo%' AND set_id NOT GLOB '*[0-9]p' AND set_id NOT GLOB '*[a-z]p'`;
  const main = await dbGet(`SELECT set_id, MAX(set_name) AS set_name, MAX(release_date) AS rd FROM auto_series_cards
                            WHERE release_date <= date('now') AND ${notPromo}
                            GROUP BY set_id HAVING COUNT(*) >= 60 ORDER BY MAX(release_date) DESC LIMIT 1`).catch(() => null);
  const same = main ? await dbAll(`SELECT set_id, MAX(set_name) AS set_name FROM auto_series_cards WHERE release_date = ? AND ${notPromo} GROUP BY set_id`, [main.rd]).catch(() => []) : [];
  const ids = same.map(r => r.set_id);
  if (main && !ids.includes(main.set_id)) ids.push(main.set_id);
  // Libellé : « 30ᵉ Anniversaire + Collection Classique » (nom de la série principale retiré des sous-séries)
  const others = same.filter(r => r.set_id !== main?.set_id).map(r => String(r.set_name).replace(main.set_name, '').trim() || r.set_name);
  _latestSeries = { at: Date.now(), ids, name: main ? [main.set_name, ...others].join(' + ') : null };
  return ids;
}
// Palier d'une carte (SQL) → intervalle en jours
function seriesEverySql(latestIds) {
  const ageTiers = SERIES_TIERS.slice(1).filter(t => isFinite(t.maxDays));
  const inList = (latestIds || []).map(id => `'${String(id).replace(/'/g, "''")}'`).join(',');
  return `CASE ${inList ? `WHEN set_id IN (${inList}) THEN ${SERIES_TIERS[0].everyDays} ` : ''}`
    + ageTiers.map(t => `WHEN julianday('now') - julianday(release_date) < ${t.maxDays} THEN ${t.everyDays}`).join(' ')
    + ` ELSE ${SERIES_TIERS[SERIES_TIERS.length - 1].everyDays} END`;
}

// Statistiques par palier (bloc de l'onglet Suivi + rythme du planificateur)
let _seriesStatsCache = null;
async function seriesStats() {
  if (_seriesStatsCache && Date.now() - _seriesStatsCache.at < 10 * 60000) return _seriesStatsCache.data;
  const latest = await latestSeriesIds();
  const rows = await dbAll(`SELECT set_id, MAX(set_name) AS set_name, julianday('now') - julianday(MAX(release_date)) AS age, COUNT(*) AS n,
                                   SUM(last_run IS NOT NULL) AS done
                            FROM auto_series_cards WHERE release_date <= date('now') GROUP BY set_id`);
  const tiers = SERIES_TIERS.map(t => ({ label: t.label, freq: t.freq, everyDays: t.everyDays, sets: 0, cards: 0, done: 0, perDay: 0 }));
  for (const r of rows) {
    const isLatest = latest.includes(r.set_id);
    if (isLatest && _latestSeries.name) tiers[0].label = `Dernière série : ${_latestSeries.name}`;
    const i = isLatest ? 0 : SERIES_TIERS.findIndex((t, k) => k > 0 && r.age < t.maxDays);
    const t = tiers[i < 0 ? tiers.length - 1 : i];
    t.sets++; t.cards += r.n; t.done += r.done || 0;
  }
  for (const t of tiers) t.perDay = t.cards / t.everyDays;
  const data = { tiers, cards: tiers.reduce((n, t) => n + t.cards, 0), done: tiers.reduce((n, t) => n + t.done, 0),
                 perDay: tiers.reduce((n, t) => n + t.perDay, 0) };
  _seriesStatsCache = { at: Date.now(), data };
  return data;
}

// Prochaine carte de série à relever : la plus en retard par rapport à son palier
// (jamais relevée = très en retard ; à retard égal, la série la plus récente d'abord).
// Une carte déjà suivie à la main n'est pas relevée en double.
async function nextDueSeriesCard() {
  const rows = await dbAll(`SELECT * FROM (
      SELECT *, (strftime('%s','now') * 1000.0 - COALESCE(last_run, 0)) / ((${seriesEverySql(await latestSeriesIds())}) * 86400000.0) AS overdue
      FROM auto_series_cards WHERE release_date <= date('now'))
    WHERE overdue >= 1 ORDER BY overdue DESC, release_date DESC LIMIT 50`);
  if (!rows.length) return null;
  const manual = loadTracking().filter(t => t.enabled !== false);
  for (const r of rows) {
    if ((_seriesRetryAfter.get(r.card_key) || 0) > Date.now()) continue;
    if (manual.some(t => sameCard(t.cardName, t.cardNumber || '', r.card_name, r.card_number))) {
      await dbRun('UPDATE auto_series_cards SET last_run = ? WHERE card_key = ?', [Date.now(), r.card_key]); // couverte par le Suivi manuel
      continue;
    }
    return r;
  }
  return null;
}

// Carte sans réponse (pause/blocage eBay, erreur) : elle reste due ; pour une erreur hors
// blocage, on ne la retente pas avant 30 min pour ne pas boucler dessus.
const _seriesRetryAfter = new Map();
let _seriesScrapeFails = 0, _seriesScrapePauseUntil = 0;
async function runSeriesCard(r) {
  try {
    const probe = {};
    const ebayData = await searchEbay({ probe, cardName: r.card_name, cardNumber: r.card_number, country: 'FR', maxResults: 30, daysBack: 30, cardLang: 'FR', sortOrder: 'price' });
    const answered = probe.pwAnswered || ebayData.cached || ebayData.method === 'playwright-sold';
    if (!answered) {
      if (!cbShouldSkip('playwright')) _seriesRetryAfter.set(r.card_key, Date.now() + 30 * 60000);
      // 6 déc. 2026 : la page des ventes eBay refuse le Pi depuis le 11/11 ; chaque essai lançait
      // Chromium (~200 Mo, Pi figé jusqu'à 1 min) une fois par heure pour rien. Essais suivants
      // espacés : 1 h, 2 h, 4 h… jusqu'à 24 h ; retour au rythme normal dès qu'eBay répond.
      _seriesScrapeFails++;
      _seriesScrapePauseUntil = Date.now() + Math.min(24 * 3600000, 3600000 * 2 ** (_seriesScrapeFails - 1));
      console.log(`⏳ Série auto « ${r.set_name} » : ${r.card_name} ${r.card_number} sans réponse d'eBay, remise en attente`
        + ` (prochain essai des séries vers ${new Date(_seriesScrapePauseUntil).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })})`);
      return;
    }
    _seriesScrapeFails = 0; _seriesScrapePauseUntil = 0;
    _seriesRetryAfter.delete(r.card_key);
    await dbRun('UPDATE auto_series_cards SET last_run = ? WHERE card_key = ?', [Date.now(), r.card_key]);
    const isRealSale = ebayData.method && ebayData.method !== 'browse' && ebayData.results?.length;
    const stats = isRealSale ? computeStats(ebayData.results) : null;
    if (isRealSale) await storeSoldItems(r.card_name, r.card_number, ebayData.results, 'serie-auto');
    await dbRun('UPDATE auto_series_cards SET last_count = ?, last_median = ? WHERE card_key = ?', [stats?.count || 0, stats?.median ?? null, r.card_key]);
    console.log(`✅ Série auto « ${r.set_name} » : ${r.card_name} ${r.card_number}${stats ? ` (${stats.count} ventes)` : ' (aucune vente)'}`);
  } catch (e) {
    _seriesRetryAfter.set(r.card_key, Date.now() + 30 * 60000);
    console.error(`Série auto ${r.card_name} ${r.card_number}:`, e.message);
  }
}

// Planificateur commun de tous les relevés automatiques : UNE carte à la fois, écart
// = 24 h / (suivis manuels en heure auto + séries), jamais moins de 2 min (720/jour).
// Les suivis manuels passent toujours avant les séries.
// (Quotidien : dernier relevé > 22 h ; hebdo : > 6,5 j.)
const TRACKING_AUTO_MIN_GAP = 24 * 3600000 / RELEVE_LIMIT_PER_DAY, TRACKING_AUTO_MAX_GAP = 30 * 60000;
let _trackingAutoBusy = false, _trackingAutoLastAt = 0;
const SERIES_SCRAPE_MIN_GAP = 6 * 60000;
let _seriesScrapeLastAt = 0;
setInterval(healthTask('suivi-auto', async () => {
  if (_trackingAutoBusy) return;
  _trackingAutoBusy = true;
  try {
    const items = loadTracking().filter(i => i.autoTime && i.enabled !== false);
    const seriesOn = loadSeriesAuto().enabled;
    const sStats = seriesOn ? await seriesStats().catch(() => null) : null;
    const perDay = items.reduce((n, i) => n + (i.freq === 'weekly' ? 1 / 7 : 1), 0)
      + Math.min(sStats?.perDay || 0, 86400000 / SERIES_SCRAPE_MIN_GAP);
    if (!perDay) return;
    const gap = Math.min(TRACKING_AUTO_MAX_GAP, Math.max(TRACKING_AUTO_MIN_GAP, 86400000 / perDay));
    if (Date.now() - _trackingAutoLastAt < gap) return;
    const now = Date.now();
    const due = items
      .filter(i => !i.lastRun || now - new Date(i.lastRun).getTime() > (i.freq === 'weekly' ? 6.5 * 86400000 : 22 * 3600000))
      .sort((a, b) => (a.lastRun ? new Date(a.lastRun).getTime() : 0) - (b.lastRun ? new Date(b.lastRun).getTime() : 0));
    if (due.length) {
      _trackingAutoLastAt = now;
      console.log(`📅 Suivi auto (heure automatique) "${due[0].cardName}" en cours… (${due.length} en attente)`);
      await queueTrackedCardRun(due[0]);
      return;
    }
    if (!seriesOn) return;
    if (cbShouldSkip('playwright')) return; // pause après blocage eBay : on attend la fin
    // Page des ventes = bonus pour les séries (la vraie source est le repérage par l'API) :
    // au plus une carte toutes les 6 min, pour limiter les blocages
    if (now - _seriesScrapeLastAt < SERIES_SCRAPE_MIN_GAP) return;
    if (now < _seriesScrapePauseUntil) return; // page des ventes refusée aux derniers essais
    const card = await nextDueSeriesCard();
    if (!card) return;
    _trackingAutoLastAt = now; _seriesScrapeLastAt = now;
    await queueHeavyOp(() => runSeriesCard(card));
  } catch (e) { console.error('planificateur relevés auto:', e.message); }
  finally { _trackingAutoBusy = false; }
}), 30000);

// Rotation des achats immédiats et passage enchères (bloc Séries) : requêtes lourdes sur le Pi → cache 10 min
let _rotationStatsCache = null;
async function rotationStats() {
  if (_rotationStatsCache && Date.now() - _rotationStatsCache.at < 10 * 60000) return _rotationStatsCache.data;
  const day = Date.now() - 86400000;
  // 22 nov. 2026 : read24 compte toutes les lectures du jour (avant : seulement celles restées en ligne,
  // ni les ventes ni les retirées), et le rythme réel est celui du balayage (200 annonces par appel)
  const r = await dbBgGet(`SELECT SUM(status = 'active') AS fixed, SUM(checked_at > ?) AS read24,
                                SUM(status = 'active' AND sweep_seen > ?) AS swept3,
                                SUM(status = 'sold' AND sold_at > ?) AS sold24
                         FROM tracked_listings WHERE source = 'ebay' AND end_time IS NULL AND prio = 0`, [day, Date.now() - SWEEP_FRESH_MS, day]);
  const q = await dbGet(`SELECT COUNT(*) AS n, SUM(sweep_miss >= 2 OR gone_suspect < ?) AS ready FROM tracked_listings
                         WHERE gone_suspect IS NOT NULL AND +status = 'active' AND +end_time IS NULL`, [Date.now() - SUSPECT_CONFIRM_MS]);
  const a = await dbGet(`SELECT SUM(last_auction_scan > ?) AS done FROM auto_series_sets`, [Date.now() - AUCTION_PASS_EVERY_MS]);
  const data = { fixed: r?.fixed || 0, read24: r?.read24 || 0, swept3: r?.swept3 || 0, sold24: r?.sold24 || 0,
                 suspects: q?.n || 0, suspectsReady: q?.ready || 0,
                 queueDays: r?.read24 && q?.ready ? Math.round(q.ready / r.read24 * 10) / 10 : 0,
                 cycleDays: r?.read24 ? Math.round((r.fixed || 0) / r.read24) : null,
                 auctionSets: _auctionPassSets, auctionDone: Math.min(a?.done || 0, _auctionPassSets) };
  _rotationStatsCache = { at: Date.now(), data };
  return data;
}

// Bloc « Séries automatiques » de l'onglet Suivi
app.get('/api/auto-series', requireAdmin, async (req, res) => {
  try {
    const st = await seriesStats();
    const items = loadTracking().filter(i => i.enabled !== false);
    const manualPerDay = items.reduce((n, i) => n + (i.freq === 'weekly' ? 1 / 7 : 1), 0);
    const conf = loadSeriesAuto();
    const day = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
    const lst = await dbGet(`SELECT SUM(status = 'active') AS active, SUM(status = 'sold') AS sold FROM tracked_listings WHERE source = 'ebay' AND prio = 0`).catch(() => null);
    const scanned = await dbGet('SELECT COUNT(*) AS n FROM auto_series_sets').catch(() => null);
    res.json({ success: true, enabled: conf.enabled, catalogAt: conf.catalogAt || null, catalogBusy: _seriesCatalogBusy,
               ...st, manualPerDay, limitPerDay: RELEVE_LIMIT_PER_DAY,
               checks: _ebayBatchStats.day === day ? { calls: _ebayBatchStats.calls, items: _ebayBatchStats.items, toSingle: _ebayBatchStats.toSingle, queue: _ebaySingleQueue.length, batchDisabled: _ebayBatchDisabled } : { calls: 0, items: 0, toSingle: 0, queue: _ebaySingleQueue.length, batchDisabled: _ebayBatchDisabled },
               api: { callsToday: _seriesApiCount.day === day ? _seriesApiCount.n : 0, perDay: Math.round(_seriesApiPerDay),
                      listingsActive: lst?.active || 0, salesFound: lst?.sold || 0, setsScanned: scanned?.n || 0,
                      scanning: _seriesScan ? _seriesScan.setName : null },
               quota: { callsToday: ebayApiCallsToday(), cap: EBAY_API_DAILY_CAP },
               rotation: await rotationStats().catch(() => null) });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.post('/api/auto-series/toggle', requireAdmin, (req, res) => {
  const conf = loadSeriesAuto();
  conf.enabled = !conf.enabled;
  saveSeriesAuto(conf);
  console.log(`📚 Séries automatiques ${conf.enabled ? 'activées' : 'en pause'}`);
  res.json({ success: true, enabled: conf.enabled });
});

// POST /api/tracking/:id/toggle → activer/désactiver
app.post('/api/tracking/:id/toggle', requireAdmin, (req, res) => {
  const items = loadTracking();
  const idx = items.findIndex(i => i.id === parseInt(req.params.id));
  if (idx === -1 || !ownsTrackingItem(items[idx], req)) return res.json({ success: false, error: 'Introuvable' });
  items[idx].enabled = items[idx].enabled === false ? true : false;
  saveTracking(items);
  res.json({ success: true, enabled: items[idx].enabled });
});

// POST /api/tracking/:id/run → exécuter manuellement (mis en file, jamais en parallèle)
app.post('/api/tracking/:id/run', requireAdmin, async (req, res) => {
  const item = loadTracking().find(i => i.id === parseInt(req.params.id));
  if (!ownsTrackingItem(item, req)) return res.json({ success: false, error: 'Entrée introuvable' });
  res.json({ success: true, queued: true });
  queueTrackedCardRun(item);
});

// ─── RATE LIMITING (simple, en mémoire) ──────────────────────────────────────
const _searchHits = new Map(); // ip → { count, resetAt }
const RATE_LIMIT = 10;          // requêtes max par fenêtre
const RATE_WINDOW = 60_000;     // fenêtre de 60 secondes
setInterval(() => { const now = Date.now(); for (const [ip, e] of _searchHits) if (now > e.resetAt) _searchHits.delete(ip); }, 300_000);

function rateLimit(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress || 'unknown';
  const now = Date.now();
  let entry = _searchHits.get(ip);
  if (!entry || now > entry.resetAt) {
    entry = { count: 1, resetAt: now + RATE_WINDOW };
  } else {
    entry.count++;
  }
  _searchHits.set(ip, entry);
  if (entry.count > RATE_LIMIT) {
    const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
    res.status(429).set('Retry-After', retryAfter)
       .json({ error: `Trop de requêtes — réessaie dans ${retryAfter}s` });
    return;
  }
  next();
}

// Limiteur dédié à l'auth — plus strict, séparé du rate-limit général de recherche,
// pour empêcher le bruteforce de mot de passe (login, création de compte, comptes liés)
const _authHits = new Map(); // ip → { count, resetAt }
const AUTH_RATE_LIMIT = 8;          // tentatives max par fenêtre
const AUTH_RATE_WINDOW = 15 * 60_000; // fenêtre de 15 minutes
setInterval(() => { const now = Date.now(); for (const [ip, e] of _authHits) if (now > e.resetAt) _authHits.delete(ip); }, 300_000);

function authRateLimit(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress || 'unknown';
  const now = Date.now();
  let entry = _authHits.get(ip);
  if (!entry || now > entry.resetAt) {
    entry = { count: 1, resetAt: now + AUTH_RATE_WINDOW };
  } else {
    entry.count++;
  }
  _authHits.set(ip, entry);
  if (entry.count > AUTH_RATE_LIMIT) {
    const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
    res.status(429).set('Retry-After', retryAfter)
       .json({ error: `Trop de tentatives — réessaie dans ${Math.ceil(retryAfter / 60)} min` });
    return;
  }
  next();
}

// ─── ROUTES ───────────────────────────────────────────────────────────────────
app.post('/api/search', rateLimit, checkGuestLimit, async (req, res) => {
  let { cardName, cardNumber, serieName, serieNameEn, serieNamesEn, country, cardLang, maxResults, daysBack, graded, gradedOnly, channelId, _skipEbay, _ebayResults, condition, priceMin, priceMax, sortOrder, variant } = req.body;
  // Variante choisie (Normale, Reverse…) : n'affiche que ses annonces ; '' = toutes
  variant = VARIANT_CHOICES.includes(variant) ? variant : '';
  // Variante qui n'existe pas pour cette carte (d'après TCGdex) : on cherche sur toutes
  let variantWarning = null, coteOpts = {};
  if (typeof cardName === 'string' && cardName && typeof cardNumber === 'string' && cardNumber) {
    const { known, nonHolo } = await coteOptsFor(cardName, cardNumber);
    coteOpts = { nonHolo };
    if (variant && known.length && !known.includes(variant)) {
      variantWarning = `Cette carte n'existe pas en « ${variant} » (d'après TCGdex, elle existe en : ${known.join(', ')}). Recherche faite sur toutes les variantes.`;
      variant = '';
    }
  }
  if (!cardName) return res.status(400).json({ error:'cardName requis' });
  if (typeof cardName !== 'string' || cardName.length > 200) return res.status(400).json({ error:'cardName invalide' });
  const extraExclusions = Array.isArray(serieNamesEn)
    ? serieNamesEn.filter(s => typeof s === 'string' && s.length <= 60).slice(0, 10)
    : (typeof serieNameEn === 'string' && serieNameEn ? [serieNameEn.slice(0, 60)] : []);
  console.log(`🔎 /api/search cardLang=${cardLang} serieName="${serieName}" exclusions=${JSON.stringify(extraExclusions)}`);
  // autoSave (écriture BDD) et envoi Discord réservés à l'admin
  const isAdmin = req.session?.role === 'admin';
  if (!isAdmin) { req.body.autoSave = false; channelId = null; }

  const searchParams = {
    query: cardNumber ? `${cardName} ${cardNumber}` : cardName,
    cardNumber: cardNumber||'', country: country||'FR',
    maxResults: Math.min(parseInt(maxResults)||20, 100), daysBack: Math.min(parseInt(daysBack)||30, 365), graded: !!graded,
  };

  let ebayData;

  // Si le front envoie déjà des résultats (via proxy), appliquer quand même le filtre gradées
  if (_skipEbay && Array.isArray(_ebayResults) && req.session?.role === 'admin') {
    let proxyResults = _ebayResults;
    if (gradedOnly) {
      proxyResults = proxyResults.filter(item => isGraded(item.title, item.condition));
    } else if (!graded) {
      proxyResults = proxyResults.filter(item => !isGraded(item.title, item.condition));
    }
    ebayData = { success: true, results: proxyResults, method: 'proxy' };
  } else {
    try {
      const searchPromise = searchEbay({
        cardName, cardNumber, country: searchParams.country,
        maxResults: searchParams.maxResults, daysBack: searchParams.daysBack, graded: searchParams.graded, gradedOnly: !!gradedOnly,
        cardLang: cardLang || '', condition: condition||'',
        priceMin: priceMin ? Math.max(0, parseFloat(priceMin)) : null,
        priceMax: priceMax ? Math.min(999999, parseFloat(priceMax)) : null,
        sortOrder: ['price', 'price_desc', 'date', 'BestMatch', 'EndTimeSoonest'].includes(sortOrder) ? sortOrder : 'price',
        serieNamesEn: extraExclusions, manual: true,
      });
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Timeout global 90s dépassé')), 90000)
      );
      ebayData = await Promise.race([searchPromise, timeoutPromise]);
    } catch (err) {
      console.error('❌ /api/search erreur:', err.message);
      return res.json({
        cardName, searchParams,
        ebay: { success: false, results: [], query: searchParams.query, method: 'none', error: publicError(err) },
        timestamp: new Date().toISOString(),
      });
    }
  }

  // Filtre d'affichage par variante ; toutes les ventes restent enregistrées pour la cote.
  // 9 déc. 2026 : sans variante choisie, seulement la version normale (comme la cote), et jamais les
  // Jumbo / grand format ni les lots : avant, une Analyse mélangeait Jumbo, « stamp ligue » et une
  // annonce à 822 €, d'où une moyenne sans rapport avec la carte.
  let shown = ebayData, hiddenOther = 0;
  if (Array.isArray(ebayData.results)) {
    const wanted = variant || 'Normale';
    const keep = it => !OVERSIZE_RE.test(it.title || '') && !/\bgrand\s+format\b/i.test(it.title || '') && isUsableSale(it.title || '')
      && (cardLang && cardLang !== 'FR' || !isForeignTitle(` ${(it.title || '').toLowerCase()} `))
      && (gradedOnly || listingVariant(it.title, coteOpts) === wanted);
    const results = ebayData.results.filter(keep);
    hiddenOther = ebayData.results.length - results.length;
    shown = { ...ebayData, results };
  }
  const result = { cardName, searchParams: { ...searchParams, variant }, variantWarning, ebay: shown, hiddenOther, timestamp: new Date().toISOString() };

  // Les ventes d'une Analyse admin alimentent aussi l'historique de la cote
  // (INSERT OR IGNORE sur le lien : pas de doublon si la recherche sort du cache).
  if (isAdmin) {
    if (ebayData.method === 'playwright-sold' && ebayData.results?.length) {
      await storeSoldItems(cardName, cardNumber, ebayData.results, 'analyse').catch(() => {});
    }
    result.cote = await getCote(cardName, cardNumber, null, coteOpts).catch(() => null);
    // 9 déc. 2026 : repère unique quand il n'y a pas assez de ventes (même ordre de grandeur que le bloc Vinted)
    if (!variant || variant === 'Normale') result.indicative = indicativeFor(cardName, cardNumber);
    // Variante demandée inexistante (avertissement) : la carte n'est pas ajoutée au suivi du Pi
    // 20 oct. 2026 (demande du user) : une Analyse n'ajoute plus la carte aux cartes surveillées —
    // les séries automatiques couvrent déjà toutes les cartes ; seuls le Suivi et les alertes Vinted comptent
    // Prix CardMarket publiés par TCGdex (moyennes, pas les annonces : cardmarket.com est derrière Cloudflare)
    result.cardmarket = await getCardmarketPrice(cardName, cardNumber, translateCardName(cardName)).catch(() => null);
  }

  // Sauvegarde automatique en BDD si demandée
  // 9 déc. 2026 : on garde la cote sur ventes quand il y en a une (source « cote »), sinon les prix des
  // annonces en cours (source « annonces »), pour que Mes analyses ne prenne plus 55 annonces pour
  // 55 ventes. Même carte déjà enregistrée dans les dernières 24 h : la ligne est mise à jour.
  if (req.body.autoSave && (shown.results?.length > 0 || result.cote)) {
    try {
      const seg = variant && variant !== 'Normale' ? result.cote?.graded?.[variant] : result.cote?.raw;
      const est = seg?.estimate;
      const listing = shown.results?.length ? computeStats(shown.results) : null;
      const row = est?.count > 0 && est.median > 0
        ? { avg: est.median, median: est.median, min: seg.min ?? est.median, max: seg.max ?? est.median, count: est.count, currency: '€', source: 'cote' }
        : listing ? { ...listing, source: ebayData.method === 'playwright-sold' ? 'ventes' : 'annonces' } : null;
      if (row) {
        const prev = await dbGet(`SELECT id FROM analyses WHERE lower(card_name) = lower(?) AND card_number = ? AND created_at > datetime('now', 'localtime', '-1 day') ORDER BY id DESC LIMIT 1`,
          [cardName, cardNumber || '']);
        if (prev) {
          await dbRun(`UPDATE analyses SET serie = ?, avg_price = ?, median = ?, min_price = ?, max_price = ?, count = ?, currency = ?, source = ?, created_at = datetime('now', 'localtime') WHERE id = ?`,
            [serieName || '', row.avg, row.median, row.min, row.max, row.count, row.currency, row.source, prev.id]);
          result.savedId = prev.id;
        } else {
          const info = await dbRun(
            'INSERT INTO analyses (card_name,card_number,serie,avg_price,median,min_price,max_price,count,currency,source,note) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            [cardName, cardNumber||'', serieName||'', row.avg, row.median, row.min, row.max, row.count, row.currency, row.source, '']
          );
          result.savedId = info.lastID;
        }
      }
    } catch(err) { console.error('BDD save erreur:', err.message); }
  }

  if (channelId && discordReady) {
    try {
      result.discord = await sendDiscordBot(channelId, { cardName, ebayResults: shown.results||[], searchParams });
    } catch (err) {
      result.discord = { success: false, error: publicError(err) };
    }
  }

  res.json(result);
});

app.post('/api/discord-send', requireAdmin, async (req, res) => {
  const { cardName, ebayResults, searchParams, channelId } = req.body;
  if (!channelId) return res.status(400).json({ error:'channelId requis' });
  const result = await sendDiscordBot(channelId, { cardName, ebayResults: ebayResults||[], searchParams });
  res.json(result);
});

app.get('/api/history/:name', requireAuth, async (req, res) => {
  try {
    const rows = await dbAll(
      `SELECT price, currency, sold_date, created_at, source, title, condition
       FROM sold_items WHERE card_name LIKE ?
       ORDER BY created_at ASC LIMIT 500`,
      [`%${req.params.name}%`]
    );
    res.json({ success: true, card: req.params.name, count: rows.length, data: rows });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.get('/api/channels', requireAdmin, async (req, res) => {
  // Forcer un refresh si le cache est vide et que le bot est prêt
  if (cachedChannels.length === 0 && discordReady) {
    await refreshChannels();
  }
  res.json({ channels: cachedChannels, ready: discordReady });
});

app.get('/api/discord-status', (req, res) => {
  res.json({ ready: discordReady, tag: req.session?.userId ? (discordClient?.user?.tag||null) : null });
});

app.post('/api/discord-test', requireAdmin, async (req, res) => {
  const { channelId } = req.body;
  if (!channelId) return res.status(400).json({ error:'channelId requis' });
  if (!discordClient || !discordReady) return res.json({ success:false, error:'Bot Discord non connecté' });
  try {
    const channel = await discordClient.channels.fetch(channelId);
    await channel.send('✅ **PokéBot connecté !** Ce salon est prêt à recevoir les analyses de prix Pokémon. ⚡');
    res.json({ success:true });
  } catch (err) { res.json({ success:false, error:publicError(err) }); }
});

app.get('/api/config', requireAdmin, (req, res) => res.json({ lastChannel: config.lastChannel||'' }));

app.post('/api/config', requireAdmin, (req, res) => {
  // Seul lastChannel est modifiable — pas d'injection de clés arbitraires dans config.json
  if (typeof req.body.lastChannel === 'string' && /^\d{0,25}$/.test(req.body.lastChannel)) {
    config.lastChannel = req.body.lastChannel;
    fs.writeFileSync(path.join(__dirname, 'config.json'), JSON.stringify(config, null, 2));
  }
  res.json({ success:true });
});

// ─── RAPPORT AUTO ─────────────────────────────────────────────────────────────
let scheduleConfig = null, scheduleTimer = null;
try {
  scheduleConfig = JSON.parse(fs.readFileSync(path.join(__dirname, 'schedule.json'), 'utf8'));
  startScheduler();
} catch {}

app.post('/api/schedule', requireAdmin, (req, res) => {
  const { channelId, channelName, freq, hour, cards } = req.body;
  if (!channelId || !cards?.length) return res.status(400).json({ error:'channelId et cards requis' });
  scheduleConfig = { channelId, channelName, freq, hour: parseInt(hour), cards };
  fs.writeFileSync(path.join(__dirname, 'schedule.json'), JSON.stringify(scheduleConfig, null, 2));
  startScheduler();
  res.json({ success:true });
});

app.get('/api/schedule', requireAdmin, (req, res) => res.json(scheduleConfig||{}));

let _lastScheduledHour = -1; // En dehors de startScheduler : persiste entre les appels

function startScheduler() {
  if (scheduleTimer) clearInterval(scheduleTimer);
  scheduleTimer = setInterval(async () => {
    if (!scheduleConfig || !discordReady) return;
    const now = new Date();
    const nowHour = now.getHours();
    const nowMin  = now.getMinutes();
    // Fenêtre d'exécution : entre :00 et :02 pour absorber la dérive du setInterval
    if (nowMin > 2) return;
    if (nowHour !== scheduleConfig.hour) return;
    if (scheduleConfig.freq === 'weekly' && now.getDay() !== 1) return;
    // Éviter de re-déclencher si déjà exécuté cette heure-ci
    if (_lastScheduledHour === nowHour) return;
    _lastScheduledHour = nowHour;
    console.log('📅 Rapport auto en cours…');
    for (const cardName of scheduleConfig.cards) {
      try {
        const ebayData = await searchEbay({ cardName, country:'FR', maxResults:20, daysBack:30, cardLang:'FR' });
        await sendDiscordBot(scheduleConfig.channelId, { cardName, ebayResults: ebayData.results||[], searchParams:{ country:'FR', daysBack:30 } });
        await new Promise(r => setTimeout(r, 2000));
      } catch(err) { console.error(`Rapport ${cardName}:`, err.message); }
    }
    console.log('✅ Rapport envoyé');
  }, 60000);
}

// ── OBJECTIFS DE COLLECTION ───────────────────────────────────────────────────

function goalSnapshot(goalId) {
  db.get('SELECT COUNT(*) as total, SUM(obtained) as obtained FROM goal_cards WHERE goal_id = ?', [goalId], (err, row) => {
    if (err || !row || row.total === 0) return;
    const percent = Math.round((row.obtained / row.total) * 100);
    db.run(`INSERT INTO goal_snapshots (goal_id, percent, total, obtained) VALUES (?, ?, ?, ?)`,
      [goalId, percent, row.total, row.obtained || 0]);
  });
}

/* ── MES TABLEAUX (saisie libre nom / prix / note, plusieurs tableaux nommés, 5 nov. 2026) ── */
// Prix : nombre ou vide. Accepte « 12,50 », « 12.50 €», « 1 200 ».
function sheetPrice(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
  const t = String(v).replace(/[\s  €]/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}
const sheetName = v => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 80);
async function ownSheet(req, id) {
  return dbGet('SELECT id FROM perso_sheets WHERE id = ? AND user_id = ?', [parseInt(id), req.session.userId]);
}
// Liste des tableaux (+ nombre de lignes et total). Le premier est créé tout seul ;
// d'éventuelles lignes sans tableau y sont rattachées.
app.get('/api/sheets', requireAdmin, async (req, res) => {
  try {
    const uid = req.session.userId;
    let first = await dbGet('SELECT id FROM perso_sheets WHERE user_id = ? ORDER BY position, id LIMIT 1', [uid]);
    if (!first) {
      const r = await dbRun('INSERT INTO perso_sheets (user_id, name, position) VALUES (?, ?, 1)', [uid, 'Mon tableau']);
      first = { id: r.lastID };
    }
    await dbRun('UPDATE perso_sheet SET sheet_id = ? WHERE user_id = ? AND sheet_id IS NULL', [first.id, uid]);
    const sheets = await dbAll(`SELECT s.id, s.name, COUNT(r.id) AS count, SUM(r.price) AS total
      FROM perso_sheets s LEFT JOIN perso_sheet r ON r.sheet_id = s.id
      WHERE s.user_id = ? GROUP BY s.id ORDER BY s.position, s.id`, [uid]);
    res.json({ success: true, sheets });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.post('/api/sheets', requireAdmin, async (req, res) => {
  try {
    const uid = req.session.userId;
    const c = await dbGet('SELECT COUNT(*) AS n, MAX(position) AS p FROM perso_sheets WHERE user_id = ?', [uid]);
    if (c.n >= 100) return res.json({ success: false, error: '100 tableaux maximum' });
    const name = sheetName(req.body?.name) || `Tableau ${c.n + 1}`;
    const r = await dbRun('INSERT INTO perso_sheets (user_id, name, position) VALUES (?, ?, ?)', [uid, name, (c.p || 0) + 1]);
    res.json({ success: true, id: r.lastID, name });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.put('/api/sheets/:id', requireAdmin, async (req, res) => {
  try {
    const name = sheetName(req.body?.name);
    if (!name) return res.json({ success: false, error: 'Nom requis' });
    const r = await dbRun('UPDATE perso_sheets SET name = ? WHERE id = ? AND user_id = ?', [name, parseInt(req.params.id), req.session.userId]);
    res.json({ success: !!r.changes, name });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.delete('/api/sheets/:id', requireAdmin, async (req, res) => {
  try {
    const s = await ownSheet(req, req.params.id);
    if (!s) return res.json({ success: false, error: 'Tableau introuvable' });
    await dbRun('DELETE FROM perso_sheet WHERE sheet_id = ? AND user_id = ?', [s.id, req.session.userId]);
    await dbRun('DELETE FROM perso_sheets WHERE id = ?', [s.id]);
    res.json({ success: true });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// Nouvel ordre complet des lignes (ids dans l'ordre voulu) : positions 1, 2, 3…
app.post('/api/sheets/:id/order', requireAdmin, async (req, res) => {
  try {
    const s = await ownSheet(req, req.params.id);
    if (!s) return res.json({ success: false, error: 'Tableau introuvable' });
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger).slice(0, 5000);
    await withDbTransaction(async () => {
      for (let i = 0; i < ids.length; i++) await dbRun('UPDATE perso_sheet SET position = ? WHERE id = ? AND sheet_id = ?', [i + 1, ids[i], s.id]);
    });
    res.json({ success: true });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// Lignes d'un tableau
app.get('/api/sheet', requireAdmin, async (req, res) => {
  try {
    const s = await ownSheet(req, req.query.sheet);
    if (!s) return res.json({ success: false, error: 'Tableau introuvable' });
    const rows = await dbAll('SELECT id, position, name, price, note, updated_at FROM perso_sheet WHERE sheet_id = ? ORDER BY position, id', [s.id]);
    res.json({ success: true, rows });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.post('/api/sheet', requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const s = await ownSheet(req, b.sheet_id);
    if (!s) return res.json({ success: false, error: 'Tableau introuvable' });
    const count = await dbGet('SELECT COUNT(*) AS n, MAX(position) AS p FROM perso_sheet WHERE sheet_id = ?', [s.id]);
    if (count.n >= 5000) return res.json({ success: false, error: 'Tableau plein (5 000 lignes)' });
    const pos = b.position !== null && b.position !== undefined && b.position !== '' && Number.isFinite(Number(b.position)) ? Number(b.position) : (count.p || 0) + 1;
    const r = await dbRun('INSERT INTO perso_sheet (user_id, sheet_id, position, name, price, note) VALUES (?, ?, ?, ?, ?, ?)',
      [req.session.userId, s.id, pos, String(b.name || '').slice(0, 200), sheetPrice(b.price), String(b.note || '').slice(0, 500)]);
    res.json({ success: true, id: r.lastID, position: pos });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.put('/api/sheet/:id', requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.json({ success: false, error: 'Ligne invalide' });
    const b = req.body || {};
    const sets = [], vals = [];
    if ('name' in b) { sets.push('name = ?'); vals.push(String(b.name || '').slice(0, 200)); }
    if ('price' in b) { sets.push('price = ?'); vals.push(sheetPrice(b.price)); }
    if ('note' in b) { sets.push('note = ?'); vals.push(String(b.note || '').slice(0, 500)); }
    if ('position' in b && Number.isFinite(Number(b.position)) && b.position !== null && b.position !== '') { sets.push('position = ?'); vals.push(Number(b.position)); }
    if (!sets.length) return res.json({ success: true });
    sets.push("updated_at = strftime('%s','now') * 1000");
    const r = await dbRun(`UPDATE perso_sheet SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, [...vals, id, req.session.userId]);
    if (!r.changes) return res.json({ success: false, error: 'Ligne introuvable' });
    const row = await dbGet('SELECT id, name, price, note, updated_at FROM perso_sheet WHERE id = ?', [id]);
    res.json({ success: true, row });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.delete('/api/sheet/:id', requireAdmin, async (req, res) => {
  try {
    const r = await dbRun('DELETE FROM perso_sheet WHERE id = ? AND user_id = ?', [parseInt(req.params.id), req.session.userId]);
    res.json({ success: !!r.changes });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});

app.get('/api/goals', requireAdmin, async (req, res) => {
  try {
    const goals = await dbAll(`
      SELECT g.*,
        COUNT(gc.id) as total,
        SUM(gc.obtained) as obtained
      FROM goals g
      LEFT JOIN goal_cards gc ON gc.goal_id = g.id
      WHERE g.user_id = ?
      GROUP BY g.id
      ORDER BY g.created_at DESC
    `, [req.session.userId]);
    res.json({ goals });
  } catch(e) { res.json({ goals: [], error: publicError(e) }); }
});

app.post('/api/goals', requireAdmin, async (req, res) => {
  if (_goalsSummary) _goalsSummary.at = 0;   // recalcul au prochain passage, l'ancien reste affiché
  const { name } = req.body;
  if (!name?.trim()) return res.json({ success: false, error: 'Nom requis' });
  try {
    const r = await dbRun('INSERT INTO goals (user_id, name) VALUES (?, ?)', [req.session.userId, name.trim().slice(0, 100)]);
    res.json({ success: true, id: r.lastID });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.delete('/api/goals/:id', requireAdmin, async (req, res) => {
  if (_goalsSummary) _goalsSummary.at = 0;   // recalcul au prochain passage, l'ancien reste affiché
  try {
    const goal = await dbGet('SELECT id FROM goals WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!goal) return res.json({ success: false, error: 'Objectif introuvable' });
    await dbRun('DELETE FROM goal_cards WHERE goal_id = ?', [goal.id]);
    await dbRun('DELETE FROM goal_snapshots WHERE goal_id = ?', [goal.id]);
    await dbRun('DELETE FROM goals WHERE id = ?', [goal.id]);
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.get('/api/goals/tcg-key', requireAdmin, (req, res) => {
  res.json({ key: process.env.POKEMONTCG_API_KEY || '' });
});

app.get('/api/goals/:id', requireAdmin, async (req, res) => {
  try {
    const goal = await dbGet('SELECT * FROM goals WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!goal) return res.json({ success: false, error: 'Objectif introuvable' });
    const cards = await dbAll('SELECT * FROM goal_cards WHERE goal_id = ? ORDER BY card_release_date, card_series, card_number', [goal.id]);
    const snapshots = await dbAll('SELECT percent, obtained, total, created_at FROM goal_snapshots WHERE goal_id = ? ORDER BY created_at ASC', [goal.id]);
    res.json({ success: true, goal, cards, snapshots });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// ── OBJECTIFS : COÛT POUR COMPLÉTER ET CARTES À ACHETER (5 déc. 2026) ─────────────────────────
// Une carte d'objectif vient de TCGdex ou de l'API Pokémon TCG (ids anglais : sv9-167, rsv10pt5-20,
// mep-037…). On la relie à la carte du catalogue FR (même série, même numéro) pour lire sa cote
// calculée d'avance. Carte jamais sortie en FR ou introuvable : « pas cotée ».
const GOAL_SET_ALIASES = { rsv10pt5: 'sv10.5w', zsv10pt5: 'sv10.5b', cel25c: 'cel25cc', '2018sm': '2018sm-fr', '2019sm': '2019sm-fr' };
let _catalogSetIds = null; // { at, set }
async function catalogSetIds() {
  if (_catalogSetIds && Date.now() - _catalogSetIds.at < 3600000) return _catalogSetIds.set;
  const rows = await dbAll('SELECT DISTINCT set_id FROM auto_series_cards');
  _catalogSetIds = { at: Date.now(), set: new Set(rows.map(r => r.set_id)) };
  return _catalogSetIds.set;
}
async function goalSetToCatalog(prefix) {
  const ids = await catalogSetIds();
  if (ids.has(prefix)) return prefix;
  if (GOAL_SET_ALIASES[prefix]) return GOAL_SET_ALIASES[prefix];
  // sv9 → sv09, me2pt5 → me02.5, sm75 → sm7.5, swsh45 → swsh4.5, sv3pt5 → sv03.5
  let m = prefix.match(/^(sv|me)(\d)(pt5)?$/);
  if (m) { const id = `${m[1]}0${m[2]}${m[3] ? '.5' : ''}`; if (ids.has(id)) return id; }
  m = prefix.match(/^(sv|me)(\d\d)pt5$/);
  if (m) { const id = `${m[1]}${m[2]}.5`; if (ids.has(id)) return id; }
  m = prefix.match(/^(sm|swsh)(\d+)5$/);
  if (m) { const id = `${m[1]}${m[2]}.5`; if (ids.has(id)) return id; }
  return null;
}
const digitsKey = n => (String(n || '').split('/')[0].match(/\d+/) || [''])[0].replace(/^0+(?=\d)/, '');
// Variante de l'objectif → segment de la cote
function goalVariantSegment(v) {
  if (/reverse/i.test(v || '')) return 'Reverse';
  if (/1st|1re|1ère|first/i.test(v || '')) return '1re édition';
  return 'Normale'; // Normal, Holo, Unlimited Holo…
}
// Cartes du catalogue pour une liste de cartes d'objectif (Map goal_card.id → carte du catalogue)
async function goalCardsToCatalog(cards) {
  const out = new Map();
  const bySet = new Map();
  for (const gc of cards) {
    const prefix = String(gc.card_id || '').replace(/-[^-]+$/, '');
    const setId = await goalSetToCatalog(prefix);
    if (!setId) continue;
    if (!bySet.has(setId)) bySet.set(setId, await dbAll('SELECT card_name, card_number, set_id, set_name FROM auto_series_cards WHERE set_id = ?', [setId]));
    const k = digitsKey(gc.card_number);
    const cands = bySet.get(setId).filter(c => digitsKey(c.card_number) === k);
    // Plusieurs cartes au même numéro (TG, galeries) : la même lettre de tête que le numéro de l'objectif
    const letters = String(gc.card_number || '').replace(/\d.*$/, '').toLowerCase();
    const pick = cands.length === 1 ? cands[0] : cands.find(c => String(c.card_number).toLowerCase().startsWith(letters) && letters) || (letters ? null : cands.find(c => !/^[a-z]/i.test(c.card_number)));
    if (pick) out.set(gc.id, pick);
  }
  return out;
}
// Valeur d'une carte d'objectif : cote de sa variante, sinon indicatif (Normale seulement)
function goalCardValue(cote, variant) {
  if (!cote) return null;
  const seg = goalVariantSegment(variant);
  const s = seg === 'Normale' ? (cote.doubt && cote.indicative ? null : cote.price) : cote.variants?.[seg]; // cote à vérifier : indicatif
  if (s) return { value: s.median, kind: 'ventes', count: s.count, confidence: s.confidence, days: s.days };
  if (seg === 'Normale' && cote.indicative) return { value: cote.indicative.value, kind: 'indicatif', asks: cote.indicative.asks };
  return null;
}
async function goalPrices(goalId) {
  const cards = await dbAll('SELECT * FROM goal_cards WHERE goal_id = ?', [goalId]);
  const cat = await goalCardsToCatalog(cards);
  const catList = [...new Set(cat.values())];
  const cotes = await cardCotesFor(catList);
  const coteOf = new Map(catList.map((c, i) => [c, cotes[i]]));
  const items = [];
  for (const gc of cards) {
    const c = cat.get(gc.id);
    const cote = c ? coteOf.get(c) : null;
    let val = goalCardValue(cote, gc.variant);
    // Variante sans vente (Reverse, 1re édition…) : annonces en ligne de cette variante
    if (!val && c) {
      await yieldLoop();
      const ind = await variantIndicative(c, gc.variant);
      if (ind) val = { value: ind.value, kind: 'indicatif', asks: ind.asks };
    }
    items.push({ id: gc.id, cardId: gc.card_id, variant: gc.variant, obtained: !!gc.obtained,
                 catalog: c ? { setId: c.set_id, setName: c.set_name, name: c.card_name, number: c.card_number } : null,
                 ...(val || {}) });
  }
  const missing = items.filter(i => !i.obtained);
  const sum = xs => Math.round(xs.reduce((a, i) => a + i.value, 0) * 100) / 100;
  const totals = {
    missing: missing.length,
    sales: sum(missing.filter(i => i.kind === 'ventes')), salesCount: missing.filter(i => i.kind === 'ventes').length,
    indicative: sum(missing.filter(i => i.kind === 'indicatif')), indicativeCount: missing.filter(i => i.kind === 'indicatif').length,
    unpriced: missing.filter(i => !i.kind).length,
    owned: sum(items.filter(i => i.obtained && i.kind)), ownedCount: items.filter(i => i.obtained && i.kind).length,
  };
  return { items, totals, cat, cards, coteOf };
}
// Ordre de grandeur d'une variante sans vente : annonces eBay en ligne (achat immédiat) de cette
// variante × coefficient vente/annonce de la nuit (même méthode que l'indicatif de l'onglet Cotes)
async function variantIndicative(card, variant) {
  const asks = (await activeListingsForCard(card, variant).catch(() => []))
    .filter(l => l.source === 'ebay' && !l.end_time).map(l => l.price).sort((a, b) => a - b);
  if (asks.length < ASK_MIN_LISTINGS) return null;
  const med = asks[Math.floor((asks.length - 1) / 2)];
  const k = _askStats.bands?.[askBand(med)] || _askStats.ratio || ASK_DEFAULT_RATIO;
  return { value: Math.round(med * k * 100) / 100, asks: asks.length, askMedian: med };
}
// GET /api/goals/:id/prices → valeur de chaque carte + total « reste à acheter »
app.get('/api/goals/:id/prices', requireAdmin, async (req, res) => {
  try {
    const goal = await dbGet('SELECT id FROM goals WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!goal) return res.json({ success: false, error: 'Objectif introuvable' });
    const { items, totals } = await goalPrices(goal.id);
    res.json({ success: true, items, totals });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// Annonces en cours (eBay achat immédiat, enchères, Vinted) déjà suivies pour une carte du catalogue,
// non gradées, de la bonne variante. Lecture seule de tracked_listings (index sur le numéro).
// Cartes géantes (Jumbo), classeurs, affiches : autre produit que la carte normale. Annonce pas revue depuis 7 jours :
// probablement déjà vendue ou retirée (le suivi n'a pas encore pu la repasser)
// 9 déc. 2026 : + accessoires (« Pochette 3x3 9-Sections Insert », sleeves, toploader, protège-cartes)
const OVERSIZE_RE = /\b(jumbo|oversized?|g[ée]ante?s?|pochettes?|classeurs?|portfolio|binder|compartiments?|\d+\s*poches|estampe|affiche|affichage|poster|playmat|sleeves?|inserts?|toploaders?|top\s?loaders?|prot[eè]ge[\s-]?cartes?|\d+[\s-]?sections?)\b/i;
const LISTING_FRESH_MS = 7 * 86400000;
async function activeListingsForCard(c, variant) {
  const num = String(c.card_number || '').toLowerCase().split('/')[0].trim().replace(/^0+/, '');
  if (!num) return [];
  // « +status / +price » : SQLite passe par l'index sur le numéro (idx_tl_cardnum), pas par celui du statut
  const rows = await dbAll(`SELECT id, source, card_name, card_number, title, price, url, image, bid_count, end_time, last_seen, checked_at, condition
                            FROM tracked_listings WHERE +status = 'active' AND +price > 0
                            AND lower(ltrim(trim(substr(card_number, 1, instr(card_number || '/', '/') - 1)), '0')) = ?`, [num]);
  const seg = variant ? (VARIANT_CHOICES.includes(variant) ? variant : goalVariantSegment(variant)) : null;
  const nonHolo = c.nonHolo ?? isNonHoloCatalogCard(c.set_id, c.card_number);
  const fresh = Date.now() - LISTING_FRESH_MS;
  return rows.filter(r => sameCard(r.card_name, r.card_number, c.card_name, c.card_number, r.title) && !detectGrade(r.title || '')
    && isUsableSale(r.title || '') && !OVERSIZE_RE.test(r.title || '')
    && Math.max(r.last_seen || 0, r.checked_at || 0) >= fresh
    && (!seg || listingVariant(r.title || '', { nonHolo }) === seg)
    // 9 déc. 2026 : carte abîmée (« Poor », « Played »…) pas proposée comme affaire face à la cote Near Mint
    && (seg === 'Abîmées' || require('./cote').conditionGroup(r.condition || conditionFromText(r.title || '')) !== 'low'));
}
// GET /api/goals/:id/deals → annonces en cours des cartes manquantes, en % de leur valeur
app.get('/api/goals/:id/deals', requireAdmin, async (req, res) => {
  try {
    const goal = await dbGet('SELECT id FROM goals WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!goal) return res.json({ success: false, error: 'Objectif introuvable' });
    const out = await goalDeals(goal.id);
    res.json({ success: true, listings: out.slice(0, 300), total: out.length });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
async function goalDeals(goalId) {
    const { items, cat, cards } = await goalPrices(goalId);
    const byId = new Map(items.map(i => [i.id, i]));
    const out = [];
    for (const gc of cards) {
      const it = byId.get(gc.id), c = cat.get(gc.id);
      if (!c || it.obtained) continue;
      await yieldLoop();
      for (const l of await activeListingsForCard(c, gc.variant)) {
        out.push({ goalCardId: gc.id, card: it.catalog, variant: gc.variant, value: it.value || null, kind: it.kind || null,
          source: l.source, auction: !!l.end_time, title: l.title, price: l.price, url: l.url, image: l.image,
          bids: l.bid_count, endTime: l.end_time, lastSeen: Math.max(l.last_seen || 0, l.checked_at || 0) || null, condition: l.condition,
          pct: it.value ? Math.round(l.price / it.value * 100) : null,
          // Même règle que le verdict Vinted : moins de 25 % de la cote = prix suspect (autre carte, lot, faux…)
          suspect: !!(it.value && l.price < 0.25 * it.value) });
      }
    }
    // Les moins chères par rapport à la cote d'abord (prix suspects à la fin) ; sans cote : par prix
    out.sort((a, b) => (a.suspect - b.suspect) || (a.pct ?? 1e9) - (b.pct ?? 1e9) || a.price - b.price);
    return out;
}
const GOAL_WATCH_MIN_VALUE = 3;
// POST /api/goals/:id/vinted-watches { pct, n } → alertes Vinted reliées à la cote pour les n cartes
// manquantes les moins chères (avec une cote), sans doublon, dans la limite de 20 alertes actives
app.post('/api/goals/:id/vinted-watches', requireAdmin, async (req, res) => {
  try {
    const goal = await dbGet('SELECT id FROM goals WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!goal) return res.json({ success: false, error: 'Objectif introuvable' });
    const pct = parseCotePct(req.body.pct) || 80, n = Math.min(20, Math.max(1, parseInt(req.body.n, 10) || 10));
    const { items, cat, cards } = await goalPrices(goal.id);
    const gcById = new Map(cards.map(gc => [gc.id, gc]));
    const watched = new Set((await dbAll('SELECT card_name, card_number FROM vinted_watches WHERE user_id = ?', [req.session.userId]))
      .map(w => normName(w.card_name) + '|' + pricesNumKey(w.card_number)));
    // Cartes à moins de 3 € ignorées : sur Vinted, les frais de port dépassent la carte
    const todo = items.filter(i => !i.obtained && i.value >= GOAL_WATCH_MIN_VALUE && i.catalog).sort((a, b) => a.value - b.value);
    const created = [], skipped = [];
    for (const it of todo) {
      if (created.length >= n) break;
      const c = cat.get(it.id);
      const key = normName(c.card_name) + '|' + pricesNumKey(c.card_number);
      if (watched.has(key)) { skipped.push(c.card_name); continue; }
      const r = await createCoteWatch(req.session.userId, { card: c, variant: watchSegment(gcById.get(it.id)?.variant || 'Normale'), pct });
      if (r.error) { if (/maximum/.test(r.error)) return res.json({ success: created.length > 0, created, skipped: skipped.length, error: r.error }); continue; }
      watched.add(key);
      created.push({ name: c.card_name, number: c.card_number, maxPrice: r.maxPrice });
    }
    res.json({ success: true, created, skipped: skipped.length });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// ── BONNES AFFAIRES eBay SUR TOUT LE CATALOGUE (B4, 5 déc. 2026) ─────────────────────────────
// Annonces eBay déjà suivies (aucun appel eBay) nettement sous une cote FIABLE (confiance haute ou
// moyenne, cotes calculées d'avance) : achat immédiat sous 70 % de la cote, enchère qui finit dans
// moins de 12 h sous 60 %. Même segment que la cote : variante lue dans le titre, carte abîmée
// comparée à la cote « Abîmées », gradées / lots / Jumbo / fausses écartés. Cotes « à vérifier »
// (×3 d'écart avec les annonces) ignorées. Calculé après chaque calcul des cotes et toutes les 2 h,
// en une lecture de la table (pas de requête par carte). Prix sous 25 % de la cote = « suspect »
// (souvent une autre carte) : masqué par défaut.
const DEAL_BIN_PCT = 70, DEAL_AUCTION_PCT = 60, DEAL_AUCTION_MS = 12 * 3600000, DEAL_SUSPECT_PCT = 25;
const DEAL_RELIABLE = new Set(['haute', 'moyenne']);
const DEAL_GROUP_MAX = 3;
const dealNum = n => String(n || '').toLowerCase().replace(/\s+/g, '').split('/').map(p => p.replace(/^([a-z]*)0+(?=\d)/, '$1')).join('/');
const { conditionGroup: dealConditionGroup, ebayBuyerFee: dealBuyerFee } = require('./cote');
// 9 déc. 2026 (revue revendeur) : une annonce n'est montrée que si le Pi l'a vue récemment (achat
// immédiat : 24 h, enchère : 2 h, car son prix monte surtout à la fin). Les annonces de la liste dont
// la dernière lecture est plus ancienne passent en tête de la file de relecture eBay (même quota,
// rien de plus). Gain estimé = cote − (prix + frais de protection acheteur eBay + port estimé).
const DEAL_BIN_FRESH_MS = 24 * 3600000, DEAL_AUCTION_FRESH_MS = 2 * 3600000;
const DEAL_SHIPPING_EUR = 3;
const dealLastSeen = r => Math.max(r.last_seen || 0, r.checked_at || 0);
const dealGain = (cote, price) => Math.round((cote - price - dealBuyerFee(price) - DEAL_SHIPPING_EUR) * 100) / 100;
function queueDealRechecks() {
  const now = Date.now();
  const todo = _ebayDeals.list.filter(d => !d.suspect && (!d.auction || d.endTime > now))
    .filter(d => now - (d.lastSeen || 0) > (d.auction ? 3600000 : 12 * 3600000))
    .slice(0, 60).map(d => d.id);
  let n = 0;
  for (const id of todo.reverse()) if (!_ebaySingleQueue.includes(id)) { _ebaySingleQueue.unshift(id); n++; }
  if (n) console.log(`🏷️ Sous la cote : ${n} annonce(s) à relire en priorité`);
}
setInterval(() => { try { queueDealRechecks(); } catch {} }, 20 * 60000);
let _ebayDeals = { at: 0, list: [], busy: false, ms: 0 };
async function refreshEbayDeals() {
  if (_ebayDeals.busy || !cardCotesFresh()) return;
  _ebayDeals.busy = true;
  const t0 = Date.now();
  try {
    const byNum = new Map();
    for (const c of await allCardCotes()) {
      const segs = {};
      if (c.price && DEAL_RELIABLE.has(c.price.confidence)) segs.Normale = c.price;
      for (const [k, v] of Object.entries(c.variants || {})) if (v && DEAL_RELIABLE.has(v.confidence)) segs[k] = v;
      if (!Object.keys(segs).length) continue;
      // Cote à vérifier (même règle que la page) : pas de bonne affaire calculée dessus
      const ind = indicativeFor(c.name, c.number);
      if (segs.Normale && ind && ind.asks >= 5 && ind.askMedian > 0) {
        const r = segs.Normale.median / ind.askMedian;
        if (r > SUSPECT_RATIO || r < 1 / SUSPECT_RATIO) continue;
      }
      const k = pricesNumKey(c.number);
      if (!byNum.has(k)) byNum.set(k, []);
      byNum.get(k).push({ c, segs, top: Math.max(...Object.values(segs).map(x => x.median)) });
    }
    await yieldLoop();
    const now = Date.now(), fresh = now - DEAL_BIN_FRESH_MS, out = [];
    // Lecture par paquets de 3 000 avec une pause entre chaque : sur le Pi, tout lire d'un coup
    // (plus de 250 000 annonces) bloquait le serveur une dizaine de secondes
    const check = r => {
        const list = byNum.get(pricesNumKey(r.card_number));
        if (!list) return;
        const auction = !!r.end_time;
        if (auction && !(r.end_time > now && r.end_time < now + DEAL_AUCTION_MS)) return;
        const maxPct = auction ? DEAL_AUCTION_PCT : DEAL_BIN_PCT;
        if (!list.some(e => r.price < e.top * maxPct / 100)) return;   // tri rapide avant les contrôles
        if (Math.max(r.last_seen || 0, r.checked_at || 0) < fresh) return;
        const title = r.title || '';
        if (detectGrade(title) || !isUsableSale(title) || OVERSIZE_RE.test(title) || FOREIGN_WORD_RE.test(title) || /\bitaliano\b/i.test(title)) return;
        const tNum = title.match(/(?<![A-Za-z0-9])([A-Za-z]*\d+)\s*\/\s*([A-Za-z]*\d+)(?![A-Za-z0-9])/);
        for (const e of list) {
          if (!sameCard(r.card_name, r.card_number, e.c.name, e.c.number, r.title)) continue;
          // Autre numéro écrit dans le titre (« 41/122 » pour une carte 009/030) : autre carte
          if (tNum && dealNum(`${tNum[1]}/${tNum[2]}`) !== dealNum(e.c.number)) break;
          const variant = listingVariant(title, { nonHolo: !!e.c.holoSplit });
          const low = dealConditionGroup(r.condition || conditionFromText(title)) === 'low';
          const seg = variant !== 'Normale' ? variant : low ? 'Abîmées' : 'Normale';
          const ref = e.segs[seg];
          if (!ref) break;
          const pct = Math.round(r.price / ref.median * 100);
          if (pct >= maxPct) break;
          out.push({ id: r.id, title, price: r.price, url: r.url, image: r.image, auction, bids: r.bid_count, endTime: r.end_time,
            lastSeen: Math.max(r.last_seen || 0, r.checked_at || 0) || null, condition: r.condition || null,
            card: { setId: e.c.setId, setName: e.c.setName, name: e.c.name, number: e.c.number },
            segment: seg, cote: ref.median, confidence: ref.confidence, count: ref.count, pct, suspect: pct < DEAL_SUSPECT_PCT,
            gain: dealGain(ref.median, r.price) });
          break;
        }
    };
    for (let last = 0; ;) {
      const rows = await dbBgAll(
        `SELECT rowid AS rid, id, card_name, card_number, title, price, url, image, bid_count, end_time, last_seen, checked_at, condition
         FROM tracked_listings WHERE rowid > ? AND +status = 'active' AND +source = 'ebay' AND +price > 0   -- « + » : parcours par rowid, pas d'index ni de tri
           AND max(coalesce(last_seen, 0), coalesce(checked_at, 0)) >= ?
         ORDER BY rowid LIMIT 3000`, [last, fresh]);
      if (!rows.length) break;
      for (const r of rows) check(r);
      last = rows[rows.length - 1].rid;
      await new Promise(r => setTimeout(r, 20));
    }
    // Au moins 3 annonces différentes de la même carte sous le seuil : c'est la cote qui est trop
    // haute (ou en baisse), pas une affaire. Groupe retiré et compté à part (à vérifier).
    const groups = new Map();
    for (const d of out) { const k = `${d.card.setId}|${d.card.number}|${d.segment}`; groups.set(k, (groups.get(k) || 0) + (d.suspect ? 0 : 1)); }
    const doubtful = [...groups].filter(([, n]) => n >= DEAL_GROUP_MAX);
    const bad = new Set(doubtful.map(([k]) => k));
    const kept = out.filter(d => !bad.has(`${d.card.setId}|${d.card.number}|${d.segment}`));
    kept.sort((a, b) => a.pct - b.pct);
    _ebayDeals = { at: Date.now(), list: kept, busy: false, ms: Date.now() - t0,
      doubtful: doubtful.map(([k, n]) => { const d = out.find(x => `${x.card.setId}|${x.card.number}|${x.segment}` === k); return { card: d.card, segment: d.segment, cote: d.cote, listings: n }; }) };
    setTimeout(() => { try { queueDealRechecks(); } catch {} }, 1000);
    console.log(`🏷️ Bonnes affaires eBay : ${kept.filter(d => !d.suspect).length} annonces sous la cote (+${kept.filter(d => d.suspect).length} suspectes, ${doubtful.length} cotes à revoir), en ${Math.round((Date.now() - t0) / 1000)} s`);
  } catch (e) { console.error('bonnes affaires eBay:', e.message); }
  finally { _ebayDeals.busy = false; }
}
setInterval(() => refreshEbayDeals(), 2 * 3600000);
// GET /api/ebay-deals?min=&set=&variant=&kind=bin|auction&suspects=1
app.get('/api/ebay-deals', requireAdmin, async (req, res) => {
  try {
    if (!_ebayDeals.at) {
      if (!cardCotesFresh()) return res.json({ success: true, pending: true, list: [], total: 0 });
      refreshEbayDeals();
      return res.json({ success: true, computing: true, list: [], total: 0 });
    }
    const now = Date.now();
    const min = parseFloat(req.query.min) || 0, set = String(req.query.set || ''), variant = String(req.query.variant || '');
    const kind = String(req.query.kind || ''), withSusp = req.query.suspects === '1';
    const minGain = req.query.gain != null && req.query.gain !== '' ? parseFloat(req.query.gain) : null;
    // 9 déc. 2026 : état actuel de chaque annonce relu en base (relectures faites depuis le calcul) :
    // vendue ou retirée = enlevée ; nouveau prix = nouveau pourcentage ; trop ancienne = cachée
    // (enchère pas relue depuis 2 h, achat immédiat pas revu depuis 24 h).
    const ids = _ebayDeals.list.map(d => d.id);
    const cur = new Map();
    for (let i = 0; i < ids.length; i += 500) {
      const part = ids.slice(i, i + 500);
      for (const r of await dbAll(`SELECT id, status, price, bid_count, last_seen, checked_at FROM tracked_listings WHERE id IN (${part.map(() => '?').join(',')})`, part)) cur.set(r.id, r);
    }
    let staleHidden = 0;
    const live = [];
    for (const d0 of _ebayDeals.list) {
      if (d0.auction && !(d0.endTime > now)) continue;    // enchère terminée depuis le calcul
      const r = cur.get(d0.id);
      if (!r || r.status !== 'active' || !(r.price > 0)) continue;
      const d = { ...d0, price: r.price, bids: r.bid_count ?? d0.bids, lastSeen: dealLastSeen(r) || d0.lastSeen };
      d.pct = Math.round(d.price / d.cote * 100);
      d.gain = dealGain(d.cote, d.price);
      d.suspect = d.pct < DEAL_SUSPECT_PCT;
      if (d.pct >= (d.auction ? DEAL_AUCTION_PCT : DEAL_BIN_PCT)) continue;
      if (now - (d.lastSeen || 0) > (d.auction ? DEAL_AUCTION_FRESH_MS : DEAL_BIN_FRESH_MS)) { staleHidden++; continue; }
      live.push(d);
    }
    live.sort((a, b) => a.pct - b.pct);
    const list = live.filter(d => (withSusp || !d.suspect) && d.price >= min && (minGain == null || d.gain >= minGain) && (!set || d.card.setId === set)
      && (!variant || d.segment === variant) && (!kind || (kind === 'auction') === d.auction));
    const sets = new Map();
    for (const d of live) if (withSusp || !d.suspect) sets.set(d.card.setId, d.card.setName);
    res.json({ success: true, at: _ebayDeals.at, ms: _ebayDeals.ms, total: list.length, doubtful: _ebayDeals.doubtful || [], suspects: live.filter(d => d.suspect).length,
      thresholds: { bin: DEAL_BIN_PCT, auction: DEAL_AUCTION_PCT, auctionHours: DEAL_AUCTION_MS / 3600000,
        binFreshH: DEAL_BIN_FRESH_MS / 3600000, auctionFreshH: DEAL_AUCTION_FRESH_MS / 3600000, shipping: DEAL_SHIPPING_EUR },
      staleHidden, rechecking: _ebaySingleQueue.length,
      sets: [...sets].map(([id, name]) => ({ id, name })).sort((a, b) => String(a.name).localeCompare(String(b.name), 'fr')),
      variants: [...new Set(live.map(d => d.segment))].sort(), list: list.slice(0, 400) });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// ── MON STOCK : ACHATS, VENTES ET BÉNÉFICE (C1, 5 déc. 2026) ──────────────────────────────────
// Une ligne = une carte du catalogue (ou saisie libre) + variante, état, quantité, prix et date
// d'achat, statut En collection / En vente / Vendue. À la vente : prix, plateforme, frais, port,
// marge nette, délai de vente. Valeur à la cote lue dans les cotes calculées d'avance ; une carte
// sans cote n'est jamais mêlée au total (comptée à part, ou à sa valeur saisie à la main).
// Frais de vente par défaut à 0 : Vinted ne prend rien au vendeur, eBay.fr non plus pour un
// particulier depuis le 1er sept. 2026 (frais payés par l'acheteur). Modifiable ligne par ligne.
db.run(`CREATE TABLE IF NOT EXISTS stock_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  set_id TEXT, set_name TEXT,
  card_name TEXT NOT NULL, card_number TEXT DEFAULT '',
  variant TEXT DEFAULT 'Normale', condition TEXT DEFAULT 'top',
  qty INTEGER DEFAULT 1,
  buy_price REAL, buy_date TEXT, buy_source TEXT,
  status TEXT DEFAULT 'collection',
  listed_date TEXT,
  sell_price REAL, sell_date TEXT, sell_platform TEXT, sell_fees REAL, sell_shipping REAL,
  manual_value REAL, note TEXT, goal_card_id INTEGER,
  created_at INTEGER, updated_at INTEGER
)`, () => db.run('CREATE INDEX IF NOT EXISTS idx_stock_user ON stock_items(user_id)', () => {}));
const STOCK_STATUS = ['collection', 'vente', 'vendue'];
const STOCK_CONDITIONS = ['top', 'low'];   // top = NM / M / E (cote normale) ; low = abîmée (cote « Abîmées »)
const numOrNull = v => (v === '' || v == null || isNaN(parseFloat(v))) ? null : Math.round(parseFloat(v) * 100) / 100;
const dateOrNull = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null;
const today = () => new Date().toISOString().slice(0, 10);
function stockFields(b, cur = {}) {
  const f = {};
  const set = (k, v) => { if (v !== undefined) f[k] = v; };
  if (b.variant !== undefined) set('variant', VARIANT_CHOICES.includes(b.variant) ? b.variant : 'Normale');
  if (b.condition !== undefined) set('condition', STOCK_CONDITIONS.includes(b.condition) ? b.condition : 'top');
  if (b.qty !== undefined) set('qty', Math.min(999, Math.max(1, parseInt(b.qty, 10) || 1)));
  if (b.buyPrice !== undefined) set('buy_price', numOrNull(b.buyPrice));
  if (b.buyDate !== undefined) set('buy_date', dateOrNull(b.buyDate));
  if (b.buySource !== undefined) set('buy_source', String(b.buySource || '').slice(0, 60) || null);
  if (b.manualValue !== undefined) set('manual_value', numOrNull(b.manualValue));
  if (b.note !== undefined) set('note', String(b.note || '').slice(0, 300) || null);
  if (b.status !== undefined && STOCK_STATUS.includes(b.status)) {
    set('status', b.status);
    if (b.status === 'vente' && !cur.listed_date) set('listed_date', today());
    if (b.status === 'vendue' && !(b.sellDate || cur.sell_date)) set('sell_date', today());
  }
  if (b.listedDate !== undefined) set('listed_date', dateOrNull(b.listedDate));
  if (b.sellPrice !== undefined) set('sell_price', numOrNull(b.sellPrice));
  if (b.sellDate !== undefined) set('sell_date', dateOrNull(b.sellDate));
  if (b.sellPlatform !== undefined) set('sell_platform', ['vinted', 'ebay', 'cardmarket', 'main propre', 'autre'].includes(b.sellPlatform) ? b.sellPlatform : null);
  if (b.sellFees !== undefined) set('sell_fees', numOrNull(b.sellFees));
  if (b.sellShipping !== undefined) set('sell_shipping', numOrNull(b.sellShipping));
  return f;
}
// Cote unitaire d'une ligne du stock : variante, puis « Abîmées » pour une carte abîmée
async function stockValues(items) {
  const cardOf = it => ({ card_name: it.card_name, card_number: it.card_number, set_id: it.set_id, set_name: it.set_name });
  const withSet = items.filter(it => it.set_id);
  const cotes = await cardCotesFor(withSet.map(cardOf));
  const out = new Map();
  withSet.forEach((it, i) => {
    const k = cotes[i];
    if (!k) return;
    const seg = it.variant && it.variant !== 'Normale' ? it.variant : it.condition === 'low' ? 'Abîmées' : 'Normale';
    const s = seg === 'Normale' ? (k.doubt && k.indicative ? null : k.price) : k.variants?.[seg]; // cote à vérifier : indicatif
    if (s) out.set(it.id, { value: s.median, kind: 'ventes', confidence: s.confidence, count: s.count });
    else if (seg === 'Normale' && k.indicative) out.set(it.id, { value: k.indicative.value, kind: 'indicatif' });
  });
  return out;
}
const dayDiff = (a, b) => (a && b) ? Math.round((Date.parse(b) - Date.parse(a)) / 86400000) : null;
function stockRow(it, v) {
  const qty = it.qty || 1;
  const buyTotal = it.buy_price != null ? Math.round(it.buy_price * qty * 100) / 100 : null;
  const row = { id: it.id, setId: it.set_id, setName: it.set_name, name: it.card_name, number: it.card_number, variant: it.variant,
    condition: it.condition, qty, buyPrice: it.buy_price, buyTotal, buyDate: it.buy_date, buySource: it.buy_source, status: it.status,
    listedDate: it.listed_date, manualValue: it.manual_value, note: it.note, goalCardId: it.goal_card_id,
    cote: v || null, value: v ? Math.round(v.value * qty * 100) / 100 : null };
  if (it.status === 'vendue') {
    row.sellPrice = it.sell_price; row.sellDate = it.sell_date; row.sellPlatform = it.sell_platform;
    row.sellFees = it.sell_fees; row.sellShipping = it.sell_shipping;
    if (it.sell_price != null) row.net = Math.round((it.sell_price - (it.sell_fees || 0) - (it.sell_shipping || 0)) * 100) / 100;
    if (row.net != null && buyTotal != null) row.margin = Math.round((row.net - buyTotal) * 100) / 100;
    row.daysToSell = dayDiff(it.listed_date, it.sell_date);
    row.daysHeld = dayDiff(it.buy_date, it.sell_date);
  }
  return row;
}
function stockTotals(rows) {
  const sum = xs => Math.round(xs.reduce((a, x) => a + (x || 0), 0) * 100) / 100;
  const held = rows.filter(r => r.status !== 'vendue');
  const sold = rows.filter(r => r.status === 'vendue');
  const priced = held.filter(r => r.value != null && r.cote.kind === 'ventes');
  const indic = held.filter(r => r.value != null && r.cote.kind === 'indicatif');
  const manual = held.filter(r => r.value == null && r.manualValue != null);
  const unpriced = held.filter(r => r.value == null && r.manualValue == null);
  const latent = priced.filter(r => r.buyTotal != null);
  const delays = sold.map(r => r.daysToSell).filter(d => d != null && d >= 0);
  return {
    held: sum(held.map(r => r.qty)), sold: sum(sold.map(r => r.qty)),
    value: sum(priced.map(r => r.value)), valueCount: priced.length,
    indicative: sum(indic.map(r => r.value)), indicativeCount: indic.length,
    manual: sum(manual.map(r => r.manualValue * r.qty)), manualCount: manual.length,
    unpriced: unpriced.length,
    buyHeld: sum(held.map(r => r.buyTotal)), buyMissing: held.filter(r => r.buyTotal == null).length,
    latent: sum(latent.map(r => r.value - r.buyTotal)), latentCount: latent.length,
    revenue: sum(sold.map(r => r.net)), realized: sum(sold.filter(r => r.margin != null).map(r => r.margin)),
    realizedCount: sold.filter(r => r.margin != null).length,
    avgDaysToSell: delays.length ? Math.round(delays.reduce((a, d) => a + d, 0) / delays.length) : null,
  };
}
app.get('/api/stock', requireAdmin, async (req, res) => {
  try {
    const items = await dbAll('SELECT * FROM stock_items WHERE user_id = ? ORDER BY COALESCE(updated_at, created_at) DESC', [req.session.userId]);
    const vals = await stockValues(items);
    const rows = items.map(it => stockRow(it, vals.get(it.id)));
    res.json({ success: true, items: rows, totals: stockTotals(rows) });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// Recherche dans le catalogue pour l'ajout (même lecture que /cote sur Discord)
app.get('/api/stock/search', requireAdmin, async (req, res) => {
  try {
    const cards = (await findCatalogCards(String(req.query.q || '').slice(0, 100))).slice(0, 12);
    res.json({ success: true, cards: cards.map(c => ({ setId: c.set_id, setName: c.set_name, name: c.card_name, number: c.card_number })) });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.post('/api/stock', requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    let card = null;
    if (b.goalCardId) {
      // Depuis un Objectif (carte cochée « obtenue ») : carte du catalogue de la carte d'objectif
      const gc = await dbGet(`SELECT gc.* FROM goal_cards gc JOIN goals g ON g.id = gc.goal_id WHERE gc.id = ? AND g.user_id = ?`, [b.goalCardId, req.session.userId]);
      if (!gc) return res.json({ success: false, error: "Carte d'objectif introuvable" });
      const c = (await goalCardsToCatalog([gc])).get(gc.id);
      card = c ? { set_id: c.set_id, set_name: c.set_name, card_name: c.card_name, card_number: c.card_number }
               : { set_id: null, set_name: gc.card_series || null, card_name: gc.card_name || gc.card_id, card_number: gc.card_number || '' };
      if (b.variant === undefined) b.variant = watchSegment(gc.variant || 'Normale');
    } else if (b.setId) {
      const c = await dbGet('SELECT card_name, card_number, set_id, set_name FROM auto_series_cards WHERE set_id = ? AND card_number = ?', [String(b.setId).slice(0, 30), String(b.number || '').slice(0, 30)]);
      if (!c) return res.json({ success: false, error: 'Carte absente du catalogue' });
      card = c;
    } else {
      if (!b.name) return res.json({ success: false, error: 'Nom de la carte requis' });
      card = { set_id: null, set_name: String(b.setName || '').slice(0, 80) || null, card_name: String(b.name).slice(0, 150), card_number: String(b.number || '').slice(0, 30) };
    }
    const f = stockFields({ status: 'collection', ...b });
    if (!f.buy_date && b.buyDate === undefined) f.buy_date = today();
    const now = Date.now();
    const cols = ['user_id', 'set_id', 'set_name', 'card_name', 'card_number', 'goal_card_id', 'created_at', 'updated_at', ...Object.keys(f)];
    const vals = [req.session.userId, card.set_id, card.set_name, card.card_name, card.card_number, b.goalCardId || null, now, now, ...Object.values(f)];
    const r = await dbRun(`INSERT INTO stock_items (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, vals);
    res.json({ success: true, id: r.lastID });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.patch('/api/stock/:id', requireAdmin, async (req, res) => {
  try {
    const cur = await dbGet('SELECT * FROM stock_items WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!cur) return res.json({ success: false, error: 'Introuvable' });
    const f = stockFields(req.body || {}, cur);
    if (!Object.keys(f).length) return res.json({ success: true });
    f.updated_at = Date.now();
    await dbRun(`UPDATE stock_items SET ${Object.keys(f).map(k => k + ' = ?').join(', ')} WHERE id = ?`, [...Object.values(f), cur.id]);
    res.json({ success: true });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.delete('/api/stock/:id', requireAdmin, async (req, res) => {
  try {
    const r = await dbRun('DELETE FROM stock_items WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    res.json({ success: r.changes > 0 });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// Export CSV (séparateur « ; », virgule décimale : s'ouvre tel quel dans Excel en français)
app.get('/api/stock.csv', requireAdmin, async (req, res) => {
  try {
    const items = await dbAll('SELECT * FROM stock_items WHERE user_id = ? ORDER BY created_at', [req.session.userId]);
    const vals = await stockValues(items);
    const rows = items.map(it => stockRow(it, vals.get(it.id)));
    const n = x => x == null ? '' : String(x).replace('.', ',');
    const cell = x => { const t = String(x ?? ''); return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const head = ['Carte', 'Numéro', 'Série', 'Variante', 'État', 'Quantité', "Prix d'achat unitaire", "Date d'achat", 'Source', 'Statut',
      'Cote unitaire', 'Type de cote', 'Valeur à la cote', 'Valeur saisie', 'Mise en vente', 'Prix de vente', 'Date de vente', 'Plateforme', 'Frais', 'Port', 'Net', 'Marge', 'Jours pour vendre', 'Note'];
    const lines = rows.map(r => [r.name, r.number, r.setName, r.variant, r.condition === 'low' ? 'Abîmée' : 'NM / M / E', r.qty, n(r.buyPrice), r.buyDate, r.buySource,
      { collection: 'En collection', vente: 'En vente', vendue: 'Vendue' }[r.status], n(r.cote?.value), r.cote?.kind || '', n(r.value), n(r.manualValue), r.listedDate,
      n(r.sellPrice), r.sellDate, r.sellPlatform, n(r.sellFees), n(r.sellShipping), n(r.net), n(r.margin), r.daysToSell ?? '', r.note].map(cell).join(';'));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="mon-stock-${today()}.csv"`);
    res.send('﻿' + [head.join(';'), ...lines].join('\r\n'));
  } catch (e) { res.status(500).send(publicError(e)); }
});
// ── CALCULATEUR DE LOT (C4, 5 déc. 2026) ───────────────────────────────────────────────────────
// Liste collée, une carte par ligne (« 2x Noctali 10/90 reverse », « Pikachu ex 149 abîmée ») :
// carte du catalogue, variante, état, quantité, puis valeur à la cote (ventes, sinon indicatif).
// Lecture seule des cotes calculées d'avance, 200 lignes au plus.
const LOT_VARIANT_WORDS = [
  [/\breverse\s+master\s*ball\b/i, 'Reverse Master Ball'], [/\breverse\s+pok[ée]\s*ball\b/i, 'Reverse Poké Ball'],
  [/\b(reverse|rev)\b/i, 'Reverse'], [/\b(1re|1ere|1ère|premi[eè]re)\s*[ée]d(ition)?\b|\b(ed1|1st\s*edition|first\s*edition)\b|\b[ée]d(ition|\.)?\s*1\b/i, '1re édition'],
  [/\bnon[\s-]?holo\b/i, 'Non holo'], [/\b(holo\s*cosmos|cosmos(\s*holo)?)\b/i, 'Holo Cosmos'], [/\btampon(n[ée]e)?\b|\bstamp(ed)?\b/i, 'Tampon'],
];
function parseLotLine(line) {
  let t = String(line || '').replace(/[•\-–*]\s*/, ' ').trim();
  let qty = 1;
  const q = t.match(/^(\d{1,3})\s*[x×]\s*|\s+[x×]\s*(\d{1,3})$/i);
  if (q) { qty = parseInt(q[1] || q[2], 10); t = t.replace(q[0], ' ').trim(); }
  let variant = 'Normale';
  for (const [re, v] of LOT_VARIANT_WORDS) if (re.test(t)) { variant = v; t = t.replace(re, ' '); break; }
  // 9 déc. 2026 : « holo » seul ne change rien (la version normale d'une carte holo) : mot retiré
  t = t.replace(/\b(holo|holographique)\b/ig, ' ');
  let condition = 'top';
  if (/\b(ab[iî]m[ée]e?s?|played|pli[ée]e?|mauvais\s+[ée]tat)\b/i.test(t)) { condition = 'low'; t = t.replace(/\b(ab[iî]m[ée]e?s?|played|pli[ée]e?|mauvais\s+[ée]tat)\b/ig, ' '); }
  return { qty: Math.min(99, Math.max(1, qty)), variant, condition, query: t.replace(/\s+/g, ' ').trim() };
}
app.post('/api/lot', requireAdmin, async (req, res) => {
  try {
    const lines = (Array.isArray(req.body.lines) ? req.body.lines : String(req.body.text || '').split(/\r?\n/))
      .map(l => String(l).slice(0, 150)).filter(l => l.trim()).slice(0, 200);
    const items = [];
    for (const raw of lines) {
      await yieldLoop();
      const p = parseLotLine(raw);
      const cards = p.query ? await findCatalogCards(p.query) : [];
      const c = cards[0];
      const it = { line: raw, ...p, matches: cards.length };
      if (c) {
        it.card = { setId: c.set_id, setName: c.set_name, name: c.card_name, number: c.card_number };
        const [k] = await cardCotesFor([c]);
        // « non holo » sur une carte qui n'existe pas en holo et non holo : c'est la version normale
        if (p.variant === 'Non holo' && !k?.holoSplit) { p.variant = 'Normale'; it.variant = 'Normale'; }
        const seg = p.variant !== 'Normale' ? p.variant : p.condition === 'low' ? 'Abîmées' : 'Normale';
        const st = seg === 'Normale' ? k?.price : k?.variants?.[seg];
        let v = st ? { value: st.median, kind: 'ventes', confidence: st.confidence, count: st.count } : null;
        // Cote à vérifier (1 ou 2 ventes très loin des annonces) : l'ordre de grandeur des annonces à la place
        if (v && seg === 'Normale' && k?.doubt && k?.indicative) v = { value: k.indicative.value, kind: 'indicatif', doubtSales: st.median };
        if (!v && seg === 'Normale' && k?.indicative) v = { value: k.indicative.value, kind: 'indicatif' };
        // Abîmée sans cote « Abîmées » : la cote en bon état est donnée comme repère, sans être comptée
        if (!v && seg === 'Abîmées' && k?.price && !k?.doubt) it.refNormal = k.price.median;
        if (!v && p.variant !== 'Normale') { const ind = await variantIndicative(c, p.variant); if (ind) v = { value: ind.value, kind: 'indicatif' }; }
        // 9 déc. 2026 : abîmée sans cote « Abîmées » : repère à 50 % de la cote en bon état, compté avec
        // l'indicatif (case « Compter l'indicatif »), jamais avec la cote sur ventes
        if (!v && it.refNormal) v = { value: Math.round(it.refNormal * 0.5 * 100) / 100, kind: 'indicatif', damagedRef: true };
        if (v) Object.assign(it, v, { total: Math.round(v.value * p.qty * 100) / 100 });
      }
      items.push(it);
    }
    const sum = xs => Math.round(xs.reduce((a, x) => a + x, 0) * 100) / 100;
    const sales = items.filter(i => i.kind === 'ventes'), ind = items.filter(i => i.kind === 'indicatif');
    res.json({ success: true, items, totals: {
      cards: sum(items.map(i => i.qty)), sales: sum(sales.map(i => i.total)), salesCount: sales.length,
      indicative: sum(ind.map(i => i.total)), indicativeCount: ind.length,
      unpriced: items.filter(i => i.card && !i.kind).length, unknown: items.filter(i => !i.card).length } });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// ── PAGE MARCHÉ ET ALERTES DE VARIATION (C3, 5 déc. 2026) ─────────────────────────────────────
// Lu dans les cotes calculées d'avance et les ventes déjà en base, une fois par heure au plus.
// Hausses / baisses : cartes à cote fiable (haute ou moyenne, 5 ventes ou plus) seulement.
// Plus vendues : ventes des 30 derniers jours regroupées par carte. Plus rapides : délai médian
// entre la mise en ligne d'une annonce suivie et sa vente (au moins 3 ventes en 60 jours).
const MARKET_MIN_PRICE = 2, MARKET_MIN_SALES = 5, MARKET_ALERT_PCT = 15, MARKET_ALERT_REPEAT_MS = 7 * 86400000;
let _market = null; // { at, data }
let _marketPending = null;
function refreshMarket() {
  if (!_marketPending) _marketPending = computeMarket().then(data => { _market = { at: Date.now(), data }; })
    .finally(() => { _marketPending = null; });
  return _marketPending;
}
async function computeMarket() {
  const t0 = Date.now();
  const all = await allCardCotes();
  const reliable = all.filter(c => c.price && DEAL_RELIABLE.has(c.price.confidence) && c.price.count >= MARKET_MIN_SALES);
  // Cartes de moins de 2 € écartées des hausses / baisses (9 déc. 2026) : « +58 % » sur une carte à 1 €, c'est 37 centimes
  const pick = (k, dir) => reliable.filter(c => c.price[k] != null && c.price.median >= MARKET_MIN_PRICE && (dir > 0 ? c.price[k] >= 5 : c.price[k] <= -5))
    .sort((a, b) => dir * (b.price[k] - a.price[k])).slice(0, 15)
    .map(c => ({ name: c.name, number: c.number, setId: c.setId, setName: c.setName, median: c.price.median, count: c.price.count, confidence: c.price.confidence, trend: c.price[k] }));
  await yieldLoop();
  // Plus vendues sur 30 jours : ventes retenues (non écartées) regroupées par numéro + nom
  const since = Date.now() - 30 * 86400000;
  const groups = new Map();
  const data = await pricesSoldRows();
  for (const r of data.rows) {
    const at = parseSoldDate(r.sold_date, r.created_at);
    if (!at || at < since || detectGrade(r.title || '')) continue;
    const k = pricesNumKey(r.card_number) + '|' + normName(r.card_name);
    const g = groups.get(k) || groups.set(k, { name: r.card_name, number: r.card_number, n: 0, sum: 0 }).get(k);
    g.n++; g.sum += r.price || 0;
  }
  const byCount = [...groups.values()].sort((a, b) => b.n - a.n);
  const bySet = new Map();
  const top = [];
  for (const g of byCount.slice(0, 300)) {
    await yieldLoop();
    const c = await catalogCardFor(null, g.number, g.name);
    if (top.length < 20) top.push({ name: c?.card_name || g.name, number: c?.card_number || g.number, setId: c?.set_id || null, setName: c?.set_name || '', sales: g.n, avg: Math.round(g.sum / g.n * 100) / 100 });
    if (c) { const s = bySet.get(c.set_id) || bySet.set(c.set_id, { setId: c.set_id, setName: c.set_name, sales: 0, cards: 0 }).get(c.set_id); s.sales += g.n; s.cards++; }
  }
  // Plus rapides : annonces suivies vendues en 60 jours
  const sold = await dbBgAll(`SELECT card_name, card_number, title, first_seen, sold_at FROM tracked_listings
                            WHERE status = 'sold' AND sold_at > ? AND first_seen > 0`, [Date.now() - 60 * 86400000]);
  const speed = new Map();
  for (const r of sold) {
    if (detectGrade(r.title || '')) continue;
    const d = (r.sold_at - r.first_seen) / 86400000;
    if (d < 0) continue;
    const k = pricesNumKey(r.card_number) + '|' + normName(r.card_name);
    (speed.get(k) || speed.set(k, { name: r.card_name, number: r.card_number, days: [] }).get(k)).days.push(d);
  }
  const fastest = [...speed.values()].filter(g => g.days.length >= 3).map(g => {
    const s = g.days.sort((a, b) => a - b);
    return { name: g.name, number: g.number, sold: s.length, days: Math.round(s[Math.floor((s.length - 1) / 2)] * 10) / 10 };
  }).sort((a, b) => a.days - b.days || b.sold - a.sold).slice(0, 20);
  for (const f of fastest) { const c = await catalogCardFor(null, f.number, f.name); if (c) Object.assign(f, { name: c.card_name, number: c.card_number, setId: c.set_id, setName: c.set_name }); }
  return {
    reliable: reliable.length, salesGroups: groups.size,
    up7: pick('trend7', 1), down7: pick('trend7', -1), up30: pick('trend30', 1), down30: pick('trend30', -1),
    topCards: top, topSets: [...bySet.values()].sort((a, b) => b.sales - a.sales).slice(0, 15),
    fastest, ms: Date.now() - t0,
  };
}
app.get('/api/market', requireAdmin, async (req, res) => {
  try {
    if (!cardCotesFresh()) return res.json({ success: true, pending: true });
    // 9 déc. 2026 : le calcul prenait ~26 s sur le Pi au premier affichage de chaque heure. Il est
    // fait d'avance (après le calcul des cotes) et, passé 1 h, la page reçoit tout de suite le
    // dernier résultat pendant que le nouveau se calcule en fond.
    const stale = !_market || Date.now() - _market.at > 3600000 || (req.query.force && Date.now() - _market.at > 60000);
    if (stale && !_market) await refreshMarket();
    else if (stale) refreshMarket().catch(e => console.error('marché:', e.message));
    res.json({ success: true, at: _market.at, ...(_market.data) });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// Alertes de variation : carte suivie ou manquante d'un objectif dont la cote (fiable) a bougé de
// plus de 15 % sur 7 jours. Message privé Discord au compte renseigné (Alertes Vinted > Ton ID
// Discord), au plus une fois par carte et par semaine. Après chaque calcul complet des cotes.
db.run(`CREATE TABLE IF NOT EXISTS market_alerts_sent (card_key TEXT PRIMARY KEY, at INTEGER NOT NULL, trend REAL)`);
async function sendMarketAlerts() {
  if (!discordClient || !discordReady) return;
  const users = await dbAll(`SELECT c.user_id, c.discord_user_id FROM vinted_ping_config c JOIN users u ON u.id = c.user_id WHERE u.role = 'admin'`);
  for (const u of users) {
    // Cartes à surveiller : suivies + manquantes des objectifs
    const wanted = [];
    for (const t of loadTracking().filter(t => !t.userId || t.userId === u.user_id)) {
      const c = await catalogCardFor(null, t.cardNumber, t.cardName);
      if (c) wanted.push({ c, variant: trackingVariant(t), why: 'suivie' });
    }
    for (const g of await dbAll('SELECT id, name FROM goals WHERE user_id = ?', [u.user_id])) {
      const cards = await dbAll('SELECT * FROM goal_cards WHERE goal_id = ? AND obtained = 0', [g.id]);
      const cat = await goalCardsToCatalog(cards);
      for (const gc of cards) { const c = cat.get(gc.id); if (c) wanted.push({ c, variant: goalVariantSegment(gc.variant), why: 'objectif ' + g.name }); }
    }
    if (!wanted.length) continue;
    const cotes = await cardCotesFor(wanted.map(w => w.c));
    const lines = [], seen = new Set();
    for (let i = 0; i < wanted.length; i++) {
      const w = wanted[i], k = cotes[i];
      const s = w.variant === 'Normale' ? k?.price : k?.variants?.[w.variant];
      if (!s || !DEAL_RELIABLE.has(s.confidence) || s.count < MARKET_MIN_SALES || s.trend7 == null || Math.abs(s.trend7) < MARKET_ALERT_PCT) continue;
      const key = `${u.user_id}|${cardCoteKey(w.c)}|${w.variant}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const last = await dbGet('SELECT at FROM market_alerts_sent WHERE card_key = ?', [key]);
      if (last && Date.now() - last.at < MARKET_ALERT_REPEAT_MS) continue;
      await dbRun('INSERT OR REPLACE INTO market_alerts_sent (card_key, at, trend) VALUES (?,?,?)', [key, Date.now(), s.trend7]);
      lines.push(`${s.trend7 > 0 ? '📈' : '📉'} **${w.c.card_name} ${w.c.card_number}**${w.variant !== 'Normale' ? ' (' + w.variant + ')' : ''} · ${w.c.set_name} : ${s.trend7 > 0 ? '+' : ''}${String(s.trend7).replace('.', ',')} % sur 7 j, cote ${dEur(s.median)} (${w.why})`);
    }
    if (!lines.length) continue;
    try {
      const user = await discordClient.users.fetch(u.discord_user_id);
      await user.send(dCut(`**Cotes qui bougent** (plus de ${MARKET_ALERT_PCT} % sur 7 jours)\n` + lines.join('\n')));
      console.log(`📈 Alertes de variation : ${lines.length} carte(s) envoyée(s)`);
    } catch (e) { console.error('alertes de variation:', e.message); }
  }
}
// ── RAPPORT HEBDOMADAIRE PAR SÉRIE SUR DISCORD (7 déc. 2026) ─────────────────────────────────
// Un rapport posté dans le salon de CHAQUE série (pas par bloc) : valeur du set et son évolution,
// ventes de la semaine, hausses / baisses (cotes fiables), plus vendues, plus chères.
// Salon retrouvé par son nom dans les catégories « Bloc … » (voir rapports-series.js), jamais d'ID
// en dur ; une association faite à la main sur le site (Réglages > Discord) l'emporte.
// Par défaut : désactivé tant que l'utilisateur ne l'a pas activé, lundi 9 h, séries sans cote ni
// vente sautées. Envoi étalé (un salon toutes les 20 s) pour ne pas charger le Pi ni Discord.
const setReports = require('./rapports-series');
db.run(`CREATE TABLE IF NOT EXISTS set_report_config (
  id INTEGER PRIMARY KEY CHECK (id = 1), enabled INTEGER DEFAULT 0, weekday INTEGER DEFAULT 1,
  hour INTEGER DEFAULT 9, skip_empty INTEGER DEFAULT 1, last_run INTEGER DEFAULT 0
)`, () => db.run('INSERT OR IGNORE INTO set_report_config (id) VALUES (1)'));
// channel_id '' = « ne pas envoyer » choisi à la main ; série absente = association automatique
db.run(`CREATE TABLE IF NOT EXISTS set_report_channels (set_id TEXT PRIMARY KEY, channel_id TEXT NOT NULL)`);
// Dernier rapport de chaque série : valeurs des cartes, pour l'évolution d'une semaine à l'autre
db.run(`CREATE TABLE IF NOT EXISTS set_report_history (set_id TEXT PRIMARY KEY, at INTEGER NOT NULL, snapshot TEXT NOT NULL, channel_id TEXT)`);
const SET_REPORT_GAP_MS = 20000;
let _setReportRun = null;   // { started, done, total, sent, skipped, errors } pendant un envoi

async function setReportSets() {
  return dbAll(`SELECT set_id AS setId, MAX(set_name) AS setName, MAX(release_date) AS releaseDate, COUNT(*) AS cards
                FROM auto_series_cards WHERE release_date <= date('now') GROUP BY set_id ORDER BY MAX(release_date) DESC`);
}
// Séries avec leur salon : [{ setId, setName, releaseDate, cards, channelId, channelName, how }]
// how : 'manuel' | 'auto' | 'off' (désactivé à la main) | null (aucun salon trouvé)
async function setReportTargets() {
  const sets = await setReportSets();
  const channels = cachedChannels.length ? cachedChannels : await refreshChannels();
  const auto = setReports.matchSetChannels(sets, channels);
  const manual = new Map((await dbAll('SELECT set_id, channel_id FROM set_report_channels')).map(r => [r.set_id, r.channel_id]));
  const byId = new Map(channels.map(c => [c.id, c]));
  return sets.map(s => {
    if (manual.has(s.setId)) {
      const id = manual.get(s.setId);
      if (!id) return { ...s, channelId: null, channelName: null, how: 'off' };
      return { ...s, channelId: id, channelName: byId.get(id)?.name || '(salon supprimé ?)', how: 'manuel' };
    }
    const a = auto.get(s.setId);
    return a ? { ...s, channelId: a.channel.id, channelName: a.channel.name, how: 'auto' } : { ...s, channelId: null, channelName: null, how: null };
  });
}
async function buildSetReportFor(set) {
  const cards = await dbAll('SELECT card_name, card_number, set_id, set_name FROM auto_series_cards WHERE set_id = ?', [set.setId]);
  const cotes = await cardCotesFor(cards);
  // Ventes non gradées des 14 derniers jours (semaine en cours + précédente)
  const since = Date.now() - 14 * 86400000;
  const data = await pricesSoldRows();
  const seen = new Set(), sales = [];
  for (const c of cards) {
    for (const r of data.byNum.get(pricesNumKey(c.card_number)) || []) {
      if (seen.has(r) || !sameCard(r.card_name, r.card_number, c.card_name, c.card_number, r.title)) continue;
      if (detectGrade(r.title || '') || !isUsableSale(r.title || '')) continue;
      const at = parseSoldDate(r.sold_date, r.created_at);
      if (!at || at < since) continue;
      seen.add(r);
      sales.push({ name: c.card_name, number: c.card_number, price: require('./cote').sellerPrice(r.price, r.source || ''), at });
    }
    await yieldLoop();
  }
  const prev = await dbGet('SELECT snapshot FROM set_report_history WHERE set_id = ?', [set.setId]);
  return setReports.buildSetReport({
    setName: set.setName, totalCards: cards.length, cotes: cotes.filter(Boolean), sales,
    previous: prev ? JSON.parse(prev.snapshot) : null,
  });
}
function setReportEmbed(rep) {
  return new EmbedBuilder().setTitle(rep.title.slice(0, 256)).setDescription(rep.description).setColor(0x3B82F6)
    .addFields(rep.fields).setTimestamp().setFooter({ text: 'PokéBot • rapport hebdomadaire de la série' });
}
// Envoie le rapport d'une série dans son salon. save = false : essai (l'historique ne bouge pas).
async function sendSetReport(set, channelId, { save = true } = {}) {
  if (!discordClient || !discordReady) throw new Error('Bot Discord non connecté');
  const rep = await buildSetReportFor(set);
  const channel = await discordClient.channels.fetch(channelId);
  await channel.send({ embeds: [setReportEmbed(rep)] });
  if (save) await dbRun('INSERT OR REPLACE INTO set_report_history (set_id, at, snapshot, channel_id) VALUES (?,?,?,?)',
    [set.setId, Date.now(), JSON.stringify(rep.snapshot), channelId]);
  return rep;
}
async function runSetReports() {
  if (_setReportRun) return;
  const cfg = await dbGet('SELECT * FROM set_report_config WHERE id = 1');
  const targets = (await setReportTargets()).filter(t => t.channelId);
  _setReportRun = { started: Date.now(), done: 0, total: targets.length, sent: 0, skipped: 0, errors: 0 };
  await dbRun('UPDATE set_report_config SET last_run = ? WHERE id = 1', [Date.now()]);
  try {
    for (const t of targets) {
      try {
        const rep = await buildSetReportFor(t);
        if (rep.empty && cfg?.skip_empty) { _setReportRun.skipped++; continue; }
        const channel = await discordClient.channels.fetch(t.channelId);
        await channel.send({ embeds: [setReportEmbed(rep)] });
        await dbRun('INSERT OR REPLACE INTO set_report_history (set_id, at, snapshot, channel_id) VALUES (?,?,?,?)',
          [t.setId, Date.now(), JSON.stringify(rep.snapshot), t.channelId]);
        _setReportRun.sent++;
        await new Promise(r => setTimeout(r, SET_REPORT_GAP_MS));
      } catch (e) { _setReportRun.errors++; console.error(`rapport ${t.setName}:`, e.message); }
      finally { _setReportRun.done++; }
    }
    console.log(`📰 Rapports par série : ${_setReportRun.sent} envoyés, ${_setReportRun.skipped} sans données, ${_setReportRun.errors} erreurs`);
  } finally { _setReportRun = null; }
}
// Toutes les 10 min : le jour et l'heure choisis (heure de la machine), une fois par jour,
// seulement quand les cotes du jour sont calculées (sinon on réessaie au passage suivant).
setInterval(async () => {
  try {
    if (_setReportRun || !discordReady || !cardCotesFresh()) return;
    const cfg = await dbGet('SELECT * FROM set_report_config WHERE id = 1');
    if (!cfg?.enabled) return;
    const now = new Date(), dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (now.getDay() !== cfg.weekday || now.getHours() < cfg.hour || (cfg.last_run || 0) >= dayStart) return;
    runSetReports().catch(e => console.error('rapports par série:', e.message));
  } catch (e) { console.error('rapports par série:', e.message); }
}, 10 * 60000);

app.get('/api/set-reports', requireAdmin, async (req, res) => {
  try {
    const cfg = await dbGet('SELECT enabled, weekday, hour, skip_empty AS skipEmpty, last_run AS lastRun FROM set_report_config WHERE id = 1');
    const last = new Map((await dbAll('SELECT set_id, at FROM set_report_history')).map(r => [r.set_id, r.at]));
    const sets = (await setReportTargets()).map(t => ({ ...t, lastSent: last.get(t.setId) || null }));
    res.json({ success: true, config: cfg, sets, running: _setReportRun, ready: discordReady });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
app.post('/api/set-reports/config', requireAdmin, async (req, res) => {
  const { enabled, weekday, hour, skipEmpty } = req.body || {};
  const wd = parseInt(weekday, 10), h = parseInt(hour, 10);
  if (!(wd >= 0 && wd <= 6) || !(h >= 0 && h <= 23)) return res.json({ success: false, error: 'Jour ou heure invalide' });
  try {
    await dbRun('UPDATE set_report_config SET enabled = ?, weekday = ?, hour = ?, skip_empty = ? WHERE id = 1', [enabled ? 1 : 0, wd, h, skipEmpty ? 1 : 0]);
    res.json({ success: true });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// Association à la main : channelId = ID d'un salon, '' = ne pas envoyer, null = revenir à l'automatique
app.post('/api/set-reports/channel', requireAdmin, async (req, res) => {
  const { setId, channelId } = req.body || {};
  if (!setId || typeof setId !== 'string') return res.json({ success: false, error: 'Série manquante' });
  try {
    if (channelId === null || channelId === undefined) await dbRun('DELETE FROM set_report_channels WHERE set_id = ?', [setId]);
    else {
      if (channelId && !(await isValidGuildChannel(channelId))) return res.json({ success: false, error: 'Salon Discord invalide' });
      await dbRun('INSERT OR REPLACE INTO set_report_channels (set_id, channel_id) VALUES (?, ?)', [setId, channelId]);
    }
    res.json({ success: true });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// Essai : rapport d'une série envoyé dans le salon choisi (#test-bot) ou dans le sien, sans toucher à l'historique
app.post('/api/set-reports/test', requireAdmin, async (req, res) => {
  const { setId, channelId } = req.body || {};
  try {
    const t = (await setReportTargets()).find(x => x.setId === setId);
    if (!t) return res.json({ success: false, error: 'Série introuvable' });
    const target = channelId || t.channelId;
    if (!target) return res.json({ success: false, error: 'Aucun salon pour cette série' });
    if (!(await isValidGuildChannel(target))) return res.json({ success: false, error: 'Salon Discord invalide' });
    await sendSetReport(t, target, { save: false });
    res.json({ success: true });
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// Envoi immédiat de tous les rapports (en arrière-plan, étalé)
app.post('/api/set-reports/run', requireAdmin, (req, res) => {
  if (!discordReady) return res.json({ success: false, error: 'Bot Discord non connecté' });
  if (_setReportRun) return res.json({ success: false, error: 'Envoi déjà en cours' });
  if (!cardCotesFresh()) return res.json({ success: false, error: 'Cotes du jour pas encore calculées, réessaie plus tard' });
  runSetReports().catch(e => console.error('rapports par série:', e.message));
  res.json({ success: true });
});

// GET /api/goals-summary → pour l'Accueil : reste à acheter et bonnes affaires par objectif (cache 30 min)
// Calcul toujours en arrière-plan, jamais dans la requête : sur le Pi il peut prendre plusieurs minutes
// tant que les cotes ne sont pas calculées d'avance (premier démarrage), et il bloquait tout le site.
let _goalsSummary = null;                 // { at, user, data }
let _goalsSummaryBusy = false;
async function refreshGoalsSummary(userId) {
  if (_goalsSummaryBusy || !cardCotesFresh()) return;
  _goalsSummaryBusy = true;
  try {
    const goals = await dbAll('SELECT id, name FROM goals WHERE user_id = ? ORDER BY created_at DESC', [userId]);
    const out = [];
    for (const g of goals) {
      const { totals } = await goalPrices(g.id);
      const deals = totals.missing ? (await goalDeals(g.id)).filter(d => !d.suspect && d.pct != null && d.pct <= 85) : [];
      out.push({ id: g.id, name: g.name, totals, deals: deals.length, best: deals[0] || null });
      await new Promise(r => setTimeout(r, 50));   // laisse passer les autres requêtes
    }
    _goalsSummary = { at: Date.now(), user: userId, data: { success: true, goals: out } };
  } catch (e) { console.error('résumé des objectifs:', e.message); }
  finally { _goalsSummaryBusy = false; }
}
app.get('/api/goals-summary', requireAdmin, (req, res) => {
  const uid = req.session.userId;
  const mine = _goalsSummary && _goalsSummary.user === uid ? _goalsSummary : null;
  if (!cardCotesFresh()) return res.json(mine ? mine.data : { success: true, pending: true });
  if (!mine || Date.now() - mine.at > 30 * 60_000) refreshGoalsSummary(uid);
  res.json(mine ? mine.data : { success: true, pending: true });
});

app.post('/api/goals/:id/cards', requireAdmin, async (req, res) => {
  if (_goalsSummary) _goalsSummary.at = 0;   // recalcul au prochain passage, l'ancien reste affiché
  const { cards } = req.body;
  if (!Array.isArray(cards) || cards.length === 0) return res.json({ success: false, error: 'Aucune carte' });
  try {
    const goal = await dbGet('SELECT id FROM goals WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!goal) return res.json({ success: false, error: 'Objectif introuvable' });
    let added = 0;
    for (const c of cards.slice(0, 1000)) {
      if (!c.id || !c.name) continue;
      const variant = (typeof c.variant === 'string' && c.variant.trim()) ? c.variant.trim().slice(0, 40) : 'Normal';
      const releaseDate = (typeof c.releaseDate === 'string') ? c.releaseDate.slice(0, 20) : '';
      try {
        await dbRun(
          'INSERT OR IGNORE INTO goal_cards (goal_id, card_id, card_name, card_number, card_series, card_image, card_release_date, variant) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [goal.id, String(c.id).slice(0, 50), String(c.name).slice(0, 100), String(c.number || '').slice(0, 20), String(c.series || '').slice(0, 100), String(c.image || '').slice(0, 300), releaseDate, variant]
        );
        added++;
      } catch(_) {}
    }
    goalSnapshot(goal.id);
    res.json({ success: true, added });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.delete('/api/goals/:id/cards/:cardId', requireAdmin, async (req, res) => {
  if (_goalsSummary) _goalsSummary.at = 0;   // recalcul au prochain passage, l'ancien reste affiché
  try {
    const goal = await dbGet('SELECT id FROM goals WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!goal) return res.json({ success: false, error: 'Objectif introuvable' });
    const variant = req.body?.variant || null;
    if (variant) {
      await dbRun('DELETE FROM goal_cards WHERE goal_id = ? AND card_id = ? AND variant = ?', [goal.id, req.params.cardId, variant]);
    } else {
      await dbRun('DELETE FROM goal_cards WHERE goal_id = ? AND card_id = ?', [goal.id, req.params.cardId]);
    }
    goalSnapshot(goal.id);
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.patch('/api/goals/:id/cards/:cardId', requireAdmin, async (req, res) => {
  if (_goalsSummary) _goalsSummary.at = 0;   // recalcul au prochain passage, l'ancien reste affiché
  try {
    const goal = await dbGet('SELECT id FROM goals WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!goal) return res.json({ success: false, error: 'Objectif introuvable' });
    const obtained = req.body.obtained ? 1 : 0;
    const variant = req.body?.variant || 'Normal';
    await dbRun(
      'UPDATE goal_cards SET obtained = ?, obtained_at = ? WHERE goal_id = ? AND card_id = ? AND variant = ?',
      [obtained, obtained ? Date.now() : null, goal.id, req.params.cardId, variant]
    );
    goalSnapshot(goal.id);
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// ── ALERTES VINTED ─────────────────────────────────────────────────────────
// Fréquence de scan par alerte, en SECONDES — librement réglable (mini 15s,
// maxi 1 semaine). En dessous de 1 min sur beaucoup d'alertes à la fois, le
// volume de requêtes vers Vinted augmente vite — à utiliser avec parcimonie.
const VINTED_CHECK_INTERVAL_MIN = 15;
const VINTED_CHECK_INTERVAL_MAX = 604800;
function clampVintedInterval(v) {
  const n = parseInt(v);
  if (isNaN(n)) return 900;
  return Math.min(VINTED_CHECK_INTERVAL_MAX, Math.max(VINTED_CHECK_INTERVAL_MIN, n));
}

// ── ALERTES VINTED RELIÉES À LA COTE (B5, 5 déc. 2026) ────────────────────────────────────────
// Prix max = X % de la cote de la carte (variante comprise), recalculé chaque nuit après les cotes
// calculées d'avance. Cote sur ventes, sinon indicatif d'après les annonces. Chaque alerte lit
// Vinted : 20 alertes actives au plus, et 15 min minimum entre deux lectures pour celles-ci.
const VINTED_WATCH_MAX = 20, VINTED_COTE_MIN_INTERVAL = 900;
db.run(`ALTER TABLE vinted_watches ADD COLUMN cote_pct INTEGER`, () => {});
db.run(`ALTER TABLE vinted_watches ADD COLUMN cote_set TEXT`, () => {});
db.run(`ALTER TABLE vinted_watches ADD COLUMN cote_variant TEXT`, () => {});
db.run(`ALTER TABLE vinted_watches ADD COLUMN cote_value REAL`, () => {});
db.run(`ALTER TABLE vinted_watches ADD COLUMN cote_kind TEXT`, () => {});
db.run(`ALTER TABLE vinted_watches ADD COLUMN cote_at INTEGER`, () => {});
const watchSegment = v => VARIANT_CHOICES.includes(v) ? v : goalVariantSegment(v);
async function catalogCardFor(setId, number, name) {
  let card = setId ? await dbGet('SELECT card_name, card_number, set_id, set_name FROM auto_series_cards WHERE set_id = ? AND card_number = ?', [setId, number]) : null;
  if (!card && name) {
    const rows = await dbAll(`SELECT card_name, card_number, set_id, set_name FROM auto_series_cards
                              WHERE lower(ltrim(trim(substr(card_number, 1, instr(card_number || '/', '/') - 1)), '0')) = ?`, [pricesNumKey(number)]);
    card = rows.find(r => (!setId || r.set_id === setId) && sameCard(r.card_name, r.card_number, name, number)) || null;
  }
  return card;
}
// Valeur d'une carte du catalogue pour une variante : { value, kind: 'ventes' | 'indicatif', ... } ou null
async function cardValueFor(card, variant) {
  const seg = watchSegment(variant || 'Normale');
  const [cote] = await cardCotesFor([card]);
  const s = seg === 'Normale' ? (cote?.doubt && cote?.indicative ? null : cote?.price) : cote?.variants?.[seg]; // cote à vérifier : indicatif
  if (s) return { value: s.median, kind: 'ventes', count: s.count, confidence: s.confidence };
  if (seg === 'Normale' && cote?.indicative) return { value: cote.indicative.value, kind: 'indicatif' };
  const ind = seg !== 'Normale' ? await variantIndicative(card, seg) : null;
  return ind ? { value: ind.value, kind: 'indicatif' } : null;
}
const coteMaxPrice = (value, pct) => Math.max(0.5, Math.round(value * pct) / 100);
function parseCotePct(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = parseInt(v, 10);
  return n >= 10 && n <= 150 ? n : NaN;
}
// Masque / restaure les annonces déjà trouvées quand la fourchette de prix change
async function applyWatchPriceRange(watchId, price, minP) {
  const pruned = await dbRun(
    `UPDATE vinted_alerts SET dismissed = 1, auto_dismissed = 1
     WHERE watch_id = ? AND dismissed = 0 AND (price > ?${minP != null ? ' OR price < ?' : ''})`,
    minP != null ? [watchId, price, minP] : [watchId, price]);
  const restored = await dbRun(
    `UPDATE vinted_alerts SET dismissed = 0, auto_dismissed = 0
     WHERE watch_id = ? AND dismissed = 1 AND auto_dismissed = 1
     AND price <= ?${minP != null ? ' AND price >= ?' : ''}`,
    minP != null ? [watchId, price, minP] : [watchId, price]);
  return { pruned: pruned.changes, restored: restored.changes };
}
const enabledWatchCount = async userId => (await dbGet('SELECT COUNT(*) AS n FROM vinted_watches WHERE user_id = ? AND enabled = 1', [userId]))?.n || 0;
// Recalcul nocturne des prix max reliés à la cote
async function refreshCoteWatches() {
  const watches = await dbAll('SELECT * FROM vinted_watches WHERE cote_pct IS NOT NULL');
  let n = 0;
  for (const w of watches) {
    await yieldLoop();
    const card = await catalogCardFor(w.cote_set, w.card_number, w.card_name);
    const v = card ? await cardValueFor(card, w.cote_variant) : null;
    if (!v) continue;                                   // plus de cote : on garde le dernier prix max
    const max = coteMaxPrice(v.value, w.cote_pct);
    if (w.min_price != null && w.min_price >= max) continue;
    await dbRun('UPDATE vinted_watches SET max_price = ?, cote_value = ?, cote_kind = ?, cote_at = ? WHERE id = ?', [max, v.value, v.kind, Date.now(), w.id]);
    if (max !== w.max_price) { await applyWatchPriceRange(w.id, max, w.min_price); n++; }
  }
  if (watches.length) console.log(`🔔 Alertes Vinted reliées à la cote : ${watches.length} recalculées, ${n} prix max changés`);
}
// Crée une alerte reliée à la cote (fiche carte, Objectifs). Renvoie { id } ou { error }.
async function createCoteWatch(userId, { card, variant, pct, channelId, pingOnAlert, referenceImage, interval }) {
  if (await enabledWatchCount(userId) >= VINTED_WATCH_MAX) return { error: `${VINTED_WATCH_MAX} alertes actives au maximum (mets-en une en pause ou supprime-la)` };
  const v = await cardValueFor(card, variant);
  if (!v) return { error: 'Pas de cote pour cette carte' };
  const max = coteMaxPrice(v.value, pct);
  const seg = watchSegment(variant || 'Normale');
  const r = await dbRun(
    `INSERT INTO vinted_watches (user_id, card_name, card_number, max_price, channel_id, reference_image, check_interval_seconds, ping_on_alert,
                                 cote_pct, cote_set, cote_variant, cote_value, cote_kind, cote_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [userId, card.card_name, card.card_number, max, channelId || null, referenceImage || null, Math.max(VINTED_COTE_MIN_INTERVAL, interval || 0), pingOnAlert ? 1 : 0,
     pct, card.set_id, seg, v.value, v.kind, Date.now()]);
  return { id: r.lastID, maxPrice: max, value: v.value, kind: v.kind };
}
app.get('/api/vinted-watches', requireAdmin, async (req, res) => {
  try {
    const watches = await dbAll('SELECT * FROM vinted_watches WHERE user_id = ? ORDER BY created_at DESC', [req.session.userId]);
    res.json({ watches });
  } catch(e) { res.json({ watches: [], error: publicError(e) }); }
});

app.post('/api/vinted-watches', requireAdmin, async (req, res) => {
  const { cardName, cardNumber, maxPrice, minPrice, channelId, referenceImage, checkIntervalSeconds, pingOnAlert } = req.body;
  if (channelId && !(await isValidGuildChannel(channelId))) return res.json({ success: false, error: 'Salon Discord invalide' });
  // Alerte reliée à la cote : prix max calculé (cotePct % de la cote de la carte du catalogue)
  const cotePct = parseCotePct(req.body.cotePct);
  if (Number.isNaN(cotePct)) return res.json({ success: false, error: 'Pourcentage de la cote invalide' });
  if (cotePct) {
    try {
      const card = await catalogCardFor(String(req.body.coteSet || '').slice(0, 30), String(cardNumber || '').slice(0, 30), String(cardName || '').slice(0, 150));
      if (!card) return res.json({ success: false, error: 'Carte absente du catalogue' });
      let refImg = null;
      if (typeof referenceImage === 'string' && referenceImage && await isSafePublicHttpsUrl(referenceImage)) refImg = referenceImage.slice(0, 300);
      const r = await createCoteWatch(req.session.userId, { card, variant: String(req.body.variant || 'Normale').slice(0, 40), pct: cotePct, channelId, pingOnAlert, referenceImage: refImg, interval: clampVintedInterval(checkIntervalSeconds) });
      return res.json(r.error ? { success: false, error: r.error } : { success: true, ...r });
    } catch (e) { return res.json({ success: false, error: publicError(e) }); }
  }
  if (!cardName || !maxPrice) return res.json({ success: false, error: 'Nom et prix max requis' });
  if (await enabledWatchCount(req.session.userId) >= VINTED_WATCH_MAX) return res.json({ success: false, error: `${VINTED_WATCH_MAX} alertes actives au maximum (mets-en une en pause ou supprime-la)` });
  const price = parseFloat(maxPrice);
  if (isNaN(price) || price <= 0) return res.json({ success: false, error: 'Prix invalide' });
  let minP = null;
  if (minPrice !== undefined && minPrice !== null && minPrice !== '') {
    minP = parseFloat(minPrice);
    if (isNaN(minP) || minP < 0) return res.json({ success: false, error: 'Prix mini invalide' });
    if (minP >= price) return res.json({ success: false, error: 'Le prix mini doit être inférieur au prix max' });
  }
  const interval = clampVintedInterval(checkIntervalSeconds);
  let refImg = null;
  if (typeof referenceImage === 'string' && referenceImage) {
    if (!(await isSafePublicHttpsUrl(referenceImage))) return res.json({ success: false, error: "URL d'image invalide ou non autorisée" });
    refImg = referenceImage.slice(0, 300);
  }
  try {
    const result = await dbRun(
      'INSERT INTO vinted_watches (user_id, card_name, card_number, max_price, min_price, channel_id, reference_image, check_interval_seconds, ping_on_alert) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [req.session.userId, String(cardName).slice(0, 150), String(cardNumber || '').slice(0, 30), price, minP, channelId ? String(channelId).slice(0, 30) : null, refImg, interval, pingOnAlert ? 1 : 0]
    );
    res.json({ success: true, id: result.lastID });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.patch('/api/vinted-watches/:id', requireAdmin, async (req, res) => {
  const { cardName, cardNumber, minPrice, channelId, referenceImage, pingOnAlert } = req.body;
  let { maxPrice, checkIntervalSeconds } = req.body;
  // cotePct : '' = prix max fixe (lien à la cote retiré) ; nombre = prix max relié à la cote ; absent = inchangé
  const cotePct = parseCotePct(req.body.cotePct);
  if (Number.isNaN(cotePct)) return res.json({ success: false, error: 'Pourcentage de la cote invalide' });
  let coteUpdate = null;
  if (req.body.cotePct !== undefined) {
    const cur = await dbGet('SELECT * FROM vinted_watches WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!cur) return res.json({ success: false, error: 'Introuvable' });
    if (cotePct) {
      const card = await catalogCardFor(cur.cote_set || String(req.body.coteSet || ''), String(cardNumber || cur.card_number || ''), String(cardName || cur.card_name));
      const v = card ? await cardValueFor(card, cur.cote_variant || 'Normale') : null;
      if (!v) return res.json({ success: false, error: 'Pas de cote pour cette carte : mets un prix max fixe' });
      maxPrice = coteMaxPrice(v.value, cotePct);
      checkIntervalSeconds = Math.max(VINTED_COTE_MIN_INTERVAL, parseInt(checkIntervalSeconds) || 0);
      coteUpdate = [cotePct, card.set_id, cur.cote_variant || 'Normale', v.value, v.kind, Date.now()];
    } else coteUpdate = [null, null, null, null, null, null];
  }
  if (!cardName || !maxPrice) return res.json({ success: false, error: 'Nom et prix max requis' });
  if (channelId && !(await isValidGuildChannel(channelId))) return res.json({ success: false, error: 'Salon Discord invalide' });
  const price = parseFloat(maxPrice);
  if (isNaN(price) || price <= 0) return res.json({ success: false, error: 'Prix invalide' });
  let minP = null;
  if (minPrice !== undefined && minPrice !== null && minPrice !== '') {
    minP = parseFloat(minPrice);
    if (isNaN(minP) || minP < 0) return res.json({ success: false, error: 'Prix mini invalide' });
    if (minP >= price) return res.json({ success: false, error: 'Le prix mini doit être inférieur au prix max' });
  }
  const interval = clampVintedInterval(checkIntervalSeconds);
  try {
    const watch = await dbGet('SELECT id, reference_image FROM vinted_watches WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!watch) return res.json({ success: false, error: 'Introuvable' });
    // Image de référence modifiable à la main (utile pour les watches sans carte
    // TCG associée, ex: ETB/coffrets). Chaîne vide = on l'efface (retour au "?").
    // Si l'image change, on invalide le hash/couleur en cache pour qu'ils soient
    // recalculés sur la nouvelle image au prochain scan.
    let refImg = watch.reference_image;
    let refChanged = false;
    if (referenceImage !== undefined) {
      let newImg = null;
      if (typeof referenceImage === 'string' && referenceImage) {
        if (!(await isSafePublicHttpsUrl(referenceImage))) return res.json({ success: false, error: "URL d'image invalide ou non autorisée" });
        newImg = referenceImage.slice(0, 300);
      }
      if (newImg !== refImg) { refImg = newImg; refChanged = true; }
    }
    await dbRun(
      `UPDATE vinted_watches SET card_name = ?, card_number = ?, max_price = ?, min_price = ?, channel_id = ?, reference_image = ?, check_interval_seconds = ?, ping_on_alert = ?${refChanged ? ', reference_hash = NULL, reference_color = NULL' : ''} WHERE id = ?`,
      [String(cardName).slice(0, 150), String(cardNumber || '').slice(0, 30), price, minP, channelId ? String(channelId).slice(0, 30) : null, refImg, interval, pingOnAlert ? 1 : 0, watch.id]
    );
    // Le filtre prix ne s'applique qu'aux nouvelles annonces trouvées au scan
    // suivant — sans ça, une annonce déjà en base restait affichée même après
    // avoir resserré la fourchette de prix. On masque (auto_dismissed=1, pas
    // supprimé, toujours retrouvable dans "Annonces masquées") celles qui ne
    // rentrent plus dedans.
    // Symétrique : si le prix est ré-élargi, on ne restaure QUE celles masquées
    // automatiquement pour ce motif — jamais une annonce masquée à la main par
    // l'utilisateur (mauvaise carte, etc.), qui doit rester masquée pour de bon.
    if (coteUpdate) await dbRun('UPDATE vinted_watches SET cote_pct = ?, cote_set = ?, cote_variant = ?, cote_value = ?, cote_kind = ?, cote_at = ? WHERE id = ?', [...coteUpdate, watch.id]);
    const { pruned, restored } = await applyWatchPriceRange(watch.id, price, minP);
    res.json({ success: true, pruned, restored, maxPrice: price });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.patch('/api/vinted-watches/:id/toggle', requireAdmin, async (req, res) => {
  try {
    const watch = await dbGet('SELECT id, enabled FROM vinted_watches WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!watch) return res.json({ success: false, error: 'Introuvable' });
    if (!watch.enabled && await enabledWatchCount(req.session.userId) >= VINTED_WATCH_MAX) return res.json({ success: false, error: `${VINTED_WATCH_MAX} alertes actives au maximum` });
    await dbRun('UPDATE vinted_watches SET enabled = ? WHERE id = ?', [watch.enabled ? 0 : 1, watch.id]);
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.delete('/api/vinted-watches/:id', requireAdmin, async (req, res) => {
  try {
    const watch = await dbGet('SELECT id FROM vinted_watches WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!watch) return res.json({ success: false, error: 'Introuvable' });
    await dbRun('DELETE FROM vinted_alerts WHERE watch_id = ?', [watch.id]);
    await dbRun('DELETE FROM vinted_watches WHERE id = ?', [watch.id]);
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

function clampRestockInterval(v) {
  const n = parseInt(v);
  if (isNaN(n)) return 180;
  return Math.min(3600, Math.max(60, n));
}

app.get('/api/restock-search-sites', requireAdmin, (req, res) => {
  res.json({ success: true, sites: Object.entries(RESTOCK_SEARCH_SITES).map(([id, s]) => ({ id, label: s.label })) });
});

app.get('/api/restock-search', requireAdmin, async (req, res) => {
  const { site, q } = req.query;
  if (!q || !RESTOCK_SEARCH_SITES[site]) return res.json({ success: false, error: 'Paramètres invalides' });
  try {
    const results = await searchRetailerProducts(site, String(q).slice(0, 100));
    res.json({ success: true, results });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.get('/api/restock-watches', requireAdmin, async (req, res) => {
  try {
    const watches = await dbAll('SELECT * FROM restock_watches WHERE user_id = ? ORDER BY created_at DESC', [req.session.userId]);
    res.json({ success: true, watches });
  } catch(e) { res.json({ success: false, watches: [], error: publicError(e) }); }
});

app.post('/api/restock-watches', requireAdmin, async (req, res) => {
  const { label, url, channelId, checkIntervalSeconds } = req.body;
  if (!label || !url) return res.json({ success: false, error: 'Nom et lien requis' });
  if (!(await isSafePublicHttpsUrl(url))) return res.json({ success: false, error: 'URL invalide ou non autorisée' });
  if (channelId && !(await isValidGuildChannel(channelId))) return res.json({ success: false, error: 'Salon Discord invalide' });
  try {
    const result = await dbRun(
      'INSERT INTO restock_watches (user_id, label, url, channel_id, check_interval_seconds) VALUES (?, ?, ?, ?, ?)',
      [req.session.userId, String(label).slice(0, 150), url, channelId ? String(channelId).slice(0, 30) : null, clampRestockInterval(checkIntervalSeconds)]
    );
    res.json({ success: true, id: result.lastID });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.patch('/api/restock-watches/:id', requireAdmin, async (req, res) => {
  const { label, url, channelId, checkIntervalSeconds } = req.body;
  if (!label || !url) return res.json({ success: false, error: 'Nom et lien requis' });
  if (!(await isSafePublicHttpsUrl(url))) return res.json({ success: false, error: 'URL invalide ou non autorisée' });
  if (channelId && !(await isValidGuildChannel(channelId))) return res.json({ success: false, error: 'Salon Discord invalide' });
  try {
    const watch = await dbGet('SELECT id, url FROM restock_watches WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!watch) return res.json({ success: false, error: 'Introuvable' });
    // L'URL change → on repart de zéro sur le statut (l'ancien ne veut plus rien dire pour une autre page).
    const urlChanged = url !== watch.url;
    await dbRun(
      `UPDATE restock_watches SET label = ?, url = ?, channel_id = ?, check_interval_seconds = ?${urlChanged ? ', last_status = NULL, last_checked_at = NULL' : ''} WHERE id = ?`,
      [String(label).slice(0, 150), url, channelId ? String(channelId).slice(0, 30) : null, clampRestockInterval(checkIntervalSeconds), watch.id]
    );
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.patch('/api/restock-watches/:id/toggle', requireAdmin, async (req, res) => {
  try {
    const watch = await dbGet('SELECT id, enabled FROM restock_watches WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!watch) return res.json({ success: false, error: 'Introuvable' });
    await dbRun('UPDATE restock_watches SET enabled = ? WHERE id = ?', [watch.enabled ? 0 : 1, watch.id]);
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// Vérification immédiate à la demande (bouton "Vérifier maintenant") — sans
// attendre le prochain tick du scheduler.
app.post('/api/restock-watches/:id/check', requireAdmin, async (req, res) => {
  try {
    const watch = await dbGet('SELECT * FROM restock_watches WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!watch) return res.json({ success: false, error: 'Introuvable' });
    const status = await checkProductStock(watch.url);
    const wasActionable = isRestockActionable(watch.last_status);
    await dbRun('UPDATE restock_watches SET last_checked_at = ?, last_status = ? WHERE id = ?', [Date.now(), status, watch.id]);
    if (isRestockActionable(status) && !wasActionable) await sendRestockAlertToDiscord(watch, status);
    res.json({ success: true, status });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.delete('/api/restock-watches/:id', requireAdmin, async (req, res) => {
  try {
    const watch = await dbGet('SELECT id FROM restock_watches WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!watch) return res.json({ success: false, error: 'Introuvable' });
    await dbRun('DELETE FROM restock_watches WHERE id = ?', [watch.id]);
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// GET /api/vinted-deals?name=&number=&median= → annonces Vinted actuelles de la
// carte sous sa médiane, avec verdict. Lancé par l'onglet Analyse juste après
// une recherche eBay. Une seule lecture de la page de recherche Vinted (comme
// la veille des Alertes), mise en cache 10 min. Référence : médiane de la cote
// 90 j si elle a assez de ventes, sinon médiane de l'Analyse envoyée par le front.
const VINTED_DEALS_TTL_MS = 10 * 60_000;
const _vintedDealsCache = new Map(); // query -> { at, items }
app.get('/api/vinted-deals', requireAdmin, async (req, res) => {
  const name = typeof req.query.name === 'string' ? req.query.name.slice(0, 200) : '';
  const number = typeof req.query.number === 'string' ? req.query.number.slice(0, 30) : '';
  const variant = VARIANT_CHOICES.includes(req.query.variant) ? req.query.variant : '';
  if (!name) return res.status(400).json({ success: false, error: 'name requis' });
  try {
    const coteOpts = variant ? { nonHolo: (await coteOptsFor(name, number)).nonHolo } : {};
    const cote = await getCote(name, number, null, coteOpts);
    const analyseMedian = parseFloat(req.query.median);
    // Référence = estimation (période récente avec assez de ventes), sinon médiane de l'Analyse
    // Référence de la variante choisie (Reverse, Tampon…) si elle a sa propre cote
    const est = (variant && variant !== 'Normale' ? cote.graded[variant] : cote.raw)?.estimate;
    const estOk = est && est.count >= 5;
    // 9 déc. 2026 : sans cote fiable, plus jamais la médiane des annonces eBay EN COURS brute (des prix
    // demandés : 14 € pour un Dracaufeu ex qui se vend 5,70 €, d'où de fausses « bonnes affaires »).
    // Repère : la cote peu fiable (1 à 4 ventes) si elle n'est pas à vérifier, sinon l'ordre de grandeur
    // tiré des annonces (corrigé de l'écart annonce / vente), sinon les annonces de l'Analyse corrigées
    // de la même façon. Verdict ⚪ « Pas assez de ventes » dans ces cas-là, avec l'écart au repère.
    const ind = (!variant || variant === 'Normale') ? indicativeFor(name, number) : null;
    const weakEst = !estOk && est?.count >= 1 && !coteDoubt({ median: est.median, count: est.count }, ind) ? est : null;
    const askRatio = _askStats.ratio || ASK_DEFAULT_RATIO;
    let ref = null, refSource = '';
    if (estOk) { ref = est.median; refSource = `cote sur ${est.count} ventes (${est.days} j)`; }
    else if (weakEst) { ref = weakEst.median; refSource = `cote peu fiable : ${weakEst.count} vente${weakEst.count > 1 ? 's' : ''}`; }
    else if (ind) { ref = ind.value; refSource = `ordre de grandeur d'après ${ind.asks} annonces eBay, pas de cote fiable`; }
    else if (analyseMedian > 0) { ref = Math.round(analyseMedian * askRatio * 100) / 100; refSource = `ordre de grandeur d'après les annonces eBay de cette Analyse, pas de cote fiable`; }
    if (!ref) return res.json({ success: false, error: 'Pas de prix de référence pour cette carte' });

    const query = number ? `${name} ${queryNumber(number)}` : name;
    let hit = _vintedDealsCache.get(query.toLowerCase());
    if (!hit || Date.now() - hit.at > VINTED_DEALS_TTL_MS) {
      hit = { at: Date.now(), items: await scrapeVintedSearch(query) };
      _vintedDealsCache.set(query.toLowerCase(), hit);
    }
    // Annonces de la carte, non gradées (comparer une gradée à la médiane raw n'a pas de sens)
    const frOnly = await frenchOnlyFor(name, number);
    const matching = (frOnly ? vintedFrenchOnly : x => x)(
      hit.items.filter(it => it.price > 0 && titleMatchesCard(it.title, name, number) && !detectGrade(it.title)
        && (!variant || listingVariant(it.title, coteOpts) === variant)));
    // Nombre de ventes réel : sous 5, le verdict reste ⚪ « Pas assez de ventes » (règle du projet)
    const refCote = { raw: { estimate: { median: ref, count: estOk ? Math.max(5, est.count) : (est?.count || 0), days: estOk ? est.days : null } }, graded: {} };
    let deals = matching
      .filter(it => it.price < ref)
      .sort((a, b) => a.price - b.price)
      .slice(0, 30);
    // Titre sans langue claire : on lit la description (vendeur étranger → écartée)
    const foreign = new Set();
    if (frOnly) for (const it of deals) if (await isForeignVintedItem(it).catch(() => false)) foreign.add(it.id);
    deals = deals.filter(it => !foreign.has(it.id))
      .map(it => ({ ...it, verdict: verdictFor(refCote, it.price, it.title), vsRef: Math.round((it.price / ref - 1) * 100) }));
    res.json({ success: true, ref, refSource, reliable: !!estOk, scanned: matching.length, deals, checkedAt: new Date(hit.at).toISOString() });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.get('/api/vinted-alerts', requireAdmin, async (req, res) => {
  const dismissed = req.query.dismissed === '1' ? 1 : 0;
  try {
    const alerts = await dbAll(`
      SELECT va.*, vw.card_name, vw.card_number, vw.max_price
      FROM vinted_alerts va
      JOIN vinted_watches vw ON vw.id = va.watch_id
      WHERE vw.user_id = ? AND va.dismissed = ?
      ORDER BY va.found_at DESC
      LIMIT 200
    `, [req.session.userId, dismissed]);
    // Verdict par annonce — une seule cote calculée par carte surveillée
    const soldRows = await loadSoldRowsForCote().catch(() => []);
    const coteByWatch = {};
    for (const a of alerts) {
      if (!coteByWatch[a.watch_id]) await yieldLoop();
      coteByWatch[a.watch_id] = coteByWatch[a.watch_id] || await getCote(a.card_name, a.card_number || '', soldRows);
      a.verdict = verdictFor(coteByWatch[a.watch_id], a.price, a.title);
    }
    res.json({ alerts });
  } catch(e) { res.json({ alerts: [], error: publicError(e) }); }
});

// Masquage permanent (pas une suppression) — la ligne reste en base pour que
// la contrainte d'unicité empêche l'annonce de resurgir lors des futurs scans.
app.patch('/api/vinted-alerts/:id/dismiss', requireAdmin, async (req, res) => {
  try {
    await dbRun('UPDATE vinted_alerts SET dismissed = 1 WHERE id = ? AND watch_id IN (SELECT id FROM vinted_watches WHERE user_id = ?)', [req.params.id, req.session.userId]);
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// Suppression définitive — utilisée depuis la vue "annonces masquées" pour le nettoyage
app.delete('/api/vinted-alerts/:id', requireAdmin, async (req, res) => {
  try {
    await dbRun('DELETE FROM vinted_alerts WHERE id = ? AND watch_id IN (SELECT id FROM vinted_watches WHERE user_id = ?)', [req.params.id, req.session.userId]);
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.patch('/api/vinted-alerts/:id/restore', requireAdmin, async (req, res) => {
  try {
    await dbRun('UPDATE vinted_alerts SET dismissed = 0, auto_dismissed = 0 WHERE id = ? AND watch_id IN (SELECT id FROM vinted_watches WHERE user_id = ?)', [req.params.id, req.session.userId]);
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// Vérifie en direct si une annonce trouvée est encore disponible (pas vendue,
// pas supprimée) — lecture seule, aucune action sur Vinted. Sur demande
// uniquement (bouton), pas de vérification automatique en tâche de fond.
app.post('/api/vinted-alerts/:id/check', requireAdmin, async (req, res) => {
  try {
    const alert = await dbGet(
      `SELECT va.url FROM vinted_alerts va JOIN vinted_watches vw ON vw.id = va.watch_id WHERE va.id = ? AND vw.user_id = ?`,
      [req.params.id, req.session.userId]
    );
    if (!alert) return res.json({ success: false, error: 'Introuvable' });
    const status = await checkVintedItemAvailability(alert.url);
    res.json({ success: true, status: status === 'foreign' ? 'available' : status });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// Salon Discord "définitif" — cible du bouton "📤 Transférer" sur une alerte Vinted
app.get('/api/vinted-transfer-channel', requireAdmin, async (req, res) => {
  try {
    const cfg = await dbGet('SELECT channel_id AS channelId, channel_name AS channelName FROM vinted_transfer_config WHERE user_id = ?', [req.session.userId]);
    res.json(cfg || {});
  } catch(e) { res.json({ error: publicError(e) }); }
});

app.post('/api/vinted-transfer-channel', requireAdmin, async (req, res) => {
  const { channelId, channelName } = req.body;
  if (!channelId) return res.json({ success: false, error: 'channelId requis' });
  if (!(await isValidGuildChannel(channelId))) return res.json({ success: false, error: 'Salon Discord invalide' });
  try {
    await dbRun(
      `INSERT INTO vinted_transfer_config (user_id, channel_id, channel_name) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET channel_id = excluded.channel_id, channel_name = excluded.channel_name`,
      [req.session.userId, String(channelId).slice(0, 30), String(channelName || '').slice(0, 100)]
    );
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// ID Discord à mentionner (ping) quand une alerte Vinted a le ping activé
app.get('/api/vinted-ping-config', requireAdmin, async (req, res) => {
  try {
    const cfg = await dbGet('SELECT discord_user_id AS discordUserId FROM vinted_ping_config WHERE user_id = ?', [req.session.userId]);
    res.json(cfg || {});
  } catch(e) { res.json({ error: publicError(e) }); }
});

app.post('/api/vinted-ping-config', requireAdmin, async (req, res) => {
  const { discordUserId } = req.body;
  if (!discordUserId || !/^\d{5,25}$/.test(discordUserId)) return res.json({ success: false, error: 'ID Discord invalide' });
  try {
    await dbRun(
      `INSERT INTO vinted_ping_config (user_id, discord_user_id) VALUES (?, ?)
       ON CONFLICT(user_id) DO UPDATE SET discord_user_id = excluded.discord_user_id`,
      [req.session.userId, discordUserId]
    );
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// Ventes — extraction en lecture seule d'une fiche article Vinted (la tienne)
// pour recréer l'annonce à la main. Aucune action sur Vinted, aucune écriture.
app.get('/api/vinted-item-export', requireAdmin, async (req, res) => {
  const url = req.query.url;
  if (!url || !/^https:\/\/www\.vinted\.[a-z.]+\/items\/\d+/i.test(url)) {
    return res.json({ success: false, error: 'Lien Vinted invalide (doit être une fiche article, ex: vinted.fr/items/123...)' });
  }
  try {
    const data = await scrapeVintedItem(url);
    if (!data.title) return res.json({ success: false, error: "Impossible de lire cette annonce (supprimée, ou page bloquée — réessaie)" });
    res.json({ success: true, ...data });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

function clampReminderDays(v) {
  const n = parseInt(v);
  if (isNaN(n)) return 3;
  return Math.min(30, Math.max(1, n));
}

// Ventes — rappels pour remettre en avant une annonce Vinted à intervalle régulier.
// Toujours manuel côté Vinted (voir la décision prise plus haut sur l'automatisation) :
// ça ne fait qu'avertir, l'utilisateur relance l'annonce lui-même.
app.get('/api/vinted-reminders', requireAdmin, async (req, res) => {
  try {
    const reminders = await dbAll('SELECT * FROM vinted_reminders WHERE user_id = ? ORDER BY created_at DESC', [req.session.userId]);
    res.json({ success: true, reminders });
  } catch(e) { res.json({ success: false, reminders: [], error: publicError(e) }); }
});

app.post('/api/vinted-reminders', requireAdmin, async (req, res) => {
  const { url, intervalDays, channelId } = req.body;
  if (!url || !/^https:\/\/www\.vinted\.[a-z.]+\/items\/\d+/i.test(url)) {
    return res.json({ success: false, error: 'Lien Vinted invalide (doit être une fiche article, ex: vinted.fr/items/123...)' });
  }
  if (channelId && !(await isValidGuildChannel(channelId))) return res.json({ success: false, error: 'Salon Discord invalide' });
  let title = '', image = null;
  try {
    const data = await scrapeVintedItem(url);
    title = (data.title || '').slice(0, 150);
    image = data.images?.[0] || null;
  } catch { /* pas bloquant — on garde juste le lien si le scrape échoue */ }
  try {
    const result = await dbRun(
      'INSERT INTO vinted_reminders (user_id, item_url, title, image, interval_days, channel_id) VALUES (?, ?, ?, ?, ?, ?)',
      [req.session.userId, url, title, image, clampReminderDays(intervalDays), channelId ? String(channelId).slice(0, 30) : null]
    );
    res.json({ success: true, id: result.lastID });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.patch('/api/vinted-reminders/:id', requireAdmin, async (req, res) => {
  const { intervalDays, channelId, enabled } = req.body;
  if (channelId && !(await isValidGuildChannel(channelId))) return res.json({ success: false, error: 'Salon Discord invalide' });
  try {
    const reminder = await dbGet('SELECT id FROM vinted_reminders WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!reminder) return res.json({ success: false, error: 'Introuvable' });
    await dbRun(
      'UPDATE vinted_reminders SET interval_days = ?, channel_id = ?, enabled = ? WHERE id = ?',
      [clampReminderDays(intervalDays), channelId ? String(channelId).slice(0, 30) : null, enabled === false ? 0 : 1, reminder.id]
    );
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// Marque le rappel comme fait maintenant (repousse l'échéance d'un cycle) —
// utilisé par le bouton du site ET par le bouton "✅ Fait" sur Discord.
app.post('/api/vinted-reminders/:id/done', requireAdmin, async (req, res) => {
  try {
    const reminder = await dbGet('SELECT id FROM vinted_reminders WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!reminder) return res.json({ success: false, error: 'Introuvable' });
    await dbRun('UPDATE vinted_reminders SET last_reminded_at = ? WHERE id = ?', [Date.now(), reminder.id]);
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

app.delete('/api/vinted-reminders/:id', requireAdmin, async (req, res) => {
  try {
    const reminder = await dbGet('SELECT id FROM vinted_reminders WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
    if (!reminder) return res.json({ success: false, error: 'Introuvable' });
    await dbRun('DELETE FROM vinted_reminders WHERE id = ?', [reminder.id]);
    res.json({ success: true });
  } catch(e) { res.json({ success: false, error: publicError(e) }); }
});

// ── Page « Santé » (7 nov. 2026) : état des crawlers, fraîcheur des données, erreurs récentes ──
// Tout est lu en mémoire ou par des requêtes indexées ; réponse gardée 30 s (le Pi n'est pas sollicité
// si la page reste ouverte). staleMs : au-delà, sans passage utile, la tâche est signalée « inactive »
// (null = rien à faire est normal, ex. aucune alerte Vinted active).
const HEALTH_CRAWLERS = [
  { key: 'ebay-checks',    label: 'Relecture des annonces eBay',       src: 'eBay',     everyMs: 5000,                  staleMs: 30 * 60000, ebay: true,
    desc: 'Relit les annonces suivies une par une pour repérer les ventes (rythme calé sur le quota du jour).' },
  { key: 'ebay-series',    label: 'Repérage des séries eBay',          src: 'eBay',     everyMs: SERIES_SCAN_EVERY_MS,  staleMs: 3 * 3600000, ebay: true, series: true,
    desc: 'Parcourt les séries du catalogue sur la Browse API pour trouver de nouvelles annonces.' },
  { key: 'ebay-sweep',     label: 'Balayage des séries eBay',          src: 'eBay',     everyMs: SWEEP_EVERY_MS,        staleMs: 6 * 3600000, ebay: true, series: true,
    desc: 'Parcourt chaque série en entier une fois par jour (la dernière série toutes les 6 h) ; les annonces disparues sont relues en priorité pour repérer les ventes.' },
  { key: 'ebay-cards',     label: 'Relevé eBay des cartes suivies',    src: 'eBay',     everyMs: EBAY_SCAN_EVERY_MS,    staleMs: null, ebay: true,
    desc: 'Cherche les nouvelles annonces des cartes du Suivi et des alertes.' },
  { key: 'vinted-sales',   label: 'Vérification des ventes Vinted',    src: 'Vinted',   everyMs: VINTED_CHECK_EVERY_MS, staleMs: 60 * 60000,
    desc: 'Revoit chaque annonce Vinted suivie deux fois par jour pour détecter les ventes.' },
  { key: 'vinted-cards',   label: 'Relevé Vinted (suivies, séries, catalogue)',  src: 'Vinted',   everyMs: VINTED_SCAN_EVERY_MS,  staleMs: null,
    desc: 'Cherche les nouvelles annonces Vinted : cartes suivies, puis séries, puis tout le catalogue carte par carte (1 recherche / 5 min).' },
  { key: 'vinted-watches', label: 'Alertes Vinted',                    src: 'Vinted',   everyMs: 15000,                 staleMs: null,
    desc: 'Lance les recherches des alertes Vinted actives, chacune à son rythme.' },
  { key: 'suivi',          label: 'Suivi des prix (heure fixe)',       src: 'eBay',     everyMs: 60000,                 staleMs: null,
    desc: 'Relevés du Suivi programmés à une heure précise.' },
  { key: 'suivi-auto',     label: 'Relevés automatiques',              src: 'eBay',     everyMs: 30000,                 staleMs: 3 * 3600000,
    desc: 'Suivi en heure automatique, puis page des ventes eBay pour les séries (une carte toutes les 6 min au plus).' },
  { key: 'restock',        label: 'Radar restock',                     src: 'Boutiques', everyMs: 30000,                staleMs: null,
    desc: 'Vérifie les boutiques surveillées par le radar.' },
  { key: 'catalogue',      label: 'Catalogue TCGdex',                  src: 'TCGdex',   everyMs: 24 * 3600000,          staleMs: 26 * 3600000,
    desc: 'Met à jour la liste des séries et des cartes françaises (complet chaque semaine).' },
  { key: 'entretien',      label: 'Entretien et sauvegarde locale',    src: 'Pi',       everyMs: 24 * 3600000,          staleMs: 26 * 3600000,
    desc: 'Purge des annonces terminées, VACUUM si utile, ménage des vieilles copies sur la carte SD, alerte si la carte est presque pleine.' },
];
let _healthCache = null;
let _healthThrottled = { at: 0, value: null };
function healthThrottled() {
  if (Date.now() - _healthThrottled.at < 2 * 60000) return Promise.resolve(_healthThrottled.value);
  return new Promise(resolve => require('child_process').execFile('vcgencmd', ['get_throttled'], { timeout: 4000 }, (err, out) => {
    _healthThrottled = { at: Date.now(), value: err ? null : String(out).trim().replace('throttled=', '') };
    resolve(_healthThrottled.value);
  }));
}
function healthReadJson(file) { try { return JSON.parse(fs.readFileSync(path.join(__dirname, file), 'utf8')); } catch { return null; } }

async function buildHealth() {
  const now = Date.now();
  const uptime = now - _health.startedAt;
  const quotaLeft = ebayBackgroundQuotaLeft();
  const seriesOn = loadSeriesAuto().enabled;
  const pauses = [];
  for (const [method, e] of _cbFails) if (e.fails >= CB_THRESHOLD && now < e.resetAt) pauses.push({ method, until: e.resetAt });

  const crawlers = HEALTH_CRAWLERS.map(def => {
    const c = _health.crawlers[def.key] || {};
    const ticked = c.lastTickAt && c.lastTickAt >= _health.startedAt;
    const runningSince = c.active && c.active.size ? Math.min(...c.active.values()) : null;
    let errors24 = 0;
    const h = Math.floor(now / 3600000);
    for (const [k, n] of Object.entries(c.errHours || {})) if (h - k < 24) errors24 += n;
    let status = 'ok', reason = '';
    if (!ticked) {
      // Premières tâches lancées 30 s à 7 min après le démarrage ; entretien à +20 min ; catalogue à +2 min
      const grace = Math.max(def.everyMs, 25 * 60000);
      if (uptime < grace) { status = 'attente'; reason = 'pas encore lancée depuis le démarrage'; }
      else { status = 'arret'; reason = 'jamais lancée depuis le démarrage'; }
    } else if (runningSince && now - runningSince > 30 * 60000) {
      status = 'bloque'; reason = `passage en cours depuis ${Math.round((now - runningSince) / 60000)} min`;
    } else if (now - c.lastTickAt > def.everyMs * 3 + 2 * 60000) {
      status = 'arret'; reason = 'ne passe plus';
    } else if (def.ebay && EBAY_CLIENT_ID && !quotaLeft) {
      status = 'pause'; reason = 'quota eBay du jour atteint, reprise à minuit';
    } else if (def.series && !seriesOn) {
      status = 'pause'; reason = 'séries automatiques en pause';
    } else if (c.lastWorkErr) {
      status = 'erreur'; reason = 'le dernier passage a écrit une erreur';
    } else if (def.staleMs && (!c.lastWorkAt || now - c.lastWorkAt > def.staleMs) && uptime > def.staleMs) {
      status = 'inactif'; reason = 'aucune activité récente';
    } else if (errors24 >= 10) {
      status = 'alerte'; reason = `${errors24} erreurs sur 24 h`;
    }
    return { key: def.key, label: def.label, src: def.src, desc: def.desc, everyMs: def.everyMs, status, reason,
             lastTickAt: c.lastTickAt || null, lastWorkAt: c.lastWorkAt || null, lastDurMs: c.lastDurMs ?? null,
             running: !!runningSince, lastMsg: c.lastMsg || '', lastMsgAt: c.lastMsgAt || null,
             lastError: c.lastError || '', lastErrorAt: c.lastErrorAt || null, errors24 };
  });

  // Fraîcheur des données (requêtes sur index : UNIQUE(source, listing_id) et (status, sold_at))
  const lastOf = async (source) => {
    const a = await dbGet(`SELECT first_seen FROM tracked_listings WHERE id = (SELECT MAX(id) FROM tracked_listings WHERE source = ?)`, [source]).catch(() => null);
    const s = await dbGet(`SELECT MAX(sold_at) AS t FROM tracked_listings WHERE status = 'sold' AND source = ?`, [source]).catch(() => null);
    return { newListingAt: a?.first_seen || null, saleAt: s?.t || null };
  };
  const [ebay, vinted] = [await lastOf('ebay'), await lastOf('vinted')];
  const soldItem = await dbGet(`SELECT created_at FROM sold_items WHERE id = (SELECT MAX(id) FROM sold_items)`).catch(() => null);
  const seriesScan = await dbGet(`SELECT MAX(last_scan) AS t FROM auto_series_sets`).catch(() => null);
  const conf = loadSeriesAuto();
  // Place sur la carte SD (4 déc. 2026 : remplace la ligne « copie locale sur le Pi »)
  let sdDisk = null;
  try {
    const st = fs.statfsSync(__dirname);
    sdDisk = { freeMb: Math.round(st.bavail * st.bsize / 1048576), totalMb: Math.round(st.blocks * st.bsize / 1048576),
               dbMb: Math.round(fs.statSync(path.join(__dirname, 'prices.db')).size / 1048576) };
  } catch {}
  // Sauvegarde quotidienne hors carte SD (script deploy/sauvegarde-quotidienne.js) : sauvegarde-etat.json, peut être absent
  const backupState = healthReadJson('sauvegarde-etat.json');
  let pcBackupAt = backupState?.derniere_sauvegarde_pc || null;
  if (!pcBackupAt) { try { pcBackupAt = fs.readFileSync(path.join(__dirname, '.derniere-sauvegarde-pc'), 'utf8').trim() || null; } catch {} }

  const data = {
    ebay: { newListingAt: ebay.newListingAt, saleAt: ebay.saleAt },
    vinted: { newListingAt: vinted.newListingAt, saleAt: vinted.saleAt },
    soldItemAt: soldItem?.created_at || null,          // texte « AAAA-MM-JJ HH:MM:SS » heure locale du Pi
    seriesScanAt: seriesScan?.t || null, seriesScanning: _seriesScan ? _seriesScan.setName : null,
    catalogAt: conf.catalogAt || null, catalogBusy: _seriesCatalogBusy,
    sdDisk,
    backup: backupState ? { maj: backupState.maj || null, ok: backupState.ok !== false, erreur: backupState.erreur || null,
                            horsSdAt: backupState.derniere_copie_hors_sd || null, ageHorsSdH: backupState.age_hors_sd_h ?? null,
                            usb: backupState.cle_usb || null, derniereCopieUsb: backupState.derniere_copie_usb || null } : null,
    pcBackupAt,
  };

  // Système
  const mb = n => Math.round(n / 1048576);
  let memAvail = null, memTotal = mb(os.totalmem());
  try {
    const mi = fs.readFileSync('/proc/meminfo', 'utf8');
    memAvail = Math.round(parseInt(mi.match(/MemAvailable:\s+(\d+)/)[1], 10) / 1024);
  } catch { memAvail = mb(os.freemem()); }
  let disk = null;
  try { const st = fs.statfsSync(__dirname); disk = { freeMb: mb(st.bavail * st.bsize), totalMb: mb(st.blocks * st.bsize) }; } catch {}
  let dbMb = null;
  try { dbMb = mb(fs.statSync(path.join(__dirname, 'prices.db')).size + (fs.existsSync(path.join(__dirname, 'prices.db-wal')) ? fs.statSync(path.join(__dirname, 'prices.db-wal')).size : 0)); } catch {}
  const system = {
    startedAt: _health.startedAt, osUptimeS: Math.round(os.uptime()), nodeMb: mb(process.memoryUsage().rss),
    memAvailMb: memAvail, memTotalMb: memTotal, load: os.loadavg().map(x => Math.round(x * 100) / 100), disk, dbMb,
    throttled: await healthThrottled(),
    ebayQuota: { callsToday: ebayApiCallsToday(), cap: EBAY_API_DAILY_CAP }, lastEbayWorkAt: _lastEbayWorkAt,
    discord: !!discordReady, chromium: !!_browser, seriesAuto: seriesOn, pauses,
  };

  const errors = _health.errors.slice(-80).reverse().map(e => ({ ...e,
    label: e.key ? (HEALTH_CRAWLERS.find(d => d.key === e.key)?.label || e.key) : 'Général' }));
  return { success: true, at: now, crawlers, data, system, errors };
}

app.get('/api/health', requireAdmin, async (req, res) => {
  try {
    if (!_healthCache || Date.now() - _healthCache.at > 30000 || req.query.fresh === '1') _healthCache = await buildHealth();
    res.json(_healthCache);
  } catch (e) { res.json({ success: false, error: publicError(e) }); }
});
// Vider la liste des erreurs récentes (après les avoir lues)
app.post('/api/health/clear-errors', requireAdmin, (req, res) => {
  _health.errors = [];
  for (const c of Object.values(_health.crawlers)) { c.errHours = {}; c.lastWorkErr = false; }
  _health.dirty = true; _healthCache = null;
  healthSave(false);
  res.json({ success: true });
});

// Admin — lecture du journal serveur (façon terminal) depuis le site.
// ?since=<id> pour ne récupérer que les lignes plus récentes (polling incrémental).
app.get('/api/server-logs', requireAdmin, (req, res) => {
  const since = parseInt(req.query.since, 10) || 0;
  const lines = since ? _serverLog.filter(l => l.id > since) : _serverLog;
  res.json({ success: true, lines, lastId: _serverLogSeq });
});

// Admin — redémarrage du process Node depuis le site (ferme proprement puis relance).
let _restarting = false;
app.post('/api/server-restart', requireAdmin, (req, res) => {
  if (_restarting) return res.json({ success: false, error: 'Redémarrage déjà en cours' });
  _restarting = true;
  console.log(`🔄 Redémarrage demandé par ${req.session.username || req.session.userId} via le site…`);
  res.json({ success: true });
  setTimeout(async () => {
    if (_browser) { try { await _browser.close(); console.log('✅ Chrome fermé'); } catch {} }
    // server.close() arrête d'accepter de nouvelles connexions et libère le port
    // tout de suite, mais son callback n'arrive qu'une fois TOUTES les connexions
    // keep-alive existantes terminées (dont celle du polling du journal lui-même
    // ← blocage garanti). On ne l'attend donc pas : on lance le remplaçant juste
    // après avoir appelé close(), sans dépendre de son callback.
    try { httpServer.close(); } catch {}
    if (process.env.INVOCATION_ID) { // lancé par systemd : il relance tout seul sur code ≠ 0
      console.log('🚀 Relance par systemd…');
      await closeDatabases();
      return setTimeout(() => process.exit(75), 100);
    }
    try {
      spawn(process.execPath, [__filename], { cwd: __dirname, detached: true, stdio: 'ignore', env: process.env }).unref();
      console.log('🚀 Nouveau process lancé, arrêt de l\'ancien…');
    } catch (e) {
      console.error('🚨 Échec du lancement du nouveau process:', e.message);
    }
    setTimeout(() => process.exit(0), 400);
  }, 300);
});

// Admin — arrêt du process Node depuis le site, sans en relancer un autre.
// Nécessaire car un process relancé via /api/server-restart tourne sans
// console (stdio: 'ignore') — impossible à fermer autrement qu'en ligne de
// commande sinon.
app.post('/api/server-stop', requireAdmin, (req, res) => {
  if (_restarting) return res.json({ success: false, error: 'Un arrêt/redémarrage est déjà en cours' });
  _restarting = true;
  console.log(`🛑 Arrêt demandé par ${req.session.username || req.session.userId} via le site…`);
  res.json({ success: true });
  setTimeout(async () => {
    if (_browser) { try { await _browser.close(); console.log('✅ Chrome fermé'); } catch {} }
    try { httpServer.close(); } catch {}
    setTimeout(() => process.exit(0), 400);
  }, 300);
});

// Page 404 (dernière route) : JSON pour l'API, petite page pour le reste
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ success: false, error: 'Introuvable' });
  res.status(404).type('html').send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PokéBot · page introuvable</title>'
    + '<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#080D18;color:#C8D8EE;font-family:system-ui,sans-serif;text-align:center">'
    + '<div><div style="font-size:48px">⚡</div><h1 style="font-size:20px">Page introuvable</h1><a href="/" style="color:#FF9A5C">Retour à PokéBot</a></div></body>');
});

// Erreurs non rattrapées par une route (7 déc. 2026), par ex. un corps JSON mal formé ou trop
// gros : réponse courte, jamais la pile d'appels du serveur (Express l'affichait hors production).
app.use((err, req, res, next) => {
  const status = Number(err?.status || err?.statusCode) || 500;
  if (status >= 500) console.error(`Erreur ${req.method} ${req.path.slice(0, 80)} :`, err?.message || err);
  if (res.headersSent) return next(err);
  const msg = status === 413 ? 'Requête trop volumineuse' : status < 500 ? 'Requête invalide' : 'Erreur interne';
  if (req.path.startsWith('/api/')) return res.status(status).json({ success: false, error: msg });
  res.status(status).type('text/plain').send(msg);
});

const PORT = process.env.PORT || 3333;
const httpServer = app.listen(PORT, async () => {
  console.log(`\n🃏 PokéBot démarré sur http://localhost:${PORT}\n`);
  await initDiscord();
});

// Fermeture propre des bases (7 déc. 2026) : le contenu du journal -wal est reversé dans
// prices.db et le fichier -wal vidé, au lieu d'être rejoué au démarrage suivant. 3 s max.
function closeDatabases() {
  const one = d => new Promise(ok => { try { d.close(() => ok()); } catch { ok(); } });
  const all = [one(db), one(sessionStore.db)];
  if (typeof _dbBg !== 'undefined' && _dbBg) all.push(one(_dbBg));
  return Promise.race([Promise.all(all), new Promise(ok => setTimeout(ok, 3000))]);
}
async function gracefulShutdown(signal) {
  console.log(`\n${signal} reçu — arrêt propre…`);
  if (_browser) {
    try { await _browser.close(); console.log('✅ Chrome fermé'); }
    catch(e) { console.warn('⚠️  Chrome close erreur:', e.message); }
  }
  healthSave(true);
  await closeDatabases();
  process.exit(0);
}
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
