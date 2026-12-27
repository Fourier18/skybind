/* Skybind sky engine (agent A). Contract section 4.
   Every value comes from Astronomy Engine on the device (no network). One sky per local date:
   the snapshot is taken at 12:00 UTC on that calendar date and cached, so the sky card,
   battle effects, roaming and catch sigils always agree for the whole day.
   Pure: runs in Node (astronomy-engine from NODE_PATH) and the browser (global Astronomy). */
(function (SB) {
  'use strict';
  const A = globalThis.Astronomy || (typeof require !== 'undefined' ? require('astronomy-engine') : null);
  const U = SB.util;
  const DAY = 86400000, HOUR = 3600000;
  const RAD = Math.PI / 180;

  const test = { offsetDays: 0, forceFull: false, forceNew: false, forceMercury: false, forceMars: false };
  const store = { off: false };     // tests: skip the localStorage cache of year events
  const dayCache = {};        // dateKey -> base SkyDay (without forced flags)
  const lightCache = {};      // body + dateKey -> { lon, season, star } at noon UTC
  const boundaryCache = {};   // year -> [{ lon, id }] constellation start longitudes along the ecliptic of date
  let eclipseList = [];       // [{ kind, subtype, ms }] sorted (see ensureEclipses)

  const PLANETS = [
    { id: 'mercury', name: 'Mercury', body: 'Mercury' },
    { id: 'venus', name: 'Venus', body: 'Venus' },
    { id: 'mars', name: 'Mars', body: 'Mars' },
    { id: 'jupiter', name: 'Jupiter', body: 'Jupiter' },
    { id: 'saturn', name: 'Saturn', body: 'Saturn' }
  ];
  const CON_BY_IAU = {}, CON_BY_ID = {}, SIGN_BY_ID = {};
  SB.CONSTELLATIONS.forEach(c => { CON_BY_IAU[c.iau] = c; CON_BY_ID[c.id] = c; });
  SB.SIGNS.forEach(s => { SIGN_BY_ID[s.id] = s; });

  // ---------- low-level helpers ----------
  const norm = x => ((x % 360) + 360) % 360;
  const delta = (a, b) => norm(a - b + 180) - 180;   // signed a - b in (-180, 180]
  function noonMs(key) { const p = key.split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2], 12); }
  function T(ms) { return A.MakeTime(new Date(ms)); }
  function iso(ms) { return new Date(ms).toISOString(); }
  function localKey(ms) { return U.dateKey(new Date(ms)); }
  function yearOf(key) { return +key.slice(0, 4); }

  // Geocentric longitude on the true ecliptic of date, degrees.
  function lonAt(body, ms) {
    const t = T(ms);
    if (body === 'sun') return A.SunPosition(t).elon;
    if (body === 'moon') return A.EclipticGeoMoon(t).lon;
    const p = PLANETS.find(x => x.id === body);
    return A.Ecliptic(A.GeoVector(p.body, t, true)).elon;
  }
  function seasonOf(lon) { return SB.SIGNS[Math.floor(norm(lon) / 30) % 12].id; }
  function conAt(lon, t, r) {
    const d = norm(lon) * RAD;
    const eq = A.EquatorFromVector(A.RotateVector(r, new A.Vector(Math.cos(d), Math.sin(d), 0, t)));
    const c = CON_BY_IAU[A.Constellation(eq.ra, eq.dec).symbol];
    return c ? c.id : null;
  }
  // Star Sign: the IAU constellation of the ecliptic point (lat 0) at this longitude of date,
  // rotated from the true ecliptic of date to J2000 equatorial (Rotation_ECT_EQJ) before the lookup.
  function starOf(lon, ms) {
    const t = T(ms), r = A.Rotation_ECT_EQJ(t);
    const c = conAt(lon, t, r);
    if (c) return c;
    // The ecliptic only crosses the 13 constellations; guard against a corner case anyway.
    for (let k = 0.05; k < 3; k += 0.05) { const s = conAt(lon + k, t, r) || conAt(lon - k, t, r); if (s) return s; }
    return 'pisces';
  }
  // Noon snapshot of one body, cached (day() and nextWindow share it, so they always agree).
  function light(body, key) {
    const ck = body + key;
    let v = lightCache[ck];
    if (!v) {
      const ms = noonMs(key);
      const lon = lonAt(body, ms);
      v = lightCache[ck] = { lon, season: seasonOf(lon), star: starOf(lon, ms) };
    }
    return v;
  }
  function signName(id) { const s = SIGN_BY_ID[id]; return s ? s.name : label(id); }
  function conName(id) { const c = CON_BY_ID[id]; return c ? c.name : label(id); }
  function possessive(name) { return name + (/s$/.test(name) ? "'" : "'s"); }

  // Constellation start longitudes along the ecliptic of date for a year (they drift ~0.014 deg a year).
  function boundaries(year) {
    if (boundaryCache[year]) return boundaryCache[year];
    const t = T(Date.UTC(year, 6, 1)), r = A.Rotation_ECT_EQJ(t);
    const at = lon => conAt(lon, t, r) || 'pisces';
    const out = [];
    let prev = at(0);
    for (let l = 3; l <= 360; l += 3) {
      const c = at(l);
      if (c !== prev) {
        let lo = l - 3, hi = l;
        for (let i = 0; i < 11; i++) { const m = (lo + hi) / 2; if (at(m) === prev) lo = m; else hi = m; }
        out.push({ lon: +norm(hi).toFixed(4), id: c });
        prev = c;
      }
    }
    out.sort((a, b) => a.lon - b.lon);
    return (boundaryCache[year] = out);
  }
  function conStart(year, id) { const b = boundaries(year).find(x => x.id === id); return b ? b.lon : null; }
  function nextBoundaryAfter(year, lon) {
    const b = boundaries(year);
    for (const x of b) if (x.lon > lon + 1e-6) return x;
    return { lon: b[0].lon + 360, id: b[0].id };
  }

  // Time (ms) after fromMs when the body's longitude first reaches target, stepping then bisecting.
  // Only for bodies that always move forward (Sun, Moon).
  function timeLonReaches(body, fromMs, target, stepMs, maxMs) {
    const base = lonAt(body, fromMs);
    const gap = norm(target - base) || 360;
    if (body === 'moon') {
      // Newton on the Moon's longitude (it always moves forward, 11.8-15.4 deg a day): 2-4 steps to a few seconds.
      let t = fromMs + gap / 13.18 * DAY;
      for (let i = 0; i < 10; i++) {
        const l = lonAt('moon', t), e = delta(target, l);
        if (Math.abs(e) < 0.0005) return t > fromMs && t - fromMs <= maxMs ? Math.round(t) : null;
        const rate = delta(lonAt('moon', t + 600000), l) / 600000;
        t += e / (rate > 0 ? rate : 13.18 / DAY);
      }
    }
    const prog = t => norm(lonAt(body, t) - base);
    let a = fromMs;
    for (let t = fromMs + stepMs; t <= fromMs + maxMs; t += stepMs) {
      const p = prog(t);
      if (p >= gap && p < gap + 90) {
        let lo = a, hi = t;
        while (hi - lo > 30000) { const m = (lo + hi) / 2; const pm = prog(m); if (pm >= gap && pm < gap + 90) hi = m; else lo = m; }
        return hi;
      }
      a = t;
    }
    return null;
  }

  // ---------- retrograde stations (noon snapshots, same rule as the day flag) ----------
  const noonLonCache = {};
  function noonLon(body, key) { const ck = body + key; let v = noonLonCache[ck]; if (v == null) v = noonLonCache[ck] = lonAt(body, noonMs(key)); return v; }
  function retroOn(body, key) { return delta(noonLon(body, key), noonLon(body, U.addDays(key, -1))) < 0; }
  const stationAt = {};
  function station(body, key) {
    // key = first day whose flag differs from the day before; refine the moment the motion changes sign
    const ck = body + key;
    if (stationAt[ck]) return stationAt[ck];
    const rate = t => delta(lonAt(body, t + 3 * HOUR), lonAt(body, t - 3 * HOUR));
    const ms = noonMs(key);
    let lo = ms - 2 * DAY, hi = ms;
    const sLo = rate(lo) < 0;
    for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if ((rate(m) < 0) === sLo) lo = m; else hi = m; }
    return (stationAt[ck] = { dateKey: key, retro: retroOn(body, key), ms: hi });
  }
  // All stations in a calendar year (tests and the integrator).
  function stations(body, year) {
    const out = [];
    for (let key = year + '-01-01'; yearOf(key) === year; key = U.addDays(key, 1)) {
      if (retroOn(body, key) !== retroOn(body, U.addDays(key, -1))) out.push(station(body, key));
    }
    return out;
  }
  // Next station after a moment, looking at most horizonDays ahead (null when none in that span).
  function nextStation(body, afterMs, horizonDays) {
    const startKey = new Date(afterMs).toISOString().slice(0, 10);
    let prev = retroOn(body, startKey);
    for (let i = 1; i <= (horizonDays || 120); i++) {
      const key = U.addDays(startKey, i), r = retroOn(body, key);
      if (r !== prev) return station(body, key);
    }
    return null;
  }

  // ---------- eclipses ----------
  // Eclipses are found lazily: per kind a sorted list known to be complete from lo to the last entry.
  const ecl = { lunar: { lo: null, list: [] }, solar: { lo: null, list: [] } };
  function eclStep(kind, prev) {
    const r = kind === 'lunar' ? (prev ? A.NextLunarEclipse(prev.time) : null) : (prev ? A.NextGlobalSolarEclipse(prev.time) : null);
    return r ? { kind, subtype: r.kind, ms: r.peak.date.getTime(), time: r.peak } : null;
  }
  function eclFirst(kind, fromMs) {
    const r = kind === 'lunar' ? A.SearchLunarEclipse(T(fromMs)) : A.SearchGlobalSolarEclipse(T(fromMs));
    return r ? { kind, subtype: r.kind, ms: r.peak.date.getTime(), time: r.peak } : null;
  }
  // Make sure every eclipse of both kinds with a peak in [fromMs, toMs] (and the first one after toMs) is known.
  function ensureEclipses(fromMs, toMs) {
    if (toMs == null) toMs = fromMs;
    for (const kind of ['lunar', 'solar']) {
      const E = ecl[kind];
      const last = E.list[E.list.length - 1];
      if (E.lo == null || fromMs < E.lo || !last || fromMs - last.ms > 200 * DAY) { E.lo = fromMs - 2 * DAY; E.list = []; const f = eclFirst(kind, E.lo); if (f) E.list.push(f); }
      let guard = 0;
      while (E.list.length && E.list[E.list.length - 1].ms <= toMs && guard++ < 40) {
        const n = eclStep(kind, E.list[E.list.length - 1]); if (!n) break; E.list.push(n);
      }
    }
    eclipseList = ecl.lunar.list.concat(ecl.solar.list).sort((a, b) => a.ms - b.ms);
  }
  function eclipseText(e) { return e.subtype[0].toUpperCase() + e.subtype.slice(1) + ' ' + e.kind + ' eclipse'; }

  // ---------- moon phase ----------
  const PHASES = ['new moon', 'waxing crescent', 'first quarter', 'waxing gibbous', 'full moon', 'waning gibbous', 'last quarter', 'waning crescent'];
  function phaseName(angle) { return PHASES[Math.floor(norm(angle + 22.5) / 45) % 8]; }
  const QUARTER_TEXT = ['New Moon', 'First quarter Moon', 'Full Moon', 'Last quarter Moon'];

  // ---------- Ophiuchus window (the Sun among the Serpent Bearer's stars) ----------
  const ophCache = {};
  function ophWindow(ms) {
    const y = new Date(ms).getUTCFullYear();
    for (let yy = y; yy <= y + 1; yy++) {
      if (!ophCache[yy]) {
        const s = conStart(yy, 'ophiuchus'), e = conStart(yy, 'sagittarius');
        const ts = s == null ? null : A.SearchSunLongitude(s, T(Date.UTC(yy, 10, 1)), 60);
        const te = e == null ? null : A.SearchSunLongitude(e, T(Date.UTC(yy, 10, 1)), 70);
        ophCache[yy] = ts && te ? { s: ts.date.getTime(), e: te.date.getTime() } : { none: true };
      }
      const w = ophCache[yy];
      if (!w.none && w.e >= ms - DAY) return { start: localKey(w.s), end: localKey(w.e), startAt: iso(w.s), endAt: iso(w.e) };
    }
    return null;
  }

  // ---------- next events ----------
  const SEASON_NAMES = { 0: 'March equinox', 90: 'June solstice', 180: 'September equinox', 270: 'December solstice' };
  function upcoming(ms, sunLon, moonLon) {
    const y = new Date(ms).getUTCFullYear();
    const moon = [], other = [];
    const q = A.SearchMoonQuarter(T(ms));
    if (q) moon.push({ kind: 'phase', ms: q.time.date.getTime(), text: QUARTER_TEXT[q.quarter], quarter: q.quarter });
    const mT = norm(Math.floor(norm(moonLon) / 30) * 30 + 30);
    const mt = timeLonReaches('moon', ms, mT, 4 * HOUR, 4 * DAY);
    if (mt) moon.push({ kind: 'moonSign', ms: mt, text: 'Moon enters ' + possessive(signName(seasonOf(mT + 0.01))) + ' season' });
    const mb = nextBoundaryAfter(y, norm(moonLon));
    const mbt = timeLonReaches('moon', ms, mb.lon, 4 * HOUR, 5 * DAY);
    if (mbt) moon.push({ kind: 'moonStar', ms: mbt, text: 'Moon moves among the stars of ' + conName(mb.id) });
    const sT = norm(Math.floor(norm(sunLon) / 30) * 30 + 30);
    const st = A.SearchSunLongitude(sT, T(ms), 35);
    if (st) {
      other.push({ kind: sT % 90 === 0 ? 'season' : 'sunSign', ms: st.date.getTime(),
        text: (SEASON_NAMES[sT] ? SEASON_NAMES[sT] + ': ' : '') + 'Sun enters ' + possessive(signName(seasonOf(sT + 0.01))) + ' season' });
    }
    const sb = nextBoundaryAfter(y, norm(sunLon));
    const sbt = A.SearchSunLongitude(norm(sb.lon), T(ms), 45);
    if (sbt) other.push({ kind: 'sunStar', ms: sbt.date.getTime(), text: 'Sun moves among the stars of ' + conName(sb.id) });
    for (const b of ['mercury', 'mars']) {
      const s = nextStation(b, ms);
      if (s) other.push({ kind: s.retro ? 'retroStart' : 'retroEnd', body: b, ms: Math.max(s.ms, ms + 1), dateKey: s.dateKey,
        text: (b === 'mercury' ? 'Mercury' : 'Mars') + (s.retro ? ' turns retrograde' : ' turns direct') });
    }
    ensureEclipses(ms);
    const nl = eclipseList.find(e => e.kind === 'lunar' && e.ms > ms), ns = eclipseList.find(e => e.kind === 'solar' && e.ms > ms);
    [ns, nl].forEach(e => { if (e) other.push({ kind: 'eclipse', ms: e.ms, text: eclipseText(e), eclipse: e.kind, subtype: e.subtype }); });
    return { moon, other };
  }
  function eventOut(e) {
    const o = { kind: e.kind, at: iso(e.ms), dateKey: e.dateKey || localKey(e.ms), text: e.text };
    if (e.body) o.body = e.body;
    if (e.quarter != null) o.quarter = e.quarter;
    if (e.eclipse) { o.eclipse = e.eclipse; o.subtype = e.subtype; }
    return o;
  }

  // ---------- the day ----------
  function buildDay(key) {
    const ms = noonMs(key);
    const t = T(ms);
    const sunL = light('sun', key), moonL = light('moon', key);
    const phaseAngle = A.MoonPhase(t);
    const lit = noonLit(key);
    const isFull = lit >= 0.97, isNew = lit <= 0.03;
    const yKey = U.addDays(key, -1);
    const planets = PLANETS.map(p => {
      const now = light(p.id, key), before = light(p.id, yKey);
      return { id: p.id, name: p.name, lon: +now.lon.toFixed(3), season: now.season, star: now.star, retro: delta(now.lon, before.lon) < 0 };
    });
    const moonCon = CON_BY_ID[moonL.star];
    const discountElement = moonCon ? moonCon.element : null;

    ensureEclipses(ms - DAY, ms + DAY);
    const ec = eclipseList.find(e => localKey(e.ms) === key);
    const eclipse = ec ? { kind: ec.kind, subtype: ec.subtype, peak: iso(ec.ms) } : null;

    const up = upcoming(ms, sunL.lon, moonL.lon);
    const moonEv = up.moon.sort((a, b) => a.ms - b.ms).slice(0, 2);
    const otherEv = up.other.filter(e => e.ms - ms < 120 * DAY);
    const nextEvents = moonEv.concat(otherEv).sort((a, b) => a.ms - b.ms).slice(0, 4).map(eventOut);

    const year = yearOf(key);
    const offsets = {};
    SB.SIGNS.forEach((s, i) => {
      const c = SB.CONSTELLATIONS.find(x => x.sign === s.id);
      const cs = c ? conStart(year, c.id) : null;
      if (cs != null) offsets[s.id] = +delta(cs, i * 30).toFixed(1);
    });
    // Precession since the two zodiacs lined up (Lahiri-style value; lore, about 24 degrees now).
    const yf = year + (+key.slice(5, 7) - 1) / 12;
    const precessionDeg = +(23.853 + 0.013969 * (yf - 2000)).toFixed(2);
    const oph = ophWindow(ms);

    return {
      date: key, at: iso(ms),
      sun: { lon: +sunL.lon.toFixed(3), season: sunL.season, star: sunL.star },
      moon: { lon: +moonL.lon.toFixed(3), season: moonL.season, star: moonL.star, phaseAngle: +phaseAngle.toFixed(2), lit: +lit.toFixed(4),
        phaseName: isFull ? 'full moon' : isNew ? 'new moon' : phaseName(phaseAngle), isFull, isNew },
      planets,
      retro: { mercury: planets[0].retro, mars: planets[2].retro },
      discountElement, roamElement: discountElement,
      seasonTheme: sunL.season,
      eclipse,
      nextEvents,
      events: eventsOn(key),
      drift: { precessionDeg, offsets },
      ophiuchus: { sunIn: sunL.star === 'ophiuchus', start: oph ? oph.start : null, end: oph ? oph.end : null, startAt: oph ? oph.startAt : null, endAt: oph ? oph.endAt : null },
      forced: { full: false, new: false, mercury: false, mars: false }
    };
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function applyForced(d) {
    if (test.forceFull) { d.moon.isFull = true; d.moon.isNew = false; d.moon.lit = 1; d.moon.phaseName = 'full moon'; }
    else if (test.forceNew) { d.moon.isNew = true; d.moon.isFull = false; d.moon.lit = 0; d.moon.phaseName = 'new moon'; }
    if (test.forceMercury) { d.retro.mercury = true; d.planets[0].retro = true; }
    if (test.forceMars) { d.retro.mars = true; d.planets[2].retro = true; }
    d.forced = { full: !!test.forceFull, new: !test.forceFull && !!test.forceNew, mercury: !!test.forceMercury, mars: !!test.forceMars };
    return d;
  }
  function day(key) {
    if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) key = U.dateKey(new Date());
    if (!dayCache[key]) dayCache[key] = buildDay(key);
    return forcedEvents(applyForced(clone(dayCache[key])));
  }

  // ======================================================================================
  // ---------- sky events (agent F) ----------
  // Every major celestial event, computed on the device, and what it does in the game.
  // Events are built once per calendar year (all searches and scans), cached, and then
  // filtered per date. Phase, eclipse, festival and meteor dates use the device's local
  // date of the peak (as eclipses always have); conjunctions and stations use the noon
  // snapshots, the same as every other SkyDay flag.
  // ======================================================================================
  const KM_PER_AU = A.KM_PER_AU || 149597870.69;
  const SUPERMOON_KM = 360000;
  // Rank orders events for the reading, the top banner and the effects' mark.
  const RANK = { eclipse: 100, supermoon: 90, bluemoon: 85, festival: 80, meteor: 70, conjunction: 60, station: 50, ophiuchus: 45, fullmoon: 35, newmoon: 30, moonConjunction: 20 };
  const PLANET_ELEMENT = { mercury: 'air', venus: 'earth', mars: 'fire', jupiter: 'fire', saturn: 'earth', moon: 'water' };
  const PNAME = { mercury: 'Mercury', venus: 'Venus', mars: 'Mars', jupiter: 'Jupiter', saturn: 'Saturn', moon: 'Moon' };
  const MOON_NAMES = ['Wolf Moon', 'Snow Moon', 'Worm Moon', 'Pink Moon', 'Flower Moon', 'Strawberry Moon', 'Buck Moon', 'Sturgeon Moon', 'Corn Moon', 'Hunter\u2019s Moon', 'Beaver Moon', 'Cold Moon'];
  // The major annual meteor showers. The peak is the moment the Sun reaches the shower's solar
  // longitude (IMO values), searched on the device each year; active windows are the IMO calendar's.
  // span = days either side of the peak date on which the game event runs.
  const SHOWERS = [
    { id: 'quadrantids', name: 'Quadrantids', lon: 283.15, near: '01-03', active: ['12-28', '01-12'], span: 1, zhr: 80 },
    { id: 'lyrids', name: 'Lyrids', lon: 32.32, near: '04-22', active: ['04-14', '04-30'], span: 1, zhr: 18 },
    { id: 'etaaquariids', name: 'Eta Aquariids', lon: 45.5, near: '05-06', active: ['04-19', '05-28'], span: 2, zhr: 50 },
    { id: 'perseids', name: 'Perseids', lon: 140.0, near: '08-12', active: ['07-17', '08-24'], span: 2, zhr: 100 },
    { id: 'orionids', name: 'Orionids', lon: 208.0, near: '10-21', active: ['10-02', '11-07'], span: 2, zhr: 20 },
    { id: 'leonids', name: 'Leonids', lon: 235.27, near: '11-17', active: ['11-06', '11-30'], span: 1, zhr: 15 },
    { id: 'geminids', name: 'Geminids', lon: 262.2, near: '12-14', active: ['12-04', '12-20'], span: 2, zhr: 150 }
  ];
  const FESTIVALS = [
    { key: 'mar_equinox', kind: 'equinox', season: 'March equinox', month: 'march', sign: 'aries', fest: 'Festival of the Ram' },
    { key: 'jun_solstice', kind: 'solstice', season: 'June solstice', month: 'june', sign: 'cancer', fest: 'Festival of the Crab' },
    { key: 'sep_equinox', kind: 'equinox', season: 'September equinox', month: 'september', sign: 'libra', fest: 'Festival of the Scales' },
    { key: 'dec_solstice', kind: 'solstice', season: 'December solstice', month: 'december', sign: 'capricorn', fest: 'Festival of the Sea-Goat' }
  ];
  const STARFALL = { skyglass: 60, dark: 90, darkLit: 0.4 };   // shooting-star node bonus; more under a dark (under 40% lit) Moon

  const elName = el => (SB.ELEMENTS[el] ? SB.ELEMENTS[el].name : label(el));
  const elLow = el => elName(el).toLowerCase();
  function keyDiff(a, b) { return Math.round((noonMs(a) - noonMs(b)) / DAY); }
  function md(key) { return key.slice(5); }
  function mdKey(year, mmdd) { return year + '-' + mmdd; }
  const litCache = {};
  function noonLit(key) { let v = litCache[key]; if (v == null) v = litCache[key] = A.Illumination('Moon', T(noonMs(key))).phase_fraction; return v; }
  function noonIso(key) { return iso(noonMs(key)); }

  // Positions for conjunction scans: the Moon daily, planets sampled every 4 days and interpolated
  // (good to a few hundredths of a degree for the 2 and 3 degree thresholds; keeps a year's scan cheap).
  const eclCache = {};
  function eclAt(body, key) {
    const ck = body + key;
    let v = eclCache[ck];
    if (!v) {
      const t = T(noonMs(key));
      if (body === 'moon') { const m = A.EclipticGeoMoon(t); v = [m.lon, m.lat]; }
      else { const p = PLANETS.find(x => x.id === body); const e = A.Ecliptic(A.GeoVector(p.body, t, true)); v = [e.elon, e.elat]; if (noonLonCache[ck] == null) noonLonCache[ck] = e.elon; }
      eclCache[ck] = v;
    }
    return v;
  }
  function keyAt(ms) { return new Date(ms).toISOString().slice(0, 10); }   // noon-UTC ms -> its date key
  const SAMPLE = 4;
  const epoch = Date.UTC(2000, 0, 1, 12);
  // planet position at a noon (ms), interpolated between 4-day samples
  function planetPos(body, ms) {
    const n = Math.round((ms - epoch) / DAY);
    const r = ((n % SAMPLE) + SAMPLE) % SAMPLE;
    if (!r) return eclAt(body, keyAt(ms));
    const m0 = ms - r * DAY;
    const a = eclAt(body, keyAt(m0)), b = eclAt(body, keyAt(m0 + SAMPLE * DAY)), f = r / SAMPLE;
    return [norm(a[0] + delta(b[0], a[0]) * f), a[1] + (b[1] - a[1]) * f];
  }
  function lerpPos(a, b, f) { return [norm(a[0] + delta(b[0], a[0]) * f), a[1] + (b[1] - a[1]) * f]; }
  function sepDeg(p, q) {
    const b1 = p[1] * RAD, b2 = q[1] * RAD, dl = delta(p[0], q[0]) * RAD;
    const c = Math.sin(b1) * Math.sin(b2) + Math.cos(b1) * Math.cos(b2) * Math.cos(dl);
    return Math.acos(Math.max(-1, Math.min(1, c))) / RAD;
  }

  // ---------- event builders ----------
  function mkEvent(o) {
    return Object.assign({ id: '', kind: '', name: '', text: '', start: '', end: '', peak: '', effects: {}, mark: null, rank: RANK[o.kind] || 10, major: (RANK[o.kind] || 10) >= 45, banner: null, wildBanner: null, reading: null }, o);
  }

  // Every builder takes one calendar month (Y, M 1-12) and returns the events whose peak date falls in it.
  function monthRange(Y, M) {
    const first = Y + '-' + (M < 10 ? '0' : '') + M + '-01';
    const last = U.addDays(M === 12 ? (Y + 1) + '-01-01' : Y + '-' + (M + 1 < 10 ? '0' : '') + (M + 1) + '-01', -1);
    return { first, last, fromMs: Date.UTC(Y, M - 1, 1), toMs: Date.UTC(Y, M, 1) };
  }
  const inMonth = (key, R) => key >= R.first && key <= R.last;
  // A month's chunk holds every event whose span touches the month (an event can sit in two chunks;
  // lists that join chunks drop repeats by id), so one chunk answers every day of its month.
  const touches = (e, R) => e.start <= R.last && e.end >= R.first;
  const seasonsCache = {};
  function seasons(Y) { return seasonsCache[Y] || (seasonsCache[Y] = A.Seasons(Y)); }
  // The perigee nearest a phase (SearchLunarApsis), only asked for phases close enough to be candidates.
  function perigeeNear(ms) {
    let ap = A.SearchLunarApsis(T(ms - 16 * DAY)), best = null;
    for (let g = 0; ap && g < 3; g++) {
      if (ap.kind === 0 && (!best || Math.abs(ap.time.date.getTime() - ms) < Math.abs(best.ms - ms))) best = { ms: ap.time.date.getTime(), km: ap.dist_km };
      ap = A.NextLunarApsis(ap);
    }
    return best;
  }
  // Harvest Moon: the full Moon nearest the September equinox (its time, ms), per year.
  const harvestCache = {};
  function harvestMs(Y) {
    if (harvestCache[Y] != null) return harvestCache[Y];
    const sep = seasons(Y).sep_equinox;
    const a = A.SearchMoonPhase(180, sep.AddDays(-16), 16), b = A.SearchMoonPhase(180, sep, 16);
    const c = [a, b].filter(Boolean).map(t => t.date.getTime()).sort((x, y) => Math.abs(x - sep.date.getTime()) - Math.abs(y - sep.date.getTime()));
    return (harvestCache[Y] = c.length ? c[0] : 0);
  }

  const SYNODIC = 29.530588853, NEW_MOON_EPOCH = Date.UTC(2000, 0, 6, 18, 14);
  function phaseEvents(Y, M) {
    const R = monthRange(Y, M), out = [];
    // Mean lunations predict each phase to within ~15 h; a 3-day search window around each prediction
    // is much cheaper than open searches.
    const quarters = [];
    [0, 180].forEach(ang => {
      const off = ang ? SYNODIC / 2 : 0;
      let k = Math.floor((R.fromMs - 5 * DAY - NEW_MOON_EPOCH - off * DAY) / (SYNODIC * DAY));
      for (let g = 0; g < 4; g++, k++) {
        const pred = NEW_MOON_EPOCH + off * DAY + k * SYNODIC * DAY;
        if (pred > R.toMs + 5 * DAY) break;
        if (pred < R.fromMs - 5 * DAY) continue;
        const tt = A.SearchMoonPhase(ang, T(pred - 1.5 * DAY), 3) || A.SearchMoonPhase(ang, T(pred - 4 * DAY), 8);
        if (tt) quarters.push({ quarter: ang ? 2 : 0, ms: tt.date.getTime(), time: tt });
      }
    });
    quarters.sort((a, b) => a.ms - b.ms);
    quarters.forEach(x => {
      const peakKey = localKey(x.ms);
      const PY = yearOf(peakKey), PM = +peakKey.slice(5, 7);
      const harvest = PM === 9 || PM === 10 ? harvestMs(PY) : 0;
      const full = x.quarter === 2;
      const km = A.GeoMoon(x.time).Length() * KM_PER_AU;
      const near = km < SUPERMOON_KM + 10000 ? perigeeNear(x.ms) : null;
      // the run of days whose noon flag (isFull / isNew) holds, around the peak date
      const ok = k => full ? noonLit(k) >= 0.97 : noonLit(k) <= 0.03;
      let s = peakKey, e = peakKey;
      while (keyDiff(peakKey, s) < 3 && ok(U.addDays(s, -1))) s = U.addDays(s, -1);
      while (keyDiff(e, peakKey) < 3 && ok(U.addDays(e, 1))) e = U.addDays(e, 1);
      if (!(s <= R.last && U.addDays(e, 1) >= R.first)) return;   // span (supermoon: +-1 day) can't touch the month
      const detail = { km: Math.round(km), perigeeKm: near ? Math.round(near.km) : null, perigeeHours: near ? Math.round((near.ms - x.ms) / HOUR) : null };
      if (full) {
        const mi = PM - 1;
        // Blue Moon: the previous full Moon fell in the same local calendar month
        let blue = false;
        if (+peakKey.slice(8) >= 28) {
          const pv = A.SearchMoonPhase(180, T(x.ms - (SYNODIC + 1.5) * DAY), 3);
          blue = !!pv && localKey(pv.date.getTime()).slice(0, 7) === peakKey.slice(0, 7);
        }
        let name = MOON_NAMES[mi];
        if (harvest && Math.abs(x.ms - harvest) < DAY) name = 'Harvest Moon';
        else if (harvest && x.ms > harvest && x.ms - harvest < 35 * DAY) name = 'Hunter\u2019s Moon';
        else if (mi === 8 && harvest && x.ms < harvest) name = 'Corn Moon';
        out.push(mkEvent({ id: 'fullmoon-' + peakKey, kind: 'fullmoon', name: 'Full Moon: the ' + name, moonName: name, start: s, end: e, peak: iso(x.ms), peakKey, detail,
          effects: { full: 1 },
          text: 'Full Moon: Moon cards +2 power, tier 2 creatures roam twice as often, and Lunahare walks the paths.',
          reading: 'Tonight\u2019s headliner: the ' + name + '! Moon cards run 2 stronger, and rarer creatures wander close to the dome.' }));
        if (blue) {
          out.push(mkEvent({ id: 'bluemoon-' + peakKey, kind: 'bluemoon', name: 'Blue Moon', start: s, end: e, peak: iso(x.ms), peakKey, detail, mark: 'bluemoon',
            effects: { full: 1, rareMult: 1.5, spawn: { lunahare: 0.05 } },
            banner: 'Blue Moon: catches carry the Blue Moon mark',
            text: 'Blue Moon, the second full Moon this month: Lunahare roams twice as often and every catch carries the Blue Moon mark.',
            reading: 'An encore: a second full Moon in one month! Lunahare is everywhere tonight, and every catch keeps a blue glint.' }));
        }
      } else {
        out.push(mkEvent({ id: 'newmoon-' + peakKey, kind: 'newmoon', name: 'New Moon', start: s, end: e, peak: iso(x.ms), peakKey, detail,
          effects: { newMoon: 1 },
          text: 'New Moon: wild creatures come as Darkmoon forms, +1 power and worth double Skyglass.',
          reading: 'Lights down, it\u2019s a New Moon. Darkmoon forms roam the paths: 1 power stronger, and worth double Skyglass.' }));
      }
      if (km < SUPERMOON_KM) {
        const ss = U.addDays(peakKey, -1), se = U.addDays(peakKey, 1);
        const sk = { start: ss < s ? ss : s, end: se > e ? se : e };
        out.push(full
          ? mkEvent({ id: 'supermoon-' + peakKey, kind: 'supermoon', name: 'Supermoon', phase: 'full', start: sk.start, end: sk.end, peak: iso(x.ms), peakKey, detail, mark: 'supermoon',
            effects: { full: 2, nodes: [{ kind: 'lunahare' }] },
            banner: 'Supermoon: Moon cards +4 power',
            text: 'Supermoon: full Moon effects doubled (Moon cards +4 power, tier 2s three times as common), and one map node holds a Lunahare.',
            reading: 'Front row: a full Moon at perigee, ' + Math.round(km).toLocaleString('en-US') + ' km away. Moon cards are twice as strong, and a Lunahare waits on the map.' })
          : mkEvent({ id: 'supermoon-' + peakKey, kind: 'supermoon', name: 'Super New Moon', phase: 'new', start: sk.start, end: sk.end, peak: iso(x.ms), peakKey, detail, mark: 'supermoon',
            effects: { newMoon: 2, nodes: [{ kind: 'darkelder' }] },
            banner: 'Super new moon: wild creatures +1 guard',
            text: 'Super New Moon: Darkmoon forms gain +1 guard too and pay four times the Skyglass, and one map node holds a tier 2 Darkmoon elder.',
            reading: 'A new Moon at perigee, the darkest stage of all. Darkmoon forms are bigger than ever and pay four times the Skyglass.' }));
      }
    });
    return out.filter(e => touches(e, R));
  }

  function eclipseEvents(Y, M) {
    const R = monthRange(Y, M);
    ensureEclipses(R.fromMs - 2 * DAY, R.toMs + 2 * DAY);
    return eclipseList.filter(e => inMonth(localKey(e.ms), R)).map(e => {
      const k = localKey(e.ms), nm = eclipseText(e);
      return mkEvent({ id: 'eclipse-' + k + '-' + e.kind, kind: 'eclipse', name: nm, eclipse: e.kind, subtype: e.subtype, start: k, end: k, peak: iso(e.ms), peakKey: k, mark: 'eclipse',
        effects: { driftMergeMult: 0.5, rareMult: 1.5, skyglassMult: 1.5, spawn: e.kind === 'lunar' ? { lunahare: 0.05 } : {} },
        banner: 'Eclipse: catches carry the eclipse mark',
        text: nm + ': every catch carries the eclipse mark, Drift merges cost half, and wild fights pay 50% more Skyglass.',
        reading: null });
    });
  }

  function festivalEvents(Y, M) {
    const R = monthRange(Y, M), S = seasons(Y);
    return FESTIVALS.map(f => {
      const ms = S[f.key].date.getTime(), k = localKey(ms);
      if (!(U.addDays(k, -1) <= R.last && U.addDays(k, 1) >= R.first)) return null;
      const el = SIGN_BY_ID[f.sign].element;
      const fx = { power: {}, drawBonusTurn1: 1, festivalElement: el, roamElement: el };
      fx.power[el] = 1;
      if (el === 'air') fx.spawn = { voltjay: 0.10 };
      return mkEvent({ id: f.kind + '-' + Y + '-' + f.month, kind: 'festival', festival: f.kind, name: f.season + ': ' + f.fest, element: el, sign: f.sign,
        start: U.addDays(k, -1), end: U.addDays(k, 1), peak: iso(ms), peakKey: k, mark: f.kind, effects: fx,
        banner: f.fest + ': ' + elLow(el) + ' +1 power, open with 5',
        text: f.fest + ' (3 days): ' + elLow(el) + ' creatures +1 power in every fight, both sides open with 5 cards, ' + SB.LINEAGES[SB.LINEAGE_BY_ELEMENT[el]].name + ' creatures roam more' + (el === 'air' ? ', Voltjay rides the wind' : '') + ', and catches carry the ' + f.kind + ' mark.',
        reading: 'Curtain up on ' + possessive(signName(f.sign)) + ' season! The ' + f.fest + ' runs three days: ' + elLow(el) + ' creatures are 1 stronger in every fight.' });
    }).filter(Boolean);
  }

  function meteorEvents(Y, M) {
    const R = monthRange(Y, M);
    return SHOWERS.map(sh => {
      const nm = +sh.near.slice(0, 2);
      if (Math.abs(nm - M) > 1) return null;
      const near = Date.UTC(Y, nm - 1, +sh.near.slice(3));
      const r = A.SearchSunLongitude(sh.lon, T(near - 12 * DAY), 25);
      if (!r) return null;
      const ms = r.date.getTime(), k = localKey(ms);
      const aS = sh.active[0] > sh.active[1] ? mdKey(Y - 1, sh.active[0]) : mdKey(Y, sh.active[0]), aE = mdKey(Y, sh.active[1]);
      let s = U.addDays(k, -sh.span), e = U.addDays(k, sh.span);
      if (s < aS) s = aS; if (e > aE) e = aE;
      if (!(s <= R.last && e >= R.first)) return null;
      const lit = A.Illumination('Moon', r).phase_fraction;
      const dark = lit < STARFALL.darkLit;
      const bonus = dark ? STARFALL.dark : STARFALL.skyglass;
      return mkEvent({ id: 'meteor-' + Y + '-' + sh.id, kind: 'meteor', shower: sh.id, name: sh.name + ' meteor shower', start: s, end: e, peak: iso(ms), peakKey: k,
        active: { start: aS, end: aE }, moonLit: +lit.toFixed(3), darkSky: dark, zhr: sh.zhr, mark: 'meteor',
        effects: { strikeBonus: 1, nodes: [{ kind: 'starfall', skyglass: bonus, shower: sh.id }] },
        banner: sh.name + ': Skyfall Shard +1 damage',
        text: sh.name + ' peak: Skyfall Shard deals 1 more damage, a shooting-star node pays ' + bonus + ' extra Skyglass' + (dark ? ' under a dark Moon' : '') + ', and catches carry the meteor mark. The Moon is ' + Math.round(lit * 100) + '% lit at the peak' + (dark ? '.' : ', so only the bright ones show.'),
        reading: 'Showtime: the ' + sh.name + ' peak tonight, Moon ' + Math.round(lit * 100) + '% lit. ' + (dark ? 'Dark sky: the shooting star pays ' + bonus + ' Skyglass.' : 'Bright Moon, but the shooting star still pays ' + bonus + ' Skyglass.') });
    }).filter(Boolean);
  }

  // Station moment from the noon longitudes around the flag change: the daily motion's zero crossing,
  // interpolated (good to a few hours; the event's date is the flag day itself).
  function stationQuick(body, key) {
    if (stationAt[body + key]) return stationAt[body + key];
    const k0 = U.addDays(key, -2), k1 = U.addDays(key, -1), k3 = U.addDays(key, 1);
    const v1 = delta(noonLon(body, k1), noonLon(body, k0)), v2 = delta(noonLon(body, key), noonLon(body, k1)), v3 = delta(noonLon(body, k3), noonLon(body, key));
    // v at the midpoints (key-1.5, key-0.5, key+0.5 days); the sign change is between the first and the last
    let ms = noonMs(key) - 12 * HOUR;
    if ((v1 < 0) !== (v2 < 0) && v1 !== v2) ms = noonMs(key) - 1.5 * DAY + DAY * v1 / (v1 - v2);
    else if ((v2 < 0) !== (v3 < 0) && v2 !== v3) ms = noonMs(key) - 0.5 * DAY + DAY * v2 / (v2 - v3);
    return { dateKey: key, retro: retroOn(body, key), ms: Math.round(ms) };
  }
  // Station days: the first noon snapshot whose retro flag differs from the day before (exactly the
  // flag the SkyDay carries). 4-day samples (shared with the conjunction scan) find each change of
  // motion; the days near it are checked exactly.
  function sampleMs(ms) { return epoch + Math.floor((ms - epoch) / DAY / SAMPLE) * SAMPLE * DAY; }
  function stationEvents(Y, M) {
    const R = monthRange(Y, M), out = [];
    const m0 = sampleMs(R.fromMs + 12 * HOUR) - SAMPLE * DAY, m1 = R.toMs + 12 * HOUR + 3 * SAMPLE * DAY;
    PLANETS.forEach(p => {
      let prevLon = eclAt(p.id, keyAt(m0))[0], prevDir = null;
      for (let ms = m0 + SAMPLE * DAY; ms <= m1; ms += SAMPLE * DAY) {
        const lon = eclAt(p.id, keyAt(ms))[0], dir = delta(lon, prevLon) < 0;
        prevLon = lon;
        if (prevDir === null) { prevDir = dir; continue; }
        if (dir === prevDir) continue;
        prevDir = dir;
        // the flag changes exactly once in (ms - 2 samples, ms + 1 day]: halve that window on the noon flag
        let lo = ms - 2 * SAMPLE * DAY, hi = ms + DAY;          // flag(lo) = old direction, flag(hi) = new
        const rOld = retroOn(p.id, keyAt(lo));
        if (retroOn(p.id, keyAt(hi)) === rOld) continue;
        while (hi - lo > DAY) { const mid = lo + Math.floor((hi - lo) / DAY / 2) * DAY; if (retroOn(p.id, keyAt(mid)) === rOld) lo = mid; else hi = mid; }
        const d = keyAt(hi);
        {
          if (!inMonth(d, R) || out.some(e => e.start === d && e.body === p.id)) continue;
          const st = stationQuick(p.id, d), nm = PNAME[p.id], el = PLANET_ELEMENT[p.id];
          const turn = st.retro ? 'retrograde' : 'direct';
          let fx, eff, ban;
          if (p.id === 'mercury') { fx = { mercury: 2, spawn: { voltjay: 0.06 } }; ban = 'Mercury stands still: bottom draws on turns 3 and 5'; eff = 'every duel draws from the bottom of the deck on turns 3 and 5, and Voltjay roams'; }
          else if (p.id === 'mars') { fx = { mars: 2 }; ban = 'Mars stands still: Strikes defend, +2 stronger'; eff = 'Strikes turn defensive all day, each 2 stronger than usual'; }
          else { fx = { power: { [el]: 1 } }; ban = nm + ' stands still: ' + elLow(el) + ' +1 power'; eff = elLow(el) + ' creatures +1 power in every fight today'; }
          out.push(mkEvent({ id: 'station-' + d + '-' + p.id, kind: 'station', body: p.id, retro: st.retro, name: nm + ' turns ' + turn, start: d, end: d, peak: iso(st.ms), peakKey: d,
            effects: fx, banner: ban, text: nm + ' turns ' + turn + ': ' + eff + '.',
            reading: 'A plot twist: ' + nm + ' stands still against the stars and turns ' + turn + ' today. For one day ' + eff + '.' }));
        }
      }
    });
    return out;
  }

  // Conjunction days: planets by their noon snapshots (interpolated samples); the Moon by the closest
  // it comes in the 24 hours around that noon (positions interpolated between noons, every 3 hours).
  const PAIRS = (() => {
    const ids = PLANETS.map(p => p.id), out = [];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) out.push([ids[i], ids[j], 2]);
    ['venus', 'mars', 'jupiter', 'saturn'].forEach(b => out.push(['moon', b, 3]));
    return out;
  })();
  const sepCache = {};
  function pairSep(pi, ms) {
    const ck = pi + ':' + ms;
    let v = sepCache[ck];
    if (v != null) return v;
    const pr = PAIRS[pi];
    if (pr[0] === 'moon') {
      const k = keyAt(ms), pl = planetPos(pr[1], ms);
      const mPrev = eclAt('moon', keyAt(ms - DAY)), mNow = eclAt('moon', k), mNext = eclAt('moon', keyAt(ms + DAY));
      v = sepDeg(mNow, pl);
      for (const f of [-0.5, -0.375, -0.25, -0.125, 0.125, 0.25, 0.375, 0.5]) v = Math.min(v, sepDeg(f < 0 ? lerpPos(mNow, mPrev, -f) : lerpPos(mNow, mNext, f), pl));
    } else v = sepDeg(planetPos(pr[0], ms), planetPos(pr[1], ms));
    return (sepCache[ck] = v);
  }
  function conjunctionEvents(Y, M) {
    const R = monthRange(Y, M), out = [];
    PAIRS.forEach((pr, pi) => {
      const lim = pr[2], moon = pr[0] === 'moon';
      const reach = moon ? 3 : 60;   // how far a run can extend past the month
      const ms0 = R.fromMs + 12 * HOUR, ms1 = R.toMs - 12 * HOUR;
      for (let ms = ms0; ms <= ms1; ms += DAY) {
        if (!(pairSep(pi, ms) < lim)) continue;
        // a run touches this month: find its whole extent, then keep it if its peak is in this month
        let a = ms; while (ms0 - a < reach * DAY && pairSep(pi, a - DAY) < lim) a -= DAY;
        let b = ms; while (b - ms1 < reach * DAY && pairSep(pi, b + DAY) < lim) b += DAY;
        let best = a, min = pairSep(pi, a);
        for (let x = a; x <= b; x += DAY) { const sp = pairSep(pi, x); if (sp < min) { min = sp; best = x; } }
        ms = b;
        const peakKey = keyAt(best), start = keyAt(a), end = keyAt(b);
        const [p1, p2] = pr, ea = PLANET_ELEMENT[p1], eb = PLANET_ELEMENT[p2];
        if (moon) {
          out.push(mkEvent({ id: 'moonconj-' + peakKey + '-' + p2, kind: 'moonConjunction', bodies: [p1, p2], name: 'Moon meets ' + PNAME[p2], element: eb,
            start, end, peak: noonIso(peakKey), peakKey, sep: +min.toFixed(2),
            effects: { nodes: [{ kind: 'tier2', element: eb, body: p2 }] },
            text: 'The Moon passes ' + min.toFixed(1) + '\u00b0 from ' + PNAME[p2] + ': one map node holds a tier 2 ' + elLow(eb) + ' creature.',
            reading: 'Surprise guest! The Moon slips ' + min.toFixed(1) + ' degrees from ' + PNAME[p2] + ', and a tier 2 ' + elLow(eb) + ' creature waits on the map.' }));
        } else {
          const power = {}; power[ea] = 1; power[eb] = 1;
          const els = ea === eb ? elLow(ea) : elLow(ea) + ' and ' + elLow(eb);
          out.push(mkEvent({ id: 'conjunction-' + peakKey + '-' + p1 + '-' + p2, kind: 'conjunction', bodies: [p1, p2], name: PNAME[p1] + ' meets ' + PNAME[p2],
            start, end, peak: noonIso(peakKey), peakKey, sep: +min.toFixed(2), mark: 'conjunction',
            effects: { power },
            banner: PNAME[p1] + ' meets ' + PNAME[p2] + ': ' + els + ' +1 power',
            text: PNAME[p1] + ' and ' + PNAME[p2] + ' within ' + min.toFixed(1) + '\u00b0: ' + els + ' creatures +1 power in every fight, and catches carry the conjunction mark.',
            reading: 'A duet: ' + PNAME[p1] + ' and ' + PNAME[p2] + ' stand ' + min.toFixed(1) + ' degrees apart. ' + els[0].toUpperCase() + els.slice(1) + ' creatures run 1 stronger while they meet.' }));
        }
      }
    });
    return out;
  }

  function ophiuchusEvents(Y, M) {
    if (M < 10) return [];
    const R = monthRange(Y, M);
    const w = ophWindow(Date.UTC(Y, 0, 1));
    if (!w || !(w.start <= R.last && w.end >= R.first)) return [];
    return [mkEvent({ id: 'ophiuchus-' + Y, kind: 'ophiuchus', name: 'Ophiuchus season', start: w.start, end: w.end, peak: w.startAt, peakKey: w.start, mark: 'ophiuchus',
      effects: { shrineHeal: 4, winHeal: 2 },
      banner: 'Ophiuchus season: every win heals 2',
      text: 'The Sun among the Serpent Bearer\u2019s stars: every expedition win heals 2, shrines heal 12, and catches carry the Ophiuchus mark.',
      reading: 'A rare act: the Sun stands among the Serpent Bearer\u2019s stars. The healer\u2019s season: wins heal 2, shrines heal 12, and a thirteenth lineage stirs in its sleep.' })];
  }

  // ---------- caches: one chunk per calendar month (about 5 ms of searches), kept in memory and in
  // localStorage (keyed by engine version, year and the device's UTC offsets, since peak dates use the local date) ----------
  const monthCache = {};
  const EVENTS_VERSION = 2;
  const memStore = {};
  function storeKey(Y) { return 'skybind.events.v' + EVENTS_VERSION + '.' + Y + '.' + new Date(Y, 0, 1).getTimezoneOffset() + '.' + new Date(Y, 6, 1).getTimezoneOffset(); }
  function ls() { try { return typeof localStorage !== 'undefined' && localStorage ? localStorage : null; } catch (e) { return null; } }
  // Only the real current year and its neighbours are stored (test dates far away stay in memory).
  function storable(Y) { return !store.off && Math.abs(Y - new Date().getFullYear()) <= 1; }
  function storedYear(Y) {
    if (!storable(Y)) return null;
    if (memStore[Y]) return memStore[Y];
    const L = ls(); let v = null;
    try { const raw = L && L.getItem(storeKey(Y)); v = raw ? JSON.parse(raw) : null; } catch (e) { v = null; }
    return (memStore[Y] = v && typeof v === 'object' && v.months ? v : { months: {} });
  }
  function saveYear(Y) {
    if (store.off) return;
    const L = ls();
    if (!L) return;
    try {
      L.setItem(storeKey(Y), JSON.stringify(memStore[Y]));
      const drop = [];
      for (let i = 0; i < L.length; i++) {
        const k = L.key(i);
        if (k && k.indexOf('skybind.events.') === 0 && (k.indexOf('skybind.events.v' + EVENTS_VERSION + '.') !== 0 || !storable(+k.split('.')[3]))) drop.push(k);
      }
      drop.forEach(k => L.removeItem(k));
    } catch (e) { /* full or blocked: memory only */ }
  }
  let saveTimer = null;
  function monthEvents(Y, M) {
    const ck = Y * 100 + M;
    if (monthCache[ck]) return monthCache[ck];
    const st = storedYear(Y);
    let list = st && Array.isArray(st.months[M]) ? st.months[M] : null;
    if (!list) {
      list = [].concat(phaseEvents(Y, M), eclipseEvents(Y, M), festivalEvents(Y, M), meteorEvents(Y, M), stationEvents(Y, M), conjunctionEvents(Y, M), ophiuchusEvents(Y, M));
      list.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0) || b.rank - a.rank || (a.id < b.id ? -1 : 1));
      if (st) {
        st.months[M] = list;
        if (typeof setTimeout === 'function' && ls()) { clearTimeout(saveTimer); saveTimer = setTimeout(() => saveYear(Y), 0); }
      }
    }
    return (monthCache[ck] = list);
  }
  // All events whose peak date is in year Y.
  function yearEvents(Y) {
    const out = [], seen = {};
    for (let M = 1; M <= 12; M++) monthEvents(Y, M).forEach(e => { if (!seen[e.id] && yearOf(e.peakKey) === Y) { seen[e.id] = true; out.push(e); } });
    return out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0) || b.rank - a.rank || (a.id < b.id ? -1 : 1));
  }
  // Events whose span covers key: its month's chunk holds them all.
  function eventsOn(key) {
    return monthEvents(yearOf(key), +key.slice(5, 7)).filter(e => e.start <= key && e.end >= key)
      .sort((a, b) => b.rank - a.rank || (a.start < b.start ? -1 : 1));
  }
  function eventCopy(e) { return JSON.parse(JSON.stringify(e)); }

  // SB.sky.upcoming(fromKey, days = 90) -> events that run in [fromKey, fromKey + days], in date order
  // (ongoing ones first, flagged ongoing). Each has inDays (0 when running now).
  function upcomingEvents(fromKey, days, opts) {
    opts = opts || {};
    fromKey = fromKey && /^\d{4}-\d{2}-\d{2}$/.test(fromKey) ? fromKey : SB.sky.todayKey();
    days = days == null ? 90 : Math.max(0, Math.min(800, +days || 0));
    const toKey = U.addDays(fromKey, days);
    const out = [];
    let Y = yearOf(fromKey), M = +fromKey.slice(5, 7);
    const lastC = yearOf(toKey) * 100 + +toKey.slice(5, 7);
    for (; Y * 100 + M <= lastC; M === 12 ? (M = 1, Y++) : M++) {
      monthEvents(Y, M).forEach(e => {
        if (e.end < fromKey || e.start > toKey) return;
        if (opts.majorOnly && !e.major) return;
        if (opts.minRank && e.rank < opts.minRank) return;
        const c = eventCopy(e);
        c.ongoing = e.start <= fromKey;
        c.inDays = c.ongoing ? 0 : keyDiff(e.start, fromKey);
        c.dateKey = e.start;
        out.push(c);
      });
    }
    const seen = {};
    return out.filter(e => (seen[e.id] ? false : (seen[e.id] = true)))
      .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0) || b.rank - a.rank);
  }

  // Synthetic events for the test settings' forced full / new Moon, so effects and marks follow the flags.
  function forcedEvents(d) {
    let ev = d.events || [];
    if (d.forced.full) {
      ev = ev.filter(e => !(e.kind === 'newmoon' || (e.kind === 'supermoon' && e.phase === 'new')));
      if (!ev.some(e => e.kind === 'fullmoon')) ev.push(mkEvent({ id: 'fullmoon-test-' + d.date, kind: 'fullmoon', name: 'Full Moon (test)', start: d.date, end: d.date, peak: d.at, peakKey: d.date, test: true, effects: { full: 1 },
        text: 'Full Moon: Moon cards +2 power, tier 2 creatures roam twice as often, and Lunahare walks the paths.', reading: 'A full Moon, by the test settings. Moon cards run 2 stronger.' }));
    } else if (d.forced.new) {
      ev = ev.filter(e => !(e.kind === 'fullmoon' || e.kind === 'bluemoon' || (e.kind === 'supermoon' && e.phase === 'full')));
      if (!ev.some(e => e.kind === 'newmoon')) ev.push(mkEvent({ id: 'newmoon-test-' + d.date, kind: 'newmoon', name: 'New Moon (test)', start: d.date, end: d.date, peak: d.at, peakKey: d.date, test: true, effects: { newMoon: 1 },
        text: 'New Moon: wild creatures come as Darkmoon forms, +1 power and worth double Skyglass.', reading: 'A new Moon, by the test settings. Darkmoon forms roam the paths.' }));
    }
    d.events = ev.sort((a, b) => b.rank - a.rank);
    return d;
  }

  // SB.sky.effects(skyDay, opts) -> one merged modifier object for every fight and the expedition.
  // These are shared by every player on the date (sky only); weather stays separate.
  // opts.baseOnly: only the base flags (full/new Moon, Mercury/Mars retrograde), no events.
  const EFFECT_CAP = { power: 2, rareMult: 4, lunahare: 0.2, voltjay: 0.2, skyglassMult: 4 };
  function effects(d, opts) {
    opts = opts || {};
    const out = { powerByElement: {}, costByElement: {}, rareMult: 1, spawn: {}, skyglassMult: 1, strikeBonus: 0, drawBonusTurn1: 0,
      festivalElement: null, roamElement: null, mark: null, marks: [], markKinds: [], full: 0, newMoon: 0, mercury: 0, mars: 0,
      darkmoonGuard: 0, driftMergeMult: 1, nodes: [], shrineHeal: 0, winHeal: 0, banners: [], events: [], top: null };
    if (!d) return out;
    const m = d.moon || {}, r = d.retro || {};
    if (m.isFull) out.full = 1;
    if (m.isNew) out.newMoon = 1;
    if (r.mercury) out.mercury = 1;
    if (r.mars) out.mars = 1;
    const evs = opts.baseOnly ? [] : (d.events || []).slice().sort((a, b) => (b.rank || 0) - (a.rank || 0));
    let extraRare = 1, extraGlass = 1;
    evs.forEach(ev => {
      const f = ev.effects || {};
      out.events.push(ev.id);
      if (!out.top && ev.major) out.top = ev.id;
      ['full', 'newMoon', 'mercury', 'mars', 'drawBonusTurn1', 'shrineHeal', 'winHeal'].forEach(k => { if (f[k] > out[k]) out[k] = f[k]; });
      if (f.strikeBonus) out.strikeBonus = Math.max(out.strikeBonus, f.strikeBonus);
      if (f.power) Object.keys(f.power).forEach(el => { out.powerByElement[el] = Math.min(EFFECT_CAP.power, (out.powerByElement[el] || 0) + f.power[el]); });
      if (f.cost) Object.keys(f.cost).forEach(el => { out.costByElement[el] = (out.costByElement[el] || 0) + f.cost[el]; });
      if (f.spawn) Object.keys(f.spawn).forEach(k => { out.spawn[k] = (out.spawn[k] || 0) + f.spawn[k]; });
      if (f.rareMult) extraRare *= f.rareMult;
      if (f.skyglassMult) extraGlass *= f.skyglassMult;
      if (f.driftMergeMult != null) out.driftMergeMult = Math.min(out.driftMergeMult, f.driftMergeMult);
      if (f.festivalElement && !out.festivalElement) out.festivalElement = f.festivalElement;
      if (f.roamElement && !out.roamElement) out.roamElement = f.roamElement;
      (f.nodes || []).forEach(n => { if (!out.nodes.some(x => x.kind === n.kind && x.element === n.element)) out.nodes.push(Object.assign({ event: ev.id }, n)); });
      if (ev.mark) {
        if (!out.mark) out.mark = ev.mark;
        if (out.marks.indexOf(ev.id) < 0) out.marks.push(ev.id);
        if (out.markKinds.indexOf(ev.mark) < 0) out.markKinds.push(ev.mark);
      }
      if (ev.banner && out.banners.indexOf(ev.banner) < 0) out.banners.push(ev.banner);
    });
    // what the Moon's levels mean (level 2 = supermoon)
    if (out.full) { out.rareMult = out.full >= 2 ? 3 : 2; out.spawn.lunahare = (out.spawn.lunahare || 0) + (out.full >= 2 ? 0.10 : 0.05); }
    if (out.newMoon) { out.skyglassMult = out.newMoon >= 2 ? 4 : 2; if (out.newMoon >= 2) out.darkmoonGuard = 1; }
    out.rareMult = +Math.min(EFFECT_CAP.rareMult, out.rareMult * extraRare).toFixed(3);
    out.skyglassMult = +Math.min(EFFECT_CAP.skyglassMult, out.skyglassMult * extraGlass).toFixed(3);
    if (out.spawn.lunahare) out.spawn.lunahare = +Math.min(EFFECT_CAP.lunahare, out.spawn.lunahare).toFixed(3);
    if (out.spawn.voltjay) out.spawn.voltjay = +Math.min(EFFECT_CAP.voltjay, out.spawn.voltjay).toFixed(3);
    return out;
  }
  // The mark entries a catch made on this sky gets: { marks: [eventIds], markKinds: [kinds] }.
  function marksFor(d) {
    const out = { marks: [], markKinds: [] };
    if (!d || !d.events) return out;
    d.events.forEach(ev => {
      if (!ev.mark) return;
      if (out.marks.indexOf(ev.id) < 0) out.marks.push(ev.id);
      if (out.markKinds.indexOf(ev.mark) < 0) out.markKinds.push(ev.mark);
    });
    return out;
  }
  const MARK_NAMES = { meteor: 'Meteor', eclipse: 'Eclipse', supermoon: 'Supermoon', equinox: 'Equinox', solstice: 'Solstice', bluemoon: 'Blue Moon', conjunction: 'Conjunction', ophiuchus: 'Ophiuchus' };
  // A mark id -> a display line, e.g. 'meteor-2027-perseids' -> 'Perseids 2027'.
  function markLabel(id) {
    if (!id) return '';
    const p = String(id).split('-');
    const y = p.find(x => /^\d{4}$/.test(x));
    if (y) { for (const k in monthCache) { const ev = monthCache[k].find(x => x.id === id); if (ev) return ev.name + ' ' + y; } }
    return (MARK_NAMES[p[0]] || label(p[0])) + (y ? ' ' + y : '');
  }

  // ---------- public helpers ----------
  function label(id) {
    if (id == null) return '';
    const s = SIGN_BY_ID[id] || CON_BY_ID[id] || (SB.LINEAGES && SB.LINEAGES[id]) || (SB.ELEMENTS && SB.ELEMENTS[id]);
    if (s) return s.name;
    id = String(id);
    return id.charAt(0).toUpperCase() + id.slice(1);
  }
  function halves(skyDay, body) {
    if (!skyDay) return null;
    const b = body === 'sun' ? skyDay.sun : skyDay.moon;
    return { season: b.season, star: b.star };
  }
  function isTrue(lineage, h) {
    const L = SB.LINEAGES[lineage];
    if (!L || !h) return { seasonTrue: false, starTrue: false };
    return { seasonTrue: h.season === L.season, starTrue: h.star === L.star };
  }
  // Next run of noon snapshots on which the lineage's half ('season' | 'star') is true; the run may start on fromKey.
  function nextWindow(lineage, half, fromKey, body) {
    const L = SB.LINEAGES[lineage];
    if (!L) return null;
    body = body === 'sun' ? 'sun' : 'moon';
    fromKey = fromKey || U.dateKey(new Date());
    const ok = i => { const v = light(body, U.addDays(fromKey, i)); return half === 'star' ? v.star === L.star : v.season === L.season; };
    // The Sun holds each sign and constellation 18+ days, so a 7-day probe can't skip a run; the Moon is probed daily.
    const step = body === 'sun' ? 7 : 1;
    let found = -1;
    for (let i = 0; i <= 400; i += step) {
      if (ok(i)) {
        let j = i;
        for (let k = Math.max(0, i - step + 1); k < i; k++) if (ok(k)) { j = k; break; }
        found = j; break;
      }
    }
    if (found < 0) return null;
    let end = found;
    while (end - found < 60 && ok(end + 1)) end++;
    return { start: U.addDays(fromKey, found), end: U.addDays(fromKey, end) };
  }

  function fmtIn(msLeft) {
    const min = Math.max(1, Math.round(msLeft / 60000));
    if (min < 60) return min + ' min';
    const h = Math.round(msLeft / HOUR);
    if (h < 48) return h + ' h';
    const d = Math.floor(msLeft / DAY), hh = Math.round((msLeft - d * DAY) / HOUR);
    return d + ' d' + (hh ? ' ' + hh + ' h' : '');
  }
  // Next real Moon season or star change from now, or a bigger event within 24 h. Honours the test day offset.
  function countdown(now) {
    const nowMs = (now instanceof Date ? now.getTime() : (typeof now === 'number' ? now : Date.now())) + (test.offsetDays || 0) * DAY;
    const y = new Date(nowMs).getUTCFullYear();
    const mLon = norm(lonAt('moon', nowMs));
    const cands = [];
    const mt = timeLonReaches('moon', nowMs, Math.floor(mLon / 30) * 30 + 30, 3 * HOUR, 4 * DAY);
    if (mt) cands.push({ ms: mt, text: 'Moon leaves ' + possessive(signName(seasonOf(mLon))) + ' season' });
    const nb = nextBoundaryAfter(y, mLon);
    const bt = timeLonReaches('moon', nowMs, nb.lon, 3 * HOUR, 5 * DAY);
    if (bt) cands.push({ ms: bt, text: 'Moon leaves the stars of ' + conName(starOf(mLon, nowMs)) });
    cands.sort((a, b) => a.ms - b.ms);
    let pick = cands[0] || null;
    const big = [];
    const q = A.SearchMoonQuarter(T(nowMs));
    if (q && (q.quarter === 0 || q.quarter === 2)) big.push({ ms: q.time.date.getTime(), text: QUARTER_TEXT[q.quarter] });
    const sLon = norm(lonAt('sun', nowMs));
    const sT = norm(Math.floor(sLon / 30) * 30 + 30);
    const st = A.SearchSunLongitude(sT, T(nowMs), 2);
    if (st) big.push({ ms: st.date.getTime(), text: 'Sun enters ' + possessive(signName(seasonOf(sT + 0.01))) + ' season' });
    ensureEclipses(nowMs);
    eclipseList.forEach(e => { if (e.ms > nowMs) big.push({ ms: e.ms, text: eclipseText(e) }); });
    ['mercury', 'mars'].forEach(b => { const s = nextStation(b, nowMs - 2 * DAY, 4); if (s && s.ms > nowMs) big.push({ ms: s.ms, text: (b === 'mercury' ? 'Mercury' : 'Mars') + (s.retro ? ' turns retrograde' : ' turns direct') }); });
    // the day's big sky events (agent F): meteor peaks, supermoons, festivals, conjunctions, stations
    try {
      const k = keyAt(nowMs), k2 = keyAt(nowMs + DAY);
      [k, k2].forEach(kk => eventsOn(kk).forEach(e => {
        if (!e.major || e.kind === 'eclipse' || e.kind === 'station') return;
        const pm = Date.parse(e.peak);
        if (!(pm > nowMs && pm - nowMs <= DAY)) return;
        const txt = e.kind === 'festival' ? e.name.split(': ')[1] + ' peaks' : e.kind === 'meteor' ? e.name.replace(' meteor shower', '') + ' peak' : e.name;
        const same = big.find(b => Math.abs(b.ms - pm) < 60000);
        if (same) { if (e.rank > (RANK.fullmoon)) same.text = txt; } else big.push({ ms: pm, text: txt });
      }));
    } catch (e) { /* events are extra */ }
    const soon = big.filter(e => e.ms > nowMs && e.ms - nowMs <= DAY).sort((a, b) => a.ms - b.ms)[0];
    if (soon) pick = soon;
    if (!pick) return { text: 'The sky turns slowly tonight', at: iso(nowMs + DAY) };
    return { text: pick.text + ' in ' + fmtIn(pick.ms - nowMs), at: iso(pick.ms) };
  }

  // Vivi, the troupe's astrologer-showwoman, reads the game's day like a show bill. A description, never advice.
  function reading(d) {
    if (!d) return '';
    const mStar = conName(d.moon.star), mSeason = signName(d.moon.season);
    const el = d.discountElement && SB.ELEMENTS[d.discountElement] ? SB.ELEMENTS[d.discountElement].name : 'Nothing';
    const lin = d.roamElement && SB.LINEAGE_BY_ELEMENT[d.roamElement] ? SB.LINEAGES[SB.LINEAGE_BY_ELEMENT[d.roamElement]].name : 'Every';
    const r = U.rng(U.hash('vivi:' + d.date));
    const pre = 'Vivi: ';
    // the biggest event of the day leads (eclipses keep their own lines below)
    const top = (d.events || []).filter(e => e.reading && e.rank >= RANK.ophiuchus && e.kind !== 'eclipse').sort((a, b) => b.rank - a.rank)[0];
    if (top && !d.eclipse) return pre + top.reading;
    if (d.eclipse) {
      return pre + (d.eclipse.kind === 'solar'
        ? 'The big show: ' + (d.eclipse.subtype === 'annular' ? 'an' : 'a') + ' ' + d.eclipse.subtype + ' solar eclipse today! The Moon slides across the Sun, every catch keeps the eclipse mark, and Drift merges cost half.'
        : 'The big show: a ' + d.eclipse.subtype + ' lunar eclipse today! Earth\'s shadow brushes the Moon among the stars of ' + mStar + ', and every catch keeps the eclipse mark.');
    }
    if (d.moon.isFull) return pre + U.pick([
      'Full Moon among the stars of ' + mStar + ', and what a stage! Moon cards run strong, and rare creatures wander closer to the dome.',
      'The Moon is full and bright over ' + mStar + '. Rare wild ones take the stage, and Moon cards gain 2 power.'
    ], r);
    if (d.moon.isNew) return pre + U.pick([
      'Lights down: New Moon. The wild ones come as Darkmoon forms tonight, 1 power stronger and worth double Skyglass.',
      'No Moon on stage tonight. Darkmoon forms roam the paths, tougher than usual and worth twice the Skyglass.'
    ], r);
    if (d.retro.mercury) return pre + 'Mercury walks backwards against the stars, my favourite trick. Every duel draws one card from the bottom of the deck on turn 3.';
    if (d.retro.mars) return pre + U.pick([
      'Mars takes a bow and steps back. Strike tactics turn into shields and heals until it turns direct.',
      'Mars is moving backwards through ' + conName(d.planets[2].star) + '. Strikes protect instead of hit while it lasts.'
    ], r);
    if (d.moon.star === 'ophiuchus') return pre + 'The Moon crosses Ophiuchus, the Serpent Bearer, the act most charts forget. No element costs less, and every lineage roams evenly.';
    if (d.ophiuchus && d.ophiuchus.sunIn) return pre + 'The Sun stands among the Serpent Bearer\'s stars. A thirteenth lineage stirs in its sleep.';
    const sun = 'Sun in ' + possessive(signName(d.sun.season)) + ' season, among the stars of ' + conName(d.sun.star);
    return pre + U.pick([
      'Tonight the Moon plays the stars of ' + mStar + '. ' + el + ' costs 1 less Starlight, and the ' + lin + ' lineage roams most.',
      'Moon in ' + possessive(mSeason) + ' season but among the stars of ' + mStar + ': the two zodiacs argue again, and ' + el.toLowerCase() + ' runs cheap.',
      'A ' + d.moon.phaseName + ' Moon over ' + mStar + ', ' + Math.round(d.moon.lit * 100) + '% lit. ' + lin + ' creatures are out in numbers.',
      sun + '. Tonight the Moon lights ' + mStar + ', and ' + el.toLowerCase() + ' cards cost 1 less.'
    ], r);
  }

  function shareLine(d, weatherKind, kept, bound) {
    if (!d) return 'Skybind';
    const parts = ['Skybind', U.shortDate(d.date), 'Moon in ' + signName(d.moon.season) + ', among the stars of ' + conName(d.moon.star), d.moon.phaseName];
    if (weatherKind) {
      const k = SB.weather && SB.weather.KINDS ? SB.weather.KINDS.find(x => x.id === weatherKind) : null;
      parts.push((k ? k.name : String(weatherKind)).toLowerCase());
    }
    if (kept != null) { parts.push(kept + ' kept'); parts.push((bound == null ? 0 : bound) + ' bound'); }
    return parts.join(' · ');
  }

  SB.sky = {
    day,
    today() { return day(SB.sky.todayKey()); },
    todayKey() { return U.addDays(U.dateKey(new Date()), test.offsetDays || 0); },
    setTest(o) {
      o = o || {};
      ['offsetDays', 'forceFull', 'forceNew', 'forceMercury', 'forceMars'].forEach(k => { if (k in o) test[k] = k === 'offsetDays' ? (Math.round(+o[k]) || 0) : !!o[k]; });
    },
    getTest() { return Object.assign({}, test); },
    halves, isTrue, nextWindow, countdown, reading, shareLine, label,
    // sky events (agent F)
    upcoming: upcomingEvents, effects, marksFor, markLabel, eventsOn(key) { return eventsOn(key).map(eventCopy); },
    _yearEvents(y) { return yearEvents(y).map(eventCopy); }, _noStore(v) { store.off = !!v; },
    _profileMonth(Y, M) { const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()), o = {}; [['phase', phaseEvents], ['eclipse', eclipseEvents], ['festival', festivalEvents], ['meteor', meteorEvents], ['station', stationEvents], ['conj', conjunctionEvents], ['oph', ophiuchusEvents]].forEach(([n, f]) => { const t0 = now(); f(Y, M); o[n] = +(now() - t0).toFixed(1); }); return o; }, EVENT_RANK: RANK, SHOWERS, SUPERMOON_KM,
    // extras for the integrator and tests (not part of the contract)
    _starOfLon(lon, ms) { return starOf(lon, ms == null ? Date.now() : ms); },
    _boundaries: boundaries,
    _stations: stations,
    _eclipses(year) { ensureEclipses(Date.UTC(year, 0, 1), Date.UTC(year + 1, 0, 1)); return eclipseList.filter(e => new Date(e.ms).getUTCFullYear() === year).map(e => ({ kind: e.kind, subtype: e.subtype, peak: iso(e.ms) })); }
  };
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
