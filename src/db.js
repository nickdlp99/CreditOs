const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { DB_PATH, SCHEMA_PATH } = require('./config');

/** Open (and create if needed) the file-backed SQLite database and apply the schema. */
function openDb(dbPath = DB_PATH) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON'); // SQLite leaves FK enforcement off unless enabled per connection
  db.exec(fs.readFileSync(SCHEMA_PATH, 'utf8'));
  return db;
}

module.exports = { openDb };
