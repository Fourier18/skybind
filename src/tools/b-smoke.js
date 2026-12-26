// quick smoke run (agent B scratch)
const path = require('path'); const R = (f) => require(path.join(__dirname, '..', f));
R('core.js'); R('cards.js'); R('battle.js'); R('ai.js');
const C = SB.cards;
const deck = C.STARTER_CREATURES.map((c, i) => C.makeInstance(c, null, 'sun', { uid: 'L' + i, loaner: true })).concat(C.STARTER_TACTICS.map((t, i) => ({ uid: 'T' + i, cardId: t })));
const s = SB.battle.create({ mode: 'rival', seed: 7, player: { leader: 'vivi', deck }, foe: { leader: 'nyx', deck: C.buildDeck(19, 3), level: 'rival' } });
while (!s.over) {
  const ev = SB.battle.startTurn(s);
  const t0 = Date.now(); const acts = SB.battle.autoPlay(s, 'p'); const dt = Date.now() - t0;
  const ce = SB.battle.clash(s);
  console.log('T' + s.turn, 'p', s.p.hp, 'e', s.e.hp, 'acts', acts.map(a => a.cardId || a.kind).join(','), '| e:', ce.filter(e => e.t === 'reveal').map(e => e.cardId).join(','), dt + 'ms', 'fin', s.p.finisher, s.e.finisher);
}
console.log(SB.battle.summary(s));
