import { launch } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const b = await launch(); const page = await b.newPage();
await page.goto('file:///mnt/project-files/skybind/src/tools/e-test.html?f=' + encodeURIComponent(process.argv[2] || '../audio.js'));
const offs = JSON.parse(process.argv[3] || '[{}]');
for (const off of offs) {
  const r = await page.evaluate(async (off) => {
    globalThis.__SB_AUDIO_OFF = off;
    const T = SB.audio._test, c = new OfflineAudioContext(2, 128, 32000);
    const a = await T.renderKey('home#intro', c, 32000), f = await T.renderKey('home#intro', c, 32000), g = await T.renderKey('home', c, 32000);
    const cmp = (A, B) => { let mx = 0, ref = 0, first = -1; for (let i = Math.round(2.6 * 32000); i < A.frames; i++) { const d = Math.abs(A.buffer.getChannelData(0)[i] - B.buffer.getChannelData(0)[i]); if (d > 1e-4 && first < 0) first = i; mx = Math.max(mx, d); ref = Math.max(ref, Math.abs(B.buffer.getChannelData(0)[i])); } return (20 * Math.log10(mx / (ref || 1) + 1e-12)).toFixed(1) + 'dB first@' + (first / 32000).toFixed(3); };
    return { introVsIntro: cmp(a, f), introVsFull: cmp(a, g) };
  }, off);
  console.log(JSON.stringify(off), JSON.stringify(r));
}
await b.close();
