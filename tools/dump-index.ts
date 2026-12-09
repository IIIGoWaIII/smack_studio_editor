// Dump the header and first records of a binary texture index, to compare layouts.
import fs from 'node:fs';
import zlib from 'node:zlib';

const file = process.argv[2]!;
const b = fs.readFileSync(file);
console.log(file, 'bytes', b.length);
console.log('head hex', b.subarray(0, 48).toString('hex').match(/.{1,8}/g)!.join(' '));
console.log('int32', Array.from({ length: 10 }, (_, i) => b.readInt32LE(i * 4)).join(' '));

const starts: number[] = [];
for (let i = 0; i < b.length - 1; i++) if (b[i] === 0x78 && b[i + 1] === 0x9c) starts.push(i);
console.log('zlib candidates', starts.slice(0, 6));
for (const s of starts.slice(0, 4)) {
  try {
    const r = zlib.inflateSync(b.subarray(s), { info: true }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } };
    const buf = r.buffer as Buffer;
    console.log(`  stream@${s} consumed ${r.engine.bytesWritten} -> ${buf.length} bytes; first 8:`, buf.subarray(0, 8).toString('hex'), '|', JSON.stringify(buf.subarray(0, 60).toString('latin1')));
  } catch (e) {
    console.log(`  stream@${s} fail`, (e as Error).message);
  }
}
