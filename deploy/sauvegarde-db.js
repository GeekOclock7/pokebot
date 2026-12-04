// Copie cohérente de prices.db (même pendant que le site écrit dedans) vers le
// chemin donné, pour la sauvegarde vers le PC (deploy/sauvegarde-pi.ps1).
const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3');
const out = process.argv[2] || '/tmp/pokebot-sauvegarde.db';
fs.rmSync(out, { force: true });
const db = new sqlite3.Database(path.join(__dirname, '..', 'prices.db'));
db.configure('busyTimeout', 30000);
db.run('VACUUM INTO ?', [out], err => {
  if (err) { console.error(err.message); process.exit(1); }
  db.close();
});
