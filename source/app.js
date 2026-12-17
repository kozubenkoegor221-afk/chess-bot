import { Chess } from "chess.js";
import { PUZZLES } from "./puzzles.js";
import { LESSONS } from "./lessons.js";

// ---- Налаштування ----
const APP_NAME = "Шахові задачі"; // можна змінити на ім'я свого бота
const STORAGE_KEY = "chess-trainer-v1";

const tg = window.Telegram && window.Telegram.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
}

function haptic(kind) {
  try {
    if (!tg || !tg.HapticFeedback) return;
    if (kind === "tap") tg.HapticFeedback.impactOccurred("light");
    else tg.HapticFeedback.notificationOccurred(kind);
  } catch (e) {
    /* старі версії Telegram */
  }
}

// ---- Прогрес ----
function loadProgress() {
  try {
    const p = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (p && typeof p === "object") return p;
  } catch (e) {}
  return { index: { m1: 0, m2: 0 }, solved: { m1: 0, m2: 0 }, streak: 0, best: 0 };
}
function saveProgress() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch (e) {}
}
const progress = loadProgress();

// ---- Стан задачі ----
const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const MODE_TITLE = { m1: "Мат в 1 хід", m2: "Мат в 2 ходи" };

let mode = "m1";
let game = null;
let puzzle = null; // { fen, first, reply }
let step = 0; // 0: перший хід гравця, 1: матуючий хід (для m2), 2: розв'язано
let orientation = "w";
let selected = null;
let lastMove = null;
let hintSquare = null;
let clean = true; // без помилок і підказок
let busy = false;
let gen = 0; // номер задачі: старі таймери не чіпають нову задачу

function later(fn, ms) {
  const g = gen;
  setTimeout(() => {
    if (g === gen) fn();
  }, ms);
}

const $ = (id) => document.getElementById(id);

function currentList() {
  return PUZZLES[mode];
}

function loadPuzzle() {
  const list = currentList();
  const i = progress.index[mode] % list.length;
  const raw = list[i];
  puzzle = { fen: raw[0], first: raw[1], reply: raw[2] || null };
  gen += 1;
  $("promo").classList.add("hidden");
  game = new Chess(puzzle.fen);
  orientation = game.turn();
  step = 0;
  selected = null;
  lastMove = null;
  hintSquare = null;
  clean = true;
  busy = false;
  $("puzzle-no").textContent = `Задача ${i + 1} з ${list.length}`;
  setStatus(taskText());
  $("btn-next").classList.add("hidden");
  $("btn-hint").disabled = false;
  $("btn-solution").disabled = false;
  render();
  renderStats();
}

function sideName(color) {
  return color === "w" ? "білих" : "чорних";
}

function taskText() {
  if (mode === "m1") return `Хід ${sideName(game.turn())}. Постав мат за 1 хід.`;
  if (step === 0) return `Хід ${sideName(game.turn())}. Постав мат за 2 ходи.`;
  return "Суперник відповів. Тепер постав мат!";
}

function setStatus(text, kind) {
  const el = $("status");
  el.textContent = text;
  el.className = "status" + (kind ? " " + kind : "");
}

// ---- Малювання дошки ----
function squareName(file, rank) {
  return "abcdefgh"[file] + (rank + 1);
}

function render() {
  const boardEl = $("board");
  boardEl.innerHTML = "";
  const targets = new Set();
  if (selected) {
    for (const m of game.moves({ square: selected, verbose: true })) targets.add(m.to);
  }
  const inCheck = game.inCheck();
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const rank = orientation === "w" ? 7 - row : row;
      const file = orientation === "w" ? col : 7 - col;
      const sq = squareName(file, rank);
      const cell = document.createElement("div");
      cell.className = "sq " + ((file + rank) % 2 === 0 ? "dark" : "light");
      cell.dataset.square = sq;
      if (lastMove && (lastMove.from === sq || lastMove.to === sq)) cell.classList.add("last");
      if (selected === sq) cell.classList.add("selected");
      if (hintSquare === sq) cell.classList.add("hint");
      const piece = game.get(sq);
      if (piece) {
        const span = document.createElement("span");
        span.className = "piece " + (piece.color === "w" ? "white" : "black");
        span.textContent = GLYPH[piece.type] + "\uFE0E";
        cell.appendChild(span);
        if (inCheck && piece.type === "k" && piece.color === game.turn()) cell.classList.add("check");
      }
      if (targets.has(sq)) cell.classList.add(piece ? "target-capture" : "target");
      if (col === 0) {
        const r = document.createElement("span");
        r.className = "coord rank";
        r.textContent = rank + 1;
        cell.appendChild(r);
      }
      if (row === 7) {
        const f = document.createElement("span");
        f.className = "coord file";
        f.textContent = "abcdefgh"[file];
        cell.appendChild(f);
      }
      cell.addEventListener("click", () => onSquare(sq));
      boardEl.appendChild(cell);
    }
  }
}

function renderStats() {
  $("stat-solved").textContent = progress.solved.m1 + progress.solved.m2;
  $("stat-streak").textContent = progress.streak;
  $("stat-best").textContent = progress.best;
}

// ---- Ходи гравця ----
function onSquare(sq) {
  if (busy || step === 2) return;
  const piece = game.get(sq);
  if (selected) {
    const moves = game.moves({ square: selected, verbose: true }).filter((m) => m.to === sq);
    if (moves.length) {
      if (moves.length > 1 || moves[0].promotion) askPromotion(moves);
      else tryMove(moves[0]);
      return;
    }
  }
  if (piece && piece.color === game.turn()) {
    selected = sq;
    haptic("tap");
  } else {
    selected = null;
  }
  render();
}

function askPromotion(moves) {
  const box = $("promo");
  const choices = $("promo-choices");
  choices.innerHTML = "";
  const color = game.turn() === "w" ? "white" : "black";
  for (const t of ["q", "r", "b", "n"]) {
    const m = moves.find((x) => x.promotion === t);
    if (!m) continue;
    const b = document.createElement("button");
    b.className = "promo-btn piece " + color;
    b.textContent = GLYPH[t] + "\uFE0E";
    b.addEventListener("click", () => {
      box.classList.add("hidden");
      tryMove(m);
    });
    choices.appendChild(b);
  }
  box.classList.remove("hidden");
}

function moveUci(m) {
  return m.from + m.to + (m.promotion || "");
}

function tryMove(m) {
  selected = null;
  hintSquare = null;
  let played;
  try {
    played = game.move({ from: m.from, to: m.to, promotion: m.promotion });
  } catch (e) {
    render();
    return;
  }
  lastMove = { from: played.from, to: played.to };
  render();

  const uci = moveUci(played);
  const correct =
    mode === "m1" || step === 1 ? game.isCheckmate() : uci === puzzle.first;

  if (!correct) {
    clean = false;
    haptic("error");
    setStatus("Не той хід. Спробуй ще раз.", "bad");
    busy = true;
    later(() => {
      game.undo();
      lastMove = null;
      busy = false;
      render();
    }, 700);
    return;
  }

  if (mode === "m2" && step === 0) {
    haptic("success");
    setStatus("Добрий хід! Чекай на відповідь суперника…", "good");
    busy = true;
    later(() => {
      const r = puzzle.reply;
      const rm = game.move({ from: r.slice(0, 2), to: r.slice(2, 4), promotion: r[4] });
      lastMove = { from: rm.from, to: rm.to };
      step = 1;
      busy = false;
      setStatus(taskText());
      render();
    }, 650);
    return;
  }

  solved();
}

function solved() {
  step = 2;
  haptic("success");
  progress.solved[mode] += 1;
  if (clean) {
    progress.streak += 1;
    progress.best = Math.max(progress.best, progress.streak);
  } else {
    progress.streak = 0;
  }
  progress.index[mode] += 1;
  saveProgress();
  setStatus(clean ? "Мат! Чудово, з першої спроби 🎉" : "Мат! Задачу розв'язано.", "good");
  $("btn-next").classList.remove("hidden");
  $("btn-hint").disabled = true;
  $("btn-solution").disabled = true;
  renderStats();
}

// ---- Підказка і розв'язок ----
function solutionMove() {
  if (step === 0) return puzzle.first;
  // будь-який мат на другому ході
  for (const m of game.moves({ verbose: true })) {
    game.move(m);
    const mate = game.isCheckmate();
    game.undo();
    if (mate) return moveUci(m);
  }
  return null;
}

function showHint() {
  if (busy || step === 2) return;
  const m = mode === "m1" ? puzzle.first : solutionMove();
  if (!m) return;
  clean = false;
  hintSquare = m.slice(0, 2);
  setStatus("Підказка: ходи фігурою на підсвіченій клітинці.");
  render();
}

function showSolution() {
  if (busy || step === 2) return;
  clean = false;
  progress.streak = 0;
  const m = mode === "m1" ? puzzle.first : solutionMove();
  if (!m) return;
  busy = true;
  hintSquare = null;
  const played = game.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
  lastMove = { from: played.from, to: played.to };
  render();
  if (mode === "m2" && step === 0) {
    later(() => {
      const r = puzzle.reply;
      const rm = game.move({ from: r.slice(0, 2), to: r.slice(2, 4), promotion: r[4] });
      lastMove = { from: rm.from, to: rm.to };
      step = 1;
      render();
      later(() => {
        const m2 = solutionMove();
        const p2 = game.move({ from: m2.slice(0, 2), to: m2.slice(2, 4), promotion: m2[4] });
        lastMove = { from: p2.from, to: p2.to };
        render();
        finishShown();
      }, 800);
    }, 800);
  } else {
    finishShown();
  }
}

function finishShown() {
  busy = false;
  step = 2;
  progress.index[mode] += 1;
  saveProgress();
  setStatus("Ось розв'язок. Спробуй наступну задачу.");
  $("btn-next").classList.remove("hidden");
  $("btn-hint").disabled = true;
  $("btn-solution").disabled = true;
  renderStats();
}

// ---- Уроки ----
function renderLessons() {
  const wrap = $("lessons");
  wrap.innerHTML = "";
  LESSONS.forEach((l) => {
    const d = document.createElement("details");
    d.className = "lesson";
    const s = document.createElement("summary");
    s.textContent = l.title;
    d.appendChild(s);
    for (const p of l.text) {
      const el = document.createElement("p");
      el.textContent = p;
      d.appendChild(el);
    }
    wrap.appendChild(d);
  });
}

// ---- Перемикачі ----
function setTab(tab) {
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tab));
  $("view-puzzles").classList.toggle("hidden", tab !== "puzzles");
  $("view-lessons").classList.toggle("hidden", tab !== "lessons");
  haptic("tap");
}

function setMode(m) {
  mode = m;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b.dataset.mode === m));
  loadPuzzle();
}

function init() {
  document.title = APP_NAME;
  $("app-name").textContent = APP_NAME;
  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => setTab(t.dataset.tab)));
  document.querySelectorAll(".mode").forEach((b) => {
    b.textContent = MODE_TITLE[b.dataset.mode];
    b.addEventListener("click", () => setMode(b.dataset.mode));
  });
  $("btn-hint").addEventListener("click", showHint);
  $("btn-solution").addEventListener("click", showSolution);
  $("btn-next").addEventListener("click", loadPuzzle);
  $("promo").addEventListener("click", (e) => {
    if (e.target.id === "promo") $("promo").classList.add("hidden");
  });
  renderLessons();
  setMode("m1");
}

init();
