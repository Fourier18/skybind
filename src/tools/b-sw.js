// Second Wind timing and offer rate on real early losses (agent B)
const path = require('path'); const R = (f) => require(path.join(__dirname, '..', f));
R('core.js'); R('cards.js'); R('battle.js'); R('ai.js');
const C = SB.cards, BT = SB.battle;
const deck = C.STARTER_CREATURES.map((c, i) => C.makeInstance(c, null, 'sun', { uid: 'L' + i, loaner: true })).concat(C.STARTER_TACTICS.map((t, i) => ({ uid: 'T' + i, cardId: t })));
let n = 0, offers = 0, maxMs = 0, sumMs = 0, timedOut = 0, applied = 0, appliedWins = 0;
for (let i = 0; i < 600 && n < 120; i++) {
  const mode = i % 2 ? 'boss' : 'rival';
  const s = BT.create({ mode, seed: 9000 + i, player: { leader: 'vivi', deck }, foe: { leader: mode === 'boss' ? 'tomoe' : 'nyx', deck: C.buildDeck(mode === 'boss' ? 24 : 20, i), level: mode } });
  while (!s.over) { BT.startTurn(s); BT.autoPlay(s, 'p'); BT.clash(s); }
  if (s.over !== 'loss' || s.turn >= s.maxTurns) continue;
  n++;
  const t0 = Date.now(); const r = SB.ai.secondWind(s, { hp: 3, redraw: 4 }); const ms = Date.now() - t0;
  maxMs = Math.max(maxMs, ms); sumMs += ms; if (r.offer) offers++; if (r.timedOut) timedOut++;
  if (r.offer) { BT.secondWind(s, { hp: 3, redraw: 4 }); applied++; while (!s.over) { BT.startTurn(s); BT.autoPlay(s, 'p'); BT.clash(s); } if (s.over === 'win') appliedWins++; }
}
console.log(JSON.stringify({ lossesWithTurnsLeft: n, offered: offers, timedOut, meanMs: +(sumMs / n).toFixed(1), maxMs, offeredThenWonWithMidPolicy: appliedWins + '/' + applied }));
