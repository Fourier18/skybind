/* Skybind main (agent C): boot. Loads the save, applies settings, starts effects and the first screen. */
(function (SB) {
  'use strict';
  function safe(where, fn) { try { return fn(); } catch (e) { try { console.warn('[main] ' + where + ': ' + (e && e.message || e)); } catch (x) { /* none */ } return null; } }
  function boot() {
    if (SB._booted) return; SB._booted = true;
    const st = SB.meta.load();
    safe('sky.setTest', () => SB.sky.setTest(st.settings.test));
    SB.speed = st.settings.speed === 2 ? 2 : 1;
    safe('audio.setVolume', () => SB.audio.setVolume({ music: st.settings.music, sfx: st.settings.sfx }));
    const reduce = st.settings.reducedMotion || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    document.body.classList.toggle('rm', !!st.settings.reducedMotion);
    void reduce;
    safe('fx.init', () => SB.fx.init(document.getElementById('sky-bg'), document.getElementById('fx-fg')));
    safe('log.init', () => SB.log.init());
    // Live weather (only when the player has set a place; refreshes when older than 3 hours).
    safe('weather.refresh', () => { const p = SB.weather.refresh && SB.weather.refresh(); if (p && p.catch) p.catch(() => {}); });
    // Audio starts at boot (the browser keeps it paused until the first tap), so the title clip is ready the moment
    // sound is allowed, and plays at once on a page the browser lets play sound straight away.
    safe('audio.init', () => SB.audio.init());
    SB.ui.start();
    SB.bus.emit('booted', {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(globalThis.SB = globalThis.SB || {});
