// Sky/weather explainer screenshots (v0.2.0): Home's "Today's sky effects", the expedition-start sky brief,
// the fight's sky line and sheet, card badges, card detail, and the result line. Checks overflow on each.
// Usage: node /mnt/project-files/skybind/src/tools/sx-shots.mjs [width height] [weather] [YYYY-MM-DD]
import { launch, openPage, overflowCheck, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
import fs from 'fs';
const SHOTS = '/mnt/project-files/skybind/src/tools/sx-shots/';
fs.mkdirSync(SHOTS, { recursive: true });
const sizes = process.argv[2] && /^\d+$/.test(process.argv[2]) ? [[+process.argv[2], +process.argv[3]]] : [[360, 640], [412, 915]];
const WX = process.argv.find(a => /^(mild|clear|clouds|rain|storm|snow|fog|wind|heat)$/.test(a)) || 'rain';
const DAY = process.argv.find(a => /^\d{4}-\d{2}-\d{2}$/.test(a)) || null;
const out = [];
const b = await launch();
for (const [W, H] of sizes) {
  const tag = W + 'x' + H + '-' + WX + (DAY ? '-' + DAY : '');
  const res = { size: tag, overflow: [], errors: [], notes: [] };
  const { page, errors } = await openPage(b, W, H, { beforeLoad: () => { if (!sessionStorage.getItem('sxinit')) { localStorage.clear(); sessionStorage.setItem('sxinit', '1'); } } });
  await page.evaluate(() => SB.ui.debug.speed(4));
  const shot = async (name) => {
    await sleep(350); await page.evaluate(() => SB.fitAll()); await sleep(80);
    const off = await overflowCheck(page);
    if (off.length) res.overflow.push({ screen: name, off });
    await page.screenshot({ path: SHOTS + tag + '-' + name + '.png' });
  };
  const screen = () => page.evaluate(() => SB.ui.debug.screen());
  const click = async (sel) => { const el = await page.$(sel); if (!el) throw new Error('missing ' + sel + ' on ' + await screen()); await el.click(); await sleep(150); };
  const idle = async () => { await page.waitForFunction(() => { const c = SB.ui.debug.battle(); return !c || !c.busy || c.ended || (c.s && c.s.over); }, { timeout: 60000 }); await sleep(200); };
  try {
    // a fresh player past the tutorial, today's weather set by hand, optional test date
    await page.evaluate((wx, day) => {
      const st = SB.meta.state; st.tutorialDone = true; st.seenTips = Object.assign({}, st.seenTips);
      if (day) { const t = st.settings.test; const [y, m, d] = day.split('-').map(Number); const now = new Date(); t.offsetDays = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5); SB.sky.setTest(t); }
      SB.meta.save(); SB.weather.set(SB.meta.today(), wx); SB.ui.go('home');
    }, WX, DAY);
    await sleep(500);
    // Home: scroll the sky effects panel into view
    await page.evaluate(() => { const p = document.querySelector('[data-id=sky-effects]'); const s = document.querySelector('.home-scroll'); s.scrollTop = p.offsetTop - 8; });
    await shot('01-home-sky-effects');
    await page.evaluate(() => { const p = document.querySelector('[data-id=sky-effects]'); const s = document.querySelector('.home-scroll'); s.scrollTop = p.offsetTop + p.offsetHeight - s.clientHeight + 8; });
    await shot('02-home-sky-effects-end');
    res.notes.push('home rows: ' + await page.evaluate(() => Array.from(document.querySelectorAll('[data-id=sky-effects] .skx-row')).map(r => r.textContent).join(' | ')));
    // the daily expedition: the sky brief first
    await click('[data-id=daily]');
    if (await screen() !== 'skybrief') res.errors.push('daily did not open the sky brief: ' + await screen());
    await shot('03-skybrief');
    await page.evaluate(() => { const s = document.querySelector('.skybrief .odds-scroll'); s.scrollTop = s.scrollHeight; });
    await shot('04-skybrief-end');
    await click('[data-id=skybrief-go]');
    await shot('05-map');
    await click('[data-id=map-sky]');
    res.notes.push('map Sky button -> ' + await screen());
    await click('[data-id=skybrief-go]');
    await page.evaluate(() => SB.ui.debug.pick('wild'));
    await sleep(400); await idle();
    const st = await page.evaluate(() => { const c = SB.ui.debug.battle(); return { sky: !!c.s.sky, weather: c.s.weather, gentle: c.s.fx.gentle, banners: c.s.banners, hand: c.s.p.hand.map(h => h.cardId + ':' + h.cost), badges: Array.from(document.querySelectorAll('.hb-cards .skx-badge')).map(x => x.textContent + ' (' + x.title + ')') }; });
    res.notes.push('fight 1: ' + JSON.stringify(st));
    if (!st.sky || !st.weather || !st.banners.length) res.errors.push('sky/weather off in fight 1');
    // dismiss onboarding tips so the shots show the bars
    await page.evaluate(() => { const t = document.querySelector('.bt-tip'); if (t) t.classList.add('hidden'); });
    await shot('06-fight-start');
    await click('[data-id=sky-strip]');
    await shot('07-fight-sky-sheet');
    res.notes.push('sheet: ' + await page.evaluate(() => Array.from(document.querySelectorAll('.skx-sheet .skx-row')).map(r => r.textContent).join(' | ')));
    await page.evaluate(() => { const l = document.querySelector('.skx-list'); if (l) l.scrollTop = l.scrollHeight; });
    await shot('08-fight-sky-sheet-end');
    await click('[data-id=sky-close]');
    // long-press a boosted card if there is one
    const sel = await page.evaluate(() => { const b = document.querySelector('.hb-cards .skx-badge'); const c = b ? b.closest('.card') : document.querySelector('.hb-cards .card[data-uid]'); return c ? '.hb-cards .card[data-uid="' + c.dataset.uid + '"]' : null; });
    if (sel) {
      const el = await page.$(sel); const bx = await el.boundingBox();
      await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await page.mouse.down(); await sleep(650); await page.mouse.up(); await sleep(200);
      await shot('09-card-detail');
      res.notes.push('detail: ' + await page.evaluate(() => (document.querySelector('.hb-detail .dt-text') || {}).textContent));
      const close = await page.$('.hb-detail .detail .btn'); if (close) { await close.click(); await sleep(150); }
    }
    // play the fight out with the bot
    for (let i = 0; i < 12; i++) {
      await idle();
      const done = await page.evaluate(() => { const c = SB.ui.debug.battle(); return !!(c.s.over || document.querySelector('[data-id=continue],[data-id=sw-no]')); });
      if (done) break;
      if (i === 1) await shot('10-fight-lanes');
      await page.evaluate(() => { const c = SB.ui.debug.battle(); const L = (c.legal && c.legal.bind) || []; if (L.length && c.s.binds > 0 && c.s.starlight >= 1) SB.ui.debug.bind(L[0]); else SB.ui.debug.autoTurn(); });
      await sleep(300);
    }
    await idle(); await sleep(600);
    if (await page.$('[data-id=sw-no]')) await click('[data-id=sw-no]');
    await shot('11-fight-end');
    res.notes.push('end: ' + await page.evaluate(() => (document.querySelector('.hb-panel') || {}).textContent));
  } catch (e) { res.errors.push('run: ' + e.message); try { await page.screenshot({ path: SHOTS + tag + '-zz-error.png' }); } catch (x) { /* none */ } }
  res.errors.push(...errors);
  res.warnings = await page.evaluate(() => SB.ui.debug.warnings.slice()).catch(() => []);
  out.push(res);
  await page.close();
}
await b.close();
console.log(JSON.stringify(out, null, 1));
