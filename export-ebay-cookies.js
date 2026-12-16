/* ── export-ebay-cookies.js ─────────────────────────────────────────────────
 * Sur le PC : copie la session eBay du profil du bot (.puppeteer-profile) dans
 * ebay-cookies.json, pour la transférer sur un autre ordinateur (Raspberry Pi).
 * Le profil Chrome de Windows est chiffré pour ce PC : il ne se copie pas tel quel.
 * Le serveur importe ce fichier au démarrage de son navigateur puis le supprime.
 *
 * ATTENTION : ce fichier contient ta session eBay. Ne le partage pas.
 * Arrête le serveur avant (Chrome ne peut pas ouvrir le profil deux fois).
 *
 * Usage : node export-ebay-cookies.js
 * ────────────────────────────────────────────────────────────────────────── */

const puppeteer = require('puppeteer');
const path = require('path');
const fs = require('fs');

function findChrome() {
  const cacheRoot = path.join(process.env.USERPROFILE || process.env.HOME || '', '.cache', 'puppeteer', 'chrome');
  if (fs.existsSync(cacheRoot)) {
    for (const v of fs.readdirSync(cacheRoot).filter(d => d.startsWith('win64-')).sort().reverse()) {
      const candidate = path.join(cacheRoot, v, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return ['/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => fs.existsSync(p)) || null;
}

(async () => {
  const browser = await puppeteer.launch({
    headless: true,
    userDataDir: path.join(__dirname, '.puppeteer-profile'),
    executablePath: findChrome() || undefined,
    // Bac à sable de Chromium gardé (16 déc. 2026) ; secours : CHROME_SANS_BAC_A_SABLE=1
    args: process.env.CHROME_SANS_BAC_A_SABLE === '1' ? ['--no-sandbox', '--disable-setuid-sandbox'] : [],
  });
  const page = await browser.newPage();
  const session = await page.createCDPSession();
  const { cookies } = await session.send('Network.getAllCookies');
  await browser.close();

  const ebay = cookies
    .filter(c => /(^|\.)ebay\.[a-z.]+$/.test(c.domain.replace(/^\./, '')) || c.domain.includes('ebay.'))
    .map(({ name, value, domain, path: p, expires, httpOnly, secure, sameSite }) =>
      ({ name, value, domain, path: p, expires, httpOnly, secure, ...(sameSite ? { sameSite } : {}) }));
  if (!ebay.length) {
    console.error('❌ Aucun cookie eBay dans le profil : connecte-toi d\'abord avec login-ebay.js');
    process.exit(1);
  }
  fs.writeFileSync(path.join(__dirname, 'ebay-cookies.json'), JSON.stringify(ebay));
  console.log(`✅ ${ebay.length} cookies eBay exportés dans ebay-cookies.json`);
})().catch(e => { console.error('❌ Erreur :', e.message); process.exit(1); });
