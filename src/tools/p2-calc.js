// Skybind phase 2 battle-system calculation (zodiac bosses and Archons). Measures, with the mid-skill bot:
//   A. how strong a player's deck is when phase 2 would open, and how far it grows (careers from the starter deck)
//   B. whether today's boss system can still challenge those decks (deck cap, health needed for a 50% fight, fight length)
//   C. what each proposed Archon power is worth, as a change in the bot's win rate, prototyped outside battle.js
//   D. phases, Decrees (Archon Finishers), Starlight tithe and the turn limit
// Run: cd src && NODE_PATH=<dir with astronomy-engine> node tools/p2-calc.js [--quick]
'use strict';
const path = require('path'), fs = require('fs');
const src = path.join(__dirname, '..');
const SB = require(path.join(src, 'core.js'));
['sky.js', 'weather.js', 'cards.js', 'battle.js', 'ai.js', 'expedition.js', 'meta.js'].forEach(f => require(path.join(src, f)));
const C = SB.cards, BT = SB.battle, E = SB.expedition, U = SB.util, M = SB.meta;
const QUICK = process.argv.includes('--quick');
const N = QUICK ? 120 : 300;
const out = []; const log = (l) => { out.push(l); console.log(l); };
const pct = x => (100 * x).toFixed(0) + '%';
const t0 = Date.now();

// ------------------------------------------------------------ hooks: prototype Archon rules without touching battle.js
let ARCH = null;   // the active prototype: { slBonus, onPlan(s), afterClash(s, ev), preClash(s), phases, ... }
const origPlan = SB.ai.plan;
SB.ai.plan = function (s, side, level) {
  if (ARCH && side === 'e' && s.archon) { if (ARCH.slBonus) s.e.sl += ARCH.slBonus; if (ARCH.onPlan) ARCH.onPlan(s); }
  return origPlan.call(this, s, side, level);
};
function play(cfg, arch) {
  ARCH = arch || null;
  const s = BT.create(cfg);
  s.archon = !!arch;
  if (arch && arch.init) arch.init(s);
  let g = 0;
  while (!s.over && g++ < 40) {
    BT.startTurn(s); if (s.over) break;
    if (arch && arch.onTurn) arch.onTurn(s);
    BT.autoPlay(s, 'p', 'player');
    if (arch && arch.preClash) arch.preClash(s);
    const hpE = s.e.hp;
    const ev = BT.clash(s);
    if (arch && arch.afterClash) arch.afterClash(s, ev, hpE);
    if (arch && arch.phases && s.over !== 'loss') phaseCheck(s, arch);
  }
  ARCH = null;
  return s;
}
// phases: the foe's health is split into bands; with a shield, damage past a band's floor is lost that turn, and
// crossing a band fires the phase change (arch.onPhase)
function revive(s) {
  if (s.over !== 'win' || s.p.hp <= 0) return;
  s.over = null; s.dawn = false;
  if (s.turn >= s.maxTurns) { const win = s.p.hp > s.e.hp; s.over = win ? 'win' : 'loss'; s.dawn = true; }
}
function phaseCheck(s, arch) {
  const P = s.phase || (s.phase = { i: 0 });
  const floors = arch.phases;
  while (P.i < floors.length) {
    const floor = Math.round(s.e.maxHp * floors[P.i]);
    if (s.e.hp > floor) break;
    if (arch.shield) { s.stats.lostToShield = (s.stats.lostToShield || 0) + (floor - Math.max(s.e.hp, 0)); s.e.hp = floor; revive(s); }
    P.i++;
    if (arch.onPhase && !s.over) arch.onPhase(s, P.i);
    if (arch.shield) break;
  }
}

// ------------------------------------------------------------ decks
function gateDeck(power, stars, seed) {
  if (power <= 20 && !stars) return C.STARTER_CREATURES.map((c, i) => C.makeInstance(c, null, 'sun', { uid: 'L' + i, loaner: true })).concat(C.STARTER_TACTICS.map((c, i) => ({ uid: 'T' + i, cardId: c })));
  const starIds = ['starram', 'starbull', 'startwin', 'starshell'];
  const sPart = Array.from({ length: stars }, (_, k) => starIds[(seed + k) % 4]);
  const rest = C.buildDeck(Math.max(14, power - sPart.reduce((a, id) => a + C.ratingOf(id), 0)), seed, { size: 20 - stars, tactics: 6 });
  return sPart.concat(rest).map((id, i) => C.get(id).kind === 'tactic' ? { uid: 'T' + i, cardId: id } : C.makeInstance(id, null, 'sun', { uid: 'D' + i }));
}
const foeDeck = (power, seed) => E.rivalDeck(power, seed ^ 0x5bd1, { level: 'boss' });
const WEATHERS = ['mild', 'mild', 'clear', 'clouds', 'rain', 'wind', 'storm', 'heat', 'fog', 'snow'];
// player decks: a number = a built test deck of that Deck Power; a string = a real deck saved from part A's careers
// ('entry' = the deck when Stage 4 was cleared, 'latePlain' / 'lateStar' = after 100 runs without / with Star merges)
let POOL = null;
try { POOL = JSON.parse(fs.readFileSync(path.join(__dirname, 'p2-decks.json'), 'utf8')); } catch (e) { POOL = null; }
function playerDeck(pPower, pStars, seed) {
  if (typeof pPower !== 'string') return gateDeck(pPower, pStars, seed % 97);
  const L = POOL[pPower], d = L[seed % L.length];
  return d.map((x, i) => C.get(x.cardId).kind === 'tactic' ? { uid: 'T' + i, cardId: x.cardId } : C.makeInstance(x.cardId, null, 'sun', { uid: 'P' + i, loaner: x.loaner }));
}
function bossCfg(i, tag, pPower, pStars, fPower, fHp, o) {
  o = o || {};
  const seed = U.hash('p2' + tag + ':' + i), r = U.rng(seed);
  return { mode: 'boss', seed, sky: null, weather: o.weather || WEATHERS[Math.floor(r() * WEATHERS.length)], turnLimit: o.turns || 8,
    player: { leader: o.leader || 'vivi', hp: o.php || 20, deck: playerDeck(pPower, pStars, seed), finisher: 5 },
    foe: { leader: o.foeLeader || 'tomoe', hp: fHp, deck: o.fdeck ? o.fdeck(seed) : foeDeck(fPower, seed), level: 'boss' } };
}
function trial(tag, pPower, pStars, fPower, fHp, arch, o) {
  let w = 0, turns = 0, dawn = 0, lost = 0, dealt = 0, taken = 0;
  for (let i = 0; i < N; i++) {
    const s = play(bossCfg(i, tag, pPower, pStars, fPower, fHp, o), arch && arch());
    if (s.over === 'win') w++;
    turns += s.turn; if (s.dawn) dawn++; dealt += s.e.maxHp - Math.max(0, s.e.hp); taken += s.p.maxHp - Math.max(0, s.p.hp);
    lost += s.stats.lostToShield || 0;
  }
  return { win: w / N, turns: turns / N, dawn: dawn / N, dpt: dealt / turns, tpt: taken / turns, lost: lost / N };
}
// health that gives the bot a 50% win (bisection on integer health)
function hp50(tag, pPower, pStars, fPower, arch, o) {
  let lo = 8, hi = 200;
  for (let k = 0; k < 7; k++) { const mid = Math.round((lo + hi) / 2); const t = trial(tag + 'h' + mid, pPower, pStars, fPower, mid, arch, o); if (t.win > 0.5) lo = mid; else hi = mid; }
  const h = Math.round((lo + hi) / 2);
  return Object.assign({ hp: h }, trial(tag + 'hf', pPower, pStars, fPower, h, arch, o));
}

// ------------------------------------------------------------ A. careers: deck strength when phase 2 opens
function autoDeck(st) {
  const tac = st.deck.filter(id => /^tactic:/.test(id)), loaners = st.deck.filter(id => /^loaner:/.test(id));
  const own = st.collection.slice().sort((a, b) => C.ratingOf(b) - C.ratingOf(a));
  const slots = 20 - tac.length, caps = { 5: 4, 3: 6 }, used = {}, pick = [];
  own.forEach(c => { const cost = (C.get(c.cardId) || {}).cost | 0; if (pick.length >= slots) return; if (caps[cost] != null && (used[cost] | 0) >= caps[cost]) return; used[cost] = (used[cost] | 0) + 1; pick.push(c.uid); });
  let li = 0; while (pick.length < slots) { const e = loaners[li++] || ('loaner:ramspark:' + (40 + li)); pick.push(e); }
  st.deck = tac.concat(pick);
}
function autoMerge(st, stars) {
  for (let guard = 0; guard < 40; guard++) {
    const byId = {}; st.collection.forEach(c => { if (!c.loaner) (byId[c.cardId] = byId[c.cardId] || []).push(c); });
    let best = null;
    Object.keys(byId).forEach(id => { const L = byId[id]; if (L.length < 2) return; const d = C.get(id); if (!stars && d.tier === 3) return;
      const chk = M.mergeCheck(L[0].uid, L[1].uid); if (chk && chk.ok && (chk.cost | 0) <= st.skyglass) { const t = d.tier === 3 ? 3 : d.tier === 2 ? 2 : 1; if (!best || t > best.t) best = { t, a: L[0].uid, b: L[1].uid }; } });
    if (!best) return; const r = M.merge(best.a, best.b); if (!r.ok) return;
  }
}
function deckShape() {
  const d = M.deckInstances(), o = { t1: 0, t2: 0, t3: 0, drift: 0, star: 0, five: 0 };
  d.forEach(x => { const c = C.get(x.cardId); if (!c || c.kind !== 'creature') return; if (c.tier === 1) o.t1++; else if (c.tier === 2) o.t2++; else if (c.tier === 3) o.t3++; else if (c.tier === 'drift') o.drift++; else if (c.tier === 'star') o.star++; if (c.cost === 5) o.five++; });
  return o;
}
const snap = () => M.deckInstances().map(x => ({ cardId: x.cardId, loaner: !!x.loaner }));
function career(ci, stars, RUNS) {
  M.reset(); const st = M.state; st.tutorialDone = true; st.firstMergeDone = false;
  const tr = { clear4: null, powerAt: [], shapeAt: {}, powerAtClear4: null };
  for (let run = 0; run < RUNS; run++) {
    const power = C.deckRating(M.deckInstances());
    const boss = E.pickBoss(st.ladder.cleared | 0, power, st.leader);
    const key = U.addDays('2027-01-01', Math.floor(run / 2) + ci * 61), daily = run % 2 === 0;
    const r = U.rng(U.hash('p2career' + ci + ':' + run + (stars ? 's' : 'n')));
    const weather = WEATHERS[Math.floor(r() * WEATHERS.length)];
    const ex = E.create({ dateKey: key, daily, skyDay: SB.sky.day(key), weather, expeditionIndex: run + 1, firstRun: run === 0, deckRating: power, salt: 'p2' + ci + (stars ? 's' : 'n') });
    ex.boss = boss; const deck = M.deckInstances();
    while (!ex.done) {
      const ch = E.choices(ex); if (!ch.length) break;
      const pickI = (() => { const hurt = ex.hp < 12; const want = hurt ? ['shrine', 'wild', 'storm', 'rival', 'boss'] : ['wild', 'storm', 'shrine', 'rival', 'boss']; for (const t of want) { const c = ch.find(x => x.type === t || (x.node && x.node.type === t)); if (c) return c.index; } return ch[0].index; })();
      const nd = E.enter(ex, pickI);
      if (nd.type === 'shrine') { const f = E.finishNode(ex, nd, ex.hp < 14 ? 'heal' : 'skyglass'); st.skyglass += (f && f.skyglass) | 0; continue; }
      const s = BT.create(E.battleConfig(ex, nd, { leader: st.leader, deck })); let g = 0;
      while (!s.over && g++ < 30) { BT.startTurn(s); if (s.over) break; BT.autoPlay(s, 'p', 'player'); BT.clash(s); }
      const sum = BT.summary(s); const fr = E.finishNode(ex, nd, sum); st.skyglass += (fr && fr.skyglass) | 0;
      if (sum.result === 'loss' && !ex.done) { ex.done = true; ex.result = 'lost'; }
      if (nd.type === 'boss') { ex.done = true; ex.result = sum.result === 'win' ? 'complete' : 'lost'; }
    }
    const bound = (ex.bound || []).slice().sort((a, b) => C.ratingOf(b) - C.ratingOf(a));
    const end = E.end(ex, bound.slice(0, E.KEEP_MAX).map(b => b.uid));
    (end.kept || []).forEach(k => M.addCatch(k)); st.skyglass += (end.releasedSkyglass | 0) + (end.bonus | 0); st.expeditionsDone++;
    if (ex.result === 'complete' && !boss.rematch && boss.stage > (st.ladder.cleared | 0)) {
      const L = SB.ladderStage(boss.stage); st.ladder.cleared = boss.stage; st.skyglass += L.skyglass;
      const lin = SB.LINEAGE_BY_ELEMENT[SB.HEROINES[boss.leader].element];
      const td = C.list(c => c.kind === 'creature' && c.lineage === lin && c.tier === L.trophyTier)[0];
      if (td) M.addCatch(C.makeInstance(td.id, null, 'moon', { uid: U.uid() }));
    }
    autoMerge(st, stars); autoDeck(st);
    const p = Math.round(C.deckRating(M.deckInstances()));
    tr.powerAt.push(p);
    if (tr.clear4 == null && st.ladder.cleared >= 4) { tr.clear4 = run + 1; tr.powerAtClear4 = p; tr.shapeAt.clear4 = deckShape(); tr.deckClear4 = snap(); }
    if (run + 1 === 30) tr.shapeAt[30] = deckShape();
    if (run + 1 === RUNS) { tr.shapeAt.end = deckShape(); tr.deckEnd = snap(); }
  }
  return tr;
}
const med = a => { const v = a.filter(x => x != null).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null; };
const q = (a, f) => { const v = a.filter(x => x != null).sort((x, y) => x - y); return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * f))] : null; };

log('# Skybind phase 2: battle-system calculation');
log('');
log('Generated ' + new Date().toISOString() + ' by `node tools/p2-calc.js` on v' + SB.VERSION + '. All numbers come from the mid-skill bot (tools/ai.js player level) against the boss AI, ' + N + ' fights per cell unless noted. Archon powers in part C are prototyped outside battle.js, so the boss AI does not plan around them (a real build lets it).');
log('');
const CAREERS = QUICK ? 6 : 12, RUNS = QUICK ? 60 : 100;
log('## A. Player decks when phase 2 opens (' + CAREERS + ' careers x ' + RUNS + ' runs from the starter deck, Vivi)');
log('');
log('| Star merges | Run Stage 4 cleared (median) | Deck Power then (median, 10th-90th) | Deck Power run 30 | Run 60 | Run ' + RUNS + ' | Deck at Stage 4 clear (t1/t2/t3/Drift/Star) | Deck at run ' + RUNS + ' |');
log('| --- | --- | --- | --- | --- | --- | --- | --- |');
const careerOut = {};
for (const stars of [false, true]) {
  const all = []; for (let ci = 0; ci < CAREERS; ci++) all.push(career(ci, stars, RUNS));
  careerOut[stars] = all;
  const shp = k => { const v = all.map(c => c.shapeAt[k]).filter(Boolean); if (!v.length) return '-'; const m = f => Math.round(v.reduce((a, x) => a + x[f], 0) / v.length * 10) / 10; return [m('t1'), m('t2'), m('t3'), m('drift'), m('star')].join('/'); };
  log('| ' + (stars ? 'on' : 'off') + ' | ' + med(all.map(c => c.clear4)) + ' | ' + med(all.map(c => c.powerAtClear4)) + ' (' + q(all.map(c => c.powerAtClear4), 0.1) + '-' + q(all.map(c => c.powerAtClear4), 0.9) + ') | ' + med(all.map(c => c.powerAt[29])) + ' | ' + med(all.map(c => c.powerAt[59])) + ' | ' + med(all.map(c => c.powerAt[RUNS - 1])) + ' | ' + shp('clear4') + ' | ' + shp('end') + ' |');
}
log('');
const entry = med(careerOut[true].map(c => c.powerAtClear4).concat(careerOut[false].map(c => c.powerAtClear4)));
const late = med(careerOut[true].map(c => c.powerAt[RUNS - 1]));
const latePlain = med(careerOut[false].map(c => c.powerAt[RUNS - 1]));
POOL = { entry: [], latePlain: [], lateStar: [] };
[false, true].forEach(st => careerOut[st].forEach(c => { if (c.deckClear4) POOL.entry.push(c.deckClear4); POOL[st ? 'lateStar' : 'latePlain'].push(c.deckEnd); }));
fs.writeFileSync(path.join(__dirname, 'p2-decks.json'), JSON.stringify(POOL));
const poolPower = k => Math.round(POOL[k].reduce((a, d) => a + C.deckRating(d), 0) / POOL[k].length);
log('Real career decks kept for parts B to D: ' + POOL.entry.length + ' entry decks (Deck Power about ' + poolPower('entry') + '), ' + POOL.latePlain.length + ' late plain (' + poolPower('latePlain') + '), ' + POOL.lateStar.length + ' late with Star forms (' + poolPower('lateStar') + ').');
log('Phase 2 entry Deck Power (both career kinds): about ' + entry + '. Late game: about ' + latePlain + ' without Star forms, ' + late + ' with them.');

// ------------------------------------------------------------ B. can today's bosses still fight those decks?
log('');
log('## B. Today\u2019s boss system against phase 2 decks');
log('');
const maxFoe = [60, 90, 120, 160, 200].map(t => C.deckRating(foeDeck(t, 7)));
log('- Boss deck ceiling: asking the deck builder for 60 / 90 / 120 / 160 / 200 gives ' + maxFoe.join(' / ') + '. Boss decks stop at tier 3 (no Drift or Star), so about ' + Math.max.apply(null, maxFoe) + ' is the most a boss deck can be.');
const probes = [['entry', 0, 'entry decks, Deck Power about ' + poolPower('entry')], ['latePlain', 0, 'late plain, about ' + poolPower('latePlain')], ['lateStar', 0, 'late with Star forms, about ' + poolPower('lateStar')]];
log('');
log('Tomoe boss with an 8-turn limit, player at 20 health with Finisher 5. "Health for 50%" is the foe health at which the bot wins half its fights.');
log('');
log('| Player deck | Boss deck | Health for 50% | Avg turns | Reach dawn | Player damage per turn | Damage taken per turn |');
log('| --- | --- | --- | --- | --- | --- | --- |');
const bRes = [];
for (const [pp, ps, name] of probes) {
  for (const fp of [60, 140]) {
    const h = hp50('B' + pp + ps + fp, pp, ps, fp, null);
    bRes.push({ pp, ps, fp, h });
    log('| ' + name + ' | ' + fp + ' | ' + h.hp + ' | ' + h.turns.toFixed(1) + ' | ' + pct(h.dawn) + ' | ' + h.dpt.toFixed(1) + ' | ' + h.tpt.toFixed(1) + ' |');
  }
}

// ------------------------------------------------------------ C. Archon powers, one at a time
log('');
log('## C. What each Archon power is worth');
log('');
const BP = 'lateStar', BS = 0, BF = 140;
const base = hp50('Cbase', BP, BS, BF, () => ({ slBonus: 0 }));
log('Baseline: the late career decks with Star forms (Deck Power about ' + poolPower('lateStar') + '), boss deck ' + BF + ', Tomoe Finisher, health ' + base.hp + ' (the bot wins ' + pct(base.win) + ' in ' + base.turns.toFixed(1) + ' turns). Each row adds one power and keeps everything else the same.');
log('');
log('| Power (sign) | Prototype rule | Bot win | Change | Avg turns |');
log('| --- | --- | --- | --- | --- |');
// clone foe cards with extra traits / power for creature-side powers
function variantDeck(tag, f) {
  return (seed) => foeDeck(BF, seed).map(id => {
    const d = C.get(id); if (!d || d.kind !== 'creature') return id;
    const nid = tag + '_' + id;
    if (!C.ALL[nid]) { const nd = JSON.parse(JSON.stringify(d)); nd.id = nid; f(nd); C.ALL[nid] = nd; }
    return nid;
  });
}
function hitsToLeader(ev, side) { let n = 0; ev.forEach(e => { if (e.t === 'leaderHit' && e.side === side) n += e.amount; }); return n; }
const powers = [
  ['Aries: first strike', 'every Archon creature has First Strike', null, { fdeck: variantDeck('ar', d => { if (d.traits.indexOf('firststrike') < 0) d.traits.push('firststrike'); }) }],
  ['Taurus: iron hide', 'the Archon ignores the first 3 damage to it each turn', () => ({ afterClash(s, ev) { const d = hitsToLeader(ev, 'e'); if (d > 0 && s.e.hp > -99) { const back = Math.min(3, d); s.e.hp += back; if (s.e.hp > 0) revive(s); } } })],
  ['Gemini: twin bodies', 'two bodies of half health each; damage past a fallen body is lost', () => ({ init(s) { s.twin = Math.round(s.e.maxHp / 2); }, afterClash(s) { if (s.twin && s.e.hp < s.twin && !s.twinDown) { s.twinDown = true; s.e.hp = s.twin; revive(s); } } })],
  ['Cancer: shell regent', 'heals 3 after every clash', () => ({ afterClash(s) { if (!s.over) s.e.hp = Math.min(s.e.maxHp, s.e.hp + 3); } })],
  ['Leo: solar throne', 'Archon creatures +1 power (Sun shows in the readout)', null, { fdeck: variantDeck('le', d => { d.power += 1; }) }],
  ['Virgo: the exact', 'each turn gets a copy of your strongest creature in play, in its hand', () => ({ onPlan(s) { let best = null; s.p.lanes.forEach(u => { if (u && (!best || u.power + u.guard > best.power + best.guard)) best = u; }); if (best && s.e.hand.length < 6) s.e.hand.push({ uid: 'vc' + s.turn, cardId: best.cardId, cost: BT.costOf(s, best.cardId) }); } })],
  ['Libra: scale-keeper', 'after each clash, facing creatures share their guard evenly', () => ({ afterClash(s) { for (let l = 0; l < 3; l++) { const a = s.p.lanes[l], b = s.e.lanes[l]; if (a && b) { const m = Math.ceil((a.guard + b.guard) / 2); a.guard = Math.min(a.maxGuard, m); b.guard = Math.min(b.maxGuard, m); } } } })],
  ['Scorpio: venom', 'each of your creatures loses 1 guard after every clash', () => ({ afterClash(s) { s.p.lanes.forEach((u, l) => { if (u) { u.guard -= 1; if (u.guard <= 0) s.p.lanes[l] = null; } }); } })],
  ['Sagittarius: far archer', 'after every clash, 2 damage to your strongest creature', () => ({ afterClash(s) { let bl = -1, bv = -1; s.p.lanes.forEach((u, l) => { if (u && u.power > bv) { bv = u.power; bl = l; } }); if (bl >= 0) { const u = s.p.lanes[bl]; u.guard -= 2; if (u.guard <= 0) s.p.lanes[bl] = null; } } })],
  ['Capricorn: mountain crown', 'one of your lanes is sealed each turn (no creature can land there)', () => ({ preClash(s) { const L = s.turn % 3; for (let i = s.queued.length - 1; i >= 0; i--) { const a = s.queued[i]; if (a.kind === 'creature' && a.lane === L) BT.unqueue(s, i); } } })],
  ['Aquarius: storm bearer', 'the weather changes at random every turn', () => ({ onTurn(s) { const k = WEATHERS[Math.floor(BT._rnd(s) * WEATHERS.length)]; s.fx.favour = BT.WEATHER_FAVOURS[k] || null; s.fx.weatherKind = k; } })],
  ['Pisces: dreaming tide', 'hides its plays until they land (a human reads the board; the bot already ignores it)', null]
];
const cRes = [];
for (const [name, rule, mk, o] of powers) {
  const t = trial('C' + name, BP, BS, BF, base.hp, mk || (() => ({})), o);
  cRes.push({ name, t });
  log('| ' + name + ' | ' + rule + ' | ' + pct(t.win) + ' | ' + ((t.win - base.win) * 100 >= 0 ? '+' : '') + ((t.win - base.win) * 100).toFixed(0) + ' pts | ' + t.turns.toFixed(1) + ' |');
}

// ------------------------------------------------------------ D. phases, Decrees, Starlight tithe, turn limit
log('');
log('## D. Phases, Decrees, Starlight tithe and the turn limit');
log('');
log('| Variant | Health | Turn limit | Bot win | Avg turns | Reach dawn | Damage lost to phase shields per fight |');
log('| --- | --- | --- | --- | --- | --- | --- |');
const dRows = [];
const row = (name, hp, turns, arch, o) => { const t = trial('D' + name, BP, BS, BF, hp, arch, Object.assign({ turns }, o || {})); dRows.push({ name, hp, turns, t }); log('| ' + name + ' | ' + hp + ' | ' + turns + ' | ' + pct(t.win) + ' | ' + t.turns.toFixed(1) + ' | ' + pct(t.dawn) + ' | ' + t.lost.toFixed(1) + ' |'); return t; };
row('Baseline (one health bar)', base.hp, 8, () => ({}));
row('3 phases, no shield', base.hp, 8, () => ({ phases: [0.66, 0.33] }));
row('3 phases with shield (overflow lost)', base.hp, 8, () => ({ phases: [0.66, 0.33], shield: true }));
row('3 phases with shield, 10 turns', base.hp, 10, () => ({ phases: [0.66, 0.33], shield: true }));
row('3 phases, shield, each phase clears the Archon board and it draws 2', base.hp, 10, () => ({ phases: [0.66, 0.33], shield: true, onPhase(s) { s.e.lanes = [null, null, null]; } }));
row('Starlight tithe +1 (Archon gets 1 more Starlight each turn)', base.hp, 8, () => ({ slBonus: 1 }));
row('Starlight tithe +2', base.hp, 8, () => ({ slBonus: 2 }));
// Decrees: an Archon Finisher in place of Tomoe's (fire court example: 2 to every enemy creature and 3 to the leader)
// (the AI fires an all-damage Finisher only when it shatters something or hits the leader for 4+, and a heal only
// when it has none of those, so each Decree here is written to pass that rule)
BT.FINISHERS.archon_none = { move: 'None', target: 'none', text: '' };
BT.FINISHERS.archon_fire = { move: 'Decree of the Ram', target: 'none', allDmg: 2, leaderDmg: 4, text: '' };
BT.FINISHERS.archon_water = { move: 'Decree of the Tide', target: 'none', heal: 6, draw: 1, text: '' };
BT.FINISHERS.archon_air = { move: 'Decree of the Gale', target: 'none', allDmg: 3, leaderDmg: 2, text: '' };
row('No Finisher at all (shows what Tomoe\u2019s Last Light is worth)', base.hp, 8, () => ({}), { foeLeader: 'archon_none' });
row('Decree: fire court (2 to every creature, 4 to leader)', base.hp, 8, () => ({}), { foeLeader: 'archon_fire' });
row('Decree: water court (heal 6, draw 1)', base.hp, 8, () => ({}), { foeLeader: 'archon_water' });
row('Decree: air court (3 to every creature, 2 to leader)', base.hp, 8, () => ({}), { foeLeader: 'archon_air' });
row('Dawn counts as a loss (no health race at dawn)', base.hp, 8, () => ({ afterClash(s) { if (s.dawn && s.over === 'win') { s.over = 'loss'; } } }));
row('Dawn loss, 12 turns', base.hp, 12, () => ({ afterClash(s) { if (s.dawn && s.over === 'win') { s.over = 'loss'; } } }));

// health needed per court with a full kit: 3 phases + shield + tithe +1 + 10 turns
log('');
log('Health for a 50% fight with the full Archon kit (3 phases with shields, +1 Starlight tithe, 10 turns, fire Decree), by player deck:');
log('');
log('| Player deck | Health for 50% | Avg turns | Reach dawn |');
log('| --- | --- | --- | --- |');
const kit = () => ({ phases: [0.66, 0.33], shield: true, slBonus: 1 });
const kRes = [];
for (const [pp, ps, name] of [['entry', 0, 'entry decks'], ['latePlain', 0, 'late plain'], ['lateStar', 0, 'late with Star forms']]) {
  const h = hp50('K' + pp + ps, pp, ps, BF, kit, { turns: 10, foeLeader: 'archon_fire' });
  kRes.push({ pp, ps, h });
  log('| ' + name + ' | ' + h.hp + ' | ' + h.turns.toFixed(1) + ' | ' + pct(h.dawn) + ' |');
}
log('');
log('Whole run ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s.');
fs.writeFileSync(path.join(__dirname, 'p2-calc-report.md'), out.join('\n') + '\n');
fs.writeFileSync(path.join(__dirname, 'p2-calc.json'), JSON.stringify({ entry, late, latePlain, bRes, base, cRes, dRows, kRes }, null, 1));
