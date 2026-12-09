// JSON index vs binary index vs atlas pixels, for one name.
// Usage: npx tsx tools/json-vs-bin.ts <character dir> <entry name> [out dir]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { readBinaryIndex } from './textureIndexRaw';

const [dir, name, outDir = 'out/json-vs-bin'] = process.argv.slice(2) as [string, string, string];
mkdirSync(outDir, { recursive: true });
const j = JSON.parse(readFileSync(join(dir, 'texturesData.txt'), 'utf8'));
const je = j.textureEntryList.find((e: any) => e.name === name);
const be = readBinaryIndex(readFileSync(join(dir, 'texturesDataBinary.txt'))).entries.find((e) => e.name === name);
console.log(`json: ${je ? `a${je.atlasIndex} (${je.textureX},${je.textureY}) ${je.textureWidth}x${je.textureHeight} tag=${je.tag}` : 'absent'}`);
console.log(`bin : ${be ? `a${be.atlasIndex} (${be.x},${be.y}) ${be.w}x${be.h} tag=${be.tag} topY=${4096 - be.y - be.h}` : 'absent'}`);

function crop(atlasIndex: number, x: number, y: number, w: number, h: number, label: string) {
  const src = PNG.sync.read(readFileSync(join(dir, `atlas${atlasIndex}.png`)));
  const png = new PNG({ width: w, height: h });
  let n = 0;
  for (let yy = 0; yy < h; yy++)
    for (let xx = 0; xx < w; xx++) {
      const s = ((y + yy) * src.width + x + xx) * 4;
      const d = (yy * w + xx) * 4;
      png.data[d] = src.data[s]!;
      png.data[d + 1] = src.data[s + 1]!;
      png.data[d + 2] = src.data[s + 2]!;
      png.data[d + 3] = src.data[s + 3]!;
      if (src.data[s + 3]! > 16) n++;
    }
  const f = join(outDir, `${name.replace(/[^a-z0-9_]/gi, '_')}_${label}.png`);
  writeFileSync(f, PNG.sync.write(png));
  console.log(`  ${label}: atlas${atlasIndex} (${x},${y}) alpha=${((n / (w * h)) * 100).toFixed(1)}% -> ${f}`);
}
const H = 4096;
if (je) {
  crop(je.atlasIndex, je.textureX, je.textureY, je.textureWidth, je.textureHeight, 'json_astop');
  crop(je.atlasIndex, je.textureX, H - je.textureY - je.textureHeight, je.textureWidth, je.textureHeight, 'json_asybottom');
}
if (be) {
  crop(be.atlasIndex, be.x, be.y, be.w, be.h, 'bin_astop');
  crop(be.atlasIndex, be.x, H - be.y - be.h, be.w, be.h, 'bin_asbottom');
}
