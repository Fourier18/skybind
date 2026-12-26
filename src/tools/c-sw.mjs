// Agent C: Second Wind offer path (forces an offer, since a natural one is rare) and the in-band panel.
import { launch, openPage, overflowCheck, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const b = await launch();
const { page, errors } = await openPage(b, 360, 640, { beforeLoad: () => localStorage.clear() });
const out = {};
await page.evaluate(() => { SB.ui.debug.speed(4); SB.meta.state.tutorialDone = true; SB.meta.state.skyglass = 1000; SB.meta.save(); SB.ui.go('home'); });
await page.click('[data-id=daily]'); await sleep(300);
// walk to the first rival or wild node
await page.evaluate(() => SB.ui.debug.pick('rival')); await sleep(400);
await page.waitForFunction(() => { const c = SB.ui.debug.battle(); return c && !c.busy; }, { timeout: 20000 });
await page.evaluate(() => { SB.ai.secondWind = () => ({ winRate: 0.55, offer: true }); });
for (let i = 0; i < 12; i++) {
  const st = await page.evaluate(() => { const c = SB.ui.debug.battle(); return { over: c.s.over, panel: !!document.querySelector('[data-id=sw-yes],[data-id=continue]') }; });
  if (st.panel) break;
  await page.evaluate(() => { const c = SB.ui.debug.battle(); if (!c.busy && !c.s.over) { c.s.p.hp = 1; SB.ui.debug.clash(); } });
  await sleep(300);
  await page.waitForFunction(() => { const c = SB.ui.debug.battle(); return !c.busy || c.s.over; }, { timeout: 20000 });
}
await sleep(600);
out.offered = await page.$('[data-id=sw-yes]').then(x => !!x);
await page.screenshot({ path: '/mnt/project-files/skybind/src/tools/c-shots/360x640-27-second-wind.png' });
out.overflow = await overflowCheck(page);
if (out.offered) {
  await page.click('[data-id=sw-yes]'); await sleep(300);
  await page.waitForFunction(() => { const c = SB.ui.debug.battle(); return !c.busy; }, { timeout: 20000 });
  out.after = await page.evaluate(() => { const c = SB.ui.debug.battle(); return { over: c.s.over, hp: c.s.p.hp, hand: c.s.p.hand.length, skyglass: SB.meta.state.skyglass, secondWinds: SB.meta.state.current.secondWinds }; });
  await page.screenshot({ path: '/mnt/project-files/skybind/src/tools/c-shots/360x640-28-after-second-wind.png' });
}
out.errors = errors; out.warnings = await page.evaluate(() => SB.ui.warnings);
console.log(JSON.stringify(out, null, 1));
await b.close();
