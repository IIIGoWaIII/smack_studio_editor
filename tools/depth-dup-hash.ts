// Hash each layer-family cell to find byte-identical textures (copied depth maps).
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = process.argv[2] ?? 'Ari-character_ref';
const i = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const pngs = new Map<number, PNG>();
function atlas(n: number) {
  let p = pngs.get(n);
  if (!p) { p = PNG.sync.read(readFileSync(`${dir}/atlas${n}.png`)); pngs.set(n, p); }
  return p;
}
const byHash = new Map<string, string[]>();
for (const e of i.entries) {
  if (!e.name.startsWith('Layer')) continue;
  const p = atlas(e.atlasIndex);
  const h = createHash('sha1');
  for (let y = 0; y < e.h; y++) {
    const off = ((e.y + y) * p.width + e.x) * 4;
    h.update(p.data.subarray(off, off + e.w * 4));
  }
  const k = h.digest('hex').slice(0, 10);
  byHash.set(k, [...(byHash.get(k) ?? []), e.name]);
}
for (const [k, v] of byHash) if (v.length > 1) console.log(k, '<-', v.join(' '));
console.log('layer-family cells', [...byHash.values()].reduce((s, v) => s + v.length, 0), 'unique', byHash.size);
