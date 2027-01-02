/* Skybind art (agent D): creatures, heroines, card frames, icons, logo, card back.
   Creatures, frames and icons are drawn in code as layered SVG with hard cel shading and thick dark outlines.
   Heroines (v0.2.0) are illustrated images (src/assets/heroines/, embedded by tools/build.js as SB.HERO_IMG),
   cropped through the HERO_CROP table; see the heroines section.
   API (contract section 8): SB.art.card, updateCard, creatureSVG, portrait(id, mood, crop), cardBack, icon, logo.
   Ids inside SVG strings use a '§' placeholder replaced by a unique prefix on every call, so many copies can sit inline. */
(function (SB) {
  'use strict';
  const C = SB.COLORS || {};
  const OUT = '#140A33';            // outline ink: deep violet-navy, never black-brown
  const GOLD = '#FFC93C', GOLDHI = '#FFF0A8', GOLDSH = '#F0782A';
  let uidN = 0, pn = 0;
  const tplCache = {};
  const uniq = tpl => { const p = 'sb' + (++uidN).toString(36) + 'x'; return tpl.replace(/§/g, p); };
  const f1 = n => Math.round(n * 10) / 10;

  // ---------- small svg helpers ----------
  // mirror absolute "x,y" pairs around x = 50 (or around cx)
  function mir(d, cx) { cx = cx == null ? 50 : cx; return d.replace(/(-?\d*\.?\d+),(-?\d*\.?\d+)/g, (m, x, y) => f1(2 * cx - parseFloat(x)) + ',' + y); }
  // cel-shaded filled shape: shadow tone everywhere, lit tone shifted up-left (clipped), optional extras, rim, outline
  function part(d, p, o) {
    o = o || {};
    const id = '§p' + (pn++);
    const sx = o.sx != null ? o.sx : -2.6, sy = o.sy != null ? o.sy : -3.2;
    const w = o.w != null ? o.w : 2.4;
    let s = '<defs><path id="' + id + '" d="' + d + '"/><clipPath id="' + id + 'c"><use href="#' + id + '"/></clipPath></defs>';
    s += '<use href="#' + id + '" fill="' + (p.s || p.b) + '"/>';
    s += '<g clip-path="url(#' + id + 'c)">';
    if (!o.flat) s += '<use href="#' + id + '" x="' + sx + '" y="' + sy + '" fill="' + p.b + '"/>';
    if (o.inner) s += o.inner;
    if (p.h && !o.noHi) s += '<use href="#' + id + '" x="' + (-sx * 0.55) + '" y="' + (-sy * 0.55) + '" fill="none" stroke="' + p.h + '" stroke-width="' + (o.hw || 1.6) + '" opacity="0.9"/>';
    if (p.r && !o.noRim) s += '<use href="#' + id + '" x="' + (sx * 0.5) + '" y="' + (sy * 0.5) + '" fill="none" stroke="' + p.r + '" stroke-width="' + (o.rw || 1.4) + '"/>';
    s += '</g>';
    if (w) s += '<use href="#' + id + '" fill="none" stroke="' + OUT + '" stroke-width="' + w + '" stroke-linejoin="round"/>';
    return s;
  }
  // stroke-built tube (horns, limbs, ribbons): outline, base, shade, highlight
  function tube(d, w, p, o) {
    o = o || {};
    const cap = o.cap || 'round';
    let s = '<path d="' + d + '" fill="none" stroke="' + OUT + '" stroke-width="' + (w + (o.ow || 2.6)) + '" stroke-linecap="' + cap + '" stroke-linejoin="round"/>';
    s += '<path d="' + d + '" fill="none" stroke="' + (p.s || p.b) + '" stroke-width="' + w + '" stroke-linecap="' + cap + '" stroke-linejoin="round"/>';
    s += '<path d="' + d + '" fill="none" stroke="' + p.b + '" stroke-width="' + (w * 0.62) + '" stroke-linecap="' + cap + '" stroke-linejoin="round" transform="translate(-0.6 -0.8)"/>';
    if (p.h) s += '<path d="' + d + '" fill="none" stroke="' + p.h + '" stroke-width="' + Math.max(0.8, w * 0.2) + '" stroke-linecap="round" transform="translate(-1 -1.3)" opacity="0.95"' + (o.dash ? ' stroke-dasharray="' + o.dash + '"' : '') + '/>';
    if (o.ridge) s += '<path d="' + d + '" fill="none" stroke="' + o.ridge + '" stroke-width="' + (w * 0.9) + '" stroke-dasharray="1.2 2.6" opacity="0.45"/>';
    return s;
  }
  // bumpy / spiky closed blob around an ellipse
  function blob(cx, cy, rx, ry, n, amp, rot, spike) {
    rot = rot || 0;
    let d = '';
    for (let i = 0; i <= n; i++) {
      const a = rot + (i / n) * Math.PI * 2;
      const x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
      if (i === 0) { d += 'M' + f1(x) + ',' + f1(y); continue; }
      const am = rot + ((i - 0.5) / n) * Math.PI * 2;
      const k = spike ? 1 + amp / Math.min(rx, ry) * 1.9 : 1 + amp / Math.min(rx, ry);
      const qx = cx + Math.cos(am) * rx * k, qy = cy + Math.sin(am) * ry * k;
      d += 'Q' + f1(qx) + ',' + f1(qy) + ' ' + f1(x) + ',' + f1(y);
    }
    return d + 'Z';
  }
  // star polygon (n points)
  function starPts(cx, cy, r1, r2, n, rot) {
    rot = rot == null ? -Math.PI / 2 : rot;
    let d = '';
    for (let i = 0; i < n * 2; i++) {
      const r = i % 2 ? r2 : r1, a = rot + (i / (n * 2)) * Math.PI * 2;
      d += (i ? 'L' : 'M') + f1(cx + Math.cos(a) * r) + ',' + f1(cy + Math.sin(a) * r);
    }
    return d + 'Z';
  }
  // flame with n tongues; base centre (cx, by), width w, height h; lean = tip offset
  function flame(cx, by, w, h, n, lean) {
    lean = lean || 0;
    const x0 = cx - w / 2;
    let d = 'M' + f1(x0) + ',' + f1(by);
    const pts = [];
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, mid = 1 - Math.abs(t - 0.5) * 1.4;
      pts.push([x0 + w * t + lean * mid, by - h * (0.55 + 0.45 * mid)]);
    }
    let prev = [x0, by];
    pts.forEach((p, i) => {
      const valley = i < n - 1 ? [x0 + w * (i + 1) / n + lean * 0.3, by - h * 0.35 * (1 - Math.abs((i + 1) / n - 0.5))] : [x0 + w, by];
      d += 'Q' + f1(prev[0] + (p[0] - prev[0]) * 0.2) + ',' + f1(p[1] + (by - p[1]) * 0.45) + ' ' + f1(p[0]) + ',' + f1(p[1]);
      d += 'Q' + f1(p[0] + (valley[0] - p[0]) * 0.15) + ',' + f1(p[1] + (valley[1] - p[1]) * 0.6) + ' ' + f1(valley[0]) + ',' + f1(valley[1]);
      prev = valley;
    });
    d += 'Q' + f1(cx) + ',' + f1(by + h * 0.18) + ' ' + f1(x0) + ',' + f1(by) + 'Z';
    return d;
  }
  // tapered lock / leaf / blade from root to tip
  function lock(rx, ry, tx, ty, w, bend) {
    const vx = tx - rx, vy = ty - ry, L = Math.hypot(vx, vy) || 1, nx = -vy / L, ny = vx / L;
    const b = bend || 0;
    const r1 = [rx + nx * w / 2, ry + ny * w / 2], r2 = [rx - nx * w / 2, ry - ny * w / 2];
    const a1 = [r1[0] + vx * 0.42 + nx * b, r1[1] + vy * 0.42 + ny * b], a2 = [r2[0] + vx * 0.42 + nx * b, r2[1] + vy * 0.42 + ny * b];
    const t1 = [tx - vx * 0.28 + nx * (b * 0.6 + w * 0.14), ty - vy * 0.28 + ny * (b * 0.6 + w * 0.14)], t2 = [tx - vx * 0.28 + nx * (b * 0.6 - w * 0.14), ty - vy * 0.28 + ny * (b * 0.6 - w * 0.14)];
    const P2 = q => f1(q[0]) + ',' + f1(q[1]);
    return 'M' + P2(r1) + 'C' + P2(a1) + ' ' + P2(t1) + ' ' + f1(tx) + ',' + f1(ty) + 'C' + P2(t2) + ' ' + P2(a2) + ' ' + P2(r2) + 'Z';
  }
  // solid fringe: outer arc over the crown, lower edge through tips and valleys (listed viewer-right to viewer-left)
  function fringe(crownY, edge, bow) {
    const R = edge[0], L = edge[edge.length - 1];
    let d = 'M' + L.join(',') + ' C' + (L[0] - 4) + ',' + (crownY + 24) + ' 74,' + crownY + ' 100,' + crownY + ' C126,' + crownY + ' ' + (R[0] + 4) + ',' + (crownY + 24) + ' ' + R.join(',');
    for (let i = 1; i < edge.length; i++) {
      const a = edge[i - 1], c = edge[i], mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2, dx = c[0] - a[0], dy = c[1] - a[1], LL = Math.hypot(dx, dy) || 1;
      d += ' Q' + f1(mx - dy / LL * bow) + ',' + f1(my + dx / LL * bow) + ' ' + c.join(',');
    }
    return d + 'Z';
  }
  const sparkle = (cx, cy, r, col) => '<path d="M' + cx + ',' + f1(cy - r) + 'Q' + f1(cx + r * 0.16) + ',' + f1(cy - r * 0.16) + ' ' + f1(cx + r) + ',' + cy + 'Q' + f1(cx + r * 0.16) + ',' + f1(cy + r * 0.16) + ' ' + cx + ',' + f1(cy + r) + 'Q' + f1(cx - r * 0.16) + ',' + f1(cy + r * 0.16) + ' ' + f1(cx - r) + ',' + cy + 'Q' + f1(cx - r * 0.16) + ',' + f1(cy - r * 0.16) + ' ' + cx + ',' + f1(cy - r) + 'Z" fill="' + (col || GOLDHI) + '" stroke="' + OUT + '" stroke-width="0.7"/>';
  const shadowE = (cx, cy, rx) => '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + f1(rx * 0.18) + '" fill="#0B0F2E" opacity="0.55"/>';
  const ln = (d, col, w, extra) => '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round"' + (extra || '') + '/>';


  // ---------- palettes ----------
  const P = {
    fire:  { b: '#FF5A36', s: '#D3205E', h: '#FFC27A', r: '#FFE07A' },
    fireD: { b: '#E8304A', s: '#9C1460', h: '#FF9A7A' },
    cream: { b: '#FFEACB', s: '#F59AA4', h: '#FFFFFF' },
    gold:  { b: GOLD, s: GOLDSH, h: GOLDHI },
    goldC: { b: GOLD, s: GOLDSH, h: GOLDHI, r: '#22E6FF' },
    hoof:  { b: '#5B3FD0', s: '#2E1C86', h: '#9C8CFF' },
    flameIn: { b: '#FFE14D', s: '#FF8A2E', h: '#FFFBD0' },
    earth: { b: '#38CE77', s: '#167E7E', h: '#B6FFB4', r: '#E6FF7A' },
    moss:  { b: '#86F25A', s: '#23A55A', h: '#E2FF9C' },
    mint:  { b: '#D6FFE4', s: '#7FD6C0', h: '#FFFFFF' },
    crystal: { b: '#4FF5E0', s: '#1E9FD8', h: '#E8FFFF', r: '#FFFFFF' },
    jade:  { b: '#1FAE86', s: '#0E5F78', h: '#8CFFD2' },
    air:   { b: '#F2FAFF', s: '#A7B6FF', h: '#FFFFFF', r: '#22E6FF' },
    airM:  { b: '#FFF2FB', s: '#D59BFF', h: '#FFFFFF', r: '#FF2FB3' },
    cyan:  { b: '#22E6FF', s: '#1E7BFF', h: '#CFFFFF' },
    mag:   { b: '#FF2FB3', s: '#A3137E', h: '#FFB3E6' },
    water: { b: '#2F8CFF', s: '#2433B8', h: '#9AE6FF', r: '#7FF6FF' },
    waterL:{ b: '#BFF0FF', s: '#6FA6FF', h: '#FFFFFF' },
    abyss: { b: '#2448D8', s: '#1A1A78', h: '#5FD8FF', r: '#22E6FF' },
    storm: { b: '#6A55D8', s: '#2F2384', h: '#B4A8FF', r: '#22E6FF' },
    cloud: { b: '#C9C3FF', s: '#7C6FE0', h: '#FFFFFF' },
    moon:  { b: '#EEE9FF', s: '#A899F0', h: '#FFFFFF', r: '#FFC93C' },
    moonIn:{ b: '#FF9AD5', s: '#D14FA8', h: '#FFE0F3' },
    star:  { b: '#3B1D9A', s: '#1A1050', h: '#8C7BFF', r: '#22E6FF' },
    starG: { b: '#6A3BE0', s: '#2C177E', h: '#B8A8FF', r: '#FFC93C' }
  };
  const IRIS = {
    gold: { b: '#FFB020', s: '#E2411E', h: '#FFF07A' },
    ember: { b: '#FF4A2E', s: '#8F0F4A', h: '#FFC07A' },
    jade: { b: '#3FD46B', s: '#0E6B6B', h: '#D2FF8A' },
    cyan: { b: '#22C8FF', s: '#2433B8', h: '#C8FFFF' },
    mag: { b: '#FF2FB3', s: '#6A0F7A', h: '#FFC0EC' },
    violet: { b: '#9C6BFF', s: '#3B1D7A', h: '#E6D6FF' },
    blue: { b: '#2F8CFF', s: '#1A1A78', h: '#AEEBFF' }
  };

  // ---------- creature rigs (v0.2.0: sleek anime monster designs, dynamic 3/4 poses facing right) ----------
  // Fierce anime eye: angled almond, tall iris, slit pupil, heavy upper lid that flicks past the outer corner.
  // side 1 = outer corner to the viewer's right.
  function feye(cx, cy, k, side, iris, o) {
    o = o || {};
    const id = '§f' + (pn++);
    const sc = 'M-1,0.15 C-0.55,-0.5 0.45,-0.74 1.3,-0.52 C0.95,0.28 0.3,0.56 -0.35,0.5 C-0.75,0.45 -0.98,0.32 -1,0.15Z';
    let s = '<g transform="translate(' + cx + ' ' + cy + ') scale(' + f1(k * side) + ' ' + k + ')">';
    s += '<defs><clipPath id="' + id + '"><path d="' + sc + '"/></clipPath></defs>';
    s += '<path d="' + sc + '" fill="' + (o.sclera || '#FFFFFF') + '"/>';
    s += '<g clip-path="url(#' + id + ')">';
    s += '<ellipse cx="0.18" cy="0.02" rx="0.52" ry="0.7" fill="' + iris.b + '"/>';
    if (o.glow) s += '<ellipse cx="0.18" cy="0.02" rx="0.62" ry="0.8" fill="none" stroke="' + o.glow + '" stroke-width="0.16"/>';
    s += '<ellipse cx="0.18" cy="-0.34" rx="0.56" ry="0.36" fill="' + iris.s + '"/>';
    s += '<ellipse cx="0.2" cy="0.42" rx="0.34" ry="0.18" fill="' + iris.h + '"/>';
    s += '<ellipse cx="0.2" cy="0.02" rx="' + (o.round ? 0.22 : 0.11) + '" ry="0.44" fill="' + OUT + '"/>';
    s += '<circle cx="-0.02" cy="-0.2" r="0.18" fill="#FFFFFF"/><circle cx="0.4" cy="0.26" r="0.08" fill="#FFFFFF"/>';
    s += '</g>';
    s += '<path d="M-1.18,0.12 C-0.62,-0.7 0.5,-0.94 1.6,-0.66 L1.28,-0.32 C0.5,-0.62 -0.5,-0.46 -1.18,0.12Z" fill="' + OUT + '"/>';
    s += '<path d="M0.95,0.3 L1.3,-0.08" stroke="' + OUT + '" stroke-width="0.16" stroke-linecap="round"/>';
    if (!o.noBrow) s += '<path d="M-1.32,-0.6 L1.12,-1.42 L1.02,-1.06 L-1.16,-0.36Z" fill="' + (o.brow || OUT) + '"/>';
    return s + '</g>';
  }
  // soft energy trail under a stroke
  const glow = (d, col, w, op) => '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round" opacity="' + (op || 0.35) + '"/>';
  const energy = (d, col, w) => glow(d, col, w * 3.2, 0.28) + ln(d, OUT, w + 1.8) + ln(d, col, w) + ln(d, '#FFFFFF', Math.max(0.5, w * 0.3));
  // a tier crest: gold diamond with a gem
  function crest(cx, cy, s, gem) {
    return part('M' + cx + ',' + f1(cy - 5 * s) + ' L' + f1(cx + 3.2 * s) + ',' + cy + ' L' + cx + ',' + f1(cy + 5 * s) + ' L' + f1(cx - 3.2 * s) + ',' + cy + 'Z', P.goldC, { w: 1.4 }) +
      part('M' + cx + ',' + f1(cy - 2.4 * s) + ' L' + f1(cx + 1.5 * s) + ',' + cy + ' L' + cx + ',' + f1(cy + 2.4 * s) + ' L' + f1(cx - 1.5 * s) + ',' + cy + 'Z', gem || P.cyan, { w: 0.9, sx: -0.6, sy: -0.8 });
  }
  const sc = (t, cx, cy, k) => '<g transform="translate(' + cx + ' ' + cy + ') scale(' + k + ') translate(' + (-cx) + ' ' + (-cy) + ')">' + t + '</g>';

  // tapered limb / body along points with widths (Catmull-Rom smoothed sides, rounded ends)
  function limb(pts, ws) {
    const n = pts.length, Ls = [], Rs = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      const w = ws[i] / 2;
      Ls.push([pts[i][0] - dy * w, pts[i][1] + dx * w]); Rs.push([pts[i][0] + dy * w, pts[i][1] - dx * w]);
    }
    const P2 = q => f1(q[0]) + ',' + f1(q[1]);
    const smooth = arr => {
      let d = '';
      for (let i = 1; i < arr.length; i++) {
        const p0 = arr[Math.max(0, i - 2)], p1 = arr[i - 1], p2 = arr[i], p3 = arr[Math.min(arr.length - 1, i + 1)];
        d += ' C' + P2([p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]) + ' ' + P2([p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]) + ' ' + P2(p2);
      }
      return d;
    };
    const ext = (p, q, w) => { const dx = p[0] - q[0], dy = p[1] - q[1], l = Math.hypot(dx, dy) || 1; return [p[0] + dx / l * w * 0.75, p[1] + dy / l * w * 0.75]; };
    return 'M' + P2(Ls[0]) + smooth(Ls) + ' Q' + P2(ext(pts[n - 1], pts[n - 2], ws[n - 1])) + ' ' + P2(Rs[n - 1]) + smooth(Rs.slice().reverse()) + ' Q' + P2(ext(pts[0], pts[1], ws[0])) + ' ' + P2(Ls[0]) + 'Z';
  }
  const hoof = (x, y, w, col) => part('M' + f1(x - w / 2) + ',' + f1(y - 2.6) + ' L' + f1(x + w / 2 + 0.6) + ',' + f1(y - 2.6) + ' L' + f1(x + w / 2 + 1.4) + ',' + f1(y + 0.8) + ' L' + f1(x - w / 2 - 0.6) + ',' + f1(y + 0.8) + 'Z', col || P.hoof, { w: 1.8, sx: -0.6, sy: -0.8 });

  // ARIES: fire ram. t1 prancing kid, t2 charging blaze ram (gold plate), t3 winged nova ram knight.
  function ramRig(t, pal) {
    pal = pal || {};
    const W = pal.body || P.fire, D = pal.dark || P.fireD, M = pal.face || { b: '#FFD27A', s: '#FF8A3C', h: '#FFF6D6' };
    const H = pal.horn || P.gold, IR = pal.iris || IRIS.gold, FL = pal.flame || P.flameIn;
    let s = '', g = '';
    s += shadowE(52, 92, t === 1 ? 22 : 30);
    s += sparkle(10, 22, 3.6) + sparkle(92, 12, 3, '#22E6FF') + sparkle(92, 70, 2.4, '#FF2FB3');
    if (t === 3) {
      const wing = 'M44,50 C36,34 22,22 4,18 C10,24 10,28 6,32 C14,32 16,36 12,40 C20,40 22,44 18,48 C26,48 30,52 30,58Z';
      g += part(wing, D, { w: 2.2, inner: ln('M40,50 C32,38 22,28 10,22', FL.b, 1.4) + ln('M36,54 C28,46 20,40 14,38', FL.b, 1) });
    }
    // tail flame
    g += part(lock(27, 58, 6, 40, 12, -4), W, { w: 2.2, inner: '<path d="' + lock(26, 57, 10, 44, 6, -3) + '" fill="' + FL.b + '"/>' }) + part(lock(27, 61, 6, 60, 8, 3), W, { w: 2 });
    // far legs (shadow side)
    g += part(limb([[34, 63], [30, 73], [33, 81], [31, 88]], [9, 6, 4.6, 4.2]), D, { w: 2.2 }) + hoof(31, 89, 5, P.hoof);
    g += part(limb([[58, 60], [59, 72], [57, 80], [58, 88]], [8, 5.6, 4.6, 4.2]), D, { w: 2.2 }) + hoof(58, 89, 5, P.hoof);
    // near legs (the body overlaps their tops)
    g += part(limb([[40, 61], [43, 72], [40, 80], [41, 88]], [14, 8.4, 6, 5.4]), W, { w: 2.4 }) + hoof(41, 89, 5.6);
    g += part(limb([[66, 57], [68, 70], [65, 79], [67, 88]], [12.4, 7.6, 5.8, 5.4]), W, { w: 2.4 }) + hoof(67, 89, 5.6);
    if (t >= 2) g += part('M37.6,82 L43.6,82 L43.4,85 L37.8,85Z', H, { w: 1.4 }) + part('M63.8,81.5 L69.6,81.5 L69.6,84.5 L64,84.5Z', H, { w: 1.4 });
    // body: deep chest, slim waist
    const body = 'M22,60 C22,52 28,48 36,49 C44,47 52,42 62,42 C72,42 77,50 75,58 C73,67 65,71 55,71 L38,72 C28,72 22,68 22,60Z';
    g += part(body, W, { w: 2.6, inner: ln('M28,67 C40,72 58,71 70,63', W.s, 2.6, ' opacity="0.5"') + ln('M40,52 C48,48 56,46 64,46', W.h, 1.2, ' opacity="0.7"') });
    if (t >= 2) g += part('M60,47 L72,48 L74,58 L66,66 L58,60Z', P.goldC, { w: 1.8, inner: ln('M63,50 L66,62', GOLDSH, 1) }) + crest(66, 56, 0.6, P.mag);
    // swept-back flame mane over the neck and shoulders
    const mane = t === 1 ? 'M66,56 C63,47 63,39 67,31 L57,22 C59,27 59,31 57,34 L46,28 C50,34 51,38 49,41 L37,38 C43,43 46,47 46,50 L36,53 C43,55 48,57 52,59Z'
      : 'M66,57 C62,47 62,38 67,29 L55,17 C57,23 57,28 55,32 L41,24 C46,31 47,36 45,40 L30,35 C37,41 41,46 41,50 L28,53 C37,56 45,58 51,60Z';
    g += part(mane, W, { w: 2.4, inner: '<path d="' + mane + '" transform="translate(62 54) scale(0.62) translate(-62 -54)" fill="' + FL.b + '"/>' + '<path d="' + mane + '" transform="translate(62 54) scale(0.32) translate(-62 -54)" fill="#FFFBD0"/>' });
    // head: big, angular, muzzle to the right
    const head = 'M60,39 C60,27 68,20 78,21 C86,22 91,28 94,35 C96,40 93,45 88,46 L80,47 C72,48 65,47 62,45Z';
    g += part(head, W, { w: 2.6, sx: -2, sy: -2.4, inner: '<path d="M82,29 C88,30 93,34 95,39 C94,44 90,46 83,47 C81,41 80,34 82,29Z" fill="' + M.b + '"/>' + '<path d="M84,44 C88,44 92,42 94,40" fill="none" stroke="' + M.s + '" stroke-width="1.4"/>' });
    g += '<path d="M92.6,37 L94.6,38.4" stroke="' + OUT + '" stroke-width="1.3" stroke-linecap="round"/>' + ln('M85.5,44.4 L91,43.4', OUT, 1.1);
    // ear
    g += part(lock(67, 30, 54, 30, 6, -2), W, { w: 1.6, inner: '<path d="' + lock(66, 30, 57, 30, 2.4, -1.4) + '" fill="' + M.s + '"/>' });
    // horns
    const hw = t === 1 ? 5 : t === 2 ? 6.2 : 6.8;
    const horn = t === 1 ? 'M71,26 C67,15 53,15 51,27 C50,36 60,39 63,32' : t === 2 ? 'M71,25 C65,11 47,11 45,27 C43,40 58,44 61,34 C62,30 58,28 56,31' : 'M71,24 C63,7 41,8 39,27 C37,43 55,47 59,36 C61,31 56,28 54,32';
    if (t >= 2) g += part(flame(52, 16, 16, 14, 3, -5), W, { w: 1.8, inner: '<path d="' + flame(52, 16, 9, 8, 2, -3) + '" fill="' + FL.b + '"/>' });
    g += tube(horn, hw, H, { ridge: GOLDSH });
    g += tube(t === 1 ? 'M78,23 L83,14' : 'M78,22 L87,8', t === 1 ? 3 : 3.8, H);
    g += part(flame(76, 25, 10, t === 1 ? 10 : 13, 3, 3), W, { w: 1.6, inner: '<path d="' + flame(76, 25, 5, 6, 2, 2) + '" fill="' + FL.b + '"/>' });
    g += feye(81.5, 32.5, t === 3 ? 4.1 : 4.4, 1, t === 3 ? IRIS.cyan : IR, { glow: t === 3 ? '#22E6FF' : null });
    if (t === 3) g += crest(72, 16, 1, P.mag) + energy('M10,86 C22,80 30,88 42,82', FL.b, 1.4) + energy('M74,92 C80,88 88,92 96,86', '#22E6FF', 1.2);
    s += t === 1 ? sc(g, 54, 62, 0.88) : g;
    return s;
  }

  // TAURUS: earth bull. t1 leaf-crested calf, t2 grove bull with vines, t3 crystal-armoured titan.
  function bullRig(t, pal) {
    pal = pal || {};
    const W = pal.body || P.earth, D = pal.dark || P.jade, MO = pal.moss || P.moss, MU = pal.muzzle || P.mint, H = pal.horn || (t === 3 ? P.crystal : P.gold);
    const IR = pal.iris || (t === 3 ? IRIS.gold : IRIS.jade);
    let s = '', g = '';
    s += shadowE(50, 92, t === 1 ? 24 : 36);
    s += sparkle(8, 22, 3.4, '#22E6FF') + sparkle(92, 12, 3) + sparkle(8, 70, 2.4);
    if (t === 3) [[26, 50, 16, 26], [36, 44, 30, 18], [48, 40, 46, 12], [60, 40, 64, 16]].forEach(([x, y, tx, ty]) => { g += part('M' + (x - 5) + ',' + (y + 3) + ' L' + tx + ',' + ty + ' L' + (x + 5) + ',' + (y + 2) + 'Z', P.crystal, { w: 1.8, sx: -1.2, sy: -1.4 }); });
    // tail
    g += tube('M18,60 C9,62 7,72 11,78', 2.8, D) + part(t >= 2 ? lock(11, 76, 5, 88, 6, 2) : lock(11, 76, 8, 84, 4.5, 1), MO, { w: 1.6 });
    // far legs
    g += part(limb([[30, 68], [28, 79], [28, 88]], [12, 8.4, 7.6]), D, { w: 2.2 }) + hoof(28, 89.5, 8.4, P.hoof);
    g += part(limb([[64, 68], [67, 79], [68, 88]], [12, 8.4, 7.6]), D, { w: 2.2 }) + hoof(68, 89.5, 8.4, P.hoof);
    // near legs: thick thighs (the body overlaps their tops)
    g += part(limb([[38, 64], [40, 78], [39, 88]], [17, 10.6, 9.4]), W, { w: 2.6 }) + hoof(39, 89.5, 10);
    g += part(limb([[70, 62], [72, 77], [73, 88]], [16, 10.4, 9.4]), W, { w: 2.6 }) + hoof(73, 89.5, 10);
    if (t >= 2) g += part('M33.6,80 L44.4,80 L44.2,83.4 L33.8,83.4Z', P.gold, { w: 1.4 }) + part('M67.6,80 L78.4,80 L78.4,83.4 L67.8,83.4Z', P.gold, { w: 1.4 });
    // body: big shoulder hump in front
    const body = 'M15,64 C13,52 21,46 33,46 C41,40 55,34 67,37 C79,40 84,51 81,61 C78,71 66,77 50,77 C32,77 17,75 15,64Z';
    g += part(body, W, { w: 2.8, inner: ln('M20,70 C34,77 58,77 74,68', W.s, 2.8, ' opacity="0.5"') + ln('M34,50 C44,42 56,40 66,41', W.h, 1.3, ' opacity="0.7"') });
    g += part(blob(52, 40, t === 1 ? 13 : 18, t === 1 ? 4.6 : 6.4, 9, 2.6, 0.2), MO, { w: 2 });
    if (t >= 2) g += ln('M22,58 C30,50 38,60 46,52 C52,46 60,56 68,48', '#C8FF8A', 1.6) + part(lock(34, 46, 28, 36, 5, 2), MO, { w: 1.4 }) + part(lock(62, 40, 70, 30, 5, -2), MO, { w: 1.4 });
    if (t === 3) g += part('M28,56 L44,50 L60,56 L56,68 L44,72 L32,68Z', P.goldC, { w: 2, inner: ln('M44,50 L44,72', GOLDSH, 1) }) + crest(44, 61, 0.9, P.crystal);
    // head low and forward
    const head = 'M66,48 C68,38 78,33 87,36 C94,39 98,47 97,55 C96,62 91,66 85,66 C79,66 73,63 69,58 C66,55 65,51 66,48Z';
    g += part(head, W, { w: 2.6, sx: -2, sy: -2.4, inner: '<path d="M84,52 C90,51 97,54 97,58 C96,64 90,66 85,66 C83,61 83,56 84,52Z" fill="' + MU.b + '"/>' });
    g += '<ellipse cx="93.4" cy="58.4" rx="1.1" ry="0.8" fill="' + OUT + '"/>' + ln('M87,63.4 L94,62.4', OUT, 1.1);
    if (t >= 2) g += '<path d="M91.4,60.6 C89,64.6 92,67 94.6,64.6" fill="none" stroke="' + OUT + '" stroke-width="2.6"/><path d="M91.4,60.6 C89,64.6 92,67 94.6,64.6" fill="none" stroke="' + GOLD + '" stroke-width="1.3"/>';
    // horns sweeping forward and up
    const hw = t === 1 ? 5 : t === 2 ? 6.4 : 7;
    const rid = t === 3 ? '#1E9FD8' : GOLDSH;
    g += tube(t === 1 ? 'M72,42 C70,33 74,27 81,26' : t === 2 ? 'M71,41 C66,30 70,20 83,18' : 'M70,41 C62,28 66,13 83,10', hw, H, { ridge: rid });
    g += tube(t === 1 ? 'M84,38 C86,31 90,28 95,28' : t === 2 ? 'M84,37 C86,28 92,23 98,23' : 'M84,36 C86,25 92,18 99,16', hw * 0.86, H, { ridge: rid });
    g += part(lock(71, 46, 59, 42, 6.4, -2), W, { w: 1.6, inner: '<path d="' + lock(70, 46, 62, 43, 2.4, -1.4) + '" fill="' + MU.s + '"/>' });
    g += part(lock(78, 37, t === 1 ? 74 : 72, t === 1 ? 26 : 22, 6, 2), MO, { w: 1.6 });
    g += feye(85.5, 46, t === 1 ? 4 : 4.3, 1, IR, { glow: t === 3 ? '#FFC93C' : null });
    if (t === 3) g += energy('M4,92 C16,86 24,94 38,88', '#C8FF8A', 1.2);
    s += t === 1 ? sc(g, 52, 66, 0.86) : g;
    return s;
  }

  // GEMINI: twin wind sylphs (sleek fox-serpent spirits) circling each other. t3 crowned, with lightning.
  function sylph(cx, cy, k, dir, pal, acc, t, iris) {
    let g = '';
    // fins along the back
    g += part(lock(46, 47, 38, 32, 7, -3), acc, { w: 1.6 }) + part(lock(32, 53, 22, 40, 6, -3), acc, { w: 1.6 });
    if (t >= 2) g += part(lock(20, 52, 8, 40, 5, -2), acc, { w: 1.4 });
    // tapered S body from neck to tail tip
    const pts = t === 1 ? [[62, 44], [50, 50], [38, 55], [26, 55], [16, 50], [8, 46]] : [[62, 44], [50, 51], [38, 57], [24, 58], [12, 52], [2, 48]];
    g += part(limb(pts, [14, 13, 10.6, 7.4, 4.2, 1.6]), pal, { w: 2.4, inner: ln('M58,49 C48,55 34,60 20,58', acc.b, 1.4, ' opacity="0.7"') });
    // chest tuft
    g += part(lock(62, 47, 52, 56, 7, 2), { b: '#FFFFFF', s: pal.s, h: '#FFFFFF' }, { w: 1.6 });
    // ears
    g += part(lock(64, 33, 56, 12, 8, -2), pal, { w: 2, inner: '<path d="' + lock(64, 32, 57, 17, 3.2, -1.6) + '" fill="' + acc.b + '"/>' });
    g += part(lock(71, 32, 79, 12, 8, 2), pal, { w: 2, inner: '<path d="' + lock(71, 31, 78, 17, 3.2, 1.6) + '" fill="' + acc.b + '"/>' });
    // head: sleek fox muzzle
    g += part('M57,40 C57,31 65,27 73,29 C80,31 87,36 90,42 C87,46 80,48 72,48 C63,48 57,46 57,40Z', pal, { w: 2.4, sx: -1.6, sy: -2 });
    g += '<ellipse cx="89" cy="42" rx="1.1" ry="0.9" fill="' + OUT + '"/>' + ln('M79,46 L87,44.8', OUT, 1);
    g += part(lock(60, 44, 52, 48, 6, 1), pal, { w: 1.4 });
    g += feye(73.5, 37.5, 3.9, 1, iris, { glow: t === 3 ? acc.b : null });
    if (t >= 2) g += part(blob(40, 60, 10, 3, 6, 1.6, 0), P.cloud, { w: 1.4 });
    if (t === 3) g += part('M62,28 L65,19 L68.6,25 L72.4,18 L74.4,28Z', P.goldC, { w: 1.3 });
    const T = 'translate(' + cx + ' ' + cy + ') scale(' + f1(k * dir) + ' ' + k + ') translate(-50 -45)';
    return '<g transform="' + T + '">' + g + '</g>';
  }
  function twinRig(t, pal) {
    pal = pal || {};
    const A = pal.a || { b: '#7FF3FF', s: '#1EA6E0', h: '#FFFFFF', r: '#FFFFFF' }, B = pal.b || { b: '#FF8BDA', s: '#C2168C', h: '#FFE0F3', r: '#FFF0A8' };
    let s = '';
    s += sparkle(8, 12, 3.6, '#22E6FF') + sparkle(92, 20, 3) + sparkle(50, 95, 2.8, '#FF2FB3');
    s += energy('M10,60 C12,30 50,16 76,26 C94,34 94,62 78,76', '#22E6FF', t === 1 ? 1 : 1.4) + energy('M90,40 C88,70 50,84 24,74 C6,66 6,36 22,24', '#FF2FB3', t === 1 ? 1 : 1.4);
    if (t === 3) s += part('M50,99 L43,74 L50,77 L44,54 L58,80 L51,78Z', P.gold, { w: 1.6 });
    const k = t === 1 ? 0.7 : t === 2 ? 0.78 : 0.82;
    s += sylph(36, 62, k, 1, A, P.cyan, t, IRIS.cyan) + sylph(64, 36, k, -1, B, P.mag, t, IRIS.mag);
    return s;
  }

  // CANCER: moon crab, front view with claws raised. t2 tide crest, t3 abyssal spiked carapace.
  function pincer(cx, cy, k, side, rot, pal) {
    const g = '<g transform="translate(' + cx + ' ' + cy + ') rotate(' + (rot * side) + ') scale(' + f1(k * side) + ' ' + k + ')">';
    const upper = 'M-2,2 C-4,-6 0,-14 9,-16 C7,-11 6,-7 7,-2Z';
    const lower = 'M-2,2 C3,0 9,-2 13,-7 C13,-1 9,4 2,5Z';
    const palm = 'M-6,6 C-8,0 -4,-4 1,-4 C6,-4 8,1 6,5 C3,9 -3,10 -6,6Z';
    const w = 2.3 / k;
    return g + part(lower, pal, { w, sx: -0.8, sy: -1 }) + part(upper, pal, { w, sx: -0.8, sy: -1, inner: ln('M0,-2 C1,-8 4,-12 7,-13', '#FFFFFF', 0.9 / k, ' opacity="0.7"') }) + part(palm, pal, { w, sx: -0.8, sy: -1 }) + '</g>';
  }
  function shellRig(t, pal) {
    pal = pal || {};
    const S = pal.shell || (t === 3 ? P.abyss : P.water), F = pal.face || { b: '#BFF0FF', s: '#5FA0FF', h: '#FFFFFF' }, IR = pal.iris || IRIS.cyan;
    let s = '', g = '';
    s += shadowE(50, 92, t === 1 ? 26 : 34);
    s += sparkle(10, 24, 3.4, '#22E6FF') + sparkle(90, 20, 3) + sparkle(50, 5, 2.6, '#FF2FB3');
    // legs: angular, splayed
    const legs = t === 1 ? [[32, 74, 22, 80, 18, 90], [36, 78, 30, 86, 28, 92], [68, 74, 78, 80, 82, 90], [64, 78, 70, 86, 72, 92]]
      : [[28, 72, 16, 78, 10, 90], [32, 76, 22, 84, 18, 93], [37, 79, 32, 88, 30, 95], [72, 72, 84, 78, 90, 90], [68, 76, 78, 84, 82, 93], [63, 79, 68, 88, 70, 95]];
    legs.forEach(a => { g += tube('M' + a[0] + ',' + a[1] + ' L' + a[2] + ',' + a[3] + ' L' + a[4] + ',' + a[5], 3.4, S, { cap: 'round' }); });
    // arms and claws raised high
    const ck = t === 1 ? 1.25 : t === 2 ? 1.55 : 1.8;
    g += tube(t === 1 ? 'M34,64 C26,62 22,54 24,46' : 'M30,62 C20,60 14,50 16,40', 4, S) + tube(t === 1 ? 'M66,64 C74,62 78,54 76,46' : 'M70,62 C80,60 86,50 84,40', 4, S);
    g += pincer(t === 1 ? 24 : 16, t === 1 ? 44 : 37, ck, -1, -18, S) + pincer(t === 1 ? 76 : 84, t === 1 ? 44 : 37, ck, 1, -18, S);
    // eye stalks
    g += tube('M44,52 L41,40', 2.6, S) + tube('M56,52 L59,40', 2.6, S);
    g += part('M34,38 C34,31 47,31 47,38 C47,45 34,45 34,38Z', F, { w: 2.2, sx: -1, sy: -1.2 }) + part('M53,38 C53,31 66,31 66,38 C66,45 53,45 53,38Z', F, { w: 2.2, sx: -1, sy: -1.2 });
    g += feye(41, 38.4, 3.6, -1, IR, { noBrow: true, glow: t === 3 ? '#22E6FF' : null }) + feye(59, 38.4, 3.6, 1, IR, { noBrow: true, glow: t === 3 ? '#22E6FF' : null });
    g += '<path d="M34,32.6 L46.6,35.4 M66,32.6 L53.4,35.4" stroke="' + OUT + '" stroke-width="2.2" stroke-linecap="round"/>';
    // carapace: wide angular shell with points
    const shell = t === 1 ? 'M26,66 C24,56 34,48 50,48 C66,48 76,56 74,66 L68,74 C60,79 40,79 32,74Z'
      : 'M18,64 L24,54 C30,48 40,45 50,45 C60,45 70,48 76,54 L82,64 L74,74 C64,80 36,80 26,74Z';
    g += part(shell, S, { w: 2.8, inner: ln(t === 1 ? 'M32,62 C38,54 62,54 68,62' : 'M26,62 C34,52 66,52 74,62', '#9AE6FF', 1.4) + ln('M50,50 L50,74', '#22E6FF', 1, ' opacity="0.6"') });
    if (t >= 2) [[22, 60, 12, 54], [30, 50, 24, 40], [70, 50, 76, 40], [78, 60, 88, 54]].forEach(([x, y, tx, ty]) => { g += part('M' + (x - 3) + ',' + (y + 2) + ' L' + tx + ',' + ty + ' L' + (x + 3) + ',' + (y - 1) + 'Z', t === 3 ? P.crystal : F, { w: 1.4, sx: -0.8, sy: -1 }); });
    if (t === 3) g += part('M34,70 L50,64 L66,70 L62,75 L50,71 L38,75Z', P.goldC, { w: 1.8 });
    // crescent moon emblem
    g += part('M55,52 C48,52 44,57 45,63 C46,68 51,70 55,69 C50,67 48.5,63 49.5,59 C50.5,55.5 52.5,53.5 55,52Z', t === 1 ? P.gold : P.goldC, { w: 1.6 });
    // mouth: small fangs
    g += '<path d="M46,76 L48,78.6 L50,76.4 L52,78.6 L54,76" fill="none" stroke="' + OUT + '" stroke-width="1.3" stroke-linejoin="round"/>';
    if (t === 3) g += energy('M4,80 C14,72 22,80 30,72', '#22E6FF', 1.2) + energy('M96,80 C86,72 78,80 70,72', '#22E6FF', 1.2);
    s += t === 1 ? sc(g, 50, 66, 0.92) : g;
    return s;
  }

  // Storm lineage: Voltjay, a thunder jay diving right with blade wings.
  function voltjay() {
    let s = shadowE(52, 92, 22);
    s += sparkle(12, 70, 3, '#22E6FF') + sparkle(90, 84, 2.6) + sparkle(50, 6, 3, '#FF2FB3');
    s += part('M24,8 L16,26 L22,26 L12,46 L32,22 L25,22 L32,8Z', P.cyan, { w: 1.6 });
    // far wing
    s += part('M52,46 C46,30 36,18 20,10 C26,18 26,22 22,26 C30,26 32,30 28,34 C36,34 38,38 36,44Z', { b: '#5A47C8', s: '#2A1F7A', h: '#9C8CFF' }, { w: 2.2 });
    // tail feathers: lightning blades
    s += part('M30,62 L8,74 L20,72 L6,86 L26,74 L22,82 L38,68Z', P.gold, { w: 2 });
    // body
    s += part('M28,62 C30,50 42,42 56,42 C66,42 74,48 74,56 C74,64 64,70 50,70 C40,70 30,68 28,62Z', P.storm, { w: 2.6, inner: '<path d="M44,66 C52,70 64,66 70,58 C66,64 56,66 46,64Z" fill="#B4A8FF"/>' + ln('M40,60 L48,54 L46,62 L56,56', '#22E6FF', 1.2) });
    // near wing, swept
    s += part('M50,50 C44,36 46,22 58,10 C58,18 62,20 66,20 C62,26 64,30 70,30 C64,34 66,38 72,40 C64,44 60,48 58,54Z', P.storm, { w: 2.4, inner: ln('M54,48 C52,36 54,24 60,16', '#B4A8FF', 1) + ln('M58,50 C60,42 64,36 68,34', '#22E6FF', 0.9) });
    // talons
    s += tube('M46,68 L44,78', 3, P.gold) + tube('M56,68 L58,78', 3, P.gold);
    s += '<path d="M40,80 L44,78 L46,82 M54,82 L58,78 L62,80" fill="none" stroke="' + OUT + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>';
    // head, crest and beak
    s += part(lock(72, 40, 64, 24, 5, 2), P.storm) + part(lock(76, 39, 74, 22, 4.6, 0), P.storm) + part(lock(78, 40, 84, 26, 4, -2), P.cyan, { w: 1.6 });
    s += part('M66,46 C66,38 72,34 79,35 C85,36 88,40 88,45 C88,50 84,53 78,53 C71,53 66,51 66,46Z', P.storm, { sx: -2, sy: -2.4 });
    s += part('M86,42 L97,46 L86,49Z', P.gold, { w: 1.6 });
    s += part('M70,46 C72,50 80,52 86,49 L84,52 C78,55 71,53 70,46Z', { b: '#FFFFFF', s: '#C9C3FF' }, { w: 1.2 });
    s += feye(78.6, 42.6, 3.6, 1, IRIS.cyan, { glow: '#22E6FF' });
    s += energy('M60,90 C70,84 80,92 92,86', '#22E6FF', 1);
    return s;
  }
  // Moon lineage: Lunahare, a sleek moon hare mid-leap with a glowing moon orb.
  function lunahare() {
    let s = shadowE(50, 92, 22);
    s += sparkle(12, 20, 3.4) + sparkle(90, 28, 3, '#22E6FF') + sparkle(88, 82, 2.4, '#FF2FB3');
    s += '<circle cx="30" cy="34" r="16" fill="#FFF0A8" opacity="0.25"/>';
    s += part('M30,18 A16,16 0 1 1 29.9,18Z', { b: '#FFF5C8', s: '#FFC93C', h: '#FFFFFF' }, { w: 2, inner: '<circle cx="25" cy="30" r="2.6" fill="#F0C060"/><circle cx="34" cy="40" r="2" fill="#F0C060"/><circle cx="36" cy="27" r="1.4" fill="#F0C060"/>' });
    // far legs
    s += tube('M36,70 C30,76 22,78 14,78', 4.4, { b: '#B8AEF0', s: '#7C6FE0' }) + tube('M62,64 C68,70 72,74 78,74', 3.6, { b: '#B8AEF0', s: '#7C6FE0' });
    // body stretched in a leap
    s += part('M26,66 C26,56 38,50 52,50 C62,50 70,54 70,60 C70,66 62,72 50,72 C38,72 26,72 26,66Z', P.moon, { w: 2.6, inner: '<path d="M34,68 C44,72 58,70 66,62 C62,70 52,72 40,71Z" fill="#C9C3FF"/>' });
    s += part(blob(22, 62, 6, 5, 6, 1.6, 0), { b: '#FFFFFF', s: '#C9C3FF' }, { w: 1.6 });
    // near legs
    s += tube('M40,70 C34,78 26,82 16,84', 5, P.moon) + tube('M64,62 C70,68 76,70 84,70', 4.2, P.moon);
    // scarf ribbon
    s += part('M62,50 C56,46 46,46 40,40 C46,52 54,54 60,56Z', P.mag, { w: 1.6 });
    // head with swept ears
    s += part(lock(70, 38, 50, 20, 8, -4), P.moon, { inner: '<path d="' + lock(69, 37, 52.5, 22.5, 3.4, -3.4) + '" fill="' + P.moonIn.b + '"/>' });
    s += part(lock(74, 36, 60, 14, 7, -4), P.moon, { inner: '<path d="' + lock(73.5, 35, 61.5, 17, 3, -3) + '" fill="' + P.moonIn.b + '"/>' });
    s += part('M64,46 C64,38 70,34 77,35 C83,36 88,41 89,46 C89,50 85,53 79,53 C71,53 64,52 64,46Z', P.moon, { sx: -2, sy: -2.4 });
    s += '<path d="M88,46 L89.4,47 L87.6,47.6Z" fill="#FF6FB8"/>' + ln('M83,50.5 L88,50', OUT, 0.9);
    s += part('M76,36 C72,36 70.5,38.5 71,41 C71.5,43 73.5,44 76,43.5 C73.5,42.5 73,41 73.3,39.6 C73.6,38 74.6,36.8 76,36Z', P.gold, { w: 1 });
    s += feye(79.6, 43, 3.6, 1, IRIS.violet, { brow: '#7C6FE0' });
    s += energy('M6,52 C14,48 18,56 26,52', '#FFC93C', 1) + energy('M70,88 C78,84 86,90 94,86', '#22E6FF', 1);
    return s;
  }

  // ---------- sign glyphs and constellation figures (24 grid) ----------
  const GLYPH = {
    aries: 'M12,20 V10 M12,10 C12,4 4,3 4,8 C4,10.5 6.5,11.5 7.5,10 M12,10 C12,4 20,3 20,8 C20,10.5 17.5,11.5 16.5,10',
    taurus: 'M4,4 C6,9.5 18,9.5 20,4 M12,10 A5,5 0 1 0 12.01,10',
    gemini: 'M5,4.5 Q12,7.5 19,4.5 M5,19.5 Q12,16.5 19,19.5 M9,6.4 V17.6 M15,6.4 V17.6',
    cancer: 'M5,9 A2.6,2.6 0 1 0 5.01,9 M7.6,8.4 C11,5 17,5 20,8.4 M19,15 A2.6,2.6 0 1 0 19.01,15 M16.4,15.6 C13,19 7,19 4,15.6',
    leo: 'M8,14.5 A3,3 0 1 0 8.01,14.5 M11,14.5 C11,9 9,7 10,4.8 C11.6,2.4 17,3 17,7.2 C17,11 13,14 15,18.5 C16,20.6 19,20.6 20,18.6',
    virgo: 'M4,7 V18 M4,9 C4,6 8,6 8,9 V18 M8,9 C8,6 12,6 12,9 V18 M12,9 C12,6 16,6 16,9 V15 C16,19 20,19 20,15 C20,12 17,12 15.4,16.6 L13.6,20.4',
    libra: 'M4,19 H20 M4,15 H8.4 C6.6,12.6 7.2,6.4 12,6.4 C16.8,6.4 17.4,12.6 15.6,15 H20',
    scorpio: 'M3.6,7 V18 M3.6,9 C3.6,6 7.6,6 7.6,9 V18 M7.6,9 C7.6,6 11.6,6 11.6,9 V18 M11.6,9 C11.6,6 15.6,6 15.6,9 V17 C15.6,19.4 18,19.4 20.4,19.4 M18.2,17 L20.6,19.4 L18.2,21.8',
    sagittarius: 'M5,19 L19,5 M12,5 H19 V12 M7.6,11.6 L12.4,16.4',
    capricorn: 'M4,6 L7,17 L10,6 C11,4 13.4,6 13.4,9 V15 C13.4,20 19.4,20 19.4,16 C19.4,13 15.4,12 13.4,15 C12.4,17 11.4,20 9,21',
    aquarius: 'M3,10 L6.5,7 L10,10 L13.5,7 L17,10 L20.5,7 M3,16 L6.5,13 L10,16 L13.5,13 L17,16 L20.5,13',
    pisces: 'M5,4 C10,8 10,16 5,20 M19,4 C14,8 14,16 19,20 M4,12 H20'
  };
  GLYPH.capricornus = GLYPH.capricorn; GLYPH.scorpius = GLYPH.scorpio;
  const FIG = {
    aries: [[3, 9], [10, 7], [16, 9], [21, 14]],
    taurus: [[3, 4], [9, 10], [12, 12], [15, 10], [21, 5], [12, 12], [11, 19]],
    gemini: [[5, 3], [6, 12], [5, 21], [6, 12], [12, 11], [18, 12], [19, 3], [18, 12], [19, 21]],
    cancer: [[12, 3], [12, 11], [5, 19], [12, 11], [19, 19]],
    leo: [[19, 5], [15, 3], [12, 6], [13, 10], [17, 11], [8, 13], [3, 18], [9, 19], [13, 10]],
    virgo: [[3, 5], [8, 8], [12, 7], [15, 11], [20, 9], [15, 11], [13, 17], [18, 21], [13, 17], [8, 20]],
    libra: [[12, 3], [5, 10], [19, 10], [12, 3], [5, 10], [7, 20], [19, 10], [17, 20]],
    scorpius: [[3, 5], [6, 8], [8, 12], [9, 17], [12, 20], [17, 20], [20, 16], [18, 13]],
    ophiuchus: [[12, 2], [7, 6], [5, 13], [9, 20], [15, 20], [19, 13], [17, 6], [12, 2]],
    sagittarius: [[4, 16], [8, 12], [12, 14], [15, 10], [20, 6], [15, 10], [17, 16], [12, 20], [8, 12]],
    capricornus: [[3, 6], [10, 9], [20, 5], [18, 13], [12, 19], [5, 14], [3, 6]],
    aquarius: [[4, 4], [9, 7], [13, 5], [16, 11], [12, 15], [16, 20], [21, 17]],
    pisces: [[3, 5], [6, 11], [10, 17], [16, 20], [21, 15], [16, 12], [10, 17]]
  };
  FIG.capricorn = FIG.capricornus; FIG.scorpio = FIG.scorpius;

  // ---------- tactic illustrations ----------
  function tacticArt(kind) {
    let s = '';
    const speed = (col, n, ang) => { let o = ''; for (let i = 0; i < n; i++) { const y = 8 + i * (84 / n); o += ln('M' + (96 - (i % 3) * 9) + ',' + f1(y) + ' L' + (60 - (i % 2) * 14) + ',' + f1(y + ang), col, i % 2 ? 1.4 : 2.4, ' opacity="0.8"'); } return o; };
    if (kind === 'shard') {
      s += speed('#FFFFFF', 7, 26);
      s += part('M82,4 L94,10 L62,58 L50,62 L52,50Z', { b: '#BFF8FF', s: '#22A8FF' }, { w: 0 });
      s += '<path d="M78,6 L52,52" stroke="#22E6FF" stroke-width="10" opacity="0.35" stroke-linecap="round"/>';
      s += part('M54,40 L72,32 L66,52 L44,86 L40,60Z', P.crystal, { w: 2.6, inner: '<path d="M54,40 L66,52 L44,86Z" fill="#1E9FD8" opacity="0.6"/><path d="M54,40 L44,86 L40,60Z" fill="#FFFFFF" opacity="0.55"/>' });
      s += part(starPts(42, 86, 14, 4, 8, 0), P.gold, { w: 1.6 });
      s += sparkle(20, 30, 5) + sparkle(84, 72, 4, '#22E6FF') + sparkle(30, 66, 3, '#FF2FB3');
    } else if (kind === 'lance') {
      s += '<path d="M94,0 L100,8 L40,66 L32,58Z" fill="#FF2FB3" opacity="0.5"/><path d="M100,14 L100,26 L46,70 L40,64Z" fill="#FFC93C" opacity="0.55"/>';
      s += '<g transform="translate(52 50) rotate(45)">' + part(flame(0, 0, 22, 48, 4, 0), P.fire, { w: 2.2, inner: '<path d="' + flame(0, 0, 12, 28, 3, 0) + '" fill="#FFE14D"/>' }) + '</g>';
      s += part('M84,10 L90,16 L48,60 L42,54Z', P.fireD, { w: 2 });
      s += part('M40,52 L58,66 L54,70 L36,56Z', P.mag, { w: 1.8 });
      s += part('M44,56 L50,62 L26,84 L10,92 L18,76Z', P.goldC, { w: 2.4, inner: '<path d="M44,56 L18,76 L10,92Z" fill="#FFF0A8" opacity="0.75"/>' });
      s += part(starPts(12, 90, 14, 4, 8, 0.3), P.flameIn, { w: 1.6 });
      s += sparkle(22, 26, 5, '#22E6FF') + sparkle(82, 76, 4) + sparkle(64, 86, 3, '#FF2FB3');
    } else if (kind === 'shield') {
      s += '<circle cx="50" cy="52" r="40" fill="#22E6FF" opacity="0.22"/>';
      const hex = 'M50,10 L84,30 L84,70 L50,92 L16,70 L16,30Z';
      s += part(hex, { b: '#2F8CFF', s: '#2433B8', h: '#9AE6FF', r: '#7FF6FF' }, { w: 3, inner: '<path d="M16,60 C30,48 40,70 54,58 C66,48 76,64 84,56 L84,92 L16,92Z" fill="#22E6FF" opacity="0.55"/><path d="M50,10 L50,92 M16,30 L84,70 M84,30 L16,70" stroke="#BFF8FF" stroke-width="0.9" opacity="0.6"/>' });
      s += part('M50,24 L72,37 L72,63 L50,78 L28,63 L28,37Z', { b: '#7FF6FF', s: '#2F8CFF', h: '#FFFFFF' }, { w: 2, flat: false });
      s += part('M38,56 C38,46 46,40 50,32 C54,40 62,46 62,56 C62,63 57,68 50,68 C43,68 38,63 38,56Z', { b: '#FFFFFF', s: '#9AE6FF' }, { w: 1.8 });
      s += part('M14,30 L22,26 L20,34Z', P.gold, { w: 1.2 }) + part('M86,30 L78,26 L80,34Z', P.gold, { w: 1.2 });
      [[22, 82, 3], [80, 84, 2.4], [70, 18, 2.6], [28, 16, 2]].forEach(([x, y, r]) => { s += '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="#BFF8FF" stroke="' + OUT + '" stroke-width="0.8"/>'; });
    } else if (kind === 'gust') {
      s += tube('M4,30 C30,18 60,22 70,34 C80,46 66,58 56,50 C48,44 56,34 64,38', 5, P.air);
      s += tube('M2,56 C26,48 54,52 80,60 C90,64 92,74 84,78', 4, { b: '#BFF8FF', s: '#22A8FF', h: '#FFFFFF' });
      s += tube('M10,80 C30,74 46,78 60,86', 3, P.mag);
      s += part('M74,14 C82,22 84,36 78,48 C74,36 70,26 74,14Z', P.goldC, { w: 1.6 });
      s += part('M88,52 L96,58 L88,64 L90,58Z', P.cyan, { w: 1.4 }) + part('M70,82 L78,86 L70,92 L72,86Z', P.mag, { w: 1.2 });
      s += sparkle(30, 42, 3.4) + sparkle(86, 20, 3, '#22E6FF') + sparkle(40, 92, 2.6);
    } else if (kind === 'nova') {
      s += '<circle cx="50" cy="50" r="44" fill="#FF2FB3" opacity="0.25"/>';
      s += part(starPts(50, 50, 46, 18, 12, -Math.PI / 2), { b: '#FF5A36', s: '#D3205E', h: '#FFC27A' }, { w: 2.4 });
      s += part(starPts(50, 50, 32, 14, 12, -Math.PI / 2 + 0.26), P.flameIn, { w: 2 });
      s += part('M50,32 A18,18 0 1 1 49.9,32Z', { b: '#FFFBD0', s: '#FFE14D', h: '#FFFFFF' }, { w: 2 });
      s += '<circle cx="50" cy="50" r="26" fill="none" stroke="#22E6FF" stroke-width="2" stroke-dasharray="4 5"/>';
      s += sparkle(50, 50, 10, '#FFFFFF');
    } else if (kind === 'chart') {
      s += part('M14,20 C30,14 70,14 86,20 L86,82 C70,76 30,76 14,82Z', P.starG, { w: 2.6, inner: '<circle cx="50" cy="48" r="26" fill="none" stroke="#FFC93C" stroke-width="1.2"/><circle cx="50" cy="48" r="16" fill="none" stroke="#FFC93C" stroke-width="0.8" stroke-dasharray="2 2"/>' });
      s += tube('M10,18 C10,12 18,12 18,18 L18,84', 4, P.gold) + tube('M90,18 C90,12 82,12 82,18 L82,84', 4, P.gold);
      const pts = [[30, 36], [42, 30], [52, 40], [64, 34], [70, 52], [56, 60], [40, 58]];
      s += ln('M' + pts.map(p => p.join(',')).join(' L'), '#FFF0A8', 1.4);
      pts.forEach(([x, y], i) => { s += sparkle(x, y, i % 3 ? 2.8 : 4, i % 2 ? '#22E6FF' : '#FFF0A8'); });
      s += part('M50,48 L53,45 L66,30 L56,47 L53,51Z', P.mag, { w: 1.4 });
    } else {
      s += part(starPts(50, 50, 40, 16, 8, -Math.PI / 2), P.gold, { w: 2.4 });
      s += sparkle(50, 50, 12, '#FFFFFF');
    }
    return s;
  }

  // ---------- card definitions and art keys ----------
  const KNOWN_NAMES = {
    ramspark: 'Ramspark', ramblaze: 'Ramblaze', ramnova: 'Ramnova', driftram: 'Driftram', bullmoss: 'Bullmoss', bullgrove: 'Bullgrove', bulltitan: 'Bulltitan', driftbull: 'Driftbull',
    twinwisp: 'Twinwisp', twingale: 'Twingale', twintempest: 'Twintempest', driftwin: 'Driftwin', shellmoon: 'Shellmoon', tidecrest: 'Tidecrest', abyssalcarapax: 'Abyssal Carapax', driftshell: 'Driftshell',
    voltjay: 'Voltjay', lunahare: 'Lunahare'
  };
  function getDef(id) {
    let d = null;
    try { d = SB.cards && SB.cards.get ? SB.cards.get(id) : null; } catch (e) { d = null; }
    if (d) return d;
    const k = String(id || '').toLowerCase().replace(/[^a-z]/g, '');
    const g = guessArt(k, null);
    return { id: id, kind: g.kind, name: KNOWN_NAMES[k] || String(id || '?').replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase()), lineage: g.lineage, tier: g.tier, element: g.element, cost: 0, power: 0, guard: 0, traits: [], text: '' };
  }
  const LIN_EL = { aries: 'fire', taurus: 'earth', gemini: 'air', cancer: 'water', storm: 'air', moon: 'moon' };
  function guessArt(k, def) {
    def = def || {};
    if (def.kind === 'tactic' || (!def.kind && /skyfall|shard|lance|meteor|tideguard|guard|gust|flare|chart/.test(k))) {
      const t = /shard|skyfall/.test(k) ? 'shard' : /lance|meteor/.test(k) ? 'lance' : /guard|shield/.test(k) ? 'shield' : /gust|step/.test(k) ? 'gust' : /flare|nova|burst/.test(k) ? 'nova' : /chart|star|draw/.test(k) ? 'chart' : 'generic';
      return { kind: 'tactic', tactic: t, element: def.element || null };
    }
    let lineage = def.lineage || null;
    if (/storm|crow/.test(k)) lineage = 'storm';
    else if (/luna|hare/.test(k)) lineage = 'moon';
    else if (!lineage) lineage = /ram/.test(k) ? 'aries' : /bull/.test(k) ? 'taurus' : /twin|wisp|gale|tempest/.test(k) ? 'gemini' : /shell|tide|abyss|carapax|crab/.test(k) ? 'cancer' : null;
    if (!lineage && def.element) lineage = SB.LINEAGE_BY_ELEMENT[def.element] || (def.element === 'moon' ? 'moon' : null);
    if (!lineage) lineage = 'aries';
    let tier = def.tier || null;
    if (!tier) tier = /drift/.test(k) ? 'drift' : /nova|titan|tempest|abyss|carapax/.test(k) ? 3 : /blaze|grove|gale|tidecrest/.test(k) ? 2 : 1;
    return { kind: 'creature', lineage: lineage, tier: tier, element: def.element || LIN_EL[lineage] || 'fire' };
  }
  function artKeyOf(def) { const k = String(def.id || '').toLowerCase().replace(/[^a-z]/g, ''); return guessArt(k, def); }

  const RIGS = { aries: ramRig, taurus: bullRig, gemini: twinRig, cancer: shellRig };
  // palettes for the "star" half of Drift forms
  const DRIFT_PAL = {
    aries: { body: P.starG, face: { b: '#D6CCFF', s: '#8C7BFF', h: '#FFFFFF' }, horn: { b: '#22E6FF', s: '#1E7BFF', h: '#E8FFFF' }, iris: IRIS.gold, flame: { b: '#22E6FF', s: '#1E7BFF', h: '#E8FFFF' } },
    taurus: { body: P.starG, moss: { b: '#22E6FF', s: '#1E7BFF', h: '#E8FFFF' }, muzzle: { b: '#D6CCFF', s: '#8C7BFF', h: '#FFFFFF' }, horn: P.cyan },
    gemini: { a: { b: '#8C6BFF', s: '#3B1D9A', h: '#D6CCFF', r: '#FFC93C' }, b: { b: '#FF7AD0', s: '#A3137E', h: '#FFE0F3', r: '#FFC93C' } },
    cancer: { shell: P.starG, face: { b: '#D6CCFF', s: '#8C7BFF', h: '#FFFFFF' } }
  };
  function bodySVG(def) {
    const a = artKeyOf(def);
    pn = 0;
    if (a.kind === 'tactic') return tacticArt(a.tactic);
    if (a.lineage === 'storm') return voltjay();
    if (a.lineage === 'moon') return lunahare();
    const rig = RIGS[a.lineage] || ramRig;
    if (a.tier === 'drift') {
      const L = SB.LINEAGES[a.lineage] || { season: a.lineage, star: a.lineage };
      let s = '<defs><clipPath id="§dl"><rect x="-10" y="-10" width="60" height="120"/></clipPath><clipPath id="§dr"><rect x="50" y="-10" width="60" height="120"/></clipPath></defs>';
      s += '<circle cx="50" cy="52" r="44" fill="#FF2FB3" opacity="0.2"/><circle cx="50" cy="52" r="44" fill="none" stroke="#22E6FF" stroke-width="1.4" stroke-dasharray="3 4"/>';
      s += '<g clip-path="url(#§dl)">' + rig(3) + '</g>';
      s += '<g clip-path="url(#§dr)">' + rig(3, DRIFT_PAL[a.lineage]) + '</g>';
      s += ln('M50,2 L48,20 L52,36 L48,52 L52,68 L48,84 L50,98', OUT, 3.4) + ln('M50,2 L48,20 L52,36 L48,52 L52,68 L48,84 L50,98', GOLD, 1.6);
      // sign glyph on the left half, star motif on the right half
      s += '<g transform="translate(5 66) scale(0.62)"><circle cx="12" cy="12" r="12" fill="#3B1D7A" stroke="' + OUT + '" stroke-width="2.4"/><path d="' + (GLYPH[L.season] || GLYPH.aries) + '" fill="none" stroke="' + GOLD + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g>';
      const fig = FIG[L.star] || FIG.aries;
      s += '<g transform="translate(78 64) scale(0.7)"><circle cx="12" cy="12" r="12.5" fill="#0B0F2E" stroke="' + OUT + '" stroke-width="2.2"/><path d="M' + fig.map(p => p.join(',')).join(' L') + '" fill="none" stroke="' + GOLD + '" stroke-width="1.3"/>' + fig.map(p => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="1.5" fill="#FFFFFF"/>').join('') + '</g>';
      return s;
    }
    if (a.tier === 'star') {   // v0.4.0 Star form: the tier 3 body inside a gold star halo
      let s = '<circle cx="50" cy="52" r="46" fill="#FFC93C" opacity="0.24"/><circle cx="50" cy="52" r="46" fill="none" stroke="#FFF0A8" stroke-width="1.8" stroke-dasharray="2 3"/>';
      s += rig(3);
      [[12, 14, 5], [88, 16, 4], [10, 86, 3.5], [90, 84, 4.5], [50, 4, 4]].forEach(p => { const x = p[0], y = p[1], r = p[2]; s += '<path d="M' + x + ',' + (y - r) + ' L' + (x + r * 0.3) + ',' + (y - r * 0.3) + ' L' + (x + r) + ',' + y + ' L' + (x + r * 0.3) + ',' + (y + r * 0.3) + ' L' + x + ',' + (y + r) + ' L' + (x - r * 0.3) + ',' + (y + r * 0.3) + ' L' + (x - r) + ',' + y + ' L' + (x - r * 0.3) + ',' + (y - r * 0.3) + ' Z" fill="#FFF0A8" stroke="#0B0F2E" stroke-width="0.8"/>'; });
      return s;
    }
    return rig(a.tier === 3 ? 3 : a.tier === 2 ? 2 : 1);
  }
  function creatureTpl(id) {
    const def = typeof id === 'object' && id ? id : getDef(id);
    const key = 'c:' + (def.id || id);
    if (!tplCache[key]) tplCache[key] = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' + bodySVG(def) + '</svg>';
    return tplCache[key];
  }
  const dataURI = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const uriCache = {};
  function creatureURI(def) {
    const key = def.id;
    if (!uriCache[key]) uriCache[key] = dataURI(uniq(creatureTpl(def)));
    return uriCache[key];
  }

  // ---------- heroines: illustrated portraits ----------
  // Images come from src/assets/heroines/<id>.png|jpg|webp, embedded by tools/build.js as SB.HERO_IMG[id] (data URI).
  // HERO_CROP is the one table to retune when new or full-size files arrive: fx, fy = face centre in % of the image's
  // width and height, fw = face width in % of the image width. Every crop is computed from these, so any resolution
  // and any aspect ratio works. If an image ever fails to embed, the box shows only her colour glow (no figure, no text).
  // Crops: 'full' = whole figure (contained), 'tall' = figure filling the box (head kept), 'bust' = head and
  // shoulders, 'face' = face close-up for small chips.
  const HERO_CROP = {
    vivi:   { fx: 46, fy: 16.5, fw: 12.5 },
    mizore: { fx: 48, fy: 12.5, fw: 12.5 },
    nyx:    { fx: 49, fy: 13.5, fw: 12 },
    tomoe:  { fx: 47, fy: 13.5, fw: 12 }
  };
  // zoom = image width / box size (smaller side); top = where the face centre sits, as % of the box height
  const CROPS = { face: { k: 62, top: 50 }, bust: { k: 36, top: 34 } };
  // signature colours: [main, accent]
  const HERO_COL = {
    vivi: ['#FF2E63', '#FFC93C'], mizore: ['#22E6FF', '#2F8CFF'], nyx: ['#9C5BFF', '#FF2FB3'],
    tomoe: ['#2FE08A', '#FFD54A']
  };
  const HERO_IDS = (SB.HERO_ORDER || ['vivi', 'mizore', 'nyx', 'tomoe']).filter(id => HERO_COL[id]);
  // v0.5.0 phase 2: the Archons. Their art is one full figure each (Canva, assets/shots/arch_<sign>.png); these are
  // the mask centres in % of the image, as for the heroines. Colours by court.
  const ARCH_CROP = {
    arch_aries: { fx: 50, fy: 11, fw: 11 }, arch_leo: { fx: 52, fy: 15, fw: 14 }, arch_sagittarius: { fx: 46, fy: 14, fw: 10 },
    arch_taurus: { fx: 50, fy: 13, fw: 12 }, arch_virgo: { fx: 50, fy: 12, fw: 9 }
  };
  const COURT_COL = { fire: ['#FF4A2E', '#FFD23F'], earth: ['#2FE07A', '#FFD54A'], air: ['#22E6FF', '#EAF6FF'], water: ['#2F8CFF', '#D9D2FF'] };
  const isArch = id => /^arch_/.test(String(id || ''));
  function archCol(id) { const A = SB.archons && SB.archons.get(id); return (COURT_COL[A ? A.court : 'fire'] || COURT_COL.fire).slice(); }
  const heroName = id => isArch(id) ? ((SB.archons && SB.archons.get(id)) || {}).name || id : ((SB.HEROINES && SB.HEROINES[id]) || {}).name || id;
  function heroImage(id) { const m = SB.HERO_IMG || {}; return m[id] || (isArch(id) ? shot(id) : null); }
  function heroCrop(id) { return HERO_CROP[id] || ARCH_CROP[id] || (isArch(id) ? { fx: 50, fy: 12, fw: 11 } : HERO_CROP.vivi); }
  // Derived shots (SB.SHOT_IMG, from the Gemini art built on the four references): '<id>-<shot>'.
  function shot(name) { const S = (typeof SB !== 'undefined' && SB.SHOT_IMG) || {}; return S[name] || null; }
  const FACE_OF = { idle: 'neutral', win: 'happy', cut: 'determined', hurt: 'surprised' };
  const POSE_OF = { win: 'win', hurt: 'hurt', versus: 'versus', booth: 'booth', reading: 'reading' };
  function portraitHTML(id, mood, crop) {
    if (!HERO_COL[id] && !isArch(id)) id = 'vivi';
    mood = /^(idle|cut|hurt|win|versus|booth|reading)$/.test(mood) ? mood : 'idle';
    crop = /^(full|tall|bust|face)$/.test(crop) ? crop : 'bust';
    const img = heroImage(id), cr = heroCrop(id), col = HERO_COL[id] || archCol(id);
    const vars = '--hc:' + col[0] + ';--ha:' + col[1] + ';--x:' + cr.fx + '%;--y:' + cr.fy + '%';
    let inner = '';
    // a drawn expression or pose for this moment, when one exists: it replaces the crop of the reference
    const sh = isArch(id) ? null : crop === 'face' ? shot(id + '-face-' + (FACE_OF[mood] || 'neutral')) : (POSE_OF[mood] ? shot(id + '-' + POSE_OF[mood]) : null);
    if (sh) {
      const pos = crop === 'face' ? '50% 42%' : crop === 'bust' ? '50% 8%' : crop === 'tall' ? '50% 0%' : '50% 30%';
      inner = '<img class="hp-img hp-shot" src="' + sh + '" alt="" draggable="false" decoding="async" style="object-fit:cover;object-position:' + pos + '">';
      return '<span class="hp hp-' + crop + ' hero-' + id + ' hp-has-shot" style="' + vars + '" role="img" aria-label="' + esc(heroName(id)) + '">' + inner + '</span>';
    }
    if (mood === 'versus' || mood === 'booth' || mood === 'reading') mood = 'idle';
    if (img && (crop === 'full' || crop === 'tall')) {
      inner = '<img class="hp-img" src="' + img + '" alt="" draggable="false" decoding="async" style="object-position:' + cr.fx + '% ' + (crop === 'full' ? '100%' : Math.max(0, cr.fy - 12) + '%') + '">';
    } else if (img) {
      const c = CROPS[crop], z = f1(c.k / cr.fw * 10) / 10;
      inner = '<img class="hp-img hp-zoom" src="' + img + '" alt="" draggable="false" decoding="async" style="--z:' + z + ';--t:' + c.top + '%">';
    }
    return '<span class="hp hp-' + crop + ' hp-m-' + mood + ' hero-' + id + (img ? '' : ' hp-noimg') + '" style="' + vars + '" role="img" aria-label="' + esc(heroName(id)) + '">' + inner + '</span>';
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])); }
  // Draw a heroine into a canvas box (used by the cut-in): same bust geometry as the CSS crop.
  function drawPortrait(g, imgEl, id, crop, dw, dh) {
    const iw = imgEl.naturalWidth || imgEl.width, ih = imgEl.naturalHeight || imgEl.height;
    if (!iw || !ih) return false;
    const cr = heroCrop(id), c = CROPS[crop] || CROPS.bust;
    const W = (c.k / cr.fw) * Math.min(dw, dh), H = W * ih / iw;
    g.drawImage(imgEl, dw * 0.5 - cr.fx / 100 * W, dh * c.top / 100 - cr.fy / 100 * H, W, H);
    return true;
  }

  // ---------- icons (viewBox 0 0 24 24) ----------
  function iconBody(name) {
    name = String(name || '');
    const g = GOLD;
    const st = (d, col, w) => '<path d="' + d + '" fill="none" stroke="' + OUT + '" stroke-width="' + ((w || 2.2) + 2) + '" stroke-linecap="round" stroke-linejoin="round"/><path d="' + d + '" fill="none" stroke="' + (col || g) + '" stroke-width="' + (w || 2.2) + '" stroke-linecap="round" stroke-linejoin="round"/>';
    const fl = (d, col, hi) => '<path d="' + d + '" fill="' + col + '" stroke="' + OUT + '" stroke-width="1.6" stroke-linejoin="round"/>' + (hi ? '<path d="' + hi + '" fill="#FFFFFF" opacity="0.6"/>' : '');
    switch (name) {
      case 'fire': return fl('M12,2 C14,6 19,8 19,14 C19,19 16,22 12,22 C8,22 5,19 5,14 C5,10 8,9 9,5 C10,8 11,9 12,10 C13,8 13,5 12,2Z', '#FF4A2E') + fl('M12,12 C13.5,14 15.5,15 15.5,17.5 C15.5,19.6 14,21 12,21 C10,21 8.5,19.6 8.5,17.5 C8.5,15.5 11,15 12,12Z', '#FFE14D');
      case 'earth': return fl('M3,20 L9,8 L12,13 L15,6 L21,20Z', '#3FD46B', 'M15,6 L17,11 L14,10Z') + fl('M7,20 L10,15 L13,20Z', '#167E7E');
      case 'air': return st('M3,9 H14 C17,9 18,5 15.5,4.5 C13.5,4 12.6,6 13.4,7', '#EAF6FF', 2) + st('M3,14 H18 C21,14 22,18 19.5,18.8 C17.5,19.4 16.4,17.4 17.4,16.4', '#22E6FF', 2) + st('M5,19 H11', '#EAF6FF', 1.8);
      case 'water': return fl('M12,2 C15,7 19,11 19,15 C19,19 16,22 12,22 C8,22 5,19 5,15 C5,11 9,7 12,2Z', '#2F8CFF', 'M9,13 C9,11 10,9.5 11,8.6 C10.8,10.6 10.4,12 9,13Z');
      case 'moon': return fl('M15,3 C9,3 5,7.5 5,12.5 C5,17.8 9.4,21.5 14.6,21 C10.8,19.4 8.6,16 8.6,12.2 C8.6,8 11.2,4.6 15,3Z', '#D9D2FF');
      case 'starlight': return fl('M12,1.5 L14.6,9.4 L22.5,12 L14.6,14.6 L12,22.5 L9.4,14.6 L1.5,12 L9.4,9.4Z', '#22E6FF', 'M12,4 L13.5,10.5 L12,11.5Z') + '<circle cx="12" cy="12" r="2.4" fill="#FFFFFF"/>';
      case 'skyglass': return fl('M9,4 L10.6,8.4 L15,10 L10.6,11.6 L9,16 L7.4,11.6 L3,10 L7.4,8.4Z', g) + fl('M17,12 L18,15 L21,16 L18,17 L17,20 L16,17 L13,16 L16,15Z', '#FF2FB3') + '<circle cx="18" cy="5" r="1.8" fill="#22E6FF" stroke="' + OUT + '" stroke-width="1"/><circle cx="5" cy="19" r="1.4" fill="' + g + '" stroke="' + OUT + '" stroke-width="1"/>';
      case 'bind': return '<circle cx="12" cy="12" r="8.6" fill="none" stroke="' + OUT + '" stroke-width="5"/><circle cx="12" cy="12" r="8.6" fill="none" stroke="' + g + '" stroke-width="2.6"/><circle cx="12" cy="12" r="8.6" fill="none" stroke="#FFF0A8" stroke-width="1" stroke-dasharray="2 3"/>' + fl('M12,6.5 L13.4,10.6 L17.5,12 L13.4,13.4 L12,17.5 L10.6,13.4 L6.5,12 L10.6,10.6Z', '#FF2FB3');
      case 'clock': return '<circle cx="12" cy="12" r="9" fill="#3B1D7A" stroke="' + OUT + '" stroke-width="2.6"/><circle cx="12" cy="12" r="9" fill="none" stroke="' + g + '" stroke-width="1.6"/>' + st('M12,7 V12 L15.5,14', '#FFFFFF', 1.8);
      case 'retro': return st('M19,8 C16,3 7,3 5,9 C3,15 9,20 14,18', '#FF2FB3', 2.2) + st('M2.5,6 L5,9.6 L8.8,7.6', '#FF2FB3', 2.2) + '<text x="16.5" y="22" font-size="8" font-family="Dela Gothic One, Arial Black, sans-serif" fill="#FFFFFF" stroke="' + OUT + '" stroke-width="2" paint-order="stroke">R</text>';
      case 'mercury': return st('M12,13 m-4.4,0 a4.4,4.4 0 1 0 8.8,0 a4.4,4.4 0 1 0 -8.8,0 M12,17.4 V22.6 M9.4,20.4 H14.6 M7.8,2.6 C8.4,6.2 15.6,6.2 16.2,2.6', '#22E6FF', 1.8);
      case 'mars': return st('M10,14 m-5,0 a5,5 0 1 0 10,0 a5,5 0 1 0 -10,0 M13.6,10.4 L20,4 M14.6,4 H20 V9.4', '#FF4A2E', 2);
    }
    if (name.indexOf('moon-') === 0) {
      const ph = name.slice(5);
      const disc = '<circle cx="12" cy="12" r="9" fill="#23116A" stroke="' + OUT + '" stroke-width="2"/>';
      const lit = '#FFF0C8';
      let d = '';
      const waxing = /waxing|first/.test(ph);
      const R = 9;
      if (/full/.test(ph)) return '<circle cx="12" cy="12" r="9" fill="' + lit + '" stroke="' + OUT + '" stroke-width="2"/><circle cx="9" cy="10" r="1.8" fill="#E8D890"/><circle cx="14.6" cy="15" r="1.4" fill="#E8D890"/>';
      if (/new/.test(ph)) return disc + '<circle cx="12" cy="12" r="9" fill="none" stroke="#8C7BFF" stroke-width="1"/>';
      const t = /crescent/.test(ph) ? 0.55 : /quarter/.test(ph) ? 0 : -0.55; // terminator bulge
      const side = waxing ? 1 : -1;
      const rx = Math.abs(t) * R;
      // lit limb on the right for waxing (northern view), left for waning
      d = 'M12,3 A9,9 0 0 ' + (side > 0 ? 1 : 0) + ' 12,21 A' + f1(rx || 0.01) + ',9 0 0 ' + ((t > 0) === (side > 0) ? 0 : 1) + ' 12,3Z';
      return disc + '<path d="' + d + '" fill="' + lit + '"/><circle cx="12" cy="12" r="9" fill="none" stroke="' + OUT + '" stroke-width="2"/>';
    }
    const sm = /^(star|con)[-:](.+)$/.exec(name);
    if (sm && FIG[sm[2]]) name = '§fig:' + sm[2];
    if (name.indexOf('§fig:') === 0) {
      const fig = FIG[name.slice(5)];
      return '<circle cx="12" cy="12" r="11.5" fill="#1A1050" stroke="' + OUT + '" stroke-width="1.2"/>' + '<path d="M' + fig.map(p => p.join(',')).join(' L') + '" fill="none" stroke="' + g + '" stroke-width="1.4" stroke-linejoin="round"/>' + fig.map((p, i) => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (i % 3 ? 1.3 : 1.9) + '" fill="#FFFFFF"/>').join('');
    }
    if (GLYPH[name]) {
      if (SB.SIGNS && SB.SIGNS.some(x => x.id === name) && name !== 'capricornus' && name !== 'scorpius') return st(GLYPH[name], g, 2);
    }
    if (FIG[name]) {
      const fig = FIG[name];
      return '<circle cx="12" cy="12" r="11.5" fill="#1A1050" stroke="' + OUT + '" stroke-width="1.2"/>' + '<path d="M' + fig.map(p => p.join(',')).join(' L') + '" fill="none" stroke="' + g + '" stroke-width="1.4" stroke-linejoin="round"/>' + fig.map((p, i) => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (i % 3 ? 1.3 : 1.9) + '" fill="#FFFFFF"/>').join('');
    }
    return fl('M12,2 L14.8,9.2 L22,12 L14.8,14.8 L12,22 L9.2,14.8 L2,12 L9.2,9.2Z', g);
  }

  // ---------- card frame (overlay svg sized to the card) ----------
  const SIZES = {
    lane: { w: 88, h: 120, bw: 4, artB: 92, nameY: 80, nameH: 16, gem: 26 },
    hand: { w: 54, h: 76, bw: 3, artB: 60, nameY: 0, nameH: 0, gem: 19 },
    board: { w: 64, h: 90, bw: 3, artB: 70, nameY: 57, nameH: 14, gem: 21 },
    detail: { w: 220, h: 308, bw: 8, artB: 182, nameY: 154, nameH: 28, gem: 48 }
  };
  const EL_FRAME = { fire: '#FF4A2E', earth: '#3FD46B', air: '#22E6FF', water: '#2F8CFF', moon: '#D9D2FF', tactic: '#FF2FB3', none: '#FFC93C' };
  function frameTpl(size, elKey) {
    const key = 'f:' + size + ':' + elKey;
    if (tplCache[key]) return tplCache[key];
    const z = Object.assign({}, SIZES[size]), W = z.w, Hh = z.h, b = z.bw, r = Math.round(W * 0.09);
    if (size === 'hand' && elKey === 'tactic') z.artB = Hh - b;
    const ec = EL_FRAME[elKey] || GOLD;
    const k = W / 88;
    let s = '<svg class="c-frame" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + Hh + '" preserveAspectRatio="none" aria-hidden="true">';
    const outer = 'M' + r + ',0.5 H' + (W - r) + ' Q' + (W - 0.5) + ',0.5 ' + (W - 0.5) + ',' + r + ' V' + (Hh - r) + ' Q' + (W - 0.5) + ',' + (Hh - 0.5) + ' ' + (W - r) + ',' + (Hh - 0.5) + ' H' + r + ' Q0.5,' + (Hh - 0.5) + ' 0.5,' + (Hh - r) + ' V' + r + ' Q0.5,0.5 ' + r + ',0.5Z';
    const ir = Math.max(2, r - b);
    const inner = 'M' + (b + ir) + ',' + b + ' H' + (W - b - ir) + ' Q' + (W - b) + ',' + b + ' ' + (W - b) + ',' + (b + ir) + ' V' + (Hh - b - ir) + ' Q' + (W - b) + ',' + (Hh - b) + ' ' + (W - b - ir) + ',' + (Hh - b) + ' H' + (b + ir) + ' Q' + b + ',' + (Hh - b) + ' ' + b + ',' + (Hh - b - ir) + ' V' + (b + ir) + ' Q' + b + ',' + b + ' ' + (b + ir) + ',' + b + 'Z';
    // lower panel behind the gems (below the art)
    if (z.artB < Hh - b) s += '<rect x="' + b + '" y="' + z.artB + '" width="' + (W - 2 * b) + '" height="' + (Hh - z.artB - b) + '" fill="#160C46"/>';
    s += '<path d="M' + b + ',' + z.artB + ' H' + (W - b) + '" stroke="' + ec + '" stroke-width="' + f1(1.6 * k + 0.4) + '"/>';
    // constellation lines crossing the art window corners (faint gold)
    s += '<path d="M' + b + ',' + f1(Hh * 0.22) + ' L' + f1(W * 0.16) + ',' + f1(Hh * 0.12) + ' L' + f1(W * 0.1) + ',' + b + ' M' + (W - b) + ',' + f1(Hh * 0.3) + ' L' + f1(W * 0.84) + ',' + f1(Hh * 0.2) + ' L' + f1(W * 0.92) + ',' + f1(Hh * 0.1) + ' L' + f1(W * 0.78) + ',' + b + '" fill="none" stroke="#FFF0A8" stroke-width="' + f1(0.8 * k + 0.3) + '" opacity="0.55"/>';
    // gold ring frame (evenodd), element inner line, highlights
    s += '<path d="' + outer + inner + '" fill="' + GOLD + '" fill-rule="evenodd"/>';
    s += '<path d="' + outer + '" fill="none" stroke="' + GOLDHI + '" stroke-width="' + f1(1.2 * k + 0.2) + '" transform="translate(' + f1(0.6 * k) + ' ' + f1(0.6 * k) + ')" opacity="0.9"/>';
    s += '<path d="' + inner + '" fill="none" stroke="' + GOLDSH + '" stroke-width="' + f1(1.1 * k + 0.2) + '"/>';
    s += '<path d="' + inner + '" fill="none" stroke="' + ec + '" stroke-width="' + f1(1.5 * k + 0.4) + '" transform="translate(0 0)" opacity="1" stroke-dasharray="none"/>';
    // constellation running through the border: engraved line with bright star studs
    const y0 = b / 2, y1 = Hh - b / 2, x0 = b / 2, x1 = W - b / 2;
    const pts = [[x0 + r * 0.6, y0], [W * 0.3, y0], [W * 0.36, y0 + b * 0.25], [W * 0.64, y0 + b * 0.25], [W * 0.7, y0], [x1 - r * 0.6, y0]];
    s += '<path d="M' + pts.map(p => f1(p[0]) + ',' + f1(p[1])).join(' L') + '" fill="none" stroke="#7A2A9A" stroke-width="' + f1(0.7 * k + 0.25) + '"/>';
    const side = [[x0, Hh * 0.28], [x0, Hh * 0.46], [x0, Hh * 0.6]], side2 = side.map(p => [x1, p[1] + Hh * 0.06]);
    s += '<path d="M' + side.map(p => f1(p[0]) + ',' + f1(p[1])).join(' L') + ' M' + side2.map(p => f1(p[0]) + ',' + f1(p[1])).join(' L') + ' M' + f1(W * 0.28) + ',' + f1(y1) + ' L' + f1(W * 0.72) + ',' + f1(y1) + '" fill="none" stroke="#7A2A9A" stroke-width="' + f1(0.7 * k + 0.25) + '"/>';
    pts.concat(side, side2, [[W * 0.28, y1], [W * 0.5, y1], [W * 0.72, y1]]).forEach((p, i) => { if (i === 0 || i === 5) return; s += '<circle cx="' + f1(p[0]) + '" cy="' + f1(p[1]) + '" r="' + f1((i % 2 ? 0.9 : 1.25) * k + 0.3) + '" fill="#FFFFFF" stroke="#7A2A9A" stroke-width="' + f1(0.35 * k + 0.1) + '"/>'; });
    // corner studs (top right and bottom corners; top left holds the cost gem)
    const stud = (x, y) => '<path d="M' + f1(x) + ',' + f1(y - 2.4 * k - 0.6) + ' L' + f1(x + 2.4 * k + 0.6) + ',' + f1(y) + ' L' + f1(x) + ',' + f1(y + 2.4 * k + 0.6) + ' L' + f1(x - 2.4 * k - 0.6) + ',' + f1(y) + 'Z" fill="' + C.magenta + '" stroke="' + OUT + '" stroke-width="' + f1(0.6 * k + 0.2) + '"/>';
    s += stud(W - b * 0.9, b * 0.9);
    // name strip banner
    if (z.nameH) {
      const ny = z.nameY, nh = z.nameH, p = nh * 0.45;
      s += '<path d="M' + (b - 1) + ',' + ny + ' H' + (W - b + 1) + ' L' + f1(W - b + 1 - p * 0.0) + ',' + (ny + nh) + ' H' + (b - 1) + 'Z" fill="#160C46" opacity="0.92"/>';
      s += '<path d="M' + (b - 1) + ',' + ny + ' H' + (W - b + 1) + ' M' + (b - 1) + ',' + (ny + nh) + ' H' + (W - b + 1) + '" stroke="' + GOLD + '" stroke-width="' + f1(1.1 * k + 0.4) + '"/>';
      s += '<path d="M' + f1(W * 0.08) + ',' + f1(ny + nh * 0.5) + ' L' + f1(W * 0.04) + ',' + f1(ny + nh * 0.5) + ' M' + f1(W * 0.92) + ',' + f1(ny + nh * 0.5) + ' L' + f1(W * 0.96) + ',' + f1(ny + nh * 0.5) + '" stroke="' + ec + '" stroke-width="' + f1(1.4 * k) + '"/>';
    }
    // dark outline outside everything
    s += '<path d="' + outer + '" fill="none" stroke="' + OUT + '" stroke-width="' + f1(1.6 * k + 0.4) + '"/>';
    s += '</svg>';
    return (tplCache[key] = s);
  }

  // gem backgrounds, injected once as CSS custom properties
  function gemSVG(kind) {
    let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">';
    if (kind === 'cost') {
      s += '<path d="' + starPts(20, 20, 19.4, 13.2, 8, -Math.PI / 2) + '" fill="' + GOLD + '" stroke="' + OUT + '" stroke-width="2.2" stroke-linejoin="round"/>';
      s += '<path d="' + starPts(20, 20, 16, 11.4, 8, -Math.PI / 2) + '" fill="none" stroke="' + GOLDHI + '" stroke-width="1"/>';
      s += '<circle cx="20" cy="20" r="11.6" fill="#3B1D9A" stroke="' + OUT + '" stroke-width="1.6"/><path d="M8.6,18 A11.6,11.6 0 0 1 28,11" stroke="#22E6FF" stroke-width="2.2" fill="none"/><path d="M12,26 A11.6,11.6 0 0 0 31.6,21" stroke="#6A3BE0" stroke-width="3" fill="none"/>';
    } else if (kind === 'pow') {
      s += '<path d="M20,1.5 L36.5,11 L36.5,29 L20,38.5 L3.5,29 L3.5,11Z" fill="' + GOLD + '" stroke="' + OUT + '" stroke-width="2.2" stroke-linejoin="round"/>';
      s += '<path d="M20,5.5 L33,13 L33,27 L20,34.5 L7,27 L7,13Z" fill="#E8204E"/><path d="M20,5.5 L33,13 L20,20 L7,13Z" fill="#FF6A6A"/><path d="M7,27 L20,20 L20,34.5Z" fill="#A3105A"/><path d="M33,27 L20,20 L20,34.5Z" fill="#C8164E"/>';
      s += '<path d="M20,5.5 L33,13 L33,27 L20,34.5 L7,27 L7,13Z" fill="none" stroke="' + OUT + '" stroke-width="1.2"/><path d="M10,12.6 L20,7 L24,9" stroke="#FFFFFF" stroke-width="1.4" fill="none" opacity="0.8"/>';
    } else if (kind === 'grd') {
      s += '<path d="M20,1.5 C26,4.5 31,5 37,5 C37,22 32,33 20,38.5 C8,33 3,22 3,5 C9,5 14,4.5 20,1.5Z" fill="' + GOLD + '" stroke="' + OUT + '" stroke-width="2.2" stroke-linejoin="round"/>';
      s += '<path d="M20,5.6 C25,8 29,8.6 33.4,8.6 C33.2,21.6 29,30 20,34.4 C11,30 6.8,21.6 6.6,8.6 C11,8.6 15,8 20,5.6Z" fill="#1E9FE8"/><path d="M20,5.6 C25,8 29,8.6 33.4,8.6 C33.3,13 32.8,17 32,20 L20,20 L8,20 C7.2,17 6.7,13 6.6,8.6 C11,8.6 15,8 20,5.6Z" fill="#5FE6FF"/><path d="M20,20 L32,20 C30,27 26,31.6 20,34.4Z" fill="#1A5ED8"/>';
      s += '<path d="M20,5.6 C25,8 29,8.6 33.4,8.6 C33.2,21.6 29,30 20,34.4 C11,30 6.8,21.6 6.6,8.6 C11,8.6 15,8 20,5.6Z" fill="none" stroke="' + OUT + '" stroke-width="1.2"/><path d="M9.5,11 C13,10.6 16,9.6 19,8" stroke="#FFFFFF" stroke-width="1.4" fill="none" opacity="0.85"/>';
    } else if (kind === 'el') {
      s += '<path d="M20,3 L37,20 L20,37 L3,20Z" fill="#160C46" stroke="' + GOLD + '" stroke-width="3"/><path d="M20,3 L37,20 L20,37 L3,20Z" fill="none" stroke="' + OUT + '" stroke-width="1.2"/>';
    }
    return s + '</svg>';
  }
  let styleDone = false;
  function ensureStyle() {
    if (styleDone || typeof document === 'undefined') return;
    styleDone = true;
    const st = document.createElement('style');
    st.id = 'sb-art-gems';
    const u = k => 'url("' + dataURI(gemSVG(k)) + '")';
    st.textContent = ':root{--sb-gem-cost:' + u('cost') + ';--sb-gem-pow:' + u('pow') + ';--sb-gem-grd:' + u('grd') + ';--sb-gem-el:' + u('el') + ';--sb-back:url("' + dataURI(uniq(backTpl())) + '");}';
    (document.head || document.documentElement).appendChild(st);
  }

  // ---------- card back and logo ----------
  function backTpl() {
    if (tplCache.back) return tplCache.back;
    let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 140">';
    s += '<rect x="1" y="1" width="98" height="138" rx="9" fill="#0B0F2E"/>';
    s += '<rect x="7" y="7" width="86" height="126" rx="5" fill="#3B1D7A"/>';
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; s += '<path d="M50,70 L' + f1(50 + Math.cos(a) * 70) + ',' + f1(70 + Math.sin(a) * 70) + '" stroke="' + (i % 2 ? '#5A2FB0' : '#2A1468') + '" stroke-width="' + (i % 2 ? 7 : 4) + '"/>'; }
    s += '<rect x="7" y="7" width="86" height="126" rx="5" fill="none" stroke="#FF2FB3" stroke-width="1.4"/>';
    s += '<circle cx="50" cy="70" r="31" fill="#0B0F2E" stroke="' + GOLD + '" stroke-width="3"/><circle cx="50" cy="70" r="26" fill="none" stroke="#22E6FF" stroke-width="1.2" stroke-dasharray="2 3"/>';
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 - Math.PI / 2; s += '<circle cx="' + f1(50 + Math.cos(a) * 31) + '" cy="' + f1(70 + Math.sin(a) * 31) + '" r="2.1" fill="#FFF0A8" stroke="' + OUT + '" stroke-width="0.8"/>'; }
    s += '<path d="' + starPts(50, 70, 25, 8.5, 8, -Math.PI / 2) + '" fill="' + GOLD + '" stroke="' + OUT + '" stroke-width="1.6" stroke-linejoin="round"/>';
    s += '<path d="' + starPts(50, 70, 13, 4, 4, -Math.PI / 4) + '" fill="#FF2FB3" stroke="' + OUT + '" stroke-width="1.2"/>';
    s += '<circle cx="50" cy="70" r="3.4" fill="#FFFFFF"/>';
    s += '<path d="M14,22 L26,16 L34,24 M86,118 L74,124 L66,116 M14,116 L22,124 M86,22 L78,16" fill="none" stroke="#FFF0A8" stroke-width="1.2"/>';
    [[14, 22], [26, 16], [34, 24], [86, 118], [74, 124], [66, 116], [14, 116], [22, 124], [86, 22], [78, 16]].forEach(p => { s += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="1.8" fill="#FFFFFF"/>'; });
    s += '<rect x="2.6" y="2.6" width="94.8" height="134.8" rx="8" fill="none" stroke="' + GOLD + '" stroke-width="4.4"/><rect x="0.8" y="0.8" width="98.4" height="138.4" rx="9.5" fill="none" stroke="' + OUT + '" stroke-width="1.4"/><rect x="5" y="5" width="90" height="130" rx="6" fill="none" stroke="' + GOLDSH + '" stroke-width="1"/>';
    s += '</svg>';
    return (tplCache.back = s);
  }
  function logoTpl() {
    if (tplCache.logo) return tplCache.logo;
    const font = "font-family=\"'Dela Gothic One', 'Arial Black', sans-serif\"";
    let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 110">';
    s += '<defs><linearGradient id="§lg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFBD0"/><stop offset="0.45" stop-color="#FFC93C"/><stop offset="0.5" stop-color="#FF9A2E"/><stop offset="1" stop-color="#FFC93C"/></linearGradient></defs>';
    s += '<path d="M12,30 L58,18 L104,40 L160,10 L214,36 L262,20 L308,34" fill="none" stroke="#FFF0A8" stroke-width="1.6" opacity="0.8"/>';
    [[12, 30], [58, 18], [104, 40], [160, 10], [214, 36], [262, 20], [308, 34]].forEach((p, i) => { s += sparkle(p[0], p[1], i % 2 ? 3.4 : 5, i % 3 === 0 ? '#22E6FF' : '#FFF0A8'); });
    const t = '<text x="160" y="84" text-anchor="middle" font-size="58" ' + font + ' letter-spacing="1" textLength="296" lengthAdjust="spacingAndGlyphs">SKYBIND</text>';
    s += '<g transform="translate(4 5)" fill="#FF2FB3" stroke="#FF2FB3" stroke-width="10" stroke-linejoin="round">' + t + '</g>';
    s += '<g transform="translate(-3 -2)" fill="#22E6FF" stroke="#22E6FF" stroke-width="10" stroke-linejoin="round" opacity="0.9">' + t + '</g>';
    s += '<g fill="' + OUT + '" stroke="' + OUT + '" stroke-width="11" stroke-linejoin="round">' + t + '</g>';
    s += '<g fill="url(#§lg)" stroke="#FFF0A8" stroke-width="1.2">' + t + '</g>';
    s += '<path d="M24,94 L296,94" stroke="' + GOLD + '" stroke-width="2"/>' + sparkle(160, 95, 6, '#FFFFFF');
    s += '</svg>';
    return (tplCache.logo = s);
  }

  // ---------- the card element ----------
  function resolve(src) {
    let def, inst = null;
    if (src == null) def = getDef('?');
    else if (typeof src === 'string') def = getDef(src);
    else if (src.cardId) { def = getDef(src.cardId); inst = src; }
    else if (src.id && (src.kind || src.name)) def = src;
    else def = getDef(src.id || '?');
    return { def, inst };
  }
  const traitLabel = t => ({ charge: 'Charge', bulwark: 'Bulwark', resound: 'Resound', tide: 'Tide', pierce: 'Pierce', firststrike: 'First Strike', moonlit: 'Moonlit', starcharge: 'Star Charge', deeptide: 'Deep Tide', aegis: 'Aegis', chorus: 'Chorus' }[t] || String(t).replace(/^\w/, c => c.toUpperCase()));
  function sigilHTML(sig, size, def) {
    if (!sig) return '';
    const L = SB.LINEAGES[def.lineage] || null;
    const sea = sig.season || (L && L.season), sta = sig.star || (L && L.star);
    if (!sea && !sta) return '';
    return '<div class="c-sig"><i class="sig sig-season' + (sig.seasonTrue ? ' on' : '') + '" title="Season sign">' + svgIcon(sea || 'aries') + '</i><i class="sig sig-star' + (sig.starTrue ? ' on' : '') + '" title="Star sign">' + svgIcon(sta || 'aries') + '</i></div>';
  }
  const svgIcon = n => '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">' + iconBody(n) + '</svg>';

  function card(src, size, opts) {
    ensureStyle();
    size = SIZES[size] ? size : 'lane';
    opts = opts || {};
    const R = resolve(src), def = R.def, inst = R.inst || {};
    const a = artKeyOf(def);
    const isTac = a.kind === 'tactic';
    const elKey = isTac ? 'tactic' : (def.element || a.element || 'none');
    const el = document.createElement('div');
    const loaner = opts.loaner != null ? opts.loaner : !!inst.loaner;
    el.className = 'card size-' + size + ' el-' + elKey + (isTac ? ' kind-tactic' : ' kind-creature') + (a.tier === 'drift' ? ' tier-drift' : a.tier === 'star' ? ' tier-star' : a.tier === 3 ? ' tier-3' : '') + (loaner ? ' loaner' : '');
    el.dataset.cardId = def.id || '';
    if (inst.uid) el.dataset.uid = inst.uid;
    if (opts.faceDown) {
      el.classList.add('face-down');
      el.innerHTML = '<div class="c-back"></div>';
      el._sb = { opts, def, faceDown: true };
      return el;
    }
    let h = '<div class="c-art"><img alt="" draggable="false" src="' + creatureURI(def) + '"></div>';
    h += frameTpl(size, elKey);
    if (size !== 'hand') h += '<div class="c-name"><span data-fit data-fit-lines="1" data-fit-min="' + (size === 'detail' ? 13 : 11) + '" data-fit-max="' + (size === 'detail' ? 19 : size === 'board' ? 11 : 12.5) + '"' + (/\s/.test(def.name || '') ? ' data-short="' + SB.util.esc(String(def.name).split(/\s+/).pop()) + '"' : '') + '>' + SB.util.esc(def.name || '') + '</span></div>';
    h += '<div class="c-gem c-cost"><span></span></div>';
    if (!isTac) h += '<div class="c-gem c-pow"><span></span></div><div class="c-gem c-grd"><span></span></div>';
    if (size !== 'hand') h += '<div class="c-elem">' + svgIcon(isTac ? 'starlight' : elKey) + '</div>';
    if (size !== 'hand' && !isTac && def.tier) h += '<div class="c-tier t-' + def.tier + '">' + (def.tier === 'drift' ? 'Drift' : def.tier === 'star' ? '\u2605 Star' : 'Tier ' + def.tier) + '</div>';
    const sig = opts.sigils || ((inst.seasonTrue != null || inst.seasonSign) && def.lineage && SB.LINEAGES[def.lineage] ? { season: inst.seasonSign, star: inst.starSign, seasonTrue: inst.seasonTrue, starTrue: inst.starTrue } : null);
    if (size !== 'hand' && !isTac) h += sigilHTML(sig, size, def);
    if (size === 'detail') {
      const tierTxt = a.tier === 'drift' ? 'Drift form' : a.tier === 'star' ? 'Star form' : def.tier ? 'Tier ' + def.tier : '';
      const sub = isTac ? (def.strike ? 'Tactic · Strike' : 'Tactic') : [(SB.ELEMENTS[def.element] || {}).name, def.lineage && SB.LINEAGES[def.lineage] ? SB.LINEAGES[def.lineage].name : null, tierTxt].filter(Boolean).join(' · ');
      const tr = (def.traits || []).map(traitLabel).join(' · ');
      const sky = (SB.battle && opts.mars && def.textMars) ? def.textMars : def.text;
      h += '<div class="c-sub"><span data-fit data-fit-lines="1" data-fit-min="11" data-fit-max="12">' + SB.util.esc(sub) + '</span></div>';
      // trait names in bold: where the rules text names a trait ("Resound: ..."), that word is bolded in place;
      // traits the text does not name go in front (the text used to repeat them: "Resound Resound: ...")
      const skyT = String(sky || '');
      let body = SB.util.esc(skyT); const front = [];
      (def.traits || []).map(traitLabel).forEach(t => {
        const e = SB.util.esc(t), i = body.toLowerCase().indexOf(e.toLowerCase() + ':');
        if (i >= 0) body = body.slice(0, i) + '<b>' + body.slice(i, i + e.length) + '</b>' + body.slice(i + e.length); else front.push(e);
      });
      if (front.length) body = '<b>' + front.join(' · ') + '</b> ' + body;
      h += '<div class="c-text"><span data-fit data-fit-lines="4" data-fit-min="11" data-fit-max="13">' + body + '</span></div>';
    }
    h += '<div class="c-prev" hidden><b></b><i></i></div><div class="c-hold" hidden><span>HOLD</span></div>';
    el.innerHTML = h;
    el._sb = { def, inst, base: { cost: def.cost, power: def.power, guard: def.guard } };
    updateCard(el, Object.assign({
      cost: opts.cost != null ? opts.cost : def.cost,
      power: opts.power != null ? opts.power : inst.power != null ? inst.power : (def.power != null ? Math.max(loaner && def.power ? 1 : 0, def.power - (loaner && def.power ? 1 : 0)) : 0),
      guard: opts.guard != null ? opts.guard : inst.guard != null ? inst.guard : def.guard,
      maxGuard: opts.maxGuard != null ? opts.maxGuard : inst.maxGuard != null ? inst.maxGuard : def.guard
    }, { preview: opts.preview, bindable: opts.bindable, hold: opts.hold, dim: opts.dim }));
    scheduleFit(el);
    return el;
  }
  function scheduleFit(el) {
    const run = () => { if (el.isConnected) fitCard(el); };
    if (typeof Promise !== 'undefined') Promise.resolve().then(run);
    if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) document.fonts.ready.then(run);
  }
  function fitCard(el) { if (SB.fitText) el.querySelectorAll('[data-fit]').forEach(n => SB.fitText(n)); }
  function updateCard(el, opts) {
    if (!el || !el._sb || el._sb.faceDown) return el;
    opts = opts || {};
    const st = el._sb, base = st.base || {};
    const set = (cls, v, baseV, kind) => {
      const n = el.querySelector(cls + ' span');
      if (!n || v == null) return;
      n.textContent = v;
      const g = n.parentNode;
      g.classList.toggle('up', baseV != null && v > baseV && kind !== 'cost');
      g.classList.toggle('down', baseV != null && v < baseV && kind !== 'cost');
      if (kind === 'cost') g.classList.toggle('disc', baseV != null && v < baseV);
      if (kind === 'grd') g.classList.toggle('dmg', st.maxGuard != null && v < st.maxGuard);
      g.classList.toggle('two', String(v).length > 1);
    };
    if (opts.maxGuard != null) st.maxGuard = opts.maxGuard;
    if (opts.cost != null) set('.c-cost', opts.cost, base.cost, 'cost');
    if (opts.power != null) set('.c-pow', opts.power, base.power, 'pow');
    if (opts.guard != null) set('.c-grd', opts.guard, st.maxGuard != null ? st.maxGuard : base.guard, 'grd');
    if ('preview' in opts) {
      const pv = el.querySelector('.c-prev');
      const p = opts.preview;
      if (pv) {
        if (p && p.dmg && p.result && p.result !== 'none') {
          pv.hidden = false;
          pv.className = 'c-prev ' + (p.result === 'shatter' ? 'shatter' : 'bind');
          pv.querySelector('b').textContent = '\u2212' + p.dmg;
          pv.querySelector('i').textContent = p.result === 'shatter' ? 'SHATTER' : 'BIND';
        } else if (p && p.dmg) {
          pv.hidden = false; pv.className = 'c-prev hit';
          pv.querySelector('b').textContent = '\u2212' + p.dmg; pv.querySelector('i').textContent = 'HIT';
        } else pv.hidden = true;
      }
    }
    if ('bindable' in opts) el.classList.toggle('bindable', !!opts.bindable);
    if ('hold' in opts) { el.classList.toggle('hold', !!opts.hold); const hd = el.querySelector('.c-hold'); if (hd) hd.hidden = !opts.hold; }
    if ('dim' in opts) el.classList.toggle('dim', !!opts.dim);
    if ('loaner' in opts && opts.loaner != null) el.classList.toggle('loaner', !!opts.loaner);
    return el;
  }

  SB.art = {
    card,
    updateCard,
    fitCard,
    creatureSVG(cardId) { const d = typeof cardId === 'object' && cardId ? (cardId.cardId ? getDef(cardId.cardId) : cardId) : getDef(cardId); return uniq(creatureTpl(d)); },
    creatureURI(cardId) { return creatureURI(typeof cardId === 'object' && cardId ? (cardId.cardId ? getDef(cardId.cardId) : cardId) : getDef(cardId)); },
    // portrait(id, mood, crop): HTML string of the heroine's illustrated portrait filling its box.
    // mood: idle | cut | hurt | win (a light grade). crop: full | tall | bust (default) | face.
    portrait(heroId, mood, crop) { return portraitHTML(heroId, mood, crop); },
    // shot(name): data URI of a derived heroine shot ('vivi-finisher', 'troupe', ...) or null
    shot,
    // the raw image (data URI) of a heroine, or null if it isn't embedded
    portraitURI(heroId) { return heroImage(heroId); },
    drawPortrait,
    hasPortrait(heroId) { return !!heroImage(heroId); },
    heroColor(heroId) { return isArch(heroId) ? archCol(heroId) : (HERO_COL[heroId] || HERO_COL.vivi).slice(); },
    heroIds: HERO_IDS,
    HERO_CROP,
    cardBack() { return uniq(backTpl()); },
    icon(name) { return '<svg class="sb-icon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">' + iconBody(name) + '</svg>'; },
    logo() { return uniq(logoTpl()); },
    elementColor(el) { return EL_FRAME[el] || GOLD; },
    figures: FIG,
    glyphs: GLYPH,
    SIZES
  };
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
