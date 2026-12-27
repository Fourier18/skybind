// Agent H: render every creature (raw art, large) and a row of cards at lane size. Usage: node tools/h-gallery.mjs [out.png]
import { launch, openPage, sleep } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
const OUT = process.argv[2] || '/mnt/project-files/skybind/src/tools/h-shots/gallery.png';
const CELL = +(process.argv[3] || 96), ONLY = process.argv[4] || '';
const b = await launch();
const { page, errors } = await openPage(b, 412, 915);
await page.evaluate((CELL, ONLY) => {
  document.body.innerHTML = '';
  document.body.style.overflow = 'auto';
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;padding:6px;background:#0B0F2E;width:' + Math.max(412, CELL * 2 + 18) + 'px';
  const cs = SB.cards.list(d => d.kind === 'creature' && (!ONLY || ONLY.split(',').includes(d.id)));
  cs.forEach(d => {
    const box = document.createElement('div');
    box.style.cssText = 'width:' + CELL + 'px;height:' + (CELL + 22) + 'px;background:radial-gradient(#3B1D7A,#0B0F2E);border-radius:8px;position:relative;color:#fff;font:10px sans-serif;text-align:center';
    box.innerHTML = '<div style="width:' + CELL + 'px;height:' + CELL + 'px">' + SB.art.creatureSVG(d.id).replace('<svg', '<svg width="' + CELL + '" height="' + CELL + '"') + '</div>' + d.id;
    wrap.appendChild(box);
  });
  const row = document.createElement('div'); row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;padding:6px;width:412px;background:#0B0F2E';
  cs.slice(0, 8).forEach(d => row.appendChild(SB.art.card(d.id, 'lane', {})));
  SB.cards.list(d => d.kind !== 'creature').slice(0, 4).forEach(d => row.appendChild(SB.art.card(d.id, 'lane', {})));
  document.body.appendChild(wrap); if (!ONLY) document.body.appendChild(row);
}, CELL, ONLY);
await sleep(600);
await page.screenshot({ path: OUT, fullPage: true });
console.log('errors', errors);
await b.close();
