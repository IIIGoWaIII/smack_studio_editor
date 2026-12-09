// Per-family texture size histogram: confirms the 256x256 per-layer map budget and
// what size baked frames / static sprites are shipped at.
import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = process.argv[2] ?? 'Ari-character_ref';
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);
const fams = new Map<string, Map<string, number>>();
for (const e of idx.entries) {
  const f = e.name.startsWith('Baked_Animation_') ? 'Baked_Animation_*'
    : e.name.startsWith('staticSprite') ? 'staticSprite*'
      : e.name.includes('_depth_') ? 'Layer*_depth_*'
        : e.name.includes('_boneWeight_') ? 'Layer*_boneWeight_*'
          : e.name.includes('_scaledUp_') ? 'Layer*_scaledUp_*'
            : 'Layer*_*';
  const m = fams.get(f) ?? new Map<string, number>();
  const k = `${e.w}x${e.h}`;
  m.set(k, (m.get(k) ?? 0) + 1);
  fams.set(f, m);
}
for (const [f, m] of fams) console.log(f, [...m].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k}x${v}`).join(' '));
console.log('total', idx.entries.length, 'atlases', idx.numAtlases, 'tags', idx.atlasTags.join(','));
