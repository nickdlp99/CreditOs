// Unit checks for money parsing, dates and the financial calculations. Expected values were computed by hand
// (see docs/independent-check.md), not copied from application output.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseHundredths, divRoundHalfUp } = require('../src/money');
const { addMonths, monthsBetween } = require('../src/dates');
const { calculateMetrics, calculateDateChecks } = require('../src/finance');

const base = { balanceCents: 290000000, propertyValueCents: 550000000, minDscrX100: 120, maxLtvBps: 7500 };

test('parses dollar strings to integer cents', () => {
  assert.equal(parseHundredths('600000').value, 60000000);
  assert.equal(parseHundredths('$600,000.5').value, 60000050);
  assert.equal(parseHundredths('0').value, 0);
  assert.equal(parseHundredths('-1').error, 'negative');
  assert.equal(parseHundredths('12.345').error, 'precision');
  assert.equal(parseHundredths('abc').error, 'invalid');
  assert.equal(parseHundredths('').error, 'required');
});

test('round half away from zero', () => {
  assert.equal(divRoundHalfUp(5, 2), 3);
  assert.equal(divRoundHalfUp(-5, 2), -3);
  assert.equal(divRoundHalfUp(52727, 100), 527);
});

test('proposal example: NOI, DSCR, LTV, debt yield, breakeven NOI and cushion', () => {
  const m = calculateMetrics({ ...base, revenueCents: 60000000, expenseCents: 24000000, debtServiceCents: 25000000 });
  assert.equal(m.noiCents, 36000000);           // 600,000 - 240,000
  assert.equal(m.dscrX100, 144);                 // 360,000 / 250,000
  assert.equal(m.dscrStatus, 'pass');
  assert.equal(m.ltvBps, 5273);                  // 2,900,000 / 5,500,000 = 52.727%
  assert.equal(m.ltvStatus, 'pass');
  assert.equal(m.debtYieldBps, 1241);            // 360,000 / 2,900,000 = 12.414%
  assert.equal(m.breakevenNoiCents, 30000000);   // 1.20 x 250,000
  assert.equal(m.noiCushionBps, 1667);           // (360,000 - 300,000) / 360,000 = 16.667%
});

test('boundary: DSCR exactly 1.20x passes a 1.20x minimum with 0.00% cushion', () => {
  const m = calculateMetrics({ ...base, revenueCents: 60000000, expenseCents: 24000000, debtServiceCents: 30000000 });
  assert.equal(m.dscrX100, 120);
  assert.equal(m.dscrStatus, 'pass');
  assert.equal(m.noiCushionBps, 0);
});

test('boundary: DSCR 1.1996x displays 1.20x but still breaches (tests use unrounded values)', () => {
  const m = calculateMetrics({ ...base, revenueCents: 29990000, expenseCents: 0, debtServiceCents: 25000000 });
  assert.equal(m.dscrX100, 120);
  assert.equal(m.dscrStatus, 'breach');
  assert.ok(m.noiCushionBps < 0);
});

test('boundary: LTV exactly 75.00% passes a 75.00% maximum', () => {
  const m = calculateMetrics({ ...base, balanceCents: 375000000, propertyValueCents: 500000000, revenueCents: 1, expenseCents: 0, debtServiceCents: 1 });
  assert.equal(m.ltvBps, 7500);
  assert.equal(m.ltvStatus, 'pass');
});

test('zero debt service: unable to test, no division by zero, no cushion', () => {
  const m = calculateMetrics({ ...base, revenueCents: 40000000, expenseCents: 15000000, debtServiceCents: 0 });
  assert.equal(m.dscrX100, null);
  assert.equal(m.dscrStatus, 'unable_to_test');
  assert.equal(m.breakevenNoiCents, null);
  assert.equal(m.noiCushionBps, null);
});

test('date helpers clamp month ends', () => {
  assert.equal(addMonths('2024-02-29', -12), '2023-02-28');
  assert.equal(addMonths('2026-11-30', 12), '2027-11-30');
  assert.equal(monthsBetween('2024-05-15', '2026-11-30'), 30);
  assert.equal(monthsBetween('2024-05-31', '2024-06-30'), 0);
});

test('appraisal exactly 36 months old is current; one day older is stale', () => {
  assert.equal(calculateDateChecks({ reviewDate: '2026-11-30', maturityDate: '2030-01-01', appraisalDate: '2023-11-30' }).appraisalStale, false);
  assert.equal(calculateDateChecks({ reviewDate: '2026-11-30', maturityDate: '2030-01-01', appraisalDate: '2023-11-29' }).appraisalStale, true);
});

test('maturity within 12 months is flagged; exactly 12 months is flagged; 12 months + 1 day is not', () => {
  const c = (m) => calculateDateChecks({ reviewDate: '2026-11-30', maturityDate: m, appraisalDate: '2026-01-01' });
  assert.equal(c('2027-06-30').maturityWatch, true);
  assert.equal(c('2027-11-30').maturityWatch, true);
  assert.equal(c('2027-12-01').maturityWatch, false);
  assert.equal(c('2026-11-30').matured, true);
});
