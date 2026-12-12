"use strict";

var assert = require("assert");
var L = require("../assets/logic.js");

var checks = 0;
function eq(actual, expected, msg) {
  checks++;
  assert.strictEqual(actual, expected, msg);
}
function ok(cond, msg) {
  checks++;
  assert.ok(cond, msg);
}

// ---- Adversarial fixtures first ----

// Invalid calendar date must be rejected, not silently rolled over.
var bad = L.compute({
  amount: 100, dueDate: "2024-02-30", termsDays: 0, graceDays: 0,
  asOfDate: "2024-03-01", chargeType: "monthly", ratePercent: 1, method: "simple", basis: "30"
});
ok(bad.ok === false, "invalid due date rejected");

// Negative amount rejected.
var neg = L.compute({
  amount: -5, dueDate: "2024-01-01", termsDays: 0, graceDays: 0,
  asOfDate: "2024-02-01", chargeType: "monthly", ratePercent: 1, method: "simple", basis: "30"
});
ok(neg.ok === false, "negative amount rejected");

// Fractional terms rejected.
var frac = L.compute({
  amount: 100, dueDate: "2024-01-01", termsDays: 1.5, graceDays: 0,
  asOfDate: "2024-02-01", chargeType: "monthly", ratePercent: 1, method: "simple", basis: "30"
});
ok(frac.ok === false, "fractional terms rejected");

// Not yet overdue: zero charge, days overdue negative.
var early = L.compute({
  amount: 500, dueDate: "2024-03-01", termsDays: 0, graceDays: 0,
  asOfDate: "2024-02-01", chargeType: "monthly", ratePercent: 2, method: "simple", basis: "30"
});
ok(early.ok === true, "early invoice computes");
eq(early.charge, 0, "no charge before due date");
eq(early.total, 500, "total equals principal before due date");
ok(early.daysOverdue < 0, "days overdue negative before due date");

// Grace period swallows the whole overdue window.
var grace = L.compute({
  amount: 1000, dueDate: "2024-01-01", termsDays: 0, graceDays: 30,
  asOfDate: "2024-01-20", chargeType: "monthly", ratePercent: 1.5, method: "simple", basis: "30"
});
ok(grace.ok === true, "grace computes");
eq(grace.chargeableDays, 0, "grace period zeroes chargeable days");
eq(grace.charge, 0, "grace period zeroes charge");

// ---- Core arithmetic ----

// Simple interest, 30/360: 1000 * (1.5%/30) * 60 days = 30.00
var simple = L.compute({
  amount: 1000, dueDate: "2024-01-01", termsDays: 0, graceDays: 0,
  asOfDate: "2024-03-01", chargeType: "monthly", ratePercent: 1.5, method: "simple", basis: "30"
});
ok(simple.ok === true, "simple computes");
eq(simple.daysOverdue, 60, "simple days overdue");
eq(simple.chargeableDays, 60, "simple chargeable days");
eq(simple.charge, 30, "simple interest 30.00");
eq(simple.total, 1030, "simple total 1030.00");

// Compound, 30/360: 1000 at 1.5%/mo for 60 days = 2 full months.
// 1000 * 1.015^2 = 1030.225 -> interest 30.225 -> rounds to 30.23.
var comp = L.compute({
  amount: 1000, dueDate: "2024-01-01", termsDays: 0, graceDays: 0,
  asOfDate: "2024-03-01", chargeType: "monthly", ratePercent: 1.5, method: "compound", basis: "30"
});
ok(comp.ok === true, "compound computes");
eq(comp.charge, 30.23, "compound interest 30.23");
eq(comp.total, 1030.23, "compound total 1030.23");

// Compound with remainder days: 45 days = 1 full month + 15 days.
// 1000 * 1.015 = 1015; interest 15; then 1015 * (0.015/30) * 15 = 7.6125;
// total interest 22.6125 -> 22.61.
var compRem = L.compute({
  amount: 1000, dueDate: "2024-01-01", termsDays: 0, graceDays: 0,
  asOfDate: "2024-02-15", chargeType: "monthly", ratePercent: 1.5, method: "compound", basis: "30"
});
ok(compRem.ok === true, "compound remainder computes");
eq(compRem.chargeableDays, 45, "compound remainder days");
eq(compRem.charge, 22.61, "compound remainder interest 22.61");

// Flat fee: 5% of 1000 = 50, applies once when overdue.
var flat = L.compute({
  amount: 1000, dueDate: "2024-01-01", termsDays: 0, graceDays: 0,
  asOfDate: "2024-02-01", chargeType: "flat", ratePercent: 5, method: "simple", basis: "30"
});
ok(flat.ok === true, "flat computes");
eq(flat.charge, 50, "flat fee 50.00");
eq(flat.total, 1050, "flat total 1050.00");

// Flat fee not charged when not overdue.
var flatEarly = L.compute({
  amount: 1000, dueDate: "2024-03-01", termsDays: 0, graceDays: 0,
  asOfDate: "2024-02-01", chargeType: "flat", ratePercent: 5, method: "simple", basis: "30"
});
eq(flatEarly.charge, 0, "flat fee not charged before due");

// Payment terms shift the effective due date.
var terms = L.compute({
  amount: 1000, dueDate: "2024-01-01", termsDays: 30, graceDays: 0,
  asOfDate: "2024-03-01", chargeType: "monthly", ratePercent: 1.5, method: "simple", basis: "30"
});
eq(terms.effectiveDueDate, "2024-01-31", "terms shift effective due date");
eq(terms.daysOverdue, 30, "terms reduce days overdue");
eq(terms.charge, 15, "terms reduce simple interest");

// Actual/365 basis: 1000 * (1.5%/ (365/12)) * 60 days.
// dailyRate = 0.015 / 30.416666... = 0.00049315068...
// interest = 1000 * 0.00049315068 * 60 = 29.589041... -> 29.59.
var actual = L.compute({
  amount: 1000, dueDate: "2024-01-01", termsDays: 0, graceDays: 0,
  asOfDate: "2024-03-01", chargeType: "monthly", ratePercent: 1.5, method: "simple", basis: "actual"
});
eq(actual.charge, 29.59, "actual/365 simple interest 29.59");

// Rounding: 1.005 should round to 1.01 (half-up, not banker's).
eq(L.round2(1.005), 1.01, "round2 half-up 1.005 -> 1.01");
eq(L.round2(2.675), 2.68, "round2 half-up 2.675 -> 2.68");
eq(L.round2(30.225), 30.23, "round2 half-up 30.225 -> 30.23");

// Day number parsing round-trip.
eq(L.parseDayNumber("2024-01-01"), 19723, "parse 2024-01-01");
eq(L.dayNumberToISO(19723), "2024-01-01", "format 2024-01-01");
eq(L.parseDayNumber("2024-13-01"), null, "reject month 13");
eq(L.parseDayNumber("nope"), null, "reject garbage");

// CSV escaping.
var csv = L.toCSV([
  { invoiceNumber: "INV,1", clientName: 'A "B"', amount: 10, dueDate: "2024-01-01", daysOverdue: 5, charge: 1, total: 11 }
]);
ok(csv.indexOf('"INV,1"') !== -1, "csv quotes comma");
ok(csv.indexOf('"A ""B"""') !== -1, "csv escapes quotes");

// Letter contains the total.
var letter = L.buildLetter(simple, { invoiceNumber: "INV-9", clientName: "Acme", currency: "$" });
ok(letter.indexOf("1030.00") !== -1, "letter contains total");
ok(letter.indexOf("INV-9") !== -1, "letter contains invoice number");

console.log("ok - " + checks + " checks passed");
