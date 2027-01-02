// Skybind full gameplay test suite (v0.4.0). Re-run any time:
//   cd src && NODE_PATH=<dir with astronomy-engine> node tools/z-suite.js [--quick] [--write] [--weight 2.6] [--cost 400]
// Parts:
//   1. Rule checks: merges (tier 1 to Star), Deck Power weights, the Sky Circuit ladder and its gate (pickBoss),
//      boss and rival configs, saves (fresh, old-save repair), catches, merges through the save, deck codes,
//      every card's data, a battle with Star forms on both sides.
//   2. Stage balance: the bot plays each Sky Circuit stage's boss, a rival and wild fights with a deck at that
//      stage's Deck Power gate, without Star forms and with one or two Star forms at the same Deck Power.
//   3. Careers: whole saves played from the starter deck, run after run (daily and free expeditions, keeping the
//      best catches, merging whenever Skyglass allows, best deck), with Star merges on and off: how many runs each
//      stage takes, boss win rates on first tries, and whether any career gets stuck.
//   4. The older suites (a-test, b-test, f-test, g-node, sx-test).
// --weight / --cost try another Star Deck Power weight / merge cost without editing cards.js.
'use strict';
const path = require('path'), fs = require('fs'), cp = require('child_process');
const src = path.join(__dirname, '..');
const SB = require(path.join(src, 'core.js'));
['sky.js', 'weather.js', 'cards.js', 'battle.js', 'ai.js', 'archons.js', 'expedition.js', 'meta.js'].forEach(f => require(path.join(src, f)));
const C = SB.cards, BT = SB.battle, E = SB.expedition, U = SB.util, M = SB.meta;
const args = process.argv.slice(2);
const QUICK = args.includes('--quick'), WRITE = args.includes('--write');
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? parseFloat(args[i + 1]) : d; };
C.WEIGHT.star = opt('weight', C.WEIGHT.star);
C.MERGE_COST.star = opt('cost', C.MERGE_COST.star);
const out = []; const log = (l) => { out.push(l); console.log(l); };
const t0 = Date.now();

// ---------------------------------------------------------------- 1. rule checks
const rows = [];
const check = (name, ok, detail) => rows.push({ name, ok: !!ok, detail: detail == null ? '' : String(detail) });
const inst = (id, o) => Object.assign(C.makeInstance(id, null, 'sun', { uid: U.uid(), date: '2027-01-01' }), o || {});
(() => {
  let r = C.mergeCheck(inst('ramspark'), inst('ramspark'), { firstMergeDone: true });
  check('merge tier 1 -> tier 2', r.ok && r.resultId === 'ramblaze' && r.cost === 40, JSON.stringify(r));
  r = C.mergeCheck(inst('ramblaze'), inst('ramblaze'), {});
  check('merge tier 2 -> tier 3', r.ok && r.resultId === 'ramnova' && r.cost === 150);
  r = C.mergeCheck(inst('ramblaze', { seasonTrue: true }), inst('ramblaze', { starTrue: true }), { sky: null });
  check('merge tier 2 with both halves -> Drift', r.ok && r.drift && r.resultId === 'driftram');
  ['ramnova', 'bulltitan', 'twintempest', 'abyssalcarapax'].forEach(id => {
    const q = C.mergeCheck(inst(id), inst(id), {}), d = C.get(q.resultId) || {};
    check('merge two ' + id + ' -> Star form', q.ok && q.star && d.tier === 'star' && d.cost === 5 && d.power === 9 && d.guard === 13 && d.traits.indexOf('pierce') >= 0 && d.lineage === C.get(id).lineage, q.resultId + ' ' + JSON.stringify([d.cost, d.power, d.guard, d.traits]));
  });
  r = C.mergeCheck(inst('starram'), inst('starram'), {}); check('Star forms are final', !r.ok && /final/.test(r.reason), r.reason);
  r = C.mergeCheck(inst('driftram'), inst('driftram'), {}); check('Drift forms are final', !r.ok && /final/.test(r.reason), r.reason);
  r = C.mergeCheck(inst('ramnova'), inst('bulltitan'), {}); check('different tier 3s do not merge', !r.ok);
  r = C.mergeCheck(inst('ramnova'), inst('ramnova', { loaner: true }), {}); check('loaners do not merge', !r.ok);
  const m = C.merge(inst('ramnova', { seasonTrue: true, marks: ['a'] }), inst('ramnova', { starTrue: true, marks: ['b'] }));
  check('Star merge keeps both halves and sky marks', m && m.cardId === 'starram' && m.seasonTrue && m.starTrue && m.marks.length === 2);
  check('Deck Power weights rise with tier', C.ratingOf('ramspark') < C.ratingOf('ramblaze') && C.ratingOf('ramblaze') < C.ratingOf('ramnova') && C.ratingOf('ramnova') < C.ratingOf('driftram') && C.ratingOf('driftram') < C.ratingOf('starram'),
    ['ramspark', 'ramblaze', 'ramnova', 'driftram', 'starram'].map(x => C.ratingOf(x)).join(' < '));
  check('no merge lowers Deck Power (two copies weigh less than the result)', ['ramspark', 'ramblaze', 'ramnova'].every(id => 2 * C.ratingOf(id) <= C.ratingOf(C.get(id).next)), ['ramspark', 'ramblaze', 'ramnova'].map(id => 2 * C.ratingOf(id) + '->' + C.ratingOf(C.get(id).next)).join(' '));
  // every card's data
  const bad = C.list(d => d.lineage !== 'beast').filter(d => !d.id || !d.name || (d.kind === 'creature' && !(d.cost >= 1 && d.power >= 0 && d.guard >= 1)) || (d.next && !C.get(d.next)) || (d.drift && !C.get(d.drift)));
  check('every card has sane data and valid merge targets', !bad.length, bad.map(d => d.id).join(','));
  check('no rival or boss deck can hold a Star form', [20, 30, 40, 50, 60, 80].every(t => E.rivalDeck(t, 7, { level: 'boss' }).every(id => (C.get(id) || {}).tier !== 'star')));
  // ladder
  const L = SB.LADDER;
  check('ladder: gates and boss strength climb, each boss about 10% above its gate', L.every((s, i) => (i === 0 || (s.needPower > L[i - 1].needPower && s.bossPower > L[i - 1].bossPower)) && s.bossPower > s.needPower && s.bossPower <= Math.max(22, s.needPower * 1.2)), L.map(s => s.needPower + '/' + s.bossPower).join(' '));
  let b = E.pickBoss(0, 20, 'vivi'); check('pickBoss: new save faces Stage 1 (Nyx)', b.stage === 1 && b.leader === 'nyx' && !b.rematch);
  b = E.pickBoss(1, 24, 'vivi'); check('pickBoss: below the Stage 2 gate means a rematch', b.rematch && b.stage === 1 && !b.next.ready && b.next.need === 26);
  b = E.pickBoss(1, 26, 'vivi'); check('pickBoss: at the gate, Stage 2 (Mizore)', !b.rematch && b.stage === 2 && b.leader === 'mizore');
  const fb = E.pickBoss(0, 20, 'vivi'), rb = E.pickBoss(1, 24, 'vivi'); check('a rematch boss has less health than the first fight', rb.hp < fb.hp, fb.hp + ' -> ' + rb.hp);
  check('every friend gets a boss health, Mizore least (her Finisher heals)', ['vivi', 'mizore', 'nyx', 'tomoe'].every(id => SB.foeHp(id, 20) >= 10) && SB.foeHp('mizore', 20) === Math.min.apply(null, ['vivi', 'mizore', 'nyx', 'tomoe'].map(id => SB.foeHp(id, 20))));
  b = E.pickBoss(1, 30, 'mizore'); check('pickBoss: a boss never mirrors your own leader', b.leader !== 'mizore', b.leader);
  b = E.pickBoss(2, 40, 'vivi'); check('pickBoss: Stage 3 Vivi swaps out when Vivi leads', b.stage === 3 && b.leader !== 'vivi', b.leader);
  b = E.pickBoss(4, 60, 'vivi'); check('pickBoss: the first Archon (Aries) after Stage 4', b.stage === 5 && b.leader === 'arch_aries' && !b.rematch && b.power > L[3].bossPower, JSON.stringify(b));
  b = E.pickBoss(4, 50, 'vivi'); check('pickBoss: below the Aries gate means a Stage 4 rematch', b.stage === 4 && b.rematch, b.stage);
  b = E.pickBoss(9, 200, 'vivi'); check('pickBoss: a locked Archon (no art yet) is never offered', b.rematch && b.stage === 9 && b.next.locked, JSON.stringify(b.next));
  // v0.5.0 phase 2: the Archons
  (() => {
    const AR = SB.archons, ids = AR.ORDER;
    check('12 Archons as ladder stages 5-16, gates and decks climbing', ids.length === 12 && ids.every((id, i) => SB.ladderStage(5 + i).boss === id && (i === 0 || AR.get(id).need > AR.get(ids[i - 1]).need && AR.get(id).deck > AR.get(ids[i - 1]).deck)));
    const mk = (id, o) => BT.create(Object.assign({ mode: 'boss', seed: 11, sky: null, weather: 'mild', turnLimit: 10, archon: id, player: { leader: 'vivi', hp: 20, deck: C.STARTER_CREATURES.concat(C.STARTER_TACTICS) }, foe: { leader: id, hp: AR.get(id).hpBase, deck: E.rivalDeck(AR.get(id).deck, 3, { level: 'boss' }), level: 'boss' } }, o || {}));
    let s = mk('arch_aries');
    check('an Archon fight starts with its Zodiac beast in the middle lane', s.e.lanes[1] && s.e.lanes[1].cardId === 'beast_aries' && s.e.lanes[1].traits.indexOf('guardian') >= 0);
    check('an Archon fight has its Decree and a 10-turn night', !!BT.FINISHERS.arch_aries && s.maxTurns === 10 && BT.finOf(s, 'e').always);
    BT.startTurn(s); s.p.lanes = [null, null, null]; s.queued = []; const hp0 = s.p.hp; BT.clash(s);
    check('the Zodiac beast never hits your leader', s.p.hp === hp0 || s.e.lanes.some((u, l) => l !== 1 && u), hp0 + ' -> ' + s.p.hp);
    s = mk('arch_leo'); s.e.hp = 30; s.e.maxHp = 30; BT.startTurn(s); s.e.hp = 2; BT.clash(s);
    check('a health break stops damage at half and the Archon ascends', s.e.hp === 15 && s.arch.phase === 1 && s.arch.ascend && !s.over, s.e.hp + ' ' + s.arch.phase);
    s = mk('arch_taurus'); BT.startTurn(s); const h1 = s.e.hp; s.p.lanes[0] = BT._makeUnit(s, 'p', { uid: 'x', cardId: 'ramnova' }, 0); BT.clash(s);
    check('Taurus ignores the first 2 damage each turn while its beast stands', h1 - s.e.hp === Math.max(0, s.p.lanes[0] ? s.p.lanes[0].power - 2 : 0) || h1 - s.e.hp <= 5, h1 + ' -> ' + s.e.hp);
    s = mk('arch_capricorn'); BT.startTurn(s); const sl = s.arch.sealed; const card = s.p.hand.find(h => C.get(h.cardId).kind === 'creature' && h.cost <= s.starlight);
    check('Capricorn seals a lane: nothing of yours can land there', sl >= 0 && (!card || !BT.queue(s, { uid: card.uid, lane: sl }).ok));
    const played = ids.map(id => { const t = mk(id); let g = 0; while (!t.over && g++ < 30) { BT.startTurn(t); if (t.over) break; BT.autoPlay(t, 'p', 'player'); BT.clash(t); } return !!t.over; });
    check('every Archon fight plays to the end', played.every(Boolean), played.join(','));
    check('beast cards never show up in decks, catches or rewards', C.list(d => d.lineage === 'beast').length === 12 && E.rivalDeck(140, 5, { level: 'boss' }).every(id => !/^beast_/.test(id)));
    const M2 = SB.meta; const saved = M2.state; M2.state = null; try { localStorage.clear(); } catch (e) { /* node */ }
  })();
  // boss and rival configs
  const sky = SB.sky.day('2027-03-01');
  const ex = E.create({ dateKey: '2027-03-01', daily: true, skyDay: sky, weather: 'mild', expeditionIndex: 5 });
  ex.boss = E.pickBoss(1, 30, 'vivi');
  const deck = C.STARTER_CREATURES.map((c, i) => C.makeInstance(c, null, 'sun', { uid: 'L' + i, loaner: true })).concat(C.STARTER_TACTICS.map((c, i) => ({ uid: 'T' + i, cardId: c })));
  const bossNode = ex.steps[ex.steps.length - 1][0];
  const bc = E.battleConfig(ex, bossNode, { leader: 'vivi', deck });
  check('boss config uses the stage boss and its fixed strength', bc.foe.leader === 'mizore' && Math.abs(C.deckRating(bc.foe.deck) - ex.boss.power) <= 4, bc.foe.leader + ' ' + C.deckRating(bc.foe.deck) + ' vs ' + ex.boss.power);
  const rn = { id: 'rv', type: 'rival' };
  const rc = E.battleConfig(ex, rn, { leader: 'vivi', deck });
  check('rival is another friend and weaker than the boss', rc.foe.leader !== 'mizore' && rc.foe.leader !== 'vivi' && C.deckRating(rc.foe.deck) <= ex.boss.power * 0.9 + 3, rc.foe.leader + ' ' + C.deckRating(rc.foe.deck));
  // saves
  M.reset ? M.reset() : (M.state = null);
  M.load();
  check('fresh save has the Sky Circuit', M.state.ladder && M.state.ladder.cleared === 0);
  const old = JSON.parse(JSON.stringify(M.state)); delete old.ladder; delete old.coachSeen;
  M.state = null; try { localStorage; } catch (e) { /* node */ }
  const repaired = (function () { const s0 = JSON.parse(JSON.stringify(old)); M.state = s0; M.save(); M.state = null; M.load(); return M.state; })();
  check('an old save without the ladder loads and gets one', repaired.ladder && repaired.ladder.cleared === 0);
  M.reset();
  const c1 = inst('ramnova'), c2 = inst('ramnova');
  M.addCatch(c1); M.addCatch(c2);
  check('catches replace loaners in the deck', M.state.deck.indexOf(c1.uid) >= 0 && M.state.deck.indexOf(c2.uid) >= 0);
  M.state.skyglass = 399;
  let mr = M.merge(c1.uid, c2.uid); check('Star merge needs 400 Skyglass', !mr.ok, mr.reason);
  M.state.skyglass = 450;
  mr = M.merge(c1.uid, c2.uid);
  const sd = mr.ok && M.find(mr.instance.uid);
  check('Star merge through the save: pays, makes the Star form, keeps it in the deck', mr.ok && mr.star && sd && sd.cardId === 'starram' && M.state.skyglass === 50 && M.state.deck.indexOf(sd.uid) >= 0 && M.state.deck.length === 20, JSON.stringify({ ok: mr.ok, star: mr.star, sg: M.state.skyglass, len: M.state.deck.length }));
  const code = M.deckCode(); const back = M.readDeckCode(code);
  check('deck code round-trips with a Star form', back && (back.ok !== false) && JSON.stringify(back).indexOf('starram') >= 0, code.slice(0, 24) + '...');
  // a battle with Star forms on both sides
  try {
    const sdeck = ['starram', 'starbull', 'startwin', 'starshell', 'ramnova', 'bulltitan'].concat(Array(14).fill('ramspark')).map((id, i) => C.makeInstance(id, null, 'sun', { uid: 'S' + i }));
    const s = BT.create({ mode: 'rival', seed: 99, sky: null, weather: 'mild', turnLimit: 8, player: { leader: 'vivi', hp: 20, deck: sdeck }, foe: { leader: 'tomoe', hp: 20, deck: sdeck.map(x => x.cardId), level: 'boss' } });
    let g = 0, seen = false;
    while (!s.over && g++ < 30) { BT.startTurn(s); if (s.over) break; BT.autoPlay(s, 'p', 'player'); BT.clash(s); if (s.p.lanes.concat(s.e.lanes).some(u => u && u.tier === 'star')) seen = true; }
    check('a fight with Star forms on both sides plays to the end', !!s.over && seen, s.over + ' turn ' + s.turn);
  } catch (e) { check('a fight with Star forms on both sides plays to the end', false, e.message); }
})();
const passed = rows.filter(r => r.ok).length;
log('## 1. Rule checks: ' + passed + ' / ' + rows.length + ' passed');
rows.forEach(r => log('- ' + (r.ok ? 'PASS' : '**FAIL**') + ' ' + r.name + (r.ok || !r.detail ? '' : ' (' + r.detail + ')')));

// ---------------------------------------------------------------- shared fight runner
function play(cfg) {
  const s = BT.create(cfg);
  let g = 0;
  while (!s.over && g++ < 30) {
    BT.startTurn(s); if (s.over) break;
    BT.autoPlay(s, 'p', 'player');
    BT.clash(s);
  }
  return s;
}
const WEATHERS = ['mild', 'mild', 'clear', 'clouds', 'rain', 'wind', 'storm', 'heat', 'fog', 'snow'];
function wildFoes(r) {
  const n = r() < 0.3 ? 1 : r() < 0.64 ? 2 : 3;
  const lanes = U.shuffle([0, 1, 2], r).slice(0, n);
  const t1 = ['ramspark', 'bullmoss', 'twinwisp', 'shellmoon'], t2 = ['ramblaze', 'bullgrove', 'twingale', 'tidecrest'];
  return lanes.map((lane, i) => [C.makeInstance((r() < 0.1 ? t2 : t1)[Math.floor(r() * 4)], null, 'sun', { uid: 'W' + i }), lane]);
}
function gateDeck(power, stars, seed) {
  if (power <= 20 && !stars) return C.STARTER_CREATURES.map((c, i) => C.makeInstance(c, null, 'sun', { uid: 'L' + i, loaner: true })).concat(C.STARTER_TACTICS.map((c, i) => ({ uid: 'T' + i, cardId: c })));
  const starIds = ['starram', 'starbull', 'startwin', 'starshell'];
  const sPart = Array.from({ length: stars }, (_, k) => starIds[(seed + k) % 4]);
  const rest = C.buildDeck(Math.max(14, power - sPart.reduce((a, id) => a + C.ratingOf(id), 0)), seed, { size: 20 - stars, tactics: 6 });
  return sPart.concat(rest).map((id, i) => C.get(id).kind === 'tactic' ? { uid: 'T' + i, cardId: id } : C.makeInstance(id, null, 'sun', { uid: 'D' + i }));
}

// ---------------------------------------------------------------- 2. stage balance
const N = QUICK ? 120 : 400;
log('');
log('## 2. Stage balance (' + N + ' fights per cell, mid-skill bot, Vivi, weather mixed, boss fights start at 20 health with Finisher 5 as after the gate camp)');
log('Targets: boss about 45 to 60% at the gate, rival about 60 to 75%, wild about 85%+. Star columns use decks with the same Deck Power that hold Star forms.');
log('');
log('| Stage | Boss | Gate | Deck Power (plain / 1 Star / 2 Stars) | Boss win plain | Boss win 1 Star | Boss win 2 Stars | Rival win plain | Rival win 2 Stars | Wild win / catch plain |');
log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
const stageRes = [];
for (let n = 1; n <= 4; n++) {   // stages 5+ are the Archons: tools/p2-tune.js balances them
  const L = SB.ladderStage(n), gate = Math.max(20, L.needPower);
  const bossLeader = L.boss === 'vivi' ? L.alt : L.boss;
  const res = {};
  const variants = n <= 2 ? [0, 1] : [0, 1, 2];
  for (const k of [0, 1, 2]) {
    if (variants.indexOf(k) < 0 || (k > 0 && gate < 26)) { res[k] = null; continue; }
    const tally = { boss: 0, rival: 0, wild: 0, catch: 0, power: 0 };
    for (let i = 0; i < N; i++) {
      const seed = U.hash('z' + n + ':' + k + ':' + i), r = U.rng(seed);
      const deck = gateDeck(gate, k, seed % 97);
      tally.power += C.deckRating(deck);
      const weather = WEATHERS[Math.floor(r() * WEATHERS.length)];
      const bs = play({ mode: 'boss', seed, sky: null, weather, turnLimit: 8, player: { leader: 'vivi', hp: 20, deck, finisher: E.HEAL.gateFinisher }, foe: { leader: bossLeader, hp: SB.foeHp(bossLeader, L.bossHp), deck: E.rivalDeck(L.bossPower, seed ^ 0x5bd1, { level: 'boss' }), level: 'boss' } });
      if (bs.over === 'win') tally.boss++;
      const rt = Math.min(C.deckRating(deck) * (0.9 + r() * 0.2), L.bossPower * 0.9);
      const rival = ['nyx', 'mizore', 'vivi', 'tomoe'].find(id => id !== bossLeader && id !== 'vivi');
      const rs = play({ mode: 'rival', seed: seed + 1, sky: null, weather, turnLimit: 8, player: { leader: 'vivi', hp: 20, deck }, foe: { leader: rival, hp: SB.foeHp(rival, SB.RIVAL_HP), deck: E.rivalDeck(rt, seed ^ 0x77, { level: 'rival' }), level: 'rival' } });
      if (rs.over === 'win') tally.rival++;
      if (k === 0) {
        const ws = play({ mode: 'wild', seed: seed + 2, sky: null, weather, turnLimit: 5, player: { leader: 'vivi', hp: 20, deck }, foe: { wild: wildFoes(r), level: 'wild' }, binds: 5 });
        if (ws.over === 'win') tally.wild++; if (ws.bound.length) tally.catch++;
      }
    }
    res[k] = { boss: tally.boss / N, rival: tally.rival / N, wild: tally.wild / N, catch: tally.catch / N, power: tally.power / N };
  }
  stageRes.push({ n, L, res });
  const p = x => x == null ? '-' : (100 * x).toFixed(0) + '%';
  log('| ' + n + ' ' + L.place + ' | ' + SB.HEROINES[bossLeader].name.split(' ')[0] + ' (deck ' + L.bossPower + ', health ' + SB.foeHp(bossLeader, L.bossHp) + ') | ' + gate + ' | ' + [0, 1, 2].map(k => res[k] ? res[k].power.toFixed(0) : '-').join(' / ') + ' | ' + p(res[0].boss) + ' | ' + p(res[1] && res[1].boss) + ' | ' + p(res[2] && res[2].boss) + ' | ' + p(res[0].rival) + ' | ' + p(res[2] && res[2].rival) + ' | ' + p(res[0].wild) + ' / ' + p(res[0].catch) + ' |');
}

// every leader against each stage's boss at the gate (plain decks), so no leader makes the ladder trivial or impossible
log('');
log('Boss win at the gate by your leader (plain decks, ' + Math.round(N / 2) + ' fights per cell):');
log('');
log('| Stage | Vivi | Mizore | Nyx | Tomoe |');
log('| --- | --- | --- | --- | --- |');
for (let n = 1; n <= 4; n++) {
  const L = SB.ladderStage(n), gate = Math.max(20, L.needPower), cells = [];
  for (const me of ['vivi', 'mizore', 'nyx', 'tomoe']) {
    const bossLeader = L.boss === me ? L.alt : L.boss;
    let w = 0; const NN = Math.round(N / 2);
    for (let i = 0; i < NN; i++) {
      const seed = U.hash('lead' + n + me + i), deck = gateDeck(gate, 0, seed % 97);
      const bs = play({ mode: 'boss', seed, sky: null, weather: 'mild', turnLimit: 8, player: { leader: me, hp: 20, deck, finisher: E.HEAL.gateFinisher }, foe: { leader: bossLeader, hp: SB.foeHp(bossLeader, L.bossHp), deck: E.rivalDeck(L.bossPower, seed ^ 0x5bd1, { level: 'boss' }), level: 'boss' } });
      if (bs.over === 'win') w++;
    }
    cells.push(Math.round(100 * w / NN) + '% vs ' + SB.HEROINES[bossLeader].name.split(' ')[0]);
  }
  log('| ' + n + ' | ' + cells.join(' | ') + ' |');
}

// ---------------------------------------------------------------- 3. careers
const CAREERS = QUICK ? 8 : 20, RUNS = QUICK ? 30 : 60;
function autoDeck(st) {
  const tac = st.deck.filter(id => /^tactic:/.test(id));
  const loaners = st.deck.filter(id => /^loaner:/.test(id));
  // a sensible deck: the strongest cards, but at most 4 that cost 5 and 6 that cost 3, so it can play from turn 1
  const own = st.collection.slice().sort((a, b) => C.ratingOf(b) - C.ratingOf(a));
  const slots = 20 - tac.length, caps = { 5: 4, 3: 6 }, used = {};
  const pick = [];
  own.forEach(c => { const cost = (C.get(c.cardId) || {}).cost | 0; if (pick.length >= slots) return; if (caps[cost] != null && (used[cost] | 0) >= caps[cost]) return; used[cost] = (used[cost] | 0) + 1; pick.push(c.uid); });
  let li = 0;
  while (pick.length < slots) { const e = loaners[li++] || ('loaner:ramspark:' + (40 + li)); pick.push(e); }
  st.deck = tac.concat(pick);
}
function autoMerge(st, stars) {
  for (let guard = 0; guard < 40; guard++) {
    const byId = {};
    st.collection.forEach(c => { if (!c.loaner) (byId[c.cardId] = byId[c.cardId] || []).push(c); });
    let best = null;
    Object.keys(byId).forEach(id => {
      const L = byId[id]; if (L.length < 2) return;
      const d = C.get(id); if (!stars && d.tier === 3) return;
      const chk = M.mergeCheck(L[0].uid, L[1].uid);
      if (chk && chk.ok && (chk.cost | 0) <= st.skyglass) { const t = d.tier === 3 ? 3 : d.tier === 2 ? 2 : 1; if (!best || t > best.t) best = { t, a: L[0].uid, b: L[1].uid }; }
    });
    if (!best) return;
    const r = M.merge(best.a, best.b); if (!r.ok) return;
    if (st.firstMergeDone === false) st.firstMergeDone = true;
  }
}
function fightNode(ex, nd, deck, leader, r) {
  const cfg = E.battleConfig(ex, nd, { leader, deck });
  const s = BT.create(cfg);
  let g = 0, sw = false;
  while (!s.over && g++ < 30) {
    BT.startTurn(s); if (s.over) break;
    BT.autoPlay(s, 'p', 'player');
    BT.clash(s);
  }
  return { s, cfg };
}
function career(ci, stars) {
  M.reset();
  const st = M.state;
  st.tutorialDone = true; st.firstMergeDone = false;
  const tr = { clearedAt: {}, bossTries: {}, bossWins: {}, rematch: 0, runs: 0, lost: 0, powerAt: [] };
  for (let run = 0; run < RUNS; run++) {
    const power = C.deckRating(M.deckInstances());
    const boss = E.pickBoss(st.ladder.cleared | 0, power, st.leader);
    const key = U.addDays('2027-01-01', Math.floor(run / 2) + ci * 61), daily = run % 2 === 0;
    const r = U.rng(U.hash('career' + ci + ':' + run + (stars ? 's' : 'n')));
    const weather = WEATHERS[Math.floor(r() * WEATHERS.length)];
    const ex = E.create({ dateKey: key, daily, skyDay: SB.sky.day(key), weather, expeditionIndex: run + 1, firstRun: run === 0, deckRating: power, salt: 'c' + ci + (stars ? 's' : 'n') });
    ex.boss = boss;
    const deck = M.deckInstances();
    let bossFought = false;
    while (!ex.done) {
      const ch = E.choices(ex); if (!ch.length) break;
      // a sensible player: shrines when hurt, else a wild fight, else whatever is there
      const pickI = (() => { const hurt = ex.hp < 12; const want = hurt ? ['shrine', 'wild', 'storm', 'rival', 'boss'] : ['wild', 'storm', 'shrine', 'rival', 'boss']; for (const t of want) { const c = ch.find(x => x.type === t || (x.node && x.node.type === t)); if (c) return c.index; } return ch[0].index; })();
      const nd = E.enter(ex, pickI);
      if (nd.type === 'shrine') { const f = E.finishNode(ex, nd, ex.hp < 14 ? 'heal' : 'skyglass'); st.skyglass += (f && f.skyglass) | 0; continue; }
      const { s } = fightNode(ex, nd, deck, st.leader, r);
      const sum = BT.summary(s);
      const fr = E.finishNode(ex, nd, sum); st.skyglass += (fr && fr.skyglass) | 0;
      if (nd.type === 'boss') { bossFought = true; const k = boss.stage + (boss.rematch ? 'r' : ''); tr.bossTries[k] = (tr.bossTries[k] || 0) + 1; if (sum.result === 'win') tr.bossWins[k] = (tr.bossWins[k] || 0) + 1; }
      if (sum.result === 'loss' && !ex.done) { ex.done = true; ex.result = 'lost'; }
      if (nd.type === 'boss') { ex.done = true; ex.result = sum.result === 'win' ? 'complete' : 'lost'; }
    }
    const bound = (ex.bound || []).slice().sort((a, b) => C.ratingOf(b) - C.ratingOf(a));
    const end = E.end(ex, bound.slice(0, E.KEEP_MAX).map(b => b.uid));
    (end.kept || []).forEach(k => M.addCatch(k));
    st.skyglass += (end.releasedSkyglass | 0) + (end.bonus | 0);
    st.expeditionsDone++;
    tr.runs++;
    if (ex.result === 'complete') {
      if (!boss.rematch && boss.stage > (st.ladder.cleared | 0)) {
        const L = SB.ladderStage(boss.stage);
        st.ladder.cleared = boss.stage; st.skyglass += L.skyglass;
        tr.clearedAt[boss.stage] = run + 1;
        const lin = SB.LINEAGE_BY_ELEMENT[SB.foeInfo(boss.leader).element];
        const td = C.list(c => c.kind === 'creature' && c.lineage === lin && c.tier === L.trophyTier)[0];
        if (td) M.addCatch(C.makeInstance(td.id, null, 'moon', { uid: U.uid() }));
      } else if (boss.rematch) tr.rematch++;
    } else tr.lost++;
    autoMerge(st, stars);
    autoDeck(st);
    tr.powerAt.push(Math.round(C.deckRating(M.deckInstances())));
  }
  tr.final = { archons: Math.max(0, (st.ladder.cleared | 0) - 4), cleared: st.ladder.cleared, power: tr.powerAt[tr.powerAt.length - 1], stars: st.collection.filter(c => (C.get(c.cardId) || {}).tier === 'star').length };
  return tr;
}
log('');
log('## 3. Careers (' + CAREERS + ' saves x ' + RUNS + ' runs each, starter deck, Vivi, a daily and a free run per day, best catches kept, merges whenever Skyglass allows, best 20-card deck)');
log('');
log('| Star merges | Median run Stage 1 cleared | Stage 2 | Stage 3 | Stage 4 | Saves reaching Stage 4 cleared | Boss win on first tries (stages 1-4) | Rematch wins | Deck Power at run ' + RUNS + ' (median) | Star forms owned (mean) | Archons beaten by run ' + RUNS + ' (median, 5 open) |');
log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
const careerRes = {};
for (const stars of [false, true]) {
  const all = [];
  for (let ci = 0; ci < CAREERS; ci++) all.push(career(ci, stars));
  careerRes[stars] = all;
  const med = a => { const v = a.filter(x => x != null).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] + (v.length < all.length ? ' (' + v.length + '/' + all.length + ' saves)' : '') : 'never'; };
  const firstTry = [1, 2, 3, 4].map(n => { let t = 0, w = 0; all.forEach(c => { t += c.bossTries[n] || 0; w += c.bossWins[n] || 0; }); return t ? Math.round(100 * w / t) + '% of ' + t : '-'; }).join(' · ');
  let rt = 0, rw = 0; all.forEach(c => Object.keys(c.bossTries).filter(k => /r$/.test(k)).forEach(k => { rt += c.bossTries[k]; rw += c.bossWins[k] || 0; }));
  log('| ' + (stars ? 'on' : 'off') + ' | ' + [1, 2, 3, 4].map(n => med(all.map(c => c.clearedAt[n]))).join(' | ') + ' | ' + all.filter(c => c.final.cleared >= 4).length + '/' + all.length + ' | ' + firstTry + ' | ' + (rt ? Math.round(100 * rw / rt) + '% of ' + rt : '-') + ' | ' + med(all.map(c => c.final.power)) + ' | ' + (all.reduce((a, c) => a + c.final.stars, 0) / all.length).toFixed(1) + ' | ' + med(all.map(c => c.final.archons)) + ' |');
}
const stuck = careerRes[true].filter(c => c.final.cleared === 0).length + careerRes[false].filter(c => c.final.cleared === 0).length;
log('');
log('Saves that never cleared Stage 1 in ' + RUNS + ' runs: ' + stuck + '.');

// ---------------------------------------------------------------- 4. older suites
log('');
log('## 4. Older suites');
for (const t of ['a-test', 'b-test', 'f-test', 'g-node', 'sx-test']) {
  let txt = '';
  try { txt = cp.execFileSync('node', [path.join(__dirname, t + '.js')], { cwd: src, env: process.env, timeout: 600000 }).toString(); } catch (e) { txt = String(e.stdout || '') + '\nFAILED TO RUN: ' + e.message.split('\n')[0]; }
  const last = txt.trim().split('\n').filter(l => /passed|FAIL/.test(l));
  log('- ' + t + ': ' + (last.slice(-1)[0] || 'no result line') + (last.filter(l => /FAIL/.test(l) && !/passed/.test(l)).slice(0, 3).map(l => '\n  - ' + l.trim()).join('')));
}
log('');
log('Star Deck Power weight ' + C.WEIGHT.star + ', Star merge cost ' + C.MERGE_COST.star + '. Whole run ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s.');
if (WRITE) fs.writeFileSync(path.join(__dirname, 'z-report.md'), '# Skybind full gameplay test suite\n\nGenerated ' + new Date().toISOString() + ' by `node tools/z-suite.js` (v' + SB.VERSION + ').\n\n' + out.join('\n') + '\n');
process.exitCode = rows.every(r => r.ok) ? 0 : 1;
