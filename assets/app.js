/* UI wiring. No arithmetic here — all math lives in logic.js. */
(function () {
  "use strict";

  var L = window.InvoiceLogic;
  var logRows = [];
  var lastResult = null;

  function $(id) { return document.getElementById(id); }

  function todayISO() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function readInput() {
    return {
      amount: $("amount").value,
      dueDate: $("dueDate").value,
      termsDays: $("terms").value,
      graceDays: $("grace").value,
      asOfDate: $("asOf").value,
      chargeType: $("chargeType").value,
      ratePercent: $("rate").value,
      method: $("method").value,
      basis: $("basis").value
    };
  }

  function showError(msg) {
    var el = $("error");
    if (msg) {
      el.textContent = msg;
      el.hidden = false;
    } else {
      el.textContent = "";
      el.hidden = true;
    }
  }

  function renderSteps(result) {
    var ol = $("steps");
    ol.textContent = "";
    result.steps.forEach(function (s) {
      var li = document.createElement("li");
      li.textContent = s;
      ol.appendChild(li);
    });
  }

  function renderLetter(result) {
    var meta = {
      invoiceNumber: $("invNumber").value,
      clientName: $("clientName").value,
      currency: $("currency").value,
      senderName: "(your name)"
    };
    $("letter").value = L.buildLetter(result, meta);
  }

  function calculate() {
    var input = readInput();
    var result = L.compute(input);
    if (!result.ok) {
      showError(result.error);
      lastResult = null;
      $("steps").textContent = "";
      $("letter").value = "";
      return null;
    }
    showError("");
    lastResult = result;
    renderSteps(result);
    renderLetter(result);
    return result;
  }

  function addToLog() {
    var result = calculate();
    if (!result) return;
    logRows.push({
      invoiceNumber: $("invNumber").value,
      clientName: $("clientName").value,
      amount: result.amount,
      dueDate: result.effectiveDueDate,
      daysOverdue: result.daysOverdue,
      charge: result.charge,
      total: result.total
    });
    renderLog();
  }

  function renderLog() {
    var tbody = $("logTable").querySelector("tbody");
    tbody.textContent = "";
    logRows.forEach(function (r) {
      var tr = document.createElement("tr");
      [r.invoiceNumber, r.clientName, r.amount.toFixed(2), r.dueDate,
       String(r.daysOverdue), r.charge.toFixed(2), r.total.toFixed(2)].forEach(function (v) {
        var td = document.createElement("td");
        td.textContent = v;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  function exportCSV() {
    if (logRows.length === 0) {
      showError("Add at least one invoice to the log before exporting.");
      return;
    }
    showError("");
    var csv = L.toCSV(logRows);
    var blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "invoice-late-fees.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 0);
  }

  function printLetter() {
    if (!lastResult) {
      var r = calculate();
      if (!r) return;
    }
    window.print();
  }

  function init() {
    $("asOf").value = todayISO();
    $("calcBtn").addEventListener("click", calculate);
    $("addBtn").addEventListener("click", addToLog);
    $("csvBtn").addEventListener("click", exportCSV);
    $("printBtn").addEventListener("click", printLetter);
    calculate();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
