/* The core() body below is filled in by tools/music-build.mjs with the bundled music engine (src/music/music-src.js + @audiorective).
   SB.musicEngine.clip(id) -> Promise<{ id, L, R (Int16Array planar), frames, sr, loopStart, loopEnd, bpm, ms, ... }>
   The heavy JS (song build: guitar strings, synth notes, drums; stitching; loudness + limiter) runs in a blob Worker
   made from this same code, so the game's main thread only schedules Web Audio nodes (with yields) while the
   OfflineAudioContexts render on the browser's audio threads. Without Workers it all runs on the main thread. */
(function (SB) {
  'use strict';
  const G = globalThis;
  function core() {
__CORE__
  }
  function workerMain() {
    const M = self.SBMusic;
    self.onmessage = function (ev) {
      const q = ev.data || {};
      try {
        if (q.cmd === 'build') { const r = M.build(q.id); self.postMessage({ rid: q.rid, ok: true, S: r.S }, r.transfer); }
        else if (q.cmd === 'finish') { const r = M.stitchFinish(q.parts, q.meta); self.postMessage({ rid: q.rid, ok: true, r }, r.L ? [r.L.buffer, r.R.buffer] : []); }
        else self.postMessage({ rid: q.rid, ok: true });
      } catch (e) { self.postMessage({ rid: q.rid, ok: false, err: String(e && e.message || e) }); }
    };
  }
  core(); // defines G.SBMusic on the main thread (needs no audio device until a clip is rendered)
  const M = G.SBMusic;

  let W = null, wDead = !(typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && G.URL && URL.createObjectURL);
  let rid = 0; const waits = {};
  function worker() {
    if (W || wDead) return W;
    try {
      const url = URL.createObjectURL(new Blob(['(' + core.toString() + ')();\n(' + workerMain.toString() + ')();'], { type: 'text/javascript' }));
      W = new Worker(url);
      W.onmessage = ev => { const d = ev.data, w = waits[d.rid]; if (!w) return; delete waits[d.rid]; if (d.ok) w.res(d); else w.rej(new Error(d.err)); };
      W.onerror = e => { try { e.preventDefault(); } catch (x) { /* ignore */ } killWorker('worker error: ' + (e && e.message || 'unknown')); };
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 30000);
    } catch (e) { wDead = true; W = null; stats.worker = 'unavailable: ' + (e && e.message || e); }
    return W;
  }
  function killWorker(why) {
    stats.worker = why; wDead = true;
    try { W && W.terminate(); } catch (e) { /* ignore */ }
    W = null;
    for (const k in waits) { waits[k].rej(new Error(why)); delete waits[k]; }
  }
  function ask(msg, transfer, timeoutMs) {
    const w = worker(); if (!w) return Promise.reject(new Error('no worker'));
    return new Promise((res, rej) => {
      const id = ++rid; waits[id] = { res, rej };
      if (timeoutMs) setTimeout(() => { if (waits[id]) killWorker('worker timeout'); }, timeoutMs);
      msg.rid = id;
      try { w.postMessage(msg, transfer || []); } catch (e) { delete waits[id]; rej(e); }
    });
  }
  const stats = { worker: 'not started', clips: {} };
  const transferOf = parts => { const t = []; parts.forEach(p => p.ch.forEach(c => t.push(c.buffer))); return t; };

  async function clip(id, opts) {
    const info = M.list.find(x => x.id === id); if (!info) throw new Error('music: unknown clip ' + id);
    const t0 = Date.now(), st = { id, mode: 'worker', sequential: !!(opts && opts.sequential) };
    let S = null;
    if (!wDead) {
      try { const d = await ask({ cmd: 'build', id }, null, 60000); S = d.S; if (stats.worker === 'not started') stats.worker = 'ok'; }
      catch (e) { st.workerFail = String(e && e.message || e); }
    }
    if (!S) { st.mode = 'main'; S = M.build(id).S; }
    st.buildMs = S.buildMs; st.builtAt = Date.now() - t0;
    if (opts && opts.abort && opts.abort()) throw new Error('aborted'); // an idle render gave way to a clip that is needed now
    const meta = M.meta(id, S);
    let parts = await M.renderParts(S, opts);
    S = null;
    st.renderedAt = Date.now() - t0;
    let r = null;
    if (st.mode === 'worker' && !wDead) {
      try { const t = transferOf(parts); const d = await ask({ cmd: 'finish', parts, meta }, t, 60000); r = d.r; }
      catch (e) { st.workerFail = String(e && e.message || e); }
    }
    if (!r) {
      if (parts.length && parts[0].ch[0].byteLength === 0) return clip(id, opts); // transferred, then the worker died: once more, all on the main thread
      st.mode = st.mode === 'worker' ? 'mixed' : st.mode; r = M.stitchFinish(parts, meta);
    }
    parts = null;
    st.ms = Date.now() - t0; st.finishMs = r.finishMs; st.seconds = +(r.frames / r.sr).toFixed(2);
    stats.clips[id] = st;
    return { id, L: r.L, R: r.R, frames: r.frames, sr: r.sr, loopStart: r.loopStart, loopEnd: r.loopEnd, bpm: info.bpm, title: info.title, ms: st.ms, mode: st.mode };
  }

  SB.musicEngine = {
    list: M.list.map(x => ({ id: x.id, title: x.title, style: x.style, bpm: x.bpm, loop: x.loop.slice() })),
    clip,
    get available() { return !!(G.OfflineAudioContext || G.webkitOfflineAudioContext); },
    stats
  };
})(globalThis.SB = globalThis.SB || {});
