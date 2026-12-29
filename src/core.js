/* Skybind core: namespace, event bus, seeded random, shared constants, text fitting.
   Written by the integrator. Every module adds itself to globalThis.SB. Works in Node and the browser. */
(function (SB) {
  'use strict';
  SB.VERSION = '0.4.4';

  // ---- Event bus ----
  const handlers = {};
  SB.bus = {
    on(evt, fn) { (handlers[evt] = handlers[evt] || []).push(fn); },
    off(evt, fn) { const h = handlers[evt]; if (h) { const i = h.indexOf(fn); if (i >= 0) h.splice(i, 1); } },
    emit(evt, data) {
      const h = handlers[evt]; if (!h) return;
      for (const fn of h.slice()) { try { fn(data); } catch (e) { if (typeof console !== 'undefined') console.error('[bus:' + evt + ']', e); } }
    }
  };

  // ---- Helpers ----
  SB.util = {
    // mulberry32 seeded RNG -> function returning [0,1)
    rng(seed) {
      let a = (seed >>> 0) || 1;
      return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
    // string -> 32-bit seed
    hash(str) {
      let h = 2166136261 >>> 0;
      str = String(str);
      for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
      return h >>> 0;
    },
    pick(arr, r) { return arr[Math.floor(r() * arr.length) % arr.length]; },
    shuffle(arr, r) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; },
    clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; },
    // local calendar date 'YYYY-MM-DD' (never toISOString, which is UTC)
    dateKey(d) {
      d = d || new Date();
      const m = d.getMonth() + 1, day = d.getDate();
      return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
    },
    // 'YYYY-MM-DD' + n days -> 'YYYY-MM-DD' (calendar arithmetic, no time zone)
    addDays(key, n) {
      const [y, m, d] = key.split('-').map(Number);
      const t = new Date(Date.UTC(y, m - 1, d + n));
      const mm = t.getUTCMonth() + 1, dd = t.getUTCDate();
      return t.getUTCFullYear() + '-' + (mm < 10 ? '0' : '') + mm + '-' + (dd < 10 ? '0' : '') + dd;
    },
    // 'YYYY-MM-DD' -> '26 Dec'
    shortDate(key) {
      const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const [, m, d] = key.split('-').map(Number);
      return d + ' ' + M[m - 1];
    },
    uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); },
    esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  };

  // ---- Shared game constants (contract section 3) ----
  SB.ELEMENTS = {
    fire: { id: 'fire', name: 'Fire', color: '#FF4A2E', beats: 'air' },
    earth: { id: 'earth', name: 'Earth', color: '#3FD46B', beats: 'water' },
    air: { id: 'air', name: 'Air', color: '#EAF6FF', rim: '#22E6FF', beats: 'earth' },
    water: { id: 'water', name: 'Water', color: '#2F8CFF', beats: 'fire' },
    moon: { id: 'moon', name: 'Moon', color: '#D9D2FF', beats: null }
  };
  SB.beats = function (a, b) { return !!(SB.ELEMENTS[a] && SB.ELEMENTS[a].beats === b); };

  // Tropical Season Signs, in order from the March equinox (index = floor(lon / 30)).
  SB.SIGNS = [
    { id: 'aries', name: 'Aries', element: 'fire' },
    { id: 'taurus', name: 'Taurus', element: 'earth' },
    { id: 'gemini', name: 'Gemini', element: 'air' },
    { id: 'cancer', name: 'Cancer', element: 'water' },
    { id: 'leo', name: 'Leo', element: 'fire' },
    { id: 'virgo', name: 'Virgo', element: 'earth' },
    { id: 'libra', name: 'Libra', element: 'air' },
    { id: 'scorpio', name: 'Scorpio', element: 'water' },
    { id: 'sagittarius', name: 'Sagittarius', element: 'fire' },
    { id: 'capricorn', name: 'Capricorn', element: 'earth' },
    { id: 'aquarius', name: 'Aquarius', element: 'air' },
    { id: 'pisces', name: 'Pisces', element: 'water' }
  ];
  // The 13 constellations on the Sun's path (Star Signs). IAU abbreviations for Astronomy.Constellation().
  // Each takes its namesake sign's element; Ophiuchus has none.
  SB.CONSTELLATIONS = [
    { id: 'aries', name: 'Aries', iau: 'Ari', element: 'fire', sign: 'aries' },
    { id: 'taurus', name: 'Taurus', iau: 'Tau', element: 'earth', sign: 'taurus' },
    { id: 'gemini', name: 'Gemini', iau: 'Gem', element: 'air', sign: 'gemini' },
    { id: 'cancer', name: 'Cancer', iau: 'Cnc', element: 'water', sign: 'cancer' },
    { id: 'leo', name: 'Leo', iau: 'Leo', element: 'fire', sign: 'leo' },
    { id: 'virgo', name: 'Virgo', iau: 'Vir', element: 'earth', sign: 'virgo' },
    { id: 'libra', name: 'Libra', iau: 'Lib', element: 'air', sign: 'libra' },
    { id: 'scorpius', name: 'Scorpius', iau: 'Sco', element: 'water', sign: 'scorpio' },
    { id: 'ophiuchus', name: 'Ophiuchus', iau: 'Oph', element: null, sign: null },
    { id: 'sagittarius', name: 'Sagittarius', iau: 'Sgr', element: 'fire', sign: 'sagittarius' },
    { id: 'capricornus', name: 'Capricornus', iau: 'Cap', element: 'earth', sign: 'capricorn' },
    { id: 'aquarius', name: 'Aquarius', iau: 'Aqr', element: 'air', sign: 'aquarius' },
    { id: 'pisces', name: 'Pisces', iau: 'Psc', element: 'water', sign: 'pisces' }
  ];
  // The four lineages of build 1. season = Season Sign id that makes a card Season-true; star = constellation id for Star-true.
  SB.LINEAGES = {
    aries: { id: 'aries', name: 'Aries', element: 'fire', season: 'aries', star: 'aries' },
    taurus: { id: 'taurus', name: 'Taurus', element: 'earth', season: 'taurus', star: 'taurus' },
    gemini: { id: 'gemini', name: 'Gemini', element: 'air', season: 'gemini', star: 'gemini' },
    cancer: { id: 'cancer', name: 'Cancer', element: 'water', season: 'cancer', star: 'cancer' }
  };
  SB.LINEAGE_BY_ELEMENT = { fire: 'aries', earth: 'taurus', air: 'gemini', water: 'cancer' };

  // The cast: four heroines, no more. Vivi leads from the start and reads the sky on Home; Mizore unlocks as a
  // leader after unlockRuns finished expeditions and is the radio voice, tutorial guide and Observatory host;
  // Nyx is the rival, Tomoe the boss. Every list of heroines in the game comes from SB.HERO_ORDER.
  SB.HEROINES = {
    vivi: { id: 'vivi', name: 'Vivi Arclight', age: 25, role: 'Astrologer-showwoman', element: 'fire', move: 'Grand Reading', playable: true, unlockRuns: 0 },
    mizore: { id: 'mizore', name: 'Mizore Kanda', age: 26, role: 'Night radio DJ', element: 'water', move: 'Midnight Broadcast', playable: true, unlockRuns: 3, unlockStage: 1 },
    nyx: { id: 'nyx', name: 'Nyx Calder', age: 30, role: 'Eclipse hunter', element: 'air', move: 'Umbra Cut', playable: true, unlockStage: 2 },
    tomoe: { id: 'tomoe', name: 'Tomoe Saeki', age: 34, role: 'Ranked champion', element: 'earth', move: 'Last Light', playable: true, unlockStage: 4 }
  };
  SB.HERO_ORDER = ['vivi', 'mizore', 'nyx', 'tomoe'];
  // Playable leaders in order, with the finished-expedition count that unlocks each (0 = from the start).
  SB.LEADER_IDS = SB.HERO_ORDER.filter(id => SB.HEROINES[id].playable);

  // v0.3.0 The Sky Circuit: the boss ladder. Each stage's boss deck has a FIXED strength (bossPower), and the
  // stage only opens when the player's Deck Power reaches needPower (balance gate: you face a boss about 10% above
  // your own deck at the gate, and easier the more you grow past it). Until the next stage opens, an expedition ends
  // with a rematch of the last boss beaten. Beating a stage the first time pays Skyglass and a trophy creature and
  // can unlock a leader (SB.HEROINES[id].unlockStage). After stage 4 the Encore stages keep climbing by 10.
  SB.LADDER = [
    { stage: 1, place: 'Rooftop Stage', boss: 'nyx', alt: 'mizore', needPower: 0, bossPower: 22, bossHp: 18.5, skyglass: 150, trophyTier: 2 },
    { stage: 2, place: 'Harbor Lights', boss: 'mizore', alt: 'vivi', needPower: 26, bossPower: 29, bossHp: 20, skyglass: 250, trophyTier: 2 },
    { stage: 3, place: 'Neon Shrine', boss: 'vivi', alt: 'nyx', needPower: 34, bossPower: 38, bossHp: 23, skyglass: 350, trophyTier: 3 },
    { stage: 4, place: 'Champion\u2019s Dome', boss: 'tomoe', alt: 'nyx', needPower: 44, bossPower: 48, bossHp: 28, skyglass: 500, trophyTier: 3 }
  ];
  // v0.4.1 (tools/z-suite.js): a boss's difficulty comes mostly from her Finisher, not her deck, so each friend's
  // health is scaled to even them out: Mizore's heal-and-draw drags fights to dawn, Nyx's single hit is the weakest.
  // Boss health = stage bossHp x this factor; rivals get SB.RIVAL_HP x this factor.
  SB.FOE_HP = { vivi: 0.92, tomoe: 0.93, nyx: 1.24, mizore: 0.75 };   // v0.4.4: Nyx and Tomoe bosses use their original Finishers
  SB.RIVAL_HP = 17;   // rivals sit below bosses: base health 17 x the friend's factor
  SB.foeHp = function (leader, base) { return Math.max(10, Math.round((base || 20) * (SB.FOE_HP[leader] || 1))); };
  SB.ladderStage = function (n) {
    n = Math.max(1, n | 0);
    if (n <= SB.LADDER.length) return Object.assign({}, SB.LADDER[n - 1]);
    const k = n - SB.LADDER.length;   // Encore k
    return { stage: n, place: 'Encore ' + k, boss: 'tomoe', alt: 'nyx', needPower: 44 + 10 * k, bossPower: 48 + 10 * k, bossHp: 28 + 3 * k, skyglass: 300, trophyTier: 3, encore: k };
  };

  // Shared animation timing in ms at 1x (halved at 2x). Contract section 6.
  SB.TIMING = { flip: 250, slam: 400, hit: 300, between: 120, shatter: 350, bind: 700, cutIn: 900, clashMax: 2500, banner: 1600 };
  SB.speed = 1; // 1 or 2, set from settings
  SB.ms = function (key) { return Math.round((SB.TIMING[key] || key || 0) / (SB.speed || 1)); };

  // Palette tokens (art direction). CSS variables of the same names are set on :root by styles.css.
  SB.COLORS = {
    // v0.2.0 visual pass: deeper night, hotter accents (keep in step with :root in styles.css)
    navy: '#080A2C', violet: '#3A13A0', gold: '#FFD23F', goldHi: '#FFF3B0', magenta: '#FF2E9A', cyan: '#19EFFF',
    ember: '#FF3D2E', moss: '#2FE07A', skywhite: '#EEF8FF', tide: '#2F7BFF', ink: '#FFFFFF', inkDim: '#D2CCFF', danger: '#FF3B5C'
  };

  // ---- Text fitting: shrink a label's font until it fits its box (at most N lines, never below min px) ----
  // fitText(el, {max: 18, min: 12, lines: 2}). SB.fitAll() refits every [data-fit]; SB.fitWatch(root) keeps every
  // [data-fit] under root fitted by itself: when its text changes, when its width changes (layout, resize, zoom,
  // a hidden panel shown) and when web fonts finish loading (Dela Gothic One is much wider than the fallback).
  // "Fits" is measured on the laid-out text itself (Range rects, so sub-pixel widths count, at any stage scale),
  // against the element's own box and its height limit. When nothing fits even at min size, the label first tries
  // its short text, then is allowed to wrap onto up to 2 more lines (its max-height is lifted), so it never ends cut.
  function lineH(el) { const c = getComputedStyle(el); const lh = parseFloat(c.lineHeight); return isNaN(lh) ? parseFloat(c.fontSize) * 1.2 : lh; }
  function fitsNow(el, lines) {
    if (!el.clientWidth) return false;
    const r = el.getBoundingClientRect(), k = el.offsetWidth ? r.width / el.offsetWidth : 1;
    const left = r.left + el.clientLeft * k, right = left + el.clientWidth * k;
    const rg = document.createRange(); rg.selectNodeContents(el);
    const rs = rg.getClientRects();
    const lh = lineH(el) * k, rows = [];
    for (let i = 0; i < rs.length; i++) {
      const x = rs[i]; if (x.width < 0.5) continue;
      if (x.left < left - 0.25 || x.right > right + 0.25) return false;
      const mid = (x.top + x.bottom) / 2;               // one row per line box (fragments of a line share it)
      if (!rows.some(y => Math.abs(y - mid) < lh * 0.5)) rows.push(mid);
    }
    if (rows.length > lines) return false;                               // more lines than allowed
    if (el.scrollHeight > el.clientHeight + 0.5) return false;          // cut by its own height or max-height
    return el.scrollWidth <= el.clientWidth + 0.5;
  }
  SB.fitText = function (el, o) {
    if (!el || typeof getComputedStyle === 'undefined') return;
    o = o || {};
    // text set by other code since the last fit replaces any stored full text
    if (el.dataset.full && el._fitText !== undefined && el.textContent !== el._fitText) delete el.dataset.full;
    if (el.dataset.full) el.textContent = el.dataset.full;
    el.style.fontSize = ''; el.style.maxHeight = ''; el.style.whiteSpace = '';
    const max = o.max || parseFloat(el.dataset.fitMax) || parseFloat(getComputedStyle(el).fontSize) || 16;
    const min = Math.min(max, o.min || parseFloat(el.dataset.fitMin) || 12);
    const lines = o.lines || parseInt(el.dataset.fitLines || '2', 10);
    const shortText = el.dataset.short;
    const done = (ok) => { el._fitText = el.textContent; el._fitW = el.clientWidth; el.classList.toggle('fit-grown', ok === 'grown'); return ok; };
    const tryRange = (n) => {
      el.style.whiteSpace = n === 1 ? 'nowrap' : 'normal';
      for (let size = max; size >= min; size -= 0.5) { el.style.fontSize = size + 'px'; if (fitsNow(el, n)) return true; }
      return false;
    };
    if (tryRange(lines)) return done(true);
    if (shortText) {
      if (!el.dataset.full) el.dataset.full = el.textContent;
      el.textContent = shortText;
      if (tryRange(lines)) return done(true);
      el.textContent = el.dataset.full; delete el.dataset.full;
    }
    // last resort: wrap onto more lines instead of being cut (the box grows where its layout lets it)
    el.style.maxHeight = 'none';
    for (let extra = 1; extra <= 2; extra++) if (tryRange(lines + extra)) return done('grown');
    el.style.whiteSpace = 'normal'; el.style.fontSize = min + 'px';
    return done(false);
  };
  SB.fitAll = function (root) {
    if (typeof document === 'undefined') return;
    (root || document).querySelectorAll('[data-fit]').forEach(el => SB.fitText(el));
  };
  SB.fitWatch = function (root) {
    if (typeof document === 'undefined' || !root || root._fitWatch) return;
    root._fitWatch = true;
    // flushed in a microtask, not on the next animation frame: frames can be slow (busy sky canvas, slow phone), and
    // a label must be fitted before the browser paints it, not one or more frames later
    const todo = new Set(); let raf = 0, mo = null;
    const flush = () => {
      raf = 0;
      todo.forEach(el => { if (el.isConnected) SB.fitText(el); });
      todo.clear();
      if (mo) mo.takeRecords(); // our own text swaps are not changes to react to
    };
    const queue = (el) => { todo.add(el); if (!raf) { raf = 1; Promise.resolve().then(flush); } };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(entries => {
      for (const e of entries) { const el = e.target; if (el.clientWidth && Math.abs(el.clientWidth - (el._fitW || 0)) > 0.5) queue(el); }
    }) : null;
    const watch = (el) => { if (ro && !el._fitRO) { el._fitRO = true; ro.observe(el); } };
    const scan = (n) => {
      if (n.nodeType !== 1) { const p = n.parentElement && n.parentElement.closest('[data-fit]'); if (p) queue(p); return; }
      if (n.hasAttribute('data-fit')) { watch(n); queue(n); }
      else { const p = n.closest('[data-fit]'); if (p) queue(p); }
      n.querySelectorAll && n.querySelectorAll('[data-fit]').forEach(el => { watch(el); queue(el); });
    };
    if (typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(recs => {
        for (const r of recs) {
          if (r.type === 'characterData') { scan(r.target); continue; }
          const t = r.target.nodeType === 1 && r.target.closest('[data-fit]');
          if (t) { if (t.textContent !== t._fitText) queue(t); continue; }
          r.addedNodes.forEach(scan);
        }
      });
      mo.observe(root, { childList: true, characterData: true, subtree: true });
    }
    root.querySelectorAll('[data-fit]').forEach(el => { watch(el); queue(el); });
    const all = () => root.querySelectorAll('[data-fit]').forEach(queue);
    if (document.fonts) {
      if (document.fonts.ready) document.fonts.ready.then(all);
      if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', all);
    }
    if (typeof window !== 'undefined') { window.addEventListener('resize', all); window.addEventListener('orientationchange', all); }
    if (typeof window !== 'undefined' && window.visualViewport) window.visualViewport.addEventListener('resize', all);
  };
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
