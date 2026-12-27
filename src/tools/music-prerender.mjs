// Renders the four game clips once with SB.musicEngine (headless Chrome), then encodes each to MP3 with ffmpeg.
// Each MP3 starts with PRE silent frames holding one impulse at MARK, so the player can find sample 0 exactly
// after decoding, whatever padding the browser's MP3 decoder adds. Output: src/assets/music/<id>.mp3 + music.json
import { launch, openPage } from '/mnt/project-files/skybind/src/tools/chrome-lib.mjs';
import fs from 'fs'; import { execFileSync } from 'child_process';
const OUT = '/mnt/project-files/skybind/src/assets/music/';
const PRE = 4410, MARK = 200;
const url = process.argv[2] || 'file:///mnt/project-files/skybind/src/dist/index.html';
const b = await launch();
const { page } = await openPage(b, 412, 915, { url });
const ids = ['jpop', 'pop', 'metal', 'jmetal'];
const man = { pre: PRE, mark: MARK, clips: {} };
for (const id of ids) {
  const r = await page.evaluate(async id => {
    const c = await SB.musicEngine.clip(id, {});
    const enc = a => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
    return { L: enc(c.L), R: enc(c.R), frames: c.frames, sr: c.sr, loopStart: c.loopStart, loopEnd: c.loopEnd, title: c.title, bpm: c.bpm };
  }, id);
  const L = new Int16Array(Buffer.from(r.L, 'base64').buffer.slice(0)), R = new Int16Array(Buffer.from(r.R, 'base64').buffer.slice(0));
  const n = PRE + r.frames, data = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    let l = 0, rr = 0;
    if (i === MARK) { l = 30000; rr = 30000; }
    else if (i >= PRE) { l = L[i - PRE]; rr = R[i - PRE]; }
    data.writeInt16LE(l, i * 4); data.writeInt16LE(rr, i * 4 + 2);
  }
  const hdr = Buffer.alloc(44);
  hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + data.length, 4); hdr.write('WAVE', 8); hdr.write('fmt ', 12); hdr.writeUInt32LE(16, 16);
  hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(2, 22); hdr.writeUInt32LE(r.sr, 24); hdr.writeUInt32LE(r.sr * 4, 28); hdr.writeUInt16LE(4, 32); hdr.writeUInt16LE(16, 34);
  hdr.write('data', 36); hdr.writeUInt32LE(data.length, 40);
  const wav = '/tmp/sb-' + id + '.wav';
  fs.writeFileSync(wav, Buffer.concat([hdr, data]));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libmp3lame', '-b:a', '128k', OUT + id + '.mp3']);
  man.clips[id] = { frames: r.frames, sr: r.sr, loopStart: r.loopStart, loopEnd: r.loopEnd, title: r.title, bpm: r.bpm };
  console.log(id, r.frames, r.sr, r.loopStart.toFixed(3), r.loopEnd.toFixed(3), fs.statSync(OUT + id + '.mp3').size);
}
fs.writeFileSync(OUT + 'music.json', JSON.stringify(man, null, 1));
await b.close();
