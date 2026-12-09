// Correct layer/config census: strip variant suffixes before parsing ids.
// Usage: npx tsx tools/layer-census.ts [dir]
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readBinaryIndex } from './textureIndexRaw';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data';
const only = process.argv[2];
const rows: string[] = [];
let totalIds = 0;
let totalConfigs = 0;
for (const group of ['Characters', 'Characters_special', 'Characters_template']) {
  const gdir = join(root, group);
  if (!existsSync(gdir)) continue;
  for (const name of readdirSync(gdir)) {
    const dir = join(gdir, name);
    if (!statSync(dir).isDirectory() || (only && !name.includes(only))) continue;
    const bf = join(dir, 'texturesDataBinary.txt');
    if (!existsSync(bf)) continue;
    const list = readBinaryIndex(readFileSync(bf)).entries;
    const ids = new Map<string, Set<number>>();
    for (const e of list) {
      if (!/^(Layer|AnimRig)/.test(e.name)) continue;
      const base = e.name.replace(/_(scaledUp|depth|boneWeight)_[01]$/, '').replace(/_[01]$/, '');
      const m = /^(.*)_(\d+)$/.exec(base);
      if (!m) continue;
      if (!ids.has(m[1]!)) ids.set(m[1]!, new Set());
      ids.get(m[1]!).add(Number(m[2]));
    }
    const configs = [...ids.values()].reduce((a, s) => a + s.size, 0);
    totalIds += ids.size;
    totalConfigs += configs;
    rows.push(
      `${group}/${name}: layers=${ids.size} configs=${configs} cells=${configs * 8} ` +
        `actual256=${list.filter((e) => e.w === 256).length} idsPerLayer=${[...ids.values()].map((s) => s.size).join(',')}`,
    );
  }
}
for (const r of rows) console.log(r);
console.log(`total layers=${totalIds} configs=${totalConfigs} expectedCells=${totalConfigs * 8}`);
