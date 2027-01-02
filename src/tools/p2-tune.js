// Skybind phase 2: tune each Archon's health so its first try at the gate is about a 50% fight for the mid-skill bot.
// Run: cd src && NODE_PATH=<dir with astronomy-engine> node tools/p2-tune.js [--quick] [--fresh]
'use strict';
const path = require('path'), fs = require('fs');
const src = path.join(__dirname, '..');
const SB = require(path.join(src, 'core.js'));
['sky.js', 'weather.js', 'cards.js', 'battle.js', 'ai.js', 'archons.js', 'expedition.js', 'meta.js'].forEach(f => require(path.join(src, f)));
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
      const lin = SB.LINEAGE_BY_ELEMENT[SB.foeInfo(boss.leader).element];
      const td = C.list(c => c.kind === 'creature' && c.lineage === lin && c.tier === L.trophyTier)[0];
      if (td) M.addCatch(C.makeInstance(td.id, null, 'moon', { uid: U.uid() }));
    }
    autoMerge(st, stars); autoDeck(st);
    const p = Math.round(C.deckRating(M.deckInstances()));
    tr.powerAt.push(p);
    SNAPS.push({ p, d: snap() });
    if (tr.clear4 == null && st.ladder.cleared >= 4) { tr.clear4 = run + 1; tr.powerAtClear4 = p; tr.shapeAt.clear4 = deckShape(); tr.deckClear4 = snap(); }
    if (run + 1 === 30) tr.shapeAt[30] = deckShape();
    if (run + 1 === RUNS) { tr.shapeAt.end = deckShape(); tr.deckEnd = snap(); }
  }
  return tr;
}

// ------------------------------------------------------------ player decks at each gate: snapshots from careers
const SNAPS = [];
const POOLF = path.join(__dirname, 'p2-pool.json');
let BUCKETS = null;
if (fs.existsSync(POOLF) && !process.argv.includes('--fresh')) BUCKETS = JSON.parse(fs.readFileSync(POOLF, 'utf8'));
else {
  for (const stars of [false, true]) for (let ci = 0; ci < 16; ci++) career(ci + 40, stars, 100);
  BUCKETS = {};
  SNAPS.forEach(x => { const k = Math.floor(x.p / 4) * 4; (BUCKETS[k] = BUCKETS[k] || []); if (BUCKETS[k].length < 40 && !BUCKETS[k].some(y => JSON.stringify(y) === JSON.stringify(x.d))) BUCKETS[k].push(x.d); });
  fs.writeFileSync(POOLF, JSON.stringify(BUCKETS));
}
// decks with Deck Power in [g, g + 8)
function gatePool(g) { const out = []; Object.keys(BUCKETS).forEach(k => { if (+k >= g && +k < g + 8) out.push.apply(out, BUCKETS[k]); }); return out; }
function archTrial(A, hp, decks, n, o) {
  o = o || {};
  let w = 0, turns = 0, phase = 0, fell = 0, lost = 0;
  for (let i = 0; i < n; i++) {
    const seed = U.hash('tune' + A.id + ':' + i), r = U.rng(seed);
    const d = decks[i % decks.length];
    const deck = d.map((x, j) => C.get(x.cardId).kind === 'tactic' ? { uid: 'T' + j, cardId: x.cardId } : C.makeInstance(x.cardId, null, 'sun', { uid: 'P' + j, loaner: x.loaner }));
    const s = BT.create({ mode: 'boss', seed, sky: o.sky || null, weather: WEATHERS[Math.floor(r() * WEATHERS.length)], turnLimit: 10, archon: A.id,
      player: { leader: o.leader || 'vivi', hp: 20, deck, finisher: 5 }, foe: { leader: A.id, hp, deck: foeDeck(A.deck, seed), level: 'boss' } });
    let g = 0; while (!s.over && g++ < 40) { BT.startTurn(s); if (s.over) break; BT.autoPlay(s, 'p', 'player'); BT.clash(s); }
    if (s.over === 'win') w++; turns += s.turn; phase += s.arch.phase; if (s.arch.beastFell) fell++; lost += s.arch.lostToBreaks;
  }
  return { win: w / n, turns: turns / n, phase: phase / n, fell: fell / n, lost: lost / n };
}
const NT = QUICK ? 120 : 300, TARGET = 0.5;
log('# Skybind phase 2: Archon health tuning');
log('');
log('Generated ' + new Date().toISOString() + ' by `node tools/p2-tune.js` on v' + SB.VERSION + '. Player decks: career snapshots (' + Object.values(BUCKETS).reduce((a, b) => a + b.length, 0) + ' decks) whose Deck Power is within 8 above the Archon\u2019s gate; Vivi at 20 health with Finisher 5; weather mixed; no sky factor; ' + NT + ' fights per cell. Target: a 50% first try at the gate.');
log('');
log('| Stage | Archon | Gate / deck | Decks | Health for 50% | Win | Avg turns | Beast falls | Reached last phase | Damage lost at breaks |');
log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
const RES = {};
for (const id of SB.archons.ORDER) {
  const A = SB.archons.get(id), decks = gatePool(A.need);
  if (!decks.length) { log('| ' + A.stage + ' | ' + A.first + ' | ' + A.need + ' | 0 | - | - | - | - | - | - |'); continue; }
  let lo = 10, hi = 90;
  for (let k = 0; k < 7; k++) { const mid = Math.round((lo + hi) / 2); const t = archTrial(A, mid, decks, NT); if (t.win > TARGET) lo = mid; else hi = mid; }
  const hp = Math.round((lo + hi) / 2), t = archTrial(A, hp, decks, NT);
  RES[id] = { hp, t, decks: decks.length };
  log('| ' + A.stage + ' | ' + A.first + ' (' + A.signName + ') | ' + A.need + ' / ' + A.deck + ' | ' + decks.length + ' | ' + hp + ' | ' + pct(t.win) + ' | ' + t.turns.toFixed(1) + ' | ' + pct(t.fell) + ' | ' + pct(t.phase / A.stage * 0 + Math.min(1, t.phase / (A.sign === 'gemini' ? 2 : 1))) + ' | ' + t.lost.toFixed(1) + ' |');
}
log('');
log('Win at the tuned health by your leader (the five open Archons, ' + NT + ' fights each):');
log('');
log('| Archon | Vivi | Mizore | Nyx | Tomoe |');
log('| --- | --- | --- | --- | --- |');
SB.archons.ORDER.filter(id => SB.archons.get(id).open).forEach(id => {
  const A = SB.archons.get(id), r = RES[id]; if (!r) return;
  const decks = gatePool(A.need);
  log('| ' + A.first + ' | ' + ['vivi', 'mizore', 'nyx', 'tomoe'].map(L => pct(archTrial(A, r.hp, decks, NT, { leader: L }).win)).join(' | ') + ' |');
});
log('');
log('Whole run ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s.');
fs.writeFileSync(path.join(__dirname, 'p2-tune-report.md'), out.join('\n') + '\n');
fs.writeFileSync(path.join(__dirname, 'p2-tune.json'), JSON.stringify(RES, null, 1));
