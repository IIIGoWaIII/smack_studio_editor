// Record-level decode trace for a texturesDataBinary file.
// Usage: npx tsx tools/binindex-trace.ts <path> [maxRecords]
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const file = process.argv[2]!;
const max = Number(process.argv[3] ?? 40);
const b = readFileSync(file);
const hits: number[] = [];
for (let i = 4; i < b.length - 1; i++) {
  if (b[i] !== 0x78) continue;
  const f = b[i + 1]!;
  if (![1, 0x5e, 0x9c, 0xda].includes(f)) continue;
  if (((0x78 << 8) | f) % 31 !== 0) continue;
  hits.push(i);
}
const parts: Buffer[] = [];
for (const h of hits) {
  try {
    parts.push(inflateSync(b.subarray(h)));
  } catch {
    for (let pad = 1; pad < 4096; pad++) {
      try {
        parts.push(inflateSync(b.subarray(h, b.length - pad)));
        break;
      } catch {
        /* shorter */
      }
    }
  }
}
const payload = Buffer.concat(parts);
console.log(`blocks=${parts.length} sizes=${parts.map((p) => p.length).join(',')} payload=${payload.length}`);
console.log(`declaredTotal=${payload.readUInt32LE(0)} declaredCount=${payload.readInt32LE(4)}`);
let p = 8;
let i = 0;
try {
  for (; i < max; i++) {
    const len = payload.readInt32LE(p);
    if (len === 0) {
      console.log(`${i} @${p} empty name`);
      p += 4;
      break;
    }
    const n = Math.abs(len);
    const name =
      len > 0
        ? payload.subarray(p + 4, p + 4 + n).toString('latin1')
        : payload.subarray(p + 4, p + 4 + n * 2).toString('utf16le');
    const nx = p + 4 + (len > 0 ? n : n * 2);
    const a = payload.readInt32LE(nx);
    const x = payload.readInt32LE(nx + 4);
    const y = payload.readInt32LE(nx + 8);
    const w = payload.readInt32LE(nx + 12);
    const h = payload.readInt32LE(nx + 16);
    const tl = payload.readInt32LE(nx + 20);
    const tag = tl > 0 ? payload.subarray(nx + 24, nx + 24 + tl).toString('latin1') : '';
    console.log(`${i} @${p} name=${name.trim()} a=${a} x=${x} y=${y} w=${w} h=${h} tag=${tag}`);
    p = nx + 24 + Math.abs(tl);
  }
} catch (e) {
  console.log(`FAIL at record ${i} offset ${p}: ${(e as Error).message}`);
}
console.log(`stopped at byte ${p} of ${payload.length}`);
