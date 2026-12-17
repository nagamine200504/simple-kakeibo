// ============================================================
// app.js — 家計簿の動きの担当
//
// 考え方はポモドーロと同じで、「状態」を持って、状態が変わる
// たびに画面を描き直す（render）。
// 状態 = 記録の一覧（entries）、表示中の月、入力中の種類・
// カテゴリ、編集中の記録。
//
// 記録は localStorage（ブラウザの中の小さな保存場所）に
// JSON という文字の形で保存する。サーバーには送らないので、
// 記録はこのスマホの中だけにある。
// ============================================================

const STORAGE_KEY = "simple-kakeibo-entries-v1";

// カテゴリは支出と収入で分ける。増やしたいときはここに足すだけ。
const CATEGORIES = {
  expense: ["食費", "交通", "日用品", "娯楽", "交際", "その他"],
  income: ["バイト", "仕送り", "その他"],
};

// --- 状態 ---
let entries = loadEntries();       // すべての記録
let viewMonth = monthKey(new Date()); // 表示中の月 "2026-12"
let formType = "expense";          // 入力中の種類
let formCategory = CATEGORIES.expense[0];
let editingId = null;              // 編集中の記録の id（なければ null）

// --- 画面の部品を集める ---
const el = {
  monthLabel: document.getElementById("monthLabel"),
  balanceLabel: document.getElementById("balanceLabel"),
  incomeTotal: document.getElementById("incomeTotal"),
  expenseTotal: document.getElementById("expenseTotal"),
  categoryBreakdown: document.getElementById("categoryBreakdown"),
  formTitle: document.getElementById("formTitle"),
  expenseTypeButton: document.getElementById("expenseTypeButton"),
  incomeTypeButton: document.getElementById("incomeTypeButton"),
  amountInput: document.getElementById("amountInput"),
  dateInput: document.getElementById("dateInput"),
  categoryChips: document.getElementById("categoryChips"),
  memoInput: document.getElementById("memoInput"),
  formError: document.getElementById("formError"),
  submitButton: document.getElementById("submitButton"),
  cancelEditButton: document.getElementById("cancelEditButton"),
  entryList: document.getElementById("entryList"),
  emptyMessage: document.getElementById("emptyMessage"),
};

// ============================================================
// 保存と読み込み
// ============================================================

function loadEntries() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(saved) ? saved : [];
  } catch {
    return []; // 壊れていたら空から始める
  }
}

function saveEntries() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
}

// ============================================================
// 日付と金額の道具
// ============================================================

// Date → "2026-12"（月を表すキー）
function monthKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

// Date → "2026-12-17"（日付入力欄の形）
function dateKey(date) {
  const d = String(date.getDate()).padStart(2, "0");
  return `${monthKey(date)}-${d}`;
}

// "2026-12-17" → "12月17日"
function formatDate(key) {
  const [, month, day] = key.split("-");
  return `${Number(month)}月${Number(day)}日`;
}

// 12345 → "¥12,345"、-12345 → "-¥12,345"
function formatYen(amount) {
  const sign = amount < 0 ? "-" : "";
  return `${sign}¥${Math.abs(amount).toLocaleString("ja-JP")}`;
}

// ============================================================
// 画面を描く
// ============================================================

function render() {
  const [year, month] = viewMonth.split("-");
  el.monthLabel.textContent = `${year}年${Number(month)}月`;

  // 表示中の月の記録だけを取り出す（新しい順）
  const monthEntries = entries
    .filter((entry) => entry.date.startsWith(viewMonth))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);

  const income = sum(monthEntries, "income");
  const expense = sum(monthEntries, "expense");
  el.balanceLabel.textContent = formatYen(income - expense);
  el.incomeTotal.textContent = formatYen(income);
  el.expenseTotal.textContent = formatYen(expense);

  renderBreakdown(monthEntries);
  renderList(monthEntries);
  renderForm();
}

function sum(list, type) {
  return list
    .filter((entry) => entry.type === type)
    .reduce((total, entry) => total + entry.amount, 0);
}

// カテゴリ別の支出を、金額の大きい順にバーで出す
function renderBreakdown(monthEntries) {
  const totals = new Map();
  for (const entry of monthEntries) {
    if (entry.type !== "expense") continue;
    totals.set(entry.category, (totals.get(entry.category) || 0) + entry.amount);
  }

  el.categoryBreakdown.innerHTML = "";
  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const max = sorted.length ? sorted[0][1] : 0;

  for (const [category, total] of sorted) {
    const row = document.createElement("div");
    row.className = "breakdown-row";

    const name = document.createElement("span");
    name.textContent = category;

    const track = document.createElement("div");
    track.className = "breakdown-bar-track";
    const bar = document.createElement("div");
    bar.className = "breakdown-bar";
    bar.style.width = `${max ? Math.round((total / max) * 100) : 0}%`;
    track.appendChild(bar);

    const amount = document.createElement("span");
    amount.className = "breakdown-amount";
    amount.textContent = formatYen(total);

    row.append(name, track, amount);
    el.categoryBreakdown.appendChild(row);
  }
}

function renderList(monthEntries) {
  el.entryList.innerHTML = "";
  el.emptyMessage.hidden = monthEntries.length > 0;

  for (const entry of monthEntries) {
    const item = document.createElement("li");

    // 左側をタップすると、その記録をフォームに読み込んで直せる
    const main = document.createElement("div");
    main.className = "entry-main";
    main.title = "タップで編集";
    const title = document.createElement("div");
    title.className = "entry-title";
    title.textContent = entry.category;
    const sub = document.createElement("div");
    sub.className = "entry-sub";
    sub.textContent = entry.memo
      ? `${formatDate(entry.date)} ・ ${entry.memo}`
      : formatDate(entry.date);
    main.append(title, sub);
    main.addEventListener("click", () => startEdit(entry));

    const amount = document.createElement("span");
    amount.className = `entry-amount ${entry.type === "income" ? "income-text" : "expense-text"}`;
    amount.textContent = `${entry.type === "income" ? "+" : "-"}${formatYen(entry.amount)}`;

    const deleteButton = document.createElement("button");
    deleteButton.className = "delete-button";
    deleteButton.type = "button";
    deleteButton.textContent = "×";
    deleteButton.setAttribute("aria-label", "この記録を削除");
    deleteButton.addEventListener("click", () => {
      if (!confirm("この記録を削除しますか？")) return;
      entries = entries.filter((e) => e.id !== entry.id);
      if (editingId === entry.id) resetForm();
      saveEntries();
      render();
    });

    item.append(main, amount, deleteButton);
    el.entryList.appendChild(item);
  }
}

// フォームの見た目（支出/収入の切り替えとカテゴリのチップ）
function renderForm() {
  const isIncome = formType === "income";
  el.expenseTypeButton.classList.toggle("is-active", !isIncome);
  el.incomeTypeButton.classList.toggle("is-active", isIncome);
  el.incomeTypeButton.classList.toggle("income", isIncome);

  el.categoryChips.innerHTML = "";
  for (const category of CATEGORIES[formType]) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip" + (isIncome ? " income" : "");
    chip.classList.toggle("is-active", category === formCategory);
    chip.textContent = category;
    chip.addEventListener("click", () => {
      formCategory = category;
      renderForm();
    });
    el.categoryChips.appendChild(chip);
  }

  el.formTitle.textContent = editingId ? "記録を直す" : "記録する";
  el.submitButton.textContent = editingId ? "更新する" : "記録する";
  el.cancelEditButton.hidden = !editingId;
}

// ============================================================
// 入力の操作
// ============================================================

function setFormType(type) {
  formType = type;
  formCategory = CATEGORIES[type][0];
  renderForm();
}

el.expenseTypeButton.addEventListener("click", () => setFormType("expense"));
el.incomeTypeButton.addEventListener("click", () => setFormType("income"));

function showError(message) {
  el.formError.textContent = message;
  el.formError.hidden = !message;
}

function resetForm() {
  editingId = null;
  el.amountInput.value = "";
  el.memoInput.value = "";
  el.dateInput.value = dateKey(new Date());
  showError("");
}

function startEdit(entry) {
  editingId = entry.id;
  formType = entry.type;
  formCategory = entry.category;
  el.amountInput.value = entry.amount;
  el.dateInput.value = entry.date;
  el.memoInput.value = entry.memo || "";
  showError("");
  renderForm();
  el.amountInput.focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

el.cancelEditButton.addEventListener("click", () => {
  resetForm();
  renderForm();
});

el.submitButton.addEventListener("click", () => {
  const amount = Math.floor(Number(el.amountInput.value));
  const date = el.dateInput.value;

  if (!amount || amount <= 0) {
    showError("金額を入れてください。");
    return;
  }
  if (!date) {
    showError("日付を入れてください。");
    return;
  }

  if (editingId) {
    const entry = entries.find((e) => e.id === editingId);
    if (entry) {
      Object.assign(entry, {
        type: formType,
        amount,
        date,
        category: formCategory,
        memo: el.memoInput.value.trim(),
      });
    }
  } else {
    entries.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type: formType,
      amount,
      date,
      category: formCategory,
      memo: el.memoInput.value.trim(),
      createdAt: Date.now(),
    });
  }

  saveEntries();
  // 記録した日付の月に表示を合わせる（過去の日付で入れたとき用）
  viewMonth = date.slice(0, 7);
  resetForm();
  render();
});

// 月の切り替え
function moveMonth(diff) {
  const [year, month] = viewMonth.split("-").map(Number);
  viewMonth = monthKey(new Date(year, month - 1 + diff, 1));
  render();
}

document.getElementById("prevMonthButton").addEventListener("click", () => moveMonth(-1));
document.getElementById("nextMonthButton").addEventListener("click", () => moveMonth(1));

// ============================================================
// CSV 保存（控え用。Excel でも開ける形）
// ============================================================

document.getElementById("exportButton").addEventListener("click", () => {
  if (!entries.length) {
    alert("まだ記録がありません。");
    return;
  }
  const escape = (value) => `"${String(value).replaceAll('"', '""')}"`;
  const rows = [["日付", "種類", "カテゴリ", "金額", "メモ"]];
  for (const entry of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
    rows.push([
      entry.date,
      entry.type === "income" ? "収入" : "支出",
      entry.category,
      entry.amount,
      entry.memo || "",
    ]);
  }
  // 先頭の \uFEFF は Excel が日本語を正しく読むための目印
  const csv = "\uFEFF" + rows.map((row) => row.map(escape).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `kakeibo-${dateKey(new Date())}.csv`;
  link.click();
  URL.revokeObjectURL(url);
});

// ============================================================
// 起動
// ============================================================

resetForm();
render();

// Service Worker を登録すると、オフラインでも開けるようになる
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("service-worker.js");
}
