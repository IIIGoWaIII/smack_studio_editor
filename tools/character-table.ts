// One row per character folder: entries, layers, configs, 256 cells, baked/static
// sprites, atlas pages, page tags.
// Usage: npx tsx tools/character-table.ts
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readBinaryIndex, type RawEntry } from './textureIndexRaw';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data';
console.log('folder | entries | layers | configs | 256cells | albedo | scaledUp | depth | boneWeight | baked | static | 1x1 | pages | pageTags');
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
    const ids = new Map<string, Set<number>>();
    const albedo = new Set<string>();
    let cells = 0;
    let baked = 0;
    let stat = 0;
    let one = 0;
    const pageTags = new Map<number, Set<string>>();
    let maxPage = 0;
    for (const e of list) {
      if (e.w === 1 && e.h === 1) one++;
      if (e.w === 256 && e.h === 256) cells++;
      if (/^Baked_/.test(e.name)) baked++;
      if (/^staticSprite/.test(e.name)) stat++;
      maxPage = Math.max(maxPage, e.atlasIndex);
      (pageTags.get(e.atlasIndex) ?? pageTags.set(e.atlasIndex, new Set()).get(e.atlasIndex)!).add(e.tag);
      const m = /^(.*)_(\d+)_([01])$/.exec(e.name);
      if (!m || /^Baked|^static/.test(e.name)) continue;
      if (!ids.has(m[1]!)) ids.set(m[1]!, new Set());
      ids.get(m[1]!).add(Number(m[2]));
      if (!/scaledUp|depth|boneWeight/.test(e.name)) albedo.add(e.name);
    }
    const configs = [...ids.values()].reduce((a, s) => a + s.size, 0);
    const pages = maxPage + 1;
    const cnt = (re: RegExp) => list.filter((e) => re.test(e.name)).length;
    const albedoN = cnt(/^(Layer|AnimRig).*_\d+_[01]$/);
    const sUN = cnt(/_scaledUp_[01]$/);
    const dpN = cnt(/_depth_[01]$/);
    const bwN = cnt(/_boneWeight_[01]$/);
    const tags = [...pageTags.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `a${k}:${[...v].join('/')}`).join(' ');
    console.log(
      `${group}/${name} | ${list.length} | ${ids.size} | ${configs} | ${cells} | ${albedoN} | ${sUN} | ${dpN} | ${bwN} | ${baked} | ${stat} | ${one} | ${pages} | ${tags}`,
    );
  }
}
