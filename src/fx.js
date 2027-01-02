/* Skybind fx (agent D): animated night sky + weather on the bg canvas, bursts / sparks / numbers on the fg canvas,
   shake, bg flash and the heroine cut-in (plays only inside the band element it is given, never over the board).
   Rules: DPR capped at 2, glows pre-rendered to sprites (no per-frame shadowBlur), prefers-reduced-motion respected. */
(function (SB) {
  'use strict';
  const C = SB.COLORS || {};
  const OUT = '#140A33';
  const hasDOM = typeof document !== 'undefined' && typeof window !== 'undefined';
  const rnd = (a, b) => a + Math.random() * (b - a);
  const reduced = () => {
    try {
      if (SB.meta && SB.meta.state && SB.meta.state.settings && SB.meta.state.settings.reducedMotion) return true;
      return hasDOM && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (e) { return false; }
  };
  const elColor = el => el === 'air' ? '#22E6FF' : ((SB.ELEMENTS && SB.ELEMENTS[el] && SB.ELEMENTS[el].color) || C.magenta || '#FF2FB3');
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  let bg = null, fg = null, bx = null, gx = null, W = 0, H = 0, dpr = 1, raf = 0;
  let scene = { screen: null, sky: null, weather: 'mild' };
  let skyLayer = null, moonLayer = null, stars = [], figs = [], wx = [], clouds = [], meteor = null, nextMeteor = 0;
  let flashA = 0, flashCol = '#FFFFFF';
  const storm = { next: 0, a: 0, bolt: null };
  const parts = [], nums = [];
  const sprites = {};

  // ---------- pre-rendered sprites ----------
  function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
  function glowSprite(col, size, core) {
    const c = mkCanvas(size, size), x = c.getContext('2d'), r = size / 2;
    const g = x.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, '#FFFFFF'); g.addColorStop(core || 0.12, col); g.addColorStop(0.45, col + '55'); g.addColorStop(1, col + '00');
    x.fillStyle = g; x.fillRect(0, 0, size, size);
    return c;
  }
  function blobSprite(col, w, h, alpha) {
    const c = mkCanvas(w, h), x = c.getContext('2d');
    x.translate(w / 2, h / 2); x.scale(1, h / w);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, w / 2);
    g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.globalAlpha = alpha; x.fillStyle = g; x.beginPath(); x.arc(0, 0, w / 2, 0, Math.PI * 2); x.fill();
    return c;
  }
  function cloudSprite(w) {
    const h = w * 0.42, c = mkCanvas(w, h), x = c.getContext('2d');
    const puffs = [[0.2, 0.68, 0.18], [0.38, 0.5, 0.24], [0.6, 0.48, 0.26], [0.8, 0.64, 0.18], [0.5, 0.72, 0.22]];
    x.fillStyle = '#5B4BC4'; puffs.forEach(p => { x.beginPath(); x.arc(p[0] * w, p[1] * h + 3, p[2] * w * 0.9, 0, Math.PI * 2); x.fill(); });
    x.fillStyle = '#9C8CFF'; puffs.forEach(p => { x.beginPath(); x.arc(p[0] * w - 2, p[1] * h - 2, p[2] * w * 0.82, 0, Math.PI * 2); x.fill(); });
    x.fillStyle = '#D6CCFF'; puffs.slice(1, 3).forEach(p => { x.beginPath(); x.arc(p[0] * w - 5, p[1] * h - 6, p[2] * w * 0.45, 0, Math.PI * 2); x.fill(); });
    return c;
  }
  function flakeSprite(s) {
    const c = mkCanvas(s, s), x = c.getContext('2d'), r = s / 2;
    const g = x.createRadialGradient(r, r, 0, r, r, r); g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.55, '#FFFFFF'); g.addColorStop(0.75, 'rgba(191,248,255,0.8)'); g.addColorStop(1, 'rgba(34,230,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, s, s);
    return c;
  }
  function makeSprites() {
    if (sprites.ok || !hasDOM) return;
    sprites.white = glowSprite('#EAF6FF', 32, 0.1); sprites.gold = glowSprite('#FFC93C', 32, 0.1); sprites.cyan = glowSprite('#22E6FF', 32, 0.1); sprites.mag = glowSprite('#FF2FB3', 32, 0.1);
    sprites.bigGold = glowSprite('#FFC93C', 128, 0.08); sprites.bigWhite = glowSprite('#FFFFFF', 128, 0.1); sprites.bigMag = glowSprite('#FF2FB3', 128, 0.08); sprites.bigCyan = glowSprite('#22E6FF', 128, 0.08);
    sprites.fog = blobSprite('rgba(214,204,255,1)', 420, 180, 0.8); sprites.flake = flakeSprite(12);
    sprites.cloud = cloudSprite(220); sprites.moonHalo = glowSprite('#FFF0C8', 160, 0.05);
    sprites.ok = true;
  }

  // ---------- sizing ----------
  function resize() {
    if (!bg && !fg) return;
    dpr = Math.min(2, (window.devicePixelRatio || 1));
    W = Math.max(1, window.innerWidth); H = Math.max(1, window.innerHeight);
    [bg, fg].forEach(c => { if (!c) return; c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); });
    if (bx) bx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (gx) gx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildSky(); buildWeather();
    if (reduced()) drawBg(now());
  }

  // ---------- the night sky ----------
  function figures() { return (SB.art && SB.art.figures) || {}; }
  function buildSky() {
    if (!bg) return;
    makeSprites();
    skyLayer = mkCanvas(W * dpr, H * dpr);
    const x = skyLayer.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const warm = scene.weather === 'heat' || scene.weather === 'clear';
    const g = x.createLinearGradient(0, 0, 0, H);
    // v0.2.0: a brighter, more saturated anime night (deep indigo with hot magenta and electric blue nebulae)
    g.addColorStop(0, '#060824'); g.addColorStop(0.42, '#0D0B3A'); g.addColorStop(0.76, '#2C0F72'); g.addColorStop(1, warm ? '#A0137A' : '#4A16A8');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    const neb = [[0.16, 0.28, '#5B1CC8'], [0.84, 0.52, '#B0168E'], [0.36, 0.8, '#1446D8'], [0.72, 0.14, '#3A16A8'], [0.5, 0.5, '#2A0E7A']];
    neb.forEach(n => { x.globalAlpha = 0.62; x.drawImage(blobSprite(n[2], 420, 280, 1), n[0] * W - 210, n[1] * H - 140); });
    x.globalAlpha = 0.3; x.drawImage(sprites.bigMag, W * 0.6, H * 0.34, 300, 300); x.drawImage(sprites.bigCyan, -80, H * 0.58, 270, 270);
    x.globalAlpha = 1;
    const r = SB.util.rng(12345);
    for (let i = 0; i < Math.round(W * H / 2400); i++) { x.fillStyle = r() < 0.15 ? '#FFF0A8' : r() < 0.3 ? '#BFF8FF' : '#FFFFFF'; x.globalAlpha = 0.25 + r() * 0.45; const s = r() < 0.9 ? 1 : 1.6; x.fillRect(r() * W, r() * H, s, s); }
    x.globalAlpha = 1;
    stars = [];
    const n = Math.round(Math.min(110, W * H / 5000));
    for (let i = 0; i < n; i++) { const c = r(); stars.push({ x: r() * W, y: r() * H * 0.95, s: 4 + r() * 9, ph: r() * 6.28, sp: 0.6 + r() * 1.8, spr: c < 0.12 ? 'gold' : c < 0.25 ? 'cyan' : 'white' }); }
    // constellations: the Moon's star constellation big near the Moon, four more scattered
    const F = figures(), ids = Object.keys(F).filter(k => !/^(capricorn|scorpio)$/.test(k));
    const sky = scene.sky, moonStar = sky && sky.moon && sky.moon.star;
    const pick = [];
    const big = Math.min(W, H) * 0.012 + 3.4, small = Math.min(W, H) * 0.009 + 2.4;
    if (moonStar && F[moonStar]) pick.push({ id: moonStar, x: W * 0.5, y: H * 0.04, s: big, hi: true });
    const spots = [[0.04, 0.42], [0.66, 0.7], [0.06, 0.82], [0.72, 0.3]];
    let k = 0;
    for (const sp of spots) {
      if (!ids.length) break;
      let id = ids[Math.floor(r() * ids.length)];
      if (id === moonStar) id = ids[(ids.indexOf(id) + 1) % ids.length];
      pick.push({ id: id, x: sp[0] * W, y: sp[1] * H, s: small, hi: false, ph: k++ });
    }
    figs = pick.map(p => ({ hi: p.hi, ph: p.ph || 0, pts: F[p.id].map(q => [p.x + q[0] * p.s, p.y + q[1] * p.s]) }));
    // the Moon with its real phase
    moonLayer = null;
    if (sky && sky.moon) {
      const R = Math.max(14, Math.min(W, H) * 0.055), S = Math.ceil(R * 2 + 8);
      moonLayer = mkCanvas(S * dpr, S * dpr);
      const m = moonLayer.getContext('2d'); m.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cx = S / 2, cy = S / 2, lit = SB.util.clamp(sky.moon.lit != null ? sky.moon.lit : 0.5, 0, 1);
      const waxing = sky.moon.phaseAngle != null ? (((sky.moon.phaseAngle % 360) + 360) % 360) < 180 : !/waning|third|last/.test(sky.moon.phaseName || '');
      m.fillStyle = '#2A1468'; m.beginPath(); m.arc(cx, cy, R, 0, Math.PI * 2); m.fill();
      if (lit > 0.01) {
        m.fillStyle = '#FFF3C8'; m.beginPath();
        const tx = Math.max(0.01, R * Math.abs(1 - 2 * lit));
        // lit limb on the right while waxing (northern view), left while waning
        if (waxing) { m.arc(cx, cy, R, -Math.PI / 2, Math.PI / 2, false); m.ellipse(cx, cy, tx, R, 0, Math.PI / 2, -Math.PI / 2, lit < 0.5); }
        else { m.arc(cx, cy, R, -Math.PI / 2, Math.PI / 2, true); m.ellipse(cx, cy, tx, R, 0, Math.PI / 2, -Math.PI / 2, lit > 0.5); }
        m.fill();
        m.globalCompositeOperation = 'source-atop'; m.fillStyle = 'rgba(232,196,120,0.5)';
        [[-0.3, -0.2, 0.18], [0.25, 0.3, 0.14], [0.1, -0.4, 0.1]].forEach(c => { m.beginPath(); m.arc(cx + c[0] * R, cy + c[1] * R, c[2] * R, 0, Math.PI * 2); m.fill(); });
        m.globalCompositeOperation = 'source-over';
      }
      m.strokeStyle = '#FFC93C'; m.lineWidth = 1.5; m.beginPath(); m.arc(cx, cy, R + 0.5, 0, Math.PI * 2); m.stroke();
      moonLayer._S = S; moonLayer._lit = lit;
    }
  }

  // ---------- weather ----------
  function buildWeather() {
    wx = []; clouds = [];
    const k = scene.weather || 'mild', A = W * H / 100000;
    if (!W || W < 2) return;
    if (k === 'rain' || k === 'storm') for (let i = 0; i < Math.round((k === 'storm' ? 70 : 45) * A); i++) wx.push({ x: rnd(-50, W), y: rnd(-H, H), l: rnd(14, 28), v: rnd(700, 1100) });
    if (k === 'snow') for (let i = 0; i < Math.round(30 * A); i++) wx.push({ x: rnd(0, W), y: rnd(0, H), s: rnd(7, 15), v: rnd(30, 70), ph: rnd(0, 6.28) });
    if (k === 'wind') for (let i = 0; i < Math.round(9 * A); i++) wx.push({ x: rnd(-W, W), y: rnd(0, H), l: rnd(60, 160), v: rnd(500, 900), a: rnd(0.25, 0.6) });
    if (k === 'fog') for (let i = 0; i < 6; i++) wx.push({ x: rnd(-200, W), y: H * (0.22 + i * 0.13) - 90, v: rnd(8, 20) * (i % 2 ? 1 : -1), s: rnd(1, 1.8) });
    if (k === 'clouds' || k === 'storm' || k === 'rain') for (let i = 0; i < (k === 'clouds' ? 6 : 4); i++) clouds.push({ x: rnd(-200, W), y: rnd(0, H * 0.45), s: rnd(0.6, 1.3), v: rnd(6, 16) });
    if (k === 'heat') for (let i = 0; i < 9; i++) wx.push({ y: H * (0.4 + i * 0.07), ph: rnd(0, 6.28), a: rnd(0.16, 0.3) });
    storm.next = now() + rnd(1200, 3000); storm.a = 0;
  }
  function drawWeather(x, t, dt) {
    const k = scene.weather || 'mild';
    if (clouds.length) {
      x.globalAlpha = k === 'storm' ? 0.8 : 0.6;
      for (const c of clouds) { c.x += c.v * dt; if (c.x > W + 40) c.x = -240 * c.s; x.drawImage(sprites.cloud, c.x, c.y, 220 * c.s, 92 * c.s); }
      x.globalAlpha = 1;
    }
    if (k === 'rain' || k === 'storm') {
      x.strokeStyle = 'rgba(175,232,255,0.75)'; x.lineWidth = 1.7; x.lineCap = 'round'; x.beginPath();
      for (const d of wx) { d.y += d.v * dt; d.x += d.v * dt * 0.18; if (d.y > H) { d.y = rnd(-60, -10); d.x = rnd(-60, W); } x.moveTo(d.x, d.y); x.lineTo(d.x - d.l * 0.18, d.y - d.l); }
      x.stroke();
    }
    if (k === 'storm') {
      if (t > storm.next) {
        storm.a = 1; storm.next = t + rnd(2500, 6000);
        let xx = rnd(W * 0.15, W * 0.85), y = 0; const pts = [[xx, 0]];
        while (y < H * 0.55) { y += rnd(18, 40); xx += rnd(-26, 26); pts.push([xx, y]); }
        storm.bolt = pts;
      }
      if (storm.a > 0.01) {
        x.fillStyle = 'rgba(190,240,255,' + (storm.a * 0.35).toFixed(3) + ')'; x.fillRect(0, 0, W, H);
        if (storm.bolt && storm.a > 0.35) {
          x.lineJoin = 'round';
          x.strokeStyle = 'rgba(34,230,255,0.45)'; x.lineWidth = 9; x.beginPath(); storm.bolt.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.stroke();
          x.strokeStyle = '#FFFFFF'; x.lineWidth = 2.6; x.stroke();
        }
        storm.a *= Math.pow(0.02, dt);
      }
    }
    if (k === 'snow') {
      for (const f of wx) { f.y += f.v * dt; f.x += Math.sin(t / 900 + f.ph) * 18 * dt; if (f.y > H + 10) { f.y = -10; f.x = rnd(0, W); } x.drawImage(sprites.flake, f.x, f.y, f.s, f.s); }
    }
    if (k === 'wind') {
      x.lineCap = 'round'; x.lineWidth = 1.6;
      for (const s of wx) {
        s.x += s.v * dt; if (s.x > W + 40) { s.x = -s.l - rnd(0, W); s.y = rnd(0, H); }
        x.strokeStyle = 'rgba(234,246,255,' + Math.min(0.85, s.a + 0.2) + ')'; x.beginPath(); x.moveTo(s.x, s.y); x.quadraticCurveTo(s.x + s.l * 0.6, s.y - 8, s.x + s.l, s.y - 2); x.stroke();
      }
    }
    if (k === 'fog') {
      for (const f of wx) { f.x += f.v * dt; if (f.x > W + 100) f.x = -420 * f.s; if (f.x < -440 * f.s) f.x = W; x.drawImage(sprites.fog, f.x, f.y, 420 * f.s, 180 * f.s); }
      const g = x.createLinearGradient(0, H * 0.55, 0, H); g.addColorStop(0, 'rgba(201,195,255,0)'); g.addColorStop(1, 'rgba(214,204,255,0.5)');
      x.fillStyle = g; x.fillRect(0, H * 0.55, W, H * 0.45);
    }
    if (k === 'heat' || k === 'clear') {
      x.globalCompositeOperation = 'lighter'; x.globalAlpha = k === 'heat' ? 0.55 : 0.35; x.drawImage(sprites.bigGold, W * 0.5 - H * 0.45, H * 0.62, H * 0.9, H * 0.9); if (k === 'heat') { x.globalAlpha = 0.3; x.drawImage(sprites.bigMag, -W * 0.3, H * 0.6, W * 0.9, W * 0.9); x.drawImage(sprites.bigMag, W * 0.4, H * 0.66, W * 0.9, W * 0.9); } x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
      if (k === 'heat') {
        x.lineWidth = 3;
        for (const b of wx) {
          b.y -= 14 * dt; if (b.y < H * 0.35) b.y = H * 1.02;
          x.strokeStyle = 'rgba(255,122,90,' + b.a + ')'; x.beginPath();
          for (let xx = 0; xx <= W + 16; xx += 16) { const yy = b.y + Math.sin(xx / 34 + t / 420 + b.ph) * 5; xx ? x.lineTo(xx, yy) : x.moveTo(xx, yy); }
          x.stroke();
        }
      }
    }
  }

  // ---------- bg frame ----------
  let lastT = 0;
  function drawBg(t) {
    if (!bx || !skyLayer) return;
    const dt = Math.min(0.05, lastT ? Math.max(0, (t - lastT) / 1000) : 0.016); lastT = t;
    const still = reduced();
    const x = bx;
    x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1;
    x.drawImage(skyLayer, 0, 0, W, H);
    for (const f of figs) {
      const a = (f.hi ? 0.75 : 0.32) + (still ? 0 : Math.sin(t / 1400 + f.ph) * 0.12);
      x.strokeStyle = 'rgba(255,201,60,' + a.toFixed(3) + ')'; x.lineWidth = f.hi ? 1.6 : 1.1; x.lineJoin = 'round';
      x.beginPath(); f.pts.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.stroke();
      x.globalAlpha = Math.min(1, a + 0.25);
      for (const p of f.pts) { const s = f.hi ? 11 : 7; x.drawImage(f.hi ? sprites.gold : sprites.white, p[0] - s / 2, p[1] - s / 2, s, s); }
      x.globalAlpha = 1;
    }
    x.globalCompositeOperation = 'lighter';
    const dim = scene.screen === 'battle' ? 0.75 : 1;
    for (const s of stars) {
      const a = still ? 0.7 : 0.45 + 0.55 * Math.abs(Math.sin(t / 1000 * s.sp + s.ph));
      x.globalAlpha = a * dim; x.drawImage(sprites[s.spr], s.x - s.s / 2, s.y - s.s / 2, s.s, s.s);
    }
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    if (moonLayer) {
      const S = moonLayer._S, mx = W * 0.84 - S / 2, my = H * 0.06;
      x.globalAlpha = 0.35 + moonLayer._lit * 0.45; x.drawImage(sprites.moonHalo, mx + S / 2 - S * 1.4, my + S / 2 - S * 1.4, S * 2.8, S * 2.8); x.globalAlpha = 1;
      x.drawImage(moonLayer, mx, my, S, S);
    }
    if (!still) {
      if (!meteor && t > nextMeteor) { meteor = { x: rnd(W * 0.3, W), y: rnd(0, H * 0.35), vx: -rnd(380, 520), vy: rnd(140, 220), life: 0 }; nextMeteor = t + rnd(7000, 14000); }
      if (meteor) {
        meteor.life += dt; meteor.x += meteor.vx * dt; meteor.y += meteor.vy * dt;
        const a = Math.max(0, 1 - meteor.life / 1.1);
        x.strokeStyle = 'rgba(255,240,168,' + (a * 0.9).toFixed(3) + ')'; x.lineWidth = 2; x.lineCap = 'round';
        x.beginPath(); x.moveTo(meteor.x, meteor.y); x.lineTo(meteor.x - meteor.vx * 0.12, meteor.y - meteor.vy * 0.12); x.stroke();
        x.globalAlpha = a; x.drawImage(sprites.white, meteor.x - 7, meteor.y - 7, 14, 14); x.globalAlpha = 1;
        if (a <= 0) meteor = null;
      }
    }
    drawWeather(x, t, still ? 0 : dt);
    if (flashA > 0.01) {
      x.globalAlpha = flashA; x.fillStyle = flashCol; x.fillRect(0, 0, W, H); x.globalAlpha = 1;
      flashA *= Math.pow(0.004, Math.max(dt, 0.016));
    }
  }

  // ---------- fg particles ----------
  function add(p) { p.t0 = now(); parts.push(p); kick(); }
  function burst(x, y, kind) {
    if (!gx) return;
    makeSprites();
    const red = reduced(), M = red ? 0.5 : 1;
    kind = kind || 'slam';
    if (kind === 'slam') {
      add({ k: 'flash', x, y, r: 70, col: '#FFFFFF', d: 200 * M });
      add({ k: 'ring', x, y, r0: 10, r1: 80, w: 6, col: '#FFFFFF', d: 320 * M });
      if (!red) add({ k: 'speed', x, y, n: 14, r0: 34, r1: 110, col: '#FFFFFF', d: 260 });
      for (let i = 0; i < 14 * M; i++) { const a = rnd(0, 6.28), v = rnd(180, 420); add({ k: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, col: i % 3 ? '#FFFFFF' : '#FFC93C', l: rnd(8, 16), d: rnd(250, 420) * M }); }
    } else if (kind === 'bind') {
      add({ k: 'glow', x, y, s: 220, spr: 'bigGold', d: 700 * M });
      for (let i = 0; i < 3; i++) add({ k: 'ring', x, y, r0: 12, r1: 96 + i * 18, w: 7 - i * 2, col: i === 1 ? '#FFF0A8' : '#FFC93C', d: 620 * M, delay: i * 110 * M });
      add({ k: 'rune', x, y, r: 54, col: '#FFC93C', d: 700 * M });
      for (let i = 0; i < 18 * M; i++) { const a = i / (18 * M) * 6.28, v = rnd(120, 260); add({ k: 'star', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: rnd(5, 10), col: i % 3 ? '#FFC93C' : '#FFFFFF', d: rnd(500, 750) * M, g: 0 }); }
    } else if (kind === 'merge') {
      add({ k: 'flash', x, y, r: 90, col: '#FFFFFF', d: 260 * M });
      add({ k: 'glow', x, y, s: 260, spr: 'bigMag', d: 700 * M });
      add({ k: 'rays', x, y, n: 16, r: 170, cols: ['#FF2FB3', '#22E6FF', '#FFC93C'], spin: red ? 0 : 5, d: 850 * M, a: 1 });
      add({ k: 'ring', x, y, r0: 20, r1: 120, w: 6, col: '#22E6FF', d: 600 * M });
      add({ k: 'ring', x, y, r0: 10, r1: 90, w: 4, col: '#FF2FB3', d: 520 * M, delay: 120 * M });
      for (let i = 0; i < 22 * M; i++) { const a = i / (22 * M) * 6.28; add({ k: 'swirl', x, y, a, w: red ? 0 : 6, r0: 10, r1: rnd(80, 140), s: rnd(5, 9), col: ['#FF2FB3', '#22E6FF', '#FFC93C', '#FFFFFF'][i % 4], d: rnd(600, 850) * M }); }
    } else if (kind === 'shatter') {
      add({ k: 'flash', x, y, r: 50, col: '#BFF8FF', d: 160 * M });
      add({ k: 'ring', x, y, r0: 8, r1: 64, w: 4, col: '#22E6FF', d: 300 * M });
      for (let i = 0; i < 16 * M; i++) { const a = rnd(0, 6.28), v = rnd(140, 380); add({ k: 'shard', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, rot: rnd(0, 6.28), vr: rnd(-12, 12), s: rnd(6, 14), col: ['#FFFFFF', '#BFF8FF', '#22E6FF', '#FF2FB3'][i % 4], d: rnd(500, 750) * M, g: 900 }); }
    } else if (kind === 'win') {
      add({ k: 'glow', x, y, s: 360, spr: 'bigGold', d: 1100 * M });
      add({ k: 'rays', x, y, n: 18, r: 260, cols: ['#FFC93C', '#FFF0A8'], spin: red ? 0 : 1.2, d: 1300 * M });
      for (let i = 0; i < 46 * M; i++) { const a = rnd(0, 6.28), v = rnd(160, 520); add({ k: 'star', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 200, s: rnd(6, 12), col: ['#FFC93C', '#FF2FB3', '#22E6FF', '#FFFFFF'][i % 4], d: rnd(900, 1400) * M, g: 500 }); }
    }
  }
  function sparks(x, y, color) {
    if (!gx) return;
    makeSprites();
    const col = color || '#FFFFFF', red = reduced();
    for (let i = 0; i < (red ? 5 : 11); i++) { const a = rnd(0, 6.28), v = rnd(160, 360); add({ k: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, col: i % 2 ? col : '#FFFFFF', l: rnd(6, 13), d: rnd(220, 380) }); }
    if (!red) add({ k: 'speed', x, y, n: 8, r0: 18, r1: 64, col: col, d: 200 });
    add({ k: 'glow', x, y, s: 60, spr: col === '#FFC93C' ? 'gold' : col === '#22E6FF' ? 'cyan' : col === '#FF2FB3' ? 'mag' : 'white', d: 220 });
  }
  function speedLines(x, y, color) { if (!gx || reduced()) return; add({ k: 'speed', x, y, n: 16, r0: 40, r1: 150, col: color || '#FFFFFF', d: 300 }); }
  function number(x, y, text, color) {
    if (!gx) return;
    nums.push({ x, y, text: String(text), col: color || '#FFFFFF', t0: now(), d: 600 });
    kick();
  }
  const ease = t => 1 - Math.pow(1 - t, 3);
  function drawSparkle(x, px, py, s, col, a) {
    x.globalAlpha = Math.max(0, a); x.fillStyle = col; x.strokeStyle = OUT; x.lineWidth = 1;
    x.beginPath(); x.moveTo(px, py - s); x.quadraticCurveTo(px + s * 0.18, py - s * 0.18, px + s, py); x.quadraticCurveTo(px + s * 0.18, py + s * 0.18, px, py + s);
    x.quadraticCurveTo(px - s * 0.18, py + s * 0.18, px - s, py); x.quadraticCurveTo(px - s * 0.18, py - s * 0.18, px, py - s); x.fill(); x.stroke();
  }
  function drawFg(t) {
    const x = gx;
    x.clearRect(0, 0, W, H);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      const el = t - p.t0 - (p.delay || 0);
      if (el < 0) continue;
      const q = el / p.d;
      if (q >= 1) { parts.splice(i, 1); continue; }
      const e = ease(q), sec = el / 1000;
      x.globalAlpha = 1;
      switch (p.k) {
        case 'flash': x.globalAlpha = 0.9 * (1 - q); x.fillStyle = p.col; x.beginPath(); x.arc(p.x, p.y, p.r * (0.4 + 0.6 * e), 0, 6.283); x.fill(); break;
        case 'ring': x.globalAlpha = 1 - q; x.strokeStyle = p.col; x.lineWidth = Math.max(0.5, p.w * (1 - q)); x.beginPath(); x.arc(p.x, p.y, p.r0 + (p.r1 - p.r0) * e, 0, 6.283); x.stroke(); break;
        case 'glow': { x.globalCompositeOperation = 'lighter'; x.globalAlpha = (1 - q) * 0.9; const s = p.s * (0.6 + 0.4 * e); x.drawImage(sprites[p.spr] || sprites.white, p.x - s / 2, p.y - s / 2, s, s); x.globalCompositeOperation = 'source-over'; break; }
        case 'spark': { const px = p.x + p.vx * sec * (1 - q * 0.5), py = p.y + p.vy * sec * (1 - q * 0.5), v = Math.hypot(p.vx, p.vy) || 1; x.globalAlpha = 1 - q; x.strokeStyle = p.col; x.lineWidth = 2.2; x.lineCap = 'round'; x.beginPath(); x.moveTo(px, py); x.lineTo(px - p.vx / v * p.l, py - p.vy / v * p.l); x.stroke(); break; }
        case 'speed': { x.globalAlpha = 0.85 * (1 - q); x.strokeStyle = p.col; x.lineWidth = 2; x.lineCap = 'round'; x.beginPath(); for (let k = 0; k < p.n; k++) { const a = k / p.n * 6.283 + (k % 2) * 0.15, r0 = p.r0 + (p.r1 - p.r0) * e * 0.6, r1 = r0 + (p.r1 - p.r0) * (0.35 + 0.25 * (k % 3)) * (1 - q * 0.5); x.moveTo(p.x + Math.cos(a) * r0, p.y + Math.sin(a) * r0); x.lineTo(p.x + Math.cos(a) * r1, p.y + Math.sin(a) * r1); } x.stroke(); break; }
        case 'star': { const px = p.x + p.vx * sec * (1 - q * 0.4), py = p.y + p.vy * sec * (1 - q * 0.4) + 0.5 * (p.g || 0) * sec * sec; drawSparkle(x, px, py, p.s * (1 - q * 0.5), p.col, 1 - q); break; }
        case 'swirl': { const a = p.a + p.w * e, r = p.r0 + (p.r1 - p.r0) * e; drawSparkle(x, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, p.s * (1 - q * 0.6), p.col, 1 - q * q); break; }
        case 'shard': { const px = p.x + p.vx * sec, py = p.y + p.vy * sec + 0.5 * p.g * sec * sec, r = p.rot + p.vr * sec; x.save(); x.translate(px, py); x.rotate(r); x.globalAlpha = 1 - q * q; x.fillStyle = p.col; x.strokeStyle = OUT; x.lineWidth = 1.4; x.beginPath(); x.moveTo(0, -p.s); x.lineTo(p.s * 0.55, p.s * 0.5); x.lineTo(-p.s * 0.4, p.s * 0.3); x.closePath(); x.fill(); x.stroke(); x.restore(); break; }
        case 'rays': { x.save(); x.translate(p.x, p.y); x.rotate(p.spin * sec); x.globalAlpha = (p.a || 0.85) * (1 - q * q); const r = p.r * (0.3 + 0.7 * e); for (let k = 0; k < p.n; k++) { const a = k / p.n * 6.283, w = 0.11; x.fillStyle = p.cols[k % p.cols.length]; x.beginPath(); x.moveTo(Math.cos(a - w) * r * 0.2, Math.sin(a - w) * r * 0.2); x.lineTo(Math.cos(a) * r, Math.sin(a) * r); x.lineTo(Math.cos(a + w) * r * 0.2, Math.sin(a + w) * r * 0.2); x.closePath(); x.fill(); } x.restore(); break; }
        case 'rune': { x.save(); x.translate(p.x, p.y); x.rotate(e * 2.2); x.globalAlpha = 1 - q; x.strokeStyle = p.col; x.lineWidth = 2.4; x.beginPath(); x.arc(0, 0, p.r, 0, 6.283); x.stroke(); x.lineWidth = 3; x.beginPath(); for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283; x.moveTo(Math.cos(a) * (p.r - 6), Math.sin(a) * (p.r - 6)); x.lineTo(Math.cos(a) * (p.r + 6), Math.sin(a) * (p.r + 6)); } x.stroke(); x.restore(); break; }
      }
    }
    x.globalAlpha = 1;
    for (let i = nums.length - 1; i >= 0; i--) {
      const n = nums[i], q = (t - n.t0) / n.d;
      if (q >= 1) { nums.splice(i, 1); continue; }
      const sc = q < 0.18 ? 0.4 + (q / 0.18) * 1.1 : q < 0.32 ? 1.5 - ((q - 0.18) / 0.14) * 0.5 : 1;
      x.save(); x.translate(n.x, n.y - 34 * ease(q)); x.scale(sc, sc); x.globalAlpha = q > 0.7 ? 1 - (q - 0.7) / 0.3 : 1;
      x.font = '30px "Dela Gothic One", "Arial Black", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
      x.strokeStyle = OUT; x.lineWidth = 7; x.strokeText(n.text, 0, 0);
      x.fillStyle = n.col; x.fillText(n.text, 0, 0);
      x.restore();
    }
  }

  // ---------- loop ----------
  let fgDirty = false, lastBg = 0;
  const stats = { bgMs: 0, bgN: 0, fgMs: 0, fgN: 0 };
  function frame(t) {
    raf = 0;
    const still = reduced();
    // the sky runs at about 30 fps (twinkle and weather read fine), halving the full-screen redraw cost
    if (bx && (!still || flashA > 0.01 || storm.a > 0.01) && t - lastBg >= 30) { lastBg = t; const t0 = now(); drawBg(t); stats.bgMs += now() - t0; stats.bgN++; }
    if (gx) { if (parts.length || nums.length) { const t0 = now(); drawFg(t); stats.fgMs += now() - t0; stats.fgN++; fgDirty = true; } else if (fgDirty) { gx.clearRect(0, 0, W, H); fgDirty = false; } }
    const live = (bx && !still) || parts.length || nums.length || flashA > 0.01;
    if (live && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!hasDOM) return; if (!raf) raf = requestAnimationFrame(frame); }

  // ---------- shake, flash ----------
  function shake(el, strength) {
    if (!el || !el.animate || reduced()) return;
    const s = strength == null ? 6 : strength, k = [];
    for (let i = 0; i < 7; i++) { const f = 1 - i / 7; k.push({ transform: 'translate(' + (rnd(-1, 1) * s * f).toFixed(1) + 'px,' + (rnd(-1, 1) * s * f).toFixed(1) + 'px)' }); }
    k.push({ transform: 'translate(0,0)' });
    try { el.animate(k, { duration: 300, easing: 'linear' }); } catch (e) { /* ignore */ }
  }
  function flash(color) {
    flashCol = color || '#FFFFFF'; flashA = reduced() ? 0.3 : 0.65;
    kick();
  }

  // ---------- cut-in portraits, pre-rasterised so the cut-in never stalls on an SVG decode ----------
  const heroPre = {};
  function prepHero(id) {
    if (!hasDOM || !SB.art || !SB.art.portraitURI) return null;
    if (heroPre[id]) return heroPre[id];
    const uri = SB.art.portraitURI(id);
    if (!uri) return null;   // no embedded image: the cut-in shows its colour band only
    const rec = heroPre[id] = { img: new Image(), canvas: null };
    rec.img.onload = () => {
      try {
        const h = Math.round(240 * Math.min(2, window.devicePixelRatio || 1)), w = Math.round(h * 200 / 260);
        const c = mkCanvas(w, h), g = c.getContext('2d');
        if (!(SB.art.drawPortrait && SB.art.drawPortrait(g, rec.img, id, 'bust', w, h))) g.drawImage(rec.img, 0, 0, w, h);
        rec.canvas = c;
      } catch (e) { rec.canvas = null; }
    };
    rec.img.src = uri;
    return rec;
  }
  function prepAll(ids) { (ids || SB.HERO_ORDER || ['vivi', 'mizore', 'nyx', 'tomoe']).forEach(prepHero); }

  // ---------- cut-in (inside the band only) ----------
  function cutIn(bandEl, heroId, moveName, element, opts) {
    opts = opts || {};
    const dur = SB.ms('cutIn') || 900;
    if (!hasDOM || !bandEl) return new Promise(r => setTimeout(r, dur));
    const col = elColor(element || (SB.HEROINES && SB.HEROINES[heroId] && SB.HEROINES[heroId].element));
    const red = reduced();
    flash(col);
    const board = opts.boardEl || document.querySelector('.board, #board, .battle-board, [data-board]');
    if (board) shake(board, 7);
    const cs = getComputedStyle(bandEl);
    const restorePos = cs.position === 'static' ? bandEl.style.position : null;
    if (cs.position === 'static') bandEl.style.position = 'relative';
    const r = bandEl.getBoundingClientRect();
    const flip = opts.flip != null ? opts.flip : (r.top + r.height / 2 < window.innerHeight / 2);
    const ov = document.createElement('div');
    ov.className = 'sb-cutin' + (flip ? ' flip' : '');
    ov.style.setProperty('--ci', col);
    const hero = (SB.foeInfo && /^arch_/.test(heroId || '') ? SB.foeInfo(heroId) : null) || (SB.HEROINES && SB.HEROINES[heroId]) || { name: '' };
    // a drawn wide shot of this moment (finisher by default, or opts.shot such as 'vivi-bind') fills the whole band
    const wide = SB.art && SB.art.shot ? SB.art.shot(opts.shot || (heroId + '-finisher')) : null;
    if (wide) ov.classList.add('wide');
    const pre = wide ? null : prepHero(heroId);
    ov.innerHTML = '<div class="ci-bg"></div><div class="ci-lines"></div><div class="ci-slash"></div><div class="ci-hero"></div>' +
      '<div class="ci-name"><span>' + SB.util.esc(moveName || '') + '</span><small>' + SB.util.esc(hero.name || '') + '</small></div>';
    const holder = ov.querySelector('.ci-hero');
    if (wide) { const im = new Image(); im.decoding = 'async'; im.alt = ''; im.src = wide; holder.appendChild(im); }
    else if (pre && pre.canvas) { const c = mkCanvas(pre.canvas.width, pre.canvas.height); c.getContext('2d').drawImage(pre.canvas, 0, 0); holder.appendChild(c); }
    else if (pre) holder.appendChild(pre.img.cloneNode());
    bandEl.appendChild(ov);
    const nameEl = ov.querySelector('.ci-name span');
    const twoLines = r.height >= 90;
    const fs = Math.max(14, Math.min(r.height * (twoLines ? 0.21 : 0.3), 40));
    ov.querySelector('.ci-name').style.fontSize = fs + 'px';
    ov.querySelector('.ci-name small').style.fontSize = Math.max(11, Math.min(16, fs * 0.42)) + 'px';
    nameEl.style.display = 'block'; nameEl.style.overflow = 'hidden';
    nameEl.style.lineHeight = '1.5';   // Dela Gothic One's glyphs (descenders too) need about 1.5 em, or overflow:hidden cuts their tops
    if (SB.fitText) SB.fitText(nameEl, { max: fs, min: 12, lines: twoLines ? 2 : 1 });
    const heroEl = ov.querySelector('.ci-hero'), dir = flip ? 1 : -1;
    const anims = [];
    const A = (el, k, o) => { try { if (el && el.animate) anims.push(el.animate(k, o)); } catch (e) { /* ignore */ } };
    if (red) {
      A(ov, [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: dur, fill: 'forwards' });
    } else {
      A(ov.querySelector('.ci-bg'), [{ transform: 'skewY(-6deg) scaleY(0)' }, { transform: 'skewY(-6deg) scaleY(1.08)', offset: 0.1 }, { transform: 'skewY(-6deg) scaleY(1)', offset: 0.16 }, { transform: 'skewY(-6deg) scaleY(1)', offset: 0.86 }, { transform: 'skewY(-6deg) scaleY(0)' }], { duration: dur, fill: 'forwards', easing: 'ease-out' });
      A(ov.querySelector('.ci-lines'), [{ transform: 'translateX(0)' }, { transform: 'translateX(' + (dir * -30) + '%)' }], { duration: dur, fill: 'forwards' });
      A(ov.querySelector('.ci-slash'), [{ transform: 'rotate(-6deg) scaleX(0)', opacity: 1 }, { transform: 'rotate(-6deg) scaleX(1)', opacity: 1, offset: 0.12 }, { transform: 'rotate(-6deg) scaleX(1) scaleY(0.2)', opacity: 0, offset: 0.4 }, { transform: 'rotate(-6deg) scaleX(1) scaleY(0.2)', opacity: 0 }], { duration: dur, fill: 'forwards' });
      const hs = flip && !wide ? ' scaleX(-1)' : '';
      A(heroEl, [{ transform: 'translateX(' + (dir * 130) + '%)' + hs }, { transform: 'translateX(' + (dir * -4) + '%)' + hs, offset: 0.16 }, { transform: 'translateX(0%)' + hs, offset: 0.24 }, { transform: 'translateX(' + (dir * -6) + '%)' + hs, offset: 0.8 }, { transform: 'translateX(' + (dir * -160) + '%)' + hs }], { duration: dur, fill: 'forwards', easing: 'ease-out' });
      A(ov.querySelector('.ci-name'), [{ transform: 'translateY(-50%) translateX(' + (dir * -90) + '%) skewX(-12deg)', opacity: 0 }, { transform: 'translateY(-50%) translateX(' + (dir * 4) + '%) skewX(-12deg)', opacity: 1, offset: 0.22 }, { transform: 'translateY(-50%) translateX(0) skewX(-12deg) scale(1.06)', opacity: 1, offset: 0.3 }, { transform: 'translateY(-50%) translateX(0) skewX(-12deg) scale(1)', opacity: 1, offset: 0.82 }, { transform: 'translateY(-50%) translateX(' + (dir * 40) + '%) skewX(-12deg)', opacity: 0 }], { duration: dur, fill: 'forwards' });
    }
    return new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return; done = true;
        anims.forEach(a => { try { a.cancel(); } catch (e) { /* ignore */ } });
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        if (restorePos !== null) bandEl.style.position = restorePos;
        resolve();
      };
      ov.addEventListener('pointerdown', e => { e.stopPropagation(); finish(); });
      setTimeout(finish, dur);
    });
  }

  SB.fx = {
    init(bgCanvas, fgCanvas) {
      if (!hasDOM) return;
      bg = bgCanvas || document.getElementById('sky-bg'); fg = fgCanvas || document.getElementById('fx-fg');
      bx = bg && bg.getContext ? bg.getContext('2d') : null; gx = fg && fg.getContext ? fg.getContext('2d') : null;
      makeSprites();
      resize();
      setTimeout(() => prepAll(), 300);
      if (!SB.fx._bound) {
        SB.fx._bound = true;
        window.addEventListener('resize', resize);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
        if (window.matchMedia) { try { window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => { resize(); kick(); }); } catch (e) { /* old browsers */ } }
      }
      kick();
    },
    setScene(o) {
      o = o || {};
      const skyKey = s => s ? (s.date || '') + (s.moon ? s.moon.star + s.moon.lit : '') : '';
      const skyChanged = 'sky' in o && skyKey(o.sky) !== skyKey(scene.sky);
      const wChanged = 'weather' in o && (o.weather || 'mild') !== scene.weather;
      if ('screen' in o) scene.screen = o.screen;
      if ('sky' in o) scene.sky = o.sky;
      if ('weather' in o) scene.weather = o.weather || 'mild';
      if (bg && (skyChanged || wChanged)) { buildSky(); buildWeather(); }
      if (reduced() && bx) drawBg(now());
      kick();
    },
    burst, sparks, shake, flash, number, cutIn, speedLines,
    prepare: prepAll,
    stats() { return { bgMsAvg: stats.bgN ? +(stats.bgMs / stats.bgN).toFixed(2) : 0, fgMsAvg: stats.fgN ? +(stats.fgMs / stats.fgN).toFixed(2) : 0, frames: stats.bgN }; },
    get scene() { return scene; }
  };
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
