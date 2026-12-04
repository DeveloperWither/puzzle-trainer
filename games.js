'use strict';
/* My Games: fetch every game for a Chess.com / Lichess user, analyze with Stockfish,
   turn the user's mistakes into puzzles. */
const GKEY = 'puzzleTrainer.games.v1';
const gFresh = () => ({ site: 'chesscom', user: '', done: {}, puzzles: [], res: {}, total: 0 });
// saved to data/games.json by the local server (no browser size limit)
let G = gFresh();
let gSaveT = 0, gLoaded = false;
// on the web (installed app) it's kept in IndexedDB instead
const idb = () => new Promise((res, rej) => { const q = indexedDB.open('puzzleTrainer', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
async function idbGet(k) { const db = await idb(); return new Promise(r => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => r(q.result); q.onerror = () => r(null); }); }
async function idbSet(k, v) { const db = await idb(); return new Promise(r => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = r; tx.onerror = r; }); }
function gSave(now) {
  if (!gLoaded) return;
  clearTimeout(gSaveT);
  const f = () => LOCAL
    ? fetch('/api/games', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(G) }).catch(e => console.warn('save failed', e))
    : idbSet('games', JSON.parse(JSON.stringify(G))).catch(e => console.warn('save failed', e));
  now ? f() : (gSaveT = setTimeout(f, 1500));
}
async function gLoad() {
  try {
    if (LOCAL) { const r = await fetch('/api/games'); if (r.ok) G = Object.assign(gFresh(), await r.json()); }
    else { const v = await idbGet('games'); if (v) G = Object.assign(gFresh(), v); }
  } catch {}
  gLoaded = true;
}

const SITE_NAME = { chesscom: 'Chess.com', lichess: 'Lichess' };
const QUICK_DEPTH = 10, DEEP_DEPTH = 14;
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];

const A = { state: 'idle', queue: [], engines: [], fetched: 0, err: '', paused: false, runId: 0 };

const wp = cp => { cp = Math.max(-1000, Math.min(1000, cp)); return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1); };
const moveAcc = d => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * d) - 3.1669));
const uciOf = m => m.from + m.to + (m.promotion || '');
// all requests go through the local server (serve.py /proxy) so sites don't block the browser
// When run from Start Puzzles.bat (local server) requests go through /proxy; on the web they go direct.
const LOCAL = ['127.0.0.1', 'localhost'].includes(location.hostname);
const PX = u => LOCAL ? '/proxy?u=' + encodeURIComponent(u) : u;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ------------------------------------------------------------------ fetch
async function fetchChessCom(user, onCount) {
  const r = await fetch(PX(`https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/games/archives`));
  if (r.status === 404 || r.status === 410) throw { notFound: true };
  if (!r.ok) throw { net: true };
  const { archives = [] } = await r.json();
  const out = [], me = user.toLowerCase();
  for (let a = archives.length - 1; a >= 0; a--) {
    if (A.runId !== curRun) return out;
    let res; try { res = await fetch(PX(archives[a])); } catch { continue; }
    if (!res.ok) continue;
    const data = await res.json();
    const batch = [];
    for (const g of (data.games || []).reverse()) {
      if (g.rules !== 'chess' || !g.pgn) continue;
      const meW = g.white.username.toLowerCase() === me, m = meW ? g.white : g.black, o = meW ? g.black : g.white;
      batch.push({
        id: 'c' + (g.url || '').split('/').pop(), pgn: g.pgn, c: meW ? 'w' : 'b',
        o: o.username, or: o.rating, r: m.result === 'win' ? 'W' : DRAWS.includes(m.result) ? 'D' : 'L',
        d: g.end_time * 1000, u: g.url, tc: g.time_class,
      });
    }
    out.push(...batch);
    onCount(out.length, batch);
  }
  return out;
}
async function fetchLichess(user, onCount, retried) {
  const r = await fetch(PX(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?pgnInJson=true&clocks=false&evals=false&opening=false`), { headers: { Accept: 'application/x-ndjson' } });
  if (r.status === 404) throw { notFound: true };
  if (r.status === 429 && !retried) { A.err = ''; await new Promise(x => setTimeout(x, 61000)); return fetchLichess(user, onCount, true); }
  if (!r.ok) throw { net: true };
  const out = [], me = user.toLowerCase(), rd = r.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await rd.read();
    if (done) break;
    if (A.runId !== curRun) { rd.cancel(); return out; }
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop();
    for (const l of lines) {
      if (!l.trim()) continue;
      let g; try { g = JSON.parse(l); } catch { continue; }
      if (g.variant !== 'standard' || !g.pgn) continue;
      const wn = (g.players.white.user || {}).name || 'AI', bn = (g.players.black.user || {}).name || 'AI';
      const meW = wn.toLowerCase() === me, o = meW ? g.players.black : g.players.white;
      batch.push({
        id: 'l' + g.id, pgn: g.pgn, c: meW ? 'w' : 'b', o: meW ? bn : wn, or: o.rating || '',
        r: !g.winner ? 'D' : (g.winner === 'white') === meW ? 'W' : 'L',
        d: g.lastMoveAt || g.createdAt, u: 'https://lichess.org/' + g.id + (meW ? '' : '/black'), tc: g.speed,
      });
    }
    out.push(...batch);
    onCount(out.length, batch);
  }
  return out;
}

// ------------------------------------------------------------------ analysis
async function evalPos(eng, chess, depth) {
  if (chess.in_checkmate()) return { cp: chess.turn() === 'w' ? -10000 : 10000, mate: 0 };
  if (chess.in_stalemate() || chess.insufficient_material()) return { cp: 0 };
  const r = await eng.search(chess.fen(), { depth });
  return r && r.lines[0] ? r.lines[0].score : { cp: 0 };
}

async function analyzeGame(eng, g) {
  const c0 = new Chess();
  if (!c0.load_pgn(g.pgn.replace(/\{[^}]*\}/g, ''), { sloppy: true })) return { a: null, b: 0, m: 0, p: [] };
  const hist = c0.history({ verbose: true });
  const hdr = c0.header ? c0.header() : {};
  const start = hdr.FEN || undefined;
  const ch = new Chess(start);
  const fens = [ch.fen()];
  for (const m of hist) { ch.move(m); fens.push(ch.fen()); }
  if (hist.length < 8) return { a: null, b: 0, m: 0, p: [] };

  eng.newGame();
  const ev = [];
  for (let i = 0; i < fens.length; i++) {
    if (A.runId !== curRun) return null;
    ev.push(await evalPos(eng, new Chess(fens[i]), QUICK_DEPTH));
  }
  const sgn = g.c === 'w' ? 1 : -1;
  let accSum = 0, accN = 0, blunders = 0, mistakes = 0;
  const cands = [];
  for (let i = 0; i < hist.length; i++) {
    if (hist[i].color !== g.c) continue;
    const wb = wp(ev[i].cp * sgn), wa = wp(ev[i + 1].cp * sgn), drop = Math.max(0, wb - wa);
    accSum += moveAcc(drop); accN++;
    if (drop >= 30) blunders++; else if (drop >= 20) mistakes++;
    if (drop >= 18 && i >= 6 && wb >= 20) cands.push({ i, drop, wa });
  }
  cands.sort((a, b) => b.drop - a.drop);
  const puzzles = [];
  for (const cd of cands.slice(0, 4)) {
    if (A.runId !== curRun) return null;
    const p = await makePuzzle(eng, g, hist, fens, cd, sgn);
    if (p) puzzles.push(p);
  }
  return { a: accN ? Math.round(accSum / accN) : null, b: blunders, m: mistakes, p: puzzles };
}

async function makePuzzle(eng, g, hist, fens, { i, wa }, sgn) {
  const r = await eng.search(fens[i], { depth: DEEP_DEPTH, multipv: 2 });
  if (!r || !r.lines[0]) return null;
  const L0 = r.lines[0], L1 = r.lines[1], best = L0.pv[0], played = uciOf(hist[i]);
  if (!best || best === played || best.slice(0, 4) === played.slice(0, 4)) return null;
  const wBest = wp(L0.score.cp * sgn), wSec = L1 ? wp(L1.score.cp * sgn) : 0;
  const mateN = L0.score.mate ? L0.score.mate * sgn : 0;
  if (wBest - wa < 15) return null;
  const mate1 = mateN === 1;
  if (!mate1 && wBest - wSec < 10) return null;           // keep puzzles with one clear answer

  let sol = [best], kind = 'tactic', themes = 'mine';
  if (mateN > 0 && mateN <= 4) {
    const line = L0.pv.slice(0, mateN * 2 - 1), c = new Chess(fens[i]);
    let ok = true;
    for (const u of line) if (!c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' })) { ok = false; break; }
    if (ok && c.in_checkmate()) { sol = line; kind = 'mate'; themes = 'mate mateIn' + mateN; }
  }
  if (kind === 'tactic') {
    const c = new Chess(fens[i]);
    const mv = c.move({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] || 'q' });
    if (mv && mv.captured && VAL[mv.captured] >= 3) {
      const recap = c.moves({ verbose: true }).some(m => m.to === mv.to);
      if (!recap || VAL[mv.captured] > VAL[mv.piece]) { kind = 'hanging'; themes = 'hangingPiece'; }
    }
  }
  const prev = hist[i - 1];
  return [g.id + ':' + i, fens[i - 1], uciOf(prev) + ' ' + sol.join(' '), 0, themes,
    { o: g.o, d: g.d, u: g.u, san: hist[i].san, k: kind, c: g.c, mv: Math.floor(i / 2) + 1 }];
}

// ------------------------------------------------------------------ run
let curRun = 0;
async function startSync(site, user) {
  user = user.trim(); if (!user) return;
  if (G.user.toLowerCase() !== user.toLowerCase() || G.site !== site) G = gFresh();
  G.site = site; G.user = user; gSave(true);
  const run = curRun = ++A.runId;
  A.err = ''; A.paused = false; A.state = 'fetching'; A.fetched = 0; A.queue = []; A.fetching = true;
  renderGames();
  if (!A.engines.length) {
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2));
    for (let k = 0; k < n; k++) A.engines.push(new Engine());
  }
  const workers = A.engines.map(eng => worker(eng, run));   // analyze newest games while the rest download
  let games;
  try {
    games = await (site === 'lichess' ? fetchLichess : fetchChessCom)(user, (n, batch) => {
      if (run !== A.runId) return;
      A.fetched = n; G.total = Math.max(G.total, n);
      for (const g of batch) if (!G.done[g.id]) A.queue.push(g);
      renderGamesStatus();
    });
  } catch (e) {
    A.fetching = false;
    if (run !== A.runId) return;
    A.state = 'error'; A.err = e && e.notFound ? t('g.notFound', { u: esc(user), site: SITE_NAME[site] }) : t('g.net', { site: SITE_NAME[site] });
    return renderGames();
  }
  A.fetching = false;
  if (run !== A.runId) return;
  if (!games.length) { A.state = 'error'; A.err = t('g.noGames'); return renderGames(); }
  G.total = games.length; gSave();
  A.state = A.queue.length || A.busy ? 'analyzing' : 'complete';
  renderGames();
  await Promise.all(workers);
  if (run === A.runId) { A.state = 'complete'; gSave(true); renderGames(); }
}
async function worker(eng, run) {
  try { await eng.ready; } catch { A.state = 'error'; A.err = 'Stockfish could not start.'; renderGames(); return; }
  while (run === A.runId) {
    if (A.paused || !A.queue.length) {
      if (!A.paused && !A.queue.length && !A.fetching) return;
      await new Promise(r => setTimeout(r, 400)); continue;
    }
    const g = A.queue.shift();
    if (A.state === 'fetching' || A.state === 'complete') A.state = A.fetching ? 'fetching' : 'analyzing';
    A.busy = (A.busy || 0) + 1;
    let res;
    try { res = await analyzeGame(eng, g); } catch (e) { console.warn('game failed', g.id, e); res = { a: null, b: 0, m: 0, p: [] }; }
    A.busy--;
    if (!res || run !== A.runId) return;
    G.done[g.id] = { o: g.o, or: g.or, c: g.c, r: g.r, d: g.d, u: g.u, tc: g.tc, a: res.a, b: res.b, m: res.m, n: res.p.length };
    for (const p of res.p) G.puzzles.push(p);
    gSave();
    renderGamesStatus();
  }
}
function pauseSync() { A.paused = !A.paused; renderGamesStatus(); }
function changePlayer() { A.runId++; A.queue = []; A.state = 'idle'; G = gFresh(); gSave(true); renderGames(); }

// ------------------------------------------------------------------ mistakes practice list
let mineFilter = 'all';
function mineList(f = mineFilter) {
  return G.puzzles.filter(p => f === 'all' || p[5].k === f).sort((a, b) => b[5].d - a[5].d);
}
function nextMine(skipId) {
  const L = mineList();
  if (!L.length) return null;
  return L.find(p => G.res[p[0]] !== 1 && p[0] !== skipId) || L.find(p => G.res[p[0]] === -1 && p[0] !== skipId) || L[Math.floor(Math.random() * L.length)];
}

// ------------------------------------------------------------------ view
function gStats() {
  const ds = Object.values(G.done), accs = ds.filter(d => d.a != null);
  return {
    n: ds.length, acc: accs.length ? Math.round(accs.reduce((s, d) => s + d.a, 0) / accs.length) : null,
    b: ds.reduce((s, d) => s + d.b, 0), m: ds.reduce((s, d) => s + d.m, 0), p: G.puzzles.length,
  };
}
function statusText() {
  const n = Object.keys(G.done).length;
  if (A.state === 'fetching') return t('g.fetching', { site: SITE_NAME[G.site], n: A.fetched }) + (n ? ' · ' + t('g.progress', { a: n, n: A.fetched }) : '');
  if (A.state === 'error') return A.err;
  if (A.state === 'analyzing') return A.paused ? t('g.paused') + ' · ' + t('g.progress', { a: n, n: G.total }) : t('g.progress', { a: n, n: G.total });
  if (A.state === 'complete' || (G.total && n >= G.total)) return t('g.complete', { n });
  if (n) return t('g.progress', { a: n, n: G.total || n });
  return '';
}
function renderGamesStatus() {
  if ($('gamesView').classList.contains('hidden')) return;
  const n = Object.keys(G.done).length, tot = G.total || 1;
  $('gStatus').innerHTML = (A.state === 'fetching' || (A.state === 'analyzing' && !A.paused) ? '<span class="spin"></span>' : '') + statusText();
  $('gStatus').classList.toggle('err', A.state === 'error');
  $('gBar').style.width = Math.min(100, n / Math.max(tot, A.fetched, 1) * 100) + '%';
  $('gPause').classList.toggle('hidden', A.state !== 'analyzing' && A.state !== 'fetching');
  $('gPause').textContent = A.paused ? t('g.resume') : t('g.pause');
  $('gBg').classList.toggle('hidden', A.state !== 'analyzing' && A.state !== 'fetching');
  const s = gStats();
  $('gKpis').innerHTML = [['gk.games', s.n], ['gk.acc', s.acc != null ? s.acc + '%' : '—'], ['gk.blunders', s.b], ['gk.mistakes', s.m], ['gk.puzzles', s.p]]
    .map(([k, v]) => `<div class="kpi"><div class="k">${t(k)}</div><div class="v">${v}</div></div>`).join('');
  const counts = { all: G.puzzles.length, mate: 0, hanging: 0, tactic: 0 };
  for (const p of G.puzzles) counts[p[5].k]++;
  $('gFilters').innerHTML = ['all', 'mate', 'hanging', 'tactic'].map(f =>
    `<button data-f="${f}" class="${f === mineFilter ? 'on' : ''}">${t('g.f.' + f)} <span>${counts[f]}</span></button>`).join('');
  $('gTrain').disabled = !counts[mineFilter];
  $('gTrainNote').textContent = counts.all ? '' : t('g.trainEmpty');
  const rows = Object.entries(G.done).sort((a, b) => b[1].d - a[1].d).slice(0, 150);
  $('gList').innerHTML = rows.length ? rows.map(([id, d]) => {
    const date = new Date(d.d).toLocaleDateString(LANG === 'ar' ? 'ar-EG-u-nu-latn' : undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    return `<a class="grow" href="${esc(d.u)}" target="_blank" rel="noopener">
      <span class="res ${d.r}">${I18N[LANG].res[d.r]}</span>
      <span class="gm"><b>${t('g.vs', { o: esc(d.o) })} <small>(${esc(d.or)})</small></b><small>${d.c === 'w' ? '♔' : '♚'} ${esc(d.tc || '')} · ${date}</small></span>
      <span class="ga"><b>${d.a != null ? d.a + '%' : '—'}</b><small>${t('g.row', { b: d.b, m: d.m })}</small></span></a>`;
  }).join('') : '';
}
function renderGames() {
  const has = !!G.user;
  $('gForm').classList.toggle('hidden', has && A.state !== 'error');
  $('gPanel').classList.toggle('hidden', !has);
  $('gWho').innerHTML = has ? `<b>${esc(G.user)}</b> · ${SITE_NAME[G.site]}` : '';
  document.querySelectorAll('#gSite button').forEach(b => b.classList.toggle('on', b.dataset.site === (G.site || 'chesscom')));
  if (!$('gUser').value && G.user) $('gUser').value = G.user;
  renderGamesStatus();
}

$('gSite').onclick = e => { const b = e.target.closest('button'); if (!b) return; G.site = b.dataset.site; document.querySelectorAll('#gSite button').forEach(x => x.classList.toggle('on', x === b)); };
$('gGo').onclick = () => startSync(G.site || 'chesscom', $('gUser').value);
$('gUser').onkeydown = e => { if (e.key === 'Enter') $('gGo').click(); };
$('gPause').onclick = pauseSync;
$('gChange').onclick = changePlayer;
$('gFilters').onclick = e => { const b = e.target.closest('button'); if (!b) return; mineFilter = b.dataset.f; renderGamesStatus(); };
$('gTrain').onclick = () => startMine();

// load saved data; keep up to date by re-syncing on launch if a player is set
gLoad().then(() => {
  if (curTab === 'games') renderGames();
  if (curTab === 'practice') renderPicker();
  if (G.user && navigator.onLine) setTimeout(() => startSync(G.site, G.user), 800);
});
// offline: puzzles still work; pick up new games when the connection comes back
addEventListener('online', () => { if (G.user && A.state !== 'analyzing' && A.state !== 'fetching') startSync(G.site, G.user); });
