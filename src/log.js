/* Skybind play log (agent C). One record per fight, expedition, merge and setting change, so Claude can read
   how the game is played and tune it. Saves to the artifact's own database (collection "plays") when the page
   offers one through window.claude.use('db'); otherwise queues in localStorage and flushes later. Never throws. */
(function (SB) {
  'use strict';
  const QKEY = 'skybind.playlog.queue.v1';
  let db = null, started = false, memQ = [];

  function readQ() {
    try { if (typeof localStorage === 'undefined') return memQ.slice(); return JSON.parse(localStorage.getItem(QKEY) || '[]') || []; }
    catch (e) { return memQ.slice(); }
  }
  function writeQ(q) {
    q = q.slice(-500); memQ = q;
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(QKEY, JSON.stringify(q)); } catch (e) { /* blocked or full */ }
  }
  function enqueue(id, rec) { const q = readQ(); q.push({ id, rec }); writeQ(q); }
  // v0.4.2: every version also keeps its own full copy of the log on the phone (never cleared by an upload), so the
  // player can send it from Settings > Send play log on GitHub Pages, the installed app and the Claude page alike.
  const AKEY = 'skybind.playlog.all.v1', AMAX = 3000;
  let memA = [];
  function readA() { try { if (typeof localStorage === 'undefined') return memA.slice(); return JSON.parse(localStorage.getItem(AKEY) || '[]') || []; } catch (e) { return memA.slice(); } }
  function keep(rec) {
    let a = readA(); a.push(rec); a = a.slice(-AMAX); memA = a;
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(AKEY, JSON.stringify(a)); }
    catch (e) { try { a = a.slice(-Math.floor(AMAX / 3)); memA = a; localStorage.setItem(AKEY, JSON.stringify(a)); } catch (e2) { /* storage full */ } }
  }
  // first run of this version: copy any records still waiting in the old queue into the full log
  (function seed() { try { if (typeof localStorage === 'undefined' || localStorage.getItem(AKEY)) return; const q = readQ().map(x => x && x.rec).filter(Boolean); if (q.length) localStorage.setItem(AKEY, JSON.stringify(q.slice(-AMAX))); } catch (e) { /* ignore */ } })();
  function put(id, rec) {
    try { Promise.resolve(db.doc('plays/' + id).set(rec)).catch(() => enqueue(id, rec)); }
    catch (e) { enqueue(id, rec); }
  }
  function connect() {
    if (started) return; started = true;
    try {
      const c = (typeof window !== 'undefined') && window.claude;
      if (c && typeof c.use === 'function') {
        Promise.resolve(c.use('db')).then(d => { if (d && typeof d.doc === 'function') { db = d; SB.log.flush(); } }).catch(() => {});
      }
    } catch (e) { /* no database here */ }
  }

  SB.log = {
    last: null,
    init() { connect(); },
    record(kind, data) {
      try {
        connect();
        const rec = Object.assign({ at: new Date().toISOString(), v: SB.VERSION, kind }, data || {});
        let clean; try { clean = JSON.parse(JSON.stringify(rec)); } catch (e) { clean = { at: rec.at, v: rec.v, kind, note: 'unserializable' }; }
        const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
        if (db) put(id, clean); else enqueue(id, clean);
        keep(clean);
        SB.log.last = clean;
        return id;
      } catch (e) { return null; }
    },
    flush() {
      try { if (!db) { connect(); return; } const q = readQ(); if (!q.length) return; writeQ([]); q.forEach(it => put(it.id, it.rec)); } catch (e) { /* ignore */ }
    },
    // Fight record from a battle state plus extra fields (contract section 10).
    fight(s, extra) {
      try {
        let sum = {}; try { sum = SB.battle.summary(s) || {}; } catch (e) { sum = {}; }
        const sky = s.sky || null;
        return SB.log.record('fight', Object.assign({
          mode: s.mode, result: sum.result || s.over, turns: sum.turns != null ? sum.turns : s.turn,
          hpLeft: s.p ? s.p.hp : null, foeHpLeft: s.e && s.e.leader ? s.e.hp : null,
          cardsPlayed: sum.cardsPlayed || [], bound: (sum.bound || []).map(b => (b && b.cardId) || b),
          sky: sky ? { date: sky.date, moonStar: sky.moon && sky.moon.star, moonSeason: sky.moon && sky.moon.season, lit: sky.moon && sky.moon.lit, retro: sky.retro } : null,
          weather: s.weather || null,
          weatherSource: (function () { try { return s.weather ? SB.weather.get(SB.meta.today()).source : null; } catch (e) { return null; } })()
        }, extra || {}));
      } catch (e) { return null; }
    },
    queued() { return readQ(); },
    all() { return readA(); },
    // the whole log as one compact JSON text to send: game, version, when, and every record (oldest first)
    exportText() {
      const recs = readA();
      return JSON.stringify({ game: 'Skybind', version: SB.VERSION, exportedAt: new Date().toISOString(),
        where: (typeof location !== 'undefined' && location.hostname) || 'unknown', count: recs.length,
        first: recs.length ? recs[0].at : null, last: recs.length ? recs[recs.length - 1].at : null, records: recs });
    },
    hasDb() { return !!db; }
  };
  if (typeof window !== 'undefined') { try { window.addEventListener('pagehide', () => SB.log.flush()); } catch (e) { /* ignore */ } }
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
