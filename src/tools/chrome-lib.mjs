// Headless Chrome helper for tests. Copy-free: import it by absolute path.
//   import { launch, openPage } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
//   const b = await launch(); const { page, errors } = await openPage(b, 360, 640, { url, beforeLoad: () => localStorage.clear() });
// Google Fonts requests are answered from a local cache (downloaded once with curl through the proxy). Every other
// non-file request is aborted, like the Claude page's content security policy.
import { createRequire } from 'module';
import fs from 'fs';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
const require = createRequire('/home/user/testenv/');
const chromium = require('@sparticuz/chromium');
const puppeteer = require('puppeteer-core');
const CACHE = '/home/user/testenv/fontcache/';
fs.mkdirSync(CACHE, { recursive: true });
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
function cached(url) {
  const f = CACHE + crypto.createHash('md5').update(url).digest('hex');
  if (!fs.existsSync(f)) { try { execFileSync('curl', ['-s', '-L', '-A', UA, '-o', f, url], { timeout: 30000 }); } catch (e) { return null; } }
  return fs.existsSync(f) ? fs.readFileSync(f) : null;
}
// launch(opts): opts.args = extra Chrome flags, e.g. ['--blink-settings=accessibilityFontScaleFactor=1.3'] (old Android text scaling).
export async function launch(opts = {}) {
  return puppeteer.launch({ executablePath: await chromium.executablePath(), args: chromium.args.concat(['--autoplay-policy=no-user-gesture-required'], opts.args || []), headless: true, protocolTimeout: 180000 });
}
export async function openPage(browser, W, H, opts = {}) {
  const url = opts.url || process.env.SB_URL || 'file:///mnt/project-files/skybind/src/dist/index.html';
  const page = await browser.newPage();
  // opts.dpr: device pixel ratio (default 2). opts.zoom: Android Chrome's page zoom, which since M113 follows the OS
  // font size (1.15, 1.3 ...): the page then sees a viewport of W/zoom x H/zoom CSS px at dpr*zoom.
  // opts.fontDelay: hold every font file back this many ms (fonts arrive late and swap in, as on a slow phone).
  const zoom = opts.zoom || 1, dpr = (opts.dpr || 2) * zoom;
  await page.emulate({ viewport: { width: Math.round(W / zoom), height: Math.round(H / zoom), deviceScaleFactor: dpr, isMobile: true, hasTouch: true, isLandscape: W > H }, userAgent: UA });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.setRequestInterception(true);
  page.on('request', req => {
    const u = req.url();
    if (u.startsWith('file://') || u.startsWith('data:') || u.startsWith('blob:')) return req.continue();
    if (u.startsWith('https://fonts.googleapis.com/') || u.startsWith('https://fonts.gstatic.com/')) {
      const body = cached(u);
      if (!body) return req.abort();
      const css = u.includes('googleapis');
      if (opts.fontDelay && !css) return void setTimeout(() => req.respond({ status: 200, contentType: 'font/woff2', headers: { 'Access-Control-Allow-Origin': '*' }, body }).catch(() => {}), opts.fontDelay);
      return req.respond({ status: 200, contentType: css ? 'text/css' : 'font/woff2', headers: { 'Access-Control-Allow-Origin': '*' }, body });
    }
    return req.abort();
  });
  if (opts.beforeLoad) await page.evaluateOnNewDocument(opts.beforeLoad);
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  if (!opts.fontDelay) await page.evaluate(() => document.fonts && document.fonts.ready);
  return { page, errors };
}
// Every element with class "btn" or [data-fit] must not overflow. Returns a list of offenders.
export async function overflowCheck(page) {
  return page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('button, .btn, [data-fit]').forEach(el => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') return;
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
        bad.push({ text: (el.textContent || '').trim().slice(0, 40), sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight });
    });
    return bad;
  });
}
// The strong check: every visible text node, line by line (Range.getClientRects), must lie inside every ancestor that
// clips it (overflow other than visible, up to the nearest scroll container on that axis) and inside the viewport.
// Horizontally the line boxes are used; vertically the glyph ink (canvas measureText of that text in that font), so a
// tall font box that only loses empty space is not counted but a cut descender or cap is. This catches text cut by its
// own box, by a parent with a fixed height, by text-overflow ellipsis and by line-clamp (both keep the full text in
// the range rects). Also: scroll containers cut by a parent (unreachable content), text under a button's corner
// ornaments (::before/::after), and text overlapping other visible text or a button it is not part of.
// Returns [{ kind: 'clip' | 'hidden' | 'scroller' | 'ornament' | 'overlap', axis, text, path, by, cut (px) }].
export async function textClipCheck(page, opts = {}) {
  return page.evaluate((opts) => {
    const out = [], vw = innerWidth, vh = innerHeight, TOL = opts.tol || 0.75;
    const csCache = new Map();
    const cs = el => { let c = csCache.get(el); if (!c) { c = getComputedStyle(el); csCache.set(el, c); } return c; };
    const path = el => { const p = []; for (let a = el; a && a !== document.body && p.length < 5; a = a.parentElement) p.unshift(a.tagName.toLowerCase() + (a.dataset && a.dataset.id ? '[' + a.dataset.id + ']' : '') + (a.className && typeof a.className === 'string' ? '.' + a.className.trim().split(/\s+/).slice(0, 2).join('.') : '')); return p.join(' > '); };
    const visible = el => el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true;
    const box = (a) => { const r = a.getBoundingClientRect(), k = a.offsetWidth ? r.width / a.offsetWidth : 1, kh = a.offsetHeight ? r.height / a.offsetHeight : k; return { l: r.left + a.clientLeft * k, t: r.top + a.clientTop * kh, r: r.left + (a.clientLeft + a.clientWidth) * k, b: r.top + (a.clientTop + a.clientHeight) * kh }; };
    // cut clips (stop at a scroll container on that axis) and visual clips (all, scroll containers included)
    const clipCache = new Map();
    const clipsFor = (el) => {
      if (clipCache.has(el)) return clipCache.get(el);
      const cut = [], vis = []; let sx = false, sy = false;
      for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
        if (a === document.body) continue;
        const c = cs(a), ox = c.overflowX, oy = c.overflowY;
        const scX = ox === 'auto' || ox === 'scroll', scY = oy === 'auto' || oy === 'scroll';
        const contain = /paint|strict|content/.test(c.contain || '');
        const clipX = ox !== 'visible' || contain, clipY = oy !== 'visible' || contain;
        if (clipX || clipY) {
          const bx = box(a);
          vis.push(Object.assign({ el: a, x: clipX, y: clipY }, bx));
          const cx = clipX && !sx && !scX, cy = clipY && !sy && !scY;
          if (cx || cy) cut.push(Object.assign({ el: a, x: cx, y: cy }, bx));
        }
        if (scX) sx = true; if (scY) sy = true;
      }
      cut.push({ el: null, x: !sx, y: !sy, l: 0, t: 0, r: vw, b: vh });
      vis.push({ el: null, x: true, y: true, l: 0, t: 0, r: vw, b: vh });
      const res = { cut, vis }; clipCache.set(el, res); return res;
    };
    const cv = document.createElement('canvas').getContext('2d');
    const ink = (text, c) => { // fraction of the font box: ink top and bottom, from the top of the box
      cv.font = c.fontStyle + ' ' + c.fontWeight + ' ' + c.fontSize + ' ' + c.fontFamily;
      const m = cv.measureText(text), fa = m.fontBoundingBoxAscent, fd = m.fontBoundingBoxDescent;
      if (!fa || !(fa + fd)) return { top: 0, bot: 1 };
      return { top: Math.max(0, (fa - m.actualBoundingBoxAscent) / (fa + fd)), bot: Math.min(1, (fa + m.actualBoundingBoxDescent) / (fa + fd)) };
    };
    const ornaments = (btn) => { // the ::before/::after corner gems of a .btn
      if (btn._orn) return btn._orn; const res = [], r = btn.getBoundingClientRect(), k = btn.offsetWidth ? r.width / btn.offsetWidth : 1;
      for (const ps of ['::before', '::after']) {
        const c = getComputedStyle(btn, ps); if (!c.content || c.content === 'none' || c.display === 'none' || c.position !== 'absolute') continue;
        const w = parseFloat(c.width) * k * 1.42, hh = parseFloat(c.height) * k * 1.42; // rotated 45deg square
        let x = c.left !== 'auto' ? r.left + (btn.clientLeft + parseFloat(c.left)) * k : r.right - (btn.clientLeft + parseFloat(c.right)) * k - w / 1.42;
        const cx = x + parseFloat(c.width) * k / 2, cy = r.top + r.height / 2;
        res.push({ l: cx - w / 2, r: cx + w / 2, t: cy - hh / 2, b: cy + hh / 2 });
      }
      return (btn._orn = res);
    };
    const texts = [];
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      if (!n.nodeValue.trim()) continue;
      const el = n.parentElement;
      if (!el || /^(SCRIPT|STYLE|TEXTAREA|OPTION|TITLE)$/.test(el.tagName) || el.closest('svg') || !visible(el)) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      const rects = Array.from(rg.getClientRects()).filter(r => r.width > 0.5 && r.height > 0.5);
      if (!rects.length) continue;
      const c = cs(el), ik = ink(n.nodeValue.trim(), c);
      const { cut: clips, vis } = clipsFor(el);
      let worst = 0, all = true, by = null, axis = '';
      const btn = el.closest('.btn');
      for (const r of rects) {
        const it = r.top + ik.top * r.height, ib = r.top + ik.bot * r.height;
        let L = r.left, R = r.right, T = it, B = ib;
        for (const cl of clips) {
          if (cl.x) { const cut = Math.max(cl.l - r.left, r.right - cl.r); if (cut > TOL && cut > worst) { worst = cut; by = cl.el; axis = 'x'; } L = Math.max(L, cl.l); R = Math.min(R, cl.r); }
          if (cl.y) { const cut = Math.max(cl.t - it, ib - cl.b); if (cut > TOL && cut > worst) { worst = cut; by = cl.el; axis = 'y'; } T = Math.max(T, cl.t); B = Math.min(B, cl.b); }
        }
        if (R - L > 1 && B - T > 1) all = false;
        // what is actually painted (scroll containers clip too): used for overlaps
        let vl = r.left, vr = r.right, vt = it, vb = ib;
        for (const cl of vis) { if (cl.x) { vl = Math.max(vl, cl.l); vr = Math.min(vr, cl.r); } if (cl.y) { vt = Math.max(vt, cl.t); vb = Math.min(vb, cl.b); } }
        if (vr - vl > 1 && vb - vt > 1) texts.push({ el, r: { left: vl, right: vr, top: vt, bottom: vb } });
        if (btn && !(vr - vl <= 1 || vb - vt <= 1)) for (const o of ornaments(btn)) {
          const w = Math.min(vr, o.r) - Math.max(vl, o.l), hh = Math.min(vb, o.b) - Math.max(vt, o.t);
          if (w > 0.5 && hh > 0.5) out.push({ kind: 'ornament', axis: 'x', text: n.nodeValue.trim().slice(0, 60), path: path(el), by: 'btn gem', cut: Math.round(w * 10) / 10, at: [vl, vr, o.l, o.r].map(v => Math.round(v * 10) / 10) });
        }
      }
      if (worst > 0) out.push({ kind: all ? 'hidden' : 'clip', text: n.nodeValue.trim().slice(0, 60), path: path(el), by: by ? path(by).split(' > ').pop() : 'viewport', axis, cut: Math.round(worst * 10) / 10, font: c.fontFamily.split(',')[0] + ' ' + c.fontSize + '/' + c.lineHeight });
    }
    // scroll containers must be reachable: their own box inside their clipping ancestors
    document.querySelectorAll('*').forEach(el => {
      const c = cs(el); if (!/(auto|scroll)/.test(c.overflowY + c.overflowX) || !visible(el) || !el.clientHeight || (el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1)) return;
      const r = el.getBoundingClientRect();
      for (const cl of clipsFor(el.parentElement || el).cut) {
        const cut = Math.max(cl.y ? r.bottom - cl.b : 0, cl.y ? cl.t - r.top : 0, cl.x ? r.right - cl.r : 0, cl.x ? cl.l - r.left : 0);
        if (cut > 2) { out.push({ kind: 'scroller', text: (el.textContent || '').trim().slice(0, 40), path: path(el), by: cl.el ? path(cl.el).split(' > ').pop() : 'viewport', cut: Math.round(cut) }); break; }
      }
    });
    // overlap: painted text over other painted text, or over a button it is not part of
    const ctrls = Array.from(document.querySelectorAll('button, .btn, input, select')).filter(b => visible(b) && !b.closest('svg')).map(b => {
      // a button's label area (inside its padding): a badge on its rim is decoration, text over its label area is not
      const r = b.getBoundingClientRect(), c = cs(b), k = b.offsetWidth ? r.width / b.offsetWidth : 1;
      let l = r.left + (b.clientLeft + parseFloat(c.paddingLeft)) * k, rr = r.right - (b.clientLeft + parseFloat(c.paddingRight)) * k;
      let t = r.top + (b.clientTop + parseFloat(c.paddingTop)) * k, bb = r.bottom - (b.clientTop + parseFloat(c.paddingBottom)) * k;
      for (const cl of clipsFor(b).vis) { l = Math.max(l, cl.l); rr = Math.min(rr, cl.r); t = Math.max(t, cl.t); bb = Math.min(bb, cl.b); }
      return { el: b, r: { left: l, right: rr, top: t, bottom: bb } };
    }).filter(x => x.r.right - x.r.left > 1 && x.r.bottom - x.r.top > 1);
    const inter = (a, b) => { const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); return w > 1.5 && h > 1.5 ? { x: (Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2, y: (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2, a: w * h } : null; };
    const related = (a, b) => a === b || a.contains(b) || b.contains(a);
    const opaque = el => { const c = cs(el); if (parseFloat(c.opacity) < 0.3) return false; const m = /rgba?\(([^)]+)\)/.exec(c.backgroundColor || ''); const alpha = m ? (m[1].split(',')[3] !== undefined ? parseFloat(m[1].split(',')[3]) : 1) : 0; return alpha > 0.5 || (c.backgroundImage && c.backgroundImage !== 'none'); };
    const painted = (x, y, a, b) => { // both painted at x,y with nothing opaque from elsewhere in front of the lower one
      if (x < 0 || y < 0 || x > vw || y > vh) return false;
      const st = document.elementsFromPoint(x, y);
      const ia = st.findIndex(e => e === a || a.contains(e)), ib = st.findIndex(e => e === b || b.contains(e));
      const ja = ia < 0 ? st.findIndex(e => e.contains(a)) : ia, jb = ib < 0 ? st.findIndex(e => e.contains(b)) : ib;
      if (ja < 0 || jb < 0) return false;
      const lower = ja < jb ? b : a, bot = Math.max(ja, jb);
      for (let i = 0; i < bot; i++) if (!st[i].contains(lower) && !st[i].contains(ja < jb ? a : b) && opaque(st[i])) return false;
      for (let i = Math.min(ja, jb) + 1; i < bot; i++) if (!st[i].contains(lower) && opaque(st[i])) return false;
      return true;
    };
    // decoration: drawn shapes of an SVG icon or ornament that sits beside the text in the same row or strip
    // (a sibling of the text's element or of its parent), never inside a card, must not cross the text
    const shapeCache = new Map();
    const shapesNear = (el) => {
      const host = el.parentElement; if (!host) return [];
      if (shapeCache.has(host)) return shapeCache.get(host);
      const res = [];
      const scopes = [host, host.parentElement].filter(Boolean);
      for (const sc of scopes) for (const ch of sc.children) {
        if (ch.contains(el) || ch.closest('.card')) continue;
        const svgs = ch.tagName.toLowerCase() === 'svg' ? [ch] : Array.from(ch.querySelectorAll(':scope > svg'));
        for (const sv of svgs) {
          if (!visible(sv)) continue;
          sv.querySelectorAll('path, circle, ellipse, rect, polygon, polyline, line').forEach(sh => {
            const c = getComputedStyle(sh); if (c.display === 'none' || c.visibility === 'hidden' || parseFloat(c.opacity) === 0 || (c.fill === 'none' && c.stroke === 'none')) return;
            const r = sh.getBoundingClientRect(); if (r.width + r.height < 1) return;
            res.push({ sh, r });
          });
        }
      }
      shapeCache.set(host, res); return res;
    };
    // a shape crosses the text where its painted fill or stroke covers sample points of the text's line box
    const hits = (sh, rr) => {
      const m = sh.getScreenCTM && sh.getScreenCTM(); if (!m || !sh.isPointInFill) return 0;
      const inv = m.inverse(), c = getComputedStyle(sh), svg = sh.ownerSVGElement;
      const fill = c.fill !== 'none' && parseFloat(c.fillOpacity) > 0.2, stroke = c.stroke !== 'none' && parseFloat(c.strokeOpacity) > 0.2;
      let n = 0;
      for (let i = 1; i < 8; i++) for (let j = 1; j < 4; j++) {
        const x = rr.left + (rr.right - rr.left) * i / 8, y = rr.top + (rr.bottom - rr.top) * j / 4;
        const pt = svg.createSVGPoint(); pt.x = x; pt.y = y; const q = pt.matrixTransform(inv);
        const dp = svg.createSVGPoint(); dp.x = q.x; dp.y = q.y;
        if ((fill && sh.isPointInFill(dp)) || (stroke && sh.isPointInStroke(dp))) n++;
      }
      return n;
    };
    for (const A of texts) for (const S of shapesNear(A.el)) {
      const it = inter(A.r, S.r); if (!it || it.a < 4) continue;
      // a label on its own opaque plate, painted above the shape, covers it (a badge on a ring): not a crossing
      const st = document.elementsFromPoint(it.x, it.y), svgEl = S.sh.ownerSVGElement;
      const ia = st.findIndex(e => e === A.el || A.el.contains(e)), is = st.indexOf(svgEl);
      // (a plate with pointer-events: none is not hit-tested: then it is above when it comes later in the page,
      // positioned, in the same container as the shape)
      const later = ia < 0 && (svgEl.compareDocumentPosition(A.el) & Node.DOCUMENT_POSITION_FOLLOWING) && cs(A.el).position !== 'static';
      if ((ia >= 0 && (is < 0 || ia < is)) || later) {
        let plate = false;
        for (let a = A.el; a && !a.contains(svgEl); a = a.parentElement) if (opaque(a)) { plate = true; break; }
        if (plate) continue;
      }
      const n = hits(S.sh, A.r);
      if (n) out.push({ kind: 'overlap', text: (A.el.textContent || '').trim().slice(0, 30) + ' <> icon', path: path(A.el) + ' || ' + path(S.sh), cut: n });
    }
    for (let i = 0; i < texts.length; i++) {
      const A = texts[i];
      for (let j = i + 1; j < texts.length; j++) {
        const B = texts[j]; if (related(A.el, B.el)) continue;
        const it = inter(A.r, B.r); if (!it || it.a < 6) continue;
        if (painted(it.x, it.y, A.el, B.el)) out.push({ kind: 'overlap', text: (A.el.textContent || '').trim().slice(0, 30) + ' <> ' + (B.el.textContent || '').trim().slice(0, 30), path: path(A.el) + ' || ' + path(B.el), cut: Math.round(it.a) });
      }
      for (const C of ctrls) {
        if (C.el.contains(A.el) || A.el.contains(C.el)) continue;
        const it = inter(A.r, C.r); if (!it || it.a < 6) continue;
        if (painted(it.x, it.y, A.el, C.el)) out.push({ kind: 'overlap', text: (A.el.textContent || '').trim().slice(0, 30) + ' <> button ' + (C.el.textContent || '').trim().slice(0, 30), path: path(A.el) + ' || ' + path(C.el), cut: Math.round(it.a) });
      }
    }
    const u = new Map(); for (const o of out) { const k = o.kind + o.path + o.text; if (!u.has(k) || u.get(k).cut < o.cut) u.set(k, o); }
    return Array.from(u.values());
  }, opts);
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
