// Montage of one layer config's four maps, both y conventions, side by side.
// Usage: npx tsx tools/layer-montage.ts <dir> <baseName e.g. Layer4_0> <out.png>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { readBinaryIndex } from './textureIndexRaw';

const [dir, base, out] = process.argv.slice(2) as [string, string, string];
const entries = readBinaryIndex(readFileSync(join(dir, 'texturesDataBinary.txt'))).entries;
const names = [`${base}_0`, `${base}_scaledUp_0`, `${base}_depth_0`, `${base}_boneWeight_0`];
const cells: Array<{ png: PNG; label: string }> = [];
for (const flip of [true, false]) {
  for (const n of names) {
    const e = entries.find((x) => x.name === n);
    if (!e) continue;
    const src = PNG.sync.read(readFileSync(join(dir, `atlas${e.atlasIndex}.png`)));
    const y = flip ? src.height - e.y - e.h : e.y;
    const png = new PNG({ width: e.w, height: e.h });
    for (let yy = 0; yy < e.h; yy++)
      for (let xx = 0; xx < e.w; xx++) {
        const s = ((y + yy) * src.width + e.x + xx) * 4;
        const d = (yy * e.w + xx) * 4;
        png.data[d] = src.data[s]!;
        png.data[d + 1] = src.data[s + 1]!;
        png.data[d + 2] = src.data[s + 2]!;
        png.data[d + 3] = src.data[s + 3]!;
      }
    cells.push({ png, label: `${n}${flip ? ' (y from bottom)' : ' (y as top)'}` });
  }
}
const W = cells.reduce((a, c) => a + c.png.width, 0);
const H = Math.max(...cells.map((c) => c.png.height));
const sheet = new PNG({ width: W, height: H });
sheet.data.fill(30);
let x0 = 0;
for (const c of cells) {
  for (let yy = 0; yy < c.png.height; yy++)
    for (let xx = 0; xx < c.png.width; xx++) {
      const s = (yy * c.png.width + xx) * 4;
      const d = (yy * W + x0 + xx) * 4;
      sheet.data[d] = c.png.data[s]!;
      sheet.data[d + 1] = c.png.data[s + 1]!;
      sheet.data[d + 2] = c.png.data[s + 2]!;
      sheet.data[d + 3] = 255;
    }
  x0 += c.png.width;
}
writeFileSync(out, PNG.sync.write(sheet));
console.log(`wrote ${out} (${W}x${H}): ${cells.map((c) => c.label).join(' | ')}`);
