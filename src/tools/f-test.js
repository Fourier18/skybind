// Agent F tests: the sky event engine (sky.js), event effects in battle (battle.js) and the expedition
// (expedition.js), sky marks (cards.js), and timings. Run:
//   cd /mnt/project-files/skybind/src && NODE_PATH=/home/user/sbwork/node_modules node tools/f-test.js [--list]
// Event dates use the device's local date; the test runs in UTC.
'use strict';
process.env.TZ = 'UTC';
const path = require('path');
const src = path.join(__dirname, '..');
const SB = require(path.join(src, 'core.js'));
['sky.js', 'weather.js', 'cards.js', 'battle.js', 'ai.js', 'expedition.js'].forEach(f => require(path.join(src, f)));
const U = SB.util, S = SB.sky, C = SB.cards, BT = SB.battle, E = SB.expedition;
const LIST = process.argv.includes('--list');

const rows = [];
function check(name, ok, detail) { rows.push({ name, ok: !!ok, detail: detail == null ? '' : String(detail) }); }
const hr = () => process.hrtime.bigint();
const msSince = t => Number(hr() - t) / 1e6;
const dd = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);

// ---------- warm-up (the first call builds 5 months of events and JITs the library) ----------
let t = hr();
S.day('2026-12-26');
const coldFirst = msSince(t);

// ---------- 1. the 2027 calendar ----------
const ev27 = S._yearEvents(2027);
const kinds = {};
ev27.forEach(e => { kinds[e.kind] = (kinds[e.kind] || 0) + 1; });
const fields = ev27.every(e => e.id && e.kind && e.name && e.text && e.start && e.end && e.peak && e.start <= e.end && e.effects && typeof e.rank === 'number');
const ids = new Set(ev27.map(e => e.id));
check('2027: every event has id, kind, name, text, start <= end, peak, effects; ids unique', fields && ids.size === ev27.length, ev27.length + ' events ' + JSON.stringify(kinds));
check('2027: text is one plain line (no advice words, no newline, under 220 chars)', ev27.every(e => !/\n/.test(e.text) && e.text.length < 220 && !/\b(should|you must|try to|best to|don't miss)\b/i.test(e.text)),
  ev27.reduce((m, e) => Math.max(m, e.text.length), 0) + ' chars max');
const byKind = k => ev27.filter(e => e.kind === k);
// eclipses
const ecl = byKind('eclipse').map(e => e.start + ' ' + e.eclipse + ' ' + e.subtype);
check('2027 eclipses: 6 Feb annular solar, 20 Feb lunar, 18 Jul lunar, 2 Aug total solar, 17 Aug lunar',
  JSON.stringify(byKind('eclipse').map(e => e.start)) === JSON.stringify(['2027-02-06', '2027-02-20', '2027-07-18', '2027-08-02', '2027-08-17']) &&
  ecl[0].endsWith('solar annular') && ecl[3].endsWith('solar total') && ecl[1].includes('lunar'), ecl.join(', '));
// equinoxes and solstices: 20 Mar, 21 Jun, 23 Sep, 22 Dec 2027 (UTC), festivals 3 days, element of the sign entered
const fest = byKind('festival');
const festWant = [['2027-03-20', 'fire'], ['2027-06-21', 'water'], ['2027-09-23', 'air'], ['2027-12-22', 'earth']];
check('2027 equinoxes and solstices: 20 Mar, 21 Jun, 23 Sep, 22 Dec; 3-day festivals; fire, water, air, earth',
  fest.length === 4 && fest.every((f, i) => f.peakKey === festWant[i][0] && f.element === festWant[i][1] && dd(f.end, f.start) === 2),
  fest.map(f => f.peakKey + ' ' + f.element + ' (' + f.start.slice(5) + '..' + f.end.slice(5) + ')').join(', '));
// supermoons
const sup = byKind('supermoon');
check('2027 supermoons (Moon under 360,000 km at the phase): full 22 Jan; super new moons 4 Jul and 2 Aug; 3 days each',
  JSON.stringify(sup.map(s => s.peakKey + ' ' + s.phase)) === JSON.stringify(['2027-01-22 full', '2027-07-04 new', '2027-08-02 new']) &&
  sup.every(s => s.detail.km < 360000 && dd(s.end, s.start) >= 2 && s.detail.perigeeKm), sup.map(s => s.peakKey + ' ' + s.phase + ' ' + s.detail.km + ' km (perigee ' + s.detail.perigeeKm + ' km, ' + s.detail.perigeeHours + ' h)').join('; '));
const fullN = byKind('fullmoon'), newN = byKind('newmoon');
check('2027: 12 full moons and 13 new moons, Harvest Moon in September, no Blue Moon', fullN.length === 12 && newN.length === 13 &&
  fullN.some(f => f.moonName === 'Harvest Moon' && f.peakKey.slice(5, 7) === '09') && !byKind('bluemoon').length, fullN.map(f => f.peakKey.slice(5) + ' ' + f.moonName).join(', '));
const blue = S._yearEvents(2028).filter(e => e.kind === 'bluemoon');
check('Blue Moon: 31 Dec 2028 (second full moon of December 2028)', blue.length === 1 && blue[0].peakKey === '2028-12-31', blue.map(b => b.peakKey).join(','));
// meteor showers
const met = byKind('meteor');
const per = met.find(m => m.shower === 'perseids'), qua = met.find(m => m.shower === 'quadrantids'), gem = met.find(m => m.shower === 'geminids');
check('2027: 7 meteor showers; Perseids peak 12-13 Aug; Quadrantids 3-4 Jan; Geminids 13-15 Dec; Moon lit at peak noted',
  met.length === 7 && per && ['2027-08-12', '2027-08-13'].includes(per.peakKey) && ['2027-01-03', '2027-01-04'].includes(qua.peakKey) && ['2027-12-13', '2027-12-14', '2027-12-15'].includes(gem.peakKey) &&
  met.every(m => typeof m.moonLit === 'number' && m.active && m.start >= m.active.start && m.end <= m.active.end),
  met.map(m => m.name.replace(' meteor shower', '') + ' ' + m.peak.slice(5, 16) + ' lit ' + Math.round(m.moonLit * 100) + '%').join('; '));
// stations
const st = byKind('station');
const stDays = b => st.filter(s => s.body === b).map(s => s.start.slice(5) + (s.retro ? 'R' : 'D'));
const flagDays = b => { const out = []; for (let k = '2027-01-01'; k <= '2027-12-31'; k = U.addDays(k, 1)) { const r = S.day(k).planets.find(p => p.id === b).retro, r0 = S.day(U.addDays(k, -1)).planets.find(p => p.id === b).retro; if (r !== r0) out.push(k.slice(5) + (r ? 'R' : 'D')); } return out; };
const stOk = ['mercury', 'venus', 'mars', 'jupiter', 'saturn'].every(b => JSON.stringify(stDays(b)) === JSON.stringify(flagDays(b)));
check('2027 stations match the SkyDay retro flags for all 5 planets (Mercury 6, Mars 2, Jupiter 1, Saturn 2, Venus 0)', stOk && stDays('mercury').length === 6 && stDays('mars').length === 2,
  ['mercury', 'venus', 'mars', 'jupiter', 'saturn'].map(b => b + ' ' + stDays(b).join(' ')).join('; '));
// conjunctions
const cj = byKind('conjunction'), mc = byKind('moonConjunction');
check('2027 conjunctions: planet pairs under 2 deg and the Moon under 3 deg of Venus, Mars, Jupiter or Saturn', cj.length >= 3 && cj.every(c => c.sep < 2) && mc.length >= 6 && mc.every(c => c.sep < 3 && c.bodies[0] === 'moon' && c.bodies[1] !== 'mercury'),
  cj.map(c => c.name + ' ' + c.peakKey.slice(5) + ' ' + c.sep + '\u00b0').join('; ') + ' | Moon: ' + mc.length);
const oph = byKind('ophiuchus');
check('2027 Ophiuchus season 30 Nov .. 18 Dec (the Sun among the Serpent Bearer\u2019s stars)', oph.length === 1 && oph[0].start === '2027-11-30' && oph[0].end === '2027-12-18', oph.map(o => o.start + '..' + o.end).join());

// ---------- 2. SkyDay.events, upcoming, reading ----------
const perDay = S.day('2027-08-12');
check('SkyDay.events: 12 Aug 2027 holds the Perseids (and the Mercury-Venus conjunction)', perDay.events.some(e => e.id === 'meteor-2027-perseids') && perDay.events.some(e => e.kind === 'conjunction'), perDay.events.map(e => e.id).join(', '));
check('SkyDay.events empty on a quiet day (26 Dec 2026)', S.day('2026-12-26').events.length === 0, JSON.stringify(S.day('2026-12-26').events.map(e => e.id)));
const up = S.upcoming('2027-08-11', 90);
check('upcoming(11 Aug 2027, 90): date order, ongoing first flagged, includes the 17 Aug eclipse and the Sep festival', up.length > 10 &&
  up.every((e, i) => !i || up[i - 1].start <= e.start) && up[0].ongoing && up.some(e => e.id === 'eclipse-2027-08-17-lunar') && up.some(e => e.id === 'equinox-2027-september') && up.every(e => e.end >= '2027-08-11' && e.start <= '2027-11-09'),
  up.slice(0, 8).map(e => e.start.slice(5) + (e.ongoing ? '*' : '') + ' ' + e.name).join(' | '));
check('upcoming default 90 days, majorOnly filter', S.upcoming('2027-08-11').length === up.length && S.upcoming('2027-08-11', 90, { majorOnly: true }).every(e => e.major));
check('reading mentions the biggest event of the day', /Perseids/.test(S.reading(S.day('2027-08-12'))) && /Festival of the Ram/.test(S.reading(S.day('2027-03-20'))) &&
  /perigee/.test(S.reading(S.day('2027-01-22'))) && /solar eclipse/.test(S.reading(S.day('2027-08-02'))) && /Serpent Bearer/.test(S.reading(S.day('2027-12-05'))),
  S.reading(S.day('2027-08-12')));

// ---------- 3. effects ----------
const fxOf = k => S.effects(S.day(k));
const fxFest = fxOf('2027-03-20'), fxPer = fxOf('2027-08-12'), fxSup = fxOf('2027-01-22'), fxNew = fxOf('2027-07-04'), fxEcl = fxOf('2027-02-06');
const fxMerc = fxOf('2027-02-10'), fxMars = fxOf('2027-01-11'), fxCj = fxOf('2027-08-25'), fxOph = fxOf('2027-12-05'), fxSep = fxOf('2027-09-23');
check('effects: festival = element +1 power, open with 5, festivalElement, mark equinox', fxFest.powerByElement.fire === 1 && fxFest.drawBonusTurn1 === 1 && fxFest.festivalElement === 'fire' && fxFest.mark === 'equinox', JSON.stringify(fxFest.powerByElement));
check('effects: September (air) festival brings Voltjay', fxSep.spawn.voltjay > 0 && fxSep.powerByElement.air === 1, JSON.stringify(fxSep.spawn));
check('effects: meteor = Skyfall +1, a shooting-star node, mark meteor', fxPer.strikeBonus === 1 && fxPer.nodes.some(n => n.kind === 'starfall' && n.skyglass >= 60) && fxPer.markKinds.includes('meteor'), JSON.stringify(fxPer.nodes));
check('effects: supermoon = full moon doubled (level 2, rare x3, Lunahare 10%) + a Lunahare node', fxSup.full === 2 && fxSup.rareMult === 3 && fxSup.spawn.lunahare === 0.1 && fxSup.nodes.some(n => n.kind === 'lunahare') && fxSup.mark === 'supermoon', JSON.stringify({ full: fxSup.full, rare: fxSup.rareMult, sp: fxSup.spawn }));
check('effects: super new moon = Darkmoon +1 guard, Skyglass x4, a tier 2 elder node', fxNew.newMoon === 2 && fxNew.darkmoonGuard === 1 && fxNew.skyglassMult === 4 && fxNew.nodes.some(n => n.kind === 'darkelder'), JSON.stringify({ nm: fxNew.newMoon, g: fxNew.skyglassMult }));
check('effects: eclipse = Drift merges half, Skyglass x1.5 (x3 with the new moon), mark eclipse', fxEcl.driftMergeMult === 0.5 && fxEcl.skyglassMult === 3 && fxEcl.mark === 'eclipse', JSON.stringify({ d: fxEcl.driftMergeMult, g: fxEcl.skyglassMult }));
check('effects: Mercury station = level 2; Mars station = level 2', fxMerc.mercury === 2 && fxMars.mars === 2 && fxMerc.banners.some(b => /turns 3 and 5/.test(b)));
check('effects: Venus-Jupiter conjunction = earth and fire +1, mark conjunction', fxCj.powerByElement.earth === 1 && fxCj.powerByElement.fire === 1 && fxCj.mark === 'conjunction', JSON.stringify(fxCj.powerByElement));
check('effects: Ophiuchus season = shrine +4, win heal 2, mark ophiuchus', fxOph.shrineHeal === 4 && fxOph.winHeal === 2 && fxOph.mark === 'ophiuchus');
check('effects(null) and baseOnly are safe', S.effects(null).rareMult === 1 && S.effects(S.day('2027-08-12'), { baseOnly: true }).strikeBonus === 0);
// forced flags follow into events and effects
S.setTest({ forceFull: true });
const ff = S.day('2026-12-26');
S.setTest({ forceFull: false, forceNew: true });
const fn = S.day('2027-01-22');
S.setTest({ forceFull: false, forceNew: false });
check('test settings: forced full adds a full-moon event; forced new removes the supermoon full effects', ff.events.some(e => e.kind === 'fullmoon') && S.effects(ff).full === 1 &&
  !fn.events.some(e => e.kind === 'fullmoon' || (e.kind === 'supermoon' && e.phase === 'full')) && S.effects(fn).newMoon === 1 && S.effects(fn).full === 0);

// ---------- 4. effects applied in battle ----------
const loan = () => C.STARTER_CREATURES.map((c, i) => C.makeInstance(c, null, 'sun', { uid: 'L' + i, loaner: true, date: '2027-01-01' })).concat(C.STARTER_TACTICS.map((c, i) => ({ uid: 'T' + i, cardId: c })));
const own = ids => ids.map((c, i) => C.makeInstance(c, null, 'sun', { uid: 'O' + i, date: '2027-01-01' }));
function rival(dateKey, deck, extra) {
  return BT.create(Object.assign({ mode: 'rival', seed: 5, sky: S.day(dateKey), weather: null, player: { leader: 'vivi', hp: 20, deck: deck || loan() }, foe: { leader: 'nyx', deck: C.STARTER_CREATURES.concat(C.STARTER_TACTICS), level: 'rival' } }, extra || {}));
}
function wild(dateKey, foes, deck) {
  const sky = dateKey ? S.day(dateKey) : null;
  return BT.create({ mode: 'wild', seed: 9, sky, weather: null, player: { leader: 'vivi', hp: 20, deck: deck || loan() }, foe: { wild: foes.map((id, l) => [typeof id === 'string' ? C.makeInstance(id, sky, 'moon', { uid: 'W' + l }) : id, l]), level: 'wild' }, binds: 3 });
}
// festival of the Ram: fire +1 power, both sides open with 5 (+1 draw on turn 1 = 6)
let s1 = rival('2027-03-20', own(Array(12).fill('ramspark')).concat(C.STARTER_TACTICS.map((c, i) => ({ uid: 'T' + i, cardId: c }))));
BT.startTurn(s1);
const hand1 = s1.p.hand.length;
const ramU = BT._makeUnit(s1, 'p', { uid: 'r', cardId: 'ramspark' }, s1.turn);
const bullU = BT._makeUnit(s1, 'p', { uid: 'b', cardId: 'bullmoss' }, s1.turn);
check('battle: festival fire +1 power (Ramspark 3+1, +2 Charge on landing = 6; Bullmoss 3), opening hand 5 + 1 draw', hand1 === 6 && ramU.power === 6 && bullU.power === 3 && s1.banners.some(b => /Festival of the Ram/.test(b)), 'hand ' + hand1 + ', power ' + ramU.power + ', banners: ' + s1.banners.join(' / '));
// meteor peak: Skyfall Shard deals 4
let s2 = wild('2027-08-12', ['bullgrove']);
BT.startTurn(s2);
s2.p.hand.push({ uid: 'shard', cardId: 'skyfallshard', cost: 2 }); s2.starlight = 6;
BT.queue(s2, { uid: 'shard', target: { side: 'e', lane: 0 } });
const g0 = s2.e.lanes[0].guard;
const ev2 = BT.clash(s2);
const shardHit = ev2.find(e => e.t === 'hit' && e.from && e.from.cardId === 'skyfallshard');
check('battle: meteor peak Skyfall Shard deals 4 (Bulwark takes 1: 3 through)', shardHit && shardHit.amount === 3 && g0 === 6 + 1 && s2.banners.some(b => /Perseids/.test(b)), 'hit ' + (shardHit && shardHit.amount) + ', wild guard ' + g0 + ' (marked +1)');
// Mars station: Skyfall Shard (Mars version) +3 +2 guard
let s3 = rival('2027-01-11');
BT.startTurn(s3);
s3.p.lanes[1] = BT._makeUnit(s3, 'p', { uid: 'u1', cardId: 'bullmoss' }, 0);
s3.p.hand.push({ uid: 'shard', cardId: 'skyfallshard', cost: 2 }); s3.starlight = 6;
const q3 = BT.queue(s3, { uid: 'shard', target: { side: 'p', lane: 1 } });
const ev3 = BT.clash(s3);
const gEv = ev3.find(e => e.t === 'guard' && e.side === 'p' && e.lane === 1);
check('battle: Mars station day Strikes defend +2 stronger (Skyfall Shard +5 guard)', q3.ok && gEv && gEv.amount === 5 && s3.banners.some(b => /Mars stands still/.test(b)), gEv && gEv.amount);
// Mercury station: bottom draws on turns 3 and 5
let s4 = rival('2027-02-10');
const mercDraws = [];
s4.p.hp = s4.p.maxHp = 99;   // survive to turn 5 whatever happens
for (let i = 0; i < 5 && !s4.over; i++) { const ev = BT.startTurn(s4); ev.filter(e => e.t === 'draw' && e.side === 'p' && e.fromBottom).forEach(() => mercDraws.push(s4.turn)); if (!s4.over) { BT.autoPlay(s4, 'p'); BT.clash(s4); } }
check('battle: Mercury station day bottom draws on turns 3 and 5', JSON.stringify(mercDraws) === '[3,5]', JSON.stringify(mercDraws));
// supermoon: Lunahare +4
let s5 = wild('2027-01-22', ['lunahare']);
check('battle: supermoon Moon cards +4 (Lunahare 2+4 = 6)', s5.e.lanes[0].power === 6 && s5.banners.some(b => /Supermoon/.test(b)), s5.e.lanes[0].power);
// super new moon: Darkmoon +1 power +1 guard (+1 mark guard)
let s6 = wild('2027-07-04', ['ramspark']);
check('battle: super new moon Darkmoon form +1 power, +1 guard (and +1 guard for the supermoon mark)', s6.e.lanes[0].power === 4 && s6.e.lanes[0].guard === 3 + 1 + 1, s6.e.lanes[0].power + '/' + s6.e.lanes[0].guard);
// conjunction
let s7 = wild('2027-08-25', ['bullmoss', 'ramspark', 'twinwisp']);
check('battle: Venus-Jupiter conjunction earth and fire +1, air unchanged', s7.e.lanes[0].power === 4 && s7.e.lanes[1].power === 4 && s7.e.lanes[2].power === 3, s7.e.lanes.map(u => u.cardId + ' ' + u.power).join(', '));
// marked cards +1 guard; loaners never marked
const markedInst = C.makeInstance('shellmoon', S.day('2027-08-12'), 'moon', { uid: 'mk' });
let s8 = wild(null, ['ramspark'], [markedInst].concat(own(Array(11).fill('bullmoss'))));
BT.startTurn(s8);
const mh = s8.p.hand.find(h => h.uid === 'mk') || (s8.p.hand.unshift(Object.assign({ cost: 1 }, { uid: 'mk', cardId: 'shellmoon', marks: markedInst.marks, markKinds: markedInst.markKinds })), s8.p.hand[0]);
s8.starlight = 6;
BT.queue(s8, { uid: mh.uid, lane: 0 }); BT.clash(s8);
const mu = s8.p.lanes[0];
check('battle: a marked creature gets +1 guard (Shellmoon 3+1 max guard)', mu && mu.maxGuard === 4 && mu.marked, mu && (mu.guard + '/' + mu.maxGuard));
check('battle: no sky (tutorial / expedition 1) = no event effects', wild(null, ['ramspark']).banners.length === 0 && wild(null, ['ramspark']).e.lanes[0].guard === 3);
// determinism: a JSON round trip replays the same
const sA = rival('2027-03-20'), sB = JSON.parse(JSON.stringify(sA));
let same = true;
for (let i = 0; i < 8 && !sA.over; i++) {
  const a = BT.startTurn(sA), b = BT.startTurn(sB); BT.autoPlay(sA, 'p'); BT.autoPlay(sB, 'p');
  const c = BT.clash(sA), d = BT.clash(sB);
  if (JSON.stringify(a.concat(c)) !== JSON.stringify(b.concat(d))) same = false;
}
check('battle with event effects stays plain JSON and deterministic', same && JSON.stringify(sA) === JSON.stringify(sB));

// ---------- 5. effects applied in the expedition ----------
const deck = loan();
const ex = o => E.create(Object.assign({ daily: true, weather: 'mild', expeditionIndex: 3 }, o));
const nodesOf = x => [].concat(...x.steps);
const exPer = ex({ dateKey: '2027-08-12', skyDay: S.day('2027-08-12') });
const star = nodesOf(exPer).find(n => n.bonus && n.bonus.kind === 'starfall');
let starPay = null;
if (star) {
  // walk a path to it
  const path = []; let cur = star;
  for (let st2 = star.step - 1; st2 >= 0; st2--) { const prev = exPer.steps[st2].find(n => n.links.includes(cur.index)); path.unshift(prev); cur = prev; }
  path.forEach(n => { E.enter(exPer, n.index); E.finishNode(exPer, n, n.type === 'shrine' ? 'skyglass' : { result: 'win', hpLeft: 18, bound: [] }); });
  E.enter(exPer, star.index);
  starPay = E.finishNode(exPer, star, { result: 'win', hpLeft: 18, bound: [] });
}
check('expedition: meteor day has a shooting-star node that pays its bonus on a win', star && star.step >= 1 && starPay && starPay.events.some(e => e.reason === 'starfall' && e.amount === star.bonus.skyglass),
  star ? star.id + ' ' + star.bonus.text + ' -> ' + JSON.stringify(starPay && starPay.events.filter(e => e.t === 'skyglass')) : 'none');
const exSup = ex({ dateKey: '2027-01-22', skyDay: S.day('2027-01-22') });
const lunaNode = nodesOf(exSup).find(n => n.bonus && n.bonus.kind === 'lunahare');
const lunaCfg = lunaNode && E.battleConfig(exSup, lunaNode, { leader: 'vivi', deck });
check('expedition: supermoon guarantees a Lunahare on one node', lunaCfg && lunaCfg.foe.wild[0].cardId === 'lunahare', lunaNode && lunaNode.id);
const exMc = ex({ dateKey: '2027-12-29', skyDay: S.day('2027-12-29') });
const t2Node = nodesOf(exMc).find(n => n.bonus && n.bonus.kind === 'tier2');
const t2Cfg = t2Node && E.battleConfig(exMc, t2Node, { leader: 'vivi', deck });
check('expedition: Moon-Mars conjunction guarantees a tier 2 fire wild (Ramblaze)', t2Cfg && t2Cfg.foe.wild[0].cardId === 'ramblaze', t2Node && t2Node.bonus.text);
const exDk = ex({ dateKey: '2027-07-04', skyDay: S.day('2027-07-04') });
const dkNode = nodesOf(exDk).find(n => n.bonus && n.bonus.kind === 'darkelder');
const dkCfg = dkNode && E.battleConfig(exDk, dkNode, { leader: 'vivi', deck });
check('expedition: super new moon guarantees a tier 2 Darkmoon elder', dkCfg && C.get(dkCfg.foe.wild[0].cardId).tier === 2);
// Skyglass multiplier on a super new moon wild win: (20 x 4) + 2/hp
const w0 = exDk.steps[0][0]; E.enter(exDk, 0);
const pay0 = E.finishNode(exDk, w0, { result: 'win', hpLeft: 10, bound: [] });
check('expedition: super new moon wild win pays x4 (80 + 2 x 10 = 100)', pay0.skyglass === 100, pay0.skyglass);
// Ophiuchus: shrine 12, wins heal 2 (+3 wild-win heal)
const exO = ex({ dateKey: '2027-12-05', skyDay: S.day('2027-12-05') });
const shrineO = nodesOf(exO).find(n => n.type === 'shrine');
const o0 = exO.steps[0][0]; E.enter(exO, 0);
E.finishNode(exO, o0, { result: 'win', hpLeft: 10, bound: [] });
check('expedition: Ophiuchus season shrine heals 12; a wild win heals 3 + 2', E.shrineOptions(exO, shrineO)[0].amount === 12 && exO.hp === 15, 'hp ' + exO.hp + ', shrine ' + E.shrineOptions(exO, shrineO)[0].text);
// expedition 1: the sky is on from the first expedition (v0.2.0), event nodes included
const ex1 = E.create({ dateKey: '2027-08-12', daily: true, skyDay: S.day('2027-08-12'), weather: 'mild', expeditionIndex: 1, firstRun: true });
check('expedition 1 (sky on since v0.2.0): sky event nodes placed', ex1.skyOn === true && ex1.bonusNodes.length > 0 && nodesOf(ex1).some(n => n.bonus));
// festival roaming and air festival Voltjay
const oFest = E.roamOdds(S.day('2027-03-20'), 'mild'), oSep = E.roamOdds(S.day('2027-09-23'), 'mild');
check('roaming: festival lineage roams more (Aries on the Festival of the Ram); Voltjay in the Festival of the Scales', oFest.aries > 0.3 && oSep.storm > 0 && Math.abs(Object.values(oSep).reduce((a, b) => a + b, 0) - 1) < 1e-9, 'aries ' + oFest.aries.toFixed(2) + ', voltjay ' + oSep.storm);
// wild catches on an event day carry its mark
const perCfg = E.battleConfig(exPer, exPer.steps[0][0], { leader: 'vivi', deck });
check('expedition: wild creatures on the Perseids carry the meteor mark', perCfg.foe.wild.every(w => w.marks.includes('meteor-2027-perseids') && w.markKinds.includes('meteor')));

// ---------- 6. balance changes ----------
let early3 = 0, shrineEarly = 0, maps = 0, rivals = new Set();
for (let i = 0; i < 365; i++) {
  const key = U.addDays('2027-01-01', i), x = E.create({ dateKey: key, daily: true, weather: 'mild', expeditionIndex: 3 });
  maps++;
  if (x.steps.slice(1, 4).some(r => r.some(n => n.type === 'shrine'))) shrineEarly++;
  rivals.add(nodesOf(x).filter(n => n.type === 'rival').length);
  for (let st2 = 0; st2 < E.EARLY_STEPS; st2++) x.steps[st2].forEach(n => { if (n.type === 'wild') { const c = E.battleConfig(x, n, { leader: 'vivi', deck }); if (c.foe.wild.length > 2) early3++; } });
}
check('balance: no step 1-3 wild fight has 3 creatures; every daily map has a shrine on steps 2-4; 1-2 rivals', early3 === 0 && shrineEarly === maps && [...rivals].every(n => n >= 1 && n <= 2), early3 + ' / ' + shrineEarly + ' of ' + maps + ' / rivals ' + [...rivals].join(','));
const xr = E.create({ dateKey: '2027-05-01', daily: true, weather: 'mild', expeditionIndex: 3 });
const rnode = nodesOf(xr).find(n => n.type === 'rival');
xr.finished.push('x'); rnode.visited = true; xr.hp = 10;
const rr = E.finishNode(xr, rnode, { result: 'win', hpLeft: 10, bound: [] });
check('balance: a rival win heals 6', xr.hp === 16 && rr.events.some(e => e.t === 'heal' && e.amount === 6 && e.reason === 'rival'), xr.hp);
const xg = E.create({ dateKey: '2027-05-01', daily: true, weather: 'mild', expeditionIndex: 3 });
const gnode = xg.steps[5].find(n => n.type === 'wild'); xg.hp = 6;
const gr = gnode ? E.finishNode(xg, gnode, { result: 'win', hpLeft: 6, bound: [] }) : null;
const bossCfg = E.battleConfig(xg, xg.steps[6][0], { leader: 'vivi', deck });
check('balance: camp at the gate (last step before the boss) heals 12; the boss fight starts with the Finisher at 5', gr && xg.hp === 6 + 3 + 12 - 1 && gr.events.some(e => e.reason === 'gate') && bossCfg.player.finisher === 5,
  'hp ' + xg.hp + ' (6 + 3 wild + 12 gate, capped at 20), finisher ' + bossCfg.player.finisher);

// ---------- 7. marks through merges ----------
const a = C.makeInstance('ramblaze', S.day('2027-08-12'), 'moon', { uid: 'a' });          // Perseids + conjunction
const b = C.makeInstance('ramblaze', S.day('2027-01-22'), 'moon', { uid: 'b' });          // supermoon
const plain = C.makeInstance('ramblaze', S.day('2026-12-26'), 'moon', { uid: 'p' });
const m1 = C.merge(a, b), m2 = C.merge(plain, plain.uid === 'p' ? Object.assign({}, plain, { uid: 'p2' }) : plain);
check('marks: catches carry the event id and kind', a.marks.includes('meteor-2027-perseids') && a.markKinds.includes('meteor') && b.marks.includes('supermoon-2027-01-22') && plain.marks.length === 0, JSON.stringify(a.marks));
check('marks: a merge keeps the union of both parents', m1 && ['meteor-2027-perseids', 'supermoon-2027-01-22'].every(x => m1.marks.includes(x)) && m1.markKinds.includes('meteor') && m1.markKinds.includes('supermoon') && m2.marks.length === 0, m1 && JSON.stringify(m1.markKinds));
check('marks: loaners never carry marks', C.makeInstance('ramspark', S.day('2027-08-12'), 'moon', { loaner: true }).marks.length === 0);
check('marks: markLabel names the event', S.markLabel('meteor-2027-perseids') === 'Perseids meteor shower 2027' && S.markLabel('eclipse-2027-08-02-solar').indexOf('2027') > 0, S.markLabel('meteor-2027-perseids') + ' / ' + S.markLabel('eclipse-2027-08-02-solar'));
// eclipse day: Drift merges cost half
const da = Object.assign(C.makeInstance('ramblaze', null, 'moon', { uid: 'da' }), { seasonTrue: true }), db = Object.assign(C.makeInstance('ramblaze', null, 'moon', { uid: 'db' }), { starTrue: true });
const onEcl = C.mergeCheck(da, db, { firstMergeDone: true, sky: S.day('2027-08-02') }), offEcl = C.mergeCheck(da, db, { firstMergeDone: true, sky: S.day('2027-08-05') }), noSky = C.mergeCheck(da, db, { firstMergeDone: true, sky: null });
check('eclipse day: Drift merges cost half (125), 250 otherwise', onEcl.drift && onEcl.cost === 125 && onEcl.eclipse && offEcl.cost === 250 && noSky.cost === 250, onEcl.cost + ' / ' + offEcl.cost + ' / ' + noSky.cost);

// ---------- 8. timings ----------
// sky.day warm: after the warm-up, every uncached day of 2029-2030 in order (each new month builds one chunk)
S.day('2028-12-01');
let maxDay = 0, sumDay = 0;
for (let i = 0; i < 730; i++) { const t0 = hr(); S.day(U.addDays('2029-01-01', i)); const m = msSince(t0); sumDay += m; maxDay = Math.max(maxDay, m); }
check('timing: sky.day warm (730 uncached days in order) < 20 ms', maxDay < 20, 'avg ' + (sumDay / 730).toFixed(2) + ' ms, max ' + maxDay.toFixed(1) + ' ms; cold first call of the session ' + coldFirst.toFixed(0) + ' ms');
// upcoming 90 days: warm (months built) and on a far date (cold months)
t = hr(); S.upcoming('2029-06-01', 90); const upWarm = msSince(t);
t = hr(); S.upcoming('2035-03-01', 90); const upCold = msSince(t);
check('timing: upcoming(..., 90) < 100 ms after warm-up (also on a cold far date)', upWarm < 100 && upCold < 100, 'warm ' + upWarm.toFixed(1) + ' ms, cold months ' + upCold.toFixed(1) + ' ms');
t = hr(); for (let i = 0; i < 2000; i++) S.effects(S.day('2027-08-12')); const effT = msSince(t) / 2000;
check('timing: day + effects (cached) < 1 ms', effT < 1, effT.toFixed(3) + ' ms');

// ---------- print ----------
if (LIST) {
  console.log('\nAll sky events of 2027 (' + ev27.length + ')');
  ev27.forEach(e => console.log((e.start === e.end ? e.start + '           ' : e.start + '..' + e.end.slice(5) + '     ').slice(0, 17) + ' ' + e.kind.padEnd(15) + ' ' + e.name.padEnd(42) + ' ' + e.text));
}
const w = Math.max(...rows.map(r => r.name.length));
console.log('\nAgent F tests');
console.log('-'.repeat(Math.min(w + 8, 140)));
rows.forEach(r => console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name.padEnd(w) + (r.detail ? ' | ' + r.detail : '')));
console.log('-'.repeat(Math.min(w + 8, 140)));
const passed = rows.filter(r => r.ok).length;
console.log(passed + ' / ' + rows.length + ' passed');
process.exitCode = passed === rows.length ? 0 : 1;
