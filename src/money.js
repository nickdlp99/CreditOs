// Money and ratio helpers. All arithmetic is done on integers (BigInt where products get large);
// floating point is never used to store or compare monetary values.

const MAX_CENTS = 100_000_000_000; // $1,000,000,000.00 upper bound for any single amount

/**
 * Parse a decimal string/number with at most 2 decimal places into integer hundredths.
 * "600,000.50" -> 60000050. Returns { value } or { error }.
 * Used for dollars (-> cents), DSCR (1.20 -> 120) and percentages (75.00 -> 7500).
 */
function parseHundredths(input) {
  if (input === undefined || input === null || String(input).trim() === '') return { error: 'required' };
  if (typeof input !== 'string' && typeof input !== 'number') return { error: 'invalid' };
  const s = String(input).trim().replace(/^\$/, '').replace(/,/g, '');
  if (/^-/.test(s)) return { error: 'negative' };
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return { error: /^\d+\.\d{3,}$/.test(s) ? 'precision' : 'invalid' };
  const whole = m[1].replace(/^0+(?=\d)/, '');
  if (whole.length > 13) return { error: 'too_large' };
  const frac = (m[2] || '').padEnd(2, '0');
  return { value: Number(whole) * 100 + Number(frac) };
}

/** Round num/den to the nearest integer, halves away from zero. den must be > 0. */
function divRoundHalfUp(num, den) {
  const n = BigInt(num), d = BigInt(den);
  if (d <= 0n) throw new Error('denominator must be positive');
  const neg = n < 0n;
  const a = neg ? -n : n;
  const q = (2n * a + d) / (2n * d); // floor((a + d/2) / d)
  return Number(neg ? -q : q);
}

function formatCents(cents) {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.trunc(abs / 100).toLocaleString('en-US');
  const c = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}$${dollars}.${c}`;
}

/** 144 -> "1.44" ; 5273 -> "52.73" */
function formatHundredths(v) {
  if (v === null || v === undefined) return null;
  const neg = v < 0;
  const a = Math.abs(v);
  return `${neg ? '-' : ''}${Math.trunc(a / 100)}.${String(a % 100).padStart(2, '0')}`;
}

module.exports = { MAX_CENTS, parseHundredths, divRoundHalfUp, formatCents, formatHundredths };
