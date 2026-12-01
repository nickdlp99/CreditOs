# CreditOS: Commercial Loan Annual Review & Covenant Monitoring

COP 5818 Full Stack Development for FinTech, Final Project (individual).
Author: Nicolas De La Portilla.

CreditOS is a small browser-based prototype that helps a commercial real estate (CRE) portfolio manager run a standardized annual loan review. The manager creates a fictional loan with covenant thresholds, then for each year enters the property's operating results, the current loan balance, the appraised value and appraisal date, and a documentation checklist. The server validates the inputs and calculates **NOI, DSCR, LTV, debt yield, breakeven NOI and the DSCR cushion**. It then tests each covenant (**pass / breach / unable to test**), flags **stale appraisals**, **loans maturing within 12 months** and **missing documents**, and saves a templated review to SQLite. Every exception is then **tracked to resolution** (open, waived or cleared, with an owner, due date and note). Reviews, metrics and exception statuses all survive a restart.

> All data is fictional and USD-only. The review policy (36-month appraisal limit, 12-month maturity watch, four documents) is a sample policy for this prototype. A "clean" review is an audit-readiness aid, not a certification of OCC, FDIC, Federal Reserve or bank-policy compliance.

## Features

1. **Loan setup**: create and list loans (borrower, property, balance and value at setup, minimum DSCR, maximum LTV, maturity date).
2. **Annual financial entry**: review year and date; revenue, operating expenses and annual debt service; current balance, appraised value and appraisal date. Balance, value and appraisal date are prefilled from the latest review, or from loan setup for the first review.
3. **Financial and covenant analysis**:
   - NOI = revenue − expenses
   - DSCR = NOI ÷ debt service, tested against the minimum
   - LTV = balance ÷ appraised value, tested against the maximum
   - Debt yield = NOI ÷ balance
   - Breakeven NOI = minimum DSCR × debt service
   - DSCR cushion = (NOI − breakeven NOI) ÷ NOI, the share of NOI that can be lost before a breach
   - A $0 debt service returns "unable to test" instead of dividing by zero.
   - A change against the prior year's DSCR is shown when that year exists.
4. **Documentation, collateral and maturity checks**: four sample-policy documents (financial statements, rent roll, valuation/appraisal, guarantor PFS), each received, missing or not applicable. An appraisal more than 36 months old at the review date is stale. A loan maturing within 12 months of the review date, or already matured, is flagged.
5. **Annual review generator with exception tracking**: saves the metrics, statuses, documents, exceptions and a templated narrative in one transaction. Lists the review history per loan. Each exception can be updated to open, waived or cleared, with an owner, due date and resolution note; a note is required to waive or clear.

## Stack

HTML, CSS and browser JavaScript (no framework) → Node.js + Express 4 JSON API → file-backed SQLite via `better-sqlite3`. Tests use Node's built-in `node:test` runner; there is no extra test framework.

## Prerequisites

- **Node.js 20, 22 or 24** (LTS recommended) and npm. Check with `node -v`.
- No database server is needed. SQLite runs in-process and writes a file under `data/`.
- `better-sqlite3` downloads a prebuilt binary for common platforms. If `npm install` reports a native build error, install build tools and run `npm install` again:
  - Windows: "Desktop development with C++" in Visual Studio Build Tools
  - macOS: `xcode-select --install`

## Install, initialize, run

```bash
npm install            # install Express and better-sqlite3
npm run db:reset       # create data/creditos.db with the schema + fictional sample data
npm start              # start the server
```

Open **http://localhost:3000**. The API is under **http://localhost:3000/api**, for example `GET /api/loans`.

To use another port:
- macOS/Linux: `PORT=4000 npm start`
- Windows PowerShell: `$env:PORT=4000; npm start`

See `.env.example` for the two optional variables (`PORT`, `DB_PATH`).

| Command | What it does |
|---|---|
| `npm run db:reset` | Deletes the database file and recreates it with the fictional sample data (clean starting point for the tests). |
| `npm run db:reset:empty` | Same, but with no data (shows the empty states). |
| `npm run db:init` | Creates the schema if it is missing and keeps existing data. `npm start` also does this automatically. |

Stop the server with **Ctrl+C**. The data stays in `data/creditos.db` and is still there on the next `npm start`.

> Upgrading from an earlier copy of this project? The schema changed. Run `npm run db:reset` once.

## Sample data

`npm run db:reset` loads `seed/sample-data.json` through the same validation and calculation code the API uses.

| # | Borrower (fictional) | Covenants | Maturity | Seeded review |
|---|---|---|---|---|
| 1 | Bayview Flats LLC (multifamily) | DSCR ≥ 1.20x, LTV ≤ 75% | 2029-06-30 | 2025 review as of 2026-03-31: NOI $330,000; DSCR 1.32x; balance $2,950,000 / value $5,500,000 (appraised 2024-05-15) → LTV 53.64%; Clean |
| 2 | Palmetto Retail Partners LP (retail) | DSCR ≥ 1.25x, LTV ≤ 75% | 2027-06-30 | 2025 review as of 2026-04-15: DSCR 1.16x **breach**; LTV 84.00% **breach**; appraisal 2023-01-10 **stale**; rent roll **missing** |
| 3 | Keystone Logistics Holdings LLC (industrial) | DSCR ≥ 1.30x, LTV ≤ 70% | 2031-03-15 | none |

## Running the tests

**Automated checks.** These use a temporary database; your `data/creditos.db` is not touched.

```bash
npm test
```

There are 15 checks:
- money parsing, rounding and date math
- the proposal calculation: NOI $360,000; DSCR 1.44x; LTV 52.73%; debt yield 12.41%; cushion 16.67%
- DSCR, LTV, appraisal-age and maturity boundaries
- $0 debt service
- end to end: create → review → clear exception → restart → reread
- stale appraisal and near-maturity exceptions
- validation (400), missing records (404), bad ids, duplicate year (409), bad exception updates and malformed JSON

**Manual test script.** This matches the test table in the report. Start from a clean database with `npm run db:reset`, then `npm start`, and open http://localhost:3000. Enter the dates exactly as shown; the review date defaults to today.

| ID | Steps | Expected result |
|---|---|---|
| T1 | New loan form: borrower `Atlas Medical Office LLC`, property `Atlas Medical Pavilion`, type Office, balance `1800000.00`, value `3200000.00`, min DSCR `1.25`, max LTV `65`, maturity `2030-09-30` → **Create loan**. | Toast "Loan #4 created…"; loan 4 is listed with "No reviews". |
| T2 | Open loan 1. Year `2026`, review date `2026-11-30`, revenue `600000.00`, expenses `240000.00`, debt service `250000.00`, balance `2900000.00` (replace the prefilled 2950000.00), value `5500000.00`, appraisal date `2024-05-15`. Financial statements, rent roll and appraisal Received; guarantor PFS **Missing** → **Generate review**. | NOI $360,000.00; DSCR 1.44x Pass; LTV 52.73% Pass; debt yield 12.41%; breakeven NOI $300,000.00; cushion 16.67%; appraisal 30 months; maturity 31 months; one open exception (Guarantor PFS); +0.12x vs 2025. |
| T3 | New loan form with borrower **blank** and valid other fields (`Blank Borrower Test`, Retail, `1000000`, `2000000`, `1.20`, `75`, `2030-01-01`). | 400 "Validation failed. No loan was saved." and "Borrower name is required."; still 4 loans. |
| T4 | Loan 1: year `2027`, review date `2027-12-31`, revenue `-5000`, expenses `12.345`, debt service blank, appraisal date `2028-02-01`, all Received. | 400 with four field errors: negative revenue; more than 2 decimals; debt service required; appraisal after review date. No 2027 review is saved. |
| T5 | Loan 1: year `2024`, review date `2025-03-31`, revenue `600000.00`, expenses `240000.00`, debt service `300000.00`, balance `2900000.00`, value `5500000.00`, appraisal `2024-05-15`, all Received. | DSCR exactly 1.20x → **Pass** (the minimum is inclusive); cushion 0.00%; Clean. |
| T6 | Loan 3: year `2026`, date `2026-11-30`, revenue `400000.00`, expenses `150000.00`, debt service `0`, balance `1500000.00`, value `3000000.00`, appraisal `2026-06-01`, PFS Not applicable. | DSCR N/A, **Unable to test**, no crash; LTV 50.00% Pass; one exception. |
| T7 | Open loan 4 from T1. Then visit `http://localhost:3000/#/loans/999`. | Empty state "No annual reviews yet…"; "Loan 999 not found." (404). |
| T8 | After T10: stop the server (Ctrl+C), run `npm start`, and reopen loan 1's 2026 review. | Same 4 loans; same metrics; PFS exception still **Cleared** with its owner, date and note. |
| T9 | Loan 2: year `2026`, date `2026-11-30`, revenue `760000.00`, expenses `340000.00`, debt service `320000.00`, balance `3700000.00`, value `5000000.00`, appraisal `2023-01-10`, all Received. | Covenants pass (DSCR 1.31x, LTV 74.00%, cushion 4.76%). Two exceptions: maturity within 12 months (7 months), and appraisal stale (46 months). |
| T10 | Open the T2 review → **Update** on the PFS exception → status Cleared with an empty note → Save. Then owner `N. De La Portilla`, due `2026-12-15`, note `PFS dated 2026-10-31 received and reviewed.` → Save. | The first save is rejected: "A resolution note is required…", and the status stays Open. The second save shows Cleared and the header reads "0 of 1 exception(s) open". |

Extra check: submitting a second 2026 review for loan 1 returns 409 "A 2026 review already exists…".

## Money handling and rounding

- **Money is parsed as text into whole cents.** The server reads every dollar amount from its decimal string into **integer cents** (`"600,000.50"` → `60000050`). Floats are never used to store money. More than 2 decimals, negatives, non-numbers and amounts above $1,000,000,000.00 are rejected.
- **Ratios are whole numbers too.** DSCR is stored in hundredths (1.20x → `120`); LTV, debt yield and cushion in basis points (75.00% → `7500`). Breakeven NOI is in cents.
- **Covenant tests use exact integer math, not rounded values.** BigInt is used for these comparisons.
  - DSCR passes when `NOI × 100 ≥ minDSCR × debtService`.
  - LTV passes when `balance × 10000 ≤ maxLTV × value`.
  - So 1.1996x displays as 1.20x but still breaches a 1.20x minimum.
- **Rounding rule.** Rounding applies only to displayed and stored ratios and to breakeven NOI: 2 decimals (or to the cent), **half away from zero**.
- **Boundaries are inclusive.**
  - DSCR exactly at the minimum passes; LTV exactly at the maximum passes.
  - An appraisal exactly 36 months old is current; one day older is stale.
  - Maturity exactly 12 months after the review date is flagged.

## API

| Method | Endpoint | Purpose | Main responses |
|---|---|---|---|
| GET | `/api/health` | Health check | 200 |
| GET | `/api/loans` | List loans with the latest review status and its open exception count | 200 |
| POST | `/api/loans` | Validate and create a loan | 201, 400 |
| GET | `/api/loans/:id` | One loan plus defaults for the next review form | 200, 400, 404 |
| GET | `/api/loans/:id/reviews` | Review history for a loan, newest first | 200, 400, 404 |
| POST | `/api/loans/:id/reviews` | Validate inputs; calculate; save the review, documents and exceptions in one transaction | 201, 400, 404, 409 |
| GET | `/api/reviews/:id` | One review with documents, exceptions and its loan | 200, 400, 404 |
| PATCH | `/api/exceptions/:id` | Update an exception's status, owner, due date or resolution note | 200, 400, 404 |

```bash
curl -X POST http://localhost:3000/api/loans/1/reviews -H "Content-Type: application/json" -d '{
  "review_year": 2026, "review_date": "2026-11-30",
  "revenue": "600000", "operating_expenses": "240000", "debt_service": "250000",
  "balance": "2900000", "property_value": "5500000", "appraisal_date": "2024-05-15",
  "documents": {"financial_statements":"received","rent_roll":"received","appraisal":"received","guarantor_pfs":"missing"}}'

curl -X PATCH http://localhost:3000/api/exceptions/5 -H "Content-Type: application/json" \
  -d '{"status":"cleared","owner":"N. De La Portilla","resolution_note":"PFS received."}'
```

Validation errors return `400 {"error": "...", "fields": {"revenue": "Property revenue cannot be negative."}}`.

## Database

The schema is in `db/schema.sql` and is applied automatically. Foreign keys are enabled on every connection (`PRAGMA foreign_keys = ON`).

- `loans` (PK `id`): borrower, property, type, balance and value at setup, `min_dscr_x100`, `max_ltv_bps`, `maturity_date`.
- `annual_reviews` (PK `id`, FK `loan_id` → `loans.id`, UNIQUE `loan_id, review_year`):
  - review date
  - inputs in cents: revenue, expenses, debt service, balance, value
  - appraisal date
  - calculated values: `noi_cents`, `dscr_x100`, `ltv_bps`, `debt_yield_bps`, `breakeven_noi_cents`, `noi_cushion_bps`
  - statuses and `narrative`
- `review_documents` (PK `id`, FK `review_id` → `annual_reviews.id`, UNIQUE `review_id, document_type`): document type and status.
- `review_exceptions` (PK `id`, FK `review_id` → `annual_reviews.id`, UNIQUE `review_id, code`): category, message, `status` (open/waived/cleared), `owner`, `due_date`, `resolution_note`, `updated_at`.

The CHECK constraints repeat the main rules as a second line of defense behind the Express validation: non-negative amounts, positive balance and value, allowed statuses, and a note required unless an exception is open.

## Project structure

```
src/server.js        start Express, open database, graceful shutdown
src/app.js           routes, JSON errors (400/404/409/500)
src/validation.js    server-side input validation (loans, reviews, exception updates)
src/money.js         string → cents parsing, integer rounding, formatting
src/dates.js         month arithmetic for appraisal age and maturity
src/finance.js       metrics, covenant tests, date checks, exceptions, narrative
src/service.js       SQLite queries and the review transaction
src/db.js, src/config.js
db/schema.sql        tables, keys, constraints
seed/sample-data.json, scripts/reset-db.js
public/              index.html, app.js, styles.css (browser client)
tests/               node:test checks
docs/independent-check.md   hand calculations for the expected results
```

## Known limitations

- **Single local user.** There is no authentication and there are no roles, so an exception's owner is free text.
- **No editing or deleting.** Loans, review inputs and document statuses cannot be changed after saving. Only exceptions can be updated. To redo a review year, run `npm run db:reset`.
- **Fixed narrative.** It is saved when the review is created and does not change when exceptions are later cleared, or when a prior-year review is added afterward. The exception table shows the current follow-up status.
- **Sample policy.** The rules (36-month appraisal limit, 12-month maturity watch, four documents) are fixed, not configurable, and not a real bank policy.
- **No line items.** The operating statement is entered as three totals, not line items. There is no risk rating, chart or export. Currency is USD only.

## Sources and libraries

- Express (expressjs.com, routing and error-handling guides)
- better-sqlite3 (github.com/WiseLibs/better-sqlite3, transactions API)
- SQLite Foreign Key Support (sqlite.org/foreignkeys.html)
- MDN Fetch API and FormData
- Node.js `node:test` documentation

The AI assistance disclosure is in the final report.
