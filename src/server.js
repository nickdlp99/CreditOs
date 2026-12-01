const { openDb } = require('./db');
const { createApp } = require('./app');
const { PORT, DB_PATH } = require('./config');

const db = openDb();
const app = createApp(db);
const server = app.listen(PORT, () => {
  console.log(`CreditOS running at http://localhost:${PORT}`);
  console.log(`SQLite database: ${DB_PATH}`);
});

function shutdown() {
  server.close(() => { db.close(); process.exit(0); });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
