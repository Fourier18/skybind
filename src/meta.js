/* Skybind meta (agent C): the save, collection, deck, Skyglass, merges, daily streak, bounty, current expedition.
   Save schema v1 (contract section 10), localStorage key 'skybind.save.v1', guarded with a memory fallback. */
(function (SB) {
  'use strict';
  const KEY = 'skybind.save.v1';
  let memSave = null;          // memory fallback when localStorage throws or is missing
  let storageOk = null;

  function store() {
    if (storageOk === false) return null;
    try {
      const ls = (typeof localStorage !== 'undefined') ? localStorage : null;
      if (!ls) { storageOk = false; return null; }
      if (storageOk === null) { const k = '__sb_test__'; ls.setItem(k, '1'); ls.removeItem(k); }
      storageOk = true; return ls;
    } catch (e) { storageOk = false; return null; }
  }

  function defaultSettings() {
    return { music: 0.7, sfx: 0.9, speed: 1, clock: true, driftBody: 'moon', reducedMotion: false,
      test: { offsetDays: 0, forceFull: false, forceNew: false, forceMercury: false, forceMars: false } };
  }
  function starterTactics() { return (SB.cards && SB.cards.STARTER_TACTICS || []).slice(); }
  function starterCreatures() { return (SB.cards && SB.cards.STARTER_CREATURES || []).slice(); }

  // Deck entry ids: CardInstance uid | 'loaner:<cardId>:<n>' | 'tactic:<cardId>:<n>'
  function starterDeck() {
    const deck = [], cnt = {};
    starterCreatures().forEach(id => { cnt[id] = (cnt[id] || 0); deck.push('loaner:' + id + ':' + cnt[id]++); });
    const tc = {};
    starterTactics().forEach(id => { tc[id] = (tc[id] || 0); deck.push('tactic:' + id + ':' + tc[id]++); });
    return deck.slice(0, 20);
  }

  function fresh() {
    return { v: 1, created: new Date().toISOString(), skyglass: 0, collection: [], tactics: starterTactics(),
      deck: starterDeck(), leader: 'vivi', unlocked: { mizore: false }, expeditionsDone: 0, fights: 0,
      firstMergeDone: false, tutorialDone: false, seenTips: {}, ladder: { cleared: 0, wins: 0 },
      daily: { doneDate: null, streak: 0, lastDate: null }, bounty: { date: null, done: false }, current: null,
      settings: defaultSettings() };
  }

  function parse(id) {
    if (typeof id !== 'string') return null;
    const m = /^(loaner|tactic):([^:]+):(\d+)$/.exec(id);
    if (m) return { kind: m[1], cardId: m[2], n: +m[3] };
    return { kind: 'uid', uid: id };
  }
  function entryValid(s, id) {
    const p = parse(id); if (!p) return false;
    if (p.kind === 'loaner') return !!(SB.cards && SB.cards.get(p.cardId));
    if (p.kind === 'tactic') return s.tactics.filter(t => t === p.cardId).length > p.n;
    return s.collection.some(c => c.uid === p.uid);
  }
  // A loaner entry not yet in the deck: the starter list's projections, any copy number.
  function freeLoaner(s, preferCardId) {
    const ids = starterCreatures();
    const order = preferCardId ? [preferCardId].concat(ids) : ids;
    for (const cid of order) {
      for (let n = 0; n < 12; n++) { const e = 'loaner:' + cid + ':' + n; if (s.deck.indexOf(e) < 0) return e; }
    }
    return null;
  }

  // Fill missing fields after load so older or partial saves still run.
  function repair(s) {
    const d = fresh();
    if (!s || typeof s !== 'object' || s.v !== 1) return d;
    for (const k in d) if (s[k] === undefined) s[k] = d[k];
    s.settings = Object.assign(defaultSettings(), s.settings || {});
    s.settings.test = Object.assign(defaultSettings().test, s.settings.test || {});
    s.daily = Object.assign(d.daily, s.daily || {});
    s.bounty = Object.assign(d.bounty, s.bounty || {});
    s.unlocked = Object.assign(d.unlocked, s.unlocked || {});
    s.seenTips = s.seenTips || {};
    s.ladder = Object.assign({ cleared: 0, wins: 0 }, s.ladder || {});
    // v0.5.0 phase 2: ladder stages 5+ became the Archons; an older save that beat Encores keeps that count aside
    if (!s.ladder.p2) { if ((s.ladder.cleared | 0) > 4) { s.ladder.encores = (s.ladder.cleared | 0) - 4; s.ladder.cleared = 4; } s.ladder.p2 = 1; }
    if (!Array.isArray(s.collection)) s.collection = [];
    if (!Array.isArray(s.tactics)) s.tactics = starterTactics();
    if (!Array.isArray(s.deck) || !s.deck.length) s.deck = starterDeck();
    s.deck = s.deck.filter(id => entryValid(s, id));
    const seen = new Set(); s.deck = s.deck.filter(id => { if (seen.has(id)) return false; seen.add(id); return true; });
    while (s.deck.length < 20) { const l = freeLoaner(s); if (!l) break; s.deck.push(l); }
    if (s.deck.length > 20) s.deck = s.deck.slice(0, 20);
    return s;
  }

  const M = SB.meta = {
    state: null,
    storageOk() { store(); return !!storageOk; },
    load() {
      let s = null;
      const ls = store();
      try { if (ls) { const raw = ls.getItem(KEY); if (raw) s = JSON.parse(raw); } } catch (e) { s = null; }
      if (!s && memSave) { try { s = JSON.parse(memSave); } catch (e) { s = null; } }
      M.state = repair(s);
      return M.state;
    },
    save() {
      if (!M.state) return false;
      let json;
      try { json = JSON.stringify(M.state); } catch (e) { return false; }
      memSave = json;
      const ls = store();
      if (!ls) return false;
      try { ls.setItem(KEY, json); return true; } catch (e) { return false; }
    },
    reset() {
      memSave = null;
      const ls = store();
      try { if (ls) ls.removeItem(KEY); } catch (e) { /* ignore */ }
      M.state = fresh();
      M.save();
      return M.state;
    },
    parse,
    // Resolve one deck entry to what battle.create takes.
    entry(id) {
      const s = M.state, p = parse(id); if (!p) return null;
      if (p.kind === 'loaner') {
        let inst = null;
        try { inst = SB.cards.makeInstance(p.cardId, null, 'sun', { loaner: true, uid: id }); } catch (e) { inst = null; }
        const base = { uid: id, cardId: p.cardId, seasonSign: null, starSign: null, seasonTrue: false, starTrue: false, caughtAt: null, loaner: true };
        return Object.assign(base, inst || {}, { uid: id, cardId: p.cardId, loaner: true });
      }
      if (p.kind === 'tactic') return { uid: id, cardId: p.cardId };
      return s.collection.find(c => c.uid === p.uid) || null;
    },
    deckInstances() {
      if (!M.state) M.load();
      return M.state.deck.map(M.entry).filter(Boolean);
    },
    isInDeck(id) { return M.state.deck.indexOf(id) >= 0; },
    // Adds a kept catch to the collection. It goes into the deck in place of a loaner
    // (same card first, then same lineage, then any), so the deck becomes the player's own.
    addCatch(inst) {
      const s = M.state; if (!inst || !inst.uid) return false;
      if (s.collection.some(c => c.uid === inst.uid)) return false;
      const c = JSON.parse(JSON.stringify(inst)); c.loaner = false;
      if (!c.caughtAt) c.caughtAt = M.today();
      s.collection.push(c);
      const def = SB.cards && SB.cards.get(c.cardId);
      const loanIdx = (pred) => s.deck.findIndex(id => { const p = parse(id); return p.kind === 'loaner' && pred(p); });
      let i = loanIdx(p => p.cardId === c.cardId);
      if (i < 0 && def) i = loanIdx(p => { const d = SB.cards.get(p.cardId); return d && d.lineage === def.lineage; });
      if (i < 0) i = loanIdx(() => true);
      if (i >= 0) s.deck[i] = c.uid;
      M.save();
      return true;
    },
    addTactic(cardId) { if (!cardId) return; M.state.tactics.push(cardId); M.save(); },
    find(uid) { return M.state.collection.find(c => c.uid === uid) || null; },
    mergeCheck(uidA, uidB) {
      const a = M.find(uidA), b = M.find(uidB);
      if (!a || !b || a === b) return { ok: false, reason: 'Pick two different cards' };
      let r = null;
      try { r = SB.cards.mergeCheck(a, b, { firstMergeDone: M.state.firstMergeDone, skyglass: M.state.skyglass }); } catch (e) { r = null; }
      return r || { ok: false, reason: 'These two cannot merge' };
    },
    // Merge two caught cards. Returns { ok, instance, cost, drift, reason }.
    merge(uidA, uidB) {
      const s = M.state;
      const a = M.find(uidA), b = M.find(uidB);
      const chk = M.mergeCheck(uidA, uidB);
      if (!chk.ok) return { ok: false, reason: chk.reason || 'These two cannot merge' };
      const cost = chk.cost || 0;
      if (s.skyglass < cost) return { ok: false, reason: 'Needs ' + cost + ' Skyglass' };
      let out = Object.assign({}, SB.cards.merge(a, b) || {});
      if (chk.resultId) out.cardId = chk.resultId;
      if (!out.uid || out.uid === a.uid || out.uid === b.uid) out.uid = SB.util.uid();
      out.loaner = false;
      out.seasonTrue = !!(out.seasonTrue || a.seasonTrue || b.seasonTrue);
      out.starTrue = !!(out.starTrue || a.starTrue || b.starTrue);
      if (out.seasonSign === undefined) out.seasonSign = a.seasonSign;
      if (out.starSign === undefined) out.starSign = a.starSign;
      if (!out.caughtAt) out.caughtAt = a.caughtAt;
      // sky marks (agent F) survive a merge: the child keeps both parents' marks
      ['marks', 'markKinds'].forEach(k => {
        const u = [];
        [out[k], a[k], b[k]].forEach(list => (Array.isArray(list) ? list : []).forEach(m => { if (u.indexOf(m) < 0) u.push(m); }));
        if (u.length) out[k] = u; else delete out[k];
      });
      s.skyglass -= cost;
      s.collection = s.collection.filter(c => c.uid !== a.uid && c.uid !== b.uid);
      s.collection.push(out);
      // Deck: the merged card takes A's slot (or B's); the other slot gets a spare catch or a loaner.
      const ia = s.deck.indexOf(a.uid), ib = s.deck.indexOf(b.uid);
      const fill = (i, cardId) => {
        const spare = s.collection.find(c => c.uid !== out.uid && s.deck.indexOf(c.uid) < 0);
        const def = SB.cards.get(cardId); let pref = null;
        if (def && def.lineage) { const t1 = SB.cards.list(d => d.lineage === def.lineage && d.tier === 1)[0]; pref = t1 && t1.id; }
        s.deck[i] = spare ? spare.uid : (freeLoaner(s, pref) || s.deck[i]);
      };
      if (ia >= 0 && ib >= 0) { s.deck[ia] = out.uid; fill(ib, b.cardId); }
      else if (ia >= 0) s.deck[ia] = out.uid;
      else if (ib >= 0) s.deck[ib] = out.uid;
      const wasFirst = !s.firstMergeDone;
      s.firstMergeDone = true;
      M.save();
      if (SB.log) SB.log.record('merge', { from: [a.cardId, b.cardId], to: out.cardId, cost, drift: !!chk.drift, first: wasFirst, skyglassLeft: s.skyglass });
      return { ok: true, instance: out, cost, drift: !!chk.drift, star: !!chk.star, first: wasFirst };
    },
    // Deck swap: put inId (a collection uid, 'tactic:..' or 'loaner:..' entry) in place of deck entry outId. Deck stays 20.
    swapDeck(outId, inId) {
      const s = M.state;
      const i = s.deck.indexOf(outId);
      if (i < 0 || !inId || outId === inId) return false;
      if (!entryValid(s, inId)) return false;
      const j = s.deck.indexOf(inId);
      if (j >= 0) { s.deck[j] = outId; s.deck[i] = inId; } else s.deck[i] = inId;
      M.save();
      return true;
    },
    // What can go into the deck that isn't in it: caught creatures, owned tactic copies, one loaner per starter card.
    bench() {
      const s = M.state, out = [];
      s.collection.forEach(c => { if (s.deck.indexOf(c.uid) < 0) out.push(c.uid); });
      const tc = {};
      s.tactics.forEach(id => { tc[id] = (tc[id] || 0); const e = 'tactic:' + id + ':' + tc[id]++; if (s.deck.indexOf(e) < 0) out.push(e); });
      const seenL = {};
      starterCreatures().forEach(id => {
        if (seenL[id]) return; seenL[id] = 1;
        for (let n = 0; n < 12; n++) { const e = 'loaner:' + id + ':' + n; if (s.deck.indexOf(e) < 0) { out.push(e); break; } }
      });
      return out;
    },
    addSkyglass(n) { M.state.skyglass = Math.max(0, (M.state.skyglass | 0) + Math.round(n || 0)); M.save(); return M.state.skyglass; },
    today() { return SB.util.addDays(SB.util.dateKey(), (M.state && M.state.settings.test.offsetDays) | 0); },
    dailyDone() { return M.state.daily.doneDate === M.today(); },
    // Daily streak: call when the day's daily expedition ends (complete or lost).
    finishDaily() {
      const d = M.state.daily, t = M.today();
      if (d.lastDate === t) { d.doneDate = t; M.save(); return d.streak; }
      d.streak = (d.lastDate === SB.util.addDays(t, -1)) ? (d.streak | 0) + 1 : 1;
      d.lastDate = t; d.doneDate = t;
      M.save();
      return d.streak;
    },
    // Streak shown today: 0 once a day was missed.
    streak() {
      const d = M.state.daily, t = M.today();
      if (d.lastDate === t || d.lastDate === SB.util.addDays(t, -1)) return d.streak | 0;
      return 0;
    },
    bountyDone() { const b = M.state.bounty; return b.date === M.today() && !!b.done; },
    // Checks a bound instance against today's bounty; pays once per day. Returns the reward or 0.
    checkBounty(inst, skyDay) {
      if (M.bountyDone() || !SB.expedition || !SB.expedition.bounty) return 0;
      let b = null; try { b = SB.expedition.bounty(skyDay || SB.sky.today()); } catch (e) { b = null; }
      if (!b || typeof b.test !== 'function') return 0;
      let ok = false; try { ok = !!b.test(inst); } catch (e) { ok = false; }
      if (!ok) return 0;
      const reward = b.reward || 100;
      M.state.bounty = { date: M.today(), done: true, id: b.id };
      M.state.skyglass += reward;
      M.save();
      return reward;
    },
    // Saved after every node by the ui.
    setCurrent(exp) { M.state.current = exp || null; M.save(); },
    // First time a tip id is seen: true (and marks it seen).
    tip(id) { if (M.state.seenTips[id]) return false; M.state.seenTips[id] = 1; M.save(); return true; },

    // ---- deck codes for friend battles (no server) ----
    // Code = 'SKY-' + base64url of bytes: [version 1, leader index, 20 x 16-bit card hash, 16-bit checksum].
    // A card hash is SB.util.hash('card:' + id) & 0xffff, so codes stay valid when new cards are added.
    deckCode(deckIds, leader) {
      const s = M.state;
      const ids = deckIds || (s ? M.deckInstances().map(e => e && e.cardId) : []);
      const ld = LEADERS.indexOf(leader || (s && s.leader) || 'vivi');
      const bytes = [CODE_V, ld < 0 ? 0 : ld];
      ids.forEach(id => { const x = cardHash(id); bytes.push(x >> 8, x & 255); });
      const c = checksum(bytes); bytes.push(c >> 8, c & 255);
      return 'SKY-' + b64enc(bytes);
    },
    // readDeckCode(text) -> { ok: true, cards: [20 cardIds], leader } | { ok: false, reason }
    readDeckCode(text) {
      let t = String(text == null ? '' : text).replace(/\s+/g, '');
      if (!t) return { ok: false, reason: 'Paste a deck code first.' };
      t = t.replace(/^sky-?/i, '');
      let bytes;
      try { bytes = b64dec(t); } catch (e) { bytes = null; }
      const notCode = { ok: false, reason: 'That isn\u2019t a Skybind deck code. Ask your friend to copy it again.' };
      if (!bytes || bytes.length < 4) return notCode;
      const body = bytes.slice(0, bytes.length - 2);
      const c = (bytes[bytes.length - 2] << 8) | bytes[bytes.length - 1];
      if (checksum(body) !== c) {
        if (bytes[0] > CODE_V && bytes[0] < 16 && bytes.length >= 40) return { ok: false, reason: 'That code is from a newer version of Skybind.' };
        if (bytes[0] === CODE_V && bytes.length >= 8) return { ok: false, reason: 'That code is damaged or cut short (a letter is missing or changed). Copy it again.' };
        return notCode;
      }
      if (bytes[0] !== CODE_V) return { ok: false, reason: 'That code is from a different version of Skybind.' };
      const n = (body.length - 2) / 2;
      if (n !== 20) return { ok: false, reason: 'A deck code holds 20 cards; this one holds ' + Math.max(0, Math.floor(n)) + '.' };
      const leader = LEADERS[body[1]];
      if (!leader) return { ok: false, reason: 'That code names a leader this version doesn\u2019t know.' };
      const table = hashTable();
      const cards = [];
      for (let i = 2; i < body.length; i += 2) {
        const id = table[(body[i] << 8) | body[i + 1]];
        if (!id) return { ok: false, reason: 'That deck has a card this version of Skybind doesn\u2019t know.' };
        cards.push(id);
      }
      return { ok: true, cards, leader };
    }
  };

  const CODE_V = 1;
  const LEADERS = ['vivi', 'mizore', 'nyx', 'tomoe'];
  function cardHash(id) { return SB.util.hash('card:' + id) & 0xffff; }
  function checksum(bytes) { return SB.util.hash('sb-deck:' + bytes.join(',')) & 0xffff; }
  let hashTab = null;
  function hashTable() {
    if (hashTab) return hashTab;
    const t = {};
    const all = (SB.cards && SB.cards.ALL) || {};
    Object.keys(all).forEach(id => { t[cardHash(id)] = id; });
    hashTab = t;
    return t;
  }
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function b64enc(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
      const n = (a << 16) | ((b || 0) << 8) | (c || 0);
      out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
      if (b !== undefined) out += B64[(n >> 6) & 63];
      if (c !== undefined) out += B64[n & 63];
    }
    return out;
  }
  function b64dec(str) {
    str = str.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const out = [];
    let buf = 0, bits = 0;
    for (const ch of str) {
      const v = B64.indexOf(ch);
      if (v < 0) throw new Error('bad char');
      buf = (buf << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
    }
    return out;
  }
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
