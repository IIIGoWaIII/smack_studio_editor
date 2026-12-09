// 1x1 placeholder entries, atlas sizes, per-folder cell usage.
// Usage: npx tsx tools/atlas-small-stats.ts
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readBinaryIndex } from './textureIndexRaw';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data';
const atlasSizes = new Map<string, number>();
const oneByOne = new Map<string, number>();
const rows: string[] = [];
for (const group of ['Characters', 'Characters_special', 'Characters_template']) {
  const gdir = join(root, group);
  if (!existsSync(gdir)) continue;
  for (const name of readdirSync(gdir)) {
    const dir = join(gdir, name);
    if (!statSync(dir).isDirectory()) continue;
    for (const f of readdirSync(dir).filter((x) => /^atlas\d+\.png$/.test(x))) {
      const b = readFileSync(join(dir, f));
      const k = `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
      atlasSizes.set(k, (atlasSizes.get(k) ?? 0) + 1);
    }
    const bf = join(dir, 'texturesDataBinary.txt');
    if (!existsSync(bf)) continue;
    let list;
    try {
      list = readBinaryIndex(readFileSync(bf)).entries;
    } catch {
      continue;
    }
    let one = 0;
    for (const e of list) {
      if (e.w === 1 && e.h === 1) {
        one++;
        const k = /^Baked_/.test(e.name) ? 'baked' : /^staticSprite/.test(e.name) ? 'staticSprite' : 'other';
        oneByOne.set(k, (oneByOne.get(k) ?? 0) + 1);
      }
    }
    const cells = list.filter((e) => e.w === 256 && e.h === 256).length;
    const maxAtlas = Math.max(...list.map((e) => e.atlasIndex));
    rows.push(`${group}/${name}: entries=${list.length} 256cells=${cells} 1x1=${one} atlases=${maxAtlas + 1}`);
  }
}
console.log('atlas PNG sizes across all folders:', JSON.stringify([...atlasSizes.entries()].sort((a, b) => b[1] - a[1])));
console.log('1x1 entries by family:', JSON.stringify([...oneByOne.entries()]));
for (const r of rows) console.log(r);
