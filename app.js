// Money Tracker — personal notes only. Not connected to any bank.
// All data lives in this browser (localStorage).
// Amounts are stored as whole satang (1 baht = 100 satang) to avoid rounding errors.

(function () {
  "use strict";

  const STORAGE_KEY = "moneyTracker.v1";      // browser data (same key as always)

  const EXPENSE_CATEGORIES = ["Food", "Drinks", "Transport", "Shopping", "Bills", "Rent", "Health", "Fun", "Family", "Other"];
  const INCOME_CATEGORIES = ["Salary", "Bonus", "Sales", "Gift", "Interest", "Refund", "Other"];

  // ---------- Data ----------

  // First run: a few example accounts the user can rename or delete.
  function defaultData() {
    return {
      accounts: [
        { id: uid(), name: "Cash", start: 0 },
        { id: uid(), name: "KBank", start: 0 },
      ],
      records: [],
    };
  }

  // The data saved in this browser, or null if there is none.
  function readLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.accounts) && Array.isArray(parsed.records)) return parsed;
      }
    } catch (e) {
      console.error("Could not read saved data", e);
    }
    return null;
  }

  let data = readLocal() || defaultData();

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
    focusRecordEdit();
    // A redraw can replace the Category box the list belonged to.
    if (catInput && !document.body.contains(catInput)) closeCatMenu();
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
    if (editingRecord && editingRecord.id === r.id) return recordEditRow(r);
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
        : `<button type="button" class="icon-btn plain" data-edit-record="${r.id}" title="Edit this record">${icon("i-edit")}<span>Edit</span></button>
           <button type="button" class="icon-btn" data-delete-record="${r.id}" title="Delete this record">${icon("i-trash")}<span>Delete</span></button>`}
    </li>`;
  }

  // ---------- Edit a record (small form inside the list, not a pop-up) ----------
  // { id, draft: { date, amount, account, category, note, from, to }, error }
  let editingRecord = null;

  function startRecordEdit(id) {
    const r = data.records.find((x) => x.id === id);
    if (!r) return;
    editing = null;
    pendingDelete = null;
    editingRecord = {
      id,
      draft: {
        date: r.date,
        amount: (r.amount / 100).toFixed(2),
        account: r.account || "",
        category: r.category || "",
        note: r.note || "",
        from: r.from || "",
        to: r.to || "",
      },
      error: "",
      focus: true,
    };
    renderAll();
  }

  function accountOptions(selected) {
    let html = data.accounts.map((a) =>
      `<option value="${a.id}"${a.id === selected ? " selected" : ""}>${escapeHtml(a.name)}</option>`).join("");
    // The record's account was deleted: still show it, so nothing changes by accident.
    if (selected && !data.accounts.some((a) => a.id === selected)) {
      html = `<option value="${escapeHtml(selected)}" selected>(deleted account)</option>` + html;
    }
    return html;
  }

  function recordEditRow(r) {
    const d = editingRecord.draft;
    const isTransfer = r.type === "transfer";
    const typeName = isTransfer ? "transfer" : r.type;
    const fields = isTransfer
      ? `<label>From account<select name="from">${accountOptions(d.from)}</select></label>
         <label>To account<select name="to">${accountOptions(d.to)}</select></label>`
      : `<label>Account<select name="account">${accountOptions(d.account)}</select></label>
         <label>Category<input type="text" name="category" data-cat-input data-cat-type="${r.type}"
           value="${escapeHtml(d.category)}" placeholder="${r.type === "income" ? "e.g. Salary" : "e.g. Food"}"></label>`;
    return `<li class="editing rec-editing">
      <span class="type-ic ${r.type}-bg">${icon("i-" + r.type)}</span>
      <form class="rec-edit" data-record-form="${r.id}" autocomplete="off" novalidate>
        <p class="rec-edit-title">Edit ${typeName}</p>
        <div class="rec-edit-grid">
          <label>Date<input type="date" name="date" value="${escapeHtml(d.date)}" required></label>
          <label>Amount (฿)<input type="number" name="amount" min="0.01" step="0.01" inputmode="decimal" value="${escapeHtml(d.amount)}" required></label>
          ${fields}
          <label class="wide">Note<input type="text" name="note" value="${escapeHtml(d.note)}" placeholder="Optional"></label>
        </div>
        <p class="error rec-edit-error" role="alert">${escapeHtml(editingRecord.error)}</p>
        <div class="inline-actions">
          <button type="submit" class="btn-sm primary-sm">Save</button>
          <button type="button" class="btn-sm" data-cancel-record-edit>Cancel</button>
        </div>
      </form>
    </li>`;
  }

  function saveRecordEdit(form) {
    const r = data.records.find((x) => x.id === editingRecord.id);
    if (!r) { editingRecord = null; renderAll(); return; }
    const f = form.elements;
    const d = editingRecord.draft;
    const showError = (msg) => {
      editingRecord.error = msg;
      for (const el of document.querySelectorAll(`[data-record-form="${r.id}"] .rec-edit-error`)) el.textContent = msg;
    };

    const amount = toSatang(d.amount);
    if (!d.date) return showError("Please choose a date.");
    if (!(amount > 0) || (f.amount.validity && f.amount.validity.badInput)) return showError("Please enter an amount greater than 0.");

    if (r.type === "transfer") {
      if (!d.from || !d.to) return showError("Please choose both accounts.");
      if (d.from === d.to) return showError("\"From\" and \"To\" must be different accounts.");
      r.from = d.from;
      r.to = d.to;
    } else {
      if (!d.account) return showError("Please choose an account.");
      r.account = d.account;
      r.category = d.category.trim() || "Other";
    }
    r.date = d.date;
    r.amount = amount;
    r.note = d.note.trim();

    editingRecord = null;
    save();
    renderAll();
  }

  // Keep what is typed, so a re-draw (for example coming back to the page) does not lose it.
  document.addEventListener("input", (e) => {
    const form = e.target.closest && e.target.closest("[data-record-form]");
    if (!form || !editingRecord || !e.target.name) return;
    editingRecord.draft[e.target.name] = e.target.value;
    // The same record can be open in two lists: keep both forms the same.
    for (const other of document.querySelectorAll(`[data-record-form="${editingRecord.id}"]`)) {
      if (other !== form && other.elements[e.target.name]) other.elements[e.target.name].value = e.target.value;
    }
  });
  document.addEventListener("change", (e) => {
    const form = e.target.closest && e.target.closest("[data-record-form]");
    if (form && editingRecord && e.target.name) editingRecord.draft[e.target.name] = e.target.value;
  });
  document.addEventListener("submit", (e) => {
    if (!e.target.matches("[data-record-form]")) return;
    e.preventDefault();
    if (editingRecord) saveRecordEdit(e.target);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && editingRecord && e.target.closest && e.target.closest("[data-record-form]")) {
      editingRecord = null;
      renderAll();
    }
  });

  // Put the cursor in the first box of a newly opened edit form (in the visible tab).
  function focusRecordEdit() {
    if (!editingRecord || !editingRecord.focus) return;
    const form = document.querySelector(`.panel.active [data-record-form="${editingRecord.id}"]`);
    if (form) {
      editingRecord.focus = false;
      form.elements.amount.focus();
      form.elements.amount.select();
    }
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
    $("fCategory").dataset.catType = type;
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

    if (d.editRecord) {
      startRecordEdit(d.editRecord);
    } else if (d.cancelRecordEdit !== undefined) {
      editingRecord = null;
      renderAll();
    } else if (d.deleteRecord) {
      editing = null;
      editingRecord = null;
      pendingDelete = { kind: "record", id: d.deleteRecord };
      renderAll();
    } else if (d.confirmDeleteRecord) {
      data.records = data.records.filter((x) => x.id !== d.confirmDeleteRecord);
      pendingDelete = null;
      save();
      renderAll();
    } else if (d.renameAccount) {
      editingRecord = null;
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

  // ---------- Donut chart ----------
  // Six colors chosen so that neighbouring slices stay easy to tell apart,
  // also for colour-blind readers. Anything past six goes into a gray "Other".
  const DONUT_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"];
  const OTHER_COLOR = "#98a2b3";

  // Each category keeps the SAME color everywhere (day and month), based on
  // how much was spent in it overall. So "Food" does not change color between months.
  function categoryColorSlots() {
    const all = categoryTotals(expensesBy(() => true)).filter((c) => c.name !== "Other");
    const slots = new Map();
    all.slice(0, DONUT_COLORS.length).forEach((c, i) => slots.set(c.name, i));
    return slots;
  }

  // Groups for the donut: colored categories in color order, then "Other".
  function donutGroups(expenses) {
    const slots = categoryColorSlots();
    const groups = [];
    let other = null;
    for (const c of categoryTotals(expenses)) {
      if (slots.has(c.name)) {
        groups.push({ name: c.name, total: c.total, slot: slots.get(c.name), color: DONUT_COLORS[slots.get(c.name)] });
      } else {
        if (!other) other = { name: "Other", total: 0, slot: 99, color: OTHER_COLOR, parts: [] };
        other.total += c.total;
        if (c.name !== "Other") other.parts.push(c.name);
      }
    }
    groups.sort((a, b) => a.slot - b.slot);
    if (other) groups.push(other);
    return groups;
  }

  function pctText(part, total) {
    const p = (part / total) * 100;
    return p > 0 && p < 1 ? "<1%" : Math.round(p) + "%";
  }

  // One ring slice as an SVG path (angles in radians, 0 = top, clockwise).
  function arcPath(cx, cy, rOut, rIn, a0, a1) {
    const pt = (r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)].map((n) => n.toFixed(2)).join(" ");
    const large = a1 - a0 > Math.PI ? 1 : 0;
    return `M${pt(rOut, a0)} A${rOut} ${rOut} 0 ${large} 1 ${pt(rOut, a1)} ` +
           `L${pt(rIn, a1)} A${rIn} ${rIn} 0 ${large} 0 ${pt(rIn, a0)} Z`;
  }

  function donutHtml(expenses, centerLabel, small) {
    const groups = donutGroups(expenses);
    const total = groups.reduce((s, g) => s + g.total, 0);
    const cx = 100, cy = 100, rOut = 96, rIn = small ? 66 : 64;

    let rings;
    if (!total) {
      rings = `<circle cx="${cx}" cy="${cy}" r="${(rOut + rIn) / 2}" fill="none" stroke="#e9edf3" stroke-width="${rOut - rIn}"/>`;
    } else {
      let a = 0;
      rings = groups.map((g, i) => {
        const tip = `${g.name}: ${baht(g.total)} (${pctText(g.total, total)})` +
          (g.parts && g.parts.length ? ` · ${g.parts.join(", ")}` : "");
        const attrs = `fill="${g.color}" class="slice" data-key="${i}" data-tip="${escapeHtml(tip)}"`;
        if (groups.length === 1) {
          // A full ring cannot be drawn as one arc: draw two halves.
          return `<path ${attrs} d="${arcPath(cx, cy, rOut, rIn, 0, Math.PI)} ${arcPath(cx, cy, rOut, rIn, Math.PI, 2 * Math.PI - 1e-6)}"/>`;
        }
        const a0 = a;
        a += (g.total / total) * 2 * Math.PI;
        return `<path ${attrs} d="${arcPath(cx, cy, rOut, rIn, a0, a)}"/>`;
      }).join("");
    }

    const legend = total
      ? groups.map((g, i) => `<li data-key="${i}" data-tip="${escapeHtml(`${g.name}: ${baht(g.total)} (${pctText(g.total, total)})`)}">
          <span class="swatch" style="background:${g.color}"></span>
          <span class="lg-name">${escapeHtml(g.name)}${g.parts && g.parts.length ? `<span class="lg-sub">${escapeHtml(g.parts.join(", "))}</span>` : ""}</span>
          <span class="lg-amt">${baht(g.total)}</span>
          <span class="lg-pct">${pctText(g.total, total)}</span>
        </li>`).join("")
      : `<li class="lg-empty">No spending to show.</li>`;

    return `<div class="donut-wrap${small ? " small" : ""}">
      <div class="donut">
        <svg viewBox="0 0 200 200" role="img" aria-label="Spending by category, total ${baht(total)}">${rings}</svg>
        <div class="donut-center">
          <span class="dc-label">${escapeHtml(centerLabel)}</span>
          <span class="dc-value">${baht(total)}</span>
        </div>
      </div>
      <ul class="legend">${legend}</ul>
    </div>`;
  }

  // Hovering a slice highlights its row in the list, and the other way round.
  function donutHover(e) {
    const wrap = e.target.closest && e.target.closest(".donut-wrap");
    for (const w of document.querySelectorAll(".donut-wrap.hovering")) {
      if (w !== wrap) w.classList.remove("hovering");
    }
    if (!wrap) return;
    const hit = e.target.closest("[data-key]");
    const key = hit ? hit.dataset.key : null;
    wrap.classList.toggle("hovering", key !== null);
    for (const el of wrap.querySelectorAll("[data-key]")) el.classList.toggle("on", el.dataset.key === key);
  }
  document.addEventListener("mouseover", donutHover);

  function renderSummaryTab() {
    if (!$("sumDay").value) $("sumDay").value = todayStr();
    if (!$("sumMonth").value) $("sumMonth").value = thisMonth();
    $("sumDayView").hidden = summaryView !== "day";
    $("sumWeekView").hidden = summaryView !== "week";
    $("sumMonthView").hidden = summaryView !== "month";
    for (const b of $("summarySwitch").querySelectorAll("button")) {
      b.classList.toggle("active", b.dataset.view === summaryView);
    }
    renderDaySummary();
    renderWeekSummary();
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
    $("dayCats").innerHTML = donutHtml(items, "Spent", true);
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
    $("monthCats").innerHTML = donutHtml(expenses, "Spent in " + prettyMonth(ym).split(" ")[0]);

    // One row for every day of the month (up to today for the current month).
    const [y, m] = ym.split("-").map(Number);
    let lastDay = new Date(y, m, 0).getDate();
    if (ym === thisMonth()) lastDay = new Date().getDate();

    const dates = [];
    for (let d = 1; d <= lastDay; d++) dates.push(`${ym}-${pad(d)}`);

    if (ym > thisMonth()) {
      $("topDay").innerHTML = "";
      $("monthDays").innerHTML = `<p class="muted">This month has not started yet.</p>`;
      return;
    }
    renderDayBars(dates, expenses, $("monthDays"), $("topDay"));
  }

  // "Spending per day" list (used by Weekly and Monthly): one row per date,
  // a bar for the amount, and "Highest" on the day with the most spending.
  function renderDayBars(dates, expenses, listEl, topEl) {
    const perDay = new Map();
    for (const r of expenses) perDay.set(r.date, (perDay.get(r.date) || 0) + r.amount);
    const days = dates.map((date) => ({ date, total: perDay.get(date) || 0 }));

    const max = days.reduce((mx, d) => Math.max(mx, d.total), 0);
    const top = max > 0 ? days.find((d) => d.total === max) : null;
    topEl.innerHTML = top ? `Highest: <strong>${shortDate(top.date)}</strong> · ${baht(top.total)}` : "";

    listEl.innerHTML = days.map((d) => {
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

  // ---------- Weekly summary (Monday to Sunday) ----------

  function parseYmd(ymd) {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  function toYmd(dt) {
    return dt.getFullYear() + "-" + pad(dt.getMonth() + 1) + "-" + pad(dt.getDate());
  }
  function addDays(ymd, n) {
    const dt = parseYmd(ymd);
    dt.setDate(dt.getDate() + n);
    return toYmd(dt);
  }
  // The Monday of the week that contains this day.
  function mondayOf(ymd) {
    const dt = parseYmd(ymd);
    return addDays(ymd, -((dt.getDay() + 6) % 7));
  }

  // "14–20 Dec 2026", "30 Nov – 6 Dec 2026" or "28 Dec 2026 – 3 Jan 2027"
  function weekRangeText(start, end) {
    const a = parseYmd(start), b = parseYmd(end);
    const mon = (dt) => dt.toLocaleDateString("en-GB", { month: "short" });
    if (a.getFullYear() !== b.getFullYear()) {
      return `${a.getDate()} ${mon(a)} ${a.getFullYear()} – ${b.getDate()} ${mon(b)} ${b.getFullYear()}`;
    }
    if (a.getMonth() !== b.getMonth()) {
      return `${a.getDate()} ${mon(a)} – ${b.getDate()} ${mon(b)} ${b.getFullYear()}`;
    }
    return `${a.getDate()}–${b.getDate()} ${mon(b)} ${b.getFullYear()}`;
  }

  let weekStart = mondayOf(todayStr());

  function renderWeekSummary() {
    const start = weekStart;
    const end = addDays(start, 6);
    const inWeek = (r) => r.date >= start && r.date <= end;

    // Transfers are skipped: only income and expense count.
    let income = 0, expense = 0;
    for (const r of data.records) {
      if (!inWeek(r)) continue;
      if (r.type === "income") income += r.amount;
      else if (r.type === "expense") expense += r.amount;
    }
    const left = income - expense;

    const thisWeek = start === mondayOf(todayStr());
    $("weekTitle").textContent = weekRangeText(start, end);
    $("weekSub").textContent = thisWeek ? "This week · Monday to Sunday" : "Monday to Sunday";
    $("sumWeek").value = start;
    $("wIncome").textContent = baht(income);
    $("wExpense").textContent = baht(expense);
    $("wLeft").textContent = baht(left);
    $("wLeft").className = "big " + (left >= 0 ? "income" : "expense");

    const expenses = expensesBy(inWeek);
    $("weekCats").innerHTML = donutHtml(expenses, thisWeek ? "Spent this week" : "Spent in this week");

    const dates = [];
    for (let i = 0; i < 7; i++) dates.push(addDays(start, i));
    renderDayBars(dates, expenses, $("weekDays"), $("weekTopDay"));
  }

  $("weekPrev").addEventListener("click", () => { weekStart = addDays(weekStart, -7); renderWeekSummary(); });
  $("weekNext").addEventListener("click", () => { weekStart = addDays(weekStart, 7); renderWeekSummary(); });
  // Picking any day shows the week (Monday–Sunday) that contains it.
  $("sumWeek").addEventListener("change", () => {
    if ($("sumWeek").value) weekStart = mondayOf($("sumWeek").value);
    renderWeekSummary();
  });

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

  // Tap a day in the weekly or monthly list to open its daily summary.
  function openDayFromList(e) {
    const row = e.target.closest("[data-day]");
    if (!row) return;
    $("sumDay").value = row.dataset.day;
    summaryView = "day";
    hideTip();
    renderSummaryTab();
    window.scrollTo({ top: $("tab-summary").offsetTop - 10, behavior: "smooth" });
  }
  $("monthDays").addEventListener("click", openDayFromList);
  $("weekDays").addEventListener("click", openDayFromList);

  // Hover tooltip for chart bars.
  const tipEl = $("tooltip");
  function hideTip() { tipEl.hidden = true; }
  document.addEventListener("mousemove", (e) => {
    const row = e.target.closest && e.target.closest("[data-tip]");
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
    editingRecord = null;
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
      editingRecord = null;
      pendingDelete = null;
      save();
      renderAll();
      backupMessage("Backup restored.", "ok");
    } else if (btn.id === "restoreNo") {
      pendingRestore = null;
      backupMessage("Restore cancelled. Nothing was changed.");
    }
  });

  // ---------- Category box: full list on click, and you can still type a new name ----------
  // (The browser's own suggestion list only shows names that match what is already
  // typed, so "Other" would only show "Other". This list always starts complete.)

  // Built-in categories, plus any you have typed yourself (before "Other").
  function allCategories(type) {
    const base = type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    const known = new Set(base.map((c) => c.toLowerCase()));
    const mine = new Map();
    for (const r of data.records) {
      if (r.type !== type || !r.category) continue;
      const key = r.category.toLowerCase();
      if (!known.has(key) && !mine.has(key)) mine.set(key, r.category);
    }
    const extra = [...mine.values()].sort((a, b) => a.localeCompare(b));
    const out = base.filter((c) => c !== "Other").concat(extra);
    if (base.includes("Other")) out.push("Other");
    return out;
  }

  const catMenu = $("catMenu");
  let catInput = null;     // the Category box the list is open for
  let catActive = -1;      // highlighted row (keyboard)
  let catShown = [];       // names currently in the list

  function openCatMenu(input, filter) {
    catInput = input;
    const all = allCategories(input.dataset.catType || "expense");
    const f = (filter || "").trim().toLowerCase();
    catShown = f ? all.filter((c) => c.toLowerCase().includes(f)) : all;
    if (!catShown.length) return closeCatMenu();
    const current = input.value.trim().toLowerCase();
    catActive = catShown.findIndex((c) => c.toLowerCase() === current);
    catMenu.innerHTML = catShown.map((c, i) =>
      `<li role="option" id="catOpt${i}" data-i="${i}" class="${i === catActive ? "active" : ""}${c.toLowerCase() === current ? " current" : ""}"
         aria-selected="${c.toLowerCase() === current}">${escapeHtml(c)}</li>`).join("");
    catMenu.hidden = false;
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-controls", "catMenu");
    placeCatMenu();
    const act = catMenu.children[catActive];
    if (act) act.scrollIntoView({ block: "nearest" });
  }

  function closeCatMenu() {
    if (catInput) {
      catInput.setAttribute("aria-expanded", "false");
      catInput.removeAttribute("aria-activedescendant");
    }
    catMenu.hidden = true;
    catInput = null;
    catActive = -1;
  }

  function placeCatMenu() {
    if (!catInput || !document.body.contains(catInput)) return closeCatMenu();
    const r = catInput.getBoundingClientRect();
    catMenu.style.left = (r.left + window.scrollX) + "px";
    catMenu.style.top = (r.bottom + window.scrollY + 4) + "px";
    catMenu.style.width = r.width + "px";
  }

  function highlightCat(i) {
    if (!catShown.length) return;
    catActive = (i + catShown.length) % catShown.length;
    [...catMenu.children].forEach((li, n) => li.classList.toggle("active", n === catActive));
    catMenu.children[catActive].scrollIntoView({ block: "nearest" });
    catInput.setAttribute("aria-activedescendant", "catOpt" + catActive);
  }

  function chooseCat(i) {
    const input = catInput;
    if (!input || !catShown[i]) return;
    input.value = catShown[i];
    closeCatMenu();
    // Tell the edit form the value changed (so it is remembered).
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.focus();
  }

  const isCatInput = (el) => el && el.matches && el.matches("[data-cat-input]");

  document.addEventListener("focusin", (e) => {
    if (isCatInput(e.target)) {
      e.target.setAttribute("role", "combobox");
      e.target.setAttribute("aria-autocomplete", "list");
      e.target.setAttribute("autocomplete", "off");
      openCatMenu(e.target, "");
    }
  });
  // Clicking the box again (after closing the list) opens the full list again.
  document.addEventListener("click", (e) => {
    if (isCatInput(e.target) && catMenu.hidden) openCatMenu(e.target, "");
  });
  // Typing narrows the list; any new name can still be typed.
  document.addEventListener("input", (e) => {
    if (isCatInput(e.target) && e.isTrusted !== false && document.activeElement === e.target) {
      openCatMenu(e.target, e.target.value);
    }
  });
  document.addEventListener("focusout", (e) => {
    if (isCatInput(e.target)) setTimeout(() => { if (document.activeElement !== catInput) closeCatMenu(); }, 0);
  });
  document.addEventListener("keydown", (e) => {
    if (!isCatInput(e.target)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (catMenu.hidden) openCatMenu(e.target, "");
      else highlightCat(catActive + (e.key === "ArrowDown" ? 1 : -1));
    } else if (e.key === "Enter" && !catMenu.hidden && catActive >= 0 &&
               catShown[catActive].toLowerCase() !== e.target.value.trim().toLowerCase()) {
      e.preventDefault(); // pick the highlighted name instead of saving the form
      chooseCat(catActive);
    } else if (e.key === "Escape" && !catMenu.hidden) {
      e.stopImmediatePropagation(); // first Esc closes the list, not the edit form
      closeCatMenu();
    } else if (e.key === "Tab") {
      closeCatMenu();
    }
  }, true);
  // Keep focus in the box while choosing with the mouse or finger.
  catMenu.addEventListener("mousedown", (e) => e.preventDefault());
  catMenu.addEventListener("click", (e) => {
    const li = e.target.closest("li[data-i]");
    if (li) chooseCat(Number(li.dataset.i));
  });
  window.addEventListener("resize", placeCatMenu);
  window.addEventListener("scroll", placeCatMenu, true);

  // ---------- Start ----------

  // Remove the old sign-in setting (it is not data; records and accounts are untouched).
  localStorage.removeItem("moneyTracker.mode");

  $("fDate").value = todayStr();
  setType("expense");
  renderAll();

  // If the page stays open past midnight, refresh "today" when you come back to it.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) renderAll();
  });
})();
