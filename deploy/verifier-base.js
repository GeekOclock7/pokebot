// Contrôle d'une copie de la base (migration Pi -> PC, restauration d'une sauvegarde) :
//   node deploy/verifier-base.js [chemin de prices.db]      (défaut : prices.db du site)
// Vérifie que le fichier est une base SQLite intacte (PRAGMA quick_check) et affiche le nombre
// de ventes et d'annonces suivies et la date de la dernière vente enregistrée.
// Code de sortie : 0 = base intacte, 1 = base abîmée ou illisible. Ne modifie rien.
'use strict';
const path = require('path');
const APP_DIR = process.env.POKEBOT_DIR || path.join(__dirname, '..');
const sqlite3 = require(path.join(APP_DIR, 'node_modules', 'sqlite3'));
const file = path.resolve(process.argv[2] || path.join(APP_DIR, 'prices.db'));
const fail = msg => { console.log(`ERREUR : ${msg}`); process.exit(1); };
const db = new sqlite3.Database(file, sqlite3.OPEN_READONLY, e => e && fail(`base illisible (${file}) : ${e.message}`));
db.configure('busyTimeout', 60000);
db.get('PRAGMA quick_check', (e, r) => {
  if (e || !r || r.quick_check !== 'ok') fail(`base abîmée : ${e ? e.message : JSON.stringify(r)}`);
  db.get(`SELECT (SELECT COUNT(*) FROM sold_items) AS ventes, (SELECT COUNT(*) FROM tracked_listings) AS annonces,
          (SELECT MAX(created_at) FROM sold_items) AS derniere`, (e2, c) => {
    console.log(e2 ? `OK : base intacte (${file})`
      : `OK : base intacte : ${c.ventes} ventes, ${c.annonces} annonces suivies, dernière vente enregistrée le ${c.derniere}`);
    db.close();
  });
});
