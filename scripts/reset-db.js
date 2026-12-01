// Delete the database file, recreate the schema and (unless --empty) load fictional seed data.
// Usage: npm run db:reset   |   npm run db:init (schema only, keeps existing data)
const fs = require('fs');
const path = require('path');
const { openDb } = require('../src/db');
const { createService } = require('../src/service');
const { validateLoan, validateReview } = require('../src/validation');
const { DB_PATH } = require('../src/config');

const args = process.argv.slice(2);
const initOnly = args.includes('--init');
const empty = args.includes('--empty');

if (initOnly) {
  openDb().close();
  console.log(`Schema ready at ${DB_PATH} (existing data kept).`);
  process.exit(0);
}

for (const suffix of ['', '-wal', '-shm']) {
  try { fs.unlinkSync(DB_PATH + suffix); } catch (e) { if (e.code !== 'ENOENT') throw e; }
}
const db = openDb();
if (!empty) {
  const svc = createService(db);
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'seed', 'sample-data.json'), 'utf8'));
  for (const l of data.loans) {
    const v = validateLoan(l);
    if (!v.ok) throw new Error(`Bad seed loan ${l.borrower_name}: ${JSON.stringify(v.errors)}`);
    const loan = svc.createLoan(v.value);
    for (const r of l.reviews) {
      const rv = validateReview(r);
      if (!rv.ok) throw new Error(`Bad seed review: ${JSON.stringify(rv.errors)}`);
      svc.createReview(loan.id, rv.value);
    }
  }
}
const counts = db.prepare('SELECT (SELECT COUNT(*) FROM loans) loans, (SELECT COUNT(*) FROM annual_reviews) reviews').get();
db.close();
console.log(`Database reset at ${DB_PATH}: ${counts.loans} loans, ${counts.reviews} reviews${empty ? ' (empty)' : ' (fictional seed data)'}.`);
