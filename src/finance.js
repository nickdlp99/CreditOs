// Pure financial logic: NOI, DSCR, LTV, debt yield, DSCR cushion, covenant tests,
// maturity and appraisal-age checks, documentation exceptions and the review narrative.
const { divRoundHalfUp, formatCents, formatHundredths } = require('./money');
const { addMonths, monthsBetween } = require('./dates');

const DOCUMENT_TYPES = ['financial_statements', 'rent_roll', 'appraisal', 'guarantor_pfs'];
const DOCUMENT_LABELS = {
  financial_statements: 'Property financial statements',
  rent_roll: 'Rent roll',
  appraisal: 'Valuation / appraisal',
  guarantor_pfs: 'Guarantor PFS',
};
const DOCUMENT_STATUSES = ['received', 'missing', 'not_applicable'];
const PROPERTY_TYPES = ['multifamily', 'retail', 'office', 'industrial', 'mixed_use'];
const EXCEPTION_STATUSES = ['open', 'waived', 'cleared'];

// Sample review policy (fictional, for this prototype)
const POLICY = {
  appraisalMaxAgeMonths: 36, // an appraisal older than this at the review date is stale
  maturityWatchMonths: 12,   // maturity within this window of the review date is flagged
};

/**
 * Calculate metrics and covenant results from integer inputs.
 * Covenant tests use exact integer cross-multiplication on unrounded values, so a DSCR of
 * 1.1996x (displayed 1.20x) still breaches a 1.20x minimum. Rounded values are for display only.
 */
function calculateMetrics({ revenueCents, expenseCents, debtServiceCents, balanceCents, propertyValueCents, minDscrX100, maxLtvBps }) {
  const noiCents = revenueCents - expenseCents;
  const noi = BigInt(noiCents), ds = BigInt(debtServiceCents), bal = BigInt(balanceCents), val = BigInt(propertyValueCents);

  let dscrX100 = null, breakevenNoiCents = null, noiCushionBps = null;
  let dscrStatus = 'unable_to_test';
  if (ds > 0n) {
    dscrX100 = divRoundHalfUp(noi * 100n, ds);
    dscrStatus = noi * 100n >= BigInt(minDscrX100) * ds ? 'pass' : 'breach'; // NOI/DS >= min/100
    // Breakeven NOI = lowest NOI that still meets the minimum DSCR = min/100 x DS
    breakevenNoiCents = divRoundHalfUp(BigInt(minDscrX100) * ds, 100n);
    // Cushion = share of NOI that can be lost before a breach = (NOI - min x DS) / NOI
    if (noi > 0n) noiCushionBps = divRoundHalfUp((noi * 100n - BigInt(minDscrX100) * ds) * 10000n, noi * 100n);
  }

  // Balance and value are validated > 0
  const ltvBps = divRoundHalfUp(bal * 10000n, val);
  const ltvStatus = bal * 10000n <= BigInt(maxLtvBps) * val ? 'pass' : 'breach'; // bal/val <= max/10000
  const debtYieldBps = divRoundHalfUp(noi * 10000n, bal);

  return { noiCents, dscrX100, dscrStatus, ltvBps, ltvStatus, debtYieldBps, breakevenNoiCents, noiCushionBps };
}

/** Maturity and appraisal-age checks relative to the review date. */
function calculateDateChecks({ reviewDate, maturityDate, appraisalDate }) {
  const matured = maturityDate <= reviewDate;
  const maturityWatch = !matured && maturityDate <= addMonths(reviewDate, POLICY.maturityWatchMonths);
  // Stale when the appraisal date is before (review date - 36 months); exactly 36 months old is still current.
  const appraisalStale = appraisalDate < addMonths(reviewDate, -POLICY.appraisalMaxAgeMonths);
  return {
    matured, maturityWatch, appraisalStale,
    monthsToMaturity: matured ? 0 : monthsBetween(reviewDate, maturityDate),
    appraisalAgeMonths: monthsBetween(appraisalDate, reviewDate),
  };
}

/** Exception list generated with a new review. Each becomes a tracked row in review_exceptions. */
function buildExceptions({ m, d, loan, reviewDate, appraisalDate, documents }) {
  const ex = [];
  if (m.dscrStatus === 'breach') ex.push({ category: 'covenant', code: 'dscr_breach', message: `DSCR covenant breach: ${formatHundredths(m.dscrX100)}x is below the ${formatHundredths(loan.min_dscr_x100)}x minimum.` });
  if (m.dscrStatus === 'unable_to_test') ex.push({ category: 'covenant', code: 'dscr_unable', message: 'DSCR unable to test: annual debt service is $0.00.' });
  if (m.ltvStatus === 'breach') ex.push({ category: 'covenant', code: 'ltv_breach', message: `LTV covenant breach: ${formatHundredths(m.ltvBps)}% exceeds the ${formatHundredths(loan.max_ltv_bps)}% maximum.` });
  if (d.matured) ex.push({ category: 'maturity', code: 'matured', message: `Loan matured on ${loan.maturity_date}, on or before the review date ${reviewDate}.` });
  if (d.maturityWatch) ex.push({ category: 'maturity', code: 'maturity_within_12m', message: `Loan matures ${loan.maturity_date}, within ${POLICY.maturityWatchMonths} months of the review date; refinance or renewal plan needed.` });
  if (d.appraisalStale) ex.push({ category: 'collateral', code: 'appraisal_stale', message: `Appraisal dated ${appraisalDate} is ${d.appraisalAgeMonths} months old, over the ${POLICY.appraisalMaxAgeMonths}-month limit; LTV may be unreliable.` });
  for (const doc of documents) {
    if (doc.status === 'missing') ex.push({ category: 'document', code: `missing_${doc.document_type}`, message: `Missing document: ${DOCUMENT_LABELS[doc.document_type]}.` });
  }
  return ex;
}

const STATUS_WORD = { pass: 'PASS', breach: 'BREACH', unable_to_test: 'UNABLE TO TEST' };
const TYPE_LABEL = { multifamily: 'Multifamily', retail: 'Retail', office: 'Office', industrial: 'Industrial', mixed_use: 'Mixed-use' };

/** Templated narrative saved with the review. */
function buildNarrative({ loan, year, reviewDate, inputs, m, d, documents, exceptions, prior }) {
  const L = [];
  const prop = [loan.property_name, TYPE_LABEL[loan.property_type]].filter(Boolean).join(', ');
  L.push(`${year} Annual Review: ${loan.borrower_name}${prop ? ` (${prop})` : ''}, prepared as of ${reviewDate}.`);
  L.push(`Property revenue of ${formatCents(inputs.revenueCents)} less operating expenses of ${formatCents(inputs.expenseCents)} produced NOI of ${formatCents(m.noiCents)}.`);

  if (m.dscrStatus === 'unable_to_test') {
    L.push('DSCR: UNABLE TO TEST. Annual debt service was reported as $0.00.');
  } else {
    let s = `DSCR is ${formatHundredths(m.dscrX100)}x against a ${formatHundredths(loan.min_dscr_x100)}x minimum (${STATUS_WORD[m.dscrStatus]}).`;
    if (prior && prior.dscr_x100 !== null) {
      const delta = m.dscrX100 - prior.dscr_x100;
      s += delta === 0
        ? ` DSCR was unchanged from ${prior.review_year} (${formatHundredths(prior.dscr_x100)}x).`
        : ` DSCR ${delta > 0 ? 'improved' : 'declined'} ${formatHundredths(Math.abs(delta))}x from ${formatHundredths(prior.dscr_x100)}x in ${prior.review_year}.`;
    }
    L.push(s);
    if (m.noiCushionBps !== null && m.noiCushionBps >= 0) {
      L.push(`Breakeven NOI at the covenant is ${formatCents(m.breakevenNoiCents)}; NOI could decline ${formatHundredths(m.noiCushionBps)}% before a DSCR breach.`);
    } else if (m.breakevenNoiCents !== null) {
      L.push(`Breakeven NOI at the covenant is ${formatCents(m.breakevenNoiCents)}; NOI is ${formatCents(m.breakevenNoiCents - m.noiCents)} short of compliance.`);
    }
  }
  L.push(`LTV is ${formatHundredths(m.ltvBps)}% (${formatCents(inputs.balanceCents)} balance / ${formatCents(inputs.propertyValueCents)} appraised value dated ${inputs.appraisalDate}) against a ${formatHundredths(loan.max_ltv_bps)}% maximum (${STATUS_WORD[m.ltvStatus]}). Debt yield is ${formatHundredths(m.debtYieldBps)}%.`);
  L.push(d.appraisalStale
    ? `The appraisal is ${d.appraisalAgeMonths} months old and exceeds the ${POLICY.appraisalMaxAgeMonths}-month policy limit.`
    : `The appraisal is ${d.appraisalAgeMonths} months old (limit ${POLICY.appraisalMaxAgeMonths}).`);
  L.push(d.matured
    ? `The loan matured on ${loan.maturity_date}.`
    : `The loan matures ${loan.maturity_date} (${d.monthsToMaturity} months)${d.maturityWatch ? ', inside the 12-month watch window' : ''}.`);

  const required = documents.filter(x => x.status !== 'not_applicable');
  const received = required.filter(x => x.status === 'received');
  const missing = documents.filter(x => x.status === 'missing').map(x => DOCUMENT_LABELS[x.document_type]);
  const na = documents.length - required.length;
  L.push(`Documentation: ${received.length} of ${required.length} required items received${na ? ` (${na} not applicable)` : ''}${missing.length ? `; outstanding: ${missing.join(', ')}` : ''}.`);
  L.push(exceptions.length
    ? `Overall: EXCEPTIONS NOTED. ${exceptions.length} item(s) opened for follow-up.`
    : 'Overall: CLEAN. No covenant, maturity, collateral or documentation exceptions.');
  return L.join(' ');
}

module.exports = {
  DOCUMENT_TYPES, DOCUMENT_LABELS, DOCUMENT_STATUSES, PROPERTY_TYPES, EXCEPTION_STATUSES, POLICY,
  calculateMetrics, calculateDateChecks, buildExceptions, buildNarrative,
};
