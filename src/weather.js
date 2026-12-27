/* Skybind weather (agent A, live feed by agent G). Contract section 5.

   Live weather: the player gives a place (a "Use my location" tap, a city search, or typed coordinates),
   and the game reads the current hour's forecast for it, maps it to one of the nine weather kinds and
   caches it for 3 hours. Where the page can't fetch (the Claude artifact page blocks outside requests,
   the phone is offline, or no place is set) it falls back to today's cached live weather, else to the
   one-tap manual picker, which locks for the day.

   Terms (keep this comment with the code):
   - MET Norway Locationforecast (api.met.no) is the main source. Its data is CC BY 4.0, so the credit
     "MET Norway (CC BY 4.0)" is shown with it. Browsers may call it directly at low volume with a plain
     GET (no custom headers; the browser's Origin header identifies the site). Coordinates go at most
     2 decimals here. Once traffic grows, MET's terms need a caching proxy (for example a Cloudflare
     Worker keyed by a rounded grid cell) that sends an identifying User-Agent and honours Expires /
     If-Modified-Since. Only this file changes then.
   - Open-Meteo (geocoding for the city search, and the fallback forecast) is free for NON-COMMERCIAL
     use only (data CC BY 4.0). Before the game makes any money it must switch to MET only (or a paid
     Open-Meteo plan) and a self-made city search (for example a bundled list of cities).
   - The place is kept only on this device ('skybind.place.v1'), rounded to 0.1 degree (about 11 km),
     and is sent only to the weather services above. Location is asked for only on the player's tap.

   API: get(dateKey) -> { kind, locked, source: 'live' | 'manual', ... }, set, favours, isStorm, name,
   refresh() -> Promise, place(), setPlace(), clearPlace(), locate() -> Promise, search(q) -> Promise,
   status(), credit(), mapSymbol(), mapWmo(), parseMet(), parseOpenMeteo(). `live` is the live record
   that applies today, or null. */
(function (SB) {
  'use strict';
  const KEY = 'skybind.weather.v1';            // manual choice { date, kind, locked }
  const PKEY = 'skybind.place.v1';             // { name, lat, lon } (0.1 degree)
  const LKEY = 'skybind.weather.live.v1';      // { date, fetchedAt, source, kind, symbol, temp, wind, precip, place }
  const FRESH_MS = 3 * 3600 * 1000;            // refresh live weather when older than 3 hours
  const RETRY_MS = 10 * 60 * 1000;             // after a failed fetch, wait before trying again (unless forced)
  const TIMEOUT_MS = 9000;
  const MET_URL = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
  const OM_URL = 'https://api.open-meteo.com/v1/forecast';
  // The GitHub Pages version, where live weather and location work. The Claude page's frame blocks outside
  // requests and the device location, so there the game says so and links here instead of failing silently.
  const PAGES_URL = 'https://fourier18.github.io/skybind/';
  // Where the game is running: 'claude' (the Claude page: no outside requests, no location), 'pages', 'file' or a host name.
  function host() {
    try {
      if (typeof window !== 'undefined' && window.claude && typeof window.claude.use === 'function') return 'claude';
      const h = (typeof location !== 'undefined' && location.hostname) || '';
      if (/(^|\.)github\.io$/.test(h)) return 'pages';
      if (typeof location !== 'undefined' && location.protocol === 'file:') return 'file';
      return h || 'unknown';
    } catch (e) { return 'unknown'; }
  }
  function canGoLive() { return host() !== 'claude'; }
  function logTry(data) { try { if (SB.log && SB.log.record) SB.log.record('location', Object.assign({ host: host() }, data)); } catch (e) { /* never throws */ } }
  function errText(e) { return String((e && (e.message || e.name)) || e || 'error').slice(0, 120); }
  const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
  const REV_URL = 'https://api.bigdatacloud.net/data/reverse-geocode-client';
  const PROVIDERS = { met: 'MET Norway (CC BY 4.0)', openmeteo: 'Open-Meteo (CC BY 4.0)' };

  const KINDS = [
    { id: 'mild', name: 'Mild', favours: null },
    { id: 'clear', name: 'Clear', favours: 'fire' },
    { id: 'clouds', name: 'Clouds', favours: 'earth' },
    { id: 'rain', name: 'Rain', favours: 'water' },
    { id: 'storm', name: 'Storm', favours: 'air' },
    { id: 'snow', name: 'Snow', favours: 'water' },
    { id: 'fog', name: 'Fog', favours: 'earth' },
    { id: 'wind', name: 'Wind', favours: 'air' },
    { id: 'heat', name: 'Heat', favours: 'fire' }
  ];
  const BY_ID = {};
  KINDS.forEach(k => { BY_ID[k.id] = k; });

  // ---- storage (guarded; memory fallback in Node or when localStorage throws) ----
  const mem = {};
  function storage() {
    try { if (typeof localStorage !== 'undefined' && localStorage) return localStorage; } catch (e) { /* blocked */ }
    return null;
  }
  function rd(key) {
    const ls = storage();
    if (ls) {
      try { const raw = ls.getItem(key); if (raw) return JSON.parse(raw); if (!(key in mem)) return null; } catch (e) { /* fall back */ }
    }
    return key in mem ? mem[key] : null;
  }
  function wr(key, v) {
    mem[key] = v;
    const ls = storage();
    if (ls) { try { ls.setItem(key, JSON.stringify(v)); } catch (e) { /* memory only */ } }
  }
  function rm(key) {
    delete mem[key];
    const ls = storage();
    if (ls) { try { ls.removeItem(key); } catch (e) { /* ignore */ } }
  }
  function emit(evt, data) { if (SB.bus) SB.bus.emit(evt, data); }
  function realToday() { return SB.util.dateKey(new Date()); }
  function r1(x) { return Math.round(x * 10) / 10; }
  function num(x) { return typeof x === 'number' && isFinite(x) ? x : null; }

  // ---- manual choice ----
  function readManual() {
    const v = rd(KEY);
    return v && typeof v.date === 'string' && BY_ID[v.kind] ? v : null;
  }

  // ---- place ----
  function readPlace() {
    const p = rd(PKEY);
    if (!p || typeof p.lat !== 'number' || typeof p.lon !== 'number' || !isFinite(p.lat) || !isFinite(p.lon)) return null;
    return p;
  }
  function samePlace(a, b) { return !!(a && b && r1(a.lat) === r1(b.lat) && r1(a.lon) === r1(b.lon)); }
  function placeKey(p) { return p ? r1(p.lat) + ',' + r1(p.lon) : ''; }

  // ---- live cache ----
  function readLive() {
    const v = rd(LKEY);
    return v && BY_ID[v.kind] && typeof v.date === 'string' && v.fetchedAt ? v : null;
  }
  // The live record that applies on dateKey: fetched on that (real, local) date for the current place.
  function liveFor(dateKey) {
    const v = readLive(), p = readPlace();
    if (!v || !p || !samePlace(v.place, p)) return null;
    if (v.date !== (dateKey || realToday())) return null;
    return v;
  }

  // ---- mapping to the game's kinds ----
  // MET symbol_code (e.g. 'rainshowers_day', 'heavyrainandthunder', 'partlycloudy_night'), plus details.
  function mapSymbol(symbol, temp, wind, precip) {
    const s = String(symbol || '').toLowerCase().replace(/_(day|night|polartwilight)$/, '');
    if (/thunder/.test(s)) return 'storm';
    if (/snow/.test(s)) return 'snow';
    if (/rain|sleet|showers|drizzle/.test(s)) return 'rain';
    if (/fog/.test(s)) return 'fog';
    if (typeof wind === 'number' && wind >= 10) return 'wind';
    if (s === 'clearsky' || s === 'fair') return (typeof temp === 'number' && temp >= 28) ? 'heat' : 'clear';
    if (/cloudy/.test(s)) return 'clouds';
    if (!s && typeof precip === 'number' && precip >= 0.5) return (typeof temp === 'number' && temp <= 0) ? 'snow' : 'rain';
    return 'mild';
  }
  // WMO weather code (Open-Meteo) -> a MET-style symbol, so both sources map the same way.
  function wmoSymbol(code) {
    code = +code;
    if (code === 0) return 'clearsky';
    if (code === 1) return 'fair';
    if (code === 2) return 'partlycloudy';
    if (code === 3) return 'cloudy';
    if (code === 45 || code === 48) return 'fog';
    if (code >= 51 && code <= 55) return 'drizzle';
    if (code === 56 || code === 57 || code === 66 || code === 67) return 'sleet';
    if (code >= 61 && code <= 65) return 'rain';
    if (code >= 71 && code <= 77) return 'snow';
    if (code >= 80 && code <= 82) return 'rainshowers';
    if (code === 85 || code === 86) return 'snowshowers';
    if (code >= 95 && code <= 99) return 'rainandthunder';
    return '';
  }
  function mapWmo(code, temp, wind, precip) { return mapSymbol(wmoSymbol(code), temp, wind, precip); }

  // MET compact JSON -> { symbol, temp, wind, precip, time } for the current hour.
  function parseMet(j, nowMs) {
    const ts = j && j.properties && j.properties.timeseries;
    if (!Array.isArray(ts) || !ts.length) throw new Error('MET: no timeseries');
    const now = nowMs == null ? Date.now() : nowMs;
    let pick = ts[0];
    for (const t of ts) { const at = Date.parse(t.time); if (!isFinite(at)) continue; if (at <= now) pick = t; else break; }
    const d = pick.data || {};
    const inst = (d.instant && d.instant.details) || {};
    const nx = d.next_1_hours || d.next_6_hours || d.next_12_hours || {};
    const symbol = (nx.summary && nx.summary.symbol_code) || '';
    const precip = nx.details ? num(nx.details.precipitation_amount) : null;
    return { symbol, temp: num(inst.air_temperature), wind: num(inst.wind_speed), precip, time: pick.time };
  }
  // Open-Meteo forecast JSON (current=weather_code,temperature_2m,wind_speed_10m,precipitation; wind in m/s).
  function parseOpenMeteo(j) {
    const c = j && j.current;
    if (!c || c.weather_code == null) throw new Error('Open-Meteo: no current block');
    return { symbol: wmoSymbol(c.weather_code), code: +c.weather_code, temp: num(c.temperature_2m), wind: num(c.wind_speed_10m), precip: num(c.precipitation), time: c.time };
  }

  // ---- network ----
  function getJSON(url) {
    if (typeof fetch !== 'function') return Promise.reject(new Error('no fetch'));
    let ctl = null, timer = null;
    try { ctl = typeof AbortController !== 'undefined' ? new AbortController() : null; } catch (e) { ctl = null; }
    let p;
    try {
      p = fetch(url, ctl ? { signal: ctl.signal } : undefined).then(r => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      });
    } catch (e) { return Promise.reject(e); }
    const t = new Promise((_, rej) => { timer = setTimeout(() => { try { if (ctl) ctl.abort(); } catch (e) { /* ignore */ } rej(new Error('timeout')); }, TIMEOUT_MS); });
    return Promise.race([p, t]).then(v => { clearTimeout(timer); return v; }, e => { clearTimeout(timer); throw e; });
  }
  function metUrl(p) { return MET_URL + '?lat=' + (+p.lat).toFixed(2) + '&lon=' + (+p.lon).toFixed(2); }
  function omUrl(p) {
    return OM_URL + '?latitude=' + (+p.lat).toFixed(2) + '&longitude=' + (+p.lon).toFixed(2) +
      '&current=weather_code,temperature_2m,wind_speed_10m,precipitation&wind_speed_unit=ms';
  }

  let inflight = null;
  const st = { loading: false, reason: null, failedAt: 0, failedFor: '' };
  function offline() { try { return typeof navigator !== 'undefined' && navigator.onLine === false; } catch (e) { return false; } }

  function save(source, d, p) {
    const rec = { date: realToday(), fetchedAt: new Date().toISOString(), source, kind: mapSymbol(d.symbol, d.temp, d.wind, d.precip),
      symbol: d.symbol || '', temp: d.temp, wind: d.wind, precip: d.precip, place: { name: p.name, lat: r1(p.lat), lon: r1(p.lon) } };
    wr(LKEY, rec);
    st.reason = null; st.failedAt = 0; st.failedFor = '';
    emit('weather', { date: rec.date, kind: rec.kind, source: 'live' });
    return { ok: true, changed: true, kind: rec.kind, source: rec.source };
  }

  // refresh({ force }) -> Promise<{ ok, changed, reason?, kind?, source?, cached? }>. Never rejects.
  function refresh(opts) {
    opts = opts || {};
    if (inflight) return inflight;
    const p = readPlace();
    if (!p) { st.reason = 'noplace'; return Promise.resolve({ ok: false, changed: false, reason: 'noplace' }); }
    const c = readLive();
    if (!opts.force && c && samePlace(c.place, p) && c.date === realToday() && (Date.now() - Date.parse(c.fetchedAt)) < FRESH_MS) {
      return Promise.resolve({ ok: true, changed: false, cached: true, kind: c.kind, source: c.source });
    }
    if (!opts.force && st.failedAt && st.failedFor === placeKey(p) && Date.now() - st.failedAt < RETRY_MS) {
      return Promise.resolve({ ok: false, changed: false, reason: st.reason || 'blocked' });
    }
    st.loading = true;
    emit('weatherStatus', { loading: true });
    let metErr = null, omErr = null;
    inflight = getJSON(metUrl(p)).then(j => save('met', parseMet(j), p))
      .catch(e => { metErr = errText(e); return getJSON(omUrl(p)).then(j => save('openmeteo', parseOpenMeteo(j), p)); })
      .then(res => { logTry({ method: 'weather', ok: true, provider: res.source, metError: metErr }); return res; }, e => {
        omErr = errText(e);
        st.reason = offline() ? 'offline' : 'blocked';
        st.failedAt = Date.now(); st.failedFor = placeKey(p);
        logTry({ method: 'weather', ok: false, reason: st.reason, metError: metErr, omError: omErr });
        return { ok: false, changed: true, reason: st.reason };
      })
      .then(res => { st.loading = false; inflight = null; emit('weatherStatus', { loading: false, ok: res.ok }); return res; });
    return inflight;
  }

  // ---- place setters ----
  function setPlace(p) {
    if (!p) return null;
    const lat = +p.lat, lon = +p.lon;
    if (p.lat === '' || p.lon === '' || p.lat == null || p.lon == null) return null;
    if (!isFinite(lat) || !isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    const v = { name: String(p.name || (r1(lat).toFixed(1) + ', ' + r1(lon).toFixed(1))).slice(0, 60), lat: r1(lat), lon: r1(lon) };
    const old = readPlace();
    wr(PKEY, v);
    if (!samePlace(old, v)) { rm(LKEY); st.failedAt = 0; st.failedFor = ''; st.reason = null; }
    emit('weather', { place: v.name });
    return v;
  }
  function clearPlace() { rm(PKEY); rm(LKEY); st.failedAt = 0; st.failedFor = ''; st.reason = 'noplace'; emit('weather', { place: null }); }

  // locate() -> Promise<place>. Call only from the player's tap (it asks for the device location).
  // Rejects with Error('nogeo' | 'denied' | 'unavailable').
  function locate() {
    return locate0().then(pl => { logTry({ method: 'gps', ok: true }); return pl; }, e => { logTry({ method: 'gps', ok: false, error: errText(e) }); throw e; });
  }
  function locate0() {
    return new Promise((resolve, reject) => {
      let geo = null;
      try { geo = typeof navigator !== 'undefined' && navigator.geolocation; } catch (e) { geo = null; }
      if (!geo || typeof geo.getCurrentPosition !== 'function') { reject(new Error('nogeo')); return; }
      try {
        geo.getCurrentPosition(pos => {
          const lat = pos.coords.latitude, lon = pos.coords.longitude;
          const pl = setPlace({ name: 'Near ' + r1(lat).toFixed(1) + ', ' + r1(lon).toFixed(1), lat, lon });
          if (pl) { resolve(pl); nameIt(); } else reject(new Error('unavailable'));
        }, err => reject(new Error(err && err.code === 1 ? 'denied' : err && err.code === 3 ? 'timeout' : 'unavailable')), { enableHighAccuracy: false, timeout: 15000, maximumAge: 30 * 60 * 1000 });
      } catch (e) { reject(new Error('nogeo')); }
    });
  }
  // v0.3.6: a place set by "Use my location" gets its town's name (BigDataCloud's free client-side reverse lookup:
  // only the rounded coordinates are sent). Until then, or if the lookup fails, it shows the coordinates.
  let naming = false;
  function nameIt() {
    const p = readPlace();
    if (naming || !p || !/^Near /.test(p.name) || typeof fetch !== 'function') return;
    naming = true;
    getJSON(REV_URL + '?latitude=' + p.lat + '&longitude=' + p.lon + '&localityLanguage=en').then(j => {
      const town = j && (j.city || j.locality), region = j && (j.principalSubdivision || j.countryName);
      const now = readPlace();
      if (!town || !now || now.lat !== p.lat || now.lon !== p.lon) return;
      const v = { name: (town + (region && region !== town ? ', ' + region : '')).slice(0, 60), lat: p.lat, lon: p.lon };
      wr(PKEY, v);
      const lv = rd(LKEY); if (lv && lv.place) { lv.place.name = v.name; wr(LKEY, lv); }
      emit('weather', { place: v.name, changed: true });
    }).catch(() => {}).then(() => { naming = false; });
  }
  // search(q) -> Promise<[ { name, lat, lon } ]> (Open-Meteo geocoding, up to 5 places). Rejects when it can't load.
  function search(q) {
    q = String(q || '').trim();
    if (q.length < 2) return Promise.resolve([]);
    return search0(q).then(list => { logTry({ method: 'search', ok: true, results: list.length }); return list; }, e => { logTry({ method: 'search', ok: false, error: errText(e) }); throw e; });
  }
  function search0(q) {
    return getJSON(GEO_URL + '?name=' + encodeURIComponent(q) + '&count=5&language=en&format=json').then(j => {
      const list = (j && Array.isArray(j.results)) ? j.results : [];
      return list.filter(r => typeof r.latitude === 'number' && typeof r.longitude === 'number').slice(0, 5).map(r => ({
        name: [r.name, r.admin1 && r.admin1 !== r.name ? r.admin1 : null, r.country_code || r.country].filter(Boolean).join(', '),
        lat: r.latitude, lon: r.longitude
      }));
    });
  }

  function hhmm(iso) {
    try { return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) { return String(iso || '').slice(11, 16); }
  }

  SB.weather = {
    KINDS,
    get(dateKey) {
      const lv = liveFor(dateKey);
      if (lv) return { kind: lv.kind, locked: false, source: 'live', provider: lv.source, fetchedAt: lv.fetchedAt, place: lv.place && lv.place.name, temp: lv.temp, wind: lv.wind, symbol: lv.symbol };
      const v = readManual();
      if (v && v.date === dateKey) return { kind: v.kind, locked: !!v.locked, source: 'manual' };
      return { kind: 'mild', locked: false, source: 'manual' };
    },
    // Manual choice: locks for that date. Refused while live weather applies to that date.
    set(dateKey, kind) {
      if (!BY_ID[kind] || !dateKey) return false;
      if (liveFor(dateKey)) return false;
      const v = readManual();
      if (v && v.date === dateKey && v.locked) return false;
      wr(KEY, { date: dateKey, kind, locked: true });
      emit('weather', { date: dateKey, kind, source: 'manual' });
      return true;
    },
    favours(kind) { const k = BY_ID[kind]; return k ? k.favours : null; },
    isStorm(kind) { return kind === 'storm'; },
    name(kind) { const k = BY_ID[kind]; return k ? k.name : 'Mild'; },
    refresh,
    place() { return readPlace(); },
    setPlace, clearPlace, locate, search, host, canGoLive, PAGES_URL,
    // { live (applies on dateKey), loading, reason: null | 'noplace' | 'blocked' | 'offline', place, stale, provider }
    status(dateKey) {
      const p = readPlace(), lv = liveFor(dateKey || realToday());
      return { live: !!lv, loading: !!st.loading, reason: p ? (lv ? null : st.reason) : 'noplace', place: p,
        stale: !!(lv && Date.now() - Date.parse(lv.fetchedAt) >= FRESH_MS), provider: lv ? lv.source : null };
    },
    // 'Live weather: MET Norway (CC BY 4.0) · 14:05 · Springfield' for the record that applies, or ''.
    credit(dateKey) {
      const lv = liveFor(dateKey || realToday());
      if (!lv) return '';
      nameIt();
      const nm = (readPlace() || {}).name || (lv.place && lv.place.name) || 'Your location';
      return 'Weather for ' + nm + ' · updated ' + hhmm(lv.fetchedAt);
    },
    PROVIDERS, FRESH_MS,
    mapSymbol, mapWmo, wmoSymbol, parseMet, parseOpenMeteo, metUrl, omUrl,
    get live() { return liveFor(realToday()); },
    // Test helper (settings' "reset" and Node tests): forget the manual choice; with all, also the place and live cache.
    _clear(all) { rm(KEY); if (all) { rm(PKEY); rm(LKEY); st.failedAt = 0; st.failedFor = ''; st.reason = null; } }
  };
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
