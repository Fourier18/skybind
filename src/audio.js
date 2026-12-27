/* Skybind audio (agent E). v0.3.2: the music is Joshua's own four Suno tracks (assets/music, plain MP3s that loop
   whole): Skybind Promise (title and menus, id pop), Thunderhead Charge (fights, metal), Crimson Eclipse (boss fights,
   jmetal), Starlit Overture (opening, results, wins, jpop). Sound effects are made in code with the Web Audio API.
   Older notes below describe the earlier synthesized music and are kept for history.

   Music: the four owner-approved instrumental clips from samples/music, built by SB.musicEngine (music-engine.js,
   generated from src/music/). Each clip is synthesised once per session the first time it is needed, kept as 16-bit
   PCM, and played as one looping AudioBufferSourceNode: the intro plays once, then the body loops between two bar
   lines (a 30 ms equal-power crossfade is baked in before the loop end, so the native loop is seamless).

   Screen -> clip map (from the calls ui.js makes):
     music('home') / ('map') / ('observatory') on home, map, shrine, observatory, deck, settings, odds, album
                                                      -> pop     "Skyline Promise"     modern pop, 120 BPM
     music('battle') in a wild, rival or friend fight (and the tutorial fight)
                                                      -> metal   "Thunderhead Charge"  heavy metal, 168 BPM
     music('battle') in the boss fight (Tomoe)        -> jmetal  "Crimson Eclipse"     J-metal, 190 BPM
     the first-launch tutorial screen (the opening), the expedition results screen, and a won fight (sfx('win')
     during a battle switches to it for the victory panel)
                                                      -> jpop    "Starlit Overture"    J-pop, 150 BPM
   The fight type is read from SB.ui.battle.mode (set by ui.js just before it calls music('battle')), the screen from
   SB.ui.cur.screen; music(id, { mode }) and music('victory' | 'opening' | 'results') also work directly.

   Rendering: lazily, one clip at a time. The first tap (init) renders the clip the next screen asks for; while a
   clip renders, the previous one keeps playing (or there is silence). The others render afterwards in idle time,
   never starting while a fight is on screen. The JS-heavy work (notes, strings, drums, mastering) runs in a blob
   Worker (without Workers, e.g. under a strict CSP, all of it runs on the main thread); the main thread only builds
   the OfflineAudioContext graphs and schedules nodes, with yields. In silence (the first clip) the three segments of
   a clip render in parallel; with music already playing they render one at a time (about a third of the peak
   memory and shorter main-thread tasks, ~1.6x the time). Headless Chrome, 4x CPU throttle, idle machine: 4-5 s per
   clip in parallel, 7-8.5 s one at a time, longest main-thread task from the music ~130 ms / ~65 ms.
   Memory: 16-bit PCM of all four clips ~27 MB (the clips are cut at their loop end, so the outros are not kept),
   plus one float AudioBuffer for the clip that is playing (<= 15.5 MB; two during a 0.6 s crossfade), instead of
   ~70 MB for four float clips. Converting PCM to an AudioBuffer takes a few ms per chunk, with yields.
   Layers: dawn (32nd hats + rising synth, 8 bars) and clock warning (16th hats + tick, 2 bars), tempo-locked to the
   battle clip; storm (rain + thunder, 20 s, free-running).

   Live graph: clip buffer -> clip gain -> music gain -> duck -> compressor -> master -> speakers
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
  let SOFT = null;
  function softCurve() { // y = tanh(2x): with a 0.5 pre-gain this is tanh(input), a gentle limiter
    if (SOFT) return SOFT;
    const n = 2048; SOFT = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; SOFT[i] = Math.tanh(2 * x); }
    return SOFT;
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
  const VEL = { X: 1.15, x: 1, o: 0.62, g: 0.32 };
  // pattern string over one bar (16 = 16ths, 32 = 32nds, 12 = 8th triplets ...)
  function pat(R, b, str, fn) {
    const n = str.length, st = 16 / n;
    for (let i = 0; i < n; i++) { const v = VEL[str[i]]; if (v) fn(R.T(b, i * st), v, i); }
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
  // Dawn and clock-warning layers, tempo-locked to the two battle clips (Thunderhead Charge: E minor, 168 BPM;
  // Crimson Eclipse: D minor, 190 BPM). Only hats, a tom tick, a rising saw and a noise sweep: no voices.
  const LAYER_CLIPS = { metal: { bpm: 168, rootPc: 4 }, jmetal: { bpm: 190, rootPc: 2 } };
  const DEFS = {};
  for (const id in LAYER_CLIPS) {
    DEFS['dawn-' + id] = dawnDef(id, LAYER_CLIPS[id].bpm, LAYER_CLIPS[id].rootPc);
    DEFS['clock-' + id] = clockDef(id, LAYER_CLIPS[id].bpm);
  }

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
  // maxBars: render only the first bars
  function renderDef(def, rate, maxBars) {
    const O = OAC();
    if (!O) return Promise.reject(new Error('no OfflineAudioContext'));
    const bars = Math.min(def.bars, maxBars || def.bars);
    const t0 = Date.now(), barSec = 240 / def.bpm, L = bars * barSec, tail = def.tail || 2.5;
    let oc;
    try { oc = new O(2, Math.round((L + tail) * rate), rate); }
    catch (e) { try { rate = 44100; oc = new O(2, Math.round((L + tail) * rate), rate); } catch (e2) { return Promise.reject(e2); } }
    const sr = oc.sampleRate, frames = Math.round(L * sr);
    return kitWarm(oc).then(() => new Promise((resolve, reject) => {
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
          const st = await postProcess(rb, frames, false);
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
  function renderKey(key, c, rate) {
    if (key === 'storm') return renderStorm(c, rate);
    const def = DEFS[key];
    if (!def) return Promise.reject(new Error('audio: unknown layer ' + key));
    return renderDef(def, rate, 0);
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
  const MUSIC_BASE = 0.7, SFX_BASE = 1.0, XFADE = 0.6;
  const CLIP_ORDER = ['pop', 'metal', 'jpop', 'jmetal']; // idle render order after the first clip
  const IDLE_GAP = 1500;
  const E = {
    ctx: null, nodes: null, sx: null, vol: { music: 0.7, sfx: 0.9 }, userPaused: false, hidden: false,
    wantKey: null, cur: null, flags: { dawn: false, clock: false, storm: false }, stormNode: null,
    pcm: {},      // clip id -> { L, R (Int16Array), frames, sr, loopStart, loopEnd, bpm, ms }
    bufs: {},     // layer / storm renders
    jobs: {}, queue: [], busy: false, failed: {}, errors: [], starting: null, idleTimer: null, conv: {}, switches: []
  };
  function buildGraph(c) {
    // v0.3.3: the music goes straight to the master; the compressor works on the sound effects only, and a gentle
    // safety limiter sits after the whole mix (it only touches peaks above -3 dB)
    const limiter = c.createDynamicsCompressor();
    setP(limiter.threshold, -3); setP(limiter.knee, 0); setP(limiter.ratio, 20); setP(limiter.attack, 0.003); setP(limiter.release, 0.1);
    limiter.connect(c.destination);
    const master = gainN(c, 0.95); master.connect(limiter);
    const comp = c.createDynamicsCompressor();
    setP(comp.threshold, -10); setP(comp.knee, 6); setP(comp.ratio, 5); setP(comp.attack, 0.003); setP(comp.release, 0.2);
    comp.connect(master);
    const duck = gainN(c, 1); duck.connect(master);
    const cueG = gainN(c, 1); cueG.connect(duck);           // v0.3.2 dawn / clock-warning cue: a level dip, no beat sync
    const musicG = gainN(c, 0); musicG.connect(cueG);
    const sfxG = gainN(c, 0); sfxG.connect(comp);
    return { comp, limiter, master, duck, cueG, musicG, sfxG };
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
  // layers render at 32 kHz (they are hats and a riser); the clips render at the engine's own 44.1 kHz
  const RENDER_RATE = 32000;
  const isBattle = k => k === 'metal' || k === 'jmetal';
  function uiState() { const U = SB.ui || {}; return { screen: U.cur && U.cur.screen, mode: U.battle && U.battle.mode }; }
  function keyFor(id, opts) {
    const u = uiState();
    if (id === 'battle') { const m = (opts && opts.mode) || u.mode; return m === 'boss' ? 'jmetal' : 'metal'; }
    if (id === 'title') return 'pop';
    if (id === 'victory' || id === 'opening' || id === 'results') return 'jpop';
    if (id === 'home' || id === 'map' || id === 'observatory') return u.screen === 'tutorial' || u.screen === 'results' || u.screen === 'stageclear' ? 'jpop' : 'pop';
    if (CLIP_ORDER.indexOf(id) >= 0) return id;
    return 'none';
  }

  // ---------------------------------------------------------------- render queue (one job at a time)
  // jobs: 'clip:<id>' (SB.musicEngine) and layer keys ('dawn-metal', 'clock-jmetal', 'storm'); requested jobs jump
  // the queue, idle prefetches wait their turn.
  function have(key) { return key.indexOf('clip:') === 0 ? !!E.pcm[key.slice(5)] : !!E.bufs[key]; }
  function ensure(key, urgent) {
    if (have(key) || E.failed[key]) return;
    if (E.jobs[key]) { if (urgent) { E.jobs[key].urgent = true; const i = E.queue.indexOf(key); if (i > 0) { E.queue.splice(i, 1); E.queue.unshift(key); } } return; }
    // a clip needed now stops an idle clip render at its next segment (it is rendered again later, in idle time)
    if (urgent && key.indexOf('clip:') === 0 && E.busy && E.busyKey && E.busyKey.indexOf('clip:') === 0 && E.jobs[E.busyKey] && !E.jobs[E.busyKey].urgent) E.jobs[E.busyKey].abort = true;
    E.jobs[key] = { key, t: Date.now(), urgent: !!urgent };
    if (urgent) E.queue.unshift(key); else E.queue.push(key);
    pump();
  }
  function runJob(key) {
    if (key.indexOf('clip:') === 0 && SB.MUSIC && SB.MUSIC.mp3 && SB.MUSIC.mp3[key.slice(5)]) return decodeClip(key.slice(5)).then(r => {
      E.pcm[r.id] = r;
      // the full-length songs are large once decoded: keep only the one wanted and the one playing
      for (const k in E.pcm) if (k !== r.id && k !== E.wantKey && !(E.cur && E.cur.key === k)) delete E.pcm[k];
    });
    if (key.indexOf('clip:') === 0) {
      const ME = SB.musicEngine;
      if (!ME || !ME.available) return Promise.reject(new Error('no music engine / OfflineAudioContext'));
      // with music already playing (or nothing waiting on it) render one segment at a time: ~1/3 of the peak memory
      // and shorter main-thread tasks, ~1.6x the wall-clock time; in silence, render the segments in parallel
      const job = E.jobs[key];
      return ME.clip(key.slice(5), { sequential: !!E.cur || !job.urgent, abort: () => !!job.abort && !job.urgent }).then(r => { E.pcm[r.id] = r; });
    }
    if (key !== 'storm' && !OAC()) return Promise.reject(new Error('no OfflineAudioContext'));
    return renderKey(key, E.ctx, RENDER_RATE).then(r => { E.bufs[key] = r; });
  }
  // Prerendered clip (SB.MUSIC, built from assets/music): decode the MP3, find the marker impulse that sits a known
  // number of frames before sample 0 (so decoder padding never shifts the loop points), and keep the clip itself.
  function decodeClip(id) {
    const M = SB.MUSIC, info = M.clips[id], t0 = Date.now();
    let u;
    try { const bin = atob(M.mp3[id]); u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); }
    catch (e) { return Promise.reject(e); }
    return new Promise((res, rej) => {
      let done = false; const ok = b => { if (!done) { done = true; res(b); } }, no = e => { if (!done) { done = true; rej(e || new Error('decode failed')); } };
      try { const p = E.ctx.decodeAudioData(u.buffer, ok, no); if (p && p.then) p.then(ok, no); } catch (e) { no(e); }
    }).then(buf => {
      // v0.3.2: Joshua's own Suno tracks ship as plain MP3s (raw): the whole song loops, no marker or trim
      if (info.raw) return { id, buffer: buf, frames: buf.length, sr: buf.sampleRate, loopStart: 0, loopEnd: buf.duration, bpm: 0, title: info.title, ms: Date.now() - t0, mode: 'mp3', markAt: 0 };
      const sr = buf.sampleRate, k = sr / info.sr, d0 = buf.getChannelData(0);
      const look = Math.min(buf.length, Math.round((M.pre - 400) * k)); // the marker and decoder padding only: never into the music
      let mi = 0, mv = 0;
      for (let i = 0; i < look; i++) { const v = Math.abs(d0[i]); if (v > mv) { mv = v; mi = i; } }
      const start = Math.max(0, Math.round(mi + (M.pre - M.mark) * k));
      const frames = Math.max(1, Math.min(buf.length - start, Math.round(info.frames * k)));
      const out = E.ctx.createBuffer(2, frames, sr);
      for (let ch = 0; ch < 2; ch++) {
        const src = buf.getChannelData(Math.min(ch, buf.numberOfChannels - 1)).subarray(start, start + frames);
        if (out.copyToChannel) out.copyToChannel(src, ch); else out.getChannelData(ch).set(src);
      }
      return { id, buffer: out, frames, sr, loopStart: info.loopStart, loopEnd: Math.min(info.loopEnd, frames / sr), bpm: info.bpm, title: info.title, ms: Date.now() - t0, mode: 'mp3', markAt: mi };
    });
  }
  function pump() {
    if (E.busy || !E.queue.length || !E.ctx) return;
    const key = E.queue.shift();
    E.busy = true; E.busyKey = key;
    runJob(key).catch(e => {
      const msg = String(e && e.message || e);
      if (msg === 'aborted') E.aborted = (E.aborted || 0) + 1; else { E.failed[key] = true; E.errors.push(key + ': ' + msg); }
    }).then(() => { delete E.jobs[key]; E.busy = false; E.busyKey = null; refresh(); if (E.queue.length) setTimeout(pump, 0); else scheduleIdle(); });
  }
  // idle prefetch of the clips not rendered yet: never starts while a fight is on screen (it waits for the next screen)
  function scheduleIdle() {
    if (E.idleTimer || !E.ctx || (SB.MUSIC && SB.MUSIC.mp3)) return;   // full songs decode when a screen asks for them
    const next = CLIP_ORDER.find(id => !E.pcm[id] && !E.failed['clip:' + id] && !E.jobs['clip:' + id]);
    if (!next) return;
    E.idleTimer = setTimeout(() => {
      E.idleTimer = null;
      if (E.busy || E.queue.length) return; // pump() calls scheduleIdle() again when it is done
      if (uiState().screen === 'battle' || E.hidden) { scheduleIdle(); return; }
      ensure('clip:' + next, false);
    }, IDLE_GAP);
  }

  // ---------------------------------------------------------------- playback
  // 16-bit PCM -> float AudioBuffer, in chunks with yields (about 1.5 M frames per clip)
  function clipBuffer(id) {
    if (E.conv[id]) return E.conv[id];
    const r = E.pcm[id], c = E.ctx;
    if (r && r.buffer) return Promise.resolve(r.buffer);
    const p = (async () => {
      const b = c.createBuffer(2, r.frames, r.sr), CH = 1 << 17, k = 1 / 32767;
      for (let ch = 0; ch < 2; ch++) {
        const d = b.getChannelData(ch), s = ch ? r.R : r.L;
        for (let a = 0; a < r.frames; a += CH) {
          const e = Math.min(r.frames, a + CH);
          for (let i = a; i < e; i++) d[i] = s[i] * k;
          if (e < r.frames) await yieldUI();
        }
      }
      return b;
    })();
    E.conv[id] = p;
    p.then(() => { delete E.conv[id]; }, () => { delete E.conv[id]; });
    return p;
  }
  function holdAndRamp(param, now, to, dur) {
    try {
      if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
      else { const v = param.value; param.cancelScheduledValues(now); param.setValueAtTime(v, now); }
      param.linearRampToValueAtTime(to, now + dur);
    } catch (e) { setP(param, to); }
  }
  // fade-out over dur in two linear segments (1 -> 0.707 -> 0): with the matching fade-in the crossfade keeps its power
  function fadeOut(param, now, dur) {
    try {
      let v = 1;
      if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
      else { v = param.value; param.cancelScheduledValues(now); param.setValueAtTime(v, now); }
      param.linearRampToValueAtTime(0.707 * (param.cancelAndHoldAtTime ? 1 : v), now + dur / 2);
      param.linearRampToValueAtTime(0, now + dur);
    } catch (e) { holdAndRamp(param, now, 0, dur); }
  }
  function stopTrack(tr, now, fade) {
    fadeOut(tr.g.gain, now, fade);
    const tStop = now + fade + 0.05;
    try { tr.src.stop(tStop); } catch (e) { /* ignore */ }
    for (const k in tr.layers) { try { tr.layers[k].src.stop(tStop); } catch (e) { /* ignore */ } }
    const nodes = [tr.src, tr.g]; for (const k in tr.layers) nodes.push(tr.layers[k].src, tr.layers[k].g);
    setTimeout(() => { disc(nodes); try { tr.src.buffer = null; } catch (e) { /* some browsers refuse; the node is gone anyway */ } }, (fade + 0.3) * 1000);
  }
  function startTrack(key, buf) {
    const c = E.ctx, now = c.currentTime + 0.03, r = E.pcm[key];
    const had = E.cur ? E.cur.key : null;
    if (E.cur) stopTrack(E.cur, now, XFADE);
    const g = gainN(c, 0), gp = g.gain;
    gp.setValueAtTime(0, now);
    if (had) { gp.linearRampToValueAtTime(0.707, now + XFADE / 2); gp.linearRampToValueAtTime(1, now + XFADE); }
    else gp.linearRampToValueAtTime(1, now + 0.25); // first clip: a short fade-in
    g.connect(E.nodes.musicG);
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true; src.loopStart = r.loopStart; src.loopEnd = r.loopEnd;
    src.connect(g); src.start(now, 0);
    E.cur = { key, src, g, t0: now, r, layers: {} };
    E.switches.push({ from: had, to: key, at: +now.toFixed(3), xfade: had ? XFADE : 0.25 });
    if (E.switches.length > 40) E.switches.shift();
  }
  function startClip(key) {
    if (E.starting) return; // the start in flight calls refresh() when it is done, which picks up the newest wish
    E.starting = key;
    clipBuffer(key).then(buf => {
      E.starting = null;
      if (E.ctx && E.wantKey === key && !(E.cur && E.cur.key === key)) startTrack(key, buf);
      refresh();
    }, e => { E.starting = null; E.failed['clip:' + key] = true; E.errors.push(key + ': ' + String(e && e.message || e)); refresh(); });
  }
  // v0.3.2: the music is Joshua's own Suno tracks, whose tempos the old beat-locked dawn and clock layers can't follow.
  // Dawn and the clock warning now dip the music level instead (the clock's tick sound effects stay on top).
  function syncLayers() {
    if (!E.ctx || !E.nodes || !E.nodes.cueG) return;
    const c = E.ctx, now = c.currentTime;
    const target = (E.flags.dawn ? 0.85 : 1) * (E.flags.clock ? 0.75 : 1);
    try { E.nodes.cueG.gain.cancelScheduledValues(now); E.nodes.cueG.gain.setTargetAtTime(target, now, 0.12); } catch (e) { /* ignore */ }
  }
  function applyStorm() {
    if (!E.ctx) return;
    const c = E.ctx;
    if (E.flags.storm && !E.stormNode) {
      const r = E.bufs.storm;
      if (!r) { ensure('storm', !E.queue.length); return; }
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
      if (E.pcm[key]) startClip(key);
      else ensure('clip:' + key, true); // the clip playing now (if any) keeps playing until this one is ready
    }
    syncLayers();
    applyStorm();
  }

  function onVisibility() {
    E.hidden = document.visibilityState === 'hidden';
    if (E.hidden) trySuspend(); else tryResume();
  }
  function onGesture() {
    if (!E.ctx || E.ctx.state === 'running') return;
    // old iOS unlocks output only from a sound started inside the gesture
    try { const c = E.ctx, b = c.createBuffer(1, 1, c.sampleRate), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } catch (e) { /* ignore */ }
    tryResume();
  }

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
      document.addEventListener('pointerdown', onGesture, { passive: true, capture: true });
      document.addEventListener('touchstart', onGesture, { passive: true, capture: true });
      document.addEventListener('touchend', onGesture, { passive: true, capture: true });
      document.addEventListener('keydown', onGesture, { capture: true });
      document.addEventListener('click', onGesture, { capture: true });
      if (c.addEventListener) c.addEventListener('statechange', () => { if (c.state === 'running') refresh(); });
    } catch (e) { /* ignore */ }
    // the tap that called init() usually opens a screen right after: start once that screen has asked for its clip
    // decode the title clip now (the context may still wait for the first tap); it starts the moment audio is allowed
    setTimeout(() => { if (!E.wantKey) E.wantKey = uiState().screen === 'title' || !uiState().screen ? 'pop' : keyFor('home'); refresh(); if (!(SB.MUSIC && SB.MUSIC.mp3)) scheduleIdle(); }, 0);
  }
  function setWant(key) {
    if (key === E.wantKey) return;
    if (isBattle(key)) { E.flags.dawn = false; E.flags.clock = false; }
    E.wantKey = key;
    refresh();
  }
  function music(id, opts) { setWant(keyFor(id, opts)); }
  function sfx(name) {
    if (name === 'win' && uiState().screen === 'battle') setWant('jpop'); // the victory panel gets the J-pop clip
    const fn = SFX[name];
    if (!fn || !E.ctx || !running() || E.hidden || E.userPaused || E.vol.sfx <= 0) return;
    try {
      const t = E.ctx.currentTime + 0.005;
      fn(E.sx, t);
      const dk = DUCK[name];
      if (dk && E.cur) {
        const d = E.nodes.duck.gain;
        holdAndRamp(d, t, Math.max(0.75, dk[0]), 0.12);   // shallow, slow dips under effects
        d.setTargetAtTime(1, t + Math.max(0.2, dk[1]), 0.4);
      }
    } catch (e) { /* never throw into the game */ }
  }
  function setVolume(v) {
    if (!v) return;
    if (v.music != null) E.vol.music = clamp01(v.music, E.vol.music);
    if (v.sfx != null) E.vol.sfx = clamp01(v.sfx, E.vol.sfx);
    if (E.ctx) applyVolume(E.ctx.currentTime);
  }
  function memoryMB() {
    let pcm = 0; for (const k in E.pcm) pcm += E.pcm[k].frames * (E.pcm[k].buffer ? 8 : 4);
    let lay = 0; for (const k in E.bufs) { const b = E.bufs[k].buffer; if (b) lay += b.length * b.numberOfChannels * 4; }
    const playing = E.cur ? E.cur.r.frames * 8 : 0;
    return { pcm: +(pcm / 1048576).toFixed(1), playing: +(playing / 1048576).toFixed(1), layers: +(lay / 1048576).toFixed(1) };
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
        clips: Object.keys(E.pcm).map(k => ({ id: k, ms: E.pcm[k].ms, mode: E.pcm[k].mode, seconds: +(E.pcm[k].frames / E.pcm[k].sr).toFixed(2), loop: [+E.pcm[k].loopStart.toFixed(3), +E.pcm[k].loopEnd.toFixed(3)] })),
        rendered: Object.keys(E.bufs), queue: E.queue.slice(), busy: E.busy, busyKey: E.busyKey || null, aborted: E.aborted || 0, switches: E.switches.slice(),
        musicGain: E.nodes ? E.nodes.musicG.gain.value : 0, memoryMB: memoryMB(), voices: liveVoices, errors: E.errors.slice()
      };
    },
    CLIPS: CLIP_ORDER.slice(),
    SFX_NAMES: Object.keys(SFX),
    _test: { DEFS, renderKey, renderDef, SFX, sxRig, buildGraph, stormData, MUSIC_BASE, SFX_BASE, XFADE, volGain, E, keyFor, makeRig, track, noteNum }
  };
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
