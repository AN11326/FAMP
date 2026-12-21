// Money Tracker — personal notes only. All data lives in this browser (localStorage).
// Amounts are stored as whole satang (1 baht = 100 satang) to avoid rounding errors.

(function () {
  "use strict";

  const STORAGE_KEY = "moneyTracker.v1";

  const EXPENSE_CATEGORIES = ["Food", "Drinks", "Transport", "Shopping", "Bills", "Rent", "Health", "Fun", "Family", "Other"];
  const INCOME_CATEGORIES = ["Salary", "Bonus", "Sales", "Gift", "Interest", "Refund", "Other"];

  // ---------- Data ----------

  let data = load();

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.accounts) && Array.isArray(parsed.records)) return parsed;
      }
    } catch (e) {
      console.error("Could not read saved data", e);
    }
    // First run: a few example accounts the user can rename or delete.
    return {
      accounts: [
        { id: uid(), name: "Cash", start: 0 },
        { id: uid(), name: "KBank", start: 0 },
      ],
      records: [],
    };
  }

  function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  // ---------- Helpers ----------

  const $ = (id) => document.getElementById(id);

  const moneyFmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function baht(satang) {
    const sign = satang < 0 ? "-" : "";
    return sign + "฿" + moneyFmt.format(Math.abs(satang) / 100);
  }

  function toSatang(value) {
    const n = parseFloat(value);
    return isFinite(n) ? Math.round(n * 100) : NaN;
  }

  // Local date as YYYY-MM-DD (not UTC, so "today" is correct in Thailand).
  function todayStr() {
    const d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  function thisMonth() { return todayStr().slice(0, 7); }

  function prettyDate(ymd) {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  }
  function prettyMonth(ym) {
    const [y, m] = ym.split("-").map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  }

  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function accountName(id) {
    const a = data.accounts.find((x) => x.id === id);
    return a ? a.name : "(deleted account)";
  }

  // Sort newest first: by date, then by creation time.
  function byNewest(a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return (b.created || 0) - (a.created || 0);
  }

  // ---------- Calculations ----------

  function balanceOf(accountId) {
    const acc = data.accounts.find((a) => a.id === accountId);
    let bal = acc ? acc.start : 0;
    for (const r of data.records) {
      if (r.type === "income" && r.account === accountId) bal += r.amount;
      else if (r.type === "expense" && r.account === accountId) bal -= r.amount;
      else if (r.type === "transfer") {
        if (r.from === accountId) bal -= r.amount;
        if (r.to === accountId) bal += r.amount;
      }
    }
    return bal;
  }

  function totalBalance() {
    return data.accounts.reduce((sum, a) => sum + balanceOf(a.id), 0);
  }

  // Transfers are ignored here on purpose: they are not income or expense.
  function monthTotals(ym) {
    let income = 0, expense = 0;
    for (const r of data.records) {
      if (!r.date.startsWith(ym)) continue;
      if (r.type === "income") income += r.amount;
      else if (r.type === "expense") expense += r.amount;
    }
    return { income, expense };
  }

  // ---------- Rendering ----------

  function renderAll() {
    renderSummary();
    renderAccountSelects();
    renderToday();
    renderHistory();
    renderAccounts();
    renderSummaryTab();
  }

  function icon(id) {
    return `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
  }

  function renderSummary() {
    const ym = thisMonth();
    const t = monthTotals(ym);
    $("sumTotal").textContent = baht(totalBalance());
    $("sumIncome").textContent = baht(t.income);
    $("sumExpense").textContent = baht(t.expense);
    $("lblMonthIncome").textContent = prettyMonth(ym);
    $("lblMonthExpense").textContent = prettyMonth(ym);
  }

  function renderAccountSelects() {
    const opts = data.accounts.map((a) => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join("");
    for (const id of ["fAccount", "fFrom", "fTo"]) {
      const sel = $(id);
      const prev = sel.value;
      sel.innerHTML = opts;
      if (data.accounts.some((a) => a.id === prev)) sel.value = prev;
    }
    // Default "to" to a different account than "from".
    if ($("fFrom").value === $("fTo").value && data.accounts.length > 1) {
      $("fTo").value = data.accounts.find((a) => a.id !== $("fFrom").value).id;
    }
  }

  function recordRow(r) {
    let title, meta, amountHtml;
    const note = r.note ? " · " + escapeHtml(r.note) : "";
    if (r.type === "transfer") {
      title = "Transfer";
      meta = `${escapeHtml(accountName(r.from))} → ${escapeHtml(accountName(r.to))}${note}`;
      amountHtml = `<span class="item-amount transfer">${baht(r.amount)}</span>`;
    } else {
      title = escapeHtml(r.category || (r.type === "income" ? "Income" : "Expense"));
      meta = `${escapeHtml(accountName(r.account))}${note}`;
      const cls = r.type === "income" ? "income" : "expense";
      const sign = r.type === "income" ? "+" : "−";
      amountHtml = `<span class="item-amount ${cls}">${sign}${baht(r.amount)}</span>`;
    }
    return `<li>
      <span class="type-ic ${r.type}-bg">${icon("i-" + r.type)}</span>
      <div class="item-main">
        <div class="item-title">${title}</div>
        <div class="item-meta">${meta}</div>
      </div>
      ${amountHtml}
      ${pendingIs("record", r.id)
        ? confirmHtml("Delete this record?", `data-confirm-delete-record="${r.id}"`)
        : `<button type="button" class="icon-btn" data-delete-record="${r.id}" title="Delete this record">${icon("i-trash")}<span>Delete</span></button>`}
    </li>`;
  }

  // ---------- In-page confirmations (instead of browser pop-ups) ----------
  // Only one thing can be waiting for "Yes, delete" at a time.
  let pendingDelete = null; // { kind: "record" | "account", id }

  function pendingIs(kind, id) {
    return !!pendingDelete && pendingDelete.kind === kind && pendingDelete.id === id;
  }

  function confirmHtml(message, yesAttr) {
    return `<span class="confirm-inline" role="group">
      <span class="confirm-text">${escapeHtml(message)}</span>
      <button type="button" class="btn-sm danger" ${yesAttr}>Yes, delete</button>
      <button type="button" class="btn-sm" data-cancel-pending>Cancel</button>
    </span>`;
  }

  function renderToday() {
    const today = todayStr();
    const items = data.records.filter((r) => r.type === "expense" && r.date === today).sort(byNewest);
    const total = items.reduce((s, r) => s + r.amount, 0);
    $("todayTotal").textContent = baht(total);
    $("todayList").innerHTML = items.length
      ? items.map((r) => recordRow(r)).join("")
      : `<li class="empty">Nothing spent today yet.</li>`;
  }

  function renderHistory() {
    const monthInput = $("historyMonth");
    if (!monthInput.value) monthInput.value = thisMonth();
    const ym = monthInput.value;

    const t = monthTotals(ym);
    const net = t.income - t.expense;
    $("historyStats").innerHTML =
      `<span>Income: <strong class="income">${baht(t.income)}</strong></span>` +
      `<span>Expenses: <strong class="expense">${baht(t.expense)}</strong></span>` +
      `<span>Left over: <strong class="${net >= 0 ? "income" : "expense"}">${baht(net)}</strong></span>`;

    const items = data.records.filter((r) => r.date.startsWith(ym)).sort(byNewest);
    if (!items.length) {
      $("historyList").innerHTML = `<li class="empty">No records in ${prettyMonth(ym)}.</li>`;
      return;
    }
    let html = "";
    let lastDate = null;
    for (const r of items) {
      if (r.date !== lastDate) {
        html += `<li class="day-head">${prettyDate(r.date)}</li>`;
        lastDate = r.date;
      }
      html += recordRow(r);
    }
    $("historyList").innerHTML = html;
  }

  function renderAccounts() {
    if (!data.accounts.length) {
      $("accountList").innerHTML = `<li class="empty">No accounts yet. Add one below.</li>`;
      return;
    }
    let html = data.accounts.map((a) => {
      const bal = balanceOf(a.id);

      // Row is in edit mode: show a small form instead of the buttons.
      if (editing && editing.id === a.id) {
        const isName = editing.field === "name";
        return `<li class="editing">
          <form class="inline-edit" data-edit-form="${a.id}" autocomplete="off">
            <label>${isName ? "New name" : `Starting balance for ${escapeHtml(a.name)} (฿)`}
              <input id="editInput" ${isName ? 'type="text"' : 'type="number" step="0.01" inputmode="decimal"'}
                value="${escapeHtml(editing.draft)}" required>
            </label>
            <div class="inline-actions">
              <button type="submit" class="btn-sm primary-sm">Save</button>
              <button type="button" class="btn-sm" data-cancel-edit>Cancel</button>
            </div>
            <p class="error" id="editError">${escapeHtml(editing.error || "")}</p>
          </form>
        </li>`;
      }

      const used = data.records.filter((r) => r.account === a.id || r.from === a.id || r.to === a.id).length;
      const actions = pendingIs("account", a.id)
        ? confirmHtml(
            used ? `Delete "${a.name}" and its ${used} record(s)?` : `Delete "${a.name}"?`,
            `data-confirm-delete-account="${a.id}"`)
        : `<button type="button" class="icon-btn plain" data-rename-account="${a.id}" title="Rename">${icon("i-edit")}<span>Rename</span></button>
           <button type="button" class="icon-btn plain" data-edit-start="${a.id}" title="Change starting balance">${icon("i-wallet")}<span>Start bal.</span></button>
           <button type="button" class="icon-btn" data-delete-account="${a.id}" title="Delete account">${icon("i-trash")}<span>Delete</span></button>`;

      return `<li>
        <div class="item-main">
          <div class="item-title">${escapeHtml(a.name)}</div>
          <div class="item-meta">Starting balance: ${baht(a.start)}</div>
        </div>
        <span class="acc-balance ${bal < 0 ? "expense" : ""}">${baht(bal)}</span>
        ${actions}
      </li>`;
    }).join("");
    html += `<li>
      <div class="item-main"><div class="item-title">Total of all accounts</div></div>
      <span class="acc-balance acc-total">${baht(totalBalance())}</span>
    </li>`;
    $("accountList").innerHTML = html;

    const input = $("editInput");
    if (input && editing && editing.focus) {
      editing.focus = false;
      input.focus();
      input.select();
    }
  }

  // ---------- Inline account editing (rename / starting balance) ----------
  let editing = null; // { id, field: "name" | "start", draft, error, focus }

  function startEdit(id, field) {
    const a = data.accounts.find((x) => x.id === id);
    if (!a) return;
    pendingDelete = null;
    editing = { id, field, draft: field === "name" ? a.name : (a.start / 100).toFixed(2), error: "", focus: true };
    renderAccounts();
  }

  function cancelEdit() {
    editing = null;
    renderAccounts();
  }

  function saveEdit() {
    const a = editing && data.accounts.find((x) => x.id === editing.id);
    if (!a) return cancelEdit();
    const input = $("editInput");
    const value = input.value.trim();
    editing.draft = value;

    if (editing.field === "name") {
      if (!value) return showEditError("Please enter a name.");
      if (data.accounts.some((x) => x.id !== a.id && x.name.toLowerCase() === value.toLowerCase())) {
        return showEditError("You already have an account with this name.");
      }
      a.name = value;
    } else {
      // An empty box (or letters, which number boxes turn into "") must not silently become ฿0.
      const v = toSatang(value.replace(/,/g, ""));
      if (value === "" || isNaN(v) || (input.validity && input.validity.badInput)) {
        return showEditError("Please enter a number, for example 1500 or 0.");
      }
      a.start = v;
    }
    editing = null;
    save();
    renderAll();
  }

  function showEditError(msg) {
    editing.error = msg;
    $("editError").textContent = msg;
    $("editInput").focus();
  }

  $("accountList").addEventListener("submit", (e) => {
    if (!e.target.matches("[data-edit-form]")) return;
    e.preventDefault();
    saveEdit();
  });
  // Remember what is typed, so a re-draw does not lose it.
  $("accountList").addEventListener("input", (e) => {
    if (editing && e.target.id === "editInput") editing.draft = e.target.value;
  });
  $("accountList").addEventListener("keydown", (e) => {
    if (e.key === "Escape" && editing) cancelEdit();
  });

  // ---------- Add record form ----------

  let currentType = "expense";

  function setType(type) {
    currentType = type;
    for (const b of $("typeSwitch").querySelectorAll("button")) {
      b.classList.toggle("active", b.dataset.type === type);
    }
    $("recordForm").classList.toggle("mode-transfer", type === "transfer");
    const cats = type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    $("categoryList").innerHTML = cats.map((c) => `<option value="${escapeHtml(c)}">`).join("");
    $("fCategory").placeholder = type === "income" ? "e.g. Salary" : "e.g. Food";
    $("saveBtn").textContent = "Save " + type;
    $("formError").textContent = "";
  }

  $("typeSwitch").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-type]");
    if (btn) setType(btn.dataset.type);
  });

  $("recordForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const err = $("formError");
    err.textContent = "";

    const date = $("fDate").value;
    const amount = toSatang($("fAmount").value);
    const note = $("fNote").value.trim();

    if (!date) return (err.textContent = "Please choose a date.");
    if (!(amount > 0)) return (err.textContent = "Please enter an amount greater than 0.");
    if (!data.accounts.length) return (err.textContent = "Please add an account first (Accounts tab).");

    const rec = { id: uid(), type: currentType, date, amount, note, created: Date.now() };

    if (currentType === "transfer") {
      rec.from = $("fFrom").value;
      rec.to = $("fTo").value;
      if (data.accounts.length < 2) return (err.textContent = "You need at least 2 accounts to make a transfer.");
      if (rec.from === rec.to) return (err.textContent = "\"From\" and \"To\" must be different accounts.");
    } else {
      rec.account = $("fAccount").value;
      rec.category = $("fCategory").value.trim() || "Other";
    }

    data.records.push(rec);
    save();

    // Keep date, type and account for fast repeated entry; clear the rest.
    $("fAmount").value = "";
    $("fCategory").value = "";
    $("fNote").value = "";
    $("fAmount").focus();
    renderAll();
  });

  // ---------- Account form ----------

  $("accountForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const err = $("accountError");
    err.textContent = "";
    const name = $("aName").value.trim();
    const startRaw = $("aStart").value.trim();
    const start = startRaw === "" ? 0 : toSatang(startRaw);

    if (!name) return (err.textContent = "Please enter a name.");
    if (isNaN(start)) return (err.textContent = "Starting balance must be a number.");
    if (data.accounts.some((a) => a.name.toLowerCase() === name.toLowerCase())) {
      return (err.textContent = "You already have an account with this name.");
    }

    data.accounts.push({ id: uid(), name, start });
    save();
    $("aName").value = "";
    $("aStart").value = "";
    renderAll();
  });

  // ---------- Click actions (delete / rename / starting balance) ----------
  // Buttons contain an icon and a label, so the click can land on those inner
  // parts. closest("button") always finds the button itself.

  document.addEventListener("click", (e) => {
    const btn = e.target.closest && e.target.closest("button");
    if (!btn) return;
    const d = btn.dataset;

    if (d.deleteRecord) {
      editing = null;
      pendingDelete = { kind: "record", id: d.deleteRecord };
      renderAll();
    } else if (d.confirmDeleteRecord) {
      data.records = data.records.filter((x) => x.id !== d.confirmDeleteRecord);
      pendingDelete = null;
      save();
      renderAll();
    } else if (d.renameAccount) {
      startEdit(d.renameAccount, "name");
    } else if (d.editStart) {
      startEdit(d.editStart, "start");
    } else if (d.cancelEdit !== undefined) {
      cancelEdit();
    } else if (d.deleteAccount) {
      editing = null;
      pendingDelete = { kind: "account", id: d.deleteAccount };
      renderAccounts();
    } else if (d.confirmDeleteAccount) {
      const id = d.confirmDeleteAccount;
      data.records = data.records.filter((r) => r.account !== id && r.from !== id && r.to !== id);
      data.accounts = data.accounts.filter((x) => x.id !== id);
      pendingDelete = null;
      save();
      renderAll();
    } else if (d.cancelPending !== undefined) {
      pendingDelete = null;
      renderAll();
    }
  });

  // ---------- Summary tab ----------
  // Only income and expense records are used here. Transfers are skipped on purpose.

  let summaryView = "day";

  function expensesBy(filterFn) {
    return data.records.filter((r) => r.type === "expense" && filterFn(r));
  }

  // Returns [{ name, total }] sorted biggest first.
  function categoryTotals(expenses) {
    const map = new Map();
    for (const r of expenses) {
      const name = r.category || "Other";
      map.set(name, (map.get(name) || 0) + r.amount);
    }
    return [...map].map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total);
  }

  function categoryBarsHtml(cats) {
    if (!cats.length) return `<p class="empty-note muted">No spending to show.</p>`;
    const max = cats[0].total;
    const sum = cats.reduce((s, c) => s + c.total, 0);
    return cats.map((c) => {
      const pct = Math.round((c.total / sum) * 100);
      const w = Math.max(1, (c.total / max) * 100);
      const tip = `${escapeHtml(c.name)}: ${baht(c.total)} (${pct}% of spending)`;
      return `<div class="bar-row" data-tip="${tip}">
        <span class="bar-label">${escapeHtml(c.name)}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${w}%"></div></div>
        <span class="bar-val">${baht(c.total)}<span class="bar-pct">${pct}%</span></span>
      </div>`;
    }).join("");
  }

  function renderSummaryTab() {
    if (!$("sumDay").value) $("sumDay").value = todayStr();
    if (!$("sumMonth").value) $("sumMonth").value = thisMonth();
    $("sumDayView").hidden = summaryView !== "day";
    $("sumMonthView").hidden = summaryView !== "month";
    for (const b of $("summarySwitch").querySelectorAll("button")) {
      b.classList.toggle("active", b.dataset.view === summaryView);
    }
    renderDaySummary();
    renderMonthSummary();
  }

  function renderDaySummary() {
    const day = $("sumDay").value;
    if (!day) return;
    const items = expensesBy((r) => r.date === day).sort(byNewest);
    const total = items.reduce((s, r) => s + r.amount, 0);

    $("dayTitle").textContent = day === todayStr() ? "Today" : prettyDate(day);
    $("dayTotal").textContent = baht(total);
    $("dayCount").textContent = items.length === 1 ? "1 payment" : `${items.length} payments`;
    $("dayCats").innerHTML = categoryBarsHtml(categoryTotals(items));
    $("dayList").innerHTML = items.length
      ? items.map((r) => recordRow(r)).join("")
      : `<li class="empty">No spending on this day.</li>`;
  }

  function renderMonthSummary() {
    const ym = $("sumMonth").value;
    if (!ym) return;
    const t = monthTotals(ym);
    const left = t.income - t.expense;

    $("monthTitle").textContent = prettyMonth(ym);
    $("mIncome").textContent = baht(t.income);
    $("mExpense").textContent = baht(t.expense);
    $("mLeft").textContent = baht(left);
    $("mLeft").className = "big " + (left >= 0 ? "income" : "expense");

    const expenses = expensesBy((r) => r.date.startsWith(ym));
    $("monthCats").innerHTML = categoryBarsHtml(categoryTotals(expenses));

    // One row for every day of the month (up to today for the current month).
    const [y, m] = ym.split("-").map(Number);
    let lastDay = new Date(y, m, 0).getDate();
    if (ym === thisMonth()) lastDay = new Date().getDate();

    const perDay = new Map();
    for (const r of expenses) perDay.set(r.date, (perDay.get(r.date) || 0) + r.amount);

    const days = [];
    for (let d = 1; d <= lastDay; d++) {
      const date = `${ym}-${pad(d)}`;
      days.push({ date, total: perDay.get(date) || 0 });
    }

    const max = days.reduce((mx, d) => Math.max(mx, d.total), 0);
    const top = max > 0 ? days.find((d) => d.total === max) : null;
    $("topDay").innerHTML = top ? `Highest: <strong>${shortDate(top.date)}</strong> · ${baht(top.total)}` : "";

    if (ym > thisMonth()) {
      $("monthDays").innerHTML = `<p class="muted">This month has not started yet.</p>`;
      return;
    }

    $("monthDays").innerHTML = days.map((d) => {
      const isTop = top && d.date === top.date;
      const w = max ? (d.total / max) * 100 : 0;
      const cls = (d.total === 0 ? " zero" : "") + (isTop ? " top" : "");
      const tip = `${prettyDate(d.date)}: ${baht(d.total)} spent`;
      return `<div class="bar-row${cls}" data-day="${d.date}" data-tip="${tip}">
        <span class="bar-label">${shortDate(d.date)}</span>
        <div class="bar-track">${d.total ? `<div class="bar-fill" style="width:${w}%"></div>` : ""}</div>
        <span class="bar-val">${baht(d.total)}${isTop ? `<span class="badge">Highest</span>` : ""}</span>
      </div>`;
    }).join("");
  }

  function shortDate(ymd) {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" });
  }

  $("summarySwitch").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-view]");
    if (!btn) return;
    summaryView = btn.dataset.view;
    renderSummaryTab();
  });
  $("sumDay").addEventListener("change", renderDaySummary);
  $("sumMonth").addEventListener("change", renderMonthSummary);

  // Tap a day in the monthly list to open its daily summary.
  $("monthDays").addEventListener("click", (e) => {
    const row = e.target.closest("[data-day]");
    if (!row) return;
    $("sumDay").value = row.dataset.day;
    summaryView = "day";
    hideTip();
    renderSummaryTab();
    window.scrollTo({ top: $("tab-summary").offsetTop - 10, behavior: "smooth" });
  });

  // Hover tooltip for chart bars.
  const tipEl = $("tooltip");
  function hideTip() { tipEl.hidden = true; }
  document.addEventListener("mousemove", (e) => {
    const row = e.target.closest && e.target.closest(".bar-row[data-tip]");
    if (!row) return hideTip();
    tipEl.textContent = row.dataset.tip;
    tipEl.hidden = false;
    const x = Math.min(e.clientX + 14, window.innerWidth - tipEl.offsetWidth - 8);
    tipEl.style.left = x + "px";
    tipEl.style.top = (e.clientY + 16) + "px";
  });

  // ---------- Tabs ----------

  document.querySelector(".tabs").addEventListener("click", (e) => {
    const btn = e.target.closest(".tab");
    if (!btn) return;
    for (const b of document.querySelectorAll(".tab")) b.classList.toggle("active", b === btn);
    for (const p of document.querySelectorAll(".panel")) p.classList.toggle("active", p.id === "tab-" + btn.dataset.tab);
    editing = null;
    pendingDelete = null;
    renderAll();
  });

  $("historyMonth").addEventListener("change", renderHistory);

  // ---------- Backup ----------

  // Messages and the "Replace all data?" question are shown inside the page.
  let pendingRestore = null;

  function backupMessage(html, kind) {
    const box = $("backupMsg");
    box.className = "backup-msg" + (kind ? " " + kind : "");
    box.innerHTML = html;
    box.hidden = !html;
  }

  $("exportBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `money-tracker-backup-${todayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Give the browser time to start the download before freeing the file.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    backupMessage(`Backup downloaded (${data.accounts.length} accounts, ${data.records.length} records).`, "ok");
  });

  function isValidBackup(p) {
    return p && Array.isArray(p.accounts) && Array.isArray(p.records) &&
      p.accounts.every((a) => a && typeof a.id === "string" && typeof a.name === "string" && typeof a.start === "number") &&
      p.records.every((r) => r && typeof r.id === "string" && ["income", "expense", "transfer"].includes(r.type) &&
        typeof r.date === "string" && typeof r.amount === "number");
  }

  $("importFile").addEventListener("change", (e) => {
    const file = e.target.files[0];
    e.target.value = ""; // so choosing the same file again still works
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let parsed;
      try { parsed = JSON.parse(reader.result); } catch (err) { parsed = null; }
      if (!isValidBackup(parsed)) {
        pendingRestore = null;
        backupMessage("This file is not a valid Money Tracker backup. Nothing was changed.", "bad");
        return;
      }
      pendingRestore = parsed;
      backupMessage(
        `<span>Replace <strong>all</strong> current data with this backup
         (${parsed.accounts.length} accounts, ${parsed.records.length} records)?</span>
         <span class="inline-actions">
           <button type="button" class="btn-sm danger" id="restoreYes">Yes, restore</button>
           <button type="button" class="btn-sm" id="restoreNo">Cancel</button>
         </span>`, "ask");
    };
    reader.onerror = () => backupMessage("Could not read this file.", "bad");
    reader.readAsText(file);
  });

  $("backupMsg").addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    if (btn.id === "restoreYes" && pendingRestore) {
      data = pendingRestore;
      pendingRestore = null;
      editing = null;
      pendingDelete = null;
      save();
      renderAll();
      backupMessage("Backup restored.", "ok");
    } else if (btn.id === "restoreNo") {
      pendingRestore = null;
      backupMessage("Restore cancelled. Nothing was changed.");
    }
  });

  // ---------- Start ----------

  $("fDate").value = todayStr();
  setType("expense");
  renderAll();

  // If the page stays open past midnight, refresh "today" when you come back to it.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) renderAll();
  });
})();
