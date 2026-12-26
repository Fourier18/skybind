// Agent A browser check: sky/weather/expedition load from dist/index.html and run fast in Chrome,
// with the CPU throttled 4x to stand in for a mid-range phone.
import { launch, openPage } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const browser = await launch();
const { page, errors } = await openPage(browser, 360, 640);
await page.emulateCPUThrottling(4);
const res = await page.evaluate(() => {
  const out = {}, now = () => performance.now();
  let t = now(); const d = SB.sky.day('2031-05-17'); out.coldOtherYear = +(now() - t).toFixed(1);
  t = now(); for (let i = 1; i <= 30; i++) SB.sky.day(SB.util.addDays('2031-05-17', i)); out.warmAvg = +((now() - t) / 30).toFixed(2);
  t = now(); SB.sky.day('2031-05-18'); out.cached = +(now() - t).toFixed(3);
  t = now(); const w = ['aries', 'taurus', 'gemini', 'cancer'].map(l => SB.sky.nextWindow(l, 'star', '2031-05-17', 'sun')); out.nextWindow4Sun = +(now() - t).toFixed(1);
  t = now(); SB.sky.nextWindow('cancer', 'season', '2034-08-01', 'moon'); out.nextWindowMoonCold = +(now() - t).toFixed(1);
  t = now(); out.countdown = SB.sky.countdown(new Date()).text; out.countdownMs = +(now() - t).toFixed(1);
  const today = SB.sky.today();
  out.today = today.date + ' Moon ' + today.moon.season + '/' + today.moon.star + ' ' + today.moon.phaseName;
  out.reading = SB.sky.reading(today);
  out.weather = JSON.stringify(SB.weather.get(today.date));
  t = now(); const ex = SB.expedition.create({ dateKey: today.date, daily: true, skyDay: today, weather: 'mild', expeditionIndex: 1 });
  const n = SB.expedition.enter(ex, 0); const cfg = SB.expedition.battleConfig(ex, n, { leader: 'vivi', deck: [] }); out.expMs = +(now() - t).toFixed(1);
  out.foe = cfg.foe.wild.map(x => x.cardId).join(',');
  out.d = d.sun.season + '/' + d.sun.star + ' ' + w.map(x => x && x.start).join(',');
  return out;
});
console.log(JSON.stringify(res, null, 1));
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
