// Channel statistics of layer canvases: albedo alpha, depth value, boneWeight colour.
// Also the pixel content of a 1x1 entry.
// Usage: npx tsx tools/canvas-channels.ts <dir>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { readBinaryIndex, type RawEntry } from './textureIndexRaw';

const dir = process.argv[2]!;
const entries = readBinaryIndex(readFileSync(join(dir, 'texturesDataBinary.txt'))).entries;
const cache = new Map<number, PNG>();
const atlas = (i: number) => {
  let p = cache.get(i);
  if (!p) {
    p = PNG.sync.read(readFileSync(join(dir, `atlas${i}.png`)));
    cache.set(i, p);
  }
  return p;
};
function stats(e: RawEntry) {
  const src = atlas(e.atlasIndex);
  const y = src.height - e.y - e.h;
  let n = 0;
  let opaque = 0;
  const ch = [0, 0, 0];
  let gray = 0;
  let blueish = 0;
  let minA = 255;
  let maxA = 0;
  for (let yy = 0; yy < e.h; yy++)
    for (let xx = 0; xx < e.w; xx++) {
      const p = ((y + yy) * src.width + e.x + xx) * 4;
      const a = src.data[p + 3]!;
      n++;
      if (a > 8) {
        opaque++;
        ch[0]! += src.data[p]!;
        ch[1]! += src.data[p + 1]!;
        ch[2]! += src.data[p + 2]!;
        if (src.data[p] === src.data[p + 1] && src.data[p + 1] === src.data[p + 2]) gray++;
        if (src.data[p + 2]! > src.data[p]! + 32 && src.data[p + 2]! > src.data[p + 1]! + 32) blueish++;
      }
      if (a < minA) minA = a;
      if (a > maxA) maxA = a;
    }
  return {
    cov: opaque / n,
    r: opaque ? ch[0]! / opaque : 0,
    g: opaque ? ch[1]! / opaque : 0,
    b: opaque ? ch[2]! / opaque : 0,
    grayFrac: opaque ? gray / opaque : 0,
    blueFrac: opaque ? blueish / opaque : 0,
    minA,
    maxA,
  };
}
const find = (re: RegExp) => entries.filter((e) => re.test(e.name) && e.w === 256);
for (const [label, re] of [
  ['albedo', /_0$/],
  ['scaledUp', /_scaledUp_0$/],
  ['depth', /_depth_0$/],
  ['boneWeight', /_boneWeight_0$/],
] as Array<[string, RegExp]>) {
  const list = find(re).filter((e) => !/^Baked|^static/.test(e.name)).slice(0, 12);
  console.log(`\n${label} (${list.length} sampled)`);
  for (const e of list) {
    const s = stats(e);
    console.log(
      `  ${e.name.padEnd(24)} cov=${s.cov.toFixed(3)} rgb=(${s.r.toFixed(0)},${s.g.toFixed(0)},${s.b.toFixed(0)}) gray=${s.grayFrac.toFixed(2)} blue=${s.blueFrac.toFixed(2)} alpha=${s.minA}..${s.maxA}`,
    );
  }
}
const one = entries.find((e) => e.w === 1 && e.h === 1);
if (one) {
  const src = atlas(one.atlasIndex);
  const y = src.height - one.y - one.h;
  const p = (y * src.width + one.x) * 4;
  console.log(`\n1x1 entry ${one.name} at a${one.atlasIndex}(${one.x},${one.y}) rgba=${src.data[p]},${src.data[p + 1]},${src.data[p + 2]},${src.data[p + 3]}`);
}
