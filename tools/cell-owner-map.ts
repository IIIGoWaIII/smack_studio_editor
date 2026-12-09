// Print a 16x16 map of who claims each 256 cell, under both y conventions.
// Usage: npx tsx tools/cell-owner-map.ts <dir> [--flip]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readBinaryIndex } from './textureIndexRaw';

const dir = process.argv[2]!;
const entries = readBinaryIndex(readFileSync(join(dir, 'texturesDataBinary.txt'))).entries;
const big = entries.filter((e) => e.w === 256 && e.h === 256 && e.atlasIndex === 0);

function shorten(n: string): string {
  return n
    .replace(/^Layer/, 'L')
    .replace(/_scaledUp/, 'sU')
    .replace(/_boneWeight/, 'bW')
    .replace(/_depth/, 'dp')
    .slice(0, 12);
}

for (const flip of [true, false]) {
  console.log(`\n=== ${flip ? 'y from bottom (y_top = H-y-h)' : 'y as top'} ===`);
  const grid: string[][] = Array.from({ length: 16 }, () => Array(16).fill('.'));
  const used = new Set<string>();
  for (const e of big) {
    const y = flip ? 4096 - e.y - e.h : e.y;
    const cx = e.x >> 8;
    const cy = y >> 8;
    if (cx < 0 || cx > 15 || cy < 0 || cy > 15) continue;
    used.add(`${cx},${cy}`);
    grid[cy]![cx] = shorten(e.name);
  }
  console.log(`cells claimed at 256 grid: ${used.size} of 256`);
  for (let r = 0; r < 16; r++) console.log(`r${String(r).padStart(2)} ` + grid[r]!.map((s) => s.padEnd(13)).join(''));
}

console.log('\n=== entries sorted by index y (first 40) ===');
for (const e of big.slice(0, 40))
  console.log(`${e.name.padEnd(28)} a${e.atlasIndex} x=${e.x} y=${e.y} y_top=${4096 - e.y - e.h}`);
