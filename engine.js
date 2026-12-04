'use strict';
/* Stockfish (WASM) in a web worker. Scores are from White's point of view. */
function normScore(type, raw, sign) {
  if (type === 'mate') { const m = raw * sign; return { mate: m, cp: m > 0 ? 10000 - Math.abs(m) * 10 : -10000 + Math.abs(m) * 10 }; }
  return { cp: raw * sign, mate: null };
}
class Engine {
  constructor() { this.w = null; this.cur = null; this.queue = []; this.ready = this.boot(); this.ready.catch(() => {}); }
  async boot() {
    for (const url of ['engine/stockfish.wasm.js', 'stockfish.js']) {
      try { await this.tryStart(url); return true; } catch (e) { console.warn('engine failed:', url, e); }
    }
    throw new Error('Could not start Stockfish');
  }
  tryStart(url) {
    return new Promise((res, rej) => {
      let w; try { w = new Worker(url); } catch (e) { return rej(e); }
      const to = setTimeout(() => { w.terminate(); rej(new Error('timeout')); }, 20000);
      w.onmessage = e => {
        const l = String(e.data);
        if (l === 'uciok') { w.postMessage('setoption name Hash value 16'); w.postMessage('isready'); }
        else if (l === 'readyok') { clearTimeout(to); this.w = w; w.onmessage = ev => this.onLine(String(ev.data)); res(); }
      };
      w.onerror = e => { clearTimeout(to); w.terminate(); rej(e); };
      w.postMessage('uci');
    });
  }
  search(fen, opts = {}) {
    const job = { fen, opts, lines: [] };
    const p = new Promise(res => (job.resolve = res));
    this.queue.push(job);
    this.ready.then(() => this.pump(), () => job.resolve(null));
    return p;
  }
  pump() {
    if (this.cur || !this.queue.length || !this.w) return;
    const j = (this.cur = this.queue.shift()), o = j.opts;
    j.sign = j.fen.split(' ')[1] === 'w' ? 1 : -1;
    this.w.postMessage('setoption name MultiPV value ' + (o.multipv || 1));
    this.w.postMessage('position fen ' + j.fen);
    this.w.postMessage('go depth ' + (o.depth || 10));
  }
  onLine(l) {
    const j = this.cur; if (!j) return;
    if (l.startsWith('info') && l.includes(' pv ') && l.includes(' score ') && !/ (upper|lower)bound/.test(l)) {
      const m = l.match(/score (cp|mate) (-?\d+)/); if (!m) return;
      const mpv = +((l.match(/ multipv (\d+)/) || [])[1] || 1);
      j.lines[mpv - 1] = { score: normScore(m[1], +m[2], j.sign), pv: l.split(' pv ')[1].trim().split(/\s+/) };
    } else if (l.startsWith('bestmove')) {
      const bm = l.split(' ')[1];
      this.cur = null;
      j.resolve({ best: bm && bm !== '(none)' ? bm : null, lines: j.lines.filter(Boolean) });
      this.pump();
    }
  }
  newGame() { if (this.w) this.w.postMessage('ucinewgame'); }
}
