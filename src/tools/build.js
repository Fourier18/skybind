// Builds dist/index.html from the source files. Usage (from src/): node tools/build.js
// Owned by the integrator. Missing modules are skipped with a warning so partial builds still run.
const fs = require('fs'), path = require('path');
const src = path.resolve(__dirname, '..');
const order = ['vendor/astronomy.browser.min.js', 'core.js', 'sky.js', 'weather.js', 'cards.js', 'battle.js', 'ai.js', 'expedition.js',
  'art.js', 'fx.js', 'audio.js', 'meta.js', 'log.js', 'ui.js', 'main.js'];
const cssFiles = ['styles.css', 'art.css'];
const read = f => { const p = path.join(src, f); if (!fs.existsSync(p)) { console.warn('missing', f); return ''; } return fs.readFileSync(p, 'utf8'); };
const css = cssFiles.map(read).join('\n');
const js = order.map(f => '/* ---- ' + f + ' ---- */\n' + read(f)).join('\n;\n');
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
