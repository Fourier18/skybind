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
  // v0.4.3: every record also goes to Joshua's Google Form in the background (GitHub Pages and the installed app; the
  // Claude page already has its own database). Unsent records wait on the phone and go when it is back online.
  const FORM = 'https://docs.google.com/forms/d/e/1FAIpQLScaUR_ki4sBqw53oiicYDeNYYXtuatYTSIbqQOokoAD3YgjWg/formResponse';
  const FKEY = 'skybind.playlog.form.v1', FINIT = 'skybind.playlog.formInit.v1', FMAX = 3000;
  let memF = [], sending = false;
  const onClaude = () => { try { return typeof window !== 'undefined' && !!(window.claude && typeof window.claude.use === 'function'); } catch (e) { return false; } };
  function readF() { try { if (typeof localStorage === 'undefined') return memF.slice(); return JSON.parse(localStorage.getItem(FKEY) || '[]') || []; } catch (e) { return memF.slice(); } }
  function writeF(q) { q = q.slice(-FMAX); memF = q; try { if (typeof localStorage !== 'undefined') localStorage.setItem(FKEY, JSON.stringify(q)); } catch (e) { /* full */ } }
  function formQueue(rec) { if (onClaude()) return; try { if (typeof localStorage !== 'undefined' && !localStorage.getItem(FINIT)) return; } catch (e) { /* ignore */ } const q = readF(); q.push(rec); writeF(q); sendForm(); }
  function sendForm() {
    if (sending || onClaude() || typeof fetch !== 'function') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const q = readF(); if (!q.length) return;
    sending = true;
    const rec = q[0];
    const body = 'entry.1989775646=' + encodeURIComponent('Skybind') + '&entry.1667316869=' + encodeURIComponent(rec.v || SB.VERSION) + '&entry.959500977=' + encodeURIComponent(JSON.stringify(rec));
    let p; try { p = fetch(FORM, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, keepalive: body.length < 60000 }); } catch (e) { p = Promise.reject(e); }
    Promise.resolve(p).then(() => {
      const now = readF(); if (now.length && now[0].at === rec.at && now[0].kind === rec.kind) now.shift(); writeF(now);
      sending = false; if (now.length) setTimeout(sendForm, 400);
    }, () => { sending = false; setTimeout(sendForm, 60000); });   // offline or blocked: try again in a minute
  }
  // first open of this version: send the records already on the phone, once
  function formInit() {
    try {
      if (onClaude() || typeof localStorage === 'undefined') return;
      if (!localStorage.getItem(FINIT)) { localStorage.setItem(FINIT, '1'); const have = readA(); if (have.length) writeF(readF().concat(have)); }
      sendForm();
      if (typeof window !== 'undefined') window.addEventListener('online', sendForm);
    } catch (e) { /* never blocks the game */ }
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
    init() { connect(); setTimeout(formInit, 3000); },
    formPending() { return readF().length; },
    record(kind, data) {
      try {
        connect();
        const rec = Object.assign({ at: new Date().toISOString(), v: SB.VERSION, kind }, data || {});
        let clean; try { clean = JSON.parse(JSON.stringify(rec)); } catch (e) { clean = { at: rec.at, v: rec.v, kind, note: 'unserializable' }; }
        const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
        if (db) put(id, clean); else enqueue(id, clean);
        keep(clean);
        formQueue(clean);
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
          hpStart: s.p ? s.p.startHp : null, finisherStart: s.p ? s.p.startFinisher : null,
          foeLeader: s.e && s.e.leader ? s.e.leader : null, foeHpStart: s.e && s.e.leader ? s.e.startHp : null, foeLevel: s.eLevel || null, leader: s.p ? s.p.leader : null,
          cardsPlayed: sum.cardsPlayed || [], bound: (sum.bound || []).map(b => (b && b.cardId) || b),
          sky: sky ? { date: sky.date, moonStar: sky.moon && sky.moon.star, moonSeason: sky.moon && sky.moon.season, lit: sky.moon && sky.moon.lit, retro: sky.retro } : null,
          weather: s.weather || null,
          archon: sum.archon || null,   // v0.5.0: phase reached, damage lost at breaks, turn its beast fell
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
