// Sky/weather agent: f-sim.js with --index N (1-based expedition number), --first (first run) and all nine weather kinds.
// Based on agent F's daily-run balance check. Plays whole daily expeditions in Node with B's battle + AI (the
// mid-skill 'player' bot on the player side) and the starter deck (12 loaner tier 1s + 8 tactics).
// Run: NODE_PATH=/home/user/sbwork/node_modules node tools/f-sim.js [--runs 200] [--path mid|random] [--src DIR] [--own] [--json]
//   --src DIR : load core/sky/weather/cards/battle/ai/expedition from DIR (to measure an older copy)
//   --path    : 'mid' (heals at a shrine when hurt, skips rivals when low) or 'random' (as tools/a-sim.js)
'use strict';
const path = require('path');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const src = path.resolve(opt('src', path.join(__dirname, '..')));
const SKYOFF = !!opt('skyoff', false), INDEX = +opt('index', 3), FIRST = !!opt('first', false), WX = opt('weather', null);
const RUNS = +opt('runs', 200), PATH = opt('path', 'mid'), OWN = !!opt('own', false), JSONOUT = !!opt('json', false);
const SB = require(path.join(src, 'core.js'));
['sky.js', 'weather.js', 'cards.js', 'battle.js', 'ai.js', 'expedition.js'].forEach(f => require(path.join(src, f)));
const U = SB.util, E = SB.expedition;
if (opt('heal', null) && E.HEAL) Object.assign(E.HEAL, JSON.parse(opt('heal')));
if (opt('map', null) && E.MAP) Object.assign(E.MAP, JSON.parse(opt('map')));
if (opt('mult', null) && E.DECK_MULT) Object.assign(E.DECK_MULT, JSON.parse(opt('mult')));
const deck = SB.cards.STARTER_CREATURES.map((c, i) => SB.cards.makeInstance(c, null, 'sun', { uid: 'L' + i, loaner: !OWN }))
  .concat(SB.cards.STARTER_TACTICS.map((c, i) => ({ uid: 'T' + i, cardId: c })));
const WEATHER = WX ? String(WX).split(',') : ['mild', 'clear', 'clouds', 'rain', 'storm', 'snow', 'fog', 'wind', 'heat'];

function pick(ex, ch, r) {
  if (PATH === 'random') return ch[Math.floor(r() * ch.length)];
  const hp = ex.hp;
  const shrine = ch.find(n => n.type === 'shrine');
  if (shrine && hp <= 13) return shrine;
  let pool = ch.filter(n => n.type !== 'shrine' || hp <= 15);
  if (!pool.length) pool = ch;
  if (hp <= 10) { const safe = pool.filter(n => n.type !== 'rival'); if (safe.length) pool = safe; }
  if (hp <= 12) { // look one step ahead for a shrine
    const next = ex.steps[ch[0].step + 1] || [];
    const toShrine = pool.filter(n => n.links.some(i => next[i] && next[i].type === 'shrine'));
    if (toShrine.length) pool = toShrine;
  }
  return pool[Math.floor(r() * pool.length)];
}

function fight(cfg) {
  const s = SB.battle.create(cfg);
  let guard = 0;
  while (!s.over && guard++ < 20) {
    SB.battle.startTurn(s);
    if (s.over) break;
    if (cfg.mode === 'wild') s.bindable.forEach((b, lane) => { if (b && s.binds > 0 && s.starlight >= 1) SB.battle.bind(s, lane); });
    if (s.over) break;
    SB.battle.autoPlay(s, 'p');
    SB.battle.clash(s);
    if (cfg.mode === 'wild') s.bindable.forEach((b, lane) => { if (b && s.binds > 0) SB.battle.bind(s, lane); });
  }
  return SB.battle.summary(s);
}

const T = { runs: 0, reachBoss: 0, bossWin: 0, complete: 0, errors: 0, hpAtBoss: 0, fights: 0, wins: 0, bound: 0, skyglass: 0,
  lossBy: {}, hpCost: {}, lossAtFight: {}, fightN: {}, threeWildEarly: 0 };
for (let i = 0; i < RUNS; i++) {
  const key = U.addDays('2027-01-01', Math.floor(i * 365 / RUNS)), sky = SB.sky.day(key);
  const ex = E.create({ dateKey: key, daily: true, skyDay: sky, weather: WEATHER[i % WEATHER.length], expeditionIndex: INDEX, firstRun: FIRST });
  const r = U.rng(i + 7);
  T.runs++;
  let n = 0;
  while (!ex.done) {
    const ch = E.choices(ex); if (!ch.length) break;
    const nd = E.enter(ex, pick(ex, ch, r).index);
    if (nd.type === 'shrine') { T.skyglass += E.finishNode(ex, nd, ex.hp <= 14 ? 'heal' : 'skyglass').skyglass; continue; }
    if (nd.type === 'boss') { T.reachBoss++; T.hpAtBoss += ex.hp; }
    try {
      const cfg = E.battleConfig(ex, nd, { leader: 'vivi', deck });
      if (SKYOFF) { cfg.sky = null; cfg.weather = null; }
      if (process.env.SKYNULL) cfg.sky = null;
      if (process.env.WXNULL) cfg.weather = null;   // the v0.1.0 expedition 1 (sky and weather off in fights)
      if (cfg.mode === 'wild' && cfg.foe.wild.length === 3 && nd.step < 3) T.threeWildEarly++;
      const hpIn = cfg.player.hp;
      const sum = fight(cfg);
      const dk = nd.type + (cfg.mode === 'wild' ? cfg.foe.wild.length : '');
      T.hpCost[dk] = T.hpCost[dk] || [0, 0, 0]; T.hpCost[dk][0] += hpIn - Math.max(0, sum.hpLeft); T.hpCost[dk][1]++; if (sum.result !== 'win') T.hpCost[dk][2]++;
      n++; T.fights++; T.fightN[n] = (T.fightN[n] || 0) + 1;
      if (sum.result === 'win') T.wins++;
      T.bound += (sum.bound || []).length;
      T.skyglass += E.finishNode(ex, nd, sum).skyglass;
      if (sum.result === 'loss') { T.lossBy[nd.type] = (T.lossBy[nd.type] || 0) + 1; T.lossAtFight[n] = (T.lossAtFight[n] || 0) + 1; }
      if (nd.type === 'boss' && sum.result === 'win') T.bossWin++;
    } catch (e) { T.errors++; if (T.errors < 4) console.log(key, nd.id, e.stack.split('\n').slice(0, 3).join(' / ')); E.finishNode(ex, nd, { result: 'loss' }); }
  }
  const end = E.end(ex, ex.bound.slice(0, 3).map(b => b.uid));
  if (ex.result === 'complete') T.complete++;
  T.skyglass += end.releasedSkyglass + end.bonus;
}
const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : '-';
const lossRate = {};
Object.keys(T.fightN).forEach(k => { lossRate[k] = pct(T.lossAtFight[k] || 0, T.fightN[k]); });
const out = {
  src: path.relative(process.cwd(), src) || '.', index: INDEX, first: FIRST, path: PATH, deck: OWN ? 'owned' : 'loaner', runs: T.runs,
  reachBoss: pct(T.reachBoss, T.runs), bossWinOfBossFights: pct(T.bossWin, T.reachBoss), completeOfRuns: pct(T.complete, T.runs),
  meanHpAtBoss: T.reachBoss ? +(T.hpAtBoss / T.reachBoss).toFixed(1) : null, fightWin: pct(T.wins, T.fights),
  lossBy: T.lossBy, hpCostByFoe: Object.fromEntries(Object.entries(T.hpCost).map(([k, v]) => [k, { n: v[1], meanHpLost: +(v[0] / v[1]).toFixed(1), notWon: pct(v[2], v[1]) }])), lossRateByFightNo: lossRate, threeWildOnSteps1to3: T.threeWildEarly, skyglassPerRun: Math.round(T.skyglass / T.runs), errors: T.errors
};
console.log(JSONOUT ? JSON.stringify(out) : JSON.stringify(out, null, 1));
