// Probe which atlas origin convention matches the shipped PNG: for each Layer entry,
// count non-transparent pixels in the rect under both conventions. The correct
// convention is the one whose rect lands on art.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary } from '../packages/core/src/textureIndex';

const dir = process.argv[2] ?? 'Ari-character_ref';
const raw = await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`)));
const png = PNG.sync.read(readFileSync(`${dir}/atlas0.png`));
console.log(`atlas0 ${png.width}x${png.height}, entries ${raw.entries.length}, yFromBottom=${raw.yFromBottom}`);

function alphaCoverage(x: number, y: number, w: number, h: number): number {
  let n = 0;
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const px = ((y + yy) * png.width + (x + xx)) * 4;
      if (png.data[px + 3]! > 8) n++;
    }
  }
  return n / (w * h);
}

const sample = raw.entries.filter((e) => /^Layer\d+_0_0$/.test(e.name)).slice(0, 8);
for (const e of sample) {
  const asIs = alphaCoverage(e.x, e.y, e.w, e.h);
  const flipped = alphaCoverage(e.x, png.height - e.y - e.h, e.w, e.h);
  console.log(
    `${e.name.padEnd(12)} rect=(${e.x},${e.y},${e.w},${e.h}) alpha as-is=${(asIs * 100).toFixed(2)}% flipped=${(flipped * 100).toFixed(2)}%`,
  );
}
