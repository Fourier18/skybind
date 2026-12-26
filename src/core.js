/* Skybind core: namespace, event bus, seeded random, shared constants, text fitting.
   Written by the integrator. Every module adds itself to globalThis.SB. Works in Node and the browser. */
(function (SB) {
  'use strict';
  SB.VERSION = '0.1.0';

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

  SB.HEROINES = {
    vivi: { id: 'vivi', name: 'Vivi Arclight', age: 25, role: 'Astrologer-showwoman', element: 'fire', move: 'Grand Reading', playable: true },
    mizore: { id: 'mizore', name: 'Mizore Kanda', age: 26, role: 'Night radio DJ', element: 'water', move: 'Midnight Broadcast', playable: true },
    nyx: { id: 'nyx', name: 'Nyx Calder', age: 30, role: 'Eclipse hunter', element: 'air', move: 'Umbra Cut', playable: false },
    tomoe: { id: 'tomoe', name: 'Tomoe Saeki', age: 34, role: 'Ranked champion', element: 'earth', move: 'Last Light', playable: false },
    aoi: { id: 'aoi', name: 'Dr. Aoi Fujisaki', age: 33, role: 'Observatory director', element: null, move: null, playable: false },
    hana: { id: 'hana', name: 'Hana Kirishima', age: 29, role: 'Merge forge keeper', element: null, move: null, playable: false }
  };

  // Shared animation timing in ms at 1x (halved at 2x). Contract section 6.
  SB.TIMING = { flip: 250, slam: 400, hit: 300, between: 120, shatter: 350, bind: 700, cutIn: 900, clashMax: 2500, banner: 1600 };
  SB.speed = 1; // 1 or 2, set from settings
  SB.ms = function (key) { return Math.round((SB.TIMING[key] || key || 0) / (SB.speed || 1)); };

  // Palette tokens (art direction). CSS variables of the same names are set on :root by styles.css.
  SB.COLORS = {
    navy: '#0B0F2E', violet: '#3B1D7A', gold: '#FFC93C', goldHi: '#FFF0A8', magenta: '#FF2FB3', cyan: '#22E6FF',
    ember: '#FF4A2E', moss: '#3FD46B', skywhite: '#EAF6FF', tide: '#2F8CFF', ink: '#FFFFFF', inkDim: '#C9C3FF', danger: '#FF3B5C'
  };

  // ---- Text fitting: shrink a label's font until it fits its box (at most 2 lines, never below min px) ----
  // fitText(el, {max: 18, min: 12, lines: 2}). Call after document.fonts.ready; SB.fitAll() refits every [data-fit].
  SB.fitText = function (el, o) {
    if (!el || typeof getComputedStyle === 'undefined') return;
    o = o || {};
    const max = o.max || parseFloat(el.dataset.fitMax) || parseFloat(getComputedStyle(el).fontSize) || 16;
    const min = o.min || parseFloat(el.dataset.fitMin) || 12;
    const lines = o.lines || parseInt(el.dataset.fitLines || '2', 10);
    const shortText = el.dataset.short;
    el.style.whiteSpace = lines === 1 ? 'nowrap' : 'normal';
    const fits = () => {
      const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(el.style.fontSize) * 1.15;
      return el.scrollWidth <= el.clientWidth + 0.5 && el.scrollHeight <= Math.max(el.clientHeight, lh * lines) + 1;
    };
    if (el.dataset.full) el.textContent = el.dataset.full;
    for (let size = max; size >= min; size -= 0.5) {
      el.style.fontSize = size + 'px';
      if (fits()) return true;
    }
    if (shortText) {
      if (!el.dataset.full) el.dataset.full = el.textContent;
      el.textContent = shortText;
      for (let size = max; size >= min; size -= 0.5) { el.style.fontSize = size + 'px'; if (fits()) return true; }
    }
    el.style.fontSize = min + 'px';
    return false;
  };
  SB.fitAll = function (root) {
    if (typeof document === 'undefined') return;
    (root || document).querySelectorAll('[data-fit]').forEach(el => SB.fitText(el));
  };
})(globalThis.SB = globalThis.SB || {});
if (typeof module !== 'undefined') module.exports = globalThis.SB;
