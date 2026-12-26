/* Skybind audio (agent E). Every sound is original and synthesised in code with the Web Audio API: no samples,
   no files, no network.

   Music: each track is a scored arrangement (sections, chords, melodies, drum patterns) rendered ONCE to an
   AudioBuffer with an OfflineAudioContext the first time it is needed (home first, then the rest in the
   background). Scheduling is chunked: the offline render suspends every 4 bars and the next 4 bars are scheduled
   then, so the main thread is never busy for long. The render runs past the loop end; the tail is folded back
   onto the start, so reverb and delay tails wrap and the loop point is seamless. Playback is one looping buffer
   per track with crossfades.

   Tracks (all original):
     home     "Skyline"   E major, 148 BPM, anime-opening J-pop, 24 bars (intro 4, verse 8, pre 4, hook 8)
     map      "Starpath"  G minor, 150 BPM, eurobeat, 24 bars (intro 4, verse 8, hook 8, bridge 4)
     battle / capricorn  "Horn of the Goat Star"  D minor, 172 BPM, symphonic metal, 32 bars
                          (intro 4, verse 8, pre 4, hook 8, solo 8). Every season but Aquarius uses it.
     battle / aquarius   "Waterbearer Drop"       F minor / Ab major, 160 BPM, future bass, 32 bars
                          (intro 4, verse 8, build 4, drop 8, drop B 8)
   Layers: dawn (32nd hats + rising synth, 8 bars, tempo-locked to the battle track), clock warn (16th hats,
   2 bars, tempo-locked), storm (rain + thunder, 20 s, free-running).

   Live graph: track buffers -> track gain -> music gain -> duck -> compressor -> master -> speakers
               sfx voices -> sfx gain ------------------------------^
   Safe in Node and before init(): every call is a silent no-op until a tap has called init(). */
(function (SB) {
  'use strict';
  const G = globalThis;
  const HAS_DOM = typeof window !== 'undefined' && typeof document !== 'undefined';
  function AC() { return G.AudioContext || G.webkitAudioContext || null; }
  function OAC() { return G.OfflineAudioContext || G.webkitOfflineAudioContext || null; }

  // ===================================================================================================
  // Small helpers
  // ===================================================================================================
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(s) { let h = 2166136261 >>> 0; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function clamp01(v, d) { v = Number(v); if (!isFinite(v)) return d; return v < 0 ? 0 : v > 1 ? 1 : v; }
  function setP(p, v) { try { if (p) p.value = v; } catch (e) { /* ignore */ } }
  function yieldUI() { return new Promise(r => setTimeout(r, 0)); }
  function disc(list) { for (const n of list) { try { n.disconnect(); } catch (e) { /* ignore */ } } }

  // ===================================================================================================
  // Music theory: notes, melodies, chords
  // ===================================================================================================
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function noteNum(s) {
    const m = /^([A-G])([#b]?)(-?\d)$/.exec(s);
    if (!m) throw new Error('audio: bad note ' + s);
    return 12 * (Number(m[3]) + 1) + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  }
  // 'E5:2 F#5:2 -:4 | ...'  (lengths in 16th notes, '-' = rest, '|' = bar line, checked)
  function parseMel(str, name) {
    const ev = []; let step = 0;
    for (const tok of str.trim().split(/\s+/)) {
      if (tok === '|') { if (step % 16) throw new Error('audio: melody ' + name + ' bar line at step ' + step); continue; }
      const k = tok.lastIndexOf(':');
      const n = tok.slice(0, k), len = Number(tok.slice(k + 1));
      if (!(len > 0)) throw new Error('audio: melody ' + name + ' bad token ' + tok);
      if (n !== '-') ev.push({ s: step, l: len, m: noteNum(n) });
      step += len;
    }
    if (step % 16) throw new Error('audio: melody ' + name + ' ends at step ' + step);
    return { ev, len: step };
  }
  const QUAL = {
    '': [0, 4, 7], m: [0, 3, 7], 5: [0, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11],
    maj9: [0, 4, 7, 11, 14], m9: [0, 3, 7, 10, 14], 6: [0, 4, 7, 9], sus4: [0, 5, 7], sus2: [0, 2, 7], add9: [0, 4, 7, 14]
  };
  function parseChord(sym) {
    const m = /^([A-G])([#b]?)(.*)$/.exec(sym);
    if (!m || !QUAL[m[3]]) throw new Error('audio: bad chord ' + sym);
    const root = (PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
    return { root, iv: QUAL[m[3]], sym };
  }
  // smallest midi note >= lo with pitch class pc
  function rootIn(pc, lo) { return lo + ((pc - lo) % 12 + 12) % 12; }
  // close voicing: every chord tone placed in [lo, lo+12), sorted (smooth voice leading for free)
  function cv(ch, lo) {
    const out = [];
    for (const i of ch.iv) { const n = rootIn((ch.root + i) % 12, lo); if (out.indexOf(n) < 0) out.push(n); }
    return out.sort((a, b) => a - b);
  }
  function chordAt(I, step) { let c = I.ch[0].c; for (const x of I.ch) if (x.s <= step) c = x.c; return c; }

  // ===================================================================================================
  // DSP made in plain JS: drum one-shots, noise, impulse response, shaper curves (cached per sample rate)
  // ===================================================================================================
  function onePoleK(fc, sr) { return 1 - Math.exp(-2 * Math.PI * fc / sr); }
  function mkBuf(c, frames, chans, fill) {
    const b = c.createBuffer(chans, Math.max(1, frames), c.sampleRate);
    for (let k = 0; k < chans; k++) fill(b.getChannelData(k), k);
    return b;
  }
  function normalise(d, peak) {
    let p = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > p) p = a; }
    if (p > 0) { const g = peak / p; for (let i = 0; i < d.length; i++) d[i] *= g; }
  }
  function fadeEnd(d, sr) { const n = Math.min(d.length, Math.floor(sr * 0.006)); for (let i = 0; i < n; i++) d[d.length - 1 - i] *= i / n; }

  function kickData(d, sr, o, r) {
    let ph = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      const f = o.f1 + (o.f0 - o.f1) * Math.exp(-t / o.pd);
      ph += 2 * Math.PI * f / sr;
      let v = Math.sin(ph) * Math.exp(-t / o.ad);
      if (t < 0.005) v += (r() * 2 - 1) * o.click * (1 - t / 0.005);
      if (o.tick) v += Math.sin(2 * Math.PI * 3200 * t) * o.tick * Math.exp(-t / 0.004);
      d[i] = Math.tanh(v * o.drive);
    }
    normalise(d, 1); fadeEnd(d, sr);
  }
  function snareData(d, sr, o, r) {
    const kh = onePoleK(o.hp, sr), kl = onePoleK(o.lp, sr);
    let l1 = 0, l2 = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, w = r() * 2 - 1;
      l1 += kh * (w - l1); const hp = w - l1; l2 += kl * (hp - l2);
      const body = (Math.sin(2 * Math.PI * o.f * t) * 0.8 + Math.sin(2 * Math.PI * o.f * 1.75 * t) * 0.4) * Math.exp(-t / o.td);
      d[i] = Math.tanh(1.5 * (body * o.tone + l2 * Math.exp(-t / o.nd) * o.noise + (t < 0.002 ? w * 0.6 : 0)));
    }
    normalise(d, 1); fadeEnd(d, sr);
  }
  function clapData(d, sr, r) {
    const kh = onePoleK(900, sr), kl = onePoleK(3200, sr);
    let l1 = 0, l2 = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, w = r() * 2 - 1;
      l1 += kh * (w - l1); const hp = w - l1; l2 += kl * (hp - l2);
      let e = 0;
      for (const o of [0, 0.011, 0.023]) if (t >= o) e = Math.max(e, Math.exp(-(t - o) / 0.006));
      if (t >= 0.03) e = Math.max(e, 0.8 * Math.exp(-(t - 0.03) / 0.13));
      d[i] = l2 * e;
    }
    normalise(d, 1); fadeEnd(d, sr);
  }
  const HAT_F = [263, 400, 531, 588, 789, 1066];
  function hatData(d, sr, o, r) {
    const k1 = onePoleK(o.hp, sr), k2 = onePoleK(o.hp * 1.3, sr);
    let l1 = 0, l2 = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      let m = 0; for (const f of HAT_F) m += (Math.sin(2 * Math.PI * f * o.ratio * t) > 0 ? 1 : -1);
      const x = m / 6 * 0.6 + (r() * 2 - 1) * 0.8;
      l1 += k1 * (x - l1); const h1 = x - l1; l2 += k2 * (h1 - l2); const h2 = h1 - l2;
      d[i] = h2 * Math.exp(-t / o.dec) * (t < 0.001 ? t / 0.001 : 1);
    }
    normalise(d, 1); fadeEnd(d, sr);
  }
  function tomData(d, sr, o, r) {
    let ph = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, f = o.f1 + (o.f0 - o.f1) * Math.exp(-t / 0.05);
      ph += 2 * Math.PI * f / sr;
      d[i] = Math.tanh(1.4 * (Math.sin(ph) * Math.exp(-t / o.dec) + (t < 0.004 ? (r() * 2 - 1) * 0.5 : 0)));
    }
    normalise(d, 1); fadeEnd(d, sr);
  }
  function boomData(d, sr, r) {
    let ph = 0, l = 0; const k = onePoleK(220, sr);
    for (let i = 0; i < d.length; i++) {
      const t = i / sr, f = 46 + 70 * Math.exp(-t / 0.08);
      ph += 2 * Math.PI * f / sr; const w = r() * 2 - 1; l += k * (w - l);
      d[i] = Math.tanh(1.6 * (Math.sin(ph) * Math.exp(-t / 0.7) + l * 2.5 * Math.exp(-t / 0.25)));
    }
    normalise(d, 1); fadeEnd(d, sr);
  }

  const KITS = {};
  const KIT_SPEC = {
    kick: [0.42, 1, (d, sr, r) => kickData(d, sr, { f0: 170, f1: 48, pd: 0.032, ad: 0.2, click: 0.7, tick: 0.25, drive: 1.8 }, r)],
    kickM: [0.2, 1, (d, sr, r) => kickData(d, sr, { f0: 240, f1: 56, pd: 0.013, ad: 0.075, click: 1.0, tick: 0.7, drive: 2.2 }, r)],
    kick8: [0.75, 1, (d, sr, r) => kickData(d, sr, { f0: 150, f1: 43, pd: 0.045, ad: 0.36, click: 0.6, tick: 0.2, drive: 1.6 }, r)],
    snare: [0.32, 1, (d, sr, r) => snareData(d, sr, { f: 190, td: 0.07, tone: 0.9, hp: 1100, lp: 7000, nd: 0.15, noise: 1.0 }, r)],
    snareM: [0.36, 1, (d, sr, r) => snareData(d, sr, { f: 210, td: 0.06, tone: 1.0, hp: 900, lp: 8000, nd: 0.17, noise: 1.2 }, r)],
    clap: [0.3, 1, (d, sr, r) => clapData(d, sr, r)],
    hat: [0.07, 1, (d, sr, r) => hatData(d, sr, { hp: 6500, ratio: 1.0, dec: 0.022 }, r)],
    hatO: [0.32, 1, (d, sr, r) => hatData(d, sr, { hp: 6000, ratio: 1.0, dec: 0.12 }, r)],
    crash: [2.0, 1, (d, sr, r) => hatData(d, sr, { hp: 3500, ratio: 0.73, dec: 0.75 }, r)],
    tom: [0.45, 1, (d, sr, r) => tomData(d, sr, { f0: 210, f1: 120, dec: 0.22 }, r)],
    boom: [1.5, 1, (d, sr, r) => boomData(d, sr, r)],
    noise: [2.0, 1, (d, sr, r) => { for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1; }],
    verb: [1.6, 2, (d, sr, r, ch) => {
      let y = 0;
      for (let i = 0; i < d.length; i++) {
        const p = i / d.length, a = 0.9 - 0.75 * p;
        y += a * ((r() * 2 - 1) - y);
        d[i] = y * Math.pow(1 - p, 2.6) * (i < sr * 0.008 ? i / (sr * 0.008) : 1);
      }
    }]
  };
  // every entry is made on first use (each takes a few ms); kitWarm() makes them all with a yield between each
  function kit(c) {
    const sr = c.sampleRate;
    if (KITS[sr]) return KITS[sr];
    const K = {};
    for (const name in KIT_SPEC) {
      Object.defineProperty(K, name, {
        enumerable: true, configurable: true,
        get() {
          const [len, ch, fill] = KIT_SPEC[name], r = rng(hashStr(name) ^ 9001);
          const b = mkBuf(c, Math.floor(len * sr), ch, (d, k) => fill(d, sr, r, k));
          Object.defineProperty(K, name, { value: b, enumerable: true });
          return b;
        }
      });
    }
    KITS[sr] = K;
    return K;
  }
  async function kitWarm(c) { const K = kit(c); for (const name in KIT_SPEC) { void K[name]; await yieldUI(); } }
  let SOFT = null, DIST = null;
  function softCurve() { // y = tanh(2x): with a 0.5 pre-gain this is tanh(input), a gentle limiter
    if (SOFT) return SOFT;
    const n = 2048; SOFT = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; SOFT[i] = Math.tanh(2 * x); }
    return SOFT;
  }
  function distCurve() {
    if (DIST) return DIST;
    const n = 2048; DIST = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; DIST[i] = Math.tanh(7 * x) / Math.tanh(7); }
    return DIST;
  }

  // Ensemble wavetables: several detuned band-limited saws pre-mixed into a 2 s looping buffer (every partial is a
  // multiple of 0.5 Hz, so the loop is exact). One looping buffer source then plays a whole supersaw voice at any pitch
  // via playbackRate, about 5x cheaper than separate oscillators. Tables exist per octave (base 55 * 2^k Hz).
  const ENS_SPEC = {
    pad: { ch: [[-24, -9, 5, 17], [-17, -5, 9, 24]], max: 2 },     // wide stereo supersaw
    choir: { ch: [[-12, 3, 14], [-14, -3, 12]], max: 2 },          // softer ensemble for the choir
    power: { ch: [[-8, 8]], max: 5.2 },                            // mono double-saw for the guitars
    stab: { ch: [[-9, 0, 9]], max: 4 }                              // mono triple-saw for chord stabs
  };
  const ENS = {}, CYC = {};
  function sawCycle(H) {
    if (CYC[H]) return CYC[H];
    const N = 4096, d = new Float32Array(N + 1);
    for (let h = 1; h <= H; h++) {
      const a = (2 / Math.PI) / h * (H > 8 ? Math.sin(Math.PI * h / (H + 1)) / (Math.PI * h / (H + 1)) : 1); // sigma-smoothed
      for (let k = 0; k < N; k++) d[k] += a * Math.sin(2 * Math.PI * h * k / N);
    }
    d[N] = d[0]; CYC[H] = d; return d;
  }
  function ensBase(f) { const k = Math.max(0, Math.min(6, Math.floor(Math.log2(f / 55)))); return 55 * Math.pow(2, k); }
  function ensTable(c, name, base) {
    const sr = c.sampleRate, key = sr + '|' + name + '|' + base;
    if (ENS[key]) return ENS[key];
    const sp = ENS_SPEC[name], N = 4096, LEN = 2 * sr;
    const H = Math.max(1, Math.min(200, Math.floor(sr * 0.45 / (base * sp.max))));
    const cyc = sawCycle(H), r = rng(hashStr(key));
    const b = c.createBuffer(sp.ch.length, LEN, sr);
    sp.ch.forEach((cents, ch) => {
      const d = b.getChannelData(ch), g = 1 / Math.sqrt(cents.length) * 0.8;
      for (const ct of cents) {
        const f = Math.round(base * Math.pow(2, ct / 1200) * 2) / 2, inc = f * N / sr;
        let ph = r() * N;
        for (let i = 0; i < LEN; i++) {
          const k = ph | 0, fr = ph - k;
          d[i] += g * (cyc[k] + (cyc[k + 1] - cyc[k]) * fr);
          ph += inc; if (ph >= N) ph -= N;
        }
      }
    });
    ENS[key] = b; return b;
  }
  async function ensWarm(c, list) { for (const [name, base] of list || []) { ensTable(c, name, base); await yieldUI(); } }
  // a looping ensemble voice at midi note m, started at t
  function ensVoice(c, name, m, t, fixedBase) {
    const f = mtof(m), base = fixedBase || ensBase(f), s = c.createBufferSource();
    s.buffer = ensTable(c, name, base); s.loop = true; s.playbackRate.value = f / base;
    s.start(t, (hashStr(name + m) % 1000) / 1000);
    return s;
  }

  // ===================================================================================================
  // Offline render rig and instruments
  // ===================================================================================================
  function gainN(c, v) { const g = c.createGain(); g.gain.value = v; return g; }
  function filt(c, type, f, q) { const b = c.createBiquadFilter(); b.type = type; setP(b.frequency, f); setP(b.Q, q == null ? 0.7 : q); return b; }
  function panTo(c, node, p, dest) {
    if (p && c.createStereoPanner) { const s = c.createStereoPanner(); s.pan.value = p; node.connect(s); s.connect(dest); return s; }
    node.connect(dest); return node;
  }
  // a mixer channel: returns its input gain; output goes to the mix with pan, reverb and delay sends
  function chan(R, vol, pan, rv, dl) {
    const c = R.c, g = gainN(c, vol);
    const out = panTo(c, g, pan, R.mix);
    if (rv && R.verbIn) { const s = gainN(c, rv); out.connect(s); s.connect(R.verbIn); }
    if (dl && R.dlyIn) { const s = gainN(c, dl); out.connect(s); s.connect(R.dlyIn); }
    return g;
  }
  function makeRig(c, def, dur) {
    const R = { c, def, bpm: def.bpm, barSec: 240 / def.bpm, s16: 15 / def.bpm, beat: 60 / def.bpm, end: dur, sr: c.sampleRate, info: def.info };
    R.T = (b, s) => (b * 16 + (s || 0)) * R.s16;
    R.rnd = rng(hashStr(def.id));
    R.kit = kit(c);
    R.off = G.__SB_AUDIO_OFF || {};
    // master: high-pass 32 Hz, low shelf -4 dB under ~100 Hz (phone speakers cannot play it, and it would eat the
    // loudness budget), then a tanh soft clip
    const pre = gainN(c, 0.5 * (def.gain || 0.6)), hp = filt(c, 'highpass', 32, 0.7), ls = filt(c, 'lowshelf', 100, 0.7);
    setP(ls.gain, -4);
    const clip = c.createWaveShaper(); clip.curve = softCurve();
    pre.connect(hp); hp.connect(ls); ls.connect(clip); clip.connect(c.destination);
    R.mix = pre;
    if (def.verb !== 0 && !R.off.verb) {
      const conv = c.createConvolver(); conv.buffer = R.kit.verb;
      R.verbIn = gainN(c, 1); const ret = gainN(c, def.verb || 0.5);
      const hp = filt(c, 'highpass', 220, 0.7);
      R.verbIn.connect(hp); hp.connect(conv); conv.connect(ret); ret.connect(pre);
    }
    if (def.delay !== 0 && !R.off.delay) {
      // ping-pong echo, dotted 8th, as five feed-forward taps (no feedback cycle: a delay inside a cycle can land a
      // render quantum early or late depending on graph changes, which made renders differ run to run)
      const t = R.beat * 0.75;
      R.dlyIn = gainN(c, 1);
      const lp = filt(c, 'lowpass', 3800, 0.5); R.dlyIn.connect(lp);
      for (let k = 1; k <= 5; k++) {
        const d = c.createDelay(Math.max(1, t * 5 + 0.1)); setP(d.delayTime, t * k);
        const g = gainN(c, 0.6 * Math.pow(0.38, k - 1));
        lp.connect(d); d.connect(g); panTo(c, g, k % 2 ? -0.7 : 0.7, pre);
      }
    }
    return R;
  }
  // drum hit: velocity is baked into a cached, scaled copy of the buffer (one node per hit, no gain node)
  const SCALED = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function scaled(c, buf, vel) {
    const q = Math.max(1, Math.min(40, Math.round(vel * 20)));
    if (q === 20 || !SCALED) return buf;
    let m = SCALED.get(buf); if (!m) { m = {}; SCALED.set(buf, m); }
    if (!m[q]) {
      const g = q / 20, b = c.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
      for (let ch = 0; ch < buf.numberOfChannels; ch++) { const src = buf.getChannelData(ch), d = b.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = src[i] * g; }
      m[q] = b;
    }
    return m[q];
  }
  function hit(R, buf, t, vel, dest, rate) {
    if (vel <= 0 || R.off.drums) return;
    const c = R.c, s = c.createBufferSource(); s.buffer = scaled(c, buf, vel);
    if (rate && rate !== 1) setP(s.playbackRate, rate);
    s.connect(dest); s.start(t);
  }
  // envelope helpers: every per-note automation ends in a plain setValueAtTime, so the parameter goes back to
  // constant (cheap, k-rate) between notes; cancel() drops the previous note's terminal value first.
  function cancel(p, t) { try { p.cancelScheduledValues(t); } catch (e) { /* ignore */ } }
  function adsr(p, t, dur, peak, A, D, S, Rl) {
    cancel(p, t);
    p.setTargetAtTime(peak, t, A / 3 + 1e-4);
    p.setTargetAtTime(peak * S, t + Math.min(A, dur * 0.5), D / 3 + 1e-4);
    p.setTargetAtTime(0, t + dur, Rl / 3 + 1e-4);
    p.setValueAtTime(0, t + dur + Rl * 3);
  }
  function fenv(p, t, peak, base, dec) {
    cancel(p, t);
    p.setTargetAtTime(peak, t, 0.0015);
    p.setTargetAtTime(base, t + 0.005, dec / 3);
    p.setValueAtTime(base, t + 0.005 + dec * 1.5);
  }
  const VEL = { X: 1.15, x: 1, o: 0.62, g: 0.32 };
  // pattern string over one bar (16 = 16ths, 32 = 32nds, 12 = 8th triplets ...)
  function pat(R, b, str, fn) {
    const n = str.length, st = 16 / n;
    for (let i = 0; i < n; i++) { const v = VEL[str[i]]; if (v) fn(R.T(b, i * st), v, i); }
  }
  // a crescendo roll from step a to step e (in 16ths), div hits per 16th
  function roll(R, b, a, e, buf, dest, v0, v1, div) {
    div = div || 1; const n = (e - a) * div;
    for (let i = 0; i < n; i++) hit(R, buf, R.T(b, a + i / div), v0 + (v1 - v0) * i / Math.max(1, n - 1), dest);
  }
  function noiseSweep(R, dest, t, dur, f0, f1, g0, g1, q, type) {
    const c = R.c, s = c.createBufferSource(); s.buffer = R.kit.noise; s.loop = true;
    const f = filt(c, type || 'bandpass', f0, q || 1);
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = gainN(c, 0);
    g.gain.setValueAtTime(Math.max(g0, 0.0001), t); g.gain.linearRampToValueAtTime(g1, t + dur * 0.97); g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, (R.rnd() * 1.5)); s.stop(t + dur + 0.02);
  }
  function rise(R, dest, t, dur, m0, m1, lvl) {
    const c = R.c, g = gainN(c, 0), f = filt(c, 'lowpass', 300, 2);
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(7000, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lvl, t + dur * 0.96); g.gain.linearRampToValueAtTime(0, t + dur);
    f.connect(g); g.connect(dest);
    for (const d of [-14, 0, 14]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; setP(o.detune, d);
      o.frequency.setValueAtTime(mtof(m0), t); o.frequency.exponentialRampToValueAtTime(mtof(m1), t + dur);
      o.connect(f); o.start(t); o.stop(t + dur + 0.02);
    }
  }

  // Monophonic synth. Oscillators live per phrase: a gap of more than ~half a second ends the phrase and the next
  // note starts a fresh set, so silent stretches cost nothing. Notes are automation only (cheap, legato inside a phrase).
  // o: {waves:[[type, cents, level, octave]], cut, q, fenv, fdec, ftype, a, d, s, r, vib:[rate, cents, delay], dest}
  function Mono(R, o) {
    const c = R.c, A = o.a || 0.004, D = o.d || 0.2, S = o.s == null ? 0.7 : o.s, Rl = o.r || 0.05, nyq = R.sr * 0.45;
    const GAP = Math.max(0.5, R.beat * 1.5);
    let cur = null, lastF = 0;
    function open(t) {
      const set = { oscs: [], until: t, nodes: [] };
      set.amp = gainN(c, 0); set.amp.connect(o.dest);
      let head = set.amp;
      if (o.cut) { set.F = filt(c, o.ftype || 'lowpass', o.cut, o.q); set.F.connect(set.amp); head = set.F; }
      if (o.vib) {
        set.lfo = c.createOscillator(); set.lfo.frequency.value = o.vib[0]; set.vibG = gainN(c, 0);
        set.lfo.connect(set.vibG); set.lfo.start(t);
      }
      for (const w of o.waves) {
        const osc = c.createOscillator(); osc.type = w[0];
        setP(osc.detune, (w[1] || 0) + 1200 * (w[3] || 0)); osc.frequency.value = 220;
        let n = osc; if (w[2] != null && w[2] !== 1) { n = gainN(c, w[2]); osc.connect(n); }
        n.connect(head);
        if (set.vibG && set.oscs.length < 2) set.vibG.connect(osc.detune);
        osc.start(t); set.oscs.push(osc);
      }
      return set;
    }
    function close(set) {
      const tEnd = Math.min(R.end, set.until + 0.02);
      for (const osc of set.oscs) osc.stop(tEnd);
      if (set.lfo) set.lfo.stop(tEnd);
    }
    const self = {
      note(t, m, dur, vel, glide) {
        if (R.off.mono) return;
        vel = vel == null ? 1 : vel;
        if (!cur || t > cur.until + GAP) { if (cur) close(cur); cur = open(t); lastF = 0; }
        const f = mtof(m);
        for (const osc of cur.oscs) {
          const fp = osc.frequency; cancel(fp, t);
          if (glide && lastF) { fp.setValueAtTime(lastF, t); fp.exponentialRampToValueAtTime(f, t + glide * 3); }
          else fp.setValueAtTime(f, t);
        }
        lastF = f;
        adsr(cur.amp.gain, t, dur, vel, A, D, S, Rl);
        if (cur.F && o.fenv) fenv(cur.F.frequency, t, Math.min(nyq, o.cut + o.fenv * vel), o.cut, o.fdec || 0.15);
        if (cur.vibG) {
          const g = cur.vibG.gain; cancel(g, t); g.setTargetAtTime(0, t, 0.01);
          if (dur > o.vib[2]) g.setTargetAtTime(o.vib[1], t + o.vib[2], 0.08);
        }
        cur.until = Math.max(cur.until, t + dur + Rl * 3);
      },
      finish() { if (cur) close(cur); cur = null; }
    };
    (R.monos = R.monos || []).push(self);
    return self;
  }
  // Chord stab synth: n persistent ensemble voices with a shared filter and amp, alive per phrase (a long gap closes
  // the set and the next hit opens a new one, so nothing runs between phrases). Every hit is automation only.
  // o: {lo (lowest voicing note), n, cut, q, fenv, fdec, a, d, s, r, dest}
  function Chordy(R, o) {
    if (R.off.chordy) return { hit() {} };
    const c = R.c, A = o.a || 0.003, D = o.d || 0.2, S = o.s == null ? 0.3 : o.s, Rl = o.r || 0.06, nyq = R.sr * 0.45;
    const n = o.n || 4, base = ensBase(mtof(o.lo || 60)), GAP = Math.max(0.6, R.beat * 2);
    let cur = null;
    function open(t) {
      const set = { until: t, srcs: [] };
      set.amp = gainN(c, 0); set.F = filt(c, 'lowpass', o.cut, o.q); set.F.connect(set.amp); set.amp.connect(o.dest);
      for (let v = 0; v < n; v++) { const sv = ensVoice(c, 'stab', o.lo || 60, t, base); sv.connect(set.F); set.srcs.push(sv); }
      return set;
    }
    function close(set) { const e = Math.min(R.end, set.until + 0.02); for (const sv of set.srcs) sv.stop(e); }
    const self = {
      hit(t, ms, dur, vel) {
        vel = vel == null ? 1 : vel;
        if (!cur || t > cur.until + GAP) { if (cur) close(cur); cur = open(t); }
        for (let v = 0; v < n; v++) {
          const m = ms[v % ms.length] + 12 * Math.floor(v / ms.length), pr = cur.srcs[v].playbackRate;
          cancel(pr, t); pr.setValueAtTime(mtof(m) / base, t);
        }
        adsr(cur.amp.gain, t, dur, vel * 0.7, A, D, S, Rl);
        if (o.fenv) fenv(cur.F.frequency, t, Math.min(nyq, o.cut + o.fenv * vel), o.cut, o.fdec || 0.15);
        cur.until = Math.max(cur.until, t + dur + Rl * 3);
      },
      finish() { if (cur) close(cur); cur = null; }
    };
    (R.monos = R.monos || []).push(self);
    return self;
  }
  // Distorted power-chord guitar: 3 voices (root, fifth, octave) x 2 saws -> palm-mute filter -> shaper -> cab -> gate
  function Guitar(R, o) {
    if (R.off.guitar) return { hit() {} };
    const c = R.c;
    const sum = gainN(c, 0.55), mute = filt(c, 'lowpass', 5000, 1.1), sh = c.createWaveShaper();
    sh.curve = distCurve();
    const hp = filt(c, 'highpass', 85, 0.7), pk = filt(c, 'peaking', 700, 1.2), lp = filt(c, 'lowpass', 5200, 0.9), gate = gainN(c, 0);
    setP(pk.gain, -3);
    sum.connect(mute); mute.connect(sh); sh.connect(hp); hp.connect(pk); pk.connect(lp); lp.connect(gate); gate.connect(o.dest);
    const vs = [];
    for (const iv of [0, 7, 12]) {
      const s = ensVoice(c, 'power', 45 + iv, 0, 55); setP(s.detune, o.det || 0);
      s.connect(sum); s.stop(R.end); vs.push([s, iv]);
    }
    return {
      hit(t, root, dur, kind, vel) {
        vel = vel == null ? 1 : vel;
        for (const [s, iv] of vs) { cancel(s.playbackRate, t); s.playbackRate.setValueAtTime(mtof(root + iv) / 55, t); }
        if (kind === 'mute') {
          fenv(mute.frequency, t, 2200, 420, 0.075);
          adsr(gate.gain, t, dur * 0.85, 0.85 * vel, 0.0045, 0.05, 0.9, 0.03);
        } else {
          fenv(mute.frequency, t, 6500, 3800, 0.6);
          adsr(gate.gain, t, dur, vel, 0.0045, 0.45, 0.75, 0.075);
        }
      }
    };
  }
  // Polyphonic pad: one looping ensemble-wavetable voice per chord note. o: {ens, a, r, lvl, cut, q, bend (cents)}
  function pad(R, dest, t, dur, ms, o) {
    if (R.off.pad) return;
    const c = R.c, g = gainN(c, 0), lvl = o.lvl || 0.1, a = o.a || 0.05, r = o.r || 0.2, hold = Math.max(a, dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lvl, t + a);
    g.gain.setValueAtTime(lvl, t + hold); g.gain.linearRampToValueAtTime(0, t + hold + r);
    let head = g;
    if (o.cut) { head = filt(c, 'lowpass', o.cut, o.q || 0.7); head.connect(g); }
    g.connect(dest);
    for (const m of ms) {
      const s = ensVoice(c, o.ens || 'pad', m, t);
      if (o.bend) { const pr = s.playbackRate, v = pr.value; pr.setValueAtTime(v * Math.pow(2, -o.bend / 1200), t); pr.linearRampToValueAtTime(v, t + 0.09); }
      s.connect(head); s.stop(t + hold + r + 0.03);
    }
  }
  const VOWEL = { a: [800, 1150, 2900], e: [400, 1700, 2700], i: [300, 2200, 3000], o: [480, 820, 2800], u: [340, 700, 2500] };
  // Formant bank (choir and vocal chops): in -> 3 band-passes in parallel -> out
  function Formant(R, dest, vowel, body) {
    const c = R.c, input = gainN(c, 1), fs = [];
    const lv = [1, 0.55, 0.25], qs = [7, 9, 11], v = VOWEL[vowel || 'a'];
    for (let i = 0; i < 3; i++) {
      const f = filt(c, 'bandpass', v[i], qs[i]); const g = gainN(c, lv[i] * 2.2);
      input.connect(f); f.connect(g); g.connect(dest); fs.push(f);
    }
    if (body) { const lp = filt(c, 'lowpass', 900, 0.7), g = gainN(c, body); input.connect(lp); lp.connect(g); g.connect(dest); }
    return {
      in: input,
      vowel(t, name, glide) {
        const v2 = VOWEL[name] || VOWEL.a, gl = glide || 0.01;
        for (let i = 0; i < 3; i++) { const p = fs[i].frequency; cancel(p, t); p.setTargetAtTime(v2[i], t, gl); p.setValueAtTime(v2[i], t + gl * 5); }
      }
    };
  }

  // play the melody of the current section in bar b on a Mono synth
  function playMel(R, inst, melKey, b, o) {
    o = o || {};
    const I = R.info[b], m = R.def.melP[melKey || I.sec]; if (!m) return;
    const lo = I.i * 16, hi = lo + 16, t0 = R.T(I.start, 0);
    for (let k = 0; k < m.ev.length; k++) {
      const e = m.ev[k];
      if (e.s < lo || e.s >= hi) continue;
      const v = o.vel || 1;
      if (o.before) o.before(t0 + e.s * R.s16, e, k);
      inst.note(t0 + e.s * R.s16, e.m + (o.tr || 0), e.l * R.s16 * (o.leg || 0.92), v, o.glide);
    }
  }

  // ===================================================================================================
  // Track definitions
  // ===================================================================================================
  function track(def) {
    def.info = []; def.bars = 0;
    for (const [name, n, chords] of def.sections) {
      const cs = chords.trim().split(/\s+/);
      if (cs.length !== n) throw new Error('audio: ' + def.id + ' ' + name + ' needs ' + n + ' chords');
      for (let i = 0; i < n; i++) {
        const parts = cs[i].split(',');
        def.info.push({ sec: name, i, n, start: def.bars, ch: parts.map((p, k) => ({ s: k * 16 / parts.length, c: parseChord(p) })) });
      }
      def.bars += n;
    }
    def.melP = {};
    for (const k in (def.mel || {})) def.melP[k] = parseMel(def.mel[k], def.id + '.' + k);
    return def;
  }

  // ---------------------------------------------------------------- home: Skyline (E major, 148)
  const HOME = track({
    id: 'home', title: 'Skyline', key: 'E major', bpm: 148, gain: 0.62, normGain: 0.977, tables: [['pad', 220], ['pad', 440], ['stab', 220]],
    sections: [['intro', 4, 'A B G#m C#m'], ['verse', 8, 'E B C#m A E B A B'], ['pre', 4, 'F#m G#m A B'], ['hook', 8, 'A B G#m C#m F#m B E E']],
    mel: {
      intro: 'E5:2 C#5:2 B4:2 C#5:2 E5:4 F#5:4 | D#5:2 B4:2 F#4:2 B4:2 D#5:4 E5:2 F#5:2 | G#5:3 F#5:3 D#5:2 B4:4 G#4:4 | C#5:4 B4:4 G#4:4 E4:4',
      verse: 'G#4:2 G#4:2 B4:2 G#4:2 F#4:2 E4:2 -:4 | F#4:2 F#4:2 G#4:2 B4:4 -:2 D#5:2 B4:2 | C#5:2 C#5:2 E5:2 D#5:2 C#5:2 B4:2 -:4 | A4:3 B4:3 C#5:2 B4:6 -:2 | ' +
        'G#4:2 B4:2 E5:2 D#5:2 E5:2 F#5:2 -:4 | D#5:2 F#5:2 D#5:2 B4:4 -:2 B4:2 C#5:2 | C#5:3 B4:3 A4:2 C#5:2 E5:2 F#5:4 | F#5:8 D#5:4 -:4',
      pre: 'A4:4 C#5:4 F#5:4 E5:4 | B4:4 D#5:4 G#5:4 F#5:4 | C#5:4 E5:4 A5:4 G#5:4 | B5:4 A5:2 G#5:2 F#5:2 D#5:2 B4:2 D#5:2',
      hook: 'E5:2 F#5:2 G#5:3 F#5:3 E5:2 C#5:4 | D#5:2 E5:2 F#5:3 B5:5 -:2 B5:2 | B5:3 A5:3 G#5:2 A5:2 B5:2 D#6:4 | C#6:6 B5:2 G#5:4 E5:4 | ' +
        'C#5:2 E5:2 F#5:3 E5:3 F#5:2 A5:4 | G#5:2 A5:2 B5:3 C#6:3 D#6:2 F#6:4 | E6:8 D#6:2 B5:2 C#6:4 | B5:10 G#5:2 A5:2 B5:2'
    },
    init(R) {
      R.kk = chan(R, 0.72, 0, 0.02); R.sn = chan(R, 0.55, 0, 0.2); R.hh = chan(R, 0.27, 0.25, 0.04); R.oh = chan(R, 0.2, -0.25, 0.08);
      R.cr = chan(R, 0.2, 0, 0.12); R.fx = chan(R, 0.16, 0, 0.4);
      R.bass = Mono(R, { waves: [['sawtooth', 0, 0.55], ['square', 0, 0.4, -1]], cut: 380, q: 3, fenv: 2600, fdec: 0.12, a: 0.003, d: 0.14, s: 0.55, r: 0.04, dest: chan(R, 0.34, 0) });
      R.padD = chan(R, 0.6, 0, 0.35, 0);
      R.stab = Chordy(R, { lo: 64, cut: 900, q: 1, fenv: 4200, fdec: 0.09, a: 0.002, d: 0.14, s: 0.12, r: 0.05, dest: chan(R, 0.26, -0.2, 0.2, 0.1) });
      R.arp = Mono(R, { waves: [['square', 0, 0.6], ['triangle', 0, 0.5, 1]], cut: 2400, q: 2, fenv: 5200, fdec: 0.06, a: 0.002, d: 0.09, s: 0, r: 0.03, dest: chan(R, 0.15, 0.35, 0.15, 0.3) });
      R.lead = Mono(R, { waves: [['sawtooth', -9, 0.45], ['sawtooth', 9, 0.45], ['square', 0, 0.28, 1]], cut: 3000, q: 1.5, fenv: 3800, fdec: 0.25, a: 0.006, d: 0.3, s: 0.82, r: 0.08, vib: [5.8, 18, 0.2], dest: chan(R, 0.36, 0, 0.22, 0.16) });
      R.soft = Mono(R, { waves: [['triangle', 0, 0.8], ['square', 0, 0.25], ['sine', 0, 0.3, 1]], cut: 2400, q: 1, fenv: 2600, fdec: 0.2, a: 0.008, d: 0.25, s: 0.78, r: 0.08, dest: chan(R, 0.4, 0, 0.25, 0.2) });
    },
    bar(R, b) {
      const I = R.info[b], s = I.sec, i = I.i, ch = chordAt(I, 0), k = R.kit, t0 = R.T(b, 0);
      const kick = (t, v) => hit(R, k.kick, t, v, R.kk), clap = (t, v) => { hit(R, k.clap, t, v, R.sn); hit(R, k.snare, t, v * 0.6, R.sn); };
      const hat = (t, v) => hit(R, k.hat, t, v * (0.85 + 0.3 * R.rnd()), R.hh), oh = (t, v) => hit(R, k.hatO, t, v, R.oh);
      // drums
      if (s === 'intro') {
        if (i === 0) hit(R, k.crash, t0, 0.8, R.cr);
        pat(R, b, i < 2 ? 'x.......x.....x.' : 'x...x...x...x...', kick);
        pat(R, b, 'x.x.x.x.x.x.x.x.', hat);
        if (i >= 2) { pat(R, b, '....x.......x...', clap); pat(R, b, '..o...o...o...o.', oh); }
        if (i === 3) { roll(R, b, 8, 16, k.snare, R.sn, 0.25, 0.95); noiseSweep(R, R.fx, t0, R.barSec, 700, 9000, 0.02, 0.6, 1.2); }
      } else {
        pat(R, b, 'x...x...x...x...', kick);
        if (s !== 'pre' || i < 2) pat(R, b, '....x.......x...', clap);
        if (s === 'verse') { pat(R, b, 'x.x.x.x.x.x.x.x.', hat); pat(R, b, '..o...o...o...o.', oh); }
        else { pat(R, b, 'xgxgxgxgxgxgxgxg', hat); pat(R, b, '..o...o...o...o.', oh); }
        if ((s === 'hook' && (i === 0 || i === 4)) || i === 0) hit(R, k.crash, t0, s === 'hook' ? 0.95 : 0.7, R.cr);
        if (s === 'verse' && (i === 3 || i === 7)) pat(R, b, '..........x.x.xx', (t, v) => hit(R, k.snare, t, v * 0.7, R.sn));
        if (s === 'pre' && i === 2) pat(R, b, 'x.x.x.x.x.x.x.x.', (t, v) => hit(R, k.snare, t, v * 0.6, R.sn));
        if (s === 'pre' && i === 3) { roll(R, b, 0, 16, k.snare, R.sn, 0.35, 1.0); noiseSweep(R, R.fx, t0, R.barSec, 600, 10000, 0.02, 0.7, 1.2); }
        if (s === 'hook' && i === 7) pat(R, b, '............xxxx', (t, v) => hit(R, k.snare, t, v * 0.8, R.sn));
      }
      // bass: octave 8ths (long notes in the first intro bars)
      const r = rootIn(ch.root, 36);
      if (s === 'intro' && i < 2) R.bass.note(t0, r, R.barSec * 0.96, 0.85);
      else if (s === 'pre') { for (let e = 0; e < 8; e++) R.bass.note(R.T(b, e * 2), r + (e === 7 ? 12 : 0), R.s16 * 1.7, 1); }
      else for (let e = 0; e < 8; e++) R.bass.note(R.T(b, e * 2), r + (e % 2 ? 12 : 0), R.s16 * 1.6, e % 2 ? 0.8 : 1);
      // pad
      const hook = s === 'hook';
      pad(R, R.padD, t0, R.barSec, cv(ch, 59), { cut: hook ? 3200 : 2000, a: 0.04, r: 0.25, lvl: hook ? 0.07 : 0.055 });
      // stabs
      const stabP = s === 'verse' ? '..x...x...x...x.' : s === 'pre' ? 'x...x...x...x...' : hook ? 'x..x..x...x..x..' : (i >= 2 ? '..x...x...x...x.' : '');
      const sv = cv(ch, 64);
      if (stabP) pat(R, b, stabP, (t, v) => R.stab.hit(t, sv, R.s16 * 1.4, v * 0.9));
      // arp (intro, hook)
      if (s === 'intro' || hook) {
        const tones = cv(ch, 76); const all = tones.concat(tones.map(n => n + 12));
        const P = b % 2 ? [0, 2, 1, 3, 2, 4, 3, 5, 4, 3, 2, 4, 1, 3, 0, 2] : [0, 1, 2, 3, 4, 3, 2, 1, 0, 2, 4, 5, 3, 1, 2, 3];
        for (let e = 0; e < 16; e++) R.arp.note(R.T(b, e), all[P[e] % all.length], R.s16 * 0.8, (e % 4 === 0 ? 1 : 0.7) * (s === 'intro' ? 0.8 : 1));
      }
      // lead
      if (s === 'intro') playMel(R, R.lead, 'intro', b, { vel: 0.8, glide: 0.012 });
      else if (s === 'verse' || s === 'pre') playMel(R, R.soft, s, b, { vel: 0.85, glide: 0.01 });
      else playMel(R, R.lead, 'hook', b, { vel: 1, glide: 0.015 });
    }
  });

  // ---------------------------------------------------------------- map: Starpath (G minor eurobeat, 150)
  const MAP = track({
    id: 'map', title: 'Starpath', key: 'G minor', bpm: 150, gain: 0.62, normGain: 0.964, tables: [['pad', 220], ['pad', 440], ['stab', 220]],
    sections: [['intro', 4, 'Gm Gm Eb F'], ['verse', 8, 'Gm Eb F Dm Gm Eb Cm D'], ['hook', 8, 'Eb F Dm Gm Eb F D D'], ['bridge', 4, 'Cm Eb F D']],
    mel: {
      verse: 'D5:2 -:2 D5:2 Bb4:2 C5:2 D5:2 -:4 | Eb5:2 -:2 Eb5:2 D5:2 C5:2 Bb4:2 -:4 | C5:2 -:2 C5:2 A4:2 Bb4:2 C5:2 F5:4 | D5:8 -:8 | ' +
        'G5:2 -:2 G5:2 F5:2 D5:2 Bb4:2 -:4 | Bb4:2 C5:2 Eb5:2 G5:2 F5:4 Eb5:4 | Eb5:2 D5:2 C5:2 Eb5:2 G5:4 F5:4 | F#5:4 A5:4 D5:8',
      hook: 'G5:2 Bb5:2 G5:2 F5:2 G5:4 Bb5:2 C6:2 | A5:4 F5:2 A5:2 C6:4 A5:2 F5:2 | D6:3 C6:3 A5:2 F5:2 A5:2 D6:4 | Bb5:6 A5:2 G5:8 | ' +
        'G5:2 Bb5:2 Eb6:4 D6:2 C6:2 Bb5:4 | C6:2 A5:2 F5:2 A5:2 C6:4 F6:4 | F#5:4 A5:4 D6:4 C6:2 A5:2 | F#5:12 -:4',
      bridge: 'G5:8 Eb5:8 | Bb5:8 G5:8 | A5:8 C6:8 | F#5:4 A5:4 D6:8'
    },
    init(R) {
      R.kk = chan(R, 0.72, 0, 0.02); R.sn = chan(R, 0.55, 0, 0.3); R.hh = chan(R, 0.24, 0.3, 0.04); R.oh = chan(R, 0.21, -0.2, 0.06);
      R.cr = chan(R, 0.2, 0, 0.12); R.fx = chan(R, 0.16, 0, 0.4);
      R.bass = Mono(R, { waves: [['sawtooth', -5, 0.5], ['sawtooth', 5, 0.5], ['square', 0, 0.3, -1]], cut: 450, q: 4, fenv: 3000, fdec: 0.09, a: 0.002, d: 0.1, s: 0.5, r: 0.03, dest: chan(R, 0.36, 0) });
      R.stab = Chordy(R, { lo: 62, cut: 1100, q: 1.2, fenv: 5000, fdec: 0.1, a: 0.002, d: 0.16, s: 0.2, r: 0.05, dest: chan(R, 0.27, 0.15, 0.25, 0.12) });
      R.arp = Mono(R, { waves: [['sawtooth', 0, 0.6], ['square', 7, 0.4]], cut: 1800, q: 3, fenv: 6000, fdec: 0.05, a: 0.002, d: 0.08, s: 0.05, r: 0.02, dest: chan(R, 0.2, -0.3, 0.12, 0.3) });
      R.lead = Mono(R, { waves: [['sawtooth', -10, 0.45], ['sawtooth', 10, 0.45], ['square', 0, 0.22, 1]], cut: 2600, q: 1.5, fenv: 3500, fdec: 0.2, a: 0.005, d: 0.25, s: 0.85, r: 0.07, vib: [6, 16, 0.18], dest: chan(R, 0.34, 0, 0.22, 0.2) });
      R.bell = Mono(R, { waves: [['square', 0, 0.4], ['triangle', 0, 0.6, 1]], cut: 3000, q: 1, fenv: 3000, fdec: 0.15, a: 0.003, d: 0.2, s: 0.5, r: 0.08, dest: chan(R, 0.26, 0.1, 0.25, 0.25) });
      R.padD = chan(R, 0.5, 0, 0.35);
    },
    bar(R, b) {
      const I = R.info[b], s = I.sec, i = I.i, ch = chordAt(I, 0), k = R.kit, t0 = R.T(b, 0);
      const kick = (t, v) => hit(R, k.kick, t, v, R.kk), snare = (t, v) => { hit(R, k.snare, t, v, R.sn); hit(R, k.clap, t, v * 0.5, R.sn); };
      const hat = (t, v) => hit(R, k.hat, t, v * (0.85 + 0.3 * R.rnd()), R.hh), oh = (t, v) => hit(R, k.hatO, t, v, R.oh);
      // drums
      if (s === 'intro' && i < 2) { pat(R, b, 'x...x...x...x...', kick); pat(R, b, 'xxxxxxxxxxxxxxxx', (t, v) => hat(t, v * 0.6)); }
      else {
        pat(R, b, 'x...x...x...x...', kick);
        if (!(s === 'bridge' && i < 2)) pat(R, b, '....x.......x...', snare);
        pat(R, b, '..o...o...o...o.', oh);
        pat(R, b, s === 'hook' ? 'xgxxxgxxxgxxxgxx' : 'x.x.x.x.x.x.x.x.', hat);
      }
      if (i === 0 || (s === 'hook' && i === 4)) hit(R, k.crash, t0, 0.85, R.cr);
      if (s === 'intro' && i === 3) { roll(R, b, 8, 16, k.snare, R.sn, 0.3, 0.9); noiseSweep(R, R.fx, t0, R.barSec, 700, 9000, 0.02, 0.55, 1.2); }
      if (s === 'verse' && i === 7) pat(R, b, '........x.x.xxxx', (t, v) => hit(R, k.snare, t, v * 0.7, R.sn));
      if (s === 'bridge' && i >= 2) {
        roll(R, b, 0, 16, k.snare, R.sn, i === 2 ? 0.25 : 0.55, i === 2 ? 0.55 : 1.0, i === 3 ? 2 : 1);
        if (i === 2) noiseSweep(R, R.fx, t0, R.barSec * 2, 500, 11000, 0.02, 0.7, 1.2);
      }
      if (s === 'hook' && i === 7) pat(R, b, '............xxxx', (t, v) => hit(R, k.snare, t, v * 0.8, R.sn));
      // octave bass, eurobeat style: low on the beat, high on the off-beat, every 8th
      const r = rootIn(ch.root, 31);
      for (let e = 0; e < 8; e++) R.bass.note(R.T(b, e * 2), r + (e % 2 ? 12 : 0), R.s16 * 1.5, e % 2 ? 0.9 : 1);
      // pad
      pad(R, R.padD, t0, R.barSec, cv(ch, 60), { cut: s === 'hook' ? 2800 : 1800, a: 0.06, r: 0.2, lvl: 0.05 });
      // stabs
      const sv = cv(ch, 62);
      const stabP = s === 'intro' ? (i < 2 ? '' : 'x..x..x.........') : s === 'verse' ? (i % 2 ? 'x..x..x...x.x...' : 'x..x..x..x..x...') : s === 'hook' ? 'x.x..x.x..x.x.x.' : 'x.......x.......';
      if (stabP) pat(R, b, stabP, (t, v) => R.stab.hit(t, sv, R.s16 * (s === 'bridge' ? 6 : 1.3), v));
      // fast arpeggiated lead, 16ths over the chord
      if (!(s === 'intro' && i === 0)) {
        const tones = cv(ch, 67); const all = tones.concat(tones.map(n => n + 12), tones.map(n => n + 24));
        const PATS = [[0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1, 2, 3], [3, 2, 1, 0, 1, 2, 3, 4, 5, 4, 3, 2, 3, 4, 5, 6], [0, 2, 4, 2, 1, 3, 5, 3, 2, 4, 6, 4, 3, 5, 7, 5]];
        const P = PATS[s === 'hook' ? 2 : s === 'bridge' ? 1 : (b % 2)];
        for (let e = 0; e < 16; e++) R.arp.note(R.T(b, e), all[P[e] % all.length], R.s16 * 0.75, e % 4 === 0 ? 1 : 0.75);
      }
      // melodies
      if (s === 'verse') playMel(R, R.bell, 'verse', b, { vel: 0.9 });
      else if (s === 'hook') playMel(R, R.lead, 'hook', b, { vel: 1, glide: 0.012 });
      else if (s === 'bridge') playMel(R, R.lead, 'bridge', b, { vel: 0.75, glide: 0.03 });
    }
  });

  // ---------------------------------------------------------------- battle, Capricorn season (D minor symphonic metal, 172)
  const GUIT = {
    intro: ['H---------------', 'X.....X.....H---', 'X.....X.....H---', 'xxxxxxxxX-X-X-X-'],
    verse: ['X-xxX-xxX-xxXxxx', 'X-xxX-xxXxXxH---'],
    pre: ['H-------H-------', 'H-------H-------', 'H---H---H---H---', 'X-X-X-X-XxXxXxXx'],
    hook: ['H---H---H---H-xx', 'H-------H---X-X-'],
    solo: ['X-xxX-xxX-xxX-xx', 'X-xxX-xxH---XxXx']
  };
  const CAP = track({
    id: 'battle-capricorn', title: 'Horn of the Goat Star', key: 'D minor', bpm: 172, gain: 0.6, normGain: 0.785, tables: [['power', 55], ['choir', 220], ['choir', 440], ['stab', 110]],
    sections: [['intro', 4, 'Dm Bb C A'], ['verse', 8, 'Dm Dm Bb C Dm Dm Gm A'], ['pre', 4, 'Gm Bb C A'], ['hook', 8, 'Bb C Dm F Gm Bb C D'], ['solo', 8, 'Bb C Am Dm Gm Bb A A']],
    mel: {
      intro: 'A5:8 D6:8 | F6:8 D6:4 Bb5:4 | C6:8 E6:4 G6:4 | E6:8 C#6:8',
      verse: 'A4:8 D5:8 | C5:4 D5:4 E5:4 F5:4 | D5:8 F5:8 | E5:8 G5:4 E5:4 | A5:8 F5:8 | E5:4 F5:4 G5:4 A5:4 | Bb5:8 G5:4 D5:4 | C#5:8 E5:8',
      hook: 'D5:4 F5:4 Bb5:6 A5:2 | G5:4 E5:2 G5:2 C6:6 Bb5:2 | A5:6 F5:2 D5:4 F5:4 | A5:4 C6:4 F6:4 E6:2 C6:2 | ' +
        'D6:6 C6:2 Bb5:4 G5:4 | F5:2 G5:2 Bb5:4 D6:4 C6:4 | E6:6 D6:2 C6:4 G5:4 | F#5:4 A5:4 D6:8',
      solo: 'D6:2 C6:2 Bb5:2 A5:2 Bb5:2 D6:2 F6:4 | E6:2 D6:2 C6:2 G5:2 C6:2 E6:2 G6:4 | E6:4 C6:4 A5:4 C6:2 E6:2 | D6:8 A5:4 F5:4 | ' +
        'G5:2 A5:2 Bb5:2 D6:2 G6:4 F6:2 D6:2 | F6:4 D6:4 Bb5:4 F5:4 | E5:2 A5:2 C#6:2 E6:2 A6:4 G6:2 E6:2 | C#6:4 E6:4 A5:8'
    },
    init(R) {
      R.kk = chan(R, 0.6, 0, 0.02); R.sn = chan(R, 0.62, 0, 0.25); R.hh = chan(R, 0.21, 0.3, 0.04); R.oh = chan(R, 0.17, -0.3, 0.06);
      R.cr = chan(R, 0.24, 0, 0.15); R.tm = chan(R, 0.5, -0.2, 0.2); R.bm = chan(R, 0.55, 0, 0.3); R.fx = chan(R, 0.14, 0, 0.4);
      R.gL = Guitar(R, { det: -6, dest: chan(R, 0.3, -0.85, 0.04) });
      R.gR = Guitar(R, { det: 6, dest: chan(R, 0.3, 0.85, 0.04) });
      R.bass = Mono(R, { waves: [['sawtooth', 0, 0.6], ['square', 0, 0.45, -1]], cut: 650, q: 1.2, fenv: 1400, fdec: 0.08, a: 0.002, d: 0.1, s: 0.7, r: 0.03, dest: chan(R, 0.3, 0) });
      R.choir = Formant(R, chan(R, 0.5, 0, 0.55), 'a', 0.25);
      R.str = Mono(R, { waves: [['sawtooth', -6, 0.5], ['sawtooth', 6, 0.5]], cut: 1800, q: 1, fenv: 1200, fdec: 0.3, a: 0.06, d: 0.3, s: 0.85, r: 0.15, dest: chan(R, 0.2, -0.35, 0.4, 0.1) });
      R.spic = Mono(R, { waves: [['sawtooth', -5, 0.5], ['sawtooth', 5, 0.5]], cut: 1400, q: 1, fenv: 2500, fdec: 0.06, a: 0.003, d: 0.08, s: 0.2, r: 0.03, dest: chan(R, 0.16, 0.35, 0.3, 0.08) });
      R.brass = Chordy(R, { lo: 55, cut: 600, q: 1, fenv: 4200, fdec: 0.28, a: 0.012, d: 0.45, s: 0.5, r: 0.2, dest: chan(R, 0.26, 0, 0.35) });
      R.lead = Mono(R, { waves: [['sawtooth', -8, 0.45], ['sawtooth', 8, 0.45], ['square', 0, 0.22, 1]], cut: 2800, q: 2, fenv: 3200, fdec: 0.3, a: 0.005, d: 0.3, s: 0.85, r: 0.1, vib: [6, 24, 0.17], dest: chan(R, 0.38, 0, 0.3, 0.22) });
    },
    bar(R, b) {
      const I = R.info[b], s = I.sec, i = I.i, ch = chordAt(I, 0), k = R.kit, t0 = R.T(b, 0);
      const kick = (t, v) => hit(R, k.kickM, t, v, R.kk), snare = (t, v) => hit(R, k.snareM, t, v, R.sn);
      const hat = (t, v) => hit(R, k.hat, t, v * (0.85 + 0.3 * R.rnd()), R.hh), crash = (t, v) => hit(R, k.crash, t, v, R.cr);
      // drums
      if (s === 'intro') {
        if (i === 0) { crash(t0, 1); hit(R, k.boom, t0, 1, R.bm); }
        if (i === 1 || i === 2) { pat(R, b, 'x.....x.....x...', kick); pat(R, b, 'x.....x.....x...', t => hit(R, k.boom, t, 0.6, R.bm)); crash(t0, 0.7); pat(R, b, 'x.x.x.x.x.x.x.x.', hat); }
        if (i === 3) {
          const rates = [1.5, 1.5, 1.3, 1.3, 1.1, 1.1, 0.9, 0.9];
          for (let e = 0; e < 8; e++) hit(R, k.tom, R.T(b, e), 0.8, R.tm, rates[e]);
          pat(R, b, '........xxxxxxxx', (t, v) => { kick(t, v); snare(t, v * 0.8); });
          noiseSweep(R, R.fx, t0, R.barSec, 600, 9000, 0.02, 0.5, 1.2);
        }
      } else if (s === 'pre') {
        pat(R, b, i < 2 ? 'x.x.x.x.x.x.x.x.' : 'xxxxxxxxxxxxxxxx', (t, v, e) => kick(t, e % 2 ? v * 0.85 : v));
        if (i < 2) pat(R, b, '....x.......x...', snare);
        else if (i === 2) pat(R, b, 'x...x...x...x...', snare);
        else roll(R, b, 0, 16, k.snareM, R.sn, 0.4, 1.0);
        pat(R, b, 'o.o.o.o.o.o.o.o.', (t, v) => hit(R, k.hatO, t, v, R.oh));
        if (i === 0) crash(t0, 0.9);
        if (i === 3) noiseSweep(R, R.fx, t0, R.barSec, 700, 10000, 0.02, 0.6, 1.2);
      } else {
        // double kick 16ths
        pat(R, b, s === 'verse' && i === 7 ? 'xxxxxxxxxxxx....' : 'xxxxxxxxxxxxxxxx', (t, v, e) => kick(t, e % 2 ? 0.82 : 1));
        if (s === 'solo' && i < 4) pat(R, b, 'x...x...x...x...', snare);
        else pat(R, b, '....x.......x...', snare);
        if (s === 'verse') pat(R, b, 'x.x.x.x.x.x.x.x.', hat);
        else pat(R, b, 'o.o.o.o.o.o.o.o.', (t, v) => hit(R, k.hatO, t, v, R.oh));
        if (i % 4 === 0 || (s === 'hook' && i % 2 === 0)) crash(t0, s === 'verse' ? 0.75 : 0.95);
        if (s === 'solo' && i < 4) pat(R, b, '........x.......', t => crash(t, 0.5));
        if (s === 'verse' && i === 7) pat(R, b, '............xxxx', t => { snare(t, 0.9); hit(R, k.tom, t, 0.7, R.tm, 1.2); });
        if (s === 'hook' && i === 7) pat(R, b, '............xxxx', (t, v, e) => hit(R, k.tom, t, 0.8, R.tm, 1.5 - 0.15 * (e - 12)));
        if (s === 'solo' && i === 7) { roll(R, b, 8, 16, k.snareM, R.sn, 0.5, 1.0); noiseSweep(R, R.fx, t0, R.barSec, 900, 9000, 0.02, 0.45, 1.2); }
      }
      // guitars + bass from the rhythm string
      const P = GUIT[s][i % GUIT[s].length], gr = rootIn(ch.root, 38);
      for (let e = 0; e < 16; e++) {
        const c0 = P[e]; if (c0 === '-' || c0 === '.') continue;
        let len = 1; while (e + len < 16 && P[e + len] === '-') len++;
        const t = R.T(b, e), kind = c0 === 'x' ? 'mute' : 'open', dur = (c0 === 'x' ? 0.9 : len - 0.1) * R.s16;
        const v = c0 === 'x' ? 0.85 : 1;
        R.gL.hit(t, gr, dur, kind, v); R.gR.hit(t + 0.006, gr, dur, kind, v);
        R.bass.note(t, gr, Math.max(dur, R.s16 * 0.8), kind === 'mute' ? 0.85 : 1);
      }
      // choir
      const vo = cv(ch, 57); vo.push(vo[0] + 12);
      const big = s === 'hook' || s === 'solo' || s === 'intro';
      if (i === 0) R.choir.vowel(t0, s === 'verse' ? 'o' : 'a', 0.08);
      pad(R, R.choir.in, t0, R.barSec, vo, { ens: 'choir', a: s === 'pre' ? 0.5 : 0.12, r: 0.35, lvl: big ? 0.13 : 0.09 });
      // strings: counter melody in verse, spiccato ostinato elsewhere
      if (s === 'verse') playMel(R, R.str, 'verse', b, { vel: 0.9, glide: 0.04, leg: 0.98 });
      else if (s !== 'intro' || i === 3) {
        const sr = rootIn(ch.root, 62), tones = [sr, sr + ch.iv[1], sr + 7, sr + 12];
        const SP = [0, 2, 1, 2, 0, 2, 1, 3, 0, 2, 1, 2, 3, 2, 1, 2];
        for (let e = 0; e < 16; e++) R.spic.note(R.T(b, e), tones[SP[e]], R.s16 * 0.6, e % 4 === 0 ? 1 : 0.7);
      }
      // brass hits
      const bv = cv(ch, 55);
      if (s === 'intro' && i < 3) pat(R, b, i === 0 ? 'x...............' : 'x.....x.....x...', t => R.brass.hit(t, bv, i === 0 ? R.barSec * 0.9 : R.s16 * 4, 1));
      if ((s === 'hook' || s === 'solo') && i % 4 === 0) R.brass.hit(t0, bv, R.s16 * 6, 0.9);
      if (s === 'pre') R.brass.hit(t0, bv, R.barSec * 0.95, 0.5 + 0.15 * i);
      // lead
      if (s === 'intro') playMel(R, R.lead, 'intro', b, { vel: 0.85, glide: 0.03, leg: 0.97 });
      else if (s === 'hook') playMel(R, R.lead, 'hook', b, { vel: 1, glide: 0.018 });
      else if (s === 'solo') playMel(R, R.lead, 'solo', b, { vel: 1, glide: 0.012 });
    }
  });

  // ---------------------------------------------------------------- battle, Aquarius season (F minor future bass, 160)
  const CHOPV = ['a', 'o', 'e', 'a', 'i', 'a', 'u', 'e'];
  const AQU = track({
    id: 'battle-aquarius', title: 'Waterbearer Drop', key: 'F minor / Ab major', bpm: 160, gain: 0.62, normGain: 0.798, tables: [['pad', 110], ['pad', 220], ['pad', 440], ['pad', 880], ['stab', 220]],
    sections: [['intro', 4, 'Dbmaj9 Eb6 Cm7 Fm9'], ['verse', 8, 'Fm7 Dbmaj7 Ab Eb Fm7 Dbmaj7 Bbm7 Eb'], ['build', 4, 'Dbmaj7 Eb Fm7 Eb'],
      ['drop', 8, 'Dbmaj9 Eb6 Cm7 Fm9 Bbm9 Eb Ab C7'], ['dropB', 8, 'Dbmaj9 Eb6 Cm7 Fm9 Dbmaj9 Eb Fm9 C7']],
    mel: {
      drop: 'F5:1 -:1 Ab5:2 Ab5:1 -:1 F5:2 Eb5:2 C5:2 Eb5:4 | G5:2 G5:1 -:1 Bb5:3 G5:3 Eb5:2 F5:4 | Eb5:1 -:1 G5:2 Bb5:2 C6:3 Bb5:3 G5:4 | Ab5:2 G5:2 F5:4 C5:2 Eb5:2 F5:4 | ' +
        'F5:1 -:1 Ab5:2 Db6:2 C6:2 Ab5:2 F5:2 Ab5:4 | G5:2 Bb5:2 Eb6:3 Db6:3 C6:2 Bb5:4 | C6:2 Bb5:2 Ab5:2 Eb5:2 Ab5:2 C6:2 Eb6:4 | E5:2 G5:2 C6:4 Bb5:4 G5:4',
      dropB: 'F5:1 -:1 Ab5:2 Ab5:1 -:1 F5:2 Eb5:2 C5:2 Eb5:4 | G5:2 G5:1 -:1 Bb5:3 G5:3 Eb5:2 F5:4 | Eb5:1 -:1 G5:2 Bb5:2 C6:3 Bb5:3 G5:4 | Ab5:2 G5:2 F5:4 C5:2 Eb5:2 F5:4 | ' +
        'Ab5:2 C6:2 Eb6:4 F6:3 Eb6:3 C6:2 | Bb5:2 -:2 Bb5:2 C6:2 Eb6:4 G6:4 | Ab5:4 G5:2 F5:2 C6:4 Ab5:4 | G5:2 E5:2 G5:2 Bb5:2 C6:8',
      verse: 'C5:3 Ab4:3 C5:2 Eb5:4 C5:4 | F5:3 Eb5:3 Db5:2 C5:4 Ab4:4 | Eb5:3 C5:3 Eb5:2 Ab5:4 G5:4 | G5:6 F5:2 Eb5:8 | ' +
        'C5:3 Ab4:3 C5:2 F5:4 Eb5:4 | Db5:3 F5:3 Ab5:2 C6:4 Ab5:4 | Bb5:3 Ab5:3 F5:2 Db5:4 F5:4 | G5:4 Bb5:4 Eb5:8',
      build: 'F5:4 F5:4 F5:4 F5:4 | G5:4 G5:4 G5:4 G5:4 | Ab5:2 Ab5:2 Ab5:2 Ab5:2 Ab5:2 Ab5:2 Ab5:2 Ab5:2 | Bb5:1 Bb5:1 Bb5:1 Bb5:1 C6:1 C6:1 C6:1 C6:1 Db6:1 Db6:1 Db6:1 Db6:1 Eb6:4',
      intro: '-:16 | -:16 | F5:1 -:1 Ab5:2 Ab5:1 -:1 F5:2 Eb5:2 C5:2 Eb5:4 | G5:2 G5:1 -:1 Bb5:3 G5:3 Eb5:2 F5:4'
    },
    init(R) {
      R.kk = chan(R, 0.75, 0, 0.02); R.sn = chan(R, 0.6, 0, 0.3); R.hh = chan(R, 0.23, 0.3, 0.04); R.oh = chan(R, 0.17, -0.3, 0.06);
      R.cr = chan(R, 0.2, 0, 0.15); R.fx = chan(R, 0.16, 0, 0.45);
      // supersaw chord bus: lowpass -> sidechain pump -> gate
      const c = R.c, out = chan(R, 0.42, 0, 0.3, 0.1);
      R.chLP = filt(c, 'lowpass', 5500, 0.8); R.sc = gainN(c, 1); R.gate = gainN(c, 1);
      R.chLP.connect(R.sc); R.sc.connect(R.gate); R.gate.connect(out);
      R.sub = Mono(R, { waves: [['sine', 0, 1], ['triangle', 0, 0.12, 1]], a: 0.006, d: 0.2, s: 0.9, r: 0.06, dest: chan(R, 0.4, 0) });
      R.form = Formant(R, chan(R, 0.6, 0, 0.22, 0.25), 'a', 0.3);
      R.chop = Mono(R, { waves: [['sawtooth', 0, 0.6], ['square', -8, 0.35]], a: 0.003, d: 0.09, s: 0.6, r: 0.035, vib: [6.2, 22, 0.12], dest: R.form.in });
      R.pluck = Chordy(R, { lo: 60, cut: 700, q: 2, fenv: 5200, fdec: 0.12, a: 0.002, d: 0.3, s: 0, r: 0.1, dest: chan(R, 0.2, 0, 0.3, 0.25) });
      R.plk = Mono(R, { waves: [['square', 0, 0.5], ['sawtooth', 5, 0.4]], cut: 1500, q: 1.5, fenv: 4200, fdec: 0.1, a: 0.002, d: 0.25, s: 0.25, r: 0.06, dest: chan(R, 0.26, 0.2, 0.25, 0.3) });
    },
    bar(R, b) {
      const I = R.info[b], s = I.sec, i = I.i, ch = chordAt(I, 0), k = R.kit, t0 = R.T(b, 0);
      const kick = (t, v) => hit(R, k.kick8, t, v, R.kk);
      const snare = (t, v) => { hit(R, k.snare, t, v, R.sn); hit(R, k.clap, t, v * 0.8, R.sn); };
      const hat = (t, v) => hit(R, k.hat, t, v * (0.85 + 0.3 * R.rnd()), R.hh);
      const drop = s === 'drop' || s === 'dropB';
      // sidechain pump on every beat
      const depth = drop ? 0.12 : s === 'intro' ? 0.5 : s === 'build' ? 0.45 : 0.4;
      for (let q = 0; q < 4; q++) {
        const t = R.T(b, q * 4);
        R.sc.gain.setTargetAtTime(depth, t, 0.004); R.sc.gain.setTargetAtTime(1, t + 0.03, R.beat * 0.2);
      }
      // drums
      if (s === 'intro') {
        if (i === 0) { R.chLP.frequency.setValueAtTime(1100, t0); R.chLP.frequency.exponentialRampToValueAtTime(6500, R.T(b + 4, 0)); hit(R, k.crash, t0, 0.8, R.cr); }
        pat(R, b, i < 2 ? 'x.x.x.x.x.x.x.x.' : 'xgxgxgxgxgxgxgxg', hat);
        pat(R, b, 'x...x...x...x...', (t, v) => kick(t, 0.8));
        if (i >= 1) pat(R, b, '....x.......x...', (t, v) => snare(t, 0.7));
        if (i === 3) { pat(R, b, '..............xx', snare); noiseSweep(R, R.fx, t0, R.barSec, 600, 9000, 0.02, 0.5, 1.2); }
      } else if (s === 'verse') {
        pat(R, b, i % 2 ? 'x.......x.x...x.' : 'x.......x.x.....', kick);
        pat(R, b, '....x.......x...', snare);
        pat(R, b, i % 4 === 3 ? 'x.x.x.x.x.xxxxxx' : 'x.x.x.xxx.x.x.xx', hat);
        if (i === 0) hit(R, k.crash, t0, 0.7, R.cr);
      } else if (s === 'build') {
        if (i === 0) { R.chLP.frequency.setValueAtTime(900, t0); R.chLP.frequency.exponentialRampToValueAtTime(7000, R.T(b + 4, 0) - 0.05); }
        pat(R, b, i < 3 ? 'x...x...x...x...' : 'x...x...x.......', kick);
        if (i === 0) pat(R, b, 'x...x...x...x...', snare);
        else if (i === 1) pat(R, b, 'x.x.x.x.x.x.x.x.', (t, v, e) => snare(t, 0.5 + e / 32));
        else if (i === 2) roll(R, b, 0, 16, k.snare, R.sn, 0.55, 0.85);
        else roll(R, b, 0, 12, k.snare, R.sn, 0.8, 1.1, 2);
        noiseSweep(R, R.fx, t0, R.barSec, 400 * Math.pow(2, i), 400 * Math.pow(2, i + 1), 0.1 + 0.12 * i, 0.22 + 0.12 * i, 1.4);
        if (i === 3) rise(R, R.fx, t0, R.barSec * 0.75, 65, 77, 0.35);
      } else {
        if (i === 0) { R.chLP.frequency.setValueAtTime(7000, t0); hit(R, k.crash, t0, 1, R.cr); hit(R, k.boom, t0, 0.5, R.kk); }
        if (i === 4) hit(R, k.crash, t0, 0.8, R.cr);
        pat(R, b, i % 2 ? 'x..x......x...x.' : 'x.........x.....', kick);
        pat(R, b, '........x.......', snare);
        if (s === 'drop') pat(R, b, i % 2 ? 'x.x.x.x.x.x.xxxx' : 'x.x.x.x.x.x.x.x.', hat);
        else { pat(R, b, 'xgxxxgxxxgxxxgxx', hat); pat(R, b, 'xoxoxoxoxoxo', (t, v) => hit(R, k.hatO, t, v * 0.5, R.oh)); }
        if (s === 'dropB' && i === 7) roll(R, b, 8, 16, k.snare, R.sn, 0.5, 1.0);
        if (s === 'drop' && i === 7) pat(R, b, '............x.xx', snare);
      }
      // supersaw chords (not in the verse, where plucks carry the harmony)
      const vs = cv(ch, 60); const all = [rootIn(ch.root, 48)].concat(vs, [vs[0] + 12]);
      if (s !== 'verse') {
        pad(R, R.chLP, t0, R.barSec, all, { a: drop ? 0.01 : 0.08, r: 0.18, lvl: drop ? 0.06 : 0.042, bend: drop ? 70 : 0 });
      } else {
        pad(R, R.chLP, t0, R.barSec, vs, { a: 0.2, r: 0.3, lvl: 0.035, cut: 1400 });
      }
      // chord gate: drop B stutters, drop A wobbles on the last beat of every other bar
      if (s === 'dropB') {
        const GP = i % 2 ? 'x.xx.x.xx.x.xxxx' : 'x-x.x-x.x-x.x-xx';
        for (let e = 0; e < 16; e++) R.gate.gain.setTargetAtTime(GP[e] === '.' ? 0.12 : 1, R.T(b, e), 0.006);
      } else if (s === 'drop' && i % 2 === 1) {
        for (let e = 0; e < 6; e++) R.gate.gain.setTargetAtTime(e % 2 ? 0.2 : 1, R.T(b, 12) + e * R.beat / 6, 0.006);
        R.gate.gain.setTargetAtTime(1, R.T(b + 1, 0) - 0.004, 0.003);
      } else if (i === 0) R.gate.gain.setTargetAtTime(1, t0, 0.005);
      // sub bass
      const sb = rootIn(ch.root, 29);
      if (drop) { R.sub.note(t0, sb, R.s16 * 9.5, 1, 0.02); R.sub.note(R.T(b, 10), sb + (i % 2 ? 12 : 0), R.s16 * 5.5, 0.95, 0.02); }
      else if (s === 'verse' || s === 'build') { R.sub.note(t0, sb, R.s16 * 7.5, 0.9); R.sub.note(R.T(b, 8), sb, R.s16 * 7.5, 0.85); }
      else R.sub.note(t0, sb, R.barSec * 0.95, 0.75);
      // plucks in the verse
      if (s === 'verse') {
        const pv = cv(ch, 60);
        pat(R, b, i % 2 ? 'x..x..x...x.x...' : 'x..x..x...x..x..', (t, v) => R.pluck.hit(t, pv, R.s16 * 1.5, v * 0.9));
        playMel(R, R.plk, 'verse', b, { vel: 0.9 });
      }
      // vocal chops
      const chopFn = (t, e, kk) => R.form.vowel(t, CHOPV[kk % CHOPV.length], 0.006);
      if (s === 'intro') playMel(R, R.chop, 'intro', b, { vel: 0.55, before: chopFn, leg: 0.85 });
      else if (s === 'build') playMel(R, R.chop, 'build', b, { vel: 0.6 + 0.12 * i, before: chopFn, leg: 0.7 });
      else if (drop) playMel(R, R.chop, s, b, { vel: 1, before: chopFn, leg: 0.85, glide: 0.008 });
    }
  });

  // ---------------------------------------------------------------- layers
  function dawnDef(season, bpm, rootPc) {
    return track({
      id: 'dawn-' + season, bpm, gain: 0.55, verb: 0.3, delay: 0,
      sections: [['dawn', 8, 'C C C C C C C C']],
      init(R) { R.hh = chan(R, 0.5, 0.2, 0.05); R.fx = chan(R, 0.5, 0, 0.3); },
      bar(R, b) {
        const k = R.kit;
        pat(R, b, 'xgogxgogxgogxgogxgogxgogxgogxgog', (t, v) => hit(R, k.hat, t, v * (0.85 + 0.3 * R.rnd()), R.hh));
        if (b % 4 === 0) {
          const t0 = R.T(b, 0), d = R.barSec * 4 - 0.03, m = rootIn(rootPc, 62);
          rise(R, R.fx, t0, d, m, m + (b ? 19 : 12), 0.45);
          noiseSweep(R, R.fx, t0, d, 500, 9000, 0.01, 0.35, 1.3);
        }
      }
    });
  }
  function clockDef(season, bpm) {
    return track({
      id: 'clock-' + season, bpm, gain: 0.55, verb: 0, delay: 0,
      sections: [['clock', 2, 'C C']],
      init(R) { R.hh = chan(R, 0.6, -0.2, 0); R.tk = chan(R, 0.35, 0, 0); },
      bar(R, b) {
        const k = R.kit;
        pat(R, b, 'xoxoxoxoxoxoxoxo', (t, v) => hit(R, k.hat, t, v, R.hh, 1.15));
        pat(R, b, 'x...x...x...x...', t => hit(R, k.tom, t, 0.5, R.tk, 3.2));
      }
    });
  }
  const DEFS = {
    home: HOME, map: MAP, 'battle-capricorn': CAP, 'battle-aquarius': AQU,
    'dawn-capricorn': dawnDef('capricorn', CAP.bpm, 2), 'dawn-aquarius': dawnDef('aquarius', AQU.bpm, 5),
    'clock-capricorn': clockDef('capricorn', CAP.bpm), 'clock-aquarius': clockDef('aquarius', AQU.bpm)
  };
  const NORM = { home: 1, map: 1, 'battle-capricorn': 1, 'battle-aquarius': 1 }; // full tracks are normalised to the music target

  // storm stem, synthesised sample by sample: rain (band-limited noise, droplets) and two thunder rolls
  async function stormData(sr, len) {
    const L = Math.round(len * sr), X = Math.round(1.5 * sr), N = L + X;
    const out = [new Float32Array(N), new Float32Array(N)];
    const kA = onePoleK(5200, sr), kB = onePoleK(500, sr), kT = onePoleK(140, sr), kT2 = onePoleK(90, sr), kC = onePoleK(2500, sr);
    const THUNDER = [[3.2, 1.0, 0], [12.6, 0.8, 1]];
    for (let ch = 0; ch < 2; ch++) {
      const r = rng(777 + ch * 31), d = out[ch];
      let a = 0, bb = 0, t1 = 0, t2 = 0, cl = 0, drop = 0, dropF = 0, dropPh = 0;
      for (let i = 0; i < N; i++) {
        if ((i & 32767) === 0) await yieldUI();
        const t = i / sr, w = r() * 2 - 1;
        a += kA * (w - a); bb += kB * (w - bb);
        const swell = 0.8 + 0.12 * Math.sin(2 * Math.PI * t * 3 / len) + 0.08 * Math.sin(2 * Math.PI * t * 7 / len + ch);
        let v = (a - bb) * 0.5 * swell;
        if (r() < 45 / sr) { drop = 0.25 + r() * 0.35; dropF = 1800 + r() * 4500; }
        if (drop > 0.001) { dropPh += 2 * Math.PI * dropF / sr; v += Math.sin(dropPh) * drop; drop *= 0.9965; dropF *= 0.9999; }
        t1 += kT * (w - t1); t2 += kT2 * (t1 - t2); cl += kC * (w - cl);
        for (const [ts, g, off] of THUNDER) {
          const u = t - ts - off * 0.013 * ch;
          if (u < 0 || u > 6) continue;
          const crack = u < 0.25 ? cl * 2.2 * Math.exp(-u / 0.06) : 0;
          const rl = (Math.exp(-u / 1.8) * (0.6 + 0.4 * Math.sin(u * 5.1) * Math.sin(u * 1.7))) * (u < 0.08 ? u / 0.08 : 1);
          v += g * (crack + t2 * 9 * rl);
        }
        d[i] = Math.tanh(v * 1.2) * 0.6;
      }
      // crossfade the overrun into the start so the loop point is seamless
      for (let i = 0; i < X; i++) { const f = i / X; d[i] = d[L + i] * Math.sqrt(1 - f) + d[i] * Math.sqrt(f); }
    }
    return { data: out, frames: L };
  }

  // ---------------------------------------------------------------------------------------------------
  // Render a definition to an AudioBuffer (chunked scheduling, tail folded onto the start, normalised).
  // Resolves { buffer, loopEnd (s), frames, ms, schedMs, peak, rms, rate }
  // ---------------------------------------------------------------------------------------------------
  const TARGET_RMS = 0.2;  // -14 dBFS before the music bus
  async function postProcess(buf, frames, norm) {
    const chans = [], STEP = 1 << 18;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) chans.push(buf.getChannelData(ch));
    const tail = Math.min(buf.length - frames, frames);
    for (const d of chans) for (let i = 0; i < tail; i++) d[i] += d[frames + i];
    let peak = 0, sum = 0;
    for (const d of chans) for (let a = 0; a < frames; a += STEP) {
      await yieldUI();
      const e = Math.min(frames, a + STEP);
      for (let i = a; i < e; i++) { const v = d[i]; sum += v * v; const b = v < 0 ? -v : v; if (b > peak) peak = b; }
    }
    let rms = Math.sqrt(sum / (frames * chans.length)), g = 1;
    const raw = { peak, rms };
    if (norm && rms > 0) {
      // fixed per-track gain (measured once, so a 4-bar quick-start render matches the full track); peak-safe
      g = Math.min(typeof norm === 'number' ? norm : TARGET_RMS / rms, 0.97 / peak);
      for (const d of chans) for (let a = 0; a < frames; a += STEP) {
        await yieldUI();
        const e = Math.min(frames, a + STEP);
        for (let i = a; i < e; i++) d[i] *= g;
      }
      peak *= g; rms *= g;
    }
    for (const d of chans) d.fill(0, frames);
    return { peak, rms, gain: g, raw };
  }
  // maxBars: render only the first bars (the quick-start loop that plays while the full track renders)
  function renderDef(def, rate, maxBars) {
    const O = OAC();
    if (!O) return Promise.reject(new Error('no OfflineAudioContext'));
    const bars = Math.min(def.bars, maxBars || def.bars);
    const t0 = Date.now(), barSec = 240 / def.bpm, L = bars * barSec, tail = def.tail || 2.5;
    let oc;
    try { oc = new O(2, Math.round((L + tail) * rate), rate); }
    catch (e) { try { rate = 44100; oc = new O(2, Math.round((L + tail) * rate), rate); } catch (e2) { return Promise.reject(e2); } }
    const sr = oc.sampleRate, frames = Math.round(L * sr);
    return kitWarm(oc).then(() => ensWarm(oc, def.tables)).then(() => new Promise((resolve, reject) => {
      let schedMs = 0;
      const R = makeRig(oc, def, oc.length / sr);
      // one bar per segment, scheduled one bar ahead: nodes waiting to start still cost CPU every render quantum,
      // so keeping the queue short is what makes the render fast
      const SEG = 1, nSeg = bars;
      const sched = k => {
        const a = Date.now();
        for (let b = k * SEG; b < Math.min(bars, (k + 1) * SEG); b++) def.bar(R, b);
        if ((k + 1) * SEG >= bars) for (const m of (R.monos || [])) m.finish();
        schedMs = Math.max(schedMs, Date.now() - a);
      };
      const a0 = Date.now(); def.init(R); sched(0); schedMs = Date.now() - a0;
      if (nSeg > 1) sched(1);
      let chunked = typeof oc.suspend === 'function' && nSeg > 2;
      if (chunked) {
        try {
          for (let k = 1; k < nSeg - 1; k++) {
            const tq = Math.floor(k * SEG * barSec * sr / 128) * 128 / sr;
            oc.suspend(tq).then(() => { try { sched(k + 1); } catch (e) { reject(e); } oc.resume(); });
          }
        } catch (e) { chunked = false; for (let k = 2; k < nSeg; k++) sched(k); }
      } else for (let k = 2; k < nSeg; k++) sched(k);
      let done = false;
      const fin = async rb => {
        if (done) return; done = true;
        try {
          const st = await postProcess(rb, frames, NORM[def.id] ? (def.normGain || true) : false);
          resolve({ buffer: rb, frames, loopEnd: frames / sr, ms: Date.now() - t0, schedMs, peak: st.peak, rms: st.rms, gain: st.gain, raw: st.raw, rate: sr });
        } catch (e) { reject(e); }
      };
      oc.oncomplete = e => fin(e.renderedBuffer);
      try { const p = oc.startRendering(); if (p && p.then) p.then(fin, reject); } catch (e) { reject(e); }
    }));
  }
  async function renderStorm(c, rate) {
    const t0 = Date.now(), st = await stormData(rate, 20);
    const b = c.createBuffer(2, st.frames, rate);
    for (let ch = 0; ch < 2; ch++) b.getChannelData(ch).set(st.data[ch].subarray(0, st.frames));
    return { buffer: b, frames: st.frames, loopEnd: st.frames / rate, ms: Date.now() - t0, rate };
  }
  const INTRO_BARS = 4;
  function renderKey(key, c, rate) {
    if (key === 'storm') return renderStorm(c, rate);
    const intro = /#intro$/.test(key), def = DEFS[key.replace(/#intro$/, '')];
    if (!def) return Promise.reject(new Error('audio: unknown track ' + key));
    return renderDef(def, rate, intro ? INTRO_BARS : 0);
  }

  // ===================================================================================================
  // Sound effects (live, short node graphs). X = { c, out, nb }.
  // ===================================================================================================
  const SX_CACHE = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  let liveVoices = 0;
  const MAX_SFX_VOICES = 140;
  function sxRig(c, out, live) {
    let nb = SX_CACHE && SX_CACHE.get(c);
    if (!nb) {
      nb = c.createBuffer(1, Math.floor(c.sampleRate * 1.5), c.sampleRate);
      const d = nb.getChannelData(0), r = rng(55); for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
      if (SX_CACHE) SX_CACHE.set(c, nb);
    }
    return { c, out, nb, nyq: c.sampleRate * 0.45, live: !!live };
  }
  function track1(src, nodes) { liveVoices++; src.onended = () => { liveVoices = Math.max(0, liveVoices - 1); disc(nodes); }; }
  function env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(peak, 0.0002), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function sf(X, f) { return Math.max(20, Math.min(X.nyq, f)); }
  // o: {t, f, f2, glide, type, a, d, g, detune, lp, pan}
  function tone(X, o) {
    if (X.live && liveVoices > MAX_SFX_VOICES) return;
    const c = X.c, t = o.t, a = o.a == null ? 0.003 : o.a, d = o.d == null ? 0.2 : o.d;
    const osc = c.createOscillator(); osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(sf(X, o.f), t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(sf(X, o.f2), t + (o.glide || d));
    if (o.detune) setP(osc.detune, o.detune);
    const g = c.createGain(); env(g, t, a, o.g, d);
    const nodes = [osc, g]; let head = g;
    osc.connect(g);
    if (o.lp) { const f = filt(c, 'lowpass', o.lp, 0.8); g.connect(f); head = f; nodes.push(f); }
    if (o.pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = o.pan; head.connect(p); head = p; nodes.push(p); }
    head.connect(X.out);
    osc.start(t); osc.stop(t + a + d + 0.05); if (X.live) track1(osc, nodes);
  }
  // o: {t, a, d, g, type, f, f2, glide, Q, pan}
  function nz(X, o) {
    if (X.live && liveVoices > MAX_SFX_VOICES) return;
    const c = X.c, t = o.t, a = o.a == null ? 0.002 : o.a, d = o.d == null ? 0.08 : o.d;
    const s = c.createBufferSource(); s.buffer = X.nb; s.loop = true;
    const f = c.createBiquadFilter(); f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(sf(X, o.f || 1000), t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(sf(X, o.f2), t + (o.glide || d));
    setP(f.Q, o.Q == null ? 1 : o.Q);
    const g = c.createGain(); env(g, t, a, o.g, d);
    s.connect(f); f.connect(g);
    const nodes = [s, f, g]; let head = g;
    if (o.pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = o.pan; g.connect(p); head = p; nodes.push(p); }
    head.connect(X.out);
    s.start(t, Math.random()); s.stop(t + a + d + 0.05); if (X.live) track1(s, nodes);
  }
  function bell(X, t, f, g, d) {
    tone(X, { t, f, d, g });
    tone(X, { t, f: f * 2.01, d: d * 0.5, g: g * 0.35 });
    tone(X, { t, f: f * 3.03, d: d * 0.25, g: g * 0.15 });
  }
  function brass(X, t, m, dur, g, bright) {
    const f = mtof(m);
    for (const det of [-8, 8]) tone(X, { t, f, type: 'sawtooth', detune: det, a: 0.015, d: dur, g: g * 0.5, lp: bright || 2600 });
    tone(X, { t, f: f / 2, type: 'square', a: 0.01, d: dur * 0.8, g: g * 0.2, lp: 900 });
  }
  function boom(X, t, f0, f1, d, g) { tone(X, { t, f: f0, f2: f1, glide: d * 0.6, d, g, a: 0.002 }); }

  const SFX = {
    tap(X, t) { tone(X, { t, f: 1750, type: 'triangle', d: 0.04, g: 0.55 }); tone(X, { t, f: 3500, d: 0.018, g: 0.2 }); nz(X, { t, d: 0.012, g: 0.25, f: 5000, Q: 2 }); },
    draw(X, t) { nz(X, { t, d: 0.14, g: 0.8, f: 1400, f2: 5200, Q: 1.6 }); tone(X, { t: t + 0.1, f: 2400, d: 0.03, g: 0.25, type: 'triangle' }); },
    flip(X, t) { nz(X, { t, d: 0.11, g: 0.7, f: 5200, f2: 1700, Q: 2 }); tone(X, { t: t + 0.07, f: 900, f2: 1500, glide: 0.04, d: 0.06, g: 0.3, type: 'triangle' }); },
    slam(X, t) {
      boom(X, t, 150, 36, 0.48, 1.0);
      tone(X, { t, f: 72, f2: 40, glide: 0.2, type: 'square', d: 0.22, g: 0.22, lp: 500 });
      nz(X, { t, d: 0.28, g: 0.8, type: 'lowpass', f: 1200, f2: 180, Q: 0.8 });
      nz(X, { t, d: 0.03, g: 0.55, type: 'highpass', f: 3000, Q: 0.7 });
    },
    hit(X, t) {
      boom(X, t, 210, 55, 0.15, 0.85);
      nz(X, { t, d: 0.08, g: 0.6, f: 1700, Q: 0.8 });
      tone(X, { t, f: 340, f2: 170, glide: 0.05, type: 'square', d: 0.06, g: 0.14, lp: 2500 });
    },
    edge(X, t) {
      SFX.hit(X, t);
      for (const [f, g] of [[1320, 0.16], [1985, 0.11], [2970, 0.07]]) tone(X, { t: t + 0.005, f, d: 0.28, g });
      nz(X, { t, d: 0.14, g: 0.32, type: 'highpass', f: 6000, Q: 0.7 });
    },
    shatter(X, t) {
      nz(X, { t, d: 0.38, g: 0.6, type: 'highpass', f: 2600, Q: 0.7 });
      boom(X, t, 180, 60, 0.12, 0.45);
      for (let i = 0; i < 14; i++) {
        const tt = t + Math.random() * 0.28, f = 2400 + Math.random() * 5200;
        tone(X, { t: tt, f, d: 0.05 + Math.random() * 0.12, g: 0.07 + Math.random() * 0.08, pan: Math.random() * 1.4 - 0.7 });
      }
    },
    heal(X, t) {
      [72, 76, 79, 84, 88].forEach((m, i) => { const f = mtof(m), tt = t + i * 0.055; tone(X, { t: tt, f, a: 0.006, d: 0.5, g: 0.2 }); tone(X, { t: tt, f: f * 2, d: 0.25, g: 0.05 }); });
      nz(X, { t, a: 0.1, d: 0.4, g: 0.08, type: 'highpass', f: 8000, Q: 0.5 });
    },
    guard(X, t) {
      boom(X, t, 170, 90, 0.1, 0.5);
      for (const [f, g, ty] of [[440, 0.12, 'square'], [622, 0.12, 'sine'], [1175, 0.1, 'sine'], [1765, 0.07, 'sine']]) tone(X, { t, f, d: 0.32, g, type: ty, lp: 4000 });
      nz(X, { t, d: 0.1, g: 0.35, f: 3000, Q: 4 });
    },
    bindReady(X, t) { [84, 88, 91, 93, 96, 100].forEach((m, i) => bell(X, t + i * 0.038, mtof(m), 0.2, 0.25)); nz(X, { t, a: 0.05, d: 0.25, g: 0.1, type: 'highpass', f: 9000 }); },
    bind(X, t) {
      boom(X, t, 120, 58, 0.14, 0.75);
      nz(X, { t, d: 0.03, g: 0.55, f: 2600, Q: 3 }); nz(X, { t: t + 0.075, d: 0.03, g: 0.45, f: 3400, Q: 3 });
      bell(X, t + 0.16, mtof(88), 0.22, 0.7); bell(X, t + 0.27, mtof(95), 0.2, 0.9);
    },
    catch(X, t) {
      brass(X, t, 67, 0.1, 0.5); brass(X, t + 0.11, 72, 0.1, 0.5); brass(X, t + 0.22, 76, 0.1, 0.55);
      for (const m of [72, 76, 79, 84]) brass(X, t + 0.33, m, 0.75, 0.42, 3400);
      boom(X, t + 0.33, 110, 50, 0.4, 0.6);
      [96, 100, 103].forEach((m, i) => bell(X, t + 0.4 + i * 0.06, mtof(m), 0.07, 0.4));
      nz(X, { t: t + 0.33, d: 0.9, g: 0.18, type: 'highpass', f: 5000, Q: 0.5 });
    },
    merge(X, t) {
      nz(X, { t, a: 0.4, d: 0.25, g: 0.4, f: 300, f2: 6000, glide: 0.55, Q: 2 });
      tone(X, { t, f: 200, f2: 1600, glide: 0.55, a: 0.3, d: 0.3, g: 0.1, type: 'triangle' });
      for (const m of [65, 69, 72, 76, 79]) { const f = mtof(m); tone(X, { t: t + 0.55, f, type: 'sawtooth', a: 0.01, d: 0.9, g: 0.08, lp: 3000, detune: -7 }); tone(X, { t: t + 0.55, f, type: 'sawtooth', a: 0.01, d: 0.9, g: 0.08, lp: 3000, detune: 7 }); }
      boom(X, t + 0.55, 140, 55, 0.3, 0.55);
      [89, 93, 96].forEach((m, i) => bell(X, t + 0.6 + i * 0.05, mtof(m), 0.08, 0.5));
    },
    cutin(X, t) {
      boom(X, t, 170, 38, 0.4, 1.0);
      nz(X, { t, d: 0.04, g: 0.6, type: 'highpass', f: 2500 });
      nz(X, { t, a: 0.005, d: 0.3, g: 0.45, type: 'highpass', f: 5200, f2: 9000, glide: 0.2, Q: 0.7 });
      tone(X, { t, f: 1900, f2: 300, glide: 0.16, type: 'sawtooth', d: 0.17, g: 0.12, lp: 6000 });
      for (const m of [50, 57, 62, 66, 69]) brass(X, t + 0.01, m, 0.36, 0.34, 4200);
      for (const f of [2800, 4150]) tone(X, { t: t + 0.01, f, d: 0.25, g: 0.06 });
    },
    win(X, t) {
      [[72, 0, 0.13], [76, 0.14, 0.13], [79, 0.28, 0.13]].forEach(([m, dt, d]) => brass(X, t + dt, m, d, 0.5));
      brass(X, t + 0.42, 84, 1.1, 0.55, 3600);
      for (const m of [60, 67, 72, 76]) brass(X, t + 0.42, m, 1.2, 0.3, 2600);
      boom(X, t + 0.42, 120, 45, 0.6, 0.7);
      nz(X, { t: t + 0.42, d: 1.3, g: 0.22, type: 'highpass', f: 4500, Q: 0.5 });
      [91, 96, 100, 103, 108].forEach((m, i) => bell(X, t + 0.5 + i * 0.07, mtof(m), 0.06, 0.5));
    },
    loss(X, t) {
      [[67, 0, 0.3], [63, 0.3, 0.3], [62, 0.6, 0.3]].forEach(([m, dt, d]) => brass(X, t + dt, m, d, 0.4, 1300));
      for (const m of [48, 55, 60, 63]) brass(X, t + 0.9, m, 0.9, 0.3, 1000);
      boom(X, t + 0.9, 90, 38, 0.7, 0.65);
      tone(X, { t: t + 0.9, f: 400, f2: 120, glide: 0.8, type: 'sawtooth', a: 0.05, d: 0.8, g: 0.07, lp: 1200 });
    },
    flee(X, t) {
      nz(X, { t, d: 0.4, g: 0.45, f: 3200, f2: 380, glide: 0.35, Q: 1.5 });
      [880, 660, 440].forEach((f, i) => tone(X, { t: t + i * 0.08, f, type: 'square', d: 0.07, g: 0.13, lp: 3000 }));
    },
    clockTick(X, t) { tone(X, { t, f: 1900, type: 'triangle', d: 0.03, g: 0.3 }); nz(X, { t, d: 0.015, g: 0.18, f: 4200, Q: 6 }); },
    clockWarn(X, t) { tone(X, { t, f: 988, type: 'square', d: 0.09, g: 0.36, lp: 5000 }); tone(X, { t: t + 0.11, f: 1319, type: 'square', d: 0.1, g: 0.36, lp: 5000 }); },
    coin(X, t) {
      tone(X, { t, f: 1047, type: 'triangle', d: 0.05, g: 0.3 });
      tone(X, { t: t + 0.055, f: 1568, type: 'triangle', d: 0.28, g: 0.3 });
      tone(X, { t: t + 0.055, f: 3136, d: 0.12, g: 0.08 });
    },
    error(X, t) { tone(X, { t, f: 150, type: 'sawtooth', d: 0.09, g: 0.5, lp: 1600 }); tone(X, { t: t + 0.12, f: 118, type: 'sawtooth', d: 0.15, g: 0.5, lp: 1400 }); }
  };
  const DUCK = { cutin: [0.45, 0.7], catch: [0.5, 1.1], win: [0.45, 1.8], loss: [0.5, 1.6], merge: [0.6, 1.2], slam: [0.8, 0.25] };

  // ===================================================================================================
  // Live engine
  // ===================================================================================================
  const MUSIC_BASE = 0.7, SFX_BASE = 1.0, XFADE = 0.8;
  const E = {
    ctx: null, nodes: null, sx: null, vol: { music: 0.7, sfx: 0.9 }, userPaused: false, hidden: false,
    wantKey: null, cur: null, flags: { dawn: false, clock: false, storm: false }, stormNode: null,
    bufs: {}, jobs: {}, queue: [], busy: false, prefetched: false, errors: []
  };
  function buildGraph(c) {
    const comp = c.createDynamicsCompressor();
    setP(comp.threshold, -10); setP(comp.knee, 6); setP(comp.ratio, 5); setP(comp.attack, 0.003); setP(comp.release, 0.2);
    const master = gainN(c, 0.95); comp.connect(master); master.connect(c.destination);
    const duck = gainN(c, 1); duck.connect(comp);
    const musicG = gainN(c, 0); musicG.connect(duck);
    const sfxG = gainN(c, 0); sfxG.connect(comp);
    return { comp, master, duck, musicG, sfxG };
  }
  function volGain(v, base) { return base * v * v; }
  function applyVolume(now) {
    const n = E.nodes; if (!n) return;
    n.musicG.gain.setTargetAtTime(volGain(E.vol.music, MUSIC_BASE), now, 0.05);
    n.sfxG.gain.setTargetAtTime(volGain(E.vol.sfx, SFX_BASE), now, 0.03);
  }
  function running() { return !!E.ctx && E.ctx.state === 'running'; }
  function tryResume() {
    const c = E.ctx;
    if (!c || E.userPaused || E.hidden || c.state === 'running' || c.state === 'closed' || typeof c.resume !== 'function') return;
    try { const p = c.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
  }
  function trySuspend() {
    const c = E.ctx;
    if (!c || c.state !== 'running' || typeof c.suspend !== 'function') return;
    try { const p = c.suspend(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
  }
  // Music renders at 32 kHz (16 kHz bandwidth): about 30% less CPU and memory than 44.1/48 kHz, and the buffers
  // play back resampled to the device rate.
  const RENDER_RATE = 32000;
  function renderRate() { return RENDER_RATE; }
  function isBattle(k) { return !!k && k.indexOf('battle-') === 0; }
  function seasonOf(k) { return k.replace(/#intro$/, '').slice(k.indexOf('-') + 1); }
  const THEMES = { capricorn: 1, aquarius: 1 };
  function keyFor(id, opts) {
    if (id === 'battle') { const s = opts && opts.season; return 'battle-' + (THEMES[s] ? s : 'capricorn'); }
    if (id === 'observatory') return 'home';
    if (id === 'home' || id === 'map') return id;
    return 'none';
  }
  function guessSeason() { // only used to prefetch; Capricorn ~22 Dec - 19 Jan, Aquarius ~20 Jan - 18 Feb
    const d = new Date(), m = d.getMonth() + 1, day = d.getDate();
    return (m === 1 && day >= 20) || (m === 2 && day <= 18) ? 'aquarius' : 'capricorn';
  }

  // render queue: one at a time; requested keys jump the queue, prefetches wait their turn with a gap
  function ensure(key, urgent) {
    if (E.bufs[key]) return Promise.resolve(E.bufs[key]);
    let j = E.jobs[key];
    if (!j) {
      j = E.jobs[key] = { key, urgent: !!urgent };
      j.p = new Promise((res, rej) => { j.res = res; j.rej = rej; });
      j.p.catch(() => {});
      if (urgent) E.queue.unshift(key); else E.queue.push(key);
    } else if (urgent && !j.urgent) {
      j.urgent = true; const i = E.queue.indexOf(key); if (i > 0) { E.queue.splice(i, 1); E.queue.unshift(key); }
    }
    pump();
    return j.p;
  }
  function pump() {
    if (E.busy || !E.queue.length || !E.ctx) return;
    if (!OAC() && E.queue[0] !== 'storm') { const k = E.queue.shift(); E.errors.push(k + ': no OfflineAudioContext'); E.jobs[k].rej(new Error('no OfflineAudioContext')); return pump(); }
    const key = E.queue.shift(), j = E.jobs[key];
    E.busy = true;
    renderKey(key, E.ctx, renderRate()).then(r => {
      E.bufs[key] = r; j.res(r);
      if (key === 'home' && !E.prefetched) { E.prefetched = true; prefetch(); }
      if (isBattle(key) && !/#intro$/.test(key)) evictOtherSeasons(seasonOf(key));
    }, e => { E.errors.push(key + ': ' + String(e && e.message || e)); delete E.jobs[key]; j.rej(e); })
      .then(() => {
        E.busy = false; refresh();
        const next = E.queue.length ? E.jobs[E.queue[0]] : null;
        setTimeout(pump, next && !next.urgent ? 700 : 0);
      });
  }
  // keep one season's battle music in memory: drop the other season's theme and layers (never the one playing)
  function evictOtherSeasons(keep) {
    for (const sx in THEMES) if (sx !== keep && !(E.cur && E.cur.key === 'battle-' + sx)) ['battle-', 'dawn-', 'clock-'].forEach(p => evict(p + sx));
  }
  function evict(key) { delete E.bufs[key]; delete E.bufs[key + '#intro']; if (E.jobs[key] && E.bufs[key] === undefined && E.queue.indexOf(key) < 0) delete E.jobs[key]; if (E.jobs[key + '#intro'] && E.queue.indexOf(key + '#intro') < 0) delete E.jobs[key + '#intro']; }
  // an urgent music request with nothing rendered: queue the full track, then its 4-bar quick start in front of it
  function ensureMusic(key) {
    if (E.bufs[key]) return;
    if (NORM[key] && !E.bufs[key + '#intro'] && !E.jobs[key]) ensure(key + '#intro', true); // starts at once
    ensure(key, true);
  }
  function prefetch() {
    const s = guessSeason();
    ensure('battle-' + s); ensure('map'); ensure('dawn-' + s); ensure('clock-' + s);
  }

  function holdAndRamp(param, now, to, dur) {
    try {
      if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
      else { const v = param.value; param.cancelScheduledValues(now); param.setValueAtTime(v, now); }
      param.linearRampToValueAtTime(to, now + dur);
    } catch (e) { setP(param, to); }
  }
  function stopTrack(tr, now, fade) {
    holdAndRamp(tr.g.gain, now, 0, fade);
    const tStop = now + fade + 0.05;
    try { tr.src.stop(tStop); } catch (e) { /* ignore */ }
    for (const k in tr.layers) { try { tr.layers[k].src.stop(tStop); } catch (e) { /* ignore */ } }
    const nodes = [tr.src, tr.g]; for (const k in tr.layers) nodes.push(tr.layers[k].src, tr.layers[k].g);
    setTimeout(() => disc(nodes), (fade + 0.3) * 1000);
  }
  // the full track finished while its quick-start loop plays: switch at the same position, sample-accurately
  function swapToFull() {
    const c = E.ctx, cur = E.cur, r = E.bufs[cur.key];
    const now = c.currentTime + 0.05, L = cur.r.loopEnd, p = ((now - cur.t0) % L + L) % L;
    const src = c.createBufferSource(); src.buffer = r.buffer; src.loop = true; src.loopStart = 0; src.loopEnd = r.loopEnd;
    src.connect(cur.g); src.start(now, p);
    const old = cur.src; try { old.stop(now); } catch (e) { /* ignore */ }
    setTimeout(() => disc([old]), 600);
    cur.src = src; cur.r = r; cur.partial = false; cur.t0 = now - p;
    delete E.bufs[cur.key + '#intro'];
  }
  function startTrack(key, r, partial) {
    const c = E.ctx, now = c.currentTime + 0.03;
    if (E.cur) stopTrack(E.cur, now, XFADE);
    const g = gainN(c, 0); g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(1, now + XFADE * 0.75);
    g.connect(E.nodes.musicG);
    const src = c.createBufferSource(); src.buffer = r.buffer; src.loop = true; src.loopStart = 0; src.loopEnd = r.loopEnd;
    src.connect(g); src.start(now, 0);
    E.cur = { key, src, g, t0: now, r, layers: {}, partial: !!partial };
    if (isBattle(key)) evictOtherSeasons(seasonOf(key));
  }
  function syncLayers() {
    const cur = E.cur; if (!cur || !isBattle(cur.key) || !E.ctx) return;
    const s = seasonOf(cur.key), c = E.ctx;
    for (const name of ['dawn', 'clock']) {
      const on = E.flags[name], L = cur.layers[name], key = name + '-' + s;
      if (on && !L) {
        const r = E.bufs[key];
        if (!r) { ensure(key, true); continue; }
        const now = c.currentTime + 0.03, off = ((now - cur.t0) % r.loopEnd + r.loopEnd) % r.loopEnd;
        const g = gainN(c, 0); g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(1, now + 0.25); g.connect(cur.g);
        const src = c.createBufferSource(); src.buffer = r.buffer; src.loop = true; src.loopStart = 0; src.loopEnd = r.loopEnd;
        src.connect(g); src.start(now, off);
        cur.layers[name] = { src, g };
      } else if (!on && L) {
        const now = c.currentTime;
        holdAndRamp(L.g.gain, now, 0, 0.4);
        try { L.src.stop(now + 0.5); } catch (e) { /* ignore */ }
        delete cur.layers[name];
      }
    }
  }
  function applyStorm() {
    if (!E.ctx) return;
    const c = E.ctx;
    if (E.flags.storm && !E.stormNode) {
      const r = E.bufs.storm;
      if (!r) { ensure('storm', true); return; }
      const now = c.currentTime + 0.03, g = gainN(c, 0);
      g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(0.55, now + 1.5); g.connect(E.nodes.musicG);
      const src = c.createBufferSource(); src.buffer = r.buffer; src.loop = true; src.loopStart = 0; src.loopEnd = r.loopEnd;
      src.connect(g); src.start(now, 0);
      E.stormNode = { src, g };
    } else if (!E.flags.storm && E.stormNode) {
      const n = E.stormNode, now = c.currentTime; E.stormNode = null;
      holdAndRamp(n.g.gain, now, 0, 1.5);
      try { n.src.stop(now + 1.6); } catch (e) { /* ignore */ }
    }
  }
  // bring playback in line with what is wanted (called after every request and every finished render)
  function refresh() {
    if (!E.ctx) return;
    const key = E.wantKey;
    if (!key || key === 'none') { if (E.cur) { stopTrack(E.cur, E.ctx.currentTime, XFADE); E.cur = null; } }
    else if (!E.cur || E.cur.key !== key) {
      const r = E.bufs[key], ri = E.bufs[key + '#intro'];
      if (r) startTrack(key, r);
      else if (ri) { startTrack(key, ri, true); ensure(key, true); }
      else ensureMusic(key);
    } else if (E.cur.partial && E.bufs[key]) swapToFull();
    if (E.cur && isBattle(E.cur.key)) { const s = seasonOf(E.cur.key); ensure('dawn-' + s); ensure('clock-' + s); }
    syncLayers();
    applyStorm();
  }

  function onVisibility() {
    E.hidden = document.visibilityState === 'hidden';
    if (E.hidden) trySuspend(); else tryResume();
  }
  function onGesture() { if (E.ctx && E.ctx.state !== 'running') tryResume(); }

  function init() {
    if (!HAS_DOM) return;
    if (E.ctx) { tryResume(); return; }
    const C = AC(); if (!C) return; // without OfflineAudioContext the music stays off but sound effects still work
    let c;
    try { c = new C({ latencyHint: 'interactive' }); } catch (e) { try { c = new C(); } catch (e2) { return; } }
    try {
      E.nodes = buildGraph(c); E.ctx = c; E.sx = sxRig(c, E.nodes.sfxG, true);
      // unlock output on old iOS: a tiny silent buffer inside the gesture
      const b = c.createBuffer(1, 1, c.sampleRate), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0);
    } catch (e) { try { c.close(); } catch (e2) { /* ignore */ } E.ctx = null; E.nodes = null; return; }
    E.hidden = document.visibilityState === 'hidden';
    applyVolume(c.currentTime);
    tryResume();
    try {
      document.addEventListener('visibilitychange', onVisibility);
      document.addEventListener('pointerdown', onGesture, { passive: true });
      document.addEventListener('touchend', onGesture, { passive: true });
    } catch (e) { /* ignore */ }
    const first = E.wantKey && E.wantKey !== 'none' ? E.wantKey : 'home';
    ensureMusic(first);
    if (first !== 'home') ensure('home');
    refresh();
  }
  function music(id, opts) {
    const key = keyFor(id, opts);
    if (key === E.wantKey) return;
    if (isBattle(key)) { E.flags.dawn = false; E.flags.clock = false; }
    E.wantKey = key;
    refresh();
  }
  function sfx(name) {
    const fn = SFX[name];
    if (!fn || !E.ctx || !running() || E.hidden || E.userPaused || E.vol.sfx <= 0) return;
    try {
      const t = E.ctx.currentTime + 0.005;
      fn(E.sx, t);
      const dk = DUCK[name];
      if (dk && E.cur) {
        const d = E.nodes.duck.gain;
        holdAndRamp(d, t, dk[0], 0.03);
        d.setTargetAtTime(1, t + dk[1], 0.25);
      }
    } catch (e) { /* never throw into the game */ }
  }
  function setVolume(v) {
    if (!v) return;
    if (v.music != null) E.vol.music = clamp01(v.music, E.vol.music);
    if (v.sfx != null) E.vol.sfx = clamp01(v.sfx, E.vol.sfx);
    if (E.ctx) applyVolume(E.ctx.currentTime);
  }

  SB.audio = {
    init,
    music,
    setDawn(on) { E.flags.dawn = !!on; if (E.ctx) syncLayers(); },
    setClockWarn(on) { E.flags.clock = !!on; if (E.ctx) syncLayers(); },
    storm(on) { E.flags.storm = !!on; if (E.ctx) applyStorm(); },
    sfx,
    setVolume,
    pause() { E.userPaused = true; trySuspend(); },
    resume() { E.userPaused = false; tryResume(); },
    get ready() { return !!E.ctx; },
    // for tests and the integrator: current state; the game never needs it
    state() {
      return {
        inited: !!E.ctx, ctxState: E.ctx ? E.ctx.state : 'none', want: E.wantKey, playing: E.cur ? E.cur.key : null,
        layers: E.cur ? Object.keys(E.cur.layers) : [], storm: !!E.stormNode, flags: Object.assign({}, E.flags),
        rendered: Object.keys(E.bufs).map(k => ({ key: k, ms: E.bufs[k].ms, seconds: +(E.bufs[k].loopEnd).toFixed(2) })),
        queue: E.queue.slice(), voices: liveVoices, errors: E.errors.slice()
      };
    },
    SFX_NAMES: Object.keys(SFX),
    _test: { DEFS, renderKey, renderDef, SFX, sxRig, buildGraph, stormData, MUSIC_BASE, SFX_BASE, volGain, E, makeRig, Mono, Chordy, Guitar, pad, ensVoice, track, noteNum }
  };
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
