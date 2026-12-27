// Teaching + boss-difficulty sim (v0.2.1, agent K). Plays whole daily expeditions in Node with the starter deck
// and one of three player policies, and reports how often the player reaches and beats the boss (Tomoe):
//   mid      : the mid-skill bot (SB.ai 'player' level, one-clash lookahead), as tools/sx-sim.js
//   learner  : SB.ai.learnerTurn, a new player tapping cards without knowing the rules (random legal plays)
//   hints    : the learner, following the in-fight play hint on half of the turns (--follow 0.5)
// Also plays boss fights alone (--bossonly): fresh camp state (20 health, Finisher 5), many seeds.
// Run: NODE_PATH=/home/user/sbwork/node_modules node tools/k-sim.js [--runs 300] [--index 1] [--first] [--policy mid]
//      [--follow 0.5] [--bossonly] [--src DIR] [--json] [--mult '{"boss":1.2}'] [--all]
//   --all: the report table used in the build notes (every policy x expedition 1 / 2 / 3 / 6, runs and boss-only)
'use strict';
const path = require('path');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const src = path.resolve(opt('src', path.join(__dirname, '..')));
const SB = require(path.join(src, 'core.js'));
['sky.js', 'weather.js', 'cards.js', 'battle.js', 'ai.js', 'expedition.js'].forEach(f => require(path.join(src, f)));
const U = SB.util, E = SB.expedition;
if (opt('mult', null) && E.DECK_MULT) Object.assign(E.DECK_MULT, JSON.parse(opt('mult')));
const deck = SB.cards.STARTER_CREATURES.map((c, i) => SB.cards.makeInstance(c, null, 'sun', { uid: 'L' + i, loaner: true }))
  .concat(SB.cards.STARTER_TACTICS.map((c, i) => ({ uid: 'T' + i, cardId: c })));
const WEATHER = ['mild', 'clear', 'clouds', 'rain', 'storm', 'snow', 'fog', 'wind', 'heat'];

function turn(s, policy, rnd, follow) {
  if (policy === 'mid') { SB.battle.autoPlay(s, 'p'); return; }
  SB.ai.learnerTurn(s, rnd, { follow: policy === 'hints' ? follow : 0 });
}
function fight(cfg, policy, rnd, follow) {
  const s = SB.battle.create(cfg);
  let guard = 0;
  while (!s.over && guard++ < 20) {
    SB.battle.startTurn(s);
    if (s.over) break;
    turn(s, policy, rnd, follow);
    if (s.over) break;
    SB.battle.clash(s);
    if (cfg.mode === 'wild' && policy === 'mid') s.bindable.forEach((b, lane) => { if (b && s.binds > 0) SB.battle.bind(s, lane); });
  }
  return SB.battle.summary(s);
}
function pick(ex, ch, r, policy) {
  if (policy !== 'mid') {   // a new player: heals at a shrine when hurt, otherwise picks any star
    const sh = ch.find(n => n.type === 'shrine'); if (sh && ex.hp <= 12) return sh;
    return ch[Math.floor(r() * ch.length)];
  }
  const shrine = ch.find(n => n.type === 'shrine');
  if (shrine && ex.hp <= 13) return shrine;
  let pool = ch.filter(n => n.type !== 'shrine' || ex.hp <= 15); if (!pool.length) pool = ch;
  if (ex.hp <= 10) { const safe = pool.filter(n => n.type !== 'rival'); if (safe.length) pool = safe; }
  return pool[Math.floor(r() * pool.length)];
}
function runs(o) {
  const T = { runs: 0, reachBoss: 0, bossWin: 0, hpAtBoss: 0, lossBy: {} };
  for (let i = 0; i < o.runs; i++) {
    const key = U.addDays('2027-01-01', Math.floor(i * 365 / o.runs)), sky = SB.sky.day(key);
    const ex = E.create({ dateKey: key, daily: true, skyDay: sky, weather: WEATHER[i % 9], expeditionIndex: o.index, firstRun: o.index === 1 });
    const r = U.rng(i + 7), fr = U.rng(i * 31 + 3);
    T.runs++;
    while (!ex.done) {
      const ch = E.choices(ex); if (!ch.length) break;
      const nd = E.enter(ex, pick(ex, ch, r, o.policy).index);
      if (nd.type === 'shrine') { E.finishNode(ex, nd, ex.hp <= 14 ? 'heal' : 'skyglass'); continue; }
      if (nd.type === 'boss') { T.reachBoss++; T.hpAtBoss += ex.hp; }
      const cfg = E.battleConfig(ex, nd, { leader: 'vivi', deck });
      const sum = fight(cfg, o.policy, fr, o.follow);
      E.finishNode(ex, nd, sum);
      if (sum.result === 'loss') T.lossBy[nd.type] = (T.lossBy[nd.type] || 0) + 1;
      if (nd.type === 'boss' && sum.result === 'win') T.bossWin++;
    }
  }
  return T;
}
function bossOnly(o) {
  let wins = 0, n = 0, hp = 0;
  for (let i = 0; i < o.runs; i++) {
    const key = U.addDays('2027-01-01', Math.floor(i * 365 / o.runs)), sky = SB.sky.day(key);
    const ex = E.create({ dateKey: key, daily: true, skyDay: sky, weather: WEATHER[i % 9], expeditionIndex: o.index, firstRun: o.index === 1 });
    const boss = ex.steps[ex.steps.length - 1][0];
    ex.hp = 20;
    const cfg = E.battleConfig(ex, boss, { leader: 'vivi', deck });
    const sum = fight(cfg, o.policy, U.rng(i * 17 + 5), o.follow);
    n++; if (sum.result === 'win') wins++; hp += sum.hpLeft;
  }
  return { n, winRate: wins / n, meanHpLeft: hp / n };
}
const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : '-';
const RUNS = +opt('runs', 300), FOLLOW = +opt('follow', 0.5);
if (opt('all', false)) {
  const rows = [];
  for (const index of [1, 2, 3, 6]) for (const policy of ['mid', 'learner', 'hints']) {
    const o = { runs: RUNS, index, policy, follow: FOLLOW };
    const t = runs(o), b = bossOnly(o);
    rows.push({ expedition: index, policy, reachBoss: pct(t.reachBoss, t.runs), bossWinInRuns: pct(t.bossWin, t.reachBoss), completeRuns: pct(t.bossWin, t.runs), bossOnlyWin: pct(b.winRate * b.n, b.n), bossOnlyHpLeft: +b.meanHpLeft.toFixed(1) });
  }
  if (opt('json', false)) console.log(JSON.stringify(rows));
  else { console.log('expedition policy  reachBoss bossWin(in runs) complete  bossOnlyWin'); rows.forEach(r => console.log(String(r.expedition).padEnd(10), r.policy.padEnd(8), r.reachBoss.padEnd(9), r.bossWinInRuns.padEnd(16), r.completeRuns.padEnd(9), r.bossOnlyWin)); }
} else {
  const o = { runs: RUNS, index: +opt('index', 1), policy: opt('policy', 'mid'), follow: FOLLOW };
  const out = opt('bossonly', false) ? bossOnly(o) : (t => ({ reachBoss: pct(t.reachBoss, t.runs), bossWin: pct(t.bossWin, t.reachBoss), complete: pct(t.bossWin, t.runs), meanHpAtBoss: t.reachBoss ? +(t.hpAtBoss / t.reachBoss).toFixed(1) : null, lossBy: t.lossBy }))(runs(o));
  console.log(JSON.stringify(Object.assign({ policy: o.policy, index: o.index, runs: o.runs }, out)));
}
