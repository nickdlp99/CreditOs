# Independent calculation check (done by hand / calculator before running the app)

## T2: proposal example (loan 1, 2026, review date 2026-11-30)
- NOI = 600,000 − 240,000 = 360,000
- DSCR = 360,000 ÷ 250,000 = 1.44x ≥ 1.20x → Pass
- LTV = 2,900,000 ÷ 5,500,000 = 52.727…% → 52.73% ≤ 75.00% → Pass
- Debt yield = 360,000 ÷ 2,900,000 = 12.4137…% → 12.41%
- Breakeven NOI = 1.20 × 250,000 = 300,000
- DSCR cushion = (360,000 − 300,000) ÷ 360,000 = 16.666…% → 16.67%
- Appraisal age: 2024-05-15 → 2026-11-30 = 30 full months (≤ 36, current)
- Maturity: 2026-11-30 → 2029-06-30 = 31 full months (> 12, no flag)
- Guarantor PFS missing → 1 exception; overall "Exceptions"
- Prior year (2025 seed): (560,000 − 230,000) ÷ 250,000 = 1.32x → change +0.12x

## T5: boundary (loan 1, 2024)
- 360,000 ÷ 300,000 = 1.20x exactly → Pass (minimum is inclusive); cushion (360,000 − 360,000) ÷ 360,000 = 0.00%

## T6: zero debt service (loan 3, 2026)
- NOI = 400,000 − 150,000 = 250,000; DSCR undefined → Unable to test
- LTV = 1,500,000 ÷ 3,000,000 = 50.00% ≤ 70.00% → Pass; debt yield 250,000 ÷ 1,500,000 = 16.67%

## T9: dates (loan 2, 2026, review date 2026-11-30)
- NOI = 760,000 − 340,000 = 420,000; DSCR = 420,000 ÷ 320,000 = 1.3125 → 1.31x ≥ 1.25x → Pass
- Breakeven = 1.25 × 320,000 = 400,000; cushion = 20,000 ÷ 420,000 = 4.76%
- LTV = 3,700,000 ÷ 5,000,000 = 74.00% ≤ 75.00% → Pass; debt yield = 420,000 ÷ 3,700,000 = 11.35%
- Appraisal 2023-01-10 → 46 months; cutoff is 2023-11-30 (review date − 36 months) → stale
- Maturity 2027-06-30 is before 2027-11-30 (review date + 12 months) → flagged; 7 months
- Prior year (2025 seed): (700,000 − 330,000) ÷ 320,000 = 1.15625 → 1.16x; change +0.15x

## Seed checks
- Loan 1 2025: 330,000 ÷ 250,000 = 1.32x; LTV 2,950,000 ÷ 5,500,000 = 53.64%; debt yield 11.19%; cushion 30,000 ÷ 330,000 = 9.09%
- Loan 2 2025: DSCR 1.16x < 1.25x breach; LTV 4,200,000 ÷ 5,000,000 = 84.00% > 75% breach; breakeven 400,000 → NOI $30,000 short; appraisal 2023-01-10 at 2026-04-15 = 39 months → stale; maturity 14 months (no flag); rent roll missing

## Rounding edge
- 299,900 ÷ 250,000 = 1.1996 → displays 1.20x, but 1.1996 < 1.20 → Breach
