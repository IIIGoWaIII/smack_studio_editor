// Duplicate-cell detector: which texture names share the same atlas rect, and what
// families/names exist in the index. Used to explain identical per-pixel statistics.
import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = process.argv[2] ?? 'Ari-character_ref';
const i = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const m = new Map<string, string[]>();
for (const e of i.entries) {
  const r = `${e.atlasIndex}:${e.x},${e.y}`;
  m.set(r, [...(m.get(r) ?? []), e.name]);
}
let dup = 0;
for (const [r, v] of m)
  if (v.length > 1) {
    dup++;
    if (dup <= 30) console.log('DUP', r, '<-', v.join(' '));
  }
console.log('entries', i.entries.length, 'rects', m.size, 'dup rects', dup);
const fam = new Map<string, number>();
for (const e of i.entries) {
  const f = e.name.replace(/\d+/g, '#');
  fam.set(f, (fam.get(f) ?? 0) + 1);
}
for (const [k, v] of [...fam].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(v, k);
