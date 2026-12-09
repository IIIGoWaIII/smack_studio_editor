// Inspect a JSON texture index alone: atlas distribution, tags, name families, packing.
// Usage: npx tsx tools/json-index-scan.ts <character dir>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2]!;
const raw = JSON.parse(readFileSync(join(dir, 'texturesData.txt'), 'utf8')) as {
  textureEntryList: Array<any>;
  numAtlases: number;
  atlasTags: string[];
};
const list = raw.textureEntryList;
console.log(`entries=${list.length} numAtlases=${raw.numAtlases} atlasTags=${raw.atlasTags.join(',')}`);
const byAtlas = new Map<number, number>();
const byTag = new Map<string, number>();
const byFam = new Map<string, number>();
for (const e of list) {
  byAtlas.set(e.atlasIndex, (byAtlas.get(e.atlasIndex) ?? 0) + 1);
  byTag.set(e.tag, (byTag.get(e.tag) ?? 0) + 1);
  const f = /^Baked_/.test(e.name)
    ? 'Baked'
    : /^staticSprite/.test(e.name)
      ? 'staticSprite'
      : /_scaledUp_/.test(e.name)
        ? 'scaledUp'
        : /_depth_/.test(e.name)
          ? 'depth'
          : /_boneWeight_/.test(e.name)
            ? 'boneWeight'
            : 'layerAlbedo';
  byFam.set(f, (byFam.get(f) ?? 0) + 1);
}
console.log('byAtlas', JSON.stringify([...byAtlas.entries()].sort()));
console.log('byTag', JSON.stringify([...byTag]));
console.log('byFam', JSON.stringify([...byFam.entries()].sort((a, b) => b[1] - a[1])));

// packing: overlaps and extents
let overlaps = 0;
const rects = list.map((e) => ({ n: e.name, x: e.textureX, y: e.textureY, w: e.textureWidth, h: e.textureHeight }));
for (let i = 0; i < rects.length; i++)
  for (let j = i + 1; j < rects.length; j++) {
    const p = rects[i]!, q = rects[j]!;
    if (p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h) overlaps++;
  }
console.log(`overlaps=${overlaps} distinctY=${new Set(rects.map((r) => r.y)).size} distinctX=${new Set(rects.map((r) => r.x)).size}`);
console.log(
  `y values: ${[...new Set(rects.map((r) => r.y))].sort((a, b) => a - b).slice(0, 12).join(',')} ... max=${Math.max(...rects.map((r) => r.y + r.h))}`,
);
const tex = list.filter((e) => typeof e.texture === 'string').length;
console.log(`entries with a transient "texture" pointer: ${tex}/${list.length}`);
console.log('texture sample:', list[0].texture, '|', list[list.length - 1].texture);
