// Show the non-standard atlas entry names some characters use, to establish whether
// layer texture naming is uniform across the cast.
import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary } from '../packages/core/src/textureIndex';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
for (const name of ['Buster', 'Cora', 'Granite', 'Tate', 'Ari']) {
  const idx = await parseTextureIndexBinary(new Uint8Array(readFileSync(`${root}/${name}/texturesDataBinary.txt`)));
  const grey = idx.entries.filter(
    (e) => !/^(Layer\d+_\d+_(scaledUp_)?[01]|Layer\d+_\d+_(depth|boneWeight)_[01]|staticSprite_|Baked_Animation_)/.test(e.name),
  );
  const prefixes = new Map<string, number>();
  for (const e of grey) {
    const p = e.name.replace(/\d+/g, '#').slice(0, 28);
    prefixes.set(p, (prefixes.get(p) ?? 0) + 1);
  }
  console.log(`\n${name}: ${grey.length} non-standard entries; top patterns:`);
  for (const [p, n] of [...prefixes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`  ${n.toString().padStart(4)}  ${p}`);
  console.log('  sample:', grey.slice(0, 6).map((e) => `${e.name}(${e.w}x${e.h})`).join(' '));
}
