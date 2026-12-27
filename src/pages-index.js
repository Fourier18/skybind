// Makes the GitHub Pages copy of the game installable: adds the web app manifest, icons and the service worker
// to dist/index.html and writes it to the repo root. Usage (from src/): node tools/pages-index.js <repo root>
// The Claude page keeps the plain dist/index.html (its frame takes no manifest or service worker).
const fs = require('fs'), path = require('path');
const repo = process.argv[2] || path.resolve(__dirname, '..', '..');
let html = fs.readFileSync(path.resolve(__dirname, '..', 'dist', 'index.html'), 'utf8');
const head = '<link rel="manifest" href="manifest.webmanifest">\n<link rel="icon" href="icon-192.png">\n<link rel="apple-touch-icon" href="apple-touch-icon.png">\n' +
  '<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="Skybind">\n<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">\n';
html = html.replace('<title>Skybind</title>', head + '<title>Skybind</title>');
const reg = '<script>if (\'serviceWorker\' in navigator && /github\\.io$/.test(location.hostname)) addEventListener(\'load\', () => navigator.serviceWorker.register(\'sw.js\', { updateViaCache: \'none\' }).catch(() => {}));</script>\n';
html = html.replace('</body>', reg + '</body>');
fs.writeFileSync(path.join(repo, 'index.html'), html);
// rename the service worker's cache each version, so the installed game drops old copies
const ver = (fs.readFileSync(path.resolve(__dirname, '..', 'core.js'), 'utf8').match(/SB\.VERSION = '([^']+)'/) || [])[1] || String(Date.now());
const swf = path.join(repo, 'sw.js');
if (fs.existsSync(swf)) fs.writeFileSync(swf, fs.readFileSync(swf, 'utf8').replace(/const CACHE = '[^']*';/, "const CACHE = 'skybind-" + ver + "';"));
console.log('pages index.html written', html.length);
