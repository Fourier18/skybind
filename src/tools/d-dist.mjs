// Load the built dist at 360x640 and 412x915, report errors, screenshot (agent D's integration smoke check)
import { launch, openPage, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const b = await launch();
for (const [w, h] of [[360, 640], [412, 915]]) {
  const { page, errors } = await openPage(b, w, h, { beforeLoad: () => { try { localStorage.clear(); } catch (e) {} } });
  await sleep(1500);
  await page.screenshot({ path: '/mnt/project-files/skybind/src/tools/d-shots/dist-' + w + '.png' });
  const info = await page.evaluate(() => ({ cards: document.querySelectorAll('.card').length, fx: !!(window.SB && SB.fx && SB.fx.scene), screen: document.body.className, bg: document.getElementById('sky-bg') && document.getElementById('sky-bg').width }));
  console.log(w, JSON.stringify(info), 'errors:', errors.length ? errors.slice(0, 6) : 'none');
  await page.close();
}
await b.close();
