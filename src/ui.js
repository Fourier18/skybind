/* Skybind ui (agent C): every screen and the whole flow.
   Screens: title, tutorial, home (sky card), map, battle, shrine, results, observatory, deck, settings.
   Routes via SB.ui.go(screen, params). The battle screen only plays back SB.battle event lists on SB.TIMING.
   Nothing is ever drawn over the board during play: tips sit above the top bar (or in it), cut-ins in the
   hand band + bottom bar or the top bar, details in the hand band, end-of-fight panels in the lower band. */
(function (SB) {
  'use strict';
  const U = SB.util;
  const W = 360;                          // design width; the stage is scaled to the screen
  const warnings = [];
  const UI = SB.ui = { cur: null, warnings };

  // ---------- small helpers ----------
  function warn(where, e) { const m = '[ui] ' + where + ': ' + (e && e.message || e); warnings.push(m); if (warnings.length > 50) warnings.shift(); try { console.warn(m); } catch (x) { /* none */ } }
  function tryf(where, fn, fb) { try { return fn(); } catch (e) { warn(where, e); return fb; } }
  function sfx(n) { tryf('sfx', () => SB.audio && SB.audio.sfx && SB.audio.sfx(n)); }
  function music(id, o) { tryf('music', () => SB.audio && SB.audio.music && SB.audio.music(id, o)); }
  function wait(ms) { return new Promise(r => setTimeout(r, Math.max(0, ms | 0))); }
  function h(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return U.esc(s == null ? '' : s); }
  function def(id) { return (SB.cards && tryf('cards.get', () => SB.cards.get(id))) || { id, name: String(id || '?'), kind: 'creature', cost: 0, power: 0, guard: 0, traits: [], text: '' }; }
  function label(id) { return id ? (tryf('sky.label', () => SB.sky.label(id)) || String(id)) : '—'; }
  function icon(name) { return tryf('art.icon', () => SB.art.icon(name)) || ''; }
  function meta() { return SB.meta.state; }
  function settings() { return SB.meta.state.settings; }
  function today() { return SB.meta.today(); }
  function skyToday() { return tryf('sky.today', () => SB.sky.today(), null); }
  function weatherToday() { return tryf('weather.get', () => SB.weather.get(today()), { kind: 'mild', locked: false }) || { kind: 'mild', locked: false }; }
  function elColor(el) { return (SB.ELEMENTS[el] && (SB.ELEMENTS[el].rim || SB.ELEMENTS[el].color)) || SB.COLORS.gold; }
  function center(el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function num(el, text, color) { if (!el) return; const c = center(el); tryf('fx.number', () => SB.fx.number(c.x, c.y, text, color || SB.COLORS.goldHi)); }
  function burst(el, kind) { if (!el) return; const c = center(el); tryf('fx.burst', () => SB.fx.burst(c.x, c.y, kind)); }
  function shake(el, n) { tryf('fx.shake', () => SB.fx.shake(el, n)); }
  function cleanText(t) { return String(t || ''); }
  // Free-flowing body text (wraps; not a fitted label). Used for sentences whose length comes from data.
  function para(text, cls) { const d = h('div', 'ptext' + (cls ? ' ' + cls : '')); d.textContent = cleanText(text); return d; }
  function pct(p) { return (Math.round((p || 0) * 1000) / 10) + '%'; }

  // A fitted label span (contract: every label inside its button, fitted with SB.fitText).
  function fit(text, o) {
    o = o || {};
    const s = h('span', 'fit' + (o.cls ? ' ' + o.cls : ''));
    s.setAttribute('data-fit', '');
    s.dataset.fitMax = o.max || 16; s.dataset.fitMin = o.min || 12; s.dataset.fitLines = o.lines || 2;
    if (o.lines === 1) s.classList.add('one');
    if (o.lines === 3) s.classList.add('three');
    if (o.short) s.dataset.short = o.short;
    s.textContent = cleanText(text);
    return s;
  }
  // A filled bevel button with its label fitted inside it.
  function btn(text, o) {
    o = o || {};
    const b = h('button', 'btn ' + (o.cls || ''));
    b.type = 'button';
    if (o.icon) { const i = h('span', 'bi', o.icon); b.appendChild(i); b.classList.add('has-icon'); }
    b.appendChild(fit(text, { max: o.max || 17, min: o.min || 12, lines: o.lines || 2, short: o.short }));
    if (o.disabled) b.disabled = true;
    if (o.id) b.dataset.id = o.id;
    b.addEventListener('click', (ev) => { if (b.disabled) return; sfx(o.sfx || 'tap'); if (o.onClick) o.onClick(ev); });
    return b;
  }
  function setBtn(b, text, short) { const s = b.querySelector('[data-fit]'); if (s) { delete s.dataset.full; s.textContent = text; if (short) s.dataset.short = short; else delete s.dataset.short; SB.fitText(s); } }
  function cardEl(src, size, opts) {
    const el = tryf('art.card', () => SB.art.card(src, size, opts || {}), null);
    if (el) return el;
    const d = def(typeof src === 'string' ? src : (src.cardId || src.id));
    const f = h('div', 'card size-' + size, '<div class="fallback">' + esc(d.name) + '</div>');
    return f;
  }
  function upd(el, opts) { tryf('art.updateCard', () => SB.art.updateCard(el, opts)); }
  function refit(root) {
    const r = root || UI.stage;
    Promise.resolve().then(() => tryf('fitAll', () => SB.fitAll(r)));
  }

  // ---------- stage and layout ----------
  function layout() {
    const vw = window.innerWidth, vh = window.innerHeight;
    const s = Math.min(vw / W, vh / 560, 1.6);
    UI.scale = s;
    const st = UI.stage; if (!st) return;
    st.style.transform = 'scale(' + s + ')';
    st.style.width = W + 'px';
    st.style.height = (vh / s) + 'px';
    st.style.left = Math.round((vw - W * s) / 2) + 'px';
    UI.stageH = vh / s;
    if (UI.cur && UI.cur.onLayout) tryf('onLayout', () => UI.cur.onLayout());
  }

  UI.start = function () {
    const app = document.getElementById('app');
    app.innerHTML = '';
    UI.stage = h('div', 'stage');
    UI.stage.id = 'stage';
    app.appendChild(UI.stage);
    layout();
    let rt = 0;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { layout(); refit(); }, 80); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { layout(); refit(); }, 80); });
    // every fitted label stays fitted by itself: new text, new width, fonts arriving late (core.js SB.fitWatch)
    tryf('fitWatch', () => SB.fitWatch(UI.stage));
    UI.go('title');
  };

  const screens = {};
  UI.go = function (screen, params) {
    if (UI.cur && UI.cur.cleanup) tryf('cleanup', () => UI.cur.cleanup());
    if (!screens[screen]) screen = 'home';
    UI.stage.innerHTML = '';
    UI.coachOpen = false;
    UI.stage.className = 'stage scr-' + screen;
    UI.stage.scrollTop = 0;
    const cur = { screen, params: params || {}, timers: [] };
    UI.cur = cur;
    const sky = skyToday(), w = weatherToday();
    tryf('fx.setScene', () => SB.fx.setScene({ screen, sky, weather: w.kind }));
    tryf('audio.storm', () => SB.audio.storm(w.kind === 'storm' || w.kind === 'rain'));
    if (screen !== 'battle') { tryf('dawn', () => SB.audio.setDawn(false)); tryf('clockWarn', () => SB.audio.setClockWarn(false)); }
    screens[screen](cur, params || {});
    if (UI.cur !== cur) return UI.cur;   // the screen redirected
    SB.bus.emit('screen', { screen });
    refit();
    return cur;
  };
  function every(cur, fn, ms) { const t = setInterval(fn, ms); cur.timers.push(t); }
  function cleanupTimers(cur) { cur.timers.forEach(t => clearInterval(t)); }

  // ---------- heroines on screen (illustrated portraits from SB.art.portrait; crops: full, tall, bust, face) ----------
  function portrait(id, mood, crop) { return tryf('portrait', () => SB.art.portrait(id, mood, crop)) || ''; }
  function heroCol(id) { return tryf('heroColor', () => SB.art.heroColor(id), null) || ['#FF2FB3', '#FFC93C']; }
  function firstName(id) { if (isArch(id)) return SB.foeInfo(id).first; return String(((SB.HEROINES[id] || {}).name || id)).split(' ')[0]; }
  // v0.5.0 phase 2: a foe can be a heroine or an Archon; heroLike(id) gives either the same shape as SB.HEROINES[id]
  function isArch(id) { return !!(SB.archons && SB.archons.is(id)); }
  function heroLike(id) { if (isArch(id)) { const F = SB.foeInfo(id); return { name: F.name, role: F.role + ' \u00b7 ' + F.first, move: F.move, element: F.element }; } return SB.HEROINES[id] || { name: id }; }
  // the four heroines in roster order (core.js SB.HERO_ORDER)
  function heroOrder() { return (SB.HERO_ORDER || Object.keys(SB.HEROINES)).filter(id => SB.HEROINES[id]); }
  // playable leaders, and whether one is open (unlockRuns 0 = from the start, else after that many finished expeditions)
  function leaderIds() { return heroOrder().filter(id => SB.HEROINES[id].playable); }
  function leaderOpen(st, id) { const H = SB.HEROINES[id]; return !!(H && H.playable && ((!(H.unlockRuns | 0) && !(H.unlockStage | 0)) || (st.unlocked && st.unlocked[id]))); }
  // v0.3.0: leaders unlock on the Sky Circuit (unlockStage = stage beaten), Mizore also after 3 finished runs
  function syncUnlocks(st) {
    const out = [];
    leaderIds().forEach(id => {
      const H = SB.HEROINES[id];
      if (leaderOpen(st, id)) return;
      if (((H.unlockStage | 0) && (st.ladder.cleared | 0) >= H.unlockStage) || ((H.unlockRuns | 0) && (st.expeditionsDone | 0) >= H.unlockRuns)) { st.unlocked[id] = true; out.push(id); }
    });
    if (out.length) SB.meta.save();
    return out;
  }
  function unlockNote(id) { const H = SB.HEROINES[id] || {}; return H.unlockStage ? 'beat stage ' + H.unlockStage + (H.unlockRuns ? ' or finish ' + H.unlockRuns + ' runs' : '') : ''; }
  function deckPower() { return Math.round(tryf('deckRating', () => SB.cards.deckRating(SB.meta.deckInstances()), 0) || 0); }
  function circuitNow() { const st = meta(); return tryf('pickBoss', () => SB.expedition.pickBoss(st.ladder.cleared | 0, deckPower(), st.leader), null); }
  function bossName(exp) { return firstName((exp && exp.boss && exp.boss.leader) || 'tomoe'); }
  // v0.3.0 one-time catch-up for saves from older versions: count runs and boss wins already in the play log
  function migrateProgress() {
    const st = meta(); if (st.migr030) return [];
    st.migr030 = 1;
    let q = []; try { q = JSON.parse(localStorage.getItem('skybind.playlog.queue.v1') || '[]') || []; } catch (e) { q = []; }
    const exps = q.map(x => x && x.rec).filter(r => r && r.kind === 'expedition');
    st.expeditionsDone = Math.max(st.expeditionsDone | 0, exps.length);
    if ((st.ladder.cleared | 0) === 0 && exps.some(r => r.result === 'complete')) st.ladder.cleared = 1;
    SB.meta.save();
    return syncUnlocks(st);
  }
  // Title: the troupe as slanted idol panels side by side
  function troupeSpread(ids) {
    const one = tryf('shot', () => SB.art.shot('troupe'), null);
    if (one) { const t1 = h('div', 'title-troupe one'); t1.innerHTML = '<img src="' + one + '" alt="Vivi, Mizore, Nyx and Tomoe" draggable="false" decoding="async">'; return t1; }
    const t = h('div', 'title-troupe');
    ids.forEach((id, i) => { const c = h('div', 'tt-card tt-' + i, portrait(id, 'idle', 'tall')); c.style.setProperty('--hc', heroCol(id)[0]); t.appendChild(c); });
    return t;
  }
  // Home: the current leader large, the whole troupe beside her
  function heroBanner() {
    const st = meta(), lead = SB.HEROINES[st.leader] ? st.leader : 'vivi', H = SB.HEROINES[lead];
    const b = h('div', 'hero-banner panel ornate');
    b.style.setProperty('--hc', heroCol(lead)[0]); b.style.setProperty('--ha', heroCol(lead)[1]);
    b.appendChild(h('div', 'hb-lead', portrait(lead, 'idle', 'tall')));
    const side = h('div', 'hb-side');
    side.appendChild(fit('Your leader', { max: 12, min: 12, lines: 1, cls: 'hb-kicker' }));
    side.appendChild(fit(H.name, { max: 19, min: 12, lines: 1, cls: 'dela hb-name', short: firstName(lead) }));
    side.appendChild(fit(H.role + ', ' + H.age, { max: 13, min: 12, lines: 2, cls: 'hb-role' }));
    if (H.move) side.appendChild(fit('Finisher: ' + H.move, { max: 13, min: 12, lines: 2, cls: 'gold hb-move' }));
    side.appendChild(fit('The troupe · tap a friend to lead', { max: 12, min: 12, lines: 1, cls: 'hb-kicker' }));
    const tr = h('div', 'hb-troupe');
    heroOrder().forEach(id => {
      const open = leaderOpen(st, id), H2 = SB.HEROINES[id] || {};
      const c = h('div', 'hb-chip' + (id === lead ? ' lead' : '') + (open ? '' : ' locked'));
      c.style.setProperty('--hc', heroCol(id)[0]);
      c.setAttribute('role', 'button'); c.tabIndex = 0;
      c.setAttribute('aria-label', open ? 'Lead with ' + firstName(id) : firstName(id) + ', locked: ' + unlockNote(id));
      c.appendChild(h('div', 'hb-chip-face', portrait(id, 'idle', 'face')));
      c.appendChild(fit(open ? firstName(id) : firstName(id) + ' · Stage ' + (H2.unlockStage || ''), { max: 12, min: 12, lines: 1, cls: 'hb-chip-name' }));
      const pick = () => {
        if (!open) { sfx('error'); radioSay(firstName(id) + ' joins as a leader when you ' + unlockNote(id) + '.'); return; }
        if (id === st.leader) return;
        st.leader = id; SB.meta.save(); SB.log.record('setting', { setting: 'leader', value: id }); sfx('tap');
        UI.go(UI.cur.screen === 'home' ? 'home' : UI.cur.screen, { radio: firstName(id) + ' now leads your deck. Her Finisher: ' + H2.move + '.' });
      };
      c.addEventListener('click', pick); c.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      tr.appendChild(c);
    });
    side.appendChild(tr);
    b.appendChild(side);
    return b;
  }
  // Fight screen: leader strips in the free margins above and below the board (never over it)
  const FOE_ROLE = { nyx: 'Friendly rival', tomoe: 'Troupe champion', vivi: 'Friendly rival', mizore: 'Friendly rival' };
  function heroStrip(id, side, line) {
    const H = heroLike(id);
    const s = h('div', 'bt-hero bt-hero-' + side);
    s.style.setProperty('--hc', heroCol(id)[0]); s.style.setProperty('--ha', heroCol(id)[1]);
    s.appendChild(h('div', 'bth-face', portrait(id, 'idle', 'bust')));
    const tx = h('div', 'bth-text');
    tx.appendChild(fit(side === 'e' ? (isArch(id) ? 'Archon' : (FOE_ROLE[id] || 'Foe')) + ' · ' + (H.role || '') : 'Your leader', { max: 12, min: 12, lines: 1, cls: 'bth-kicker' }));
    tx.appendChild(fit(H.name, { max: 18, min: 12, lines: 1, cls: 'dela bth-name', short: firstName(id) }));
    tx.appendChild(fit(line || (H.move ? 'Finisher: ' + H.move : ''), { max: 13, min: 12, lines: 2, cls: 'bth-line' }));
    s.appendChild(tx);
    return s;
  }
  function placeHeroStrips(ctx, pad) {
    const root = ctx.els.root, hgt = Math.floor(pad - 8), BH = root.offsetHeight || 496;
    ['p', 'e'].forEach(side => {
      const id = side === 'p' ? ctx.s.p.leader : ctx.s.e.leader;
      const key = side === 'p' ? 'heroFoot' : 'heroHead';
      let el = ctx.els[key];
      if (!id || hgt < 46) { if (el) el.classList.add('hidden'); return; }
      // inside the battle root (after the tip, so a tip hides the foe strip), in the margins above and below the board
      if (!el) { el = ctx.els[key] = heroStrip(id, side, side === 'p' ? null : isArch(id) ? SB.foeInfo(id).power : FOE_LINES[id] && FOE_LINES[id][1]); root.appendChild(el); }
      el.classList.remove('hidden');
      // a tall screen keeps the foe strip clear of the tip row (the tip sits just above the board, up to 64 px)
      const above = side === 'e' && pad - 76 >= 56, sh = above ? Math.floor(pad - 76) : hgt;
      el.classList.toggle('above-tip', above);
      el.style.top = (side === 'p' ? BH + 4 : 4 - pad) + 'px';
      el.style.height = sh + 'px';
      el.classList.toggle('tall', sh >= 96);
      refit(el);
    });
  }
  function setHeroLine(ctx, side, text, mood) {
    const el = ctx.els && ctx.els[side === 'p' ? 'heroFoot' : 'heroHead'];
    if (!el) return;
    const ln = el.querySelector('.bth-line'); if (ln) setFit(ln, text);
    const id = side === 'p' ? ctx.s.p.leader : ctx.s.e.leader, f = el.querySelector('.bth-face');
    if (f && mood) f.innerHTML = portrait(id, mood, 'bust');
    el.classList.toggle('won', mood === 'win'); el.classList.toggle('lost', mood === 'hurt');
  }
  // Rival and boss intro: the foe large before the first turn (tap to skip; the fight has not started yet)
  const FOE_LINES = {
    nyx: ['Friendly rival battle', 'Friends off stage, rivals on it. Show me what you\u2019ve caught.'],
    tomoe: ['Troupe champion battle', 'Ranked number one in our troupe. Earn this dawn, friend.'],
    vivi: ['Friendly rival battle', 'The stars say tonight\u2019s show is mine. Prove them wrong!'],
    mizore: ['Friendly rival battle', 'Live on the night radio: you versus me. No hard feelings, okay?']
  };
  const WIN_LINES = { vivi: 'The stars called it. Encore!', mizore: 'And that\u2019s a wrap, night owls!' };
  function versusIntro(ctx) {
    const foe = ctx.s.e.leader, me = ctx.s.p.leader;
    if (!foe || !UI.stage) return Promise.resolve();
    const L = ctx.friend ? ['Friend battle', 'A friend\u2019s deck, led by ' + firstName(foe) + '.'] : isArch(foe) ? [SB.foeInfo(foe).role + ' \u00b7 Archon battle', SB.foeInfo(foe).lines[0]] : (FOE_LINES[foe] || ['Battle', '']);
    const H = heroLike(foe);
    const ov = h('div', 'vs-intro vs-' + (ctx.mode || 'rival'));
    ov.style.setProperty('--hc', heroCol(foe)[0]); ov.style.setProperty('--ha', heroCol(foe)[1]); ov.style.setProperty('--mc', heroCol(me)[0]);
    ov.appendChild(h('div', 'vs-rays'));
    ov.appendChild(h('div', 'vs-foe', portrait(foe, 'versus', 'full')));
    const top = h('div', 'vs-top');
    top.appendChild(fit(L[0], { max: 16, min: 12, lines: 1, cls: 'vs-kind' }));
    top.appendChild(fit(H.name, { max: 30, min: 16, lines: 1, cls: 'dela vs-name', short: firstName(foe) }));
    top.appendChild(fit(H.role || '', { max: 14, min: 12, lines: 1, cls: 'vs-role' }));
    ov.appendChild(top);
    const q = h('div', 'vs-quote'); q.appendChild(fit(L[1], { max: 16, min: 12, lines: 2 })); ov.appendChild(q);
    const meEl = h('div', 'vs-me'); meEl.appendChild(h('div', 'vs-me-face', portrait(me, 'idle', 'bust')));
    meEl.appendChild(fit(firstName(me), { max: 14, min: 12, lines: 1, cls: 'vs-me-name' }));
    ov.appendChild(meEl);
    ov.appendChild(h('div', 'vs-badge', '<span>VS</span>'));
    const tap = h('div', 'vs-tap'); tap.appendChild(fit('Tap to start', { max: 13, min: 12, lines: 1 })); ov.appendChild(tap);
    UI.stage.appendChild(ov);
    refit(ov);
    sfx('cutin');
    return new Promise(resolve => {
      let done = false;
      const end = () => { if (done) return; done = true; ov.classList.add('out'); setTimeout(() => { if (ov.parentNode) ov.parentNode.removeChild(ov); resolve(); }, 220); };
      ov.addEventListener('click', end);
      setTimeout(end, SB.ms(2600));
    });
  }

  // A Mizore radio line in the radio bar of a normal screen (top of the screen, never over a board).
  function radioSay(text) { const old = UI.stage.querySelector('.home .radio-bar, .home .radio'); const home = UI.stage.querySelector('.home'); if (!home) return; if (old) old.remove(); const top = home.querySelector('.home-top'); const rb = radioBar(text); if (top && top.nextSibling) home.insertBefore(rb, top.nextSibling); else home.appendChild(rb); }
  function radioBar(text) {
    const bar = h('div', 'radio');
    bar.innerHTML = '<div class="radio-face">' + (tryf('portrait', () => SB.art.portrait('mizore', 'idle', 'face')) || '') + '</div>';
    const t = h('div', 'radio-text');
    t.appendChild(fit(text, { max: 14, min: 12, lines: 3 }));
    bar.appendChild(t);
    return bar;
  }
  function header(title, back, backLabel) {
    const hd = h('div', 'hdr');
    if (back !== false) hd.appendChild(btn(backLabel || 'Home', { cls: 'small back', onClick: () => UI.go(typeof back === 'string' ? back : 'home'), max: 14 }));
    const t = h('div', 'hdr-title'); t.appendChild(fit(title, { max: 20, min: 13, lines: 1 })); hd.appendChild(t);
    const sd = h('div', 'pill sd', '<span class="pi">' + icon('skyglass') + '</span>');
    sd.appendChild(fit(String(meta().skyglass), { max: 15, min: 12, lines: 1, cls: 'num' }));
    hd.appendChild(sd);
    return hd;
  }

  // =====================================================================
  // TITLE
  // =====================================================================
  screens.title = function (cur) {
    music('title');
    const el = h('div', 'title-scr');
    el.appendChild(troupeSpread(['nyx', 'vivi', 'mizore', 'tomoe']));
    el.insertAdjacentHTML('beforeend', '<div class="logo">' + (tryf('logo', () => SB.art.logo()) || '<h1>SKYBIND</h1>') + '</div>');
    const sub = h('div', 'subtitle'); sub.appendChild(fit('A creature card battler that runs on the real sky', { max: 16, min: 12, lines: 2 }));
    el.appendChild(sub);
    const sky = skyToday();
    if (sky) {
      const line = h('div', 'title-sky');
      line.appendChild(fit(U.shortDate(sky.date) + ' · Moon in ' + label(sky.moon.season) + ', among the stars of ' + label(sky.moon.star), { max: 14, min: 12, lines: 2 }));
      el.appendChild(line);
    }
    const go = btn('Start', { cls: 'primary big pulse', max: 24, id: 'start', onClick: () => {
      tryf('audio.init', () => SB.audio.init());
      tryf('audio.vol', () => SB.audio.setVolume({ music: settings().music, sfx: settings().sfx }));
      if (!meta().tutorialDone) UI.go('tutorial'); else UI.go('home');
    } });
    el.appendChild(go);
    const foot = h('div', 'title-foot'); foot.appendChild(fit('Sky computed on your phone · v' + SB.VERSION, { max: 12, min: 12, lines: 1 }));
    el.appendChild(foot);
    UI.stage.appendChild(el);
  };

  // =====================================================================
  // TUTORIAL (first launch): Mizore's line, then a guided wild fight that can't be lost
  // =====================================================================
  screens.tutorial = function (cur) {
    music('home');
    const el = h('div', 'tut-intro');
    el.innerHTML = '<div class="tut-face">' + (tryf('portrait', () => SB.art.portrait('mizore', 'booth', 'tall')) || '') + '</div>';
    const box = h('div', 'speech panel');
    const nm = h('div', 'speech-name'); nm.appendChild(fit('Mizore Kanda · night radio', { max: 14, min: 12, lines: 1 })); box.appendChild(nm);
    const LINES = [
      'Signal\u2019s live! Welcome to Skybind. I\u2019m Mizore, the night radio DJ of our idol troupe.',
      'We four girls tour under the real sky and catch the creatures that roam it. Today\u2019s Sun, Moon and weather change what you meet.',
      'You build a deck of creatures, battle in three lanes, and climb the Sky Circuit: our troupe\u2019s friendly tournament. We\u2019re friends, but on stage we play to win!',
      'A wild Ramspark, right outside the dome! I\u2019ll show you how to catch it, one tap at a time.'
    ];
    let li = 0;
    const ln = h('div', 'speech-line'); const lt = fit(LINES[0], { max: 18, min: 13, lines: 4 }); ln.appendChild(lt); box.appendChild(ln);
    const step = h('div', 'speech-step dim'); const stt = fit('1 of ' + LINES.length, { max: 12, min: 12, lines: 1 }); step.appendChild(stt); box.appendChild(step);
    el.appendChild(box);
    const row = h('div', 'row2 tut-row');
    const skip = btn('Skip to the catch', { cls: 'small', id: 'tut-skip', max: 14, onClick: () => startTutorialFight() });
    const next = btn('Next', { cls: 'primary big', id: 'tut-go', max: 20, onClick: () => {
      if (li >= LINES.length - 1) { startTutorialFight(); return; }
      li++; setFit(lt, LINES[li]); setFit(stt, (li + 1) + ' of ' + LINES.length);
      if (li === LINES.length - 1) { setBtn(next, 'Let\u2019s catch it'); skip.classList.add('hidden'); }
    } });
    row.appendChild(skip); row.appendChild(next); el.appendChild(row);
    UI.stage.appendChild(el);
  };
  function startTutorialFight() {
    const wild = tryf('makeInstance', () => SB.cards.makeInstance('ramspark', null, 'moon', {}), null) || { uid: U.uid(), cardId: 'ramspark', seasonTrue: false, starTrue: false, loaner: false };
    const cfg = { mode: 'tutorial', seed: 2612, sky: null, weather: null, turnLimit: 5,
      player: { leader: 'vivi', hp: 20, deck: SB.meta.deckInstances(), finisher: 0 },
      foe: { wild: [[wild, 1]], level: 'wild' }, binds: 1 };
    UI.go('battle', { cfg, tutorial: true, wildInst: [wild] });
  }

  // =====================================================================
  // HOME: the daily sky card
  // =====================================================================
  screens.home = function (cur) {
    const stale = settleStale();
    const caught = migrateProgress();
    if (stale && (stale.clear || stale.newLeaders.length)) { UI.go('stageclear', stale); return; }
    if (caught.length) { UI.go('stageclear', { newLeaders: caught }); return; }
    music('home');
    const st = meta();
    const sky = skyToday();
    // Live weather: refresh when older than 3 h (cached or refused calls resolve at once). Re-render on news.
    const wxP = tryf('weather.refresh', () => SB.weather.refresh(), null);
    const wxLoading = !!tryf('weather.status', () => SB.weather.status(today()).loading, false);
    if (wxP && typeof wxP.then === 'function') wxP.then(res => { if (res && (res.changed || wxLoading)) rerenderHome(cur); }, () => {});
    const wx = weatherToday();
    const wrap = h('div', 'home');
    // top bar
    const top = h('div', 'home-top');
    top.innerHTML = '<div class="mini-logo">' + (tryf('logo', () => SB.art.logo()) || 'SKYBIND') + '</div>';
    const pills = h('div', 'pills');
    const sd = h('div', 'pill sd', '<span class="pi">' + icon('skyglass') + '</span>'); sd.appendChild(fit(String(st.skyglass), { max: 15, min: 12, lines: 1, cls: 'num' })); pills.appendChild(sd);
    const sk = h('div', 'pill streak'); sk.appendChild(fit('Streak ' + SB.meta.streak(), { max: 14, min: 12, lines: 1 })); pills.appendChild(sk);
    top.appendChild(pills);
    wrap.appendChild(top);
    if (UI.cur.params.radio) wrap.appendChild(radioBar(UI.cur.params.radio));

    const scroll = h('div', 'home-scroll');
    const help = h('div', 'row2 home-help');
    help.appendChild(btn('How to play', { cls: 'cyan small', id: 'howto', max: 15, onClick: () => UI.go('howto', { from: 'home' }) }));
    help.appendChild(btn('Change leader', { cls: 'gold small', id: 'leader', max: 15, onClick: () => UI.go('deck') }));
    scroll.appendChild(help);
    scroll.appendChild(heroBanner());
    scroll.appendChild(circuitPanel());
    const card = h('div', 'skycard panel ornate');
    if (sky) {
      const wd = tryf('weekday', () => new Date(sky.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long' }), '');
      const date = h('div', 'sc-date'); date.appendChild(fit(wd + ' ' + U.shortDate(sky.date), { max: 24, min: 14, lines: 1, cls: 'dela' })); card.appendChild(date);
      card.appendChild(skyExplain(sky, wx));
      // Sun and Moon rows
      const row = (body, glyph, signs, extra, extraIcon) => {
        const r = h('div', 'sc-row');
        r.innerHTML = '<div class="sc-body">' + glyph + '</div>';
        const t = h('div', 'sc-signs');
        const a = h('div', 'sc-sign', '<span class="sig">' + icon(signs.season) + '</span>'); a.appendChild(fit('Season: ' + label(signs.season), { max: 14, min: 12, lines: 1 })); t.appendChild(a);
        const b = h('div', 'sc-sign', '<span class="sig">' + icon(signs.star) + '</span>'); b.appendChild(fit('Stars: ' + label(signs.star), { max: 14, min: 12, lines: 1 })); t.appendChild(b);
        if (extra) { const c = h('div', 'sc-sign phase', '<span class="sig">' + (extraIcon || '') + '</span>'); c.appendChild(fit(extra, { max: 14, min: 12, lines: 1 })); t.appendChild(c); }
        r.appendChild(t);
        const nmEl = h('div', 'sc-name'); nmEl.appendChild(fit(body, { max: 16, min: 12, lines: 1 }));
        r.insertBefore(nmEl, t);
        return r;
      };
      card.appendChild(row('Sun', '<span class="sun-g"></span>', sky.sun));
      card.appendChild(fit('The Sun moves one sign a month. Season is the sign by the calendar; Stars is the real constellation behind it.', { max: 12, min: 12, lines: 3, cls: 'dim sc-cap' }));
      const phase = 'moon-' + String(sky.moon.phaseName || '').replace(/\s+/g, '-');
      card.appendChild(row('Moon', '<span class="moon-g">' + icon(phase) + '</span>', sky.moon, cap(sky.moon.phaseName) + ' · ' + Math.round((sky.moon.lit || 0) * 100) + '% lit', icon(phase)));
      card.appendChild(fit('The Moon changes sign every two or three days. Creatures you catch carry its signs (two matching halves make a Drift form when merged), and its stars make one element cost 1 less.', { max: 12, min: 12, lines: 4, cls: 'dim sc-cap' }));
      // planets
      const pl = h('div', 'sc-planets');
      (sky.planets || []).forEach(p => {
        const c = h('div', 'planet' + (p.retro ? ' retro' : ''));
        c.appendChild(fit(p.name, { max: 13, min: 12, lines: 1, cls: 'pn' }));
        c.appendChild(fit(label(p.season) + (p.retro ? ' · Rx' : ''), { max: 12, min: 12, lines: 1, cls: 'ps', short: p.retro ? 'Rx' : label(p.season).slice(0, 3) }));
        if (p.retro) c.insertAdjacentHTML('afterbegin', '<span class="rx">' + icon('retro') + '</span>');
        pl.appendChild(c);
      });
      card.appendChild(pl);
      card.appendChild(fit('Planets marked Rx are retrograde (they seem to move backwards), which bends some fight rules. Today\u2019s sky effects below lists each one.', { max: 12, min: 12, lines: 3, cls: 'dim sc-cap' }));
      // drift gauge + roaming
      const dr = h('div', 'sc-drift');
      dr.innerHTML = driftGauge(sky);
      const dtx = h('div', 'sc-drift-text');
      const roamEl = sky.roamElement, lin = roamEl && SB.LINEAGE_BY_ELEMENT[roamEl];
      dtx.appendChild(fit('The Drift: signs sit ' + ((sky.drift && sky.drift.precessionDeg) || 24).toFixed(1) + '° off their stars', { max: 13, min: 12, lines: 2 }));
      dtx.appendChild(fit(lin ? 'Roaming: ' + label(lin) + ' lineage (' + roamEl + ')' : 'Roaming: every lineage evenly', { max: 14, min: 12, lines: 2, cls: 'gold' }));
      dtx.appendChild(fit(sky.discountElement ? 'Moon among the stars of ' + label(sky.moon.star) + ': ' + sky.discountElement + ' costs 1 less' : 'Moon in Ophiuchus: no discount today', { max: 13, min: 12, lines: 2, cls: 'cyan' }));
      dr.appendChild(dtx);
      card.appendChild(dr);
      // sky events today (agent F's skyDay.events; the old one-line summary when there are none)
      const todays = evList(sky.events);
      if (todays.length) card.appendChild(eventsBox(sky, todays));
      else {
        const evs = []; if (sky.retro && sky.retro.mercury) evs.push('Mercury retrograde'); if (sky.retro && sky.retro.mars) evs.push('Mars retrograde');
        if (sky.moon.isFull) evs.push('Full moon'); if (sky.moon.isNew) evs.push('New moon'); if (sky.eclipse) evs.push(cap(sky.eclipse.kind) + ' eclipse');
        if (evs.length) { const e = h('div', 'sc-events'); e.appendChild(fit('Today: ' + evs.join(' · '), { max: 14, min: 12, lines: 2 })); card.appendChild(e); }
      }
      // countdown
      const cd = h('div', 'sc-count', '<span class="sig">' + icon('clock') + '</span>');
      const cdt = fit('', { max: 15, min: 12, lines: 2 }); cd.appendChild(cdt); card.appendChild(cd);
      const upCount = () => {
        const now = new Date(Date.now() + ((settings().test.offsetDays | 0) * 864e5));
        const c = tryf('sky.countdown', () => SB.sky.countdown(now), null);
        delete cdt.dataset.full; cdt.textContent = c ? c.text : ''; SB.fitText(cdt);
      };
      upCount(); every(cur, upCount, 30000);
      const orow = h('div', 'row2 sc-links');
      orow.appendChild(btn('Today\u2019s odds', { cls: 'cyan small', id: 'odds', max: 14, onClick: () => UI.go('odds', { from: 'home' }) }));
      orow.appendChild(btn('Sky Album', { cls: 'gold small', id: 'album', max: 14, onClick: () => UI.go('album') }));
      card.appendChild(orow);
    } else {
      card.appendChild(fit('The sky engine is warming up.', { max: 16, min: 12, lines: 2 }));
    }
    scroll.appendChild(card);
    if (sky) scroll.appendChild(skyPanel(sky, wx.kind, { daily: true }));
    const upc = sky ? upcomingPanel() : null;
    if (upc) scroll.appendChild(upc);

    // bounty
    const bounty = sky && tryf('bounty', () => SB.expedition.bounty(sky), null);
    if (bounty) {
      const b = h('div', 'bounty panel' + (SB.meta.bountyDone() ? ' done' : ''));
      b.innerHTML = '<div class="b-ico">' + icon('bind') + '</div>';
      const t = h('div', 'b-text');
      t.appendChild(fit('Sky Bounty' + (SB.meta.bountyDone() ? ' · done' : ' · +' + (bounty.reward || 100) + ' Skyglass'), { max: 13, min: 12, lines: 1, cls: 'gold' }));
      t.appendChild(fit(bounty.text, { max: 15, min: 12, lines: 2 }));
      b.appendChild(t);
      scroll.appendChild(b);
    }

    // weather: live when a place is set and the page can fetch; else the one-tap picker
    scroll.appendChild(weatherPanel(cur, wx, wxLoading));

    // Vivi's reading of the sky, the troupe's astrologer reading tonight's show bill (a description, never advice)
    if (sky) {
      const rd = h('div', 'reading panel');
      rd.innerHTML = '<div class="r-face">' + (tryf('portrait', () => SB.art.portrait('vivi', 'idle', 'face')) || '') + '</div>';
      const t = h('div', 'r-text');
      t.appendChild(fit(firstName('vivi') + '\u2019s sky reading', { max: 13, min: 12, lines: 1, cls: 'gold' }));
      t.appendChild(fit(String(tryf('reading', () => SB.sky.reading(sky), '') || '').replace(/^Vivi:\s*/, ''), { max: 14, min: 12, lines: 3 }));
      rd.appendChild(t);
      scroll.appendChild(rd);
      // share
      const sh = h('div', 'share panel');
      const done = SB.meta.dailyDone();
      const d = st.daily;
      const line = tryf('shareLine', () => SB.sky.shareLine(sky, wx.kind, done && d.kept != null ? d.kept : null, done && d.bound != null ? d.bound : null), '') || '';
      const sl = h('div', 'share-line'); sl.appendChild(fit(line, { max: 13, min: 12, lines: 3 })); sh.appendChild(sl);
      const fb = h('div', 'share-fb hidden');
      sh.appendChild(btn('Copy share line', { cls: 'cyan small', id: 'copy', max: 15, onClick: () => copyLine(line, fb) }));
      sh.appendChild(fb);
      scroll.appendChild(sh);
    }
    wrap.appendChild(scroll);

    // actions (sticky)
    const act = h('div', 'home-actions');
    const curExp = st.current && !st.current.done ? st.current : null;
    const dDone = SB.meta.dailyDone();
    let dailyLabel = 'Daily expedition', dailyDis = false;
    if (curExp && curExp.daily) dailyLabel = 'Continue daily expedition';
    else if (dDone) { dailyLabel = 'Daily done · back tomorrow'; dailyDis = true; }
    if (curExp && !curExp.daily) { dailyDis = true; }
    const freeFirst = dDone && !(curExp && curExp.daily);     // once the daily is done, the free run takes the big button
    const daily = btn(dailyLabel, { cls: freeFirst ? 'small' : 'primary big' + (!dailyDis ? ' pulse' : ''), id: 'daily', max: freeFirst ? 15 : 20, disabled: dailyDis, onClick: () => startExpedition(true) });
    let freeLabel = 'Free expedition', freeDis = false;
    if (curExp && !curExp.daily) freeLabel = 'Continue free expedition';
    else if (curExp) freeDis = true;
    else if (!dDone) { freeLabel = 'Free expedition · after the daily'; freeDis = true; }
    const free = btn(freeLabel, { cls: freeFirst ? 'primary big' + (!freeDis ? ' pulse' : '') : 'gold', id: 'free', max: freeFirst ? 20 : 16, disabled: freeDis, short: 'Free expedition', onClick: () => startExpedition(false) });
    if (freeFirst) { act.appendChild(free); act.appendChild(daily); } else { act.appendChild(daily); act.appendChild(free); }
    const row = h('div', 'row3');
    row.appendChild(btn('Observatory', { cls: 'small', id: 'obs', max: 15, onClick: () => UI.go('observatory') }));
    row.appendChild(btn('Deck', { cls: 'small', id: 'deck', max: 15, onClick: () => UI.go('deck') }));
    row.appendChild(btn('Settings', { cls: 'small', id: 'settings', max: 15, onClick: () => UI.go('settings') }));
    act.appendChild(row);
    wrap.appendChild(act);
    UI.stage.appendChild(wrap);
    const onWx = d => { if (d && d.changed) rerenderHome(cur); };   // the town's name arrives a moment after the location
    SB.bus.on('weather', onWx);
    cur.cleanup = () => { cleanupTimers(cur); SB.bus.off('weather', onWx); };
  };

  // v0.3.0 Home: the Sky Circuit (boss ladder) with the Deck Power gate in plain words
  function circuitPanel() {
    const st = meta(), c = circuitNow(), power = deckPower();
    const p = h('div', 'circuit panel ornate');
    if (!c) return p;
    const stg = c.next.stage, total = SB.LADDER.length;
    const arch = isArch(c.next.leader);
    if (arch) {
      // v0.5.0 phase 2: after the Sky Circuit, the Archon Courts
      p.appendChild(fit('Archon Courts \u00b7 ' + c.next.place.split(':')[0], { max: 16, min: 12, lines: 1, cls: 'dela gold' }));
      p.appendChild(fit('The Archons rule the cosmos through the zodiac. Each expedition can end with one of them, and every Archon you beat wins its sign back for humanity. Archons beaten: ' + Math.max(0, (st.ladder.cleared | 0) - total) + ' of 12.', { max: 13, min: 12, lines: 4 }));
    } else {
      p.appendChild(fit('Sky Circuit · ' + (stg <= total ? 'Stage ' + stg + ' of ' + total : 'Encore ' + (stg - total)), { max: 16, min: 12, lines: 1, cls: 'dela gold' }));
      p.appendChild(fit('The troupe\u2019s friendly tournament. Each stage ends with a boss fight against one of your friends. Stages beaten: ' + (st.ladder.cleared | 0) + '.', { max: 13, min: 12, lines: 3 }));
    }
    const row = h('div', 'cp-row');
    row.appendChild(h('div', 'cp-face', portrait(c.next.leader, 'idle', 'face')));
    const tx = h('div', 'cp-text');
    tx.appendChild(fit('Next boss: ' + heroLike(c.next.leader).name + (isArch(c.next.leader) ? ', ' + c.next.place.split(':')[0] : ' at the ' + c.next.place), { max: 14, min: 12, lines: 2, cls: 'cyan' }));
    const need = c.next.need, pct = need ? Math.min(100, Math.round(power / need * 100)) : 100;
    tx.appendChild(fit('Your Deck Power: ' + power + (need ? ' of ' + need + ' needed' : ''), { max: 14, min: 12, lines: 1, cls: c.next.ready ? 'gold' : '' }));
    const bar = h('div', 'cp-bar' + (c.next.ready ? ' ready' : '')); bar.appendChild(h('div', 'cp-fill')); bar.firstChild.style.width = pct + '%'; tx.appendChild(bar);
    row.appendChild(tx); p.appendChild(row);
    if (c.next.ready) p.appendChild(fit('You\u2019re strong enough. Win an expedition\u2019s boss fight to clear this stage.', { max: 13, min: 12, lines: 2, cls: 'gold' }));
    else if (c.next.locked) p.appendChild(fit(heroLike(c.next.leader).name + ' hasn\u2019t reached the sky yet. Until it does, expeditions end with a rematch against ' + firstName(c.leader) + '.', { max: 13, min: 12, lines: 3 }));
    else p.appendChild(fit('Not yet: this stage opens at Deck Power ' + need + '. Until then, expeditions end with a rematch against ' + firstName(c.leader) + '. Grow your power by catching creatures (they replace loaners) and merging copies into tier 2 and 3.', { max: 13, min: 12, lines: 4 }));
    return p;
  }
  // The sky card's first block: what today's sky and weather do, in plain words
  function skyExplain(sky, wx) {
    const box = h('div', 'sc-explain');
    box.appendChild(fit('What today\u2019s sky does in your game', { max: 14, min: 12, lines: 1, cls: 'gold' }));
    const roamEl = sky.roamElement, lin = roamEl && SB.LINEAGE_BY_ELEMENT[roamEl];
    const lines = [];
    lines.push(lin ? 'You\u2019ll meet more ' + label(lin) + ' creatures (' + roamEl + ') on expeditions today.' : 'Every kind of creature roams evenly today.');
    lines.push(sky.discountElement ? cap(sky.discountElement) + ' cards cost 1 less Starlight in fights.' : 'No card costs less today (the Moon is among the stars of Ophiuchus).');
    const fav = (SB.battle.WEATHER_FAVOURS || {})[wx && wx.kind];
    const live = !!tryf('weather.status', () => SB.weather.status(today()).live, false);
    lines.push((fav ? 'Weather (' + wx.kind + '): ' + fav + ' creatures get +1 power.' : 'Calm weather: both sides start fights with 1 extra card.') + (live ? '' : ' Set your location in the weather box below for your real weather.'));
    lines.push('The full list is in Today\u2019s sky effects, under this card.');
    lines.forEach(t => box.appendChild(fit('\u2022 ' + t, { max: 13, min: 12, lines: 3 })));
    return box;
  }

  // ---- walkthrough: coach cards, once each (Settings > Replay the walkthrough shows them again) ----
  function coach(key, steps, done) {
    const st = meta(); st.coachSeen = st.coachSeen || {};
    steps = (steps || []).filter(Boolean);
    if (st.coachSeen[key] || !steps.length || !UI.stage) { if (done) done(); return false; }
    st.coachSeen[key] = 1; SB.meta.save();
    UI.coachOpen = true;
    let i = 0, hi = null;
    const ov = h('div', 'coach');
    const card = h('div', 'coach-card');
    ov.appendChild(card); UI.stage.appendChild(ov);
    const unhi = () => { if (hi) hi.classList.remove('coach-hi'); hi = null; };
    const close = () => { unhi(); ov.remove(); UI.coachOpen = false; if (done) done(); };
    const show = () => {
      const sp = steps[i]; unhi();
      const t = typeof sp.target === 'function' ? tryf('coach.target', sp.target, null) : (sp.target ? UI.stage.querySelector(sp.target) : null);
      if (t) { try { t.scrollIntoView({ block: 'center' }); } catch (e) { /* old browser */ } t.classList.add('coach-hi'); hi = t; }
      card.innerHTML = '';
      const head = h('div', 'coach-head');
      if (sp.face) head.appendChild(h('div', 'coach-face', portrait(sp.face, 'idle', 'face')));
      head.appendChild(fit((steps.length > 1 ? (i + 1) + ' of ' + steps.length + ' · ' : '') + sp.title, { max: 15, min: 12, lines: 2, cls: 'gold coach-title' }));
      card.appendChild(head);
      { const d = h('div', 'coach-text'); d.textContent = sp.text; card.appendChild(d); }
      const row = h('div', 'row2 coach-btns');
      if (i < steps.length - 1) {
        row.appendChild(btn('Skip the tour', { cls: 'small', id: 'coach-skip', max: 14, onClick: close }));
        row.appendChild(btn('Next', { cls: 'primary', id: 'coach-next', max: 15, onClick: () => { i++; show(); } }));
      } else row.appendChild(btn('Got it', { cls: 'primary', id: 'coach-done', max: 15, onClick: close }));
      card.appendChild(row);
      let low = true;
      if (t) { const r = t.getBoundingClientRect(), root = UI.stage.getBoundingClientRect(); low = (r.top + r.height / 2 - root.top) < root.height / 2; }
      ov.classList.toggle('top', !low);
      refit(card);
    };
    show();
    return true;
  }
  function coachP(key, steps) { return new Promise(res => coach(key, steps, res)); }
  function homeCoach() {
    if (!meta().tutorialDone) return;
    const lead = meta().leader;
    coach('home', [
      { title: 'Welcome home', face: 'mizore', text: 'This is Home. Here\u2019s a quick tour of what each part means. You can open How to play any time from Home or Settings.', target: '[data-id="howto"]' },
      { title: 'Your leader and the troupe', face: lead, text: 'Your leader brings her Finisher into every fight. The four of you are friends in one idol troupe. Tap a friend to make her your leader once she\u2019s unlocked.', target: '.hero-banner' },
      { title: 'The Sky Circuit: your goal', face: 'tomoe', text: 'Climb the troupe\u2019s friendly tournament. Each expedition ends with a boss fight against one of your friends. Beat her to clear the stage, win Skyglass and a trophy creature, and unlock new leaders.', target: '.circuit' },
      { title: 'Deck Power keeps it balanced', face: 'tomoe', text: 'A new stage only opens when your Deck Power reaches its number, so the next boss always matches your strength. Catch creatures and merge copies to raise it.', target: '.cp-bar' },
      { title: 'Today\u2019s real sky', face: 'vivi', text: 'The Sun, Moon and planets are computed on your phone for today. The first box says in plain words what they do to your game: what roams, what costs less, which element gets stronger.', target: '.sc-explain' },
      { title: 'Live weather', face: 'mizore', text: 'Tap Use my location or search your city. Rain, sun, wind and the rest each boost one element by +1 power in fights.', target: '.weather' },
      { title: 'Start here', face: 'mizore', text: 'Tap Daily expedition: a short trip across a star map with wild fights to catch creatures, a rival, a shrine, and the boss at the end. One daily a day; free expeditions after it.', target: '[data-id="daily"]' }
    ]);
  }
  function mapCoach(exp) {
    const B = exp.boss;
    coach('map', [
      { title: 'The star map', face: 'mizore', text: 'Each expedition is a path of stars. The lit buttons at the bottom are the stars you can travel to next. Pick one.', target: '.mf-row' },
      { title: 'What the stars mean', face: 'mizore', text: 'Wild fight: catch creatures with Bind. Storm front: a wild fight in a storm. Rival: a friend from the troupe tests your deck. Star shrine: heal or take a reward.' },
      { title: 'Your health carries over', face: 'mizore', text: 'Your leader\u2019s health carries from fight to fight on this trip. Wild wins and shrines heal you, and you rest at the gate before the boss.' },
      { title: 'The boss waits at the top', face: B ? B.leader : 'tomoe', text: B ? (B.rematch ? 'This run ends with a rematch against ' + firstName(B.leader) + '. Grow your Deck Power to open the next stage.' : 'This run ends at Stage ' + B.stage + ': ' + firstName(B.leader) + ' at the ' + B.place + '. Beat her to clear the stage.') : 'The run ends with a boss fight.' }
    ]);
  }
  function fightCoach(ctx) {
    const lead = ctx.s.p.leader, F = (SB.battle.FINISHERS || {})[lead] || {};
    if (ctx.wild) return coachP('fight-wild', [
      { title: 'Your hand', face: 'mizore', text: 'Each card shows its Starlight cost (top left), Power (bottom left: how hard it hits) and Guard (bottom right: how much damage it can take). Press and hold a card to read it.', target: () => ctx.els.row },
      { title: 'Starlight pays for cards', face: 'mizore', text: 'You get 1 Starlight on turn 1, 2 on turn 2, and so on up to 6. It refills each turn, so spend it.', target: '.bb-star' },
      { title: 'Lanes and Clash!', face: 'mizore', text: 'Tap a card, then one of your three lanes. Then tap Clash!: creatures facing each other hit at the same time, and a creature facing an empty lane hits the leader.', target: () => ctx.els.clash },
      { title: 'The clock and dawn', face: 'mizore', text: 'The ring on Clash! is a turn clock: when it runs out, it clashes for you. Every fight ends at dawn (top of the screen). Wild creatures flee at dawn, so catch them first.', target: '.tb-dawn' },
      ctx.els.bindSlot ? { title: 'Bind to catch', face: 'mizore', text: 'Hit a wild creature until its Guard is half or less: it glows gold. Then tap Bind (costs 1 Starlight). At 0 Guard it shatters and is lost, so tap your own creature to Hold it back when one more hit would be too much.', target: () => ctx.els.bindSlot } : null,
      { title: firstName(lead) + '\u2019s Finisher', face: lead, text: 'This circle is your leader\u2019s Finisher meter. Dealing and taking damage fills it to 10. When it glows, tap it: ' + (F.move || 'her Finisher') + ', ' + (F.text || '') , target: '.bb-face' }
    ]);
    // v0.5.0 phase 2: the first Archon fight explains the Archon's parts
    if (ctx.mode === 'boss' && ctx.s.arch) {
      const A = SB.archons.get(ctx.s.e.leader) || {}, D = A.decree || {};
      return coachP('fight-archon', [
        { title: 'The Archons', face: 'vivi', text: 'The Archons rule the cosmos through the zodiac. Each one holds a sign. Beat it with your bound creatures to win that sign back for humanity.' },
        { title: (A.beast || {}).name || 'The Zodiac beast', face: 'vivi', text: 'Its Zodiac beast holds the middle lane. It fights only a creature facing it and never hits you, but until it falls that lane is blocked.' },
        { title: 'Its sign power', face: 'vivi', text: A.first + ': ' + (A.power || ''), target: '.tb-name' },
        { title: 'Health break and Ascension', face: 'vivi', text: 'The gold mark on its health bar is a break: damage past it is lost that turn. Once it breaks, the Archon ascends and gets 1 more Starlight every turn. Dawn comes at turn ' + ctx.s.maxTurns + '.', target: '.hpbar' },
        { title: D.move || 'Its Decree', face: 'vivi', text: 'Its Decree fills like a Finisher and fires the moment it is ready: ' + (D.text || ''), target: '.emeter' }
      ].filter(Boolean));
    }
    if (ctx.mode === 'rival' || ctx.mode === 'boss') return coachP(ctx.mode === 'boss' ? 'fight-boss' : 'fight-rival', [
      { title: ctx.mode === 'boss' ? 'Boss fight' : 'Friendly rival fight', face: ctx.s.e.leader, text: firstName(ctx.s.e.leader) + ' is your friend from the troupe. On stage she leads her own deck against yours. ' + (ctx.mode === 'boss' && ctx.exp && ctx.exp.boss ? (ctx.exp.boss.rematch ? 'This is a rematch; win it for Skyglass while you grow your Deck Power.' : 'Win to clear Stage ' + ctx.exp.boss.stage + ' of the Sky Circuit.') : '') },
      { title: 'How to win', face: ctx.s.e.leader, text: 'Each leader has 20 health. Bring hers to 0, or have more health than her at dawn (turn 8). A tie at dawn goes to her.', target: '.tb-dawn' },
      { title: 'Read her card backs', face: ctx.s.e.leader, text: 'Her face-down cards show which lanes she will play into, never what. Block those lanes, or hit her leader through the open ones.' },
      { title: 'Save your Finisher', face: lead, text: (F.move || 'Your Finisher') + ': ' + (F.text || '') + ' Fire it when it does the most, for example when her lanes are full.', target: '.bb-face' }
    ]);
    return Promise.resolve();
  }

  // =====================================================================
  // HOW TO PLAY: the whole game in plain words (Home and Settings)
  // =====================================================================
  screens.howto = function (cur, params) {
    music('home');
    const from = params.from || 'home';
    const wrap = h('div', 'howto');
    wrap.appendChild(header('How to play', from, from === 'settings' ? 'Settings' : 'Home'));
    const scroll = h('div', 'set-scroll');
    const T = SB.LADDER.map(L => 'Stage ' + L.stage + ', ' + L.place + ': ' + firstName(L.boss) + ' (opens at Deck Power ' + L.needPower + ')').join('. ');
    const FN = SB.battle.FINISHERS || {};
    const S = [
      ['The goal', ['You lead a touring idol troupe of four friends: Vivi, Mizore, Nyx and Tomoe. You catch sky creatures, build a deck of 20 cards, and climb the Sky Circuit, the troupe\u2019s friendly tournament.', 'The girls are friends. In the Sky Circuit they also play rivals and bosses, so you fight decks led by your own friends.']],
      ['The Sky Circuit and Deck Power', ['Each expedition ends with a boss fight. Win your first fight against a stage\u2019s boss to clear the stage: you get Skyglass and a trophy creature, and some stages unlock a new leader.', T + '. After that come the Archon Courts.', 'Deck Power is the strength of your deck (shown on Home and on the Deck screen). The next stage opens only when your Deck Power reaches its number, so a boss never outclasses you. Until then, expeditions end with a rematch of the last boss you beat.', 'To raise Deck Power: catch creatures (each one replaces a weaker loaner card), merge two copies into a tier 2, two tier 2s into a tier 3, and put your best cards in your deck. Keep a mix of cheap and expensive cards: Deck Power counts cost 5 creatures the most, but a deck full of them plays nothing for the first four turns.', 'Each friend fights differently, so bosses have different health: Mizore heals, so she starts with less; a rematch starts with less health than the first fight.']],
      ['The Archons', ['After the Sky Circuit, the troupe faces the Archons, who rule the cosmos through the zodiac. There are twelve, one for each sign, in four courts: Fire, Earth, Air and Water. Each one you beat wins its sign back for humanity.', 'Every Archon fight has the same parts. Its Zodiac beast holds the middle lane: it fights only a creature facing it and never hits you. The Archon\u2019s health has a gold break mark: damage past it is lost that turn, and once it breaks the Archon ascends and gets 1 more Starlight every turn. Its Decree fills like a Finisher and fires the moment it is ready. Dawn comes at turn 10.', 'Each Archon also has one sign power, shown at the start of the fight and on its strip above the board. The live sky matters too: while the Sun is in its sign it has 10% more health, while the Sun stands opposite it has 10% less, and while the Moon is in its sign its Decree starts 4 charged.', 'Each Archon opens at its own Deck Power. For now the Fire Court (Aries, Leo, Sagittarius) and the first two of the Earth Court (Taurus, Virgo) are in the game; the rest are on their way.']],
      ['Leaders', ['Vivi leads from the start. Mizore unlocks when you clear Stage 1 or finish 3 expeditions, Nyx when you clear Stage 2, and Tomoe when you clear Stage 4. Tap a friend in the troupe on Home, or use the Deck screen, to switch.', Object.keys(FN).map(id => firstName(id) + ': ' + FN[id].move + ', ' + FN[id].text).join(' ')]],
      ['Today\u2019s sky', ['The real Sun, Moon and planets are computed on your phone for today\u2019s date. The first box on the sky card says what they do: which creatures roam more, which element costs 1 less Starlight, and what the weather boosts.', 'Season signs follow the calendar; Star signs are the real constellations, 13 with Ophiuchus. The gap between them is the Drift. For more on this, look up tropical vs. sidereal zodiac.', 'Sky events such as full moons, eclipses and meteor showers change fights on their day. Today\u2019s sky effects lists every effect with its number.']],
      ['Live weather', ['Tap Use my location or search your city on Home. Clear or hot: fire +1 power. Clouds or fog: earth +1. Rain or snow: water +1. Wind or storm: air +1. Calm: both sides start with 1 extra card.']],
      ['Expeditions', ['Daily expedition: once a day, builds your streak and has a Sky Bounty. Free expeditions open after the daily.', 'On the star map, tap one of the lit stars to travel. Wild fight and Storm front: catch creatures. Rival: a friend tests your deck. Star shrine: heal or take a reward. Boss: the end of the run.', 'Your health carries from fight to fight. Wild wins and shrines heal you. At the end you keep up to 3 of the creatures you caught.']],
      ['Fights', ['Each side has three lanes. Tap a card, then a lane (or a target for a tactic), then tap Clash!. Both sides reveal and strike at the same time.', 'Cards: Starlight cost in the star at top left, Power bottom left, Guard bottom right, and the tier on a small tag. Press and hold a card to read it.', 'Starlight: 1 on turn 1, one more each turn, up to 6. It refills every turn.', 'In a lane, the two creatures hit each other. A creature facing an empty lane hits the enemy leader.', 'Elements: water beats fire, fire beats air, air beats earth, earth beats water, for +2 damage.', 'A turn clock runs from your second expedition: when the ring empties, it clashes for you. Every fight ends at dawn. In rival and boss fights, more health at dawn wins.']],
      ['Catching', ['Wild creatures can be caught. Bring one\u2019s Guard to half or less (it glows gold), then tap Bind. Bind costs 1 Starlight and never misses a glowing creature.', 'A wild creature at full Guard always survives its first hit with 1 Guard left, so even a strong deck can catch it. After that, a creature at 0 Guard shatters and is lost. Tap your own creature to Hold it: it takes hits but doesn\u2019t strike that turn.']],
      ['The Finisher circle', ['The round portrait at the bottom left is your leader\u2019s Finisher meter. Dealing and taking damage fills it to 10. When it glows, tap it and it fires first in the next Clash. Bosses start you part-charged after you rest at the gate.']],
      ['Merging and the Observatory', ['In the Observatory, tap a card and then a lit partner to merge two copies into the next tier. Every creature card shows its tier on a small tag (Tier 1, Tier 2, Tier 3, Drift, Star); the number in the star corner is its Starlight cost. Two tier 2s with matching sky halves make the rare Drift form. Two identical tier 3s fuse into a Star form (power 9, guard 13, still cost 5, the lineage\u2019s strongest trait). Drift and Star forms are final. The Sky Album shows which halves you have.']]
    ];
    S.forEach(([title, paras]) => {
      const p = h('div', 'set-sec panel');
      p.appendChild(fit(title, { max: 15, min: 12, lines: 2, cls: 'gold dela-s' }));
      paras.forEach(t => { const d = h('div', 'howto-p'); d.textContent = t; p.appendChild(d); });
      scroll.appendChild(p);
    });
    const end = h('div', 'set-sec panel');
    end.appendChild(btn('Replay the walkthrough', { cls: 'gold small', id: 'replay', max: 16, onClick: () => { meta().coachSeen = {}; SB.meta.save(); UI.go('home', { radio: 'Walkthrough reset: each screen shows its tour again.' }); } }));
    scroll.appendChild(end);
    wrap.appendChild(scroll);
    UI.stage.appendChild(wrap);
  };

  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }

  { const _home = screens.home; screens.home = function (cur, params) { _home(cur, params); if (UI.cur === cur && UI.stage.querySelector('.home')) setTimeout(() => { if (UI.cur === cur) homeCoach(); }, 300); }; }
  // Re-render the home screen in place (keeps the scroll), e.g. when live weather arrives.
  function rerenderHome(cur) {
    if (UI.cur !== cur || cur.screen !== 'home' || UI.coachOpen) return;
    const sc = UI.stage.querySelector('.home-scroll');
    const top = sc ? sc.scrollTop : 0;
    UI.go('home', cur.params);
    const sc2 = UI.stage.querySelector('.home-scroll');
    if (sc2) sc2.scrollTop = top;
  }
  function kindName(k) { return tryf('weather.name', () => SB.weather.name(k), cap(k)) || cap(k); }
  function lineageOfElement(el) { const lin = el && SB.LINEAGE_BY_ELEMENT[el]; return lin ? label(lin) + ' line' : null; }
  function geoMessage(e) {
    const m = e && e.message;
    if (m === 'denied') return 'Location is turned off for this site. Allow it in your browser\u2019s site settings, or search for your city instead.';
    if (m === 'timeout') return 'Your phone didn\u2019t answer in time. Try again, or search for your city instead.';
    if (m === 'nogeo') return 'This browser can\u2019t share your location. Search for your city instead.';
    return 'Your phone couldn\u2019t find your location just now. Try again, or search for your city instead.';
  }
  // On the Claude page the frame blocks outside requests and the device location: say so plainly and link the
  // GitHub Pages version, where live weather and location work.
  function liveElsewhere(wrap, short) {
    const n = para(short ? 'Live weather and your location work in the GitHub version of Skybind. On this page, set today\u2019s weather by hand.'
      : 'This Claude page can\u2019t reach the internet or your location, so live weather, \u201cUse my location\u201d and the city search only work in the GitHub version of Skybind. Here, set today\u2019s weather by hand on the home screen.', 'w-status warn live-elsewhere');
    n.dataset.id = 'live-elsewhere';
    wrap.appendChild(n);
    const a = h('a', 'btn cyan small live-link');
    a.href = (SB.weather && SB.weather.PAGES_URL) || 'https://fourier18.github.io/skybind/';
    a.target = '_blank'; a.rel = 'noopener';
    a.dataset.id = 'live-link';
    a.appendChild(fit('Open the GitHub version', { max: 15, min: 12, lines: 1 }));
    a.addEventListener('click', () => { try { SB.log.record('location', { method: 'open-pages', host: SB.weather.host() }); } catch (e) { /* ignore */ } });
    wrap.appendChild(a);
  }
  // "Use my location": asks the device only on this tap, then fetches live weather.
  function useMyLocation(msgEl, after) {
    if (msgEl) { msgEl.classList.remove('hidden'); msgEl.textContent = 'Asking your phone where you are\u2026'; }
    let p;
    try { p = SB.weather.locate(); } catch (e) { p = Promise.reject(e); }
    p.then(() => {
      SB.log.record('setting', { setting: 'location', value: 'gps' });
      if (msgEl) msgEl.textContent = 'Got it. Checking the weather\u2026';
      return SB.weather.refresh({ force: true });
    }).then(() => after && after(), e => { if (msgEl) { msgEl.textContent = geoMessage(e); msgEl.classList.add('danger'); } sfx('error'); });
  }

  function weatherPanel(cur, wx, loading) {
    const wp = h('div', 'weather panel');
    const key = today();
    const stt = tryf('weather.status', () => SB.weather.status(key), null) || { live: false, reason: 'noplace', place: null };
    const kinds = (SB.weather && SB.weather.KINDS) || [{ id: 'mild', name: 'Mild' }];
    const fav = tryf('favours', () => SB.weather.favours(wx.kind), null);
    const wxLine = (tryf('skyBrief', () => SB.battle.explain(SB.battle.effectsFor('wild', null, wx.kind), { mode: 'wild' }), []) || []).find(l => l.kind === 'weather');
    const favLine = fav ? 'In fights: ' + fav + ' creatures +' + ((SB.battle && SB.battle.WEATHER_POWER) || 1) + ' power, and the ' + lineageOfElement(fav) + ' roams more'
      : (wxLine ? 'Calm weather, in fights: ' + wxLine.effect.replace(/ \(.*\)$/, '') : 'Calm weather');
    const msg = para('', 'w-msg hidden');
    if (wx.source === 'live') {
      wp.classList.add('live');
      const wt = h('div', 'w-title');
      wt.appendChild(fit('Weather now: ' + kindName(wx.kind), { max: 17, min: 13, lines: 1, cls: 'dela' }));
      wp.appendChild(wt);
      const bits = [];
      if (typeof wx.temp === 'number') bits.push(Math.round(wx.temp) + '°C');
      if (typeof wx.wind === 'number') bits.push('wind ' + Math.round(wx.wind) + ' m/s');
      bits.push(favLine);
      wp.appendChild(para(bits.join(' · '), 'w-live'));
      const cr = para((tryf('credit', () => SB.weather.credit(key), '') || '') + (loading ? ' · updating\u2026' : ''), 'w-credit');
      cr.dataset.id = 'w-credit';
      wp.appendChild(cr);
      wp.appendChild(para('Live weather never locks: it follows the sky outside, refreshed every 3 hours.', 'w-note'));
      wp.appendChild(btn('Change place', { cls: 'small', id: 'w-place', max: 14, onClick: () => UI.go('settings', { from: 'home' }) }));
      return wp;
    }
    // manual picker, clearly labelled
    const elsewhere = !(tryf('weather.canGoLive', () => SB.weather.canGoLive(), true));
    if (elsewhere) liveElsewhere(wp, true);
    let note;
    if (loading && stt.place) note = 'Checking live weather for ' + stt.place.name + '\u2026';
    else if (stt.reason === 'noplace') note = 'Set your place for live weather, or set today\u2019s weather by hand.';
    else if (stt.reason === 'offline') note = 'You\u2019re offline. Live weather can\u2019t load here; set today\u2019s weather.';
    else note = 'Live weather can\u2019t load here; set today\u2019s weather.';
    const nt = para(note, 'w-status' + (stt.reason && stt.reason !== 'noplace' && !loading ? ' warn' : ''));
    nt.dataset.id = 'w-status';
    if (!elsewhere) wp.appendChild(nt);
    if (elsewhere) { /* no location controls here: they can't work in this frame */ }
    else if (stt.reason === 'noplace') {
      const r = h('div', 'row2');
      r.appendChild(btn('Use my location', { cls: 'cyan small', id: 'w-gps', max: 14, onClick: () => useMyLocation(msg, () => rerenderHome(cur)) }));
      r.appendChild(btn('Search a city', { cls: 'small', id: 'w-city', max: 14, onClick: () => UI.go('settings', { from: 'home' }) }));
      wp.appendChild(r);
      wp.appendChild(msg);
    } else if (!loading) {
      const r = h('div', 'row2');
      r.appendChild(btn('Try live weather again', { cls: 'cyan small', id: 'w-retry', max: 14, short: 'Try again', onClick: () => {
        nt.textContent = 'Checking live weather\u2026';
        const pr = tryf('weather.refresh', () => SB.weather.refresh({ force: true }), null);
        if (pr && pr.then) pr.then(() => rerenderHome(cur)); else rerenderHome(cur);
      } }));
      r.appendChild(btn('Change place', { cls: 'small', id: 'w-place', max: 14, onClick: () => UI.go('settings', { from: 'home' }) }));
      wp.appendChild(r);
    }
    const curK = kinds.find(k => k.id === wx.kind) || { name: cap(wx.kind) };
    const wt = h('div', 'w-title');
    wt.appendChild(fit(wx.locked ? 'Weather today: ' + curK.name + ' · locked' : 'Today\u2019s weather: tap one to set it', { max: 15, min: 12, lines: 1 }));
    wp.appendChild(wt);
    wp.appendChild(para(wx.locked ? favLine + '. Set by you; it stays until tomorrow.' : 'Your choice locks for the day, so pick what the sky outside shows.', 'w-note'));
    const grid = h('div', 'w-grid');
    kinds.forEach(k => {
      const b = btn(k.name, { cls: 'small wbtn' + (k.id === wx.kind ? ' on' : ''), max: 14, disabled: wx.locked && k.id !== wx.kind, id: 'w-' + k.id, onClick: () => {
        if (weatherToday().locked) return;
        const ok = tryf('weather.set', () => SB.weather.set(today(), k.id), false);
        if (ok) { SB.log.record('setting', { setting: 'weather', value: k.id, date: today() }); }
        rerenderHome(cur);
      } });
      grid.appendChild(b);
    });
    wp.appendChild(grid);
    return wp;
  }

  // ---------- today's sky, explained (v0.2.0, sky agent) ----------
  // One plain line per effect, with the numbers battle.js and expedition.js apply (SB.expedition.skyBrief,
  // SB.battle.explain / cardSky / skyResult). Its own small stylesheet is added once at run time, so this
  // part needs no edit in styles.css (the visual pass can move these rules there).
  const SKX_CSS = [
    '.skx { display: flex; flex-direction: column; gap: 7px; }',
    '.skx-tip { font-weight: 800; font-size: 14px; line-height: 1.3; color: var(--goldHi); }',
    '.skx-note { font-size: 13px; line-height: 1.3; color: var(--inkDim); font-weight: 500; }',
    '.skx-sec { font-weight: 800; font-size: 12px; line-height: 1.3; color: var(--cyan); letter-spacing: .04em; margin-top: 2px; }',
    '.skx-row { display: flex; gap: 8px; align-items: flex-start; text-align: left; }',
    '.skx-ico { flex: 0 0 22px; width: 22px; height: 22px; margin-top: 1px; }',
    '.skx-ico svg { display: block; width: 100%; height: 100%; }',
    '.skx-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }',
    '.skx-c { font-weight: 800; color: var(--goldHi); }',
    '.skx-row.foe .skx-c { color: var(--magenta); }',
    '.skx-e { font-size: 13px; line-height: 1.3; font-weight: 500; color: var(--ink); overflow-wrap: anywhere; }',
    '.skx-sheet { width: 100%; height: 100%; display: flex; flex-direction: column; gap: 4px; text-align: left; }',
    '.skx-head { flex: 0 0 44px; display: flex; align-items: center; gap: 8px; }',
    '.skx-head > [data-fit] { flex: 1; min-width: 0; }',
    '.skx-head > .btn { flex: 0 0 92px; }',
    '.skx-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; padding: 0 2px 2px; -webkit-overflow-scrolling: touch;',
    '  border-top: 1px solid rgba(255, 201, 60, .35); padding-top: 4px; }',
    '.skx-list > * { flex-shrink: 0; }',
    '.skx-row.compact { gap: 6px; }',
    '.skx-row.compact .skx-ico { flex-basis: 18px; width: 18px; height: 18px; }',
    '.skx-row.compact .skx-e { font-size: 13px; line-height: 1.3; }',
    '.skx-help { font-size: 13px; line-height: 1.3; font-weight: 800; color: var(--cyan); }',
    '.skx-help.foe { color: var(--magenta); font-weight: 500; }',
    '.card .skx-badge { position: absolute; z-index: 7; top: -6px; right: -6px; min-width: 20px; height: 16px; padding: 0 3px; border-radius: 8px;',
    '  background: #0B0F2E; border: 1.5px solid #B6FF6B; color: #B6FF6B; font: 800 11px/13px var(--label); text-align: center; pointer-events: none;',
    '  box-shadow: 0 0 6px rgba(182, 255, 107, .6); white-space: nowrap; }',
    '.card .skx-badge.cost { border-color: var(--cyan); color: var(--cyan); box-shadow: 0 0 6px rgba(34, 230, 255, .6); }',
    '.card.size-lane .skx-badge { top: 3px; right: auto; left: 25px; }',
    '.bt-mid.skx-tap { cursor: pointer; padding-right: 50px; }',
    '.bt-mid .skx-more { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); font: 800 12px/16px var(--label); color: #0B0F2E;',
    '  background: var(--gold); border-radius: 8px; padding: 0 6px; pointer-events: none; }'
  ].join('\n');
  function skxCss() {
    if (typeof document === 'undefined' || document.getElementById('skx-css')) return;
    const st = document.createElement('style'); st.id = 'skx-css'; st.textContent = SKX_CSS; document.head.appendChild(st);
  }
  function isGentleExp(exp) { return exp ? !!tryf('isGentle', () => SB.expedition.isGentle(exp), false) : (meta().expeditionsDone | 0) === 0; }
  function skyBriefFor(sky, weather, o) { return tryf('skyBrief', () => SB.expedition.skyBrief(sky, weather, o || {}), null); }
  function skxRow(l, compact) {
    const r = h('div', 'skx-row' + (l.who === 'foe' ? ' foe' : '') + (compact ? ' compact' : ''));
    r.dataset.id = 'skx-' + l.id;
    r.innerHTML = '<span class="skx-ico">' + icon(l.icon) + '</span>';
    const t = h('div', 'skx-t');
    if (compact) {   // one wrapping line: "Rain: water creatures +1 power ..."
      const e = h('div', 'ptext skx-e', '<b class="skx-c">' + esc(l.cause) + ':</b> ' + esc(l.effect));
      t.appendChild(e);
    } else {
      t.appendChild(fit(l.cause, { max: 14, min: 12, lines: 2, cls: 'skx-c' }));
      t.appendChild(para(cap(l.effect), 'skx-e'));
    }
    r.appendChild(t);
    return r;
  }
  // Which of the player's cards the day favours: "Good picks today: water creatures (+1 power) ..." + deck count.
  function skyPicks(lines, deck) {
    const up = {}, cheap = {};
    (lines || []).forEach(l => {
      if (l.who === 'foe') return;
      Object.keys(l.power || {}).forEach(el => { up[el] = (up[el] || 0) + l.power[el]; });
      Object.keys(l.cost || {}).forEach(el => { if (l.cost[el] < 0) cheap[el] = (cheap[el] || 0) - l.cost[el]; });
    });
    const els = Object.keys(up).concat(Object.keys(cheap).filter(e => !(e in up)));
    if (!els.length) return null;
    const bits = els.map(el => (SB.ELEMENTS[el] ? SB.ELEMENTS[el].name.toLowerCase() : el) + ' creatures (' + [up[el] ? '+' + up[el] + ' power' : '', cheap[el] ? cheap[el] + ' less Starlight' : ''].filter(Boolean).join(', ') + ')');
    let n = 0;
    (deck || []).forEach(x => { const d = def(x && (x.cardId || x)); if (d.kind === 'creature' && els.indexOf(d.element) >= 0) n++; });
    return { text: 'Good picks today: ' + bits.join(', ') + '.', count: n, els };
  }
  // The "Today's sky" panel (Home and the expedition start): every effect, then what it means for your deck.
  function skyPanel(sky, weather, o) {
    o = o || {};
    skxCss();
    const gentle = o.gentle != null ? o.gentle : isGentleExp(o.exp || null);
    const b = skyBriefFor(sky, weather, { gentle, daily: o.daily, mode: 'any' });
    const p = h('div', 'skx panel');
    p.dataset.id = 'sky-effects';
    p.appendChild(fit(o.title || 'Today\u2019s sky effects', { max: 16, min: 13, lines: 1, cls: 'gold dela-s' }));
    if (!b) { p.appendChild(para('The sky engine is warming up.', 'skx-note')); return p; }
    const deck = tryf('deckInstances', () => SB.meta.deckInstances(), []) || [];
    const pk = skyPicks(b.fight, deck);
    if (pk) p.appendChild(para(pk.text + (pk.count ? ' ' + pk.count + ' card' + (pk.count > 1 ? 's' : '') + ' in your deck gain' + (pk.count > 1 ? '' : 's') + ' from it.' : ''), 'skx-tip'));
    if (gentle) p.appendChild(para('Your first expedition: every effect below is on, but its power boosts help only your creatures, never the wild ones or rivals.', 'skx-note'));
    const sec = (title, list) => { if (!list || !list.length) return; p.appendChild(para(title, 'skx-sec')); list.forEach(l => p.appendChild(skxRow(l))); };
    sec('In every fight', b.fight);
    sec('On the expedition', b.trip);
    sec('What you catch', b.catch);
    sec('The other planets', b.other);
    return p;
  }

  // ---------- sky events (agent F: skyDay.events, SB.sky.upcoming, SB.sky.effects; all optional) ----------
  function dk(x) { return x ? String(x).slice(0, 10) : null; }
  function humanKind(k) { return cap(String(k || 'sky event').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').toLowerCase()); }
  function effText(f) {
    if (!f) return '';
    if (typeof f === 'string') return f;
    if (Array.isArray(f)) return f.map(x => typeof x === 'string' ? x : (x && (x.text || x.name)) || '').filter(Boolean).join(' · ');
    if (typeof f === 'object') return typeof f.text === 'string' ? f.text : Array.isArray(f.lines) ? f.lines.join(' · ') : Array.isArray(f.banners) ? f.banners.join(' · ') : '';
    return '';
  }
  function evList(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.filter(e => e && typeof e === 'object' && (e.name || e.text || e.kind)).map(e => {
      const start = dk(e.start || e.dateKey || e.at || e.date);
      const name = e.name || humanKind(e.kind);
      let text = e.text || effText(e.effects);
      // F's texts open with a short title ("New Moon: ...") that repeats the name: drop it.
      const m = /^([^:]{2,40}):\s+(.+)$/.exec(text || '');
      if (m && m[1].split(' ')[0].toLowerCase() === name.split(' ')[0].toLowerCase()) text = m[2].charAt(0).toUpperCase() + m[2].slice(1);
      return { id: e.id || ((e.kind || 'ev') + ':' + start), kind: e.kind || null, name, text, start, end: dk(e.end) };
    });
  }
  function dateRange(a, b) { if (!a) return ''; return (!b || b === a) ? U.shortDate(a) : U.shortDate(a) + ' – ' + U.shortDate(b); }
  const evNames = {};   // event id -> name, for sky-mark badges
  function noteNames(list) { list.forEach(e => { if (e.id) evNames[e.id] = e.name; }); return list; }
  function eventsBox(sky, todays) {
    noteNames(todays);
    const box = h('div', 'sc-evbox');
    box.appendChild(fit(todays.length > 1 ? 'Sky events today' : 'Sky event today', { max: 14, min: 12, lines: 1, cls: 'dela-s' }));
    todays.forEach(e => {
      const r = h('div', 'ev-row');
      r.appendChild(fit(e.name, { max: 16, min: 12, lines: 2, cls: 'ev-name' }));
      if (e.start && e.end && e.end !== e.start) r.appendChild(para(dateRange(e.start, e.end), 'ev-date'));
      if (e.text) r.appendChild(para(e.text, 'ev-text'));
      box.appendChild(r);
    });
    if (!todays.some(e => e.text) && SB.sky && typeof SB.sky.effects === 'function') {
      const t = effText(tryf('sky.effects', () => SB.sky.effects(sky), null));
      if (t) box.appendChild(para('In the game today: ' + t, 'ev-text'));
    }
    return box;
  }
  let upCache = { key: null, list: [] };
  function upcomingSky() {
    if (!SB.sky || typeof SB.sky.upcoming !== 'function') return [];
    const t = today();
    const key = t + '|' + JSON.stringify(settings().test || {});
    if (upCache.key === key) return upCache.list;
    const sky = skyToday();
    const nowIds = new Set(evList(sky && sky.events).map(e => e.id));
    let list = evList(tryf('sky.upcoming', () => SB.sky.upcoming(t, 180), []));
    list = list.filter(e => !nowIds.has(e.id) && (!e.start || e.start >= t)).sort((a, b) => String(a.start).localeCompare(String(b.start))).slice(0, 5);
    noteNames(list);
    upCache = { key, list };
    return list;
  }
  function upcomingPanel() {
    const list = upcomingSky();
    if (!list.length) return null;
    const p = h('div', 'upcoming panel');
    p.appendChild(fit('Upcoming sky', { max: 15, min: 12, lines: 1, cls: 'gold dela-s' }));
    list.forEach(e => {
      const r = h('div', 'up-row');
      const d = h('div', 'up-date'); d.appendChild(fit(e.start ? U.shortDate(e.start) : 'Soon', { max: 13, min: 12, lines: 1 })); r.appendChild(d);
      const tx = h('div', 'up-text');
      tx.appendChild(fit(e.name + (e.end && e.end !== e.start ? ' · to ' + U.shortDate(e.end) : ''), { max: 14, min: 12, lines: 2, cls: 'up-name' }));
      if (e.text) tx.appendChild(para(e.text, 'up-desc'));
      r.appendChild(tx);
      p.appendChild(r);
    });
    return p;
  }

  function driftGauge(sky) {
    const pd = (sky.drift && sky.drift.precessionDeg) || 24.1;
    const offs = (sky.drift && sky.drift.offsets) || {};
    const cx = 50, cy = 50, R1 = 44, R2 = 33;
    const pt = (r, deg) => { const a = (deg - 90) * Math.PI / 180; return [(cx + r * Math.cos(a)).toFixed(2), (cy + r * Math.sin(a)).toFixed(2)]; };
    let s = '<svg class="gauge" viewBox="0 0 100 100" aria-label="Drift gauge">';
    s += '<circle cx="50" cy="50" r="' + R1 + '" fill="none" stroke="#FFC93C" stroke-width="1.5" opacity=".9"/>';
    s += '<circle cx="50" cy="50" r="' + R2 + '" fill="none" stroke="#22E6FF" stroke-width="1.5" opacity=".9"/>';
    for (let i = 0; i < 12; i++) { const a = pt(R1 - 4, i * 30), b = pt(R1 + 3, i * 30); s += '<line x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '" stroke="#FFC93C" stroke-width="' + (i === 0 ? 3 : 1.4) + '"/>'; }
    // the star ring, offset by the Drift; each constellation's own offset where known
    const ids = Object.keys(SB.LINEAGES);
    for (let i = 0; i < 12; i++) {
      const sid = SB.SIGNS[i].id; const o = offs[sid] != null ? offs[sid] : pd;
      const deg = i * 30 + o; const a = pt(R2 - 3, deg), b = pt(R2 + 4, deg);
      s += '<line x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '" stroke="#22E6FF" stroke-width="' + (i === 0 ? 3 : 1.2) + '"/>';
    }
    const o0 = offs.aries != null ? offs.aries : pd;
    const a1 = pt(39, 0), a2 = pt(39, o0);
    s += '<path d="M' + a1[0] + ' ' + a1[1] + ' A39 39 0 0 1 ' + a2[0] + ' ' + a2[1] + '" fill="none" stroke="#FF2FB3" stroke-width="5" stroke-linecap="round"/>';
    s += '<text x="50" y="47" text-anchor="middle" font-family="Dela Gothic One, Arial Black" font-size="13" fill="#FFF0A8">' + pd.toFixed(1) + '°</text>';
    s += '<text x="50" y="60" text-anchor="middle" font-family="M PLUS Rounded 1c, sans-serif" font-weight="800" font-size="7" fill="#C9C3FF">DRIFT</text>';
    void ids;
    return s + '</svg>';
  }

  function copyLine(line, fb, okMsg) {
    let done = false;
    const show = () => {
      fb.classList.remove('hidden'); fb.innerHTML = '';
      const inp = h('input', 'share-input'); inp.readOnly = true; inp.value = line;
      fb.appendChild(inp);
      fb.appendChild(fit('Press and hold to copy', { max: 13, min: 12, lines: 1, cls: 'gold' }));
      setTimeout(() => { try { inp.focus(); inp.select(); inp.setSelectionRange(0, line.length); } catch (e) { /* none */ } }, 0);
      refit(fb);
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(line).then(() => { done = true; fb.classList.remove('hidden'); fb.innerHTML = ''; fb.appendChild(fit(okMsg || 'Copied! Paste it in your group chat.', { max: 14, min: 12, lines: 1, cls: 'gold' })); refit(fb); sfx('coin'); }).catch(show);
      } else show();
    } catch (e) { if (!done) show(); }
  }

  // =====================================================================
  // EXPEDITIONS
  // =====================================================================
  function expIndex() { return (meta().expeditionsDone | 0) + 1; }
  function clockSecsFor(exp) {
    if (!settings().clock) return 0;
    const n = exp && exp._index ? exp._index : expIndex();
    if (n <= 1) return 0;
    return n <= 3 ? 30 : 20;
  }
  function startExpedition(daily) {
    const st = meta();
    if (st.current && !st.current.done) { UI.go('map'); return; }
    settleStale();
    if (daily && SB.meta.dailyDone()) return;
    const sky = skyToday(), wx = weatherToday();
    const deck = SB.meta.deckInstances();
    const exp = tryf('expedition.create', () => SB.expedition.create({
      dateKey: today(), daily: !!daily, skyDay: sky, weather: wx.kind, firstRun: (st.expeditionsDone | 0) === 0,
      expeditionIndex: expIndex(), deckRating: tryf('deckRating', () => SB.cards.deckRating(deck), 0)
    }), null);
    if (!exp) { warn('startExpedition', 'expedition.create failed'); return; }
    exp._index = expIndex();
    exp._weather = wx.kind;
    exp.boss = tryf('pickBoss', () => SB.expedition.pickBoss(st.ladder.cleared | 0, deckPower(), st.leader), null);
    SB.meta.setCurrent(exp);
    sfx('coin');
    UI.go('skybrief', { fresh: true });   // what today's sky and weather do on this run, then the map
  }

  // ---------- TODAY'S SKY: shown as an expedition starts (and from the map's Sky effects button) ----------
  screens.skybrief = function (cur, params) {
    music('map');
    const exp = meta().current;
    if (!exp) { UI.go('home'); return; }
    const sky = tryf('sky.day', () => SB.sky.day(exp.skyKey || exp.dateKey), null) || skyToday();
    const weather = exp.weather || exp._weather || weatherToday().kind;
    const wrap = h('div', 'odds skybrief');
    wrap.appendChild(header(params.fresh ? 'Today\u2019s sky' : 'Sky on this run', 'map', 'Map'));
    const scroll = h('div', 'odds-scroll');
    scroll.appendChild(skyPanel(sky, weather, { exp, daily: !!exp.daily, title: (exp.daily ? 'Daily' : 'Free') + ' expedition · ' + kindName(weather) }));
    wrap.appendChild(scroll);
    const foot = h('div', 'res-foot');
    foot.appendChild(btn(params.fresh ? 'Set off' : 'Back to the map', { cls: 'primary big', id: 'skybrief-go', max: 20, onClick: () => UI.go('map', params.fresh ? { fresh: true } : {}) }));
    wrap.appendChild(foot);
    UI.stage.appendChild(wrap);
  };

  // ---------- MAP ----------
  screens.map = function (cur, params) {
    music('map');
    const exp = meta().current;
    if (!exp) { UI.go('home'); return; }
    if (exp.done) { UI.go('results'); return; }
    if (exp._battle) { // resume a fight in progress
      const nd = findNode(exp, exp._battle.nodeId);
      if (nd) { UI.go('battle', { exp, node: nd, resume: exp._battle.s }); return; }
      delete exp._battle;
    }
    if (exp._shrine) { const nd = findNode(exp, exp._shrine); if (nd) { UI.go('shrine', { node: nd }); return; } delete exp._shrine; }
    if (exp.pos && Array.isArray(exp.finished)) {   // a node entered but not finished (page closed mid-node): go back in
      const cn = exp.steps[exp.pos.step] && exp.steps[exp.pos.step][exp.pos.index];
      if (cn && exp.finished.indexOf(cn.id) < 0) { launchNode(exp, cn); return; }
    }
    const wrap = h('div', 'map');
    const hd = header((exp.daily ? 'Daily' : 'Free') + ' expedition', 'home');
    wrap.appendChild(hd);
    const steps = exp.steps.length;
    const curStep = exp.pos ? exp.pos.step + 1 : 0;
    const stats = h('div', 'map-stats');
    const stat = (cls, ic, txt) => { const d = h('div', 'mstat ' + cls, '<span class="si">' + ic + '</span>'); d.appendChild(fit(txt, { max: 14, min: 12, lines: 1 })); return d; };
    stats.appendChild(stat('health', '<span class="heart">♥</span>', exp.hp + '/' + (exp.maxHp || 20)));
    stats.appendChild(stat('binds', icon('bind'), 'Binds ' + exp.binds));
    stats.appendChild(stat('step', '', 'Step ' + Math.min(curStep + 1, steps) + '/' + steps));
    stats.appendChild(stat('earned', icon('skyglass'), '+' + (exp.earned | 0)));
    wrap.appendChild(stats);
    const tipLine = params.radio || (exp._index === 2 && SB.meta.tip('exp2map') ? 'Expedition two! The turn clock starts, and sky boosts now help foes too.' : null) ||
      (params.fresh && exp._index === 1 && SB.meta.tip('map1') ? 'Pick a star to travel to. Wild fights let you Bind. The boss waits at the top.' : null);
    if (tipLine) wrap.appendChild(radioBar(tipLine));
    const mapBox = h('div', 'map-box');
    wrap.appendChild(mapBox);
    const choiceNodes = (tryf('choices', () => SB.expedition.choices(exp), []) || []).slice();
    const nextRow = exp.steps[curStep] || [];
    choiceNodes.sort((x, y) => nextRow.indexOf(x) - nextRow.indexOf(y));   // left to right, as drawn
    const foot = h('div', 'map-foot');
    const ftop = h('div', 'mf-top');
    const fl = h('div', 'mf-label'); fl.appendChild(fit(choiceNodes.length ? 'Choose your next star' : 'No path onward', { max: 14, min: 12, lines: 1, cls: 'gold', short: choiceNodes.length ? 'Next star' : 'No path' })); ftop.appendChild(fl);
    const skyB = btn('Sky effects', { cls: 'gold small', id: 'map-sky', max: 14, short: 'Sky', onClick: () => UI.go('skybrief', { from: 'map' }) });
    skyB.style.flexBasis = '104px';
    ftop.appendChild(skyB);
    const oddsB = btn('Today\u2019s odds', { cls: 'cyan small', id: 'map-odds', max: 14, short: 'Odds', onClick: () => UI.go('odds', { from: 'map' }) });
    oddsB.style.flexBasis = '104px';
    ftop.appendChild(oddsB);
    foot.appendChild(ftop);
    const row = h('div', 'mf-row');
    const rivalId = exp.boss ? (['nyx', 'mizore', 'vivi', 'tomoe'].find(id => id !== exp.boss.leader && id !== meta().leader) || 'nyx') : 'nyx';
    const NAMES = { wild: 'Wild fight', rival: 'Rival: ' + firstName(rivalId), shrine: 'Star shrine', storm: 'Storm front', boss: (exp.boss && exp.boss.rematch ? 'Rematch: ' : 'Boss: ') + bossName(exp) };
    const sides = choiceNodes.length === 2 ? ['Left', 'Right'] : choiceNodes.length === 3 ? ['Left', 'Middle', 'Right'] : [];
    const dupes = choiceNodes.some((n, i) => choiceNodes.findIndex(m => m.type === n.type) !== i);
    choiceNodes.forEach((nd, i) => row.appendChild(btn((dupes && sides[i] ? sides[i] + ': ' : '') + (NAMES[nd.type] || cap(nd.type)), { short: NAMES[nd.type] || cap(nd.type), cls: nd.type === 'boss' ? 'primary' : nd.type === 'shrine' ? 'gold' : nd.type === 'rival' ? 'magenta' : '', id: 'node-' + nd.id, max: 15, onClick: () => pickNode(exp, nd) })));
    if (!choiceNodes.length) row.appendChild(btn('See results', { cls: 'primary', onClick: () => { exp.done = true; exp.result = exp.result || 'complete'; SB.meta.setCurrent(exp); UI.go('results'); } }));
    foot.appendChild(row);
    wrap.appendChild(foot);
    UI.stage.appendChild(wrap);
    const draw = () => { mapBox.innerHTML = drawMap(exp, choiceNodes, mapBox.clientHeight || 300); mapBox.querySelectorAll('[data-node]').forEach(g => g.addEventListener('click', () => { const nd = choiceNodes.find(n => n.id === g.dataset.node); if (nd) { sfx('tap'); pickNode(exp, nd); } })); };
    requestAnimationFrame(draw);
    cur.onLayout = draw;
  };
  function findNode(exp, id) { for (const st of exp.steps) for (const n of st) if (n.id === id) return n; return null; }
  function nodeIndex(exp, nd) { for (let s = 0; s < exp.steps.length; s++) { const i = exp.steps[s].indexOf(nd); if (i >= 0) return { step: s, index: i }; const j = exp.steps[s].findIndex(n => n.id === nd.id); if (j >= 0) return { step: s, index: j }; } return null; }
  function drawMap(exp, choices, H) {
    const steps = exp.steps, n = steps.length;
    H = Math.max(240, H);
    const top = 30, bot = 34;
    const pos = {};
    steps.forEach((st, si) => {
      const y = H - bot - (H - top - bot) * (n === 1 ? 0 : si / (n - 1));
      st.forEach((nd, j) => {
        const jit = ((U.hash(nd.id) % 29) - 14);
        const x = st.length === 1 ? W / 2 : 46 + (W - 92) * (j / (st.length - 1)) + jit * 0.6;
        pos[nd.id] = [x, y + ((U.hash(nd.id + 'y') % 13) - 6)];
      });
    });
    const curId = exp.pos ? steps[exp.pos.step][exp.pos.index].id : null;
    const choiceIds = new Set(choices.map(c => c.id));
    let s = '<svg class="map-svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '">';
    // faint background stars
    for (let i = 0; i < 40; i++) { const r = U.rng(U.hash(exp.id + i)); s += '<circle cx="' + (r() * W).toFixed(1) + '" cy="' + (r() * H).toFixed(1) + '" r="' + (0.6 + r() * 1.2).toFixed(1) + '" fill="#EAF6FF" opacity="' + (0.25 + r() * 0.4).toFixed(2) + '"/>'; }
    steps.forEach((st, si) => st.forEach(nd => (nd.links || []).forEach(li => {
      const nx = steps[si + 1] && steps[si + 1][li]; if (!nx) return;
      const a = pos[nd.id], b = pos[nx.id];
      const walked = nd.visited && nx.visited;
      const open = nd.id === curId && choiceIds.has(nx.id);
      s += '<line x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + b[0].toFixed(1) + '" y2="' + b[1].toFixed(1) + '" stroke="' + (walked ? '#FFC93C' : open ? '#22E6FF' : '#8F86D9') + '" stroke-width="' + (walked ? 3 : open ? 2.5 : 1.3) + '" ' + (open ? 'stroke-dasharray="6 4"' : '') + ' opacity="' + (walked || open ? 1 : 0.55) + '"/>';
    })));
    if (!exp.pos) { // start point under the first step
      const sx = W / 2, sy = H - 10;
      steps[0].forEach(nd => { const b = pos[nd.id]; s += '<line x1="' + sx + '" y1="' + sy + '" x2="' + b[0].toFixed(1) + '" y2="' + b[1].toFixed(1) + '" stroke="#22E6FF" stroke-width="2.5" stroke-dasharray="6 4"/>'; });
      s += '<circle cx="' + sx + '" cy="' + sy + '" r="5" fill="#FFC93C"/>';
    }
    const COL = { wild: '#22E6FF', rival: '#FF2FB3', shrine: '#FFC93C', storm: '#EAF6FF', boss: '#FF4A2E' };
    const LBL = { wild: 'Wild', rival: 'Rival', shrine: 'Shrine', storm: 'Storm', boss: 'Boss' };
    steps.forEach(st => st.forEach(nd => {
      const [x, y] = pos[nd.id]; const c = COL[nd.type] || '#fff';
      const isChoice = choiceIds.has(nd.id), isCur = nd.id === curId;
      const r = nd.type === 'boss' ? 17 : 12;
      s += '<g class="mnode' + (isChoice ? ' choice' : '') + (nd.visited ? ' visited' : '') + '" ' + (isChoice ? 'data-node="' + esc(nd.id) + '"' : '') + ' transform="translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')">';
      if (isChoice) s += '<circle r="' + (r + 9) + '" fill="' + c + '" opacity=".22" class="halo"/><circle r="' + (r + 14) + '" fill="transparent"/>';
      s += '<path d="' + starPath(nd.type === 'boss' ? 8 : nd.type === 'rival' ? 6 : nd.type === 'shrine' ? 4 : 5, r, r * 0.48) + '" fill="' + (nd.visited ? '#FFC93C' : c) + '" stroke="#0B0F2E" stroke-width="2" opacity="' + (nd.visited || isChoice || isCur ? 1 : 0.6) + '"/>';
      if (isCur) s += '<circle r="' + (r + 5) + '" fill="none" stroke="#FFF0A8" stroke-width="2.5"/>';
      s += '<text y="' + (r + 13) + '" text-anchor="middle" font-family="M PLUS Rounded 1c, sans-serif" font-weight="800" font-size="11" fill="' + (isChoice ? '#FFFFFF' : '#C9C3FF') + '">' + (LBL[nd.type] || nd.type) + '</text>';
      s += '</g>';
    }));
    return s + '</svg>';
  }
  function starPath(pts, R, r) { let d = ''; for (let i = 0; i < pts * 2; i++) { const rr = i % 2 ? r : R; const a = Math.PI * i / pts - Math.PI / 2; d += (i ? 'L' : 'M') + (rr * Math.cos(a)).toFixed(2) + ' ' + (rr * Math.sin(a)).toFixed(2); } return d + 'Z'; }
  function pickNode(exp, nd) {
    const step = exp.pos ? exp.pos.step + 1 : 0;
    const idx = exp.steps[step] ? exp.steps[step].findIndex(n => n.id === nd.id) : -1;
    if (idx < 0) return;
    const node = tryf('expedition.enter', () => SB.expedition.enter(exp, idx), null) || nd;
    SB.meta.setCurrent(exp);
    launchNode(exp, node);
  }
  function launchNode(exp, node) {
    if (node.type === 'shrine') { exp._shrine = node.id; SB.meta.setCurrent(exp); UI.go('shrine', { node }); return; }
    const cfg = tryf('battleConfig', () => SB.expedition.battleConfig(exp, node, { leader: meta().leader, deck: SB.meta.deckInstances() }), null);
    if (!cfg) { warn('pickNode', 'no battle config'); UI.go('map'); return; }
    // since v0.2.0 the sky and the weather work in every fight, expedition 1 included (gentle there: see SB.expedition.isGentle)
    if (cfg.mode === 'wild' && cfg.binds == null) cfg.binds = exp.binds;
    UI.go('battle', { exp, node, cfg });
  }

  // ---------- SHRINE ----------
  screens.shrine = function (cur, params) {
    music('map');
    const exp = meta().current, node = params.node;
    if (!exp || !node) { UI.go('home'); return; }
    const wrap = h('div', 'shrine');
    wrap.appendChild(header('Star shrine', false));
    const intro = h('div', 'shrine-intro panel');
    intro.appendChild(fit('A quiet star shrine. Take one gift and travel on.', { max: 17, min: 13, lines: 2 }));
    wrap.appendChild(intro);
    const hp = h('div', 'shrine-hp'); hp.appendChild(fit('Vivi: ♥ ' + exp.hp + '/' + (exp.maxHp || 20) + '   ·   Skyglass ' + meta().skyglass, { max: 14, min: 12, lines: 1 })); wrap.appendChild(hp);
    const opts = tryf('shrineOptions', () => SB.expedition.shrineOptions(exp, node), []) || [];
    const list = h('div', 'shrine-list');
    opts.forEach(o => {
      const p = h('div', 'shrine-opt panel');
      if (o.id === 'tactic' && o.cardId) { const c = cardEl(o.cardId, 'hand', {}); p.appendChild(c); }
      else p.insertAdjacentHTML('beforeend', '<div class="so-ico">' + (o.id === 'heal' ? '<span class="heart big">♥</span>' : icon('skyglass')) + '</div>');
      const tx = h('div', 'so-text');
      const t = o.text || (o.id === 'skyglass' ? 'Take ' + o.amount + ' Skyglass' : o.id === 'tactic' ? 'Take ' + def(o.cardId).name : 'Heal 8');
      tx.appendChild(fit(t, { max: 16, min: 12, lines: 2 }));
      if (o.id === 'tactic' && o.cardId) tx.appendChild(fit(def(o.cardId).text || '', { max: 13, min: 12, lines: 2, cls: 'dim' }));
      p.appendChild(tx);
      p.appendChild(btn('Take', { cls: o.id === 'heal' ? 'cyan small' : 'gold small', id: 'shrine-' + o.id, max: 15, onClick: () => takeShrine(exp, node, o, p) }));
      list.appendChild(p);
    });
    wrap.appendChild(list);
    UI.stage.appendChild(wrap);
  };
  function takeShrine(exp, node, o, el) {
    const res = tryf('finishNode', () => SB.expedition.finishNode(exp, node, o), { skyglass: 0 }) || { skyglass: 0 };
    if (res.skyglass) SB.meta.addSkyglass(res.skyglass);
    if (o.id === 'heal' && !(res.events || []).length && exp.hp < (exp.maxHp || 20) && !res.healed) { /* expedition applies the heal */ }
    delete exp._shrine;
    SB.meta.setCurrent(exp);
    burst(el, o.id === 'heal' ? 'bind' : 'merge'); sfx(o.id === 'skyglass' ? 'coin' : 'heal');
    setTimeout(() => UI.go(exp.done ? 'results' : 'map'), SB.ms(500));
  }

  // =====================================================================
  // BATTLE
  // =====================================================================
  const TIPS = {
    elements: 'Water beats fire, fire beats air, air beats earth, earth beats water: +2 damage.',
    hold: 'Tap your own creature to Hold it. It takes hits but won\u2019t strike. No overkill!',
    dawn: 'See \u201cDawn\u201d up top? When it reaches 0 the wild ones flee. Bind them before sunrise!',
    finisher: 'Damage fills Vivi\u2019s meter. When her portrait glows, tap it for her Finisher!',
    sky: 'Sky effects are on! Tap the gold Sky line between the lanes to see them.',
    rival: 'Her card backs show which lanes she\u2019ll play, never what. Most health at dawn wins.'
  };
  const TUT = {
    card: 'Tap the Bullmoss card in your hand. Top left is its Starlight cost.',
    lane: 'Now tap the glowing lane to send Bullmoss there.',
    clash: 'Tap Clash! Creatures facing each other hit at once.',
    bind: 'It glows gold: Guard at half or less. Tap Bind to catch it!',
    wait: 'Keep going: play a card and Clash.'
  };

  { const _map = screens.map; screens.map = function (cur, params) { _map(cur, params); if (UI.cur === cur && UI.stage.querySelector('.mf-row') && meta().current) setTimeout(() => { if (UI.cur === cur) mapCoach(meta().current); }, 300); }; }
  screens.battle = function (cur, params) {
    const s0 = params.resume ? params.resume : tryf('battle.create', () => SB.battle.create(params.cfg), null);
    if (!s0) { UI.go('home'); return; }
    const ctx = UI.battle = {
      s: s0, cfg: params.cfg || null, exp: params.exp || null, node: params.node || null, tutorial: !!params.tutorial,
      busy: true, sel: null, mode: s0.mode, wild: s0.mode === 'wild' || s0.mode === 'tutorial', clock: null, tutStep: null,
      wildInst: {}, detail: null, cur, ended: false, secondWindUsed: false, clockSecs: 0, ticks: 0, friend: params.friend || null
    };
    (params.wildInst || []).forEach(i => { ctx.wildInst[i.uid] = i; });
    if (params.cfg && params.cfg.foe && params.cfg.foe.wild) params.cfg.foe.wild.forEach(w => { const i = Array.isArray(w) ? w[0] : w; if (i && i.uid) ctx.wildInst[i.uid] = i; });
    if (ctx.exp && ctx.exp._battle && ctx.exp._battle.wildInst) Object.assign(ctx.wildInst, ctx.exp._battle.wildInst);
    ctx.clockSecs = ctx.tutorial ? 0 : clockSecsFor(ctx.exp);
    music('battle', { season: (ctx.s.sky && ctx.s.sky.seasonTheme) || (skyToday() && skyToday().seasonTheme) || 'capricorn' });
    buildBattle(ctx);
    cur.onLayout = () => placeBattle(ctx);
    cur.cleanup = () => { cleanupTimers(cur); stopClock(ctx); ctx.ended = true; tryf('dawn', () => SB.audio.setDawn(false)); tryf('cw', () => SB.audio.setClockWarn(false)); };
    // first tips
    const st = meta();
    if (ctx.tutorial) { ctx.tutStep = 'card'; }
    else {
      const tips = [];
      if (ctx.s.sky && SB.meta.tip('sky')) tips.push(TIPS.sky);
      if (ctx.mode === 'rival' && SB.meta.tip('rival')) tips.push(TIPS.rival);
      else if (ctx.mode === 'boss' && SB.meta.tip('rival')) tips.push(TIPS.rival);
      if ((st.fights | 0) >= 1 && SB.meta.tip('elements')) tips.push(TIPS.elements);
      if (ctx.wild && (st.fights | 0) >= 1 && SB.meta.tip('hold')) tips.push(TIPS.hold);
      if (ctx.mode === 'rival' && SB.meta.tip('finisher')) tips.push(TIPS.finisher);
      ctx.tipQueue = tips;
    }
    (async () => {
      if (params.resume && ctx.s.turn > 0 && !ctx.s.over) { renderAll(ctx); inputPhase(ctx); return; }
      renderAll(ctx);
      if (!params.resume && (ctx.mode === 'rival' || ctx.mode === 'boss')) await tryf('versus', () => versusIntro(ctx), null);
      await wait(SB.ms(250));
      const ev = tryf('startTurn', () => SB.battle.startTurn(ctx.s), []) || [];
      await play(ctx, ev);
      saveMid(ctx);
      if (!ctx.friend) await tryf('fightCoach', () => fightCoach(ctx), null);
      inputPhase(ctx);
    })();
  };

  function buildBattle(ctx) {
    const root = h('div', 'bt' + (ctx.wild ? ' wildfight' : ' rivalfight'));
    root.innerHTML =
      '<div class="bt-tip hidden"></div>' +
      '<div class="bt-top band"></div>' +
      '<div class="bt-elanes lanes"></div>' +
      '<div class="bt-mid band"></div>' +
      '<div class="bt-planes lanes"></div>' +
      '<div class="bt-lower"><div class="bt-hand band"></div><div class="bt-bottom band"></div></div>' +
      '<div class="bt-pointer hidden"></div>';
    UI.stage.appendChild(root);
    const q = c => root.querySelector(c);
    ctx.els = { root, tip: q('.bt-tip'), top: q('.bt-top'), elanes: q('.bt-elanes'), mid: q('.bt-mid'), planes: q('.bt-planes'), lower: q('.bt-lower'), hand: q('.bt-hand'), bottom: q('.bt-bottom'), pointer: q('.bt-pointer') };
    ctx.els.pointer.innerHTML = '<svg viewBox="0 0 40 40"><path d="M20 38 L9 22 h7 V3 h8 v19 h7 Z" fill="#FFC93C" stroke="#0B0F2E" stroke-width="2.5" stroke-linejoin="round"/></svg>';
    // static parts
    buildTop(ctx); buildLanes(ctx); buildMid(ctx); buildHandBand(ctx); buildBottom(ctx);
    placeBattle(ctx);
  }
  function placeBattle(ctx) {
    const H = UI.stageH || 640, BH = 496;
    const pad = Math.max(0, (H - BH) / 2);
    ctx.els.root.style.top = pad + 'px';
    ctx.padTop = pad;
    const tip = ctx.els.tip;
    if (pad >= 36) { tip.classList.remove('in-top'); tip.style.height = Math.min(pad - 4, 64) + 'px'; }
    else { tip.classList.add('in-top'); tip.style.height = ''; }
    tryf('heroStrips', () => placeHeroStrips(ctx, pad));
    refit(ctx.els.root);
  }

  // ---- top bar ----
  function buildTop(ctx) {
    const t = ctx.els.top; t.innerHTML = '';
    const left = h('div', 'tb-left');
    if (ctx.s.e.leader) {
      const pf = h('div', 'tb-face', tryf('portrait', () => SB.art.portrait(ctx.s.e.leader, 'idle', 'face')) || '');
      pf.dataset.target = 'leader';
      left.appendChild(pf);
      const info = h('div', 'tb-info');
      info.appendChild(fit(heroLike(ctx.s.e.leader).name || ctx.s.e.leader, { max: 12, min: 12, lines: 1, cls: 'tb-name', short: firstName(ctx.s.e.leader) }));
      info.appendChild(h('div', 'hpbar', '<i></i><b class="hpnum"></b>'));
      left.appendChild(info);
      ctx.els.eFace = pf;
      pf.addEventListener('click', () => tapLeader(ctx));
    } else {
      const info = h('div', 'tb-info wild');
      info.appendChild(fit('Wild creatures', { max: 13, min: 12, lines: 1, cls: 'tb-name' }));
      info.appendChild(fit('Binds left: ' + (ctx.s.binds | 0), { max: 12, min: 12, lines: 1, cls: 'tb-binds' }));
      left.appendChild(info);
    }
    t.appendChild(left);
    const mid = h('div', 'tb-mid');
    mid.appendChild(fit('Turn 1/' + ctx.s.maxTurns, { max: 12, min: 12, lines: 1, cls: 'tb-turn' }));
    mid.appendChild(fit('Dawn in ' + ctx.s.maxTurns, { max: 20, min: 13, lines: 1, cls: 'tb-dawn dela' }));
    t.appendChild(mid);
    const right = h('div', 'tb-right');
    right.appendChild(fit(ctx.s.e.leader ? 'Spent' : 'Starlight', { max: 12, min: 12, lines: 1, cls: 'tb-pl' }));
    right.appendChild(h('div', 'pips'));
    if (ctx.s.e.leader) right.appendChild(h('div', 'emeter', '<i></i>'));
    t.appendChild(right);
  }
  function renderTop(ctx) {
    const s = ctx.s, t = ctx.els.top;
    const turnEl = t.querySelector('.tb-turn'), dawnEl = t.querySelector('.tb-dawn');
    const left = turnsLeft(s, s.turn);
    setFit(turnEl, 'Turn ' + Math.max(1, s.turn) + '/' + s.maxTurns);
    setFit(dawnEl, dawnText(left));
    dawnEl.classList.toggle('warn', left <= 3 && !ctx.tutorial);
    if (s.e.leader) {
      const bar = t.querySelector('.hpbar'); const pct = Math.max(0, Math.min(1, s.e.hp / (s.e.maxHp || 20)));
      // an Archon's health breaks: a tick on the bar for each break still ahead
      bar.querySelectorAll('.hpbreak').forEach(x => x.remove());
      if (s.arch) s.arch.breaks.slice(s.arch.phase).forEach(f => { const k = h('s', 'hpbreak'); k.style.left = (f * 100) + '%'; bar.appendChild(k); });
      bar.querySelector('i').style.width = (pct * 100) + '%'; bar.querySelector('.hpnum').textContent = Math.max(0, s.e.hp);
      const em = t.querySelector('.emeter i'); if (em) em.style.width = Math.min(100, (s.e.finisher || 0) * 10) + '%';
    } else {
      const b = t.querySelector('.tb-binds'); if (b) setFit(b, 'Binds left: ' + (s.binds | 0));
    }
    const pips = t.querySelector('.pips');
    if (pips) {
      const n = s.e.leader ? (s.e.plannedPips | 0) : 0;
      pips.innerHTML = '';
      if (s.e.leader) for (let i = 0; i < Math.max(n, 0) && i < 6; i++) pips.insertAdjacentHTML('beforeend', '<span class="pip on"></span>');
      if (s.e.leader && !n) pips.insertAdjacentHTML('beforeend', '<span class="pipnone">0</span>');
      if (!s.e.leader) pips.insertAdjacentHTML('beforeend', '<span class="pipnone">' + s.starlight + '/' + Math.min(s.turn || 1, s.starlightMax || 6) + '</span>');
    }
  }
  // turns left including the current one: 'Dawn in 3' covers the last three turns
  function turnsLeft(s, turn) { return Math.max(1, Math.min(s.maxTurns, s.maxTurns - Math.max(1, turn) + 1)); }
  function dawnText(n) { return n <= 1 ? 'Last turn!' : 'Dawn in ' + n; }
  function setFit(el, text, short) {
    if (!el) return;
    if (el.textContent === text && !el.dataset.full && (short || null) === (el.dataset.short || null)) return;
    delete el.dataset.full; el.textContent = text;
    if (short) el.dataset.short = short; else delete el.dataset.short;
    SB.fitText(el);
  }

  // ---- lanes ----
  function buildLanes(ctx) {
    ['elanes', 'planes'].forEach(k => {
      const side = k === 'elanes' ? 'e' : 'p';
      const box = ctx.els[k]; box.innerHTML = '';
      for (let i = 0; i < 3; i++) {
        const sl = h('div', 'slot');
        sl.dataset.side = side; sl.dataset.lane = i;
        // a labelled control, so screen readers and keyboards (and test browsers) can reach every lane
        sl.setAttribute('role', 'button'); sl.tabIndex = 0;
        sl.setAttribute('aria-label', (side === 'p' ? 'Your lane ' : 'Their lane ') + (i + 1));
        sl.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); tapSlot(ctx, side, i); } });
        sl.addEventListener('click', () => tapSlot(ctx, side, i));
        attachLongPress(sl, () => { const u = ctx.s[side].lanes[i]; if (u) showDetail(ctx, u); });
        box.appendChild(sl);
      }
    });
  }
  function slotEl(ctx, side, lane) { return ctx.els[side === 'e' ? 'elanes' : 'planes'].children[lane]; }
  function sigilsFor(ctx, u) {
    const inst = u.inst || ctx.wildInst[u.uid] || (SB.meta.find(u.uid)) || null;
    if (!inst) return null;
    return { season: inst.seasonSign, star: inst.starSign, seasonTrue: !!inst.seasonTrue, starTrue: !!inst.starTrue };
  }
  function renderLanes(ctx) {
    const s = ctx.s;
    let pv = null;
    if (ctx.wild && !s.over) pv = tryf('preview', () => SB.battle.preview(s), null);
    const leg = ctx.legal || {};
    const bindLanes = (leg.bind || []);
    ['e', 'p'].forEach(side => {
      for (let i = 0; i < 3; i++) {
        const sl = slotEl(ctx, side, i);
        sl.innerHTML = '';
        sl.className = 'slot';
        const u = s[side].lanes[i];
        if (u) {
          const opts = { power: u.power, guard: u.guard, maxGuard: u.maxGuard, loaner: !!u.loaner, sigils: sigilsFor(ctx, u) || undefined };
          if (side === 'e') {
            if (pv && pv[i] && pv[i].dmg > 0) opts.preview = { dmg: pv[i].dmg, result: pv[i].result };
            opts.bindable = !!(s.bindable && s.bindable[i]);
          } else opts.hold = !!(s.p.hold && s.p.hold[i]);
          const c = cardEl(u, 'lane', opts);
          c.dataset.uid = u.uid;
          if (u.skyP) skyBadge(c, u.skyP, 0, (u.skyBy || []).map(x => x.name + ' +' + x.n + ' power').join(' · '));
          sl.appendChild(c);
          if (side === 'e' && opts.bindable) sl.classList.add('bindable');
          if (side === 'p' && opts.hold) sl.classList.add('held');
        } else {
          sl.appendChild(h('div', 'slot-empty', '<span>' + (side === 'e' ? '' : '') + '</span>'));
        }
        // Pisces hides its plays: no card backs
        if (side === 'e' && s.e.planned && s.e.planned[i] && !(s.arch && s.arch.sign === 'pisces')) {
          const b = h('div', 'back' + (u ? ' small' : ''), tryf('cardBack', () => SB.art.cardBack()) || '');
          sl.appendChild(b);
        }
        if (side === 'p') {
          const qi = (s.queued || []).findIndex(q => q.kind === 'creature' && q.lane === i);
          if (qi >= 0) {
            const q = s.queued[qi];
            const g = cardEl({ cardId: q.cardId, uid: q.uid }, 'lane', { dim: false, loaner: String(q.uid).indexOf('loaner:') === 0 });
            g.classList.add('ghost');
            const rb = h('div', 'ribbon'); rb.appendChild(fit('Queued', { max: 12, min: 12, lines: 1 })); g.appendChild(rb);
            sl.appendChild(g);
            sl.classList.add('queued');
          }
        }
        if (side === 'e' && bindLanes.indexOf(i) >= 0 && ctx.sel === 'bind') sl.classList.add('target');
        // Capricorn seals one of your lanes each turn
        if (side === 'p' && s.arch && s.arch.sign === 'capricorn' && s.arch.sealed === i && !s.over) { sl.classList.add('sealed'); const sg = h('div', 'seal-mark'); sg.appendChild(fit('Sealed', { max: 13, min: 12, lines: 1 })); sl.appendChild(sg); }
      }
    });
    markTargets(ctx);
  }

  // ---- mid strip ----
  function buildMid(ctx) {
    const m = ctx.els.mid; m.innerHTML = '<svg class="arrows" viewBox="0 0 360 24" preserveAspectRatio="none">' +
      [60, 180, 300].map(x => '<path d="M' + (x - 7) + ' 15 l7 -6 l7 6" fill="none" stroke="#FFC93C" stroke-width="2" opacity=".55"/>').join('') + '</svg>';
    m.appendChild(fit('', { max: 13, min: 12, lines: 1, cls: 'mid-text' }));
    // the sky line is a button: tap it for every sky and weather effect in this fight, with its numbers
    if (!ctx.tutorial && (ctx.s.sky || ctx.s.weather)) {
      skxCss();
      m.classList.add('skx-tap');
      m.setAttribute('role', 'button'); m.setAttribute('aria-label', 'Sky effects in this fight'); m.tabIndex = 0;
      m.dataset.id = 'sky-strip';
      m.insertAdjacentHTML('beforeend', '<span class="skx-more">Sky \u203a</span>');
      m.addEventListener('click', () => openSkySheet(ctx));
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => syncArrows(ctx));
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => syncArrows(ctx)).observe(m);   // first layout, resizes
    every(ctx.cur, () => {
      syncArrows(ctx);
      const n = (ctx.s.banners || []).length;
      if (n > 1 && !ctx.flashMid && !ctx.ended) { ctx.bannerIdx = ((ctx.bannerIdx | 0) + 1) % n; midText(ctx, bannerLine(ctx), 'sky'); }
    }, 3200);
  }
  function midText(ctx, text, cls) {
    const el = ctx.els.mid.querySelector('.mid-text');
    el.className = 'fit one mid-text' + (cls ? ' ' + cls : '');
    text = text || '';
    const i = text.indexOf(': ');
    setFit(el, text, i > 0 ? text.slice(i + 2) : null);   // short form: the effect without its cause
    syncArrows(ctx); Promise.resolve().then(() => syncArrows(ctx));
  }
  // the lane chevrons in the mid strip step aside wherever the strip's text runs (they used to sit on its letters)
  function syncArrows(ctx) {
    const m = ctx.els.mid, el = m && m.querySelector('.mid-text'), svg = m && m.querySelector('svg.arrows');
    if (!el || !svg) return;
    const rg = document.createRange(); rg.selectNodeContents(el);
    const t = rg.getBoundingClientRect(), pad = 8 * (UI.scale || 1);
    svg.querySelectorAll('path').forEach(p => {
      const r = p.getBoundingClientRect();
      p.style.visibility = t.width > 0 && r.right > t.left - pad && r.left < t.right + pad ? 'hidden' : '';   // keeps its box for the next check
    });
  }
  function bannerLine(ctx) {
    const s = ctx.s;
    const b = (s.banners || []).filter(Boolean);
    if (b.length) return b[(ctx.bannerIdx | 0) % b.length];   // one effect at a time, rotating
    if (ctx.tutorial) return 'Training fight: the live sky starts with your first expedition';
    return 'Tap for today\u2019s sky effects';
  }
  // A small chip on a card: "+1" (sky power) and/or "-1" (Starlight). Title holds the reasons.
  function skyBadge(c, power, cost, why) {
    if (!c || (!power && !cost)) return;
    skxCss();
    const b = h('div', 'skx-badge' + (!power ? ' cost' : ''));
    b.textContent = [power ? (power > 0 ? '+' : '\u2212') + Math.abs(power) : '', cost ? (cost < 0 ? '\u2212' : '+') + Math.abs(cost) + '\u2726' : ''].filter(Boolean).join(' ');
    if (why) b.title = why;
    c.appendChild(b);
  }
  // The sky sheet in a fight: every effect with its numbers (opens from the sky line; pauses the turn clock).
  function openSkySheet(ctx) {
    if (ctx.busy || ctx.ended || ctx.s.over || ctx.tutorial || ctx.skySheet) return;
    if (ctx.detailOpen) closeDetail(ctx);
    const lines = tryf('explain', () => SB.battle.explain(ctx.s.fx, { sky: ctx.s.sky, mode: ctx.s.mode }), []) || [];
    ctx.skySheet = true; ctx.detailOpenPause = true;
    sfx('flip');
    lowerPanel(ctx, p => {
      const sh = h('div', 'skx-sheet');
      const head = h('div', 'skx-head');
      head.appendChild(fit('Sky in this fight', { max: 15, min: 12, lines: 1, cls: 'gold dela-s' }));
      head.appendChild(btn('Close', { cls: 'small', id: 'sky-close', max: 14, onClick: () => closeSkySheet(ctx) }));
      sh.appendChild(head);
      const list = h('div', 'skx-list');
      lines.forEach(l => list.appendChild(skxRow(l, true)));
      if (!lines.length) list.appendChild(para('No sky or weather effect reaches this fight.', 'skx-note'));
      const pk = skyPicks(lines, (ctx.s.p.hand || []).concat(ctx.s.p.deck || []));
      if (pk) list.appendChild(para(pk.text, 'skx-tip'));
      sh.appendChild(list);
      p.appendChild(sh);
    });
  }
  function closeSkySheet(ctx) {
    if (!ctx.skySheet) return;
    ctx.skySheet = false; ctx.detailOpenPause = false;
    closePanel(ctx);
    renderAll(ctx);
  }

  // ---- hand band ----
  function buildHandBand(ctx) {
    const hb = ctx.els.hand; hb.innerHTML = '';
    const hint = h('div', 'hb-hint'); hint.appendChild(fit('', { max: 13, min: 12, lines: 1 })); hb.appendChild(hint);
    const row = h('div', 'hb-row'); hb.appendChild(row);
    const det = h('div', 'hb-detail hidden'); hb.appendChild(det);
    const panel = h('div', 'hb-panel hidden'); hb.appendChild(panel);
    ctx.els.hint = hint.firstChild; ctx.els.row = row; ctx.els.detail = det; ctx.els.panel = panel;
  }
  function hint(ctx, text) { setFit(ctx.els.hint, text || ''); }
  function renderHand(ctx) {
    const s = ctx.s, row = ctx.els.row;
    row.innerHTML = '';
    const leg = ctx.legal || { hand: {} };
    const items = [];
    (s.queued || []).forEach((q, qi) => { if (q.kind !== 'creature') items.push({ q, qi }); });
    (s.p.hand || []).forEach(hd => items.push({ hd }));
    const bindSlot = ctx.wild && !ctx.isTut0;
    const avail = 344 - (bindSlot ? 62 : 0);
    const n = items.length || 1;
    const step = Math.min(58, avail / n);
    const wrapRow = h('div', 'hb-cards');
    items.forEach((it, k) => {
      let c;
      if (it.q) {
        const q = it.q;
        if (q.kind === 'finisher') {
          c = h('div', 'card size-hand fin-chip', '<div class="fc-face">' + (tryf('portrait', () => SB.art.portrait(s.p.leader, 'cut', 'face')) || '') + '</div>');
          const nm = h('div', 'fc-name'); nm.appendChild(fit('Finisher', { max: 12, min: 12, lines: 1 })); c.appendChild(nm);
        } else c = cardEl({ cardId: q.cardId, uid: q.uid }, 'hand', {});
        c.classList.add('queued-card');
        const rb = h('div', 'ribbon'); rb.appendChild(fit('Queued', { max: 12, min: 12, lines: 1 })); c.appendChild(rb);
        c.addEventListener('click', () => { if (ctx.busy || ctx.tutorial) return; tryf('unqueue', () => SB.battle.unqueue(s, it.qi)); sfx('tap'); afterChange(ctx); });
      } else {
        const hd = it.hd; const L = leg.hand && leg.hand[hd.uid];
        const playable = !!(L && L.playable);
        const isLoan = !!hd.loaner || String(hd.uid).indexOf('loaner:') === 0;
        const cs = tryf('cardSky', () => SB.battle.cardSky(s, hd.cardId, 'p'), null);
        const hOpts = { cost: hd.cost, dim: !playable, loaner: isLoan };
        if (cs && cs.power) { const dd = def(hd.cardId); hOpts.power = (isLoan ? Math.max(1, dd.power - 1) : dd.power) + cs.power; }   // the power it lands with today
        c = cardEl(hd, 'hand', hOpts);
        if (cs) skyBadge(c, cs.power, cs.cost, cs.reasons.join(' · '));
        if (hd.mercury) c.classList.add('mercury');
        c.dataset.uid = hd.uid;
        if (!playable) c.classList.add('unplayable');
        if (ctx.sel === hd.uid) c.classList.add('selected');
        c.addEventListener('click', () => tapHandCard(ctx, hd));
        attachLongPress(c, () => showDetail(ctx, hd));
      }
      c.style.marginLeft = k === 0 ? '0' : (step - 54) + 'px';
      c.style.zIndex = String(10 + k);
      wrapRow.appendChild(c);
    });
    row.appendChild(wrapRow);
    if (bindSlot) {
      const bindOk = (leg.bind || []).length > 0 && (s.binds | 0) > 0 && s.starlight >= 1;
      const b = h('button', 'bindslot' + (bindOk ? ' lit' : '') + (ctx.sel === 'bind' ? ' selected' : ''));
      b.type = 'button';
      b.innerHTML = '<span class="bs-ico">' + icon('bind') + '</span>';
      b.appendChild(fit('Bind', { max: 14, min: 12, lines: 1, cls: 'bs-name' }));
      b.appendChild(fit('×' + (s.binds | 0) + ' · 1', { max: 12, min: 12, lines: 1, cls: 'bs-count' }));
      b.addEventListener('click', () => tapBind(ctx));
      ctx.els.bindSlot = b;
      row.appendChild(b);
    }
  }

  // ---- bottom bar ----
  function buildBottom(ctx) {
    const b = ctx.els.bottom; b.innerHTML = '';
    const face = h('div', 'bb-face');            // the heroine portrait: tap it to queue the Finisher
    face.setAttribute('role', 'button'); face.setAttribute('aria-label', 'Finisher'); face.tabIndex = 0;
    face.innerHTML = '<svg class="fin-ring" viewBox="0 0 52 52"><circle cx="26" cy="26" r="23" fill="none" stroke="#3B1D7A" stroke-width="4"/><circle class="fr" cx="26" cy="26" r="23" fill="none" stroke="#FFC93C" stroke-width="4" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100" transform="rotate(-90 26 26)"/></svg><div class="bb-portrait">' + (tryf('portrait', () => SB.art.portrait(ctx.s.p.leader, 'idle', 'face')) || '') + '</div>';
    const ft = fit('', { max: 12, min: 12, lines: 1, cls: 'fin-tag' }); face.appendChild(ft);
    face.addEventListener('click', () => tapFinisher(ctx));
    b.appendChild(face);
    const hp = h('div', 'bb-hp', '<span class="heart">♥</span>'); hp.appendChild(fit('20', { max: 20, min: 13, lines: 1, cls: 'dela hpv' })); b.appendChild(hp);
    const sl = h('div', 'bb-star');
    sl.appendChild(fit('Starlight', { max: 12, min: 12, lines: 1, cls: 'bs-l' }));
    sl.appendChild(h('div', 'gems'));
    b.appendChild(sl);
    const cw = h('div', 'clash-wrap');
    cw.innerHTML = '<svg class="ring" viewBox="0 0 128 58"><rect x="3" y="3" width="122" height="52" rx="24" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="5"/><rect class="rg" x="3" y="3" width="122" height="52" rx="24" fill="none" stroke="#22E6FF" stroke-width="5" pathLength="100" stroke-dasharray="100" stroke-dashoffset="0"/></svg>';
    const cb = btn('Clash!', { cls: 'clash', id: 'clash', max: 20, sfx: 'slam', onClick: () => doClash(ctx) });
    cw.appendChild(cb);
    const ct = h('div', 'clock-num'); cw.appendChild(ct);
    b.appendChild(cw);
    ctx.els.clash = cb; ctx.els.ring = cw.querySelector('.rg'); ctx.els.clockNum = ct; ctx.els.face = face; ctx.els.finTag = ft;
  }
  function renderBottom(ctx) {
    const s = ctx.s, b = ctx.els.bottom;
    setFit(b.querySelector('.hpv'), String(Math.max(0, s.p.hp)));
    b.querySelector('.bb-hp').classList.toggle('low', s.p.hp <= 5);
    const gems = b.querySelector('.gems'); gems.innerHTML = '';
    const mx = Math.min(Math.max(s.turn, 1), s.starlightMax || 6);
    for (let i = 0; i < mx; i++) gems.insertAdjacentHTML('beforeend', '<span class="gem-s' + (i < s.starlight ? ' on' : '') + '"></span>');
    const fr = b.querySelector('.fr'); const f = Math.min(10, s.p.finisher || 0);
    fr.style.strokeDashoffset = String(100 - f * 10);
    const ready = !!(ctx.legal && ctx.legal.finisher);
    const queuedF = (s.queued || []).some(q => q.kind === 'finisher');
    ctx.els.face.classList.toggle('ready', ready && !queuedF);
    setFit(ctx.els.finTag, queuedF ? 'Queued' : ready ? 'Tap!' : f >= 10 ? 'Full' : f + '/10');
    ctx.els.clash.disabled = !!(ctx.busy || s.over);
  }

  function renderAll(ctx) {
    if (!ctx.busy && !ctx.s.over) ctx.legal = tryf('legal', () => SB.battle.legal(ctx.s), { hand: {} }) || { hand: {} };
    else if (!ctx.legal) ctx.legal = { hand: {} };
    renderTop(ctx); renderLanes(ctx); renderHand(ctx); renderBottom(ctx);
    if (!ctx.flashMid) midText(ctx, bannerLine(ctx), (ctx.s.banners || []).length ? 'sky' : 'dim');
    refit(ctx.els.root);
  }

  // ---- input ----
  function inputPhase(ctx) {
    if (ctx.ended) return;
    ctx.busy = false; ctx.sel = null;
    renderAll(ctx);
    if (ctx.s.over) { endFight(ctx); return; }
    if (ctx.tutorial) { tutorialGuide(ctx); return; }
    hint(ctx, defaultHint(ctx));
    showNextTip(ctx);
    startClock(ctx);
  }
  function defaultHint(ctx) {
    const leg = ctx.legal || { hand: {} };
    if (ctx.wild && (leg.bind || []).length && (ctx.s.binds | 0) > 0) return 'A creature is weak: tap Bind to catch it!';
    const any = Object.keys(leg.hand || {}).some(k => leg.hand[k].playable);
    if (!any) return 'Nothing to play: tap Clash';
    return 'Tap a card, then a lane. Hold to read a card.';
  }
  function afterChange(ctx) {
    ctx.legal = tryf('legal', () => SB.battle.legal(ctx.s), { hand: {} }) || { hand: {} };
    renderLanes(ctx); renderHand(ctx); renderBottom(ctx); renderTop(ctx);
    refit(ctx.els.root);
  }
  function targetsOf(ctx, uid) {
    const L = ctx.legal && ctx.legal.hand && ctx.legal.hand[uid];
    return (L && L.targets) || [];
  }
  function markTargets(ctx) {
    ctx.els.root.querySelectorAll('.slot.target, .slot.picked').forEach(e => { if (ctx.sel !== 'bind') e.classList.remove('target', 'picked'); });
    if (ctx.els.eFace) ctx.els.eFace.classList.remove('target');
    if (!ctx.sel || ctx.sel === 'bind') return;
    const tl = targetsOf(ctx, ctx.sel);
    if (ctx.gustFrom != null) {
      const from = tl.find(t => t && t.lane === ctx.gustFrom && Array.isArray(t.to));
      if (from) { from.to.forEach(l => { const sl = slotEl(ctx, 'p', l); if (sl) sl.classList.add('target'); }); const fs = slotEl(ctx, 'p', ctx.gustFrom); if (fs) fs.classList.add('picked'); return; }
    }
    tl.forEach(t => {
      if (t === 'leader') { if (ctx.els.eFace) ctx.els.eFace.classList.add('target'); return; }
      if (t && typeof t === 'object' && t.lane != null) {
        if (ctx.tutorial && !(t.side === 'p' && t.lane === 1)) return;
        const sl = slotEl(ctx, t.side || 'p', t.lane); if (sl) sl.classList.add('target');
      }
    });
  }
  function tapHandCard(ctx, hd) {
    if (ctx.busy || ctx.s.over) return;
    if (ctx.detailOpen) { closeDetail(ctx); return; }
    if (ctx.tutorial && ctx.tutStep !== 'card' && ctx.tutStep !== 'lane' && ctx.tutStep !== 'free') { tutorialGuide(ctx); return; }
    if (ctx.tutorial && ctx.tutStep === 'card' && def(hd.cardId).id !== 'bullmoss' && def(hd.cardId).lineage !== 'taurus') { sfx('error'); return; }
    const L = ctx.legal && ctx.legal.hand && ctx.legal.hand[hd.uid];
    if (!L || !L.playable) { sfx('error'); hint(ctx, (L && L.reason) || 'Not enough Starlight'); shake(ctx.els.row, 2); return; }
    if (ctx.sel === hd.uid) {
      // second tap: play a card that needs no lane
      const ts = targetsOf(ctx, hd.uid);
      const solo = ts.find(t => t === 'none') || (ts.length === 1 && ts[0] === 'leader' ? 'leader' : null);
      if (solo) { queuePlay(ctx, hd, solo); return; }
      ctx.sel = null; ctx.gustFrom = null; sfx('tap'); renderHand(ctx); markTargets(ctx); hint(ctx, defaultHint(ctx)); return;
    }
    ctx.sel = hd.uid; ctx.gustFrom = null; sfx('tap');
    renderHand(ctx); markTargets(ctx);
    const d = def(hd.cardId), ts = targetsOf(ctx, hd.uid);
    if (ctx.tutorial) { ctx.tutStep = 'lane'; tutorialGuide(ctx); return; }
    if (d.kind === 'creature') hint(ctx, d.name + ': tap one of your lanes');
    else if (ts.some(t => t === 'none')) hint(ctx, d.name + ': tap it again to play');
    else if (ts.some(t => t === 'leader')) hint(ctx, d.name + ': tap the enemy leader');
    else if (ts.some(t => t && Array.isArray(t.to))) hint(ctx, d.name + ': tap the creature to move');
    else hint(ctx, d.name + ': tap a glowing target');
  }
  function tapLeader(ctx) {
    if (ctx.busy || !ctx.sel || ctx.sel === 'bind') return;
    const hd = ctx.s.p.hand.find(x => x.uid === ctx.sel);
    if (hd && targetsOf(ctx, hd.uid).some(t => t === 'leader')) queuePlay(ctx, hd, 'leader');
  }
  function tapSlot(ctx, side, lane) {
    if (ctx.busy || ctx.s.over) return;
    if (ctx.detailOpen) { closeDetail(ctx); return; }
    const s = ctx.s;
    if (ctx.sel === 'bind') {
      if (side === 'e' && ((ctx.legal.bind || []).indexOf(lane) >= 0)) { doBind(ctx, lane); return; }
      ctx.sel = null; renderAll(ctx); hint(ctx, defaultHint(ctx)); return;
    }
    if (ctx.sel) {
      const hd = s.p.hand.find(x => x.uid === ctx.sel);
      if (!hd) { ctx.sel = null; return; }
      if (ctx.tutorial && !(side === 'p' && lane === 1)) { sfx('error'); return; }
      const ts = targetsOf(ctx, hd.uid);
      if (ts.some(t => t && Array.isArray(t.to))) {           // Gust Step: pick your creature, then an empty lane
        const own = ts.find(t => t && t.lane === lane && side === 'p');
        if (ctx.gustFrom != null && side === 'p') {
          const from = ts.find(t => t.lane === ctx.gustFrom);
          if (from && from.to.indexOf(lane) >= 0) { queuePlay(ctx, hd, { side: 'p', lane: ctx.gustFrom }, lane); return; }
        }
        if (own) { ctx.gustFrom = lane; sfx('tap'); markTargets(ctx); hint(ctx, def(hd.cardId).name + ': now tap an empty lane to move it'); return; }
        sfx('error'); hint(ctx, def(hd.cardId).name + ': tap one of your creatures first'); return;
      }
      const t = ts.find(t => t && typeof t === 'object' && t.lane === lane && (t.side || 'p') === side);
      if (t) { queuePlay(ctx, hd, t); return; }
      sfx('error'); hint(ctx, 'That lane can\u2019t take it'); return;
    }
    // no selection: tap a queued ghost to take it back, tap your creature to Hold (wild fights)
    if (side === 'p') {
      const qi = (s.queued || []).findIndex(q => q.kind === 'creature' && q.lane === lane);
      if (qi >= 0 && !ctx.tutorial) { tryf('unqueue', () => SB.battle.unqueue(s, qi)); sfx('tap'); afterChange(ctx); hint(ctx, 'Taken back to your hand'); return; }
      if (ctx.wild && s.p.lanes[lane] && ((ctx.legal.hold || []).indexOf(lane) >= 0 || !ctx.legal.hold)) {
        tryf('toggleHold', () => SB.battle.toggleHold(s, lane)); sfx('guard'); afterChange(ctx);
        hint(ctx, s.p.hold && s.p.hold[lane] ? 'Held: it takes hits but won\u2019t strike' : 'Hold released');
        return;
      }
    }
  }
  function queuePlay(ctx, hd, target, laneOverride) {
    const s = ctx.s;
    const lane = laneOverride != null ? laneOverride : (target && typeof target === 'object') ? target.lane : null;
    ctx.gustFrom = null;
    const r = tryf('queue', () => SB.battle.queue(s, { uid: hd.uid, lane, target }), { ok: false, reason: 'error' }) || { ok: false };
    if (!r.ok) { sfx('error'); hint(ctx, r.reason || 'Can\u2019t play that now'); return; }
    ctx.sel = null; sfx('flip');
    afterChange(ctx);
    if (ctx.tutorial) { ctx.tutStep = 'clash'; tutorialGuide(ctx); return; }
    hint(ctx, s.starlight > 0 ? 'Queued. Play more or tap Clash' : 'Out of Starlight: tap Clash');
  }
  function tapBind(ctx) {
    if (ctx.busy || ctx.s.over) return;
    if (ctx.detailOpen) closeDetail(ctx);
    const lanes = (ctx.legal && ctx.legal.bind) || [];
    if (!lanes.length) { sfx('error'); hint(ctx, 'Bind needs a weak creature (half guard or less)'); return; }
    if ((ctx.s.binds | 0) <= 0) { sfx('error'); hint(ctx, 'No Binds left on this expedition'); return; }
    if (ctx.s.starlight < 1) { sfx('error'); hint(ctx, 'Bind needs 1 Starlight'); return; }
    if (lanes.length === 1) { doBind(ctx, lanes[0]); return; }
    ctx.sel = 'bind'; sfx('tap'); renderAll(ctx); hint(ctx, 'Tap the glowing creature to Bind it');
  }
  async function doBind(ctx, lane) {
    ctx.busy = true; ctx.sel = null; stopClock(ctx);
    const ev = tryf('bind', () => SB.battle.bind(ctx.s, lane), []) || [];
    if (ctx.tutorial) { hidePointer(ctx); }
    await play(ctx, ev);
    saveMid(ctx);
    if (ctx.s.over) { renderAll(ctx); endFight(ctx); return; }
    if (ctx.tutorial && ev.some(e => e.t === 'bound')) { ctx.tutBound = true; }
    inputPhase(ctx);
  }
  function tapFinisher(ctx) {
    if (ctx.busy || ctx.s.over || ctx.tutorial) return;
    const s = ctx.s;
    const qi = (s.queued || []).findIndex(q => q.kind === 'finisher');
    if (qi >= 0) { tryf('unqueue', () => SB.battle.unqueue(s, qi)); afterChange(ctx); return; }
    if (!(ctx.legal && ctx.legal.finisher)) { hint(ctx, 'Finisher ' + Math.min(10, s.p.finisher || 0) + '/10: deal or take damage to fill it'); return; }
    const r = tryf('queueFinisher', () => SB.battle.queueFinisher(s), { ok: false }) || { ok: false };
    if (r.ok) { sfx('cutin'); afterChange(ctx); hint(ctx, (SB.HEROINES[s.p.leader] || {}).move + ' queued: fires first'); }
  }

  // ---- long press: card detail inside the hand band ----
  function attachLongPress(el, fn) {
    let t = null, sx = 0, sy = 0;
    el.addEventListener('pointerdown', (e) => { sx = e.clientX; sy = e.clientY; clearTimeout(t); t = setTimeout(() => { t = 'fired'; fn(); }, 450); });
    const cancel = () => { if (t !== 'fired') clearTimeout(t); };
    el.addEventListener('pointermove', (e) => { if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 12) cancel(); });
    el.addEventListener('pointerup', cancel); el.addEventListener('pointercancel', cancel); el.addEventListener('pointerleave', cancel);
    el.addEventListener('click', (e) => { if (t === 'fired') { t = null; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    el.addEventListener('contextmenu', e => e.preventDefault());
  }
  function detailNode(src, sky, onClose) {
    const id = src.cardId || src.id || src;
    const d = def(id);
    const box = h('div', 'detail');
    box.appendChild(cardEl(src, 'hand', { cost: src.cost != null ? src.cost : d.cost, loaner: !!src.loaner || String(src.uid || '').indexOf('loaner:') === 0 }));
    const tx = h('div', 'dt-text');
    tx.appendChild(fit(d.name, { max: 16, min: 12, lines: 1, cls: 'dela' }));
    const el = d.element ? (SB.ELEMENTS[d.element] || {}).name : '';
    const stats = d.kind === 'creature'
      ? 'Cost ' + d.cost + ' · Power ' + (src.power != null ? src.power : d.power) + ' · Guard ' + (src.guard != null ? src.guard : d.guard) + (el ? ' · ' + el : '') + (d.tier ? ' · Tier ' + d.tier : '')
      : 'Tactic · Cost ' + d.cost + (d.strike ? ' · Strike' : '');
    tx.appendChild(fit(stats, { max: 12, min: 12, lines: 1, cls: 'gold', short: d.kind === 'creature' ? d.cost + ' · ' + (src.power != null ? src.power : d.power) + '/' + (src.guard != null ? src.guard : d.guard) + (el ? ' · ' + el : '') : 'Tactic · ' + d.cost }));
    const text = (sky && sky.retro && sky.retro.mars && d.strike && d.textMars) ? d.textMars : (d.text || '');
    const loanTxt = (src.loaner || String(src.uid || '').indexOf('loaner:') === 0) ? ' Loaner: 1 less power.' : '';
    tx.appendChild(fit((text || ' ') + loanTxt, { max: 13, min: 12, lines: 2 }));
    box.appendChild(tx);
    if (onClose) box.appendChild(btn('Close', { cls: 'small', max: 14, onClick: onClose }));
    return box;
  }
  function showDetail(ctx, src) {
    if (ctx.busy && !ctx.s.over) return;
    const det = ctx.els.detail; det.innerHTML = '';
    det.appendChild(detailNode(src, ctx.s.sky, () => closeDetail(ctx)));
    // what today's sky does to this card, in this fight
    let by = [], dCost = 0, dDmg = 0;
    if (src.skyBy && src.skyBy.length) by = src.skyBy;
    else if (src.landedTurn === undefined) { const cs = tryf('cardSky', () => SB.battle.cardSky(ctx.s, src.cardId, 'p'), null); if (cs) { by = cs.by || []; dCost = cs.cost; } }
    if (src.cardId === 'skyfallshard' && ctx.s.fx && ctx.s.fx.strikeBonus && !ctx.s.fx.mars) dDmg = ctx.s.fx.strikeBonus;
    const dPow = by.reduce((a, x) => a + x.n, 0);
    const longB = [], shortB = [];
    if (dPow) { longB.push('+' + dPow + ' power (' + by.map(x => x.name.replace(/^.*: /, '')).join(', ') + ')'); shortB.push('+' + dPow + ' power'); }
    if (dCost) { const t = (dCost < 0 ? -dCost + ' less' : dCost + ' more') + ' Starlight'; longB.push(t + (dCost < 0 ? ' (Moon\u2019s stars)' : ' (sky events)')); shortB.push(t); }
    if (dDmg) { longB.push('+' + dDmg + ' damage (meteor shower)'); shortB.push('+' + dDmg + ' damage'); }
    const dtx = det.querySelector('.dt-text');
    if (dtx && longB.length) dtx.appendChild(fit('Sky today: ' + longB.join(', '), { max: 12, min: 12, lines: 1, cls: 'cyan', short: 'Sky: ' + shortB.join(', ') }));
    det.classList.remove('hidden'); ctx.els.row.classList.add('hidden'); ctx.els.hint.parentNode.classList.add('hidden');
    ctx.detailOpen = true; sfx('flip');
    refit(det);
  }
  function closeDetail(ctx) {
    ctx.els.detail.classList.add('hidden'); ctx.els.row.classList.remove('hidden'); ctx.els.hint.parentNode.classList.remove('hidden');
    ctx.detailOpen = false;
  }

  // ---- onboarding tips (above the top bar, or in it on short screens) ----
  function showTip(ctx, text, ms) {
    const t = ctx.els.tip;
    t.innerHTML = '<div class="tip-face">' + (tryf('portrait', () => SB.art.portrait('mizore', 'idle', 'face')) || '') + '</div>';
    const tx = h('div', 'tip-text'); tx.appendChild(fit(text, { max: 14, min: 12, lines: 3 })); t.appendChild(tx);
    t.classList.remove('hidden');
    t.onclick = () => t.classList.add('hidden');
    SB.fitText(tx.firstChild);
    clearTimeout(ctx.tipT);
    if (ms !== 0) ctx.tipT = setTimeout(() => { t.classList.add('hidden'); showNextTip(ctx); }, ms || 6500);
  }
  function showNextTip(ctx) {
    if (!ctx.tipQueue || !ctx.tipQueue.length || ctx.ended) return;
    if (!ctx.els.tip.classList.contains('hidden')) return;
    showTip(ctx, ctx.tipQueue.shift());
  }

  // ---- tutorial guide ----
  function tutorialGuide(ctx) {
    const s = ctx.s;
    const leg = ctx.legal || { hand: {} };
    if (ctx.tutBound || s.over) return;
    if ((leg.bind || []).length) ctx.tutStep = 'bind';
    else if (ctx.tutStep === 'bind') ctx.tutStep = 'card';
    if (ctx.tutStep === 'card') {
      const bm = s.p.hand.find(x => def(x.cardId).lineage === 'taurus' && leg.hand[x.uid] && leg.hand[x.uid].playable) ||
        s.p.hand.find(x => def(x.cardId).kind === 'creature' && leg.hand[x.uid] && leg.hand[x.uid].playable);
      if (!bm) { ctx.tutStep = 'clash'; return tutorialGuide(ctx); }
      if (def(bm.cardId).lineage !== 'taurus') ctx.tutAny = true;
      showTip(ctx, TUT.card, 0); hint(ctx, TUT.card);
      const el = ctx.els.row.querySelector('[data-uid="' + cssEsc(bm.uid) + '"]');
      pointAt(ctx, el, 'above');
    } else if (ctx.tutStep === 'lane') {
      showTip(ctx, TUT.lane, 0); hint(ctx, TUT.lane);
      pointAt(ctx, slotEl(ctx, 'p', 1), 'mid');
    } else if (ctx.tutStep === 'clash') {
      showTip(ctx, TUT.clash, 0); hint(ctx, TUT.clash);
      pointAt(ctx, ctx.els.clash, 'left');
    } else if (ctx.tutStep === 'bind') {
      showTip(ctx, TUT.bind, 0); hint(ctx, TUT.bind);
      pointAt(ctx, ctx.els.bindSlot, 'above');
    }
  }
  function cssEsc(s) { return String(s).replace(/["\\]/g, '\\$&'); }
  function pointAt(ctx, el, where) {
    const p = ctx.els.pointer;
    if (!el) { p.classList.add('hidden'); return; }
    const root = ctx.els.root.getBoundingClientRect(), r = el.getBoundingClientRect(), sc = UI.scale || 1;
    const cx = (r.left + r.width / 2 - root.left) / sc, top = (r.top - root.top) / sc, left = (r.left - root.left) / sc;
    const wasMid = p.classList.contains('in-mid');
    p.classList.remove('hidden', 'left', 'in-mid');
    if (wasMid && where !== 'mid') { ctx.flashMid = false; midText(ctx, bannerLine(ctx), 'dim'); }
    if (where === 'left') { p.classList.add('left'); p.style.left = (left - 34) + 'px'; p.style.top = (top + r.height / sc / 2 - 16) + 'px'; }
    else if (where === 'mid') { const mid = (ctx.els.mid.getBoundingClientRect().top - root.top) / sc; p.classList.add('in-mid'); p.style.left = (cx - 11) + 'px'; p.style.top = (mid + 1) + 'px'; ctx.flashMid = true; midText(ctx, '', 'dim'); }
    else { const handTop = (ctx.els.hand.getBoundingClientRect().top - root.top) / sc; p.style.left = (cx - 14) + 'px'; p.style.top = Math.max(handTop, top - 30) + 'px'; }
  }
  function hidePointer(ctx) { const p = ctx.els.pointer; if (p.classList.contains('in-mid')) { ctx.flashMid = false; midText(ctx, bannerLine(ctx), 'dim'); } p.classList.add('hidden'); p.classList.remove('in-mid'); }

  // ---- turn clock ----
  function startClock(ctx) {
    stopClock(ctx);
    const secs = ctx.clockSecs;
    const ring = ctx.els.ring;
    ctx.els.clash.parentNode.classList.toggle('noclock', !secs);
    if (!secs) { ring.style.strokeDashoffset = '0'; ctx.els.clockNum.textContent = ''; return; }
    const total = secs * 1000; let left = total, last = Date.now(), lastSec = -1, warned = false;
    ctx.clock = setInterval(() => {
      const now = Date.now(); const dt = now - last; last = now;
      if (document.hidden || ctx.busy || ctx.detailOpenPause || UI.coachOpen) return;
      left -= dt;
      const frac = Math.max(0, left / total);
      ring.style.strokeDashoffset = String(100 - frac * 100);
      const sec = Math.ceil(left / 1000);
      ctx.els.clockNum.textContent = sec > 0 ? sec : '';
      const warn = left <= 5000;
      if (warn && !warned) { warned = true; ctx.els.clash.parentNode.classList.add('warn'); tryf('cw', () => SB.audio.setClockWarn(true)); sfx('clockWarn'); }
      if (warn && sec !== lastSec && sec > 0) sfx('clockTick');
      lastSec = sec;
      if (left <= 0) { stopClock(ctx); doClash(ctx, true); }
    }, 100);
  }
  function stopClock(ctx) {
    if (ctx.clock) clearInterval(ctx.clock); ctx.clock = null;
    if (ctx.els && ctx.els.clash) ctx.els.clash.parentNode.classList.remove('warn');
    tryf('cw', () => SB.audio.setClockWarn(false));
  }

  // ---- clash ----
  async function doClash(ctx, timeout) {
    if (ctx.busy || ctx.s.over || ctx.ended) return;
    if (ctx.tutorial && ctx.tutStep !== 'clash' && ctx.tutStep !== 'free' && !ctx.tutAllowAny) {
      // in the tutorial, Clash waits for the guided play (unless nothing can be played)
      const leg = ctx.legal || { hand: {} };
      const can = Object.keys(leg.hand || {}).some(k => leg.hand[k].playable);
      if (can && ctx.tutStep !== 'bind') { tutorialGuide(ctx); return; }
    }
    ctx.busy = true; ctx.sel = null; stopClock(ctx); hidePointer(ctx);
    if (ctx.detailOpen) closeDetail(ctx);
    if (ctx.tutorial) ctx.els.tip.classList.add('hidden');
    if (timeout) hint(ctx, 'Time! Clashing with what you placed');
    renderBottom(ctx);
    const ev = tryf('clash', () => SB.battle.clash(ctx.s), []) || [];
    await play(ctx, ev);
    if (ctx.ended) return;
    if (ctx.s.over) { renderAll(ctx); endFight(ctx); return; }
    const ev2 = tryf('startTurn', () => SB.battle.startTurn(ctx.s), []) || [];
    await play(ctx, ev2);
    if (ctx.ended) return;
    saveMid(ctx);
    if (ctx.tutorial && ctx.tutStep === 'clash') ctx.tutStep = 'card';
    if (ctx.tutorial && ctx.s.turn > 6 && !ctx.tutBound) { finishTutorialFallback(ctx); return; }
    inputPhase(ctx);
  }
  function saveMid(ctx) {
    if (!ctx.exp || ctx.s.over) return;
    tryf('saveMid', () => { ctx.exp._battle = { nodeId: ctx.node.id, s: JSON.parse(JSON.stringify(ctx.s)), wildInst: ctx.wildInst }; SB.meta.setCurrent(ctx.exp); });
  }

  // ---- event playback (SB.TIMING via SB.ms) ----
  function unitEl(ctx, side, lane) { const sl = slotEl(ctx, side, lane); return sl && sl.querySelector('.card:not(.ghost)'); }
  function leaderEl(ctx, side) { return side === 'p' ? ctx.els.face : (ctx.els.eFace || ctx.els.top.querySelector('.tb-info')); }
  function viewUnit(ctx, side, lane) { return (ctx.view && ctx.view[side][lane]) || null; }
  async function play(ctx, events) {
    if (!events || !events.length) { renderAll(ctx); return; }
    // view model: guards as they change during playback, starting from the board before these events
    ctx.view = ctx.view || { e: [null, null, null], p: [null, null, null] };
    let budget = 0;
    events.forEach(e => { budget += ({ land: SB.TIMING.slam, hit: SB.TIMING.between, shatter: SB.TIMING.shatter, bound: SB.TIMING.bind, reveal: SB.TIMING.flip, tactic: SB.TIMING.flip }[e.t] || 0); });
    const scale = budget > SB.TIMING.clashMax ? Math.max(0.35, SB.TIMING.clashMax / budget) : 1;
    const ms = k => Math.round(SB.ms(k) * scale);
    let prevHit = false;
    for (let i = 0; i < events.length; i++) {
      if (ctx.ended) return;
      const e = events[i];
      if (prevHit && e.t !== 'hit') { await wait(ms('hit')); }
      prevHit = e.t === 'hit';
      await tryf('event ' + e.t, () => playEvent(ctx, e, ms), null);
    }
    if (prevHit) await wait(ms('hit'));
    ctx.legal = null;
    renderAll(ctx);
  }
  async function playEvent(ctx, e, ms) {
    const s = ctx.s;
    switch (e.t) {
      case 'turn': {
        renderTop(ctx);
        setFit(ctx.els.top.querySelector('.tb-turn'), 'Turn ' + e.n + '/' + s.maxTurns);
        setFit(ctx.els.top.querySelector('.tb-dawn'), dawnText(turnsLeft(s, e.n)));
        renderBottom(ctx);
        return;
      }
      case 'draw': {
        renderHand(ctx); sfx('draw');
        const c = ctx.els.row.querySelector('[data-uid="' + cssEsc(e.uid) + '"]');
        if (c) c.classList.add('drawn');
        if (e.fromBottom) flashMid(ctx, 'Mercury retrograde: drew from the bottom', 'sky');
        await wait(ms('between'));
        return;
      }
      case 'plan': renderLanes(ctx); renderTop(ctx); return;
      case 'dawnWarn': {
        tryf('dawn', () => SB.audio.setDawn(true));
        const d = ctx.els.top.querySelector('.tb-dawn'); d.classList.add('warn', 'pop'); setTimeout(() => d.classList.remove('pop'), 600);
        if ((meta().fights | 0) >= 2 && ctx.wild && SB.meta.tip('dawn')) { ctx.tipQueue = ctx.tipQueue || []; ctx.tipQueue.unshift(TIPS.dawn); }
        return;
      }
      case 'reveal': {
        sfx('flip');
        if (e.lane != null && e.side === 'e') {
          const sl = slotEl(ctx, 'e', e.lane); const b = sl && sl.querySelector('.back');
          if (b) { b.classList.add('flip'); b.innerHTML = ''; b.appendChild(cardEl(e.cardId, 'hand', {})); }
        } else if (e.cardId) flashMid(ctx, (e.side === 'e' ? 'Foe plays ' : '') + def(e.cardId).name, 'foe');
        await wait(ms('flip'));
        return;
      }
      case 'finisher': {
        const band = e.side === 'p' ? ctx.els.lower : ctx.els.top;
        const hero = heroLike(e.leader);
        sfx('cutin');
        if (isArch(e.leader)) flashMid(ctx, (e.move || hero.move) + ': ' + ((SB.battle.FINISHERS[e.leader] || {}).text || ''), 'foe');
        const p = tryf('cutIn', () => SB.fx.cutIn(band, e.leader, e.move || hero.move, hero.element), null);
        await Promise.race([Promise.resolve(p), wait(SB.ms('cutIn') + 400)]);
        return;
      }
      case 'tactic': {
        const d = def(e.cardId);
        flashMid(ctx, (e.side === 'e' ? 'Foe: ' : '') + d.name + (e.mars ? ' (Mars retrograde)' : ''), e.side === 'e' ? 'foe' : 'sky');
        sfx('flip');
        const tgt = e.target === 'leader' ? leaderEl(ctx, e.side === 'p' ? 'e' : 'p') : (e.target && e.target.lane != null ? unitEl(ctx, e.target.side, e.target.lane) : null);
        if (tgt) { const c = center(tgt); tryf('sparks', () => SB.fx.sparks(c.x, c.y, SB.COLORS.cyan)); }
        await wait(ms('flip'));
        return;
      }
      case 'fizzle': flashMid(ctx, def(e.cardId).name + ' fizzles', 'dim'); await wait(ms('between')); return;
      case 'land': {
        const sl = slotEl(ctx, e.side, e.lane);
        const fin = s[e.side].lanes[e.lane];
        const src = fin && fin.uid === e.uid ? fin : { cardId: e.cardId, uid: e.uid };
        const d = def(e.cardId);
        const guard = fin && fin.uid === e.uid ? (fin.maxGuard || d.guard) : d.guard;
        const power = fin && fin.uid === e.uid ? fin.power : d.power;
        sl.innerHTML = ''; sl.className = 'slot';
        const c = cardEl(src, 'lane', { power, guard, maxGuard: guard, loaner: !!(fin && fin.loaner), sigils: fin ? (sigilsFor(ctx, fin) || undefined) : undefined });
        c.classList.add('slam'); sl.appendChild(c);
        ctx.view[e.side][e.lane] = { uid: e.uid, guard, power, el: c };
        sfx('slam'); burst(c, 'slam'); shake(ctx.els[e.side === 'e' ? 'elanes' : 'planes'], 3);
        await wait(ms('slam'));
        return;
      }
      case 'trait': {
        const el = unitEl(ctx, e.side, e.lane);
        num(el, cap(e.trait), SB.COLORS.goldHi);
        await wait(ms('between'));
        return;
      }
      case 'hit': {
        const from = e.from && e.from.lane != null ? unitEl(ctx, e.from.side, e.from.lane) : null;
        if (from) { from.classList.remove('strike-up', 'strike-down'); void from.offsetWidth; from.classList.add(e.from.side === 'p' ? 'strike-up' : 'strike-down'); }
        const toLeader = e.to && e.to.leader;
        const tgt = toLeader ? leaderEl(ctx, e.to.side) : unitEl(ctx, e.to.side, e.to.lane);
        const fu = e.from && e.from.lane != null ? s[e.from.side].lanes[e.from.lane] : null;
        const col = fu ? elColor(fu.element) : SB.COLORS.danger;
        if (tgt && e.amount) {
          num(tgt, '-' + e.amount, e.edge ? col : '#FFFFFF');
          if (e.edge) setTimeout(() => num(tgt, '+2 edge', col), 120);
          const c = center(tgt); tryf('sparks', () => SB.fx.sparks(c.x, c.y, col));
        }
        sfx(e.edge ? 'edge' : 'hit');
        if (!toLeader) {
          const v = viewUnit(ctx, e.to.side, e.to.lane) || seedView(ctx, e.to.side, e.to.lane);
          if (v) { v.guard = Math.max(0, v.guard - (e.amount || 0)); if (v.el) upd(v.el, { guard: v.guard }); }
        }
        if (e.pierce) { const L = leaderEl(ctx, e.to.side); setTimeout(() => num(L, '-' + e.pierce + ' pierce', SB.COLORS.magenta), 160); }
        await wait(ms('between'));
        return;
      }
      case 'heal': {
        const el = e.lane != null ? unitEl(ctx, e.side, e.lane) : leaderEl(ctx, e.side);
        num(el, '+' + e.amount, SB.COLORS.moss); sfx('heal');
        if (e.lane != null) { const v = viewUnit(ctx, e.side, e.lane) || seedView(ctx, e.side, e.lane); if (v) { v.guard += e.amount; if (v.el) upd(v.el, { guard: v.guard }); } }
        else if (e.side === 'p') renderBottom(ctx); else renderTop(ctx);
        await wait(ms('between'));
        return;
      }
      case 'guard': {
        const el = unitEl(ctx, e.side, e.lane);
        num(el, '+' + e.amount + ' guard', SB.COLORS.cyan); sfx('guard');
        const v = viewUnit(ctx, e.side, e.lane) || seedView(ctx, e.side, e.lane); if (v) { v.guard += e.amount; if (v.el) upd(v.el, { guard: v.guard }); }
        await wait(ms('between'));
        return;
      }
      case 'shatter': {
        const el = unitEl(ctx, e.side, e.lane);
        if (el) { burst(el, 'shatter'); el.classList.add('shattering'); }
        sfx('shatter');
        await wait(ms('shatter'));
        const sl = slotEl(ctx, e.side, e.lane); if (sl && el && el.parentNode === sl) sl.removeChild(el);
        ctx.view[e.side][e.lane] = null;
        return;
      }
      case 'leaderHit': {
        const el = leaderEl(ctx, e.side);
        if (e.side === 'p') { setFit(ctx.els.bottom.querySelector('.hpv'), String(e.hp)); shake(ctx.els.bottom.querySelector('.bb-hp'), 4); }
        else { const bar = ctx.els.top.querySelector('.hpbar'); if (bar) { bar.querySelector('i').style.width = (Math.max(0, e.hp) / (s.e.maxHp || 20) * 100) + '%'; bar.querySelector('.hpnum').textContent = Math.max(0, e.hp); } shake(ctx.els.top, 4); }
        num(el, '-' + e.amount, SB.COLORS.danger); sfx('hit');
        await wait(ms('between'));
        return;
      }
      case 'bindable': {
        const el = unitEl(ctx, 'e', e.lane);
        if (el) upd(el, { bindable: true });
        const sl = slotEl(ctx, 'e', e.lane); if (sl) sl.classList.add('bindable');
        sfx('bindReady');
        flashMid(ctx, 'Weak! Bind it now', 'gold');
        await wait(ms('between'));
        return;
      }
      case 'bound': {
        const el = unitEl(ctx, 'e', e.lane);
        if (el) { burst(el, 'bind'); el.classList.add('binding'); }
        sfx('bind'); setTimeout(() => sfx('catch'), SB.ms(300));
        // the leader's drawn bind flash, in the lower band (never over the board)
        if (tryf('shot', () => SB.art.shot(ctx.s.p.leader + '-bind'), null) && ctx.els.lower) tryf('cutIn', () => SB.fx.cutIn(ctx.els.lower, ctx.s.p.leader, 'Bind!', null, { shot: ctx.s.p.leader + '-bind' }));
        flashMid(ctx, 'Bound! ' + def((e.instance && e.instance.cardId) || (el && '')).name, 'gold big');
        if (e.instance) {
          ctx.boundList = ctx.boundList || []; ctx.boundList.push(e.instance);
          const reward = SB.meta.checkBounty(e.instance, ctx.s.sky || skyToday());
          if (reward) setTimeout(() => { flashMid(ctx, 'Sky Bounty! +' + reward + ' Skyglass', 'gold big'); sfx('coin'); }, SB.ms(700));
        }
        await wait(ms('bind'));
        return;
      }
      case 'archPhase': {
        renderTop(ctx);
        shake(ctx.els.top, 6); sfx('edge');
        tryf('burst', () => burst(ctx.els.top, 'win'));
        flashMid(ctx, e.ascend ? 'Health broken! ' + firstName(s.e.leader) + ' ascends: +1 Starlight every turn' : 'Health broken! The rest of that damage is lost', 'danger big');
        await wait(SB.ms('banner') * 0.7);
        return;
      }
      case 'archBeast': flashMid(ctx, ((SB.archons.get(s.e.leader) || {}).beast || {}).name + ' falls! The middle lane is open', 'gold big'); sfx('shatter'); await wait(SB.ms('banner') / 2); return;
      case 'archSeal': { renderLanes(ctx); flashMid(ctx, 'Lane ' + (e.lane + 1) + ' is sealed this turn', 'foe'); return; }
      case 'archAbsorb': { num(leaderEl(ctx, 'e'), e.amount + ' ignored', SB.COLORS.moss); await wait(ms('between')); return; }
      case 'archCopy': flashMid(ctx, firstName(s.e.leader) + ' copies your ' + def(e.cardId).name, 'foe'); await wait(ms('between')); return;
      case 'archSink': flashMid(ctx, 'Your ' + def(e.cardId).name + ' sinks back into your deck', 'foe'); renderHand(ctx); await wait(ms('between')); return;
      case 'finisherReady': {
        if (e.side === 'p') { ctx.els.face.classList.add('ready'); sfx('bindReady'); }
        return;
      }
      case 'win': sfx('win'); burst(ctx.els.mid, 'win'); tryf('heroLine', () => { setHeroLine(ctx, 'p', WIN_LINES[ctx.s.p.leader] || 'We did it!', 'win'); setHeroLine(ctx, 'e', isArch(ctx.s.e.leader) ? SB.foeInfo(ctx.s.e.leader).lines[2] : 'Not bad. Not bad at all.', 'hurt'); }); flashMid(ctx, ctx.wild ? 'Clear! The wild ones are yours' : isArch(ctx.s.e.leader) ? 'Archon defeated! ' + SB.foeInfo(ctx.s.e.leader).role + ' shaken' : 'Victory!', 'gold big'); await wait(SB.ms('banner') / 2); return;
      case 'loss': sfx('loss'); tryf('heroLine', () => { setHeroLine(ctx, 'p', 'Ugh... I\u2019ll get you next time.', 'hurt'); setHeroLine(ctx, 'e', isArch(ctx.s.e.leader) ? SB.foeInfo(ctx.s.e.leader).lines[1] : 'The sky picked a side tonight.', 'win'); }); flashMid(ctx, 'Your leader fell', 'danger big'); await wait(SB.ms('banner') / 2); return;
      case 'flee': sfx('flee'); flashMid(ctx, 'Dawn: the rest fled', 'dim big'); await wait(SB.ms('banner') / 2); return;
      default: return;
    }
  }
  function seedView(ctx, side, lane) {
    const el = unitEl(ctx, side, lane); if (!el) return null;
    const g = el.querySelector('.c-grd span, .gem.grd, .grd');
    const v = { uid: el.dataset.uid, guard: g ? parseInt(g.textContent, 10) || 0 : 0, el };
    ctx.view[side][lane] = v; return v;
  }
  function flashMid(ctx, text, cls) {
    ctx.flashMid = true;
    midText(ctx, text, cls);
    clearTimeout(ctx.midT);
    ctx.midT = setTimeout(() => { ctx.flashMid = false; if (!ctx.ended) midText(ctx, bannerLine(ctx), (ctx.s.banners || []).length ? 'sky' : 'dim'); }, SB.ms('banner'));
  }

  // ---- end of a fight: panels replace the lower band (never over the board) ----
  function lowerPanel(ctx, build) {
    const p = ctx.els.panel; p.innerHTML = '';
    ctx.els.hand.classList.add('show-panel');
    ctx.els.bottom.classList.add('hidden');
    ctx.els.lower.classList.add('panel-mode');
    build(p);
    p.classList.remove('hidden');
    refit(p);
  }
  function endFight(ctx) {
    if (ctx.endShown) return;
    stopClock(ctx); tryf('dawn', () => SB.audio.setDawn(false));
    const s = ctx.s, res = s.over;
    if (ctx.tutorial) return endTutorial(ctx);
    if (ctx.friend) return endFriend(ctx);
    if (res === 'loss' && !ctx.swAsked) { ctx.swAsked = true; return offerSecondWind(ctx); }
    ctx.endShown = true;
    const exp = ctx.exp, node = ctx.node;
    const sum = tryf('summary', () => SB.battle.summary(s), { result: res, turns: s.turn, hpLeft: s.p.hp, bound: [] }) || { result: res };
    if ((!sum.bound || !sum.bound.length) && ctx.boundList) sum.bound = ctx.boundList;
    const fr = tryf('finishNode', () => SB.expedition.finishNode(exp, node, sum), { skyglass: 0 }) || { skyglass: 0 };
    if (typeof s.binds === 'number' && ctx.wild) exp.binds = s.binds;
    if (fr.skyglass) SB.meta.addSkyglass(fr.skyglass);
    if (res === 'loss') { exp.done = true; exp.result = exp.result || 'lost'; }
    if (node.type === 'boss' && res === 'win') { exp.done = true; exp.result = exp.result || 'complete'; }
    if (node.type === 'boss' && res !== 'win' && !exp.done) { exp.done = true; exp.result = 'lost'; }
    delete exp._battle;
    meta().fights = (meta().fights | 0) + 1;
    SB.meta.setCurrent(exp);
    SB.log.fight(s, { node: node.type, clock: ctx.clockSecs, secondWind: !!ctx.secondWindUsed, expedition: exp.id, daily: !!exp.daily, skyglass: fr.skyglass || 0, maxHp: exp.maxHp || 20, expHpAfter: exp.hp,
      stage: (node.type === 'boss' || node.type === 'rival') && exp.boss ? exp.boss.stage : null, rematch: node.type === 'boss' && exp.boss ? !!exp.boss.rematch : null, deckPower: Math.round(tryf('dp', () => SB.cards.deckRating(SB.meta.deckInstances()), 0) || 0) });
    const boundN = (sum.bound || []).length;
    ctx.skySheet = false; ctx.detailOpenPause = false;
    if (sum.sky) {   // the run's running total, for the results screen
      const sh = exp.skyHelp || (exp.skyHelp = { you: 0, foe: 0, saved: 0, cards: 0, by: {} });
      sh.you += sum.sky.you | 0; sh.foe += sum.sky.foe | 0; sh.saved += sum.sky.saved | 0; sh.cards += sum.sky.cards | 0;
      (sum.sky.youBy || []).forEach(x => { sh.by[x.name] = (sh.by[x.name] || 0) + x.dmg; });
      SB.meta.setCurrent(exp);
    }
    lowerPanel(ctx, p => {
      const t = res === 'win' ? (node.type === 'boss' ? bossName(exp) + ' falls! Expedition complete' : 'Victory!') : res === 'flee' ? 'Dawn broke: the rest fled' : 'Defeat';
      p.appendChild(fit(t, { max: 22, min: 14, lines: 1, cls: 'dela ' + (res === 'win' ? 'gold' : res === 'loss' ? 'danger' : 'cyan') }));
      const bits = [];
      if (fr.skyglass) bits.push('+' + fr.skyglass + ' Skyglass');
      if (boundN) bits.push(boundN + ' bound');
      bits.push('♥ ' + Math.max(0, exp.hp) + ' left');
      p.appendChild(fit(bits.join(' · '), { max: 15, min: 12, lines: 1 }));
      // what the sky did in this fight (numbers counted by battle.js as the hits landed)
      if (sum.sky) {
        const sl = tryf('skyResult', () => SB.battle.skyResult(sum.sky, s.mode, s.fx), ['', '']) || ['', ''];
        const short = 'Sky: +' + (sum.sky.you | 0) + ' damage for you' + (sum.sky.foe ? ', +' + sum.sky.foe + ' for ' + (ctx.wild ? 'them' : 'your foe') : '');
        p.appendChild(fit(sl[0] + (sl[1] ? '. ' + sl[1] : ''), { max: 13, min: 12, lines: 2, cls: 'cyan', short }));
      }
      p.appendChild(btn(exp.done ? 'See your catches' : 'Back to the map', { cls: 'primary', id: 'continue', max: 18, onClick: () => UI.go(exp.done ? 'results' : 'map') }));
    });
    if (res === 'win') { const c = center(ctx.els.mid); tryf('burst', () => SB.fx.burst(c.x, c.y, 'win')); }
  }
  function offerSecondWind(ctx) {
    const s = ctx.s, exp = ctx.exp;
    const costs = [300, 600, 900]; const n = exp.secondWinds | 0;
    const cost = costs[Math.min(n, 2)];
    let chk = { winRate: 0, offer: false };
    if (n < 3) chk = tryf('secondWind', () => SB.ai.secondWind(s, { hp: 3, redraw: 4 }), chk) || chk;
    lowerPanel(ctx, p => {
      p.appendChild(fit(firstName(SB.HEROINES[s.p.leader] ? s.p.leader : 'vivi') + ' is down', { max: 20, min: 14, lines: 1, cls: 'dela danger' }));
      if (chk.offer) {
        p.appendChild(fit('Second Wind: back with 3 health and a fresh hand. It wins ' + Math.round((chk.winRate || 0) * 100) + '% of replays.', { max: 13, min: 12, lines: 2 }));
        const row = h('div', 'row2');
        const can = meta().skyglass >= cost;
        row.appendChild(btn(can ? 'Second Wind · ' + cost : 'Need ' + cost + ' Skyglass', { cls: 'gold', id: 'sw-yes', max: 15, disabled: !can, onClick: () => takeSecondWind(ctx, cost, chk) }));
        row.appendChild(btn('End expedition', { cls: 'small', id: 'sw-no', max: 15, onClick: () => { closePanel(ctx); endFight(ctx); } }));
        p.appendChild(row);
      } else {
        p.appendChild(fit('No Second Wind: the replays say this fight can\u2019t be turned around.', { max: 13, min: 12, lines: 2 }));
        p.appendChild(btn('End expedition', { cls: 'primary', id: 'sw-no', max: 16, onClick: () => { closePanel(ctx); endFight(ctx); } }));
      }
    });
  }
  function closePanel(ctx) {
    ctx.els.panel.classList.add('hidden'); ctx.els.hand.classList.remove('show-panel'); ctx.els.bottom.classList.remove('hidden'); ctx.els.lower.classList.remove('panel-mode');
  }
  function takeSecondWind(ctx, cost, chk) {
    const s = ctx.s, exp = ctx.exp;
    if (meta().skyglass < cost) return;
    SB.meta.addSkyglass(-cost);
    exp.secondWinds = (exp.secondWinds | 0) + 1;
    ctx.secondWindUsed = true; ctx.swAsked = false;
    let swEv = [];
    if (SB.battle.secondWind) swEv = tryf('battle.secondWind', () => SB.battle.secondWind(s, { hp: 3, redraw: 4 }), []) || [];
    if (s.over === 'loss') applySecondWind(s);
    SB.log.record('setting', { setting: 'secondWind', cost, winRate: chk.winRate });
    closePanel(ctx);
    sfx('heal'); burst(ctx.els.face, 'bind');
    SB.meta.setCurrent(exp);
    (async () => {
      ctx.endShown = false;
      await play(ctx, swEv.filter(e => e.t !== 'secondWind'));
      flashMid(ctx, 'Second Wind! Back in the fight', 'gold big');
      const ev = tryf('startTurn', () => SB.battle.startTurn(s), []) || [];
      await play(ctx, ev);
      saveMid(ctx);
      inputPhase(ctx);
    })();
  }
  // Fallback when battle.js has no secondWind helper: 3 health, hand back into the deck, fresh hand of 4.
  function applySecondWind(s) {
    s.over = null;
    s.p.hp = 3;
    const deck = s.p.deck || s.p.draw || null;
    if (Array.isArray(deck)) {
      (s.p.hand || []).forEach(hd => deck.push({ uid: hd.uid, cardId: hd.cardId }));
      s.p.hand = [];
      const r = U.rng((s.seed || 7) + s.turn * 31);
      const sh = U.shuffle(deck, r); deck.length = 0; sh.forEach(x => deck.push(x));
      for (let i = 0; i < 4 && deck.length; i++) { const c = deck.shift(); const d = def(c.cardId); s.p.hand.push({ uid: c.uid, cardId: c.cardId, cost: d.cost }); }
      s.p.deckCount = deck.length;
    }
  }

  function endTutorial(ctx) {
    if (ctx.endShown) return; ctx.endShown = true;
    hidePointer(ctx);
    const s = ctx.s;
    const sum = tryf('summary', () => SB.battle.summary(s), { bound: [] }) || { bound: [] };
    let bound = (sum.bound && sum.bound.length ? sum.bound : ctx.boundList) || [];
    if (!bound.length) bound = Object.values(ctx.wildInst).slice(0, 1);
    bound.forEach(b => SB.meta.addCatch(b));
    meta().tutorialDone = true; meta().fights = (meta().fights | 0) + 1; SB.meta.save();
    SB.log.fight(s, { node: 'tutorial', clock: 0, secondWind: false });
    showTip(ctx, 'Bound! Your first catch. Now the real sky is waiting.', 0);
    lowerPanel(ctx, p => {
      p.appendChild(fit('Bound! First catch', { max: 22, min: 14, lines: 1, cls: 'dela gold' }));
      p.appendChild(fit((bound[0] ? def(bound[0].cardId).name : 'Ramspark') + ' joins your deck in place of a loaner.', { max: 14, min: 12, lines: 2 }));
      p.appendChild(btn('Open the sky card', { cls: 'primary', id: 'continue', max: 18, onClick: () => UI.go('home', { radio: 'That\u2019s today\u2019s real sky. Run the daily expedition: Ramsparks are out!' }) }));
    });
  }
  function finishTutorialFallback(ctx) { ctx.s.over = ctx.s.over || 'win'; endTutorial(ctx); }

  // =====================================================================
  // RESULTS: keep up to three, release the rest
  // =====================================================================
  screens.results = function (cur) {
    music('map');
    const exp = meta().current;
    if (!exp) { UI.go('home'); return; }
    const wrap = h('div', 'results');
    wrap.appendChild(header(exp.result === 'complete' ? 'Expedition complete' : 'Expedition over', false));
    const sum = h('div', 'res-sum panel with-hero');
    const resLead = SB.HEROINES[meta().leader] ? meta().leader : 'vivi';
    sum.appendChild(h('div', 'res-hero', portrait(resLead, exp.result === 'complete' ? 'win' : 'idle', 'bust')));
    sum.appendChild(fit((exp.result === 'complete' ? 'You beat ' + bossName(exp) + '! ' : 'The run ends here. ') + 'Earned ' + (exp.earned | 0) + ' Skyglass on the way.', { max: 15, min: 12, lines: 2 }));
    wrap.appendChild(sum);
    if (exp.skyHelp) {   // the sky over the whole run (battle.js counted it fight by fight)
      const k = exp.skyHelp, top = Object.keys(k.by || {}).sort((a, b) => k.by[b] - k.by[a]).slice(0, 2);
      const bits = [];
      if (k.you) bits.push('+' + k.you + ' damage' + (top.length ? ' (' + top.map(n => n + ' ' + k.by[n]).join(', ') + ')' : ''));
      if (k.saved > 0) bits.push(k.saved + ' Starlight saved');
      if (k.cards) bits.push(k.cards + ' extra card' + (k.cards > 1 ? 's' : ''));
      const t = bits.length ? 'The sky helped you this run: ' + bits.join(', ') + (k.foe ? '. Your foes got +' + k.foe + ' damage from it.' : '.') : 'The sky\u2019s boosts didn\u2019t touch your cards this run. Check Today\u2019s sky effects on Home for good picks.';
      const sr = h('div', 'res-info skx-run');
      sr.appendChild(fit(t, { max: 13, min: 12, lines: 3, cls: 'cyan', short: bits.length ? 'Sky helped you: ' + bits[0] : 'No sky help this run' }));
      wrap.appendChild(sr);
    }
    const bound = exp.bound || [];
    const keep = new Set(bound.slice(0, 3).map(b => b.uid));
    const info = h('div', 'res-info');
    const infoT = fit('', { max: 14, min: 12, lines: 2, cls: 'gold' }); info.appendChild(infoT);
    wrap.appendChild(info);
    const grid = h('div', 'res-grid');
    const refresh = () => {
      setFit(infoT, bound.length ? 'Keep up to 3 (' + keep.size + ' picked). The rest are released for 15 Skyglass each.' : 'No creatures bound this time.');
      grid.querySelectorAll('.cell').forEach(c => { const k = keep.has(c.dataset.uid); c.classList.toggle('kept', k); const t = c.querySelector('.keep-tag [data-fit]'); if (t) setFit(t, k ? 'Keep' : 'Release'); });
      setBtn(go, bound.length ? 'Keep ' + keep.size + ', release ' + (bound.length - keep.size) : 'Back home');
    };
    bound.forEach(b => {
      const cell = h('div', 'cell'); cell.dataset.uid = b.uid;
      cell.appendChild(cardEl(b, 'board', { sigils: { season: b.seasonSign, star: b.starSign, seasonTrue: !!b.seasonTrue, starTrue: !!b.starTrue } }));
      const tag = h('div', 'keep-tag'); tag.appendChild(fit('Keep', { max: 12, min: 12, lines: 1 })); cell.appendChild(tag);
      cell.addEventListener('click', () => {
        if (keep.has(b.uid)) keep.delete(b.uid); else if (keep.size < 3) keep.add(b.uid); else { sfx('error'); return; }
        sfx('tap'); refresh();
      });
      grid.appendChild(cell);
    });
    if (!bound.length) grid.appendChild(h('div', 'res-big-hero', portrait(resLead, exp.result === 'complete' ? 'win' : 'idle', 'full')));
    wrap.appendChild(grid);
    const go = btn('Keep',{ cls: 'primary big', id: 'keep', max: 18, onClick: () => finishExpedition(exp, Array.from(keep)) });
    const foot = h('div', 'res-foot'); foot.appendChild(go); wrap.appendChild(foot);
    UI.stage.appendChild(wrap);
    refresh();
  };
  // Settle a finished run: keep catches, pay Skyglass, count the run, climb the Sky Circuit, unlock leaders.
  function settleExpedition(exp, keptUids) {
    const r = tryf('expedition.end', () => SB.expedition.end(exp, keptUids), null) || { kept: (exp.bound || []).filter(b => keptUids.indexOf(b.uid) >= 0), releasedSkyglass: 0, bonus: 0 };
    const kept = r.kept || [];
    kept.forEach(k => SB.meta.addCatch(k));
    (r.tactics || []).forEach(t => SB.meta.addTactic(t));
    let gain = (r.releasedSkyglass | 0) + (r.bonus | 0);
    const st = meta();
    st.expeditionsDone = (st.expeditionsDone | 0) + 1;
    // Sky Circuit: a first win over a stage's boss moves you up and pays its reward
    let clear = null;
    if (exp.result === 'complete') {
      const B = exp.boss || { stage: (st.ladder.cleared | 0) + 1, leader: 'tomoe', rematch: (st.ladder.cleared | 0) > 0 };
      st.ladder.wins = (st.ladder.wins | 0) + 1;
      if (!B.rematch && B.stage > (st.ladder.cleared | 0)) {
        const L = SB.ladderStage(B.stage);
        st.ladder.cleared = B.stage;
        clear = { stage: B.stage, place: L.place, foe: B.leader, skyglass: L.skyglass, trophy: null };
        gain += L.skyglass | 0;
        const lin = SB.LINEAGE_BY_ELEMENT[heroLike(B.leader).element];
        const tdef = tryf('trophy', () => SB.cards.list(c => c.kind === 'creature' && c.lineage === lin && c.tier === L.trophyTier)[0], null);
        if (tdef) {
          const inst = tryf('makeInstance', () => SB.cards.makeInstance(tdef.id, null, 'moon', {}), null);
          if (inst) { SB.meta.addCatch(inst); clear.trophy = tdef.id; }
        }
      }
    }
    if (gain) SB.meta.addSkyglass(gain);
    const newLeaders = syncUnlocks(st);
    if (exp.daily) { SB.meta.finishDaily(); st.daily.kept = kept.length; st.daily.bound = (exp.bound || []).length; }
    SB.log.record('expedition', { daily: !!exp.daily, result: exp.result || 'complete', steps: exp.steps.length, reached: exp.pos ? exp.pos.step + 1 : 0, earned: exp.earned | 0, bound: (exp.bound || []).map(b => b.cardId), kept: kept.map(b => b.cardId), hpLeft: exp.hp, secondWinds: exp.secondWinds | 0, released: r.releasedSkyglass | 0, bonus: r.bonus | 0, index: exp._index || null, weather: exp._weather || null, boss: exp.boss || null, stageClear: clear ? clear.stage : null });
    SB.meta.setCurrent(null);
    SB.meta.save();
    return { kept, gain, newLeaders, clear };
  }
  // A run that ended but was never settled (results screen left, page closed): settle it with the first catches
  function settleStale() {
    const st = meta(), exp = st.current;
    if (!exp || !exp.done) return null;
    const KM = (SB.expedition && SB.expedition.KEEP_MAX) || 3;
    return settleExpedition(exp, (exp.bound || []).slice(0, KM).map(b => b.uid));
  }
  function finishExpedition(exp, keptUids) {
    const o = settleExpedition(exp, keptUids);
    sfx('coin');
    if (o.clear || o.newLeaders.length) { UI.go('stageclear', o); return; }
    const parts = [];
    if (o.kept.length) parts.push(o.kept.length + ' kept');
    if (o.gain) parts.push('+' + o.gain + ' Skyglass');
    let tail = (o.kept.length && !meta().firstMergeDone ? 'Two of a kind? Merge them in the Observatory!' : 'See you on the next sky.');
    if (exp.result === 'complete' && exp.boss && exp.boss.rematch) {
      const c = circuitNow();
      tail = 'Rematch won against ' + firstName(exp.boss.leader) + '!' + (c && !c.next.ready ? ' Stage ' + c.next.stage + ' opens at Deck Power ' + c.next.need + ' (yours: ' + deckPower() + ').' : ' Stage ' + (c ? c.next.stage : '') + ' is open: your next boss is ' + (c ? firstName(c.next.leader) : '') + '.');
    }
    UI.go('home', { radio: (parts.length ? parts.join(' · ') + '. ' : '') + tail });
  }

  // =====================================================================
  // STAGE CLEAR / UNLOCK: what you won and what changed
  // =====================================================================
  screens.stageclear = function (cur, p) {
    music('home');
    const st = meta();
    const wrap = h('div', 'stageclear');
    const sc = h('div', 'sc2-scroll');
    const c = p.clear;
    const hero = h('div', 'sc2-hero');
    if (c) {
      hero.appendChild(h('div', 'sc2-face me', portrait(st.leader, 'win', 'bust')));
      hero.appendChild(h('div', 'sc2-face foe', portrait(c.foe, 'idle', 'face')));
    } else hero.appendChild(h('div', 'sc2-face me', portrait(p.newLeaders[0], 'win', 'bust')));
    sc.appendChild(hero);
    const box = h('div', 'panel sc2-box');
    const add = (t, cls, max) => box.appendChild(fit(t, { max: max || 15, min: 12, lines: 3, cls: cls || '' }));
    if (c) {
      if (isArch(c.foe)) {
        const F = SB.foeInfo(c.foe);
        add(F.name + ' defeated!', 'dela gold', 26);
        add('You broke ' + F.first + '\u2019s hold on ' + ((SB.archons.get(c.foe) || {}).signName || '') + '. One more sign of the zodiac is back in human hands.');
      } else {
        add('Stage ' + c.stage + ' cleared!', 'dela gold', 26);
        add('You beat ' + firstName(c.foe) + ' at the ' + c.place + '. Friends off stage, rivals on it: she cheers you on to the next stage.');
      }
      add('What you won', 'gold dela-s', 15);
      add('+' + c.skyglass + ' Skyglass');
      if (c.trophy) { const d = def(c.trophy); add('Trophy creature: ' + d.name + ' (tier ' + d.tier + ', ' + (d.element || '') + '). It took a loaner\u2019s place in your deck, so your Deck Power went up.'); }
    } else {
      add('New leader!', 'dela gold', 26);
    }
    (p.newLeaders || []).forEach(id => { const H = SB.HEROINES[id]; add(firstName(id) + ' can now lead your deck. Her Finisher, ' + H.move + ': ' + ((SB.battle.FINISHERS[id] || {}).text || '') + ' Tap her in the troupe on Home to switch.', 'cyan'); });
    const nx = circuitNow();
    if (nx) {
      add('What\u2019s next', 'gold dela-s', 15);
      if (isArch(nx.next.leader) && nx.next.locked) add(heroLike(nx.next.leader).name + ' is next, but hasn\u2019t reached the sky yet. Until it does, expeditions end with a rematch against ' + firstName(nx.leader) + '.');
      else if (isArch(nx.next.leader)) add(heroLike(nx.next.leader).name + (nx.next.ready ? ' is next. Your Deck Power ' + deckPower() + ' is enough, so your next expedition ends with it.' : ' opens at Deck Power ' + nx.next.need + '. Yours is ' + deckPower() + '. Until then, expeditions end with a rematch against ' + firstName(nx.leader) + '.'));
      else if (nx.next.ready) add('Stage ' + nx.next.stage + ': ' + firstName(nx.next.leader) + ' at the ' + nx.next.place + '. Your Deck Power ' + deckPower() + ' is enough, so your next expedition ends with her.');
      else add('Stage ' + nx.next.stage + ': ' + firstName(nx.next.leader) + ' at the ' + nx.next.place + ' opens at Deck Power ' + nx.next.need + '. Yours is ' + deckPower() + '. Until then, expeditions end with a rematch against ' + firstName(nx.leader) + '. Grow your Deck Power by catching creatures and merging copies into stronger tiers.');
    }
    sc.appendChild(box);
    wrap.appendChild(sc);
    const act = h('div', 'home-actions');
    (p.newLeaders || []).forEach(id => act.appendChild(btn('Lead with ' + firstName(id), { cls: 'gold', id: 'lead-' + id, max: 16, onClick: () => { st.leader = id; SB.meta.save(); SB.log.record('setting', { setting: 'leader', value: id }); UI.go('home', { radio: firstName(id) + ' now leads your deck.' }); } })));
    act.appendChild(btn('Back home', { cls: 'primary big', id: 'continue', max: 18, onClick: () => UI.go('home') }));
    wrap.appendChild(act);
    UI.stage.appendChild(wrap);
  };

  // =====================================================================
  // OBSERVATORY: the merge board, hosted by Mizore from her radio booth in the dome
  // =====================================================================
  screens.observatory = function (cur, params) {
    music('home');
    const st = meta();
    const wrap = h('div', 'obs');
    wrap.appendChild(header('Observatory'));
    const host = h('div', 'obs-host' + (params.celebrate ? ' cheer' : ''));
    host.innerHTML = '<div class="obs-host-face">' + (tryf('portrait', () => SB.art.portrait('mizore', params.celebrate ? 'win' : 'idle', 'face')) || '') + '</div>';
    const ht = h('div', 'obs-host-text');
    const anyT2 = st.collection.some(c => def(c.cardId).tier === 2);
    let line = 'Tap a card, then a lit partner. Two copies merge into the next tier.';
    if (params.msg) line = params.msg;
    else if (anyT2 && SB.meta.tip('drift')) line = 'A tier 2! Gold sigils mark a true half. Pair a Season-true and a Star-true tier 2 for a Drift form.';
    else if (SB.meta.tip('mergeboard')) line = 'Live from my booth: the merge board! Tap a card and its merge partners light up. Loaners can\u2019t merge.';
    ht.appendChild(fit(SB.HEROINES.mizore.name + ' · Observatory booth', { max: 13, min: 12, lines: 1, cls: 'gold', short: firstName('mizore') + ' · booth' }));
    ht.appendChild(fit(line, { max: 14, min: 12, lines: 3 }));
    host.appendChild(ht);
    wrap.appendChild(host);
    const scroll = h('div', 'obs-scroll');
    const grid = h('div', 'obs-grid');
    scroll.appendChild(grid);
    const panel = h('div', 'obs-panel panel');
    scroll.appendChild(panel);
    const drift = h('div', 'obs-drift');
    scroll.appendChild(drift);
    wrap.appendChild(scroll);
    UI.stage.appendChild(wrap);

    const order = { aries: 0, taurus: 1, gemini: 2, cancer: 3, storm: 4, moon: 5 };
    const cards = st.collection.slice().sort((a, b) => {
      const da = def(a.cardId), db = def(b.cardId);
      return ((order[da.lineage] || 9) - (order[db.lineage] || 9)) || ((tierN(da.tier)) - (tierN(db.tier))) || String(a.cardId).localeCompare(b.cardId);
    });
    let sel = null;
    const renderGrid = () => {
      grid.innerHTML = '';
      const partners = sel ? new Set(cards.filter(c => c.uid !== sel && (SB.meta.mergeCheck(sel, c.uid) || {}).ok).map(c => c.uid)) : null;
      const slots = Math.max(20, Math.ceil(cards.length / 4) * 4);
      for (let i = 0; i < slots; i++) {
        const c = cards[i];
        const cell = h('div', 'cell' + (c ? '' : ' empty'));
        if (c) {
          cell.dataset.uid = c.uid;
          const ce = cardEl(c, 'board', { sigils: { season: c.seasonSign, star: c.starSign, seasonTrue: !!c.seasonTrue, starTrue: !!c.starTrue }, dim: !!(sel && sel !== c.uid && !partners.has(c.uid)) });
          cell.appendChild(ce);
          if (sel === c.uid) cell.classList.add('sel');
          if (partners && partners.has(c.uid)) cell.classList.add('lit');
          cell.addEventListener('click', () => tapCell(c));
        }
        grid.appendChild(cell);
      }
      refit(grid);
    };
    const showHint = () => {
      panel.innerHTML = '';
      let t = cards.length ? 'Skyglass: ' + meta().skyglass + '. Merge costs: tier 1 to 2, 40 (your first is free) · tier 2 to 3, 150 · Drift, 250 · two tier 3s into a Star form, 400.' : 'Your caught creatures land here. Run an expedition and Bind some!';
      if (sel) {
        const sd = def((SB.meta.find(sel) || {}).cardId), any = cards.some(c => c.uid !== sel && (SB.meta.mergeCheck(sel, c.uid) || {}).ok);
        if (any) t = 'Now tap a lit partner, or tap the card again to put it down.';
        else if (sd.tier === 'drift' || sd.tier === 'star') t = sd.name + ' is a final form: it can\u2019t merge any further. Tap it again to put it down.';
        else if ((SB.meta.find(sel) || {}).loaner) t = 'Loaner cards can\u2019t merge. Catch your own copy first.';
        else t = 'Nothing lights up: you need a second ' + sd.name + ' to merge with (' + (sd.tier === 3 ? 'two tier 3s make a Star form' : 'two copies make the next tier') + '). Tap it again to put it down.';
      }
      panel.appendChild(fit(t, { max: 14, min: 12, lines: 3 }));
      refit(panel);
    };
    const tapCell = (c) => {
      if (!sel) { sel = c.uid; sfx('tap'); renderGrid(); showHint(); return; }
      if (sel === c.uid) { sel = null; sfx('tap'); renderGrid(); showHint(); return; }
      const chk = SB.meta.mergeCheck(sel, c.uid);
      if (!chk.ok) { sel = c.uid; sfx('tap'); renderGrid(); showHint(); return; }
      sfx('flip'); preview(sel, c.uid, chk);
    };
    const preview = (ua, ub, chk) => {
      const a = SB.meta.find(ua), b = SB.meta.find(ub);
      panel.innerHTML = '';
      const row = h('div', 'pv-row');
      row.appendChild(cardEl(a, 'hand', {}));
      row.appendChild(h('div', 'pv-op', '+'));
      row.appendChild(cardEl(b, 'hand', {}));
      row.appendChild(h('div', 'pv-op', '→'));
      const rd = def(chk.resultId);
      const res = cardEl(chk.resultId, 'hand', { sigils: { season: a.seasonSign, star: a.starSign, seasonTrue: !!(a.seasonTrue || b.seasonTrue), starTrue: !!(a.starTrue || b.starTrue) } });
      res.classList.add('pv-result');
      row.appendChild(res);
      panel.appendChild(row);
      const ad = def(a.cardId);
      let t = rd.name + ': power ' + rd.power + ', guard ' + rd.guard + ', cost ' + rd.cost + '.';
      if (chk.drift) { const t3 = ad.next ? def(ad.next) : null; t = 'Drift form! ' + rd.name + ' (power ' + rd.power + ', guard ' + rd.guard + ') instead of ' + (t3 ? t3.name : 'tier 3') + '.'; }
      if (chk.star) t = 'Star form! Two ' + ad.name + 's fuse into ' + rd.name + ': power ' + rd.power + ', guard ' + rd.guard + ', still cost ' + rd.cost + ', with its lineage\u2019s strongest trait. A final form.';
      panel.appendChild(fit(t, { max: 14, min: 12, lines: 3, cls: chk.drift ? 'magenta' : chk.star ? 'gold' : '' }));
      const cost = chk.cost | 0, can = meta().skyglass >= cost;
      const r2 = h('div', 'row2');
      r2.appendChild(btn(cost === 0 ? 'Merge · free' : can ? 'Merge · ' + cost + ' Skyglass' : 'Need ' + cost + ' Skyglass', { cls: 'primary', id: 'merge-go', max: 15, disabled: !can, short: cost === 0 ? 'Merge' : 'Merge ' + cost, onClick: () => doMerge(ua, ub, res) }));
      r2.appendChild(btn('Cancel', { cls: 'small', id: 'merge-cancel', max: 15, onClick: () => { sel = null; renderGrid(); showHint(); } }));
      panel.appendChild(r2);
      refit(panel);
      requestAnimationFrame(() => { try { panel.scrollIntoView({ block: 'nearest', behavior: settings().reducedMotion ? 'auto' : 'smooth' }); } catch (e) { panel.scrollIntoView(false); } });
    };
    const doMerge = (ua, ub, resEl) => {
      const r = SB.meta.merge(ua, ub);
      if (!r.ok) { sfx('error'); panel.appendChild(fit(r.reason || 'No merge', { max: 13, min: 12, lines: 1, cls: 'danger' })); refit(panel); return; }
      sfx('merge'); burst(resEl, 'merge');
      tryf('flash', () => SB.fx.flash(r.drift ? SB.COLORS.magenta : SB.COLORS.gold));
      if (r.star) {   // Star form: its own flash moment, a gold starburst over the board with the leader cheering
        sfx('win');
        const ov = h('div', 'star-flash'); ov.innerHTML = '<div class="sf-rays"></div><div class="sf-face">' + portrait(meta().leader, 'win', 'bust') + '</div>';
        const tl = h('div', 'sf-title'); tl.appendChild(fit('\u2605 Star form! \u2605', { max: 30, min: 18, lines: 1, cls: 'dela' })); ov.appendChild(tl);
        const nm2 = h('div', 'sf-name'); nm2.appendChild(fit(def(r.instance.cardId).name, { max: 20, min: 14, lines: 1, cls: 'gold' })); ov.appendChild(nm2);
        UI.stage.appendChild(ov); refit(ov);
        tryf('flash2', () => setTimeout(() => SB.fx.flash(SB.COLORS.goldHi || SB.COLORS.gold), SB.ms(250)));
        tryf('burst2', () => burst(tl, 'win'));
      }
      const nm = def(r.instance.cardId).name;
      const msg = r.first ? 'On air: your first merge! ' + nm + ' is born, and it was free. It takes its parent\u2019s place in your deck.'
        : (r.star ? 'A Star form! ' : r.drift ? 'A Drift form! ' : '') + nm + ' is born! It takes its parent\u2019s place in your deck.';
      setTimeout(() => UI.go('observatory', { msg, celebrate: !!r.first }), SB.ms(r.star ? 2200 : 700));
    };
    renderGrid(); showHint();
    // Mizore cheers the first merge from her booth
    if (params.celebrate) requestAnimationFrame(() => { const f = host.querySelector('.obs-host-face'); burst(f, 'win'); sfx('win'); });
    // Drift hints: what each lineage's tier 2s still need, and when the sky next gives it
    const t2 = {};
    cards.forEach(c => { const d = def(c.cardId); if (d.tier === 2 && d.lineage) { t2[d.lineage] = t2[d.lineage] || { s: false, t: false }; if (c.seasonTrue) t2[d.lineage].s = true; if (c.starTrue) t2[d.lineage].t = true; } });
    const lines = [];
    Object.keys(t2).forEach(lin => {
      const need = [];
      if (!t2[lin].s) need.push(['season', 'Season half']);
      if (!t2[lin].t) need.push(['star', 'Star half']);
      if (!need.length) { lines.push(label(lin) + ' Drift: both halves in hand. Merge two tier 2s!'); return; }
      need.forEach(([half, nm]) => {
        const w = tryf('nextWindow', () => SB.sky.nextWindow(lin, half, today(), settings().driftBody), null);
        lines.push(label(lin) + ' Drift needs a ' + nm + (w ? ': ' + U.shortDate(w.start) + ' to ' + U.shortDate(w.end) : ''));
      });
    });
    if (lines.length) { drift.appendChild(fit('Drift hints (catch on these dates)', { max: 13, min: 12, lines: 1, cls: 'gold' })); lines.forEach(l => drift.appendChild(fit(l, { max: 13, min: 12, lines: 2 }))); }
  };
  // ---- play log export (Settings > Help) ----
  function logNote(fb, text, bad) { fb.innerHTML = ''; fb.appendChild(fit(text, { max: 13, min: 12, lines: 3 })); fb.classList.remove('hidden'); fb.classList.toggle('danger', !!bad); refit(fb); }
  function copyPlayLog(fb) {
    const txt = tryf('log.export', () => SB.log.exportText(), '') || '';
    const ok = () => logNote(fb, 'Copied the play log (' + Math.round(txt.length / 1024) + ' KB). Paste it into your chat with Claude.');
    const fallback = () => { try { const ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); const r = document.execCommand('copy'); ta.remove(); if (r) ok(); else logNote(fb, 'This browser would not copy. Use Send play log instead.', true); } catch (e) { logNote(fb, 'This browser would not copy. Use Send play log instead.', true); } };
    try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, fallback); else fallback(); } catch (e) { fallback(); }
  }
  function sendPlayLog(fb) {
    const txt = tryf('log.export', () => SB.log.exportText(), '') || '';
    const name = 'skybind-play-log-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json';
    let file = null;
    try { file = new File([txt], name, { type: 'application/json' }); } catch (e) { file = null; }
    const download = () => {   // last resort: save the file, then attach it in the Claude app
      try { const u = URL.createObjectURL(new Blob([txt], { type: 'application/json' })); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); logNote(fb, 'Saved ' + name + ' to your downloads. Attach it in your chat with Claude.'); }
      catch (e) { copyPlayLog(fb); }
    };
    try {
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: 'Skybind play log', text: 'Skybind play log, v' + SB.VERSION }).then(() => logNote(fb, 'Play log shared. Send it to Claude in the Claude app.'), e => { if (e && e.name === 'AbortError') return; download(); });
        return;
      }
    } catch (e) { /* fall through */ }
    download();
  }
  function tierN(t) { return t === 'star' ? 5 : t === 'drift' ? 4 : (t | 0); }

  // =====================================================================
  // DECK: 20 slots and the collection
  // =====================================================================
  screens.deck = function (cur, params) {
    music('home');
    const st = meta();
    const wrap = h('div', 'deckscr');
    wrap.appendChild(header('Deck'));
    const top = h('div', 'deck-top');
    const rating = tryf('deckRating', () => SB.cards.deckRating(SB.meta.deckInstances()), 0);
    const own = st.deck.filter(id => SB.meta.parse(id).kind === 'uid').length;
    top.appendChild(fit('Deck Power ' + Math.round(rating) + ' · ' + own + ' of your own · ' + st.deck.filter(id => SB.meta.parse(id).kind === 'loaner').length + ' loaners', { max: 13, min: 12, lines: 1, cls: 'gold' }));
    // the day's sky hint for deck building: which elements today's sky and weather favour, and how many of your cards
    const dSky = skyToday();
    const dLines = dSky ? tryf('explain', () => SB.battle.explain(SB.battle.effectsFor('wild', dSky, weatherToday().kind, isGentleExp(null)), { sky: dSky, mode: 'wild' }), []) : [];
    const dDeck = SB.meta.deckInstances() || [];
    const dPk = skyPicks(dLines, dDeck);
    if (dPk) { skxCss(); top.appendChild(para(dPk.text + ' ' + dPk.count + ' of your ' + dDeck.length + ' cards gain from it.', 'skx-tip')); }
    const lr = h('div', 'leader-row');
    lr.appendChild(fit('Leader', { max: 13, min: 12, lines: 1, cls: 'lr-l' }));
    leaderIds().forEach(id => {
      const ok = leaderOpen(st, id), need = SB.HEROINES[id].unlockRuns | 0;
      lr.appendChild(btn(ok ? firstName(id) : firstName(id) + ' · Stage ' + (SB.HEROINES[id].unlockStage || need), { cls: 'small' + (st.leader === id ? ' on' : ''), id: 'leader-' + id, max: 14, disabled: !ok, short: ok ? undefined : 'Locked', onClick: () => { st.leader = id; SB.meta.save(); SB.log.record('setting', { setting: 'leader', value: id }); UI.go('deck'); } }));
    });
    top.appendChild(lr);
    // friend battles: copy this deck as a code, or fight a friend's code
    const fr = h('div', 'row2 friend-row');
    const codeFb = h('div', 'share-fb hidden');
    const fp = h('div', 'friend panel' + (params.friendOpen ? '' : ' hidden'));
    fr.appendChild(btn('Copy deck code', { cls: 'cyan small', id: 'deck-code', max: 14, onClick: () => copyLine(SB.meta.deckCode(), codeFb, 'Copied! Send it to a friend.') }));
    fr.appendChild(btn('Battle a friend’s deck', { cls: 'magenta small', id: 'friend-open', max: 14, short: 'Battle a friend', onClick: () => { fp.classList.toggle('hidden'); refit(fp); if (!fp.classList.contains('hidden')) setTimeout(() => { try { inp.focus(); } catch (e) { /* none */ } }, 0); } }));
    top.appendChild(fr);
    top.appendChild(codeFb);
    fp.appendChild(para('Paste a friend’s deck code. Their 20 cards fight you as a rival led by Nyx. A win pays ' + FRIEND_REWARD + ' Skyglass.'));
    const inp = h('input', 'txt-in'); inp.type = 'text'; inp.placeholder = 'Paste a deck code (SKY-…)'; inp.setAttribute('aria-label', 'Friend’s deck code');
    inp.autocomplete = 'off'; inp.spellcheck = false; inp.dataset.id = 'friend-code';
    fp.appendChild(inp);
    const fmsg = para('', 'f-msg hidden');
    fp.appendChild(btn('Start the battle', { cls: 'primary', id: 'friend-go', max: 16, onClick: () => {
      const r = startFriendBattle(inp.value);
      if (r && !r.ok) { fmsg.textContent = r.reason; fmsg.classList.remove('hidden'); fmsg.classList.add('danger'); sfx('error'); }
    } }));
    fp.appendChild(fmsg);
    top.appendChild(fp);
    wrap.appendChild(top);
    const scroll = h('div', 'deck-scroll');
    const dl = h('div', 'deck-label'); dl.appendChild(fit('Your deck (20). Tap a card, then a card below to swap.', { max: 13, min: 12, lines: 1 })); scroll.appendChild(dl);
    const dg = h('div', 'deck-grid'); scroll.appendChild(dg);
    const det = h('div', 'deck-detail panel'); scroll.appendChild(det);
    const bl = h('div', 'deck-label'); bl.appendChild(fit('Collection, tactics and loaners', { max: 13, min: 12, lines: 1 })); scroll.appendChild(bl);
    const bg = h('div', 'deck-grid bench'); scroll.appendChild(bg);
    wrap.appendChild(scroll);
    UI.stage.appendChild(wrap);
    let selDeck = null, selBench = null;
    const srcOf = id => { const e = SB.meta.entry(id); return e; };
    const render = () => {
      dg.innerHTML = ''; bg.innerHTML = '';
      st.deck.forEach(id => dg.appendChild(slot(id, true)));
      const bench = SB.meta.bench();
      bench.forEach(id => bg.appendChild(slot(id, false)));
      if (!bench.length) bg.appendChild(fit('Nothing on the bench yet.', { max: 13, min: 12, lines: 1 }));
      det.innerHTML = '';
      const s = selDeck || selBench;
      if (s) { const e = srcOf(s); if (e) det.appendChild(detailNode(e, skyToday(), null)); }
      else det.appendChild(fit('Loaners are the Observatory\u2019s projections, 1 less power. Caught creatures replace them.', { max: 13, min: 12, lines: 2 }));
      refit(scroll);
    };
    const slot = (id, inDeck) => {
      const e = srcOf(id); const cell = h('div', 'cell');
      cell.dataset.id = id;
      if (!e) return cell;
      const p = SB.meta.parse(id);
      cell.appendChild(cardEl(e, 'hand', { loaner: p.kind === 'loaner', sigils: p.kind === 'uid' ? { season: e.seasonSign, star: e.starSign, seasonTrue: !!e.seasonTrue, starTrue: !!e.starTrue } : undefined }));
      if ((inDeck && selDeck === id) || (!inDeck && selBench === id)) cell.classList.add('sel');
      cell.addEventListener('click', () => {
        sfx('tap');
        if (inDeck) {
          if (selBench) { SB.meta.swapDeck(id, selBench); SB.log.record('setting', { setting: 'deckSwap', out: id, in: selBench }); selBench = null; selDeck = null; sfx('flip'); }
          else selDeck = selDeck === id ? null : id;
        } else {
          if (selDeck) { SB.meta.swapDeck(selDeck, id); SB.log.record('setting', { setting: 'deckSwap', out: selDeck, in: id }); selDeck = null; selBench = null; sfx('flip'); }
          else selBench = selBench === id ? null : id;
        }
        render();
      });
      return cell;
    };
    render();
  };

  // =====================================================================
  // SETTINGS
  // =====================================================================
  screens.settings = function (cur, params) {
    music('home');
    const st = meta(), set = st.settings;
    const wrap = h('div', 'settings');
    wrap.appendChild(header('Settings'));
    const scroll = h('div', 'set-scroll');
    const sec = (title) => { const p = h('div', 'set-sec panel'); p.appendChild(fit(title, { max: 15, min: 12, lines: 1, cls: 'gold dela-s' })); scroll.appendChild(p); return p; };
    const logSet = (k, v) => SB.log.record('setting', { setting: k, value: v });
    const sHelp = sec('Help');
    const hr = h('div', 'row2');
    hr.appendChild(btn('How to play', { cls: 'cyan', id: 'set-howto', max: 15, onClick: () => UI.go('howto', { from: 'settings' }) }));
    hr.appendChild(btn('Replay the walkthrough', { cls: 'small', id: 'set-replay', max: 14, onClick: () => { meta().coachSeen = {}; SB.meta.save(); UI.go('home', { radio: 'Walkthrough reset: each screen shows its tour again.' }); } }));
    sHelp.appendChild(hr);
    // v0.4.2 play log: every version keeps one on the phone; this sends it through the phone's share menu
    const nLog = (tryf('log.all', () => SB.log.all(), []) || []).length;
    const onCl = tryf('weather.host', () => SB.weather.host(), '') === 'claude', pend = tryf('log.pend', () => SB.log.formPending(), 0) | 0;
    sHelp.appendChild(fit('Play log: ' + nLog + ' records on this phone (fights, expeditions, merges, settings). ' + (onCl ? 'On this page they also go to the page\u2019s own database.' : 'Each play is also sent to the game creator\u2019s Google Form in the background' + (pend ? ' (' + pend + ' waiting to send)' : '') + '.') + ' Send or copy the whole log for Claude any time.', { max: 13, min: 12, lines: 4, cls: 'dim' }));
    const logFb = para('', 'loc-msg hidden gold');
    const lr2 = h('div', 'row2');
    lr2.appendChild(btn('Send play log', { cls: 'primary', id: 'set-sendlog', max: 15, onClick: () => sendPlayLog(logFb) }));
    lr2.appendChild(btn('Copy play log', { cls: 'small', id: 'set-copylog', max: 14, onClick: () => copyPlayLog(logFb) }));
    sHelp.appendChild(lr2); sHelp.appendChild(logFb);
    const choice = (p, lbl, opts, val, onPick) => {
      const r = h('div', 'set-row'); r.appendChild(fit(lbl, { max: 14, min: 12, lines: 2, cls: 'set-l' }));
      const g = h('div', 'set-opts');
      opts.forEach(([v, t]) => g.appendChild(btn(t, { cls: 'small' + (v === val ? ' on' : ''), max: 14, id: 'set-' + lbl.replace(/\W+/g, '') + '-' + v, onClick: () => onPick(v) })));
      r.appendChild(g); p.appendChild(r);
    };
    const slider = (p, lbl, key) => {
      const r = h('div', 'set-row'); r.appendChild(fit(lbl, { max: 14, min: 12, lines: 1, cls: 'set-l' }));
      const inp = h('input', 'slider'); inp.type = 'range'; inp.min = 0; inp.max = 100; inp.value = Math.round(set[key] * 100); inp.setAttribute('aria-label', lbl);
      const v = h('div', 'set-v'); v.textContent = inp.value + '%';
      inp.addEventListener('input', () => { set[key] = inp.value / 100; v.textContent = inp.value + '%'; tryf('vol', () => SB.audio.setVolume({ music: set.music, sfx: set.sfx })); });
      inp.addEventListener('change', () => { SB.meta.save(); logSet(key, set[key]); if (key === 'sfx') sfx('tap'); });
      r.appendChild(inp); r.appendChild(v); p.appendChild(r);
    };
    // Location for live weather: use my location, search a city, enter coordinates, clear
    const s0 = sec('Location · live weather');
    s0.dataset.id = 'set-location';
    const locBody = h('div', 'loc-body');
    s0.appendChild(locBody);
    let results = [];
    const renderLoc = (msgText, bad) => {
      locBody.innerHTML = '';
      if (!(tryf('weather.canGoLive', () => SB.weather.canGoLive(), true))) { liveElsewhere(locBody, false); return; }
      const pl = tryf('weather.place', () => SB.weather.place(), null);
      const stt = tryf('weather.status', () => SB.weather.status(U.dateKey()), null) || {};
      const coordTxt = pl ? pl.lat.toFixed(1) + ', ' + pl.lon.toFixed(1) : '';
      locBody.appendChild(para(pl ? 'Place: ' + pl.name + (pl.name.indexOf(coordTxt) >= 0 ? '' : ' (' + coordTxt + ')') : 'No place set: you set the weather by hand each day.', 'loc-cur'));
      const live = tryf('credit', () => SB.weather.credit(U.dateKey()), '');
      locBody.appendChild(para('Where the weather comes from: MET Norway, Norway\u2019s national weather service, which forecasts the whole world (data CC BY 4.0). Open-Meteo (CC BY 4.0) is the backup forecast and the city search. Wherever you see MET Norway in the game, it names the weather service, not your location.', 'dim loc-src'));
      if (pl) locBody.appendChild(para(stt.loading ? 'Checking live weather\u2026' : live || (stt.reason === 'offline' ? 'You\u2019re offline: live weather can\u2019t load.' : 'Live weather can\u2019t load here, so the home screen keeps the one-tap picker.'), live ? 'cyan loc-live' : 'dim loc-live'));
      const msg = para(msgText || '', 'loc-msg' + (msgText ? '' : ' hidden') + (bad ? ' danger' : ' gold'));
      locBody.appendChild(btn('Use my location', { cls: 'cyan', id: 'loc-gps', max: 16, onClick: () => useMyLocation(msg, () => renderLoc('Place set from your location.')) }));
      // city search
      locBody.appendChild(fit('Search a city', { max: 13, min: 12, lines: 1, cls: 'loc-lbl' }));
      const sr = h('div', 'loc-row');
      const q = h('input', 'txt-in'); q.type = 'search'; q.placeholder = 'City name'; q.setAttribute('aria-label', 'City name'); q.autocomplete = 'off'; q.dataset.id = 'loc-q';
      sr.appendChild(q);
      const go = () => {
        const text = q.value.trim();
        if (text.length < 2) { renderLoc('Type at least 2 letters of a city.', true); return; }
        msg.textContent = 'Searching\u2026'; msg.classList.remove('hidden', 'danger');
        let sp; try { sp = SB.weather.search(text); } catch (e) { sp = null; }
        if (!sp || typeof sp.then !== 'function') sp = Promise.reject(new Error('nosearch'));
        sp.then(list => {
          results = list || [];
          renderLoc(results.length ? 'Tap your place:' : 'No place found for \u201c' + text + '\u201d. Try another spelling.', !results.length);
        }, () => { results = []; renderLoc('City search can\u2019t load here. Enter your coordinates instead.', true); });
      };
      q.addEventListener('keydown', ev => { if (ev.key === 'Enter') go(); });
      sr.appendChild(btn('Search', { cls: 'small', id: 'loc-search', max: 14, onClick: go }));
      locBody.appendChild(sr);
      locBody.appendChild(msg);
      if (results.length) {
        const rl = h('div', 'loc-results');
        results.forEach((r, i) => rl.appendChild(btn(r.name, { cls: 'small loc-pick', id: 'loc-pick-' + i, max: 14, onClick: () => {
          const v = SB.weather.setPlace(r); results = [];
          if (!v) { renderLoc('That place can\u2019t be used.', true); return; }
          SB.log.record('setting', { setting: 'location', value: 'search' });
          renderLoc('Place set: ' + v.name + '. Checking the weather\u2026');
          SB.weather.refresh({ force: true }).then(() => renderLoc());
        } })));
        locBody.appendChild(rl);
      }
      // coordinates
      locBody.appendChild(fit('Or enter latitude and longitude', { max: 13, min: 12, lines: 1, cls: 'loc-lbl' }));
      const cr = h('div', 'loc-row coords');
      const la = h('input', 'txt-in'); la.type = 'text'; la.inputMode = 'decimal'; la.placeholder = 'Latitude'; la.setAttribute('aria-label', 'Latitude'); la.dataset.id = 'loc-lat';
      const lo = h('input', 'txt-in'); lo.type = 'text'; lo.inputMode = 'decimal'; lo.placeholder = 'Longitude'; lo.setAttribute('aria-label', 'Longitude'); lo.dataset.id = 'loc-lon';
      cr.appendChild(la); cr.appendChild(lo);
      cr.appendChild(btn('Set', { cls: 'small', id: 'loc-set', max: 14, onClick: () => {
        const v = SB.weather.setPlace({ lat: la.value.trim().replace(',', '.'), lon: lo.value.trim().replace(',', '.') });
        if (!v) { renderLoc('Use numbers: latitude −90 to 90, longitude −180 to 180 (e.g. 51.5 and −0.1).', true); return; }
        SB.log.record('setting', { setting: 'location', value: 'coords' });
        renderLoc('Place set: ' + v.name + '. Checking the weather\u2026');
        SB.weather.refresh({ force: true }).then(() => renderLoc());
      } }));
      locBody.appendChild(cr);
      if (pl) locBody.appendChild(btn('Clear location', { cls: 'danger small', id: 'loc-clear', max: 14, onClick: () => { SB.weather.clearPlace(); results = []; SB.log.record('setting', { setting: 'location', value: 'clear' }); renderLoc('Location cleared. The home screen goes back to the one-tap picker.'); } }));
      locBody.appendChild(para('Your place stays on this phone, rounded to about 11 km, and goes only to the weather services: MET Norway, and Open-Meteo for the city search and as a backup.', 'dim small'));
      refit(locBody);
    };
    renderLoc();
    const s1 = sec('Sound');
    slider(s1, 'Music', 'music'); slider(s1, 'Effects', 'sfx');
    const s2 = sec('Play');
    choice(s2, 'Animation speed', [[1, '1x'], [2, '2x']], set.speed, v => { set.speed = v; SB.speed = v; SB.meta.save(); logSet('speed', v); UI.go('settings'); });
    choice(s2, 'Turn clock', [[true, 'On'], [false, 'Off']], set.clock, v => { set.clock = v; SB.meta.save(); logSet('clock', v); UI.go('settings'); });
    choice(s2, 'Reduce motion', [[false, 'Off'], [true, 'On']], !!set.reducedMotion, v => { set.reducedMotion = v; document.body.classList.toggle('rm', v); SB.meta.save(); logSet('reducedMotion', v); UI.go('settings'); });
    const s3 = sec('The Drift');
    s3.appendChild(fit('Which body sets the Season and Star halves on new catches. Season signs follow the calendar; Star signs are the real constellations behind them.', { max: 13, min: 12, lines: 3, cls: 'dim' }));
    s3.appendChild(fit('For more on this, look up tropical vs. sidereal zodiac.', { max: 13, min: 12, lines: 2, cls: 'cyan' }));
    choice(s3, 'Halves from', [['sun', 'Sun'], ['moon', 'Moon']], set.driftBody, v => { set.driftBody = v; SB.meta.save(); logSet('driftBody', v); UI.go('settings'); });
    const s4 = sec('Test sky');
    const test = set.test;
    const applyTest = (k, v) => { tryf('setTest', () => SB.sky.setTest(test)); SB.meta.save(); logSet('test.' + k, v); UI.go('settings'); };
    const off = h('div', 'set-row');
    off.appendChild(fit('Sky date: ' + U.shortDate(today()) + (test.offsetDays ? ' (' + (test.offsetDays > 0 ? '+' : '') + test.offsetDays + ' days)' : ' (today)'), { max: 14, min: 12, lines: 2, cls: 'set-l' }));
    const og = h('div', 'set-opts');
    og.appendChild(btn('−1 day', { cls: 'small', id: 'test-minus', max: 14, onClick: () => { test.offsetDays = (test.offsetDays | 0) - 1; applyTest('offsetDays', test.offsetDays); } }));
    og.appendChild(btn('+1 day', { cls: 'small', id: 'test-plus', max: 14, onClick: () => { test.offsetDays = (test.offsetDays | 0) + 1; applyTest('offsetDays', test.offsetDays); } }));
    og.appendChild(btn('+7', { cls: 'small', id: 'test-plus7', max: 14, onClick: () => { test.offsetDays = (test.offsetDays | 0) + 7; applyTest('offsetDays', test.offsetDays); } }));
    og.appendChild(btn('Today', { cls: 'small', id: 'test-zero', max: 14, onClick: () => { test.offsetDays = 0; applyTest('offsetDays', 0); } }));
    off.appendChild(og); s4.appendChild(off);
    [['forceFull', 'Force full moon'], ['forceNew', 'Force new moon'], ['forceMercury', 'Force Mercury retrograde'], ['forceMars', 'Force Mars retrograde']].forEach(([k, t]) => {
      choice(s4, t, [[false, 'Off'], [true, 'On']], !!test[k], v => { test[k] = v; if (k === 'forceFull' && v) test.forceNew = false; if (k === 'forceNew' && v) test.forceFull = false; applyTest(k, v); });
    });
    const s5 = sec('Save');
    s5.appendChild(fit(SB.meta.storageOk() ? 'Your game saves on this device after every step.' : 'This browser blocks saving: progress lasts until you close the page.', { max: 13, min: 12, lines: 2, cls: 'dim' }));
    const conf = h('div', 'reset-confirm hidden');
    s5.appendChild(btn('Reset save', { cls: 'danger', id: 'reset', max: 15, onClick: () => { conf.classList.remove('hidden'); refit(conf); } }));
    conf.appendChild(fit('Erase every catch, merge and Skyglass? This can\u2019t be undone.', { max: 14, min: 12, lines: 2, cls: 'danger' }));
    const cr = h('div', 'row2');
    cr.appendChild(btn('Yes, erase my save', { cls: 'danger', id: 'reset-yes', max: 14, onClick: () => { SB.meta.reset(); tryf('setTest', () => SB.sky.setTest(SB.meta.state.settings.test)); SB.speed = 1; SB.log.record('setting', { setting: 'reset' }); UI.go('title'); } }));
    cr.appendChild(btn('Keep my save', { cls: 'small', id: 'reset-no', max: 14, onClick: () => conf.classList.add('hidden') }));
    conf.appendChild(cr); s5.appendChild(conf);
    const s6 = sec('Credits');
    ['Music: Skybind Promise, Thunderhead Charge, Crimson Eclipse and Starlit Overture, made for Skybind by its creator with Suno.', 'Heroines drawn with Canva and Gemini from the Skybind designs.', 'Sky by Astronomy Engine (MIT). Weather data by MET Norway, Norway\u2019s national weather service (CC BY 4.0), and Open-Meteo (CC BY 4.0). Place names by BigDataCloud.']
      .forEach(t => s6.appendChild(fit(t, { max: 13, min: 12, lines: 2, cls: 'dim' })));
    const ab = h('div', 'set-about'); ab.appendChild(fit('Skybind v' + SB.VERSION + ' · sky by Astronomy Engine (MIT), computed on your device', { max: 12, min: 12, lines: 2, cls: 'dim' })); scroll.appendChild(ab);
    wrap.appendChild(scroll);
    UI.stage.appendChild(wrap);
  };

  // =====================================================================
  // TODAY'S ODDS: the roaming odds and catch rules, in plain words
  // =====================================================================
  const ODDS_FALLBACK = { moonLineage: 0.40, weatherLineage: 0.25, storm: 0.12, lunahare: 0.05, tier2: 0.10, tier2Full: 0.20 };
  // Chance that one wild creature comes as tier 2 (asks expedition.js first, so the screen matches the rolls).
  // Sky effects as the expedition rolls them: events count only once sky effects are on (expedition 2 on).
  function oddsFx(sky, eventsOn) {
    if (!sky || !SB.sky || typeof SB.sky.effects !== 'function') return null;
    return tryf('sky.effects', () => SB.sky.effects(sky, { baseOnly: !eventsOn }), null);
  }
  function tier2Odds(sky, weather, fx) {
    const E = SB.expedition || {};
    if (typeof E.tier2Chance === 'function') { const v = tryf('tier2Chance', () => E.tier2Chance(sky, weather, fx), null); if (typeof v === 'number') return v; }
    const O = E.ODDS || ODDS_FALLBACK;
    const mult = fx && fx.rareMult ? fx.rareMult : (sky && sky.moon && sky.moon.isFull ? 2 : 1);   // same rule as expedition.js wildFoes
    return Math.min(O.tier2Max != null ? O.tier2Max : 1, (O.tier2 != null ? O.tier2 : 0.1) * mult);
  }
  screens.odds = function (cur, params) {
    music(params.from === 'map' ? 'map' : 'home');
    const exp = params.from === 'map' ? meta().current : null;
    const sky = exp ? (tryf('sky.day', () => SB.sky.day(exp.skyKey || exp.dateKey), null) || skyToday()) : skyToday();
    const weather = exp ? (exp.weather || exp._weather || 'mild') : weatherToday().kind;
    const wrap = h('div', 'odds');
    wrap.appendChild(header(exp ? 'Odds on this run' : 'Today\u2019s odds', exp ? 'map' : 'home', exp ? 'Map' : 'Home'));
    const scroll = h('div', 'odds-scroll');
    const eventsOn = true;   // since v0.2.0 sky events count on every expedition, the first included
    const fx = oddsFx(sky, eventsOn);
    const odds = tryf('roamOdds', () => SB.expedition.roamOdds(sky, weather, fx || undefined), null) || {};
    const O = (SB.expedition && SB.expedition.ODDS) || ODDS_FALLBACK;
    // context
    const ctxP = h('div', 'panel odds-ctx');
    const moonStar = sky && sky.moon ? label(sky.moon.star) : '—';
    ctxP.appendChild(fit((sky ? U.shortDate(sky.date) + ' · ' : '') + 'Moon among the stars of ' + moonStar + ' · ' + kindName(weather), { max: 14, min: 12, lines: 2, cls: 'gold' }));
    ctxP.appendChild(para('These are the exact numbers the game rolls with. Nothing is hidden.', 'dim'));
    scroll.appendChild(ctxP);
    // roaming
    const rp = h('div', 'panel odds-roam');
    rp.appendChild(fit('Who roams in wild fights', { max: 15, min: 12, lines: 1, cls: 'gold dela-s' }));
    const rows = [];
    Object.keys(SB.LINEAGES).forEach(lin => {
      const L = SB.LINEAGES[lin];
      const t1 = tryf('cards.list', () => SB.cards.list(d => d.lineage === lin && d.tier === 1)[0], null);
      rows.push({ key: lin, name: L.name + ' line' + (t1 ? ' · ' + t1.name : ''), el: L.element, p: odds[lin] || 0 });
    });
    rows.push({ key: 'storm', name: def('voltjay').name + ' (storm special)', el: 'air', p: odds.storm || 0, special: true });
    rows.push({ key: 'moon', name: def('lunahare').name + ' (moon special)', el: 'moon', p: odds.moon || 0, special: true });
    rows.forEach(r => {
      const row = h('div', 'orow' + (r.p ? '' : ' zero'));
      row.dataset.key = r.key;
      row.innerHTML = '<span class="sig">' + icon(r.el) + '</span>';
      const nm = h('div', 'o-name'); nm.appendChild(fit(r.name, { max: 14, min: 12, lines: 1 })); row.appendChild(nm);
      const bar = h('div', 'obar'); const i = h('i'); i.style.width = Math.round(r.p * 100) + '%'; i.style.background = elColor(r.el); bar.appendChild(i); row.appendChild(bar);
      const v = h('div', 'o-pct'); v.appendChild(fit(pct(r.p), { max: 14, min: 12, lines: 1, cls: 'num' })); row.appendChild(v);
      rp.appendChild(row);
    });
    // why
    const why = [];
    const moonEl = sky ? sky.roamElement : null;
    if (moonEl) why.push(pct(O.moonLineage) + ' goes to the ' + lineageOfElement(moonEl) + ', because the Moon is among the stars of ' + moonStar + ' (' + moonEl + ').');
    else if (sky) why.push('The Moon is among the stars of ' + moonStar + ', which has no element, so its ' + pct(O.moonLineage) + ' is spread evenly.');
    const wEl = tryf('favours', () => SB.weather.favours(weather), null);
    if (wEl) why.push(pct(O.weatherLineage) + ' goes to the ' + lineageOfElement(wEl) + ', because ' + kindName(weather) + ' favours ' + wEl + '.');
    else why.push(kindName(weather) + ' weather favours no line.');
    if (fx && fx.roamElement && O.festivalLineage) why.push(pct(O.festivalLineage) + ' goes to the ' + lineageOfElement(fx.roamElement) + ' for today\u2019s sky festival.');
    why.push('The rest is split evenly. Specials come off the top.');
    rp.appendChild(para(why.join(' '), 'o-why'));
    scroll.appendChild(rp);
    // per creature
    const cp = h('div', 'panel odds-each');
    cp.appendChild(fit('Each wild creature', { max: 15, min: 12, lines: 1, cls: 'gold dela-s' }));
    const t2 = tier2Odds(sky, weather, fx);
    const fact = (k, v) => { const r = h('div', 'ofact'); const a = h('div', 'of-k'); a.appendChild(fit(k, { max: 14, min: 12, lines: 2 })); r.appendChild(a); const b = h('div', 'of-v'); b.appendChild(fit(v, { max: 15, min: 12, lines: 1, cls: 'num' })); r.appendChild(b); cp.appendChild(r); return r; };
    fact('Comes as tier 2', pct(t2)).dataset.key = 'tier2';
    cp.appendChild(para('Usually ' + pct(O.tier2) + '; ' + pct(O.tier2 * 2) + ' under a full Moon, ' + pct(O.tier2 * 3) + ' at a supermoon.', 'dim'));
    fact(def('voltjay').name, pct(odds.storm || 0)).dataset.key = 'voltjay';
    cp.appendChild(para(weather === 'storm' ? 'Storm weather: Voltjay roams, and every Storm front node on the map leads with one.' : 'Voltjay roams in storm weather and on some sky events.', 'dim'));
    fact(def('lunahare').name, pct(odds.moon || 0)).dataset.key = 'lunahare';
    cp.appendChild(para((odds.moon || 0) > 0 ? 'Lunahare walks the paths today. Rare!' : 'Lunahare walks under a full Moon and during some eclipses.', 'dim'));
    scroll.appendChild(cp);
    // binding
    const bp = h('div', 'panel odds-bind');
    bp.appendChild(fit('Binding never misses', { max: 15, min: 12, lines: 1, cls: 'gold dela-s' }));
    bp.appendChild(para('When a clash leaves a wild creature at half its guard or less, it glows gold. One Bind then always catches it: no dice. A Bind costs 1 Starlight and one of the run\u2019s Binds.'));
    scroll.appendChild(bp);
    const fp = h('div', 'panel odds-fights');
    fp.appendChild(fit('How many in a wild fight', { max: 15, min: 12, lines: 1, cls: 'gold dela-s' }));
    // mirrors expedition.js wildFoes (steps 0-1, steps up to EARLY_STEPS = 3, later); a special node may add one
    fp.appendChild(para('Steps 1 and 2: one creature 60%, two 40%. Step 3: one 45%, two 55%. Later steps: one 35%, two 45%, three 20%. A Storm front or sky event node can add one more.'));
    scroll.appendChild(fp);
    wrap.appendChild(scroll);
    UI.stage.appendChild(wrap);
  };

  // =====================================================================
  // SKY ALBUM: Season-true and Star-true copies per lineage, next windows, sky marks
  // =====================================================================
  // A sky mark's badge name with its year ('Perseids meteor shower 2027'): sky.markLabel first, then known events.
  function markName(id, kind) {
    const v = id ? tryf('markLabel', () => SB.sky.markLabel && SB.sky.markLabel(id), '') : '';
    const y = (/(^|-)(\d{4})(-|$)/.exec(String(id || '')) || [])[2];
    if (id && evNames[id] && (!v || v.indexOf(evNames[id]) !== 0)) return evNames[id] + (y ? ' ' + y : '');
    return v || (kind ? humanKind(kind) : humanKind(id));
  }
  function marksOf(list) {
    const out = {};
    list.forEach(inst => {
      const ids = Array.isArray(inst.marks) ? inst.marks : [];
      const kinds = Array.isArray(inst.markKinds) ? inst.markKinds : [];
      ids.forEach((m, i) => {
        const id = typeof m === 'string' ? m : (m && (m.id || m.kind)) || '';
        if (!id) return;
        const nm = (m && typeof m === 'object' && m.name) || markName(id, kinds[i]);
        out[id] = out[id] || { name: nm, n: 0 };
        out[id].n++;
      });
      if (!ids.length) kinds.forEach(k => { const id = 'kind:' + k; out[id] = out[id] || { name: humanKind(k), n: 0 }; out[id].n++; });
    });
    return Object.keys(out).map(k => out[k]);
  }
  function badgeRow(list, empty) {
    const r = h('div', 'badges');
    if (!list.length) { r.appendChild(para(empty, 'dim')); return r; }
    list.forEach(b => { const s = h('span', 'badge'); s.textContent = b.name + (b.n > 1 ? ' ×' + b.n : ''); r.appendChild(s); });
    return r;
  }
  screens.album = function (cur) {
    music('home');
    const st = meta();
    const t = today(), body = settings().driftBody === 'sun' ? 'sun' : 'moon';
    const wrap = h('div', 'album');
    wrap.appendChild(header('Sky Album'));
    const scroll = h('div', 'album-scroll');
    const intro = h('div', 'panel album-intro');
    intro.appendChild(para('Each sky window opens only so often. A Season-true or Star-true copy can be caught only while its window is open, and a sky event marks every catch made under it.'));
    intro.appendChild(fit('Halves come from the ' + (body === 'sun' ? 'Sun' : 'Moon') + ' (Settings > The Drift). For more on this, look up tropical vs. sidereal zodiac.', { max: 13, min: 12, lines: 3, cls: 'cyan' }));
    scroll.appendChild(intro);
    const coll = st.collection || [];
    const win = (lin, half) => {
      const w = tryf('nextWindow', () => SB.sky.nextWindow(lin, half, t, body), null);
      if (!w) return 'No window in the next 400 days';
      if (w.start <= t) return 'Open now, until ' + U.shortDate(w.end);
      return 'Next: ' + dateRange(w.start, w.end);
    };
    Object.keys(SB.LINEAGES).forEach(lin => {
      const L = SB.LINEAGES[lin];
      const mine = coll.filter(c => def(c.cardId).lineage === lin);
      const p = h('div', 'panel album-lin el-' + L.element);
      p.dataset.lineage = lin;
      const hd = h('div', 'al-head', '<span class="sig">' + icon(lin) + '</span>');
      hd.appendChild(fit(L.name + ' line · ' + L.element, { max: 16, min: 12, lines: 1, cls: 'dela-s' }));
      const cnt = h('div', 'al-count'); cnt.appendChild(fit(mine.length + ' owned', { max: 13, min: 12, lines: 1 })); hd.appendChild(cnt);
      p.appendChild(hd);
      [['season', 'Season-true', L.season ? label(L.season) + ' season' : ''], ['star', 'Star-true', L.star ? 'stars of ' + label(L.star) : '']].forEach(([half, nm, what]) => {
        const n = mine.filter(c => half === 'season' ? c.seasonTrue : c.starTrue).length;
        const row = h('div', 'al-row' + (n ? ' have' : ''));
        row.dataset.half = half;
        const tick = h('div', 'al-tick'); tick.appendChild(fit(n ? '✓ ' + n : 'None', { max: 14, min: 12, lines: 1, cls: 'num' })); row.appendChild(tick);
        const tx = h('div', 'al-text');
        tx.appendChild(fit(nm + (what ? ' · ' + (body === 'sun' ? 'Sun' : 'Moon') + ' in ' + what : ''), { max: 14, min: 12, lines: 2 }));
        tx.appendChild(fit(win(lin, half), { max: 13, min: 12, lines: 1, cls: 'gold' }));
        row.appendChild(tx);
        p.appendChild(row);
      });
      p.appendChild(fit('Sky marks', { max: 12, min: 12, lines: 1, cls: 'al-sub' }));
      p.appendChild(badgeRow(marksOf(mine), 'None yet. Catch one during a sky event to mark it.'));
      scroll.appendChild(p);
    });
    // specials
    const sp = h('div', 'panel album-lin el-moon');
    const sh = h('div', 'al-head', '<span class="sig">' + icon('moon') + '</span>');
    sh.appendChild(fit('Specials', { max: 16, min: 12, lines: 1, cls: 'dela-s' }));
    sp.appendChild(sh);
    [['voltjay', 'Roams in storm weather'], ['lunahare', 'Walks under a full Moon']].forEach(([id, when]) => {
      const mine = coll.filter(c => c.cardId === id);
      const row = h('div', 'al-row' + (mine.length ? ' have' : ''));
      const tick = h('div', 'al-tick'); tick.appendChild(fit(mine.length ? '✓ ' + mine.length : 'None', { max: 14, min: 12, lines: 1, cls: 'num' })); row.appendChild(tick);
      const tx = h('div', 'al-text'); tx.appendChild(fit(def(id).name, { max: 14, min: 12, lines: 1 })); tx.appendChild(fit(when, { max: 13, min: 12, lines: 1, cls: 'gold' })); row.appendChild(tx);
      sp.appendChild(row);
    });
    const spMarks = marksOf(coll.filter(c => c.cardId === 'voltjay' || c.cardId === 'lunahare'));
    if (spMarks.length) sp.appendChild(badgeRow(spMarks, ''));
    scroll.appendChild(sp);
    wrap.appendChild(scroll);
    UI.stage.appendChild(wrap);
  };

  // =====================================================================
  // FRIEND BATTLES (no server): a deck code, fought by the AI as a rival led by Nyx
  // =====================================================================
  const FRIEND_REWARD = 20;
  function startFriendBattle(code) {
    const r = tryf('readDeckCode', () => SB.meta.readDeckCode(code), null);
    if (!r || !r.ok) return r || { ok: false, reason: 'That code can\u2019t be read.' };
    const st = meta();
    const cfg = { mode: 'rival', seed: U.hash('friend:' + code + ':' + Date.now()), sky: skyToday(), weather: null, turnLimit: 8,
      player: { leader: st.leader || 'vivi', hp: 20, deck: SB.meta.deckInstances(), finisher: 0 },
      foe: { leader: 'nyx', hp: 20, deck: r.cards.slice(), level: 'rival' }, binds: 0 };
    SB.log.record('setting', { setting: 'friendBattle', leader: r.leader });
    UI.go('battle', { cfg, friend: { code, leader: r.leader } });
    return r;
  }
  function endFriend(ctx) {
    ctx.endShown = true;
    const s = ctx.s, res = s.over, win = res === 'win';
    const reward = win ? FRIEND_REWARD : 0;
    if (reward) SB.meta.addSkyglass(reward);
    meta().fights = (meta().fights | 0) + 1; SB.meta.save();
    SB.log.fight(s, { mode: 'friend', node: 'friend', clock: ctx.clockSecs, secondWind: false, skyglass: reward, friendLeader: ctx.friend.leader || null });
    lowerPanel(ctx, p => {
      p.appendChild(fit(win ? 'You beat your friend\u2019s deck!' : 'Your friend\u2019s deck wins', { max: 20, min: 13, lines: 1, cls: 'dela ' + (win ? 'gold' : 'danger') }));
      p.appendChild(fit((reward ? '+' + reward + ' Skyglass · ' : '') + 'You ♥ ' + Math.max(0, s.p.hp) + ' · Nyx ♥ ' + Math.max(0, s.e.hp), { max: 15, min: 12, lines: 1 }));
      const r2 = h('div', 'row2');
      r2.appendChild(btn('Rematch', { cls: 'gold', id: 'rematch', max: 16, onClick: () => startFriendBattle(ctx.friend.code) }));
      r2.appendChild(btn('Back to the deck', { cls: 'primary', id: 'continue', max: 15, onClick: () => UI.go('deck') }));
      p.appendChild(r2);
    });
    if (win) { const c = center(ctx.els.mid); tryf('burst', () => SB.fx.burst(c.x, c.y, 'win')); }
  }

  // =====================================================================
  // Test hooks for the integrator
  // =====================================================================
  UI.debug = {
    warnings,
    battle: () => UI.battle,
    state: () => UI.battle && UI.battle.s,
    screen: () => UI.cur && UI.cur.screen,
    speed(n) { SB.speed = n; },
    clash: () => UI.battle && doClash(UI.battle),
    busy: () => !!(UI.battle && UI.battle.busy),
    // Let the bot plan the player's side, then Clash (used by tests and the integrator's playthrough).
    autoTurn() { const c = UI.battle; if (!c || c.busy || c.s.over) return false; tryf('autoPlay', () => SB.battle.autoPlay(c.s, 'p')); afterChange(c); doClash(c); return true; },
    bind(lane) { const c = UI.battle; if (!c) return false; const L = (c.legal && c.legal.bind) || []; const l = lane != null ? lane : L[0]; if (l == null) return false; doBind(c, l); return true; },
    startExpedition,
    pickFirst() { const exp = meta().current; const ch = SB.expedition.choices(exp); if (ch[0]) pickNode(exp, ch[0]); return ch[0]; },
    // text-fit tests (tools/t-text.mjs): open any card's detail, show any tip, list the tip texts
    detail(id, extra) { const c = UI.battle; if (!c) return false; c.busy = false; showDetail(c, Object.assign({ cardId: id, uid: 'dbg:' + id }, extra || {})); return true; },
    closeDetail() { if (UI.battle) closeDetail(UI.battle); },
    tip(text) { const c = UI.battle; if (!c) return false; showTip(c, text, 0); return true; },
    tips: () => Object.values(TIPS).concat(Object.values(TUT)),
    vs(foe, mode, friend) { return versusIntro({ s: { e: { leader: foe }, p: { leader: SB.HEROINES[meta().leader] ? meta().leader : 'vivi' } }, mode: mode || 'rival', friend: !!friend }); },
    cutIn(hero, side) { const c = UI.battle; if (!c) return null; const H = heroLike(hero); return SB.fx.cutIn(side === 'e' ? c.els.top : c.els.lower, hero, H.move, H.element); },
    pick(type) { const exp = meta().current; const ch = SB.expedition.choices(exp); const n = ch.find(c => c.type === type) || ch[0]; if (n) pickNode(exp, n); return n; }
  };
})(globalThis.SB = globalThis.SB || {});
