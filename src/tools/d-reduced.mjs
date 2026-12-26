// prefers-reduced-motion check: fx calls must work, cut-in must resolve, nothing left behind
import { launch, openPage, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const b = await launch();
const page = await b.newPage();
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.setViewport({ width: 360, height: 640 });
await page.goto('file:///mnt/project-files/skybind/src/tools/d-fx-test.html?src=final&w=storm');
await page.waitForFunction(() => window.__ready, { timeout: 20000 }).catch(() => {});
const r = await page.evaluate(async () => {
  const t0 = performance.now();
  ['slam', 'bind', 'merge', 'shatter', 'win'].forEach(k => SB.fx.burst(100, 100, k));
  SB.fx.number(50, 50, '-3', '#FF4A2E'); SB.fx.sparks(10, 10); SB.fx.flash('#FF2FB3'); SB.fx.shake(document.querySelector('.board'), 8);
  await SB.fx.cutIn(document.querySelector('.band'), 'vivi', 'Grand Reading', 'fire');
  return { ms: Math.round(performance.now() - t0), left: document.querySelectorAll('.sb-cutin').length, shakeAnims: document.querySelector('.board').getAnimations().length };
});
console.log('reduced motion:', JSON.stringify(r), 'errors:', errors.length ? errors : 'none');
await b.close();
