// Agent G live-weather test: MET Norway / Open-Meteo / geocoding answered with canned JSON through request
// interception (the real hosts are never contacted), plus the blocked path. Both phone sizes.
// Usage: node /mnt/project-files/skybind/src/tools/g-live.mjs [width height]
import { createRequire } from 'module';
import fs from 'fs';
import crypto from 'crypto';
import { launch, overflowCheck, textClipCheck, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const SHOTS = '/mnt/project-files/skybind/src/tools/g-shots/';
const URL = 'file:///mnt/project-files/skybind/src/dist/index.html';
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const sizes = process.argv[2] ? [[+process.argv[2], +process.argv[3]]] : [[360, 640], [412, 915]];
const CORS = { 'Access-Control-Allow-Origin': '*' };
function metJSON(symbol, temp, wind) {
  const now = Date.now(), h0 = Math.floor(now / 3600e3) * 3600e3;
  const ts = [-1, 0, 1, 2].map(k => ({ time: new Date(h0 + k * 3600e3).toISOString().replace('.000', ''),
    data: { instant: { details: { air_temperature: k === 0 ? temp : temp - 3, wind_speed: k === 0 ? wind : 1 } },
      next_1_hours: { summary: { symbol_code: k === 0 ? symbol : 'cloudy' }, details: { precipitation_amount: 0.4 } } } }));
  return { type: 'Feature', geometry: { type: 'Point', coordinates: [-89.6, 39.8, 30] }, properties: { meta: { updated_at: new Date().toISOString() }, timeseries: ts } };
}
const report = [];
const b = await launch();
for (const [W, H] of sizes) {
  const tag = W + 'x' + H;
  const res = { size: tag, checks: [], overflow: [], clips: [], pageErrors: [], consoleErrors: [], requests: [] };
  const check = (name, ok, info) => res.checks.push((ok ? 'PASS ' : 'FAIL ') + name + (info ? ' | ' + info : ''));
  const page = await b.newPage();
  await page.emulate({ viewport: { width: W, height: H, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: UA });
  page.on('pageerror', e => res.pageErrors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') res.consoleErrors.push(m.text()); });
  // routes: what each host answers right now
  const route = { met: { symbol: 'rainshowers_day', temp: 9, wind: 4 }, om: { code: 95, temp: 21, wind: 6 }, geo: true, block: false };
  await page.setRequestInterception(true);
  page.on('request', req => {
    const u = req.url();
    if (u.startsWith('file://') || u.startsWith('data:') || u.startsWith('blob:')) return req.continue();
    if (u.startsWith('https://fonts.')) {
      const f = '/home/user/testenv/fontcache/' + crypto.createHash('md5').update(u).digest('hex');
      if (!fs.existsSync(f)) return req.abort();
      return req.respond({ status: 200, contentType: u.includes('googleapis') ? 'text/css' : 'font/woff2', headers: CORS, body: fs.readFileSync(f) });
    }
    res.requests.push(u.replace(/^https:\/\//, '').slice(0, 220));
    if (route.block) return req.abort();
    if (u.startsWith('https://api.met.no/weatherapi/locationforecast/2.0/compact?')) {
      if (!route.met) return req.respond({ status: 500, headers: CORS, contentType: 'text/plain', body: 'down' });
      return req.respond({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(metJSON(route.met.symbol, route.met.temp, route.met.wind)) });
    }
    if (u.startsWith('https://api.open-meteo.com/v1/forecast?')) {
      if (!route.om) return req.abort();
      return req.respond({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ latitude: 39.8, longitude: -89.6, current: { time: new Date().toISOString().slice(0, 16), interval: 900, weather_code: route.om.code, temperature_2m: route.om.temp, wind_speed_10m: route.om.wind, precipitation: 1.2 } }) });
    }
    if (u.startsWith('https://geocoding-api.open-meteo.com/v1/search?')) {
      return req.respond({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ results: [
        { name: 'Springfield', latitude: 39.80172, longitude: -89.64371, country: 'United States', country_code: 'US', admin1: 'Illinois' },
        { name: 'Springfield', latitude: 37.21533, longitude: -93.29824, country: 'United States', country_code: 'US', admin1: 'Missouri' }] }) });
    }
    return req.abort();
  });
  // a save past the tutorial, and a place already set (as if chosen yesterday)
  await page.evaluateOnNewDocument(() => {
    if (sessionStorage.getItem('glive')) return; sessionStorage.setItem('glive', '1');
    localStorage.clear();
    localStorage.setItem('skybind.save.v1', JSON.stringify({ v: 1, tutorialDone: true }));
    localStorage.setItem('skybind.place.v1', JSON.stringify({ name: 'Testville, IL, US', lat: 39.8, lon: -89.6 }));
  });
  await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  const shot = async (name, wait = 400) => { await sleep(wait); const clips = await textClipCheck(page); if (clips.length) res.clips.push({ screen: name, clips }); const off = await overflowCheck(page); if (off.length) res.overflow.push({ screen: name, off }); await page.screenshot({ path: SHOTS + tag + '-' + name + '.png' }); };
  const click = async (sel) => { const el = await page.$(sel); if (!el) throw new Error('missing ' + sel); await el.click(); await sleep(150); };
  const text = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent : null; }, sel);
  const live = () => page.evaluate(() => JSON.parse(localStorage.getItem('skybind.weather.live.v1') || 'null'));
  const toWeather = () => page.evaluate(() => { const sc = document.querySelector('.home-scroll'), el = document.querySelector('.weather'); if (sc && el) sc.scrollTop = el.offsetTop - 60; });
  const metCount = () => res.requests.filter(r => r.startsWith('api.met.no')).length;
  try {
    // 1. app open fetches MET once; home shows live weather with the credit
    await click('[data-id=start]');
    await page.waitForFunction(() => document.querySelector('.weather.live'), { timeout: 15000 });
    await toWeather();
    await shot('g30-live-met');
    let lv = await live();
    const wx = await page.evaluate(() => SB.weather.get(SB.meta.today()));
    check('MET rainshowers -> rain, cached with source', lv && lv.kind === 'rain' && lv.source === 'met' && lv.place.name === 'Testville, IL, US', JSON.stringify({ kind: lv && lv.kind, source: lv && lv.source, temp: lv && lv.temp }));
    check('get() live, unlocked', wx.source === 'live' && wx.locked === false && wx.kind === 'rain', JSON.stringify(wx));
    const credit = await text('[data-id=w-credit]');
    check('credit text', /^Live weather: MET Norway \(CC BY 4\.0\) · \d{1,2}:\d{2}.* · Testville, IL, US/.test(credit || ''), credit);
    check('picker hidden while live', !(await page.$('[data-id=w-rain]')));
    check('manual set refused while live', !(await page.evaluate(() => SB.weather.set(SB.meta.today(), 'heat'))));
    check('MET request used 2 decimals, no extra params', res.requests.some(r => /^api\.met\.no\/weatherapi\/locationforecast\/2\.0\/compact\?lat=39\.80&lon=-89\.60$/.test(r)), res.requests.filter(r => r.startsWith('api.met.no'))[0]);
    // 2. returning home inside 3 h uses the cache
    const n1 = metCount();
    await click('[data-id=settings]'); await click('.hdr .back'); await sleep(400);
    check('cache fresh: no new request on returning home', metCount() === n1, 'MET requests ' + metCount());
    // 3. older than 3 h: refresh; MET fails (500) -> Open-Meteo thunder -> storm
    route.met = null;
    await page.evaluate(() => { const v = JSON.parse(localStorage.getItem('skybind.weather.live.v1')); v.fetchedAt = new Date(Date.now() - 4 * 3600e3).toISOString(); localStorage.setItem('skybind.weather.live.v1', JSON.stringify(v)); });
    await click('[data-id=settings]'); await click('.hdr .back');
    await page.waitForFunction(() => { const v = JSON.parse(localStorage.getItem('skybind.weather.live.v1') || 'null'); return v && v.source === 'openmeteo'; }, { timeout: 15000 });
    await sleep(500);
    lv = await live();
    check('stale -> refresh; MET down -> Open-Meteo WMO 95 -> storm', lv.kind === 'storm' && lv.source === 'openmeteo', JSON.stringify({ kind: lv.kind, source: lv.source }));
    const omReq = res.requests.find(r => r.startsWith('api.open-meteo.com'));
    check('Open-Meteo asks wind in m/s', /wind_speed_unit=ms/.test(omReq || ''), omReq);
    check('Open-Meteo credit', /Open-Meteo \(CC BY 4\.0\)/.test(await text('[data-id=w-credit]') || ''), await text('[data-id=w-credit]'));
    check('sky scene follows the live weather', await page.evaluate(() => SB.weather.get(SB.meta.today()).kind) === 'storm');
    await toWeather();
    await shot('g31-live-openmeteo');
    // 4. city search -> pick -> MET clear 30 C -> heat
    route.met = { symbol: 'clearsky_day', temp: 30, wind: 2 };
    await click('[data-id=w-place]');
    await page.type('[data-id=loc-q]', 'Springfield');
    await click('[data-id=loc-search]');
    await page.waitForSelector('[data-id=loc-pick-0]', { timeout: 10000 });
    await shot('g32-city-results');
    await click('[data-id=loc-pick-0]');
    await page.waitForFunction(() => /MET Norway/.test((document.querySelector('.loc-live') || {}).textContent || ''), { timeout: 15000 });
    await shot('g33-city-set');
    const pl = await page.evaluate(() => SB.weather.place());
    check('picked place stored rounded to 0.1', pl.name === 'Springfield, Illinois, US' && pl.lat === 39.8 && pl.lon === -89.6, JSON.stringify(pl));
    check('stored place has only name + coordinates', JSON.stringify(Object.keys(pl).sort()) === '["lat","lon","name"]');
    lv = await live();
    check('MET clearsky 30 C -> heat', lv.kind === 'heat' && lv.source === 'met', lv.kind);
    await click('.hdr .back');
    await toWeather();
    await shot('g34-live-heat');
    // 5. an expedition takes the live weather
    const expW = await page.evaluate(() => { SB.ui.debug.startExpedition(true); return SB.meta.state.current && SB.meta.state.current.weather; });
    check('expedition uses the live weather', expW === 'heat', expW);
    await page.evaluate(() => { SB.meta.setCurrent(null); SB.ui.go('home'); });
    // 6. blocked network: today's cached live weather still applies
    route.block = true;
    await page.evaluate(() => { const v = JSON.parse(localStorage.getItem('skybind.weather.live.v1')); v.fetchedAt = new Date(Date.now() - 5 * 3600e3).toISOString(); localStorage.setItem('skybind.weather.live.v1', JSON.stringify(v)); });
    await page.evaluate(() => SB.weather.refresh({ force: true }));
    await page.evaluate(() => SB.ui.go('home')); await sleep(300);
    check('blocked + cache from today -> cached live weather still used', await page.evaluate(() => SB.weather.get(SB.meta.today()).source) === 'live' && !!(await page.$('.weather.live')));
    // 7. blocked + cache from yesterday -> labelled picker with the daily lock
    await page.evaluate(() => { const v = JSON.parse(localStorage.getItem('skybind.weather.live.v1')); v.date = SB.util.addDays(v.date, -1); localStorage.setItem('skybind.weather.live.v1', JSON.stringify(v)); });
    await page.evaluate(() => SB.weather.refresh({ force: true }));
    await page.evaluate(() => SB.ui.go('home')); await sleep(300);
    await toWeather();
    await shot('g35-blocked-picker');
    check('blocked + old cache -> picker labelled', (await text('[data-id=w-status]') || '').indexOf('Live weather can\u2019t load here; set today\u2019s weather') === 0 && !!(await page.$('[data-id=w-rain]')), await text('[data-id=w-status]'));
    await click('[data-id=w-snow]');
    check('manual pick locks for the day', JSON.stringify(await page.evaluate(() => SB.weather.get(SB.meta.today()))) === '{"kind":"snow","locked":true,"source":"manual"}' && await page.evaluate(() => document.querySelector('[data-id=w-rain]').disabled));
    // 8. "Use my location" with no place: asks only on the tap (stubbed device position), then live again
    route.block = false; route.met = { symbol: 'fog', temp: 3, wind: 1 };
    await page.evaluate(() => { SB.weather.clearPlace(); window.__geoCalls = 0; Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition(ok) { window.__geoCalls++; setTimeout(() => ok({ coords: { latitude: 51.4779, longitude: -0.0015 } }), 50); } } }); SB.ui.go('home'); });
    await toWeather();
    await shot('g36-noplace');
    check('no geolocation call before the tap', await page.evaluate(() => window.__geoCalls) === 0);
    await click('[data-id=w-gps]');
    await page.waitForFunction(() => document.querySelector('.weather.live'), { timeout: 15000 });
    await toWeather();
    await shot('g37-gps-fog');
    check('Use my location -> place rounded, fog', await page.evaluate(() => { const p = SB.weather.place(); return p.lat === 51.5 && p.lon === 0 && SB.weather.get(SB.meta.today()).kind === 'fog'; }), JSON.stringify(await page.evaluate(() => SB.weather.place())));
    // 9. geolocation refused -> message, no crash
    await page.evaluate(() => { SB.weather.clearPlace(); Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition(ok, err) { setTimeout(() => err({ code: 1 }), 30); } } }); SB.ui.go('home'); });
    await click('[data-id=w-gps]'); await sleep(400);
    check('geolocation denied -> message', /turned off for this site/.test(await text('.w-msg') || ''), await text('.w-msg'));
    await toWeather();
    await shot('g38-gps-denied');
  } catch (e) {
    res.checks.push('FAIL exception: ' + e.message);
    try { await page.screenshot({ path: SHOTS + tag + '-g3z-failure.png' }); } catch (x) { /* none */ }
  }
  res.warnings = await page.evaluate(() => SB.ui.warnings.slice()).catch(() => []);
  report.push(res);
  await page.close();
}
await b.close();
console.log(JSON.stringify(report, null, 1));
const nClips = report.reduce((a, r) => a + (r.clips || []).reduce((x, c) => x + c.clips.length, 0), 0);
console.error('text clips: ' + nClips);
if (nClips) process.exitCode = 1;
