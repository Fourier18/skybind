// Agent G full-run test (agent C's flow + G's screens: live-weather fallback, sky events, odds, Sky Album, friend battles, location).
// Based on c-run.mjs: first launch -> tutorial catch -> home -> daily expedition (wild fight with a Bind,
// a rival fight to the end, ...) -> results -> Observatory merge -> deck swap -> settings. Both phone sizes.
// Usage: node /mnt/project-files/skybind/src/tools/g-run.mjs [width height] [zoom=1.3] [dpr=2.625] [fontDelay=2000] [textScale=1.3] [noshots]
//   zoom: Android Chrome page zoom from the OS font size; fontDelay: fonts arrive late; textScale: old Blink text scaling.
// Every screen is checked with textClipCheck as the player sees it (no forced refit first): any clipped, hidden,
// unreachable or overlapping text is listed under "clips" and makes the run exit with code 1.
import { launch, openPage, overflowCheck, textClipCheck, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const SHOTS = '/mnt/project-files/skybind/src/tools/g-shots/';
const argv = process.argv.slice(2), kv = {};
for (const a of argv) { const m = /^(\w+)=(.*)$/.exec(a); if (m) kv[m[1]] = m[2]; }
const nums = argv.filter(a => /^\d+$/.test(a)).map(Number);
const sizes = nums.length >= 2 ? [[nums[0], nums[1]]] : [[360, 640], [412, 915]];
const cfg = { zoom: +(kv.zoom || 1), dpr: +(kv.dpr || 2), fontDelay: +(kv.fontDelay || 0), textScale: +(kv.textScale || 0), shots: !argv.includes('noshots') };
const report = [];
const b = await launch(cfg.textScale ? { args: ['--blink-settings=textAutosizingEnabled=true,accessibilityFontScaleFactor=' + cfg.textScale] } : {});
for (const [W, H] of sizes) {
  const tag = W + 'x' + H + (cfg.zoom !== 1 ? '-z' + cfg.zoom : '') + (cfg.dpr !== 2 ? '-d' + cfg.dpr : '') + (cfg.fontDelay ? '-late' : '') + (cfg.textScale ? '-ts' + cfg.textScale : '');
  const res = { size: tag, screens: [], overflow: [], clips: [], errors: [], warnings: [], notes: [] };
  const { page, errors } = await openPage(b, W, H, { zoom: cfg.zoom, dpr: cfg.dpr, fontDelay: cfg.fontDelay, beforeLoad: () => { if (!sessionStorage.getItem('sbinit')) { localStorage.clear(); sessionStorage.setItem('sbinit', '1'); } } });
  await page.evaluate(() => SB.ui.debug.speed(3));
  const shot = async (name, opts = {}) => {
    await sleep(opts.wait || 350);
    // as the player sees it: no forced refit before checking (the app must keep its own text fitted)
    const clips = await textClipCheck(page);
    if (clips.length) res.clips.push({ screen: name, clips });
    const off = await overflowCheck(page);
    if (off.length) res.overflow.push({ screen: name, off });
    if (cfg.shots) await page.screenshot({ path: SHOTS + tag + '-' + name + '.png' });
    res.screens.push(name);
  };
  const screen = () => page.evaluate(() => SB.ui.debug.screen());
  const click = async (sel) => { const el = await page.$(sel); if (!el) throw new Error('missing ' + sel + ' on ' + await screen()); await el.click(); await sleep(120); };
  const idle = async (ms = 30000) => { await page.waitForFunction(() => { const c = SB.ui.debug.battle(); return !c || !c.busy || c.ended || (c.s && c.s.over); }, { timeout: ms }); await sleep(150); };
  const has = (sel) => page.$(sel).then(x => !!x);

  const longPress = async (sel) => { const el = await page.$(sel); const bx = await el.boundingBox(); await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await page.mouse.down(); await sleep(650); await page.mouse.up(); await sleep(150); };
  const extras = { detail: false, unqueue: false, hold: false, finisher: false, skySheet: false };
  async function playBattle(n) {
    await idle();
    const mode = await page.evaluate(() => SB.ui.debug.state().mode);
    await shot('10-battle-' + n + '-' + mode + '-start');
    // v0.2.0: the sky works from the first fight; tap the sky line for the sheet of effects, then go back
    if (!extras.skySheet) {
      const fx = await page.evaluate(() => { const c = SB.ui.debug.battle(); return { sky: !!c.s.sky, weather: c.s.weather, gentle: !!c.s.fx.gentle, banners: c.s.banners.length, mid: document.querySelector('.mid-text').textContent }; });
      res.notes.push('fight ' + n + ' sky ' + fx.sky + ', weather ' + fx.weather + ', gentle ' + fx.gentle + ', banners ' + fx.banners + ': ' + fx.mid);
      if (!fx.sky || !fx.weather || !fx.banners || /effects off/.test(fx.mid)) res.errors.push('fight ' + n + ': the sky or weather is off');
      await click('[data-id=sky-strip]');
      const rows = await page.evaluate(() => Array.from(document.querySelectorAll('.skx-sheet .skx-row')).map(r => r.textContent));
      await shot('10s-sky-sheet', { wait: 150 });
      res.notes.push('sky sheet rows: ' + rows.join(' | '));
      if (!rows.length) res.errors.push('sky sheet empty');
      await click('[data-id=sky-close]');
      extras.skySheet = true;
    }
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
  const text = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); return e ? e.textContent : null; }, sel);
  const scrollTo = (scrollSel, sel) => page.evaluate((a, b) => { const sc = document.querySelector(a), el = document.querySelector(b); if (sc && el) sc.scrollTop = el.offsetTop - 8; }, scrollSel, sel);
  const typeIn = async (sel, value) => { await page.$eval(sel, (el) => { el.value = ''; }); await page.type(sel, value); };
  async function gSteps() {
    // home weather panel with no place set (network is blocked in this test)
    await scrollTo('.home-scroll', '.weather');
    await shot('g01-home-weather-noplace');
    res.notes.push('weather status (no place): ' + await text('[data-id=w-status]'));
    // odds from home
    await page.evaluate(() => { document.querySelector('.home-scroll').scrollTop = 0; });
    await click('[data-id=odds]');
    await shot('g02-odds');
    const odds = await page.evaluate(() => { const o = SB.expedition.roamOdds(SB.sky.today(), SB.weather.get(SB.meta.today()).kind); return { sum: Object.values(o).reduce((a, b) => a + b, 0), shown: Array.from(document.querySelectorAll('.orow .o-pct')).map(e => e.textContent).join(' ') }; });
    res.notes.push('odds shown ' + odds.shown + ' (roamOdds sum ' + odds.sum.toFixed(3) + '), tier 2 ' + await text('.ofact[data-key=tier2] .of-v'));
    await page.evaluate(() => { const s = document.querySelector('.odds-scroll'); s.scrollTop = s.scrollHeight; });
    await shot('g03-odds-bottom');
    await click('.hdr .back');
    // Sky Album
    await click('[data-id=album]');
    await shot('g04-album');
    res.notes.push('album: ' + await page.evaluate(() => Array.from(document.querySelectorAll('.album-lin[data-lineage]')).map(p => p.dataset.lineage + ' ' + Array.from(p.querySelectorAll('.al-row')).map(r => r.querySelector('.al-tick').textContent + '/' + r.querySelector('.al-text .gold').textContent).join(', ')).join(' | ')));
    await page.evaluate(() => { const s = document.querySelector('.album-scroll'); s.scrollTop = s.scrollHeight; });
    await shot('g05-album-bottom');
    // a catch with sky marks shows badges (F's marks fields), put on a copy of the first catch
    await page.evaluate(() => { const c = SB.meta.state.collection[0]; if (c) { c.marks = ['meteor-2027-quadrantids', 'eclipse-2027-02-06-solar']; c.markKinds = ['meteor', 'eclipse']; } });
    await page.evaluate(() => SB.ui.go('album'));
    await shot('g06-album-marks');
    res.notes.push('album badges: ' + await page.evaluate(() => Array.from(document.querySelectorAll('.badge')).map(b => b.textContent).join(' / ')));
    await page.evaluate(() => { const c = SB.meta.state.collection[0]; if (c) { delete c.marks; delete c.markKinds; } });
    await click('.hdr .back');
    // settings > location: blocked search, coordinates (fetch blocked), back home to the labelled picker
    await click('[data-id=settings]');
    await shot('g07-settings-location');
    await typeIn('[data-id=loc-q]', 'Springfield');
    await click('[data-id=loc-search]');
    await page.waitForFunction(() => /can\u2019t load|No place/.test((document.querySelector('.loc-msg') || {}).textContent || ''), { timeout: 15000 });
    res.notes.push('blocked city search: ' + await text('.loc-msg'));
    await typeIn('[data-id=loc-lat]', '51.51');
    await typeIn('[data-id=loc-lon]', '-0.13');
    await click('[data-id=loc-set]');
    await page.waitForFunction(() => /can\u2019t load/.test((document.querySelector('.loc-live') || {}).textContent || ''), { timeout: 20000 });
    await shot('g08-settings-location-set-blocked');
    res.notes.push('place after coords: ' + JSON.stringify(await page.evaluate(() => SB.weather.place())) + ' / ' + await text('.loc-live'));
    await click('.hdr .back');
    await scrollTo('.home-scroll', '.weather');
    await shot('g09-home-weather-blocked');
    res.notes.push('home weather status (blocked): ' + await text('[data-id=w-status]') + ' · picker shown ' + await has('[data-id=w-rain]'));
    await click('[data-id=settings]');
    await typeIn('[data-id=loc-lat]', '95'); await typeIn('[data-id=loc-lon]', '0'); await click('[data-id=loc-set]');
    res.notes.push('bad coords: ' + await text('.loc-msg'));
    await click('[data-id=loc-clear]');
    res.notes.push('after clear: ' + JSON.stringify(await page.evaluate(() => SB.weather.place())));
    await click('.hdr .back');
    // sky events: move the test sky to the Quadrantids peak and to the January supermoon
    for (const [key, name] of [['2027-01-03', 'g10-home-events-meteor'], ['2027-01-22', 'g11-home-events-supermoon']]) {
      await page.evaluate((key) => { const t = SB.meta.state.settings.test; const [y, m, d] = key.split('-').map(Number); const now = new Date(); t.offsetDays = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5); SB.sky.setTest(t); SB.meta.save(); SB.ui.go('home'); }, key);
      await scrollTo('.home-scroll', '.sc-evbox');
      await shot(name);
      res.notes.push(key + ' events: ' + await page.evaluate(() => Array.from(document.querySelectorAll('.ev-name')).map(e => e.textContent).join(' / ')) + ' · upcoming ' + await page.evaluate(() => document.querySelectorAll('.up-row').length));
    }
    await scrollTo('.home-scroll', '.upcoming');
    await shot('g12-home-upcoming');
    await page.evaluate(() => { const t = SB.meta.state.settings.test; t.offsetDays = 0; SB.sky.setTest(t); SB.meta.save(); SB.ui.go('home'); });
    // deck code + friend battle
    await click('[data-id=deck]');
    await click('[data-id=deck-code]');
    await sleep(300);
    await shot('g13-deck-code');
    res.notes.push('deck code copy: ' + (await page.evaluate(() => { const i = document.querySelector('.share-input'); return i ? 'fallback input ' + i.value.length + ' chars' : (document.querySelector('.share-fb') || {}).textContent; })));
    await click('[data-id=friend-open]');
    await typeIn('[data-id=friend-code]', 'SKY-not-a-real-code');
    await click('[data-id=friend-go]');
    await shot('g14-friend-bad-code');
    res.notes.push('bad code message: ' + await text('.f-msg'));
    const code = await page.evaluate(() => SB.meta.deckCode());
    await typeIn('[data-id=friend-code]', code);
    await click('[data-id=friend-go]');
    res.notes.push('friend battle screen ' + await screen() + ', foe leader ' + await page.evaluate(() => SB.ui.debug.state().e.leader));
    await idle(); await shot('g15-friend-battle');
    let ft = 0;
    while (ft++ < 14) { await idle(); const st = await page.evaluate(() => ({ over: SB.ui.debug.state().over, panel: !!document.querySelector('[data-id=continue]') })); if (st.over || st.panel) break; await page.evaluate(() => SB.ui.debug.autoTurn()); await sleep(200); }
    await page.waitForSelector('[data-id=continue]', { timeout: 20000 });
    await shot('g16-friend-end', { wait: 500 });
    res.notes.push('friend result: ' + await page.evaluate(() => SB.ui.debug.state().over) + ', log mode ' + await page.evaluate(() => (SB.log.last || {}).mode) + ', skyglass ' + await page.evaluate(() => (SB.log.last || {}).skyglass));
    await click('[data-id=continue]');
    res.notes.push('after friend battle -> ' + await screen());
    await click('.hdr .back');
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
    await shot('09-skybrief');
    res.notes.push('skybrief rows: ' + await page.evaluate(() => document.querySelectorAll('.skybrief .skx-row').length) + ' · ' + await page.evaluate(() => (document.querySelector('.skybrief .skx-tip') || {}).textContent || 'no tip'));
    await page.evaluate(() => { const s = document.querySelector('.skybrief .odds-scroll'); s.scrollTop = s.scrollHeight; });
    await shot('09b-skybrief-scrolled');
    await click('[data-id=skybrief-go]');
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
    await gSteps();
    // a free expedition: expedition 2 turns the live sky and the turn clock on
    await click('[data-id=free]');
    await click('[data-id=skybrief-go]');
    await shot('25-free-map');
    // odds from the map, then back to the map
    await click('[data-id=map-odds]');
    await shot('g20-odds-from-map');
    res.notes.push('map odds title: ' + await page.evaluate(() => document.querySelector('.hdr-title').textContent));
    await click('.hdr .back');
    res.notes.push('back from odds -> ' + await screen());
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
const nClips = report.reduce((a, r) => a + r.clips.reduce((x, c) => x + c.clips.length, 0), 0);
console.error('text clips: ' + report.map(r => r.size + ' ' + r.clips.reduce((x, c) => x + c.clips.length, 0)).join(', '));
if (nClips) process.exitCode = 1;
