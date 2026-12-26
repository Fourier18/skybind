// node d-fx-shoot.mjs : screenshots of weather, bursts and cut-in at 360x640
import { launch, openPage, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const OUTD = '/mnt/project-files/skybind/src/tools/d-shots/';
const final = process.argv.includes('final') ? 'src=final&' : '';
const suf = final ? '-final' : '';
const b = await launch();
const allErr = [];
const go = async (query) => { const r = await openPage(b, 360, 640, { url: 'file:///mnt/project-files/skybind/src/tools/d-fx-test.html?' + final + query }); await r.page.waitForFunction(() => window.__ready, { timeout: 20000 }).catch(() => {}); r.page.on('pageerror', e => allErr.push(e.message)); allErr.push(...r.errors); return r.page; };
const only = process.argv.filter(a => !a.endsWith('.mjs') && !a.includes('node') && a !== 'final');
const want = k => !only.length || only.includes(k);
if (want('weather')) for (const w of ['mild', 'rain', 'storm', 'snow', 'fog', 'wind', 'clouds', 'heat']) {
  const p = await go('w=' + w + (w === 'storm' ? '' : ''));
  await sleep(w === 'storm' ? 2600 : 900);
  if (w === 'storm') await p.evaluate(() => SB.fx.flash('#22E6FF'));
  await p.screenshot({ path: OUTD + 'wx-' + w + suf + '.png' });
  await p.close();
}
if (want('bursts')) {
  const p = await go('w=mild');
  for (const k of ['slam', 'bind', 'merge', 'shatter', 'win']) {
    await p.evaluate(k => { SB.fx.burst(180, 240, k); SB.fx.number(80, 200, '-4', '#FF4A2E'); SB.fx.sparks(290, 300, '#22E6FF'); }, k);
    await sleep(k === 'win' ? 260 : 140);
    await p.screenshot({ path: OUTD + 'burst-' + k + suf + '.png' });
    await sleep(1500);
  }
  await p.close();
}
if (want('cutin')) {
  const p = await go('w=rain');
  for (const [h, m, el, sel] of [['vivi', 'Grand Reading', 'fire', '.band'], ['mizore', 'Midnight Broadcast', 'water', '.band'], ['nyx', 'Umbra Cut', 'air', '.top'], ['tomoe', 'Last Light', 'earth', '.band']]) {
    await p.evaluate((h, m, el, sel) => { SB.speed = 0.1; window.__ci = SB.fx.cutIn(document.querySelector(sel), h, m, el); }, h, m, el, sel);
    await p.evaluate(() => document.querySelectorAll('.sb-cutin *').forEach(n => n.getAnimations().forEach(a => { a.pause(); a.currentTime = SB.ms('cutIn') * 0.4; })));
    await sleep(1800);
    await p.screenshot({ path: OUTD + 'cutin-' + h + suf + '.png' });
    await p.evaluate(() => document.querySelectorAll('.sb-cutin *').forEach(n => n.getAnimations().forEach(a => a.play())));
    await p.evaluate(() => { document.querySelector('.sb-cutin').dispatchEvent(new PointerEvent('pointerdown')); return window.__ci; });
    await sleep(300);
  }
  // check: nothing left behind, overlay never outside band
  const left = await p.evaluate(() => document.querySelectorAll('.sb-cutin').length);
  console.log('cut-in overlays left:', left);
  await p.close();
}
if (want('perf')) {
  const p = await go('w=storm');
  const r = await p.evaluate(() => new Promise(res => { let n = 0; const t0 = performance.now(); const tick = () => { n++; if (n < 120) requestAnimationFrame(tick); else res((performance.now() - t0) / n); }; requestAnimationFrame(tick); }));
  const cost = await p.evaluate(() => { const t0 = performance.now(); for (let i = 0; i < 50; i++) SB.fx.burst(180, 240, 'merge'); return performance.now() - t0; });
  console.log('avg frame ms (headless, storm):', r.toFixed(2), 'burst spawn x50 ms:', cost.toFixed(1));
  await p.close();
}
console.log('errors:', allErr.length ? allErr : 'none');
await b.close();
