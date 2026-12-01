// Data access + review workflow. Every financial summary is derived from stored records.
const { calculateMetrics, calculateDateChecks, buildExceptions, buildNarrative, DOCUMENT_TYPES } = require('./finance');
const { formatHundredths } = require('./money');

class NotFoundError extends Error { constructor(msg) { super(msg); this.status = 404; } }
class ConflictError extends Error { constructor(msg) { super(msg); this.status = 409; } }

function presentLoan(row) {
  if (!row) return row;
  return { ...row, min_dscr: formatHundredths(row.min_dscr_x100), max_ltv_pct: formatHundredths(row.max_ltv_bps) };
}

function presentReview(row, documents, exceptions, loan) {
  const dates = calculateDateChecks({ reviewDate: row.review_date, maturityDate: loan.maturity_date, appraisalDate: row.appraisal_date });
  return {
    ...row,
    dscr: formatHundredths(row.dscr_x100),
    ltv_pct: formatHundredths(row.ltv_bps),
    debt_yield_pct: formatHundredths(row.debt_yield_bps),
    noi_cushion_pct: formatHundredths(row.noi_cushion_bps),
    months_to_maturity: dates.monthsToMaturity,
    appraisal_age_months: dates.appraisalAgeMonths,
    documents: DOCUMENT_TYPES.map(t => documents.find(d => d.document_type === t)).filter(Boolean),
    exceptions,
    open_exception_count: exceptions.filter(e => e.status === 'open').length,
  };
}

function createService(db) {
  const q = {
    listLoans: db.prepare(`
      SELECT l.*,
        r.review_year AS latest_review_year, r.overall_status AS latest_overall_status,
        (SELECT COUNT(*) FROM annual_reviews x WHERE x.loan_id = l.id) AS review_count,
        (SELECT COUNT(*) FROM review_exceptions e WHERE e.review_id = r.id AND e.status = 'open') AS latest_open_exceptions
      FROM loans l
      LEFT JOIN annual_reviews r ON r.id = (SELECT id FROM annual_reviews WHERE loan_id = l.id ORDER BY review_year DESC LIMIT 1)
      ORDER BY l.id`),
    getLoan: db.prepare('SELECT * FROM loans WHERE id = ?'),
    insertLoan: db.prepare(`INSERT INTO loans (borrower_name, property_name, property_type, balance_cents, property_value_cents, min_dscr_x100, max_ltv_bps, maturity_date)
      VALUES (@borrower_name, @property_name, @property_type, @balance_cents, @property_value_cents, @min_dscr_x100, @max_ltv_bps, @maturity_date)`),
    latestReview: db.prepare('SELECT balance_cents, property_value_cents, appraisal_date, review_year FROM annual_reviews WHERE loan_id = ? ORDER BY review_year DESC LIMIT 1'),
    reviewsForLoan: db.prepare('SELECT * FROM annual_reviews WHERE loan_id = ? ORDER BY review_year DESC'),
    getReview: db.prepare('SELECT * FROM annual_reviews WHERE id = ?'),
    reviewByYear: db.prepare('SELECT * FROM annual_reviews WHERE loan_id = ? AND review_year = ?'),
    docsForReview: db.prepare('SELECT document_type, status FROM review_documents WHERE review_id = ? ORDER BY id'),
    excForReview: db.prepare('SELECT * FROM review_exceptions WHERE review_id = ? ORDER BY id'),
    getException: db.prepare('SELECT * FROM review_exceptions WHERE id = ?'),
    insertReview: db.prepare(`INSERT INTO annual_reviews
      (loan_id, review_year, review_date, revenue_cents, expense_cents, debt_service_cents, balance_cents, property_value_cents, appraisal_date,
       noi_cents, dscr_x100, ltv_bps, debt_yield_bps, breakeven_noi_cents, noi_cushion_bps, dscr_status, ltv_status, overall_status, narrative)
      VALUES (@loan_id, @review_year, @review_date, @revenue_cents, @expense_cents, @debt_service_cents, @balance_cents, @property_value_cents, @appraisal_date,
       @noi_cents, @dscr_x100, @ltv_bps, @debt_yield_bps, @breakeven_noi_cents, @noi_cushion_bps, @dscr_status, @ltv_status, @overall_status, @narrative)`),
    insertDoc: db.prepare('INSERT INTO review_documents (review_id, document_type, status) VALUES (?, ?, ?)'),
    insertExc: db.prepare('INSERT INTO review_exceptions (review_id, code, category, message) VALUES (?, ?, ?, ?)'),
    updateExc: db.prepare(`UPDATE review_exceptions SET status = @status, owner = @owner, due_date = @due_date, resolution_note = @resolution_note,
      updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = @id`),
  };

  function requireLoan(id) {
    const loan = q.getLoan.get(id);
    if (!loan) throw new NotFoundError(`Loan ${id} not found.`);
    return loan;
  }

  // One transaction: review row + document rows + exception rows are saved together or not at all.
  const insertReviewTx = db.transaction((row, documents, exceptions) => {
    const reviewId = Number(q.insertReview.run(row).lastInsertRowid);
    for (const d of documents) q.insertDoc.run(reviewId, d.document_type, d.status);
    for (const e of exceptions) q.insertExc.run(reviewId, e.code, e.category, e.message);
    return reviewId;
  });

  const svc = {
    listLoans: () => q.listLoans.all().map(presentLoan),

    /** Loan plus defaults for the next review form (latest review's balance/value/appraisal, else setup values). */
    getLoan(id) {
      const loan = requireLoan(id);
      const last = q.latestReview.get(id);
      return {
        ...presentLoan(loan),
        review_defaults: last
          ? { balance_cents: last.balance_cents, property_value_cents: last.property_value_cents, appraisal_date: last.appraisal_date, source: `${last.review_year} review` }
          : { balance_cents: loan.balance_cents, property_value_cents: loan.property_value_cents, appraisal_date: null, source: 'loan setup' },
      };
    },

    createLoan(v) {
      const { lastInsertRowid } = q.insertLoan.run(v);
      return presentLoan(q.getLoan.get(lastInsertRowid));
    },

    listReviews(loanId) {
      const loan = requireLoan(loanId);
      return q.reviewsForLoan.all(loanId).map(r => presentReview(r, q.docsForReview.all(r.id), q.excForReview.all(r.id), loan));
    },

    getReview(id) {
      const r = q.getReview.get(id);
      if (!r) throw new NotFoundError(`Review ${id} not found.`);
      const loan = q.getLoan.get(r.loan_id);
      return { ...presentReview(r, q.docsForReview.all(r.id), q.excForReview.all(r.id), loan), loan: presentLoan(loan) };
    },

    /** Validate-then-save workflow: calculate, test covenants and dates, check documents, write everything in one transaction. */
    createReview(loanId, v) {
      const loan = requireLoan(loanId);
      if (q.reviewByYear.get(loanId, v.review_year)) {
        throw new ConflictError(`A ${v.review_year} review already exists for loan ${loanId}. Each loan has at most one review per year.`);
      }
      const inputs = {
        revenueCents: v.revenue_cents, expenseCents: v.expense_cents, debtServiceCents: v.debt_service_cents,
        balanceCents: v.balance_cents, propertyValueCents: v.property_value_cents, appraisalDate: v.appraisal_date,
        minDscrX100: loan.min_dscr_x100, maxLtvBps: loan.max_ltv_bps,
      };
      const m = calculateMetrics(inputs);
      const d = calculateDateChecks({ reviewDate: v.review_date, maturityDate: loan.maturity_date, appraisalDate: v.appraisal_date });
      const exceptions = buildExceptions({ m, d, loan, reviewDate: v.review_date, appraisalDate: v.appraisal_date, documents: v.documents });
      const prior = q.reviewByYear.get(loanId, v.review_year - 1);
      const narrative = buildNarrative({ loan, year: v.review_year, reviewDate: v.review_date, inputs, m, d, documents: v.documents, exceptions, prior });

      const id = insertReviewTx({
        loan_id: loanId, review_year: v.review_year, review_date: v.review_date,
        revenue_cents: v.revenue_cents, expense_cents: v.expense_cents, debt_service_cents: v.debt_service_cents,
        balance_cents: v.balance_cents, property_value_cents: v.property_value_cents, appraisal_date: v.appraisal_date,
        noi_cents: m.noiCents, dscr_x100: m.dscrX100, ltv_bps: m.ltvBps, debt_yield_bps: m.debtYieldBps,
        breakeven_noi_cents: m.breakevenNoiCents, noi_cushion_bps: m.noiCushionBps,
        dscr_status: m.dscrStatus, ltv_status: m.ltvStatus,
        overall_status: exceptions.length ? 'exceptions' : 'clean', narrative,
      }, v.documents, exceptions);
      return svc.getReview(id);
    },

    getException(id) {
      const e = q.getException.get(id);
      if (!e) throw new NotFoundError(`Exception ${id} not found.`);
      return e;
    },

    updateException(id, changes) {
      const current = svc.getException(id);
      q.updateExc.run({ ...current, ...changes, id });
      return q.getException.get(id);
    },
  };
  return svc;
}

module.exports = { createService, NotFoundError, ConflictError };
