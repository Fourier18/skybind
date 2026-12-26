/* Skybind art (agent D): creatures, heroines, card frames, icons, logo, card back.
   Everything is drawn in code as layered SVG with hard cel shading and thick dark outlines.
   API (contract section 8): SB.art.card, updateCard, creatureSVG, portrait, cardBack, icon, logo.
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
    if (o.ridge) s += '<path d="' + d + '" fill="none" stroke="' + o.ridge + '" stroke-width="' + (w * 0.9) + '" stroke-dasharray="1.2 2.6" opacity="0.7"/>';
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

  // creature eye: fierce anime eye with lid, iris, pupil, two highlights; side -1 = left eye
  function ceye(cx, cy, k, side, iris, o) {
    o = o || {};
    const id = '§e' + (pn++);
    const sc = 'M-1,-0.15 C-0.5,-0.8 0.6,-0.98 1.12,-0.58 C1.02,0.3 0.45,0.85 -0.2,0.8 C-0.72,0.72 -1.02,0.35 -1,-0.15Z';
    let s = '<g transform="translate(' + cx + ' ' + cy + ') scale(' + f1(k * side) + ' ' + k + ')">';
    s += '<defs><clipPath id="' + id + '"><path d="' + sc + '"/></clipPath></defs>';
    s += '<path d="' + sc + '" fill="' + (o.sclera || '#FFFFFF') + '"/>';
    s += '<g clip-path="url(#' + id + ')">';
    s += '<ellipse cx="0.12" cy="0.12" rx="0.58" ry="0.74" fill="' + iris.b + '"/>';
    s += '<ellipse cx="0.12" cy="-0.22" rx="0.56" ry="0.42" fill="' + iris.s + '"/>';
    s += '<ellipse cx="0.14" cy="0.52" rx="0.38" ry="0.2" fill="' + iris.h + '"/>';
    s += o.slit ? '<ellipse cx="0.14" cy="0.12" rx="0.11" ry="0.46" fill="' + OUT + '"/>' : '<ellipse cx="0.14" cy="0.14" rx="0.22" ry="0.36" fill="' + OUT + '"/>';
    s += '<path d="M-1.2,-0.62 C-0.5,-1.2 0.6,-1.3 1.3,-0.8 L1.3,-0.35 C0.6,-0.7 -0.4,-0.62 -1.2,-0.1Z" fill="' + (o.lidShade || '#6B5BD6') + '" opacity="0.35"/>';
    s += '<circle cx="-0.18" cy="-0.22" r="0.21" fill="#FFFFFF"/><circle cx="0.38" cy="0.44" r="0.1" fill="#FFFFFF"/>';
    s += '</g>';
    s += '<path d="' + sc + '" fill="none" stroke="' + OUT + '" stroke-width="0.16"/>';
    s += '<path d="M-1.08,-0.12 C-0.5,-0.86 0.62,-1.04 1.32,-0.66 L1.5,-0.98 L1.02,-0.38Z" fill="' + OUT + '" stroke="' + OUT + '" stroke-width="0.14" stroke-linejoin="round"/>';
    if (!o.noBrow) s += '<path d="M-1.25,-0.75 L1.15,-1.62 L1.05,-1.25 L-1.1,-0.52Z" fill="' + (o.brow || OUT) + '" stroke="' + OUT + '" stroke-width="0.1"/>';
    if (o.glow) s += '<path d="' + sc + '" fill="' + o.glow + '" opacity="0.25"/>';
    return s + '</g>';
  }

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

  // ---------- creature rigs ----------
  function ramRig(t, pal) {
    pal = pal || {};
    const W = pal.body || P.fire, F = pal.face || P.cream, H = pal.horn || P.gold, IR = pal.iris || IRIS.gold, FL = pal.flame || P.flameIn;
    let s = '';
    if (t === 1) {
      s += shadowE(50, 90, 22);
      s += sparkle(18, 30, 4) + sparkle(82, 26, 3) + sparkle(84, 64, 2.4, '#22E6FF');
      s += part(flame(72, 70, 12, 18, 3, 6), W, { w: 2 });
      s += tube('M39,76 L39,86', 7, F) + tube('M61,76 L61,86', 7, F);
      s += tube('M45,78 L45,88', 7.5, F) + tube('M55,78 L55,88', 7.5, F);
      s += tube('M45,87 L45,88.5', 8, P.hoof, { cap: 'butt' }) + tube('M55,87 L55,88.5', 8, P.hoof, { cap: 'butt' });
      s += part(blob(50, 66, 22, 15, 11, 3.6, 0.3), W, { w: 2.6 });
      s += part(flame(50, 44, 15, 17, 3, -2), W, { inner: '<path d="' + flame(50, 44, 8, 10, 2, -1) + '" fill="' + FL.b + '"/>' });
      s += part(lock(37, 50, 27, 55, 7, 2), W) + part(mir(lock(37, 50, 27, 55, 7, 2)), W);
      s += part('M38,51 C38,39 62,39 62,51 C62,63 57,72 50,72 C43,72 38,63 38,51Z', F, { sx: -2, sy: -2.4 });
      s += part(blob(50, 43, 12, 5, 7, 2.4, 0.2), W, { w: 2 });
      s += tube('M41,45 C32,36 21,42 23,50 C25,57 34,57 33,51 C32,47 28,48 28,51', 5.5, H, { ridge: GOLDSH });
      s += tube(mir('M41,45 C32,36 21,42 23,50 C25,57 34,57 33,51 C32,47 28,48 28,51'), 5.5, H, { ridge: GOLDSH });
      s += ceye(44.2, 56, 4.6, -1, IR) + ceye(55.8, 56, 4.6, 1, IR);
      s += '<path d="M40,62 L43,63 L40,64.5Z M60,62 L57,63 L60,64.5Z" fill="#FF2FB3"/>';
      s += '<ellipse cx="47.6" cy="65" rx="1" ry="0.8" fill="' + OUT + '"/><ellipse cx="52.4" cy="65" rx="1" ry="0.8" fill="' + OUT + '"/>';
      s += ln('M45.5,68 Q50,70.5 54.5,67.2', OUT, 1.3) + '<path d="M52.4,68.6 L53.6,68.2 L53.2,70.4Z" fill="#FFF" stroke="' + OUT + '" stroke-width="0.5"/>';
    } else if (t === 2) {
      s += shadowE(50, 92, 26);
      s += sparkle(14, 20, 4.5) + sparkle(88, 34, 3.2, '#22E6FF') + sparkle(86, 80, 2.6);
      s += part(starPts(50, 40, 30, 18, 9, -Math.PI / 2), { b: W.b, s: W.s, h: FL.h }, { w: 2, inner: '<path d="' + starPts(50, 40, 22, 14, 9, -Math.PI / 2 + 0.3) + '" fill="' + FL.b + '" opacity="0.9"/>' });
      s += part(flame(80, 66, 14, 26, 3, 10), W, { w: 2 });
      s += tube('M37,70 L34,90', 6, W) + tube('M63,70 L66,90', 6, W);
      s += tube('M44,72 L42.5,92', 6.5, F) + tube('M56,72 L57.5,92', 6.5, F);
      s += tube('M42.4,89.5 L42.2,92', 8, H, { cap: 'butt' }) + tube('M57.6,89.5 L57.8,92', 8, H, { cap: 'butt' });
      s += tube('M34,88 L33.8,90.5', 7, P.hoof, { cap: 'butt' }) + tube('M66,88 L66.2,90.5', 7, P.hoof, { cap: 'butt' });
      s += part(blob(50, 64, 26, 13, 13, 3.2, 0.1), W, { w: 2.6 });
      s += part(blob(50, 58, 11, 8, 8, 2.4, 0.4), F, { w: 2 });
      s += part(lock(39, 37, 26, 42, 8, 3), W) + part(mir(lock(39, 37, 26, 42, 8, 3)), W);
      s += part('M40,36 C40,24 60,24 60,36 C60,49 55,58 50,58 C45,58 40,49 40,36Z', F, { sx: -2, sy: -2.4 });
      s += part(flame(50, 30, 20, 22, 4, 3), W, { inner: '<path d="' + flame(50, 30, 11, 13, 3, 2) + '" fill="' + FL.b + '"/>' });
      s += part(blob(50, 28.5, 11, 4.5, 8, 2.2, 0.1), W, { w: 2 });
      s += tube('M42,30 C29,17 10,24 12,39 C14,52 30,53 30,43 C30,35 21,35 22,41', 6.5, H, { ridge: GOLDSH });
      s += tube(mir('M42,30 C29,17 10,24 12,39 C14,52 30,53 30,43 C30,35 21,35 22,41'), 6.5, H, { ridge: GOLDSH });
      s += part('M50,27 L53,31 L50,35 L47,31Z', P.cyan, { w: 1.4 });
      s += ceye(45, 41, 4.3, -1, IR) + ceye(55, 41, 4.3, 1, IR);
      s += '<path d="M41,46 L45,47.2 L41,48.6Z M59,46 L55,47.2 L59,48.6Z" fill="#FF2FB3"/>';
      s += '<ellipse cx="47.8" cy="51.5" rx="0.9" ry="0.7" fill="' + OUT + '"/><ellipse cx="52.2" cy="51.5" rx="0.9" ry="0.7" fill="' + OUT + '"/>';
      s += ln('M46,54.2 Q50,56.6 54,53.6', OUT, 1.2) + '<path d="M46.8,54.6 L47.8,54.9 L47.4,56.8Z M52.2,54.9 L53.2,54.4 L52.8,56.6Z" fill="#FFF" stroke="' + OUT + '" stroke-width="0.45"/>';
    } else {
      s += shadowE(50, 94, 28);
      s += sparkle(10, 60, 3.4, '#22E6FF') + sparkle(90, 58, 3.4) + sparkle(50, 6, 3.2);
      const wing = 'M42,54 C30,40 16,34 3,16 C11,20 17,20 21,18 C19,25 21,29 25,30 C22,35 25,39 31,39 C29,43 33,47 39,47Z';
      s += part(wing, P.fireD, { w: 2.2, inner: '<path d="M40,52 C30,42 20,36 10,24" stroke="#FFC93C" stroke-width="1.2" fill="none"/>' });
      s += part(mir(wing), P.fireD, { w: 2.2, inner: '<path d="M60,52 C70,42 80,36 90,24" stroke="#FFC93C" stroke-width="1.2" fill="none"/>' });
      s += part(flame(50, 32, 22, 26, 5, 0), P.fireD, { inner: '<path d="' + flame(50, 32, 12, 16, 3, 0) + '" fill="' + FL.b + '"/>' });
      s += part(flame(82, 74, 12, 22, 3, 8), W, { w: 2 });
      s += tube('M39,72 L34,92', 4.6, W) + tube('M61,72 L66,92', 4.6, W);
      s += tube('M44,74 L41.5,94', 5, W) + tube('M56,74 L58.5,94', 5, W);
      s += tube('M42.8,82 L42,88', 6.2, H, { cap: 'butt' }) + tube('M57.2,82 L58,88', 6.2, H, { cap: 'butt' });
      s += tube('M41.5,92 L41.3,94.5', 6.4, P.hoof, { cap: 'butt' }) + tube('M58.5,92 L58.7,94.5', 6.4, P.hoof, { cap: 'butt' });
      s += part('M33,66 C32,54 41,47 50,47 C59,47 68,54 67,66 C66,75 58,80 50,80 C42,80 34,75 33,66Z', W, { w: 2.6 });
      s += part('M39,56 L50,50 L61,56 L59,69 L50,76 L41,69Z', P.goldC, { w: 2, inner: '<path d="M50,50 L50,76" stroke="' + GOLDSH + '" stroke-width="1"/>' });
      s += part('M50,57 L54,62 L50,67 L46,62Z', P.cyan, { w: 1.4 });
      s += '<g transform="translate(50 40) scale(1.32) translate(-50 -40)">';
      s += part('M42,30 L50,21 L58,30 L58,40 C57,47 54,51 50,51 C46,51 43,47 42,40Z', F, { sx: -1.8, sy: -2.2 });
      s += part('M40,31 L50,17 L60,31 L56,34 L50,28 L44,34Z', P.goldC, { w: 2 });
      const horn = 'M43,27 C37,16 28,11 15,12 C25,16 31,22 34,32 C37,32 40,31 43,27Z';
      s += part(horn, P.goldC, { w: 2.2, inner: ln('M41,27 C36,19 28,14 18,13', GOLDSH, 1) });
      s += part(mir(horn), P.goldC, { w: 2.2, inner: ln('M59,27 C64,19 72,14 82,13', GOLDSH, 1) });
      s += part('M50,19 L52.2,23 L50,26.5 L47.8,23Z', P.mag, { w: 1.1 });
      s += ceye(45.6, 37.5, 3.9, -1, IRIS.cyan, { slit: true, glow: '#22E6FF' }) + ceye(54.4, 37.5, 3.9, 1, IRIS.cyan, { slit: true, glow: '#22E6FF' });
      s += '<path d="M42,42 L45.6,43 L42.2,44.4Z M58,42 L54.4,43 L57.8,44.4Z" fill="#FF2FB3"/>';
      s += ln('M46.4,47 Q50,48.6 53.6,46.4', OUT, 1.1);
      s += '</g>';
    }
    return s;
  }

  function bullRig(t, pal) {
    pal = pal || {};
    const B = pal.body || P.earth, M = pal.moss || P.moss, MU = pal.muzzle || P.mint, H = pal.horn || P.gold, IR = pal.iris || IRIS.gold;
    let s = '';
    if (t === 1) {
      s += shadowE(50, 91, 26);
      s += sparkle(16, 28, 3.6) + sparkle(86, 36, 2.8, '#22E6FF');
      s += tube('M37,76 L37,87', 9, B) + tube('M63,76 L63,87', 9, B);
      s += tube('M44,78 L44,89', 9.5, B) + tube('M56,78 L56,89', 9.5, B);
      [37, 63].forEach(x => { s += tube('M' + x + ',86 L' + x + ',88', 10, P.hoof, { cap: 'butt' }); });
      [44, 56].forEach(x => { s += tube('M' + x + ',88 L' + x + ',90', 10.5, P.hoof, { cap: 'butt' }); });
      s += part('M25,66 C25,50 37,45 50,45 C63,45 75,50 75,66 C75,80 64,86 50,86 C36,86 25,80 25,66Z', B, { w: 2.6 });
      s += part(blob(50, 48, 21, 7, 10, 3, 3.3), M, { w: 2.2 });
      s += part(lock(54, 42, 60, 30, 7, -2), M) + part(lock(50, 42, 44, 32, 5, 2), M);
      s += part(lock(36, 54, 25, 52, 7, -2), B) + part(mir(lock(36, 54, 25, 52, 7, -2)), B);
      s += part('M38,49 C33,47 29,41 31,35 C35,39 38,41 42,44Z', H, { w: 2 }) + part(mir('M38,49 C33,47 29,41 31,35 C35,39 38,41 42,44Z'), H, { w: 2 });
      s += part('M34,59 C34,47 42,43 50,43 C58,43 66,47 66,59 C66,69 60,75 50,75 C40,75 34,69 34,59Z', B, { sx: -2, sy: -2.6 });
      s += part(blob(50, 45.5, 9, 4, 7, 2, 0.3), M, { w: 1.8 });
      s += part('M38.5,67.5 C38.5,62 44,61 50,61 C56,61 61.5,62 61.5,67.5 C61.5,72.5 56,75 50,75 C44,75 38.5,72.5 38.5,67.5Z', MU, { sx: -1.5, sy: -1.8 });
      s += '<ellipse cx="45.5" cy="67.5" rx="1.6" ry="1.1" fill="' + OUT + '"/><ellipse cx="54.5" cy="67.5" rx="1.6" ry="1.1" fill="' + OUT + '"/>';
      s += '<path d="M47,73.5 A3,3 0 1 0 53,73.5" fill="none" stroke="' + OUT + '" stroke-width="3.2"/><path d="M47,73.5 A3,3 0 1 0 53,73.5" fill="none" stroke="' + GOLD + '" stroke-width="1.6"/>';
      s += ceye(43.2, 56, 4.4, -1, IR) + ceye(56.8, 56, 4.4, 1, IR);
      s += '<path d="M48,49.5 L50,46.5 L52,49.5 L50,51Z" fill="' + GOLD + '" stroke="' + OUT + '" stroke-width="0.8"/>';
    } else if (t === 2) {
      s += shadowE(50, 93, 32);
      s += sparkle(10, 22, 4) + sparkle(90, 22, 3, '#22E6FF') + sparkle(90, 78, 2.4);
      s += tube('M30,74 L29,92', 8, B) + tube('M70,74 L71,92', 8, B);
      s += tube('M40,76 L39,94', 8.5, B) + tube('M60,76 L61,94', 8.5, B);
      [[29, 90], [71, 90], [39, 92], [61, 92]].forEach(([x, y]) => { s += tube('M' + x + ',' + y + ' L' + x + ',' + (y + 2.2) + '', 9.5, P.hoof, { cap: 'butt' }); });
      s += part(lock(30, 46, 20, 22, 8, -3), M) + part(lock(40, 40, 36, 12, 9, 2), M) + part(lock(60, 40, 66, 13, 9, -2), M) + part(lock(70, 46, 82, 24, 8, 3), M);
      s += part(lock(50, 40, 50, 8, 10, 0), P.jade);
      s += part('M19,62 C19,46 33,40 50,40 C67,40 81,46 81,62 C81,76 68,83 50,83 C32,83 19,76 19,62Z', B, { w: 2.6 });
      s += part(blob(50, 43, 26, 7, 12, 3.2, 3.3), M, { w: 2.2 });
      s += part('M24,52 L29,46 L33,53 L28,58Z', P.crystal, { w: 1.6 }) + part(mir('M24,52 L29,46 L33,53 L28,58Z'), P.crystal, { w: 1.6 });
      s += part(lock(37, 45, 23, 44, 7, -2), B) + part(mir(lock(37, 45, 23, 44, 7, -2)), B);
      const hn = 'M39,40 C28,40 15,32 12,18 C21,25 30,29 42,33Z';
      s += part(hn, H, { w: 2.2 }) + part(mir(hn), H, { w: 2.2 });
      s += part('M36,50 C36,38 43,34 50,34 C57,34 64,38 64,50 C64,62 58,68 50,68 C42,68 36,62 36,50Z', B, { sx: -2, sy: -2.6 });
      s += part(blob(50, 36.5, 9, 3.6, 7, 2, 0.3), M, { w: 1.8 });
      s += part('M40,61 C40,56.5 45,55.5 50,55.5 C55,55.5 60,56.5 60,61 C60,65.5 55,68 50,68 C45,68 40,65.5 40,61Z', MU, { sx: -1.4, sy: -1.6 });
      s += '<ellipse cx="46" cy="61" rx="1.5" ry="1" fill="' + OUT + '"/><ellipse cx="54" cy="61" rx="1.5" ry="1" fill="' + OUT + '"/>';
      s += ceye(44.2, 48.4, 4, -1, IR) + ceye(55.8, 48.4, 4, 1, IR);
      s += '<path d="M47.5,41 L50,37.5 L52.5,41 L50,43Z" fill="#22E6FF" stroke="' + OUT + '" stroke-width="0.8"/>';
    } else {
      s += shadowE(50, 95, 36);
      s += sparkle(8, 42, 3.6, '#22E6FF') + sparkle(92, 40, 3.6) + sparkle(50, 4, 3);
      const spk = (x, y, h, w) => part('M' + (x - w) + ',' + y + ' L' + x + ',' + (y - h) + ' L' + (x + w) + ',' + y + 'Z', P.crystal, { w: 1.8, sx: -1.4, sy: -1 });
      s += spk(30, 44, 18, 6) + spk(42, 38, 26, 6) + spk(58, 38, 26, 6) + spk(70, 44, 18, 6) + spk(50, 36, 30, 6);
      s += tube('M27,76 L24,94', 10, B) + tube('M73,76 L76,94', 10, B);
      s += tube('M38,78 L36.5,96', 10.5, B) + tube('M62,78 L63.5,96', 10.5, B);
      [[25, 84], [75, 84], [37, 86], [63, 86]].forEach(([x, y]) => { s += tube('M' + x + ',' + y + ' L' + x + ',' + (y + 4) + '', 12, P.goldC, { cap: 'butt' }); });
      [[24, 92], [76, 92], [36.5, 94], [63.5, 94]].forEach(([x, y]) => { s += tube('M' + x + ',' + y + ' L' + x + ',' + (y + 2.4) + '', 11.5, P.hoof, { cap: 'butt' }); });
      s += part('M13,62 C13,42 31,35 50,35 C69,35 87,42 87,62 C87,78 70,86 50,86 C30,86 13,78 13,62Z', B, { w: 2.8 });
      const pad = 'M14,58 C14,46 22,40 34,40 L38,52 C30,52 24,56 20,64Z';
      s += part(pad, P.goldC, { w: 2.2, inner: ln('M17,56 C20,48 26,44 34,44', GOLDSH, 1) }) + part(mir(pad), P.goldC, { w: 2.2, inner: ln('M83,56 C80,48 74,44 66,44', GOLDSH, 1) });
      s += ln('M24,70 L34,76 L46,74', '#22E6FF', 1.4) + ln('M76,70 L66,76 L54,74', '#22E6FF', 1.4);
      const hn = 'M39,40 C25,39 9,30 6,8 C14,18 24,24 39,29 C42,31 42,37 39,40Z';
      s += part(hn, P.goldC, { w: 2.2 }) + part(mir(hn), P.goldC, { w: 2.2 });
      s += part('M6,8 L10,13 L13,20 L8,16Z', P.crystal, { w: 1.2 }) + part(mir('M6,8 L10,13 L13,20 L8,16Z'), P.crystal, { w: 1.2 });
      s += part('M36,44 L44,33 L56,33 L64,44 L62,58 C60,65 55,69 50,69 C45,69 40,65 38,58Z', B, { sx: -2, sy: -2.4 });
      s += part('M39,42 L50,31 L61,42 L57,47 L50,41 L43,47Z', P.goldC, { w: 2 });
      s += part('M50,32 L52.6,36.5 L50,41 L47.4,36.5Z', P.crystal, { w: 1.1 });
      s += part('M41,60 C41,56 45,55 50,55 C55,55 59,56 59,60 C59,65.5 55,69 50,69 C45,69 41,65.5 41,60Z', P.jade, { sx: -1.4, sy: -1.6 });
      s += '<ellipse cx="46.5" cy="61" rx="1.4" ry="1" fill="#22E6FF"/><ellipse cx="53.5" cy="61" rx="1.4" ry="1" fill="#22E6FF"/>';
      s += ceye(44.4, 50.5, 3.7, -1, IRIS.cyan, { slit: true, glow: '#22E6FF' }) + ceye(55.6, 50.5, 3.7, 1, IRIS.cyan, { slit: true, glow: '#22E6FF' });
    }
    return s;
  }

  function wisp(cx, cy, r, dir, pal, acc, t, face) {
    let s = '';
    const tailX = cx + dir * r * 0.9;
    if (t === 3) {
      const fin = 'M' + f1(cx - dir * r * 0.6) + ',' + f1(cy) + ' L' + f1(cx - dir * r * 2.4) + ',' + f1(cy - r * 1.3) + ' L' + f1(cx - dir * r * 1.5) + ',' + f1(cy - r * 0.1) + ' L' + f1(cx - dir * r * 2.2) + ',' + f1(cy + r * 0.6) + ' L' + f1(cx - dir * r * 0.5) + ',' + f1(cy + r * 0.7) + 'Z';
      s += part(fin, { b: acc.b, s: acc.s, h: acc.h }, { w: 2 });
    }
    const body = t === 3
      ? 'M' + f1(cx) + ',' + f1(cy - r * 1.55) + ' C' + f1(cx + r * 0.7) + ',' + f1(cy - r * 1.1) + ' ' + f1(cx + r * 1.05) + ',' + f1(cy - r * 0.4) + ' ' + f1(cx + r) + ',' + f1(cy) + ' C' + f1(cx + r * 0.95) + ',' + f1(cy + r * 0.9) + ' ' + f1(cx + r * 0.2) + ',' + f1(cy + r * 1.1) + ' ' + f1(tailX) + ',' + f1(cy + r * 2.3) + ' C' + f1(cx - dir * r * 0.5) + ',' + f1(cy + r * 1.5) + ' ' + f1(cx - r) + ',' + f1(cy + r * 0.9) + ' ' + f1(cx - r) + ',' + f1(cy) + ' C' + f1(cx - r * 1.05) + ',' + f1(cy - r * 0.4) + ' ' + f1(cx - r * 0.7) + ',' + f1(cy - r * 1.1) + ' ' + f1(cx) + ',' + f1(cy - r * 1.55) + 'Z'
      : 'M' + f1(cx - r) + ',' + f1(cy) + ' C' + f1(cx - r) + ',' + f1(cy - r * 1.35) + ' ' + f1(cx + r) + ',' + f1(cy - r * 1.35) + ' ' + f1(cx + r) + ',' + f1(cy) + ' C' + f1(cx + r) + ',' + f1(cy + r * 0.9) + ' ' + f1(cx + r * 0.2) + ',' + f1(cy + r * 1.1) + ' ' + f1(tailX) + ',' + f1(cy + r * (t === 2 ? 2.4 : 1.9)) + ' C' + f1(cx - dir * r * 0.7) + ',' + f1(cy + r * 1.5) + ' ' + f1(cx - r) + ',' + f1(cy + r * 0.85) + ' ' + f1(cx - r) + ',' + f1(cy) + 'Z';
    if (t >= 2) s += tube('M' + f1(cx - dir * r * 0.9) + ',' + f1(cy + r * 0.3) + ' C' + f1(cx - dir * r * 1.8) + ',' + f1(cy + r * 0.4) + ' ' + f1(cx - dir * r * 2) + ',' + f1(cy - r * 0.6) + ' ' + f1(cx - dir * r * 1.5) + ',' + f1(cy - r * 0.9), 3, acc);
    s += part(body, pal, { w: 2.4, inner: '<path d="M' + f1(cx - r * 0.7) + ',' + f1(cy + r * 0.6) + ' Q' + f1(cx) + ',' + f1(cy + r * 1.1) + ' ' + f1(cx + r * 0.8) + ',' + f1(cy + r * 0.4) + '" stroke="' + acc.b + '" stroke-width="1.4" fill="none" opacity="0.8"/>' });
    if (t === 2) s += part(blob(cx, cy + r * 0.55, r * 0.75, r * 0.28, 7, 1.8, 0), P.cloud, { w: 1.6 });
    if (t === 3) {
      s += part('M' + f1(cx - r * 0.9) + ',' + f1(cy + r * 0.35) + ' L' + f1(cx) + ',' + f1(cy + r * 0.62) + ' L' + f1(cx + r * 0.9) + ',' + f1(cy + r * 0.35) + ' L' + f1(cx + r * 0.7) + ',' + f1(cy + r * 0.8) + ' L' + f1(cx) + ',' + f1(cy + r * 1.05) + ' L' + f1(cx - r * 0.7) + ',' + f1(cy + r * 0.8) + 'Z', P.goldC, { w: 1.6 });
      s += part('M' + f1(cx - r * 0.55) + ',' + f1(cy - r * 0.85) + ' L' + f1(cx) + ',' + f1(cy - r * 1.35) + ' L' + f1(cx + r * 0.55) + ',' + f1(cy - r * 0.85) + ' L' + f1(cx) + ',' + f1(cy - r * 0.62) + 'Z', P.goldC, { w: 1.4 });
    } else {
      s += tube('M' + f1(cx + dir * r * 0.1) + ',' + f1(cy - r * 0.98) + ' C' + f1(cx + dir * r * 0.2) + ',' + f1(cy - r * 1.7) + ' ' + f1(cx - dir * r * 0.9) + ',' + f1(cy - r * 1.8) + ' ' + f1(cx - dir * r * 0.6) + ',' + f1(cy - r * 1.25), 2.6, acc);
    }
    const ek = r * (t === 3 ? 0.27 : 0.31), ey = cy - r * 0.08;
    s += ceye(f1(cx - r * 0.38), f1(ey), f1(ek), -1, face || IRIS.cyan, { slit: t === 3, brow: OUT }) + ceye(f1(cx + r * 0.38), f1(ey), f1(ek), 1, face || IRIS.cyan, { slit: t === 3 });
    s += '<path d="M' + f1(cx - r * 0.82) + ',' + f1(cy + r * 0.2) + ' l' + f1(r * 0.22) + ',' + f1(r * 0.07) + ' l' + f1(-r * 0.22) + ',' + f1(r * 0.08) + 'Z M' + f1(cx + r * 0.82) + ',' + f1(cy + r * 0.2) + ' l' + f1(-r * 0.22) + ',' + f1(r * 0.07) + ' l' + f1(r * 0.22) + ',' + f1(r * 0.08) + 'Z" fill="' + acc.b + '"/>';
    s += ln('M' + f1(cx - r * 0.18) + ',' + f1(cy + r * 0.36) + ' Q' + f1(cx) + ',' + f1(cy + r * 0.5) + ' ' + f1(cx + r * 0.22) + ',' + f1(cy + r * 0.3), OUT, 1.1);
    return s;
  }
  function twinRig(t, pal) {
    pal = pal || {};
    const A = pal.a || P.air, B = pal.b || P.airM;
    let s = '';
    if (t === 1) {
      s += sparkle(12, 18, 3.6, '#22E6FF') + sparkle(88, 26, 3) + sparkle(18, 84, 2.6, '#FF2FB3');
      s += '<ellipse cx="50" cy="56" rx="38" ry="14" transform="rotate(-18 50 56)" fill="none" stroke="' + OUT + '" stroke-width="4"/><ellipse cx="50" cy="56" rx="38" ry="14" transform="rotate(-18 50 56)" fill="none" stroke="#22E6FF" stroke-width="2" stroke-dasharray="7 4"/>';
      s += wisp(35, 47, 14, -1, A, P.cyan, 1) + wisp(65, 60, 14, 1, B, P.mag, 1, IRIS.mag);
    } else if (t === 2) {
      s += sparkle(10, 14, 4, '#22E6FF') + sparkle(90, 18, 3.2) + sparkle(50, 92, 3, '#FF2FB3');
      s += tube('M8,70 C24,82 44,84 56,70 C68,56 84,58 94,66', 3.2, P.cyan) + tube('M6,40 C20,30 34,30 44,40', 2.6, P.mag);
      s += wisp(33, 42, 15, -1, A, P.cyan, 2) + wisp(67, 54, 15, 1, B, P.mag, 2, IRIS.mag);
    } else {
      s += sparkle(50, 8, 3.6) + sparkle(8, 86, 3, '#22E6FF') + sparkle(92, 88, 3, '#FF2FB3');
      s += part('M50,96 L44,70 L50,74 L46,52 L56,78 L50,76Z', P.cyan, { w: 1.6 });
      s += tube('M4,30 C20,22 30,40 22,52 C16,62 26,74 40,70', 2.6, P.cyan) + tube('M96,30 C80,22 70,40 78,52 C84,62 74,74 60,70', 2.6, P.mag);
      s += wisp(31, 46, 15, -1, A, P.cyan, 3) + wisp(69, 46, 15, 1, B, P.mag, 3, IRIS.mag);
    }
    return s;
  }

  function claw(cx, cy, s, side, rot, pal) {
    const g = '<g transform="translate(' + cx + ' ' + cy + ') rotate(' + (rot * side) + ') scale(' + f1(s * side) + ' ' + s + ')">';
    const upper = 'M0,0 C-1,-6 2,-12 8,-13 C6,-9 5,-6 6,-3 Z';
    const lower = 'M0,0 C3,-2 7,-3 10,-6 C10,-2 7,2 2,3 Z';
    const palm = 'M-4,4 C-6,-1 -3,-5 1,-5 C5,-5 7,-1 5,3 C3,6 -2,7 -4,4Z';
    return g + part(lower, pal, { w: 2.2 / s, sx: -0.8, sy: -1 }) + part(upper, pal, { w: 2.2 / s, sx: -0.8, sy: -1 }) + part(palm, pal, { w: 2.2 / s, sx: -0.8, sy: -1 }) + '</g>';
  }
  function shellRig(t, pal) {
    pal = pal || {};
    const S = pal.shell || P.water, F = pal.face || P.waterL, IR = pal.iris || IRIS.cyan;
    let s = '';
    if (t === 1) {
      s += shadowE(50, 90, 24);
      s += sparkle(14, 26, 3.4, '#22E6FF') + sparkle(86, 22, 3) + sparkle(88, 70, 2.4);
      [[30, 76, 22, 86], [34, 80, 28, 90], [70, 76, 78, 86], [66, 80, 72, 90]].forEach(a => { s += tube('M' + a[0] + ',' + a[1] + ' L' + a[2] + ',' + a[3], 3.6, S); });
      s += claw(26, 64, 1.35, -1, -20, S) + claw(74, 64, 1.35, 1, -20, S);
      s += part('M33,66 C33,57 67,57 67,66 C67,79 59,85 50,85 C41,85 33,79 33,66Z', F, { sx: -1.8, sy: -2 });
      s += part('M23,63 C23,38 39,27 50,27 C61,27 77,38 77,63 C67,58 33,58 23,63Z', S, { w: 2.6, inner: ln('M30,57 C32,44 41,35 50,34 C59,35 68,44 70,57', P.water.h, 1.4) + ln('M37,58 C39,49 44,43 50,42 C56,43 61,49 63,58', '#7FF6FF', 1.2) });
      s += part('M56,34 C49,34 45,40 46,46 C47,51 52,53 56,52 C51,50 49,46 50,42 C51,38 53,36 56,34Z', P.gold, { w: 1.6 });
      s += ceye(44, 69.5, 4.2, -1, IR) + ceye(56, 69.5, 4.2, 1, IR);
      s += ln('M47,77.5 Q50,79.5 53,77', OUT, 1.2) + '<path d="M39,73 L42,74 L39,75.3Z M61,73 L58,74 L61,75.3Z" fill="#FF2FB3"/>';
    } else if (t === 2) {
      s += shadowE(50, 92, 30);
      s += sparkle(10, 20, 3.8, '#22E6FF') + sparkle(90, 16, 3.2) + sparkle(50, 6, 2.6);
      [[26, 76, 16, 88], [30, 80, 22, 92], [36, 82, 32, 94], [74, 76, 84, 88], [70, 80, 78, 92], [64, 82, 68, 94]].forEach(a => { s += tube('M' + a[0] + ',' + a[1] + ' L' + a[2] + ',' + a[3], 3.4, S); });
      s += claw(20, 58, 1.8, -1, -28, S) + claw(80, 58, 1.8, 1, -28, S);
      s += part('M31,67 C31,57 69,57 69,67 C69,81 60,87 50,87 C40,87 31,81 31,67Z', F, { sx: -1.8, sy: -2 });
      s += part('M38,30 C40,14 60,6 74,14 C62,14 56,20 58,28 C62,24 68,24 70,30Z', P.waterL, { w: 2.2, inner: ln('M42,28 C46,18 56,12 68,13', '#FFFFFF', 1.2) });
      s += part('M17,64 C17,38 35,26 50,26 C65,26 83,38 83,64 C70,58 30,58 17,64Z', S, { w: 2.6, inner: ln('M25,58 C28,42 39,33 50,32 C61,33 72,42 75,58', P.water.h, 1.4) + ln('M33,59 C35,48 42,40 50,40 C58,40 65,48 67,59', '#7FF6FF', 1.2) });
      [[20, 56], [27, 44], [73, 44], [80, 56]].forEach(([x, y]) => { s += part(starPts(x, y, 4, 1.8, 4, -Math.PI / 4), P.waterL, { w: 1.2 }); });
      s += part('M57,33 C50,33 46,39 47,45 C48,50 53,52 57,51 C52,49 50,45 51,41 C52,37 54,35 57,33Z', P.goldC, { w: 1.6 });
      s += ceye(43.5, 70, 4.2, -1, IR) + ceye(56.5, 70, 4.2, 1, IR);
      s += ln('M46.5,78.5 Q50,80.5 53.5,78', OUT, 1.2) + '<path d="M47.5,79 L48.5,79.4 L48.1,81Z" fill="#FFF" stroke="' + OUT + '" stroke-width="0.45"/>';
    } else {
      const A = pal.shell || P.abyss;
      s += shadowE(50, 94, 34);
      s += sparkle(8, 38, 3.4, '#22E6FF') + sparkle(92, 36, 3.4) + sparkle(50, 4, 3, '#FF2FB3');
      [[24, 76, 10, 90], [28, 80, 16, 94], [34, 83, 28, 96], [76, 76, 90, 90], [72, 80, 84, 94], [66, 83, 72, 96]].forEach(a => { s += tube('M' + a[0] + ',' + a[1] + ' L' + a[2] + ',' + a[3], 3.6, A); });
      s += claw(15, 52, 2.3, -1, -34, A) + claw(85, 52, 2.3, 1, -34, A);
      s += part('M12,40 L16,48 L8,46Z', P.crystal, { w: 1.2 }) + part(mir('M12,40 L16,48 L8,46Z'), P.crystal, { w: 1.2 });
      s += part('M30,68 C30,58 70,58 70,68 C70,82 61,88 50,88 C39,88 30,82 30,68Z', { b: '#3558E8', s: '#1A2A9A', h: '#7FA0FF' }, { sx: -1.8, sy: -2 });
      const spikes = [];
      for (let i = 0; i < 9; i++) { const a = Math.PI + (i + 0.5) / 9 * Math.PI, x = 50 + Math.cos(a) * 36, y = 62 + Math.sin(a) * 36; spikes.push([x, y, a]); }
      spikes.forEach(([x, y, a]) => { s += part('M' + f1(x - Math.sin(a) * 4) + ',' + f1(y + Math.cos(a) * 4) + ' L' + f1(x + Math.cos(a) * 11) + ',' + f1(y + Math.sin(a) * 11) + ' L' + f1(x + Math.sin(a) * 4) + ',' + f1(y - Math.cos(a) * 4) + 'Z', P.crystal, { w: 1.6, sx: -1, sy: -1 }); });
      s += part('M14,64 C14,36 33,24 50,24 C67,24 86,36 86,64 C72,57 28,57 14,64Z', A, { w: 2.8, inner: ln('M22,58 C25,40 37,31 50,30 C63,31 75,40 78,58', '#22E6FF', 1.6) + ln('M50,30 L50,58 M36,34 L40,58 M64,34 L60,58', '#22E6FF', 1.2) });
      s += part('M33,62 L50,56 L67,62 L64,67 L50,63 L36,67Z', P.goldC, { w: 1.8 });
      s += part('M57,36 C50,36 46,41 47,46 C48,51 53,53 57,52 C52,50 50,46 51,42 C52,39 54,37 57,36Z', P.goldC, { w: 1.6 });
      s += ceye(43, 72, 3.8, -1, IRIS.cyan, { slit: true, glow: '#22E6FF' }) + ceye(57, 72, 3.8, 1, IRIS.cyan, { slit: true, glow: '#22E6FF' });
      s += '<path d="M44,80 L47,82 L50,80 L53,82 L56,80" fill="none" stroke="#22E6FF" stroke-width="1.2"/>';
    }
    return s;
  }

  function voltjay() {
    let s = shadowE(50, 92, 22);
    s += part('M70,18 L60,34 L66,34 L56,52 L74,30 L67,30 L76,18Z', P.cyan, { w: 1.6 }) + part('M24,60 L18,72 L23,72 L16,86 L30,68 L24,68 L30,60Z', P.gold, { w: 1.6 });
    const wing = 'M44,50 C34,36 18,30 3,34 C8,38 8,42 6,46 C12,46 14,50 12,54 C18,54 20,58 18,62 C26,60 32,62 36,66 C40,60 44,56 44,50Z';
    s += part(wing, P.storm, { w: 2.4, inner: ln('M40,52 C32,44 20,40 8,40', '#B4A8FF', 1) }) + part(mir(wing), P.storm, { w: 2.4, inner: ln('M60,52 C68,44 80,40 92,40', '#B4A8FF', 1) });
    s += part(blob(20, 36, 12, 5, 6, 2.4, 3.3), P.cloud, { w: 1.8 }) + part(blob(80, 36, 12, 5, 6, 2.4, 3.3), P.cloud, { w: 1.8 });
    s += part('M43,74 L38,92 L46,82 L50,94 L54,82 L62,92 L57,74Z', P.gold, { w: 2 });
    s += part('M40,60 C38,46 44,38 50,38 C56,38 62,46 60,60 C58,72 54,78 50,80 C46,78 42,72 40,60Z', P.storm, { w: 2.6, inner: ln('M45,60 L50,66 L55,60', '#22E6FF', 1.2) });
    s += part(lock(48, 24, 40, 8, 5, 2), P.storm) + part(lock(52, 24, 60, 8, 5, -2), P.storm) + part(lock(50, 23, 50, 5, 5, 0), P.storm);
    s += part('M41,36 C41,26 45,21 50,21 C55,21 59,26 59,36 C59,42 55,47 50,47 C45,47 41,42 41,36Z', P.storm, { sx: -2, sy: -2.4 });
    s += part('M46,37.5 L54,37.5 L50,48Z', P.gold, { w: 1.6 });
    s += ceye(45.6, 32.5, 3.4, -1, IRIS.cyan, { slit: true, glow: '#22E6FF' }) + ceye(54.4, 32.5, 3.4, 1, IRIS.cyan, { slit: true, glow: '#22E6FF' });
    return s;
  }
  function lunahare() {
    let s = shadowE(50, 92, 22);
    s += sparkle(14, 20, 3.4) + sparkle(86, 30, 3, '#22E6FF') + sparkle(86, 80, 2.4, '#FF2FB3');
    s += '<circle cx="50" cy="60" r="36" fill="#D9D2FF" opacity="0.28"/><circle cx="50" cy="60" r="36" fill="none" stroke="#FFC93C" stroke-width="1.4" stroke-dasharray="2 4"/>';
    s += part(lock(44, 30, 32, 2, 10, 3), P.moon, { inner: '<path d="' + lock(43, 29, 33.5, 6, 4.5, 2.6) + '" fill="' + P.moonIn.b + '"/>' });
    s += part(lock(56, 30, 70, 4, 10, -3), P.moon, { inner: '<path d="' + lock(57, 29, 68.5, 8, 4.5, -2.6) + '" fill="' + P.moonIn.b + '"/>' });
    s += tube('M36,84 L32,90', 7, P.moon) + tube('M64,84 L68,90', 7, P.moon);
    s += part('M31,72 C29,56 40,48 50,48 C60,48 71,56 69,72 C67,84 59,88 50,88 C41,88 33,84 31,72Z', P.moon, { w: 2.6 });
    s += part(blob(50, 54, 11, 5, 8, 2, 0.2), { b: '#FFFFFF', s: '#C9C3FF' }, { w: 1.6 });
    s += '<circle cx="50" cy="69" r="11" fill="#FFF0A8" opacity="0.5"/>';
    s += part('M50,59 A10,10 0 1 1 49.9,59Z', { b: '#FFF5C8', s: '#FFC93C', h: '#FFFFFF' }, { w: 2, inner: '<circle cx="46" cy="66" r="2" fill="#F0C060"/><circle cx="53" cy="72" r="1.5" fill="#F0C060"/>' });
    s += part('M38,72 C36,66 40,62 44,64 C46,68 44,72 40,74Z', P.moon, { w: 1.8 }) + part(mir('M38,72 C36,66 40,62 44,64 C46,68 44,72 40,74Z'), P.moon, { w: 1.8 });
    s += part('M36,42 C36,30 44,26 50,26 C56,26 64,30 64,42 C64,52 58,58 50,58 C42,58 36,52 36,42Z', P.moon, { sx: -2, sy: -2.4 });
    s += part('M53,29 C48,29 45.5,32 46,35.5 C46.5,38.5 49.5,40 53,39 C49.5,38 48.5,35.5 49,33.5 C49.5,31.5 51,30 53,29Z', P.gold, { w: 1.2 });
    s += ceye(44.2, 43.5, 4.1, -1, IRIS.violet, { brow: '#7C6FE0' }) + ceye(55.8, 43.5, 4.1, 1, IRIS.violet, { brow: '#7C6FE0' });
    s += '<path d="M49,50 L51,50 L50,51.4Z" fill="#FF6FB8"/>' + ln('M47.5,53 Q50,54.5 52.5,53', OUT, 1);
    s += '<path d="M39,48 L42,49 L39,50.2Z M61,48 L58,49 L61,50.2Z" fill="#FF2FB3"/>';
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

  // ---------- heroines ----------
  const SKIN = {
    vivi: { b: '#FFE2CF', s: '#F2A4A2', h: '#FFF5EE' }, mizore: { b: '#FFE8DA', s: '#ECA8B6', h: '#FFF7F2' }, nyx: { b: '#FAE8EE', s: '#D0A2CC', h: '#FFFFFF' },
    tomoe: { b: '#ECB892', s: '#C97C7E', h: '#F8D4B8' }, aoi: { b: '#F4CBA8', s: '#D88D90', h: '#FFE4CC' }, hana: { b: '#FFD9C2', s: '#EE9C9A', h: '#FFEEE2' }
  };
  const HAIR = {
    vivi: { b: '#FF3D7F', s: '#A8126A', h: '#FFB0CF' }, mizore: { b: '#2A3A9A', s: '#141A5A', h: '#6F9BFF' }, nyx: { b: '#F4F6FF', s: '#A9AEEA', h: '#FFFFFF', r: '#22E6FF' },
    tomoe: { b: '#1F6A7A', s: '#0E2A4A', h: '#4FF0B8' }, aoi: { b: '#3A3FB0', s: '#1C1C6A', h: '#8C9CFF' }, hana: { b: '#FF6A6A', s: '#C8266E', h: '#FFC0B0' }
  };
  const HIRIS = {
    vivi: { b: '#FFB020', s: '#C8246E', h: '#FFF07A' }, mizore: { b: '#22D6FF', s: '#2433B8', h: '#C8FFFF' }, nyx: { b: '#FF2FB3', s: '#5A0F7A', h: '#FFC0EC' },
    tomoe: { b: '#3FD46B', s: '#0E5A5A', h: '#D2FF8A' }, aoi: { b: '#1FC8C0', s: '#1A3A8A', h: '#B8FFF4' }, hana: { b: '#FFA020', s: '#C8306A', h: '#FFE680' }
  };
  const FACE = 'M68,98 C68,72 83,60 100,60 C117,60 132,72 132,98 C132,118 127,133 118,145 C112,153 106,158 100,159 C94,158 88,153 82,145 C73,133 68,118 68,98Z';
  const FACE_LONG = 'M68,98 C68,72 83,60 100,60 C117,60 132,72 132,98 C132,120 127,136 118,149 C112,157 106,163 100,164 C94,163 88,157 82,149 C73,136 68,120 68,98Z';

  // heroine eye in local units, side -1 = viewer's left
  function heye(cx, cy, side, iris, mood, o) {
    o = o || {};
    const k = o.k || 14;
    let g = '<g transform="translate(' + cx + ' ' + cy + ') scale(' + f1(k * side) + ' ' + k + ')">';
    const closed = (mood === 'win' && side === 1) || (mood === 'hurt' && side === 1);
    if (closed) {
      if (mood === 'win') g += '<path d="M-1,0.2 Q0.1,-0.75 1.15,0.05" fill="none" stroke="' + OUT + '" stroke-width="0.28" stroke-linecap="round"/><path d="M1.05,0.05 L1.5,-0.3 M0.9,-0.25 L1.25,-0.6" stroke="' + OUT + '" stroke-width="0.18" stroke-linecap="round"/>';
      else g += '<path d="M-1,-0.4 L1,0.08 L-0.9,0.52" fill="none" stroke="' + OUT + '" stroke-width="0.28" stroke-linecap="round" stroke-linejoin="round"/>';
      return g + '</g>';
    }
    const id = '§h' + (pn++);
    const lidY = mood === 'cut' ? -0.8 : mood === 'hurt' ? -0.45 : o.sleepy ? -0.38 : -0.74;
    const sc = 'M-1,-0.05 C-0.7,' + f1(lidY + 0.1) + ' 0.4,' + f1(lidY - 0.15) + ' 1.1,' + f1(lidY + 0.25) + ' C1.15,0.25 0.8,0.74 0.1,0.8 C-0.55,0.8 -0.95,0.45 -1,-0.05Z';
    g += '<defs><clipPath id="' + id + '"><path d="' + sc + '"/></clipPath></defs>';
    g += '<path d="' + sc + '" fill="#FFFFFF"/>';
    g += '<g clip-path="url(#' + id + ')">';
    const ir = mood === 'cut' ? 0.44 : 0.6, iry = mood === 'cut' ? 0.62 : 0.82, icx = 0.05;
    g += '<ellipse cx="' + icx + '" cy="0.1" rx="' + ir + '" ry="' + iry + '" fill="' + iris.b + '" stroke="' + OUT + '" stroke-width="0.07"/>';
    g += '<ellipse cx="' + icx + '" cy="' + f1(0.1 - iry * 0.42) + '" rx="' + f1(ir * 0.98) + '" ry="' + f1(iry * 0.6) + '" fill="' + iris.s + '"/>';
    g += '<ellipse cx="' + icx + '" cy="' + f1(0.1 + iry * 0.52) + '" rx="' + f1(ir * 0.72) + '" ry="' + f1(iry * 0.3) + '" fill="' + iris.h + '"/>';
    g += '<ellipse cx="' + icx + '" cy="0.12" rx="' + f1(ir * 0.36) + '" ry="' + f1(iry * 0.46) + '" fill="' + OUT + '"/>';
    g += '<path d="M-1.2,-1 L1.3,-1 L1.3,' + f1(lidY + 0.48) + ' C0.5,' + f1(lidY + 0.08) + ' -0.5,' + f1(lidY + 0.18) + ' -1.2,' + f1(lidY + 0.58) + 'Z" fill="#6A5BD0" opacity="0.38"/>';
    g += '<ellipse cx="-0.22" cy="-0.2" rx="0.22" ry="0.28" fill="#FFFFFF"/><circle cx="0.36" cy="0.44" r="0.1" fill="#FFFFFF"/><circle cx="0.2" cy="-0.28" r="0.06" fill="#FFFFFF"/>';
    g += '</g>';
    const lc = o.lash || OUT;
    g += '<path d="M-1.1,0.02 C-0.74,' + f1(lidY + 0.0) + ' 0.4,' + f1(lidY - 0.26) + ' 1.18,' + f1(lidY + 0.2) + ' L1.56,' + f1(lidY - 0.08) + ' L1.38,' + f1(lidY + 0.3) + ' L1.6,' + f1(lidY + 0.34) + ' L1.3,' + f1(lidY + 0.5) + ' C0.5,' + f1(lidY + 0.06) + ' -0.6,' + f1(lidY + 0.2) + ' -1.1,0.02Z" fill="' + lc + '"/>';
    g += '<path d="M-0.5,0.76 C0,0.86 0.6,0.78 1.02,0.42" fill="none" stroke="' + lc + '" stroke-width="0.13" stroke-linecap="round"/>';
    return g + '</g>';
  }
  function brows(mood, col, o) {
    o = o || {};
    const y = o.y || 93;
    const sets = {
      idle: ['M70,' + (y + 1) + ' Q80,' + (y - 5) + ' 93,' + (y - 1), 'M107,' + (y - 1) + ' Q120,' + (y - 5) + ' 130,' + (y + 1)],
      cut: ['M70,' + (y - 6) + ' L94,' + (y + 4), 'M106,' + (y + 4) + ' L130,' + (y - 6)],
      hurt: ['M70,' + (y + 2) + ' Q82,' + (y - 1) + ' 94,' + (y - 7), 'M106,' + (y - 7) + ' Q118,' + (y - 1) + ' 130,' + (y + 2)],
      win: ['M70,' + y + ' Q81,' + (y - 8) + ' 93,' + (y - 3), 'M107,' + (y - 3) + ' Q119,' + (y - 8) + ' 130,' + y]
    }[mood] || [];
    return sets.map(d => '<path d="' + d + '" fill="none" stroke="' + OUT + '" stroke-width="4.6" stroke-linecap="round"/><path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="2.2" stroke-linecap="round"/>').join('');
  }
  function mouth(mood) {
    if (mood === 'cut') return '<path d="M86,133 Q100,130 114,133 Q111,153 100,155 Q89,153 86,133Z" fill="#5A0F3A" stroke="' + OUT + '" stroke-width="2.2" stroke-linejoin="round"/><path d="M88,134.5 Q100,132 112,134.5 L111,138 Q100,136 89,138Z" fill="#FFFFFF"/><path d="M92,149 Q100,144 108,149 Q100,154 92,149Z" fill="#FF6F9A"/>';
    if (mood === 'hurt') return '<path d="M88,137 Q100,133 112,138 L111,144 Q100,141 89,144Z" fill="#FFFFFF" stroke="' + OUT + '" stroke-width="2" stroke-linejoin="round"/><path d="M89,140.5 L111,140.5 M95,135.5 L95,143 M100,135 L100,142 M105,135.5 L105,142.6" stroke="' + OUT + '" stroke-width="0.9"/>';
    if (mood === 'win') return '<path d="M88,134 Q100,138 112,133 Q109,148 100,149 Q91,148 88,134Z" fill="#7A1A4A" stroke="' + OUT + '" stroke-width="2" stroke-linejoin="round"/><path d="M89,134.6 Q100,138 111,133.8 L110,137.4 Q100,140.6 90,137.6Z" fill="#FFFFFF"/><path d="M94,145 Q100,141.5 106,145 Q100,148.5 94,145Z" fill="#FF7FA6"/>';
    return '<path d="M91,139 Q100,142.5 110,136.5" fill="none" stroke="' + OUT + '" stroke-width="2.2" stroke-linecap="round"/><path d="M110,136.5 L112.4,135" stroke="' + OUT + '" stroke-width="1.6" stroke-linecap="round"/>';
  }
  const SHINE = (y, col, op) => '<path d="M72,' + (y + 8) + ' L78,' + (y + 2) + ' L82,' + (y + 9) + ' L88,' + y + ' L93,' + (y + 8) + ' L99,' + (y - 1) + ' L104,' + (y + 7) + ' L110,' + y + ' L114,' + (y + 8) + ' L120,' + (y + 3) + ' L126,' + (y + 10) + ' L124,' + (y + 14) + ' L116,' + (y + 12) + ' L110,' + (y + 17) + ' L104,' + (y + 10) + ' L99,' + (y + 15) + ' L93,' + (y + 12) + ' L88,' + (y + 16) + ' L82,' + (y + 12) + ' L76,' + (y + 16) + 'Z" fill="' + col + '" opacity="' + (op || 0.85) + '"/>';
  const front = (fr, Hh, extra, shineY) => part(fr, Hh, { w: 3, sx: -4, sy: -5, inner: SHINE(shineY || 64, Hh.h, 0.85) + (extra || '') });
  // one function per heroine: { back, body, front, acc, fr (fringe path for the cast shadow), brow }
  const HERO = {
    vivi(m) {
      const Hh = HAIR.vivi;
      const back = part('M100,38 C146,36 170,70 166,118 C164,150 178,190 190,236 C176,246 154,240 144,228 C150,206 146,176 138,156 L62,156 C54,176 50,206 56,228 C46,240 24,246 10,236 C22,190 36,150 34,118 C30,70 54,40 100,38Z', Hh, { w: 3, sx: -5, sy: -4, inner: ln('M40,120 C42,170 30,200 22,226 M160,120 C158,170 170,200 178,226', Hh.s, 2) })
        + part('M10,236 C2,214 14,196 30,200 C22,212 22,224 30,232Z', Hh, { w: 2.6 }) + part(mir('M10,236 C2,214 14,196 30,200 C22,212 22,224 30,232Z', 100), Hh, { w: 2.6 });
      const coat = { b: '#23277A', s: '#12134A', h: '#5A63E0', r: '#FF2FB3' };
      let body = part('M24,262 C26,218 46,198 88,188 L112,188 C154,198 174,218 176,262Z', coat, { w: 3, sx: -5, sy: -4 });
      body += part('M84,188 L100,232 L116,188 L110,186 L100,214 L90,186Z', { b: '#FFFFFF', s: '#C9C3FF' }, { w: 2.2 });
      body += part('M88,188 L72,198 L86,262 L100,232Z', { b: '#2E3290', s: '#16185A', h: '#7A83FF' }, { w: 2.4, inner: ln('M88,190 L74,199 L86,258', GOLD, 2.6) });
      body += part(mir('M88,188 L72,198 L86,262 L100,232Z', 100), { b: '#2E3290', s: '#16185A', h: '#7A83FF' }, { w: 2.4, inner: ln('M112,190 L126,199 L114,258', GOLD, 2.6) });
      body += part('M90,194 L100,200 L110,194 L112,206 L100,202 L88,206Z', { b: '#FF2F6E', s: '#A8126A', h: '#FFB0CF' }, { w: 2 });
      body += part(starPts(100, 202, 5, 2.2, 5), P.gold, { w: 1.2 });
      body += '<path d="M66,218 C64,213 70,210 72,214 C74,210 80,213 78,218 L72,224Z" fill="#FF2F6E" stroke="' + OUT + '" stroke-width="1.6"/>';
      body += '<path d="M134,212 C130,218 128,222 132,224 C134,225 135,224 136,222 L135,228 L139,228 L138,222 C139,224 140,225 142,224 C146,222 144,218 140,212 C138,210 136,210 134,212Z" fill="' + GOLD + '" stroke="' + OUT + '" stroke-width="1.4"/>';
      body += part('M30,236 C36,214 48,202 62,198 L58,214 C46,218 38,228 34,242Z', P.gold, { w: 2 }) + part(mir('M30,236 C36,214 48,202 62,198 L58,214 C46,218 38,228 34,242Z', 100), P.gold, { w: 2 });
      const fr = fringe(44, [[140, 120], [131, 94], [125, 106], [117, 84], [110, 103], [101, 80], [93, 101], [86, 82], [79, 99], [73, 86], [67, 104], [61, 120]], 4);
      let fh = part(lock(70, 84, 54, 172, 22, -9), Hh) + part(lock(130, 84, 146, 172, 22, 9), Hh);
      fh += part('M54,170 C46,180 52,192 62,188 C56,184 56,178 60,174Z', Hh, { w: 2 }) + part(mir('M54,170 C46,180 52,192 62,188 C56,184 56,178 60,174Z', 100), Hh, { w: 2 });
      fh += front(fr, Hh, '', 60);
      let acc = '<g transform="rotate(-12 100 52)">';
      acc += part('M54,60 C54,50 146,50 146,60 C146,69 54,69 54,60Z', { b: '#2A1458', s: '#140A33', h: '#6A4BD8' }, { w: 2.6 });
      acc += part('M72,58 L74,22 C74,16 126,16 126,22 L128,58 C114,62 86,62 72,58Z', { b: '#2A1458', s: '#140A33', h: '#6A4BD8' }, { w: 2.8 });
      acc += part('M73,44 C90,48 110,48 127,44 L127.6,54 C110,58 90,58 72.6,54Z', { b: '#FF2F6E', s: '#A8126A', h: '#FFB0CF' }, { w: 2 });
      acc += part(starPts(100, 50, 6, 2.6, 4, -Math.PI / 2), P.goldC, { w: 1.4 });
      [[62, 64, 'aries'], [82, 67, 'leo'], [118, 67, 'sagittarius'], [138, 64, 'pisces']].forEach(([x, y, gl]) => {
        acc += ln('M' + x + ',' + y + ' L' + x + ',' + (y + 8) + '', GOLD, 1.2) + '<circle cx="' + x + '" cy="' + (y + 13) + '" r="5.2" fill="' + GOLD + '" stroke="' + OUT + '" stroke-width="1.6"/><path transform="translate(' + (x - 3.6) + ' ' + (y + 9.4) + ') scale(0.3)" d="' + GLYPH[gl] + '" fill="none" stroke="#3B1D7A" stroke-width="3.4" stroke-linecap="round"/>';
      });
      acc += '<path d="M118,24 C120,32 120,38 118,44" stroke="#6A4BD8" stroke-width="3" fill="none" opacity="0.7"/></g>';
      return { back, body, front: fh, acc, fr, brow: Hh.s };
    },
    mizore(m) {
      const Hh = HAIR.mizore;
      const back = part('M100,40 C146,38 168,70 164,110 C162,132 170,152 164,176 L152,166 L148,182 L136,168 L64,168 L52,182 L48,166 L36,176 C30,152 38,132 36,110 C32,70 54,42 100,40Z', Hh, { w: 3, sx: -5, sy: -4 });
      const card = { b: '#A496FF', s: '#5E4CC8', h: '#E0DAFF', r: '#22E6FF' };
      let body = part('M86,186 L114,186 L116,262 L84,262Z', { b: '#1C1E5E', s: '#0E0F3A', h: '#3F44B0' }, { w: 2.4, inner: ln('M88,226 L92,218 L96,232 L100,210 L104,236 L108,220 L112,228', '#22E6FF', 2) });
      body += part('M14,262 C16,212 40,192 86,186 L94,262Z', card, { w: 3, sx: -5, sy: -4, inner: ln('M30,232 L80,226 M24,248 L84,244', card.s, 1.4, ' stroke-dasharray="3 3"') });
      body += part(mir('M14,262 C16,212 40,192 86,186 L94,262Z', 100), card, { w: 3, sx: -5, sy: -4, inner: ln('M170,232 L120,226 M176,248 L116,244', card.s, 1.4, ' stroke-dasharray="3 3"') });
      body += part('M70,190 C80,184 88,186 92,192 L86,224 C78,214 72,204 70,190Z', { b: '#C4BAFF', s: '#7C6FE0', h: '#FFFFFF' }, { w: 2.2 }) + part(mir('M70,190 C80,184 88,186 92,192 L86,224 C78,214 72,204 70,190Z', 100), { b: '#C4BAFF', s: '#7C6FE0', h: '#FFFFFF' }, { w: 2.2 });
      body += '<circle cx="90" cy="236" r="3" fill="' + GOLD + '" stroke="' + OUT + '" stroke-width="1.4"/><circle cx="90" cy="252" r="3" fill="' + GOLD + '" stroke="' + OUT + '" stroke-width="1.4"/>';
      const fr = fringe(44, [[138, 118], [133, 98], [126, 106], [119, 86], [111, 105], [103, 84], [95, 104], [87, 86], [79, 104], [71, 92], [62, 118]], -3);
      let fh = part(lock(68, 84, 60, 164, 22, -5), Hh) + part(lock(132, 84, 142, 156, 20, 6), Hh);
      fh += front(fr, Hh, '', 60);
      fh += part(lock(128, 84, 134, 158, 9, 3), { b: '#22E6FF', s: '#1E7BFF', h: '#CFFFFF' });
      const hp = { b: '#F4F6FF', s: '#A9AEEA', h: '#FFFFFF', r: '#22E6FF' };
      let acc = tube('M60,100 C56,40 144,40 140,100', 6, { b: '#3B1D7A', s: '#23116A', h: '#8C7BFF' });
      acc += part('M48,94 C48,84 56,80 64,82 L66,118 C58,120 48,114 48,104Z', hp, { w: 2.6, inner: '<path d="M54,90 L60,90 L60,112 L54,110Z" fill="#FF2FB3"/>' });
      acc += part(mir('M48,94 C48,84 56,80 64,82 L66,118 C58,120 48,114 48,104Z', 100), hp, { w: 2.6, inner: '<path d="M146,90 L140,90 L140,112 L146,110Z" fill="#FF2FB3"/>' });
      acc += tube('M58,114 C62,132 74,140 86,140', 2.4, { b: '#3B1D7A', s: '#23116A', h: '#8C7BFF' }) + '<ellipse cx="88" cy="140" rx="4.4" ry="3.4" fill="#22E6FF" stroke="' + OUT + '" stroke-width="1.8"/>';
      return { back, body, front: fh, acc, fr, brow: Hh.s, sleepy: m === 'idle' };
    },
    nyx(m) {
      const Hh = HAIR.nyx;
      let back = '<g transform="rotate(-28 150 120)">' + part('M150,10 C196,40 200,120 160,176 C178,120 172,60 150,10Z', { b: '#E8FFFF', s: '#7FD8FF', h: '#FFFFFF', r: '#22E6FF' }, { w: 2.6 }) + tube('M158,176 L150,236', 7, { b: '#2A1458', s: '#140A33', h: '#8C7BFF' }) + part('M146,170 L170,170 L168,182 L148,182Z', P.goldC, { w: 2 }) + '</g>';
      back += part('M100,38 C146,36 164,72 162,116 C160,160 172,200 168,238 L152,224 L150,246 L134,226 L120,250 L110,210 L90,210 L80,250 L66,226 L50,246 L48,224 L32,238 C28,200 40,160 38,116 C36,72 54,40 100,38Z', Hh, { w: 3, sx: -5, sy: -4 });
      const suit = { b: '#1A1840', s: '#0C0A22', h: '#4F4AB8', r: '#22E6FF' };
      let body = part('M22,262 C24,218 46,200 84,190 L116,190 C154,200 176,218 178,262Z', suit, { w: 3, sx: -5, sy: -4, inner: ln('M60,204 L80,262 M140,204 L120,262', '#22E6FF', 1.6) + ln('M100,206 L100,262', '#FF2FB3', 1.2) });
      const over = part('M86,172 L114,172 L118,200 C108,206 92,206 82,200Z', suit, { w: 2.6, inner: ln('M86,188 L114,188', '#22E6FF', 1.4) });
      body += part('M26,236 C30,214 46,204 62,200 L66,214 C50,218 40,228 34,246Z', { b: '#3B3A8A', s: '#1A1850', h: '#8C7BFF' }, { w: 2.2 }) + part(mir('M26,236 C30,214 46,204 62,200 L66,214 C50,218 40,228 34,246Z', 100), { b: '#3B3A8A', s: '#1A1850', h: '#8C7BFF' }, { w: 2.2 });
      body += '<circle cx="100" cy="222" r="7" fill="#0B0F2E" stroke="' + GOLD + '" stroke-width="2.6"/><circle cx="100" cy="222" r="9.6" fill="none" stroke="' + OUT + '" stroke-width="1.4"/>';
      const fr = fringe(42, [[138, 120], [133, 100], [127, 110], [121, 84], [115, 108], [107, 86], [100, 106], [93, 86], [86, 108], [79, 86], [72, 104], [62, 120]], 0);
      let fh = part(lock(68, 86, 58, 182, 18, -4), Hh) + part(lock(132, 86, 142, 182, 18, 4), Hh) + part(lock(74, 90, 70, 150, 10, -2), Hh);
      fh += front(fr, Hh, '', 58);
      let acc = '<circle cx="63" cy="126" r="3.4" fill="#0B0F2E" stroke="' + GOLD + '" stroke-width="1.8"/>';
      return { back, body, front: fh, acc, fr, over, brow: '#9AA0E6' };
    },
    tomoe(m) {
      const Hh = HAIR.tomoe;
      let back = part('M112,46 C150,30 174,46 172,70 C170,96 182,132 196,170 C180,176 164,168 156,150 C160,118 150,84 128,66Z', Hh, { w: 3, sx: -4, sy: -4 });
      back += part('M100,42 C138,40 156,68 154,104 C152,126 158,146 150,162 L142,154 L136,166 L64,166 L58,154 L50,162 C42,146 48,126 46,104 C44,68 62,44 100,42Z', Hh, { w: 3, sx: -5, sy: -4 });
      back += part('M114,38 C122,30 134,32 136,40 C130,42 124,44 118,46Z', P.goldC, { w: 2 });
      const haori = { b: '#2FA65E', s: '#16605A', h: '#9CFFB0', r: '#E6FF7A' };
      const armor = { b: '#2C3478', s: '#151A48', h: '#7A86FF', r: '#FFC93C' };
      let body = part('M60,192 L140,192 L146,262 L54,262Z', armor, { w: 2.6, inner: ln('M60,214 L140,214 M58,236 L142,236', GOLD, 2.4) + ln('M100,194 L100,262', '#22E6FF', 1.2) });
      body += part('M18,262 C20,216 40,196 76,188 L90,262Z', haori, { w: 3, sx: -5, sy: -4, inner: '<path d="M30,226 L40,216 L50,226Z M44,244 L54,234 L64,244Z M26,252 L34,244 L42,252Z" fill="none" stroke="' + GOLD + '" stroke-width="1.4"/>' });
      body += part(mir('M18,262 C20,216 40,196 76,188 L90,262Z', 100), haori, { w: 3, sx: -5, sy: -4, inner: '<path d="M170,226 L160,216 L150,226Z M156,244 L146,234 L136,244Z M174,252 L166,244 L158,252Z" fill="none" stroke="' + GOLD + '" stroke-width="1.4"/>' });
      body += part('M76,188 L90,262 L84,262 L70,190Z', P.gold, { w: 1.8 }) + part(mir('M76,188 L90,262 L84,262 L70,190Z', 100), P.gold, { w: 1.8 });
      body += part('M22,214 C30,200 48,194 64,196 L66,212 C50,212 36,218 28,228Z', armor, { w: 2.2, inner: ln('M26,220 C36,208 50,204 64,204', GOLD, 1.4) });
      body += part(mir('M22,214 C30,200 48,194 64,196 L66,212 C50,212 36,218 28,228Z', 100), armor, { w: 2.2, inner: ln('M174,220 C164,208 150,204 136,204', GOLD, 1.4) });
      body += tube('M70,206 C90,214 110,214 130,206', 3, { b: '#FFFFFF', s: '#C9C3FF', h: '#FFFFFF' });
      const fr = fringe(44, [[138, 114], [131, 94], [125, 98], [117, 80], [110, 90], [103, 72], [96, 98], [88, 84], [81, 108], [74, 92], [62, 116]], 4);
      let fh = part(lock(68, 86, 62, 154, 15, -4), Hh) + part(lock(134, 84, 138, 146, 12, 3), Hh);
      fh += front(fr, Hh, '', 60);
      let acc = '<path d="M110,100 L126,136" stroke="' + OUT + '" stroke-width="3.6" stroke-linecap="round"/><path d="M110,100 L126,136" stroke="#E86A86" stroke-width="2" stroke-linecap="round"/><path d="M112,108 L118,105 M116,118 L122,115 M120,128 L126,125" stroke="#E86A86" stroke-width="1.4"/>';
      return { back, body, front: fh, acc, fr, brow: '#2A6A7A', narrow: true, long: true };
    },
    aoi(m) {
      const Hh = HAIR.aoi;
      let back = part(blob(100, 40, 22, 16, 9, 4, 0.2), Hh, { w: 3 });
      back += tube('M116,26 L132,16', 3, { b: GOLD, s: GOLDSH, h: GOLDHI });
      back += part('M100,44 C142,42 160,70 158,104 C156,122 162,138 156,154 L146,146 L142,160 L130,150 L70,150 L58,160 L54,146 L44,154 C38,138 44,122 42,104 C40,70 58,46 100,44Z', Hh, { w: 3, sx: -5, sy: -4 });
      const coat = { b: '#FFFFFF', s: '#B8B0F0', h: '#FFFFFF' };
      const jacket = { b: '#FFD23C', s: '#F07A2A', h: '#FFF3A0', r: '#22E6FF' };
      let body = part('M80,188 L120,188 L124,262 L76,262Z', coat, { w: 2.4, inner: ln('M100,200 L100,262', '#C9C3FF', 1.6) });
      body += part('M84,186 L100,214 L116,186 L110,184 L100,202 L90,184Z', { b: '#2F8CFF', s: '#2433B8', h: '#9AE6FF' }, { w: 2 });
      body += part('M16,262 C18,214 40,196 80,188 L86,262Z', jacket, { w: 3, sx: -5, sy: -4, inner: '<path d="M22,236 L84,232 L84,240 L21,244Z" fill="#22E6FF"/><path d="M22,238 L84,234" stroke="#FFFFFF" stroke-width="1"/>' });
      body += part(mir('M16,262 C18,214 40,196 80,188 L86,262Z', 100), jacket, { w: 3, sx: -5, sy: -4, inner: '<path d="M178,236 L116,232 L116,240 L179,244Z" fill="#22E6FF"/><path d="M178,238 L116,234" stroke="#FFFFFF" stroke-width="1"/>' });
      body += part('M66,190 C74,182 84,182 88,190 L84,212 C76,206 70,200 66,190Z', jacket, { w: 2 }) + part(mir('M66,190 C74,182 84,182 88,190 L84,212 C76,206 70,200 66,190Z', 100), jacket, { w: 2 });
      body += part('M132,214 L144,214 L144,232 L132,232Z', { b: '#22E6FF', s: '#1E7BFF', h: '#CFFFFF' }, { w: 1.8, inner: '<path d="M134,226 L137,220 L140,228 L142,222" stroke="#FFFFFF" stroke-width="1.2" fill="none"/>' });
      const fr = fringe(46, [[136, 116], [129, 96], [121, 102], [113, 84], [105, 100], [97, 82], [89, 98], [81, 86], [73, 102], [64, 116]], 3);
      let fh = part(lock(70, 86, 66, 148, 13, -4), Hh) + part(lock(132, 86, 136, 144, 13, 4), Hh);
      fh += front(fr, Hh, '', 62) + part(lock(118, 50, 142, 40, 7, -2), Hh);
      let acc = '<g fill="none" stroke="' + OUT + '" stroke-width="4.4"><rect x="66" y="100" width="31" height="24" rx="6"/><rect x="103" y="100" width="31" height="24" rx="6"/><path d="M97,108 L103,108"/></g>';
      acc += '<g fill="#BFF8FF" fill-opacity="0.2" stroke="' + GOLD + '" stroke-width="2"><rect x="66" y="100" width="31" height="24" rx="6"/><rect x="103" y="100" width="31" height="24" rx="6"/><path d="M97,108 L103,108"/></g>';
      acc += '<path d="M70,120 L82,103 M76,122 L88,105" stroke="#FFFFFF" stroke-width="2" opacity="0.7"/><path d="M107,120 L119,103" stroke="#FFFFFF" stroke-width="2" opacity="0.7"/>';
      return { back, body, front: fh, acc, fr, brow: Hh.s };
    },
    hana(m) {
      const Hh = HAIR.hana;
      let back = part(blob(100, 90, 50, 52, 13, 8, 0.3, true), Hh, { w: 3, sx: -5, sy: -4 });
      const robe = { b: '#D42A7A', s: '#8A1460', h: '#FF8AC4', r: '#FFC93C' };
      let body = part('M18,262 C20,216 42,196 84,188 L116,188 C158,196 180,216 182,262Z', robe, { w: 3, sx: -5, sy: -4 });
      body += part('M84,186 L100,230 L116,186 L124,190 L100,250 L76,190Z', { b: '#FFEACB', s: '#F59AA4', h: '#FFFFFF' }, { w: 2.2 });
      body += part('M76,190 L100,250 L94,262 L66,196Z', { b: '#3B1D7A', s: '#1E0F4A', h: '#8C7BFF' }, { w: 2 }) + part(mir('M76,190 L100,250 L94,262 L66,196Z', 100), { b: '#3B1D7A', s: '#1E0F4A', h: '#8C7BFF' }, { w: 2 });
      body += tube('M28,224 C60,206 120,250 172,226', 4, P.gold) + tube('M30,248 C70,236 130,214 170,248', 4, P.gold);
      body += '<path d="M146,236 L150,228 L154,236 L162,238 L154,242 L150,250 L146,242 L138,238Z" fill="#22E6FF" stroke="' + OUT + '" stroke-width="1.4"/>';
      const fr = fringe(44, [[138, 114], [133, 92], [125, 100], [118, 78], [110, 98], [102, 76], [94, 98], [86, 78], [78, 98], [70, 88], [62, 114]], 3);
      let fh = part(lock(70, 88, 56, 128, 15, -4), Hh) + part(lock(130, 88, 146, 126, 15, 4), Hh) + part(lock(96, 46, 82, 24, 12, -3), Hh) + part(lock(106, 46, 122, 22, 12, 3), Hh);
      fh += front(fr, Hh, '', 58);
      let acc = tube('M62,82 C72,66 128,66 138,82', 5, { b: '#3B1D7A', s: '#23116A', h: '#8C7BFF' });
      acc += part('M68,72 C68,61 92,61 92,72 C92,81 68,81 68,72Z', P.goldC, { w: 2.4, inner: '<ellipse cx="80" cy="71" rx="8" ry="5.4" fill="#22E6FF"/><path d="M74,70 L81,65" stroke="#FFFFFF" stroke-width="1.6"/>' });
      acc += part('M108,72 C108,61 132,61 132,72 C132,81 108,81 108,72Z', P.goldC, { w: 2.4, inner: '<ellipse cx="120" cy="71" rx="8" ry="5.4" fill="#22E6FF"/><path d="M114,70 L121,65" stroke="#FFFFFF" stroke-width="1.6"/>' });
      acc += '<path d="M124,134 L132,130 L130,136 L136,136" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round"/><path d="M124,134 L132,130" stroke="#FFC93C" stroke-width="1.2"/>';
      return { back, body, front: fh, acc, fr, brow: Hh.s };
    }
  };
  const HERO_EL = { vivi: 'fire', mizore: 'water', nyx: 'air', tomoe: 'earth', aoi: 'air', hana: 'fire' };
  const EL_LIGHT = { fire: '#FFB36B', water: '#9AF0FF', air: '#FFFFFF', earth: '#C8FF8A', moon: '#FFF6D0' };
  function aura(mood, el) {
    const c = (SB.ELEMENTS[el] || {}).color || C.magenta, lc = EL_LIGHT[el] || '#FFFFFF';
    let s = '';
    if (mood === 'cut') {
      s += '<path d="' + starPts(100, 118, 150, 70, 18, -1.2) + '" fill="' + (el === 'air' ? '#22E6FF' : c) + '"/>';
      s += '<path d="' + starPts(100, 118, 120, 62, 18, -1.05) + '" fill="' + lc + '"/>';
      s += '<path d="' + starPts(100, 118, 92, 54, 18, -1.2) + '" fill="' + (el === 'air' ? '#FF2FB3' : c) + '"/>';
      for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2 + 0.1; s += '<path d="M' + f1(100 + Math.cos(a) * 96) + ',' + f1(118 + Math.sin(a) * 96) + ' L' + f1(100 + Math.cos(a) * 170) + ',' + f1(118 + Math.sin(a) * 170) + '" stroke="#FFFFFF" stroke-width="' + (i % 3 ? 1.4 : 3) + '"/>'; }
    } else if (mood === 'win') {
      s += '<path d="' + starPts(100, 110, 140, 64, 14, -1.57) + '" fill="' + GOLD + '"/><path d="' + starPts(100, 110, 104, 56, 14, -1.35) + '" fill="' + GOLDHI + '"/>';
      s += '<circle cx="100" cy="110" r="58" fill="#FF2FB3" opacity="0.9"/><circle cx="100" cy="110" r="58" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-dasharray="3 5"/>';
    }
    return s;
  }
  function portraitTpl(id, mood) {
    if (!HERO[id]) id = 'vivi';
    if (!/^(idle|cut|hurt|win)$/.test(mood)) mood = 'idle';
    const key = 'h:' + id + ':' + mood;
    if (tplCache[key]) return tplCache[key];
    pn = 0;
    const L = HERO[id](mood), sk = SKIN[id], ir = HIRIS[id];
    const tilt = { idle: 0, cut: -6, hurt: 6, win: 3 }[mood];
    let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 260">';
    s += aura(mood, HERO_EL[id]);
    const HT = 'translate(0 6) rotate(' + tilt + ' 100 170) translate(100 160) scale(1.1) translate(-100 -160)';
    s += '<g transform="' + HT + '">' + L.back + '</g>';
    s += L.body;
    s += '<g transform="' + HT + '">';
    s += part('M89,144 L89,180 C94,186 106,186 111,180 L111,144Z', sk, { w: 2.6, inner: '<path d="M86,146 C92,166 108,166 114,146 L114,172 C106,178 94,178 86,172Z" fill="' + sk.s + '"/>' });
    s += part('M68,98 C60,96 58,110 63,119 C65,123 69,123 71,121Z', sk, { w: 2.4 }) + part(mir('M68,98 C60,96 58,110 63,119 C65,123 69,123 71,121Z', 100), sk, { w: 2.4 });
    s += part(L.long ? FACE_LONG : FACE, sk, { w: 3, sx: -5, sy: -2, noHi: true, inner: '<path d="' + L.fr + '" transform="translate(1 6)" fill="' + sk.s + '"/>' });
    s += '<ellipse cx="77" cy="128" rx="9" ry="4.6" fill="#FF6F9A" opacity="' + (mood === 'win' ? 0.5 : 0.28) + '"/><ellipse cx="123" cy="128" rx="9" ry="4.6" fill="#FF6F9A" opacity="' + (mood === 'win' ? 0.5 : 0.28) + '"/>';
    if (mood === 'win' || mood === 'hurt') s += '<path d="M71,126 L75,131 M76,125 L80,130 M120,125 L124,130 M125,126 L129,131" stroke="#E0457A" stroke-width="1.3" stroke-linecap="round"/>';
    const ek = L.narrow ? 12.6 : 14, ey = L.narrow ? 113 : 112;
    s += heye(82.5, ey, -1, ir, mood, { k: ek, sleepy: L.sleepy }) + heye(117.5, ey, 1, ir, mood, { k: ek, sleepy: L.sleepy });
    s += '<path d="M100,119 L97.4,125.5 L100.8,126.4" fill="none" stroke="' + sk.s + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
    s += mouth(mood);
    if (mood === 'hurt') s += '<path d="M136,100 C140,106 140,112 136,114 C132,112 132,106 136,100Z" fill="#BFF8FF" stroke="' + OUT + '" stroke-width="1.4"/>';
    s += L.front;
    s += brows(mood, L.brow || OUT, { y: L.narrow ? 95 : 93 });
    s += L.acc;
    if (mood === 'cut') s += '<path d="M46,74 L60,82 M42,94 L57,96 M154,82 L140,88 M158,98 L143,100" stroke="' + OUT + '" stroke-width="3.4" stroke-linecap="round"/><path d="M46,74 L60,82 M42,94 L57,96 M154,82 L140,88 M158,98 L143,100" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round"/>';
    s += '</g>';
    if (L.over) s += L.over;
    if (mood === 'win') s += sparkle(28, 40, 8) + sparkle(172, 60, 6, '#22E6FF') + sparkle(160, 22, 4, '#FF2FB3');
    s += '</svg>';
    return (tplCache[key] = s);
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
    el.className = 'card size-' + size + ' el-' + elKey + (isTac ? ' kind-tactic' : ' kind-creature') + (a.tier === 'drift' ? ' tier-drift' : a.tier === 3 ? ' tier-3' : '') + (loaner ? ' loaner' : '');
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
    const sig = opts.sigils || ((inst.seasonTrue != null || inst.seasonSign) && def.lineage && SB.LINEAGES[def.lineage] ? { season: inst.seasonSign, star: inst.starSign, seasonTrue: inst.seasonTrue, starTrue: inst.starTrue } : null);
    if (size !== 'hand' && !isTac) h += sigilHTML(sig, size, def);
    if (size === 'detail') {
      const tierTxt = a.tier === 'drift' ? 'Drift form' : def.tier ? 'Tier ' + def.tier : '';
      const sub = isTac ? (def.strike ? 'Tactic · Strike' : 'Tactic') : [(SB.ELEMENTS[def.element] || {}).name, def.lineage && SB.LINEAGES[def.lineage] ? SB.LINEAGES[def.lineage].name : null, tierTxt].filter(Boolean).join(' · ');
      const tr = (def.traits || []).map(traitLabel).join(' · ');
      const sky = (SB.battle && opts.mars && def.textMars) ? def.textMars : def.text;
      h += '<div class="c-sub"><span data-fit data-fit-lines="1" data-fit-min="11" data-fit-max="12">' + SB.util.esc(sub) + '</span></div>';
      h += '<div class="c-text"><span data-fit data-fit-lines="4" data-fit-min="11" data-fit-max="13">' + (tr ? '<b>' + SB.util.esc(tr) + '</b> ' : '') + SB.util.esc(sky || '') + '</span></div>';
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
    if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(run);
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
    portrait(heroId, mood) { return uniq(portraitTpl(heroId, mood)); },
    portraitURI(heroId, mood) { const k = 'pu:' + heroId + ':' + mood; return uriCache[k] || (uriCache[k] = dataURI(uniq(portraitTpl(heroId, mood)))); },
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
