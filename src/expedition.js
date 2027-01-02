/* Skybind expedition (agent A). Contract section 7.
   A seeded branching map drawn as a constellation: 7 steps for the daily run (same map for every
   player on a date), 4 for free runs; the last step is the boss. Wild foes come from the day's
   roaming odds and carry the day's sky halves, rival and boss decks are built to the player's deck
   rating, and rewards follow the plan's Economy table. Pure: runs in Node and the browser. */
(function (SB) {
  'use strict';
  const U = SB.util;

  // ---- numbers (plan: Economy, Expeditions, Roaming list) ----
  const REWARD = { wild: 20, storm: 20, rival: 40, boss: 120, perHp: 2, shrineSkyglass: 60, release: 15, dailyBonus: 100, bounty: 100 };
  // Recovery between fights (agent F balance pass): a rival win heals 6; shrines heal 8 (+4 in Ophiuchus season).
  // wildWin: heal after each wild win; gate: heal on reaching the step before the boss (camp at the gate; 20 = to full).
  const HEAL = { shrine: 8, rivalWin: 6, wildWin: 3, gate: 12, gateFinisher: 5 };
  // Early steps (0-based steps 0..EARLY_STEPS-1) meet at most 2 wild creatures; a shrine sits on step 1-3.
  const EARLY_STEPS = 3;
  const MAP = { dailyRivals: 1, extraRival: 0.5 };   // daily: 1 rival (step 2+), a second (step 4+) on half the dates
  // Rival and boss deck rating targets as multiples of the player's (plan: rival within 10%, boss +20%).
  const DECK_MULT = { rival: 1.0, boss: 1.2 };
  const BINDS = { daily: 5, free: 3 };
  const KEEP_MAX = 3;
  const SECOND_WIND = [300, 600, 900];
  const ODDS = { moonLineage: 0.40, weatherLineage: 0.25, festivalLineage: 0.20, storm: 0.12, lunahare: 0.05, tier2: 0.10, tier2Full: 0.20, tier2Max: 0.40 };
  const LINEAGE_IDS = ['aries', 'taurus', 'gemini', 'cancer'];
  const FALLBACK = {
    1: { aries: 'ramspark', taurus: 'bullmoss', gemini: 'twinwisp', cancer: 'shellmoon' },
    2: { aries: 'ramblaze', taurus: 'bullgrove', gemini: 'twingale', cancer: 'tidecrest' },
    storm: 'voltjay', moon: 'lunahare'
  };
  const FALLBACK_TACTICS = ['skyfallshard', 'meteorlance', 'tideguard', 'guststep', 'flarenova', 'starchart'];

  // ---- card helpers (work while cards.js is still a stub) ----
  function cardsAll() { return (SB.cards && SB.cards.ALL) || {}; }
  function getCard(id) { return (SB.cards && SB.cards.get && SB.cards.get(id)) || cardsAll()[id] || null; }
  function creatureFor(lineage, tier) {
    const all = cardsAll();
    for (const k in all) { const d = all[k]; if (d && d.kind === 'creature' && d.lineage === lineage && d.tier === tier) return d.id; }
    if (lineage === 'storm' || lineage === 'moon') return FALLBACK[lineage];
    return (FALLBACK[tier] || FALLBACK[1])[lineage] || 'ramspark';
  }
  function tacticIds() {
    const all = cardsAll();
    const ids = Object.keys(all).filter(k => all[k] && all[k].kind === 'tactic');
    return ids.length ? ids : FALLBACK_TACTICS.slice();
  }
  function lineageOf(cardId) {
    const d = getCard(cardId);
    if (d) return d.lineage;
    for (const t of [1, 2]) for (const l in FALLBACK[t]) if (FALLBACK[t][l] === cardId) return l;
    return cardId === 'voltjay' ? 'storm' : cardId === 'lunahare' ? 'moon' : null;
  }
  function elementOf(cardId) {
    const d = getCard(cardId);
    if (d) return d.element;
    const l = lineageOf(cardId);
    return l && SB.LINEAGES[l] ? SB.LINEAGES[l].element : l === 'storm' ? 'air' : l === 'moon' ? 'moon' : null;
  }
  function makeInstance(cardId, skyDay, body, uid) {
    if (SB.cards && SB.cards.makeInstance) {
      const inst = SB.cards.makeInstance(cardId, skyDay, body, { uid, date: skyDay ? skyDay.date : undefined });
      if (inst) { inst.uid = uid; return inst; }
    }
    const h = SB.sky && skyDay ? SB.sky.halves(skyDay, body) : null;
    const t = h && SB.sky ? SB.sky.isTrue(lineageOf(cardId), h) : { seasonTrue: false, starTrue: false };
    return { uid, cardId, seasonSign: h ? h.season : null, starSign: h ? h.star : null, seasonTrue: t.seasonTrue, starTrue: t.starTrue,
      caughtAt: skyDay ? skyDay.date : U.dateKey(), loaner: false };
  }
  function rating(deck) {
    if (SB.cards && SB.cards.deckRating) { try { return SB.cards.deckRating(deck || []); } catch (e) { /* fall through */ } }
    return (deck || []).length;
  }
  function skyOf(exp) {
    if (SB.sky && exp.skyKey) { try { return SB.sky.day(exp.skyKey); } catch (e) { /* no sky */ } }
    return null;
  }

  // Which body sets catch halves: an explicit argument, else the player's setting, else the Sun.
  function driftBody(b) {
    if (b === 'moon' || b === 'sun') return b;
    try { const st = SB.meta && SB.meta.state && SB.meta.state.settings; if (st && st.driftBody === 'sun') return 'sun'; } catch (e) { /* no meta */ }
    return 'moon';
  }

  // ---- sky effects (SB.sky.effects: base flags plus the day's sky events; base flags only while sky effects are off) ----
  function skyFx(skyDay, eventsOn) {
    if (!skyDay || !SB.sky || typeof SB.sky.effects !== 'function') {
      const full = !!(skyDay && skyDay.moon && skyDay.moon.isFull), nw = !!(skyDay && skyDay.moon && skyDay.moon.isNew);
      return { rareMult: full ? 2 : 1, spawn: full ? { lunahare: ODDS.lunahare } : {}, skyglassMult: nw ? 2 : 1, nodes: [], shrineHeal: 0, winHeal: 0, roamElement: null, festivalElement: null, marks: [] };
    }
    try { return SB.sky.effects(skyDay, { baseOnly: !eventsOn }); } catch (e) { return SB.sky.effects(null); }
  }
  function expFx(exp, sky) { return skyFx(sky === undefined ? skyOf(exp) : sky, true); }

  // ---- roaming ----
  // roamOdds(skyDay, weather, fx?) — fx defaults to the day's full sky effects (events included).
  function roamOdds(skyDay, weather, fx) {
    fx = fx || skyFx(skyDay, true);
    const out = { aries: 0, taurus: 0, gemini: 0, cancer: 0 };
    let special = 0;
    const volt = (weather === 'storm' ? ODDS.storm : 0) + ((fx.spawn && fx.spawn.voltjay) || 0);
    if (volt > 0) { out.storm = volt; special += volt; }
    const luna = (fx.spawn && fx.spawn.lunahare) || 0;
    if (luna > 0) { out.moon = luna; special += luna; }
    const rest = 1 - special;
    const moonEl = skyDay ? skyDay.roamElement : null;
    const moonLin = moonEl && SB.LINEAGE_BY_ELEMENT[moonEl];
    const wEl = SB.weather && SB.weather.favours ? SB.weather.favours(weather) : null;
    const wLin = wEl && SB.LINEAGE_BY_ELEMENT[wEl];
    const share = {};
    let used = 0;
    if (moonLin) { share[moonLin] = (share[moonLin] || 0) + ODDS.moonLineage; used += ODDS.moonLineage; }
    if (wLin) { share[wLin] = (share[wLin] || 0) + ODDS.weatherLineage; used += ODDS.weatherLineage; }
    // a festival's element roams more (equinox and solstice festivals)
    const fLin = fx.roamElement && SB.LINEAGE_BY_ELEMENT[fx.roamElement];
    if (fLin) { share[fLin] = (share[fLin] || 0) + ODDS.festivalLineage; used += ODDS.festivalLineage; }
    const others = LINEAGE_IDS.filter(l => !(l in share));
    others.forEach(l => { share[l] = (1 - used) / others.length; });
    LINEAGE_IDS.forEach(l => { out[l] = share[l] * rest; });
    return out;
  }
  function rollLineage(odds, r) {
    let x = r(), last = 'aries';
    for (const k of Object.keys(odds)) { if (odds[k] <= 0) continue; last = k; if ((x -= odds[k]) < 0) return k; }
    return last;
  }

  // ---- map ----
  function crosses(links, j, t) {
    // a link j->t crosses i->u when (i<j and u>t) or (i>j and u<t)
    for (let i = 0; i < links.length; i++) {
      if (i === j) continue;
      for (const u of links[i]) if ((i < j && u > t) || (i > j && u < t)) return true;
    }
    return false;
  }
  function linkStep(k, m, r) {
    const links = [];
    for (let j = 0; j < k; j++) links.push([m === 1 ? 0 : Math.round(j * (m - 1) / Math.max(1, k - 1))]);
    if (m > 1) {
      for (let t = 0; t < m; t++) {
        if (links.some(l => l.includes(t))) continue;
        // attach from the source nearest in position that still has room
        const pos = t * (k - 1) / Math.max(1, m - 1);
        const order = links.map((_, j) => j).sort((a, b) => Math.abs(a - pos) - Math.abs(b - pos) || a - b);
        const j = order.find(j => links[j].length < 2 && !crosses(links, j, t)) ?? order.find(j => links[j].length < 2) ?? order[0];
        links[j].push(t);
      }
      // a few extra paths to neighbours, never crossing
      for (let j = 0; j < k; j++) {
        if (links[j].length >= 2 || r() < 0.5) continue;
        const p = links[j][0], cand = [p - 1, p + 1].filter(t => t >= 0 && t < m && !links[j].includes(t));
        const t = cand.length ? cand[Math.floor(r() * cand.length)] : null;
        if (t != null && !crosses(links, j, t)) links[j].push(t);
      }
    }
    return links.map(l => l.sort((a, b) => a - b));
  }
  function buildMap(n, daily, weather, r) {
    const counts = [];
    for (let i = 0; i < n - 1; i++) counts.push(r() < 0.5 ? 2 : 3);
    counts.push(1);
    const types = counts.map((c, i) => Array(c).fill(i === n - 1 ? 'boss' : 'wild'));
    const regular = n - 1;
    // one special node at most per step, never on step 0 (the run opens with a wild fight)
    const free = U.shuffle(Array.from({ length: regular - 1 }, (_, i) => i + 1), r);
    const take = (pred) => { const i = free.findIndex(pred); return i < 0 ? null : free.splice(i, 1)[0]; };
    const place = (step, type) => { if (step == null) return; types[step][Math.floor(r() * counts[step])] = type; };
    if (daily) {
      // the first shrine sits on step 1-3 (within the first 4 steps); rivals from step 2 on
      place(take(s => s >= 1 && s <= EARLY_STEPS), 'shrine');
      for (let k = 0; k < MAP.dailyRivals; k++) place(take(s => s >= 2), 'rival');
      if (r() < MAP.extraRival) place(take(s => s >= 4), 'rival');
      if (r() < 0.5) place(take(() => true), 'shrine');
    } else {
      place(take(() => true), 'shrine');
      if (r() < 0.5) place(take(() => true), 'rival');
    }
    if (weather === 'storm') {
      const want = daily ? 2 : 1;
      const spots = [];
      types.forEach((row, s) => row.forEach((t, i) => { if (t === 'wild' && s >= 1) spots.push([s, i]); }));
      U.shuffle(spots, r).slice(0, want).forEach(([s, i]) => { types[s][i] = 'storm'; });
    }
    const steps = counts.map((c, s) => types[s].map((type, i) => ({ id: 's' + s + 'n' + i, type, step: s, index: i, links: [], visited: false })));
    for (let s = 0; s < n - 1; s++) {
      const L = linkStep(counts[s], counts[s + 1], r);
      // best effort: every node of the step before the first shrine links to it (when the link fits without crossing)
      const si = steps[s + 1].findIndex(nd => nd.type === 'shrine');
      if (daily && si >= 0 && s + 1 <= EARLY_STEPS) {
        L.forEach((l, j) => { if (l.indexOf(si) < 0 && l.length < 2 && !crosses(L, j, si)) { l.push(si); l.sort((a, b) => a - b); } });
      }
      steps[s].forEach((node, j) => { node.links = L[j]; });
    }
    return steps;
  }

  function create(o) {
    o = o || {};
    const dateKey = o.dateKey || (SB.sky ? SB.sky.todayKey() : U.dateKey());
    const daily = !!o.daily;
    const weather = o.weather || 'mild';
    // expeditionIndex is 1-based (ui passes expeditionsDone + 1). The sky and the weather work on every
    // expedition, the first included (Joshua, 26 Dec: "whatever the weather is, there should be an effect for it").
    const index = o.expeditionIndex == null ? 2 : +o.expeditionIndex;
    // The daily map is seeded by the date alone (every player gets the same map); storm nodes depend on the weather.
    const seed = U.hash(daily ? 'skybind-daily:' + dateKey : 'skybind-free:' + dateKey + ':' + index + ':' + (o.salt || ''));
    const r = U.rng(seed);
    const steps = buildMap(daily ? 7 : 4, daily, weather, r);
    const firstRun = !!o.firstRun;
    const skyOn = true;
    // sky event nodes (shooting star, Lunahare, tier 2 guarantees) go on wild nodes, seeded by the date
    let bonusNodes = [];
    if (skyOn && SB.sky) {
      let sd = o.skyDay && o.skyDay.date === dateKey ? o.skyDay : null;
      if (!sd) { try { sd = SB.sky.day(o.skyDay && o.skyDay.date ? o.skyDay.date : dateKey); } catch (e) { sd = null; } }
      bonusNodes = placeBonuses(steps, skyFx(sd, true).nodes || [], U.rng(U.hash(seed + ':bonus')), daily);
    }
    return {
      id: (daily ? 'daily-' : 'free-') + dateKey + (daily ? '' : '-' + index),
      daily, dateKey, seed, steps,
      pos: null, hp: 20, maxHp: 20, binds: daily ? BINDS.daily : BINDS.free, bound: [],
      earned: 0, secondWinds: 0, done: false, result: null,
      // extra fields (not in the contract's list, read freely)
      skyKey: o.skyDay && o.skyDay.date ? o.skyDay.date : dateKey,
      weather, firstRun, expeditionIndex: index,
      skyOn,                                 // always true since v0.2.0 (kept for saved runs and old readers)
      bonusNodes,                            // [{ node, kind, ... }] sky event nodes on this map (also on each node as node.bonus)
      body: driftBody(o.body),
      deckRating: o.deckRating == null ? null : +o.deckRating,
      path: [], finished: [], tactics: [], wildFights: 0
    };
  }

  // Put each sky-event bonus on a distinct wild node (steps 1 .. n-2). Mutates the nodes (node.bonus).
  const BONUS_TEXT = {
    starfall: b => 'Shooting star: +' + b.skyglass + ' Skyglass on a win',
    lunahare: () => 'Supermoon: a Lunahare waits here',
    darkelder: () => 'Super new moon: a tier 2 Darkmoon elder',
    tier2: b => 'Moon meets ' + (b.body ? b.body[0].toUpperCase() + b.body.slice(1) : 'a planet') + ': a tier 2 ' + (SB.ELEMENTS[b.element] ? SB.ELEMENTS[b.element].name.toLowerCase() : '') + ' creature'
  };
  function placeBonuses(steps, list, r, daily) {
    const out = [];
    if (!list.length) return out;
    const spots = [];
    steps.forEach((row, si) => { if (si >= 1 && si < steps.length - 1) row.forEach(nd => { if (nd.type === 'wild') spots.push(nd); }); });
    const order = U.shuffle(spots, r);
    list.forEach(b => {
      const nd = order.shift();
      if (!nd) return;
      const bonus = Object.assign({}, b);
      if (bonus.kind === 'starfall' && !daily) bonus.skyglass = Math.round(bonus.skyglass / 2);
      bonus.text = BONUS_TEXT[bonus.kind] ? BONUS_TEXT[bonus.kind](bonus) : bonus.kind;
      nd.bonus = bonus;
      out.push(Object.assign({ node: nd.id }, bonus));
    });
    return out;
  }

  function nodeAt(exp, step, index) { const row = exp.steps[step]; return row ? row[index] || null : null; }
  function choices(exp) {
    if (!exp || exp.done) return [];
    if (!exp.pos) return exp.steps[0].slice();
    const cur = nodeAt(exp, exp.pos.step, exp.pos.index);
    const next = exp.steps[exp.pos.step + 1];
    if (!cur || !next) return [];
    // the player moves on once the current node is finished
    if (exp.finished.indexOf(cur.id) < 0) return [];
    return cur.links.map(i => next[i]).filter(Boolean);
  }
  function enter(exp, index) {
    const opts = choices(exp);
    const step = exp.pos ? exp.pos.step + 1 : 0;
    const node = nodeAt(exp, step, index);
    if (!node || opts.indexOf(node) < 0) return null;
    exp.pos = { step, index };
    node.visited = true;
    exp.path.push(node.id);
    return node;
  }
  function findNode(exp, nodeOrId) {
    if (!nodeOrId) return exp.pos ? nodeAt(exp, exp.pos.step, exp.pos.index) : null;
    const id = typeof nodeOrId === 'string' ? nodeOrId : nodeOrId.id;
    for (const row of exp.steps) for (const n of row) if (n.id === id) return n;
    return null;
  }

  // ---- foes ----
  function wildOrdinal(exp, node) {
    // 1-based position of this node among the wild nodes on the player's path
    let n = 0;
    for (const id of exp.path) { const nd = findNode(exp, id); if (nd && (nd.type === 'wild' || nd.type === 'storm')) n++; if (id === node.id) return n; }
    return n + 1;
  }
  function wildFoes(exp, node, sky) {
    const r = U.rng(U.hash(exp.seed + ':' + node.id + ':foes'));
    const fx = expFx(exp, sky);
    const odds = roamOdds(sky, exp.weather, fx);
    let count;
    if (node.step <= 1) count = r() < 0.6 ? 1 : 2;
    else if (node.step < EARLY_STEPS) count = r() < 0.45 ? 1 : 2;     // early steps: at most 2
    else { const x = r(); count = x < 0.35 ? 1 : x < 0.8 ? 2 : 3; }
    const ids = [];
    if (node.type === 'storm') ids.push(creatureFor('storm', 1));
    // sky event nodes
    const bonus = node.bonus || null;
    if (bonus) {
      if (bonus.kind === 'lunahare') ids.push(creatureFor('moon', 1));
      else if (bonus.kind === 'tier2' && SB.LINEAGE_BY_ELEMENT[bonus.element]) ids.push(creatureFor(SB.LINEAGE_BY_ELEMENT[bonus.element], 2));
      else if (bonus.kind === 'darkelder') ids.push(creatureFor(LINEAGE_IDS[Math.floor(r() * 4)], 2));
      count = Math.max(count, ids.length);
    }
    if (exp.firstRun) {
      const ord = wildOrdinal(exp, node);
      if (ord <= 2) { ids.push(creatureFor('aries', 1)); count = Math.max(ids.length, ord === 1 ? 1 : 2); }
    }
    const t2Rate = Math.min(ODDS.tier2Max, ODDS.tier2 * (fx.rareMult || 1));   // 10%, 20% at full moon, 30% at a supermoon
    while (ids.length < count) {
      const lin = rollLineage(odds, r);
      if (lin === 'storm' || lin === 'moon') { ids.push(creatureFor(lin, 1)); continue; }
      const t2 = r() < t2Rate;
      ids.push(creatureFor(lin, t2 ? 2 : 1));
    }
    if (node.type === 'storm' && ids.length < 2 && r() < 0.5) { const l = rollLineage(roamOdds(sky, 'mild', fx), r); ids.push(creatureFor(l === 'storm' ? 'gemini' : l, 1)); }
    const lanes = ids.length === 1 ? [1] : ids.length === 2 ? [0, 2] : [0, 1, 2];
    const daySky = sky || null;
    return ids.map((cardId, i) => {
      const inst = makeInstance(cardId, daySky, exp.body, 'w' + U.hash(exp.id + ':' + node.id + ':' + i).toString(36) + i);
      inst.lane = lanes[i];
      return inst;
    });
  }

  // rivalDeck(targetRating, seed, opts { size: 20, level }) -> [cardIds] (no loaners), as close to the target as it can get
  function rivalDeck(target, seed, opts) {
    opts = opts || {};
    const size = opts.size || 20;
    const seedNum = typeof seed === 'number' ? seed : U.hash(String(seed || 'rival'));
    target = Math.max(1, +target || 20);
    let best = null, bestErr = Infinity;
    if (SB.cards && SB.cards.buildDeck) {
      for (let k = 0; k < 6 && bestErr > 0.03; k++) {
        for (const tac of [6, 5, 7, 4, 8]) {
          let d = null;
          try { d = SB.cards.buildDeck(target, seedNum + k * 7919, { size, tactics: tac }); } catch (e) { d = null; }
          if (!d || !d.length) continue;
          const err = Math.abs(rating(d) - target) / target;
          if (err < bestErr) { best = d; bestErr = err; }
          if (bestErr <= 0.03) break;
        }
      }
      if (best) return best;
    }
    // fallback: tier 1 creatures of every lineage plus tactics, upgraded one at a time toward the target
    const r = U.rng(seedNum);
    const tacs = tacticIds();
    const deck = [];
    for (let i = 0; i < size - 6; i++) deck.push(creatureFor(LINEAGE_IDS[i % 4], 1));
    for (let i = 0; i < 6; i++) deck.push(tacs[i % tacs.length]);
    for (let n = 0; n < 40 && rating(deck) < target; n++) {
      const i = Math.floor(r() * (size - 6));
      const d = getCard(deck[i]);
      if (d && d.next && d.tier === 1) {
        const old = deck[i]; deck[i] = d.next;
        if (rating(deck) - target > target - rating(deck.map((x, j) => j === i ? old : x))) { deck[i] = old; break; }
      }
    }
    return U.shuffle(deck, r);
  }

  // The first expedition is gentle: every sky and weather effect is on, but power boosts (weather, Moon, events)
  // help only the player's creatures, never the foes'.
  function isGentle(exp) { return !!(exp && (exp.firstRun || (exp.expeditionIndex | 0) === 1)); }
  function battleConfig(exp, node, player) {
    node = findNode(exp, node) || node;
    player = player || {};
    const sky = skyOf(exp);
    // Runs saved before v0.2.0 may hold skyOn: false; the sky and weather now apply on every expedition.
    const seed = U.hash(exp.seed + ':' + node.id);
    // camp at the gate: the Finisher starts part-charged against the boss
    const me = { leader: player.leader || 'vivi', hp: exp.hp, deck: player.deck || [], finisher: node.type === 'boss' ? HEAL.gateFinisher : 0 };
    const common = { seed, sky: sky || null, weather: exp.weather || 'mild', player: me, node: node.id, expedition: exp.id };
    // First expedition: the sky and weather are on, but their power boosts help only the player's side.
    if (isGentle(exp)) common.gentle = true;
    if (node.type === 'wild' || node.type === 'storm') {
      return Object.assign(common, { mode: 'wild', turnLimit: 5, foe: { wild: wildFoes(exp, node, sky), level: 'wild' }, binds: exp.binds });
    }
    if (node.type === 'rival' || node.type === 'boss') {
      const pr = player.deck && player.deck.length ? rating(player.deck) : (exp.deckRating || 20);
      const boss = node.type === 'boss';
      let target = pr * (boss ? DECK_MULT.boss : DECK_MULT.rival);
      let foeLeader = boss ? 'tomoe' : 'nyx', foeHp = 20;
      const B = exp.boss;   // v0.3.0 Sky Circuit: a fixed-strength boss for this run's stage; the rival stays below it
      if (B && B.leader) {
        if (boss) { target = B.power; foeLeader = B.leader; foeHp = B.hp || SB.foeHp(foeLeader, (SB.ladderStage(B.stage) || {}).bossHp); }
        else {
          target = Math.min(target, B.power * 0.9);
          foeLeader = ['nyx', 'mizore', 'vivi', 'tomoe'].find(id => id !== B.leader && id !== me.leader) || 'nyx';
          foeHp = SB.foeHp(foeLeader, SB.RIVAL_HP || 17);
        }
      }
      // phase 2 (v0.5.0): an Archon boss brings its own rules (archons.js) and a 10-turn night
      const archon = boss && SB.archons && SB.archons.is(foeLeader) ? foeLeader : undefined;
      return Object.assign(common, {
        mode: boss ? 'boss' : 'rival', turnLimit: archon ? 10 : 8, archon: archon,
        foe: { leader: foeLeader, hp: foeHp, deck: rivalDeck(target, U.hash(exp.seed + ':' + node.id + ':deck'), { level: boss ? 'boss' : 'rival' }), level: boss ? 'boss' : 'rival', rating: target },
        binds: 0
      });
    }
    return null; // shrine: no fight
  }

  // v0.3.0 Sky Circuit: which boss ends a run that starts now. cleared = stages beaten; power = Deck Power.
  // The next stage is offered only when power reaches its needPower; otherwise a rematch of the last stage beaten.
  function pickBoss(cleared, power, playerLeader) {
    cleared = cleared | 0;
    const next = SB.ladderStage(cleared + 1);
    const ready = power >= next.needPower && !next.locked;   // a locked Archon (no art yet) is never offered
    const st = ready || cleared === 0 ? next : SB.ladderStage(cleared);
    const leader = st.boss === playerLeader ? st.alt : st.boss;
    const rematch = !(ready || cleared === 0);
    return { stage: st.stage, place: st.place, leader: leader, power: st.bossPower, hp: Math.round(SB.foeHp(leader, st.bossHp) * (rematch ? 0.8 : 1)), need: st.needPower,
      rematch: !(ready || cleared === 0), next: { stage: next.stage, place: next.place, leader: next.boss === playerLeader ? next.alt : next.boss, need: next.needPower, ready: ready, locked: !!next.locked } };
  }

  function shrineOptions(exp, node) {
    node = findNode(exp, node) || node;
    const r = U.rng(U.hash(exp.seed + ':' + (node ? node.id : 'shrine') + ':shrine'));
    const tacs = tacticIds();
    const cardId = tacs[Math.floor(r() * tacs.length)];
    const d = getCard(cardId);
    const amount = exp.daily ? REWARD.shrineSkyglass : Math.round(REWARD.shrineSkyglass / 2);
    const heal = HEAL.shrine + ((expFx(exp).shrineHeal) || 0);
    return [
      { id: 'heal', amount: heal, text: 'Heal ' + heal },
      { id: 'tactic', cardId, text: 'Take ' + (d ? d.name : cardId) },
      { id: 'skyglass', amount, text: 'Take ' + amount + ' Skyglass' }
    ];
  }

  // finishNode(exp, node, battleSummary | shrineChoice) -> { skyglass, events }
  // events: { t:'skyglass', amount, reason } { t:'hp', hp } { t:'bound', count, instances } { t:'heal', amount, hp }
  //         { t:'tactic', cardId } { t:'complete' } { t:'lost' } { t:'flee' }
  function finishNode(exp, node, res) {
    node = findNode(exp, node);
    const events = [];
    if (!node) return { skyglass: 0, events };
    if (exp.finished.indexOf(node.id) >= 0) return { skyglass: 0, events: [{ t: 'already' }] };
    exp.finished.push(node.id);
    node.visited = true;
    let dust = 0;
    const half = x => exp.daily ? x : Math.round(x / 2);
    if (node.type === 'shrine') {
      const id = typeof res === 'string' ? res : res && res.id;
      const opts = shrineOptions(exp, node);
      const opt = opts.find(o => o.id === id) || opts[0];
      if (opt.id === 'heal') { exp.hp = Math.min(exp.maxHp, exp.hp + opt.amount); events.push({ t: 'heal', amount: opt.amount, hp: exp.hp }); }
      else if (opt.id === 'tactic') { exp.tactics.push(opt.cardId); events.push({ t: 'tactic', cardId: opt.cardId }); }
      else { dust += opt.amount; events.push({ t: 'skyglass', amount: opt.amount, reason: 'shrine' }); }
    } else {
      const s = res || {};
      const result = s.result || 'loss';
      if (node.type === 'wild' || node.type === 'storm') exp.wildFights++;
      const bound = (s.bound || []).filter(Boolean).map(b => Object.assign({}, b, { loaner: false }));
      bound.forEach(b => { delete b.lane; if (!b.uid) b.uid = U.uid(); });
      if (bound.length) {
        exp.bound = exp.bound.concat(bound);
        exp.binds = Math.max(0, exp.binds - bound.length);
        events.push({ t: 'bound', count: bound.length, instances: bound });
      }
      if (result === 'win') {
        const fx = expFx(exp);
        let base = REWARD[node.type] || REWARD.wild;
        const wildish = node.type === 'wild' || node.type === 'storm';
        if (wildish) base = Math.round(base * (fx.skyglassMult || 1)); // Darkmoon forms pay double (x4 at a super new moon); eclipses x1.5
        const hpLeft = Math.max(0, s.hpLeft == null ? exp.hp : s.hpLeft);
        const amount = half(base + REWARD.perHp * hpLeft);
        dust += amount;
        exp.hp = Math.max(1, Math.min(exp.maxHp, hpLeft));
        events.push({ t: 'skyglass', amount, reason: node.type });
        if (node.bonus && node.bonus.kind === 'starfall' && node.bonus.skyglass) {
          dust += node.bonus.skyglass;
          events.push({ t: 'skyglass', amount: node.bonus.skyglass, reason: 'starfall' });
        }
        // recovery: a rival win heals 6; Ophiuchus season heals 2 after every win
        let heal = (node.type === 'rival' ? HEAL.rivalWin : wildish ? HEAL.wildWin : 0) + (fx.winHeal || 0);
        heal = Math.min(heal, exp.maxHp - exp.hp);
        if (heal > 0 && node.type !== 'boss') { exp.hp += heal; events.push({ t: 'heal', amount: heal, hp: exp.hp, reason: node.type === 'rival' ? 'rival' : 'sky' }); }
        events.push({ t: 'hp', hp: exp.hp });
        if (node.type === 'boss') { exp.result = 'complete'; exp.done = true; events.push({ t: 'complete' }); }
      } else if (result === 'flee') {
        if (s.hpLeft != null) exp.hp = Math.max(1, Math.min(exp.maxHp, s.hpLeft));
        events.push({ t: 'flee' }, { t: 'hp', hp: exp.hp });
      } else {
        exp.hp = 0; exp.result = 'lost'; exp.done = true;
        events.push({ t: 'lost' });
      }
    }
    // camp at the gate: finishing the last node before the boss (and not losing) heals
    if (!exp.done && HEAL.gate > 0 && node.step === exp.steps.length - 2 && exp.hp > 0) {
      const g = Math.min(HEAL.gate, exp.maxHp - exp.hp);
      if (g > 0) { exp.hp += g; events.push({ t: 'heal', amount: g, hp: exp.hp, reason: 'gate' }); }
      events.push({ t: 'gate', hp: exp.hp });
    }
    exp.earned += dust;
    return { skyglass: dust, events };
  }

  // end(exp, keptUids) -> { kept, released, releasedSkyglass, bonus, earned, tactics }
  function end(exp, keptUids) {
    const want = (keptUids || []).filter((u, i, a) => a.indexOf(u) === i);
    const kept = [];
    want.forEach(u => { if (kept.length < KEEP_MAX) { const b = exp.bound.find(x => x.uid === u); if (b) kept.push(b); } });
    const released = exp.bound.filter(b => kept.indexOf(b) < 0);
    const releasedSkyglass = released.length * REWARD.release;
    const bonus = exp.daily && exp.result === 'complete' ? REWARD.dailyBonus : 0;
    if (!exp.result) exp.result = 'lost';
    exp.done = true;
    return { kept, released, releasedSkyglass, bonus, earned: exp.earned, tactics: exp.tactics.slice() };
  }

  // One Sky Bounty per day, seeded by the date. body = where catches take their halves ('sun' default).
  function bounty(skyDay, body) {
    const key = skyDay && skyDay.date ? skyDay.date : U.dateKey();
    const r = U.rng(U.hash('skybind-bounty:' + key));
    body = driftBody(body);
    const halves = SB.sky && skyDay ? SB.sky.halves(skyDay, body) : null;
    const reward = REWARD.bounty;
    const opts = [];
    // a true half that today's catches can carry
    LINEAGE_IDS.forEach(l => {
      const t = halves && SB.sky ? SB.sky.isTrue(l, halves) : { seasonTrue: false, starTrue: false };
      const nm = SB.LINEAGES[l].name;
      if (t.seasonTrue) opts.push({ id: 'season-' + l, w: 3, text: 'Bind a Season-true ' + nm + ' creature', test: i => lineageOf(i.cardId) === l && !!i.seasonTrue });
      if (t.starTrue) opts.push({ id: 'star-' + l, w: 3, text: 'Bind a Star-true ' + nm + ' creature', test: i => lineageOf(i.cardId) === l && !!i.starTrue });
    });
    const el = skyDay && skyDay.roamElement;
    if (el) {
      const elName = SB.ELEMENTS[el].name.toLowerCase();
      const star = SB.sky ? SB.sky.label(skyDay.moon.star) : '';
      opts.push({ id: 'element-' + el, w: 3, text: 'Bind a ' + elName + ' creature under ' + star + (/s$/.test(star) ? "'" : "'s") + ' stars', test: i => elementOf(i.cardId) === el });
    }
    const others = LINEAGE_IDS.filter(l => !el || SB.LINEAGE_BY_ELEMENT[el] !== l);
    const l2 = others[Math.floor(r() * others.length)];
    const ln = SB.LINEAGES[l2].name;
    opts.push({ id: 'lineage-' + l2, w: 2, text: 'Bind ' + (/^[AEIOU]/.test(ln) ? 'an ' : 'a ') + ln + '-lineage creature', test: i => lineageOf(i.cardId) === l2 });
    opts.push({ id: 'tier2', w: 1, text: 'Bind a tier 2 creature', test: i => { const d = getCard(i.cardId); return !!d && d.tier === 2; } });
    let total = opts.reduce((a, o) => a + o.w, 0), x = r() * total, pick = opts[opts.length - 1];
    for (const o of opts) { if ((x -= o.w) < 0) { pick = o; break; } }
    return { id: 'bounty-' + key + '-' + pick.id, date: key, text: pick.text, test: inst => { try { return !!inst && pick.test(inst); } catch (e) { return false; } }, reward };
  }

  // ---- Today's sky, explained: every effect in one plain line with the numbers the game applies ----
  // skyBrief(skyDay, weatherKind, { gentle, daily, mode: 'any'|'wild'|'rival' }) ->
  //   { fight: [lines from SB.battle.explain], trip: [lines], catch: [lines], other: [lines], gentle, odds }
  // A line: { id, icon, cause, effect, text, ... }.
  function pctS(p) { const v = Math.round(p * 1000) / 10; return (v % 1 ? v.toFixed(1) : String(v)) + '%'; }
  function elNameLow(el) { return SB.ELEMENTS[el] ? SB.ELEMENTS[el].name.toLowerCase() : String(el || ''); }
  function line(o) { o.text = o.cause + ': ' + o.effect; return o; }
  function skyBrief(skyDay, weather, o) {
    o = o || {};
    weather = weather || 'mild';
    const gentle = !!o.gentle, mode = o.mode || 'any';
    const out = { fight: [], trip: [], catch: [], other: [], gentle: gentle, odds: null };
    if (SB.battle && SB.battle.effectsFor) {
      const bfx = SB.battle.effectsFor(mode === 'any' ? 'wild' : mode, skyDay || null, weather, gentle);
      out.fight = SB.battle.explain(bfx, { sky: skyDay, mode: mode });
    }
    if (!skyDay) return out;
    const fx = skyFx(skyDay, true);
    const odds = roamOdds(skyDay, weather, fx);
    out.odds = odds;
    // who roams
    const byEl = {};
    LINEAGE_IDS.forEach(l => { const el = SB.LINEAGES[l].element; byEl[el] = (byEl[el] || 0) + (odds[l] || 0); });
    const els = Object.keys(byEl).sort((a, b) => byEl[b] - byEl[a]);
    const top = els[0], even = Math.abs(byEl[els[0]] - byEl[els[els.length - 1]]) < 0.005;
    const why = [];
    const moonEl = skyDay.roamElement, wEl = SB.weather && SB.weather.favours ? SB.weather.favours(weather) : null;
    if (moonEl) why.push('the Moon\u2019s stars');
    if (wEl) why.push('the ' + (SB.weather && SB.weather.name ? SB.weather.name(weather) : weather).toLowerCase());
    if (fx.roamElement) why.push('the festival');
    out.trip.push(line({ id: 'roam', icon: even ? 'starlight' : top, cause: 'Wild creatures',
      effect: even ? 'every element roams evenly (' + pctS(byEl[top]) + ' each)' : els.filter(e => byEl[e] > 0).map(e => elNameLow(e) + ' ' + pctS(byEl[e])).join(', ') + (why.length ? ' (' + (why.length > 1 ? why.slice(0, -1).join(', ') + ' and ' + why[why.length - 1] : why[0]) + ')' : ''), odds: byEl }));
    if (odds.storm) out.trip.push(line({ id: 'voltjay', icon: 'air', cause: weather === 'storm' ? 'Storm' : 'Sky events', effect: 'Voltjay roams (' + pctS(odds.storm) + ' of wild creatures)' + (weather === 'storm' ? ', and storm fronts sit on the map' : '') }));
    if (odds.moon) out.trip.push(line({ id: 'lunahare', icon: 'moon', cause: fx.full >= 2 ? 'Supermoon' : fx.full ? 'Full Moon' : 'Sky events', effect: 'Lunahare roams (' + pctS(odds.moon) + ' of wild creatures)' }));
    const t2 = Math.min(ODDS.tier2Max, ODDS.tier2 * (fx.rareMult || 1));
    if ((fx.rareMult || 1) > 1) out.trip.push(line({ id: 'tier2', icon: 'starlight', cause: fx.full ? (fx.full >= 2 ? 'Supermoon' : 'Full Moon') : 'Sky events', effect: 'tier 2 wild creatures are ' + pctS(t2) + ' of the rest (usually ' + pctS(ODDS.tier2) + ')' }));
    if ((fx.skyglassMult || 1) !== 1) out.trip.push(line({ id: 'glass', icon: 'skyglass', cause: fx.newMoon ? (fx.newMoon >= 2 ? 'Super new Moon' : 'New Moon') : 'Sky events', effect: 'wild wins pay x' + (+fx.skyglassMult.toFixed(2)) + ' Skyglass (' + Math.round(REWARD.wild * fx.skyglassMult) + ' in place of ' + REWARD.wild + ', before the health bonus)' }));
    (fx.nodes || []).forEach((n, i) => {
      const b = Object.assign({}, n);
      if (b.kind === 'starfall' && o.daily === false) b.skyglass = Math.round(b.skyglass / 2);
      const t = BONUS_TEXT[b.kind] ? BONUS_TEXT[b.kind](b) : b.kind;
      const k = t.indexOf(': ');
      out.trip.push(line({ id: 'node' + i, icon: 'starlight', cause: k > 0 ? t.slice(0, k) : 'Sky event', effect: (k > 0 ? t.slice(k + 2) : t) + ' (a marked star on the map)' }));
    });
    if (fx.winHeal || fx.shrineHeal) out.trip.push(line({ id: 'heal', icon: 'con-ophiuchus', cause: 'Ophiuchus season', effect: [fx.winHeal ? 'every win heals ' + fx.winHeal + ' more' : '', fx.shrineHeal ? 'shrines heal ' + (HEAL.shrine + fx.shrineHeal) + ' (usually ' + HEAL.shrine + ')' : ''].filter(Boolean).join('; ') }));
    if ((fx.driftMergeMult || 1) < 1) out.trip.push(line({ id: 'driftcost', icon: 'skyglass', cause: 'Eclipse', effect: 'Drift merges in the Observatory cost ' + (fx.driftMergeMult === 0.5 ? 'half' : 'x' + fx.driftMergeMult) }));
    if (fx.marks && fx.marks.length) {
      const nm = fx.marks.map(id => (SB.sky && SB.sky.markLabel ? SB.sky.markLabel(id) : id)).join(', ');
      out.catch.push(line({ id: 'mark', icon: 'bind', cause: 'Sky mark', effect: 'every catch today keeps the ' + nm + ' mark' + (fx.marks.length > 1 ? 's' : '') + ' for good: +' + ((SB.cards && SB.cards.MARK_GUARD) || 1) + ' guard in every fight' + (gentle ? '' : ' (wild creatures met today carry it too)') }));
    }
    // the two halves catches carry, and who is Season-true / Star-true today
    const body = driftBody(o.body);
    const hv = SB.sky && SB.sky.halves ? SB.sky.halves(skyDay, body) : null;
    if (hv) {
      const lab = x => (SB.sky.label ? SB.sky.label(x) : x);
      const bn = body === 'sun' ? 'Sun' : 'Moon';
      out.catch.push(line({ id: 'halves', icon: hv.star, cause: 'Today\u2019s catches', effect: 'Season Sign ' + lab(hv.season) + ' and Star Sign ' + lab(hv.star) + ', taken from the ' + bn }));
      const trues = [];
      LINEAGE_IDS.forEach(l => {
        const t = SB.sky.isTrue(l, hv), L = SB.LINEAGES[l];
        if (t.seasonTrue || t.starTrue) trues.push({ l, t, L });
      });
      if (trues.length) trues.forEach(x => out.catch.push(line({ id: 'true-' + x.l, icon: x.l, cause: x.L.name + ' line', effect: 'a catch today is ' + (x.t.seasonTrue && x.t.starTrue ? 'Season-true and Star-true: a Drift form on its own' : (x.t.seasonTrue ? 'Season-true' : 'Star-true') + ': merge it with a ' + (x.t.seasonTrue ? 'Star-true' : 'Season-true') + ' one for its Drift form') })));
      else {
        let best = null;
        if (SB.sky.nextWindow) LINEAGE_IDS.forEach(l => ['star', 'season'].forEach(half => {
          const w = SB.sky.nextWindow(l, half, skyDay.date, body);
          if (w && (!best || w.start < best.w.start)) best = { l, half, w };
        }));
        out.catch.push(line({ id: 'true-none', icon: 'starlight', cause: 'Drift halves', effect: 'no line is Season-true or Star-true today' + (best ? '; next: ' + SB.LINEAGES[best.l].name + ' ' + (best.half === 'star' ? 'Star' : 'Season') + '-true from ' + U.shortDate(best.w.start) : '') }));
      }
    }
    // planets with nothing to do today
    const busy = {};
    if (skyDay.retro) Object.keys(skyDay.retro).forEach(k => { if (skyDay.retro[k] && (k === 'mercury' || k === 'mars')) busy[k] = true; });
    (skyDay.events || []).forEach(e => { const t = (e.name + ' ' + (e.id || '')).toLowerCase(); (skyDay.planets || []).forEach(p => { if (t.indexOf(String(p.name).toLowerCase()) >= 0) busy[String(p.name).toLowerCase()] = true; }); });
    const idle = (skyDay.planets || []).filter(p => !busy[String(p.name).toLowerCase()]).map(p => p.name);
    if (idle.length) out.other.push(line({ id: 'planets', icon: 'starlight', cause: idle.join(', '), effect: 'no effect today. A planet changes play only when it turns around (retrograde), stands still, or meets another planet' }));
    return out;
  }

  SB.expedition = {
    create, choices, enter, battleConfig, roamOdds, rivalDeck, shrineOptions, finishNode, end, bounty, pickBoss,
    secondWindCost(exp) { const n = exp.secondWinds || 0; return n < SECOND_WIND.length ? SECOND_WIND[n] : null; },
    node: findNode,
    REWARD, BINDS, KEEP_MAX, SECOND_WIND, ODDS, HEAL, EARLY_STEPS, DECK_MULT, MAP, skyFx, isGentle, skyBrief
  };
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
