// Crop a rect from an atlas with an explicit y-origin, for JSON-vs-binary comparison.
// Usage: npx tsx tools/crop-at.ts <atlas.png> <x> <y> <w> <h> <bottom|top> <out.png>
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const [file, xa, ya, wa, ha, origin, out] = process.argv.slice(2) as string[];
const src = PNG.sync.read(readFileSync(file));
const x = Number(xa), yArg = Number(ya), w = Number(wa), h = Number(ha);
const y = origin === 'bottom' ? src.height - yArg - h : yArg;
const png = new PNG({ width: w, height: h });
let opaque = 0;
for (let yy = 0; yy < h; yy++)
  for (let xx = 0; xx < w; xx++) {
    const s = ((y + yy) * src.width + x + xx) * 4;
    const d = (yy * w + xx) * 4;
    png.data[d] = src.data[s]!;
    png.data[d + 1] = src.data[s + 1]!;
    png.data[d + 2] = src.data[s + 2]!;
    png.data[d + 3] = src.data[s + 3]!;
    if (src.data[s + 3]! > 16) opaque++;
  }
writeFileSync(out, PNG.sync.write(png));
console.log(`${out} atlas=${src.width}x${src.height} rect=(${x},${y}) ${w}x${h} origin=${origin} alpha=${((opaque / (w * h)) * 100).toFixed(1)}%`);
