// Text-fit states the flow test does not reach: every card's detail line (long texts like Twinwisp's "Resound"),
// every onboarding tip, and every card drawn at every size (hand, lane, board, detail) with sky marks and a loaner.
// Each state is checked with textClipCheck (clipped, hidden, unreachable or overlapping text).
// Usage: node tools/t-text.mjs [width height] [zoom=1.3] [dpr=2.625] [fontDelay=2000] [textScale=1.3]
// Exits 1 when any text is cut. Prints a JSON report.
import { launch, openPage, textClipCheck, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const argv = process.argv.slice(2), kv = {};
for (const a of argv) { const m = /^(\w+)=(.*)$/.exec(a); if (m) kv[m[1]] = m[2]; }
const nums = argv.filter(a => /^\d+$/.test(a)).map(Number);
const [W, H] = nums.length >= 2 ? nums : [360, 640];
const cfg = { zoom: +(kv.zoom || 1), dpr: +(kv.dpr || 2), fontDelay: +(kv.fontDelay || 0), textScale: +(kv.textScale || 0) };
const b = await launch(cfg.textScale ? { args: ['--blink-settings=textAutosizingEnabled=true,accessibilityFontScaleFactor=' + cfg.textScale] } : {});
const { page, errors } = await openPage(b, W, H, { zoom: cfg.zoom, dpr: cfg.dpr, fontDelay: cfg.fontDelay, beforeLoad: () => localStorage.clear() });
const res = { size: W + 'x' + H, cfg, states: 0, clips: [] };
const check = async (name) => { res.states++; const c = await textClipCheck(page); if (c.length) res.clips.push({ state: name, clips: c }); };
try {
  if (cfg.fontDelay) await sleep(cfg.fontDelay + 800);
  await page.evaluate(() => SB.ui.debug.speed(3));
  await page.click('[data-id=start]'); await sleep(300);
  await page.click('[data-id=tut-go]'); await sleep(1200);
  const ids = await page.evaluate(() => Object.keys(SB.cards.ALL));
  for (const id of ids) {
    for (const extra of [{}, { loaner: true }]) {
      await page.evaluate((id, extra) => SB.ui.debug.detail(id, extra), id, extra);
      await sleep(60);
      await check('detail-' + id + (extra.loaner ? '-loaner' : ''));
    }
  }
  await page.evaluate(() => SB.ui.debug.closeDetail());
  const tips = await page.evaluate(() => SB.ui.debug.tips());
  for (const [i, t] of tips.entries()) { await page.evaluate((t) => SB.ui.debug.tip(t), t); await sleep(60); await check('tip-' + i + ' ' + t.slice(0, 24)); }
  // the finisher cut-in banner (both bands) for every heroine with a move, checked mid-animation
  for (const hero of ['vivi', 'mizore', 'nyx', 'tomoe']) for (const side of ['p', 'e']) {
    // freeze the banner at 40% of its run (name fully on screen), check, then let it finish
    await page.evaluate((hero, side) => { SB.speed = 1; SB.ui.debug.cutIn(hero, side); document.querySelectorAll('.sb-cutin').forEach(o => o.getAnimations({ subtree: true }).forEach(a => { const d = a.effect.getTiming().duration; a.pause(); a.currentTime = d * 0.4; })); }, hero, side);
    await sleep(120); await check('cutin-' + hero + '-' + side);
    await page.evaluate(() => document.querySelectorAll('.sb-cutin').forEach(o => o.getAnimations({ subtree: true }).forEach(a => a.finish())));
    await sleep(700);
  }
  await page.evaluate(() => SB.ui.debug.speed(3));
  // the versus intro for each foe (rival, champion, a friend's deck)
  for (const [foe, mode, friend] of [['nyx', 'rival'], ['tomoe', 'boss'], ['mizore', 'friend', true], ['tomoe', 'friend', true]]) {
    await page.evaluate((foe, mode, friend) => { SB.speed = 1; SB.ui.debug.vs(foe, mode, friend); }, foe, mode, friend);
    await sleep(700); await check('vs-' + foe + '-' + mode);
    await page.evaluate(() => { const v = document.querySelector('.vs-intro'); if (v) v.click(); });
    await sleep(400);
  }
  await page.evaluate(() => SB.ui.debug.speed(3));
  // every card at every size, in a test tray on the stage (the stage's own fonts and scale)
  for (const size of ['hand', 'lane', 'board', 'detail']) {
    await page.evaluate((ids, size) => {
      let tray = document.getElementById('t-tray');
      if (!tray) { tray = document.createElement('div'); tray.id = 't-tray'; tray.style.cssText = 'position:absolute;inset:0;z-index:999;background:#0B0F2E;overflow-y:auto;display:flex;flex-wrap:wrap;gap:12px;padding:12px;align-content:flex-start'; SB.ui.stage.appendChild(tray); }
      tray.innerHTML = '';
      for (const id of ids) for (const opts of [{}, { loaner: true, starTrue: true, seasonTrue: true }]) {
        const el = SB.art.card(Object.assign({ cardId: id, uid: 't:' + id }, opts), size, opts);
        el.style.position = 'relative'; el.style.flex = '0 0 auto';
        tray.appendChild(el);
      }
    }, ids, size);
    await sleep(250);
    // scroll through the tray so every card is checked inside the viewport
    const pages = await page.evaluate(() => { const t = document.getElementById('t-tray'); return Math.ceil(t.scrollHeight / t.clientHeight); });
    for (let p = 0; p < pages; p++) {
      await page.evaluate((p) => { const t = document.getElementById('t-tray'); t.scrollTop = p * t.clientHeight; }, p);
      await sleep(80);
      await check('cards-' + size + '-' + p);
    }
  }
} catch (e) { res.failed = e.message; }
res.errors = errors.filter(e => !/ERR_FAILED/.test(e));
await b.close();
console.log(JSON.stringify(res, null, 1));
const n = res.clips.reduce((a, s) => a + s.clips.length, 0);
console.error('t-text ' + res.size + ' ' + JSON.stringify(cfg) + ': ' + res.states + ' states, ' + n + ' text clips' + (res.failed ? ', FAILED ' + res.failed : ''));
if (n || res.failed) process.exitCode = 1;
