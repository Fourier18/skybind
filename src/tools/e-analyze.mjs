// Agent E: analyse the rendered WAVs (levels, silences, loop seam, tempo, onset density, band energy per section).
import fs from 'fs';
const DIR = '/mnt/project-files/skybind/src/tools/e-renders/';
function readWav(f) {
  const b = fs.readFileSync(f), ch = b.readUInt16LE(22), sr = b.readUInt32LE(24);
  let o = 12; while (b.toString('ascii', o, o + 4) !== 'data') o += 8 + b.readUInt32LE(o + 4);
  const n = b.readUInt32LE(o + 4) / 2 / ch, d = o + 8, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = b.readInt16LE(d + i * ch * 2) / 32768; R[i] = ch > 1 ? b.readInt16LE(d + i * ch * 2 + 2) / 32768 : L[i]; }
  return { sr, n, L, R };
}
const db = x => (20 * Math.log10(Math.max(x, 1e-9))).toFixed(1);
function stats(w, a = 0, e = w.n) {
  let pk = 0, s = 0; for (let i = a; i < e; i++) { const v = Math.max(Math.abs(w.L[i]), Math.abs(w.R[i])); if (v > pk) pk = v; s += (w.L[i] ** 2 + w.R[i] ** 2) / 2; }
  return { peak: pk, rms: Math.sqrt(s / Math.max(1, e - a)) };
}
function bands(w, a, e) { // one-pole split: low < 200, mid 200-2500, high > 2500
  const k1 = 1 - Math.exp(-2 * Math.PI * 200 / w.sr), k2 = 1 - Math.exp(-2 * Math.PI * 2500 / w.sr);
  let l1 = 0, l2 = 0, el = 0, em = 0, eh = 0;
  for (let i = a; i < e; i++) { const x = (w.L[i] + w.R[i]) / 2; l1 += k1 * (x - l1); l2 += k2 * (x - l2); el += l1 * l1; em += (l2 - l1) ** 2; eh += (x - l2) ** 2; }
  const n = Math.max(1, e - a); return [el / n, em / n, eh / n].map(v => db(Math.sqrt(v)));
}
function onsetEnv(w) { // 5 ms frames of high-passed energy, positive flux
  const hop = Math.round(w.sr * 0.005), k = 1 - Math.exp(-2 * Math.PI * 150 / w.sr); let lp = 0;
  const E = []; let acc = 0, c = 0;
  for (let i = 0; i < w.n; i++) { const x = (w.L[i] + w.R[i]) / 2; lp += k * (x - lp); const h = x - lp; acc += h * h; if (++c === hop) { E.push(Math.log(1e-6 + acc / hop)); acc = 0; c = 0; } }
  const F = E.map((v, i) => i ? Math.max(0, v - E[i - 1]) : 0);
  return { F, hop: hop / w.sr };
}
function tempo(env, lo = 70, hi = 200) {
  const { F, hop } = env, m = F.reduce((a, b) => a + b, 0) / F.length, G = F.map(v => v - m);
  let best = 0, bpm = 0; const res = [];
  for (let b = lo; b <= hi; b += 0.5) {
    const lag = 60 / b / hop; let s = 0;
    for (let i = 0; i + lag * 4 < G.length; i++) {
      const j = i + lag, j2 = i + 2 * lag; // sum of beat and 2-beat lag (fractional, linear interp)
      const v1 = G[Math.floor(j)] + (G[Math.floor(j) + 1] - G[Math.floor(j)]) * (j % 1);
      const v2 = G[Math.floor(j2)] + (G[Math.floor(j2) + 1] - G[Math.floor(j2)]) * (j2 % 1);
      s += G[i] * (v1 + 0.5 * v2);
    }
    res.push([b, s]); if (s > best) { best = s; bpm = b; }
  }
  return bpm;
}
function onsetsPerBar(env, bpm, bars) {
  const { F, hop } = env, sorted = F.slice().sort((a, b) => a - b), thr = sorted[Math.floor(sorted.length * 0.9)];
  const barF = 240 / bpm / hop, out = new Array(bars).fill(0); let last = -99;
  for (let i = 1; i < F.length - 1; i++) if (F[i] > thr && F[i] >= F[i - 1] && F[i] >= F[i + 1] && i - last > 0.04 / hop) { last = i; const b = Math.floor(i / barF); if (b < bars) out[b]++; }
  return out;
}
function seam(w) {
  // click detector: the second difference at the splice (last sample -> first sample) against the largest second
  // difference anywhere in the 20 ms either side of it; a click would stand far above its neighbourhood
  const W = Math.round(w.sr * 0.02), res = {};
  for (const [nm, X] of [['L', w.L], ['R', w.R]]) {
    const seg = new Float32Array(2 * W); seg.set(X.subarray(w.n - W, w.n), 0); seg.set(X.subarray(0, W), W);
    let mx = 0, at = 0; const d2 = i => Math.abs(seg[i + 1] - 2 * seg[i] + seg[i - 1]);
    for (let i = 1; i < 2 * W - 1; i++) { if (Math.abs(i - W) <= 1) continue; mx = Math.max(mx, d2(i)); }
    at = Math.max(d2(W - 1), d2(W));
    res[nm] = at / Math.max(mx, 1e-9);
  }
  const ratio = Math.max(res.L, res.R);
  return { spliceVsNeighbourhood: +ratio.toFixed(2), ok: ratio < 1.5 };
}
function lock(env, period) { // circular statistics of strong onsets against a grid of the given period (s)
  const { F, hop } = env, sorted = F.slice().sort((a, b) => a - b), thr = sorted[Math.floor(sorted.length * 0.93)];
  let c = 0, s = 0, n = 0;
  for (let i = 1; i < F.length - 1; i++) if (F[i] > thr && F[i] >= F[i - 1] && F[i] >= F[i + 1]) { const th = 2 * Math.PI * (i * hop) / period; c += Math.cos(th); s += Math.sin(th); n++; }
  return { R: n ? Math.hypot(c, s) / n : 0, offsetMs: n ? (Math.atan2(s, c) / (2 * Math.PI) * period * 1000) : 0, n };
}
function spectrum(w) { // average power spectrum (2048-point Hann), summed into octave bands
  const N = 2048, hann = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)), P = new Float64Array(N / 2);
  const re = new Float64Array(N), im = new Float64Array(N); let frames = 0;
  for (let a = 0; a + N <= w.n; a += N * 4) {
    for (let i = 0; i < N; i++) { re[i] = (w.L[a + i] + w.R[a + i]) / 2 * hann[i]; im[i] = 0; }
    for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; } }
    for (let len = 2; len <= N; len <<= 1) { const ang = -2 * Math.PI / len; for (let i = 0; i < N; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k), ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi, vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
      re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi; } }
    for (let k = 0; k < N / 2; k++) P[k] += re[k] ** 2 + im[k] ** 2; frames++;
  }
  const out = {}; let tot = 0; for (let k = 1; k < N / 2; k++) tot += P[k];
  for (const fc of [63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]) { let e = 0; for (let k = 1; k < N / 2; k++) { const f = k * w.sr / N; if (f >= fc / Math.SQRT2 && f < fc * Math.SQRT2) e += P[k]; } out[fc] = +(10 * Math.log10(e / tot + 1e-12)).toFixed(1); }
  return out;
}
function silences(w, winSec = 0.5, thrDb = -40) {
  const win = Math.round(w.sr * winSec), out = [];
  for (let a = 0; a + win <= w.n; a += Math.round(win / 2)) { const r = stats(w, a, a + win).rms; if (20 * Math.log10(r + 1e-9) < thrDb) out.push((a / w.sr).toFixed(2)); }
  return out;
}
const TR = {
  home: { bpm: 148, secs: [['intro', 4], ['verse', 8], ['pre', 4], ['hook', 8]] },
  map: { bpm: 150, secs: [['intro', 4], ['verse', 8], ['hook', 8], ['bridge', 4]] },
  'battle-capricorn': { bpm: 172, secs: [['intro', 4], ['verse', 8], ['pre', 4], ['hook', 8], ['solo', 8]] },
  'battle-aquarius': { bpm: 160, secs: [['intro', 4], ['verse', 8], ['build', 4], ['drop', 8], ['dropB', 8]] },
  'dawn-capricorn': { bpm: 172, secs: [['dawn', 8]] }, 'dawn-aquarius': { bpm: 160, secs: [['dawn', 8]] },
  'clock-capricorn': { bpm: 172, secs: [['clock', 2]] }, 'clock-aquarius': { bpm: 160, secs: [['clock', 2]] },
  storm: { bpm: 0, secs: [] }
};
const report = {};
for (const key in TR) {
  const f = DIR + 'e-' + key + '.wav'; if (!fs.existsSync(f)) continue;
  const w = readWav(f), t = TR[key], st = stats(w), r = { seconds: +(w.n / w.sr).toFixed(2), sr: w.sr, peakDb: db(st.peak), rmsDb: db(st.rms), crestDb: (20 * Math.log10(st.peak / st.rms)).toFixed(1), seam: seam(w), silences: silences(w), octaveBandsDbRelTotal: spectrum(w) };
  if (t.bpm) {
    const env = onsetEnv(w), bars = t.secs.reduce((a, s) => a + s[1], 0);
    r.tempoTarget = t.bpm;
    // phase locking of onsets to the 16th-note grid: R near 1 = every onset on the grid, ~0 = unrelated to that tempo
    const lk = f => lock(env, 15 / (t.bpm * f));
    const at = lk(1);
    r.lock16th = { R: +at.R.toFixed(2), offsetMs: +at.offsetMs.toFixed(1), onsets: at.n, R_at_97pct: +lk(0.97).R.toFixed(2), R_at_103pct: +lk(1.03).R.toFixed(2) };
    let best = 0, bb = 0; for (let b = 100; b <= 200; b += 0.25) { const v = lock(env, 15 / b).R; if (v > best) { best = v; bb = b; } }
    r.bestLockedBpm_100to200 = bb;
    const opb = onsetsPerBar(env, t.bpm, bars); r.onsetsPerBar = opb.join(' ');
    r.sections = []; let b0 = 0; const barS = 240 / t.bpm * w.sr;
    for (const [name, n] of t.secs) { const a = Math.round(b0 * barS), e = Math.round((b0 + n) * barS); const s2 = stats(w, a, e); r.sections.push(name + ': rms ' + db(s2.rms) + ' dB, bands L/M/H ' + bands(w, a, e).join('/')); b0 += n; }
    // bar-to-bar repetition: correlation of bar energy envelopes, to make sure it is not a 2-bar loop
    const barRms = []; for (let b = 0; b < bars; b++) barRms.push(+db(stats(w, Math.round(b * barS), Math.round((b + 1) * barS)).rms));
    r.barRmsDb = barRms.join(' ');
  }
  report[key] = r;
}
// SFX
const so = JSON.parse(fs.readFileSync(DIR + 'e-sfx-order.json')), sw = readWav(DIR + 'e-sfx-all.wav');
report.sfx = {};
so.names.forEach((nm, i) => {
  const a = Math.round(i * so.slot * sw.sr), e = Math.round((i + 1) * so.slot * sw.sr), st = stats(sw, a, e);
  let last = a; for (let k = a; k < e; k++) if (Math.max(Math.abs(sw.L[k]), Math.abs(sw.R[k])) > st.peak * 0.01) last = k;
  report.sfx[nm] = 'peak ' + db(st.peak) + ' dB, rms(active) ' + db(stats(sw, a, Math.max(a + 1, last)).rms) + ' dB, length ' + ((last - a) / sw.sr - 0.05).toFixed(2) + ' s';
});
fs.writeFileSync(DIR + 'e-analysis.json', JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
