// Skybind tuning probe: boss win rate for one setup. node tools/z-tune.js --power 26 --boss 29 --leader mizore --stars 0 --n 300 [--me vivi]
'use strict';
const path = require('path'), src = path.join(__dirname, '..');
const SB = require(path.join(src, 'core.js'));
['sky.js', 'weather.js', 'cards.js', 'battle.js', 'ai.js', 'expedition.js'].forEach(f => require(path.join(src, f)));
const C = SB.cards, BT = SB.battle, E = SB.expedition, U = SB.util;
{ const a0 = process.argv.slice(2), i = a0.indexOf('--weight'); if (i >= 0) C.WEIGHT.star = +a0[i + 1]; const j = a0.indexOf('--fin'); if (j >= 0) { const F = JSON.parse(a0[j + 1]); Object.keys(F).forEach(h => Object.assign(BT.FINISHERS[h], F[h])); } }
const a = process.argv.slice(2), o = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const P = +o('power', 26), B = +o('boss', 29), LEAD = o('leader', 'mizore'), K = +o('stars', 0), N = +o('n', 300), ME = o('me', 'vivi'), MODE = o('mode', 'boss');
const starIds = (o('ids', '') ? o('ids', '').split(',') : ['starram', 'starbull', 'startwin', 'starshell']);
function deckFor(seed) {
  if (P <= 20 && !K) return C.STARTER_CREATURES.map((c, i) => C.makeInstance(c, null, 'sun', { uid: 'L' + i, loaner: true })).concat(C.STARTER_TACTICS.map((c, i) => ({ uid: 'T' + i, cardId: c })));
  const s = Array.from({ length: K }, (_, k) => starIds[(seed + k) % 4]);
  const rest = C.buildDeck(Math.max(14, P - s.reduce((x, id) => x + C.ratingOf(id), 0)), seed, { size: 20 - K, tactics: 6 });
  return s.concat(rest).map((id, i) => C.get(id).kind === 'tactic' ? { uid: 'T' + i, cardId: id } : C.makeInstance(id, null, 'sun', { uid: 'D' + i }));
}
let w = 0, dawn = 0, turns = 0, pw = 0;
for (let i = 0; i < N; i++) {
  const seed = U.hash('t' + i), deck = deckFor(seed % 97); pw += C.deckRating(deck);
  const s = BT.create({ mode: MODE, seed, sky: null, weather: 'mild', turnLimit: 8, player: { leader: ME, hp: 20, deck, finisher: MODE === 'boss' ? 5 : 0 }, foe: { leader: LEAD, hp: +o('foehp', 20), deck: E.rivalDeck(B, seed ^ 0x5bd1, { level: MODE }), level: MODE } });
  let g = 0; while (!s.over && g++ < 30) { BT.startTurn(s); if (s.over) break; BT.autoPlay(s, 'p', 'player'); BT.clash(s); }
  if (s.over === 'win') w++; if (s.dawn) dawn++; turns += s.turn;
}
console.log(JSON.stringify({ hp: +o('foehp', 20), P, B, LEAD, K, me: ME, power: +(pw / N).toFixed(1), win: Math.round(100 * w / N), dawn: Math.round(100 * dawn / N), turns: +(turns / N).toFixed(1) }));
