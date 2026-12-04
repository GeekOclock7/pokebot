const sqlite3 = require('sqlite3');
const db = new sqlite3.Database(require('path').join(__dirname, 'prices.db'));
db.serialize(() => {
  db.run("DELETE FROM sold_items WHERE date(created_at) = date('now','localtime')", function() { console.log('sold_items supprimés:', this.changes); });
  db.run("DELETE FROM analyses WHERE date(created_at) = date('now','localtime')", function() { console.log('analyses supprimées:', this.changes); });
  db.run("DELETE FROM task_results WHERE date(run_at) = date('now','localtime')", function() { console.log('task_results supprimés:', this.changes); db.close(); });
});
