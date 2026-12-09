// Compare a layer's plain and scaledUp textures: rect sizes, alpha coverage, and
// edge sharpness. Resolves whether "scaledUp" means a different canvas size or the
// same canvas holding higher-resolution content.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = 'Ari-character_ref';
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const png = PNG.sync.read(readFileSync(`${dir}/atlas0.png`));

function stats(name: string) {
  const e = idx.byName.get(name);
  if (!e) return `${name}: missing`;
  let opaque = 0;
  let edges = 0;
  let prev = 0;
  const alpha = (x: number, y: number) => png.data[((e.y + y) * png.width + (e.x + x)) * 4 + 3]!;
  for (let y = 0; y < e.h; y++)
    for (let x = 0; x < e.w; x++) {
      const a = alpha(x, y) > 8 ? 1 : 0;
      if (a) opaque++;
      if (x > 0 && a !== prev) edges++;
      prev = a;
    }
  return `${name.padEnd(22)} size=${e.w}x${e.h} atlas=${e.atlasIndex} alpha=${((opaque / (e.w * e.h)) * 100).toFixed(2)}% edgeTransitions=${edges}`;
}

for (const layer of ['Layer6_0', 'Layer4_0', 'Layer2_0', 'Layer15_0']) {
  console.log(stats(`${layer}_0`));
  console.log(stats(`${layer}_scaledUp_0`));
}
