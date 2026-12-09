// Do packed sprite rects ever overlap the 256x256 layer cells on the same page?
// Usage: npx tsx tools/cell-sprite-overlap.ts <dir>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readBinaryIndex } from './textureIndexRaw';

const dir = process.argv[2]!;
const list = readBinaryIndex(readFileSync(join(dir, 'texturesDataBinary.txt'))).entries;
const pages = new Set(list.map((e) => e.atlasIndex));
let totalOverlaps = 0;
for (const p of [...pages].sort()) {
  const cells = list.filter((e) => e.atlasIndex === p && e.w === 256 && e.h === 256);
  const sprites = list.filter((e) => e.atlasIndex === p && !(e.w === 256 && e.h === 256));
  let overlaps = 0;
  let spritesInsideCellBounds = 0;
  for (const s of sprites) {
    for (const c of cells) {
      if (s.x < c.x + c.w && c.x < s.x + s.w && s.y < c.y + c.h && c.y < s.y + s.h) {
        overlaps++;
        break;
      }
    }
    const maxCellY = Math.max(...cells.map((c) => c.y + c.h), 0);
    if (cells.length && s.y + s.h <= maxCellY) spritesInsideCellBounds++;
  }
  totalOverlaps += overlaps;
  console.log(`atlas${p}: cells=${cells.length} sprites=${sprites.length} spritesOverlappingACell=${overlaps}`);
}
console.log(`total overlaps=${totalOverlaps}`);
