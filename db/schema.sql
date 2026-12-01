-- CreditOS schema (SQLite). Money is stored as INTEGER cents.
-- Ratios as integers: DSCR in hundredths (1.20x -> 120); percentages in basis points (75.00% -> 7500).
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS loans (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  borrower_name        TEXT    NOT NULL CHECK (length(trim(borrower_name)) BETWEEN 1 AND 120),
  property_name        TEXT    NOT NULL DEFAULT '' CHECK (length(property_name) <= 120),
  property_type        TEXT    NOT NULL CHECK (property_type IN ('multifamily','retail','office','industrial','mixed_use')),
  balance_cents        INTEGER NOT NULL CHECK (balance_cents > 0),        -- balance at loan setup
  property_value_cents INTEGER NOT NULL CHECK (property_value_cents > 0), -- value at loan setup
  min_dscr_x100        INTEGER NOT NULL CHECK (min_dscr_x100 BETWEEN 50 AND 500),
  max_ltv_bps          INTEGER NOT NULL CHECK (max_ltv_bps BETWEEN 100 AND 10000),
  maturity_date        TEXT    NOT NULL CHECK (maturity_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE IF NOT EXISTS annual_reviews (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  loan_id               INTEGER NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
  review_year           INTEGER NOT NULL CHECK (review_year BETWEEN 2000 AND 2100),
  review_date           TEXT    NOT NULL CHECK (review_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  revenue_cents         INTEGER NOT NULL CHECK (revenue_cents >= 0),
  expense_cents         INTEGER NOT NULL CHECK (expense_cents >= 0),
  debt_service_cents    INTEGER NOT NULL CHECK (debt_service_cents >= 0),
  balance_cents         INTEGER NOT NULL CHECK (balance_cents > 0),        -- current balance entered for this review
  property_value_cents  INTEGER NOT NULL CHECK (property_value_cents > 0), -- current appraised value entered for this review
  appraisal_date        TEXT    NOT NULL CHECK (appraisal_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  noi_cents             INTEGER NOT NULL,
  dscr_x100             INTEGER,            -- NULL when debt service = 0 (unable to test); rounded for display
  ltv_bps               INTEGER NOT NULL,   -- rounded for display
  debt_yield_bps        INTEGER NOT NULL,   -- NOI / balance, rounded for display
  breakeven_noi_cents   INTEGER,            -- min DSCR x debt service; NULL when debt service = 0
  noi_cushion_bps       INTEGER,            -- (NOI - breakeven) / NOI; NULL when debt service = 0 or NOI <= 0
  dscr_status           TEXT NOT NULL CHECK (dscr_status IN ('pass','breach','unable_to_test')),
  ltv_status            TEXT NOT NULL CHECK (ltv_status  IN ('pass','breach','unable_to_test')),
  overall_status        TEXT NOT NULL CHECK (overall_status IN ('clean','exceptions')),
  narrative             TEXT NOT NULL,
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  UNIQUE (loan_id, review_year)
);

CREATE TABLE IF NOT EXISTS review_documents (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id     INTEGER NOT NULL REFERENCES annual_reviews(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL CHECK (document_type IN ('financial_statements','rent_roll','appraisal','guarantor_pfs')),
  status        TEXT NOT NULL CHECK (status IN ('received','missing','not_applicable')),
  UNIQUE (review_id, document_type)
);

-- Exceptions found when the review was generated, tracked to resolution.
CREATE TABLE IF NOT EXISTS review_exceptions (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id       INTEGER NOT NULL REFERENCES annual_reviews(id) ON DELETE CASCADE,
  code            TEXT NOT NULL,
  category        TEXT NOT NULL CHECK (category IN ('covenant','document','maturity','collateral')),
  message         TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','waived','cleared')),
  owner           TEXT NOT NULL DEFAULT '' CHECK (length(owner) <= 80),
  due_date        TEXT CHECK (due_date IS NULL OR due_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  resolution_note TEXT NOT NULL DEFAULT '' CHECK (length(resolution_note) <= 500),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  CHECK (status = 'open' OR length(trim(resolution_note)) > 0),
  UNIQUE (review_id, code)
);

CREATE INDEX IF NOT EXISTS idx_reviews_loan ON annual_reviews(loan_id, review_year);
CREATE INDEX IF NOT EXISTS idx_docs_review  ON review_documents(review_id);
CREATE INDEX IF NOT EXISTS idx_exc_review   ON review_exceptions(review_id);
