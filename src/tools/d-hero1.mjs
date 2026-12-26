// Big render of heroine portraits: node d-hero1.mjs vivi,nyx idle,cut out.png
import { launch, openPage, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const heroes = (process.argv[2] || 'vivi').split(','), moods = (process.argv[3] || 'idle,cut,hurt,win').split(',');
const out = process.argv[4] || 'hero-big.png';
const b = await launch();
const { page, errors } = await openPage(b, 1000, 800, { url: 'file:///mnt/project-files/skybind/src/tools/d-gallery.html?only=ramspark&hero=vivi' });
await page.waitForFunction(() => window.__ready, { timeout: 20000 }).catch(() => {});
await page.evaluate((heroes, moods) => {
  document.body.innerHTML = '<div id="g" style="display:flex;flex-wrap:wrap;gap:8px;padding:8px;background:#0B0F2E"></div>';
  for (const h of heroes) for (const m of moods) { const d = document.createElement('div'); d.style.cssText = 'width:240px;height:312px;background:linear-gradient(#3B1D7A,#0B0F2E);border-radius:10px'; d.innerHTML = SB.art.portrait(h, m); document.getElementById('g').appendChild(d); }
}, heroes, moods);
await sleep(200);
const el = await page.$('#g');
await el.screenshot({ path: '/mnt/project-files/skybind/src/tools/d-shots/' + out });
console.log('errors:', errors.length ? errors : 'none');
await b.close();
