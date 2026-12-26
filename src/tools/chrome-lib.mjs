// Headless Chrome helper for tests. Copy-free: import it by absolute path.
//   import { launch, openPage } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
//   const b = await launch(); const { page, errors } = await openPage(b, 360, 640, { url, beforeLoad: () => localStorage.clear() });
// Google Fonts requests are answered from a local cache (downloaded once with curl through the proxy). Every other
// non-file request is aborted, like the Claude page's content security policy.
import { createRequire } from 'module';
import fs from 'fs';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
const require = createRequire('/home/user/testenv/');
const chromium = require('@sparticuz/chromium');
const puppeteer = require('puppeteer-core');
const CACHE = '/home/user/testenv/fontcache/';
fs.mkdirSync(CACHE, { recursive: true });
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
function cached(url) {
  const f = CACHE + crypto.createHash('md5').update(url).digest('hex');
  if (!fs.existsSync(f)) { try { execFileSync('curl', ['-s', '-L', '-A', UA, '-o', f, url], { timeout: 30000 }); } catch (e) { return null; } }
  return fs.existsSync(f) ? fs.readFileSync(f) : null;
}
export async function launch() {
  return puppeteer.launch({ executablePath: await chromium.executablePath(), args: chromium.args.concat(['--autoplay-policy=no-user-gesture-required']), headless: true, protocolTimeout: 120000 });
}
export async function openPage(browser, W, H, opts = {}) {
  const url = opts.url || 'file:///mnt/project-files/skybind/src/dist/index.html';
  const page = await browser.newPage();
  await page.emulate({ viewport: { width: W, height: H, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, userAgent: UA });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.setRequestInterception(true);
  page.on('request', req => {
    const u = req.url();
    if (u.startsWith('file://') || u.startsWith('data:') || u.startsWith('blob:')) return req.continue();
    if (u.startsWith('https://fonts.googleapis.com/') || u.startsWith('https://fonts.gstatic.com/')) {
      const body = cached(u);
      if (!body) return req.abort();
      const css = u.includes('googleapis');
      return req.respond({ status: 200, contentType: css ? 'text/css' : 'font/woff2', headers: { 'Access-Control-Allow-Origin': '*' }, body });
    }
    return req.abort();
  });
  if (opts.beforeLoad) await page.evaluateOnNewDocument(opts.beforeLoad);
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  return { page, errors };
}
// Every element with class "btn" or [data-fit] must not overflow. Returns a list of offenders.
export async function overflowCheck(page) {
  return page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('button, .btn, [data-fit]').forEach(el => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') return;
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
        bad.push({ text: (el.textContent || '').trim().slice(0, 40), sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight });
    });
    return bad;
  });
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
