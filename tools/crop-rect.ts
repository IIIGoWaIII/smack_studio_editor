// Crop raw pixel rects from an atlas, no index interpretation, for visual checks.
// Usage: npx tsx tools/crop-rect.ts <atlasIndex> <x> <y> <w> <h> <out.png>
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const [atlasArg, xArg, yArg, wArg, hArg, out] = process.argv.slice(2);
const src = PNG.sync.read(readFileSync(`Ari-character_ref/atlas${atlasArg}.png`));
const x = Number(xArg), y = Number(yArg), w = Number(wArg), h = Number(hArg);
const dst = new PNG({ width: w, height: h });
for (let yy = 0; yy < h; yy++)
  for (let xx = 0; xx < w; xx++) {
    const s = ((y + yy) * src.width + (x + xx)) * 4;
    const d = (yy * w + xx) * 4;
    dst.data[d] = src.data[s]!;
    dst.data[d + 1] = src.data[s + 1]!;
    dst.data[d + 2] = src.data[s + 2]!;
    dst.data[d + 3] = src.data[s + 3]!;
  }
writeFileSync(out, PNG.sync.write(dst));
console.log(`wrote ${out} from atlas${atlasArg} (${x},${y},${w},${h})`);
