// Agent C full-run test: first launch -> tutorial catch -> home -> daily expedition (wild fight with a Bind,
// a rival fight to the end, ...) -> results -> Observatory merge -> deck swap -> settings. Both phone sizes.
// Usage: node /mnt/project-files/skybind/src/tools/c-run.mjs [width height]
import { launch, openPage, overflowCheck, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const SHOTS = '/mnt/project-files/skybind/src/tools/c-shots/';
const sizes = process.argv[2] ? [[+process.argv[2], +process.argv[3]]] : [[360, 640], [412, 915]];
const report = [];
const b = await launch();
for (const [W, H] of sizes) {
  const tag = W + 'x' + H;
  const res = { size: tag, screens: [], overflow: [], errors: [], warnings: [], notes: [] };
  const { page, errors } = await openPage(b, W, H, { beforeLoad: () => { if (!sessionStorage.getItem('sbinit')) { localStorage.clear(); sessionStorage.setItem('sbinit', '1'); } } });
  await page.evaluate(() => SB.ui.debug.speed(3));
  const shot = async (name, opts = {}) => {
    await sleep(opts.wait || 350);
    await page.evaluate(() => SB.fitAll());
    await sleep(80);
    const off = await overflowCheck(page);
    if (off.length) res.overflow.push({ screen: name, off });
    await page.screenshot({ path: SHOTS + tag + '-' + name + '.png' });
    res.screens.push(name);
  };
  const screen = () => page.evaluate(() => SB.ui.debug.screen());
  const click = async (sel) => { const el = await page.$(sel); if (!el) throw new Error('missing ' + sel + ' on ' + await screen()); await el.click(); await sleep(120); };
  const idle = async (ms = 30000) => { await page.waitForFunction(() => { const c = SB.ui.debug.battle(); return !c || !c.busy || c.ended || (c.s && c.s.over); }, { timeout: ms }); await sleep(150); };
  const has = (sel) => page.$(sel).then(x => !!x);

  const longPress = async (sel) => { const el = await page.$(sel); const bx = await el.boundingBox(); await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await page.mouse.down(); await sleep(650); await page.mouse.up(); await sleep(150); };
  const extras = { detail: false, unqueue: false, hold: false, finisher: false };
  async function playBattle(n) {
    await idle();
    const mode = await page.evaluate(() => SB.ui.debug.state().mode);
    await shot('10-battle-' + n + '-' + mode + '-start');
    if (!extras.detail) {
      await longPress('.hb-cards .card[data-uid]');
      const open = await has('.hb-detail:not(.hidden) .detail');
      await shot('10b-card-detail', { wait: 150 });
      if (open) { await click('.hb-detail .detail .btn'); extras.detail = true; } else res.notes.push('long press did not open the detail');
    }
    if (!extras.unqueue) {
      const uid = await page.evaluate(() => { const c = SB.ui.debug.battle(); const L = c.legal.hand; const h = c.s.p.hand.find(x => SB.cards.get(x.cardId).kind === 'creature' && L[x.uid] && L[x.uid].playable); return h && h.uid; });
      if (uid) {
        await click('.hb-cards .card[data-uid="' + uid + '"]');
        const freeLane = await page.evaluate(() => SB.ui.debug.state().p.lanes.findIndex(u => !u));
        await click('.bt-planes .slot:nth-child(' + (freeLane + 1) + ')');
        const q1 = await page.evaluate(() => SB.ui.debug.state().queued.length);
        await shot('10c-queued-ghost', { wait: 150 });
        await click('.bt-planes .slot:nth-child(' + (freeLane + 1) + ')');
        const q2 = await page.evaluate(() => SB.ui.debug.state().queued.length);
        res.notes.push('manual play queued ' + q1 + ', after tapping the ghost ' + q2);
        extras.unqueue = true;
      }
    }
    let turns = 0, boundHere = 0;
    while (turns++ < 14) {
      await idle();
      const st = await page.evaluate(() => { const c = SB.ui.debug.battle(); return { over: c.s.over, bind: (c.legal && c.legal.bind) || [], binds: c.s.binds, sl: c.s.starlight, fin: !!(c.legal && c.legal.finisher), own: c.s.p.lanes.map(u => !!u), panel: !!document.querySelector('[data-id=continue],[data-id=sw-no]') }; });
      if (st.over || st.panel) break;
      if (st.bind.length && st.binds > 0 && st.sl >= 1) {
        if (!boundHere) await shot('11-battle-' + n + '-bindable', { wait: 100 });
        await click('.bindslot');
        if (st.bind.length > 1) await click('.bt-elanes .slot:nth-child(' + (st.bind[0] + 1) + ')');
        boundHere++;
        await idle();
        continue;
      }
      if (mode === 'wild' && !extras.hold && st.own.some(Boolean)) {
        const l = st.own.indexOf(true);
        await click('.bt-planes .slot:nth-child(' + (l + 1) + ')');
        const held = await page.evaluate((l) => SB.ui.debug.state().p.hold[l], l);
        await shot('11b-hold', { wait: 120 });
        await click('.bt-planes .slot:nth-child(' + (l + 1) + ')');
        res.notes.push('hold toggled on=' + held + ' then off=' + !(await page.evaluate((l) => SB.ui.debug.state().p.hold[l], l)));
        extras.hold = true;
      }
      if (st.fin && !extras.finisher) {
        await click('.bb-face');
        const q = await page.evaluate(() => SB.ui.debug.state().queued.some(a => a.kind === 'finisher'));
        await shot('10d-finisher-queued', { wait: 120 });
        res.notes.push('finisher queued by tapping the portrait: ' + q);
        extras.finisher = true;
      }
      await page.evaluate(() => SB.ui.debug.autoTurn());
      await sleep(200);
      await idle();
      if (turns === 2 && (mode === 'rival' || mode === 'boss')) await shot('10-battle-' + n + '-' + mode + '-mid', { wait: 100 });
    }
    await page.waitForSelector('[data-id=continue],[data-id=sw-no]', { timeout: 20000 });
    await shot('13-battle-' + n + '-' + mode + '-end', { wait: 500 });
    if (await has('[data-id=sw-no]')) await click('[data-id=sw-no]');
    await page.waitForSelector('[data-id=continue]', { timeout: 20000 });
    await click('[data-id=continue]');
    await sleep(300);
    return { mode, bound: boundHere };
  }
  try {
    await shot('01-title');
    await click('[data-id=start]');
    await shot('02-tutorial-intro');
    await click('[data-id=tut-go]');
    await idle(); await shot('03-tutorial-battle');
    // guided: Bullmoss -> lane 1 -> Clash -> Bind
    const bm = await page.evaluate(() => (SB.ui.debug.state().p.hand.find(h => h.cardId === 'bullmoss') || {}).uid);
    await click('.hb-cards .card[data-uid="' + bm + '"]');
    await shot('04-tutorial-lane', { wait: 150 });
    await click('.bt-planes .slot:nth-child(2)');
    await click('[data-id=clash]');
    await idle();
    await shot('05-tutorial-bindable');
    const canBind = await page.evaluate(() => { const c = SB.ui.debug.battle(); return !c.s.over && ((c.legal && c.legal.bind) || []).length > 0; });
    if (canBind) await click('.bindslot'); else res.notes.push('tutorial: Ramspark not bindable after the first clash (state over=' + await page.evaluate(() => SB.ui.debug.state().over) + ')');
    await page.waitForSelector('[data-id=continue]', { timeout: 15000 });
    await shot('06-tutorial-bound', { wait: 600 });
    await click('[data-id=continue]');
    await shot('07-home');
    // weather + copy
    await click('[data-id=w-rain]');
    await page.evaluate(() => { const s = document.querySelector('.home-scroll'); s.scrollTop = s.scrollHeight; });
    await click('[data-id=copy]');
    await shot('08-home-scrolled');
    // daily expedition
    await click('[data-id=daily]');
    await shot('09-map');
    let fights = 0, rivalDone = false, boundTotal = 0, guard = 0, wildDone = 0;
    while (guard++ < 40) {
      const scr = await screen();
      if (scr === 'results') break;
      if (scr === 'map') {
        const types = await page.evaluate(() => SB.expedition.choices(SB.meta.state.current).map(n => n.type));
        if (!types.length) { res.notes.push('map with no choices'); if (await has('.mf-row .btn')) await click('.mf-row .btn'); continue; }
        let want = types[0];
        if (!rivalDone && boundTotal >= 1 && types.includes('rival')) want = 'rival';
        else if (wildDone < 3 && types.includes('wild')) want = 'wild';
        else if (!rivalDone && types.includes('rival')) want = 'rival';
        else if (types.includes('wild')) want = 'wild';
        await page.evaluate((t) => SB.ui.debug.pick(t), want);
        await sleep(200);
        continue;
      }
      if (scr === 'shrine') { await shot('12-shrine'); await click('[data-id=shrine-heal]'); await sleep(600); continue; }
      if (scr === 'battle') {
        fights++;
        const r = await playBattle(fights);
        if (r.mode === 'rival') rivalDone = true;
        if (r.mode === 'wild') wildDone++;
        boundTotal += r.bound;
        continue;
      }
      res.notes.push('unexpected screen ' + scr); break;
    }
    res.notes.push('fights ' + fights + ', binds clicked ' + boundTotal + ', rival fought ' + rivalDone);
    await shot('14-results');
    await click('[data-id=keep]');
    await shot('15-home-after');
    // Observatory merge
    await click('[data-id=obs]');
    await shot('16-observatory');
    const pair = await page.evaluate(() => {
      const c = SB.meta.state.collection;
      for (let i = 0; i < c.length; i++) for (let j = 0; j < c.length; j++) if (i !== j && SB.meta.mergeCheck(c[i].uid, c[j].uid).ok) return [c[i].uid, c[j].uid];
      return null;
    });
    if (pair) {
      await click('.obs-grid .cell[data-uid="' + pair[0] + '"]');
      await shot('17-observatory-partners', { wait: 150 });
      await click('.obs-grid .cell[data-uid="' + pair[1] + '"]');
      await shot('18-observatory-preview', { wait: 150 });
      const dis = await page.evaluate(() => document.querySelector('[data-id=merge-go]').disabled);
      if (dis) res.notes.push('merge button disabled (not enough Skyglass)');
      else { await click('[data-id=merge-go]'); await shot('19-observatory-merged', { wait: 1200 }); }
    } else res.notes.push('no mergeable pair in collection: ' + await page.evaluate(() => SB.meta.state.collection.map(c => c.cardId).join(',')));
    await click('.hdr .back');
    // deck swap
    await click('[data-id=deck]');
    await shot('20-deck');
    const before = await page.evaluate(() => SB.meta.state.deck.slice());
    await click('.deck-grid:not(.bench) .cell');
    await click('.deck-grid.bench .cell');
    const after = await page.evaluate(() => SB.meta.state.deck.slice());
    res.notes.push('deck swap changed ' + before.filter((x, i) => x !== after[i]).length + ' slot(s), size ' + after.length);
    await shot('21-deck-swapped');
    await click('.hdr .back');
    // settings
    await click('[data-id=settings]');
    await shot('22-settings');
    await click('[data-id=test-plus]');
    await click('[data-id="set-Forcefullmoon-true"]');
    await click('[data-id=reset]');
    await page.evaluate(() => { const s = document.querySelector('.set-scroll'); s.scrollTop = s.scrollHeight; });
    await shot('23-settings-reset-confirm');
    await click('[data-id=reset-no]');
    await click('[data-id="set-Forcefullmoon-false"]');
    await click('[data-id=test-zero]');
    await click('.hdr .back');
    await shot('24-home-final');
    // a free expedition: expedition 2 turns the live sky and the turn clock on
    await click('[data-id=free]');
    await shot('25-free-map');
    await page.evaluate(() => SB.ui.debug.pick('wild'));
    await sleep(300);
    if (await screen() === 'battle') {
      await idle(); await sleep(1600);
      const clk = await page.evaluate(() => ({ secs: SB.ui.debug.battle().clockSecs, num: document.querySelector('.clock-num').textContent, banner: document.querySelector('.mid-text').textContent }));
      res.notes.push('free run clock ' + clk.secs + 's showing ' + clk.num + ', banner: ' + clk.banner);
      await shot('26-free-battle-clock', { wait: 50 });
      await playBattle(99);
    }
    await click('.hdr .back');
    // reload resumes from the save
    await page.reload({ waitUntil: 'load' }); await sleep(600);
    res.notes.push('after reload: tutorialDone=' + await page.evaluate(() => SB.meta.state.tutorialDone) + ', collection=' + await page.evaluate(() => SB.meta.state.collection.length));
  } catch (e) {
    res.notes.push('FAILED: ' + e.message);
    try { await page.screenshot({ path: SHOTS + tag + '-zz-failure.png' }); } catch (x) { /* none */ }
  }
  res.errors = errors.slice();
  res.warnings = await page.evaluate(() => SB.ui.warnings.slice()).catch(() => []);
  res.log = await page.evaluate(() => SB.log.queued().map(q => q.rec.kind + ':' + (q.rec.result || q.rec.setting || q.rec.to || ''))).catch(() => []);
  report.push(res);
  await page.close();
}
await b.close();
console.log(JSON.stringify(report, null, 1));
