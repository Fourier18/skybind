// Agent A: play whole expeditions in Node with B's battle + AI (bot on the player side), to check that
// battleConfig, finishNode and end fit battle.js. Run: NODE_PATH=/home/user/sbwork/node_modules node tools/a-sim.js
'use strict';
const path = require('path'), src = path.join(__dirname, '..');
const SB = require(path.join(src, 'core.js'));
['sky.js', 'weather.js', 'cards.js', 'battle.js', 'ai.js', 'expedition.js'].forEach(f => require(path.join(src, f)));
const U = SB.util, E = SB.expedition;
const deck = SB.cards.STARTER_CREATURES.map((c, i) => SB.cards.makeInstance(c, null, 'sun', { uid: 'L' + i, loaner: !process.env.OWN }))
  .concat(SB.cards.STARTER_TACTICS.map((c, i) => ({ uid: 'T' + i, cardId: c })));
const tally = { runs: 0, complete: 0, lost: 0, fights: 0, wins: 0, flees: 0, bound: 0, dust: 0, errors: 0 };
for (let i = 0; i < 40; i++) {
  const key = U.addDays('2027-01-01', i * 9), sky = SB.sky.day(key);
  const ex = E.create({ dateKey: key, daily: true, skyDay: sky, weather: ['mild', 'rain', 'storm', 'heat'][i % 4], expeditionIndex: 3 });
  const r = U.rng(i + 7);
  tally.runs++;
  while (!ex.done) {
    const ch = E.choices(ex); if (!ch.length) break;
    const nd = E.enter(ex, ch[Math.floor(r() * ch.length)].index);
    if (nd.type === 'shrine') { tally.dust += E.finishNode(ex, nd, 'heal').skyglass; continue; }
    try {
      const cfg = E.battleConfig(ex, nd, { leader: 'vivi', deck });
      const s = SB.battle.create(cfg);
      let guard = 0;
      while (!s.over && guard++ < 20) {
        SB.battle.startTurn(s);
        if (s.over) break;
        if (cfg.mode === 'wild') { // bind anything bindable first
          s.bindable.forEach((b, lane) => { if (b && s.binds > 0 && s.starlight >= 1) SB.battle.bind(s, lane); });
        }
        if (s.over) break;
        SB.battle.autoPlay(s, 'p');
        SB.battle.clash(s);
        if (cfg.mode === 'wild') s.bindable.forEach((b, lane) => { if (b && s.binds > 0) SB.battle.bind(s, lane); });
      }
      const sum = SB.battle.summary(s);
      tally.fights++; if (sum.result === 'win') tally.wins++; if (sum.result === 'flee') tally.flees++;
      tally.bound += (sum.bound || []).length;
      tally.dust += E.finishNode(ex, nd, sum).skyglass;
      if (sum.result === 'loss') { tally['lossAt_' + nd.type] = (tally['lossAt_' + nd.type] || 0) + 1; tally.lossHpIn = (tally.lossHpIn || 0) + cfg.player.hp; }
      if (sum.result === 'win') tally['winAt_' + nd.type] = (tally['winAt_' + nd.type] || 0) + 1;
    } catch (e) { tally.errors++; console.log(key, nd.id, nd.type, e.stack.split('\n').slice(0, 3).join(' / ')); E.finishNode(ex, nd, { result: 'loss' }); }
  }
  const end = E.end(ex, ex.bound.slice(0, 3).map(b => b.uid));
  tally[ex.result === 'complete' ? 'complete' : 'lost']++;
  tally.dust += end.releasedSkyglass + end.bonus;
}
console.log(JSON.stringify(tally));
