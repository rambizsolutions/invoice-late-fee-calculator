/*
 * Invoice late-fee arithmetic — pure functions only.
 * No DOM, no I/O. Exported for Node and attached to window.InvoiceLogic.
 */
(function (root) {
  "use strict";

  var MS_PER_DAY = 86400000;

  // Parse a YYYY-MM-DD string into a UTC day number (days since epoch).
  // Returns null if the string is not a valid calendar date.
  function parseDayNumber(str) {
    if (typeof str !== "string") return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var ms = Date.UTC(y, mo - 1, d);
    var check = new Date(ms);
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
      return null;
    }
    return Math.round(ms / MS_PER_DAY);
  }

  // Round half-up to 2 decimals, avoiding binary float drift (e.g. 1.005).
  function round2(n) {
    if (!isFinite(n)) return n;
    var sign = n < 0 ? -1 : 1;
    var scaled = Math.abs(n) * 100;
    // Nudge by a tiny epsilon relative to magnitude to counter representation error.
    var eps = 1e-9 * Math.max(1, Math.abs(scaled));
    var r = Math.floor(scaled + 0.5 + eps);
    return sign * (r / 100);
  }

  function round4(n) {
    if (!isFinite(n)) return n;
    var sign = n < 0 ? -1 : 1;
    var scaled = Math.abs(n) * 10000;
    var eps = 1e-9 * Math.max(1, Math.abs(scaled));
    var r = Math.floor(scaled + 0.5 + eps);
    return sign * (r / 10000);
  }

  /**
   * Compute the full late-fee breakdown.
   *
   * input = {
   *   amount: number,            // invoice principal, >= 0
   *   dueDate: "YYYY-MM-DD",
   *   termsDays: integer >= 0,   // payment terms added to due date
   *   graceDays: integer >= 0,   // grace period after effective due date
   *   asOfDate: "YYYY-MM-DD",
   *   chargeType: "monthly" | "flat",
   *   ratePercent: number >= 0,  // % per month (monthly) or % of principal (flat)
   *   method: "simple" | "compound",
   *   basis: "30" | "actual"     // day-count basis
   * }
   *
   * Returns { ok: true, ... } or { ok: false, error: "..." }.
   */
  function compute(input) {
    if (!input || typeof input !== "object") {
      return { ok: false, error: "No input provided." };
    }

    var amount = Number(input.amount);
    if (!isFinite(amount) || amount < 0) {
      return { ok: false, error: "Invoice amount must be a number of 0 or more." };
    }

    var dueDay = parseDayNumber(input.dueDate);
    if (dueDay === null) {
      return { ok: false, error: "Due date must be a valid YYYY-MM-DD date." };
    }

    var asOfDay = parseDayNumber(input.asOfDate);
    if (asOfDay === null) {
      return { ok: false, error: "As-of date must be a valid YYYY-MM-DD date." };
    }

    var termsDays = Number(input.termsDays);
    if (!isFinite(termsDays) || termsDays < 0 || Math.floor(termsDays) !== termsDays) {
      return { ok: false, error: "Payment terms must be a whole number of days (0 or more)." };
    }

    var graceDays = Number(input.graceDays);
    if (!isFinite(graceDays) || graceDays < 0 || Math.floor(graceDays) !== graceDays) {
      return { ok: false, error: "Grace period must be a whole number of days (0 or more)." };
    }

    var ratePercent = Number(input.ratePercent);
    if (!isFinite(ratePercent) || ratePercent < 0) {
      return { ok: false, error: "Rate must be a number of 0 or more." };
    }

    var chargeType = input.chargeType === "flat" ? "flat" : "monthly";
    var method = input.method === "compound" ? "compound" : "simple";
    var basis = input.basis === "actual" ? "actual" : "30";

    // Effective due date = due date + payment terms.
    var effectiveDueDay = dueDay + termsDays;
    // Interest starts after grace period.
    var interestStartDay = effectiveDueDay + graceDays;

    // Days overdue = days from effective due date to as-of date (can be negative).
    var daysOverdue = asOfDay - effectiveDueDay;
    // Days that actually accrue interest (after grace).
    var chargeableDays = asOfDay - interestStartDay;
    if (chargeableDays < 0) chargeableDays = 0;

    var steps = [];
    steps.push("Invoice amount: " + fmtMoney(amount) + ".");
    steps.push("Due date " + input.dueDate + " plus payment terms of " + termsDays +
      " day(s) gives an effective due date of " + dayNumberToISO(effectiveDueDay) + ".");
    if (graceDays > 0) {
      steps.push("Grace period of " + graceDays + " day(s) pushes the interest start to " +
        dayNumberToISO(interestStartDay) + ".");
    } else {
      steps.push("No grace period, so interest starts on the effective due date.");
    }
    steps.push("As-of date " + input.asOfDate + " is " + daysOverdue +
      " day(s) after the effective due date.");

    var charge = 0;
    var total = amount;

    if (chargeType === "flat") {
      // Flat fee: one-off percentage of principal, applies once if any day overdue.
      var flatRate = ratePercent / 100;
      steps.push("Flat late fee: " + ratePercent + "% of " + fmtMoney(amount) +
        " = " + fmtMoney(amount) + " x " + fmtRate(flatRate) + " = " + fmtMoney(amount * flatRate) + ".");
      if (daysOverdue > 0) {
        charge = round2(amount * flatRate);
        steps.push("Invoice is overdue, so the flat fee applies once: " + fmtMoney(charge) + ".");
      } else {
        charge = 0;
        steps.push("Invoice is not overdue, so the flat fee is not charged.");
      }
      total = round2(amount + charge);
      steps.push("Total now owed = " + fmtMoney(amount) + " + " + fmtMoney(charge) + " = " + fmtMoney(total) + ".");
    } else {
      // Monthly interest rate.
      var monthlyRate = ratePercent / 100;
      var dayDivisor = basis === "actual" ? 365 : 360;
      var daysPerMonth = basis === "actual" ? 365 / 12 : 30;
      var dailyRate = monthlyRate / daysPerMonth;

      steps.push("Monthly rate " + ratePercent + "% = " + fmtRate(monthlyRate) + " per month.");
      steps.push("Day-count basis " + (basis === "actual" ? "actual/365" : "30/360") +
        ": daily rate = " + fmtRate(monthlyRate) + " / " + fmtNum(daysPerMonth) + " = " +
        fmtRate(dailyRate) + " per day.");
      steps.push("Chargeable days after grace: " + chargeableDays + ".");

      if (chargeableDays <= 0) {
        charge = 0;
        steps.push("No chargeable days, so interest is 0.");
      } else if (method === "simple") {
        var rawSimple = amount * dailyRate * chargeableDays;
        charge = round2(rawSimple);
        steps.push("Simple interest = " + fmtMoney(amount) + " x " + fmtRate(dailyRate) +
          " x " + chargeableDays + " = " + fmtMoney(rawSimple) + " -> " + fmtMoney(charge) + ".");
      } else {
        // Compound monthly: interest accrues per full month, then a pro-rata
        // simple charge for the remaining days. This keeps the math auditable.
        var fullMonths = Math.floor(chargeableDays / 30);
        var remDays = chargeableDays - fullMonths * 30;
        var compounded = amount * Math.pow(1 + monthlyRate, fullMonths);
        var compoundInterest = compounded - amount;
        var remInterest = compounded * dailyRate * remDays;
        var rawCompound = compoundInterest + remInterest;
        charge = round2(rawCompound);
        steps.push("Compound: " + fullMonths + " full month(s) at " + ratePercent + "% plus " +
          remDays + " remaining day(s).");
        steps.push("Balance after " + fullMonths + " month(s) = " + fmtMoney(amount) + " x (1 + " +
          fmtRate(monthlyRate) + ")^" + fullMonths + " = " + fmtMoney(compounded) + ".");
        steps.push("Interest from full months = " + fmtMoney(compounded) + " - " + fmtMoney(amount) +
          " = " + fmtMoney(compoundInterest) + ".");
        steps.push("Remaining " + remDays + " day(s) interest = " + fmtMoney(compounded) + " x " +
          fmtRate(dailyRate) + " x " + remDays + " = " + fmtMoney(remInterest) + ".");
        steps.push("Total interest = " + fmtMoney(compoundInterest) + " + " + fmtMoney(remInterest) +
          " = " + fmtMoney(rawCompound) + " -> " + fmtMoney(charge) + ".");
      }
      total = round2(amount + charge);
      steps.push("Total now owed = " + fmtMoney(amount) + " + " + fmtMoney(charge) + " = " + fmtMoney(total) + ".");
    }

    return {
      ok: true,
      amount: round2(amount),
      effectiveDueDate: dayNumberToISO(effectiveDueDay),
      interestStartDate: dayNumberToISO(interestStartDay),
      daysOverdue: daysOverdue,
      chargeableDays: chargeableDays,
      charge: charge,
      total: total,
      chargeType: chargeType,
      method: method,
      basis: basis,
      steps: steps
    };
  }

  function dayNumberToISO(dayNum) {
    var d = new Date(dayNum * MS_PER_DAY);
    var y = d.getUTCFullYear();
    var m = String(d.getUTCMonth() + 1).padStart(2, "0");
    var day = String(d.getUTCDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function fmtMoney(n) {
    return round2(n).toFixed(2);
  }

  function fmtRate(n) {
    return round4(n).toFixed(4);
  }

  function fmtNum(n) {
    return String(round4(n));
  }

  /**
   * Build a plain-text demand letter from a computed result plus metadata.
   * meta = { invoiceNumber, clientName, currency, senderName }
   */
  function buildLetter(result, meta) {
    if (!result || !result.ok) return "";
    meta = meta || {};
    var cur = meta.currency || "$";
    var inv = meta.invoiceNumber || "(invoice number)";
    var client = meta.clientName || "(client name)";
    var sender = meta.senderName || "(your name)";
    var lines = [];
    lines.push("DEMAND FOR PAYMENT");
    lines.push("");
    lines.push("To: " + client);
    lines.push("From: " + sender);
    lines.push("Re: Invoice " + inv);
    lines.push("");
    lines.push("This letter is a formal demand for payment of invoice " + inv + ".");
    lines.push("");
    lines.push("Invoice amount: " + cur + result.amount.toFixed(2));
    lines.push("Effective due date: " + result.effectiveDueDate);
    lines.push("Days overdue: " + result.daysOverdue);
    if (result.chargeType === "flat") {
      lines.push("Late fee (flat): " + cur + result.charge.toFixed(2));
    } else {
      lines.push("Interest method: " + result.method);
      lines.push("Chargeable days: " + result.chargeableDays);
      lines.push("Accrued interest: " + cur + result.charge.toFixed(2));
    }
    lines.push("Total now owed: " + cur + result.total.toFixed(2));
    lines.push("");
    lines.push("Please remit the total now owed within 14 days of the date of this letter.");
    lines.push("If payment has already been made, please disregard this notice.");
    lines.push("");
    lines.push("Sincerely,");
    lines.push(sender);
    return lines.join("\n");
  }

  /**
   * Convert an array of log rows to CSV text.
   * rows = [{ invoiceNumber, clientName, amount, dueDate, daysOverdue, charge, total }]
   */
  function toCSV(rows) {
    var header = ["invoice", "client", "amount", "due_date", "days_overdue", "charge", "total_owed"];
    var out = [header.join(",")];
    (rows || []).forEach(function (r) {
      out.push([
        csvCell(r.invoiceNumber),
        csvCell(r.clientName),
        csvCell(num2(r.amount)),
        csvCell(r.dueDate),
        csvCell(String(r.daysOverdue)),
        csvCell(num2(r.charge)),
        csvCell(num2(r.total))
      ].join(","));
    });
    return out.join("\n");
  }

  function num2(n) {
    var v = Number(n);
    return isFinite(v) ? v.toFixed(2) : "";
  }

  function csvCell(v) {
    var s = v == null ? "" : String(v);
    if (/[",\n\r]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  var api = {
    parseDayNumber: parseDayNumber,
    round2: round2,
    round4: round4,
    compute: compute,
    buildLetter: buildLetter,
    toCSV: toCSV,
    dayNumberToISO: dayNumberToISO
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.InvoiceLogic = api;
  }
})(typeof window !== "undefined" ? window : null);
