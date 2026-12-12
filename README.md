# Invoice Late-Fee Calculator & Demand Letter

## Problem

Freelancers need to charge late fees on overdue invoices and defend the number if a
client pushes back. This tool takes an invoice amount, due date, payment terms, grace
period, and either a monthly interest rate or a flat late-fee percentage, then computes
days overdue, accrued interest (simple or compound), and the total now owed. Every step
of the arithmetic is shown so the freelancer can explain it. It also generates a plain-text
demand letter and exports a CSV log of multiple invoices.

## Capability beyond prior projects

Prior projects handled unit prices, CSV column mapping, and cron schedules. This one adds
**date-based interest accrual with a selectable day-count basis (30/360 vs actual/365),
simple vs compound methods, a grace period, and a printable demand letter** — none of the
prior tools do date arithmetic or generate legal-style correspondence.

## How to run

Open `index.html` directly in a browser from the file system. No server, build step, or
network access is required. All scripts are local (`assets/logic.js`, `assets/app.js`).

## How to test

```
node tests/logic.test.js
```

Uses only Node's built-in `assert`. Exits non-zero on failure.

## File list

- `index.html` — page structure and form
- `assets/styles.css` — styling and print rules
- `assets/logic.js` — pure arithmetic, letter builder, CSV builder (exported for Node and browser)
- `assets/app.js` — DOM wiring only; calls `logic.js` for all math
- `tests/logic.test.js` — Node assert suite
- `README.md` — this file

## Edge cases handled

| Case | Behavior |
| --- | --- |
| Invalid calendar date (e.g. 2024-02-30) | Rejected with an error |
| Negative amount | Rejected |
| Fractional terms or grace days | Rejected |
| Invoice not yet overdue | Charge is 0; days overdue shown as negative |
| Grace period covers whole overdue window | Chargeable days and charge are 0 |
| Flat fee on a not-overdue invoice | Not charged |
| Rounding half-up (1.005 -> 1.01) | Uses epsilon-corrected half-up rounding |
| Compound with remainder days | Full months compounded, remainder charged pro-rata |
| CSV cells with commas or quotes | Quoted and escaped |

## Limits

- Not legal advice; fee rates and enforceability vary by jurisdiction.
- Compound mode compounds on a fixed 30-day month, then charges remaining days
  pro-rata at the daily rate. It does not compound daily.
- The log lives in browser memory only; export to CSV to keep it.
- No persistence, no accounts, no server.

## Test output

```
$ node tests/logic.test.js
ok - 40 checks passed
```
