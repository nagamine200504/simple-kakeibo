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
  income: ["バイト", "仕送り", "返金", "その他"],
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
  categoryChart: document.getElementById("categoryChart"),
  dailyChart: document.getElementById("dailyChart"),
  trendChart: document.getElementById("trendChart"),
  effectiveRow: document.getElementById("effectiveRow"),
  effectiveExpense: document.getElementById("effectiveExpense"),
  pendingRow: document.getElementById("pendingRow"),
  pendingTotal: document.getElementById("pendingTotal"),
  formTitle: document.getElementById("formTitle"),
  expenseTypeButton: document.getElementById("expenseTypeButton"),
  incomeTypeButton: document.getElementById("incomeTypeButton"),
  amountInput: document.getElementById("amountInput"),
  dateInput: document.getElementById("dateInput"),
  categoryChips: document.getElementById("categoryChips"),
  memoInput: document.getElementById("memoInput"),
  reimbursableField: document.getElementById("reimbursableField"),
  reimbursableInput: document.getElementById("reimbursableInput"),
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

  // 実質支出 = その月の支出から、返ってくる分（返金待ち＋回収済み）を引いた
  // 「結局自分が負担した分」。目印のある記録がある月だけ表示する
  const reimbursableMonth = monthEntries
    .filter((entry) => entry.type === "expense" && entry.reimbursable)
    .reduce((total, entry) => total + entry.amount, 0);
  el.effectiveRow.hidden = reimbursableMonth === 0;
  if (reimbursableMonth) {
    el.effectiveExpense.textContent = formatYen(expense - reimbursableMonth);
  }

  // 返金待ちは翌月に返ってくることもあるので、月ではなく全期間で数える
  const pending = entries.filter(
    (entry) => entry.type === "expense" && entry.reimbursable && !entry.reimbursed
  );
  el.pendingRow.hidden = pending.length === 0;
  if (pending.length) {
    const total = pending.reduce((sum, entry) => sum + entry.amount, 0);
    el.pendingTotal.textContent = `${formatYen(total)}（${pending.length}件）`;
  }

  renderGraphs(monthEntries);
  renderList(monthEntries);
  renderForm();
}

function sum(list, type) {
  return list
    .filter((entry) => entry.type === type)
    .reduce((total, entry) => total + entry.amount, 0);
}

// ============================================================
// グラフ（ライブラリなしで SVG と CSS だけで描く）
// ============================================================

// カテゴリごとの色（落ち着いた色で統一）
const CATEGORY_COLORS = {
  "食費": "#7a8b99",
  "交通": "#7d9b8a",
  "日用品": "#a89a7d",
  "娯楽": "#9a7d8b",
  "交際": "#7d8ba8",
  "その他": "#b0b5b2",
};
const FALLBACK_COLORS = ["#8ba3a8", "#a8a37d", "#8b7da8", "#a87d7d"];

function renderGraphs(monthEntries) {
  renderCategoryChart(monthEntries);
  renderDailyChart(monthEntries);
  renderTrendChart();
}

// カテゴリ別の円グラフ（ドーナツ型）
// 円周を割合で区切って、色の違う弧を並べる
function renderCategoryChart(monthEntries) {
  const totals = new Map();
  for (const entry of monthEntries) {
    if (entry.type !== "expense") continue;
    totals.set(entry.category, (totals.get(entry.category) || 0) + entry.amount);
  }
  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((sum, [, amount]) => sum + amount, 0);

  el.categoryChart.innerHTML = "";
  if (!total) {
    el.categoryChart.innerHTML = '<p class="empty-message">この月の支出はまだありません。</p>';
    return;
  }

  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  let fallbackIndex = 0;
  const segments = [];
  const legendRows = [];

  for (const [category, amount] of sorted) {
    const color = CATEGORY_COLORS[category] || FALLBACK_COLORS[fallbackIndex++ % FALLBACK_COLORS.length];
    const length = (amount / total) * circumference;
    segments.push(
      `<circle cx="90" cy="90" r="${radius}" fill="none" stroke="${color}" stroke-width="28" ` +
      `stroke-dasharray="${length} ${circumference - length}" stroke-dashoffset="${-offset}" ` +
      `transform="rotate(-90 90 90)"></circle>`
    );
    offset += length;

    const row = document.createElement("div");
    row.className = "donut-legend-row";
    const dot = document.createElement("span");
    dot.className = "legend-dot";
    dot.style.background = color;
    const name = document.createElement("span");
    name.className = "donut-legend-name";
    name.textContent = category;
    const value = document.createElement("span");
    value.className = "donut-legend-amount";
    value.textContent = `${formatYen(amount)}（${Math.round((amount / total) * 100)}%）`;
    row.append(dot, name, value);
    legendRows.push(row);
  }

  const wrap = document.createElement("div");
  wrap.className = "donut-wrap";
  const donut = document.createElement("div");
  donut.className = "donut";
  donut.innerHTML =
    `<svg viewBox="0 0 180 180" role="img" aria-label="カテゴリ別の支出の円グラフ">${segments.join("")}</svg>` +
    `<div class="donut-center">支出合計<strong>${formatYen(total)}</strong></div>`;
  const legend = document.createElement("div");
  legend.className = "donut-legend";
  legend.append(...legendRows);
  wrap.append(donut, legend);
  el.categoryChart.appendChild(wrap);
}

// 日別支出の棒グラフ
// 棒の下が実質支出、上が返ってくる分（積み上げ）
function renderDailyChart(monthEntries) {
  const [year, month] = viewMonth.split("-").map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const daily = Array.from({ length: daysInMonth }, () => ({ effective: 0, reimbursable: 0 }));

  for (const entry of monthEntries) {
    if (entry.type !== "expense") continue;
    const day = Number(entry.date.slice(8, 10));
    if (entry.reimbursable) daily[day - 1].reimbursable += entry.amount;
    else daily[day - 1].effective += entry.amount;
  }
  const max = Math.max(...daily.map((d) => d.effective + d.reimbursable), 0);

  el.dailyChart.innerHTML = "";
  if (!max) {
    el.dailyChart.innerHTML = '<p class="empty-message">この月の支出はまだありません。</p>';
    return;
  }

  const chart = document.createElement("div");
  chart.className = "daily-chart";
  const labels = document.createElement("div");
  labels.className = "daily-labels";

  daily.forEach((day, index) => {
    const total = day.effective + day.reimbursable;
    const column = document.createElement("div");
    column.className = "daily-day";
    column.title = `${month}月${index + 1}日 ${formatYen(total)}`;
    const bar = document.createElement("div");
    bar.className = "daily-bar";
    bar.style.height = `${Math.max((total / max) * 100, total ? 3 : 0)}%`;
    if (day.effective) {
      const segment = document.createElement("div");
      segment.className = "segment-effective";
      segment.style.height = `${(day.effective / total) * 100}%`;
      bar.appendChild(segment);
    }
    if (day.reimbursable) {
      const segment = document.createElement("div");
      segment.className = "segment-reimbursable";
      segment.style.height = `${(day.reimbursable / total) * 100}%`;
      bar.appendChild(segment);
    }
    column.appendChild(bar);
    chart.appendChild(column);

    const label = document.createElement("span");
    // 日付の数字は 1, 5, 10, 15, 20, 25, 30 日だけ出す（混まないように）
    label.textContent = [1, 5, 10, 15, 20, 25, 30].includes(index + 1) ? index + 1 : "";
    labels.appendChild(label);
  });

  el.dailyChart.append(chart, labels);
}

// 直近6か月の推移（収入・支出・実質支出の折れ線）
function renderTrendChart() {
  const [year, month] = viewMonth.split("-").map(Number);
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const key = monthKey(new Date(year, month - 1 - i, 1));
    const monthEntries = entries.filter((entry) => entry.date.startsWith(key));
    const expense = sum(monthEntries, "expense");
    const reimbursable = monthEntries
      .filter((entry) => entry.type === "expense" && entry.reimbursable)
      .reduce((total, entry) => total + entry.amount, 0);
    months.push({
      label: `${Number(key.slice(5, 7))}月`,
      income: sum(monthEntries, "income"),
      expense,
      effective: expense - reimbursable,
    });
  }

  const max = Math.max(...months.flatMap((m) => [m.income, m.expense, m.effective]), 0);
  el.trendChart.innerHTML = "";
  if (!max) {
    el.trendChart.innerHTML = '<p class="empty-message">まだ記録がありません。</p>';
    return;
  }

  // SVG の座標: 横 320 × 縦 170、グラフ部分は上下左右に余白を取る
  const width = 320, height = 170;
  const left = 8, right = width - 8, top = 12, bottom = height - 24;
  const x = (index) => left + (index / (months.length - 1)) * (right - left);
  const y = (value) => bottom - (value / max) * (bottom - top);

  const line = (keyName, color, dashed = false) => {
    const points = months.map((m, i) => `${x(i)},${y(m[keyName])}`).join(" ");
    const dots = months
      .map((m, i) => `<circle cx="${x(i)}" cy="${y(m[keyName])}" r="3.5" fill="${color}"><title>${m.label} ${formatYen(m[keyName])}</title></circle>`)
      .join("");
    const dash = dashed ? ' stroke-dasharray="6 4"' : "";
    return `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"${dash}></polyline>${dots}`;
  };

  const grid = [0, 0.5, 1]
    .map((ratio) => `<line class="grid-line" x1="${left}" x2="${right}" y1="${y(max * ratio)}" y2="${y(max * ratio)}"></line>`)
    .join("");
  const labels = months
    .map((m, i) => `<text x="${x(i)}" y="${height - 6}" text-anchor="middle">${m.label}</text>`)
    .join("");

  el.trendChart.innerHTML =
    `<svg class="trend-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="直近6か月の収入・支出・実質支出の推移">` +
    grid +
    line("income", "#7d9b8a") +
    line("expense", "#7a8b99") +
    line("effective", "#5f7484", true) +
    labels +
    `</svg>`;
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
    const categoryName = document.createElement("span");
    categoryName.textContent = entry.category;
    title.appendChild(categoryName);
    // 後で返ってくるものには目印バッジを付ける
    if (entry.reimbursable) {
      const badge = document.createElement("span");
      badge.className = "badge" + (entry.reimbursed ? " done" : "");
      badge.textContent = entry.reimbursed ? "回収済み" : "返金待ち";
      title.appendChild(badge);
    }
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
      deleteEntryFromCloud(entry.id);
      if (editingId === entry.id) resetForm();
      saveEntries();
      render();
    });

    item.append(main, amount);

    // 返金待ちの記録には「返ってきた」ボタンを出す（押すと回収済みになる）
    if (entry.reimbursable) {
      const settleButton = document.createElement("button");
      settleButton.className = "settle-button" + (entry.reimbursed ? " done" : "");
      settleButton.type = "button";
      settleButton.textContent = entry.reimbursed ? "戻す" : "返ってきた";
      settleButton.addEventListener("click", () => {
        entry.reimbursed = !entry.reimbursed;
        saveEntries();
        upsertEntryToCloud(entry);
        render();
      });
      item.appendChild(settleButton);
    }

    item.appendChild(deleteButton);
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

  // 「後で返ってくる」は支出のときだけ出す
  el.reimbursableField.hidden = isIncome;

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
  el.reimbursableInput.checked = false;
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
  el.reimbursableInput.checked = Boolean(entry.reimbursable);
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

  // 目印は支出のときだけ。回収済みの状態は編集しても保つ
  const reimbursable = formType === "expense" && el.reimbursableInput.checked;

  let savedEntry = null;
  if (editingId) {
    const entry = entries.find((e) => e.id === editingId);
    if (entry) {
      Object.assign(entry, {
        type: formType,
        amount,
        date,
        category: formCategory,
        memo: el.memoInput.value.trim(),
        reimbursable,
        reimbursed: reimbursable ? Boolean(entry.reimbursed) : false,
      });
      savedEntry = entry;
    }
  } else {
    savedEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type: formType,
      amount,
      date,
      category: formCategory,
      memo: el.memoInput.value.trim(),
      reimbursable,
      reimbursed: false,
      createdAt: Date.now(),
    };
    entries.push(savedEntry);
  }

  saveEntries();
  if (savedEntry) upsertEntryToCloud(savedEntry);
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
  const rows = [["日付", "種類", "カテゴリ", "金額", "メモ", "後で返ってくる", "回収済み"]];
  for (const entry of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
    rows.push([
      entry.date,
      entry.type === "income" ? "収入" : "支出",
      entry.category,
      entry.amount,
      entry.memo || "",
      entry.reimbursable ? "はい" : "",
      entry.reimbursed ? "はい" : "",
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
// CSV 読み込み（控えから戻す用）
// 「CSV保存」で作ったファイルを読み込む。同じ記録が既にある
// 場合は重複として飛ばすので、同じファイルを2回読んでも
// 記録が2倍にはならない。
// ============================================================

// CSVの文字を、行ごとの配列に分ける。
// メモの中にカンマや改行があっても、"..." で囲まれていれば
// 区切りと間違えないように、1文字ずつ読んでいく。
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"'; // "" は「"」1文字の意味
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

const importFileInput = document.getElementById("importFileInput");
document.getElementById("importButton").addEventListener("click", () => {
  importFileInput.click();
});

importFileInput.addEventListener("change", async () => {
  const file = importFileInput.files[0];
  importFileInput.value = ""; // 同じファイルをもう一度選べるようにする
  if (!file) return;

  // 先頭の \uFEFF（Excel用の目印）があれば取り除く
  const text = (await file.text()).replace(/^\uFEFF/, "");
  const rows = parseCsv(text);
  if (!rows.length) {
    alert("CSVの中身が空でした。");
    return;
  }

  // 1行目は見出し。列の名前から位置を調べるので、列の順番が
  // 変わっていても読める
  const header = rows[0].map((name) => name.trim());
  const column = (name) => header.indexOf(name);
  const dateCol = column("日付");
  const typeCol = column("種類");
  const amountCol = column("金額");
  if (dateCol < 0 || typeCol < 0 || amountCol < 0) {
    alert("このCSVは読み込めませんでした。「CSV保存」で作ったファイルを選んでください。");
    return;
  }
  const categoryCol = column("カテゴリ");
  const memoCol = column("メモ");
  const reimbursableCol = column("後で返ってくる");
  const reimbursedCol = column("回収済み");
  const isYes = (value) => ["はい", "true", "1", "○"].includes((value || "").trim());

  // 既にある記録の数え上げ（重複チェック用）。
  // 同じ内容の記録が本当に2件ある場合も壊さないよう、件数で比べる
  const keyOf = (e) =>
    [e.date, e.type, e.category, e.amount, e.memo || "", e.reimbursable ? 1 : 0, e.reimbursed ? 1 : 0].join("|");
  const existingCounts = new Map();
  for (const entry of entries) {
    existingCounts.set(keyOf(entry), (existingCounts.get(keyOf(entry)) || 0) + 1);
  }

  const toAdd = [];
  let skippedDuplicates = 0;
  let skippedInvalid = 0;

  for (const row of rows.slice(1)) {
    const date = (row[dateCol] || "").trim();
    const typeText = (row[typeCol] || "").trim();
    const type = typeText === "収入" || typeText === "income" ? "income"
      : typeText === "支出" || typeText === "expense" ? "expense" : null;
    const amount = Math.floor(Number((row[amountCol] || "").replace(/[¥,\s]/g, "")));

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !type || !amount || amount <= 0) {
      skippedInvalid++;
      continue;
    }

    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      amount,
      date,
      category: (categoryCol >= 0 && row[categoryCol]?.trim()) || "その他",
      memo: memoCol >= 0 ? (row[memoCol] || "").trim() : "",
      reimbursable: type === "expense" && reimbursableCol >= 0 && isYes(row[reimbursableCol]),
      reimbursed: false,
      createdAt: Date.now(),
    };
    entry.reimbursed = entry.reimbursable && reimbursedCol >= 0 && isYes(row[reimbursedCol]);

    const key = keyOf(entry);
    if (existingCounts.get(key) > 0) {
      existingCounts.set(key, existingCounts.get(key) - 1);
      skippedDuplicates++;
      continue;
    }
    toAdd.push(entry);
  }

  if (!toAdd.length) {
    alert(
      `追加できる記録がありませんでした。` +
      (skippedDuplicates ? `（重複 ${skippedDuplicates}件を飛ばしました）` : "") +
      (skippedInvalid ? `（読めない行 ${skippedInvalid}件）` : "")
    );
    return;
  }

  const message =
    `${toAdd.length}件の記録を追加しますか？` +
    (skippedDuplicates ? `\n重複 ${skippedDuplicates}件は飛ばします。` : "") +
    (skippedInvalid ? `\n読めない行 ${skippedInvalid}件は飛ばします。` : "");
  if (!confirm(message)) return;

  entries.push(...toAdd);
  saveEntries();
  for (const entry of toAdd) upsertEntryToCloud(entry);
  // 追加した一番新しい記録の月に表示を合わせる
  viewMonth = toAdd.map((entry) => entry.date).sort().at(-1).slice(0, 7);
  render();
  alert(`${toAdd.length}件の記録を追加しました。`);
});

// ============================================================
// 端末間の同期（Firebase）
//
// 仕組み:
// - ログインすると、クラウド（Firestore）の自分の記録を
//   リアルタイムで受け取る（onSnapshot）
// - この端末にだけある記録（ログイン前に付けたもの）は
//   初回に自動でアップロードする
// - 記録・編集・削除のたびにクラウドへも送る
// - ログインしていない間は今までどおり端末内だけで動く
//
// 「同期済みID」は、クラウドにあると分かっている記録のID一覧。
// 別の端末で削除された記録を、古い端末が復活させないための目印。
// ============================================================

const SYNCED_IDS_KEY = "simple-kakeibo-synced-ids-v1";
let currentUser = null;
let firestoreDb = null;
let unsubscribeSnapshot = null;
let syncedIds = new Set();
try {
  syncedIds = new Set(JSON.parse(localStorage.getItem(SYNCED_IDS_KEY) || "[]"));
} catch {
  syncedIds = new Set();
}

const syncEl = {
  status: document.getElementById("syncStatus"),
  loginForm: document.getElementById("syncLoginForm"),
  emailInput: document.getElementById("syncEmailInput"),
  passwordInput: document.getElementById("syncPasswordInput"),
  error: document.getElementById("syncError"),
  userInfo: document.getElementById("syncUserInfo"),
  userEmail: document.getElementById("syncUserEmail"),
};

function saveSyncedIds() {
  localStorage.setItem(SYNCED_IDS_KEY, JSON.stringify([...syncedIds]));
}

function entriesCollection() {
  return firestoreDb.collection("users").doc(currentUser.uid).collection("entries");
}

// 記録1件をクラウドへ送る（ログイン中だけ）
function upsertEntryToCloud(entry) {
  if (!currentUser || !firestoreDb) return;
  syncedIds.add(entry.id);
  saveSyncedIds();
  entriesCollection()
    .doc(entry.id)
    .set({ ...entry, updatedAt: Date.now() })
    .catch(() => setSyncStatus("同期に失敗しました。通信を確認してください。"));
}

function deleteEntryFromCloud(id) {
  syncedIds.delete(id);
  saveSyncedIds();
  if (!currentUser || !firestoreDb) return;
  entriesCollection()
    .doc(id)
    .delete()
    .catch(() => setSyncStatus("同期に失敗しました。通信を確認してください。"));
}

function setSyncStatus(message) {
  syncEl.status.textContent = message;
}

function showSyncError(message) {
  syncEl.error.textContent = message;
  syncEl.error.hidden = !message;
}

// Firebase のエラーコードを分かりやすい日本語にする
function syncErrorMessage(error) {
  const messages = {
    "auth/invalid-email": "メールアドレスの形が正しくありません。",
    "auth/weak-password": "パスワードは6文字以上にしてください。",
    "auth/email-already-in-use": "このメールアドレスは登録済みです。「ログイン」を押してください。",
    "auth/invalid-credential": "メールアドレスかパスワードが違います。",
    "auth/user-not-found": "このメールアドレスは未登録です。「新規登録」を押してください。",
    "auth/wrong-password": "パスワードが違います。",
    "auth/network-request-failed": "通信に失敗しました。ネット接続を確認してください。",
  };
  return messages[error.code] || `失敗しました（${error.code || error.message}）`;
}

function initSync() {
  if (!window.FIREBASE_CONFIG || !window.firebase) {
    setSyncStatus("同期はまだ設定されていません。記録はこの端末だけに保存されます。");
    syncEl.loginForm.hidden = true;
    return;
  }

  try {
    firebase.initializeApp(window.FIREBASE_CONFIG);
    firestoreDb = firebase.firestore();
  } catch {
    setSyncStatus("同期の初期化に失敗しました。アプリを開き直してみてください。");
    return;
  }
  // オフラインでも記録できて、つながったときに送れるようにする
  firestoreDb.enablePersistence().catch(() => {});

  // ログイン状態の確認が長引いたら、その旨を表示する
  const authTimeout = setTimeout(() => {
    if (syncEl.status.textContent === "同期の状態を確認中…") {
      setSyncStatus("同期の確認に時間がかかっています。通信を確認して、アプリを開き直してみてください。");
    }
  }, 10000);

  firebase.auth().onAuthStateChanged((user) => {
    clearTimeout(authTimeout);
    currentUser = user;
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }

    if (!user) {
      syncEl.loginForm.hidden = false;
      syncEl.userInfo.hidden = true;
      setSyncStatus("ログインすると、ほかの端末と自動で同期されます。今はこの端末だけに保存されています。");
      return;
    }

    syncEl.loginForm.hidden = true;
    syncEl.userInfo.hidden = false;
    syncEl.userEmail.textContent = user.email;
    setSyncStatus("同期中…");

    unsubscribeSnapshot = entriesCollection().onSnapshot(
      (snapshot) => {
        const cloudEntries = snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
        const cloudIds = new Set(cloudEntries.map((entry) => entry.id));

        // この端末にだけある記録（ログイン前に付けたもの）はアップロードする。
        // 同期済みIDに入っているのにクラウドにないものは、
        // 別の端末で削除されたものなので復活させない
        const localOnly = entries.filter(
          (entry) => !cloudIds.has(entry.id) && !syncedIds.has(entry.id)
        );
        for (const entry of localOnly) upsertEntryToCloud(entry);

        entries = [...cloudEntries, ...localOnly];
        syncedIds = new Set([...cloudIds, ...localOnly.map((entry) => entry.id)]);
        saveSyncedIds();
        saveEntries();
        render();
        setSyncStatus("同期済み。ほかの端末でも同じ記録が見えます。");
      },
      () => setSyncStatus("同期に失敗しました。通信を確認してください。")
    );
  });

  const signIn = async (register) => {
    showSyncError("");
    const email = syncEl.emailInput.value.trim();
    const password = syncEl.passwordInput.value;
    if (!email || !password) {
      showSyncError("メールアドレスとパスワードを入れてください。");
      return;
    }
    try {
      if (register) {
        await firebase.auth().createUserWithEmailAndPassword(email, password);
      } else {
        await firebase.auth().signInWithEmailAndPassword(email, password);
      }
      syncEl.passwordInput.value = "";
    } catch (error) {
      showSyncError(syncErrorMessage(error));
    }
  };

  document.getElementById("loginButton").addEventListener("click", () => signIn(false));
  document.getElementById("registerButton").addEventListener("click", () => signIn(true));
  document.getElementById("logoutButton").addEventListener("click", () => {
    firebase.auth().signOut();
  });
}

// ============================================================
// 起動
// ============================================================

resetForm();
render();
initSync();

// Service Worker を登録すると、オフラインでも開けるようになる
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("service-worker.js");
}
