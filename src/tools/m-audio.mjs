// Music test (v0.2.0 music): screen -> clip map, lazy render order, crossfades, loop seams, mute, sfx, long tasks.
// Usage (from src/, after node tools/build.js): node tools/m-audio.mjs [cpuThrottle=4]
import { launch, openPage, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const THR = +(process.argv[2] || 4);
const b = await launch();
const { page, errors } = await openPage(b, 360, 640, {
  beforeLoad: () => {
    localStorage.clear();
    window.__LT = [];
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__LT.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ entryTypes: ['longtask'] }); } catch (e) { /* none */ }
  }
});
const cdp = await page.target().createCDPSession();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: THR });
const out = { throttle: THR, steps: [], fails: [] };
const st = () => page.evaluate(() => SB.audio.state());
const now = () => page.evaluate(() => performance.now());
const lt = (from) => page.evaluate(f => window.__LT.filter(x => x[0] >= f), from);
const check = (ok, msg) => { if (!ok) out.fails.push(msg); };
async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const s = await st(); if (fn(s)) return { s, wall: Date.now() - t0 }; await sleep(100); }
  out.fails.push('timeout: ' + label); return { s: await st(), wall: Date.now() - t0 };
}
// tap the music bus with an analyser (test only) to see whether sound flows
async function rms(ms = 300) {
  return page.evaluate(async ms => {
    const E = SB.audio._test.E, c = E.ctx;
    if (!window.__AN) { window.__AN = c.createAnalyser(); window.__AN.fftSize = 2048; E.nodes.musicG.connect(window.__AN); }
    const a = new Float32Array(2048); let s = 0, n = 0; const t0 = performance.now();
    while (performance.now() - t0 < ms) { window.__AN.getFloatTimeDomainData(a); for (const v of a) { s += v * v; n++; } await new Promise(r => setTimeout(r, 40)); }
    return +(Math.sqrt(s / Math.max(1, n))).toFixed(4);
  }, ms);
}
const step = (name, o) => { out.steps.push(Object.assign({ step: name }, o)); console.log(name, JSON.stringify(o)); };

// 1. first launch: Start -> tutorial (the opening) wants jpop; first clip renders after the tap
let t = await now();
await page.click('[data-id="start"]'); await sleep(50);
let s = await st();
step('tap Start', { screen: await page.evaluate(() => SB.ui.cur.screen), want: s.want, playing: s.playing });
check(s.want === 'jpop', 'tutorial should want jpop, got ' + s.want);
let w = await waitFor(x => x.playing === 'jpop', 90000, 'jpop plays');
step('jpop playing', { wallMs: w.wall, clips: w.s.clips, longTasks: await lt(t), rms: await rms() });

// 2. tutorial fight -> metal; while it renders, jpop keeps playing
t = await now();
await page.click('[data-id="tut-go"]'); await sleep(100);
s = await st();
step('tutorial fight', { screen: await page.evaluate(() => SB.ui.cur.screen), mode: await page.evaluate(() => SB.ui.battle && SB.ui.battle.mode), want: s.want, playing: s.playing, queue: s.queue, busy: s.busy });
check(s.want === 'metal', 'fight should want metal, got ' + s.want);
check(s.playing === 'jpop' || s.playing === 'metal', 'previous clip should keep playing while metal renders, got ' + s.playing);
// play turns during the render, the way a player would
const turns = [];
const tTurn = Date.now();
while (Date.now() - tTurn < 40000) {
  const ss = await st(); if (ss.playing === 'metal') break;
  const a = Date.now(); await page.evaluate(() => SB.ui.debug.autoTurn()); turns.push(Date.now() - a); await sleep(400);
}
w = await waitFor(x => x.playing === 'metal', 90000, 'metal plays');
const ltFight = await lt(t);
step('metal playing', { wallMs: w.wall, switches: w.s.switches.slice(-1), longTasksDuringFightRender: ltFight, worst: Math.max(0, ...ltFight.map(x => x[1])), autoTurnCalls: turns.length, rms: await rms() });
check(w.s.switches.slice(-1)[0].xfade === 0.6, 'jpop -> metal should crossfade 0.6 s');

// 3. dawn + clock layers on the battle clip
await page.evaluate(() => { SB.audio.setDawn(true); SB.audio.setClockWarn(true); });
w = await waitFor(x => x.layers.indexOf('dawn') >= 0 && x.layers.indexOf('clock') >= 0, 60000, 'layers');
step('layers', { layers: w.s.layers, rendered: w.s.rendered, wallMs: w.wall });
await page.evaluate(() => { SB.audio.setDawn(false); SB.audio.setClockWarn(false); });

// 4. victory sting: a won fight switches to jpop
await page.evaluate(() => SB.audio.sfx('win'));
s = await st(); step('win in battle', { want: s.want }); check(s.want === 'jpop', 'win should want jpop');
await waitFor(x => x.playing === 'jpop', 20000, 'jpop after win');

// 5. home -> pop (renders now unless prefetched), then idle prefetch of the rest on a non-fight screen
t = await now();
await page.evaluate(() => { SB.ui.go('home'); });
s = await st(); step('home', { want: s.want, playing: s.playing }); check(s.want === 'pop', 'home should want pop');
w = await waitFor(x => x.playing === 'pop', 90000, 'pop plays');
step('pop playing', { wallMs: w.wall });
w = await waitFor(x => x.clips.length === 4, 120000, 'all four clips rendered in idle time');
step('idle prefetch', { clips: w.s.clips.map(c => c.id), queue: w.s.queue, busy: w.s.busyKey, wall: w.wall });
const ltIdle = await lt(t);
step('all clips', { clips: w.s.clips, memoryMB: w.s.memoryMB, longTasksIdle: ltIdle, worst: Math.max(0, ...ltIdle.map(x => x[1])) });

// 6. screen map: map, observatory -> pop; boss -> jmetal; rival -> metal
const map = await page.evaluate(() => {
  const k = SB.audio._test.keyFor, r = {};
  r.home = k('home'); r.map = k('map'); r.observatory = k('observatory'); r.battleWild = k('battle', { mode: 'wild' });
  r.battleRival = k('battle', { mode: 'rival' }); r.battleBoss = k('battle', { mode: 'boss' }); r.victory = k('victory'); r.none = k('nothing');
  return r;
});
step('keyFor', map);
check(map.battleBoss === 'jmetal' && map.battleRival === 'metal' && map.map === 'pop' && map.victory === 'jpop', 'keyFor map wrong');
// a real boss fight through the UI
t = await now();
const boss = await page.evaluate(() => {
  const deck = SB.meta.deckInstances();
  const cfg = { mode: 'boss', seed: 42, sky: null, weather: null, turnLimit: 8, player: { leader: 'vivi', hp: 20, deck, finisher: 0 },
    foe: { leader: 'tomoe', hp: 20, deck: deck.map(i => i.cardId), level: 'boss' }, binds: 0 };
  SB.ui.go('battle', { cfg, friend: { code: 'test', leader: 'tomoe' } });
  return { screen: SB.ui.cur.screen, mode: SB.ui.battle && SB.ui.battle.mode, want: SB.audio.state().want };
});
step('boss fight', boss);
check(boss.want === 'jmetal', 'boss should want jmetal, got ' + boss.want);
w = await waitFor(x => x.playing === 'jmetal', 20000, 'jmetal plays');
step('jmetal playing', { wallMs: w.wall, switch: w.s.switches.slice(-1), longTasks: await lt(t) });

// 7. mute and unmute; sfx still voice while music is muted
await page.evaluate(() => SB.audio.setVolume({ music: 0 })); await sleep(500);
const muted = await rms(); const g0 = (await st()).musicGain;
const v0 = (await st()).voices; await page.evaluate(() => SB.audio.sfx('catch')); const v1 = (await st()).voices;
await page.evaluate(() => SB.audio.setVolume({ music: 0.7 })); await sleep(600);
const unmuted = await rms();
step('mute', { mutedRms: muted, musicGain: g0, unmutedRms: unmuted, sfxVoicesBefore: v0, sfxVoicesAfter: v1 });
check(muted < 0.002 && unmuted > 0.02, 'mute should silence the music bus');
check(v1 > v0, 'sfx should still play');

// 8. loop seams: the jump from loopEnd back to loopStart should be no bigger than an ordinary sample step
const seams = await page.evaluate(() => {
  const E = SB.audio._test.E, r = {};
  for (const id in E.pcm) {
    const c = E.pcm[id], sc = c.buffer ? 1 : 32767;
    const L = c.buffer ? c.buffer.getChannelData(0) : c.L, R = c.buffer ? c.buffer.getChannelData(1) : c.R;
    const l0 = Math.round(c.loopStart * c.sr), l1 = Math.round(c.loopEnd * c.sr);
    const jump = Math.max(Math.abs(L[l1 - 1] - L[l0]), Math.abs(R[l1 - 1] - R[l0])) / sc;
    let s = 0, n = 0; for (let i = l0; i < l0 + c.sr; i++) { s += Math.abs(L[i + 1] - L[i]) / sc; n++; }
    let mx = 0; for (let i = l0; i < l0 + c.sr; i++) mx = Math.max(mx, Math.abs(L[i + 1] - L[i]) / sc);
    r[id] = { loop: [c.loopStart.toFixed(3), c.loopEnd.toFixed(3)], seamJump: +jump.toFixed(4), meanStep: +(s / n).toFixed(4), maxStep: +mx.toFixed(4) };
  }
  return r;
});
step('seams', seams);
for (const id in seams) check(seams[id].seamJump <= seams[id].maxStep, id + ' seam jump larger than any normal step');

// 9. silence on 'none' and back
s = await st();
step('final', { errors: s.errors, memoryMB: s.memoryMB, pageErrors: errors });
check(!errors.length, 'page errors: ' + errors.join(' | '));
check(!s.errors.length, 'audio errors: ' + s.errors.join(' | '));
console.log(out.fails.length ? 'FAILS:\n' + out.fails.join('\n') : 'ALL OK');
await b.close();
process.exit(out.fails.length ? 1 : 0);
