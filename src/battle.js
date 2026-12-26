/* Skybind battle rules (agent B). Pure and deterministic: a plain-JSON state, the legal plays, and a clash
   step that returns an ordered event list for ui/fx/audio to play back (contract section 6).
   Runs in Node and the browser. All randomness comes from s.rs, a mulberry32 state stored in the battle
   state itself, so a JSON round-trip of the state replays exactly. */
(function (SB) {
  'use strict';

  const HAND_MAX = 6, OPENING = 4, SL_MAX = 6, METER_MAX = 10;
  const WEATHER_FAVOURS = { mild: null, clear: 'fire', heat: 'fire', clouds: 'earth', fog: 'earth', rain: 'water', snow: 'water', wind: 'air', storm: 'air' };

  // Finisher moves. Damage from a Finisher never charges a meter.
  const FINISHERS = {
    vivi: { move: 'Grand Reading', target: 'none', allDmg: 3, leaderDmg: 4, text: '3 damage to every enemy creature and 4 to the enemy leader.' },
    mizore: { move: 'Midnight Broadcast', target: 'none', heal: 5, draw: 2, text: 'Heal your leader 5 and draw 2 cards.' },
    nyx: { move: 'Umbra Cut', target: 'enemyCreature', dmg: 6, text: '6 damage to one enemy creature.' },
    tomoe: { move: 'Last Light', target: 'none', leaderDmg: 4, text: '4 damage to the enemy leader.' }
  };

  function def(id) { return SB.cards.get(id); }
  function other(side) { return side === 'p' ? 'e' : 'p'; }

  // ---- RNG kept in the state (same algorithm as SB.util.rng) ----
  function rnd(s) {
    let a = s.rs = (s.rs + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function shuffleIn(s, arr) {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd(s) * (i + 1)); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
    return arr;
  }

  // ---- Sky / weather effects for this fight ----
  // Sky effects come from SB.sky.effects (agent F: the base flags plus the day's sky events, the same for
  // every player); levels: 1 = the usual effect, 2 = doubled (supermoon, super new moon, station days).
  function effectsFor(mode, sky, weather) {
    const fx = { discount: null, full: false, newMoon: false, mercury: false, mars: false, favour: null,
      fullLv: 0, newLv: 0, mercuryLv: 0, marsLv: 0, power: {}, cost: {}, strikeBonus: 0, drawBonus: 0, darkGuard: 0, festival: null, eventBanners: [], events: [] };
    if (mode !== 'tutorial' && sky) {
      fx.discount = sky.discountElement || null;
      let E = null;
      try { E = SB.sky && typeof SB.sky.effects === 'function' ? SB.sky.effects(sky) : null; } catch (e) { E = null; }
      if (E) {
        fx.fullLv = E.full || 0; fx.newLv = E.newMoon || 0; fx.mercuryLv = E.mercury || 0; fx.marsLv = E.mars || 0;
        fx.power = Object.assign({}, E.powerByElement || {}); fx.cost = Object.assign({}, E.costByElement || {});
        fx.strikeBonus = E.strikeBonus || 0; fx.drawBonus = E.drawBonusTurn1 || 0; fx.darkGuard = E.darkmoonGuard || 0;
        fx.festival = E.festivalElement || null; fx.eventBanners = (E.banners || []).slice(); fx.events = (E.events || []).slice();
      } else {
        fx.fullLv = sky.moon && sky.moon.isFull ? 1 : 0;
        fx.newLv = sky.moon && sky.moon.isNew ? 1 : 0;
        fx.mercuryLv = sky.retro && sky.retro.mercury ? 1 : 0;
        fx.marsLv = sky.retro && sky.retro.mars ? 1 : 0;
      }
      fx.full = fx.fullLv > 0; fx.newMoon = fx.newLv > 0; fx.mercury = fx.mercuryLv > 0; fx.mars = fx.marsLv > 0;
    }
    if (mode !== 'tutorial' && weather) {
      const kind = typeof weather === 'string' ? weather : weather.kind;
      let fav;
      try { fav = SB.weather && typeof SB.weather.favours === 'function' ? SB.weather.favours(kind) : undefined; } catch (e) { fav = undefined; }
      fx.favour = fav !== undefined ? (fav || null) : (WEATHER_FAVOURS[kind] || null);
      fx.weatherKind = kind;
    }
    return fx;
  }
  function bannersFor(s) {
    const b = [], fx = s.fx, E = SB.ELEMENTS;
    if (fx.discount && E[fx.discount]) {
      let star = '';
      if (s.sky && s.sky.moon && s.sky.moon.star) {
        const c = (SB.CONSTELLATIONS || []).find(x => x.id === s.sky.moon.star);
        if (c) star = 'Moon among ' + c.name + '\u2019s stars: ';
      }
      b.push(star + E[fx.discount].name + ' costs 1 less');
    } else if (s.sky && s.mode !== 'tutorial' && s.sky.moon && s.sky.moon.star === 'ophiuchus') {
      b.push('Moon in Ophiuchus: no discount today');
    }
    const lv = k => fx[k] || (fx[k.replace('Lv', '')] ? 1 : 0);
    if (lv('fullLv') >= 2) b.push('Supermoon: Moon cards +' + (TF('moonlit') * 2) + ' power');
    else if (fx.full) b.push('Full moon: Moon cards +2 power');
    if (fx.newMoon && s.mode === 'wild') b.push(lv('newLv') >= 2 ? 'Super new moon: wild creatures +1 power, +1 guard' : 'New moon: wild creatures +1 power');
    if (lv('mercuryLv') >= 2) b.push('Mercury stands still: bottom draws on turns 3 and 5');
    else if (fx.mercury) b.push('Mercury retrograde: bottom draw on turn 3');
    if (lv('marsLv') >= 2) b.push('Mars stands still: Strikes defend, +2 stronger');
    else if (fx.mars) b.push('Mars retrograde: Strikes turn defensive');
    // the day's other sky events (festivals, meteor showers, conjunctions, eclipses, stations of other planets)
    (fx.eventBanners || []).forEach(t => { if (/^(Supermoon|Super new moon|Mercury stands still|Mars stands still)/.test(t)) return; if (b.indexOf(t) < 0) b.push(t); });
    if (fx.favour && E[fx.favour]) {
      const k = fx.weatherKind ? fx.weatherKind[0].toUpperCase() + fx.weatherKind.slice(1) : 'Weather';
      b.push(k + ': ' + E[fx.favour].name.toLowerCase() + ' creatures +1 power');
    }
    return b;
  }

  // ---- Costs and units ----
  function costOf(s, cardId) {
    const d = def(cardId);
    if (!d) return 99;
    let c = d.cost;
    if (d.kind === 'creature' && s.fx.discount && d.element === s.fx.discount) c -= 1;
    if (d.kind === 'creature' && s.fx.cost && s.fx.cost[d.element]) c += s.fx.cost[d.element];
    return Math.max(1, c);
  }
  function has(u, t) { return u.traits.indexOf(t) >= 0; }
  function TF(k) { return SB.cards.TRAIT_FX[k]; }
  function basePower(s, side, u) {
    const d = def(u.cardId);
    let p = d.power;
    if (u.loaner) p = Math.max(1, p - 1);
    if (s.fx.favour && u.element === s.fx.favour) p += 1;
    if (s.fx.full && (u.element === 'moon' || has(u, 'moonlit'))) p += TF('moonlit') * (s.fx.fullLv >= 2 ? 2 : 1);   // applied once; doubled at a supermoon
    if (s.fx.newMoon && s.mode === 'wild' && side === 'e') p += 1;          // Darkmoon forms
    if (s.fx.power && s.fx.power[u.element]) p += s.fx.power[u.element];   // sky events: festivals, conjunctions, stations
    return p;
  }
  function refreshPower(s, side, u) {
    u.fresh = u.landedTurn === s.turn;
    let p = basePower(s, side, u);
    if (u.fresh && has(u, 'charge')) p += TF('charge');
    if (u.fresh && has(u, 'starcharge')) p += TF('starcharge');
    u.power = p;
  }
  function makeUnit(s, side, entry, landedTurn) {
    const d = def(entry.cardId);
    const u = {
      uid: entry.uid, cardId: entry.cardId, power: d.power, guard: d.guard, maxGuard: d.guard,
      traits: d.traits.slice(), element: d.element, tier: d.tier, loaner: !!entry.loaner,
      landedTurn: landedTurn, seasonTrue: !!entry.seasonTrue, starTrue: !!entry.starTrue, fresh: false, minG: d.guard
    };
    if (entry.inst) u.inst = entry.inst;
    // sky marks: a marked creature (caught during a sky event) gets +MARK_GUARD guard
    const marks = entry.marks || (entry.inst && entry.inst.marks);
    if (marks && marks.length && !entry.loaner) { const g = SB.cards.MARK_GUARD || 1; u.guard += g; u.maxGuard += g; u.minG = u.guard; u.marked = true; u.markKinds = (entry.markKinds || (entry.inst && entry.inst.markKinds) || []).slice(); }
    // super new moon: Darkmoon forms also +1 guard
    if (side === 'e' && s.mode === 'wild' && s.fx.darkGuard) { u.guard += s.fx.darkGuard; u.maxGuard += s.fx.darkGuard; u.minG = u.guard; }
    refreshPower(s, side, u);
    return u;
  }
  function firstStrike(u) { return has(u, 'firststrike') || (u.fresh && has(u, 'starcharge')); }
  function reduction(u) { return (has(u, 'aegis') ? TF('aegis') : 0) + (has(u, 'bulwark') ? TF('bulwark') : 0); }
  function bindLine(u) { return Math.ceil(u.maxGuard / 2); }

  function entryFrom(x, i, s) {
    if (typeof x === 'string') x = { cardId: x };
    return {
      uid: x.uid || ('c' + i + '_' + Math.floor(rnd(s) * 1e9).toString(36)), cardId: x.cardId,
      loaner: !!x.loaner, seasonTrue: !!x.seasonTrue, starTrue: !!x.starTrue,
      seasonSign: x.seasonSign || null, starSign: x.starSign || null,
      marks: x.loaner ? [] : (x.marks || []).slice(), markKinds: x.loaner ? [] : (x.markKinds || []).slice()
    };
  }
  function sideBlank(leader, hp) {
    return { hp: hp, maxHp: hp, leader: leader, finisher: 0, hand: [], deck: [], deckCount: 0, handCount: 0,
      lanes: [null, null, null], hold: [false, false, false], planned: [false, false, false], plannedPips: 0, plannedTactics: 0, sl: 0 };
  }

  // ---- create ----
  function create(cfg) {
    cfg = cfg || {};
    const mode = cfg.mode || 'rival';
    const seed = (typeof cfg.seed === 'number' ? cfg.seed : SB.util.hash(cfg.seed || 'battle')) >>> 0;
    const tut = mode === 'tutorial';
    const sky = tut ? null : (cfg.sky || null);
    const weather = tut ? null : (cfg.weather == null ? null : (typeof cfg.weather === 'string' ? cfg.weather : cfg.weather.kind));
    const pl = cfg.player || {};
    const foe = cfg.foe || {};
    const wild = mode === 'wild' || tut;
    const s = {
      v: 1, mode: mode, seed: seed, rs: seed | 0, turn: 0,
      maxTurns: cfg.turnLimit || (wild ? 5 : 8),
      starlight: 0, starlightMax: 0, starlightCap: SL_MAX, over: null,
      sky: sky, weather: weather, fx: effectsFor(mode, sky, weather), tutorial: tut,
      p: sideBlank(pl.leader || 'vivi', pl.hp || 20),
      e: sideBlank(wild ? null : (foe.leader || (mode === 'boss' ? 'tomoe' : 'nyx')), wild ? 0 : (foe.hp || 20)),
      eLevel: foe.level || (mode === 'boss' ? 'boss' : mode === 'rival' ? 'rival' : 'wild'),
      queued: [], ePlan: [], binds: wild ? (cfg.binds == null ? (tut ? 1 : 5) : cfg.binds) : 0,
      bindable: [false, false, false], log: [], banners: [], bound: [],
      stats: { dealt: 0, taken: 0, played: [], ePlayed: [], wildShattered: 0, wildTotal: 0, binds: 0, secondWinds: 0 }
    };
    if (pl.maxHp) s.p.maxHp = pl.maxHp;
    if (pl.finisher) s.p.finisher = Math.min(METER_MAX, pl.finisher);
    // decks
    s.p.deck = (pl.deck || []).map((x, i) => entryFrom(x, i, s));
    if (tut) {
      // fixed first deal: Bullmoss plus 3 tactics; no shuffle
      const want = ['bullmoss', 'tideguard', 'starchart', 'guststep'];
      const opening = [];
      want.forEach((id, k) => {
        const i = s.p.deck.findIndex(x => x.cardId === id);
        if (i >= 0) opening.push(s.p.deck.splice(i, 1)[0]);
        else opening.push({ uid: 'tut' + k, cardId: id, loaner: false, seasonTrue: false, starTrue: false });
        // the tutorial Bullmoss always hits for exactly 2 (Ramspark 3 -> 1): it plays as a projection
        if (id === 'bullmoss') opening[opening.length - 1] = Object.assign({}, opening[opening.length - 1], { loaner: true });
      });
      s.p.deck = opening.concat(s.p.deck);
    } else {
      shuffleIn(s, s.p.deck);
    }
    if (!wild) {
      s.e.deck = (foe.deck || []).map((x, i) => entryFrom(x, 100 + i, s));
      shuffleIn(s, s.e.deck);
    } else {
      let list = foe.wild || [];
      if (tut && !list.length) list = [[SB.cards.makeInstance('ramspark', null, 'sun', { uid: 'tut-ramspark', date: '2000-01-01' }), 1]];
      list.forEach((it, i) => {
        let inst, lane;
        if (Array.isArray(it)) { inst = it[0]; lane = it[1]; }
        else if (it && it.instance) { inst = it.instance; lane = it.lane; }
        else { inst = it; lane = it && it.lane; }
        if (typeof inst === 'string') inst = SB.cards.makeInstance(inst, null, 'sun', { uid: 'w' + i });
        if (!inst || !def(inst.cardId)) return;
        if (typeof lane !== 'number' || lane < 0 || lane > 2 || s.e.lanes[lane]) lane = s.e.lanes.findIndex(x => !x);
        if (lane < 0) return;
        const clean = {}; Object.keys(inst).forEach(k => { if (k !== 'lane') clean[k] = inst[k]; });
        const u = makeUnit(s, 'e', { uid: inst.uid, cardId: inst.cardId, seasonTrue: inst.seasonTrue, starTrue: inst.starTrue, marks: inst.marks, markKinds: inst.markKinds, inst: clean }, -1);
        s.e.lanes[lane] = u;
        s.stats.wildTotal++;
      });
    }
    s.p.deckCount = s.p.deck.length; s.e.deckCount = s.e.deck.length;
    s.banners = bannersFor(s);
    return s;
  }

  // ---- drawing ----
  function drawOne(s, side, ev, fromBottom) {
    const S = s[side];
    if (!S.deck.length) return null;
    const x = fromBottom ? S.deck.pop() : S.deck.shift();
    S.deckCount = S.deck.length;
    if (S.hand.length >= HAND_MAX) {
      ev.push({ t: 'draw', side: side, uid: side === 'p' ? x.uid : null, cardId: side === 'p' ? x.cardId : null, fromBottom: !!fromBottom, burned: true });
      S.handCount = S.hand.length;
      return null;
    }
    const h = { uid: x.uid, cardId: x.cardId, cost: costOf(s, x.cardId), loaner: x.loaner, seasonTrue: x.seasonTrue, starTrue: x.starTrue };
    if (x.marks && x.marks.length) { h.marks = x.marks; h.markKinds = x.markKinds || []; }
    if (fromBottom) h.mercury = true;
    S.hand.push(h);
    S.handCount = S.hand.length;
    ev.push({ t: 'draw', side: side, uid: side === 'p' ? x.uid : null, cardId: side === 'p' ? x.cardId : null, fromBottom: !!fromBottom });
    return h;
  }

  // ---- startTurn ----
  function startTurn(s) {
    if (s.over) return [];
    const ev = [];
    s.turn++;
    const sl = Math.min(s.turn, SL_MAX);
    s.starlight = sl; s.starlightMax = sl; s.e.sl = s.e.leader ? sl : 0;
    s.queued = []; s.ePlan = [];
    s.p.hold = [false, false, false];
    ['p', 'e'].forEach(side => s[side].lanes.forEach(u => { if (u) refreshPower(s, side, u); }));
    ev.push({ t: 'turn', n: s.turn, starlight: sl });
    const sides = s.e.leader ? ['p', 'e'] : ['p'];
    // opening hand of 4 on turn 1, then 1 draw every turn (turn 1 included; not in the tutorial's fixed deal)
    if (s.turn === 1) sides.forEach(side => { for (let i = 0; i < OPENING + (s.fx.drawBonus || 0); i++) drawOne(s, side, ev, false); });
    if (!(s.tutorial && s.turn === 1)) {
      const bottom = s.fx.mercury && (s.turn === 3 || (s.turn === 5 && s.fx.mercuryLv >= 2));
      sides.forEach(side => drawOne(s, side, ev, bottom));
    }
    // the opponent plans against the start-of-turn board
    s.e.planned = [false, false, false]; s.e.plannedPips = 0; s.e.plannedTactics = 0;
    if (s.e.leader && SB.ai && typeof SB.ai.plan === 'function') {
      let plan = [];
      try { plan = SB.ai.plan(s, 'e', s.eLevel) || []; } catch (err) { if (typeof console !== 'undefined') console.error('[ai.plan]', err); plan = []; }
      plan.forEach(a => { queueSide(s, 'e', a); });
    }
    ev.push({ t: 'plan', lanes: s.e.planned.slice(), pips: s.e.plannedPips, tactics: s.e.plannedTactics });
    const left = s.maxTurns - s.turn + 1;
    if (!s.tutorial && left <= 3) ev.push({ t: 'dawnWarn', turnsLeft: left });
    pushLog(s, ev);
    return ev;
  }

  // ---- legal plays ----
  function tacticTarget(s, d) { return (d.strike && s.fx.mars && d.targetMars) ? d.targetMars : d.target; }
  function targetsFor(s, side, d) {
    const me = s[side], op = s[other(side)];
    const out = [];
    if (d.kind === 'creature') { for (let l = 0; l < 3; l++) out.push({ side: side, lane: l }); return out; }
    const tg = tacticTarget(s, d);
    if (tg === 'enemyCreature') op.lanes.forEach((u, l) => { if (u) out.push({ side: other(side), lane: l }); });
    else if (tg === 'ownCreature') me.lanes.forEach((u, l) => { if (u) out.push({ side: side, lane: l }); });
    else if (tg === 'enemyLeader') { if (op.leader) out.push('leader'); }
    else if (tg === 'ownCreatureAndEmptyLane') {
      const empty = [0, 1, 2].filter(l => !me.lanes[l]);
      if (empty.length) me.lanes.forEach((u, l) => { if (u) out.push({ side: side, lane: l, to: empty.slice() }); });
    } else out.push('none');
    return out;
  }
  function slOf(s, side) { return side === 'p' ? s.starlight : s.e.sl; }
  function legalSide(s, side) {
    const S = s[side];
    const res = { hand: {}, finisher: false, bind: [], hold: [] };
    S.hand.forEach(h => {
      const d = def(h.cardId);
      const targets = s.over ? [] : targetsFor(s, side, d);
      let reason = '';
      if (s.over) reason = 'The fight is over';
      else if (h.cost > slOf(s, side)) reason = 'Not enough Starlight';
      else if (!targets.length) reason = d.kind === 'tactic' && tacticTarget(s, d) === 'enemyLeader' ? 'No leader to hit' : 'No target';
      res.hand[h.uid] = { playable: !reason, reason: reason, targets: targets, cost: h.cost };
    });
    const q = side === 'p' ? s.queued : s.ePlan;
    res.finisher = !s.over && !!FINISHERS[S.leader] && S.finisher >= METER_MAX && !q.some(a => a.kind === 'finisher');
    if (side === 'p' && (s.mode === 'wild' || s.tutorial) && !s.over) {
      if (s.binds > 0 && s.starlight >= 1) s.e.lanes.forEach((u, l) => { if (u && s.bindable[l]) res.bind.push(l); });
      [0, 1, 2].forEach(l => { if (s.p.lanes[l] || s.queued.some(a => a.kind === 'creature' && a.lane === l)) res.hold.push(l); });
    }
    return res;
  }
  function legal(s) { return legalSide(s, 'p'); }

  // ---- queueing ----
  function queueSide(s, side, a) {
    if (s.over) return { ok: false, reason: 'The fight is over' };
    if (!a) return { ok: false, reason: 'Nothing to play' };
    if (a.kind === 'finisher') return queueFinisherSide(s, side, a.target);
    const S = s[side], q = side === 'p' ? s.queued : s.ePlan;
    const hi = S.hand.findIndex(h => h.uid === a.uid);
    if (hi < 0) return { ok: false, reason: 'Card not in hand' };
    const h = S.hand[hi], d = def(h.cardId);
    if (h.cost > slOf(s, side)) return { ok: false, reason: 'Not enough Starlight' };
    const item = { kind: d.kind, uid: h.uid, cardId: h.cardId, lane: null, target: null, cost: h.cost };
    if (d.kind === 'creature') {
      const lane = typeof a.lane === 'number' ? a.lane : (a.target && typeof a.target.lane === 'number' ? a.target.lane : -1);
      if (!(lane >= 0 && lane <= 2)) return { ok: false, reason: 'Pick a lane' };
      if (q.some(x => x.kind === 'creature' && x.lane === lane)) return { ok: false, reason: 'A card is already headed to that lane' };
      item.lane = lane; item.target = { side: side, lane: lane };
    } else {
      const tg = tacticTarget(s, d);
      item.mars = !!(d.strike && s.fx.mars);
      const opts = targetsFor(s, side, d);
      if (!opts.length) return { ok: false, reason: 'No target' };
      if (tg === 'enemyCreature' || tg === 'ownCreature') {
        const t = a.target && typeof a.target === 'object' ? a.target : (typeof a.lane === 'number' ? { lane: a.lane } : null);
        const want = tg === 'enemyCreature' ? other(side) : side;
        if (!t || typeof t.lane !== 'number' || !s[want].lanes[t.lane]) return { ok: false, reason: 'Pick a creature' };
        item.target = { side: want, lane: t.lane }; item.targetUid = s[want].lanes[t.lane].uid;
      } else if (tg === 'ownCreatureAndEmptyLane') {
        const t = a.target && typeof a.target === 'object' ? a.target : null;
        const to = typeof a.lane === 'number' ? a.lane : (t && typeof t.to === 'number' ? t.to : -1);
        if (!t || typeof t.lane !== 'number' || !S.lanes[t.lane]) return { ok: false, reason: 'Pick one of your creatures' };
        if (!(to >= 0 && to <= 2) || S.lanes[to]) return { ok: false, reason: 'Pick an empty lane' };
        if (q.some(x => (x.kind === 'creature' && x.lane === to) || (x.cardId === 'guststep' && x.lane === to))) return { ok: false, reason: 'That lane is taken this turn' };
        item.target = { side: side, lane: t.lane }; item.targetUid = S.lanes[t.lane].uid; item.lane = to;
      } else if (tg === 'enemyLeader') {
        item.target = 'leader';
      } else item.target = 'none';
    }
    S.hand.splice(hi, 1); S.handCount = S.hand.length;
    if (side === 'p') s.starlight -= h.cost; else s.e.sl -= h.cost;
    item.hand = h;
    q.push(item);
    if (side === 'e') {
      s.e.plannedPips += h.cost;
      if (item.kind === 'creature') s.e.planned[item.lane] = true; else s.e.plannedTactics++;
    }
    return { ok: true, reason: '' };
  }
  function queue(s, a) { return queueSide(s, 'p', a); }
  function unqueue(s, index) {
    const a = s.queued[index];
    if (!a || s.over) return { ok: false };
    s.queued.splice(index, 1);
    if (a.kind === 'finisher') return { ok: true };
    s.p.hand.push(a.hand); s.p.handCount = s.p.hand.length;
    s.starlight += a.cost;
    if (a.kind === 'creature' && !s.p.lanes[a.lane]) s.p.hold[a.lane] = false;
    // a Gust Step headed to a lane stays valid; nothing else depends on the removed play
    return { ok: true };
  }
  function queueFinisherSide(s, side, target) {
    const S = s[side], q = side === 'p' ? s.queued : s.ePlan;
    const F = FINISHERS[S.leader];
    if (!F || S.finisher < METER_MAX || q.some(a => a.kind === 'finisher') || s.over) return { ok: false, reason: 'Finisher not ready' };
    const item = { kind: 'finisher', uid: null, cardId: null, lane: null, target: 'none', cost: 0, move: F.move, leader: S.leader };
    if (F.target === 'enemyCreature') {
      const op = s[other(side)];
      let lane = target && typeof target.lane === 'number' ? target.lane : -1;
      if (lane < 0 || !op.lanes[lane]) {   // default: the toughest enemy creature it can shatter, else the toughest
        let best = -1, bv = -1;
        op.lanes.forEach((u, l) => { if (!u) return; const v = (u.guard + reduction(u) <= F.dmg ? 100 : 0) + u.power + u.guard; if (v > bv) { bv = v; best = l; } });
        lane = best;
      }
      if (lane >= 0) { item.target = { side: other(side), lane: lane }; item.targetUid = op.lanes[lane].uid; }
    }
    q.unshift(item);
    return { ok: true };
  }
  function queueFinisher(s, target) { return queueFinisherSide(s, 'p', target); }
  function toggleHold(s, lane) {
    const incoming = s.queued.some(a => a.kind === 'creature' && a.lane === lane);
    if (!(s.mode === 'wild' || s.tutorial) || s.over || !(s.p.lanes[lane] || incoming)) return { ok: false, hold: false };
    s.p.hold[lane] = !s.p.hold[lane];
    return { ok: true, hold: s.p.hold[lane] };
  }

  // ---- bind (instant) ----
  function bind(s, lane) {
    const ev = [];
    if (s.over || !(s.mode === 'wild' || s.tutorial)) return ev;
    const u = s.e.lanes[lane];
    if (!u || !s.bindable[lane] || s.binds <= 0 || s.starlight < 1) return ev;
    s.starlight -= 1; s.binds -= 1; s.stats.binds++;
    s.e.lanes[lane] = null; s.bindable[lane] = false;
    const inst = u.inst || { uid: u.uid, cardId: u.cardId, seasonSign: null, starSign: null, seasonTrue: u.seasonTrue, starTrue: u.starTrue, caughtAt: null, loaner: false };
    s.bound.push(inst);
    ev.push({ t: 'bound', lane: lane, instance: inst });
    // queued tactics aimed at it will fizzle at the clash
    if (!s.e.lanes.some(x => x)) { s.over = 'win'; ev.push({ t: 'win' }); }
    pushLog(s, ev);
    return ev;
  }

  // ---- damage helpers ----
  function meter(s, side, n) {
    const S = s[side];
    if (!S.leader || n <= 0 || !FINISHERS[S.leader]) return;
    S.finisher = Math.min(METER_MAX, S.finisher + n);
  }
  // damage to a creature; returns the amount after Bulwark/Aegis. src side gets meter unless fromFinisher.
  function hurtUnit(s, side, lane, amount, srcSide, fromFinisher) {
    const u = s[side].lanes[lane];
    if (!u) return 0;
    const dmg = Math.max(0, amount - reduction(u));
    const before = u.guard;
    u.guard -= dmg;
    if (u.guard < u.minG) u.minG = u.guard;
    if (srcSide && !fromFinisher) meter(s, srcSide, Math.min(dmg, Math.max(0, before)));
    if (srcSide === 'p') s.stats.dealt += Math.min(dmg, Math.max(0, before));
    return dmg;
  }
  function shatterNow(s, side, lane, ev) {
    const u = s[side].lanes[lane];
    if (!u || u.guard > 0) return;
    s[side].lanes[lane] = null;
    if (side === 'e' && !s.e.leader) { s.stats.wildShattered++; s.bindable[lane] = false; }
    ev.push({ t: 'shatter', side: side, lane: lane, uid: u.uid });
  }
  function hurtLeader(s, side, amount, ev, srcSide, fromFinisher) {
    const S = s[side];
    if (!S.leader || amount <= 0) return 0;
    S.hp -= amount;
    if (s.tutorial && side === 'p' && S.hp < 1) S.hp = 1;
    if (!fromFinisher) { meter(s, side, amount); if (srcSide) meter(s, srcSide, amount); }
    if (srcSide === 'p') s.stats.dealt += amount;
    if (side === 'p') s.stats.taken += amount;
    ev.push({ t: 'leaderHit', side: side, amount: amount, hp: S.hp });
    return amount;
  }
  function healLeader(s, side, amount, ev) {
    const S = s[side];
    if (!S.leader) return;
    const n = Math.min(amount, S.maxHp - S.hp);
    if (n > 0) { S.hp += n; }
    ev.push({ t: 'heal', side: side, lane: null, amount: Math.max(0, n) });
  }
  function addGuard(s, side, lane, amount, ev) {
    const u = s[side].lanes[lane];
    if (!u) return;
    u.guard += amount; u.maxGuard = Math.max(u.maxGuard, u.guard);
    ev.push({ t: 'guard', side: side, lane: lane, amount: amount });
  }
  function aliveTarget(s, a) {
    if (!a.target || typeof a.target !== 'object') return true;
    const u = s[a.target.side].lanes[a.target.lane];
    return !!u && u.uid === a.targetUid;
  }

  // ---- clash ----
  function runFinisher(s, side, a, ev) {
    const S = s[side], F = FINISHERS[S.leader], os = other(side), op = s[os];
    if (!F) return;
    S.finisher = 0;
    ev.push({ t: 'finisher', side: side, leader: S.leader, move: F.move });
    if (F.allDmg) {
      op.lanes.forEach((u, l) => { if (!u) return; const d = hurtUnit(s, os, l, F.allDmg, side, true); ev.push({ t: 'hit', from: { side: side, lane: null, finisher: true }, to: { side: os, lane: l }, amount: d, edge: false, pierce: 0 }); });
      [0, 1, 2].forEach(l => shatterNow(s, os, l, ev));
    }
    if (F.dmg) {
      if (!aliveTarget(s, a) || !a.target || typeof a.target !== 'object') ev.push({ t: 'fizzle', side: side, cardId: null, move: F.move });
      else {
        const l = a.target.lane, before = op.lanes[l].guard; const d = hurtUnit(s, os, l, F.dmg, side, true);
        const pierce = F.pierce && op.leader ? Math.max(0, d - Math.max(0, before)) : 0;
        ev.push({ t: 'hit', from: { side: side, lane: null, finisher: true }, to: { side: os, lane: l }, amount: d, edge: false, pierce: pierce });
        shatterNow(s, os, l, ev);
        if (pierce > 0) hurtLeader(s, os, pierce, ev, side, true);
      }
    }
    if (F.leaderDmg && op.leader) hurtLeader(s, os, F.leaderDmg, ev, side, true);
    if (F.heal) healLeader(s, side, F.heal, ev);
    if (F.draw) for (let i = 0; i < F.draw; i++) drawOne(s, side, ev, false);
  }

  function runTactic(s, side, a, ev) {
    const d = def(a.cardId), fx = SB.cards.TACTIC_FX[a.cardId] || {}, os = other(side), mars = !!a.mars;
    const marsUp = mars && s.fx.marsLv >= 2 ? 2 : 0;          // Mars station day: defensive versions +2
    const shardUp = s.fx.strikeBonus || 0;                     // meteor shower peak: Skyfall Shard +1
    (side === 'p' ? s.stats.played : s.stats.ePlayed).push(a.cardId);
    const tgtOut = a.target && typeof a.target === 'object' ? { side: a.target.side, lane: a.target.lane } : (a.target === 'leader' ? 'leader' : null);
    if (a.targetUid && !aliveTarget(s, a)) { ev.push({ t: 'fizzle', side: side, cardId: a.cardId }); return; }
    ev.push({ t: 'tactic', side: side, cardId: a.cardId, target: tgtOut, mars: mars });
    switch (a.cardId) {
      case 'skyfallshard':
        if (mars) addGuard(s, side, a.target.lane, fx.marsGuard + marsUp + shardUp, ev);
        else {
          const dd = hurtUnit(s, os, a.target.lane, fx.dmg + shardUp, side, false);
          ev.push({ t: 'hit', from: { side: side, lane: null, cardId: a.cardId }, to: { side: os, lane: a.target.lane }, amount: dd, edge: false, pierce: 0 });
          shatterNow(s, os, a.target.lane, ev);
        }
        break;
      case 'meteorlance':
        if (mars) healLeader(s, side, fx.marsHeal + marsUp, ev);
        else if (s[os].leader) hurtLeader(s, os, fx.leaderDmg, ev, side, false);
        else ev.push({ t: 'fizzle', side: side, cardId: a.cardId });
        break;
      case 'tideguard':
        addGuard(s, side, a.target.lane, fx.guard, ev);
        break;
      case 'guststep': {
        const S = s[side], from = a.target.lane, to = a.lane;
        if (S.lanes[to]) { ev.push({ t: 'fizzle', side: side, cardId: a.cardId }); break; }
        S.lanes[to] = S.lanes[from]; S.lanes[from] = null;
        if (side === 'p') { const h = s.p.hold[from]; s.p.hold[from] = false; s.p.hold[to] = h; }
        ev.push({ t: 'move', side: side, from: from, to: to, uid: S.lanes[to].uid });
        break;
      }
      case 'flarenova':
        if (mars) s[side].lanes.forEach((u, l) => { if (u) addGuard(s, side, l, fx.marsGuardAll + marsUp, ev); });
        else {
          s[os].lanes.forEach((u, l) => { if (!u) return; const dd = hurtUnit(s, os, l, fx.dmgAll, side, false); ev.push({ t: 'hit', from: { side: side, lane: null, cardId: a.cardId }, to: { side: os, lane: l }, amount: dd, edge: false, pierce: 0 }); });
          [0, 1, 2].forEach(l => shatterNow(s, os, l, ev));
        }
        break;
      case 'starchart':
        for (let i = 0; i < (fx.draw || 2); i++) drawOne(s, side, ev, false);
        break;
      default: break;
    }
    void d;
  }

  function land(s, side, a, ev, pending) {
    const S = s[side], os = other(side), op = s[os];
    const old = S.lanes[a.lane];
    const u = makeUnit(s, side, a.hand || { uid: a.uid, cardId: a.cardId }, s.turn);
    S.lanes[a.lane] = u;
    if (side === 'p') s.stats.played.push(a.cardId); else s.stats.ePlayed.push(a.cardId);   // a Hold set on this lane carries over to the new creature
    ev.push({ t: 'land', side: side, lane: a.lane, uid: u.uid, cardId: u.cardId, replaced: old ? old.uid : null });
    if (has(u, 'charge')) ev.push({ t: 'trait', side: side, lane: a.lane, trait: 'charge' });
    if (has(u, 'starcharge')) ev.push({ t: 'trait', side: side, lane: a.lane, trait: 'starcharge' });
    if (has(u, 'resound') || has(u, 'chorus')) {
      const tr = has(u, 'chorus') ? 'chorus' : 'resound';
      const amt = TF(tr);
      ev.push({ t: 'trait', side: side, lane: a.lane, trait: tr });
      if (op.leader) {
        ev.push({ t: 'hit', from: { side: side, lane: a.lane }, to: { side: os, leader: true }, amount: amt, edge: false, pierce: 0 });
        hurtLeader(s, os, amt, ev, side, false);
      } else if (op.lanes[a.lane]) {
        const dd = hurtUnit(s, os, a.lane, tr === 'resound' ? TF('resoundWild') : amt, side, false);
        ev.push({ t: 'hit', from: { side: side, lane: a.lane }, to: { side: os, lane: a.lane }, amount: dd, edge: false, pierce: 0 });
        shatterNow(s, os, a.lane, ev);
      }
    }
    void pending;
  }

  function strikeDmg(att, tgt) {
    const edge = !!(att.element && tgt.element && SB.beats(att.element, tgt.element));
    const raw = att.power + (edge ? 2 : 0);
    return { raw: raw, dmg: Math.max(0, raw - reduction(tgt)), edge: edge };
  }

  function clash(s) {
    if (s.over) return [];
    const ev = [];
    const pending = { p: 0, e: 0 };          // lane leader damage, applied in step 6
    // reset per-clash low-water marks (latched bindable is kept below)
    ['p', 'e'].forEach(side => s[side].lanes.forEach(u => { if (u) u.minG = u.guard; }));
    const meterBefore = { p: s.p.finisher, e: s.e.finisher };
    // 1. the opponent's cards flip
    s.ePlan.forEach(a => { if (a.kind !== 'finisher') ev.push({ t: 'reveal', side: 'e', lane: a.kind === 'creature' ? a.lane : null, cardId: a.cardId }); });
    s.e.planned = [false, false, false]; s.e.plannedPips = 0; s.e.plannedTactics = 0;
    // 2. Finishers, then tactics (player's in tap order, then the opponent's)
    const pq = s.queued, eq = s.ePlan;
    pq.filter(a => a.kind === 'finisher').forEach(a => runFinisher(s, 'p', a, ev));
    eq.filter(a => a.kind === 'finisher').forEach(a => runFinisher(s, 'e', a, ev));
    pq.filter(a => a.kind === 'tactic').forEach(a => runTactic(s, 'p', a, ev));
    eq.filter(a => a.kind === 'tactic').forEach(a => runTactic(s, 'e', a, ev));
    // 3. new creatures land; landing traits
    pq.filter(a => a.kind === 'creature').forEach(a => land(s, 'p', a, ev, pending));
    eq.filter(a => a.kind === 'creature').forEach(a => land(s, 'e', a, ev, pending));
    // 4. all lanes strike at once (First Strike hits first inside its lane)
    for (let l = 0; l < 3; l++) {
      const P = s.p.lanes[l], E = s.e.lanes[l];
      const pCan = P && P.guard > 0 && !s.p.hold[l] && P.power > 0;
      const eCan = E && E.guard > 0 && E.power > 0;
      if (P && E && P.guard > 0 && E.guard > 0) {
        const pf = firstStrike(P) && !firstStrike(E), ef = firstStrike(E) && !firstStrike(P);
        const doHit = (side, A, T) => {
          const os = other(side), k = strikeDmg(A, T);
          const before = T.guard;
          const d = hurtUnit(s, os, l, k.raw, side, false);
          let pierce = 0;
          if (has(A, 'pierce') && s[os].leader) { pierce = Math.max(0, d - Math.max(0, before)); if (pierce > 0) pending[os] += pierce; }
          ev.push({ t: 'hit', from: { side: side, lane: l }, to: { side: os, lane: l }, amount: d, edge: k.edge, pierce: pierce });
        };
        if (pf) { if (pCan) doHit('p', P, E); if (eCan && E.guard > 0) doHit('e', E, P); }
        else if (ef) { if (eCan) doHit('e', E, P); if (pCan && P.guard > 0) doHit('p', P, E); }
        else {
          // simultaneous: work out both hits on the guards as they stand, then apply
          const kp = pCan ? strikeDmg(P, E) : null, ke = eCan ? strikeDmg(E, P) : null;
          const gE = E.guard, gP = P.guard;
          if (kp) {
            const d = hurtUnit(s, 'e', l, kp.raw, 'p', false); let pierce = 0;
            if (has(P, 'pierce') && s.e.leader) { pierce = Math.max(0, d - Math.max(0, gE)); if (pierce > 0) pending.e += pierce; }
            ev.push({ t: 'hit', from: { side: 'p', lane: l }, to: { side: 'e', lane: l }, amount: d, edge: kp.edge, pierce: pierce });
          }
          if (ke) {
            const d = hurtUnit(s, 'p', l, ke.raw, 'e', false); let pierce = 0;
            if (has(E, 'pierce')) { pierce = Math.max(0, d - Math.max(0, gP)); if (pierce > 0) pending.p += pierce; }
            ev.push({ t: 'hit', from: { side: 'e', lane: l }, to: { side: 'p', lane: l }, amount: d, edge: ke.edge, pierce: pierce });
          }
        }
      } else if (P && !E) {
        if (pCan && s.e.leader) { pending.e += P.power; ev.push({ t: 'hit', from: { side: 'p', lane: l }, to: { side: 'e', leader: true }, amount: P.power, edge: false, pierce: 0 }); }
      } else if (E && !P) {
        if (eCan && s.p.leader) { pending.p += E.power; ev.push({ t: 'hit', from: { side: 'e', lane: l }, to: { side: 'p', leader: true }, amount: E.power, edge: false, pierce: 0 }); }
      }
    }
    // 5. end-of-clash traits
    ['p', 'e'].forEach(side => {
      const S = s[side], os = other(side);
      S.lanes.forEach((u, l) => {
        if (!u || u.guard <= 0) return;
        if (has(u, 'tide') || has(u, 'deeptide')) {
          const amt = has(u, 'deeptide') ? TF('deeptide') : TF('tide');
          const n = Math.min(amt, u.maxGuard - u.guard);
          ev.push({ t: 'trait', side: side, lane: l, trait: has(u, 'deeptide') ? 'deeptide' : 'tide' });
          if (n > 0) { u.guard += n; ev.push({ t: 'heal', side: side, lane: l, amount: n }); }
          if (has(u, 'deeptide') && S.leader) healLeader(s, side, TF('deeptideLeader'), ev);
        }
        if (has(u, 'chorus')) {
          ev.push({ t: 'trait', side: side, lane: l, trait: 'chorus' });
          if (s[os].leader) { pending[os] += TF('chorus'); ev.push({ t: 'hit', from: { side: side, lane: l }, to: { side: os, leader: true }, amount: TF('chorus'), edge: false, pierce: 0 }); }
          else if (s[os].lanes[l] && s[os].lanes[l].guard > 0) {
            const dd = hurtUnit(s, os, l, TF('chorus'), side, false);
            ev.push({ t: 'hit', from: { side: side, lane: l }, to: { side: os, lane: l }, amount: dd, edge: false, pierce: 0 });
          }
        }
      });
    });
    // 6. shatter, then leader damage
    ['p', 'e'].forEach(side => { for (let l = 0; l < 3; l++) shatterNow(s, side, l, ev); });
    if (pending.e > 0) hurtLeader(s, 'e', pending.e, ev, 'p', false);
    if (pending.p > 0) hurtLeader(s, 'p', pending.p, ev, 'e', false);
    // bindable (wild): latched once a clash leaves it at or under half its max guard
    if (!s.e.leader) {
      s.e.lanes.forEach((u, l) => {
        const was = s.bindable[l];
        s.bindable[l] = !!(u && u.guard > 0 && u.minG <= bindLine(u));
        if (s.bindable[l] && !was) ev.push({ t: 'bindable', lane: l, uid: u.uid });
      });
    }
    ['p', 'e'].forEach(side => { if (s[side].leader && s[side].finisher >= METER_MAX && meterBefore[side] < METER_MAX) ev.push({ t: 'finisherReady', side: side }); });
    // cleanup
    s.queued = []; s.ePlan = []; s.p.hold = [false, false, false];
    // 7. dawn check / result
    decide(s, ev);
    pushLog(s, ev);
    return ev;
  }

  function decide(s, ev) {
    if (s.over) return;
    if (s.tutorial) {
      if (!s.e.lanes.some(x => x)) { s.over = 'win'; ev.push({ t: 'win' }); }
      return;
    }
    if (!s.e.leader) {
      if (s.p.hp <= 0) { s.over = 'loss'; ev.push({ t: 'loss' }); return; }
      if (!s.e.lanes.some(x => x)) { s.over = 'win'; ev.push({ t: 'win' }); return; }
      if (s.turn >= s.maxTurns) { s.over = 'flee'; ev.push({ t: 'flee' }); }
      return;
    }
    const pd = s.p.hp <= 0, ed = s.e.hp <= 0;
    if (pd || ed || s.turn >= s.maxTurns) {
      let win;
      if (pd && ed) win = s.p.hp > s.e.hp;
      else if (ed) win = true;
      else if (pd) win = false;
      else win = s.p.hp > s.e.hp;           // dawn: more health left wins, a tie goes to the opponent
      s.over = win ? 'win' : 'loss';
      s.dawn = !pd && !ed;
      ev.push({ t: win ? 'win' : 'loss', dawn: s.dawn });
    }
  }

  function pushLog(s, ev) {
    if (s._sim) return;
    for (const e of ev) s.log.push(e);
    if (s.log.length > 40) s.log.splice(0, s.log.length - 40);
  }

  // ---- preview: what the next clash does to each enemy creature, given the queued plays and holds ----
  function preview(s) {
    const out = [0, 1, 2].map(l => ({ lane: l, dmg: 0, result: 'none' }));
    if (s.over) return out;
    const c = clone(s);
    c._sim = true; c.ePlan = []; c.e.sl = 0;
    const before = c.e.lanes.map(u => u ? { uid: u.uid, g: u.guard } : null);
    const ev = clash(c);
    for (let l = 0; l < 3; l++) {
      const b = before[l];
      if (!b) continue;
      const u = c.e.lanes[l];
      if (!u || u.uid !== b.uid) {
        let d = 0;
        ev.forEach(e => { if (e.t === 'hit' && e.to && e.to.side === 'e' && e.to.lane === l) d += e.amount; });
        out[l].dmg = d; out[l].result = 'shatter';
      } else {
        out[l].dmg = Math.max(0, b.g - u.minG);
        out[l].result = (!s.e.leader && c.bindable[l]) ? 'bind' : 'none';
      }
    }
    return out;
  }

  // ---- clone (fast; sky and log entries are shared read-only) ----
  function cloneUnit(u) { if (!u) return null; const c = Object.assign({}, u); c.traits = u.traits; return c; }
  function cloneSide(S) {
    const c = Object.assign({}, S);
    c.hand = S.hand.slice(); c.deck = S.deck.slice();
    c.lanes = S.lanes.map(cloneUnit); c.hold = S.hold.slice(); c.planned = S.planned.slice();
    return c;
  }
  function clone(s) {
    const c = Object.assign({}, s);
    c.p = cloneSide(s.p); c.e = cloneSide(s.e);
    c.queued = s.queued.slice(); c.ePlan = s.ePlan.slice();
    c.bindable = s.bindable.slice(); c.bound = s.bound.slice(); c.log = [];
    c.stats = Object.assign({}, s.stats); c.stats.played = s.stats.played.slice(); c.stats.ePlayed = s.stats.ePlayed.slice();
    return c;
  }

  // ---- autoPlay: plan and queue for a side (bot, timeouts, tests) ----
  function autoPlay(s, side, level) {
    side = side || 'p';
    if (s.over) return [];
    if (side === 'e') return s.ePlan.slice();
    if (!SB.ai || typeof SB.ai.plan !== 'function') return [];
    const acts = SB.ai.plan(s, 'p', level || 'player') || [];
    const done = [];
    acts.forEach(a => {
      if (a.kind === 'bind') { const ev = bind(s, a.lane); if (ev.length) done.push(a); }
      else if (a.kind === 'hold') { if (!s.p.hold[a.lane]) { const r = toggleHold(s, a.lane); if (r.ok) done.push(a); } }
      else { const r = queueSide(s, 'p', a); if (r.ok) done.push(a); }
    });
    return done;
  }

  // ---- Second Wind: apply it to a lost state (used by ui after the player pays, and by ai.secondWind) ----
  function secondWind(s, o) {
    o = o || {};
    const ev = [];
    if (s.over !== 'loss' || s.turn >= s.maxTurns) return ev;
    s.over = null; s.dawn = false;
    s.p.hp = o.hp == null ? 3 : o.hp;
    if (s.e.leader && s.e.hp < 1) s.e.hp = 1;   // after a double KO the foe gets back up too, at 1
    // hand goes back into the deck, which is reshuffled; a fresh hand is drawn
    s.p.deck = s.p.deck.concat(s.p.hand.map(h => ({ uid: h.uid, cardId: h.cardId, loaner: h.loaner, seasonTrue: h.seasonTrue, starTrue: h.starTrue, marks: h.marks, markKinds: h.markKinds })));
    s.p.hand = [];
    shuffleIn(s, s.p.deck);
    const n = o.redraw == null ? 4 : o.redraw;
    for (let i = 0; i < n; i++) drawOne(s, 'p', ev, false);
    s.stats.secondWinds++;
    ev.unshift({ t: 'secondWind', hp: s.p.hp });
    pushLog(s, ev);
    return ev;
  }

  function summary(s) {
    return {
      result: s.over, turns: s.turn, hpLeft: s.p.hp, foeHpLeft: s.e.leader ? s.e.hp : null,
      damageDealt: s.stats.dealt, damageTaken: s.stats.taken, cardsPlayed: s.stats.played.slice(), bound: s.bound.slice(),
      shattered: s.stats.wildShattered, dawn: !!s.dawn, secondWinds: s.stats.secondWinds, mode: s.mode
    };
  }

  SB.battle = {
    create: create, startTurn: startTurn, legal: legal, legalSide: legalSide, queue: queue, queueSide: queueSide, unqueue: unqueue,
    queueFinisher: queueFinisher, toggleHold: toggleHold, bind: bind, preview: preview, clash: clash,
    autoPlay: autoPlay, summary: summary, secondWind: secondWind, clone: clone,
    costOf: costOf, bindLine: bindLine, tacticTarget: tacticTarget, reduction: reduction, strikeDmg: strikeDmg,
    FINISHERS: FINISHERS, HAND_MAX: HAND_MAX, METER_MAX: METER_MAX, WEATHER_FAVOURS: WEATHER_FAVOURS,
    _rnd: rnd, _makeUnit: makeUnit, _refreshPower: refreshPower
  };
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
