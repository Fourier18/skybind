// Claude-page mode: window.claude present -> location controls replaced by a plain message + GitHub link; attempts logged.
import { launch, openPage, textClipCheck } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const b = await launch(); let fails = 0;
for (const [W, H] of [[360, 640], [412, 915]]) {
  const { page, errors } = await openPage(b, W, H, { beforeLoad: () => {
    localStorage.clear(); window.__logs = [];
    window.claude = { use: n => n === 'db' ? Promise.resolve({ doc: () => ({ set: r => { window.__logs.push(r); return Promise.resolve(); } }) }) : Promise.reject(new Error('no')) };
  } });
  await page.evaluate(() => { SB.meta.state.tutorialDone = true; SB.meta.save(); SB.ui.go('home'); });
  await new Promise(r => setTimeout(r, 1200));
  const home = await page.evaluate(() => { const n = document.querySelector('[data-id=live-elsewhere]'), a = document.querySelector('[data-id=live-link]'); return { host: SB.weather.host(), note: n && n.textContent, href: a && a.href, gps: !!document.querySelector('[data-id=w-gps]'), city: !!document.querySelector('[data-id=w-city]') }; });
  await page.evaluate(() => { const n = document.querySelector('[data-id=live-elsewhere]'); n && n.scrollIntoView({ block: 'center' }); });
  await new Promise(r => setTimeout(r, 300));
  await page.screenshot({ path: `/mnt/project-files/skybind/src/tools/l-shots-${W}-home.png` });
  const clipsHome = await textClipCheck(page);
  await page.evaluate(() => SB.ui.go('settings', { from: 'home' })); await new Promise(r => setTimeout(r, 800));
  await page.evaluate(() => { const n = document.querySelector('[data-id=set-location]'); n && n.scrollIntoView({ block: 'start' }); });
  await new Promise(r => setTimeout(r, 300));
  await page.screenshot({ path: `/mnt/project-files/skybind/src/tools/l-shots-${W}-settings.png` });
  const set = await page.evaluate(() => ({ note: (document.querySelector('[data-id=set-location] [data-id=live-elsewhere]') || {}).textContent, gps: !!document.querySelector('[data-id=loc-gps]'), search: !!document.querySelector('[data-id=loc-search]') }));
  const clipsSet = await textClipCheck(page);
  // logging of attempts (called directly: in this frame the buttons are gone)
  await page.evaluate(async () => { try { await SB.weather.search('London'); } catch (e) {} try { await SB.weather.locate(); } catch (e) {} });
  await new Promise(r => setTimeout(r, 300));
  const logs = await page.evaluate(() => window.__logs.filter(r => r.kind === 'location'));
  const ok = home.host === 'claude' && home.note && /github\.io\/skybind/.test(home.href) && !home.gps && !home.city && set.note && !set.gps && !set.search && logs.some(l => l.method === 'search' && l.ok === false && l.error) && logs.some(l => l.method === 'gps' && l.ok === false) && !clipsHome.length && !clipsSet.length && !errors.filter(e => /pageerror/.test(e)).length;
  if (!ok) fails++;
  console.log(W + 'x' + H, ok ? 'PASS' : 'FAIL', JSON.stringify({ home, set, logs, clipsHome: clipsHome.length, clipsSet: clipsSet.length, errors }).slice(0, 900));
}
await b.close(); process.exit(fails ? 1 : 0);
