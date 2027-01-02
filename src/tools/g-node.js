// Agent G Node tests: weather mapping/parsing, deck codes. Run: NODE_PATH=/home/user/sbwork/node_modules node tools/g-node.js
const path = require('path'); const src = path.join(__dirname, '..');
['core.js', 'sky.js', 'weather.js', 'cards.js', 'battle.js', 'ai.js', 'archons.js', 'expedition.js', 'meta.js'].forEach(f => require(path.join(src, f)));
const SB = globalThis.SB; let pass = 0, fail = 0;
function check(name, ok, info) { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (info ? '  | ' + info : '')); }
const W = SB.weather;
const cases = [['clearsky_day', 20, 2, 'clear'], ['clearsky_day', 30, 2, 'heat'], ['fair_night', 29, 1, 'heat'], ['fair_day', 12, 3, 'clear'],
  ['partlycloudy_day', 15, 3, 'clouds'], ['cloudy', 10, 4, 'clouds'], ['cloudy', 10, 12, 'wind'], ['rainshowers_day', 10, 3, 'rain'], ['heavyrain', 8, 15, 'rain'],
  ['lightsleet', 1, 2, 'rain'], ['sleetshowers_night', 1, 2, 'rain'], ['snow', -3, 2, 'snow'], ['heavysnowshowers_day', -2, 2, 'snow'], ['fog', 4, 1, 'fog'],
  ['rainandthunder', 18, 5, 'storm'], ['lightssnowshowersandthunder_day', -1, 3, 'storm'], ['', 10, 2, 'mild'], ['clearsky_day', 20, 11, 'wind']];
cases.forEach(([s, t, w, k]) => check('MET ' + (s || '(none)') + ' ' + t + 'C ' + w + 'm/s -> ' + k, W.mapSymbol(s, t, w, 0) === k, W.mapSymbol(s, t, w, 0)));
[[0, 20, 'clear'], [1, 30, 'heat'], [2, 10, 'clouds'], [3, 10, 'clouds'], [45, 3, 'fog'], [53, 8, 'rain'], [63, 8, 'rain'], [66, 0, 'rain'], [73, -4, 'snow'], [81, 9, 'rain'], [86, -1, 'snow'], [95, 20, 'storm'], [99, 20, 'storm']]
  .forEach(([c, t, k]) => check('WMO ' + c + ' -> ' + k, W.mapWmo(c, t, 3, 0) === k, W.mapWmo(c, t, 3, 0)));
const now = Date.parse('2026-12-26T14:20:00Z');
const met = { properties: { timeseries: [
  { time: '2026-12-26T13:00:00Z', data: { instant: { details: { air_temperature: 3.1, wind_speed: 4 } }, next_1_hours: { summary: { symbol_code: 'cloudy' }, details: { precipitation_amount: 0 } } } },
  { time: '2026-12-26T14:00:00Z', data: { instant: { details: { air_temperature: 2.4, wind_speed: 5.2 } }, next_1_hours: { summary: { symbol_code: 'lightsnow' }, details: { precipitation_amount: 0.3 } } } },
  { time: '2026-12-26T15:00:00Z', data: { instant: { details: { air_temperature: 2.0, wind_speed: 5 } }, next_1_hours: { summary: { symbol_code: 'clearsky_day' } } } }] } };
const pm = W.parseMet(met, now);
check('parseMet picks the current hour', pm.symbol === 'lightsnow' && pm.temp === 2.4 && pm.wind === 5.2 && pm.precip === 0.3, JSON.stringify(pm));
const po = W.parseOpenMeteo({ current: { time: '2026-12-26T14:15', weather_code: 61, temperature_2m: 9.5, wind_speed_10m: 3.3, precipitation: 0.4 } });
check('parseOpenMeteo', po.symbol === 'rain' && po.temp === 9.5, JSON.stringify(po));
check('MET URL 2 decimals', W.metUrl({ lat: 39.8, lon: -89.6 }) === 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=39.80&lon=-89.60');
const pl = W.setPlace({ name: 'Testville', lat: 39.8123, lon: -89.6377 });
check('setPlace rounds to 0.1', pl && pl.lat === 39.8 && pl.lon === -89.6, JSON.stringify(pl));
check('setPlace rejects bad coords', W.setPlace({ lat: 95, lon: 0 }) === null && W.setPlace({ lat: 'x', lon: 0 }) === null && W.setPlace({ lat: '', lon: '' }) === null);
check('no live without a fetch: manual get', W.get(SB.util.dateKey()).source === 'manual' && W.status().live === false);
W.clearPlace();
check('clearPlace', W.place() === null && W.status().reason === 'noplace');
// deck codes
SB.meta.load();
const ids = Object.keys(SB.cards.ALL); const hs = new Set(ids.map(id => SB.util.hash('card:' + id) & 0xffff));
check('card hashes have no collisions (' + ids.length + ' cards)', hs.size === ids.length);
const code = SB.meta.deckCode();
const back = SB.meta.readDeckCode(code);
const mine = SB.meta.deckInstances().map(e => e.cardId);
check('deck code round trip', back.ok && back.cards.join() === mine.join() && back.leader === 'vivi', code + ' (' + code.length + ' chars)');
check('deck code tolerates spaces and newlines', SB.meta.readDeckCode('  ' + code.slice(0, 20) + '\n' + code.slice(20) + ' ').ok);
const broken = code.slice(0, 10) + (code[10] === 'A' ? 'B' : 'A') + code.slice(11);
check('damaged code refused', !SB.meta.readDeckCode(broken).ok, SB.meta.readDeckCode(broken).reason);
check('short code refused', !SB.meta.readDeckCode(code.slice(0, 30)).ok, SB.meta.readDeckCode(code.slice(0, 30)).reason);
check('junk refused', !SB.meta.readDeckCode('hello there!').ok && !SB.meta.readDeckCode('').ok, SB.meta.readDeckCode('hello there!').reason);
const c19 = SB.meta.deckCode(mine.slice(0, 19));
check('19-card code refused', !SB.meta.readDeckCode(c19).ok, SB.meta.readDeckCode(c19).reason);
const cu = SB.meta.deckCode(mine.slice(0, 19).concat(['notacard']));
check('unknown card refused', !SB.meta.readDeckCode(cu).ok, SB.meta.readDeckCode(cu).reason);
// a friend fight runs to the end with B's battle and AI
const r = SB.meta.readDeckCode(code);
const s = SB.battle.create({ mode: 'rival', seed: 77, sky: SB.sky.day('2026-12-26'), weather: null, turnLimit: 8,
  player: { leader: 'vivi', hp: 20, deck: SB.meta.deckInstances(), finisher: 0 }, foe: { leader: 'nyx', hp: 20, deck: r.cards, level: 'rival' } });
let guard = 0; while (!s.over && guard++ < 12) { SB.battle.startTurn(s); if (s.over) break; SB.battle.autoPlay(s, 'p'); SB.battle.clash(s); }
check('friend fight resolves', !!s.over, 'result ' + s.over + ' after ' + s.turn + ' turns');
console.log('\n' + pass + ' / ' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
