// ── Superviseur de PokéBot sur un PC Windows (déc. 2026, migration depuis le Raspberry Pi) ──
// Joue le rôle de systemd sur le Pi : lancé au démarrage de Windows par la tâche planifiée
// « PokeBot » (créée par deploy/windows/installer-windows.ps1), il
//  - lance server.js et le relance s'il plante (code ≠ 0) ou si on clique sur « Redémarrer »
//    dans le site (code 75) ; un « Arrêter » depuis le site (code 0) le laisse arrêté ;
//  - écrit tout le journal dans logs\pokebot-AAAA-MM-JJ.log (14 jours gardés) ;
//  - lance deploy/verifier-site.js après chaque démarrage (alerte Discord si le site ne va pas) ;
//  - répond aux commandes de deploy/windows/pokebot.ps1 sur http://127.0.0.1:3334
//    (GET /etat, POST /redemarrer, POST /arreter). Seulement en local, jamais depuis internet.
// Windows n'a pas de SIGTERM : l'arrêt propre passe par le canal de messages de Node
// (server.js écoute « arret » et se ferme proprement, comme sur le Pi).
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const APP_DIR = path.resolve(__dirname, '..', '..');
try { require(path.join(APP_DIR, 'node_modules', 'dotenv')).config({ path: path.join(APP_DIR, '.env'), quiet: true }); } catch {}
const LOG_DIR = path.join(APP_DIR, 'logs');
const CONTROL_PORT = parseInt(process.env.POKEBOT_CONTROLE_PORT, 10) || 3334;
const HEAP_MO = parseInt(process.env.POKEBOT_HEAP_MO, 10) || 0; // 0 = réglage par défaut de Node
const KEEP_LOG_DAYS = 14;
const STOP_TIMEOUT_MS = 30000;

fs.mkdirSync(LOG_DIR, { recursive: true });

// ── Journal ──
let logDay = '', logStream = null;
function stream() {
  const day = new Date().toLocaleDateString('sv-SE');
  if (day !== logDay) {
    if (logStream) logStream.end();
    logDay = day;
    logStream = fs.createWriteStream(path.join(LOG_DIR, `pokebot-${day}.log`), { flags: 'a' });
    cleanOldLogs();
  }
  return logStream;
}
function cleanOldLogs() {
  try {
    for (const f of fs.readdirSync(LOG_DIR)) {
      const m = /^pokebot-(\d{4}-\d{2}-\d{2})\.log$/.exec(f);
      if (m && Date.now() - new Date(m[1] + 'T12:00:00') > KEEP_LOG_DAYS * 86400000) fs.rmSync(path.join(LOG_DIR, f), { force: true });
    }
  } catch {}
}
const stamp = () => new Date().toLocaleString('sv-SE').slice(5); // MM-JJ HH:MM:SS
function write(prefix, text) {
  const out = stream();
  for (const line of String(text).split(/\r?\n/)) if (line) out.write(`${stamp()} ${prefix}${line}\n`);
}
function pipeLines(src, prefix) {
  let buf = '';
  src.setEncoding('utf8');
  src.on('data', d => {
    buf += d;
    const i = buf.lastIndexOf('\n');
    if (i >= 0) { write(prefix, buf.slice(0, i)); buf = buf.slice(i + 1); }
  });
  src.on('end', () => { if (buf) write(prefix, buf); });
}
const say = msg => { write('[superviseur] ', msg); console.log(msg); };

// ── Processus du site ──
let child = null, startedAt = null, wanted = 'run'; // run | restart | stop
let restarts = [];
let verifier = null;

function start() {
  wanted = 'run';
  const args = [...(HEAP_MO ? [`--max-old-space-size=${HEAP_MO}`] : []), 'server.js'];
  child = spawn(process.execPath, args, {
    cwd: APP_DIR,
    env: { ...process.env, NODE_ENV: process.env.NODE_ENV || 'production', POKEBOT_SUPERVISE: '1' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
  });
  startedAt = new Date();
  say(`PokéBot démarré (processus ${child.pid})`);
  pipeLines(child.stdout, '');
  pipeLines(child.stderr, '');
  child.on('error', e => say(`Lancement impossible : ${e.message}`));
  child.on('exit', onExit);
  // Vérification du site comme sur le Pi (service pokebot-verif) : attend qu'il réponde, contrôle
  // les fichiers servis en local et par Cloudflare, prévient sur Discord si besoin.
  setTimeout(runVerifier, 15000).unref();
}

function runVerifier() {
  if (!child || verifier) return;
  verifier = spawn(process.execPath, [path.join(APP_DIR, 'deploy', 'verifier-site.js')], {
    cwd: APP_DIR, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  pipeLines(verifier.stdout, '[verif] ');
  pipeLines(verifier.stderr, '[verif] ');
  verifier.on('exit', () => { verifier = null; });
  verifier.on('error', () => { verifier = null; });
}

function onExit(code, signal) {
  const was = wanted;
  child = null;
  say(`PokéBot s'est arrêté (code ${code}${signal ? ', ' + signal : ''})`);
  if (was === 'stop') return quit(0);
  if (was === 'restart') return start();
  if (code === 0) { say('Arrêt demandé depuis le site : PokéBot reste arrêté (relance : pokebot.ps1 demarrer).'); return quit(0); }
  // Plantage, blocage détecté, mémoire dépassée, ou « Redémarrer » du site (code 75) : relance.
  const now = Date.now();
  restarts = restarts.filter(t => now - t < 5 * 60000).concat(now);
  const delay = restarts.length > 5 ? 60000 : 5000; // plante en boucle : on espace les relances
  say(`Relance dans ${delay / 1000} s${restarts.length > 5 ? ' (plusieurs plantages en 5 min)' : ''}…`);
  setTimeout(() => { if (wanted !== 'stop') start(); }, delay);
}

function stopChild(next) {
  wanted = next;
  if (!child) { if (next === 'restart') start(); else quit(0); return; }
  try { child.send('arret'); } catch { try { child.kill(); } catch {} }
  const c = child;
  setTimeout(() => { if (child === c) { say('Arrêt propre trop long : processus tué.'); try { c.kill(); } catch {} } }, STOP_TIMEOUT_MS).unref();
}

function quit(code) {
  try { server.close(); } catch {}
  if (logStream) logStream.end(() => process.exit(code)); else process.exit(code);
  setTimeout(() => process.exit(code), 3000).unref();
}

// ── Commandes locales (deploy/windows/pokebot.ps1) ──
const server = http.createServer((req, res) => {
  const reply = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
  if (req.method === 'GET' && req.url === '/etat') {
    return reply(200, { ok: true, en_marche: !!child, pid: child ? child.pid : null, depuis: startedAt, superviseur_pid: process.pid, relances_5min: restarts.length });
  }
  if (req.method === 'POST' && req.url === '/redemarrer') { say('Redémarrage demandé (pokebot.ps1)'); reply(200, { ok: true }); return stopChild('restart'); }
  if (req.method === 'POST' && req.url === '/arreter') { say('Arrêt demandé (pokebot.ps1)'); reply(200, { ok: true }); return stopChild('stop'); }
  reply(404, { ok: false });
});
server.on('error', e => {
  if (e.code === 'EADDRINUSE') {
    console.error(`Un superviseur PokéBot tourne déjà (port ${CONTROL_PORT} occupé) : rien à faire.`);
    write('[superviseur] ', `Deuxième lancement ignoré : un superviseur tourne déjà (port ${CONTROL_PORT}).`);
    process.exit(0);
  }
  say(`Erreur du port de commande : ${e.message}`);
});
server.listen(CONTROL_PORT, '127.0.0.1', () => {
  say(`Superviseur prêt (dossier ${APP_DIR}, Node ${process.version})`);
  start();
});

// Ctrl+C si lancé à la main dans une console
process.on('SIGINT', () => { say('Ctrl+C : arrêt propre…'); stopChild('stop'); });
