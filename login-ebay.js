/* ── login-ebay.js ──────────────────────────────────────────────────────────
 * Ouvre une fenêtre de navigateur VISIBLE pour te connecter toi-même à eBay
 * (gère 2FA/CAPTCHA normalement, comme un humain). Les cookies de session
 * sont enregistrés dans le même profil persistant (.puppeteer-profile) que
 * le serveur utilise en mode headless — donc une fois connecté ici, le
 * serveur pourra scraper les ventes terminées eBay sans se refaire bloquer.
 *
 * IMPORTANT : arrête le serveur (Linux : sudo systemctl stop pokebot) avant de lancer ce script —
 * Chrome ne permet pas à deux processus d'utiliser le même profil en même
 * temps. Relance npm start une fois terminé.
 *
 * Usage : node login-ebay.js
 * ────────────────────────────────────────────────────────────────────────── */

const puppeteer = require('puppeteer');
const path = require('path');
const fs = require('fs');
const readline = require('readline');
try { require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true }); } catch {}

function findChrome() {
  // Linux (Pi, Debian sous WSL) : le Chromium du système, comme le serveur
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const cacheRoot = path.join(process.env.USERPROFILE || process.env.HOME || '', '.cache', 'puppeteer', 'chrome');
  if (fs.existsSync(cacheRoot)) {
    const versions = fs.readdirSync(cacheRoot).filter(d => d.startsWith('win64-') && !d.endsWith('.zip'));
    for (const v of versions.sort().reverse()) {
      const candidate = path.join(cacheRoot, v, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  const systemPaths = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
  ];
  for (const p of systemPaths) if (fs.existsSync(p)) return p;
  return ['/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => fs.existsSync(p)) || null;
}

function waitForEnter(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(question, () => { rl.close(); resolve(); }));
}

(async () => {
  const userDataDir = path.join(__dirname, '.puppeteer-profile');
  const executablePath = findChrome();
  if (!executablePath) {
    console.error('❌ Chrome introuvable. Sous Linux : sudo apt install chromium. Sous Windows : lance d\'abord "npm start" une fois.');
    process.exit(1);
  }

  console.log('🌐 Ouverture du navigateur…');
  const browser = await puppeteer.launch({
    headless: false,
    userDataDir,
    executablePath,
    // Bac à sable de Chromium gardé (16 déc. 2026) ; secours : CHROME_SANS_BAC_A_SABLE=1
    args: process.env.CHROME_SANS_BAC_A_SABLE === '1' ? ['--no-sandbox', '--disable-setuid-sandbox'] : [],
  });

  const page = await browser.newPage();
  await page.goto('https://www.ebay.fr/signin/', { waitUntil: 'domcontentloaded' });

  console.log('\n👉 Connecte-toi à ton compte eBay dans la fenêtre qui vient de s\'ouvrir.');
  console.log('   Utilise de préférence un compte eBay dédié à cet usage plutôt que ton compte principal');
  console.log('   (le scraping automatisé, même prudent, n\'est pas dans les règles d\'usage d\'eBay).\n');
  await waitForEnter('Appuie sur Entrée ici une fois connecté (et la page eBay chargée) pour fermer la fenêtre… ');

  await browser.close();
  console.log(process.platform === 'linux' ? '✅ Session enregistrée. Relance PokéBot : sudo systemctl start pokebot' : '✅ Session enregistrée. Tu peux relancer "npm start".');
})().catch(e => { console.error('❌ Erreur :', e.message); process.exit(1); });
