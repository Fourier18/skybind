import { Channel, SendBus, Compressor, Convolver } from '@audiorective/effects';
/* Skybind music samples. Everything is synthesised in code at runtime: no audio files, no samples, no network.
   Each clip is a short arranged piece rendered once with an OfflineAudioContext, then finished in JS
   (loudness normalisation to about -10 LUFS and a look-ahead peak limiter) and cached.

   Engine summary
   - Drums: modelled one-shots made in JS (kick: swept sine + beater click; snare: two body modes + shaped noise +
     wires; hats: six-square metallic cluster + noise, closed/open/pedal; crash/ride/china: inharmonic clusters +
     long noise with shimmer; toms) with velocity layers and round-robin variants.
   - Guitars and bass: extended Karplus-Strong strings (pick position, pickup position, loop damping, fractional
     tuning, palm mute and note-off damping). Leads use a variable-delay waveguide so bends, slides and vibrato
     are real pitch changes of one ringing string.
   - Amp: pre-EQ -> two oversampled (4x) asymmetric clipping stages -> tone stack -> 4x12 style cabinet EQ.
   - Synths: Web Audio oscillators (random-phase saw tables for supersaws), FM electric piano and bells, brass and
     string ensembles, plucks, risers.
   - Mix: channel EQ, bus compression, side-chain pumping (pop), synthesised convolution reverbs, ping-pong delay,
     master glue compressor, then JS loudness normalisation and true-peak-aware limiter.

   - Mix routing uses @audiorective/effects (bundled): every track is a Channel strip (gain, pan, post-fader sends),
     the room / hall / delay returns are SendBus receives, and the reverbs are its Convolver with IRs made in code.
   - Synth pads, supersaws, plucks, synth bass and FM bells are rendered in JS (PolyBLEP oscillators, TPT state-variable
     filters, ADSR) and cached per unique note, which is several times faster than one node set per note.
   - Master: native glue compressor, then JS loudness normalisation (-10 LUFS) and a 4x oversampled true-peak limiter
     (ceiling -1.2 dBTP).
   Clips: metal (battle), pop (home / menu), jmetal (boss), jpop (victory / opening). All original compositions.

   API: globalThis.SBMusic = { list, render(id) -> Promise<AudioBuffer>, play(id), stop(), ctx() } */
(function (G) {
  'use strict';
  const AR = { Channel, SendBus, Compressor, Convolver };
  const SR = 44100;
  const AC = () => G.AudioContext || G.webkitAudioContext;
  const OAC = () => G.OfflineAudioContext || G.webkitOfflineAudioContext;
  const TAU = Math.PI * 2;

  // ------------------------------------------------------------------ utilities
  function rng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0; let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function nn(s) {
    if (typeof s === 'number') return s;
    const m = /^([A-G])([#b]?)(-?\d)$/.exec(s);
    if (!m) throw new Error('bad note ' + s);
    return 12 * (+m[3] + 1) + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  }
  const V = s => s.trim().split(/\s+/).map(nn);
  const db = d => Math.pow(10, d / 20);

  // RBJ biquad, in place on a Float32Array
  function bqc(type, f, Q, g) {
    const w = TAU * Math.min(f, SR * 0.49) / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * Q), A = Math.pow(10, (g || 0) / 40);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'pk') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
    else if (type === 'hs') {
      const sq = 2 * Math.sqrt(A) * al;
      b0 = A * ((A + 1) + (A - 1) * c + sq); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - sq);
      a0 = (A + 1) - (A - 1) * c + sq; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - sq;
    }
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  }
  function filt(x, type, f, Q, g) {
    const k = bqc(type, f, Q || 0.707, g), b0 = k[0], b1 = k[1], b2 = k[2], a1 = k[3], a2 = k[4];
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const xi = x[i], y = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = xi; y2 = y1; y1 = y; x[i] = y;
    }
    return x;
  }
  function onePoleLP(x, fc) { const a = Math.exp(-TAU * fc / SR); let y = 0; for (let i = 0; i < x.length; i++) { y = (1 - a) * x[i] + a * y; x[i] = y; } return x; }
  function noise(n, r) { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = r() * 2 - 1; return a; }
  function fadeOut(x, sec) { const n = Math.min(x.length, Math.floor(sec * SR)); for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n; return x; }
  function softClip(x, d) { const nd = Math.tanh(d); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * d) / nd; return x; }
  function scale(x, g) { for (let i = 0; i < x.length; i++) x[i] *= g; return x; }
  function mixInto(dst, src, off, g) { const n = Math.min(src.length, dst.length - off); for (let i = Math.max(0, -off); i < n; i++) dst[off + i] += src[i] * g; }

  // ------------------------------------------------------------------ drums (JS one-shots)
  function kickSyn(r, o, vel) {
    const n = Math.floor(o.len * SR), out = new Float32Array(n);
    const f0 = o.f0 * (0.92 + 0.12 * vel);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const f = o.f1 + (f0 - o.f1) * Math.exp(-t / o.tau) + o.f2 * Math.exp(-t / (o.tau * 0.25));
      ph += TAU * f / SR;
      const env = (1 - Math.exp(-t / 0.0006)) * (o.punch * Math.exp(-t / o.pd) + (1 - o.punch) * Math.exp(-t / o.tail));
      out[i] = Math.sin(ph) * env;
    }
    const cn = Math.floor(0.02 * SR), c = noise(cn, r);
    filt(c, 'hp', o.clickHP, 0.7); filt(c, 'pk', o.clickHP * 2.2, 1.2, 6);
    const ca = o.click * (0.35 + 0.65 * vel);
    for (let i = 0; i < cn; i++) out[i] += c[i] * Math.exp(-i / SR / o.clickDec) * ca;
    // beater knock: short mid tone
    for (let i = 0; i < cn; i++) { const t = i / SR; out[i] += Math.sin(TAU * o.knock * t) * Math.exp(-t / 0.004) * o.knockAmt * vel; }
    softClip(out, o.drive);
    fadeOut(out, 0.02);
    return scale(out, 0.6 + 0.4 * vel);
  }
  function snareSyn(r, o, vel) {
    const n = Math.floor(o.len * SR), out = new Float32Array(n);
    const nz = noise(n, r); filt(nz, 'hp', 400, 0.6); filt(nz, 'pk', o.nzF, 0.8, 5); filt(nz, 'lp', 11000 * (0.6 + 0.4 * vel), 0.7);
    const wr = noise(n, r); filt(wr, 'hp', 4500, 0.7); filt(wr, 'lp', 13000, 0.7);
    const nd = o.ndec * (0.55 + 0.45 * vel), bodyA = o.body * (0.5 + 0.5 * vel);
    let p1 = r() * TAU, p2 = r() * TAU;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      p1 += TAU * o.f1 * (1 + 0.12 * Math.exp(-t / 0.008)) / SR;
      p2 += TAU * o.f2 * (1 + 0.08 * Math.exp(-t / 0.006)) / SR;
      const att = 1 - Math.exp(-t / 0.0004);
      const body = (Math.sin(p1) * Math.exp(-t / 0.055) + 0.55 * Math.sin(p2) * Math.exp(-t / 0.032)) * bodyA;
      const sn = nz[i] * (0.9 * Math.exp(-t / nd) + 0.6 * Math.exp(-t / 0.006));
      const w = wr[i] * o.wires * Math.exp(-t / (nd * 1.5)) * (0.4 + 0.6 * vel);
      out[i] = att * (body + sn + w);
    }
    softClip(out, 1.6);
    fadeOut(out, 0.03);
    return scale(out, 0.35 + 0.65 * vel);
  }
  function clapSyn(r, o, vel) {
    const n = Math.floor(0.45 * SR), out = new Float32Array(n), nz = noise(n, r);
    filt(nz, 'bp', 1200, 0.9); filt(nz, 'hp', 500, 0.7); filt(nz, 'pk', 3000, 1, 4);
    const offs = [0, 0.0085 + r() * 0.002, 0.018 + r() * 0.002, 0.027 + r() * 0.003];
    for (let i = 0; i < n; i++) {
      const t = i / SR; let e = 0;
      for (let k = 0; k < offs.length; k++) { const dt = t - offs[k]; if (dt >= 0) e += (k === 3 ? Math.exp(-dt / 0.16) : Math.exp(-dt / 0.004)) * (k === 3 ? 0.9 : 0.8); }
      out[i] = nz[i] * e;
    }
    softClip(out, 1.3); fadeOut(out, 0.05);
    return scale(out, 0.5 + 0.5 * vel);
  }
  function tomSyn(r, o, vel) {
    const n = Math.floor(o.len * SR), out = new Float32Array(n);
    let p = 0, p2 = r() * TAU;
    const at = noise(Math.floor(0.03 * SR), r); filt(at, 'bp', 1800, 0.8);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const f = o.f * (1 + 0.45 * Math.exp(-t / 0.025));
      p += TAU * f / SR; p2 += TAU * f * 1.59 / SR;
      out[i] = (Math.sin(p) * Math.exp(-t / o.dec) + 0.3 * Math.sin(p2) * Math.exp(-t / (o.dec * 0.35))) * (1 - Math.exp(-t / 0.0005));
      if (i < at.length) out[i] += at[i] * Math.exp(-t / 0.006) * 0.5;
    }
    softClip(out, 1.4); fadeOut(out, 0.05);
    return scale(out, 0.45 + 0.55 * vel);
  }
  const HATF = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0];
  function metal(n, r, mult, out, amp) { // six-square metallic cluster
    const ph = HATF.map(() => r()), inc = HATF.map(f => f * mult * (0.985 + r() * 0.03) / SR);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = 0; k < 6; k++) { ph[k] += inc[k]; if (ph[k] >= 1) ph[k] -= 1; s += ph[k] < 0.5 ? 1 : -1; }
      out[i] += s * amp / 6;
    }
    return out;
  }
  function hatSyn(r, kind, vel) {
    const len = kind === 'o' ? 1.0 : kind === 'p' ? 0.12 : 0.2;
    const n = Math.floor(len * SR), x = new Float32Array(n);
    metal(n, r, 1.55 + r() * 0.1, x, 0.75);
    const nz = noise(n, r); for (let i = 0; i < n; i++) x[i] += nz[i] * 0.6;
    filt(x, 'hp', 6500, 0.8); filt(x, 'hp', 6500, 0.8); filt(x, 'pk', 9500, 1.2, 4);
    filt(x, 'lp', 13000 + 3000 * vel, 0.7);
    const dec = kind === 'o' ? 0.32 : kind === 'p' ? 0.018 : 0.028 + 0.02 * vel;
    for (let i = 0; i < n; i++) { const t = i / SR; x[i] *= (1 - Math.exp(-t / 0.0003)) * (Math.exp(-t / dec) + (kind === 'o' ? 0.25 * Math.exp(-t / 0.05) : 0)); }
    if (kind === 'p') { const c = noise(Math.floor(0.02 * SR), r); filt(c, 'bp', 1800, 1.5); for (let i = 0; i < c.length; i++) x[i] += c[i] * Math.exp(-i / SR / 0.004) * 0.6; }
    fadeOut(x, 0.01);
    return scale(x, (kind === 'p' ? 0.5 : 0.7) * (0.35 + 0.65 * vel));
  }
  function cymSyn(r, kind, vel) {
    const len = kind === 'ride' ? 2.2 : kind === 'china' ? 1.8 : 2.8;
    const n = Math.floor(len * SR), outs = [];
    const P = kind === 'ride' ? { hA: 0.35, hT: 0.035, wA: 0.22, wT: 1.4, mA: 0.18, mT: 0.9, dA: 0.2, dT: 0.02 }
      : kind === 'china' ? { hA: 0.7, hT: 0.06, wA: 0.35, wT: 0.9, mA: 0.45, mT: 0.5, dA: 0.5, dT: 0.08 }
        : { hA: 0.7, hT: 0.08, wA: 0.45, wT: 1.5, mA: 0.25, mT: 0.9, dA: 0.45, dT: 0.12 };
    const k = t => Math.exp(-1 / (t * SR));
    for (let ch = 0; ch < 2; ch++) {
      const x = new Float32Array(n);
      const hi = noise(n, r); filt(hi, 'hp', 3500, 0.7); filt(hi, 'pk', 7500 + r() * 2000, 0.8, 3);
      const mid = noise(n, r); filt(mid, 'bp', 900 + r() * 300, 0.9);
      const met = metal(n, r, kind === 'china' ? 1.1 : 0.85 + r() * 0.2, new Float32Array(n), 1); filt(met, 'hp', 2500, 0.7);
      let eh = P.hA, ew = P.wA, em = P.mA, ed = P.dA, att = 0;
      const kh = k(P.hT), kw = k(P.wT), km = k(P.mT), kd = k(P.dT), ka = k(0.0012);
      // shimmer: slow amplitude wobble via a rotating phasor
      const shf = 4 + r() * 3, cw = Math.cos(TAU * shf / SR), sw = Math.sin(TAU * shf / SR); let sc = Math.cos(r() * TAU), ss = Math.sin(r() * TAU);
      for (let i = 0; i < n; i++) {
        att = 1 - (1 - att) * ka;
        x[i] = (hi[i] * (eh + ew) + met[i] * em + mid[i] * ed) * att * (1 + 0.12 * ss);
        eh *= kh; ew *= kw; em *= km; ed *= kd;
        const t2 = sc * cw - ss * sw; ss = sc * sw + ss * cw; sc = t2;
      }
      if (kind === 'ride') { // bell partials
        const bf = [612, 1243, 1688, 2316, 3405], ba = [0.5, 0.35, 0.28, 0.2, 0.12];
        for (let q = 0; q < bf.length; q++) {
          const f = bf[q] * (0.99 + r() * 0.02), c = Math.cos(TAU * f / SR), sn = Math.sin(TAU * f / SR), kk = k(1.2 - q * 0.15);
          let a = Math.cos(r() * TAU), b = Math.sin(r() * TAU), e = ba[q] * 0.18;
          for (let i = 0; i < n; i++) { x[i] += b * e; e *= kk; const t2 = a * c - b * sn; b = a * sn + b * c; a = t2; }
        }
      }
      filt(x, 'lp', 14000 + 2000 * vel, 0.7);
      fadeOut(x, 0.3);
      outs.push(scale(x, 0.55 * (0.5 + 0.5 * vel)));
    }
    return outs;
  }
  function revCrash(r) { const c = cymSyn(r, 'crash', 1); const n = Math.floor(2.0 * SR); return c.map(ch => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = ch[n - 1 - i] * (i / n); return o; }); }

  // ------------------------------------------------------------------ strings (extended Karplus-Strong)
  // pluck excitation: tilted noise (a plucked string's spectrum falls about 6 dB/octave above a corner that scales with
  // the pitch) plus a little bright pick-click noise
  function pluckEx(r, n, f, o) {
    const ex = noise(n, r), cl = noise(n, r);
    onePoleLP(ex, Math.min(9000, f * (o.tilt || 6))); onePoleLP(cl, o.exLP || 5000); onePoleLP(cl, (o.exLP || 5000) * 1.5);
    let ea = 0, ca = 0; for (let i = 0; i < n; i++) { ea += ex[i] * ex[i]; ca += cl[i] * cl[i]; }
    const ge = 1 / Math.sqrt(ea / n + 1e-12) * 0.3, gc = (o.click == null ? 0.25 : o.click) / Math.sqrt(ca / n + 1e-12) * 0.3;
    for (let i = 0; i < n; i++) ex[i] = ex[i] * ge + cl[i] * gc;
    return ex;
  }
  // o: {len, off, t60, t60off, a (loop damping 0..0.95), exLP, exLen (periods), pick, pu, puD, vel}
  function ksString(r, f, o) {
    const n = Math.floor(o.len * SR), out = new Float32Array(n);
    const P = SR / f, w = TAU * f / SR;
    const lpPD = a => Math.atan2(a * Math.sin(w), 1 - a * Math.cos(w)) / w;
    const mag = a => (1 - a) / Math.sqrt(1 - 2 * a * Math.cos(w) + a * a);
    let a = o.a;
    const D = P - lpPD(a);
    const N = Math.max(2, Math.floor(D - 0.5)), fr = D - N, C = (1 - fr) / (1 + fr);
    const gOf = (t60, aa) => Math.min(0.99995, Math.pow(10, -3 / (t60 * f)) / mag(aa));
    let g = gOf(o.t60, a);
    const buf = new Float32Array(N);
    const exN = Math.max(8, Math.floor(P * (o.exLen || 1)));
    const ex = pluckEx(r, exN, f, o);
    const pp = Math.max(1, Math.round((o.pick || 0.15) * P));
    for (let i = exN - 1; i >= pp; i--) ex[i] -= ex[i - pp];
    let m = 0; for (let i = 0; i < exN; i++) m += ex[i]; m /= exN; for (let i = 0; i < exN; i++) ex[i] = (ex[i] - m) * (o.vel || 1);
    const offI = o.off != null ? Math.floor(o.off * SR) : n + 1;
    let idx = 0, apx = 0, apy = 0, ly = 0;
    for (let i = 0; i < n; i++) {
      if (i === offI) { a = Math.max(a, o.aOff || 0.7); g = gOf(o.t60off || 0.06, a); }
      const x = buf[idx];
      const ap = C * x + apx - C * apy; apx = x; apy = ap;
      ly = (1 - a) * ap + a * ly;
      let v = g * ly;
      if (i < exN) v += ex[i];
      buf[idx] = v; if (++idx >= N) idx = 0;
      out[i] = v;
    }
    if (o.pu) { const q = Math.max(1, Math.round(o.pu * P)), d = o.puD == null ? 0.7 : o.puD; for (let i = n - 1; i >= q; i--) out[i] -= d * out[i - q]; }
    fadeOut(out, 0.004);
    return out;
  }

  // Lead guitar: one waveguide string whose length follows a pitch curve (bends, slides, vibrato), re-plucked per note.
  // notes: [{t, dur, m, bend (semitones below to bend from), vib (0..1), leg (slur), slide}], sorted by t.
  function leadRender(r, notes, totalSec, o) {
    const n = Math.floor(totalSec * SR), out = new Float32Array(n);
    const BL = 4096, M = BL - 1, buf = new Float32Array(BL);
    const K = 16, nk = Math.ceil(n / K) + 1;
    const pitch = new Float32Array(nk), damp = new Uint8Array(nk);
    const tune = o.tune || 0;
    // build control curves
    let prevM = notes.length ? notes[0].m : 64;
    for (let k = 0; k < nk; k++) { pitch[k] = prevM; damp[k] = 1; }
    for (let j = 0; j < notes.length; j++) {
      const nt = notes[j], k0 = Math.floor(nt.t * SR / K), k1 = Math.min(nk, Math.floor((nt.t + nt.dur) * SR / K));
      const from = j > 0 ? notes[j - 1].m : nt.m;
      for (let k = k0; k < k1; k++) {
        const t = (k - k0) * K / SR;
        let p = nt.m;
        if (nt.bend) { const bt = nt.bendT || 0.11; p = nt.m - nt.bend * (t < bt ? 1 - (0.5 - 0.5 * Math.cos(Math.PI * t / bt)) : 0); }
        else if (nt.slide || nt.leg) { const gt = nt.slide ? 0.06 : 0.012; if (t < gt) p = from + (nt.m - from) * (t / gt); }
        if (nt.vib) {
          const vs = Math.min(0.35, nt.dur * 0.35), d = t > vs ? Math.min(1, (t - vs) / 0.25) : 0;
          p += d * nt.vib * 0.28 * Math.sin(TAU * 5.6 * (t - vs));
        }
        pitch[k] = p + tune / 100; damp[k] = 0;
      }
      if (j + 1 < notes.length && notes[j + 1].leg) { // legato: no damp gap
        const kn = Math.floor(notes[j + 1].t * SR / K); for (let k = k1; k < kn && k < nk; k++) { pitch[k] = nt.m + tune / 100; damp[k] = 0; }
      }
    }
    // plucks
    const pl = notes.map(nt => ({ i: Math.floor(nt.t * SR), leg: nt.leg, vel: nt.vel || 1, m: nt.m - (nt.bend || 0) }));
    let pj = 0, exc = null, exI = 0;
    let w = 0, ly = 0, g = 0.999, D = 200, a = o.a || 0.12;
    const t60 = o.t60 || 3.0;
    for (let i = 0; i < n; i++) {
      if ((i & (K - 1)) === 0) {
        const k = i / K, f = mtof(pitch[k]), wv = TAU * f / SR;
        const pd = Math.atan2(a * Math.sin(wv), 1 - a * Math.cos(wv)) / wv;
        D = SR / f - pd - 1; // hermite read sits ~1 sample later
        const mag = (1 - a) / Math.sqrt(1 - 2 * a * Math.cos(wv) + a * a);
        g = Math.min(0.99995, Math.pow(10, -3 / ((damp[k] ? 0.03 : t60) * f)) / mag);
      }
      while (pj < pl.length && pl[pj].i === i) {
        const p = pl[pj], P = SR / mtof(p.m);
        if (!p.leg) for (let q = 0; q < BL; q++) buf[q] *= 0.2;
        const exN = Math.floor(P * 1.0);
        exc = pluckEx(r, exN, mtof(p.m), { tilt: o.tilt || 10, exLP: o.exLP || 4500, click: 0.3 });
        const pp = Math.max(1, Math.round(0.13 * P)); for (let q = exN - 1; q >= pp; q--) exc[q] -= exc[q - pp];
        const amp = (p.leg ? 0.35 : 1) * p.vel; for (let q = 0; q < exN; q++) exc[q] *= amp;
        exI = 0; pj++;
      }
      while (pj < pl.length && pl[pj].i < i) pj++;
      const rp = w - D, ri = Math.floor(rp), fr = rp - ri;
      const y0 = buf[(ri - 1) & M], y1 = buf[ri & M], y2 = buf[(ri + 1) & M], y3 = buf[(ri + 2) & M];
      const c1 = 0.5 * (y2 - y0), c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3, c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
      const x = ((c3 * fr + c2) * fr + c1) * fr + y1;
      ly = (1 - a) * x + a * ly;
      let v = g * ly;
      if (exc && exI < exc.length) v += exc[exI++];
      buf[w & M] = v; w++;
      out[i] = v;
    }
    // bridge-ish pickup comb at fixed delay
    const q = 18; for (let i = n - 1; i >= q; i--) out[i] -= 0.5 * out[i - q];
    return out;
  }

  const PANS = new WeakMap();
  function panBuf(b, p) { // mono or stereo buffer -> stereo with balance pan p (-1..1), cached
    let m = PANS.get(b); if (!m) { m = {}; PANS.set(b, m); }
    const k = p.toFixed(2); if (m[k]) return m[k];
    const gl = Math.min(1, 1 - p), gr = Math.min(1, 1 + p), L = Array.isArray(b) ? b[0] : b, R = Array.isArray(b) ? b[1] : b;
    const o = [new Float32Array(L.length), new Float32Array(R.length)];
    for (let i = 0; i < L.length; i++) { o[0][i] = L[i] * gl; o[1][i] = R[i] * gr; }
    return (m[k] = o);
  }
  // ------------------------------------------------------------------ cache of generated note buffers
  function Cache() { this.m = new Map(); }
  Cache.prototype.get = function (key, make) { let v = this.m.get(key); if (!v) { v = make(); this.m.set(key, v); } return v; };

  // ------------------------------------------------------------------ Song: timeline of events + track definitions
  function Song(o) {
    this.bpm = o.bpm; this.bars = o.bars; this.tail = o.tail || 2;
    this.spb = 60 / o.bpm; this.len = o.bars * 4 * this.spb + this.tail;
    this.r = rng(o.seed || 1); this.ev = []; this.fns = []; this.tracks = {}; this.cache = new Cache();
    this.lufs = o.lufs || -10; this.title = o.title;
  }
  Song.prototype.T = function (bar, beat) { return (bar * 4 + (beat || 0)) * this.spb; };
  Song.prototype.track = function (name, def) { this.tracks[name] = def; return name; };
  // a JS buffer (Float32Array mono or [L,R]) played on a track at time t
  Song.prototype.buf = function (tr, t, b, g, o) { this.ev.push({ tr, t, b, g: g == null ? 1 : g, choke: o && o.choke, rate: o && o.rate }); return this.ev[this.ev.length - 1]; };
  // native scheduling callback at time t: fn(ctx, g) with g.ins[tr] (track input), g.L[tr] / g.R[tr] (spread inputs)
  // f(ctx, g, off): schedule at (t - off) in a segment context whose time 0 is song time `off`
  // Skybind game build: native notes are stored as plain descriptors (not closures), so a song built in a Worker can be
  // posted to the main thread, where only the Web Audio scheduling runs. Same calls, same timing, same sound.
  Song.prototype.fn = function (d, t, whole) { this.fns.push({ t: t || 0, d, whole }); };
  Song.prototype.saw = function (tr, t, dur, m, o) { this.fn(['saw', tr, t, dur, m, o], t); };
  Song.prototype.fm = function (tr, t, dur, m, o) { this.fn(['fm', tr, t, dur, m, o], t); };
  Song.prototype.pluck = function (tr, t, dur, m, o) { this.fn(['pluck', tr, t, dur, m, o], t); };
  Song.prototype.sbass = function (tr, t, dur, m, o, g) { this.buf(tr, t, jsNote(this, 'bass', m, dur, o || {}), g); };
  Song.prototype.jpluck = function (tr, t, dur, m, o, g) { this.buf(tr, t, jsNote(this, 'pluck', m, dur, o || {}), g); };
  Song.prototype.jbell = function (tr, t, dur, m, o, g) { this.buf(tr, t, jsNote(this, 'bell', m, dur, o || {}), g); };
  Song.prototype.jsaw = function (tr, t, dur, m, o, g) { this.buf(tr, t, jsNote(this, 'ssaw', m, dur, o || {}), g); };
  Song.prototype.chord = function (tr, t, dur, ms, o, g) { ms.forEach(m => this.jsaw(tr, t, dur, m, o, g)); };
  Song.prototype.lead = function (tr, notes, o) { this.fn(['lead', tr, notes, o], 0, true); };
  function runFn(d, ctx, g, off, end) {
    const k = d[0], tr = d[1];
    if (k === 'saw') return sawNote(ctx, g.L[tr], g.R[tr], d[2] - off, d[3], d[4], d[5]);
    if (k === 'fm') return fmNote(ctx, g.ins[tr], d[2] - off, d[3], d[4], d[5]);
    if (k === 'pluck') return pluckNote(ctx, g.ins[tr], d[2] - off, d[3], d[4], d[5]);
    if (k === 'lead') return monoLead(ctx, g.ins[tr], d[2], d[3], off, end);
    throw new Error('fn ' + k);
  }
  // cooperative yield for long JS loops on the main thread (MessageChannel: not clamped like setTimeout)
  let YCH = null; const YQ = [];
  function yieldUI() {
    if (!YCH && typeof MessageChannel !== 'undefined') { YCH = new MessageChannel(); YCH.port1.onmessage = () => { const f = YQ.shift(); if (f) f(); }; }
    if (!YCH) return new Promise(r => setTimeout(r, 0));
    return new Promise(r => { YQ.push(r); YCH.port2.postMessage(0); });
  }
  const BUDGET = { t: 0 };
  // call often inside heavy loops: yields once about every 12 ms of work
  async function maybeYield() { const n = Date.now(); if (!BUDGET.t) BUDGET.t = n; if (n - BUDGET.t > 12) { await yieldUI(); BUDGET.t = Date.now(); } }
  Song.prototype.hum = function (ms) { return (this.r() - 0.5) * 2 * ms / 1000; };

  // phrase parser: "E5:2v F#5:2 r:4 G5:4b" with unit in beats per count
  // flags: v vibrato, w wide vibrato, b bend from a whole step below, h bend from a half step below, ^ legato, s slide
  function phrase(S, bar, unit, str, o) {
    const out = []; let t = S.T(bar); o = o || {};
    for (const tok of str.trim().split(/\s+/)) {
      const m = /^([A-Gr][#b]?-?\d?):([\d.]+)([vwbhs^~]*)$/.exec(tok);
      if (!m) throw new Error('bad token ' + tok);
      const d = parseFloat(m[2]) * unit * S.spb, fl = m[3];
      if (m[1] !== 'r') {
        if (fl.includes('~') && out.length) { out[out.length - 1].dur += d; }
        else out.push({ t, dur: d, m: nn(m[1]) + (o.tr || 0), vib: fl.includes('w') ? 1.6 : fl.includes('v') ? 1 : 0, bend: fl.includes('b') ? 2 : fl.includes('h') ? 1 : 0, leg: fl.includes('^'), slide: fl.includes('s') });
      }
      t += d;
    }
    return out;
  }
  // diatonic harmony: shift each note by `steps` scale degrees within the pitch-class set
  function harmonize(notes, scalePCs, steps) {
    return notes.map(nt => {
      const pc = ((nt.m % 12) + 12) % 12; let idx = scalePCs.indexOf(pc), m = nt.m;
      if (idx < 0) return Object.assign({}, nt, { m: nt.m + (steps > 0 ? 3 : -4) });
      let s = steps;
      while (s > 0) { const ni = (idx + 1) % 7; m += ((scalePCs[ni] - scalePCs[idx]) + 12) % 12; idx = ni; s--; }
      while (s < 0) { const pi = (idx + 6) % 7; m -= ((scalePCs[idx] - scalePCs[pi]) + 12) % 12; idx = pi; s++; }
      return Object.assign({}, nt, { m });
    });
  }

  // ------------------------------------------------------------------ drum kits
  const KITS = {
    jpop: {
      kick: { len: 0.4, f0: 140, f1: 52, f2: 180, tau: 0.035, punch: 0.75, pd: 0.07, tail: 0.14, click: 0.9, clickHP: 2600, clickDec: 0.0014, knock: 1300, knockAmt: 0.2, drive: 2.0 },
      snare: { len: 0.45, f1: 220, f2: 390, nzF: 4200, ndec: 0.12, body: 0.55, wires: 0.7 },
      toms: [{ f: 230, dec: 0.28, len: 0.7 }, { f: 175, dec: 0.32, len: 0.8 }, { f: 130, dec: 0.38, len: 0.9 }, { f: 98, dec: 0.42, len: 1.0 }],
      eq: {
        kick: [['hp', 35, 0.7], ['pk', 62, 1.1, 2], ['pk', 350, 1.2, -5], ['pk', 3800, 1.4, 4]],
        snare: [['hp', 110, 0.7], ['pk', 230, 1.2, 2], ['pk', 800, 1.4, -2], ['hs', 6000, 0.7, 3]],
        tom: [['hp', 60, 0.7], ['pk', 400, 1, -3], ['pk', 4000, 1, 2]],
        hat: [['hp', 500, 0.7]], cym: [['hp', 450, 0.7]]
      }
    },
    jmetal: {
      kick: { len: 0.22, f0: 160, f1: 60, f2: 220, tau: 0.022, punch: 0.88, pd: 0.045, tail: 0.06, click: 1.6, clickHP: 3000, clickDec: 0.0012, knock: 1700, knockAmt: 0.3, drive: 2.4 },
      snare: { len: 0.42, f1: 205, f2: 360, nzF: 3600, ndec: 0.12, body: 0.6, wires: 0.6 },
      toms: [{ f: 200, dec: 0.28, len: 0.7 }, { f: 150, dec: 0.32, len: 0.8 }, { f: 112, dec: 0.38, len: 0.9 }, { f: 84, dec: 0.42, len: 1.0 }],
      eq: {
        kick: [['hp', 45, 0.7], ['pk', 130, 1.0, -3], ['pk', 400, 1.2, -7], ['pk', 4500, 1.4, 6]],
        snare: [['hp', 100, 0.7], ['pk', 220, 1.2, 2], ['pk', 900, 1.5, -2], ['pk', 5500, 1, 3]],
        tom: [['hp', 60, 0.7], ['pk', 400, 1, -3], ['pk', 4000, 1, 2]],
        hat: [['hp', 450, 0.7]], cym: [['hp', 450, 0.7], ['pk', 3000, 1, -1.5]]
      }
    },
    metal: {
      kick: { len: 0.35, f0: 150, f1: 57, f2: 200, tau: 0.03, punch: 0.82, pd: 0.06, tail: 0.1, click: 1.3, clickHP: 2500, clickDec: 0.0014, knock: 1500, knockAmt: 0.25, drive: 2.2 },
      snare: { len: 0.5, f1: 196, f2: 340, nzF: 3200, ndec: 0.14, body: 0.6, wires: 0.55 },
      toms: [{ f: 196, dec: 0.32, len: 0.8 }, { f: 147, dec: 0.38, len: 0.9 }, { f: 110, dec: 0.45, len: 1.0 }, { f: 82, dec: 0.5, len: 1.1 }],
      eq: {
        kick: [['hp', 38, 0.7], ['pk', 70, 1.2, -1], ['pk', 140, 1.0, -2], ['pk', 380, 1.2, -6], ['pk', 4200, 1.5, 6]],
        snare: [['hp', 90, 0.7], ['pk', 210, 1.2, 2], ['pk', 900, 1.5, -2], ['pk', 5500, 1, 2]],
        tom: [['hp', 60, 0.7], ['pk', 400, 1, -3], ['pk', 4000, 1, 2]],
        hat: [['hp', 400, 0.7]], cym: [['hp', 400, 0.7], ['pk', 3000, 1, -1.5]]
      }
    },
    pop: {
      kick: { len: 0.45, f0: 125, f1: 50, f2: 130, tau: 0.04, punch: 0.62, pd: 0.08, tail: 0.18, click: 0.35, clickHP: 1800, clickDec: 0.0018, knock: 900, knockAmt: 0.15, drive: 1.8 },
      snare: { len: 0.5, f1: 210, f2: 370, nzF: 3200, ndec: 0.15, body: 0.55, wires: 0.6 },
      toms: [{ f: 220, dec: 0.3, len: 0.8 }, { f: 165, dec: 0.35, len: 0.9 }, { f: 123, dec: 0.4, len: 1.0 }, { f: 92, dec: 0.45, len: 1.0 }],
      eq: {
        kick: [['hp', 30, 0.7], ['pk', 55, 1.0, 2], ['pk', 300, 1.2, -5], ['pk', 3500, 1.4, 3]],
        snare: [['hp', 140, 0.7], ['pk', 250, 1.2, 1], ['pk', 900, 1.4, -3], ['hs', 7000, 0.7, 3]],
        tom: [['hp', 60, 0.7]], hat: [['hp', 600, 0.7], ['hs', 9000, 0.7, 2]], cym: [['hp', 500, 0.7]]
      }
    }
  };
  function eqJS(b, list) { (Array.isArray(b) ? b : [b]).forEach(x => list.forEach(e => filt(x, e[0], e[1], e[2], e[3]))); return b; }
  function Kit(S, type) {
    const K = KITS[type], C = S.cache, R = rng({ metal: 77, pop: 91, jpop: 53, jmetal: 29 }[type] || 5), Q = K.eq || {};
    const get = (key, make, eq) => C.get(key, () => eqJS(make(), eq || []));
    const layer = v => v < 0.45 ? 0 : v < 0.8 ? 1 : 2, LV = [0.35, 0.7, 1.0];
    const rr = () => Math.floor(S.r() * 3);
    return {
      kick: v => get('k' + type + layer(v) + rr(), () => kickSyn(R, K.kick, LV[layer(v)]), Q.kick),
      snare: v => get('s' + type + layer(v) + rr(), () => snareSyn(R, K.snare, LV[layer(v)]), Q.snare),
      clap: v => get('cl' + layer(v) + rr(), () => clapSyn(R, {}, LV[layer(v)]), Q.snare),
      tom: (i, v) => get('t' + type + i + layer(v) + (rr() % 2), () => tomSyn(R, K.toms[i], LV[layer(v)]), Q.tom),
      hat: (k, v) => get('h' + k + layer(v) + rr(), () => hatSyn(R, k, LV[layer(v)]), Q.hat),
      cym: (k, v) => get('c' + k + (k === 'crash' ? rr() % 2 : 0), () => cymSyn(R, k, 1), Q.cym),
      rev: () => C.get('rev', () => revCrash(R))
    };
  }
  // drum bar from lane strings; every lane string spans one bar (any number of steps)
  // lanes: k kick, s snare (X accent, x, g ghost, f flam), l clap, h hats (x closed, o open, p pedal), c crash, z china,
  //        r ride (x bow, b bell), t toms (1..4)
  function drums(S, kit, bar, lanes, o) {
    o = o || {}; const tr = o.tr || {}, vs = o.vel || 1;
    const vel = ch => (ch === 'X' || ch === 'O' || ch === 'B' ? 1 : ch === 'g' ? 0.28 : ch === 'p' ? 0.6 : 0.78) * vs;
    for (const lane in lanes) {
      const s = lanes[lane].replace(/\s/g, ''), L = s.length, step = 4 / L;
      for (let i = 0; i < L; i++) {
        const ch = s[i]; if (ch === '.' || ch === '-') continue;
        const t = S.T(bar, i * step) + S.hum(lane === 'k' ? 2 : 4);
        let v = Math.min(1, vel(ch) * (1 + (S.r() - 0.5) * 0.14));
        const D = tr.d || 'drums', O = tr.o || 'oh';
        if (lane === 'k') S.buf(D, t, panBuf(kit.kick(v), 0), v);
        else if (lane === 's') {
          if (ch === 'f') { S.buf(D, t - 0.018, panBuf(kit.snare(0.3), 0.05), 0.35); v = 0.9; }
          S.buf(D, t, panBuf(kit.snare(v), 0.05), v);
        }
        else if (lane === 'l') S.buf(D, t, panBuf(kit.clap(v), 0), v);
        else if (lane === 'h') {
          const k = ch === 'o' || ch === 'O' ? 'o' : ch === 'p' ? 'p' : 'c';
          if (S._openHat && S._openHat.t < t) { S._openHat.choke = t; S._openHat = null; }
          const e = S.buf(O, t, panBuf(kit.hat(k, v), 0.3), v);
          if (k === 'o') S._openHat = e;
        }
        else if (lane === 'c') S.buf(O, t, panBuf(kit.cym('crash', v), ch === 'X' ? -0.5 : 0.45), v);
        else if (lane === 'z') S.buf(O, t, panBuf(kit.cym('china', v), 0.6), v * 0.8);
        else if (lane === 'r') S.buf(O, t, panBuf(kit.cym('ride', ch === 'b' ? 1 : v), 0.4), ch === 'b' ? 0.9 : v * 0.75);
        else if (lane === 't') { const ti = +ch - 1; S.buf(D, t, panBuf(kit.tom(ti, 0.85), [-0.5, -0.2, 0.25, 0.5][ti]), 0.9); }
      }
    }
  }

  // ------------------------------------------------------------------ guitar / bass note generators (cached)
  // power chord or full chord as a strum of KS strings; art: 'pm' palm mute, 'open', 'semi', 'cut' (muted scratch)
  function strum(S, notes, art, dur, o) {
    o = o || {};
    const key = 'st' + notes.join(',') + art + (Math.round(dur * 50)) + (o.up ? 'u' : 'd') + (o.rr || 0) + (o.tune || 0) + (o.clean ? 'c' : '');
    return S.cache.get(key, () => {
      const R = rng(notes[0] * 131 + (o.rr || 0) * 7919 + (o.tune || 0) * 3 + art.length * 17);
      const P = {
        pm: { t60: 0.22, a: 0.62, exLP: 2600, len: Math.min(dur + 0.12, 0.6), off: dur * 0.95, aOff: 0.85, t60off: 0.03 },
        semi: { t60: 0.9, a: 0.4, exLP: 4200, len: dur + 0.15, off: dur, t60off: 0.05 },
        open: { t60: 4.5, a: 0.18, exLP: 6500, len: dur + 0.35, off: dur, t60off: 0.12 },
        cut: { t60: 0.03, a: 0.3, exLP: 7000, len: 0.08, off: 0.05 }
      }[art];
      if (o.clean && art === 'open') { P.t60 = 3.2; P.a = 0.12; P.exLP = 7500; }
      const out = new Float32Array(Math.floor(P.len * SR) + Math.floor(0.05 * SR));
      const order = o.up ? notes.slice().reverse() : notes, gap = (art === 'pm' ? 0.0025 : o.clean ? 0.009 : 0.004);
      order.forEach((m, j) => {
        const f = mtof(m + (o.tune || 0) / 100) * (1 + (R() - 0.5) * 0.0008);
        const s = ksString(R, f, Object.assign({}, P, { pick: 0.11 + R() * 0.06, pu: o.clean ? 0.22 : 0.09, puD: o.clean ? 0.5 : 0.75, tilt: o.clean ? 9 : art === 'pm' ? 5 : 7, click: art === 'cut' ? 0.8 : 0.25, vel: 1 - j * 0.06, exLen: art === 'cut' ? 0.5 : 1 }));
        mixInto(out, s, Math.floor((j * gap + R() * 0.0015) * SR), 0.5);
      });
      return out;
    });
  }
  function bassNote(S, m, dur, art, o) {
    o = o || {};
    const key = 'b' + m + art + Math.round(dur * 40) + (o.rr || 0);
    return S.cache.get(key, () => {
      const R = rng(m * 977 + (o.rr || 0) * 31 + art.length);
      const P = {
        pick: { t60: 2.2, a: 0.35, exLP: 3500, pick: 0.18, pu: 0.2, puD: 0.6, tilt: 3.5, click: 0.3 },
        finger: { t60: 2.5, a: 0.55, exLP: 1500, pick: 0.25, pu: 0.25, puD: 0.4, tilt: 2.5, click: 0.1 },
        thumb: { t60: 1.5, a: 0.3, exLP: 6000, pick: 0.08, pu: 0.18, puD: 0.6, exLen: 0.5, tilt: 4, click: 0.5 },
        pop: { t60: 1.0, a: 0.15, exLP: 9000, pick: 0.04, pu: 0.15, puD: 0.6, exLen: 0.35, tilt: 9, click: 0.6 },
        ghost: { t60: 0.04, a: 0.5, exLP: 3000, pick: 0.1, pu: 0.2, puD: 0.5, tilt: 4, click: 0.5 },
        pm: { t60: 0.25, a: 0.6, exLP: 2000, pick: 0.15, pu: 0.2, puD: 0.6, tilt: 3, click: 0.25 }
      }[art];
      const len = art === 'ghost' ? 0.07 : dur + 0.08;
      const s = ksString(R, mtof(m), Object.assign({ len, off: art === 'ghost' ? 0.04 : dur * 0.92, t60off: 0.04, aOff: 0.8, vel: 1 }, P));
      if (art === 'thumb' || art === 'pop') { // slap transient
        const n = Math.floor(0.012 * SR), c = noise(n, R); filt(c, 'bp', art === 'pop' ? 3200 : 1200, 1.2);
        for (let i = 0; i < n; i++) s[i] += c[i] * Math.exp(-i / SR / 0.002) * (art === 'pop' ? 0.6 : 0.4);
      }
      return s;
    });
  }

  // ------------------------------------------------------------------ native synth voices
  // short-lived nodes are pushed to ctx._reg as [node, endTime] and disconnected once finished (keeps offline rendering fast)
  const WAVES = new WeakMap();
  function sawWaves(ctx) {
    let w = WAVES.get(ctx); if (w) return w;
    w = [];
    for (let v = 0; v < 6; v++) w.push(sawWave(ctx, v));
    WAVES.set(ctx, w); return w;
  }
  function sawWave(ctx, v) {
    const H = 160, re = new Float32Array(H + 1), im = new Float32Array(H + 1), ph = v * 1.913;
    for (let k = 1; k <= H; k++) { const a = 1 / k; re[k] = a * Math.sin(k * ph); im[k] = a * Math.cos(k * ph); }
    return ctx.createPeriodicWave(re, im);
  }
  function env(p, t, dur, A, D, Sus, R, peak) {
    p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + A);
    p.setTargetAtTime(peak * Sus, t + A, Math.max(0.001, D / 3));
    p.setTargetAtTime(0, Math.max(t + A + 0.001, t + dur), Math.max(0.001, R / 3));
    return t + Math.max(dur, A) + R * 2.2;
  }
  // supersaw / ensemble note. o: {voices, spread (cents), A, D, S, R, gain, lp, lpEnv, type}
  function sawNote(ctx, dL, dR, t, dur, m, o) {
    const ws = sawWaves(ctx), n = o.voices || 7, sp = o.spread || 20;
    const gL = ctx.createGain(), gR = ctx.createGain();
    const end = env(gL.gain, t, dur, o.A || 0.01, o.D || 0.2, o.S == null ? 0.7 : o.S, o.R || 0.2, (o.gain || 0.2) / Math.sqrt(n));
    env(gR.gain, t, dur, o.A || 0.01, o.D || 0.2, o.S == null ? 0.7 : o.S, o.R || 0.2, (o.gain || 0.2) / Math.sqrt(n));
    let outL = gL, outR = gR;
    if (o.lp) {
      const fl = ctx.createBiquadFilter(), fr = ctx.createBiquadFilter();
      [fl, fr].forEach(f => {
        f.type = 'lowpass'; f.Q.value = o.q || 0.8;
        if (o.lpEnv) { f.frequency.setValueAtTime(o.lp * o.lpEnv, t); f.frequency.setTargetAtTime(o.lp, t + 0.005, o.lpT || 0.08); }
        else f.frequency.value = o.lp;
      });
      gL.connect(fl); gR.connect(fr); outL = fl; outR = fr;
    }
    outL.connect(dL); outR.connect(dR || dL);
    for (let v = 0; v < n; v++) {
      const osc = ctx.createOscillator(); osc.setPeriodicWave(ws[(v + m) % ws.length]);
      osc.frequency.value = mtof(m);
      const dt = n === 1 ? 0 : (v / (n - 1) - 0.5) * 2 * sp;
      if (o.scoop) { osc.detune.setValueAtTime(dt - o.scoop, t); osc.detune.linearRampToValueAtTime(dt, t + 0.05); }
      else osc.detune.value = dt;
      if (o.vib) o.vib.connect(osc.detune);
      osc.connect(v % 2 ? gR : gL); osc.start(t); osc.stop(end); ctx._reg.push([osc, end]);
    }
    ctx._reg.push([gL, end], [gR, end], [outL, end], [outR, end]);
  }
  // FM electric piano / bell
  function fmNote(ctx, dest, t, dur, m, o) {
    const f = mtof(m), car = ctx.createOscillator(), mod = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain();
    car.frequency.value = f; mod.frequency.value = f * (o.ratio || 1);
    const I = (o.index || 2) * f;
    mg.gain.setValueAtTime(I, t); mg.gain.setTargetAtTime(I * (o.indexSus || 0.15), t, o.indexT || 0.25);
    mod.connect(mg); mg.connect(car.frequency);
    const end = env(g.gain, t, dur, 0.002, o.D || 1.0, o.S == null ? 0.25 : o.S, o.R || 0.3, o.gain || 0.15);
    car.connect(g); g.connect(dest);
    if (o.tine) { // metallic tine transient
      const tm = ctx.createOscillator(), tg = ctx.createGain(); tm.frequency.value = f * 14; tg.gain.setValueAtTime(f * 2.5, t); tg.gain.setTargetAtTime(0, t, 0.02);
      tm.connect(tg); tg.connect(car.frequency); tm.start(t); tm.stop(t + 0.3);
    }
    car.start(t); mod.start(t); car.stop(end); mod.stop(end);
    ctx._reg.push([car, end], [mod, end], [mg, end], [g, end]);
  }
  // plucky synth: saw + square through an enveloped low-pass
  function pluckNote(ctx, dest, t, dur, m, o) {
    const ws = sawWaves(ctx), a = ctx.createOscillator(), b = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    a.setPeriodicWave(ws[m % 6]); b.type = 'square';
    a.frequency.value = mtof(m); b.frequency.value = mtof(m); a.detune.value = -7; b.detune.value = 7 + (o.oct ? 1200 : 0);
    const bg = ctx.createGain(); bg.gain.value = o.sq == null ? 0.4 : o.sq;
    f.type = 'lowpass'; f.Q.value = o.q || 2; const top = o.cut || 5000;
    f.frequency.setValueAtTime(top, t); f.frequency.setTargetAtTime(o.floor || 500, t + 0.002, o.fT || 0.07);
    const end = env(g.gain, t, Math.min(dur, o.hold || 0.5), 0.002, o.D || 0.25, o.S == null ? 0.0 : o.S, o.R || 0.12, o.gain || 0.18);
    a.connect(f); b.connect(bg); bg.connect(f); f.connect(g); g.connect(dest);
    a.start(t); b.start(t); a.stop(end); b.stop(end);
    ctx._reg.push([a, end], [b, end], [bg, end], [f, end], [g, end]);
  }
  // synth bass: sine sub + detuned saw pair through an enveloped low-pass (punchy pop / J-pop bass)
  function synthBass(ctx, dest, t, dur, m, o) {
    const ws = sawWaves(ctx), f = mtof(m), sub = ctx.createOscillator(), a = ctx.createOscillator(), b = ctx.createOscillator();
    const lp = ctx.createBiquadFilter(), g = ctx.createGain(), sg = ctx.createGain(), mg = ctx.createGain();
    sub.frequency.value = f; a.setPeriodicWave(ws[1]); b.setPeriodicWave(ws[4]); a.frequency.value = f; b.frequency.value = f; a.detune.value = -6; b.detune.value = 6;
    sg.gain.value = o.sub == null ? 0.9 : o.sub; mg.gain.value = o.saw == null ? 0.35 : o.saw;
    lp.type = 'lowpass'; lp.Q.value = o.q || 1.5; const top = o.cut || 2200, fl = o.floor || 420;
    lp.frequency.setValueAtTime(top, t); lp.frequency.setTargetAtTime(fl, t + 0.003, o.fT || 0.06);
    const end = env(g.gain, t, dur, 0.003, o.D || 0.3, o.S == null ? 0.75 : o.S, o.R || 0.05, o.gain || 0.3);
    sub.connect(sg); sg.connect(g); a.connect(mg); b.connect(mg); mg.connect(lp); lp.connect(g); g.connect(dest);
    [sub, a, b].forEach(x => { x.start(t); x.stop(end); ctx._reg.push([x, end]); });
    ctx._reg.push([lp, end], [g, end], [sg, end], [mg, end]);
  }
  // monophonic lead synth for a whole phrase list: frequency glides + gate envelope + vibrato
  function monoLead(ctx, dest, notesAbs, o, off, wEnd) {
    const notes = notesAbs.filter(nt => nt.t + nt.dur > off + 0.05 && nt.t < wEnd).map(nt => Object.assign({}, nt, { t: Math.max(0, nt.t - off) }));
    if (!notes.length) return;
    const ws = sawWaves(ctx), oscs = [], g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.Q.value = o.q || 1.2; f.frequency.value = o.cut || 6000;
    g.gain.value = 0;
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 5.5; lg.gain.value = 0; lfo.connect(lg);
    const det = o.det || [-9, 9];
    det.forEach((d, i) => {
      const osc = ctx.createOscillator();
      if (o.square && i === 1) osc.type = 'square'; else osc.setPeriodicWave(ws[i]);
      osc.detune.value = d + (o.oct && i === 1 ? 1200 : 0); lg.connect(osc.detune);
      const og = ctx.createGain(); og.gain.value = (o.mix ? o.mix[i] : 1) / det.length; osc.connect(og); og.connect(f); oscs.push(osc);
    });
    f.connect(g); g.connect(dest);
    const pk = o.gain || 0.2, t0 = notes[0].t, tEnd = notes[notes.length - 1].t + notes[notes.length - 1].dur + 1;
    oscs.forEach(osc => osc.frequency.setValueAtTime(mtof(notes[0].m), 0));
    for (let j = 0; j < notes.length; j++) {
      const nt = notes[j], fr = mtof(nt.m), nx = notes[j + 1];
      const leg = j > 0 && (nt.leg || nt.slide) && notes[j - 1].t + notes[j - 1].dur >= nt.t - 0.001; // explicit slurs glide, other notes re-articulate
      oscs.forEach(osc => {
        if (leg) { osc.frequency.setTargetAtTime(fr, nt.t, o.glide || 0.018); }
        else osc.frequency.setValueAtTime(fr, nt.t);
      });
      if (!leg) { g.gain.setTargetAtTime(pk * (nt.vel || 1), nt.t, 0.004); f.frequency.setValueAtTime((o.cut || 6000) * 1.6, nt.t); f.frequency.setTargetAtTime(o.cut || 6000, nt.t + 0.005, 0.08); }
      const gap = !nx || nx.t > nt.t + nt.dur + 0.001 || !(nx.leg || nx.slide);
      if (gap) g.gain.setTargetAtTime(0, nt.t + nt.dur * (o.gate || 0.92), 0.03);
      if (nt.vib) { lg.gain.setValueAtTime(0, nt.t + 0.12); lg.gain.linearRampToValueAtTime(18 * nt.vib, nt.t + Math.max(0.15, nt.dur * 0.8)); lg.gain.setValueAtTime(0, nt.t + nt.dur); }
    }
    oscs.forEach(osc => { osc.start(Math.max(0, t0 - 0.05)); osc.stop(tEnd); }); lfo.start(0); lfo.stop(tEnd);
  }
  // noise riser / sweep (JS): band-pass sweep with a TPT state-variable filter
  function riser(S, sec, f0, f1, o) {
    o = o || {};
    return S.cache.get('ris' + sec + f0 + f1, () => {
      const R = rng(5), n = Math.floor(sec * SR), outs = [new Float32Array(n), new Float32Array(n)];
      for (let ch = 0; ch < 2; ch++) {
        const x = noise(n, R), y = outs[ch]; let s1 = 0, s2 = 0; const Q = o.q || 2.5, k = 1 / Q;
        for (let i = 0; i < n; i++) {
          const u = i / n, fc = f0 * Math.pow(f1 / f0, u), gg = Math.tan(Math.PI * Math.min(fc, 18000) / SR);
          const a1 = 1 / (1 + gg * (gg + k)), v1 = a1 * (s1 + gg * (x[i] - s2)), v2 = s2 + gg * v1;
          s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
          y[i] = v1 * k * Math.pow(u, 1.6) * (o.amp || 0.5);
        }
        fadeOut(y, 0.01);
      }
      return outs;
    });
  }
  function boom(S) {
    return S.cache.get('boom', () => {
      const R = rng(9), n = Math.floor(2.5 * SR), x = new Float32Array(n); let p = 0;
      const nz = noise(n, R); filt(nz, 'lp', 900, 0.7);
      for (let i = 0; i < n; i++) { const t = i / SR; p += TAU * (36 + 70 * Math.exp(-t / 0.12)) / SR; x[i] = Math.sin(p) * Math.exp(-t / 0.9) * 0.9 + nz[i] * Math.exp(-t / 0.25) * 0.5; }
      softClip(x, 1.5); fadeOut(x, 0.3); return x;
    });
  }

  // ------------------------------------------------------------------ JS synth voices (cached note buffers)
  // Rendering repeated synth notes as cached JS buffers is several times faster than one set of Web Audio nodes per note.
  function blep(t, dt) { if (t < dt) { t /= dt; return t + t - t * t - 1; } if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; } return 0; }
  function addSaw(out, f, ph, amp, i0, i1, out2, amp2) { // PolyBLEP saw; optional second output (stereo spread)
    const dt = f / SR, hi = 1 - dt;
    for (let i = i0; i < i1; i++) {
      let v = 2 * ph - 1;
      if (ph < dt) { const t = ph / dt; v -= t + t - t * t - 1; } else if (ph > hi) { const t = (ph - 1) / dt; v -= t * t + t + t + 1; }
      out[i] += amp * v; if (out2) out2[i] += amp2 * v;
      ph += dt; if (ph >= 1) ph -= 1;
    }
    return ph;
  }
  function addSq(out, f, ph, amp, i0, i1) { const dt = f / SR; for (let i = i0; i < i1; i++) { let v = ph < 0.5 ? 1 : -1; v += blep(ph, dt); let p2 = ph + 0.5; if (p2 >= 1) p2 -= 1; v -= blep(p2, dt); out[i] += amp * v; ph += dt; if (ph >= 1) ph -= 1; } return ph; }
  // ADSR matching env(): linear attack, exponential decay to S (tau D/3), exponential release (tau R/3) after dur
  function adsr(n, dur, A, D, Sus, R) {
    const e = new Float32Array(n), kd = Math.exp(-1 / (Math.max(0.001, D / 3) * SR)), kr = Math.exp(-1 / (Math.max(0.001, R / 3) * SR));
    const nA = Math.max(1, Math.floor(A * SR)), nOff = Math.floor(Math.max(dur, A) * SR); let v = 0;
    for (let i = 0; i < n; i++) {
      if (i < nA) v = i / nA; else if (i < nOff) v = Sus + (v - Sus) * kd; else v *= kr;
      e[i] = v;
    }
    return e;
  }
  // TPT state-variable low-pass, cutoff = floor + (top - floor) * exp(-t / fT), updated every 16 samples
  function svfLP(x, top, floor, fT, Q) {
    let s1 = 0, s2 = 0, a1 = 0, a2 = 0, a3 = 0, g = 0; const k = 1 / (Q || 0.8), n = x.length;
    for (let i = 0; i < n; i++) {
      if ((i & 15) === 0) { const fc = Math.min(SR * 0.45, floor + (top - floor) * (fT > 0 ? Math.exp(-i / SR / fT) : 0)); g = Math.tan(Math.PI * fc / SR); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; }
      const v3 = x[i] - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3;
      s1 = 2 * v1 - s1; s2 = 2 * v2 - s2; x[i] = v2;
    }
    return x;
  }
  // kind: 'ssaw' (stereo supersaw/ensemble), 'pluck', 'bass', 'bell'
  function jsNote(S, kind, m, dur, o) {
    const key = 'J' + kind + m + ':' + Math.round(dur * 200) + (o._k || (o._k = JSON.stringify(o)));
    return S.cache.get(key, () => { const t0 = Date.now(); try { return jsNoteMake(S, kind, m, dur, o); } finally { PROF['js_' + kind] = (PROF['js_' + kind] || 0) + Date.now() - t0; PROF['n_' + kind] = (PROF['n_' + kind] || 0) + 1; } });
  }
  function jsNoteMake(S, kind, m, dur, o) {
    {
      const R = rng(m * 7 + kind.length * 101 + 3), f = mtof(m);
      if (kind === 'ssaw') {
        const n = Math.floor((dur + (o.R || 0.2) * 2.2 + 0.02) * SR), L = new Float32Array(n), Rr = new Float32Array(n), nv = o.voices || 7, sp = o.spread || 20;
        for (let v = 0; v < nv; v++) {
          const c = nv === 1 ? 0 : (v / (nv - 1) - 0.5) * 2 * sp, fv = f * Math.pow(2, c / 1200), a = 1 / Math.sqrt(nv), wd = o.width == null ? 0.8 : o.width, w = nv === 1 ? 0.5 : 0.5 + (v % 2 ? -0.5 : 0.5) * wd * (0.6 + 0.4 * Math.abs(v / (nv - 1) - 0.5) * 2);
          addSaw(L, fv, R(), a * (1 - w) * 1.4, 0, n, Rr, a * w * 1.4);
        }
        if (o.lp) { svfLP(L, o.lp * (o.lpEnv || 1), o.lp, o.lpT || 0.08, o.q || 0.8); svfLP(Rr, o.lp * (o.lpEnv || 1), o.lp, o.lpT || 0.08, o.q || 0.8); }
        const e = adsr(n, dur, o.A || 0.01, o.D || 0.2, o.S == null ? 0.7 : o.S, o.R || 0.2), gg = o.gain || 0.2;
        for (let i = 0; i < n; i++) { L[i] *= e[i] * gg; Rr[i] *= e[i] * gg; }
        fadeOut(L, 0.01); fadeOut(Rr, 0.01);
        return [L, Rr];
      }
      if (kind === 'pluck') {
        const hold = Math.min(dur, o.hold || 0.5), n = Math.floor((hold + (o.R || 0.12) * 2.2 + 0.01) * SR), x = new Float32Array(n);
        addSaw(x, f * Math.pow(2, -7 / 1200), R(), 1, 0, n); addSq(x, f * Math.pow(2, (7 + (o.oct ? 1200 : 0)) / 1200), R(), o.sq == null ? 0.4 : o.sq, 0, n);
        svfLP(x, o.cut || 5000, o.floor || 500, o.fT || 0.07, (o.q || 2) * 0.7);
        const e = adsr(n, hold, 0.002, o.D || 0.25, o.S == null ? 0 : o.S, o.R || 0.12), gg = o.gain || 0.18;
        for (let i = 0; i < n; i++) x[i] *= e[i] * gg;
        fadeOut(x, 0.005); return x;
      }
      if (kind === 'bass') {
        const n = Math.floor((dur + (o.R || 0.05) * 2.2 + 0.01) * SR), x = new Float32Array(n), sub = new Float32Array(n);
        addSaw(x, f * Math.pow(2, -6 / 1200), R(), o.saw == null ? 0.35 : o.saw, 0, n); addSaw(x, f * Math.pow(2, 6 / 1200), R(), o.saw == null ? 0.35 : o.saw, 0, n);
        svfLP(x, o.cut || 2200, o.floor || 420, o.fT || 0.06, o.q || 1.5);
        const sa = o.sub == null ? 0.9 : o.sub; let p = 0; const w = TAU * f / SR; for (let i = 0; i < n; i++) { sub[i] = Math.sin(p) * sa; p += w; }
        const e = adsr(n, dur, 0.003, o.D || 0.3, o.S == null ? 0.75 : o.S, o.R || 0.05), gg = o.gain || 0.3;
        for (let i = 0; i < n; i++) x[i] = (x[i] + sub[i]) * e[i] * gg;
        fadeOut(x, 0.004); return x;
      }
      if (kind === 'bell') { // 2-operator FM, optional tine transient
        const n = Math.floor((dur + (o.R || 0.3) * 2.2 + 0.01) * SR), x = new Float32Array(n), I = (o.index || 2), Is = o.indexSus || 0.15, kI = Math.exp(-1 / ((o.indexT || 0.25) * SR));
        let pc = 0, pm = 0, idx = I; const wc = TAU * f / SR, wm = TAU * f * (o.ratio || 1) / SR;
        for (let i = 0; i < n; i++) { idx = Is * I + (idx - Is * I) * kI; x[i] = Math.sin(pc + idx * Math.sin(pm)); pc += wc; pm += wm; }
        const e = adsr(n, dur, 0.002, o.D || 1.0, o.S == null ? 0.25 : o.S, o.R || 0.3), gg = o.gain || 0.15;
        for (let i = 0; i < n; i++) x[i] *= e[i] * gg;
        fadeOut(x, 0.005); return x;
      }
      throw new Error('jsNote kind ' + kind);
    }
  }

  // ------------------------------------------------------------------ graph building: amp, cab, buses, reverb
  function curve(fn) { const n = 8192, c = new Float32Array(n); for (let i = 0; i < n; i++) c[i] = fn(i / (n - 1) * 2 - 1); return c; }
  const CURVES = {};
  function shaper(ctx, name, fn) { const s = ctx.createWaveShaper(); s.curve = CURVES[name] || (CURVES[name] = curve(fn)); s.oversample = '4x'; return s; }
  function bq(ctx, type, f, Q, g) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = Q == null ? 0.707 : Q; if (g != null) b.gain.value = g; return b; }
  function chainNodes(ctx, nodes) { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return { in: nodes[0], out: nodes[nodes.length - 1] }; }
  function gainN(ctx, v) { const g = ctx.createGain(); g.gain.value = v; return g; }
  // high-gain amp + 4x12 cabinet approximation
  function ampChain(ctx, o) {
    o = o || {};
    const pre = [bq(ctx, 'highpass', o.tight || 95, 0.7), bq(ctx, 'peaking', o.mid || 750, 0.8, o.midG == null ? 7 : o.midG), bq(ctx, 'lowpass', 6500, 0.7)];
    const d1 = gainN(ctx, o.drive1 || 5), s1 = shaper(ctx, 'stage1', x => Math.tanh(1.2 * x + 0.1) - Math.tanh(0.1));
    const inter = [bq(ctx, 'highpass', 70, 0.7), bq(ctx, 'lowpass', 9000, 0.7)];
    const d2 = gainN(ctx, o.drive2 || 4), s2 = shaper(ctx, 'stage2', x => { const y = 1.6 * x; return y >= 0 ? Math.tanh(y) : -Math.pow(Math.tanh(-y * 1.3), 0.85) * 0.92; });
    const tone = [bq(ctx, 'lowshelf', 180, 0.7, o.low == null ? 3 : o.low), bq(ctx, 'peaking', o.scoopF || 480, 0.9, o.scoop == null ? -5 : o.scoop), bq(ctx, 'peaking', o.pres || 2800, 1.0, o.presG == null ? 3 : o.presG)];
    const cab = [bq(ctx, 'highpass', 85, 0.8), bq(ctx, 'peaking', 110, 1.4, 3.5), bq(ctx, 'peaking', 1700, 1.2, 1.5), bq(ctx, 'peaking', 3800, 2.5, -2.5), bq(ctx, 'lowpass', o.cabLP || 5300, 0.9), bq(ctx, 'lowpass', (o.cabLP || 5300) * 1.15, 0.6), bq(ctx, 'peaking', 7500, 1, -6)];
    const out = gainN(ctx, o.level || 0.25);
    return chainNodes(ctx, [].concat(pre, [d1, s1], inter, [d2, s2], tone, cab, [out]));
  }
  function crunchChain(ctx, o) {
    o = o || {};
    const nodes = [bq(ctx, 'highpass', 90, 0.7), bq(ctx, 'peaking', 900, 0.8, 4), gainN(ctx, o.drive || 2.2), shaper(ctx, 'crunch', x => Math.tanh(1.3 * x + 0.05) - Math.tanh(0.05)),
      bq(ctx, 'highpass', 80, 0.7), bq(ctx, 'peaking', 2500, 1, 2), bq(ctx, 'lowpass', o.lp || 6500, 0.8), bq(ctx, 'peaking', 120, 1.2, 1.5), gainN(ctx, o.level || 0.5)];
    return chainNodes(ctx, nodes);
  }
  function cleanChain(ctx, o) {
    o = o || {};
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -24; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.12; comp.knee.value = 6;
    return chainNodes(ctx, [bq(ctx, 'highpass', 120, 0.7), bq(ctx, 'peaking', 3000, 0.8, 3), bq(ctx, 'highshelf', 8000, 0.7, 2), comp, bq(ctx, 'lowpass', 11000, 0.7), gainN(ctx, o.level || 1.2)]);
  }
  function bassChain(ctx, o) {
    o = o || {};
    const input = gainN(ctx, 1), out = gainN(ctx, 1);
    const di = chainNodes(ctx, [bq(ctx, 'highpass', o.hp || 32, 0.7), bq(ctx, 'lowpass', o.diLP || 2500, 0.7), bq(ctx, 'peaking', 80, 1, 2), gainN(ctx, o.di == null ? 1 : o.di)]);
    const dr = chainNodes(ctx, [bq(ctx, 'highpass', 220, 0.7), gainN(ctx, o.drive || 6), shaper(ctx, 'bassdrive', x => Math.tanh(1.5 * x)), bq(ctx, 'peaking', 1200, 1, 3), bq(ctx, 'lowpass', o.drLP || 3200, 0.8), gainN(ctx, o.dr == null ? 0.12 : o.dr)]);
    input.connect(di.in); input.connect(dr.in); di.out.connect(out); dr.out.connect(out);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.09; comp.knee.value = 4;
    out.connect(comp);
    const mk = gainN(ctx, o.level || 1.4); comp.connect(mk);
    return { in: input, out: mk };
  }
  function eqChain(ctx, list, level) { const nodes = (list || []).map(e => bq(ctx, e[0], e[1], e[2], e[3])); nodes.push(gainN(ctx, level == null ? 1 : level)); return chainNodes(ctx, nodes); }
  // The same impulse responses serve every segment of a song: computed once (in the Worker when there is one, see
  // build()), then copied into each context.
  const IRS = {};
  const irKey = (sec, o) => sec + '|' + JSON.stringify(o || {});
  function makeIR(ctx, sec, o) {
    const key = irKey(sec, o), d = IRS[key] || (IRS[key] = irData(sec, o));
    const b = ctx.createBuffer(2, d[0].length, SR); b.getChannelData(0).set(d[0]); b.getChannelData(1).set(d[1]); return b;
  }
  function irSpecs(S) {
    const rv = S.verb || {}, DBG = G.SBMusicDebug || {};
    return [[DBG.noVerb ? 0.01 : rv.room || 0.6, { seed: 11, bright: rv.roomBright || 8000, pre: 0.006 }],
      [DBG.noVerb ? 0.01 : rv.hall || 1.8, { seed: 23, bright: rv.hallBright || 7000, pre: rv.hallPre || 0.025, dampT: 0.7 }]];
  }
  function irData(sec, o) {
    o = o || {};
    const R = rng(o.seed || 3), n = Math.floor(sec * SR), pre = Math.floor((o.pre || 0.012) * SR), chans = [new Float32Array(n), new Float32Array(n)];
    const b = { getChannelData: c => chans[c] };
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch); let y = 0;
      for (let i = pre; i < n; i++) {
        const t = (i - pre) / SR, fc = (o.bright || 9000) * Math.exp(-t / (o.dampT || sec * 0.35)) + 300;
        const a = Math.exp(-TAU * fc / SR); y = (1 - a) * (R() * 2 - 1) + a * y;
        d[i] = y * Math.pow(10, -3 * t / sec) * Math.min(1, t / 0.004) * Math.sqrt(9000 / fc) * 0.5;
      }
      for (let k = 0; k < 9; k++) { const tt = pre + Math.floor((0.004 + R() * 0.05) * SR); d[tt] += (R() - 0.5) * 0.9 * (1 - k / 10); }
    }
    let e = 0; for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) e += d[i] * d[i]; }
    const s = e > 0 ? 1 / Math.sqrt(e / 2) * 0.7 : 0; for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] *= s; }
    return chans;
  }
  function panner(ctx, p) { if (ctx.createStereoPanner) { const s = ctx.createStereoPanner(); s.pan.value = p || 0; return s; } return gainN(ctx, 1); }

  // Master glue compressor. Optional path: @audiorective/effects' Compressor (an AudioWorklet that behaves the same in
  // every browser). Measured in headless Chrome it tripled the offline render time of a 48 s clip (about +3 s), too slow
  // for a phone, so it is off by default (S.glue.worklet = true turns it on) and the native DynamicsCompressorNode is used.
  // If the worklet cannot load (no audioWorklet, blocked blob URL, timeout) the native node is used as well.
  let WORKLET_OK = true;
  async function glueComp(ctx, S) {
    const gd = S.glue || {}, thr = gd.thr == null ? -16 : gd.thr, ratio = gd.ratio || 2.5, att = gd.att || 0.02, rel = gd.rel || 0.25, knee = gd.knee == null ? 8 : gd.knee;
    const DBG = G.SBMusicDebug || {};
    if (WORKLET_OK && (gd.worklet || DBG.workletGlue) && ctx.audioWorklet) {
      try {
        const c = new AR.Compressor(ctx, { threshold: thr, ratio, knee, attack: att, release: rel, makeup: gd.makeupDb || 0 });
        await Promise.race([c.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('worklet timeout')), 2500))]);
        PROF.glue = 'audiorective'; return { in: c.input, out: c.output };
      } catch (e) { WORKLET_OK = false; }
    }
    const n = ctx.createDynamicsCompressor(); n.threshold.value = thr; n.ratio.value = ratio; n.attack.value = att; n.release.value = rel; n.knee.value = knee;
    PROF.glue = 'native'; return { in: n, out: n };
  }
  // build buses and tracks; returns map of track inputs. Tracks are @audiorective Channel strips (gain, pan, sends);
  // the room, hall and delay returns are SendBus receives.
  async function buildGraph(ctx, S) {
    const master = gainN(ctx, 1);
    const glue = await glueComp(ctx, S);
    const hp = bq(ctx, 'highpass', 26, 0.7), mk = gainN(ctx, S.makeup || 1.6);
    master.connect(hp); hp.connect(glue.in); glue.out.connect(mk); mk.connect(ctx.destination);
    const rv = S.verb || {}, DBG = G.SBMusicDebug || {};
    const sb = new AR.SendBus(ctx); ['room', 'hall', 'delay'].forEach(k => sb.define(k));
    const IR = irSpecs(S);
    const room = new AR.Convolver(ctx, { normalize: false, buffer: makeIR(ctx, IR[0][0], IR[0][1]) });
    await yieldUI();
    const hall = new AR.Convolver(ctx, { normalize: false, buffer: makeIR(ctx, IR[1][0], IR[1][1]) });
    sb.receive('room').connect(room.input); sb.receive('hall').connect(hall.input);
    await yieldUI();
    const roomR = chainNodes(ctx, [bq(ctx, 'highpass', 200, 0.7), bq(ctx, 'lowpass', 10000, 0.7), gainN(ctx, rv.roomG || 0.5)]); room.output.connect(roomR.in); roomR.out.connect(master);
    const hallR = chainNodes(ctx, [bq(ctx, 'highpass', rv.hallHP || 250, 0.7), bq(ctx, 'lowpass', 9000, 0.7), gainN(ctx, rv.hallG || 0.5)]); hall.output.connect(hallR.in); hallR.out.connect(master);
    // ping-pong delay
    const dIn = sb.receive('delay'), dl = ctx.createDelay(2), dr = ctx.createDelay(2), fb = gainN(ctx, S.delayFb || 0.38), dlp = bq(ctx, 'lowpass', 4500, 0.7), dhp = bq(ctx, 'highpass', 300, 0.7), merge = ctx.createChannelMerger(2), dOut = gainN(ctx, S.delayG || 0.5);
    const dt = (S.delayBeats || 0.75) * S.spb; dl.delayTime.value = dt; dr.delayTime.value = dt;
    dIn.connect(dhp); dhp.connect(dl); dl.connect(dr); dr.connect(fb); fb.connect(dlp); dlp.connect(dl);
    dl.connect(merge, 0, 0); dr.connect(merge, 0, 1); merge.connect(dOut); dOut.connect(master);
    dOut.connect(sb.receive('hall'));
    const buses = { master, room: sb.receive('room'), hall: sb.receive('hall'), delay: dIn };
    // groups (e.g. drums) with bus compressors
    const groups = {};
    for (const gname in (S.groups || {})) {
      const gd = S.groups[gname], gin = gainN(ctx, 1), c = ctx.createDynamicsCompressor();
      c.threshold.value = gd.thr; c.ratio.value = gd.ratio; c.attack.value = gd.att || 0.01; c.release.value = gd.rel || 0.12; c.knee.value = gd.knee || 4;
      const out = gainN(ctx, gd.level || 1); gin.connect(c);
      let tail = c;
      if (gd.eq) { const e = eqChain(ctx, gd.eq, 1); c.connect(e.in); tail = e.out; }
      tail.connect(out); out.connect(master);
      if (gd.parallel) { const dry = gainN(ctx, gd.parallel); gin.connect(dry); dry.connect(master); }
      if (gd.duck) { // the whole group is side-chain ducked
        const dg = gainN(ctx, 1); out.disconnect(); out.connect(dg); dg.connect(master); groups['__duck_' + gname] = dg;
      }
      groups[gname] = gin;
    }
    const ins = {}, duck = {}, Ls = {}, Rs = {};
    for (const gname in groups) if (gname.indexOf('__duck_') === 0) duck['group:' + gname.slice(7)] = groups[gname];
    for (const name in S.tracks) {
      const d = S.tracks[name];
      const input = gainN(ctx, 1);
      let post = input;
      if (d.eq && d.eq.length) { const e = eqChain(ctx, d.eq, 1); post.connect(e.in); post = e.out; }
      if (d.comp) { const c = ctx.createDynamicsCompressor(); c.threshold.value = d.comp[0]; c.ratio.value = d.comp[1]; c.attack.value = d.comp[2] || 0.005; c.release.value = d.comp[3] || 0.1; c.knee.value = 3; post.connect(c); post = c; }
      if (d.duck) { const dg = gainN(ctx, 1); post.connect(dg); post = dg; duck[name] = dg; }
      const solo = (G.SBMusicDebug || {}).solo, ch = new AR.Channel(ctx, { gain: solo && solo.indexOf(name) < 0 ? 0 : db(d.vol || 0), pan: d.pan || 0 });
      post.connect(ch.input);
      ch.output.connect(d.group ? groups[d.group] : master);
      if (d.room) ch.send(sb, 'room', d.room);
      if (d.hall) ch.send(sb, 'hall', d.hall);
      if (d.delay) ch.send(sb, 'delay', d.delay);
      ins[name] = input;
      if (d.spread) { const pl = panner(ctx, -(d.width == null ? 0.6 : d.width)), pr = panner(ctx, d.width == null ? 0.6 : d.width); pl.connect(input); pr.connect(input); Ls[name] = pl; Rs[name] = pr; }
      else { Ls[name] = input; Rs[name] = input; }
    }
    return { ins, L: Ls, R: Rs, duck, buses };
  }

  // ------------------------------------------------------------------ render
  function chainFor(ctx, d) {
    if (d.chain === 'amp') return ampChain(ctx, d.amp);
    if (d.chain === 'crunch') return crunchChain(ctx, d.amp);
    if (d.chain === 'clean') return cleanChain(ctx, d.amp);
    if (d.chain === 'bass') return bassChain(ctx, d.amp);
    return null;
  }
  function offline(ctx) { return new Promise((res, rej) => { ctx.oncomplete = ev => res(ev.renderedBuffer); const p = ctx.startRendering(); if (p && p.then) p.then(res, rej); }); }
  // Amp / cabinet / bass chains are applied once per unique note buffer in a short separate offline pass
  // (unique audio is a fraction of the song), then the processed notes are placed on the timeline.
  // split long sparse buffers (lead phrases) into their sounding segments (pure JS: runs in the Worker in build())
  function splitSparse(S) {
    const extra = [], keep = [];
    for (const e of S.ev) {
      const d = S.tracks[e.tr]; if (!d || !d.chain || Array.isArray(e.b) || e.b.length < 5 * SR) { keep.push(e); continue; }
      const x = e.b, blk = 1024, on = [];
      for (let i = 0; i < x.length; i += blk) { let m = 0; for (let j = i; j < Math.min(x.length, i + blk); j++) { const a = Math.abs(x[j]); if (a > m) m = a; } on.push(m > 1e-4); }
      let i = 0;
      while (i < on.length) {
        if (!on[i]) { i++; continue; }
        let j = i; while (j < on.length && (on[j] || on.slice(j, j + 12).some(Boolean))) j++;
        const a = Math.max(0, (i - 1) * blk), b = Math.min(x.length, (j + 1) * blk);
        extra.push({ tr: e.tr, t: e.t + a / SR, b: x.slice(a, b), g: e.g }); i = j;
      }
    }
    S.ev = keep.concat(extra); S.split = true;
  }
  async function prerender(S) {
    await yieldUI();
    const GAP = Math.floor(0.08 * SR), groups = {};
    if (!S.split) splitSparse(S);
    for (const e of S.ev) { const d = S.tracks[e.tr]; if (d && d.chain) (groups[e.tr] = groups[e.tr] || new Set()).add(e.b); }
    const names = Object.keys(groups); if (!names.length) return;
    const lay = {}; let tot = 0;
    for (const tr of names) { let off = GAP; const map = new Map(); for (const b of groups[tr]) { map.set(b, off); off += b.length + GAP; } lay[tr] = { map, len: off }; tot += off; }
    const O = OAC(), repl = {};
    await Promise.all(names.map(async tr => {
      const ctx = new O(1, lay[tr].len, SR);
      const ab = ctx.createBuffer(1, lay[tr].len, SR), d = ab.getChannelData(0);
      for (const [b, off] of lay[tr].map) { d.set(b, off); await maybeYield(); }
      const src = ctx.createBufferSource(); src.buffer = ab;
      const ch = chainFor(ctx, S.tracks[tr]); src.connect(ch.in); ch.out.connect(ctx.destination); src.start(0);
      const out = (await offline(ctx)).getChannelData(0), m = new Map(); repl[tr] = m;
      for (const [b, off] of lay[tr].map) { const nb = out.slice(off, off + b.length + GAP - 16); fadeOut(nb, 0.012); m.set(b, nb); await maybeYield(); }
    }));
    for (const e of S.ev) if (repl[e.tr]) e.b = repl[e.tr].get(e.b);
    const maxLen = tot;
    PROF.preSec = Math.round(maxLen / SR * 10) / 10;
  }
  // one buffer event mixed into its track buffer (a plain function, so the engine optimises the hot loop)
  // one buffer event mixed into its track buffer (a plain function, so the engine optimises the hot loop)
  // (samples [k0, k1) of the event only, so a long event can be mixed in slices with yields in between)
  function mixEvent(ab, e, w0, LEN, k0, k1) {
    const st = Array.isArray(e.b), off = Math.round((e.t - w0) * SR);
    const ci = e.choke ? Math.round((e.choke - e.t) * SR) : -1, ck = 1 / (0.012 * SR);
    for (let c = 0; c < ab.numberOfChannels; c++) {
      const d = ab.getChannelData(c), x = st ? e.b[Math.min(c, 1)] : e.b, gg = e.g;
      let n = Math.min(x.length, LEN - off, k1); if (ci >= 0) n = Math.min(n, ci + Math.floor(0.1 * SR));
      const i0 = Math.max(0, -off, k0);
      if (ci < 0) for (let i = i0; i < n; i++) d[off + i] += x[i] * gg;
      else for (let i = i0; i < n; i++) d[off + i] += x[i] * gg * (i < ci ? 1 : Math.exp(-(i - ci) * ck));
    }
  }
  // one time window [w0, w1) of the song in its own OfflineAudioContext (segments render in parallel)
  async function renderSeg(S, w0, w1) {
    const O = OAC(), LEN = Math.ceil((w1 - w0) * SR);
    await yieldUI();
    const ctx = new O(2, LEN, SR); ctx._reg = [];
    const g = await buildGraph(ctx, S);
    await yieldUI();
    if (S.fns.length) { // the saw wave tables for the native synth notes, made here one at a time instead of mid-schedule
      const w = []; for (let v = 0; v < 6; v++) { w.push(sawWave(ctx, v)); await yieldUI(); } WAVES.set(ctx, w);
    }
    if (S.pump) { // side-chain pump: gain curve from the kick times
      for (const name in g.duck) {
        const rate = 200, n = Math.ceil((w1 - w0) * rate), c = new Float32Array(n).fill(1);
        for (const t0 of S.pump.times) {
          const i0 = Math.floor((t0 - w0) * rate), rel = S.pump.rel * rate;
          for (let i = Math.max(0, -i0); i < rel * 1.6 && i0 + i < n; i++) { const v = 1 - S.pump.depth * Math.pow(1 - Math.min(1, i / rel), 2); c[i0 + i] = Math.min(c[i0 + i], v); }
        }
        g.duck[name].gain.setValueCurveAtTime(c, 0, (w1 - w0) - 0.01);
      }
    }
    // buffer events are mixed in JS into one AudioBuffer per track (far cheaper than one node per hit)
    const nch = {}, evs = S.ev.filter(e => e.t < w1 && e.t + (Array.isArray(e.b) ? e.b[0] : e.b).length / SR > w0);
    for (const e of evs) { if (!g.ins[e.tr]) throw new Error('no track ' + e.tr); nch[e.tr] = Math.max(nch[e.tr] || 1, Array.isArray(e.b) ? 2 : 1); }
    const tb = {};
    for (const tr in nch) tb[tr] = ctx.createBuffer(nch[tr], LEN, SR);
    const SLICE = 1 << 16;
    for (const e of evs) {
      const len = (Array.isArray(e.b) ? e.b[0] : e.b).length;
      for (let k0 = 0; k0 < len; k0 += SLICE) { await maybeYield(); mixEvent(tb[e.tr], e, w0, LEN, k0, k0 + SLICE); }
    }
    for (const tr in tb) { const src = ctx.createBufferSource(); src.buffer = tb[tr]; src.connect(g.ins[tr]); src.start(0); }
    // native synth notes: scheduled in chunks while the render is suspended; finished nodes are disconnected
    const items = S.fns.filter(x => x.whole || (x.t >= w0 && x.t < w1)).map(x => ({ t: x.whole ? 0 : x.t - w0, f: () => runFn(x.d, ctx, g, w0, w1) }));
    items.sort((a, b) => a.t - b.t);
    let next = 0;
    const upto = tt => { while (next < items.length && items[next].t < tt) items[next++].f(); };
    const STEP = 2, AHEAD = 0.6, span = w1 - w0;
    if (typeof ctx.suspend === 'function') {
      upto(STEP + AHEAD);
      for (let ts = STEP; ts < span - 0.1; ts += STEP) {
        ctx.suspend(ts).then(() => {
          upto(ts + STEP + AHEAD);
          const R = ctx._reg; let k = 0;
          for (let i = 0; i < R.length; i++) { const r = R[i]; if (r[1] < ts - 0.02) { try { r[0].disconnect(); } catch (e) { /* gone */ } } else R[k++] = r; }
          R.length = k;
          ctx.resume();
        });
      }
    } else upto(Infinity);
    return offline(ctx);
  }
  // Main thread (needs OfflineAudioContext): pre-render the amp chains, then render the segments in parallel.
  // Returns plain channel copies, so the JS stitching and mastering can run in a Worker.
  // opts.sequential: one segment at a time, dropping the note buffers a finished segment no longer needs (about a
  // third of the peak memory, roughly twice the wall-clock time); otherwise all segments in parallel.
  async function renderParts(S, opts) {
    for (const x of (S.irs || [])) IRS[x[0]] = x[1];
    let tp = Date.now(); await prerender(S); PROF.pre = Date.now() - tp;
    const DBG = G.SBMusicDebug || {};
    if (DBG.noEv) S.ev = []; if (DBG.noFn) S.fns = []; if (DBG.only) S.ev = S.ev.filter(e => DBG.only.includes(e.tr));
    tp = Date.now();
    // split at bar lines into parallel segments; each gets a pre-roll so reverbs, delays and compressors are settled
    const barSec = 4 * S.spb, NSEG = DBG.seg || S.segs || 3, PRE = Math.max(2.6, 2 * barSec);
    const cuts = [0]; for (let k = 1; k < NSEG; k++) cuts.push(Math.round(S.bars * k / NSEG) * barSec); cuts.push(S.len);
    PROF.events = S.ev.length;
    const wins = cuts.slice(0, -1).map((a, k) => ({ w0: Math.max(0, a - PRE), w1: Math.min(S.len, cuts[k + 1] + SEG_XF * 2), a, e: cuts[k + 1] }));
    const copy = async (w, b) => { const ch = []; for (let c = 0; c < 2; c++) { ch.push(b.getChannelData(c).slice()); await maybeYield(); } return { ch, w0: w.w0, a: w.a, e: w.e }; };
    const out = [];
    if (opts && opts.sequential) {
      for (let k = 0; k < wins.length; k++) {
        if (opts.abort && opts.abort()) throw new Error('aborted');
        const w = wins[k]; out.push(await copy(w, await renderSeg(S, w.w0, w.w1)));
        const next = wins[k + 1]; if (!next) break;
        const len = e => (Array.isArray(e.b) ? e.b[0] : e.b).length / SR;
        S.ev = S.ev.filter(e => e.t + len(e) > next.w0); // finished notes can be collected
        S.fns = S.fns.filter(x => x.whole || x.t >= next.w0);
      }
    } else {
      const bufs = await Promise.all(wins.map(w => renderSeg(S, w.w0, w.w1)));
      for (let k = 0; k < wins.length; k++) { out.push(await copy(wins[k], bufs[k])); bufs[k] = null; }
    }
    PROF.render = Date.now() - tp;
    return out;
  }
  const SEG_XF = 0.012;
  // Pure JS (Worker-safe): stitch the segments, master (loudness + limiter, exactly as the approved samples), then,
  // for the game, cut the clip at the loop end and bake a short equal-power crossfade into the frames before it, so
  // a native loop from loopStart to loopEnd is seamless. Returns planar 16-bit PCM.
  function stitchFinish(parts, meta) {
    const LEN = Math.ceil(meta.len * SR), XF = SEG_XF, chs = [new Float32Array(LEN), new Float32Array(LEN)];
    let tp = Date.now();
    for (let c = 0; c < 2; c++) {
      const d = chs[c];
      parts.forEach((p, k) => {
        const x = p.ch[c], o0 = Math.round(p.w0 * SR), xf = Math.round(XF * SR);
        const i0 = Math.round(p.a * SR), i1 = Math.min(LEN, Math.round(p.e * SR) + (k < parts.length - 1 ? xf : 0));
        for (let i = i0; i < i1; i++) {
          const j = i - o0; if (j < 0 || j >= x.length) continue;
          let w = 1;
          if (k > 0 && i < i0 + xf) w = (i - i0) / xf;
          if (k < parts.length - 1 && i >= i1 - xf) w = (i1 - i) / xf;
          d[i] += x[j] * w;
        }
      });
    }
    parts.length = 0;
    finish({ getChannelData: i => chs[i] }, meta.lufs);
    const res = { sr: SR, frames: LEN, finishMs: Date.now() - tp, tp: PROF.tp };
    if (meta.raw) { res.F = chs; return res; }
    const l0 = Math.round(meta.loopStart * SR), l1 = Math.min(LEN, Math.round(meta.loopEnd * SR)), X = Math.round((meta.seamXf || 0.03) * SR);
    for (const d of chs) for (let i = 0; i < X; i++) { const w = (i + 0.5) / X * Math.PI / 2; d[l1 - X + i] = d[l1 - X + i] * Math.cos(w) + d[l0 - X + i] * Math.sin(w); }
    const pcm = chs.map(d => { const o = new Int16Array(l1); for (let i = 0; i < l1; i++) { const v = d[i]; o[i] = v >= 1 ? 32767 : v <= -1 ? -32767 : Math.round(v * 32767); } return o; });
    res.L = pcm[0]; res.R = pcm[1]; res.frames = l1; res.loopStart = l0 / SR; res.loopEnd = l1 / SR;
    return res;
  }
  async function renderSong(S) { // original one-shot path (samples page): AudioBuffer of the whole clip
    const meta = { len: S.len, lufs: S.lufs, raw: true }, parts = await renderParts(S), r = stitchFinish(parts, meta);
    const out = new (OAC())(2, r.frames, SR).createBuffer(2, r.frames, SR);
    out.copyToChannel(r.F[0], 0); out.copyToChannel(r.F[1], 1); PROF.finish = r.finishMs;
    return out;
  }

  // ------------------------------------------------------------------ mastering in JS: loudness + limiter
  function kw(x) { const y = Float32Array.from(x); filt(y, 'hs', 1681.97, 0.7072, 4.0); filt(y, 'hp', 38.135, 0.5003); return y; }
  function lufs(chs) {
    const n = chs[0].length, seg = Math.floor(0.1 * SR), ns = Math.floor(n / seg), e = new Float64Array(ns);
    for (const c of chs) { const y = kw(c); for (let s = 0; s < ns; s++) { let a = 0; for (let i = s * seg; i < (s + 1) * seg; i++) a += y[i] * y[i]; e[s] += a; } }
    const bl = [];
    for (let s = 0; s + 4 <= ns; s++) { const m = (e[s] + e[s + 1] + e[s + 2] + e[s + 3]) / (4 * seg); bl.push(m); }
    const L = m => -0.691 + 10 * Math.log10(m + 1e-20);
    let g1 = bl.filter(m => L(m) > -70); if (!g1.length) return -70;
    const rel = L(g1.reduce((a, b) => a + b, 0) / g1.length) - 10;
    const g2 = g1.filter(m => L(m) > rel);
    return L(g2.reduce((a, b) => a + b, 0) / g2.length);
  }
  // true-peak estimate per sample: 4x oversampled (16-tap Hann-windowed sinc per phase) wherever the signal is near
  // the ceiling, plain |x| elsewhere
  const TPT = 8, TP_TAPS = [0.25, 0.5, 0.75].map(p => { const h = new Float32Array(2 * TPT); for (let k = -TPT + 1; k <= TPT; k++) { const x = k - p; h[k + TPT - 1] = (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * (0.5 + 0.5 * Math.cos(Math.PI * x / (TPT + 1))); } return h; });
  function tpDetect(c, thr, out) {
    const n = c.length;
    for (let i = 0; i < n; i++) {
      const a = Math.abs(c[i]); let p = a;
      if ((a > thr || (i + 1 < n && Math.abs(c[i + 1]) > thr)) && i >= TPT && i + TPT < n) {
        for (let q = 0; q < 3; q++) { const h = TP_TAPS[q]; let sum = 0; for (let k = 0; k < 2 * TPT; k++) sum += h[k] * c[i + k - TPT + 1]; const v = Math.abs(sum); if (v > p) p = v; }
      }
      if (p > out[i]) out[i] = p;
    }
  }
  function truePeakOf(chs) { const n = chs[0].length, t = new Float32Array(n); chs.forEach(c => tpDetect(c, 0.5, t)); let m = 0; for (let i = 0; i < n; i++) if (t[i] > m) m = t[i]; return m; }
  function limit(chs, ceil) {
    const n = chs[0].length, L = 64, pk = new Float32Array(n), t = new Float32Array(n);
    chs.forEach(c => tpDetect(c, ceil * 0.7, pk));
    for (let i = 0; i < n; i++) t[i] = pk[i] > ceil ? ceil / pk[i] : 1;
    // sliding min over [i-L+1, i+L-1]
    const h = new Float32Array(n), dq = new Int32Array(n); let hd = 0, tl = 0, j = 0;
    for (let i = 0; i < n; i++) {
      const hi = Math.min(n - 1, i + L - 1);
      while (j <= hi) { while (tl > hd && t[dq[tl - 1]] >= t[j]) tl--; dq[tl++] = j; j++; }
      while (dq[hd] < i - L + 1) hd++;
      h[i] = t[dq[hd]];
    }
    // release smoothing then centred box average of length L
    const rc = 1 - Math.exp(-1 / (0.06 * SR)); let ev = 1;
    for (let i = 0; i < n; i++) { ev = h[i] < ev ? h[i] : ev + (h[i] - ev) * rc; h[i] = ev; }
    const half = L >> 1; let acc = half + 1; const gsm = new Float32Array(n);
    for (let i = 0; i < Math.min(n, half); i++) acc += h[i];
    for (let i = 0; i < n; i++) {
      const add = i + half, rem = i - half - 1;
      if (add < n) acc += h[add]; else acc += 1;
      if (rem >= 0) acc -= h[rem]; else acc -= 1;
      gsm[i] = Math.min(h[i], acc / (2 * half + 1));
    }
    for (const c of chs) for (let i = 0; i < n; i++) c[i] *= gsm[i];
  }
  function finish(buf, target) {
    const chs = [buf.getChannelData(0), buf.getChannelData(1)];
    for (const c of chs) { let m = 0; for (let i = 0; i < c.length; i++) m += c[i]; m /= c.length; for (let i = 0; i < c.length; i++) c[i] -= m; } // DC
    const orig = chs.map(c => Float32Array.from(c));
    const CEIL = db(-1.2);
    let gain = db(target - lufs(chs));
    for (let it = 0; it < 2; it++) {
      for (let k = 0; k < 2; k++) { const c = chs[k], o = orig[k]; for (let i = 0; i < c.length; i++) c[i] = o[i] * gain; }
      limit(chs, CEIL);
      const l = lufs(chs); if (Math.abs(l - target) < 0.25) break;
      gain *= db(target - l);
    }
    for (const c of chs) { fadeOut(c, 0.25); for (let i = 0; i < c.length; i++) if (!(c[i] === c[i])) c[i] = 0; }
    const tp = truePeakOf(chs), lim = db(-0.9); // safety: the box-smoothed gain can leave a tiny over
    if (tp > lim) { const g = lim / tp; for (const c of chs) for (let i = 0; i < c.length; i++) c[i] *= g; }
    PROF.tp = +(20 * Math.log10(Math.max(tp, 1e-9))).toFixed(2);
    return buf;
  }

  // =================================================================== SONGS
  const SONGS = {};

  // ------------------------------------------------------------- 1. Heavy metal (battle)
  SONGS.metal = function () {
    const S = new Song({ bpm: 168, bars: 32, tail: 2.6, seed: 168, lufs: -10, title: 'Thunderhead Charge' });
    S.groups = { drums: { thr: -18, ratio: 4, att: 0.006, rel: 0.1, level: 1.0 } };
    S.verb = { room: 0.6, hall: 1.8, roomG: 0.5, hallG: 0.45 };
    S.delayBeats = 0.75;
    S.track('drums', { group: 'drums', vol: -3, room: 0.18 });
    S.track('oh', { group: 'drums', vol: -4.5, room: 0.12 });
    S.track('gtrL', { chain: 'amp', pan: -0.9, vol: 1, amp: { drive1: 6, drive2: 4.5, pres: 2900, presG: 4.5, scoop: -3, low: 1.5, cabLP: 6000, level: 0.3 }, room: 0.06 });
    S.track('gtrR', { chain: 'amp', pan: 0.9, vol: 1, amp: { drive1: 5.5, drive2: 5, pres: 3300, presG: 4.5, mid: 820, scoop: -2.5, low: 1.5, cabLP: 6200, level: 0.3 }, room: 0.06 });
    S.track('bass', { chain: 'bass', vol: -4.5, amp: { drive: 6, dr: 0.06, diLP: 1600, hp: 35, level: 2.2 } });
    S.track('lead', { chain: 'amp', pan: 0.08, vol: -2.5, amp: { tight: 260, mid: 1000, midG: 8, drive1: 9, drive2: 5, scoop: -2, presG: 2, cabLP: 5600, level: 0.22 }, hall: 0.3, delay: 0.22 });
    S.track('str', { spread: true, pan: 0, vol: -9.5, hall: 0.5, eq: [['highpass', 200, 0.7], ['lowpass', 5000, 0.7]] });

    const K = Kit(S, 'metal');
    const E2 = 40, s16 = S.spb / 4;
    const PCH = r => [r, r + 7, r + 12];
    // guitar helper: both rhythm tracks, independent humanising
    const G2 = (t, root, art, dur, v) => {
      const ch = Array.isArray(root) ? root : PCH(root);
      [['gtrL', 4], ['gtrR', -4]].forEach(([tr, tu], k) => {
        const rr = Math.floor(S.r() * 3);
        S.buf(tr, t + S.hum(5) + (k ? 0.003 : 0), strum(S, ch, art, dur, { rr, tune: tu }), (v || 1) * (0.92 + S.r() * 0.1));
      });
    };
    const B = (t, m, dur, art, v) => S.buf('bass', t + S.hum(2), bassNote(S, m, dur, art || 'pick', { rr: Math.floor(S.r() * 3) }), (v || 1) * 0.9);
    // gallop on a root for beats [b0,b1)
    const gallop = (bar, b0, b1, root) => {
      for (let b = b0; b < b1; b++) {
        [0, 2, 3].forEach(st => {
          const t = S.T(bar, b + st / 4), d = st === 0 ? 2 * s16 : s16;
          G2(t, root, 'pm', d * 0.9, st === 0 ? 1 : 0.85); B(t, root - 12, d * 0.9, 'pm');
        });
      }
    };
    const hit = (bar, beat, root, beats, art) => { const t = S.T(bar, beat); G2(t, root, art || 'open', beats * S.spb * 0.97); B(t, root - 12, beats * S.spb * 0.95); };
    const chug16 = (bar, b0, b1, root, acc) => {
      for (let st = b0 * 4; st < b1 * 4; st++) { const t = S.T(bar, st / 4); G2(t, root, 'pm', s16 * 0.9, st % 4 === 0 ? 1 : 0.8); if (st % 2 === 0) B(t, root - 12, s16 * 1.8, 'pm'); }
    };
    const eighths = (bar, root, art) => { for (let e = 0; e < 8; e++) { const t = S.T(bar, e / 2); G2(t, root, art || 'semi', S.spb / 2 * 0.95, e % 2 ? 0.85 : 1); B(t, root - 12, S.spb / 2 * 0.9, 'pick'); } };

    // ---------------- intro (bars 0-3)
    hit(0, 0, E2, 2); hit(0, 2, 48, 2); hit(1, 0, 50, 2); hit(1, 2, 47, 2);
    drums(S, K, 0, { k: 'X.......X.......', c: 'X.......X.......', t: '................' });
    drums(S, K, 1, { k: 'X.......X.......', c: 'X.......x.......', t: '........1123344.', s: '..............XX' });
    for (let b = 2; b < 4; b++) {
      for (let e = 0; e < 8; e++) { if (b === 3 && e >= 6) break; const t = S.T(b, e / 2); G2(t, E2, 'pm', S.spb / 2 * 0.7, e % 2 ? 0.8 : 1); B(t, E2 - 12, S.spb / 2 * 0.8, 'pm'); }
    }
    hit(3, 3, 47, 1, 'semi');
    drums(S, K, 2, { k: 'X.X.X.X.X.X.X.X.', s: '....X.......X...', c: 'X...............', h: '..x...x...x...x.' });
    drums(S, K, 3, { k: 'X.X.X.X.X.X.XXXX', s: '....X...XgXgXXXX', h: '..x...x.........', t: '........1.2.3.4.' });

    // ---------------- riff A (bars 4-11)
    const riffBar = (bar, v) => {
      if (v === 0) { gallop(bar, 0, 3, E2); hit(bar, 3, 43, 0.5, 'semi'); hit(bar, 3.5, 45, 0.5, 'semi'); }
      if (v === 1) { gallop(bar, 0, 2, E2); hit(bar, 2, 48, 0.5, 'semi'); hit(bar, 2.5, 50, 0.5, 'semi'); gallop(bar, 3, 4, E2); }
      if (v === 2) { gallop(bar, 0, 2, E2); hit(bar, 2, 50, 0.5, 'semi'); hit(bar, 2.5, 48, 0.5, 'semi'); hit(bar, 3, 47, 1, 'open'); }
      if (v === 3) { gallop(bar, 0, 2, E2); hit(bar, 2, 43, 0.25, 'semi'); hit(bar, 2.25, 42, 0.25, 'semi'); hit(bar, 2.5, 40, 0.25, 'semi'); hit(bar, 2.75, 38, 0.25, 'semi'); hit(bar, 3, 47, 1, 'open'); }
    };
    [0, 1, 0, 2, 0, 1, 0, 3].forEach((v, i) => riffBar(4 + i, v));
    for (let i = 0; i < 8; i++) {
      const bar = 4 + i;
      const kk = 'X.XXX.XXX.XXX.XX';
      drums(S, K, bar, {
        k: i % 4 === 3 ? 'X.XXX.XXX.......' : kk,
        s: i === 7 ? '....X.......XXXX' : i % 4 === 3 ? '....X.....X.X...' : '....X.......X...',
        c: i % 4 === 0 ? 'X...............' : '................',
        h: i % 4 === 0 ? '..x.o.x.o.x.o.x.' : 'x.x.o.x.x.x.o.x.',
        t: i === 7 ? '................' : ''
      });
    }
    // lead enters on second riff half: motif
    let lead = [];
    lead = lead.concat(phrase(S, 0, 1, 'B4:2v C5:2v D5:2v D#5:2w'));
    lead = lead.concat(phrase(S, 8, 0.5, 'E5:1 r:1 B4:1 E5:1 G5:2 F#5:1 E5:1 F#5:3v r:1 D5:1 E5:1 F#5:2'));
    lead = lead.concat(phrase(S, 10, 0.5, 'G5:1 r:1 F#5:1 E5:1 D5:2 E5:1 D5:1 B4:4v D#5:2 F#5:2'));

    // ---------------- build (bars 12-15)
    [48, 50, 45, 47].forEach((root, i) => {
      const bar = 12 + i;
      hit(bar, 0, root, 1, 'open');
      chug16(bar, 1, 4, i === 3 ? 47 : E2);
      drums(S, K, bar, {
        k: 'XXXXXXXXXXXXXXXX', c: i % 2 === 0 ? 'X...............' : '................',
        s: i < 2 ? '....X.......X...' : i === 2 ? 'X...X...X...X...' : 'X.X.X.X.XXXXXXXX',
        h: i < 3 ? 'x.x.x.x.x.x.x.x.' : ''
      });
    });
    S.buf('oh', S.T(14), K.rev(), 2.5);
    // rising string line under the build
    [['E4', 'G4', 'C5'], ['F#4', 'A4', 'D5'], ['E4', 'A4', 'C5'], ['F#4', 'B4', 'D#5']].forEach((ch, i) => ch.forEach(n => S.saw('str', S.T(12 + i), S.spb * 4, nn(n), { voices: 3, spread: 12, A: 0.25, D: 0.5, S: 0.9, R: 0.3, gain: 0.25, lp: 3500 })));
    lead = lead.concat(phrase(S, 15, 0.25, 'B4:2 D#5:2 F#5:2 A5:2 B5:8v'));

    // ---------------- chorus (bars 16-23)
    const chorusRoots = [40, 48, 43, 50, 40, 48, 50, 47];
    chorusRoots.forEach((root, i) => {
      const bar = 16 + i;
      hit(bar, 0, root, 1.5, 'open');
      for (let e = 3; e < 8; e++) { const t = S.T(bar, e / 2); G2(t, root, e % 2 ? 'pm' : 'semi', S.spb / 2 * 0.9, 0.9); B(t, root - 12, S.spb / 2 * 0.9, 'pick'); }
      drums(S, K, bar, {
        k: 'XXXXXXXXXXXXXXXX',
        s: i === 7 ? '....X...X.X.XXXX' : '....X.......X...',
        c: i % 2 === 0 ? 'X.......x.......' : 'x...............',
        r: i % 2 === 0 ? '....x...b...x...' : '....x...x...b...',
        t: ''
      });
    });
    lead = lead.concat(phrase(S, 16, 0.5,
      'B4:3v E5:1 E5:2 F#5:2 ' + 'G5:3v F#5:1 E5:2 C5:2 ' + 'D5:3v B4:1 G4:2 B4:2 ' + 'A4:4v F#4:2 A4:2 ' +
      'B4:3v E5:1 E5:2 F#5:2 ' + 'G5:3v A5:1 G5:2 F#5:1 E5:1 ' + 'F#5:3v E5:1 D5:2 F#5:2 ' + 'D#5:4w F#5:1 A5:1 B5:2b'));
    [['E4', 'G4', 'B4'], ['E4', 'G4', 'C5'], ['D4', 'G4', 'B4'], ['D4', 'F#4', 'A4'], ['E4', 'G4', 'B4'], ['E4', 'G4', 'C5'], ['D4', 'F#4', 'A4'], ['D#4', 'F#4', 'B4']]
      .forEach((c, i) => c.forEach(n => S.saw('str', S.T(16 + i), S.spb * 4, nn(n) + 12, { voices: 3, spread: 10, A: 0.15, D: 0.5, S: 0.8, R: 0.3, gain: 0.22, lp: 4500 })));

    // ---------------- solo (bars 24-27) over Am - B - C - B
    [45, 47, 48, 47].forEach((root, i) => {
      const bar = 24 + i;
      hit(bar, 0, root, 0.5, 'semi'); chug16(bar, 0.5, 4, root);
      drums(S, K, bar, { k: 'XXXXXXXXXXXXXXXX', s: i === 3 ? '....X...X.XgXXXX' : '....X.......X...', c: i === 0 ? 'X...............' : i === 2 ? 'X...............' : '', h: 'x.x.x.x.x.x.x.x.' });
    });
    lead = lead.concat(phrase(S, 24, 0.25,
      'A4:1 B4:1 C5:1 E5:1 A5:1 E5:1 C5:1 B4:1 C5:1 E5:1 A5:1 B5:1 C6:4v ' +
      'B5:1 A5:1 F#5:1 D#5:1 B4:1 D#5:1 F#5:1 A5:1 B5:2 C6:1^ B5:1^ A5:2 B5:2v ' +
      'C6:3 B5:1 A5:2 G5:2 E5:4b G5:2 A5:2 ' +
      'B5:1 A5:1 G5:1 F#5:1 E5:1 D#5:1 C5:1 B4:1 A4:1 G4:1 F#4:1 D#4:1 E4:4v'));

    // ---------------- ending (bars 28-31)
    riffBar(28, 0); riffBar(29, 1);
    drums(S, K, 28, { k: 'X.XXX.XXX.XXX.XX', s: '....X.......X...', c: 'X...............', h: '..x.o.x.o.x.o.x.' });
    drums(S, K, 29, { k: 'X.XXX.XXX.XXX.XX', s: '....X.......XXXX', h: 'x.x.o.x.x.x.....' });
    hit(30, 0, 48, 1, 'open'); hit(30, 1.5, 50, 1, 'open'); hit(30, 3, E2, 1, 'semi');
    drums(S, K, 30, { k: 'X.....X.....X...', s: 'X.....X.....X...', c: 'X.....X.........', t: '............1234' });
    hit(31, 0, E2, 4, 'open');
    drums(S, K, 31, { k: 'X...............', c: 'X...............', z: 'X...............', t: '' });
    S.buf('drums', S.T(31), panBuf(boom(S), 0), 0.8);
    lead = lead.concat(phrase(S, 30, 0.5, 'G5:2 r:1 A5:2 r:1 B5:2 E6:8w'));

    S.buf('lead', 0, leadRender(rng(4), lead, S.len, { t60: 3.2, a: 0.1, exLP: 5000 }), 1);
    return S;
  };

  // ------------------------------------------------------------- 2. Modern pop (home / menu)
  SONGS.pop = function () {
    const S = new Song({ bpm: 120, bars: 24, tail: 1.8, seed: 120, lufs: -10, title: 'Skyline Promise' });
    S.groups = { drums: { thr: -16, ratio: 3, att: 0.008, rel: 0.12, level: 1.0 } };
    S.verb = { room: 0.5, hall: 2.2, roomG: 0.45, hallG: 0.55, hallPre: 0.03 };
    S.delayBeats = 0.75; S.delayG = 0.45; S.delayFb = 0.34;
    S.glue = { thr: -14, ratio: 2 };
    S.track('drums', { group: 'drums', vol: -16.5, room: 0.1 });
    S.track('oh', { group: 'drums', vol: -22, room: 0.06, eq: [['highshelf', 9000, 0.7, 2]] });
    S.track('bass', { vol: -9, duck: true, eq: [['highpass', 30, 0.7], ['peaking', 220, 1, -2], ['peaking', 900, 1.2, 2]] });
    S.track('pad', { vol: -11, duck: true, hall: 0.35, eq: [['highpass', 220, 0.7], ['lowpass', 7000, 0.7]] });
    S.track('pluck', { pan: 0.18, vol: -2, duck: true, delay: 0.25, hall: 0.18, eq: [['highpass', 300, 0.7], ['peaking', 3000, 1, 2]] });
    S.track('saws', { vol: -6.5, duck: true, hall: 0.25, eq: [['highpass', 250, 0.7], ['peaking', 500, 1, -2], ['highshelf', 7000, 0.7, 2]] });
    S.track('lead', { pan: 0, vol: -5, delay: 0.22, hall: 0.25, comp: [-18, 3, 0.004, 0.1], eq: [['highpass', 250, 0.7], ['peaking', 2500, 1, 2]] });
    S.track('bell', { pan: -0.15, vol: -3, delay: 0.3, hall: 0.3, eq: [['highpass', 400, 0.7]] });
    S.track('fx', { vol: -16, hall: 0.3, eq: [['highpass', 120, 0.7]] });

    const K = Kit(S, 'pop'), kicks = [];
    const dr = (bar, lanes, o) => { drums(S, K, bar, lanes, o); const k = (lanes.k || '').replace(/\s/g, ''); for (let i = 0; i < k.length; i++) if (k[i] !== '.') kicks.push(S.T(bar, i * 4 / k.length)); };
    // chords: pad/pluck voicings in the middle register (top voice stays near D5), bass roots
    const C = {
      D: { v: V('F#4 A4 D5'), b: 38 }, Ac: { v: V('E4 A4 C#5'), b: 37 }, Bm7: { v: V('F#4 A4 B4 D5'), b: 35 }, G9: { v: V('G4 A4 B4 D5'), b: 31 },
      Em7: { v: V('E4 G4 B4 D5'), b: 40 }, A7s: { v: V('E4 A4 D5'), b: 33 }, A: { v: V('E4 A4 C#5'), b: 33 },
      Bm: { v: V('F#4 B4 D5'), b: 35 }, G: { v: V('G4 B4 D5'), b: 31 }, Dc: { v: V('F#4 A4 D5'), b: 38 }
    };
    const verse = ['D', 'Ac', 'Bm7', 'G9'], chorus = ['Bm', 'G', 'Dc', 'A'];
    const arp = (bar, ch, o) => { // 16th pluck arpeggio, voicing plus the octave of the lowest note
      const v = C[ch].v.concat([C[ch].v[0] + 12]), pat = [0, 2, 1, 3, 2, 0, 3, 1, 0, 2, 1, 3, 2, 3, 1, 2];
      for (let i = 0; i < 16; i++) {
        if (o.skip && o.skip(i)) continue;
        S.jpluck('pluck', S.T(bar, i / 4) + S.hum(3), S.spb / 4, v[pat[i] % v.length] + (o.oct || 0), { cut: o.cut || 4200, floor: 420, fT: 0.06, D: 0.2, gain: 0.2, sq: 0.35, q: 2.2 }, (i % 4 === 0 ? 1 : 0.7) * (o.g || 1));
      }
    };
    const pad = (bar, ch, beats, o) => C[ch].v.forEach(m => S.jsaw('pad', S.T(bar), beats * S.spb, m, Object.assign({ voices: 4, spread: 14, width: 1, A: 0.35, D: 1, S: 0.85, R: 0.5, gain: 0.22, lp: 2600 }, o || {})));
    // bass rhythm (eighths): verse pattern follows the kick, chorus drives with octave jumps
    const bassBar = (bar, ch, kind) => {
      const r = C[ch].b, P = kind === 'verse' ? [[0, 1.4, 0], [1.5, 0.4, 0], [2.5, 0.9, 0], [3.5, 0.4, 12]] : kind === 'chorus' ? [[0, 0.45, 0], [0.5, 0.45, 12], [1, 0.45, 0], [1.5, 0.45, 0], [2, 0.45, 0], [2.5, 0.45, 12], [3, 0.45, 0], [3.5, 0.4, 12]] : [[0, 3.8, 0]];
      P.forEach(([b, d, o]) => S.sbass('bass', S.T(bar, b) + S.hum(2), d * S.spb, r + o, { cut: kind === 'chorus' ? 2600 : 1600, floor: kind === 'chorus' ? 520 : 380, gain: 0.32, saw: kind === 'chorus' ? 0.45 : 0.3 }, kind === 'verse' ? 0.8 : 1));
    };
    const hookAt = (bar, str) => phrase(S, bar, 0.5, str);

    // ---------------- intro (bars 0-3): filtered plucks open up, pad, hook teaser on the bell
    for (let i = 0; i < 4; i++) { arp(i, verse[i], { cut: 1400 + i * 700, g: 0.75 + i * 0.08 }); pad(i, verse[i], 4, { gain: 0.16 }); }
    dr(1, { h: 'x.g.x.g.x.g.x.g.' }, { vel: 0.6 });
    dr(2, { k: 'X...............', h: 'xgxgxgxgxgxgxgxg' }, { vel: 0.7 });
    dr(3, { h: 'xgxgxgxgxgxg....', s: '........g.g.xxxx' }, { vel: 0.7 });
    S.buf('fx', S.T(2), riser(S, 4 * S.spb * 2, 300, 9000, { amp: 0.6 }), 0.8);
    hookAt(2, 'r:1 D5:1 E5:1 F#5:1 r:1 F#5:1 A5:1 B5:1 A5:3 F#5:1 E5:4').forEach(n => S.jbell('bell', n.t, n.dur, n.m + 12, { ratio: 3.5, index: 1.6, indexSus: 0.1, indexT: 0.15, D: 0.6, S: 0.15, R: 0.4, gain: 0.12 }));

    // ---------------- verse (bars 4-11)
    for (let i = 0; i < 8; i++) {
      const bar = 4 + i, ch = verse[i % 4];
      arp(bar, ch, { cut: 3200, g: 0.75, skip: q => i < 4 && (q % 4 === 3) });
      pad(bar, ch, 4, { gain: 0.14 });
      bassBar(bar, ch, 'verse');
      dr(bar, {
        k: i % 4 === 3 ? 'X......X..X..X..' : 'X......X..X.....',
        s: i === 7 ? '....X.......X.gX' : '....X.......X...', l: '....X.......X...',
        h: 'XgxgXgxgXgxgXgxo'
      }, { vel: 0.72 });
    }
    // verse melody (bell + soft lead an octave down, bars 8-11)
    const vmel = hookAt(8, 'A4:2 D5:1 E5:1 F#5:2 E5:1 D5:1 E5:3 C#5:1 A4:4 B4:2 D5:1 F#5:1 A5:2 F#5:1 E5:1 D5:3 B4:1 D5:2 E5:2');
    vmel.forEach(n => S.jbell('bell', n.t, n.dur, n.m + 12, { ratio: 3.5, index: 1.4, indexSus: 0.1, indexT: 0.15, D: 0.6, S: 0.15, R: 0.35, gain: 0.1 }));
    let lead = vmel.map(n => Object.assign({}, n, { vel: 0.55 }));

    // ---------------- build (bars 12-13): Em7 -> A7sus4 -> A, snare roll, filter rising, drop before the chorus
    ['Em7', 'A7s'].forEach((ch, i) => { const bar = 12 + i; arp(bar, ch, { cut: 3500 + i * 2500, g: 0.9 + i * 0.15 }); pad(bar, ch, i ? 3 : 4, { gain: 0.2, lp: 3500 + i * 2000 }); bassBar(bar, ch, i ? 'chorus' : 'verse'); });
    dr(12, { k: 'X...X...X...X...', s: 'x...x...x...x...', l: '....X.......X...', h: 'x.x.x.x.x.x.x.x.' }, { vel: 0.85 });
    dr(13, { k: 'X...X...X.......', s: 'x.x.x.x.xxxxXXXX', h: 'x.x.x.x.........' }, { vel: 0.95 });
    S.buf('fx', S.T(12), riser(S, 8 * S.spb, 400, 12000, { amp: 0.7 }), 1);
    lead = lead.concat(hookAt(13, 'r:4 E5:1 F#5:1 G5:1 G#5:1').map(n => Object.assign(n, { vel: 0.8 })));

    // ---------------- chorus (bars 14-21): supersaw chords, pumping side-chain, the hook
    const hook = 'F#5:1 F#5:1 r:1 F#5:1 A5:2 F#5:1 E5:1 ' + 'D5:2 B4:1 D5:3 r:2 ' + 'r:1 D5:1 E5:1 F#5:1 r:1 F#5:1 A5:1 B5:1 ' + 'A5:3 F#5:1 E5:4v ' +
      'F#5:1 F#5:1 r:1 F#5:1 A5:2 F#5:1 E5:1 ' + 'D5:2 B4:1 D5:2 E5:1 F#5:2 ' + 'A5:2 F#5:1 A5:1 B5:2 A5:1 F#5:1 ' + 'E5:3 F#5:1 E5:1 D5:1 C#5:1 E5:1';
    const hk = hookAt(14, hook);
    lead = lead.concat(hk);
    hk.forEach(n => S.jpluck('pluck', n.t, n.dur, n.m + 12, { cut: 6000, floor: 900, fT: 0.08, D: 0.25, gain: 0.09, sq: 0.5, q: 1.5 })); // octave sparkle
    for (let i = 0; i < 8; i++) {
      const bar = 14 + i, ch = chorus[i % 4];
      S.chord('saws', S.T(bar), 4 * S.spb * 0.98, C[ch].v.map(m => m + 12).concat([C[ch].v[0]]), { voices: 7, spread: 24, width: 1, A: 0.006, D: 0.4, S: 0.8, R: 0.25, gain: 0.2, lp: 7500, lpEnv: 1.4, lpT: 0.2 });
      pad(bar, ch, 4, { gain: 0.16, lp: 3500 });
      arp(bar, ch, { cut: 5200, g: 0.75, oct: 12, skip: q => q % 2 === 1 });
      bassBar(bar, ch, 'chorus');
      dr(bar, {
        k: 'X...X...X...X...', s: i === 3 ? '....X.......X.xx' : i === 7 ? '....X...x.x.XXXX' : '....X.......X...', l: '....X.......X...',
        h: i === 7 ? 'xgogxgogxgxgxgxg' : 'xgogxgogxgogxgog', c: i === 0 || i === 4 ? 'X...............' : ''
      });
    }
    S.buf('fx', S.T(18), panBuf(boom(S), 0), 0.35);

    // ---------------- ending (bars 22-23): G (hold) -> D
    S.chord('saws', S.T(22), 4 * S.spb, C.G.v.map(m => m + 12).concat([C.G.v[0]]), { voices: 7, spread: 24, A: 0.006, D: 0.6, S: 0.7, R: 0.4, gain: 0.18, lp: 6000 });
    pad(22, 'G', 4, { gain: 0.16 }); bassBar(22, 'G', 'hold');
    S.chord('saws', S.T(23), 4 * S.spb + 1.2, C.D.v.map(m => m + 12).concat([C.D.v[0], C.D.v[0] - 12]), { voices: 7, spread: 26, A: 0.004, D: 1.5, S: 0.5, R: 1.2, gain: 0.2, lp: 7000 });
    S.sbass('bass', S.T(23), 4 * S.spb, 38, { cut: 1800, floor: 300, gain: 0.32, S: 0.6, D: 1.5, R: 0.6 });
    arp(22, 'G', { cut: 4500, g: 0.7, oct: 12, skip: q => q % 2 === 1 });
    dr(22, { k: 'X.......X.......', l: '....X.......X...', h: 'xgxgxgxgxgxg', c: 'X...............', s: '............x.xx' });
    dr(23, { k: 'X...............', c: 'X...............' });
    S.buf('fx', S.T(23), panBuf(boom(S), 0), 0.5);
    lead = lead.concat(hookAt(22, 'D5:4 E5:2 F#5:2 D5:8v'));
    S.lead('lead', lead, { det: [-8, 8], square: true, oct: false, mix: [1, 0.55], cut: 5200, q: 1.1, gain: 0.2, glide: 0.02, gate: 0.9 });

    S.pump = { times: kicks.filter(t => t >= S.T(4)), depth: 0.55, rel: 0.24 };
    return S;
  };

  // ------------------------------------------------------------- 3. J-metal (boss battle)
  SONGS.jmetal = function () {
    const S = new Song({ bpm: 190, bars: 34, tail: 2.4, seed: 190, lufs: -10, title: 'Crimson Eclipse' });
    S.groups = { drums: { thr: -18, ratio: 4, att: 0.005, rel: 0.09, level: 1.0 } };
    S.verb = { room: 0.55, hall: 2.0, roomG: 0.5, hallG: 0.5 };
    S.delayBeats = 0.75; S.delayG = 0.4;
    S.glue = { thr: -15, ratio: 2.5 };
    S.track('drums', { group: 'drums', vol: -17.5, room: 0.16 });
    S.track('oh', { group: 'drums', vol: -19, room: 0.1 });
    const amp = { drive1: 6, drive2: 5, pres: 2900, scoop: -3, low: 1, level: 0.3, tight: 110 };
    S.track('gtrL', { chain: 'amp', pan: -0.92, vol: -10, amp: Object.assign({}, amp), room: 0.05, eq: [['highpass', 100, 0.7], ['peaking', 250, 1, -2.5]] });
    S.track('gtrR', { chain: 'amp', pan: 0.92, vol: -10, amp: Object.assign({}, amp, { drive1: 5.5, pres: 3200, mid: 820 }), room: 0.05, eq: [['highpass', 100, 0.7], ['peaking', 250, 1, -2.5]] });
    S.track('bass', { chain: 'bass', vol: -13, amp: { drive: 7, dr: 0.09, diLP: 1500, hp: 38, level: 2.2 }, eq: [['peaking', 250, 1, -2]] });
    const lamp = { tight: 280, mid: 1000, midG: 8, drive1: 9, drive2: 5, scoop: -2, presG: 2, cabLP: 5800, level: 0.22 };
    S.track('leadA', { chain: 'amp', pan: -0.35, vol: -11.5, amp: lamp, hall: 0.3, delay: 0.18 });
    S.track('leadB', { chain: 'amp', pan: 0.35, vol: -12.5, amp: Object.assign({}, lamp, { mid: 1200 }), hall: 0.3, delay: 0.18 });
    S.track('str', { vol: -13, hall: 0.45, eq: [['highpass', 220, 0.7], ['lowpass', 6000, 0.7]] });
    S.track('stab', { vol: -5, hall: 0.3, room: 0.1, eq: [['highpass', 180, 0.7], ['peaking', 1500, 1, 2]] });
    S.track('arp', { vol: -6, delay: 0.25, hall: 0.2, eq: [['highpass', 350, 0.7]] });
    S.track('fx', { vol: -16, hall: 0.3, eq: [['highpass', 60, 0.7]] });

    const K = Kit(S, 'jmetal'), s16 = S.spb / 4;
    const PCH = r => [r, r + 7, r + 12];
    const G2 = (t, root, art, dur, v) => {
      const ch = Array.isArray(root) ? root : PCH(root);
      [['gtrL', 4], ['gtrR', -4]].forEach((p, k) => S.buf(p[0], t + S.hum(4) + (k ? 0.003 : 0), strum(S, ch, art, dur, { rr: Math.floor(S.r() * 3), tune: p[1] }), (v || 1) * (0.92 + S.r() * 0.1)));
    };
    const B = (t, m, dur, art, v) => S.buf('bass', t + S.hum(2), bassNote(S, m, dur, art || 'pick', { rr: Math.floor(S.r() * 3) }), (v || 1) * 0.9);
    const hit = (bar, beat, root, beats, art) => { const t = S.T(bar, beat); G2(t, root, art || 'open', beats * S.spb * 0.97); B(t, root - 12, beats * S.spb * 0.95); };
    const chug = (bar, b0, b1, root, every) => { for (let st = b0 * 4; st < b1 * 4; st += (every || 1)) { const t = S.T(bar, st / 4); G2(t, root, 'pm', s16 * (every || 1) * 0.9, st % 4 === 0 ? 1 : 0.82); if (st % 2 === 0) B(t, root - 12, s16 * 1.8, 'pm'); } };
    const trem = (bar, b0, b1, notes) => { for (let st = b0 * 4; st < b1 * 4; st++) { const m = notes[st % notes.length], t = S.T(bar, st / 4); G2(t, [m, m + 7], 'semi', s16 * 0.95, st % 2 ? 0.8 : 0.95); if (st % 2 === 0) B(t, m - 12, s16 * 1.9, 'pick'); } };
    const eighths = (bar, b0, root, art) => { for (let e = b0 * 2; e < 8; e++) { const t = S.T(bar, e / 2); G2(t, root, art || 'semi', S.spb / 2 * 0.95, e % 2 ? 0.85 : 1); B(t, root - 12, S.spb / 2 * 0.9, 'pick'); } };
    const stab = (bar, beat, ms, beats, g) => S.chord('stab', S.T(bar, beat), (beats || 0.5) * S.spb, ms, { voices: 5, spread: 16, A: 0.004, D: 0.25, S: 0.35, R: 0.15, gain: 0.2, lp: 3200, lpEnv: 2.2, lpT: 0.06 }, g);
    const strPad = (bar, ms, beats) => ms.forEach(m => S.jsaw('str', S.T(bar), beats * S.spb, m, { voices: 3, spread: 10, A: 0.12, D: 0.6, S: 0.85, R: 0.35, gain: 0.2, lp: 4200 }));
    const DMn = [2, 4, 5, 7, 9, 10, 0], DHm = [2, 4, 5, 7, 9, 10, 1], EMn = [4, 6, 7, 9, 11, 0, 2], EHm = [4, 6, 7, 9, 11, 0, 3];
    let leadA = [], leadB = [];
    const twin = (notes, scale, steps) => { leadA = leadA.concat(notes); leadB = leadB.concat(harmonize(notes, scale, steps == null ? -2 : steps)); };
    // chord voicings for strings / stabs
    const V3 = { Dm: V('D4 F4 A4'), Bb: V('D4 F4 Bb4'), C: V('E4 G4 C5'), Am: V('E4 A4 C5'), A: V('E4 A4 C#5'), Gm: V('D4 G4 Bb4'), F: V('F4 A4 C5'), G: V('D4 G4 B4'),
      Em: V('E4 G4 B4'), D: V('F#4 A4 D5'), Bm: V('F#4 B4 D5'), B: V('F#4 B4 D#5'), Cm: V('E4 G4 C5') };

    // ---------------- intro (bars 0-3): band hits + twin lead intro riff over Bb - C - Dm - A
    const introRoots = [46, 48, 38, 45], introCh = ['Bb', 'C', 'Dm', 'A'];
    introRoots.forEach((r, i) => {
      const bar = i;
      hit(bar, 0, r, 1, 'open'); chug(bar, 1, 4, r, i < 2 ? 2 : 1);
      stab(bar, 0, V3[introCh[i]].map(m => m + 12), 0.75); strPad(bar, V3[introCh[i]], 4);
      drums(S, K, bar, {
        k: i < 2 ? 'X.X.X.X.X.X.X.X.' : 'XXXXXXXXXXXXXXXX', s: i === 3 ? '....X...XXXXXXXX' : '....X.......X...',
        c: 'X...............', r: i === 3 ? '' : '..x...x...x...x.', t: i === 3 ? '........11223344' : ''
      });
    });
    S.buf('drums', S.T(0), panBuf(boom(S), 0), 0.45);
    twin(phrase(S, 0, 0.25, 'A5:1 Bb5:1 A5:1 F5:1 D5:2 F5:2 A5:4 Bb5:2 A5:2 ' + 'G5:1 A5:1 G5:1 E5:1 C5:2 E5:2 G5:4 A5:2 G5:2 ' + 'F5:2 E5:2 D5:2 E5:2 F5:2 G5:2 A5:4'), DMn);
    twin(phrase(S, 3, 0.25, 'C#6:4 A5:2 E5:2 C#5:4v r:4'), DHm);

    // ---------------- riff (bars 4-7): tremolo-picked riff over double bass
    const riffN = [38, 38, 41, 38, 38, 43, 38, 41, 38, 38, 45, 38, 46, 45, 43, 41];
    for (let i = 0; i < 4; i++) {
      const bar = 4 + i;
      if (i === 3) { trem(bar, 0, 2, riffN); hit(bar, 2, 46, 1, 'semi'); hit(bar, 3, 45, 1, 'semi'); }
      else trem(bar, 0, 4, i === 2 ? riffN.map(m => m === 38 ? 38 : m + 0) : riffN);
      drums(S, K, bar, { k: 'XXXXXXXXXXXXXXXX', s: i === 3 ? '....X...X.X.XXXX' : '....X.......X...', c: i === 0 ? 'X...............' : '', r: '..x...x...x...x.', z: i === 2 ? 'X...............' : '' });
    }
    // ---------------- verse (bars 8-13): chugs + synth arpeggio, speed beat then double bass
    const vRoots = [38, 38, 46, 48, 43, 45], vCh = ['Dm', 'Dm', 'Bb', 'C', 'Gm', 'A'];
    vRoots.forEach((r, i) => {
      const bar = 8 + i;
      if (i % 2 === 0) { hit(bar, 0, r, 0.75, 'semi'); chug(bar, 0.75, 4, r); } else { chug(bar, 0, 3, r); hit(bar, 3, r, 0.5, 'semi'); hit(bar, 3.5, r + (i === 5 ? 1 : 2), 0.5, 'semi'); }
      const v = V3[vCh[i]].concat([V3[vCh[i]][0] + 12]), pat = [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 2, 1, 0, 2, 3, 2];
      for (let q = 0; q < 16; q++) S.jpluck('arp', S.T(bar, q / 4), s16, v[pat[q]] + 12, { cut: 5000, floor: 700, fT: 0.05, D: 0.12, gain: 0.18, sq: 0.8, q: 1.6 }, q % 4 === 0 ? 1 : 0.7);
      strPad(bar, V3[vCh[i]], 4);
      drums(S, K, bar, i < 4 ? { k: 'X...X...X...X...', s: '..X...X...X...X.', r: 'x.x.x.x.x.x.x.x.', c: i === 0 ? 'X...............' : '' }
        : { k: 'XXXXXXXXXXXXXXXX', s: i === 5 ? '....X...X.XgXXXX' : '....X.......X...', r: '..x...x...x...x.' });
    });
    // ---------------- pre-chorus (bars 14-15): half-time, open chords, rising strings, roll into the chorus
    hit(14, 0, 46, 4, 'open'); hit(15, 0, 48, 2, 'open'); hit(15, 2, 45, 2, 'open');
    stab(14, 0, V3.Bb.map(m => m + 12), 1); stab(15, 0, V3.C.map(m => m + 12), 1); stab(15, 2, V3.A.map(m => m + 12), 1);
    strPad(14, V('F4 Bb4 D5'), 4); strPad(15, V('G4 C5 E5'), 2); strPad(15, V('A4 C#5 E5').map(m => m), 2);
    drums(S, K, 14, { k: 'X.......X.......', s: '........X.......', c: 'X...............', h: 'x.x.x.x.x.x.x.x.' });
    drums(S, K, 15, { k: 'X...X...X...X...', s: 'x.x.x.x.xxxxXXXX', z: 'X...............' });
    S.buf('fx', S.T(14), riser(S, 8 * S.spb, 300, 10000, { amp: 0.6 }), 0.9);
    twin(phrase(S, 14, 0.5, 'D5:4v F5:2 G5:2 E5:1 G5:1 C6:2'), DMn); twin(phrase(S, 15, 0.5, 'r:4 C#6:2 E6:2w'), DHm);

    // ---------------- chorus (bars 16-23): Bb - C - Am - Dm | Bb - C - A - A, harmonised twin-lead hook
    const chorusIn = (bar0, roots, chs, trp, scaleN, scaleH) => {
      roots.forEach((r, i) => {
        const bar = bar0 + i;
        hit(bar, 0, r, 1.5, 'open'); eighths(bar, 1.5, r, 'semi');
        stab(bar, 0, V3[chs[i]].map(m => m + 12), 0.75); if (i % 2 === 1) stab(bar, 2.5, V3[chs[i]].map(m => m + 12), 0.5, 0.8);
        strPad(bar, V3[chs[i]].map(m => m + 12), 4);
        drums(S, K, bar, {
          k: 'XXXXXXXXXXXXXXXX', s: i === roots.length - 1 ? '....X...X.X.XXXX' : '....X.......X...',
          c: 'X...............', r: '..b...b...b...b.', z: i % 4 === 2 ? '........X.......' : ''
        });
      });
      const hook = 'D5:2 F5:2 E5:1 D5:1 C5:2 ' + 'E5:2 G5:2 F5:1 E5:1 C5:2 ' + 'A5:3 G5:1 E5:2 C5:2 ' + 'D5:6v F5:1 E5:1 ' + 'D5:2 F5:2 E5:1 D5:1 Bb5:2 ' + 'A5:2 G5:2 F5:1 G5:1 A5:2 ';
      const h1 = phrase(S, bar0, 0.5, hook, { tr: trp });
      twin(h1, scaleN);
      if (roots.length >= 8) twin(phrase(S, bar0 + 6, 0.5, 'C#6:3 A5:1 E5:2 A5:2 G5:2 F5:1 E5:1 C#5:4v', { tr: trp }), scaleH);
    };
    chorusIn(16, [46, 48, 45, 38, 46, 48, 45, 45], ['Bb', 'C', 'Am', 'Dm', 'Bb', 'C', 'A', 'A'], 0, DMn, DHm);

    // ---------------- blast break (bars 24-25)
    trem(24, 0, 4, [38, 38, 38, 38, 41, 41, 41, 41, 45, 45, 45, 45, 44, 44, 44, 44]);
    trem(25, 0, 2, [46]); trem(25, 2, 4, [45]);
    strPad(24, V3.Dm.map(m => m + 12), 4); strPad(25, V3.Bb.map(m => m + 12), 2); strPad(25, V3.A.map(m => m + 12), 2);
    drums(S, K, 24, { k: 'X.X.X.X.X.X.X.X.', s: '.X.X.X.X.X.X.X.X', c: 'X...X...X...X...' });
    drums(S, K, 25, { k: 'X.X.X.X.X.X.X.X.', s: '.X.X.X.X.X.X.X.X', c: 'X...X...X...X...' });
    twin(phrase(S, 24, 0.25, 'D5:1 F5:1 A5:1 D6:1 A5:1 F5:1 D5:1 F5:1 A5:1 D6:1 F6:1 D6:1 A5:1 F5:1 D5:1 A4:1 ' + 'Bb5:1 F5:1 D5:1 F5:1 Bb5:1 D6:1 F6:1 D6:1 A5:1 E5:1 C#5:1 E5:1 A5:1 C#6:1 E6:1 C#6:1'), DHm);

    // ---------------- modulation (bar 26): C - D, tom fill, up a whole step into E minor
    hit(26, 0, 48, 2, 'open'); hit(26, 2, 50, 2, 'open');
    stab(26, 0, V3.C.map(m => m + 12), 1); stab(26, 2, V3.D.map(m => m + 12), 1);
    strPad(26, V3.C.map(m => m + 12), 2); strPad(26, V3.D.map(m => m + 12), 2);
    drums(S, K, 26, { k: 'X.......X.......', s: 'f.......f.......', c: 'X.......X.......', t: '..112233441144.4' });
    S.buf('fx', S.T(26), riser(S, 4 * S.spb, 600, 12000, { amp: 0.6 }), 0.9);
    twin(phrase(S, 26, 0.5, 'G5:2 A5:2 A5:2 B5:2'), EMn, -2);

    // ---------------- final chorus in E minor (bars 27-32) + ending (bar 33)
    chorusIn(27, [48, 50, 47, 40, 48, 50], ['C', 'D', 'Bm', 'Em', 'C', 'D'], 2, EMn, EHm);
    hit(33, 0, 40, 4, 'open');
    stab(33, 0, V3.Em.map(m => m + 12), 2); strPad(33, V3.Em.map(m => m + 12).concat([52]), 4);
    drums(S, K, 33, { k: 'X...............', s: 'X...............', c: 'X...............', z: 'X...............' });
    S.buf('drums', S.T(33), panBuf(boom(S), 0), 0.55);
    twin(phrase(S, 33, 0.5, 'E6:8w'), EMn);

    S.buf('leadA', 0, leadRender(rng(11), leadA, S.len, { t60: 3.0, a: 0.1, exLP: 5200 }), 1);
    S.buf('leadB', 0, leadRender(rng(12), leadB, S.len, { t60: 3.0, a: 0.11, exLP: 5000, tune: -6 }), 1);
    return S;
  };

  // ------------------------------------------------------------- 4. J-pop (victory / opening)
  SONGS.jpop = function () {
    const S = new Song({ bpm: 150, bars: 29, tail: 2.2, seed: 150, lufs: -10, title: 'Starlit Overture' });
    S.groups = { drums: { thr: -16, ratio: 3, att: 0.006, rel: 0.1, level: 1.0 } };
    S.verb = { room: 0.5, hall: 1.9, roomG: 0.45, hallG: 0.5 };
    S.delayBeats = 0.75; S.delayG = 0.42; S.delayFb = 0.32;
    S.glue = { thr: -14, ratio: 2.2 };
    S.track('drums', { group: 'drums', vol: -19.5, room: 0.14 });
    S.track('oh', { group: 'drums', vol: -18, room: 0.08 });
    S.track('bass', { chain: 'bass', vol: -15.8, amp: { drive: 4, dr: 0.07, diLP: 4500, hp: 30, level: 2.0 }, eq: [['peaking', 250, 1, -2], ['peaking', 2500, 1, 2.5]] });
    S.track('gtrC', { chain: 'clean', pan: -0.55, vol: -11.5, amp: { level: 1.1 }, room: 0.12, delay: 0.06 });
    S.track('gtrL', { chain: 'crunch', pan: -0.85, vol: -17.5, amp: { drive: 2.6, level: 0.5 }, room: 0.08, eq: [['highpass', 110, 0.7], ['peaking', 300, 1, -2]] });
    S.track('gtrR', { chain: 'crunch', pan: 0.85, vol: -17.5, amp: { drive: 2.4, level: 0.5, lp: 7000 }, room: 0.08, eq: [['highpass', 110, 0.7], ['peaking', 300, 1, -2]] });
    S.track('lead', { pan: 0.05, vol: -7, delay: 0.2, hall: 0.22, comp: [-18, 3, 0.004, 0.1], eq: [['highpass', 300, 0.7], ['peaking', 2800, 1, 2]] });
    S.track('leadG', { chain: 'amp', pan: -0.1, vol: -15, amp: { tight: 250, mid: 1000, midG: 6, drive1: 6, drive2: 3.5, scoop: -1, presG: 2, cabLP: 6000, level: 0.22 }, hall: 0.25, delay: 0.15 });
    S.track('keys', { pan: 0.4, vol: -7, room: 0.1, hall: 0.12, eq: [['highpass', 250, 0.7]] });
    S.track('str', { vol: -12, hall: 0.4, eq: [['highpass', 220, 0.7], ['lowpass', 7000, 0.7]] });
    S.track('stab', { vol: -5, hall: 0.25, room: 0.1, eq: [['highpass', 200, 0.7], ['peaking', 1800, 1, 2]] });
    S.track('fx', { vol: -16, hall: 0.3, eq: [['highpass', 80, 0.7]] });

    const K = Kit(S, 'jpop'), s16 = S.spb / 4;
    // chords: guitar voicings (low to high), upper voicing for strings/keys/stabs, bass root
    const CH = {
      E: { g: [52, 59, 64, 68, 71], u: V('E4 G#4 B4'), b: 28 }, BD: { g: [51, 59, 63, 66, 71], u: V('D#4 F#4 B4'), b: 27 },
      Cm7: { g: [49, 56, 59, 64, 68], u: V('E4 G#4 B4 C#5'), b: 25 }, Gm7: { g: [44, 51, 54, 59, 63], u: V('D#4 F#4 B4'), b: 32 },
      AM7: { g: [45, 52, 56, 61, 64], u: V('E4 G#4 C#5'), b: 33 }, B7s: { g: [47, 54, 57, 64, 66], u: V('E4 F#4 A4 B4'), b: 35 },
      B7: { g: [47, 54, 57, 63, 66], u: V('D#4 F#4 A4 B4'), b: 35 }, Fm7: { g: [42, 49, 52, 57, 61], u: V('E4 A4 C#5'), b: 30 },
      C7: { g: [48, 55, 58, 64, 67], u: V('E4 G4 A#4 C5'), b: 36 }, C7s: { g: [48, 55, 58, 65, 67], u: V('F4 G4 A#4 C5'), b: 36 },
      BbM7: { g: [46, 53, 57, 62, 65], u: V('F4 A4 D5'), b: 34 }, Am7: { g: [45, 52, 55, 60, 64], u: V('E4 G4 C5'), b: 33 },
      Dm7: { g: [50, 57, 60, 65, 69], u: V('F4 A4 C5 D5'), b: 38 }, F: { g: [41, 48, 53, 57, 60, 65], u: V('F4 A4 C5'), b: 29 }
    };
    const SL = (t, m, dur, art, g) => S.buf('bass', t + S.hum(2), bassNote(S, m, dur, art, { rr: Math.floor(S.r() * 3) }), g || 0.9);
    const slapBar = (bar, c, end) => { // thumb roots, popped octaves, ghosts
      const r = CH[c].b, P = [[0, 'thumb', 0, 1.4], [2, 'ghost', 0], [3, 'pop', 12, 0.9], [6, 'thumb', 0, 1], [7, 'ghost', 0], [8, 'thumb', 0, 1.4], [10, 'ghost', 0], [11, 'pop', 12, 0.9], [12, 'thumb', 7, 1], [14, 'pop', 12, 0.9], [15, 'ghost', 0]];
      P.forEach(p => { if (end && p[0] >= end) return; SL(S.T(bar, p[0] / 4), r + p[2], (p[3] || 0.3) * s16 * 2, p[1], p[1] === 'ghost' ? 0.5 : p[1] === 'pop' ? 0.75 : 0.95); });
    };
    const pickBar = (bar, c, b0, b1) => { const r = CH[c].b + 12; for (let e = (b0 || 0) * 2; e < (b1 || 4) * 2; e++) SL(S.T(bar, e / 2), e === 7 ? r + 12 : r, S.spb / 2 * 0.85, 'pick', e % 2 ? 0.8 : 0.95); };
    const cut = (bar, c, b0, b1) => { // clean 16th cutting: chord stabs on accents, muted scratches between
      const acc = [0, 3, 6, 10, 12, 14];
      for (let q = (b0 || 0) * 4; q < (b1 || 4) * 4; q++) {
        const t = S.T(bar, q / 4) + S.hum(3), up = q % 2 === 1;
        if (acc.includes(q)) S.buf('gtrC', t, strum(S, CH[c].g.slice(1), 'semi', s16 * 1.6, { clean: true, up, rr: q % 3 }), 0.9);
        else S.buf('gtrC', t, strum(S, CH[c].g.slice(1), 'cut', s16, { clean: true, up, rr: q % 3 }), 0.55);
      }
    };
    const crunch = (bar, c, b0, b1, art) => { for (let e = (b0 || 0) * 2; e < (b1 || 4) * 2; e++) { const t = S.T(bar, e / 2); [['gtrL', 3], ['gtrR', -3]].forEach((p, k) => S.buf(p[0], t + S.hum(4) + k * 0.004, strum(S, CH[c].g, art || (e === 0 ? 'open' : 'semi'), S.spb / 2 * (art === 'open' ? 1.9 : 0.95), { up: e % 2 === 1, rr: Math.floor(S.r() * 3), tune: p[1] }), (e % 2 ? 0.8 : 1))); } };
    const ring = (bar, beat, c, beats) => [['gtrL', 3], ['gtrR', -3]].forEach((p, k) => S.buf(p[0], S.T(bar, beat) + k * 0.004, strum(S, CH[c].g, 'open', beats * S.spb, { rr: k, tune: p[1] }), 1));
    const strP = (bar, c, beats, beat, o) => CH[c].u.forEach(m => S.jsaw('str', S.T(bar, beat || 0), beats * S.spb, m + 12, Object.assign({ voices: 3, spread: 10, A: 0.15, D: 0.6, S: 0.85, R: 0.4, gain: 0.2, lp: 5000 }, o || {})));
    const stab = (bar, beat, c, beats, g) => S.chord('stab', S.T(bar, beat), (beats || 0.5) * S.spb, CH[c].u.map(m => m + 12), { voices: 5, spread: 14, A: 0.003, D: 0.2, S: 0.4, R: 0.12, gain: 0.2, lp: 4200, lpEnv: 2, lpT: 0.05 }, g);
    const keys = (bar, c, beats) => { for (let e = 1; e < (beats || 4) * 2; e += 2) CH[c].u.forEach(m => S.jbell('keys', S.T(bar, e / 2), S.spb * 0.45, m, { ratio: 1, index: 1.3, indexSus: 0.2, indexT: 0.12, D: 0.5, S: 0.2, R: 0.15, gain: 0.12 })); };
    let lead = [], gl = [];
    const mel = (bar, str, o) => phrase(S, bar, 0.5, str, o);

    // ---------------- intro (bars 0-3): royal road, synth hook teaser, band drive
    const RR = ['AM7', 'B7', 'Gm7', 'Cm7'];
    RR.forEach((c, i) => {
      crunch(i, c, 0, i === 3 ? 2 : 4); pickBar(i, c, 0, i === 3 ? 2 : 4); strP(i, c, 4); stab(i, 0, c, 0.75);
      drums(S, K, i, { k: 'X.....X.X.....X.', s: i === 3 ? '....X...XXXXXXXX' : '....X.......X...', h: i === 3 ? 'x.x.x.x.' : 'x.x.x.x.x.x.x.o.', c: i === 0 ? 'X...............' : '', t: i === 3 ? '........1.2.3.4.' : '' });
    });
    ring(3, 2, 'Cm7', 2); SL(S.T(3, 2), 37, S.spb * 1.8, 'pick', 0.9);
    lead = lead.concat(mel(0, 'C#5:1 E5:1 G#5:2 F#5:1 E5:1 F#5:2 D#5:1 F#5:1 A5:2 G#5:1 F#5:1 G#5:1 A5:1 B5:3 G#5:1 F#5:2 E5:1 D#5:1 E5:4v r:4'));

    // ---------------- A-melo (bars 4-9): slap bass, 16th cutting guitar, keys, synth melody
    const AM = ['E', 'BD', 'Cm7', 'Gm7', 'AM7', 'B7s'];
    AM.forEach((c, i) => {
      const bar = 4 + i;
      slapBar(bar, c); cut(bar, c); keys(bar, c);
      drums(S, K, bar, { k: 'X......XX.X.....', s: i === 5 ? '....X..g.gX.XXXX' : '....X..g....X..g', h: 'xgxgxgxgxgxgxgxo', c: i === 0 ? 'X...............' : '' }, { vel: 0.85 });
    });
    lead = lead.concat(mel(4, 'r:2 B4:1 E5:1 G#5:2 F#5:1 E5:1 D#5:3 E5:1 F#5:4 r:2 C#5:1 E5:1 G#5:2 F#5:1 E5:1 D#5:3 E5:1 B4:4 C#5:2 E5:2 A5:2 G#5:1 F#5:1 E5:3 F#5:1 D#5:4v').map(n => Object.assign(n, { vel: 0.75 })));

    // ---------------- B-melo (bars 10-13): F#m7 G#m7 Amaj7 B7, half-time then building, kime hits
    ['Fm7', 'Gm7', 'AM7', 'B7'].forEach((c, i) => {
      const bar = 10 + i;
      strP(bar, c, 4, 0, { A: 0.4 });
      if (i < 2) { ring(bar, 0, c, 4); SL(S.T(bar), CH[c].b + 12, S.spb * 1.5, 'finger', 0.95); SL(S.T(bar, 2.5), CH[c].b + 12, S.spb * 1.4, 'finger', 0.85); keys(bar, c); }
      else if (i === 2) { crunch(bar, c); pickBar(bar, c); }
      else { // kime: hits on 1, 1&, 3, 3& then fill
        [[0, 1], [0.5, 1], [2, 0.5], [2.5, 1.5]].forEach(h => { ring(bar, h[0], c, h[1]); SL(S.T(bar, h[0]), CH[c].b + 12, h[1] * S.spb * 0.9, 'pick', 1); stab(bar, h[0], c, Math.min(0.5, h[1])); });
      }
      drums(S, K, bar, i < 2 ? { k: 'X.........X.....', s: '........X.......', r: 'x.x.x.x.x.x.x.x.', c: i === 0 ? 'X...............' : '' }
        : i === 2 ? { k: 'X.X.X.X.X.X.X.X.', s: '....X.......X...', h: 'x.x.x.x.x.x.x.x.' }
          : { k: 'XX......XX......', s: 'XX......XX..XXXX', c: 'XX......X.......' });
    });
    S.buf('fx', S.T(12), riser(S, 8 * S.spb, 400, 11000, { amp: 0.6 }), 0.9);
    lead = lead.concat(mel(10, 'A4:2 C#5:2 E5:2 F#5:2 B4:2 D#5:2 F#5:2 G#5:2 C#5:2 E5:2 G#5:2 A5:2 B5:4 A5:1 G#5:1 F#5:1 D#5:1').map(n => Object.assign(n, { vel: 0.85 })));

    // ---------------- chorus (bars 14-21): royal road, crunch guitars, pick bass, strings + stabs, the hook
    const chorusBars = (bar0, prog, trp) => {
      prog.forEach((cc, i) => {
        const bar = bar0 + i, half = Array.isArray(cc);
        const cs = half ? cc : [cc, cc];
        cs.forEach((c, h) => { const b0 = half ? h * 2 : 0, b1 = half ? b0 + 2 : 4; if (half || h === 0) { crunch(bar, c, b0, b1); pickBar(bar, c, b0, b1); strP(bar, c, b1 - b0, b0); stab(bar, b0, c, 0.5); } });
        if (!half) stab(bar, 2.5, cs[0], 0.5, 0.7);
        drums(S, K, bar, { k: 'X...X...X...X.X.', s: i === prog.length - 1 ? '....X...X.XXXXXX' : '....X.......X...', h: 'x.o.x.o.x.o.x.o.', c: i % 4 === 0 ? 'X...............' : '' });
      });
    };
    chorusBars(14, ['AM7', 'B7', 'Gm7', 'Cm7', 'AM7', 'B7', ['Gm7', 'Cm7'], ['Fm7', 'B7']]);
    const hook = 'C#5:1 E5:1 G#5:2 F#5:1 E5:1 F#5:2 ' + 'D#5:1 F#5:1 A5:2 G#5:1 F#5:1 G#5:1 A5:1 ' + 'B5:3 G#5:1 F#5:2 E5:1 D#5:1 ' + 'E5:4v r:1 E5:1 F#5:1 G#5:1 ';
    const ch1 = mel(14, hook + 'A5:2 G#5:1 F#5:1 E5:2 C#5:1 E5:1 ' + 'F#5:2 E5:1 D#5:1 F#5:2 A5:1 B5:1 ' + 'B5:3 G#5:1 C#6:3 B5:1 ' + 'A5:2 G#5:1 F#5:1 F#5:4v');
    lead = lead.concat(ch1); gl = gl.concat(ch1.map(n => Object.assign({}, n, { m: n.m - 12 })));

    // ---------------- key lift (bar 22): C7sus4 -> C7, break, snare roll
    ring(22, 0, 'C7s', 1.5); ring(22, 1.5, 'C7', 1); SL(S.T(22), 36, S.spb * 1.4, 'pick', 1); SL(S.T(22, 1.5), 36, S.spb, 'pick', 1);
    stab(22, 0, 'C7s', 1); stab(22, 1.5, 'C7', 0.75);
    drums(S, K, 22, { k: 'X.....X.........', c: 'X.....X.........', s: '............XXXX', t: '........1.2.3.4.' });
    S.buf('fx', S.T(22), riser(S, 4 * S.spb, 700, 13000, { amp: 0.6 }), 1);
    lead = lead.concat(mel(22, 'r:4 G4:1 A4:1 A#4:1 C5:1'));

    // ---------------- final chorus in F (bars 23-27) + ending (bar 28)
    chorusBars(23, ['BbM7', 'C7', 'Am7', 'Dm7', ['BbM7', 'C7']]);
    const ch2 = mel(23, hook + 'C#5:1 E5:1 A5:2 B5:2 D#6:2', { tr: 1 });
    lead = lead.concat(ch2); gl = gl.concat(ch2.map(n => Object.assign({}, n, { m: n.m - 12 })));
    ring(28, 0, 'F', 4); SL(S.T(28), 29, S.spb * 4, 'pick', 1); SL(S.T(28), 41, S.spb * 4, 'pick', 0.6);
    stab(28, 0, 'F', 2); strP(28, 'F', 4, 0, { R: 1.2 });
    drums(S, K, 28, { k: 'X...............', s: 'X...............', c: 'X...............' });
    S.buf('drums', S.T(28), panBuf(boom(S), 0), 0.4);
    const endN = mel(28, 'E6:8w', { tr: 1 }); lead = lead.concat(endN); gl = gl.concat(endN.map(n => Object.assign({}, n, { m: n.m - 12 })));

    S.lead('lead', lead, { det: [-7, 7], square: true, mix: [1, 0.6], cut: 5500, q: 1.0, gain: 0.2, glide: 0.018, gate: 0.9 });
    S.buf('leadG', 0, leadRender(rng(21), gl, S.len, { t60: 3.0, a: 0.1, exLP: 5200 }), 1);
    return S;
  };

  // =================================================================== registry + playback
  const LIST = [
    // loop: [first bar, end bar) of the in-game loop. The intro plays once; the loop returns on a cadence:
    //   metal  solo ends on B (V of E minor) -> riff A        pop    chorus ends -> verse
    //   jmetal blast break ends Bb - A (V of D minor) -> riff  jpop   chorus ends on B7 (V of E) -> A-melo
    // (the key-change endings of jmetal and jpop and the outros of metal and pop are left out of the loop)
    { id: 'metal', title: 'Thunderhead Charge', style: 'Heavy metal (battle)', bpm: 168, bars: 32, tail: 2.6, loop: [4, 28] },
    { id: 'pop', title: 'Skyline Promise', style: 'Modern pop (home / menu)', bpm: 120, bars: 24, tail: 1.8, loop: [4, 22] },
    { id: 'jmetal', title: 'Crimson Eclipse', style: 'J-metal (boss battle)', bpm: 190, bars: 34, tail: 2.4, loop: [4, 26] },
    { id: 'jpop', title: 'Starlit Overture', style: 'J-pop (victory / opening)', bpm: 150, bars: 29, tail: 2.2, loop: [4, 22] }
  ];
  const CACHE = {}, PENDING = {}, PROF = {};
  function render(id) {
    if (CACHE[id]) return Promise.resolve(CACHE[id]);
    if (PENDING[id]) return PENDING[id];
    const p = (async () => {
      const t0 = Date.now(); const S = SONGS[id](); PROF.build = Date.now() - t0; const b = await renderSong(S); CACHE[id] = b; delete PENDING[id]; return b;
    })();
    PENDING[id] = p; return p;
  }
  let actx = null, cur = null;
  function ctx() { if (!actx) { const A = AC(); actx = new A(); } if (actx.state === 'suspended' && actx.resume) actx.resume(); return actx; }
  async function play(id) {
    const c = ctx(); stop();
    const b = await render(id);
    const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(); cur = s;
    return s;
  }
  function stop() { if (cur) { try { cur.stop(); } catch (e) { /* already stopped */ } cur = null; } }
  LIST.forEach(x => { x.seconds = Math.round((x.bars * 240 / x.bpm + x.tail) * 10) / 10; });
  // Worker-safe: build a song's timeline and JS note buffers; returns a plain (postable) song and its transfer list
  function build(id) {
    const t0 = Date.now(), S = SONGS[id](), o = {}, tr = new Set();
    splitSparse(S);
    S.irs = irSpecs(S).map(([sec, op]) => [irKey(sec, op), irData(sec, op)]);
    PROF.build = Date.now() - t0;
    for (const k in S) if (Object.prototype.hasOwnProperty.call(S, k) && k !== 'r' && k !== 'cache' && k[0] !== '_' && typeof S[k] !== 'function') o[k] = S[k];
    for (const e of o.ev) { if (Array.isArray(e.b)) { tr.add(e.b[0].buffer); tr.add(e.b[1].buffer); } else tr.add(e.b.buffer); }
    for (const x of o.irs) { tr.add(x[1][0].buffer); tr.add(x[1][1].buffer); }
    o.buildMs = PROF.build;
    return { S: o, transfer: Array.from(tr) };
  }
  function meta(id, S) { const L = LIST.find(x => x.id === id), bar = 4 * S.spb; return { len: S.len, lufs: S.lufs, loopStart: L.loop[0] * bar, loopEnd: L.loop[1] * bar, seamXf: 0.03 }; }
  G.SBMusic = { list: LIST, render, play, stop, ctx, build, renderParts, stitchFinish, meta, SR, _songs: SONGS, _prof: PROF, _dsp: { ksString, rng, mtof, kickSyn, snareSyn, hatSyn, cymSyn, leadRender, filt } };
})(typeof globalThis !== 'undefined' ? globalThis : window);

