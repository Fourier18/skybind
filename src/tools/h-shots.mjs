// Agent H (heroines + visual style) screenshots: title, tutorial intro, home, map, wild fight, rival intro, rival fight,
// boss intro, win panel, results, Observatory board, deck. Usage: node tools/h-shots.mjs [width height]
import { launch, openPage, overflowCheck, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
import fs from 'fs';
const SHOTS = '/mnt/project-files/skybind/src/tools/h-shots/';
fs.mkdirSync(SHOTS, { recursive: true });
const sizes = process.argv[2] ? [[+process.argv[2], +process.argv[3]]] : [[360, 640], [412, 915]];
const b = await launch();
const out = [];
for (const [W, H] of sizes) {
  const tag = W + 'x' + H;
  const { page, errors } = await openPage(b, W, H, { beforeLoad: () => { if (!sessionStorage.getItem('hinit')) { localStorage.clear(); sessionStorage.setItem('hinit', '1'); } } });
  const res = { size: tag, overflow: [], notes: [] };
  const shot = async (name, wait = 400) => {
    await sleep(wait);
    await page.evaluate(() => SB.fitAll());
    await sleep(120);
    const off = await overflowCheck(page);
    if (off.length) res.overflow.push({ screen: name, off });
    await page.screenshot({ path: SHOTS + tag + '-' + name + '.png' });
  };
  const ev = (f, ...a) => page.evaluate(f, ...a);
  const idle = async (ms = 30000) => { await page.waitForFunction(() => { const c = SB.ui.debug.battle(); return !c || !c.busy || c.ended || (c.s && c.s.over); }, { timeout: ms }); await sleep(150); };
  await shot('01-title', 700);
  await page.click('[data-id=start], #start, .btn.primary.big').catch(() => {});
  await shot('02-tutorial', 500);
  await ev(() => { SB.meta.state.tutorialDone = true; SB.meta.state.leader = 'vivi'; SB.meta.save(); SB.ui.go('home'); });
  await shot('03-home', 700);
  await ev(() => { const s = document.querySelector('.home-scroll'); if (s) s.scrollTop = 260; });
  await shot('04-home-scrolled', 300);
  await ev(() => SB.ui.debug.startExpedition(true));
  await shot('05-map', 600);
  await ev(() => SB.ui.debug.pick('wild'));
  await idle();
  await shot('06-wild', 300);
  // rival and boss: build their fights straight from the current expedition's map
  for (const type of ['rival', 'boss']) {
    const ok = await ev((type) => {
      const exp = SB.meta.state.current; let node = null;
      for (const row of exp.steps) for (const n of row) if (n.type === type) node = n;
      if (!node) return false;
      const cfg = SB.expedition.battleConfig(exp, node, { leader: SB.meta.state.leader, deck: SB.meta.deckInstances() });
      SB.ui.go('battle', { exp, node, cfg });
      return true;
    }, type);
    if (!ok) { res.notes.push('no ' + type + ' node'); continue; }
    await shot('07-' + type + '-intro', 900);
    await idle();
    await shot('08-' + type + '-fight', 400);
    if (type === 'rival') {
      await ev(() => SB.ui.debug.speed(3));
      for (let i = 0; i < 14; i++) {
        await idle();
        const over = await ev(() => { const c = SB.ui.debug.battle(); return !c || (c.s && c.s.over) || !!document.querySelector('[data-id=continue],[data-id=sw-no]'); });
        if (over) break;
        await ev(() => SB.ui.debug.autoTurn());
      }
      await idle();
      await shot('09-rival-end', 1200);
      await ev(() => SB.ui.debug.speed(1));
    }
  }
  await ev(() => { const e = SB.meta.state.current; if (e) { e.done = true; e.result = 'complete'; } SB.ui.go('results'); });
  await shot('10-results', 500);
  await ev(() => SB.ui.go('observatory'));
  await shot('11-board', 600);
  await ev(() => SB.ui.go('deck'));
  await shot('12-deck', 600);
  res.errors = errors.filter(e => !/ERR_FAILED/.test(e));
  res.warnings = await ev(() => SB.ui.warnings.slice());
  out.push(res);
  await page.close();
}
await b.close();
console.log(JSON.stringify(out, null, 1));
