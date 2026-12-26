// Agent E: render every music track, layer and all SFX offline in headless Chrome, time them, save WAVs.
// usage: node e-render.mjs [audioFile relative to tools/] [rate]
import { launch } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
import fs from 'fs';
const file = process.argv[2] || '../audio.js', rate = Number(process.argv[3] || 44100);
const OUT = '/mnt/project-files/skybind/src/tools/e-renders/';
const b = await launch();
const page = await b.newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto('file:///mnt/project-files/skybind/src/tools/e-test.html?f=' + encodeURIComponent(file), { waitUntil: 'load' });
const keys = ['home', 'map', 'battle-capricorn', 'battle-aquarius', 'dawn-capricorn', 'dawn-aquarius', 'clock-capricorn', 'clock-aquarius', 'storm'];
const times = {};
for (const key of keys) {
  // render twice: first run includes kit build and JIT warm-up for the first track; report both
  const r = await page.evaluate(async (key, rate) => {
    const T = SB.audio._test;
    const c = new OfflineAudioContext(2, 128, rate);
    // measure main-thread blocking: longest gap between animation-like timer ticks during the render
    let last = performance.now(), maxGap = 0, run = true;
    const tick = () => { const n = performance.now(); maxGap = Math.max(maxGap, n - last); last = n; if (run) setTimeout(tick, 4); };
    setTimeout(tick, 4);
    const t0 = performance.now();
    const res = await T.renderKey(key, c, rate);
    const ms = performance.now() - t0; run = false;
    window.__last = res;
    return { ms: Math.round(ms), sched: res.schedMs, maxGap: Math.round(maxGap), frames: res.frames, len: res.buffer.length, sr: res.rate, peak: res.peak, rms: res.rms, gain: res.gain };
  }, key, rate);
  times[key] = r;
  const wav = await page.evaluate(() => toWav16(window.__last.buffer, window.__last.frames));
  fs.writeFileSync(OUT + 'e-' + key + '.wav', Buffer.from(wav, 'base64'));
  console.log(key.padEnd(18), JSON.stringify(r));
}
// SFX: each effect through the live graph (sfx gain at default volume -> compressor) in its own 2.2 s slot
const names = await page.evaluate(() => SB.audio.SFX_NAMES);
const slot = 2.2;
const sfx = await page.evaluate(async (names, slot, rate) => {
  const T = SB.audio._test, n = names.length;
  const c = new OfflineAudioContext(2, Math.ceil(n * slot * rate), rate);
  const g = T.buildGraph(c); g.sfxG.gain.value = T.volGain(0.9, T.SFX_BASE);
  const X = T.sxRig(c, g.sfxG);
  names.forEach((nm, i) => T.SFX[nm](X, i * slot + 0.05));
  const t0 = performance.now(); const buf = await c.startRendering();
  window.__last = { buffer: buf, frames: buf.length };
  return { ms: Math.round(performance.now() - t0) };
}, names, slot, rate);
const wav = await page.evaluate(() => toWav16(window.__last.buffer, window.__last.frames));
fs.writeFileSync(OUT + 'e-sfx-all.wav', Buffer.from(wav, 'base64'));
fs.writeFileSync(OUT + 'e-sfx-order.json', JSON.stringify({ slot, names }));
console.log('sfx', JSON.stringify(sfx));
fs.writeFileSync(OUT + 'e-times.json', JSON.stringify(times, null, 1));
console.log('errors', errs);
await b.close();
