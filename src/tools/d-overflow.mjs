// overflow check of every fitted label in the gallery at 360 and 412 wide
import { launch, openPage, overflowCheck, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const final = process.argv.includes('final') ? 'src=final' : '';
const b = await launch();
for (const w of [360, 412]) {
  const { page, errors } = await openPage(b, w, 900, { url: 'file:///mnt/project-files/skybind/src/tools/d-gallery.html?' + final });
  await page.waitForFunction(() => window.__ready, { timeout: 20000 }).catch(() => {});
  await sleep(300);
  console.log(w, 'offenders:', JSON.stringify(await overflowCheck(page)), 'errors:', errors.length ? errors : 'none');
  await page.close();
}
await b.close();
