// Per-page max(y+h) vs the PNG height, to prove y is relative to each page's own height.
// Usage: npx tsx tools/page-extent.ts <dir>
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readBinaryIndex } from './textureIndexRaw';

const dir = process.argv[2]!;
const list = readBinaryIndex(readFileSync(join(dir, 'texturesDataBinary.txt'))).entries;
for (const f of readdirSync(dir).filter((x) => /^atlas\d+\.png$/.test(x)).sort()) {
  const b = readFileSync(join(dir, f));
  const H = b.readUInt32BE(20);
  const W = b.readUInt32BE(16);
  const page = Number(/atlas(\d+)/.exec(f)![1]);
  const es = list.filter((e) => e.atlasIndex === page);
  if (!es.length) {
    console.log(`${f}: ${W}x${H} no entries`);
    continue;
  }
  const maxY = Math.max(...es.map((e) => e.y + e.h));
  const maxX = Math.max(...es.map((e) => e.x + e.w));
  const minY = Math.min(...es.map((e) => e.y));
  console.log(`${f}: ${W}x${H} entries=${es.length} max(y+h)=${maxY} min(y)=${minY} max(x+w)=${maxX} ${maxY <= H ? 'fits page height' : 'EXCEEDS page height'}`);
}
