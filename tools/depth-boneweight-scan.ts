// Full-cell scan of boneWeight textures: are they uniform? which channel carries the
// weight? Also count how many boneWeight cells exist per character.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const root = process.argv[2] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`${root}/${d.name}/character.txt`))
  .map((d) => d.name);
for (const c of chars.slice(0, 4)) {
  const dir = `${root}/${c}`;
  const idx = toTopLeftOrigin(
    await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
    [4096, 4096, 4096, 4096],
  );
  const pngs = new Map<number, PNG>();
  const atlas = (n: number) => {
    let p = pngs.get(n);
    if (!p) { p = PNG.sync.read(readFileSync(`${dir}/atlas${n}.png`)); pngs.set(n, p); }
    return p;
  };
  const cells = idx.entries.filter((e) => e.name.includes('_boneWeight_'));
  let uniform = 0;
  const uniq = new Map<number, number>();
  for (const e of cells) {
    const p = atlas(e.atlasIndex);
    let same = true, first = -1;
    for (let y = 0; y < e.h && same; y++)
      for (let x = 0; x < e.w; x++) {
        const px = ((e.y + y) * p.width + e.x + x) * 4;
        const v = (p.data[px]! << 24) | (p.data[px + 1]! << 16) | (p.data[px + 2]! << 8) | p.data[px + 3]!;
        if (first < 0) first = v;
        if (v !== first) { same = false; break; }
      }
    if (same) uniform++;
    uniq.set(first >>> 0, (uniq.get(first >>> 0) ?? 0) + 1);
  }
  console.log(c, 'boneWeight cells', cells.length, 'uniform', uniform, 'distinct uniform values',
    [...uniq].map(([k, v]) => `0x${k.toString(16)}x${v}`).join(' '));
}
