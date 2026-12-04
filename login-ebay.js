/* ── login-ebay.js ──────────────────────────────────────────────────────────
 * Ouvre une fenêtre de navigateur VISIBLE pour te connecter toi-même à eBay
 * (gère 2FA/CAPTCHA normalement, comme un humain). Les cookies de session
 * sont enregistrés dans le même profil persistant (.puppeteer-profile) que
 * le serveur utilise en mode headless — donc une fois connecté ici, le
 * serveur pourra scraper les ventes terminées eBay sans se refaire bloquer.
 *
 * IMPORTANT : arrête le serveur (npm start) avant de lancer ce script —
 * Chrome ne permet pas à deux processus d'utiliser le même profil en même
 * temps. Relance npm start une fois terminé.
 *
 * Usage : node login-ebay.js
 * ────────────────────────────────────────────────────────────────────────── */

const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const path = require('path');
const fs = require('fs');
const readline = require('readline');

puppeteer.use(StealthPlugin());

function findChrome() {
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
  return null;
}

function waitForEnter(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(question, () => { rl.close(); resolve(); }));
}

(async () => {
  const userDataDir = path.join(__dirname, '.puppeteer-profile');
  const executablePath = findChrome();
  if (!executablePath) {
    console.error('❌ Chrome introuvable. Lance d\'abord "npm start" une fois pour que Puppeteer télécharge Chrome.');
    process.exit(1);
  }

  console.log('🌐 Ouverture du navigateur…');
  const browser = await puppeteer.launch({
    headless: false,
    userDataDir,
    executablePath,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-blink-features=AutomationControlled'],
    ignoreDefaultArgs: ['--enable-automation'],
  });

  const page = await browser.newPage();
  await page.goto('https://www.ebay.fr/signin/', { waitUntil: 'domcontentloaded' });

  console.log('\n👉 Connecte-toi à ton compte eBay dans la fenêtre qui vient de s\'ouvrir.');
  console.log('   Utilise de préférence un compte eBay dédié à cet usage plutôt que ton compte principal');
  console.log('   (le scraping automatisé, même prudent, n\'est pas dans les règles d\'usage d\'eBay).\n');
  await waitForEnter('Appuie sur Entrée ici une fois connecté (et la page eBay chargée) pour fermer la fenêtre… ');

  await browser.close();
  console.log('✅ Session enregistrée. Tu peux relancer "npm start".');
})().catch(e => { console.error('❌ Erreur :', e.message); process.exit(1); });
