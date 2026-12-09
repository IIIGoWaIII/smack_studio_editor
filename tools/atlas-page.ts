// Downscale an atlas with a 16x16 cell grid, to see what a page actually holds.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const file = process.argv[2]!;
const src = PNG.sync.read(fs.readFileSync(file));
const W = 900;
const H = 900;
const out = new PNG({ width: W, height: H });
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const sx = Math.floor((x / W) * src.width);
    const sy = Math.floor((y / H) * src.height);
    const si = (sy * src.width + sx) * 4;
    const a = src.data[si + 3]! / 255;
    const di = (y * W + x) * 4;
    out.data[di] = src.data[si]! * a + 18 * (1 - a);
    out.data[di + 1] = src.data[si + 1]! * a + 24 * (1 - a);
    out.data[di + 2] = src.data[si + 2]! * a + 32 * (1 - a);
    out.data[di + 3] = 255;
  }
}
const step = W / 16;
for (let i = 0; i <= 16; i++) {
  const p = Math.min(W - 1, Math.round(i * step));
  for (let k = 0; k < W; k++) {
    setPixel(k, p, 255, 255, 0);
    setPixel(p, k, 255, 255, 0);
  }
}
const outPath = 'C:/Users/rafal/AppData/Local/Temp/opencode/atlas_page.png';
fs.writeFileSync(outPath, PNG.sync.write(out));
console.log('wrote', outPath, 'from', path.basename(file), src.width + 'x' + src.height);

function setPixel(x: number, y: number, r: number, g: number, b: number) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  out.data[i] = r;
  out.data[i + 1] = g;
  out.data[i + 2] = b;
}
