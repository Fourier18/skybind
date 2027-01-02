/* Skybind AI (agent B): the opponent's planner (one-clash lookahead), the mid-skill player policy the bot
   uses, a fast greedy policy, and the Second Wind check. Pure; runs in Node and the browser. */
(function (SB) {
  'use strict';

  // Search settings per level. 'player' is the mid-skill policy the Node bot plays for the human side.
  const LEVELS = {
    rival: { beam: 1, seed: false, wDmg: 3.0, wHp: 2.6, wUnit: 1.0, wThreat: 0.7, wHand: 0.6, maxSims: 160 },
    boss: { beam: 2, seed: false, wDmg: 3.4, wHp: 2.6, wUnit: 1.0, wThreat: 0.8, wHand: 0.6, maxSims: 320 },
    player: { beam: 1, wDmg: 3.0, wHp: 2.6, wUnit: 1.0, wThreat: 0.7, wHand: 0.6, maxSims: 160 },
    casual: { beam: 1, noHold: true, wDmg: 3.0, wHp: 2.6, wUnit: 1.0, wThreat: 0.7, wHand: 0.6, maxSims: 80 },
    strong: { beam: 3, wDmg: 3.2, wHp: 2.6, wUnit: 1.0, wThreat: 0.8, wHand: 0.6, maxSims: 480 }
  };

  const B = () => SB.battle;
  const D = (id) => SB.cards.get(id);
  const other = (side) => side === 'p' ? 'e' : 'p';
  const has = (u, t) => u.traits.indexOf(t) >= 0;

  // ---- Finisher use rule (plan): meter full and it would shatter at least one creature or deal 4+ to the leader ----
  function finisherChoice(s, side) {
    const S = s[side], F = B().finOf ? B().finOf(s, side) : B().FINISHERS[S.leader];
    if (!F || S.finisher < B().METER_MAX) return null;
    const q = side === 'p' ? s.queued : s.ePlan;
    if (q.some(a => a.kind === 'finisher')) return null;
    const op = s[other(side)];
    const wild = !op.leader;
    if (F.always) {   // an Archon's Decree: fired as soon as it is ready
      if (F.target !== 'enemyCreature') return { kind: 'finisher' };
      let best = -1, bv = -1; op.lanes.forEach((u, l) => { if (u && u.power * 2 + u.guard > bv) { bv = u.power * 2 + u.guard; best = l; } });
      return best >= 0 ? { kind: 'finisher', target: { side: other(side), lane: best } } : null;
    }
    const shatterable = (dmg) => op.lanes.map((u, l) => (u && u.guard - Math.max(0, dmg - B().reduction(u)) <= 0) ? l : -1).filter(l => l >= 0);
    if (F.allDmg) {
      const n = shatterable(F.allDmg).length;
      if (wild) return (s.binds <= 0 && n > 0) ? { kind: 'finisher' } : null;   // a catcher doesn't nuke what it could bind
      if (n >= 1 || (F.leaderDmg || 0) >= 4) return { kind: 'finisher' };
      return null;
    }
    if (F.dmg) {
      const ls = shatterable(F.dmg);
      if (wild) return null;
      if (!ls.length) return null;
      let best = ls[0], bv = -1;
      ls.forEach(l => { const u = op.lanes[l]; const v = u.power * 2 + u.maxGuard + (u.tier === 3 || u.tier === 'drift' || u.tier === 'star' ? 10 : 0); if (v > bv) { bv = v; best = l; } });
      return { kind: 'finisher', target: { side: other(side), lane: best } };
    }
    if (F.leaderDmg) return op.leader && F.leaderDmg >= 4 ? { kind: 'finisher' } : null;
    if (F.heal) return (S.maxHp - S.hp >= 5 || S.hand.length <= 1) ? { kind: 'finisher' } : null;
    return null;
  }

  // ---- scoring a simulated state from one side's view ----
  function unitVal(u) {
    return 1 + u.power * 1.2 + Math.max(0, u.guard) * 0.5 + (has(u, 'pierce') ? 1.5 : 0) +
      ((has(u, 'tide') || has(u, 'deeptide')) ? 0.5 : 0) + ((has(u, 'bulwark') || has(u, 'aegis')) ? 0.8 : 0) + (has(u, 'chorus') ? 1 : 0);
  }
  function scoreRival(c, side, W) {
    const me = c[side], op = c[other(side)];
    if (c.over) {
      const won = (c.over === 'win') === (side === 'p');
      return won ? 1000 + me.hp : -1000 + me.hp;
    }
    let sc = W.wDmg * (op.maxHp - op.hp) - W.wHp * (me.maxHp - me.hp);
    const late = c.turn / c.maxTurns;
    sc += (me.hp - op.hp) * late * 1.2;
    for (let l = 0; l < 3; l++) {
      const a = me.lanes[l], b = op.lanes[l];
      if (a) sc += W.wUnit * unitVal(a);
      if (b) sc -= W.wUnit * unitVal(b);
      if (a && !b) sc += W.wThreat * a.power;
      if (b && !a) sc -= W.wThreat * b.power;
    }
    sc += W.wHand * Math.min(me.hand.length, 6);
    sc += 0.25 * me.finisher - 0.25 * op.finisher;
    return sc;
  }
  function scoreWild(c, base, W) {
    const me = c.p;
    if (c.over === 'loss') return -1000;
    let sc = -1.5 * (me.maxHp - me.hp);
    const bindsLeft = c.binds;
    me.lanes.forEach(u => { if (u) sc += 0.4 * unitVal(u); });
    sc += 0.4 * Math.min(me.hand.length, 6);
    const shattered = c.stats.wildShattered - base.stats.wildShattered;
    // a catcher spares what it could bind, but not as dawn nears: a wild creature left standing at dawn flees anyway
    const turnsLeft = c.maxTurns - c.turn;
    sc += shattered * (bindsLeft > 0 ? (turnsLeft >= 2 ? -22 : turnsLeft === 1 ? -6 : 4) : 12);
    let bindable = 0;
    c.e.lanes.forEach((u, l) => {
      if (!u) return;
      if (c.bindable[l]) { bindable++; sc += bindsLeft >= bindable ? 15 : 3; }
      else sc += Math.min(u.maxGuard - u.guard, u.maxGuard) * 1.2 - (u.power * 0.3);
    });
    if (c.over === 'win') sc += bindsLeft > 0 ? 6 : 25;
    if (c.over === 'flee') sc -= 5;
    return sc;
  }

  // ---- candidate actions ----
  function candidates(base, side, wildP) {
    const S = base[side], q = side === 'p' ? base.queued : base.ePlan;
    const out = [];
    const sl = side === 'p' ? base.starlight : base.e.sl;
    S.hand.forEach(h => {
      if (h.cost > sl) return;
      const d = D(h.cardId);
      if (!d) return;
      if (d.kind === 'creature') {
        const val = d.power + d.guard;
        for (let l = 0; l < 3; l++) {
          const own = S.lanes[l];
          if (own) {
            const ov = own.power + Math.max(0, own.guard);
            if (ov >= val * 0.8) continue;    // only replace a clearly weaker creature
          }
          out.push({ kind: 'creature', uid: h.uid, cardId: h.cardId, lane: l });
        }
      } else {
        B().legalSide(base, side).hand[h.uid].targets.forEach(t => {
          if (t && t.to) t.to.forEach(to => out.push({ kind: 'tactic', uid: h.uid, cardId: h.cardId, target: { side: t.side, lane: t.lane }, lane: to }));
          else if (t && typeof t === 'object') out.push({ kind: 'tactic', uid: h.uid, cardId: h.cardId, target: { side: t.side, lane: t.lane } });
          else out.push({ kind: 'tactic', uid: h.uid, cardId: h.cardId, target: t });
        });
      }
    });
    if (wildP) S.lanes.forEach((u, l) => { if (u) out.push({ kind: 'hold', lane: l }); });   // Hold a creature already on the board (as the UI allows)
    void q;
    return out;
  }
  function applyAct(c, side, a) {
    if (a.kind === 'hold') { if (c.p.hold[a.lane]) return false; return B().toggleHold(c, a.lane).ok; }
    return B().queueSide(c, side, a).ok;
  }
  function conflicts(plan, a) {
    for (const x of plan) {
      if (a.kind === 'hold') { if (x.kind === 'hold' && x.lane === a.lane) return true; continue; }
      if (x.uid && x.uid === a.uid) return true;
      if (a.kind === 'creature' && x.kind === 'creature' && x.lane === a.lane) return true;
    }
    return false;
  }

  // ---- the planner ----
  function plan(s, side, level) {
    if (!s || s.over) return [];
    side = side || 'e';
    if (level === 'wild' || (side === 'e' && !s.e.leader)) return [];
    if (level === 'fast') return fastPlan(s, side);
    const W = LEVELS[level] || LEVELS.rival;
    const wildP = side === 'p' && !s.e.leader;
    const pre = [];
    const base = B().clone(s);
    base._sim = true;
    if (side === 'p') { base.ePlan = []; base.e.sl = 0; } else { base.queued = []; }
    // binds first (a mid-skill catcher always binds what it can)
    if (wildP) {
      for (let l = 0; l < 3; l++) {
        if (base.bindable[l] && base.e.lanes[l] && base.binds > 0 && base.starlight >= 1) {
          B().bind(base, l); pre.push({ kind: 'bind', lane: l });
        }
      }
      if (base.over) return pre;
    }
    const fin = finisherChoice(base, side);
    if (fin) { B().queueSide(base, side, fin); pre.push(fin); }
    const cands = candidates(base, side, wildP && !W.noHold);
    const evalPlan = (pl) => {
      const c = B().clone(base);
      for (const a of pl) if (!applyAct(c, side, a)) return -Infinity;
      B().clash(c);
      return wildP ? scoreWild(c, base, W) : scoreRival(c, side, W);
    };
    let sims = 0;
    let beam = [{ plan: [], score: evalPlan([]) }];
    // seed: the fast heuristic's plan (minus binds/finisher, already applied), so the search starts no worse
    const seed = W.seed === false ? [] : fastPlan(base, side).filter(a => a.kind !== 'bind' && a.kind !== 'finisher');
    const seedOk = [];
    for (const a of seed) { if (!conflicts(seedOk, a)) seedOk.push(a); }
    if (seedOk.length) { const sc = evalPlan(seedOk); sims++; if (sc > -Infinity) beam.push({ plan: seedOk, score: sc }); }
    beam.sort((x, y) => y.score - x.score);
    beam = beam.slice(0, Math.max(1, W.beam));
    let best = beam[0];
    for (let depth = 0; depth < 8; depth++) {
      const next = [];
      for (const node of beam) {
        for (const a of cands) {
          if (conflicts(node.plan, a)) continue;
          if (sims >= W.maxSims) break;
          const pl = node.plan.concat([a]);
          const sc = evalPlan(pl); sims++;
          if (sc > node.score + 0.01) next.push({ plan: pl, score: sc });
        }
      }
      if (!next.length) break;
      next.sort((x, y) => y.score - x.score);
      // dedupe equal plans reached in another order
      const seen = {}; beam = [];
      for (const n of next) {
        const k = n.plan.map(a => (a.uid || 'h') + ':' + a.lane + ':' + (a.target && a.target.lane)).sort().join('|');
        if (seen[k]) continue; seen[k] = 1; beam.push(n);
        if (beam.length >= W.beam) break;
      }
      if (beam[0].score > best.score) best = beam[0];
      if (sims >= W.maxSims) break;
    }
    return pre.concat(best.plan);
  }

  // ---- fast greedy policy (no simulation): Second Wind replays and quick tests ----
  function fastPlan(s, side) {
    const S = s[side], os = other(side), op = s[os];
    let sl = side === 'p' ? s.starlight : s.e.sl;
    const out = [];
    const wild = !op.leader;
    if (side === 'p' && wild) {
      let sl2 = sl, binds = s.binds;
      s.e.lanes.forEach((u, l) => { if (u && s.bindable[l] && binds > 0 && sl2 >= 1) { out.push({ kind: 'bind', lane: l }); binds--; sl2--; } });
      sl = sl2;
    }
    const fin = finisherChoice(s, side);
    if (fin) out.push(fin);
    const lanes = S.lanes.map(u => !!u);
    const hand = S.hand.slice().sort((a, b) => b.cost - a.cost);
    for (const h of hand) {
      if (h.cost > sl) continue;
      const d = D(h.cardId);
      if (d.kind === 'creature') {
        let bestL = -1, bv = -1e9;
        for (let l = 0; l < 3; l++) {
          const own = S.lanes[l];
          if (lanes[l] && !(own && own.power + own.guard < (d.power + d.guard) * 0.7 && !out.some(a => a.kind === 'creature' && a.lane === l))) continue;
          const foe = op.lanes[l];
          let v = foe ? (SB.beats(d.element, foe.element) ? 4 : 0) + (SB.beats(foe.element, d.element) ? -3 : 0) + 2 : (op.leader ? 3 : -2);
          if (own) v -= 1;
          if (v > bv) { bv = v; bestL = l; }
        }
        if (bestL >= 0) { out.push({ kind: 'creature', uid: h.uid, cardId: h.cardId, lane: bestL }); lanes[bestL] = true; sl -= h.cost; }
      } else {
        const tg = B().tacticTarget(s, d);
        let act = null;
        if (tg === 'enemyCreature') {
          let bl = -1, bv = -1;
          op.lanes.forEach((u, l) => { if (!u) return; const kill = u.guard - Math.max(0, 3 - B().reduction(u)) <= 0; const v = (kill ? 10 : 0) + u.power; if (wild && kill && s.binds > 0) return; if (v > bv) { bv = v; bl = l; } });
          if (bl >= 0) act = { kind: 'tactic', uid: h.uid, cardId: h.cardId, target: { side: os, lane: bl } };
        } else if (tg === 'ownCreature') {
          let bl = -1, bv = 1e9;
          S.lanes.forEach((u, l) => { if (u && op.lanes[l] && u.guard < bv) { bv = u.guard; bl = l; } });
          if (bl >= 0) act = { kind: 'tactic', uid: h.uid, cardId: h.cardId, target: { side: side, lane: bl } };
        } else if (tg === 'enemyLeader') {
          if (op.leader) act = { kind: 'tactic', uid: h.uid, cardId: h.cardId, target: 'leader' };
        } else if (tg === 'none') {
          if (h.cardId === 'starchart') { if (S.hand.length <= 4) act = { kind: 'tactic', uid: h.uid, cardId: h.cardId, target: 'none' }; }
          else if (h.cardId === 'flarenova') { const n = op.lanes.filter(Boolean).length + (s.fx.mars ? S.lanes.filter(Boolean).length : 0); if (n >= 2 && !(wild && s.binds > 0 && !s.fx.mars)) act = { kind: 'tactic', uid: h.uid, cardId: h.cardId, target: 'none' }; }
          else if (h.cardId === 'meteorlance') { if (S.maxHp - S.hp >= 4) act = { kind: 'tactic', uid: h.uid, cardId: h.cardId, target: 'none' }; }
        }
        if (act) { out.push(act); sl -= h.cost; }
      }
    }
    return out;
  }

  // ---- Second Wind check: 40 greedy replays from the moment of the loss, 250 ms budget ----
  function secondWind(s, opts) {
    opts = opts || {};
    const hp = opts.hp == null ? 3 : opts.hp, redraw = opts.redraw == null ? 4 : opts.redraw;
    const N = opts.replays || 40, budget = opts.budgetMs || 250;
    const t0 = Date.now();
    if (!s || s.over !== 'loss' || s.turn >= s.maxTurns) return { winRate: 0, offer: false, runs: 0, reason: 'No turns left' };
    let wins = 0, runs = 0;
    for (let i = 0; i < N; i++) {
      if (Date.now() - t0 > budget) return { winRate: runs ? wins / runs : 0, offer: false, runs: runs, timedOut: true };
      const c = B().clone(s);
      c._sim = true; c.eLevel = 'fast';
      c.rs = (s.rs ^ SB.util.hash('sw' + i)) | 0;
      B().secondWind(c, { hp: hp, redraw: redraw });
      let guard = 0;
      while (!c.over && guard++ < 20) {
        B().startTurn(c);
        if (c.over) break;
        B().autoPlay(c, 'p', 'fast');
        B().clash(c);
      }
      if (c.over === 'win') wins++;
      runs++;
    }
    const winRate = wins / runs;
    return { winRate: winRate, offer: winRate >= 0.3, runs: runs, ms: Date.now() - t0 };
  }

  // ---- learner policy (v0.2.1): an estimate of a new human who doesn't know the rules yet ----
  // Plays affordable cards in random order onto random legal targets (preferring empty lanes for creatures, as the
  // lane glow suggests), Binds a lit creature most of the time (the tutorial teaches it), often misses a ready
  // Finisher, never uses Hold. o.follow (0..1): chance per turn that it follows the game's play hint instead (the
  // hint is the mid-skill plan, SB.ai.hint below). Queues straight onto s for side 'p'. rnd: () -> [0,1).
  function learnerTurn(s, rnd, o) {
    o = o || {};
    if (!s || s.over) return [];
    if (o.follow && rnd() < o.follow) return B().autoPlay(s, 'p', 'player');
    const done = [];
    const wild = !s.e.leader;
    if (wild) {
      for (let l = 0; l < 3; l++) {
        if (s.bindable[l] && s.e.lanes[l] && s.binds > 0 && s.starlight >= 1 && rnd() < (o.bindP == null ? 0.85 : o.bindP)) {
          const ev = B().bind(s, l); if (ev.length) done.push({ kind: 'bind', lane: l });
          if (s.over) return done;
        }
      }
    }
    const L0 = B().legal(s);
    if (L0.finisher && rnd() < (o.finP == null ? 0.5 : o.finP)) { if (B().queueFinisher(s).ok) done.push({ kind: 'finisher' }); }
    for (let k = 0; k < 8; k++) {
      const L = B().legal(s);
      const ids = Object.keys(L.hand).filter(u => L.hand[u].playable);
      if (!ids.length || rnd() < (o.stopP == null ? 0.15 : o.stopP)) break;
      const uid = ids[Math.floor(rnd() * ids.length)];
      const h = s.p.hand.find(x => x.uid === uid), d = D(h.cardId), ts = L.hand[uid].targets;
      let a = null;
      if (d.kind === 'creature') {
        const free = ts.filter(t => t && typeof t === 'object' && !s.p.lanes[t.lane] && !s.queued.some(q => q.kind === 'creature' && q.lane === t.lane));
        const pool = free.length && rnd() < 0.8 ? free : ts.filter(t => t && typeof t === 'object' && !s.queued.some(q => q.kind === 'creature' && q.lane === t.lane));
        if (!pool.length) continue;
        const t = pool[Math.floor(rnd() * pool.length)];
        a = { uid, lane: t.lane, target: { side: 'p', lane: t.lane } };
      } else {
        const t = ts[Math.floor(rnd() * ts.length)];
        if (t && typeof t === 'object' && Array.isArray(t.to)) { if (!t.to.length) continue; a = { uid, lane: t.to[Math.floor(rnd() * t.to.length)], target: { side: 'p', lane: t.lane } }; }
        else a = { uid, target: t, lane: t && typeof t === 'object' ? t.lane : undefined };
      }
      const r = B().queue(s, a);
      if (r.ok) done.push(a);
    }
    return done;
  }

  // ---- play hint (v0.2.1): the mid-skill plan for the player, without changing s ----
  // -> [{ kind: 'bind' | 'finisher' | 'creature' | 'tactic' | 'hold', uid, cardId, lane, target }]
  function hint(s) {
    if (!s || s.over) return [];
    try { const c = B().clone(s); c._sim = true; c.skyLog = null; return plan(c, 'p', 'player') || []; } catch (e) { return []; }
  }

  SB.ai = { plan: plan, secondWind: secondWind, finisherChoice: finisherChoice, LEVELS: LEVELS, _fastPlan: fastPlan, learnerTurn: learnerTurn, hint: hint };
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
