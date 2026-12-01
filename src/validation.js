// Server-side validation. Each validator returns { ok: true, value } or { ok: false, errors: { field: message } }.
const { parseHundredths, MAX_CENTS } = require('./money');
const { DOCUMENT_TYPES, DOCUMENT_LABELS, DOCUMENT_STATUSES, PROPERTY_TYPES, EXCEPTION_STATUSES } = require('./finance');

const MONEY_MSG = {
  required: 'is required.',
  negative: 'cannot be negative.',
  precision: 'can have at most 2 decimal places (cents).',
  invalid: 'must be a dollar amount such as 600000 or 600,000.00.',
  too_large: 'is too large.',
};

function money(errors, body, field, label, { positive = false } = {}) {
  const r = parseHundredths(body[field]);
  if (r.error) { errors[field] = `${label} ${MONEY_MSG[r.error]}`; return null; }
  if (r.value > MAX_CENTS) { errors[field] = `${label} cannot exceed $1,000,000,000.00.`; return null; }
  if (positive && r.value === 0) { errors[field] = `${label} must be greater than $0.00.`; return null; }
  return r.value;
}

function isRealDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && y >= 2000 && y <= 2100;
}

function validateLoan(body) {
  const errors = {};
  if (!body || typeof body !== 'object') return { ok: false, errors: { _: 'Request body must be a JSON object.' } };

  const borrower = typeof body.borrower_name === 'string' ? body.borrower_name.trim() : '';
  if (!borrower) errors.borrower_name = 'Borrower name is required.';
  else if (borrower.length > 120) errors.borrower_name = 'Borrower name must be 120 characters or fewer.';

  const propertyName = typeof body.property_name === 'string' ? body.property_name.trim() : '';
  if (propertyName.length > 120) errors.property_name = 'Property name must be 120 characters or fewer.';

  if (!PROPERTY_TYPES.includes(body.property_type)) errors.property_type = 'Property type is required (multifamily, retail, office, industrial or mixed_use).';

  const balance = money(errors, body, 'balance', 'Outstanding balance', { positive: true });
  const value = money(errors, body, 'property_value', 'Property value', { positive: true });

  const dscr = parseHundredths(body.min_dscr);
  let minDscr = null;
  if (dscr.error === 'required') errors.min_dscr = 'Minimum DSCR is required.';
  else if (dscr.error) errors.min_dscr = 'Minimum DSCR must be a number with up to 2 decimals, e.g. 1.20.';
  else if (dscr.value < 50 || dscr.value > 500) errors.min_dscr = 'Minimum DSCR must be between 0.50x and 5.00x.';
  else minDscr = dscr.value;

  const ltv = parseHundredths(body.max_ltv);
  let maxLtv = null;
  if (ltv.error === 'required') errors.max_ltv = 'Maximum LTV is required.';
  else if (ltv.error) errors.max_ltv = 'Maximum LTV must be a percentage with up to 2 decimals, e.g. 75.';
  else if (ltv.value < 100 || ltv.value > 10000) errors.max_ltv = 'Maximum LTV must be between 1.00% and 100.00%.';
  else maxLtv = ltv.value;

  if (!body.maturity_date) errors.maturity_date = 'Maturity date is required.';
  else if (!isRealDate(body.maturity_date)) errors.maturity_date = 'Maturity date must be a valid date (YYYY-MM-DD) between 2000 and 2100.';

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      borrower_name: borrower, property_name: propertyName, property_type: body.property_type,
      balance_cents: balance, property_value_cents: value,
      min_dscr_x100: minDscr, max_ltv_bps: maxLtv, maturity_date: body.maturity_date,
    },
  };
}

function validateReview(body) {
  const errors = {};
  if (!body || typeof body !== 'object') return { ok: false, errors: { _: 'Request body must be a JSON object.' } };

  const yearRaw = body.review_year;
  const year = typeof yearRaw === 'number' ? yearRaw : /^\d{4}$/.test(String(yearRaw ?? '').trim()) ? Number(String(yearRaw).trim()) : NaN;
  if (yearRaw === undefined || yearRaw === null || String(yearRaw).trim() === '') errors.review_year = 'Review year is required.';
  else if (!Number.isInteger(year) || year < 2000 || year > 2100) errors.review_year = 'Review year must be a whole year between 2000 and 2100.';

  let reviewDate = null;
  if (!body.review_date) errors.review_date = 'Review date is required.';
  else if (!isRealDate(body.review_date)) errors.review_date = 'Review date must be a valid date (YYYY-MM-DD).';
  else if (!errors.review_year && (Number(body.review_date.slice(0, 4)) < year || Number(body.review_date.slice(0, 4)) > year + 1)) {
    errors.review_date = `Review date must fall in ${year} or ${year + 1} for a ${year} review.`;
  } else reviewDate = body.review_date;

  const revenue = money(errors, body, 'revenue', 'Property revenue');
  const expenses = money(errors, body, 'operating_expenses', 'Operating expenses');
  const debtService = money(errors, body, 'debt_service', 'Annual debt service');
  const balance = money(errors, body, 'balance', 'Current loan balance', { positive: true });
  const value = money(errors, body, 'property_value', 'Appraised value', { positive: true });

  let appraisalDate = null;
  if (!body.appraisal_date) errors.appraisal_date = 'Appraisal date is required.';
  else if (!isRealDate(body.appraisal_date)) errors.appraisal_date = 'Appraisal date must be a valid date (YYYY-MM-DD).';
  else if (reviewDate && body.appraisal_date > reviewDate) errors.appraisal_date = 'Appraisal date cannot be after the review date.';
  else appraisalDate = body.appraisal_date;

  const docsIn = body.documents && typeof body.documents === 'object' ? body.documents : {};
  const documents = [];
  for (const t of DOCUMENT_TYPES) {
    const s = docsIn[t];
    if (!s) errors[`documents.${t}`] = `${DOCUMENT_LABELS[t]} status is required.`;
    else if (!DOCUMENT_STATUSES.includes(s)) errors[`documents.${t}`] = `${DOCUMENT_LABELS[t]} status must be received, missing or not_applicable.`;
    else documents.push({ document_type: t, status: s });
  }
  const unknown = Object.keys(docsIn).filter(k => !DOCUMENT_TYPES.includes(k));
  if (unknown.length) errors.documents = `Unknown document type(s): ${unknown.join(', ')}.`;

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      review_year: year, review_date: reviewDate, revenue_cents: revenue, expense_cents: expenses, debt_service_cents: debtService,
      balance_cents: balance, property_value_cents: value, appraisal_date: appraisalDate, documents,
    },
  };
}

/** PATCH /api/exceptions/:id. Any subset of status, owner, due_date, resolution_note. */
function validateExceptionUpdate(body, current) {
  const errors = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: { _: 'Request body must be a JSON object.' } };
  const allowed = ['status', 'owner', 'due_date', 'resolution_note'];
  const given = Object.keys(body).filter(k => allowed.includes(k));
  const unknown = Object.keys(body).filter(k => !allowed.includes(k));
  if (unknown.length) errors._ = `Unknown field(s): ${unknown.join(', ')}.`;
  if (!given.length) errors._ = 'Provide at least one of: status, owner, due_date, resolution_note.';

  const out = {};
  if ('status' in body) {
    if (!EXCEPTION_STATUSES.includes(body.status)) errors.status = 'Status must be open, waived or cleared.';
    else out.status = body.status;
  }
  if ('owner' in body) {
    const o = typeof body.owner === 'string' ? body.owner.trim() : null;
    if (o === null) errors.owner = 'Owner must be text.';
    else if (o.length > 80) errors.owner = 'Owner must be 80 characters or fewer.';
    else out.owner = o;
  }
  if ('due_date' in body) {
    if (body.due_date === '' || body.due_date === null) out.due_date = null;
    else if (!isRealDate(body.due_date)) errors.due_date = 'Due date must be a valid date (YYYY-MM-DD).';
    else out.due_date = body.due_date;
  }
  if ('resolution_note' in body) {
    const n = typeof body.resolution_note === 'string' ? body.resolution_note.trim() : null;
    if (n === null) errors.resolution_note = 'Resolution note must be text.';
    else if (n.length > 500) errors.resolution_note = 'Resolution note must be 500 characters or fewer.';
    else out.resolution_note = n;
  }
  const finalStatus = out.status ?? current.status;
  const finalNote = out.resolution_note ?? current.resolution_note;
  if (!errors.status && !errors.resolution_note && finalStatus !== 'open' && !finalNote) {
    errors.resolution_note = `A resolution note is required to mark an exception ${finalStatus}.`;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: out };
}

function parseId(raw) {
  return /^[1-9]\d{0,9}$/.test(String(raw)) ? Number(raw) : null;
}

module.exports = { validateLoan, validateReview, validateExceptionUpdate, parseId, isRealDate };
