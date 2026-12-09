// Distinct name shapes (digits collapsed to #) across every folder, with counts.
// Usage: npx tsx tools/name-patterns.ts
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readBinaryIndex, type RawEntry } from './textureIndexRaw';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data';
const shapes = new Map<string, { n: number; folders: Set<string>; example: string }>();
let entries = 0;
for (const group of ['Characters', 'Characters_special', 'Characters_template']) {
  const gdir = join(root, group);
  if (!existsSync(gdir)) continue;
  for (const name of readdirSync(gdir)) {
    const dir = join(gdir, name);
    if (!statSync(dir).isDirectory()) continue;
    const bf = join(dir, 'texturesDataBinary.txt');
    if (!existsSync(bf)) continue;
    let list: RawEntry[];
    try {
      list = readBinaryIndex(readFileSync(bf)).entries;
    } catch {
      continue;
    }
    for (const e of list) {
      entries++;
      const shape = e.name.replace(/\d+/g, '#');
      const rec = shapes.get(shape) ?? { n: 0, folders: new Set<string>(), example: e.name };
      rec.n++;
      rec.folders.add(`${group}/${name}`);
      shapes.set(shape, rec);
    }
  }
}
console.log(`entries=${entries} shapes=${shapes.size}`);
for (const [s, r] of [...shapes.entries()].sort((a, b) => b[1].n - a[1].n))
  console.log(`${String(r.n).padStart(6)} ${String(r.folders.size).padStart(2)}f  ${s.padEnd(46)} e.g. ${r.example}`);
