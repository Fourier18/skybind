// Agent F browser check: the built page boots with no errors, and the sky event engine runs fast in Chrome
// with the CPU throttled 4x (a mid-range phone), first with an empty localStorage, then on a reload that
// reads the stored event months. Build first: cd /mnt/project-files/skybind/src && node tools/build.js
// Run: node /mnt/project-files/skybind/src/tools/f-browser.mjs
import { launch, openPage, overflowCheck, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const browser = await launch();
const { page, errors } = await openPage(browser, 360, 640, { beforeLoad: () => { try { if (!sessionStorage.getItem('f-cleared')) { localStorage.clear(); sessionStorage.setItem('f-cleared', '1'); } } catch (e) { /* */ } } });
await sleep(600);
const boot = await page.evaluate(() => ({ title: document.title, hasSB: !!(window.SB && SB.sky && SB.sky.upcoming && SB.sky.effects), screen: document.querySelector('[data-id=start]') ? 'title' : '?' }));
await page.emulateCPUThrottling(4);
const probe = () => page.evaluate(() => {
  const out = {}, now = () => performance.now();
  let t = now(); SB.sky.day('2031-05-17'); out.coldDayNewYear = +(now() - t).toFixed(1);
  t = now(); for (let i = 1; i <= 60; i++) SB.sky.day(SB.util.addDays('2031-05-17', i)); out.warmDayAvg = +((now() - t) / 60).toFixed(2);
  let mx = 0; for (let i = 61; i <= 120; i++) { const t0 = now(); SB.sky.day(SB.util.addDays('2031-05-17', i)); mx = Math.max(mx, now() - t0); } out.warmDayMax = +mx.toFixed(1);
  t = now(); const up = SB.sky.upcoming('2031-06-01', 90); out.upcoming90 = +(now() - t).toFixed(1); out.upcomingN = up.length;
  t = now(); SB.sky.upcoming('2036-02-01', 90); out.upcoming90coldMonths = +(now() - t).toFixed(1);
  const d = SB.sky.day('2027-08-12');
  out.perseids = d.events.map(e => e.id).join(',');
  out.reading = SB.sky.reading(d);
  const fx = SB.sky.effects(d); out.effects = JSON.stringify({ strike: fx.strikeBonus, power: fx.powerByElement, nodes: fx.nodes.map(n => n.kind), mark: fx.mark });
  // a wild fight on the Perseids, with an expedition built that day
  const ex = SB.expedition.create({ dateKey: '2027-08-12', daily: true, skyDay: d, weather: 'mild', expeditionIndex: 3 });
  const n = SB.expedition.enter(ex, 0);
  const deck = SB.cards.STARTER_CREATURES.map((c, i) => SB.cards.makeInstance(c, null, 'sun', { uid: 'L' + i, loaner: true })).concat(SB.cards.STARTER_TACTICS.map((c, i) => ({ uid: 'T' + i, cardId: c })));
  const s = SB.battle.create(SB.expedition.battleConfig(ex, n, { leader: 'vivi', deck }));
  for (let i = 0; i < 6 && !s.over; i++) { SB.battle.startTurn(s); SB.battle.autoPlay(s, 'p'); SB.battle.clash(s); }
  out.battle = s.over + ' banners: ' + s.banners.join(' / ') + ' | foe marks: ' + (s.bound[0] ? s.bound[0].marks.join(',') : (s.e.lanes.find(Boolean) || {}).marked);
  out.bonusNodes = ex.bonusNodes.map(b => b.node + ' ' + b.text).join('; ');
  out.storedKeys = Object.keys(localStorage).filter(k => k.startsWith('skybind.events.')).length;
  return out;
});
const todayCold = await page.evaluate(() => { const t = performance.now(); SB.sky.upcoming(SB.sky.todayKey(), 90); return +(performance.now() - t).toFixed(1); });
const first = await probe();
first.upcomingToday90_firstVisit = todayCold;
await sleep(300);
await page.emulateCPUThrottling(1);
await page.reload({ waitUntil: 'load' });
await sleep(600);
await page.emulateCPUThrottling(4);
const second = await page.evaluate(() => {
  const now = () => performance.now();
  const t = now(); const u = SB.sky.upcoming(SB.sky.todayKey(), 90); const b = +(now() - t).toFixed(1);
  return { upcomingToday90_afterReload_fromStore: b, n: u.length, storedKeys: Object.keys(localStorage).filter(k => k.startsWith('skybind.events.')) };
});
await page.emulateCPUThrottling(1);
const ov = await overflowCheck(page);
console.log(JSON.stringify({ boot, first, second, overflowOnTitle: ov }, null, 1));
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
