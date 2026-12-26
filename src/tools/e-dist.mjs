import { launch, openPage, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const b = await launch();
const { page, errors } = await openPage(b, 360, 640, { beforeLoad: () => { try { localStorage.clear(); } catch (e) {} } });
const r = await page.evaluate(async () => {
  const A = SB.audio; if (!A) return 'no SB.audio';
  A.init(); A.music('home');
  for (let i = 0; i < 60 && A.state().playing !== 'home'; i++) await new Promise(r => setTimeout(r, 100));
  A.sfx('tap'); return JSON.stringify({ playing: A.state().playing, ctx: A.state().ctxState, errors: A.state().errors });
});
console.log(r); console.log('page errors:', errors.filter(e => /audio/i.test(e)).length ? errors : '(none from audio) total ' + errors.length, errors.slice(0, 5));
await b.close();
