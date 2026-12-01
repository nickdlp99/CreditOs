// Calendar helpers on ISO dates (YYYY-MM-DD). ISO strings compare correctly as text.
function parts(s) { const [y, m, d] = s.split('-').map(Number); return { y, m, d }; }
const pad = (n) => String(n).padStart(2, '0');

/** Add (or subtract) whole months; the day is clamped to the month's length (2024-02-29 - 12m = 2023-02-28). */
function addMonths(iso, months) {
  const { y, m, d } = parts(iso);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12), nm = total % 12 + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${pad(nm)}-${pad(Math.min(d, last))}`;
}

/** Whole months from a to b (b >= a gives >= 0). */
function monthsBetween(a, b) {
  const A = parts(a), B = parts(b);
  let n = (B.y - A.y) * 12 + (B.m - A.m);
  if (B.d < A.d) n -= 1;
  return n;
}

module.exports = { addMonths, monthsBetween };
