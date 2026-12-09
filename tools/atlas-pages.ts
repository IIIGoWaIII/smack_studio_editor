// Tag per atlas page + 256-cell usage per atlas page + hexdump of the first record.
// Usage: npx tsx tools/atlas-pages.ts <dir>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readBinaryIndex } from './textureIndexRaw';
import { inflateSync, constants } from 'node:zlib';

const dir = process.argv[2]!;
const buf = readFileSync(join(dir, 'texturesDataBinary.txt'));
const idx = readBinaryIndex(buf);
const pages = new Map<number, { tags: Set<string>; n: number; cells: number; sprites: number }>();
for (const e of idx.entries) {
  const p = pages.get(e.atlasIndex) ?? { tags: new Set<string>(), n: 0, cells: 0, sprites: 0 };
  p.n++;
  p.tags.add(e.tag);
  if (e.w === 256 && e.h === 256) p.cells++;
  else p.sprites++;
  pages.set(e.atlasIndex, p);
}
console.log(`file=${buf.length}B blocks=${idx.blocks.join('+')} declaredTotal=${idx.declaredTotal} count=${idx.declaredCount}`);
for (const [k, v] of [...pages.entries()].sort())
  console.log(`atlas${k}: entries=${v.n} layerCells256=${v.cells} packedSprites=${v.sprites} tags=${[...v.tags].join(',')}`);

// first payload bytes for a worked decode
const parts: Buffer[] = [];
for (let i = 4; i < buf.length - 1; i++) {
  const cmf = buf[i]!;
  if ((cmf & 0x0f) !== 8) continue;
  const flg = buf[i + 1]!;
  if (((cmf << 8) | flg) % 31 !== 0) continue;
  if ((flg & 0x20) !== 0) continue;
  try {
    parts.push(inflateSync(buf.subarray(i), { finishFlush: constants.Z_SYNC_FLUSH }));
    i += 2;
  } catch {
    /* not a stream */
  }
}
const head = parts[0]!.subarray(0, 72);
console.log('\nfirst 72 payload bytes:');
for (let r = 0; r < head.length; r += 16) {
  const row = head.subarray(r, r + 16);
  console.log(
    `${String(r).padStart(3)}  ${[...row].map((b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(48)}  ${row.toString('latin1').replace(/[^\x20-\x7e]/g, '.')}`,
  );
}
const p = parts[0]!;
console.log(
  `\nheader: totalUncompressed=${p.readUInt32LE(0)} count=${p.readInt32LE(4)}`,
);
let q = 8;
const len = p.readInt32LE(q);
console.log(`record0 nameLen=${len} name=${p.subarray(q + 4, q + 4 + len).toString('latin1')}`);
q += 4 + len;
console.log(
  `record0 ints atlasIndex=${p.readInt32LE(q)} x=${p.readInt32LE(q + 4)} y=${p.readInt32LE(q + 8)} w=${p.readInt32LE(q + 12)} h=${p.readInt32LE(q + 16)}`,
);
q += 20;
const tl = p.readInt32LE(q);
console.log(`record0 tagLen=${tl} tag=${p.subarray(q + 4, q + 4 + tl).toString('latin1')} nextRecordAt=${q + 4 + tl}`);
