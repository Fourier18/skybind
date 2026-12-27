// Agent H: screenshot the Finisher cut-in (illustrated heroine bust drawn into the band). Usage: node tools/h-cutin.mjs
import { launch, openPage, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const b = await launch();
const { page, errors } = await openPage(b, 360, 640, { beforeLoad: () => localStorage.clear() });
await sleep(1200);
await page.evaluate(() => {
  const band = document.createElement('div');
  band.style.cssText = 'position:fixed;left:0;right:0;top:400px;height:168px;z-index:9';
  document.body.appendChild(band);
  SB.TIMING.cutIn = 6000;
  SB.fx.cutIn(band, 'vivi', 'Grand Reading', 'fire', { flip: false });
});
await sleep(1500);
await page.screenshot({ path: '/mnt/project-files/skybind/src/tools/h-shots/360x640-cutin.png' });
console.log('errors', errors);
await b.close();
