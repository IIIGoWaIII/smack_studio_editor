// Are all 256x256 entries on the 256 grid, and are packed sprites off-grid?
// Usage: npx tsx tools/grid-align.ts
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readBinaryIndex } from './textureIndexRaw';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data';
let cells = 0;
let cellsAligned = 0;
let sprites = 0;
let spritesOnGrid = 0;
let pages16 = 0;
for (const group of ['Characters', 'Characters_special', 'Characters_template']) {
  const gdir = join(root, group);
  if (!existsSync(gdir)) continue;
  for (const name of readdirSync(gdir)) {
    const dir = join(gdir, name);
    if (!statSync(dir).isDirectory()) continue;
    const bf = join(dir, 'texturesDataBinary.txt');
    if (!existsSync(bf)) continue;
    for (const f of readdirSync(dir).filter((x) => /^atlas\d+\.png$/.test(x))) {
      const b = readFileSync(join(dir, f));
      if (b.readUInt32BE(16) === 4096 && b.readUInt32BE(20) === 4096) pages16++;
    }
    const list = readBinaryIndex(readFileSync(bf)).entries;
    for (const e of list) {
      if (e.w === 256 && e.h === 256) {
        cells++;
        if (e.x % 256 === 0 && e.y % 256 === 0) cellsAligned++;
      } else {
        sprites++;
        if (e.x % 256 === 0 && e.y % 256 === 0) spritesOnGrid++;
      }
    }
  }
}
console.log(`256x256 layer cells: ${cellsAligned}/${cells} on the 256 grid`);
console.log(`packed sprites: ${spritesOnGrid}/${sprites} happen to be on the 256 grid (${((spritesOnGrid / sprites) * 100).toFixed(1)}%)`);
console.log(`4096x4096 atlas pages: ${pages16}`);
