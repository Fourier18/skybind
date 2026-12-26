// Agent E: the 4-bar quick-start render must match the full track's first 4 bars (after the folded reverb tail)
import { launch } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const b = await launch(); const page = await b.newPage();
await page.goto('file:///mnt/project-files/skybind/src/tools/e-test.html?f=' + encodeURIComponent(process.argv[2] || '../audio.js'));
for (const key of ['home', 'map', 'battle-capricorn', 'battle-aquarius']) {
  const r = await page.evaluate(async key => {
    const T = SB.audio._test, c = new OfflineAudioContext(2, 128, 32000);
    const a = await T.renderKey(key + '#intro', c, 32000), f = await T.renderKey(key, c, 32000);
    const from = Math.round(2.6 * 32000), to = a.frames; let mx = 0, ref = 0;
    for (let ch = 0; ch < 2; ch++) { const x = a.buffer.getChannelData(ch), y = f.buffer.getChannelData(ch); for (let i = from; i < to; i++) { mx = Math.max(mx, Math.abs(x[i] - y[i])); ref = Math.max(ref, Math.abs(y[i])); } }
    return { introSeconds: +a.loopEnd.toFixed(2), introMs: a.ms, maxDiffDb: +(20 * Math.log10(mx / ref + 1e-12)).toFixed(1), introGain: a.gain, fullGain: f.gain };
  }, key);
  console.log(key.padEnd(17), JSON.stringify(r));
}
await b.close();
