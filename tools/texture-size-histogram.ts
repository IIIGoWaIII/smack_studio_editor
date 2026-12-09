import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary } from '../packages/core/src/textureIndex';

const idx = await parseTextureIndexBinary(
  new Uint8Array(readFileSync('Ari-character_ref/texturesDataBinary.txt')),
);
const wh = new Map<string, number>();
for (const e of idx.entries) {
  const k = `${e.w}x${e.h}`;
  wh.set(k, (wh.get(k) ?? 0) + 1);
}
console.log('size histogram:');
for (const [k, n] of [...wh.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${k} x${n}`);
console.log('\nx multiples of 256:', idx.entries.filter((e) => e.x % 256 === 0).length, '/', idx.entries.length);
console.log('y multiples of 256:', idx.entries.filter((e) => e.y % 256 === 0).length, '/', idx.entries.length);
console.log('\nsample entries:');
for (const e of idx.entries.slice(0, 12)) console.log(JSON.stringify(e));
console.log('\nsample baked entries:');
for (const e of idx.entries.filter((e) => e.name.startsWith('Baked')).slice(0, 6)) console.log(JSON.stringify(e));
console.log('\nunique layers in names:', new Set(idx.entries.map((e) => e.name.replace(/_\d+.*$/, ''))).size);
