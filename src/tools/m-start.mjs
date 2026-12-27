// Music start test: the title clip must be decoded before any tap and start within ~0.3 s of the first tap.
import { launch, openPage } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
import puppeteer from '/home/user/testenv/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
const chromium = (await import('/home/user/testenv/node_modules/@sparticuz/chromium/build/index.js')).default;
// launch WITHOUT the autoplay switch, so audio really waits for a tap like a phone
const b = await puppeteer.launch({ executablePath: await chromium.executablePath(), args: chromium.args, headless: true });
const { page, errors } = await openPage(b, 412, 915, { url: process.argv[2] || 'file:///mnt/project-files/skybind/src/dist/index.html', beforeLoad: () => { try { localStorage.clear(); } catch (e) {} } });
const cdp = await page.target().createCDPSession(); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await new Promise(r => setTimeout(r, 2500));
const before = await page.evaluate(() => { const d = SB.audio.state(); return d; });
console.log('before tap', JSON.stringify(before).slice(0, 600));
const t0 = Date.now();
await page.mouse.click(200, 400);
let t = null;
for (let i = 0; i < 100; i++) {
  const s = await page.evaluate(() => { const d = SB.audio.state(); return d.playing && d.ctxState === "running"; });
  if (s) { t = Date.now() - t0; break; }
  await new Promise(r => setTimeout(r, 50));
}
console.log('music playing after first tap in', t, 'ms');
const d = await page.evaluate(() => SB.audio.state());
console.log(JSON.stringify(d).slice(0, 1200));
console.log('errors', errors);
await b.close();
