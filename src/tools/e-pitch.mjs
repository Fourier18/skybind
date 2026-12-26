// Agent E: pitch test of each synth path (autocorrelation pitch of isolated notes)
import { launch } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const b = await launch(); const page = await b.newPage();
await page.goto('file:///mnt/project-files/skybind/src/tools/e-test.html?f=../audio.js');
const r = await page.evaluate(async () => {
  const T = SB.audio._test, SR = 32000, out = [];
  function f0(d, a, n, lo, hi) { // autocorrelation pitch between lo and hi Hz
    const vals = []; let best = 0, lag = 0;
    for (let L = Math.floor(SR / hi); L <= Math.ceil(SR / lo); L++) { let s = 0, e = 0; for (let i = a; i < a + n; i++) { s += d[i] * d[i + L]; e += d[i + L] * d[i + L]; } const v = s / Math.sqrt(e + 1e-9); vals.push([L, v]); if (v > best) best = v; }
    // smallest lag that is a local peak within 4% of the best (avoids picking 2x or 4x the period)
    for (let k = 1; k < vals.length - 1; k++) if (vals[k][1] >= best * 0.96 && vals[k][1] >= vals[k - 1][1] && vals[k][1] >= vals[k + 1][1]) { lag = vals[k][0]; break; }
    // parabolic refinement
    const ac = L => { let s = 0; for (let i = a; i < a + n; i++) s += d[i] * d[i + L]; return s; };
    const y0 = ac(lag - 1), y1 = ac(lag), y2 = ac(lag + 1), p = (y0 - y2) / (2 * (y0 - 2 * y1 + y2) || 1);
    return SR / (lag + p);
  }
  const cents = (f, m) => (1200 * Math.log2(f / (440 * Math.pow(2, (m - 69) / 12)))).toFixed(1);
  async function test(name, notes, build, lo, hi) {
    const c = new OfflineAudioContext(1, SR * notes.length * 0.5 + SR, SR);
    const def = T.track({ id: 'pt', bpm: 120, sections: [['a', 1, 'C']], init() {}, bar() {} });
    const R = T.makeRig(c, Object.assign(def, { verb: 0, delay: 0 }), notes.length * 0.5 + 1);
    const play = build(R);
    notes.forEach((m, i) => play(i * 0.5, m));
    (R.monos || []).forEach(x => x.finish());
    const buf = await c.startRendering(), d = buf.getChannelData(0);
    out.push(name + ': ' + notes.map((m, i) => m + '=' + cents(f0(d, Math.round((i * 0.5 + 0.15) * SR), 2400, lo, hi), m) + 'c').join(' '));
  }
  await test('mono saw', [45, 57, 69, 81], R => { const M = T.Mono(R, { waves: [['sawtooth', 0, 1]], a: 0.005, d: 0.1, s: 1, r: 0.02, dest: R.mix }); return (t, m) => M.note(t, m, 0.4, 0.5); }, 80, 1200);
  await test('mono glide', [60, 64, 67, 72], R => { const M = T.Mono(R, { waves: [['square', 0, 1]], a: 0.005, d: 0.1, s: 1, r: 0.02, dest: R.mix }); return (t, m) => M.note(t, m, 0.5, 0.5, 0.015); }, 200, 700);
  await test('ensemble pad', [48, 57, 64, 72, 81], R => (t, m) => T.pad(R, R.mix, t, 0.4, [m], { lvl: 0.3, a: 0.01, r: 0.02 }), 100, 1200);
  await test('stab', [62, 65, 69, 74], R => { const S = T.Chordy(R, { lo: 62, cut: 6000, a: 0.003, d: 0.2, s: 1, r: 0.02, dest: R.mix }); return (t, m) => S.hit(t, [m], 0.4, 0.8); }, 200, 700);
  // the guitar plays root + fifth + octave, whose common period is an octave below the root
  await test('guitar power chord (expect -1200)', [38, 41, 43, 46], R => { const Gt = T.Guitar(R, { det: 0, dest: R.mix }); return (t, m) => Gt.hit(t, m, 0.4, 'open', 0.6); }, 30, 130);
  return out;
});
console.log(r.join('\n')); await b.close();
