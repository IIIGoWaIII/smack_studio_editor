// Which depth textures carry a varying alpha (silhouette in alpha) and which are opaque?
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const root = process.argv[2] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`${root}/${d.name}/character.txt`))
  .map((d) => d.name);
for (const c of chars) {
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
  let opaque = 0, varying = 0, alphaZero = 0;
  const ex: string[] = [];
  for (const e of idx.entries.filter((x) => x.name.includes('_depth_'))) {
    const p = atlas(e.atlasIndex);
    let mn = 255, mx = 0, zeros = 0;
    for (let y = 0; y < e.h; y++)
      for (let x = 0; x < e.w; x++) {
        const a = p.data[((e.y + y) * p.width + e.x + x) * 4 + 3]!;
        mn = Math.min(mn, a); mx = Math.max(mx, a); if (a === 0) zeros++;
      }
    if (mn === 255) opaque++;
    else { varying++; if (zeros > 1000) alphaZero++; if (ex.length < 2) ex.push(`${e.name} a=${mn}..${mx} zeros=${zeros}`); }
  }
  console.log(`${c}: opaque=${opaque} varyingAlpha=${varying} withLargeZeroRegion=${alphaZero} ${ex.join(' | ')}`);
}
