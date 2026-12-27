// Agent A tests: sky.js, weather.js, expedition.js. Run:
//   cd /mnt/project-files/skybind/src && NODE_PATH=/home/user/sbwork/node_modules node tools/a-test.js
'use strict';
const path = require('path');
const src = path.join(__dirname, '..');
const SB = require(path.join(src, 'core.js'));
require(path.join(src, 'sky.js'));
require(path.join(src, 'weather.js'));
try { require(path.join(src, 'cards.js')); } catch (e) { console.log('(cards.js failed to load: ' + e.message + ')'); }
require(path.join(src, 'expedition.js'));
const U = SB.util, S = SB.sky, E = SB.expedition;

const rows = [];
function check(name, ok, detail) { rows.push({ name, ok: !!ok, detail: detail == null ? '' : String(detail) }); }
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
function runs(from, to, pred) {
  const out = []; let cur = null;
  for (let k = from; k <= to; k = U.addDays(k, 1)) {
    if (pred(k)) { if (!cur) cur = { start: k, end: k }; else cur.end = k; }
    else if (cur) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out;
}
function hr() { return process.hrtime.bigint(); }
function msSince(t) { return Number(hr() - t) / 1e6; }

// ---------- timings (cold first) ----------
let t = hr();
const d = S.day('2026-12-26');
const cold = msSince(t);

// ---------- 1. the plan's example day ----------
const mars = d.planets.find(p => p.id === 'mars'), saturn = d.planets.find(p => p.id === 'saturn');
check('26 Dec 2026 Sun capricorn / sagittarius', d.sun.season === 'capricorn' && d.sun.star === 'sagittarius', d.sun.season + '/' + d.sun.star);
check('26 Dec 2026 Moon leo / cancer', d.moon.season === 'leo' && d.moon.star === 'cancer', d.moon.season + '/' + d.moon.star);
check('26 Dec 2026 Moon ~0.91 lit, waning gibbous', near(d.moon.lit, 0.91, 0.01) && d.moon.phaseName === 'waning gibbous', d.moon.lit + ' ' + d.moon.phaseName);
check('26 Dec 2026 Mars virgo / leo', mars.season === 'virgo' && mars.star === 'leo', mars.season + '/' + mars.star);
check("26 Dec 2026 Saturn's star is pisces (not cetus)", saturn.star === 'pisces', saturn.season + '/' + saturn.star);
check('26 Dec 2026 discount = water (Cancer)', d.discountElement === 'water' && d.roamElement === 'water' && d.seasonTheme === 'capricorn', d.discountElement);
check('nextEvents: 1-4 upcoming, sorted, after the snapshot', d.nextEvents.length >= 1 && d.nextEvents.length <= 4 &&
  d.nextEvents.every((e, i, a) => e.at > d.at && (!i || a[i - 1].at <= e.at) && e.text && e.dateKey), d.nextEvents.map(e => e.dateKey + ' ' + e.text).join(' | '));
const offs = Object.values(d.drift.offsets);
check('Drift: precession ~24 deg, offsets 18-39 deg', near(d.drift.precessionDeg, 24.1, 0.3) && offs.length === 12 && offs.every(o => o >= 17 && o <= 39),
  'prec ' + d.drift.precessionDeg + ', aries ' + d.drift.offsets.aries + ', taurus ' + d.drift.offsets.taurus + ', gemini ' + d.drift.offsets.gemini + ', cancer ' + d.drift.offsets.cancer);

// ---------- 2. retrogrades 2027 (noon snapshots) ----------
const merc = runs('2027-01-01', '2027-12-31', k => S.day(k).retro.mercury);
const mercWant = [['2027-02-11', '2027-03-05'], ['2027-06-12', '2027-07-06'], ['2027-10-09', '2027-10-30']];
check('Mercury retrograde 2027: 3 windows', merc.length === 3, merc.map(r => r.start + '..' + r.end).join(', '));
mercWant.forEach((w, i) => {
  const r = merc[i];
  check('Mercury window ' + (i + 1) + ' ~' + w[0].slice(5) + '..' + w[1].slice(5) + ' (+-2 d)',
    r && Math.abs(dayDiff(r.start, w[0])) <= 2 && Math.abs(dayDiff(r.end, w[1])) <= 2, r ? r.start + '..' + r.end : 'missing');
});
const marsR = runs('2026-12-01', '2027-12-31', k => S.day(k).retro.mars);
check('Mars retrograde ~12 Jan..2 Apr 2027 (+-1 d)', marsR.length === 1 && Math.abs(dayDiff(marsR[0].start, '2027-01-12')) <= 1 && Math.abs(dayDiff(marsR[0].end, '2027-04-02')) <= 1,
  marsR.map(r => r.start + '..' + r.end).join(', '));
check('Mars retro flag on 2027-02-15, off on 2027-05-01', S.day('2027-02-15').retro.mars && !S.day('2027-05-01').retro.mars);

// ---------- 3. eclipses 2027 ----------
const ecl = S._eclipses(2027);
const eclStr = ecl.map(e => e.peak.slice(0, 10) + ' ' + e.subtype + ' ' + e.kind).join(', ');
check('2027 eclipses: 5 found', ecl.length === 5, eclStr);
check('2027: 6 Feb annular solar, 2 Aug total solar', ecl.some(e => e.peak.startsWith('2027-02-06') && e.kind === 'solar' && e.subtype === 'annular') &&
  ecl.some(e => e.peak.startsWith('2027-08-02') && e.kind === 'solar' && e.subtype === 'total'));
check('2027: three penumbral lunar eclipses', ecl.filter(e => e.kind === 'lunar' && e.subtype === 'penumbral').length === 3);
check('sky.day(2027-02-06).eclipse = solar annular', S.day('2027-02-06').eclipse && S.day('2027-02-06').eclipse.kind === 'solar' && S.day('2027-02-06').eclipse.subtype === 'annular');
check('sky.day(2027-02-05).eclipse = null', S.day('2027-02-05').eclipse === null);

// ---------- 4. Ophiuchus window ----------
const oph = S.day('2027-06-01').ophiuchus;
check('Ophiuchus window 2027 ~30 Nov..18 Dec', oph.start === '2027-11-30' && oph.end === '2027-12-18', oph.start + '..' + oph.end + ' (' + oph.startAt + ' .. ' + oph.endAt + ')');
check('2027-12-05: Sun among Ophiuchus, sunIn true', S.day('2027-12-05').sun.star === 'ophiuchus' && S.day('2027-12-05').ophiuchus.sunIn);
check('Moon in Ophiuchus -> discountElement null', (() => {
  const k = runs('2027-01-01', '2027-03-01', k => S.day(k).moon.star === 'ophiuchus')[0];
  return k && S.day(k.start).discountElement === null && S.day(k.start).roamElement === null;
})());

// ---------- 5. constellation boundaries along the ecliptic of date ----------
const B = S._boundaries(2027);
const bAt = id => (B.find(b => b.id === id) || {}).lon;
[['aries', 29.1], ['taurus', 53.8], ['gemini', 90.55], ['cancer', 118.4], ['leo', 138.45]].forEach(([id, want]) => {
  check('Boundary: ' + id + ' starts at ~' + want, near(bAt(id), want, 0.15), bAt(id) && bAt(id).toFixed(2));
});
const ms27 = Date.UTC(2027, 6, 1);
check('Lookup either side of the boundaries (Rotation_ECT_EQJ)',
  S._starOfLon(28.9, ms27) === 'pisces' && S._starOfLon(29.3, ms27) === 'aries' && S._starOfLon(53.6, ms27) === 'aries' && S._starOfLon(54.0, ms27) === 'taurus' &&
  S._starOfLon(90.4, ms27) === 'taurus' && S._starOfLon(90.7, ms27) === 'gemini' && S._starOfLon(118.2, ms27) === 'gemini' && S._starOfLon(118.6, ms27) === 'cancer' &&
  S._starOfLon(138.3, ms27) === 'cancer' && S._starOfLon(138.6, ms27) === 'leo');
check('Ecliptic crosses exactly the 13 constellations', B.length === 13 && SB.CONSTELLATIONS.every(c => B.some(b => b.id === c.id)), B.map(b => b.id + ' ' + b.lon.toFixed(2)).join(', '));

// ---------- 6. nextWindow ----------
let nwOk = true, nwDetail = [];
const L = ['aries', 'taurus', 'gemini', 'cancer'];
t = hr();
let nwMax = 0;
for (const body of ['sun', 'moon']) for (const l of L) for (const half of ['season', 'star']) {
  const t0 = hr();
  const w = S.nextWindow(l, half, '2026-12-26', body);
  nwMax = Math.max(nwMax, msSince(t0));
  const isT = k => { const h = S.halves(S.day(k), body); const r = S.isTrue(l, h); return half === 'star' ? r.starTrue : r.seasonTrue; };
  const good = w && w.start >= '2026-12-26' && w.start <= w.end && isT(w.start) && isT(w.end) && !isT(U.addDays(w.end, 1)) &&
    (w.start === '2026-12-26' || !isT(U.addDays(w.start, -1)));
  if (!good) nwOk = false;
  if (body === 'sun' || l === 'aries') nwDetail.push(body + ' ' + l + ' ' + half + ' ' + (w ? w.start.slice(5) + '..' + w.end.slice(5) : 'null'));
}
check('nextWindow: 16 windows true inside, false just outside', nwOk, nwDetail.join('; '));
const sunAries = S.nextWindow('aries', 'season', '2026-12-26', 'sun');
check('Sun Aries season window 2027 ~21 Mar..19 Apr', sunAries && Math.abs(dayDiff(sunAries.start, '2027-03-21')) <= 1 && Math.abs(dayDiff(sunAries.end, '2027-04-19')) <= 1, JSON.stringify(sunAries));
const moonW = S.nextWindow('taurus', 'star', '2027-01-01', 'moon');
check('Moon window length 1-4 days', moonW && dayDiff(moonW.end, moonW.start) >= 0 && dayDiff(moonW.end, moonW.start) <= 4, JSON.stringify(moonW));
check('nextWindow unknown lineage -> null', S.nextWindow('storm', 'star', '2026-12-26') === null);

// ---------- 7. helpers ----------
check('halves default moon, sun on request', JSON.stringify(S.halves(d)) === '{"season":"leo","star":"cancer"}' && S.halves(d, 'sun').star === 'sagittarius');
check('isTrue', S.isTrue('cancer', { season: 'leo', star: 'cancer' }).starTrue && !S.isTrue('cancer', { season: 'leo', star: 'cancer' }).seasonTrue);
check('shareLine matches the plan', S.shareLine(d, 'rain', 3, 4) === 'Skybind · 26 Dec · Moon in Leo, among the stars of Cancer · waning gibbous · rain · 3 kept · 4 bound' &&
  S.shareLine(d, 'rain', null) === 'Skybind · 26 Dec · Moon in Leo, among the stars of Cancer · waning gibbous · rain', S.shareLine(d, 'rain', 3, 4));
const cd = S.countdown(new Date('2026-12-26T20:00:00Z'));
check('countdown: next Moon change from 20:00 UTC', /^Moon leaves the stars of Cancer in 7 h$/.test(cd.text), cd.text + ' @ ' + cd.at);
const readings = new Set();
for (let i = 0; i < 120; i++) readings.add(S.reading(S.day(U.addDays('2027-01-01', i))).replace(/[A-Z][a-z]+/g, 'X').slice(0, 30));
check('reading: several templates, never advice', readings.size >= 5 && [...Array(120)].every((_, i) => !/\byou should\b|\btry to\b|\bmake sure\b/i.test(S.reading(S.day(U.addDays('2027-01-01', i))))), readings.size + ' shapes; ' + S.reading(d));
check('label', S.label('capricornus') === 'Capricornus' && S.label('scorpio') === 'Scorpio' && S.label('ophiuchus') === 'Ophiuchus');

// ---------- 8. test flags ----------
S.setTest({ forceFull: true, forceMercury: true, forceMars: true });
const f = S.day('2026-12-26');
S.setTest({ forceFull: false, forceNew: true, forceMercury: false, forceMars: false });
const nw = S.day('2026-12-26');
S.setTest({ forceFull: false, forceNew: false, offsetDays: 3 });
const off = S.today();
S.setTest({ offsetDays: 0 });
check('setTest forces flags and sets forced', f.moon.isFull && f.retro.mercury && f.retro.mars && f.forced.full && f.forced.mercury && f.moon.phaseName === 'full moon' &&
  nw.moon.isNew && !nw.moon.isFull && nw.forced.new && !S.day('2026-12-26').moon.isFull && !S.day('2026-12-26').forced.full);
check('today() honours offsetDays', off.date === U.addDays(U.dateKey(new Date()), 3), off.date);
check('returned days are copies', (() => { const a = S.day('2026-12-26'); a.moon.star = 'x'; return S.day('2026-12-26').moon.star === 'cancer'; })());

// ---------- 9. weather ----------
const W = SB.weather;
W._clear();
check('weather: 9 kinds, favours', W.KINDS.length === 9 && W.favours('rain') === 'water' && W.favours('storm') === 'air' && W.favours('fog') === 'earth' && W.favours('heat') === 'fire' && W.favours('mild') === null && W.isStorm('storm'));
check('weather: default mild unlocked', JSON.stringify(W.get('2026-12-26')) === '{"kind":"mild","locked":false,"source":"manual"}');
check('weather: set locks for the day', W.set('2026-12-26', 'rain') && !W.set('2026-12-26', 'heat') && W.get('2026-12-26').kind === 'rain' && W.get('2026-12-26').locked && W.get('2026-12-27').kind === 'mild');
check('weather: bad kind refused; live null', !W.set('2026-12-28', 'hail') && W.live === null);
W._clear();

// ---------- 10. roaming odds ----------
let sumOk = true, ophEven = null;
for (let i = 0; i < 365; i++) {
  const sd = S.day(U.addDays('2027-01-01', i));
  for (const k of W.KINDS) {
    const o = E.roamOdds(sd, k.id);
    const s = Object.values(o).reduce((a, b) => a + b, 0);
    if (Math.abs(s - 1) > 1e-9 || Object.values(o).some(v => v < 0)) sumOk = false;
    // (agent F) sky events can bring Voltjay (air festival, Mercury station) and Lunahare (full moon, Blue Moon, lunar eclipse)
    const fx = S.effects(sd);
    if (('storm' in o) !== (k.id === 'storm' || !!(fx.spawn && fx.spawn.voltjay))) sumOk = false;
    if (('moon' in o) !== !!(fx.spawn && fx.spawn.lunahare)) sumOk = false;
  }
  if (!ophEven && sd.moon.star === 'ophiuchus' && !sd.moon.isFull) ophEven = E.roamOdds(sd, 'mild');
}
check('roamOdds sum to 1 (365 days x 9 weathers); storm/moon keys only when due', sumOk);
check('roamOdds: Moon in Cancer, mild -> cancer 0.40, rest 0.20', (o => near(o.cancer, 0.4, 1e-9) && ['aries', 'taurus', 'gemini'].every(k => near(o[k], 0.2, 1e-9)))(E.roamOdds(d, 'mild')));
check('roamOdds: rain adds 25% to cancer (0.65)', near(E.roamOdds(d, 'rain').cancer, 0.65, 1e-9), JSON.stringify(E.roamOdds(d, 'rain')));
check('roamOdds: Ophiuchus + mild -> even', ophEven && Object.values(ophEven).every(v => near(v, 0.25, 1e-9)), JSON.stringify(ophEven));

// ---------- 11. maps ----------
const deck = (SB.cards ? SB.cards.STARTER_CREATURES : []).map((c, i) => 'loaner:' + c + ':' + i).concat((SB.cards ? SB.cards.STARTER_TACTICS : []).map((c, i) => 'tactic:' + c + ':' + i));
let mapOk = true, mapWhy = '', detOk = true, distinct = new Set();
for (let i = 0; i < 365 && mapOk; i++) {
  const key = U.addDays('2027-01-01', i), sd = S.day(key);
  for (const daily of [true, false]) for (const weather of ['mild', 'storm']) {
    const ex = E.create({ dateKey: key, daily, skyDay: sd, weather, expeditionIndex: 3 });
    const n = daily ? 7 : 4;
    const fail = why => { if (mapOk) { mapOk = false; mapWhy = key + ' ' + (daily ? 'daily ' : 'free ') + weather + ': ' + why; } };
    if (ex.steps.length !== n) fail('steps ' + ex.steps.length);
    const last = ex.steps[n - 1];
    if (last.length !== 1 || last[0].type !== 'boss') fail('last step not one boss');
    ex.steps.slice(0, n - 1).forEach((row, s) => {
      if (row.length < 2 || row.length > 3) fail('step ' + s + ' has ' + row.length);
      row.forEach(nd => { if (nd.links.length < 1 || nd.links.length > 2 || nd.links.some(x => x < 0 || x >= ex.steps[s + 1].length)) fail('links ' + nd.id); });
    });
    // reachability
    let reach = new Set(ex.steps[0].map(x => x.id));
    for (let s = 0; s < n - 1; s++) ex.steps[s].forEach(nd => { if (reach.has(nd.id)) nd.links.forEach(j => reach.add(ex.steps[s + 1][j].id)); });
    if (reach.size !== ex.steps.reduce((a, r) => a + r.length, 0)) fail('unreachable node');
    const all = [].concat(...ex.steps), cnt = ty => all.filter(x => x.type === ty).length;
    if (daily && (cnt('rival') < 1 || cnt('rival') > 2)) fail('rivals ' + cnt('rival'));   // agent F balance: 1 rival, a second on half the dates
    if (cnt('shrine') < 1 || cnt('shrine') > 2) fail('shrines ' + cnt('shrine'));
    if (weather !== 'storm' && cnt('storm')) fail('storm node without storm');
    if (weather === 'storm' && !cnt('storm')) fail('no storm node in storm');
    if (cnt('wild') + cnt('storm') <= all.length / 2) fail('wild is not most');
    if (ex.steps[0].some(x => x.type !== 'wild')) fail('step 0 not all wild');
    const again = E.create({ dateKey: key, daily, skyDay: sd, weather, expeditionIndex: 3 });
    if (JSON.stringify(again.steps) !== JSON.stringify(ex.steps)) detOk = false;
    if (daily && weather === 'mild') distinct.add(JSON.stringify(ex.steps.map(r => r.map(x => x.type + x.links))));
  }
}
check('maps (365 dates x daily/free x mild/storm): shape, links, reachability, node mix', mapOk, mapWhy);
check('maps deterministic per date; dates differ', detOk && distinct.size > 300, distinct.size + ' distinct daily maps in 365 days');

// ---------- 12. foes, rewards, first run ----------
function walk(ex, r, onNode) {
  while (!ex.done) {
    const ch = E.choices(ex);
    if (!ch.length) break;
    const nd = E.enter(ex, ch[Math.floor(r() * ch.length)].index);
    onNode(nd);
  }
}
let firstOk = true;
for (let i = 0; i < 200; i++) {
  const key = U.addDays('2027-01-01', i);
  const ex = E.create({ dateKey: key, daily: true, skyDay: S.day(key), weather: i % 5 ? 'mild' : 'storm', firstRun: true, expeditionIndex: 1 });
  const r = U.rng(i + 1);
  let wild = 0, rams = 0;
  walk(ex, r, nd => {
    if (nd.type === 'shrine') { E.finishNode(ex, nd, 'heal'); return; }
    const cfg = E.battleConfig(ex, nd, { leader: 'vivi', deck });
    if (cfg.mode === 'wild') { wild++; if (wild <= 3 && cfg.foe.wild.some(w => w.cardId === 'ramspark')) rams++; if (!cfg.sky || !cfg.weather || !cfg.gentle) firstOk = false; }
    E.finishNode(ex, nd, { result: 'win', hpLeft: ex.hp, bound: [] });
  });
  if (rams < 2) firstOk = false;
}
check('first run: 2 Ramsparks in the first 3 wild fights; sky and weather on (gentle: boosts help the player only)', firstOk);

let t2 = 0, t1 = 0, t2f = 0, t1f = 0, luna = 0, lunaFull = 0, storm = 0, stormNodes = 0, foeCountOk = true, halvesOk = true;
for (let i = 0; i < 365; i++) {
  const key = U.addDays('2027-01-01', i), sd = S.day(key);
  for (const weather of ['mild', 'storm']) {
    const ex = E.create({ dateKey: key, daily: true, skyDay: sd, weather, expeditionIndex: 2 });
    for (const row of ex.steps) for (const nd of row) {
      if (nd.type !== 'wild' && nd.type !== 'storm') continue;
      ex.path = [nd.id];
      const cfg = E.battleConfig(ex, nd, { leader: 'vivi', deck });
      const foes = cfg.foe.wild;
      if (foes.length < 1 || foes.length > 3 || new Set(foes.map(w => w.lane)).size !== foes.length) foeCountOk = false;
      if (nd.type === 'storm') { stormNodes++; if (foes[0].cardId === 'voltjay') storm++; }
      foes.forEach(w => {
        const def = SB.cards && SB.cards.get(w.cardId);
        if (w.seasonSign !== sd.moon.season || w.starSign !== sd.moon.star) halvesOk = false;
        if (w.cardId === 'lunahare') { luna++; if (sd.moon.isFull) lunaFull++; }
        if (w.cardId === 'voltjay' && weather !== 'storm' && !(S.effects(sd).spawn || {}).voltjay) foeCountOk = false;
        if (def && def.lineage !== 'storm' && def.lineage !== 'moon') {
          if (sd.moon.isFull) { if (def.tier === 2) t2f++; else t1f++; } else { if (def.tier === 2) t2++; else t1++; }
        }
      });
    }
  }
}
check('wild foes: 1-3 in distinct lanes; Voltjay only in storm (or a sky event that brings it); Voltjay on every storm node', foeCountOk && storm === stormNodes && stormNodes > 0, stormNodes + ' storm nodes');
check('wild foes carry the day\'s Moon halves (Drift body default moon)', halvesOk);
check('tier 2 rate ~10% (20% at full moon)', near(t2 / (t1 + t2), 0.10, 0.03) && near(t2f / (t1f + t2f), 0.20, 0.07), (100 * t2 / (t1 + t2)).toFixed(1) + '% / full ' + (100 * t2f / (t1f + t2f)).toFixed(1) + '%');
check('Lunahare only at full moon (rare)', luna === lunaFull && luna > 0, luna + ' met');

{
  const key = '2027-03-10', sd = S.day(key);
  const ex = E.create({ dateKey: key, daily: true, skyDay: sd, weather: 'mild', expeditionIndex: 2 });
  const pr = SB.cards ? SB.cards.deckRating(deck) : 20;
  let rivOk = true, bossOk = true, rv = [];
  [].concat(...ex.steps).forEach(nd => {
    if (nd.type !== 'rival' && nd.type !== 'boss') return;
    const cfg = E.battleConfig(ex, nd, { leader: 'vivi', deck });
    const rr = SB.cards.deckRating(cfg.foe.deck);
    rv.push(nd.type + ' ' + rr);
    if (cfg.foe.deck.length !== 20 || cfg.turnLimit !== 8) rivOk = false;
    if (nd.type === 'rival' && Math.abs(rr - pr) / pr > 0.10) rivOk = false;
    if (nd.type === 'boss' && (Math.abs(rr - pr * 1.2) / (pr * 1.2) > 0.10 || cfg.foe.leader !== 'tomoe')) bossOk = false;
    if (cfg.sky === null || cfg.weather !== 'mild') rivOk = false;
  });
  check('rival decks within 10% of the player (' + pr + '), boss ~+20%', rivOk && bossOk, rv.join(', '));

  // rewards
  const a = E.create({ dateKey: key, daily: true, skyDay: sd, weather: 'mild', expeditionIndex: 2 });
  const n0 = E.enter(a, 0);
  const cfg0 = E.battleConfig(a, n0, { leader: 'vivi', deck });
  const r0 = E.finishNode(a, n0, { result: 'win', hpLeft: 17, bound: [cfg0.foe.wild[0]] });
  const again = E.finishNode(a, n0, { result: 'win', hpLeft: 17 });
  const fr = E.create({ dateKey: key, daily: false, skyDay: sd, weather: 'mild', expeditionIndex: 2 });
  const f0 = E.enter(fr, 0);
  const rf = E.finishNode(fr, f0, { result: 'win', hpLeft: 17, bound: [] });
  check('rewards: wild win 20 + 2/hp (daily 54, free 27), binds and hp carry (+ the wild-win heal)', r0.skyglass === 54 && rf.skyglass === 27 && a.hp === 17 + E.HEAL.wildWin && a.binds === 4 && a.bound.length === 1 && again.skyglass === 0 && fr.binds === 3,
    r0.skyglass + ' / ' + rf.skyglass);
  const sh = E.shrineOptions(a, 's1n0');
  check('shrine options heal / tactic / 60 skyglass', sh.length === 3 && sh[0].id === 'heal' && sh[1].cardId && sh[2].amount === 60);
  a.bound.push(Object.assign({}, a.bound[0], { uid: 'x1' }), Object.assign({}, a.bound[0], { uid: 'x2' }), Object.assign({}, a.bound[0], { uid: 'x3' }));
  a.result = 'complete';
  const en = E.end(a, ['x1', 'x2', 'x3', a.bound[0].uid]);
  check('end: keep 3, release the rest for 15 each, daily bonus 100', en.kept.length === 3 && en.releasedSkyglass === 15 && en.bonus === 100 && a.done);
  const lost = E.create({ dateKey: key, daily: true, skyDay: sd, weather: 'mild', expeditionIndex: 2 });
  const l0 = E.enter(lost, 1);
  E.finishNode(lost, l0, { result: 'loss', hpLeft: 0 });
  check('loss ends the run (result lost, no choices)', lost.done && lost.result === 'lost' && E.choices(lost).length === 0 && E.end(lost, []).bonus === 0);
  check('enter refuses an illegal node', E.enter(E.create({ dateKey: key, daily: true, skyDay: sd }), 5) === null);
}

// ---------- 13. bounty ----------
let bOk = true;
const bTexts = new Set();
for (let i = 0; i < 60; i++) {
  const sd = S.day(U.addDays('2027-04-01', i));
  const b1 = E.bounty(sd), b2 = E.bounty(sd);
  if (b1.id !== b2.id || b1.text !== b2.text || b1.reward !== 100 || typeof b1.test !== 'function') bOk = false;
  bTexts.add(b1.id.replace(/^bounty-\d{4}-\d\d-\d\d-/, '').replace(/-.*/, ''));
}
const bd = E.bounty(d);
check('bounty: one per day, deterministic, reward 100, several kinds', bOk && bTexts.size >= 3, [...bTexts].join(',') + '; today: ' + bd.text);

// ---------- 14. timings ----------
let maxDay = 0;
t = hr();
for (let i = 0; i < 365; i++) { const t0 = hr(); S.day(U.addDays('2028-01-01', i)); maxDay = Math.max(maxDay, msSince(t0)); }
const avgDay = msSince(t) / 365;
t = hr(); for (let i = 0; i < 1000; i++) S.day('2028-03-01'); const cached = msSince(t) / 1000;
t = hr(); const w400 = S.nextWindow('cancer', 'season', '2032-07-25', 'sun'); const nw400 = msSince(t);
t = hr(); const wm = S.nextWindow('gemini', 'star', '2033-01-01', 'moon'); const nwMoon = msSince(t);
t = hr(); for (let i = 0; i < 20; i++) S.countdown(new Date(Date.UTC(2028, 0, 1 + i, 9))); const cdT = msSince(t) / 20;
t = hr(); for (let i = 0; i < 100; i++) { const ex = E.create({ dateKey: U.addDays('2028-01-01', i), daily: true, skyDay: S.day('2028-01-01') }); E.battleConfig(ex, ex.steps[6][0], { deck }); } const expT = msSince(t) / 100;
check('timing: sky.day warm (uncached) < 20 ms', maxDay < 20, 'cold first call ' + cold.toFixed(1) + ' ms; warm avg ' + avgDay.toFixed(2) + ' ms, max ' + maxDay.toFixed(1) + ' ms; cached ' + cached.toFixed(3) + ' ms');
check('timing: nextWindow worst case (cold year) < 150 ms', nw400 < 150 && nwMoon < 150, nw400.toFixed(1) + ' ms (Sun, ' + JSON.stringify(w400) + '), cold Moon ' + nwMoon.toFixed(1) + ' ms; earlier 16 calls max ' + nwMax.toFixed(1) + ' ms');
check('timing: countdown, create + boss config', cdT < 20 && expT < 30, 'countdown ' + cdT.toFixed(2) + ' ms; create+boss ' + expT.toFixed(2) + ' ms');

// ---------- report ----------
const w = Math.max(...rows.map(r => r.name.length));
let pass = 0;
console.log('\nAgent A tests');
console.log('-'.repeat(w + 8));
rows.forEach(r => { if (r.ok) pass++; console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name.padEnd(w) + (r.detail ? '  | ' + r.detail : '')); });
console.log('-'.repeat(w + 8));
console.log(pass + ' / ' + rows.length + ' passed');
process.exitCode = pass === rows.length ? 0 : 1;
