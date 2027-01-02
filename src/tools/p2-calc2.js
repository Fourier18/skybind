// Skybind phase 2 calculation, second pass: health slope, stronger versions of the weak sign powers, the Zodiac
// beast phase, the sky's effect, and a recommended Archon kit. Same harness as p2-calc.js.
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

function variantDeck(tag, f, BF) {
  return (seed) => foeDeck(BF, seed).map(id => {
    const d = C.get(id); if (!d || d.kind !== 'creature') return id;
    const nid = tag + '_' + id;
    if (!C.ALL[nid]) { const nd = JSON.parse(JSON.stringify(d)); nd.id = nid; f(nd); C.ALL[nid] = nd; }
    return nid;
  });
}
function hitsToLeader(ev, side) { let n = 0; ev.forEach(e => { if (e.t === 'leaderHit' && e.side === side) n += e.amount; }); return n; }
const J = JSON.parse(fs.readFileSync(path.join(__dirname, 'p2-calc.json'), 'utf8'));
const BP = 'lateStar', BS = 0, BF = 140, H = J.base.hp;
log('# Skybind phase 2: calculation, second pass');
log('');
log('Generated ' + new Date().toISOString() + ' by `node tools/p2-calc2.js` on v' + SB.VERSION + '. Baseline as in part C of p2-calc-report.md: the late career decks with Star forms, boss deck ' + BF + ', health ' + H + ', Tomoe\u2019s Finisher, 8 turns, ' + N + ' fights per cell.');
log('');
// E. health slope
log('## E. What one point of Archon health is worth');
log('');
const lo = trial('Elo', BP, BS, BF, H - 6, () => ({})), mid = trial('Emid', BP, BS, BF, H, () => ({})), hi = trial('Ehi', BP, BS, BF, H + 6, () => ({}));
const slope = (lo.win - hi.win) / 12;
log('Health ' + (H - 6) + ' / ' + H + ' / ' + (H + 6) + ': bot wins ' + pct(lo.win) + ' / ' + pct(mid.win) + ' / ' + pct(hi.win) + '. So one point of health is worth about ' + (slope * 100).toFixed(1) + ' win points here, and a power that costs the player 10 points is paid back by about ' + (0.1 / slope).toFixed(0) + ' less health.');
// F. stronger versions of the weak powers
log('');
log('## F. Stronger versions of the powers that did almost nothing in the first pass');
log('');
log('| Power | Version | Bot win | Change |');
log('| --- | --- | --- | --- |');
const F = [
  ['Aries', 'First Strike and +2 power on the turn they land (Charge)', null, { fdeck: variantDeck('ar2', d => { ['firststrike', 'charge'].forEach(t => { if (d.traits.indexOf(t) < 0) d.traits.push(t); }); }, BF) }],
  ['Virgo', 'each turn a free copy (0 Starlight) of your strongest creature in play', () => ({ onPlan(s) { let best = null; s.p.lanes.forEach(u => { if (u && (!best || u.power + u.guard > best.power + best.guard)) best = u; }); if (best && s.e.hand.length < 6) s.e.hand.push({ uid: 'vc' + s.turn, cardId: best.cardId, cost: 0 }); } })],
  ['Libra', 'after each clash, the side with more health in total on the board loses the difference from its creatures evenly', () => ({ afterClash(s) { const sum = side => s[side].lanes.reduce((a, u) => a + (u ? Math.max(0, u.guard) : 0), 0); const dp = sum('p') - sum('e'); if (dp > 0) { const live = s.p.lanes.filter(Boolean); const k = Math.ceil(dp / 2 / Math.max(1, live.length)); s.p.lanes.forEach((u, l) => { if (u) { u.guard -= k; if (u.guard <= 0) s.p.lanes[l] = null; } }); } } })],
  ['Aquarius', 'the weather changes each turn and always favours the Archon\u2019s element (air, +1 power to it only)', null, { weather: 'wind', fdeck: variantDeck('aq2', d => { if (d.element === 'air') d.power += 1; }, BF) }],
  ['Pisces', 'hidden plays, and each turn one of your hand cards is swept back into your deck', () => ({ onTurn(s) { if (s.p.hand.length > 1) { const h = s.p.hand.splice(Math.floor(BT._rnd(s) * s.p.hand.length), 1)[0]; s.p.deck.push({ uid: h.uid, cardId: h.cardId }); s.p.handCount = s.p.hand.length; s.p.deckCount = s.p.deck.length; } } })]
];
const fRes = [];
for (const [name, rule, mk, o] of F) { const t = trial('F' + name, BP, BS, BF, H, mk || (() => ({})), o); fRes.push({ name, t }); log('| ' + name + ' | ' + rule + ' | ' + pct(t.win) + ' | ' + ((t.win - mid.win) * 100 >= 0 ? '+' : '') + ((t.win - mid.win) * 100).toFixed(0) + ' pts |'); }
// G. the Zodiac beast phase: a sign's great creature stands in the middle lane and shields the Archon
log('');
log('## G. Zodiac beast phase');
log('');
log('The sign\u2019s Zodiac beast starts in the middle lane in front of the Archon. Shield = the Archon takes half damage while it stands; Sweep = after every clash it hits each of your side-lane creatures. Column "health for 50%" finds the Archon health at which the bot wins half (8 means the beast alone is already too much).');
log('');
log('| Beast (power / guard, traits) | Shield | Sweep | Win at health ' + H + ' | Avg turns | Beast falls (median turn, share of fights) | Health for 50% |');
log('| --- | --- | --- | --- | --- | --- | --- |');
function beast(power, guard, traits, sweep, half, noFace) {
  sweep = sweep == null ? 2 : sweep; half = half == null ? true : half;
  const id = 'beast_' + power + '_' + guard + '_' + traits.join('');
  if (!C.ALL[id]) C.ALL[id] = Object.assign(JSON.parse(JSON.stringify(C.get('bulltitan'))), { id, name: 'Zodiac beast', power, guard, cost: 9, traits: traits.slice(), tier: 'beast', lineage: 'beast' });
  return () => ({
    init(s) { const u = BT._makeUnit(s, 'e', { uid: 'beast', cardId: id }, -1); s.e.lanes[1] = u; s.beastUp = true; },
    preClash(s) { const b = s.e.lanes[1]; if (noFace && b && b.uid === 'beast' && !s.p.lanes[1] && !s.queued.some(a => a.kind === 'creature' && a.lane === 1)) b.power = 0; },
    afterClash(s, ev) {
      if (s.beastUp) {
        const d = hitsToLeader(ev, 'e'); if (half && d > 0) { s.e.hp += Math.ceil(d / 2); if (s.e.hp > 0) revive(s); }
        const b = s.e.lanes[1]; if (!b || b.uid !== 'beast') { s.beastUp = false; s.beastFell = s.turn; }
        else if (!s.over && sweep) [0, 2].forEach(l => { const u = s.p.lanes[l]; if (u) { u.guard -= sweep; if (u.guard <= 0) s.p.lanes[l] = null; } });
      }
    }
  });
}
const gRes = [];
for (const [p, g, tr, sw, hf] of [[6, 20, ['bulwark'], 2, true], [6, 20, ['bulwark'], 0, false], [5, 16, ['bulwark'], 0, false], [5, 16, [], 1, false], [4, 14, [], 0, true], [6, 18, [], 0, false]]) {
  let w = 0, turns = 0; const fell = [];
  for (let i = 0; i < N; i++) { const s = play(bossCfg(i, 'G' + p + g + sw + hf, BP, BS, BF, H), beast(p, g, tr, sw, hf)()); if (s.over === 'win') w++; turns += s.turn; if (s.beastFell) fell.push(s.beastFell); }
  fell.sort((a, b) => a - b);
  const h = hp50('Gh' + p + g + sw + hf + tr.join(''), BP, BS, BF, () => beast(p, g, tr, sw, hf)());
  gRes.push({ p, g, tr, sw, hf, win: w / N, h: h.hp });
  log('| ' + p + ' / ' + g + (tr.length ? ', ' + tr.join(', ') : '') + ' | ' + (hf ? 'half damage' : 'none') + ' | ' + sw + ' | ' + pct(w / N) + ' | ' + (turns / N).toFixed(1) + ' | ' + (fell.length ? fell[Math.floor(fell.length / 2)] + ' (' + Math.round(100 * fell.length / N) + '%)' : 'never') + ' | ' + h.hp + ' |');
}
log('');
log('Variants that keep the beast from hitting your leader from turn 1:');
log('');
log('| Beast | Rule | Your health | Win at health ' + H + ' | Avg turns | Health for 50% |');
log('| --- | --- | --- | --- | --- | --- |');
for (const [p, g, tr, hf, nf, php, rule] of [[0, 20, [], true, false, 20, 'wall: no power, Archon takes half damage while it stands'], [5, 16, [], false, true, 20, 'fights only a creature facing it (never your leader)'], [5, 16, [], true, true, 20, 'as above, plus the Archon takes half damage while it stands'], [5, 16, [], false, false, 30, 'hits anything, but your troupe has 30 health in Archon fights']]) {
  let w = 0, turns = 0; const mk = () => beast(p, g, tr, 0, hf, nf)();
  for (let i = 0; i < N; i++) { const s = play(bossCfg(i, 'G2' + p + g + hf + nf + php, BP, BS, BF, H, { php }), mk()); if (s.over === 'win') w++; turns += s.turn; }
  const h = hp50('G2h' + p + g + hf + nf + php, BP, BS, BF, mk, { php });
  gRes.push({ p, g, hf, nf, php, win: w / N, h: h.hp });
  log('| ' + p + ' / ' + g + ' | ' + rule + ' | ' + php + ' | ' + pct(w / N) + ' | ' + (turns / N).toFixed(1) + ' | ' + h.hp + ' |');
}
// H. the sky: the Archon's sign in the live sky
log('');
log('## H. The live sky: Archon health scaled by where its sign stands today');
log('');
log('| Archon health multiplier | Bot win |');
log('| --- | --- |');
const hRes = [];
for (const m of [0.85, 1, 1.15, 1.3]) { const t = trial('H' + m, BP, BS, BF, Math.round(H * m), () => ({})); hRes.push({ m, t }); log('| x' + m + ' (' + Math.round(H * m) + ') | ' + pct(t.win) + ' |'); }
// I. recommended kit: Zodiac beast phase, then the Archon in 2 phases with a shield, a court Decree, tithe only in the last phase
log('');
log('## I. Recommended kit, health for a 50% fight');
log('');
log('Kit: the Zodiac beast (5 / 16, fights only a creature facing it) stands in the middle lane in front of the Archon; the Archon\u2019s health has one phase break at half with a shield; its court Decree replaces a heroine Finisher (fire here: 2 to every creature and 4 to the leader); in the last phase the Archon gets +1 Starlight (its Ascension); 10 turns.');
log('');
log('| Player deck | Health for 50% | Avg turns | Reach dawn | Without Ascension: health for 50% | Avg turns |');
log('| --- | --- | --- | --- | --- | --- |');
BT.FINISHERS.archon_fire = { move: 'Decree', target: 'none', allDmg: 2, leaderDmg: 4, text: '' };
const kit = () => { const b = beast(5, 16, [], 0, false, true)(); return Object.assign({}, b, { phases: [0.5], shield: true, onPhase(s) { s.ascend = true; }, onPlan(s) { if (s.ascend) s.e.sl += 1; } }); };
const iRes = [];
const kit2 = () => Object.assign(kit(), { onPlan() {} });
for (const [pp, ps, name] of [['entry', 0, 'entry decks'], ['latePlain', 0, 'late plain'], ['lateStar', 0, 'late with Star forms']]) {
  const h = hp50('I' + pp + ps, pp, ps, BF, kit, { turns: 10, foeLeader: 'archon_fire' });
  const h2 = hp50('I2' + pp + ps, pp, ps, BF, kit2, { turns: 10, foeLeader: 'archon_fire' });
  iRes.push({ pp, ps, h, h2 });
  log('| ' + name + ' | ' + h.hp + ' | ' + h.turns.toFixed(1) + ' | ' + pct(h.dawn) + ' | ' + h2.hp + ' | ' + h2.turns.toFixed(1) + ' |');
}
log('');
log('Whole run ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s.');
fs.writeFileSync(path.join(__dirname, 'p2-calc2-report.md'), out.join('\n') + '\n');
fs.writeFileSync(path.join(__dirname, 'p2-calc2.json'), JSON.stringify({ slope, fRes, hRes, iRes, gRes }, null, 1));
