// ── Sauvegarde quotidienne de la base du Pi HORS de la carte SD (7 nov. 2026) ──
// Lancé chaque jour à 5h30 par le timer systemd pokebot-sauvegarde.timer
// (installé par deploy/installer-sauvegarde.sh). Lancement à la main :
//   node ~/pokemon-bot/deploy/sauvegarde-quotidienne.js
//
// 1. Si la clé USB de sauvegarde est branchée (montée sur /mnt/pokebot-sauvegardes) :
//    copie cohérente de prices.db (VACUUM INTO, même site lancé, écrite directement
//    sur la clé : rien d'écrit sur la carte SD), compressée en .gz (~4x plus petite),
//    + tracking.json, tasks.json, config.json, dans un dossier AAAA-MM-JJ.
//    Rotation : 1 copie par jour sur 14 jours, 1 par semaine sur 12 semaines,
//    1 par mois sur 12 mois (≈ 38 copies, ~15 Mo chacune).
// 2. Vérifie la dernière copie « hors carte SD » : clé USB ou PC (le PC écrit la date
//    de sa dernière copie réussie dans ~/pokemon-bot/.derniere-sauvegarde-pc).
//    Si aucune depuis plus de 48 h : alerte Discord (une fois par jour au plus).
// 3. Écrit l'état dans ~/pokemon-bot/sauvegarde-etat.json (lu par la page de santé).
// Depuis le 4 déc. 2026, server.js ne fait plus de copie sur la carte SD (sauvegardes/) :
// cette copie sur la clé la remplace (carte SD trop pleine).
'use strict';
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');

const APP_DIR = process.env.POKEBOT_DIR || path.join(__dirname, '..');
// .env lu avant les réglages : sur le PC Windows, POKEBOT_USB_DIR (dossier de sauvegarde) y est défini
try { require(path.join(APP_DIR, 'node_modules', 'dotenv')).config({ path: path.join(APP_DIR, '.env'), quiet: true }); } catch {}
const USB_DIR = process.env.POKEBOT_USB_DIR || '/mnt/pokebot-sauvegardes';
const DEST_ROOT = path.join(USB_DIR, 'pokebot');
const DB_FILE = path.join(APP_DIR, 'prices.db');
const STATE_FILE = path.join(APP_DIR, 'sauvegarde-etat.json');
const PC_MARKER = path.join(APP_DIR, '.derniere-sauvegarde-pc');
const EXTRA_FILES = ['tracking.json', 'tasks.json', 'config.json'];
const ALERT_AFTER_H = 48;
const KEEP = { days: 14, weeks: 12, months: 12 };


const now = new Date();
const localDate = d => d.toLocaleDateString('sv-SE'); // AAAA-MM-JJ, heure locale du Pi
const log = (...a) => console.log(new Date().toLocaleTimeString('fr-FR'), ...a);

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; }
}
function writeState(s) {
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, STATE_FILE);
}

// La clé est « présente » seulement si /mnt/pokebot-sauvegardes est un vrai point de
// montage (sinon on écrirait sur la carte SD sans le savoir). La clé est montée à la
// demande (automount systemd) et démontée après 2 min sans usage : en cas de coupure
// de courant (sous-tension), elle n'est presque jamais en cours d'écriture.
function usbMounted() {
  if (process.env.POKEBOT_USB_FORCE === '1') return true;
  // PC Windows (déc. 2026) : POKEBOT_USB_DIR = dossier sur une clé ou un disque (ex. E:\PokeBot).
  // « Présent » si le lecteur est branché (sinon on n'écrit rien, et l'alerte des 48 h prévient).
  if (process.platform === 'win32') {
    const root = path.parse(path.resolve(USB_DIR)).root;
    try { return fs.statfsSync(root).blocks > 0; } catch { return false; }
  }
  const target = USB_DIR.replace(/\/+$/, '');
  try { fs.readdirSync(target); } catch {} // déclenche le montage automatique
  const m = usbMount();
  return !!m && m.dir !== '/';
}
// Point de montage qui porte USB_DIR (le plus long préfixe). Sur le Pi, c'est la clé elle-même
// (/mnt/pokebot-sauvegardes) ou « / » si elle est débranchée (carte SD : refusé). Sur le PC
// portable sous WSL (déc. 2026), USB_DIR est un dossier Windows (/mnt/c/…/OneDrive/…), porté par
// le montage du lecteur C: (type 9p / drvfs / virtiofs) : accepté.
function usbMount() {
  const target = USB_DIR.replace(/\/+$/, '');
  try {
    let best = null;
    for (const l of fs.readFileSync('/proc/self/mounts', 'utf8').split('\n')) {
      const p = l.split(' ');
      if (!p[1] || p[2] === 'autofs') continue;
      const dir = p[1].replace(/\\040/g, ' ');
      if ((target === dir || target.startsWith(dir === '/' ? '/' : dir + '/')) && (!best || dir.length > best.dir.length)) best = { dir, type: p[2] };
    }
    return best;
  } catch { return null; }
}
// Lecteur Windows vu depuis WSL : SQLite y écrit mal (verrous). La copie est alors préparée sur le
// disque de Debian, puis seule la version compressée est écrite dans le dossier Windows.
function onWindowsDrive() {
  const m = process.platform === 'linux' ? usbMount() : null;
  return !!m && ['9p', 'drvfs', 'virtiofs'].includes(m.type);
}
function freeMo(dir) {
  try { const st = fs.statfsSync(dir); return Math.round(st.bavail * st.bsize / 1048576); } catch { return null; }
}

async function vacuumInto(out) {
  const sqlite3 = require(path.join(APP_DIR, 'node_modules', 'sqlite3'));
  await new Promise((resolve, reject) => {
    const db = new sqlite3.Database(DB_FILE, sqlite3.OPEN_READONLY, err => err && reject(err));
    db.configure('busyTimeout', 120000);
    db.run('VACUUM INTO ?', [out], err => {
      db.close();
      err ? reject(err) : resolve();
    });
  });
}

function isSqlite(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const b = Buffer.alloc(16);
    fs.readSync(fd, b, 0, 16, 0);
    return b.toString('latin1', 0, 15) === 'SQLite format 3';
  } finally { fs.closeSync(fd); }
}

// Garde la dernière copie de chacun des 14 derniers jours, des 12 dernières semaines
// et des 12 derniers mois. Les dossiers dont le nom n'est pas une date sont ignorés.
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  return `${y}-S${Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7)}`;
}
function selectKept(names, today) {
  const dated = names.filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort().reverse();
  const keep = new Set();
  const byPeriod = (keyFn, limit) => {
    const seen = new Set();
    for (const n of dated) {
      const k = keyFn(n);
      if (seen.has(k)) continue;
      seen.add(k);
      if (seen.size > limit) break;
      keep.add(n);
    }
  };
  const t0 = new Date(today + 'T12:00:00');
  // jours : seulement ceux des 14 derniers jours calendaires
  for (const n of dated) if ((t0 - new Date(n + 'T12:00:00')) / 86400000 < KEEP.days) keep.add(n);
  byPeriod(n => isoWeek(new Date(n + 'T12:00:00')), KEEP.weeks);
  byPeriod(n => n.slice(0, 7), KEEP.months);
  return { keep, remove: dated.filter(n => !keep.has(n)) };
}

async function copyToUsb() {
  fs.mkdirSync(DEST_ROOT, { recursive: true });
  const day = localDate(now);
  const dir = path.join(DEST_ROOT, day);
  const tmpDb = onWindowsDrive() ? path.join(require('os').tmpdir(), 'pokebot-en-cours.db') : path.join(DEST_ROOT, 'en-cours.db');
  const tmpGz = path.join(DEST_ROOT, 'en-cours.db.gz');
  const dbSize = fs.statSync(DB_FILE).size;
  const free = freeMo(USB_DIR);
  if (free !== null && free * 1048576 < dbSize * 1.5 + 50 * 1048576) {
    throw new Error(`plus assez de place sur la clé USB (${free} Mo libres)`);
  }
  for (const f of [tmpDb, tmpGz]) fs.rmSync(f, { force: true });
  const t = Date.now();
  try {
    await vacuumInto(tmpDb);
    if (!isSqlite(tmpDb) || fs.statSync(tmpDb).size < 100 * 1024) throw new Error('copie de la base invalide');
    await pipeline(fs.createReadStream(tmpDb), zlib.createGzip({ level: 6 }), fs.createWriteStream(tmpGz));
    // Relecture complète du .gz : on ne garde pas une copie illisible
    let n = 0;
    await pipeline(fs.createReadStream(tmpGz), zlib.createGunzip(), async function* (src) { for await (const c of src) n += c.length; });
    if (n !== fs.statSync(tmpDb).size) throw new Error('copie compressée illisible');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    fs.renameSync(tmpGz, path.join(dir, 'prices.db.gz'));
    for (const f of EXTRA_FILES) {
      try { fs.copyFileSync(path.join(APP_DIR, f), path.join(dir, f)); } catch {}
    }
    // Tout écrire physiquement sur la clé tout de suite (pas de données en attente si coupure)
    if (process.platform !== 'win32') try { require('child_process').execFileSync('sync', [], { timeout: 120000 }); } catch {}
  } finally {
    for (const f of [tmpDb, tmpGz]) fs.rmSync(f, { force: true });
  }
  const size = fs.statSync(path.join(dir, 'prices.db.gz')).size;
  log(`💾 Copie sur la clé USB : ${day}/prices.db.gz (${(size / 1048576).toFixed(1)} Mo, base ${(dbSize / 1048576).toFixed(1)} Mo, ${Math.round((Date.now() - t) / 1000)} s)`);

  const { keep, remove } = selectKept(fs.readdirSync(DEST_ROOT), day);
  for (const n of remove) fs.rmSync(path.join(DEST_ROOT, n), { recursive: true, force: true });
  if (remove.length) log(`🧹 Rotation : ${remove.length} ancienne(s) copie(s) supprimée(s), ${keep.size} gardée(s)`);
  return { date: now.toISOString(), taille_mo: +(size / 1048576).toFixed(1), fichier: path.join(dir, 'prices.db.gz'), nb: keep.size };
}

async function alertDiscord(text) {
  const token = (process.env.DISCORD_TOKEN || '').trim();
  const channel = (process.env.PUBLIC_LINK_CHANNEL_ID || '').trim();
  if (!token) { log('alerte Discord impossible : pas de DISCORD_TOKEN'); return false; }
  try {
    const r = await fetch(`https://discord.com/api/v10/channels/${channel}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text }),
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return true;
  } catch (e) { log('alerte Discord ratée :', e.message); return false; }
}

function readPcMarker() {
  try {
    const d = new Date(fs.readFileSync(PC_MARKER, 'utf8').trim());
    return isNaN(d) ? null : d.toISOString();
  } catch { return null; }
}

async function main() {
  const prev = readState();
  const state = {
    maj: now.toISOString(),
    ok: true,
    erreur: null,
    cle_usb: { presente: false, libre_mo: null },
    derniere_copie_usb: prev.derniere_copie_usb || null,
    nb_copies_usb: prev.nb_copies_usb || 0,
    derniere_sauvegarde_pc: null,
    derniere_copie_hors_sd: null,
    age_hors_sd_h: null,
    derniere_alerte: prev.derniere_alerte || null,
  };
  const problems = [];

  if (usbMounted()) {
    state.cle_usb.presente = true;
    try {
      const r = await copyToUsb();
      state.derniere_copie_usb = { date: r.date, taille_mo: r.taille_mo, fichier: r.fichier };
      state.nb_copies_usb = r.nb;
    } catch (e) {
      log('❌ Copie sur la clé USB ratée :', e.message);
      problems.push(`copie sur la clé USB ratée : ${e.message}`);
      state.erreur = e.message;
      state.ok = false;
    }
    state.cle_usb.libre_mo = freeMo(USB_DIR);
  } else {
    log(`ℹ️ Pas de clé USB montée sur ${USB_DIR} : seule la copie du PC protège d'une panne de carte SD.`);
  }

  state.derniere_sauvegarde_pc = readPcMarker();
  const offSd = [state.derniere_copie_usb && state.derniere_copie_usb.date, state.derniere_sauvegarde_pc]
    .filter(Boolean).sort().pop() || null;
  state.derniere_copie_hors_sd = offSd;
  state.age_hors_sd_h = offSd ? Math.round((now - new Date(offSd)) / 360000) / 10 : null;
  if (state.age_hors_sd_h === null || state.age_hors_sd_h > ALERT_AFTER_H) {
    const quand = offSd ? `depuis ${Math.floor(state.age_hors_sd_h / 24)} jour(s) (dernière : ${new Date(offSd).toLocaleString('fr-FR')})` : 'jamais';
    problems.push(`aucune copie de la base hors de la carte SD ${quand}. Allume le PC ou branche la clé USB de sauvegarde`);
    state.ok = false;
  }
  log(`ℹ️ Dernière copie hors carte SD : ${offSd ? new Date(offSd).toLocaleString('fr-FR') : 'aucune'}`);

  // Une alerte Discord par jour au plus
  if (problems.length && (!state.derniere_alerte || now - new Date(state.derniere_alerte) > 20 * 3600000)) {
    if (await alertDiscord(`⚠️ Sauvegarde du Pi : ${problems.join(' ; ')}.`)) state.derniere_alerte = now.toISOString();
  }
  writeState(state);
  process.exit(state.erreur ? 1 : 0);
}

if (require.main === module) main().catch(e => {
  console.error('sauvegarde quotidienne :', e);
  try { writeState({ ...readState(), maj: now.toISOString(), ok: false, erreur: e.message }); } catch {}
  process.exit(1);
});

module.exports = { selectKept };
