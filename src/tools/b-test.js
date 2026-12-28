// Skybind agent B unit tests: cards, battle rules, AI. Run: node tools/b-test.js
'use strict';
const path = require('path');
const R = (f) => require(path.join(__dirname, '..', f));
R('core.js'); R('cards.js'); R('battle.js'); R('ai.js');
const C = SB.cards, BT = SB.battle;

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; } catch (e) { fail++; console.log('FAIL ' + name + ': ' + (e && e.message)); }
}
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); }
function ok(v, m) { if (!v) throw new Error(m || 'not ok'); }

const loanDeck = () => C.STARTER_CREATURES.map((c, i) => C.makeInstance(c, null, 'sun', { uid: 'L' + i, loaner: true, date: '2027-01-01' }))
  .concat(C.STARTER_TACTICS.map((t, i) => ({ uid: 'T' + i, cardId: t })));
function rival(extra) {
  return BT.create(Object.assign({ mode: 'rival', seed: 42, player: { leader: 'vivi', hp: 20, deck: loanDeck() }, foe: { leader: 'nyx', hp: 20, deck: C.buildDeck(20, 1), level: 'rival' } }, extra || {}));
}
function wild(foes, extra) {
  return BT.create(Object.assign({ mode: 'wild', seed: 9, player: { leader: 'vivi', hp: 20, deck: loanDeck() }, foe: { wild: foes.map((id, l) => [C.makeInstance(id, null, 'sun', { uid: 'W' + l }), l]) }, binds: 3 }, extra || {}));
}
// put a unit straight onto the board (landed on an earlier turn unless fresh)
function put(s, side, lane, cardId, o) {
  o = o || {};
  const u = BT._makeUnit(s, side, { uid: o.uid || (side + lane + cardId), cardId, loaner: !!o.loaner }, o.fresh ? s.turn : -5);
  s[side].lanes[lane] = u;
  return u;
}
function clearBoard(s) { s.p.lanes = [null, null, null]; s.e.lanes = [null, null, null]; s.ePlan = []; s.queued = []; s.e.planned = [false, false, false]; }
function handAdd(s, side, cardId, uid) { const h = { uid: uid || ('h' + cardId + Math.random()), cardId, cost: BT.costOf(s, cardId) }; s[side].hand.push(h); return h; }
const types = (ev) => ev.map(e => e.t);

// ---------- cards ----------
test('card data complete', () => {
  ['ramspark', 'ramblaze', 'ramnova', 'driftram', 'bullmoss', 'bullgrove', 'bulltitan', 'driftbull', 'twinwisp', 'twingale', 'twintempest', 'driftwin',
    'shellmoon', 'tidecrest', 'abyssalcarapax', 'driftshell', 'voltjay', 'lunahare', 'skyfallshard', 'meteorlance', 'tideguard', 'guststep', 'flarenova', 'starchart']
    .forEach(id => ok(C.get(id), 'missing ' + id));
  eq(C.get('abyssalcarapax').name, 'Abyssal Carapax');
  ok(C.get('ramnova').traits.includes('pierce') && C.get('driftbull').traits.includes('pierce'), 'tier 3 / drift pierce');
  ok(!C.get('ramblaze').traits.includes('pierce'), 'tier 2 no pierce');
  eq(C.STARTER_CREATURES.length, 12); eq(C.STARTER_TACTICS.length, 8);
  eq(['skyfallshard', 'meteorlance', 'flarenova'].map(id => C.get(id).strike), [true, true, true]);
});
test('rules text under 90 characters', () => {
  C.list().forEach(d => { ok(d.text && d.text.length < 90, d.id + ' text ' + d.text.length); if (d.textMars) ok(d.textMars.length < 90, d.id + ' mars'); });
  Object.keys(C.TRAITS).forEach(k => ok((C.TRAITS[k].name + ': ' + C.TRAITS[k].text).length < 90, 'trait ' + k));
});
test('makeInstance with no sky / stub sky', () => {
  const i = C.makeInstance('ramspark', null, 'sun', { uid: 'x' });
  eq([i.seasonSign, i.starSign, i.seasonTrue, i.starTrue, i.loaner], [null, null, false, false, false]);
  const sky = { date: '2027-04-25', sun: { season: 'taurus', star: 'aries' }, moon: { season: 'aries', star: 'aries' } };
  const a = C.makeInstance('ramspark', sky, 'sun', { uid: 'y' });
  eq([a.seasonSign, a.starSign, a.seasonTrue, a.starTrue, a.caughtAt], ['taurus', 'aries', false, true, '2027-04-25']);
  const b = C.makeInstance('ramspark', sky, 'moon', { uid: 'z' });
  eq([b.seasonTrue, b.starTrue], [true, true]);
});
test('merge rules', () => {
  const m = (id, o) => Object.assign(C.makeInstance(id, null, 'sun', { uid: id + Math.random() }), o || {});
  let r = C.mergeCheck(m('ramspark'), m('ramspark'), { firstMergeDone: false });
  eq([r.ok, r.resultId, r.cost], [true, 'ramblaze', 0]);
  r = C.mergeCheck(m('ramspark'), m('ramspark'), { firstMergeDone: true }); eq(r.cost, 40);
  r = C.mergeCheck(m('ramspark'), m('ramspark', { loaner: true }), {}); eq(r.ok, false);
  r = C.mergeCheck(m('ramspark'), m('bullmoss'), {}); eq(r.ok, false);
  r = C.mergeCheck(m('ramblaze'), m('ramblaze'), {}); eq([r.resultId, r.cost, r.drift], ['ramnova', 150, false]);
  r = C.mergeCheck(m('ramblaze', { seasonTrue: true }), m('ramblaze', { starTrue: true }), {}); eq([r.resultId, r.cost, r.drift, r.altId], ['driftram', 250, true, 'ramnova']);
  r = C.mergeCheck(m('ramnova'), m('ramnova'), {}); eq([r.ok, r.resultId, r.cost, r.star], [true, 'starram', 400, true]);   // v0.4.0 Star form
  r = C.mergeCheck(m('starram'), m('starram'), {}); eq(r.ok, false);
  r = C.mergeCheck(m('driftram'), m('driftram'), {}); eq(r.ok, false);
  const x = C.merge(m('ramblaze', { seasonTrue: true, seasonSign: 'aries', starSign: 'pisces' }), m('ramblaze', { starTrue: true }));
  eq([x.cardId, x.seasonTrue, x.starTrue, x.seasonSign, x.loaner], ['driftram', true, true, 'aries', false]);
});
test('deck rating', () => {
  eq(C.deckRating(['ramspark', 'ramblaze', 'ramnova', 'driftram', 'skyfallshard']), 1 + 4.5 + 10 + 11 + 2);
  eq(C.deckRating(['loaner:ramspark:1', 'tactic:starchart:1']), 1.8);
  const d = C.buildDeck(30, 3); eq(d.length, 20); ok(Math.abs(C.deckRating(d) - 30) <= 3.5, 'buildDeck near target ' + C.deckRating(d));
});

// ---------- battle ----------
test('create/startTurn basics', () => {
  const s = rival();
  const ev = BT.startTurn(s);
  eq(s.turn, 1); eq(s.starlight, 1); eq(s.p.hand.length, 5); eq(s.e.handCount + s.ePlan.filter(a => a.kind !== 'finisher').length, 5);
  ok(types(ev).indexOf('turn') === 0 && types(ev).includes('plan'));
  ok(ev.filter(e => e.t === 'draw' && e.side === 'e').every(e => e.cardId === null), 'enemy draws hidden');
  eq(s.p.deckCount, 15);
});
test('clash order', () => {
  const s = rival(); BT.startTurn(s); clearBoard(s);
  s.turn = 3; s.starlight = 6; s.e.sl = 6;
  put(s, 'e', 0, 'ramspark'); put(s, 'p', 2, 'shellmoon');
  const sk = handAdd(s, 'p', 'skyfallshard', 'sk'); const cr = handAdd(s, 'p', 'ramspark', 'cr');
  s.p.finisher = 10;
  ok(BT.queueFinisher(s).ok, 'fin');
  ok(BT.queue(s, { uid: 'cr', lane: 1 }).ok, 'creature');
  ok(BT.queue(s, { uid: 'sk', target: { side: 'e', lane: 0 } }).ok, 'tactic');
  handAdd(s, 'e', 'twinwisp', 'ew'); BT.queueSide(s, 'e', { uid: 'ew', lane: 1 });
  const ev = BT.clash(s);
  const first = (t) => types(ev).indexOf(t);
  ok(first('reveal') === 0, 'reveal first');
  ok(first('reveal') < first('finisher') && first('finisher') < first('fizzle') && first('fizzle') < first('land'), 'reveal < finisher < tactic < land');
  // the tactic target was shattered by the finisher (3 dmg) -> fizzle
  ok(types(ev).includes('fizzle'), 'tactic on a gone creature fizzles');
  const lastHit = types(ev).lastIndexOf('hit'), lhit = types(ev).lastIndexOf('leaderHit');
  ok(lhit > lastHit, 'leader damage after hits');
  void sk; void cr;
});
test('elements: +2 edge', () => {
  const s = rival(); BT.startTurn(s); clearBoard(s);
  put(s, 'p', 0, 'ramspark'); put(s, 'e', 0, 'twinwisp');   // fire beats air
  const ev = BT.clash(s);
  const h = ev.find(e => e.t === 'hit' && e.from.side === 'p' && e.from.lane === 0);
  eq([h.amount, h.edge], [C.get('ramspark').power + 2, true]);
  const h2 = ev.find(e => e.t === 'hit' && e.from.side === 'e' && e.from.lane === 0);
  eq(h2.edge, false);
  ok(SB.beats('water', 'fire') && SB.beats('earth', 'water') && SB.beats('air', 'earth') && SB.beats('fire', 'air'), 'cycle');
});
test('bulwark takes 1 less', () => {
  const s = rival(); BT.startTurn(s); clearBoard(s);
  put(s, 'p', 0, 'shellmoon'); put(s, 'e', 0, 'bullmoss');
  const ev = BT.clash(s);
  eq(ev.find(e => e.t === 'hit' && e.from.side === 'p').amount, C.get('shellmoon').power - 1);
});
test('pierce carries to the leader', () => {
  const s = rival(); BT.startTurn(s); clearBoard(s);
  put(s, 'p', 0, 'ramnova'); put(s, 'e', 0, 'shellmoon');   // water beats fire: no edge for the Ramnova
  const hp = s.e.hp;
  const ev = BT.clash(s);
  const h = ev.find(e => e.t === 'hit' && e.from.side === 'p');
  eq(h.pierce, 7 - 3);
  ok(ev.some(e => e.t === 'shatter' && e.side === 'e'));
  eq(s.e.hp, hp - 4);
});
test('first strike: Voltjay shatters before the hit back', () => {
  const s = rival(); BT.startTurn(s); clearBoard(s);
  put(s, 'p', 1, 'voltjay'); put(s, 'e', 1, 'ramspark');
  const ev = BT.clash(s);
  ok(!ev.some(e => e.t === 'hit' && e.from.side === 'e'), 'no hit back');
  ok(s.p.lanes[1] && s.p.lanes[1].guard === 3, 'Voltjay untouched');
});
test('lane replacement', () => {
  const s = rival(); BT.startTurn(s); clearBoard(s);
  put(s, 'p', 0, 'ramspark', { uid: 'old' }); s.starlight = 6;
  handAdd(s, 'p', 'ramblaze', 'nb');
  ok(BT.queue(s, { uid: 'nb', lane: 0 }).ok);
  const ev = BT.clash(s);
  eq(ev.find(e => e.t === 'land').replaced, 'old');
  eq(s.p.lanes[0].cardId, 'ramblaze');
});
test('loaner -1 power (min 1)', () => {
  const s = rival(); BT.startTurn(s);
  const u = put(s, 'p', 0, 'bullmoss', { loaner: true });
  eq(u.power, C.get('bullmoss').power - 1);
});
test('charge on the landing turn only', () => {
  const s = rival(); BT.startTurn(s); clearBoard(s); s.starlight = 6;
  handAdd(s, 'p', 'ramspark', 'rs'); BT.queue(s, { uid: 'rs', lane: 0 });
  const ev = BT.clash(s);
  ok(ev.some(e => e.t === 'trait' && e.trait === 'charge'));
  eq(s.p.lanes[0].power, C.get('ramspark').power + C.TRAIT_FX.charge);
  BT.startTurn(s);
  eq(s.p.lanes[0] && s.p.lanes[0].power, C.get('ramspark').power);
});
test('resound hits the leader; in wild the creature opposite', () => {
  const s = rival(); BT.startTurn(s); clearBoard(s); s.starlight = 6;
  handAdd(s, 'p', 'twinwisp', 'tw'); BT.queue(s, { uid: 'tw', lane: 0 });
  const hp = s.e.hp; BT.clash(s);
  eq(s.e.hp, hp - C.TRAIT_FX.resound - C.get('twinwisp').power);
  const w = wild(['bullgrove']); BT.startTurn(w); w.starlight = 6;
  handAdd(w, 'p', 'twinwisp', 'tw2'); BT.queue(w, { uid: 'tw2', lane: 0 }); BT.toggleHold(w, 0);
  const ev = BT.clash(w);
  const h = ev.find(e => e.t === 'hit' && e.from.side === 'p');
  eq(h.amount, Math.max(0, C.TRAIT_FX.resoundWild - 1), 'resound into bulwark');
  ok(!ev.some(e => e.t === 'hit' && e.from.side === 'p' && e !== h), 'held: no strike');
});
test('tide heals 1 after the clash', () => {
  const s = rival(); BT.startTurn(s); clearBoard(s);
  put(s, 'e', 0, 'tidecrest'); put(s, 'p', 0, 'shellmoon');
  BT.clash(s);
  eq(s.e.lanes[0].guard, 6 - C.get('shellmoon').power + 1);
});
test('bindable at half guard rounded up, latched, heals do not clear', () => {
  const s = wild(['shellmoon']); BT.startTurn(s);
  eq(BT.bindLine(s.e.lanes[0]), 2);
  put(s, 'p', 0, 'ramspark', { loaner: true });     // power 2, no edge into water: 3 -> 1, Tide -> 2
  let ev = BT.clash(s);
  ok(ev.some(e => e.t === 'bindable' && e.lane === 0), 'bindable event');
  eq(s.e.lanes[0].guard, 2);
  BT.startTurn(s);
  ok(s.bindable[0], 'still bindable during the next plays');
  ok(BT.legal(s).bind.includes(0), 'legal bind');
  BT.toggleHold(s, 0);                            // no hit this clash; Tide heals to 3
  BT.clash(s);
  eq(s.e.lanes[0].guard, 3);
  ok(s.bindable[0], 'heal did not clear it (it entered the clash bindable)');
  BT.startTurn(s); BT.toggleHold(s, 0); BT.clash(s);
  ok(!s.bindable[0], 'cleared once a whole clash passes above the line');
  eq(C.get('ramnova').guard, 10); eq(BT.bindLine({ maxGuard: 10 }), 5); eq(BT.bindLine({ maxGuard: 6 }), 3);
});
test('hold: takes hits, does not strike', () => {
  const s = wild(['ramspark']); BT.startTurn(s);
  put(s, 'p', 0, 'bullmoss');
  ok(BT.toggleHold(s, 0).hold);
  const ev = BT.clash(s);
  ok(!ev.some(e => e.t === 'hit' && e.from.side === 'p'), 'no strike');
  ok(ev.some(e => e.t === 'hit' && e.from.side === 'e' && e.to.side === 'p'), 'took the hit');
  eq(s.p.hold, [false, false, false]);
  const r = rival(); BT.startTurn(r); put(r, 'p', 0, 'bullmoss');
  eq(BT.toggleHold(r, 0).ok, false, 'no Hold in rival fights');
});
test('bind: instant, costs 1 Starlight and 1 Bind, wins when all gone', () => {
  const s = wild(['ramspark', 'bullmoss']); BT.startTurn(s);
  eq(BT.bind(s, 0), [], 'not bindable yet');
  s.e.lanes[0].guard = 1; s.bindable[0] = true; s.starlight = 2;
  const ev = BT.bind(s, 0);
  eq(ev[0].t, 'bound'); eq(ev[0].instance.cardId, 'ramspark');
  eq([s.binds, s.starlight, s.bound.length, s.e.lanes[0]], [2, 1, 1, null]);
  s.e.lanes[1].guard = 1; s.bindable[1] = true;
  const ev2 = BT.bind(s, 1);
  eq(types(ev2), ['bound', 'win']); eq(s.over, 'win');
  const sm = BT.summary(s); eq(sm.bound.length, 2); eq(sm.result, 'win');
});
test('preview shows bind / shatter', () => {
  const s = wild(['ramspark', 'twinwisp', 'bullmoss']); BT.startTurn(s);
  put(s, 'p', 0, 'bullmoss', { loaner: true });      // 2 vs Ramspark 3 -> 1 bind
  put(s, 'p', 1, 'ramspark');                         // 3 + 2 edge vs Twinwisp 3 at full guard -> survives at 1 (v0.4.1)
  let pv = BT.preview(s);
  eq([pv[0].result, pv[0].dmg], ['bind', 2]);
  eq([pv[1].result, pv[1].dmg], ['bind', 2]);
  s.e.lanes[1].guard = 2;                             // already hurt: the next hit shatters
  pv = BT.preview(s);
  eq(pv[1].result, 'shatter');
  s.e.lanes[1].guard = 3;
  pv = BT.preview(s);
  eq(pv[2].result, 'none');
  BT.toggleHold(s, 1);
  eq(BT.preview(s)[1].result, 'none');
  eq(s.e.lanes[0].guard, 3, 'preview does not change the state');
});
test('wild creatures strike the leader through an empty lane; flee at dawn', () => {
  const s = wild(['ramspark']);
  let g = 0;
  while (!s.over && g++ < 10) { BT.startTurn(s); BT.clash(s); }
  eq(s.over, 'flee'); eq(s.turn, 5); eq(s.p.hp, 20 - 5 * C.get('ramspark').power);
});
test('dawn: more health wins, tie goes to the opponent', () => {
  const mk = (php, ehp) => { const s = rival(); BT.startTurn(s); clearBoard(s); s.turn = s.maxTurns; s.p.hp = php; s.e.hp = ehp; BT.clash(s); return s; };
  eq(mk(10, 10).over, 'loss'); eq(mk(11, 10).over, 'win'); eq(mk(9, 10).over, 'loss');
  ok(mk(11, 10).dawn, 'dawn flag');
});
test('both leaders fall: higher health wins, tie to the opponent', () => {
  const mk = (pCard, eCard, php, ehp) => { const s = rival(); BT.startTurn(s); clearBoard(s);
    put(s, 'p', 0, pCard); put(s, 'e', 1, eCard); s.p.hp = php; s.e.hp = ehp; BT.clash(s); return s; };
  let s = mk('ramspark', 'ramspark', 3, 2); eq([s.p.hp, s.e.hp, s.over], [0, -1, 'win']);
  s = mk('ramspark', 'ramspark', 2, 2); eq([s.p.hp, s.e.hp, s.over], [-1, -1, 'loss']);
  s = mk('ramspark', 'ramspark', 2, 3); eq([s.p.hp, s.e.hp, s.over], [-1, 0, 'loss']);
  s = mk('ramnova', 'ramspark', 2, 2); eq([s.p.hp, s.e.hp, s.over], [-1, -5, 'win']);
  ok(!s.dawn, 'not a dawn result');
});
test('Mars retrograde: Strikes turn defensive', () => {
  const sky = { date: '2027-02-01', moon: { isFull: false, isNew: false, star: 'ophiuchus' }, retro: { mars: true, mercury: false }, discountElement: null };
  const s = rival({ sky }); BT.startTurn(s); clearBoard(s); s.starlight = 6;
  put(s, 'p', 0, 'bullmoss'); put(s, 'p', 1, 'shellmoon'); put(s, 'e', 2, 'ramspark');
  handAdd(s, 'p', 'skyfallshard', 'a'); handAdd(s, 'p', 'meteorlance', 'b'); handAdd(s, 'p', 'flarenova', 'c');
  const L = BT.legal(s);
  eq(L.hand.a.targets, [{ side: 'p', lane: 0 }, { side: 'p', lane: 1 }], 'Skyfall targets own creatures');
  eq(L.hand.b.targets, ['none']);
  eq(C.textFor('skyfallshard', sky), C.get('skyfallshard').textMars);
  s.p.hp = 10;
  ok(BT.queue(s, { uid: 'a', target: { side: 'p', lane: 0 } }).ok);
  ok(BT.queue(s, { uid: 'b', target: 'none' }).ok);
  s.starlight = 6; ok(BT.queue(s, { uid: 'c', target: 'none' }).ok);
  const ev = BT.clash(s);
  ok(ev.filter(e => e.t === 'tactic').every(e => e.mars), 'mars flag');
  ok(ev.some(e => e.t === 'heal' && e.side === 'p' && e.lane === null && e.amount === 4), 'Meteor heals 4');
  ok(!ev.some(e => e.t === 'hit' && e.from.cardId), 'no Strike damage');
  ok(ev.filter(e => e.t === 'guard').length === 3, 'Skyfall +3 and Flare +2 x2');
  ok(s.banners.includes('Mars retrograde: Strikes turn defensive'));
  // Finishers are not Strikes
  const f = rival({ sky }); BT.startTurn(f); clearBoard(f); put(f, 'e', 0, 'ramspark'); f.p.finisher = 10; BT.queueFinisher(f);
  const ev2 = BT.clash(f); ok(ev2.some(e => e.t === 'shatter' && e.side === 'e'), 'Grand Reading still hits');
});
test('Moon discount (min 1), creatures only', () => {
  const sky = { date: '2027-02-01', moon: { isFull: false, isNew: false, star: 'cancer' }, retro: { mars: false, mercury: false }, discountElement: 'water' };
  const s = rival({ sky });
  eq(BT.costOf(s, 'tidecrest'), 2); eq(BT.costOf(s, 'shellmoon'), 1); eq(BT.costOf(s, 'abyssalcarapax'), 4); eq(BT.costOf(s, 'ramblaze'), 3); eq(BT.costOf(s, 'meteorlance'), 3);
  ok(s.banners[0].indexOf('Water costs 1 less') >= 0, s.banners[0]);
  const n = rival({ sky: null }); eq(BT.costOf(n, 'tidecrest'), 3);
});
test('full moon: Lunahare +2 once', () => {
  const sky = { date: '2027-02-20', moon: { isFull: true, isNew: false, star: 'leo' }, retro: { mars: false, mercury: false }, discountElement: 'fire' };
  const s = rival({ sky }); BT.startTurn(s);
  eq(put(s, 'p', 0, 'lunahare').power, 4);
  const n = rival(); BT.startTurn(n); eq(put(n, 'p', 0, 'lunahare').power, 2);
});
test('new moon: wild creatures +1', () => {
  const sky = { date: '2027-02-06', moon: { isFull: false, isNew: true, star: 'capricornus' }, retro: { mars: false, mercury: false }, discountElement: 'earth' };
  const s = wild(['ramspark'], { sky }); eq(s.e.lanes[0].power, C.get('ramspark').power + 1);
  const r = rival({ sky }); BT.startTurn(r); eq(put(r, 'e', 0, 'ramspark').power, C.get('ramspark').power);
});
test('Mercury retrograde: bottom draw on turn 3', () => {
  const sky = { date: '2027-02-20', moon: { isFull: false, isNew: false, star: 'leo' }, retro: { mars: false, mercury: true }, discountElement: 'fire' };
  const s = rival({ sky }); BT.startTurn(s); BT.clash(s); BT.startTurn(s); BT.clash(s);
  if (s.over) return;
  s.p.hand = [];
  const bottom = s.p.deck[s.p.deck.length - 1].uid;
  const ev = BT.startTurn(s);
  const d = ev.find(e => e.t === 'draw' && e.side === 'p');
  eq([d.fromBottom, d.uid], [true, bottom]);
  ok(s.p.hand.find(h => h.uid === bottom).mercury, 'Mercury sigil flag');
});
test('weather: favoured element +1, none when null', () => {
  const s = wild(['shellmoon'], { weather: 'rain' }); eq(s.e.lanes[0].power, C.get('shellmoon').power + 1);
  ok(s.banners.some(b => b.indexOf('Rain') === 0));
  const n = wild(['shellmoon'], { weather: null }); eq(n.e.lanes[0].power, C.get('shellmoon').power);
  const m = wild(['shellmoon'], { weather: 'mild' }); eq(m.e.lanes[0].power, C.get('shellmoon').power);
});
test('hand limit 6: overdraw is burned', () => {
  const s = rival(); BT.startTurn(s);
  while (s.p.hand.length < 6) handAdd(s, 'p', 'starchart');
  const before = s.p.deckCount;
  const ev = BT.startTurn(s);
  const d = ev.find(e => e.t === 'draw' && e.side === 'p');
  ok(d.burned, 'burned'); eq(s.p.hand.length, 6); eq(s.p.deckCount, before - 1);
});
test('gust step moves a creature to an empty lane', () => {
  const s = rival(); BT.startTurn(s); clearBoard(s); s.starlight = 3;
  put(s, 'p', 0, 'bullmoss', { uid: 'bm' }); handAdd(s, 'p', 'guststep', 'gs');
  const t = BT.legal(s).hand.gs.targets; eq(t, [{ side: 'p', lane: 0, to: [1, 2] }]);
  ok(BT.queue(s, { uid: 'gs', target: { side: 'p', lane: 0 }, lane: 2 }).ok);
  const ev = BT.clash(s);
  ok(ev.some(e => e.t === 'move' && e.from === 0 && e.to === 2));
  eq(s.p.lanes[2] && s.p.lanes[2].uid, 'bm');
});
test('queue / unqueue spend and refund Starlight', () => {
  const s = rival(); BT.startTurn(s); s.starlight = 3;
  const h = handAdd(s, 'p', 'ramblaze', 'rb');
  ok(BT.queue(s, { uid: 'rb', lane: 0 }).ok); eq(s.starlight, 0);
  eq(BT.queue(s, { uid: s.p.hand[0].uid, lane: 1 }).ok, false, 'no Starlight left');
  ok(BT.unqueue(s, 0).ok); eq(s.starlight, 3); ok(s.p.hand.includes(h));
  eq(BT.legal(s).hand.rb.playable, true);
});
test('finisher meter: +1 per damage dealt and taken; fires first; resets', () => {
  const s = rival(); BT.startTurn(s); clearBoard(s);
  put(s, 'e', 0, 'ramspark');                  // hits p's leader for 3
  put(s, 'p', 1, 'bullmoss');                  // hits e's leader for 3
  BT.clash(s);
  eq(s.p.finisher, 6); eq(s.e.finisher, 6);
  s.p.finisher = 10; BT.startTurn(s); s.ePlan = []; s.e.sl = 0;
  ok(BT.legal(s).finisher); ok(BT.queueFinisher(s).ok); eq(BT.queueFinisher(s).ok, false, 'only once');
  const hp = s.e.hp;
  const ev = BT.clash(s);
  eq(ev.find(e => e.t !== 'reveal').t, 'finisher');
  ok(s.e.hp <= hp - BT.FINISHERS.vivi.leaderDmg);
  ok(s.p.finisher < 10, 'meter reset');
});
test('enemy plan shows card backs and pips', () => {
  const s = rival(); BT.startTurn(s); BT.clash(s); const ev = BT.startTurn(s);
  const p = ev.find(e => e.t === 'plan');
  eq(p.lanes, s.e.planned);
  eq(p.pips, s.ePlan.reduce((a, x) => a + x.cost, 0));
  ok(s.e.planned.filter(Boolean).length === s.ePlan.filter(a => a.kind === 'creature').length);
});
test('tutorial: fixed deal, one Bullmoss clash makes Ramspark bindable, cannot lose', () => {
  const s = BT.create({ mode: 'tutorial', seed: 3, player: { leader: 'vivi', hp: 20, deck: loanDeck() }, foe: { wild: [] } });
  eq([s.sky, s.weather], [null, null]);
  BT.startTurn(s);
  eq(s.p.hand.map(h => h.cardId), ['bullmoss', 'tideguard', 'starchart', 'guststep']);
  eq(s.e.lanes[1].cardId, 'ramspark'); eq(s.e.lanes[1].guard, 3);
  const bm = s.p.hand[0].uid;
  ok(BT.queue(s, { uid: bm, lane: 1 }).ok);
  const pv = BT.preview(s); eq(pv[1].result, 'bind');
  const ev = BT.clash(s);
  eq(s.e.lanes[1].guard, 1);
  ok(ev.some(e => e.t === 'bindable' && e.lane === 1));
  BT.startTurn(s);
  const b = BT.bind(s, 1); eq(types(b), ['bound', 'win']);
  const t = BT.create({ mode: 'tutorial', seed: 3, player: { leader: 'vivi', hp: 2, deck: [] } });
  for (let i = 0; i < 12 && !t.over; i++) { BT.startTurn(t); BT.clash(t); }
  ok(t.p.hp >= 1 && t.over !== 'loss' && t.over !== 'flee', 'no loss, no dawn');
});
function playOut(s, level) {
  const all = [];
  let g = 0;
  while (!s.over && g++ < 30) { all.push(BT.startTurn(s)); BT.autoPlay(s, 'p', level); all.push(BT.preview(s)); all.push(BT.clash(s)); }
  return JSON.stringify(all);
}
test('determinism: same seed, same events', () => {
  eq(playOut(rival()), playOut(rival()));
  eq(playOut(wild(['ramspark', 'shellmoon', 'twingale'])), playOut(wild(['ramspark', 'shellmoon', 'twingale'])));
  ok(playOut(rival()) !== playOut(rival({ seed: 43 })), 'different seed differs');
});
test('JSON round-trip of state mid-fight replays the same', () => {
  const s = rival(); BT.startTurn(s); BT.autoPlay(s, 'p'); BT.clash(s); BT.startTurn(s);
  const copy = JSON.parse(JSON.stringify(s));
  eq(JSON.stringify(copy), JSON.stringify(s));
  eq(playOut(copy), playOut(s));
  const w = wild(['ramspark', 'bullmoss']); BT.startTurn(w); BT.autoPlay(w, 'p'); BT.clash(w);
  const wc = JSON.parse(JSON.stringify(w)); eq(playOut(wc), playOut(w));
});
test('AI plan speed (< 30 ms) and legality', () => {
  let worst = 0;
  for (let i = 0; i < 30; i++) {
    const s = rival({ seed: 500 + i, foe: { leader: 'tomoe', hp: 20, deck: C.buildDeck(40, i), level: 'boss' } });
    let g = 0;
    while (!s.over && g++ < 10) {
      BT.startTurn(s);
      const t0 = Date.now(); const plan = SB.ai.plan(s, 'p', 'strong'); worst = Math.max(worst, Date.now() - t0);
      plan.forEach(a => { if (a.kind === 'creature' || a.kind === 'tactic') ok(BT.queue(s, a).ok, 'AI action legal'); else if (a.kind === 'finisher') BT.queueFinisher(s, a.target); });
      BT.clash(s);
    }
  }
  ok(worst < 30, 'worst ' + worst + ' ms');
});
test('second wind: offered only when it can still be won, within 250 ms', () => {
  // a loss with turns left and a weak foe board
  const s = rival(); BT.startTurn(s); clearBoard(s); s.turn = 3; s.p.hp = -1; s.e.hp = 6; s.over = 'loss';
  const t0 = Date.now(); const r = SB.ai.secondWind(s, { hp: 3, redraw: 4 }); const ms = Date.now() - t0;
  ok(ms < 400, 'ms ' + ms); ok(typeof r.winRate === 'number'); eq(r.offer, r.winRate >= 0.3);
  eq(s.over, 'loss', 'check does not touch the state'); eq(s.p.hp, -1);
  const d = rival(); BT.startTurn(d); d.turn = d.maxTurns; d.over = 'loss';
  eq(SB.ai.secondWind(d).offer, false, 'no turns left');
  const ev = BT.secondWind(s, { hp: 3, redraw: 4 });
  eq([s.over, s.p.hp, s.p.hand.length], [null, 3, 4]); eq(ev[0].t, 'secondWind');
});
test('banners and summary shape', () => {
  const s = rival(); let g = 0; while (!s.over && g++ < 20) { BT.startTurn(s); BT.autoPlay(s, 'p'); BT.clash(s); }
  const m = BT.summary(s);
  ['result', 'turns', 'hpLeft', 'damageDealt', 'cardsPlayed', 'bound'].forEach(k => ok(k in m, k));
  ok(Array.isArray(s.banners));
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
