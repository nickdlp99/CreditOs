// End-to-end API checks against a temporary file-backed SQLite database.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'creditos-test-'));
const dbFile = path.join(dir, 'test.db');
let db, server, base;

function start() {
  db = openDb(dbFile);
  return new Promise((resolve) => {
    server = createApp(db).listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; resolve(); });
  });
}
function stop() {
  return new Promise((resolve) => server.close(() => { db.close(); resolve(); }));
}
async function call(method, url, body) {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
}

const loanBody = { borrower_name: 'Test Borrower LLC', property_name: 'Test Plaza', property_type: 'multifamily', balance: '3000000', property_value: '5200000', min_dscr: '1.20', max_ltv: '75', maturity_date: '2029-06-30' };
const docs = { financial_statements: 'received', rent_roll: 'received', appraisal: 'received', guarantor_pfs: 'missing' };
const reviewBody = {
  review_year: 2026, review_date: '2026-11-30', revenue: '600000', operating_expenses: '240000', debt_service: '250000',
  balance: '2900000', property_value: '5500000', appraisal_date: '2024-05-15', documents: docs,
};

test.before(start);
test.after(async () => { await stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test('create loan, generate review, update exception, survive restart', async () => {
  const loan = await call('POST', '/api/loans', loanBody);
  assert.equal(loan.status, 201);
  assert.deepEqual((await call('GET', `/api/loans/${loan.body.id}/reviews`)).body, []);
  assert.equal((await call('GET', `/api/loans/${loan.body.id}`)).body.review_defaults.source, 'loan setup');

  const r = await call('POST', `/api/loans/${loan.body.id}/reviews`, reviewBody);
  assert.equal(r.status, 201);
  assert.equal(r.body.noi_cents, 36000000);
  assert.equal(r.body.dscr, '1.44');
  assert.equal(r.body.ltv_pct, '52.73');
  assert.equal(r.body.debt_yield_pct, '12.41');
  assert.equal(r.body.noi_cushion_pct, '16.67');
  assert.equal(r.body.appraisal_age_months, 30);
  assert.equal(r.body.overall_status, 'exceptions');
  assert.deepEqual(r.body.exceptions.map((e) => e.code), ['missing_guarantor_pfs']);
  const exc = r.body.exceptions[0];
  assert.equal(exc.status, 'open');

  const bad = await call('PATCH', `/api/exceptions/${exc.id}`, { status: 'cleared' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.fields.resolution_note, /required/);

  const ok = await call('PATCH', `/api/exceptions/${exc.id}`, { status: 'cleared', owner: 'N. De La Portilla', resolution_note: 'PFS dated 2026-10-31 received.' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, 'cleared');

  await stop();
  await start();
  const again = await call('GET', `/api/reviews/${r.body.id}`);
  assert.equal(again.status, 200);
  assert.equal(again.body.dscr, '1.44');
  assert.equal(again.body.narrative, r.body.narrative);
  assert.equal(again.body.exceptions[0].status, 'cleared');
  assert.equal(again.body.open_exception_count, 0);
  assert.equal((await call('GET', `/api/loans/${loan.body.id}`)).body.review_defaults.source, '2026 review');
});

test('stale appraisal and near maturity open exceptions', async () => {
  const loan = await call('POST', '/api/loans', { ...loanBody, maturity_date: '2027-06-30' });
  const r = await call('POST', `/api/loans/${loan.body.id}/reviews`, { ...reviewBody, appraisal_date: '2023-01-10', documents: { ...docs, guarantor_pfs: 'received' } });
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.exceptions.map((e) => e.code).sort(), ['appraisal_stale', 'maturity_within_12m']);
});

test('required field and invalid values are rejected with 400 and nothing is saved', async () => {
  const before = (await call('GET', '/api/loans')).body.length;
  const a = await call('POST', '/api/loans', { ...loanBody, borrower_name: '  ' });
  assert.equal(a.status, 400);
  assert.match(a.body.fields.borrower_name, /required/);
  assert.equal((await call('POST', '/api/loans', { ...loanBody, balance: '0' })).status, 400);
  assert.equal((await call('GET', '/api/loans')).body.length, before);

  const c = await call('POST', '/api/loans/1/reviews', { ...reviewBody, review_year: 2027, review_date: '2027-12-31', revenue: '-5000' });
  assert.equal(c.status, 400);
  assert.match(c.body.fields.revenue, /negative/);
  const d = await call('POST', '/api/loans/1/reviews', { ...reviewBody, review_year: 2027, review_date: '2027-12-31', appraisal_date: '2028-01-01' });
  assert.match(d.body.fields.appraisal_date, /after the review date/);
  const e = await call('POST', '/api/loans/1/reviews', { ...reviewBody, review_year: 2027, review_date: '2025-01-01' });
  assert.match(e.body.fields.review_date, /2027 or 2028/);
  const f = await call('POST', '/api/loans/1/reviews', { ...reviewBody, review_year: 2027, review_date: '2027-12-31', documents: { ...docs, rent_roll: 'lost' } });
  assert.equal(f.status, 400);
  assert.equal((await call('GET', '/api/loans/1/reviews')).body.length, 1);
});

test('missing records, bad ids, duplicate year, bad JSON, bad exception update', async () => {
  assert.equal((await call('GET', '/api/loans/999')).status, 404);
  assert.equal((await call('GET', '/api/loans/abc')).status, 400);
  assert.equal((await call('POST', '/api/loans/999/reviews', reviewBody)).status, 404);
  assert.equal((await call('GET', '/api/reviews/999')).status, 404);
  assert.equal((await call('PATCH', '/api/exceptions/999', { status: 'open' })).status, 404);
  assert.equal((await call('PATCH', '/api/exceptions/1', { status: 'closed' })).status, 400);
  assert.equal((await call('PATCH', '/api/exceptions/1', {})).status, 400);
  assert.equal((await call('POST', '/api/loans/1/reviews', reviewBody)).status, 409);
  const res = await fetch(`${base}/api/loans`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  assert.equal(res.status, 400);
});

test('zero debt service returns unable_to_test', async () => {
  const r = await call('POST', '/api/loans/1/reviews', { ...reviewBody, review_year: 2024, review_date: '2025-02-28', debt_service: '0' });
  assert.equal(r.status, 201);
  assert.equal(r.body.dscr, null);
  assert.equal(r.body.dscr_status, 'unable_to_test');
  assert.ok(r.body.exceptions.some((e) => e.code === 'dscr_unable'));
});
