/* ── set-export.js ──────────────────────────────────────────────────────────
 * Export d'une série complète depuis TCGdex (API ouverte, déjà utilisée par le
 * navigateur "Cartes") : un .zip avec l'image haute qualité de chaque carte et
 * un fichier cartes.csv (numéro, nom, image), envoyé au fur et à mesure.
 *
 * Zip "stocké" (sans compression : les PNG sont déjà compressés) écrit à la
 * main avec zlib.crc32 — pas de dépendance en plus. Chaque image est téléchargée
 * entièrement avant d'être écrite, donc taille et CRC sont connus d'avance et le
 * fichier part dès la 1re carte (évite le délai max du tunnel Cloudflare).
 * ────────────────────────────────────────────────────────────────────────── */

const axios = require('axios');
const zlib = require('zlib');

const TCGDEX = 'https://api.tcgdex.net/v2/fr';

function safeName(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

// En-têtes ZIP (format "stored", méthode 0), dates mises à 0 (1980)
function localHeader(nameBuf, crc, size) {
  const h = Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); // UTF-8
  h.writeUInt16LE(0, 8); h.writeUInt32LE(0, 10);
  h.writeUInt32LE(crc, 14); h.writeUInt32LE(size, 18); h.writeUInt32LE(size, 22);
  h.writeUInt16LE(nameBuf.length, 26); h.writeUInt16LE(0, 28);
  return h;
}
function centralHeader(nameBuf, crc, size, offset) {
  const h = Buffer.alloc(46);
  h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(20, 6); h.writeUInt16LE(0x0800, 8);
  h.writeUInt16LE(0, 10); h.writeUInt32LE(0, 12);
  h.writeUInt32LE(crc, 16); h.writeUInt32LE(size, 20); h.writeUInt32LE(size, 24);
  h.writeUInt16LE(nameBuf.length, 28); h.writeUInt32LE(offset, 42);
  return h;
}

// Écrit un .zip de la série setId dans res. Renvoie { cards, images }.
async function exportSetZip(setId, res) {
  const set = (await axios.get(`${TCGDEX}/sets/${encodeURIComponent(setId)}`, { timeout: 15000 })).data;
  if (!set?.cards) throw new Error('Série introuvable sur TCGdex');

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName(set.name).replace(/[^a-zA-Z0-9 _-]/g, '') || setId}.zip"`);

  const central = [];
  let offset = 0;
  const write = buf => new Promise(r => { offset += buf.length; res.write(buf) ? r() : res.once('drain', r); });
  async function addFile(name, data) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(data);
    central.push(centralHeader(nameBuf, crc, data.length, offset), nameBuf);
    await write(localHeader(nameBuf, crc, data.length));
    await write(nameBuf);
    await write(data);
  }

  const csv = [['Numéro', 'Nom', 'Fichier image', 'URL image']];
  let images = 0;
  for (const c of set.cards) {
    let file = '';
    if (c.image) {
      try {
        const img = await axios.get(`${c.image}/high.png`, { responseType: 'arraybuffer', timeout: 20000 });
        file = `${safeName(c.localId)} - ${safeName(c.name)}.png`;
        await addFile(`images/${file}`, Buffer.from(img.data));
        images++;
      } catch { file = '(image indisponible)'; }
    } else file = '(image indisponible)';
    csv.push([c.localId, c.name, file, c.image ? `${c.image}/high.png` : '']);
  }
  const csvText = '﻿' + csv.map(r => r.map(v => /[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(';')).join('\r\n');
  await addFile('cartes.csv', Buffer.from(csvText, 'utf8'));

  const cdStart = offset;
  const cd = Buffer.concat(central);
  await write(cd);
  const end = Buffer.alloc(22);
  const count = central.length / 2;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(cdStart, 16);
  res.end(end);
  return { cards: set.cards.length, images };
}

module.exports = { exportSetZip };
