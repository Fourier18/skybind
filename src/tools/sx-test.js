// Sky/weather explainer tests (v0.2.0): every number the game shows about the sky and the weather must be the
// number battle.js and expedition.js actually apply, and the sky and weather work from expedition 1 on.
// Run: NODE_PATH=/home/user/sbwork/node_modules node tools/sx-test.js
'use strict';
const path = require('path');
const src = path.resolve(__dirname, '..');
const SB = require(path.join(src, 'core.js'));
['sky.js', 'weather.js', 'cards.js', 'battle.js', 'ai.js', 'expedition.js'].forEach(f => require(path.join(src, f)));
const U = SB.util, S = SB.sky, BT = SB.battle, E = SB.expedition, C = SB.cards;
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (info != null && info !== '' ? '  | ' + info : ''));
}
const KINDS = SB.weather.KINDS.map(k => k.id);
const EL = ['fire', 'earth', 'air', 'water'];
const ALL = Object.values(C.ALL);
const byEl = {};
ALL.forEach(d => { if (d.kind === 'creature' && d.tier === 1 && !byEl[d.element] && d.traits.indexOf('moonlit') < 0) byEl[d.element] = d.id; });
const moonCard = ALL.find(d => d.kind === 'creature' && d.element === 'moon');
const moonlitCard = ALL.find(d => d.kind === 'creature' && d.element !== 'moon' && d.traits.indexOf('moonlit') >= 0) || moonCard;
const deckOf = ids => ids.map((c, i) => ({ uid: 'x' + i, cardId: c }));

// dates that cover the base flags and every event kind in 2027
const dates = [];
for (let i = 0; i < 365; i += 3) dates.push(U.addDays('2027-01-01', i));
S._yearEvents(2027).forEach(e => { if (dates.indexOf(e.start) < 0) dates.push(e.start); });
dates.push('2026-12-26');

// 1. explainer numbers = the numbers battle.js applies (power, cost, opening hand), both sides, gentle or not
let powOk = true, costOk = true, drawOk = true, foeOk = true, cases = 0, firstBad = '';
const powerFromLines = (lines, el, moonlit, side, mode, gentle) => {
  let n = 0;
  lines.forEach(l => {
    if (gentle && side === 'e') return;
    if (l.power[el]) n += l.power[el];
    else if (moonlit && l.moonlit && el !== 'moon') n += l.moonlit;
    if (side === 'e' && mode === 'wild' && l.foePower) n += l.foePower;
  });
  return n;
};
for (const key of dates) {
  const sky = S.day(key);
  for (const weather of KINDS) for (const gentle of [false, true]) for (const mode of ['wild', 'rival']) {
    cases++;
    const fx = BT.effectsFor(mode, sky, weather, gentle);
    const lines = BT.explain(fx, { sky, mode });
    const cfg = { mode, seed: 7, sky, weather, gentle, player: { deck: deckOf(EL.map(e => byEl[e]).concat([moonCard.id, moonlitCard.id]).concat(Array(14).fill('skyfallshard'))) },
      foe: mode === 'wild' ? { wild: [C.makeInstance(byEl.fire, null, 'sun', { uid: 'w0' })] } : { deck: deckOf(Array(20).fill(byEl.water)) } };
    const s = BT.create(cfg);
    const test = (id, side) => {
      const d = C.get(id), u = BT._makeUnit(s, side, { uid: 't' + id, cardId: id }, -1);
      const want = d.power + powerFromLines(lines, d.element, d.traits.indexOf('moonlit') >= 0, side, mode, gentle);
      return { ok: u.power === want, got: u.power, want };
    };
    EL.map(e => byEl[e]).concat([moonCard.id, moonlitCard.id]).forEach(id => {
      const r = test(id, 'p');
      if (!r.ok) { powOk = false; if (!firstBad) firstBad = key + ' ' + weather + ' ' + mode + ' ' + gentle + ' ' + id + ' got ' + r.got + ' want ' + r.want; }
      const r2 = test(id, 'e');
      if (!r2.ok) { foeOk = false; if (!firstBad) firstBad = 'foe ' + key + ' ' + weather + ' ' + mode + ' ' + gentle + ' ' + id + ' got ' + r2.got + ' want ' + r2.want; }
      const d = C.get(id);
      let c = d.cost; lines.forEach(l => { if (l.cost[d.element]) c += l.cost[d.element]; });
      if (BT.costOf(s, id) !== Math.max(1, c)) { costOk = false; if (!firstBad) firstBad = 'cost ' + key + ' ' + id; }
    });
    BT.startTurn(s);
    let draw = 0; lines.forEach(l => { draw += l.draw; });
    if (s.p.hand.length !== Math.min(BT.HAND_MAX, BT.OPENING + draw + 1)) { drawOk = false; if (!firstBad) firstBad = 'hand ' + key + ' ' + weather + ' ' + s.p.hand.length + ' vs ' + draw; }
  }
}
check('explainer power = applied power (player side), ' + cases + ' sky/weather/mode cases', powOk, firstBad);
check('explainer power = applied power (foe side; gentle = no sky boosts for foes)', foeOk);
check('explainer cost = applied Starlight cost', costOk);
check('explainer opening hand = cards actually drawn on turn 1', drawOk);

// 2. every weather does something, Mild included
const sky0 = S.day('2027-05-05');
const wxLines = KINDS.map(k => ({ k, l: BT.explain(BT.effectsFor('wild', sky0, k), { sky: sky0, mode: 'wild' }).filter(x => x.kind === 'weather') }));
check('every weather kind has a fight effect (' + KINDS.join(', ') + ')', wxLines.every(x => x.l.length === 1), wxLines.filter(x => !x.l.length).map(x => x.k).join(','));
const mild = wxLines.find(x => x.k === 'mild').l[0];
check('Mild (calm) weather: opening hand +1 card', mild && mild.draw === 1 && /opening hand \+1 card/.test(mild.text), mild && mild.text);
const sm = BT.create({ mode: 'wild', seed: 3, sky: sky0, weather: 'mild', player: { deck: deckOf(Array(20).fill(byEl.fire)) }, foe: { wild: [C.makeInstance(byEl.earth, null, 'sun', { uid: 'w' })] } });
BT.startTurn(sm);
check('Mild: you open with 5 cards and draw 1 (6 in hand on turn 1)', sm.p.hand.length === 6 && sm.banners.some(b => /^Calm weather/.test(b)), sm.p.hand.length + ' / ' + sm.banners.join(' / '));
const rn = BT.create({ mode: 'wild', seed: 3, sky: S.day('2027-05-12'), weather: 'rain', player: { deck: deckOf(Array(20).fill(byEl.water)) }, foe: { wild: [C.makeInstance(byEl.water, null, 'sun', { uid: 'w' })] } });
check('Rain: water creatures +1 power for both sides', BT._makeUnit(rn, 'p', { uid: 'a', cardId: byEl.water }, -1).power === C.get(byEl.water).power + 1 && rn.e.lanes.find(Boolean).power === C.get(byEl.water).power + 1);

// 3. expedition 1: sky and weather on, gentle
let exOk = true;
for (let i = 0; i < 60; i++) {
  const key = U.addDays('2027-01-01', i * 6);
  const ex = E.create({ dateKey: key, daily: true, skyDay: S.day(key), weather: KINDS[i % KINDS.length], expeditionIndex: 1, firstRun: true });
  const nd = E.enter(ex, 0);
  const cfg = E.battleConfig(ex, nd, { leader: 'vivi', deck: deckOf(C.STARTER_CREATURES.concat(C.STARTER_TACTICS)) });
  if (!ex.skyOn || !cfg.sky || cfg.sky.date !== key || cfg.weather !== KINDS[i % KINDS.length] || !cfg.gentle) exOk = false;
  const s = BT.create(cfg);
  if (!s.banners.length) exOk = false;
}
check('expedition 1: every fight gets the sky, the weather and at least one effect banner', exOk);
const ex2 = E.create({ dateKey: '2027-03-20', daily: true, skyDay: S.day('2027-03-20'), weather: 'rain', expeditionIndex: 2 });
check('expedition 2+: not gentle', !E.battleConfig(ex2, E.enter(ex2, 0), { deck: [] }).gentle);
const gfx = BT.effectsFor('wild', S.day('2027-03-20'), 'rain', true);
check('gentle: foes get no sky power, the player keeps it', BT.powerParts(gfx, 'wild', 'e', 'fire', false).length === 0 && BT.powerParts(gfx, 'wild', 'p', 'fire', false).length === 1 && BT.powerParts(gfx, 'wild', 'p', 'water', false).length === 1);

// 4. the result line counts the damage the sky really added
const key4 = '2027-05-05', sky4 = S.day(key4);
const fight = (cfg) => { const s = BT.create(cfg); let g = 0; while (!s.over && g++ < 12) { BT.startTurn(s); if (s.over) break; BT.autoPlay(s, 'p'); BT.clash(s); } return s; };
const s4 = fight({ mode: 'rival', seed: 11, sky: sky4, weather: 'rain', player: { deck: deckOf(Array(20).fill(byEl.water)) }, foe: { deck: deckOf(Array(20).fill(byEl.earth)) } });
const sum4 = BT.summary(s4).sky;
const by4 = sum4.youBy.reduce((a, x) => a + x.dmg, 0);
check('fight summary: sky damage by cause adds up, and Rain is named', sum4.you > 0 && by4 === sum4.you && sum4.youBy.some(x => x.name === 'Rain'), JSON.stringify(sum4.youBy));
const txt = BT.skyResult(sum4, 'rival');
check('result line: "Sky helped you: +N damage (Rain N...)"', txt[0].indexOf('Sky helped you: +' + sum4.you + ' damage (Rain') === 0, txt[0]);
// a no-sky-power control: the same fight with weather that boosts no card in either deck
const s5 = fight({ mode: 'rival', seed: 11, sky: null, weather: 'heat', player: { deck: deckOf(Array(20).fill(byEl.water)) }, foe: { deck: deckOf(Array(20).fill(byEl.earth)) } });
check('fight summary: no boosted cards = 0 sky damage', BT.summary(s5).sky.you === 0 && BT.summary(s5).sky.foe === 0);
// Starlight saved by the Moon's discount
const disc = sky4.discountElement;
const s6 = fight({ mode: 'rival', seed: 5, sky: sky4, weather: 'fog', player: { deck: deckOf(Array(20).fill(C.STARTER_CREATURES.map(c => C.get(c)).find(d => d.element === disc && d.cost > 1) ? C.STARTER_CREATURES.find(c => C.get(c).element === disc && C.get(c).cost > 1) : (ALL.find(d => d.kind === 'creature' && d.element === disc && d.cost > 1) || {}).id)) }, foe: { deck: deckOf(Array(20).fill(byEl.fire)) } });
check('fight summary: Starlight saved by the Moon\u2019s stars is counted', BT.summary(s6).sky.saved > 0, 'saved ' + BT.summary(s6).sky.saved + ' (' + disc + ')');
// simulations (ai clones) never write the log
const cl = BT.clone(s4);
check('clones (ai, preview) carry no sky log', cl.skyLog === null && s4.skyLog !== null);

// 5. trip lines match the expedition numbers
const nm = S._yearEvents(2027).find(e => e.kind === 'newmoon');
if (nm) {
  const b = E.skyBrief(S.day(nm.start), 'mild', {});
  const gl = b.trip.find(l => l.id === 'glass');
  const fx = E.skyFx(S.day(nm.start), true);
  const exN = E.create({ dateKey: nm.start, daily: true, skyDay: S.day(nm.start), weather: 'mild', expeditionIndex: 3 });
  const n0 = exN.steps[0][0]; E.enter(exN, 0);
  const pay = E.finishNode(exN, n0, { result: 'win', hpLeft: 0, bound: [] }).skyglass;
  check('trip line: new Moon Skyglass multiplier = what a wild win pays', gl && gl.text.indexOf('x' + fx.skyglassMult) >= 0 && pay === Math.round(E.REWARD.wild * fx.skyglassMult), gl && gl.text + ' | pays ' + pay);
}
let roamOk = true;
dates.slice(0, 40).forEach(k => KINDS.forEach(w => {
  const b = E.skyBrief(S.day(k), w, {});
  const r = b.trip.find(l => l.id === 'roam'), od = E.roamOdds(S.day(k), w);
  ['fire', 'earth', 'air', 'water'].forEach(el => { const l = SB.LINEAGE_BY_ELEMENT[el]; if (Math.abs((r.odds[el] || 0) - (od[l] || 0)) > 1e-9) roamOk = false; });
}));
check('trip line: roaming shares = roamOdds', roamOk);
const op = E.skyBrief(S.day('2027-12-05'), 'mild', {});
const hl = op.trip.find(l => l.id === 'heal');
const exO = E.create({ dateKey: '2027-12-05', daily: true, skyDay: S.day('2027-12-05'), weather: 'mild', expeditionIndex: 3 });
const shr = [].concat(...exO.steps).find(n => n.type === 'shrine');
check('trip line: Ophiuchus heals = shrine option', hl && shr && hl.text.indexOf('shrines heal ' + E.shrineOptions(exO, shr)[0].amount) >= 0, hl && hl.text);

// 6. catch lines: Season-true / Star-true agree with makeInstance
let trueOk = true;
dates.slice(0, 60).forEach(k => {
  const sk = S.day(k), b = E.skyBrief(sk, 'mild', { body: 'moon' });
  ['aries', 'taurus', 'gemini', 'cancer'].forEach(l => {
    const t1 = ALL.find(d => d.kind === 'creature' && d.lineage === l && d.tier === 1);
    const inst = C.makeInstance(t1.id, sk, 'moon', { uid: 'q' });
    const line = b.catch.find(x => x.id === 'true-' + l);
    const said = !!line, is = inst.seasonTrue || inst.starTrue;
    if (said !== is) trueOk = false;
    if (line && inst.starTrue && !/Star-true/.test(line.text)) trueOk = false;
    if (line && inst.seasonTrue && !/Season-true/.test(line.text)) trueOk = false;
  });
});
check('catch lines: Season-true / Star-true lines = what a catch today carries', trueOk);

// 7. every line is plain text with no undefined/NaN
let plain = true;
dates.forEach(k => KINDS.forEach(w => { const b = E.skyBrief(S.day(k), w, { gentle: w === 'rain' }); ['fight', 'trip', 'catch', 'other'].forEach(sec => b[sec].forEach(l => { if (!l.text || /undefined|NaN|null/.test(l.text)) { plain = false; console.log('  bad line', k, w, l.text); } })); }));
check('every explainer line is filled (no undefined / NaN)', plain);

// 8. cardSky (hand badges) = the unit's applied boost
const s8 = BT.create({ mode: 'wild', seed: 2, sky: S.day('2027-03-20'), weather: 'rain', player: { deck: deckOf(Array(20).fill(byEl.fire)) }, foe: { wild: [C.makeInstance(byEl.earth, null, 'sun', { uid: 'w' })] } });
let csOk = true;
EL.forEach(e => { const id = byEl[e], cs = BT.cardSky(s8, id, 'p'), d = C.get(id); if (BT._makeUnit(s8, 'p', { uid: 'k', cardId: id }, -1).power !== d.power + cs.power || BT.costOf(s8, id) !== d.cost + cs.cost) csOk = false; if ((cs.power || cs.cost) && !cs.reasons.length) csOk = false; });
check('card badges (cardSky) = applied power and cost, with reasons', csOk, JSON.stringify(BT.cardSky(s8, byEl.fire, 'p')));

console.log('-'.repeat(60));
console.log(pass + ' / ' + (pass + fail) + ' passed');
if (fail) process.exitCode = 1;
