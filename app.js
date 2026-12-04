'use strict';
/* Puzzle Trainer — Lichess puzzles (CC0) + puzzles from your own games. Rated / Practice / My Games / Stats. */
const $ = id => document.getElementById(id);

// ------------------------------------------------------------------ data
const CATS = [
  { key: 'brilliant', ic: '!!' },
  { key: 'mate1', ic: '♚' }, { key: 'mate2', ic: '♛' }, { key: 'mate3', ic: '♜' }, { key: 'hanging', ic: '🎯' },
  { key: 'fork', ic: '♞' }, { key: 'pin', ic: '📌' }, { key: 'endgame', ic: '♙' }, { key: 'mixed', ic: '🎲' },
];
const DIFFS = [{ lo: 0, hi: 900 }, { lo: 900, hi: 1300 }, { lo: 1300, hi: 1700 }, { lo: 1700, hi: 2100 }, { lo: 2100, hi: 9999 }];
const TOPIC_EN = {
  mateIn1: 'Mate in 1', mateIn2: 'Mate in 2', mateIn3: 'Mate in 3', mateIn4: 'Mate in 4', mateIn5: 'Mate in 5',
  hangingPiece: 'Hanging piece', fork: 'Fork', pin: 'Pin', skewer: 'Skewer', discoveredAttack: 'Discovered attack',
  backRankMate: 'Back-rank mate', smotheredMate: 'Smothered mate', promotion: 'Promotion', deflection: 'Deflection',
  attraction: 'Attraction', sacrifice: 'Sacrifice', trappedPiece: 'Trapped piece', doubleCheck: 'Double check',
  zugzwang: 'Zugzwang', rookEndgame: 'Rook endgame', pawnEndgame: 'Pawn endgame', queenEndgame: 'Queen endgame',
  knightEndgame: 'Knight endgame', bishopEndgame: 'Bishop endgame', advancedPawn: 'Advanced pawn',
  quietMove: 'Quiet move', defensiveMove: 'Defensive move', intermezzo: 'In-between move', clearance: 'Clearance',
  capturingDefender: 'Remove the defender', xRayAttack: 'X-ray', interference: 'Interference', enPassant: 'En passant',
  discoveredCheck: 'Discovered check', exposedKing: 'Exposed king', kingsideAttack: 'Kingside attack',
  Checkmate: 'Checkmate', Endgame: 'Endgame', Tactic: 'Tactic',
};
const TOPIC_ORDER = Object.keys(TOPIC_EN).slice(0, -3);
const tn = k => (LANG === 'ar' ? TOPIC_AR[k] : TOPIC_EN[k]) || k;
function topicOf(themes) {
  const th = themes.split(' ');
  const hits = TOPIC_ORDER.filter(k => th.includes(k));
  if (!hits.length) return tn(th.includes('mate') ? 'Checkmate' : th.includes('endgame') ? 'Endgame' : 'Tactic');
  return hits.slice(0, 2).map(tn).join(' · ');
}

const POOL = (() => { const m = new Map(); for (const k in PUZZLES) for (const p of PUZZLES[k]) if (!m.has(p[0])) m.set(p[0], p); return [...m.values()]; })();
const catOfId = {};
for (const k in PUZZLES) for (const p of PUZZLES[k]) if (!catOfId[p[0]] || catOfId[p[0]] === 'mixed') catOfId[p[0]] = k;

// ------------------------------------------------------------------ save
const KEY = 'puzzleTrainer.v1';
const fresh = () => ({ rating: 800, games: 0, streak: 0, best: 0, peak: 800, hist: [], rHist: [800], seen: {}, prog: {}, diff: 0, sound: true });
let S;
try { S = Object.assign(fresh(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { S = fresh(); }
const save = () => localStorage.setItem(KEY, JSON.stringify(S));

// ------------------------------------------------------------------ sound
let AC;
function beep(kind) {
  if (!S.sound) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const o = AC.createOscillator(), g = AC.createGain(), tm = AC.currentTime;
    if (kind === 'brill' || kind === 'win') {
      const notes = kind === 'brill' ? [523, 659, 784, 1047, 1319] : [659, 880, 1175];
      notes.forEach((hz, i) => {
        const o2 = AC.createOscillator(), g2 = AC.createGain(), st = tm + i * .075;
        o2.type = 'sine'; o2.frequency.setValueAtTime(hz, st);
        g2.gain.setValueAtTime(0, st); g2.gain.linearRampToValueAtTime(.14, st + .015); g2.gain.exponentialRampToValueAtTime(.001, st + .45);
        o2.connect(g2).connect(AC.destination); o2.start(st); o2.stop(st + .5);
      });
      return;
    }
    const f = { move: [420, .05], cap: [260, .07], ok: [660, .12], bad: [180, .18] }[kind] || [400, .05];
    o.type = kind === 'ok' ? 'sine' : 'triangle';
    o.frequency.setValueAtTime(f[0], tm);
    if (kind === 'ok') o.frequency.exponentialRampToValueAtTime(990, tm + .1);
    g.gain.setValueAtTime(.18, tm); g.gain.exponentialRampToValueAtTime(.001, tm + f[1] + .06);
    o.connect(g).connect(AC.destination); o.start(tm); o.stop(tm + f[1] + .08);
  } catch {}
}

// ------------------------------------------------------------------ board
const boardEl = $('board');
const game = new Chess();
let orient = 'w', sel = null, legalTargets = [], marks = {}, lastMove = null, inputOn = false;

function pieceSVG(color, type) {
  return `<svg class="pc ${color === 'w' ? 'pw' : 'pb'}" viewBox="0 0 45 45"><g fill="url(#g${color})" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${PIECE_PATHS[type]}</g></svg>`;
}
const FILES = 'abcdefgh';
function sqXY(sq) { const f = FILES.indexOf(sq[0]), r = +sq[1] - 1; return orient === 'w' ? [f, 7 - r] : [7 - f, r]; }
function xyToSq(x, y) { return orient === 'w' ? FILES[x] + (8 - y) : FILES[7 - x] + (y + 1); }
function kingSq(c) { return game.SQUARES.find(s => { const p = game.get(s); return p && p.type === 'k' && p.color === c; }); }

function render() {
  let h = '';
  const checkSq = game.in_check() ? kingSq(game.turn()) : null;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const sq = xyToSq(x, y), dark = (FILES.indexOf(sq[0]) + +sq[1]) % 2 === 0;
    let cls = 'sq ' + (dark ? 'd' : 'l');
    if (lastMove && (sq === lastMove[0] || sq === lastMove[1])) cls += ' last';
    if (sq === sel) cls += ' sel';
    if (marks[sq]) cls += ' ' + marks[sq];
    if (sq === checkSq) cls += ' check';
    let inner = '';
    if (y === 7) inner += `<span class="coord f">${sq[0]}</span>`;
    if (x === 0) inner += `<span class="coord r">${sq[1]}</span>`;
    if (legalTargets.includes(sq)) inner += `<span class="mv ${game.get(sq) ? 'cap' : ''}"></span>`;
    h += `<div class="${cls}" style="left:${x * 12.5}%;top:${y * 12.5}%">${inner}</div>`;
  }
  for (const sq of game.SQUARES) {
    const p = game.get(sq); if (!p) continue;
    const [x, y] = sqXY(sq);
    h += pieceSVG(p.color, p.type).replace('<svg ', `<svg data-sq="${sq}" style="left:${x * 12.5}%;top:${y * 12.5}%" `);
  }
  boardEl.innerHTML = h;
}
function animate(from, to) {
  return new Promise(res => {
    const el = boardEl.querySelector(`svg[data-sq="${from}"]`);
    if (!el) return res();
    const [x1, y1] = sqXY(from), [x2, y2] = sqXY(to);
    el.style.zIndex = 8;
    el.style.transform = `translate(${(x2 - x1) * 100}%,${(y2 - y1) * 100}%)`;
    setTimeout(res, 230);
  });
}
async function playUci(uci, anim = true) {
  const from = uci.slice(0, 2), to = uci.slice(2, 4), promo = uci[4];
  if (anim) await animate(from, to);
  const m = game.move({ from, to, promotion: promo || 'q' });
  lastMove = [from, to];
  beep(m && m.captured ? 'cap' : 'move');
  render();
  return m;
}

// ------------------------------------------------------------------ effects
const VALS = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const fxEl = $('fx');
function clearFx() { fxEl.innerHTML = ''; boardEl.classList.remove('win', 'brilliant', 'shake'); }
function badgeAt(sq, cls, txt) {
  fxEl.querySelectorAll('.badge').forEach(b => b.remove());
  const [x, y] = sqXY(sq);
  fxEl.insertAdjacentHTML('beforeend', `<div class="badge ${cls}" style="left:${x * 12.5}%;top:${y * 12.5}%"><i>${txt}</i></div>`);
}
function banner(cls, title, sub) {
  fxEl.querySelectorAll('.banner').forEach(b => b.remove());
  fxEl.insertAdjacentHTML('beforeend', `<div class="banner ${cls}">${title}${sub ? `<small>${sub}</small>` : ''}</div>`);
  setTimeout(() => fxEl.querySelectorAll('.banner').forEach(b => b.remove()), 1600);
}
function shake() { boardEl.classList.remove('shake'); void boardEl.offsetWidth; boardEl.classList.add('shake'); }
function toast(msg, cls = '') {
  const el = document.createElement('div'); el.className = 'toast ' + cls; el.textContent = msg;
  $('toasts').appendChild(el); setTimeout(() => el.remove(), 3200);
}
// confetti
const cv = $('confetti'), cx = cv.getContext('2d');
let parts = [], cfRun = false;
function confetti(x, y, colors, n = 90, power = 1) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (4 + Math.random() * 9) * power;
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 6 * power, r: 3 + Math.random() * 5, c: colors[i % colors.length],
      rot: Math.random() * 6, vr: (Math.random() - .5) * .4, life: 0, max: 70 + Math.random() * 50, sq: Math.random() < .5 });
  }
  if (!cfRun) { cfRun = true; requestAnimationFrame(cfTick); }
}
function cfTick() {
  const d = devicePixelRatio;
  cx.clearRect(0, 0, cv.width, cv.height);
  parts = parts.filter(p => p.life < p.max);
  for (const p of parts) {
    p.life++; p.vy += .32; p.vx *= .985; p.vy *= .985; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
    cx.save(); cx.globalAlpha = Math.max(0, 1 - p.life / p.max); cx.translate(p.x * d, p.y * d); cx.rotate(p.rot); cx.fillStyle = p.c;
    if (p.sq) cx.fillRect(-p.r * d, -p.r * d * .5, p.r * 2 * d, p.r * d); else { cx.beginPath(); cx.arc(0, 0, p.r * d * .7, 0, 7); cx.fill(); }
    cx.restore();
  }
  if (parts.length) requestAnimationFrame(cfTick); else { cfRun = false; cx.clearRect(0, 0, cv.width, cv.height); }
}
function boardCenter() { const r = boardEl.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }
function animNum(el, to) {
  const from = +el.dataset.v || +el.textContent || to; el.dataset.v = to;
  if (from === to) { el.textContent = to; return; }
  const t0 = performance.now(), dur = 700;
  const step = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function bump(el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); setTimeout(() => el.classList.remove('bump'), 300); }

// daily goal + day streak
const GOAL = 10;
const dayStr = (d = new Date()) => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
function ensureDay() {
  const today = dayStr();
  if (!S.day || S.day.d !== today) S.day = { d: today, n: 0 };
}
function countSolve() {
  ensureDay();
  const today = dayStr(), y = new Date(); y.setDate(y.getDate() - 1);
  if (S.lastDay !== today) {
    S.dayStreak = S.lastDay === dayStr(y) ? (S.dayStreak || 0) + 1 : 1;
    S.lastDay = today;
    if (S.dayStreak >= 2) setTimeout(() => toast(t('toast.days', { n: S.dayStreak }), 'gold'), 900);
  }
  S.day.n++;
  if (S.day.n === GOAL) { setTimeout(() => { toast(t('toast.goal'), 'gold'); const r = $('goal').getBoundingClientRect(); confetti(r.left + 20, r.top + 20, ['#ffb547', '#ffd36b', '#fff1c1', '#4f8cff'], 70, .8); }, 600); }
}
function streakWin() {
  S.streak++;
  if (S.streak > S.best) S.best = S.streak;
  if ([3, 5, 10, 15, 20, 30, 50, 75, 100].includes(S.streak)) setTimeout(() => toast(t('toast.streak', { n: S.streak }), 'fire'), 500);
}
function streakFail() { if (S.streak) { S.streak = 0; save(); hdr(); } }

// ---- input
let drag = null;
boardEl.addEventListener('pointerdown', e => {
  if (!inputOn) return;
  const sq = eventSq(e); if (!sq) return;
  const p = game.get(sq);
  if (sel && legalTargets.includes(sq)) { tryMove(sel, sq); return; }
  if (p && p.color === game.turn()) {
    select(sq);
    const el = boardEl.querySelector(`svg[data-sq="${sq}"]`);
    if (el) { drag = { sq, el, r: boardEl.getBoundingClientRect(), moved: false }; el.classList.add('drag'); boardEl.setPointerCapture(e.pointerId); }
  } else select(null);
});
boardEl.addEventListener('pointermove', e => {
  if (!drag) return;
  const { el, r, sq } = drag, [x, y] = sqXY(sq), cell = r.width / 8;
  const dx = e.clientX - r.left - (x + .5) * cell, dy = e.clientY - r.top - (y + .5) * cell;
  if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
  el.style.transform = `translate(${dx / cell * 100}%,${dy / cell * 100}%)`;
});
boardEl.addEventListener('pointerup', e => {
  if (!drag) return;
  const d = drag; drag = null;
  d.el.classList.remove('drag');
  const to = eventSq(e);
  if (d.moved && to && to !== d.sq && legalTargets.includes(to)) { d.el.style.transition = 'none'; tryMove(d.sq, to, true); }
  else d.el.style.transform = '';
});
function eventSq(e) {
  const r = boardEl.getBoundingClientRect();
  const x = Math.floor((e.clientX - r.left) / r.width * 8), y = Math.floor((e.clientY - r.top) / r.height * 8);
  return x < 0 || y < 0 || x > 7 || y > 7 ? null : xyToSq(x, y);
}
function select(sq) { sel = sq; legalTargets = sq ? game.moves({ square: sq, verbose: true }).map(m => m.to) : []; render(); }

// ------------------------------------------------------------------ puzzle flow
let P = null, sol = [], step = 0, failed = false, done = false, usedHelp = false, brilliantFound = false, tipIdx = Math.floor(Math.random() * 6);
let mode = 'rated', pCat = null;   // mode: rated | practice | mine

function pickRated() {
  const r = S.rating;
  for (let w = 75; w < 3000; w += 75) {
    const c = POOL.filter(p => Math.abs(p[3] - r) <= w && !S.seen[p[0]]);
    if ((c.length >= 3 || w > 1200) && c.length) return c[Math.floor(Math.random() * c.length)];
  }
  S.seen = {}; return POOL[Math.floor(Math.random() * POOL.length)];
}
function practiceList(cat, d) { const D = DIFFS[d]; return PUZZLES[cat].filter(p => p[3] >= D.lo && p[3] < D.hi); }
const progKey = (cat, d) => cat + ':' + d;
const fmtDate = ms => new Date(ms).toLocaleDateString(LANG === 'ar' ? 'ar-EG-u-nu-latn' : undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function fillInfo() {
  if (!P) return;
  if (mode === 'mine') {
    const m = P[5];
    $('lblA').textContent = t('info.topic'); $('infoTopic').textContent = t('kind.' + m.k);
    $('lblB').textContent = t('info.game');
    $('infoRating').innerHTML = `<a href="${esc(m.u)}" target="_blank" rel="noopener">${t('g.vs', { o: esc(m.o) })} · ${fmtDate(m.d)}</a>`;
    return;
  }
  $('lblA').textContent = t('info.topic'); $('lblB').textContent = t('info.rating');
  const hide = !done && (mode === 'rated' || pCat === 'mixed');
  $('infoTopic').textContent = hide ? t('info.hidden') : topicOf(P[4]);
  $('infoRating').textContent = !done && mode === 'rated' ? t('info.hidden') : P[3];
}

async function loadPuzzle(p) {
  P = p; sol = p[2].split(' '); step = 0; failed = done = usedHelp = false;
  marks = {}; sel = null; legalTargets = []; lastMove = null; inputOn = false; brilliantFound = false;
  clearFx(); $('nextBtn').classList.remove('ready');
  const tipOn = mode === 'practice' && pCat === 'brilliant';
  $('tipBox').classList.toggle('hidden', !tipOn);
  if (tipOn) { tipIdx = (tipIdx + 1) % 6; $('tipTxt').textContent = t('tip.' + tipIdx); }
  game.load(p[1]);
  orient = game.turn() === 'w' ? 'b' : 'w';
  render();
  setTurn('wait', 'turn.ready', 'turn.readySub');
  $('feedback').innerHTML = '';
  $('nextBtn').textContent = t('play.skip');
  $('hintBtn').disabled = $('solBtn').disabled = false;
  fillInfo(); updateProgress();
  await wait(550);
  if (P !== p) return;
  await playUci(sol[0]);
  step = 1;
  yourTurn();
}
const wait = ms => new Promise(r => setTimeout(r, ms));

// turn box remembers keys so it re-translates on language switch
let turnState = null;
function yourTurn() {
  inputOn = true;
  const left = Math.ceil((sol.length - step) / 2);
  setTurn(game.turn(), 'turn.your', step === 1 ? ['turn.find', { side: t('side.' + game.turn()) }] : ['turn.keep', { n: left }]);
}
function setTurn(dot, title, sub) {
  turnState = [dot, title, sub];
  const tr = x => Array.isArray(x) ? t(x[0], x[1]) : t(x);
  $('turnBox').className = 'turn' + (dot === 'ok' ? ' ok' : dot === 'bad' ? ' bad' : dot === 'br' ? ' br' : '');
  const d = $('turnDot');
  d.className = 'dot ' + (dot === 'w' || dot === 'b' ? dot : dot === 'ok' || dot === 'bad' || dot === 'br' ? 'res ' + dot : '');
  d.textContent = dot === 'ok' ? '✓' : dot === 'bad' ? '✗' : dot === 'br' ? '!!' : '';
  // restart text animation
  for (const id of ['turnTitle', 'turnSub']) { const el = $(id); el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; }
  $('turnTitle').textContent = tr(title); $('turnSub').textContent = tr(sub);
}

async function tryMove(from, to, dropped) {
  const piece = game.get(from);
  let promo = '';
  if (piece.type === 'p' && (to[1] === '8' || to[1] === '1')) promo = await askPromo(piece.color);
  const uci = from + to + promo, expected = sol[step];
  const capP = game.get(to);
  inputOn = false; sel = null; legalTargets = []; marks = {};
  await playUci(uci, !dropped);
  const isSac = piece.type !== 'k' && !promo && !game.in_checkmate() &&
    VALS[piece.type] - (capP ? VALS[capP.type] : 0) >= 2 && game.moves({ verbose: true }).some(m => m.to === to);
  const isLast = step === sol.length - 1;
  const correct = uci === expected || (expected.length === 4 && uci.slice(0, 4) === expected) || (isLast && game.in_checkmate());
  if (correct) {
    marks[to] = 'good'; render();
    if (isSac) { brilliantFound = true; badgeAt(to, 'br', '!!'); beep('brill'); }
    else badgeAt(to, 'ok', '✓');
    step++;
    if (step >= sol.length || game.in_checkmate()) return finish();
    if (!isSac) beep('ok');
    await wait(380);
    await playUci(sol[step]); step++;
    if (step >= sol.length) return finish();
    yourTurn();
  } else {
    marks[to] = 'wrong'; render(); beep('bad'); badgeAt(to, 'bad', '✗'); shake();
    if (!failed) { failed = true; streakFail(); if (mode === 'rated') recordResult(false); }
    setTurn('bad', 'turn.wrong', 'turn.wrongSub');
    await wait(700);
    game.undo(); marks = {}; lastMove = [sol[step - 1].slice(0, 2), sol[step - 1].slice(2, 4)];
    fxEl.querySelectorAll('.badge').forEach(b => b.remove());
    render();
    inputOn = true;
  }
}

function finish() {
  done = true; inputOn = false;
  const clean = !failed && !usedHelp;
  if (clean) {
    streakWin(); countSolve();
    const [bx, by] = boardCenter();
    if (brilliantFound) {
      boardEl.classList.add('brilliant'); beep('brill');
      banner('br', '!! ' + t('brill.banner'), t('brill.bannerSub'));
      confetti(bx, by, ['#1fc2b5', '#7ef0e5', '#ffffff', '#13a397', '#b8fff8'], 140, 1.15);
    } else {
      boardEl.classList.add('win'); beep('win');
      confetti(bx, by, ['#3ecf8e', '#4f8cff', '#ffb547', '#ffffff', '#ff6b9a'], S.streak >= 5 ? 120 : 70, S.streak >= 5 ? 1.05 : .85);
    }
  }
  if (mode === 'rated' && !failed) recordResult(clean);
  if (mode === 'practice') {
    const k = progKey(pCat, S.diff);
    S.prog[k] = (S.prog[k] || 0) + 1;
    const tk = 'T:' + pCat; S.prog[tk] = S.prog[tk] || [0, 0]; S.prog[tk][1]++; if (clean) S.prog[tk][0]++;
    save();
  }
  if (mode === 'mine') { G.res[P[0]] = clean ? 1 : -1; gSave(); }
  const sub = mode === 'mine' ? ['done.mineSub', { san: P[5].san }] : clean ? 'done.okSub' : 'done.failSub';
  if (clean && brilliantFound) setTurn('br', 'brill.t', mode === 'mine' ? sub : 'brill.s');
  else setTurn(clean ? 'ok' : 'bad', clean ? (game.in_checkmate() ? 'done.mate' : 'done.ok') : 'done.fail', sub);
  save();
  fillInfo();
  $('nextBtn').textContent = t('play.next');
  $('nextBtn').classList.add('ready');
  $('hintBtn').disabled = $('solBtn').disabled = true;
  updateProgress(); hdr();
}

let lastDelta = null;
function recordResult(ok) {
  const pr = P[3], exp = 1 / (1 + Math.pow(10, (pr - S.rating) / 400));
  const K = S.games < 15 ? 48 : S.games < 50 ? 32 : 20;
  const delta = Math.round(K * ((ok ? 1 : 0) - exp)) || (ok ? 1 : -1);
  S.rating = Math.max(100, S.rating + delta);
  S.games++;
  if (ok && S.rating > S.peak && S.games > 5) setTimeout(() => toast(t('toast.peak', { r: S.rating }), 'gold'), 1200);
  S.peak = Math.max(S.peak, S.rating);
  S.seen[P[0]] = 1;
  S.rHist.push(S.rating); if (S.rHist.length > 400) S.rHist.shift();
  S.hist.unshift({ id: P[0], r: pr, ok, d: delta, c: catOfId[P[0]] || 'mixed', t: Date.now() });
  if (S.hist.length > 300) S.hist.pop();
  save();
  lastDelta = delta; showDelta();
  hdr(delta);
}
function showDelta() {
  if (lastDelta == null) return;
  $('feedback').innerHTML = `${t('fb.rating', { r: S.rating })} <span class="${lastDelta >= 0 ? 'plus' : 'minus'}" dir="ltr">${lastDelta >= 0 ? '+' : ''}${lastDelta}</span>`;
}

function hint() {
  if (done || !inputOn) return;
  usedHelp = true; streakFail();
  if (mode === 'rated' && !failed) { failed = true; recordResult(false); }
  marks = { [sol[step].slice(0, 2)]: 'hint' }; render();
  $('turnSub').textContent = t('turn.hintSub');
}
async function showSolution() {
  if (done) return;
  usedHelp = true; streakFail();
  if (mode === 'rated' && !failed) { failed = true; recordResult(false); }
  inputOn = false; marks = {}; sel = null; legalTargets = [];
  $('hintBtn').disabled = $('solBtn').disabled = true;
  const p = P;
  while (step < sol.length && P === p) { await playUci(sol[step]); step++; await wait(450); }
  if (P === p) finish();
}
function askPromo(color) {
  return new Promise(res => {
    const box = $('promo');
    box.innerHTML = '<div class="box">' + ['q', 'r', 'b', 'n'].map(x => `<button data-t="${x}">${pieceSVG(color, x)}</button>`).join('') + '</div>';
    box.classList.remove('hidden');
    box.onclick = e => { const b = e.target.closest('button'); if (!b) return; box.classList.add('hidden'); res(b.dataset.t); };
  });
}

function next() {
  lastDelta = null;
  if (mode === 'rated') return loadPuzzle(pickRated());
  if (mode === 'mine') {
    const p = nextMine(P && P[0]);
    return p ? loadPuzzle(p) : show('games');
  }
  const list = practiceList(pCat, S.diff), k = progKey(pCat, S.diff);
  if (!done) { S.prog[k] = (S.prog[k] || 0) + 1; save(); }
  let i = S.prog[k] || 0;
  if (i >= list.length) {
    if (S.diff < DIFFS.length - 1) {
      S.diff++; save();
      startPractice(pCat);
      $('feedback').innerHTML = `<span class="plus">${t('fb.levelUp', { x: t('diff.' + S.diff) })}</span>`;
      return;
    }
    S.prog[k] = 0; i = 0;
  }
  loadPuzzle(list[i]);
}

function updateProgress() {
  const on = mode !== 'rated';
  $('progRow').classList.toggle('hidden', !on);
  $('progBarWrap').classList.toggle('hidden', !on);
  $('backBtn').classList.toggle('hidden', !on);
  if (!on) return;
  if (mode === 'mine') {
    const L = mineList(), s = L.filter(p => G.res[p[0]] === 1).length;
    $('infoProg').textContent = `${s} / ${L.length} ✓`;
    $('progBar').style.width = (L.length ? s / L.length * 100 : 0) + '%';
    return;
  }
  const list = practiceList(pCat, S.diff), i = Math.min(S.prog[progKey(pCat, S.diff)] || 0, list.length);
  $('infoProg').textContent = `${t('diff.' + S.diff)} · ${Math.min(i + (done ? 0 : 1), list.length)} / ${list.length}`;
  $('progBar').style.width = (i / list.length * 100) + '%';
}

// ------------------------------------------------------------------ views
let curTab = 'rated';
function show(tab) {
  curTab = tab;
  const tabBtn = tab === 'play' ? (mode === 'mine' ? 'games' : 'practice') : tab;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tabBtn));
  moveTabInd();
  $('playView').classList.toggle('hidden', !(tab === 'rated' || tab === 'play'));
  $('pickView').classList.toggle('hidden', tab !== 'practice');
  $('gamesView').classList.toggle('hidden', tab !== 'games');
  $('statsView').classList.toggle('hidden', tab !== 'stats');
  if (tab === 'practice') renderPicker();
  if (tab === 'stats') renderStats();
  if (tab === 'games') renderGames();
}
function moveTabInd() {
  const b = document.querySelector('#tabs button.on'), ind = $('tabInd'); if (!b) return;
  ind.style.left = b.offsetLeft + 'px'; ind.style.width = b.offsetWidth + 'px';
}
addEventListener('resize', moveTabInd);
$('tabs').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.tab === 'rated') startRated(); else show(b.dataset.tab);
};
function setModeLine() {
  $('modeLine').textContent = mode === 'rated' ? t('mode.rated') : mode === 'mine' ? t('mode.mine', { x: t('g.f.' + mineFilter) }) : t('mode.practice', { x: t('cat.' + pCat) });
}
function startRated() { mode = 'rated'; pCat = null; setModeLine(); show('rated'); loadPuzzle(pickRated()); }
function startPractice(cat) {
  if (cat === 'mine') return startMine();
  mode = 'practice'; pCat = cat; setModeLine(); show('play');
  const list = practiceList(cat, S.diff);
  let i = S.prog[progKey(cat, S.diff)] || 0; if (i >= list.length) i = 0;
  loadPuzzle(list[i]);
}
function startMine() {
  const p = nextMine(); if (!p) return show('games');
  mode = 'mine'; pCat = null; setModeLine(); show('play'); loadPuzzle(p);
}

function renderPicker() {
  $('diffSeg').innerHTML = DIFFS.map((d, i) => `<button data-d="${i}" style="--i:${i}" class="${i === S.diff ? 'on' : ''}">${t('diff.' + i)}<small dir="ltr">${t('diffs.' + i)}</small></button>`).join('');
  let h = '';
  if (G.puzzles.length) {
    const L = G.puzzles, s = L.filter(p => G.res[p[0]] === 1).length;
    h += `<button class="card mine" data-c="mine" style="--i:0"><div class="ic">⭐</div><div class="t">${t('cat.mine')}</div><div class="d">${t('catd.mine')}</div>
      <div class="p"><span>${t('practice.done', { d: s, n: L.length })}</span><span>${esc(G.user)}</span></div>
      <div class="bar"><div style="width:${s / L.length * 100}%"></div></div></button>`;
  }
  h += CATS.map((c, i) => {
    const list = practiceList(c.key, S.diff), dn = Math.min(S.prog[progKey(c.key, S.diff)] || 0, list.length);
    const br = c.key === 'brilliant';
    return `<button class="card${br ? ' brill' : ''}" data-c="${c.key}" style="--i:${i + 1}">${br && !S.prog['T:brilliant'] ? '<span class="new">NEW</span>' : ''}<div class="ic">${c.ic}</div><div class="t">${t('cat.' + c.key)}</div><div class="d">${t('catd.' + c.key)}</div>
      <div class="p"><span>${t('practice.done', { d: dn, n: list.length })}</span><span>${t('diff.' + S.diff)}</span></div>
      <div class="bar"><div style="width:${list.length ? dn / list.length * 100 : 0}%"></div></div></button>`;
  }).join('');
  $('catCards').innerHTML = h;
}
$('diffSeg').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.diff = +b.dataset.d; save(); renderPicker(); };
$('catCards').onclick = e => { const b = e.target.closest('.card'); if (b) { if (b.dataset.c === 'mine') mineFilter = 'all'; startPractice(b.dataset.c); } };

function renderStats() {
  const n = S.hist.length, ok = S.hist.filter(h => h.ok).length;
  $('kpis').innerHTML = [['kpi.rating', S.rating], ['kpi.peak', S.peak], ['kpi.games', S.games], ['kpi.acc', n ? Math.round(ok / n * 100) + '%' : '—'], ['kpi.best', S.best]]
    .map(([k, v], i) => `<div class="kpi" style="--i:${i}"><div class="k">${t(k)}</div><div class="v"${typeof v === 'number' ? ` data-to="${v}"` : ''}>${typeof v === 'number' ? 0 : v}</div></div>`).join('');
  document.querySelectorAll('#kpis .v[data-to]').forEach(el => { el.dataset.v = 0; animNum(el, +el.dataset.to); });
  const R = S.rHist;
  if (R.length < 2) $('graph').innerHTML = `<div class="empty">${t('stats.noGraph')}</div>`;
  else {
    const W = 1000, H = 200, pad = 18, lo = Math.min(...R) - 20, hi = Math.max(...R) + 20;
    const X = i => i / (R.length - 1) * W, Y = v => H - pad - (v - lo) / (hi - lo) * (H - pad * 2);
    const line = R.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('');
    const grid = [lo + 20, (lo + hi) / 2, hi - 20].map(v => `<line x1="0" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="#323947" stroke-dasharray="4 6" vector-effect="non-scaling-stroke"/><text x="4" y="${Y(v) - 4}" fill="#6b7484" font-size="12">${Math.round(v)}</text>`).join('');
    $('graph').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" dir="ltr">
      <defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f8cff" stop-opacity=".35"/><stop offset="1" stop-color="#4f8cff" stop-opacity="0"/></linearGradient></defs>
      ${grid}<path d="${line}L${W},${H}L0,${H}Z" fill="url(#ga)"/><path d="${line}" fill="none" stroke="#4f8cff" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
  }
  const agg = {};
  for (const h of S.hist) { agg[h.c] = agg[h.c] || [0, 0]; agg[h.c][1]++; if (h.ok) agg[h.c][0]++; }
  for (const c of CATS) { const x = S.prog['T:' + c.key]; if (x) { agg[c.key] = agg[c.key] || [0, 0]; agg[c.key][0] += x[0]; agg[c.key][1] += x[1]; } }
  const mineDone = Object.values(G.res).filter(v => v === 1 || v === -1);
  if (mineDone.length) agg.mine = [mineDone.filter(v => v === 1).length, mineDone.length];
  const rows = [...CATS.map(c => c.key), 'mine'].filter(k => agg[k]);
  $('topicBars').innerHTML = rows.length ? rows.map(k => {
    const [a, b] = agg[k], pct = Math.round(a / b * 100);
    return `<div class="tb"><div class="h"><b>${t('cat.' + k)}</b><span>${a}/${b} · ${pct}%</span></div><div class="bar"><div style="width:${pct}%;background:${pct >= 70 ? 'var(--ok)' : pct >= 45 ? 'var(--warn)' : 'var(--bad)'}"></div></div></div>`;
  }).join('') : `<div class="empty">${t('stats.noTopics')}</div>`;
  $('recent').innerHTML = n ? S.hist.slice(0, 40).map(h =>
    `<div class="rc"><span class="m ${h.ok ? 'ok' : 'bad'}">${h.ok ? '✓' : '✗'}</span><span class="n">${t('cat.' + h.c)} · ${h.r}</span><span class="dl ${h.d >= 0 ? 'plus' : 'minus'}" dir="ltr">${h.d >= 0 ? '+' : ''}${h.d}</span></div>`).join('')
    : `<div class="empty">${t('stats.noRecent')}</div>`;
}
$('resetBtn').onclick = () => { if (confirm(t('stats.resetQ'))) { S = fresh(); save(); hdr(); renderStats(); } };

function hdr(delta) {
  const r = $('hdrRating');
  animNum(r, S.rating);
  r.className = delta > 0 ? 'up' : delta < 0 ? 'down' : '';
  if (delta) {
    bump($('ratingChip'));
    const f = document.createElement('span'); f.className = 'float ' + (delta > 0 ? 'plus' : 'minus'); f.dir = 'ltr';
    f.textContent = (delta > 0 ? '+' : '') + delta; $('ratingChip').appendChild(f); setTimeout(() => f.remove(), 1500);
  }
  const st = $('hdrStreak'), prev = +st.dataset.s || 0;
  st.dataset.s = S.streak;
  st.textContent = S.streak + (S.streak >= 3 ? ' 🔥' : '');
  $('streakChip').classList.toggle('fire', S.streak >= 3);
  if (S.streak !== prev) bump($('streakChip'));
  ensureDay();
  const n = S.day.n, C = 94.25;
  $('goalRing').style.strokeDashoffset = C * (1 - Math.min(1, n / GOAL));
  $('goalTxt').textContent = n + '/' + GOAL;
  $('goal').classList.toggle('done', n >= GOAL);
}

// ------------------------------------------------------------------ language
function relabel() {
  applyLang(); setModeLine(); fillInfo(); updateProgress(); showDelta();
  if (turnState) setTurn(...turnState);
  $('nextBtn').textContent = t(done ? 'play.next' : 'play.skip');
  if (curTab === 'practice') renderPicker();
  if (curTab === 'stats') renderStats();
  if (curTab === 'games') renderGames();
  $('tipTxt').textContent = t('tip.' + tipIdx);
  requestAnimationFrame(moveTabInd);
}
$('langBtn').onclick = () => { LANG = LANG === 'en' ? 'ar' : 'en'; localStorage.setItem('puzzleTrainer.lang', LANG); relabel(); };

$('nextBtn').onclick = next;
$('hintBtn').onclick = hint;
$('solBtn').onclick = showSolution;
$('backBtn').onclick = () => show(mode === 'mine' ? 'games' : 'practice');
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === 'n' || (e.key === 'Enter' && done)) next();
  if (e.key === 'h') hint();
});

window.addEventListener('DOMContentLoaded', () => {
  applyLang(); ensureDay(); hdr(); startRated();
  requestAnimationFrame(moveTabInd);
  const h = location.hash.slice(1);
  if (['practice', 'stats', 'games'].includes(h)) show(h);
});
