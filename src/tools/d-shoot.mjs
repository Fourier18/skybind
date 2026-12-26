// Screenshot the agent D gallery. Usage: node d-shoot.mjs [query] [sections...]
import { launch, openPage, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const q = process.argv[2] || '';
const secs = process.argv.slice(3);
const b = await launch();
const { page, errors } = await openPage(b, 760, 900, { url: 'file:///mnt/project-files/skybind/src/tools/d-gallery.html' + (q ? '?' + q : '') });
await page.waitForFunction(() => window.__ready, { timeout: 20000 }).catch(() => {});
await sleep(400);
const list = secs.length ? secs : ['lane', 'hand', 'board', 'detail', 'states', 'big', 'hero', 'icons', 'logo'];
for (const s of list) {
  const el = await page.$('#s-' + s);
  if (el) await el.screenshot({ path: '/mnt/project-files/skybind/src/tools/d-shots/' + s + (q.includes('src=final') ? '-final' : '') + '.png' });
}
console.log('errors:', errors.length ? errors : 'none');
await b.close();
