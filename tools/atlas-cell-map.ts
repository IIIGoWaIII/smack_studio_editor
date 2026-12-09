// Map every 256x256 cell of the atlas to its non-transparent coverage, so we can see
// which cells actually hold art. Then print the index rects we think should match.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary } from '../packages/core/src/textureIndex';

const dir = 'Ari-character_ref';
const raw = await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`)));
const png = PNG.sync.read(readFileSync(`${dir}/atlas0.png`));

const cells: Array<{ cx: number; cy: number; cov: number }> = [];
for (let cy = 0; cy < 16; cy++) {
  for (let cx = 0; cx < 16; cx++) {
    let n = 0;
    for (let yy = 0; yy < 256; yy++)
      for (let xx = 0; xx < 256; xx++)
        if (png.data[((cy * 256 + yy) * png.width + (cx * 256 + xx)) * 4 + 3]! > 8) n++;
    const cov = n / (256 * 256);
    if (cov > 0.01) cells.push({ cx, cy, cov });
  }
}
console.log(`non-empty cells: ${cells.length}`);
console.log(
  cells
    .sort((a, b) => b.cov - a.cov)
    .slice(0, 30)
    .map((c) => `cell(${c.cx},${c.cy}) ${(c.cov * 100).toFixed(1)}%`)
    .join('\n'),
);

console.log('\nindex rects for Layer albedos:');
for (const e of raw.entries.filter((x) => /^Layer\d+_0_0$/.test(x.name))) {
  console.log(`${e.name.padEnd(12)} cell(${e.x / 256},${e.y / 256}) pixel(${e.x},${e.y})`);
}
