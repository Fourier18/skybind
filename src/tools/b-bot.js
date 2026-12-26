// Skybind balance bot (agent B). Plays thousands of fights with the mid-skill player policy and reports
// turn counts, win rates, catch and overkill rates under four sky states.
// Usage: node tools/b-bot.js [N per cell, default 400] [--rival 1.0] [--boss 1.2] [--write]
'use strict';
const path = require('path');
const fs = require('fs');
const R = (f) => require(path.join(__dirname, '..', f));
R('core.js'); R('cards.js'); R('battle.js'); R('ai.js');
// agent A's rival deck builder when it loads (it calls SB.cards.buildDeck with several tactic counts)
let USE_EXP = false;
try { if (!process.argv.includes('--nobuilder')) { R('weather.js'); R('expedition.js'); USE_EXP = !!(SB.expedition && SB.expedition.rivalDeck); } } catch (e) { USE_EXP = false; }
const C = SB.cards, BT = SB.battle;

const args = process.argv.slice(2);
const N = parseInt(args.find(a => /^\d+$/.test(a)) || '400', 10);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? parseFloat(args[i + 1]) : d; };
const RIVAL_MULT = opt('rival', 1.0), BOSS_MULT = opt('boss', 1.2), WILD_BINDS = opt('binds', 3);
const WRITE = args.includes('--write');
const PLEVEL_REF = { v: null };
const PLEVEL = (() => { const i = args.indexOf('--plevel'); return i >= 0 ? args[i + 1] : 'player'; })();
const LV = { rival: (() => { const i = args.indexOf('--rlevel'); return i >= 0 ? args[i + 1] : null; })(), boss: (() => { const i = args.indexOf('--blevel'); return i >= 0 ? args[i + 1] : null; })() };
const ONLY = (() => { const i = args.indexOf('--only'); return i >= 0 ? args[i + 1] : null; })();

// --patch '{"t1":{"power":3},"meteorlance":{"leaderDmg":5}}' tries numbers without editing cards.js
(() => {
  const i = args.indexOf('--patch'); if (i < 0) return;
  const P = JSON.parse(args[i + 1]);
  Object.keys(P).forEach(k => {
    const m = /^t(1|2|3|drift)$/.exec(k);
    const ids = m ? Object.keys(C.ALL).filter(id => String(C.ALL[id].tier) === m[1] && ['aries', 'taurus', 'gemini', 'cancer'].includes(C.ALL[id].lineage)) : [k];
    if (k === 'traits') { Object.assign(C.TRAIT_FX, P[k]); return; }
    if (k === 'meter') { SB.battle.METER_MAX = P[k]; return; }
    if (k === 'fin') { Object.keys(P[k]).forEach(h => Object.assign(SB.battle.FINISHERS[h], P[k][h])); return; }
    ids.forEach(id => { if (C.ALL[id]) Object.assign(C.ALL[id], P[k]); if (C.TACTIC_FX[id]) Object.assign(C.TACTIC_FX[id], P[k]); });
  });
})();
(() => { const i = args.indexOf('--lv'); if (i < 0) return; const P = JSON.parse(args[i + 1]); Object.keys(P).forEach(k => Object.assign(SB.ai.LEVELS[k], P[k])); })();
PLEVEL_REF.v = PLEVEL;
const ELS = ['fire', 'earth', 'air', 'water'];
function skyFor(state, r) {
  if (state === 'none') return null;
  const disc = r() < 0.07 ? null : ELS[Math.floor(r() * 4)];   // the Moon spends ~41 h a month in Ophiuchus
  return {
    date: '2027-02-01', moon: { isFull: state === 'mars+full', isNew: false, lit: state === 'mars+full' ? 1 : 0.5, star: disc ? 'cancer' : 'ophiuchus', season: 'leo' },
    retro: { mercury: state === 'mars+mercury', mars: state !== 'none' }, discountElement: disc
  };
}
const STATES = ['none', 'mars', 'mars+mercury', 'mars+full'];

const TAC = (() => { const i = args.indexOf('--tactics'); return i >= 0 ? args[i + 1].split(',') : C.STARTER_TACTICS; })();
function starterDeck() {
  return C.STARTER_CREATURES.map((c, i) => C.makeInstance(c, null, 'sun', { uid: 'L' + i, loaner: true, date: '2027-01-01' }))
    .concat(TAC.map((t, i) => ({ uid: 'T' + i, cardId: t })));
}
function midDeck() {   // a few runs in: 2 tier 2s and 4 caught tier 1s replace loaners
  const ids = ['ramblaze', 'tidecrest', 'ramspark', 'bullmoss', 'twinwisp', 'shellmoon'];
  const d = starterDeck();
  ids.forEach((id, k) => { d[k * 2] = C.makeInstance(id, null, 'sun', { uid: 'M' + k, date: '2027-01-01' }); });
  return d;
}
const PLAYER_DECK = args.includes('--mid') ? midDeck() : starterDeck();
const PLAYER_RATING = C.deckRating(PLAYER_DECK);

const planTimes = [];
let FIN = {};
function runFight(cfg) {
  const s = BT.create(cfg);
  let g = 0;
  while (!s.over && g++ < 30) {
    BT.startTurn(s);
    if (s.over) break;
    const t0 = process.hrtime.bigint();
    BT.autoPlay(s, 'p', PLEVEL_REF.v);
    planTimes.push(Number(process.hrtime.bigint() - t0) / 1e6);
    BT.clash(s).forEach(e => { if (e.t === 'finisher') FIN[e.side] = (FIN[e.side] || 0) + 1; });
  }
  return s;
}

function wildFoes(r, state) {
  const n = r() < 0.3 ? 1 : r() < 0.64 ? 2 : 3;
  const lanes = SB.util.shuffle([0, 1, 2], r).slice(0, n);
  const t1 = ['ramspark', 'bullmoss', 'twinwisp', 'shellmoon'], t2 = ['ramblaze', 'bullgrove', 'twingale', 'tidecrest'];
  const t2p = state === 'mars+full' ? 0.2 : 0.1;
  return lanes.map((lane, i) => {
    let id = (r() < t2p ? t2 : t1)[Math.floor(r() * 4)];
    if (state === 'mars+full' && r() < 0.05) id = 'lunahare';
    return [C.makeInstance(id, null, 'sun', { uid: 'W' + i, date: '2027-01-01' }), lane];
  });
}

function cell(mode, state, n, seedBase, extra) {
  extra = extra || {};
  const res = { n: 0, win: 0, loss: 0, flee: 0, dawn: 0, turns: [], catch1: 0, overkill: 0, bound: 0, wildTotal: 0, hpLeft: 0, finishersP: 0 };
  for (let i = 0; i < n; i++) {
    const seed = SB.util.hash(mode + state + seedBase + ':' + i);
    const r = SB.util.rng(seed);
    const sky = skyFor(state, r);
    const weather = extra.weather ? extra.weather(r) : 'mild';
    let cfg;
    if (mode === 'wild') {
      cfg = { mode: 'wild', seed, sky, weather, turnLimit: 5, player: { leader: 'vivi', hp: 20, deck: PLAYER_DECK }, foe: { wild: wildFoes(r, state), level: 'wild' }, binds: extra.binds == null ? WILD_BINDS : extra.binds };
    } else {
      const mult = mode === 'boss' ? BOSS_MULT : RIVAL_MULT;
      const target = PLAYER_RATING * mult * (1 + (r() - 0.5) * (mode === 'boss' ? 0 : 0.2));
      const deck = USE_EXP ? SB.expedition.rivalDeck(target, seed ^ 0x5bd1e995, { level: mode }) : C.buildDeck(target, seed ^ 0x5bd1e995);
      cfg = { mode, seed, sky, weather, turnLimit: 8, player: { leader: 'vivi', hp: 20, deck: PLAYER_DECK }, foe: { leader: mode === 'boss' ? 'tomoe' : 'nyx', hp: 20, deck, level: LV[mode] || mode } };
    }
    FIN = {};
    const s = runFight(cfg);
    res.n++;
    res.finP = (res.finP || 0) + (FIN.p || 0); res.finE = (res.finE || 0) + (FIN.e || 0);
    res[s.over === 'win' ? 'win' : s.over === 'flee' ? 'flee' : 'loss']++;
    if (s.dawn) res.dawn++;
    res.turns.push(s.turn);
    res.hpLeft += s.p.hp;
    if (mode === 'wild') {
      if (s.bound.length) res.catch1++;
      if (s.stats.wildShattered > 0) res.overkill++;
      res.bound += s.bound.length; res.wildTotal += s.stats.wildTotal;
    }
  }
  return res;
}

const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '-');
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
function dist(a) { const d = {}; a.forEach(t => { d[t] = (d[t] || 0) + 1; }); return Object.keys(d).sort((x, y) => x - y).map(k => k + ':' + d[k]).join(' '); }

const t0 = Date.now();
const lines = [];
const out = (l) => { lines.push(l); console.log(l); };
out('# Skybind bot report (agent B)');
out('');
out('Generated ' + new Date().toISOString() + ' by `node tools/b-bot.js ' + args.join(' ') + '`. ' + N + ' fights per cell. Player: starter deck (12 loaner tier 1s + 8 tactics, rating ' + PLAYER_RATING + '), Vivi, mid-skill policy (one-clash lookahead, binds whatever is bindable, uses Hold and the preview through its search). Rival decks: `' + (USE_EXP ? 'SB.expedition.rivalDeck' : 'SB.cards.buildDeck') + '(playerRating x ' + RIVAL_MULT + ' +-10%)`, Nyx, level rival. Boss: x ' + BOSS_MULT + ', Tomoe, level boss. Wild: 1-3 wild creatures (30/34/36%), 10% tier 2 (20% at full moon), ' + WILD_BINDS + ' Binds, weather Mild.');
out('');
out('Targets: rival 5-7 turns, at most 20% to dawn, win ~60%; wild win ~85%; boss win ~45%; wild catch >= 80%, overkill <= 25%.');
out('');
out('| Sky state | Rival win | Rival mean turns | Rival to dawn | Rival turn spread | Boss win | Boss mean turns | Wild win | Wild flee | Catch >= 1 | Overkill | Bound / met |');
out('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
const summary = {};
for (const st of STATES) {
  const rv = ONLY && ONLY !== 'rival' ? null : cell('rival', st, N, 'r');
  const bs = ONLY && ONLY !== 'boss' ? null : cell('boss', st, N, 'b');
  const wd = ONLY && ONLY !== 'wild' ? null : cell('wild', st, N, 'w');
  summary[st] = { rv, bs, wd };
  out('| ' + st + ' | ' + (rv ? pct(rv.win, rv.n) : '-') + ' | ' + (rv ? mean(rv.turns).toFixed(2) : '-') + ' | ' + (rv ? pct(rv.dawn, rv.n) : '-') + ' | ' + (rv ? dist(rv.turns) : '-') +
    ' | ' + (bs ? pct(bs.win, bs.n) : '-') + ' | ' + (bs ? mean(bs.turns).toFixed(2) : '-') +
    ' | ' + (wd ? pct(wd.win, wd.n) : '-') + ' | ' + (wd ? pct(wd.flee, wd.n) : '-') + ' | ' + (wd ? pct(wd.catch1, wd.n) : '-') + ' | ' + (wd ? pct(wd.overkill, wd.n) : '-') + ' | ' + (wd ? wd.bound + ' / ' + wd.wildTotal : '-') + ' |');
}
out('');
out('Finishers per fight (player / foe): ' + STATES.map(st => { const x = summary[st]; return st + ' rival ' + (x.rv ? (x.rv.finP / x.rv.n).toFixed(2) + ' / ' + (x.rv.finE / x.rv.n).toFixed(2) : '-') + ', boss ' + (x.bs ? (x.bs.finP / x.bs.n).toFixed(2) + ' / ' + (x.bs.finE / x.bs.n).toFixed(2) : '-'); }).join('; ') + '.');
// weather stress test for catching (every weather favours something)
if (!ONLY || ONLY === 'wild') {
  const kinds = ['clear', 'heat', 'clouds', 'fog', 'rain', 'snow', 'wind', 'storm'];
  const wd = cell('wild', 'none', N, 'ww', { weather: (r) => kinds[Math.floor(r() * kinds.length)] });
  out('');
  out('Wild fights with random non-Mild weather (no sky): win ' + pct(wd.win, wd.n) + ', flee ' + pct(wd.flee, wd.n) + ', catch >= 1 ' + pct(wd.catch1, wd.n) + ', overkill ' + pct(wd.overkill, wd.n) + '.');
}
// casual catcher: same search, never uses Hold
if (!ONLY || ONLY === 'wild') {
  const keep = PLEVEL_REF.v; PLEVEL_REF.v = 'casual';
  const wd = cell('wild', 'mars', N, 'wc');
  PLEVEL_REF.v = keep;
  out('');
  out('Casual catcher (never uses Hold), Mars retrograde, Mild: win ' + pct(wd.win, wd.n) + ', flee ' + pct(wd.flee, wd.n) + ', catch >= 1 ' + pct(wd.catch1, wd.n) + ', overkill ' + pct(wd.overkill, wd.n) + '.');
}
planTimes.sort((a, b) => a - b);
out('');
out('Player plan time (Node): mean ' + mean(planTimes).toFixed(2) + ' ms, p95 ' + planTimes[Math.floor(planTimes.length * 0.95)].toFixed(2) + ' ms, max ' + planTimes[planTimes.length - 1].toFixed(2) + ' ms over ' + planTimes.length + ' plans. Whole run ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s.');
if (WRITE) fs.writeFileSync(path.join(__dirname, 'b-bot-report.md'), lines.join('\n') + '\n');
