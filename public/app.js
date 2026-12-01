// CreditOS browser client. Plain JavaScript, hash routing, fetch() to the Express API.
// Forms use `novalidate`: all validation is done by the server so its error messages are shown as-is.
'use strict';

const app = document.getElementById('app');

const DOC_TYPES = [
  ['financial_statements', 'Property financial statements'],
  ['rent_roll', 'Rent roll'],
  ['appraisal', 'Valuation / appraisal'],
  ['guarantor_pfs', 'Guarantor PFS'],
];
const DOC_LABEL = Object.fromEntries(DOC_TYPES);
const PROPERTY_TYPES = [['multifamily', 'Multifamily'], ['retail', 'Retail'], ['office', 'Office'], ['industrial', 'Industrial'], ['mixed_use', 'Mixed-use']];
const TYPE_LABEL = Object.fromEntries(PROPERTY_TYPES);
const STATUS_LABEL = { pass: 'Pass', breach: 'Breach', unable_to_test: 'Unable to test', clean: 'Clean', exceptions: 'Exceptions', received: 'Received', missing: 'Missing', not_applicable: 'N/A', open: 'Open', waived: 'Waived', cleared: 'Cleared' };
const CATEGORY_LABEL = { covenant: 'Covenant', document: 'Document', maturity: 'Maturity', collateral: 'Collateral' };
const centsToInput = (c) => (c === null || c === undefined ? '' : `${Math.trunc(c / 100)}.${String(c % 100).padStart(2, '0')}`);

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function money(cents) {
  if (cents === null || cents === undefined) return '—';
  const neg = cents < 0, a = Math.abs(cents);
  return `${neg ? '-' : ''}$${Math.trunc(a / 100).toLocaleString('en-US')}.${String(a % 100).padStart(2, '0')}`;
}
const badge = (status) => `<span class="badge ${esc(status)}">${esc(STATUS_LABEL[status] || status)}</span>`;

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status}).`);
    err.status = res.status;
    err.fields = (data && data.fields) || {};
    throw err;
  }
  return data;
}

let toastTimer;
let toastAt = 0;
function toast(msg, kind = 'success') {
  toastAt = Date.now();
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = `toast ${kind === 'error' ? 'error' : ''}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 4500);
}

function showFieldErrors(form, fields) {
  form.querySelectorAll('.field').forEach((f) => f.classList.remove('has-error'));
  form.querySelectorAll('.field-error').forEach((e) => { e.textContent = ''; });
  for (const [name, msg] of Object.entries(fields || {})) {
    const el = form.querySelector(`[data-error-for="${CSS.escape(name)}"]`);
    if (el) { el.textContent = msg; el.closest('.field')?.classList.add('has-error'); }
  }
}
function setBanner(form, msg) {
  const b = form.querySelector('.form-banner');
  if (!b) return;
  b.innerHTML = msg ? `<div class="banner error">${esc(msg)}</div>` : '';
}

const field = (name, label, attrs = '', hint = '') => `
  <div class="field">
    <label for="f-${name}">${label}</label>
    <input id="f-${name}" name="${name}" ${attrs}>
    ${hint ? `<span class="hint">${hint}</span>` : ''}
    <span class="field-error" data-error-for="${name}"></span>
  </div>`;

// ---------- views ----------
async function renderLoans() {
  app.innerHTML = `
    <h1>Loan portfolio</h1>
    <p class="sub">Create a fictional CRE loan, then open it to enter annual financials and generate a review.</p>
    <div class="grid grid-loans">
      <section class="card"><h2>Loans</h2><div id="loan-list"><div class="loading">Loading loans…</div></div></section>
      <section class="card">
        <h2>New loan</h2>
        <form id="loan-form" novalidate>
          <div class="form-banner"></div>
          ${field('borrower_name', 'Borrower name *', 'type="text" maxlength="200" autocomplete="off"')}
          <div class="row">
            ${field('property_name', 'Property name', 'type="text" maxlength="200" autocomplete="off"')}
            <div class="field">
              <label for="f-property_type">Property type *</label>
              <select id="f-property_type" name="property_type">
                <option value="">Select…</option>
                ${PROPERTY_TYPES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
              </select>
              <span class="field-error" data-error-for="property_type"></span>
            </div>
          </div>
          <div class="row">
            ${field('balance', 'Outstanding balance ($) *', 'type="text" inputmode="decimal" placeholder="2900000.00"')}
            ${field('property_value', 'Property value ($) *', 'type="text" inputmode="decimal" placeholder="5500000.00"')}
          </div>
          <div class="row">
            ${field('min_dscr', 'Minimum DSCR (x) *', 'type="text" inputmode="decimal" placeholder="1.20"')}
            ${field('max_ltv', 'Maximum LTV (%) *', 'type="text" inputmode="decimal" placeholder="75.00"')}
          </div>
          ${field('maturity_date', 'Maturity date *', 'type="date"')}
          <button type="submit">Create loan</button>
        </form>
      </section>
    </div>`;

  const form = document.getElementById('loan-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button');
    btn.disabled = true; btn.textContent = 'Saving…';
    setBanner(form, '');
    try {
      const body = Object.fromEntries(new FormData(form));
      const loan = await api('POST', '/api/loans', body);
      showFieldErrors(form, {});
      form.reset();
      toast(`Loan #${loan.id} created for ${loan.borrower_name}.`);
      await loadLoanList();
    } catch (err) {
      showFieldErrors(form, err.fields);
      setBanner(form, err.message);
    } finally {
      btn.disabled = false; btn.textContent = 'Create loan';
    }
  });

  await loadLoanList();
}

async function loadLoanList() {
  const box = document.getElementById('loan-list');
  try {
    const loans = await api('GET', '/api/loans');
    if (!loans.length) { box.innerHTML = '<div class="empty">No loans yet. Create your first loan with the form.</div>'; return; }
    box.innerHTML = `
      <table class="loan-table">
        <thead><tr><th>#</th><th>Borrower</th><th class="num">Balance</th><th class="num nowrap">Min DSCR / Max LTV</th><th>Latest review</th></tr></thead>
        <tbody>
          ${loans.map((l) => `
            <tr class="clickable" data-href="#/loans/${l.id}">
              <td>${l.id}</td>
              <td><a href="#/loans/${l.id}">${esc(l.borrower_name)}</a><div class="hint">${esc(l.property_name)}${l.property_name ? ' · ' : ''}${esc(TYPE_LABEL[l.property_type])}</div></td>
              <td class="num nowrap">${money(l.balance_cents)}</td>
              <td class="num nowrap">${esc(l.min_dscr)}x / ${esc(l.max_ltv_pct)}%</td>
              <td class="nowrap">${l.latest_review_year ? `${l.latest_review_year} ${badge(l.latest_overall_status)}${l.latest_overall_status === 'exceptions' ? `<div class="hint">${l.latest_open_exceptions} open</div>` : ''}` : '<span class="badge none">No reviews</span>'}</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
    box.querySelectorAll('tr.clickable').forEach((tr) => tr.addEventListener('click', (e) => {
      if (e.target.tagName !== 'A') location.hash = tr.dataset.href;
    }));
  } catch (err) {
    box.innerHTML = `<div class="banner error">Could not load loans: ${esc(err.message)}</div>`;
  }
}

async function renderLoan(id) {
  app.innerHTML = '<div class="loading">Loading loan…</div>';
  let loan;
  try {
    loan = await api('GET', `/api/loans/${encodeURIComponent(id)}`);
  } catch (err) {
    app.innerHTML = `<div class="crumbs"><a href="#/">← All loans</a></div>
      <div class="banner error">${esc(err.message)}</div>
      <div class="empty">${err.status === 404 ? 'That loan does not exist. Choose a loan from the portfolio list.' : 'The loan could not be loaded.'}</div>`;
    return;
  }

  const now = new Date();
  const thisYear = now.getFullYear();
  const today = `${thisYear}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  app.innerHTML = `
    <div class="crumbs"><a href="#/">← All loans</a></div>
    <h1>${esc(loan.borrower_name)}</h1>
    <p class="sub">Loan #${loan.id} · ${esc(loan.property_name)}${loan.property_name ? ' · ' : ''}${esc(TYPE_LABEL[loan.property_type])}</p>
    <section class="card">
      <div class="facts">
        <div class="fact"><div class="k">Balance at loan setup</div><div class="v num">${money(loan.balance_cents)}</div></div>
        <div class="fact"><div class="k">Value at loan setup</div><div class="v num">${money(loan.property_value_cents)}</div></div>
        <div class="fact"><div class="k">Covenants</div><div class="v">DSCR ≥ ${esc(loan.min_dscr)}x · LTV ≤ ${esc(loan.max_ltv_pct)}%</div></div>
        <div class="fact"><div class="k">Maturity</div><div class="v">${esc(loan.maturity_date)}</div></div>
      </div>
    </section>
    <div class="grid grid-2" style="margin-top:20px">
      <section class="card"><h2>Annual review history</h2><div id="review-list"><div class="loading">Loading reviews…</div></div></section>
      <section class="card">
        <h2>Generate annual review</h2>
        <form id="review-form" novalidate>
          <div class="form-banner"></div>
          <div class="row">
            ${field('review_year', 'Review year *', `type="text" inputmode="numeric" value="${thisYear}"`)}
            ${field('review_date', 'Review date *', `type="date" value="${today}"`)}
          </div>
          <fieldset>
            <legend>Operating results</legend>
            ${field('revenue', 'Property revenue ($) *', 'type="text" inputmode="decimal" placeholder="600000.00"')}
            ${field('operating_expenses', 'Operating expenses ($) *', 'type="text" inputmode="decimal" placeholder="240000.00"')}
            ${field('debt_service', 'Annual debt service ($) *', 'type="text" inputmode="decimal" placeholder="250000.00"')}
          </fieldset>
          <fieldset>
            <legend>Loan &amp; collateral (prefilled from ${esc(loan.review_defaults.source)})</legend>
            <div class="row">
              ${field('balance', 'Current balance ($) *', `type="text" inputmode="decimal" value="${centsToInput(loan.review_defaults.balance_cents)}"`)}
              ${field('property_value', 'Appraised value ($) *', `type="text" inputmode="decimal" value="${centsToInput(loan.review_defaults.property_value_cents)}"`)}
            </div>
            ${field('appraisal_date', 'Appraisal date *', `type="date" value="${esc(loan.review_defaults.appraisal_date || '')}"`, 'Policy: an appraisal older than 36 months at the review date is flagged.')}
          </fieldset>
          <fieldset>
            <legend>Documentation checklist (sample policy)</legend>
            ${DOC_TYPES.map(([k, l]) => `
              <div class="field">
                <label for="f-doc-${k}">${l}</label>
                <select id="f-doc-${k}" name="doc:${k}">
                  <option value="">Select…</option>
                  <option value="received">Received</option>
                  <option value="missing">Missing</option>
                  <option value="not_applicable">Not applicable</option>
                </select>
                <span class="field-error" data-error-for="documents.${k}"></span>
              </div>`).join('')}
            <span class="field-error" data-error-for="documents"></span>
          </fieldset>
          <button type="submit">Generate review</button>
        </form>
      </section>
    </div>`;

  const form = document.getElementById('review-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button');
    btn.disabled = true; btn.textContent = 'Calculating…';
    setBanner(form, '');
    const fd = new FormData(form);
    const body = { documents: {} };
    for (const [k, v] of fd) {
      if (k.startsWith('doc:')) body.documents[k.slice(4)] = v; else body[k] = v;
    }
    try {
      const review = await api('POST', `/api/loans/${loan.id}/reviews`, body);
      toast(`${review.review_year} review saved: ${review.exceptions.length ? `${review.exceptions.length} exception(s) flagged` : 'clean'}.`);
      location.hash = `#/reviews/${review.id}`;
    } catch (err) {
      showFieldErrors(form, err.fields);
      setBanner(form, err.message);
      btn.disabled = false; btn.textContent = 'Generate review';
    }
  });

  const box = document.getElementById('review-list');
  try {
    const reviews = await api('GET', `/api/loans/${loan.id}/reviews`);
    if (!reviews.length) {
      box.innerHTML = '<div class="empty">No annual reviews yet for this loan.<br>Enter the year’s financials and documents to generate the first review.</div>';
      return;
    }
    box.innerHTML = `
      <table>
        <thead><tr><th>Year</th><th class="num">NOI</th><th class="num">DSCR</th><th class="num">LTV</th><th class="num">Debt yield</th><th>Result</th></tr></thead>
        <tbody>${reviews.map((r) => `
          <tr class="clickable" data-href="#/reviews/${r.id}">
            <td><a href="#/reviews/${r.id}">${r.review_year}</a></td>
            <td class="num">${money(r.noi_cents)}</td>
            <td class="num">${r.dscr === null ? '—' : `${esc(r.dscr)}x`}<br>${badge(r.dscr_status)}</td>
            <td class="num">${esc(r.ltv_pct)}%<br>${badge(r.ltv_status)}</td>
            <td class="num">${esc(r.debt_yield_pct)}%</td>
            <td>${badge(r.overall_status)}${r.exceptions.length ? `<div class="hint">${r.open_exception_count} of ${r.exceptions.length} open</div>` : ''}</td>
          </tr>`).join('')}
        </tbody>
      </table>`;
    box.querySelectorAll('tr.clickable').forEach((tr) => tr.addEventListener('click', (e) => {
      if (e.target.tagName !== 'A') location.hash = tr.dataset.href;
    }));
  } catch (err) {
    box.innerHTML = `<div class="banner error">Could not load reviews: ${esc(err.message)}</div>`;
  }
}

async function renderReview(id) {
  app.innerHTML = '<div class="loading">Loading review…</div>';
  let r;
  try {
    r = await api('GET', `/api/reviews/${encodeURIComponent(id)}`);
  } catch (err) {
    app.innerHTML = `<div class="crumbs"><a href="#/">← All loans</a></div><div class="banner error">${esc(err.message)}</div>`;
    return;
  }
  const loan = r.loan;
  const cushion = r.noi_cushion_pct === null
    ? (r.dscr_status === 'unable_to_test' ? 'Not testable (debt service $0.00)' : 'NOI ≤ $0.00')
    : (r.noi_cushion_bps >= 0 ? `NOI can fall ${esc(r.noi_cushion_pct)}% before breach` : `NOI is ${money(r.breakeven_noi_cents - r.noi_cents)} short`);

  app.innerHTML = `
    <div class="crumbs"><a href="#/">All loans</a> / <a href="#/loans/${loan.id}">${esc(loan.borrower_name)}</a> / ${r.review_year} review</div>
    <div class="header-row">
      <div>
        <h1>${r.review_year} Annual Review</h1>
        <p class="sub">${esc(loan.borrower_name)} · Loan #${loan.id} · Review #${r.id} · as of ${esc(r.review_date)} · saved ${esc(r.created_at.replace('T', ' ').replace('Z', ' UTC'))}</p>
      </div>
      <div class="right">${badge(r.overall_status)}<div class="hint" id="open-count">${r.exceptions.length ? `${r.open_exception_count} of ${r.exceptions.length} exception(s) open` : ''}</div></div>
    </div>

    <div class="metrics">
      <div class="metric"><div class="metric-label">Net operating income</div><div class="metric-value">${money(r.noi_cents)}</div>
        <div class="metric-foot">${money(r.revenue_cents)} revenue − ${money(r.expense_cents)} expenses</div></div>
      <div class="metric"><div class="metric-label">DSCR</div><div class="metric-value">${r.dscr === null ? 'N/A' : `${esc(r.dscr)}x`}</div>
        <div class="metric-foot">${badge(r.dscr_status)} min ${esc(loan.min_dscr)}x · DS ${money(r.debt_service_cents)}</div></div>
      <div class="metric"><div class="metric-label">LTV</div><div class="metric-value">${esc(r.ltv_pct)}%</div>
        <div class="metric-foot">${badge(r.ltv_status)} max ${esc(loan.max_ltv_pct)}%</div></div>
      <div class="metric"><div class="metric-label">Debt yield</div><div class="metric-value">${esc(r.debt_yield_pct)}%</div>
        <div class="metric-foot">NOI ÷ ${money(r.balance_cents)} balance</div></div>
    </div>

    <section class="card">
      <h2>Covenant cushion, collateral &amp; maturity</h2>
      <div class="facts">
        <div class="fact"><div class="k">Breakeven NOI at ${esc(loan.min_dscr)}x</div><div class="v num">${money(r.breakeven_noi_cents)}</div></div>
        <div class="fact"><div class="k">DSCR cushion</div><div class="v">${cushion}</div></div>
        <div class="fact"><div class="k">Appraisal age</div><div class="v">${r.appraisal_age_months} months <span class="hint">(${esc(r.appraisal_date)}; limit 36)</span></div></div>
        <div class="fact"><div class="k">Time to maturity</div><div class="v">${r.months_to_maturity} months <span class="hint">(${esc(loan.maturity_date)})</span></div></div>
      </div>
    </section>

    <section class="card">
      <h2>Exceptions &amp; follow-up</h2>
      <div id="exceptions"></div>
    </section>

    <div class="grid grid-2" style="margin-top:20px">
      <section class="card">
        <h2>Review narrative</h2>
        <p class="narrative">${esc(r.narrative)}</p>
      </section>
      <section class="card">
        <h2>Documentation checklist</h2>
        <table><tbody>${r.documents.map((d) => `<tr><td>${esc(DOC_LABEL[d.document_type])}</td><td>${badge(d.status)}</td></tr>`).join('')}</tbody></table>
        <h2 style="margin-top:20px">Values used</h2>
        <table><tbody>
          <tr><td>Current balance</td><td class="num">${money(r.balance_cents)}</td></tr>
          <tr><td>Appraised value</td><td class="num">${money(r.property_value_cents)}</td></tr>
          <tr><td>Annual debt service</td><td class="num">${money(r.debt_service_cents)}</td></tr>
        </tbody></table>
      </section>
    </div>`;

  renderExceptions(r);
}

function renderExceptions(r) {
  const box = document.getElementById('exceptions');
  if (!r.exceptions.length) { box.innerHTML = '<div class="empty">No covenant, maturity, collateral or documentation exceptions.</div>'; return; }
  box.innerHTML = `
    <table class="exc-table">
      <thead><tr><th>Type</th><th>Exception</th><th>Status</th><th>Owner</th><th>Due</th><th>Resolution note</th><th></th></tr></thead>
      <tbody>${r.exceptions.map((e) => `
        <tr data-exc="${e.id}">
          <td><span class="badge none">${esc(CATEGORY_LABEL[e.category])}</span></td>
          <td>${esc(e.message)}</td>
          <td>${badge(e.status)}</td>
          <td>${esc(e.owner) || '<span class="hint">—</span>'}</td>
          <td class="nowrap">${esc(e.due_date || '') || '<span class="hint">—</span>'}</td>
          <td>${esc(e.resolution_note) || '<span class="hint">—</span>'}</td>
          <td><button type="button" class="secondary small" data-edit="${e.id}">Update</button></td>
        </tr>`).join('')}
      </tbody>
    </table>`;
  box.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openExceptionForm(r, Number(b.dataset.edit))));
}

function openExceptionForm(r, excId) {
  document.querySelectorAll('tr.exc-edit').forEach((t) => t.remove());
  const e = r.exceptions.find((x) => x.id === excId);
  const row = document.querySelector(`tr[data-exc="${excId}"]`);
  const tr = document.createElement('tr');
  tr.className = 'exc-edit';
  tr.innerHTML = `<td colspan="7">
    <form novalidate class="exc-form">
      <div class="form-banner"></div>
      <div class="row-4">
        <div class="field"><label>Status</label>
          <select name="status">${['open', 'waived', 'cleared'].map((s) => `<option value="${s}" ${s === e.status ? 'selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}</select>
          <span class="field-error" data-error-for="status"></span></div>
        <div class="field"><label>Owner</label><input name="owner" type="text" maxlength="100" value="${esc(e.owner)}"><span class="field-error" data-error-for="owner"></span></div>
        <div class="field"><label>Due date</label><input name="due_date" type="date" value="${esc(e.due_date || '')}"><span class="field-error" data-error-for="due_date"></span></div>
      </div>
      <div class="field"><label>Resolution note (required to waive or clear)</label><input name="resolution_note" type="text" maxlength="600" value="${esc(e.resolution_note)}"><span class="field-error" data-error-for="resolution_note"></span></div>
      <button type="submit">Save exception</button> <button type="button" class="secondary" data-cancel>Cancel</button>
    </form></td>`;
  row.after(tr);
  const form = tr.querySelector('form');
  tr.querySelector('[data-cancel]').addEventListener('click', () => tr.remove());
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Saving…';
    setBanner(form, '');
    try {
      const updated = await api('PATCH', `/api/exceptions/${excId}`, Object.fromEntries(new FormData(form)));
      Object.assign(e, updated);
      r.open_exception_count = r.exceptions.filter((x) => x.status === 'open').length;
      document.getElementById('open-count').textContent = `${r.open_exception_count} of ${r.exceptions.length} exception(s) open`;
      renderExceptions(r);
      toast(`Exception ${STATUS_LABEL[updated.status].toLowerCase()}: ${updated.message}`);
    } catch (err) {
      showFieldErrors(form, err.fields);
      setBanner(form, err.fields && err.fields._ ? err.fields._ : err.message);
      btn.disabled = false; btn.textContent = 'Save exception';
    }
  });
}

// ---------- router ----------
function route() {
  if (Date.now() - toastAt > 1000) document.getElementById('toast').hidden = true; // keep a toast raised just before navigation
  const h = location.hash || '#/';
  let m;
  if ((m = h.match(/^#\/loans\/([^/]+)$/))) return renderLoan(m[1]);
  if ((m = h.match(/^#\/reviews\/([^/]+)$/))) return renderReview(m[1]);
  return renderLoans();
}
window.addEventListener('hashchange', route);
route();
