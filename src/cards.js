/* Skybind cards (agent B): every card's data, rules text, starter lists, instances, merges and deck rating.
   Pure: runs in Node and the browser. Names, numbers and rules text live only here (contract section 3). */
(function (SB) {
  'use strict';

  // ---- Traits: id -> { name, text } (detail card can show these) ----
  const TRAITS = {
    charge: { name: 'Charge', text: '+2 power on the turn it lands.' },
    bulwark: { name: 'Bulwark', text: 'Takes 1 less damage.' },
    resound: { name: 'Resound', text: 'On landing, 2 damage to the enemy leader (wild: 1 to the creature opposite).' },
    tide: { name: 'Tide', text: 'Heals itself 1 after each clash.' },
    pierce: { name: 'Pierce', text: 'Damage past the guard it hits carries on to the enemy leader.' },
    firststrike: { name: 'First Strike', text: 'Hits first in its lane; a creature it shatters never hits back.' },
    moonlit: { name: 'Moonlit', text: '+2 power at full moon.' },
    // Drift traits: the stronger version of each lineage trait
    starcharge: { name: 'Starcharge', text: '+3 power and First Strike on the turn it lands.' },
    aegis: { name: 'Aegis', text: 'Takes 2 less damage.' },
    chorus: { name: 'Chorus', text: 'On landing and after each clash, 1 damage to the enemy leader (wild: opposite).' },
    deeptide: { name: 'Deep Tide', text: 'After each clash, heals itself 2 and your leader 1.' }
  };

  // ---- Base numbers by tier (tuned with the Node bot, see tools/b-bot-report.md) ----
  const TIER = {
    1: { cost: 1, power: 3, guard: 3 },
    2: { cost: 3, power: 4, guard: 6 },
    3: { cost: 5, power: 7, guard: 10 },
    drift: { cost: 5, power: 8, guard: 10 },
    // v0.4.0 Star form: two identical tier 3s. Cost stays 5 so it can still land on turn 5 of a five-turn wild fight
    // (Starlight caps at 6); it is a bigger step than tier 2 -> 3 and above Drift, and weighs 4.2 in Deck Power.
    star: { cost: 5, power: 9, guard: 13 }
  };
  const STAR = { aries: ['starram', 'Ramnova Star'], taurus: ['starbull', 'Bulltitan Star'], gemini: ['startwin', 'Twintempest Star'], cancer: ['starshell', 'Carapax Star'] };

  const LINE = [
    // lineage, element, lineage trait, drift trait, [id, name] for tier 1, 2, 3, drift
    ['aries', 'fire', 'charge', 'starcharge', ['ramspark', 'Ramspark'], ['ramblaze', 'Ramblaze'], ['ramnova', 'Ramnova'], ['driftram', 'Driftram']],
    ['taurus', 'earth', 'bulwark', 'aegis', ['bullmoss', 'Bullmoss'], ['bullgrove', 'Bullgrove'], ['bulltitan', 'Bulltitan'], ['driftbull', 'Driftbull']],
    ['gemini', 'air', 'resound', 'chorus', ['twinwisp', 'Twinwisp'], ['twingale', 'Twingale'], ['twintempest', 'Twintempest'], ['driftwin', 'Driftwin']],
    ['cancer', 'water', 'tide', 'deeptide', ['shellmoon', 'Shellmoon'], ['tidecrest', 'Tidecrest'], ['abyssalcarapax', 'Abyssal Carapax'], ['driftshell', 'Driftshell']]
  ];

  // Rules text (each under 90 characters; b-test.js checks it).
  const SHORT = {
    charge: 'Charge: +2 power on the turn it lands.',
    bulwark: 'Bulwark: takes 1 less damage.',
    resound: 'Resound: on landing, 2 damage to the enemy leader (wild: 1 to the creature opposite).',
    tide: 'Tide: heals itself 1 after each clash.'
  };
  const PIERCE_TEXT = {
    charge: 'Charge: +2 power on landing. Pierce: extra damage hits the leader.',
    bulwark: 'Bulwark: takes 1 less damage. Pierce: extra damage hits the leader.',
    resound: 'Resound: landing deals 2 to the leader (wild: 1 to opposite). Pierce.',
    tide: 'Tide: heals itself 1 after each clash. Pierce: extra damage hits the leader.',
    starcharge: 'Starcharge: +3 power and hits first on the turn it lands. Pierce.',
    aegis: 'Aegis: takes 2 less damage. Pierce: extra damage hits the leader.',
    chorus: 'Chorus: 1 to the leader on landing and each clash (wild: opposite). Pierce.',
    deeptide: 'Deep Tide: heals itself 2 and your leader 1 each clash. Pierce.'
  };

  const ALL = {};
  function base(o) {
    return Object.assign({
      id: '', kind: 'creature', name: '', lineage: null, tier: null, element: null,
      cost: 0, power: 0, guard: 0, traits: [], strike: false, target: null, targetMars: null,
      text: '', textMars: null, next: null, drift: null
    }, o);
  }

  LINE.forEach(function (L) {
    const lineage = L[0], element = L[1], trait = L[2], dtrait = L[3];
    const mk = function (pair, tier, next, drift) {
      const n = TIER[tier];
      const pierce = tier === 3 || tier === 'drift' || tier === 'star';
      const tr = tier === 'drift' || tier === 'star' ? dtrait : trait;
      ALL[pair[0]] = base({
        id: pair[0], name: pair[1], lineage: lineage, tier: tier, element: element,
        cost: n.cost, power: n.power, guard: n.guard,
        traits: pierce ? [tr, 'pierce'] : [tr],
        text: pierce ? PIERCE_TEXT[tr] : SHORT[tr],
        next: next, drift: drift
      });
    };
    mk(L[4], 1, L[5][0], null);
    mk(L[5], 2, L[6][0], L[7][0]);
    mk(L[6], 3, STAR[lineage][0], null);
    mk(STAR[lineage], 'star', null, null);
    mk(L[7], 'drift', null, null);
  });

  ALL.voltjay = base({
    id: 'voltjay', name: 'Voltjay', lineage: 'storm', tier: 1, element: 'air', cost: 2, power: 3, guard: 3,
    traits: ['firststrike'], text: 'First Strike: hits first; a creature it shatters never hits back.'
  });
  ALL.lunahare = base({
    id: 'lunahare', name: 'Lunahare', lineage: 'moon', tier: 1, element: 'moon', cost: 2, power: 2, guard: 4,
    traits: ['moonlit'], text: 'Moonlit: +2 power at full moon.'
  });

  // ---- Tactics ----
  function tactic(o) { ALL[o.id] = base(Object.assign({ kind: 'tactic' }, o)); }
  tactic({ id: 'skyfallshard', name: 'Skyfall Shard', cost: 2, strike: true, target: 'enemyCreature', targetMars: 'ownCreature',
    text: 'Strike: 3 damage to one enemy creature.', textMars: 'Mars retrograde: +3 guard to one of your creatures.' });
  tactic({ id: 'meteorlance', name: 'Meteor Lance', cost: 3, strike: true, target: 'enemyLeader', targetMars: 'none',
    text: 'Strike: 4 damage to the enemy leader.', textMars: 'Mars retrograde: heal your leader 4.' });
  tactic({ id: 'tideguard', name: 'Tide Guard', cost: 1, target: 'ownCreature', text: '+3 guard to one of your creatures.' });
  tactic({ id: 'guststep', name: 'Gust Step', cost: 1, target: 'ownCreatureAndEmptyLane', text: 'Move one of your creatures to an empty lane.' });
  tactic({ id: 'flarenova', name: 'Flare Nova', cost: 4, strike: true, target: 'none', targetMars: 'none',
    text: 'Strike: 2 damage to every enemy creature.', textMars: 'Mars retrograde: +2 guard to each of your creatures.' });
  tactic({ id: 'starchart', name: 'Star Chart', cost: 1, target: 'none', text: 'Draw 2 cards.' });

  // Tactic effect numbers (battle.js reads these; one place to tune).
  const TACTIC_FX = {
    skyfallshard: { dmg: 3, marsGuard: 3 },
    meteorlance: { leaderDmg: 4, marsHeal: 4 },
    tideguard: { guard: 3 },
    guststep: {},
    flarenova: { dmgAll: 2, marsGuardAll: 2 },
    starchart: { draw: 2 }
  };

  // Trait numbers (battle.js reads these; one place to tune).
  const TRAIT_FX = { charge: 2, starcharge: 3, bulwark: 1, aegis: 2, resound: 2, resoundWild: 1, chorus: 1, tide: 1, deeptide: 2, deeptideLeader: 1, moonlit: 2 };

  const STARTER_CREATURES = ['ramspark', 'ramspark', 'ramspark', 'bullmoss', 'bullmoss', 'bullmoss',
    'twinwisp', 'twinwisp', 'twinwisp', 'shellmoon', 'shellmoon', 'shellmoon'];
  const STARTER_TACTICS = ['skyfallshard', 'meteorlance', 'tideguard', 'tideguard', 'guststep', 'starchart', 'starchart', 'starchart'];

  // ---- Instances ----
  function halvesOf(skyDay, body) {
    if (!skyDay) return null;
    body = body === 'sun' ? 'sun' : 'moon';
    try {
      if (SB.sky && typeof SB.sky.halves === 'function') {
        const h = SB.sky.halves(skyDay, body);
        if (h && (h.season || h.star)) return { season: h.season || null, star: h.star || null };
      }
    } catch (e) { /* stub or missing sky: fall through */ }
    const b = skyDay[body];
    if (b && (b.season || b.star)) return { season: b.season || null, star: b.star || null };
    return null;
  }
  function trueOf(lineage, halves) {
    if (!halves) return { seasonTrue: false, starTrue: false };
    try {
      if (SB.sky && typeof SB.sky.isTrue === 'function') {
        const t = SB.sky.isTrue(lineage, halves);
        if (t && typeof t.seasonTrue === 'boolean') return { seasonTrue: t.seasonTrue, starTrue: !!t.starTrue };
      }
    } catch (e) { /* fall through */ }
    const L = SB.LINEAGES && SB.LINEAGES[lineage];
    if (!L) return { seasonTrue: false, starTrue: false };
    return { seasonTrue: halves.season === L.season, starTrue: halves.star === L.star };
  }

  // ---- Sky marks (agent F): a creature caught while a marked sky event runs (meteor shower, eclipse,
  // supermoon, equinox/solstice festival, Blue Moon, planet conjunction, Ophiuchus season) keeps that
  // event's id in marks ('meteor-2027-perseids') and its kind in markKinds ('meteor'). Marks are kept
  // through merges (union of both parents). A marked creature gets +MARK_GUARD guard in battle.
  const MARK_GUARD = 1;
  function marksOf(skyDay) {
    const out = { marks: [], markKinds: [] };
    if (!skyDay || !skyDay.events) return out;
    try { if (SB.sky && typeof SB.sky.marksFor === 'function') return SB.sky.marksFor(skyDay); } catch (e) { /* fall through */ }
    skyDay.events.forEach(function (ev) {
      if (!ev || !ev.mark) return;
      if (out.marks.indexOf(ev.id) < 0) out.marks.push(ev.id);
      if (out.markKinds.indexOf(ev.mark) < 0) out.markKinds.push(ev.mark);
    });
    return out;
  }
  function unionList(a, b) { const out = (a || []).slice(); (b || []).forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); }); return out; }
  function isMarked(x) { return !!(x && x.marks && x.marks.length); }

  // makeInstance(cardId, skyDay|null, body 'sun'|'moon', { uid, loaner, date })
  function makeInstance(cardId, skyDay, body, opts) {
    opts = opts || {};
    const def = ALL[cardId];
    const h = halvesOf(skyDay, body);
    const t = def ? trueOf(def.lineage, h) : { seasonTrue: false, starTrue: false };
    const mk = opts.loaner ? { marks: [], markKinds: [] } : marksOf(skyDay);   // projections never carry marks
    return {
      uid: opts.uid || SB.util.uid(),
      cardId: cardId,
      seasonSign: h ? h.season : null,
      starSign: h ? h.star : null,
      seasonTrue: t.seasonTrue,
      starTrue: t.starTrue,
      caughtAt: (skyDay && skyDay.date) || opts.date || SB.util.dateKey(),
      loaner: !!opts.loaner,
      marks: mk.marks,
      markKinds: mk.markKinds
    };
  }

  const MERGE_COST = { 1: 40, 2: 150, drift: 250, star: 400 };
  // -> { ok, resultId, cost, drift, reason, free?, altId?/altCost? (tier 3 shown beside a Drift result),
  //      driftId?/driftMissing? (tier 2 merges that could have been Drift: 'the Season half' | 'the Star half' | 'both halves') }
  function mergeCheck(a, b, state) {
    const no = (reason) => ({ ok: false, resultId: null, cost: 0, drift: false, reason: reason });
    if (!a || !b) return no('Pick two cards');
    if (a.uid && a.uid === b.uid) return no('Pick a second card');
    if (a.cardId !== b.cardId) return no('Only two copies of the same card merge');
    if (a.loaner || b.loaner) return no('Projections can\u2019t merge');
    const def = ALL[a.cardId];
    if (!def || def.kind !== 'creature') return no('Only creatures merge');
    if (!def.next) return no(def.tier === 'drift' ? 'Drift forms are final' : def.tier === 'star' ? 'Star forms are final' : 'This card doesn\u2019t merge');
    if (def.tier === 3) return { ok: true, resultId: def.next, cost: MERGE_COST.star, drift: false, star: true, reason: '' };
    if (def.tier === 1) {
      const free = !(state && state.firstMergeDone);
      return { ok: true, resultId: def.next, cost: free ? 0 : MERGE_COST[1], drift: false, reason: free ? 'First merge is free' : '', free: free };
    }
    if (def.tier === 2) {
      const season = !!(a.seasonTrue || b.seasonTrue), star = !!(a.starTrue || b.starTrue);
      if (def.drift && season && star) {
        const dm = driftMult(state);
        const r = { ok: true, resultId: def.drift, cost: Math.round(MERGE_COST.drift * dm), drift: true, reason: '', altId: def.next, altCost: MERGE_COST[2] };
        if (dm < 1) { r.eclipse = true; r.fullCost = MERGE_COST.drift; r.reason = 'Eclipse day: Drift merges cost half'; }
        return r;
      }
      const missing = !season && !star ? 'both halves' : !season ? 'the Season half' : 'the Star half';
      return { ok: true, resultId: def.next, cost: MERGE_COST[2], drift: false, reason: '', driftMissing: missing, driftId: def.drift };
    }
    return no('This card doesn\u2019t merge');
  }

  // Drift merge cost multiplier from the sky: state.sky (a SkyDay; null = no sky) when given, else today's sky.
  function driftMult(state) {
    try {
      if (!SB.sky || typeof SB.sky.effects !== 'function') return 1;
      const sky = state && 'sky' in state ? state.sky : (typeof SB.sky.today === 'function' ? SB.sky.today() : null);
      if (!sky) return 1;
      const m = SB.sky.effects(sky).driftMergeMult;
      return typeof m === 'number' && m > 0 && m <= 1 ? m : 1;
    } catch (e) { return 1; }
  }

  function merge(a, b) {
    const c = mergeCheck(a, b, { firstMergeDone: true, sky: null });
    if (!c.ok) return null;
    return {
      uid: SB.util.uid(),
      cardId: c.resultId,
      seasonSign: a.seasonSign, starSign: a.starSign,
      seasonTrue: !!(a.seasonTrue || b.seasonTrue),
      starTrue: !!(a.starTrue || b.starTrue),
      caughtAt: a.caughtAt,
      loaner: false,
      marks: unionList(a.marks, b.marks),
      markKinds: unionList(a.markKinds, b.markKinds)
    };
  }

  // ---- Deck rating ----
  // rating = sum over cards of cost x weight. Creature weight by tier: 1 -> 1, 2 -> 1.5, 3 -> 2, drift -> 2.2;
  // specials (Voltjay, Lunahare) 1.2. Loaner projections count x LOANER_WEIGHT (they hit for 1 less).
  // Tactics weigh 1 per Starlight. Accepts cardIds, CardInstances, { uid, cardId }, or save deck strings
  // ('loaner:<cardId>:<n>', 'tactic:<cardId>:<n>').
  // star 4.2 (v0.4.1): a Star form counts a little more than the two tier 3s it was made from, so a merge never
  // lowers Deck Power (every other merge already raises it)
  const WEIGHT = { 1: 1, 2: 1.5, 3: 2, drift: 2.2, star: 4.2 };
  const LOANER_WEIGHT = 0.75, SPECIAL_WEIGHT = 1.2;
  function ratingOf(x) {
    let id = x, loaner = false;
    if (typeof x === 'string') {
      const p = x.split(':');
      if (p.length >= 2 && (p[0] === 'loaner' || p[0] === 'tactic')) { id = p[1]; loaner = p[0] === 'loaner'; }
    } else if (x && typeof x === 'object') { id = x.cardId; loaner = !!x.loaner; }
    const d = ALL[id];
    if (!d) return 0;
    if (d.kind === 'tactic') return d.cost;
    const w = (d.lineage === 'storm' || d.lineage === 'moon') ? SPECIAL_WEIGHT : (WEIGHT[d.tier] || 1);
    return d.cost * w * (loaner ? LOANER_WEIGHT : 1);
  }
  function deckRating(list) {
    let r = 0;
    (list || []).forEach(function (x) { r += ratingOf(x); });
    return Math.round(r * 10) / 10;
  }

  // ---- Computer deck builder (offered for SB.expedition.rivalDeck; agent A may use or ignore it) ----
  // buildDeck(targetRating, seed, { size: 20, tactics: 6, maxTier: 3, pool: [tacticIds] }) -> [cardIds]
  // Starts from tier 1 creatures of all four lineages plus tactics, then upgrades creatures one at a time
  // (tier 1 -> 2, then 2 -> 3) until the rating reaches the target, stopping when the next step would overshoot.
  function buildDeck(target, seed, opts) {
    opts = opts || {};
    const size = opts.size || 20, nTac = opts.tactics == null ? 6 : opts.tactics;
    const r = SB.util.rng(typeof seed === 'number' ? seed : SB.util.hash(seed || 'deck'));
    const maxTier = opts.maxTier || 3;
    const tacPool = opts.pool || ['skyfallshard', 'tideguard', 'starchart', 'skyfallshard', 'meteorlance', 'guststep', 'tideguard', 'flarenova'];
    const tacs = tacPool.slice(0, nTac);
    const lines = ['aries', 'taurus', 'gemini', 'cancer'];
    const t1 = { aries: 'ramspark', taurus: 'bullmoss', gemini: 'twinwisp', cancer: 'shellmoon' };
    const start = Math.floor(r() * 4);
    const cre = [];
    for (let i = 0; i < size - nTac; i++) cre.push(t1[lines[(i + start) % 4]]);
    const rate = function () { return deckRating(cre.concat(tacs)); };
    let n = 0;
    while (rate() > target && n++ < 20) {   // even the base is above target: cheaper tactics
      const i = tacs.findIndex(function (t) { return ALL[t].cost > 1; });
      if (i < 0) break;
      tacs[i] = 'starchart';
    }
    n = 0;
    while (rate() < target && n++ < 200) {
      const idx = SB.util.shuffle(cre.map(function (_, i) { return i; }), r);
      let up = false;
      for (const want of [1, 2]) {
        if (want === 2 && maxTier < 3) break;
        for (const i of idx) {
          const d = ALL[cre[i]];
          if (d.tier !== want || !d.next) continue;
          const before = rate(), old = cre[i];
          cre[i] = d.next;
          const after = rate();
          if (after - target > target - before) { cre[i] = old; continue; } // overshoots more than it helps
          up = true; break;
        }
        if (up) break;
      }
      if (!up) break;
    }
    return SB.util.shuffle(cre.concat(tacs), r);
  }

  SB.cards = {
    ALL: ALL, TRAITS: TRAITS, TIER: TIER, TACTIC_FX: TACTIC_FX, TRAIT_FX: TRAIT_FX, MERGE_COST: MERGE_COST, WEIGHT: WEIGHT, LOANER_WEIGHT: LOANER_WEIGHT,
    get: function (id) { return ALL[id] || null; },
    list: function (f) { return Object.keys(ALL).map(function (k) { return ALL[k]; }).filter(f || function () { return true; }); },
    STARTER_CREATURES: STARTER_CREATURES, STARTER_TACTICS: STARTER_TACTICS,
    makeInstance: makeInstance, mergeCheck: mergeCheck, merge: merge, MARK_GUARD: MARK_GUARD, isMarked: isMarked, marksOf: marksOf, deckRating: deckRating, ratingOf: ratingOf, buildDeck: buildDeck,
    // Rules text under a given sky (Mars retrograde swaps Strikes to their defensive text).
    textFor: function (id, sky) { const d = ALL[id]; if (!d) return ''; return (d.strike && sky && sky.retro && sky.retro.mars && d.textMars) ? d.textMars : d.text; },
    traitText: function (id) { const t = TRAITS[id]; return t ? t.name + ': ' + t.text : ''; }
  };
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
