// Builds dist/index.html from the source files. Usage (from src/): node tools/build.js
// Owned by the integrator. Missing modules are skipped with a warning so partial builds still run.
const fs = require('fs'), path = require('path');
const src = path.resolve(__dirname, '..');
const order = ['vendor/astronomy.browser.min.js', 'core.js', 'sky.js', 'weather.js', 'cards.js', 'battle.js', 'ai.js', 'expedition.js',
  'art.js', 'fx.js', 'music-engine.js', 'audio.js', 'meta.js', 'log.js', 'ui.js', 'main.js'];
const cssFiles = ['styles.css', 'art.css'];
const read = f => { const p = path.join(src, f); if (!fs.existsSync(p)) { console.warn('missing', f); return ''; } return fs.readFileSync(p, 'utf8'); };
const css = cssFiles.map(read).join('\n');
// Heroine portraits: every image in src/assets/heroines/ becomes SB.HERO_IMG[id] = data URI (id = file name without
// extension). A file over ~400 KB is downscaled to about 900 px tall WebP (Python Pillow, cached in dist/.assetcache)
// so full-size Canva exports (1664x2496) drop straight in; without Pillow the file is embedded as given.
function heroImages() {
  const dir = path.join(src, 'assets', 'heroines');
  if (!fs.existsSync(dir)) return {};
  const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
  const cache = path.join(src, 'dist', '.assetcache');
  const out = {};
  for (const f of fs.readdirSync(dir).sort()) {
    const ext = path.extname(f).toLowerCase();
    if (!mime[ext]) continue;
    const id = path.basename(f, path.extname(f)).toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const p = path.join(dir, f), st = fs.statSync(p);
    let file = p, type = mime[ext];
    if (st.size > 400 * 1024) {
      fs.mkdirSync(cache, { recursive: true });
      const c = path.join(cache, id + '-' + st.size + '-' + Math.round(st.mtimeMs) + '.webp');
      if (!fs.existsSync(c)) {
        const py = 'import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert("RGB")\nh=900\nif im.height>h: im=im.resize((round(im.width*h/im.height),h),Image.LANCZOS)\nim.save(sys.argv[2],"WEBP",quality=80,method=6)\n';
        try { require('child_process').execFileSync('python3', ['-c', py, p, c], { stdio: 'pipe', timeout: 60000 }); }
        catch (e) { console.warn('heroine', f, 'could not be downscaled (needs python3 + Pillow); embedding as given'); }
      }
      if (fs.existsSync(c)) { file = c; type = 'image/webp'; }
    }
    const buf = fs.readFileSync(file);
    out[id] = 'data:' + type + ';base64,' + buf.toString('base64');
    console.log('heroine', id, Math.round(buf.length / 1024) + ' KB', file === p ? '(as given)' : '(downscaled)');
  }
  return out;
}
const heroJs = '/* ---- assets/heroines ---- */\n(function (SB) { SB.HERO_IMG = ' + JSON.stringify(heroImages()) + '; })(globalThis.SB = globalThis.SB || {});\n';
const js = heroJs + ';\n' + order.map(f => '/* ---- ' + f + ' ---- */\n' + read(f)).join('\n;\n');
if (/<\/script/i.test(js)) throw new Error('a source file contains </script');
const desc = 'Skybind is a fast anime creature card battler that runs on the real sky. You catch creatures on short branching expeditions with a Bind card, merge copies on an observatory board to evolve them, and fight three-lane card battles led by an anime heroine. The real Moon, Sun and planets, computed on the device, change what roams and how fights play each day. Similar to creature-collecting games and collectible card games.';
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<meta name="theme-color" content="#0B0F2E">
<title>Skybind</title>
<meta name="claude:search" content="${desc}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Dela+Gothic+One&family=M+PLUS+Rounded+1c:wght@500;800&display=swap">
<style>
${css}
</style>
</head>
<body>
<canvas id="sky-bg" aria-hidden="true"></canvas>
<div id="app"></div>
<canvas id="fx-fg" aria-hidden="true"></canvas>
<script>
${js}
</script>
</body>
</html>
`;
fs.mkdirSync(path.join(src, 'dist'), { recursive: true });
fs.writeFileSync(path.join(src, 'dist', 'index.html'), html);
const gz = require('zlib').gzipSync(html).length;
console.log('dist/index.html', html.length, 'bytes,', gz, 'gzipped');
