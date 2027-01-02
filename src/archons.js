/* Skybind phase 2: the Archons and their Zodiac beasts (v0.5.0).
   The Archons rule the cosmos through the zodiac; the troupe uses the bound sky creatures to win it back.
   Twelve Archons, one per Season Sign, in four elemental courts of three. Each fight has three parts:
     1. the sign's Zodiac beast stands in the middle lane in front of its Archon (it fights only a creature facing it,
        never your leader), so the board is contested from turn 1;
     2. the Archon's health has a break at half: damage past the break is lost that turn (Gemini has two breaks);
     3. in its last phase the Archon ascends: +1 Starlight every turn.
   Each Archon has one sign power (RULES below) and its court's Decree in place of a heroine Finisher.
   The Archons are ladder stages 5 to 16, after the Sky Circuit's four; Encores follow them.
   Numbers come from tools/p2-calc.js, p2-calc2.js (the calculation) and tools/p2-tune.js (health per Archon).
   Pure: runs in Node and the browser. Loads after battle.js. */
(function (SB) {
  'use strict';

  // Court Decrees: an Archon's Finisher. 'always' = the AI fires it as soon as it is ready.
  const DECREES = {
    fire: { move: 'Decree of Flame', target: 'none', allDmg: 2, leaderDmg: 3, always: true, text: '2 damage to every enemy creature and 3 to the enemy leader.' },
    earth: { move: 'Decree of Stone', target: 'none', guardAll: 3, leaderDmg: 1, always: true, text: '+3 guard to each of its creatures and 1 damage to the enemy leader.' },
    air: { move: 'Decree of the Gale', target: 'none', allDmg: 3, leaderDmg: 1, always: true, text: '3 damage to every enemy creature and 1 to the enemy leader.' },
    water: { move: 'Decree of the Deep', target: 'none', heal: 5, draw: 1, always: true, text: 'Heals the Archon 5 and draws 1 card.' }
  };

  // The twelve. hpBase = health before the live-sky factor; deck = its deck's Deck Power; need = your Deck Power that
  // opens it. beast = the Zodiac beast (power / guard / traits). hpBase from tools/p2-tune.js (2 Jan 2027): a 50% first try
  // at the gate for the mid-skill bot with career decks of that Deck Power.
  const LIST = [
    // court, sign, name, title, beast name, beast [power, guard, traits], need, deck, hpBase
    ['fire', 'aries', 'the Ram Sovereign', 'Archon of Aries', 'the Golden Ram', [5, 14, []], 60, 66, 21],
    ['fire', 'leo', 'the Solar Throne', 'Archon of Leo', 'the Sun Lion', [5, 14, []], 64, 72, 31],
    ['fire', 'sagittarius', 'the Far Archer', 'Archon of Sagittarius', 'the Star Centaur', [5, 14, []], 68, 78, 23],
    ['earth', 'taurus', 'the Iron Bull', 'Archon of Taurus', 'the Bull of Heaven', [4, 14, ['bulwark']], 72, 82, 16],
    ['earth', 'virgo', 'the Exact', 'Archon of Virgo', 'the Spica Sphinx', [4, 14, ['bulwark']], 76, 86, 22],
    ['earth', 'capricorn', 'the Mountain Crown', 'Archon of Capricorn', 'the Sea-Goat', [4, 14, ['bulwark']], 80, 92, 24],
    ['air', 'gemini', 'the Twin Voice', 'Archon of Gemini', 'the Twin Hounds', [5, 14, ['firststrike']], 86, 98, 28],
    ['air', 'libra', 'the Scale-Keeper', 'Archon of Libra', 'the Claws of Balance', [5, 14, ['firststrike']], 92, 104, 30],
    ['air', 'aquarius', 'the Storm Bearer', 'Archon of Aquarius', 'the Urn Leviathan', [5, 14, ['firststrike']], 98, 112, 27],
    ['water', 'cancer', 'the Shell Regent', 'Archon of Cancer', 'the Great Crab', [5, 16, ['tide']], 104, 118, 26],
    ['water', 'scorpio', 'the Venom Oracle', 'Archon of Scorpio', 'the Sky Scorpion', [5, 16, ['tide']], 110, 126, 24],
    ['water', 'pisces', 'the Dreaming Tide', 'Archon of Pisces', 'the Twin Koi', [5, 16, ['tide']], 116, 134, 23]
  ];
  // Sign powers in plain words (the fight screen shows these; battle.js applies them through SB.archons.rule).
  const POWER_TEXT = {
    aries: 'Its creatures hit first: one that shatters yours never takes a hit back.',
    leo: 'Its creatures get +1 power, +2 while the Sun is in a fire sign.',
    sagittarius: 'After every clash it shoots your strongest creature for 2.',
    taurus: 'While its Bull of Heaven stands, it ignores the first 2 damage it takes each turn.',
    virgo: 'Each turn it gets a copy of your strongest creature on the board, costing it 1 Starlight.',
    capricorn: 'Each turn it seals one of your lanes: nothing can land there.',
    gemini: 'Two bodies: its health breaks twice, at two thirds and one third.',
    libra: 'After every clash, if you have more guard on the board than it does, each of your creatures loses 1.',
    aquarius: 'It owns the weather: its air creatures get +1 power, and the weather gives your side nothing.',
    cancer: 'While its Great Crab stands, it heals 3 after every clash.',
    scorpio: 'Venom: after every clash each of your creatures loses 1 guard, and your Tide creatures cannot heal.',
    pisces: 'Its plays stay hidden until they land, and every other turn one of your hand cards sinks back into your deck.'
  };
  // What each Archon says: [intro quote, when it wins, when it falls]
  const LINES = {
    aries: ['The first sign bows to no one. Kneel, little troupe.', 'The Ram goes first. Always.', 'A spark... stronger than my fire?'],
    leo: ['Look upon the Sun\u2019s own throne, and burn.', 'The Sun does not share its sky.', 'Even the Sun must set...'],
    sagittarius: ['I chose my target before you were born.', 'A far arrow never misses.', 'My aim... broken by a song?'],
    taurus: ['Move me, if you can. Nothing has, in ten thousand years.', 'The Bull does not yield.', 'The mountain... cracks.'],
    virgo: ['Every flaw in your deck is already counted.', 'Precisely as calculated.', 'An error... in my sums?'],
    capricorn: ['From the peak, all lanes are mine to close.', 'The summit holds.', 'The crown slips from the mountain.'],
    gemini: ['We speak with two voices, and both say no.', 'Two against one. As it should be.', 'Both of us... silenced.'],
    libra: ['Your power is too much. I will even it out.', 'Balance is restored.', 'The scales tip toward humanity.'],
    aquarius: ['Your weather belongs to me now.', 'The storm answers only me.', 'The urn runs dry...'],
    cancer: ['My shell has outlived every star you love.', 'The tide always comes back to me.', 'My shell... broken open.'],
    scorpio: ['One sting is all it takes. I have many.', 'The venom always wins in the end.', 'Poisoned by my own pride...'],
    pisces: ['You will never see me coming. No one does.', 'Sink into the dream.', 'I wake... and the dream is yours.']
  };
  const FIRE_SIGNS = ['aries', 'leo', 'sagittarius'];
  // Archons with art are open; the rest wait (a locked stage is never offered, so no stage is skipped later)
  const OPEN = { aries: 1, leo: 1, sagittarius: 1, taurus: 1, virgo: 1 };
  const SIGN_IDX = {}; (SB.SIGNS || []).forEach((x, i) => { SIGN_IDX[x.id] = i; });

  const ARCHONS = {}, ORDER = [];
  LIST.forEach(function (r, i) {
    const id = 'arch_' + r[1];
    const sign = (SB.SIGNS || []).find(x => x.id === r[1]) || { name: r[1], element: r[0] };
    const bid = 'beast_' + r[1];
    ARCHONS[id] = { id: id, court: r[0], sign: r[1], signName: sign.name, element: sign.element, name: r[3], epithet: r[2],
      first: r[2].replace(/^the /, 'The '), beast: { id: bid, name: r[4], power: r[5][0], guard: r[5][1], traits: r[5][2] },
      need: r[6], deck: r[7], hpBase: r[8], stage: 5 + i, power: POWER_TEXT[r[1]], decree: DECREES[r[0]], lines: LINES[r[1]], open: !!OPEN[r[1]] };
    ORDER.push(id);
  });
  const COURTS = { fire: 'Fire Court', earth: 'Earth Court', air: 'Air Court', water: 'Water Court' };

  // ---- cards: each Zodiac beast is a creature card that never appears in decks, shops or catches ----
  function registerCards() {
    if (!SB.cards || !SB.cards.ALL) return;
    ORDER.forEach(function (id) {
      const A = ARCHONS[id], B = A.beast;
      if (SB.cards.ALL[B.id]) return;
      SB.cards.ALL[B.id] = { id: B.id, kind: 'creature', name: B.name, lineage: 'beast', tier: 'beast', element: A.element,
        cost: 0, power: B.power, guard: B.guard, traits: ['guardian'].concat(B.traits), strike: false, target: null, targetMars: null,
        text: 'Guardian of ' + A.name + ': fights only a creature facing it, never your leader.', textMars: null, next: null, drift: null, sign: A.sign, beast: true };
    });
    if (SB.cards.TRAITS && !SB.cards.TRAITS.guardian) SB.cards.TRAITS.guardian = { name: 'Guardian', text: 'Fights only a creature facing it, never the enemy leader.' };
  }
  function registerDecrees() {
    const BT = SB.battle; if (!BT || !BT.FINISHERS) return;
    ORDER.forEach(function (id) {
      const A = ARCHONS[id];
      BT.FINISHERS[id] = Object.assign({}, A.decree, { move: A.decree.move });
    });
  }

  // ---- the live sky: an Archon is stronger in its own season and weaker when the Sun stands opposite ----
  // health x1.1 while the Sun is in its Season Sign, x0.9 while the Sun is in the opposite sign; its Decree starts
  // with 4 charge while the Moon is in its Season Sign. (Calculation part H: x0.85-1.3 moved the bot 72%-23%.)
  function skyFor(A, sky) {
    const out = { hpMult: 1, decreeStart: 0, lines: [] };
    if (!A || !sky) return out;
    const sun = sky.sun && sky.sun.season, moon = sky.moon && sky.moon.season;
    const opp = (SB.SIGNS || [])[((SIGN_IDX[A.sign] | 0) + 6) % 12];
    if (sun === A.sign) { out.hpMult = 1.1; out.lines.push('The Sun is in ' + A.signName + ': ' + A.first + ' has 10% more health'); }
    else if (opp && sun === opp.id) { out.hpMult = 0.9; out.lines.push('The Sun stands opposite, in ' + opp.name + ': ' + A.first + ' has 10% less health'); }
    if (moon === A.sign) { out.decreeStart = 4; out.lines.push('The Moon is in ' + A.signName + ': its Decree starts 4 charged'); }
    return out;
  }

  // ---- ladder: stages 5 to 16 are the Archons ----
  function stageOf(n) {
    const id = ORDER[n - 5];
    if (!id) return null;
    const A = ARCHONS[id];
    return { stage: n, place: COURTS[A.court] + ': ' + A.first, boss: id, alt: id, needPower: A.need, bossPower: A.deck, bossHp: A.hpBase,
      skyglass: 300 + 25 * (n - 5), trophyTier: 3, archon: id, court: A.court, locked: !A.open };
  }
  const baseLadder = SB.ladderStage;
  SB.ladderStage = function (n) {
    n = Math.max(1, n | 0);
    if (n <= SB.LADDER.length) return baseLadder(n);
    const a = stageOf(n);
    if (a) return a;
    // Encores after the last Archon keep climbing from Pisces
    const k = n - SB.LADDER.length - ORDER.length;
    const last = ARCHONS[ORDER[ORDER.length - 1]];
    return { stage: n, place: 'Encore ' + k, boss: 'tomoe', alt: 'nyx', needPower: last.need + 8 * k, bossPower: last.deck + 8 * k, bossHp: 28 + 3 * k, skyglass: 300, trophyTier: 3, encore: k };
  };
  const baseFoeHp = SB.foeHp;
  SB.foeHp = function (leader, base) { if (ARCHONS[leader]) return Math.max(10, Math.round(base || ARCHONS[leader].hpBase)); return baseFoeHp(leader, base); };

  // Who a foe is, for every screen: a heroine or an Archon.
  SB.foeInfo = function (id) {
    const A = ARCHONS[id];
    if (A) return { id: id, archon: true, name: A.name, first: A.first, element: A.element, move: A.decree.move, court: A.court, sign: A.sign };
    const H = (SB.HEROINES || {})[id] || {};
    return { id: id, archon: false, name: H.name || id, first: (H.name || id).split(' ')[0], element: H.element || null, move: H.move || '' };
  };

  // ---- battle setup (called by battle.create when cfg.archon is set) ----
  function setup(s, cfg) {
    const A = ARCHONS[cfg.archon];
    if (!A) return;
    const sk = skyFor(A, s.sky);
    s.arch = { id: A.id, sign: A.sign, court: A.court, breaks: A.sign === 'gemini' ? [2 / 3, 1 / 3] : [0.5], phase: 0, ascend: false,
      hideLeft: 0, sealed: -1, lostToBreaks: 0, beastUid: null, beastFell: 0, hpMult: sk.hpMult };
    if (cfg.hpMult !== false && sk.hpMult !== 1) { s.e.hp = Math.max(10, Math.round(s.e.hp * sk.hpMult)); s.e.maxHp = s.e.hp; s.e.startHp = s.e.hp; }
    if (sk.decreeStart) s.e.finisher = Math.max(s.e.finisher, sk.decreeStart);
    // the Zodiac beast in the middle lane
    const u = SB.battle._makeUnit(s, 'e', { uid: 'beast-' + A.sign, cardId: A.beast.id }, -1);
    s.e.lanes[1] = u; s.arch.beastUid = u.uid;
    s.archLines = [A.first + ': ' + A.power, A.beast.name + ' guards the middle lane'].concat(sk.lines);
  }
  function bannersFor(s) { return s.arch ? (s.archLines || []).slice() : []; }

  // ---- rules: battle.js calls rule(s, hook, ...) at these points; every rule is deterministic (state rng) ----
  function strongest(S) { let bl = -1, bv = -1; S.lanes.forEach((u, l) => { if (u && u.guard > 0 && u.power * 2 + u.guard > bv) { bv = u.power * 2 + u.guard; bl = l; } }); return bl; }
  function rule(s, hook, a, b, c) {
    const R = s.arch; if (!R) return undefined;
    const BT = SB.battle;
    switch (hook) {
      case 'turn': {   // after Starlight is set, before the Archon plans (a = event list)
        if (R.ascend) s.e.sl += 1;
        R.hideLeft = R.sign === 'taurus' && !R.beastFell && s.e.lanes.some(u => u && u.uid === R.beastUid) ? 2 : 0;
        if (R.sign === 'capricorn') { R.sealed = (s.turn + (s.seed & 3)) % 3; a.push({ t: 'archSeal', lane: R.sealed }); }
        if (R.sign === 'virgo') {
          const l = strongest(s.p);
          if (l >= 0 && s.e.hand.length < BT.HAND_MAX) { const u = s.p.lanes[l]; s.e.hand.push({ uid: 'virgo' + s.turn + '_' + l, cardId: u.cardId, cost: 1 }); s.e.handCount = s.e.hand.length; a.push({ t: 'archCopy', cardId: u.cardId }); }
        }
        if (R.sign === 'pisces' && s.turn % 2 === 0 && s.p.hand.length > 1) {
          const i = Math.floor(BT._rnd(s) * s.p.hand.length), h = s.p.hand.splice(i, 1)[0];
          s.p.deck.push({ uid: h.uid, cardId: h.cardId, loaner: h.loaner, seasonTrue: h.seasonTrue, starTrue: h.starTrue, marks: h.marks, markKinds: h.markKinds });
          s.p.handCount = s.p.hand.length; s.p.deckCount = s.p.deck.length;
          a.push({ t: 'archSink', uid: h.uid, cardId: h.cardId });
        }
        return undefined;
      }
      case 'unit': {   // a new unit (a = side, b = unit): Archon creature boosts
        if (a !== 'e' || b.cardId === (ARCHONS[R.id] || {}).beast.id) return undefined;
        if (R.sign === 'aries' && b.traits.indexOf('firststrike') < 0) b.traits.push('firststrike');
        if (R.sign === 'leo') b.archP = FIRE_SIGNS.indexOf(s.sky && s.sky.sun && s.sky.sun.season) >= 0 ? 2 : 1;
        if (R.sign === 'aquarius' && b.element === 'air') b.archP = 1;
        return undefined;
      }
      case 'favour': {   // weather favour for a side (a = side): Aquarius takes it from you
        return R.sign === 'aquarius' && a === 'p';
      }
      case 'sealed': return R.sign === 'capricorn' && R.sealed === a;   // a = lane
      case 'leaderDmg': {   // damage about to hit the Archon (a = amount) -> amount left
        if (R.sign === 'taurus' && R.hideLeft > 0 && a > 0) { const k = Math.min(R.hideLeft, a); R.hideLeft -= k; b.push({ t: 'archAbsorb', amount: k }); return a - k; }
        return a;
      }
      case 'noHeal': return R.sign === 'scorpio' && a === 'p';   // Tide healing for side a
      case 'clash': {   // end of the clash, before shatters (a = event list)
        const ev = a;
        if (R.sign === 'sagittarius') {
          const l = strongest(s.p);
          if (l >= 0) { const d = b(s, 'p', l, 2, 'e', true); ev.push({ t: 'hit', from: { side: 'e', lane: null, archon: true }, to: { side: 'p', lane: l }, amount: d, edge: false, pierce: 0, arch: 'arrow' }); }
        }
        if (R.sign === 'scorpio') s.p.lanes.forEach((u, l) => { if (u && u.guard > 0) { const d = b(s, 'p', l, 1, 'e', true); ev.push({ t: 'hit', from: { side: 'e', lane: null, archon: true }, to: { side: 'p', lane: l }, amount: d, edge: false, pierce: 0, arch: 'venom' }); } });
        if (R.sign === 'libra') {
          const sum = side => s[side].lanes.reduce((x, u) => x + (u ? Math.max(0, u.guard) : 0), 0);
          if (sum('p') > sum('e')) s.p.lanes.forEach((u, l) => { if (u && u.guard > 0) { const d = b(s, 'p', l, 1, 'e', true); ev.push({ t: 'hit', from: { side: 'e', lane: null, archon: true }, to: { side: 'p', lane: l }, amount: d, edge: false, pierce: 0, arch: 'scale' }); } });
        }
        if (R.sign === 'cancer' && s.e.hp > 0 && !R.beastFell && s.e.lanes.some(u => u && u.uid === R.beastUid)) c(s, 'e', 3, ev);
        return undefined;
      }
      case 'phase': {   // after leader damage, before the result (a = event list): health breaks
        const ev = a;
        if (R.beastUid && !R.beastFell && !s.e.lanes.some(u => u && u.uid === R.beastUid)) { R.beastFell = s.turn; ev.push({ t: 'archBeast', fell: true }); }
        while (R.phase < R.breaks.length) {
          const floor = Math.round(s.e.maxHp * R.breaks[R.phase]);
          if (s.e.hp > floor) break;
          R.lostToBreaks += floor - Math.max(0, s.e.hp);
          s.e.hp = floor;
          R.phase++;
          if (R.phase >= R.breaks.length) R.ascend = true;
          ev.push({ t: 'archPhase', phase: R.phase, hp: s.e.hp, ascend: R.ascend });
          break;   // one break per clash: the rest of the damage is lost
        }
        return undefined;
      }
      default: return undefined;
    }
  }

  SB.archons = {
    ALL: ARCHONS, ORDER: ORDER, COURTS: COURTS, DECREES: DECREES, POWER_TEXT: POWER_TEXT,
    get: id => ARCHONS[id] || null, is: id => !!ARCHONS[id], stageOf: stageOf, skyFor: skyFor,
    setup: setup, rule: rule, bannersFor: bannersFor, registerCards: registerCards, registerDecrees: registerDecrees
  };
  registerCards();
  registerDecrees();
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
