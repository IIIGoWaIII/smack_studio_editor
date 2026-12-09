// Test whether bakedSpriteKeyframesDict x/y is the placement offset of the game's own
// baked frame. For one animation, crop each Baked_Animation_<anim>_<frame> from the
// atlas and report content bbox plus the stored x/y and the resulting absolute rect.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const dir = 'Ari-character_ref';
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
const idx = toTopLeftOrigin(
  await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
  [4096, 4096, 4096, 4096],
);

const animIndex = Number(process.argv[2] ?? 0);
const anim = doc.animations[animIndex];
console.log(`animation[${animIndex}] = ${anim.name}, numFrames=${anim.numFrames}`);
const keys: number[] = anim.bakedSpriteKeyframesDict_keys;
const values: Array<{ uniqueId: string; x: number; y: number }> = anim.bakedSpriteKeyframesDict_values;
console.log(`baked keys: ${keys.slice(0, 12).join(',')} ... (${keys.length})`);

const pngs = new Map<number, PNG>();
mkdirSync('C:/Users/rafal/AppData/Local/Temp/opencode/baked', { recursive: true });

for (let i = 0; i < Math.min(keys.length, 8); i++) {
  const v = values[i]!;
  const e = idx.byName.get(v.uniqueId);
  if (!e) {
    console.log(`frame ${keys[i]} ${v.uniqueId}: NOT IN INDEX`);
    continue;
  }
  let src = pngs.get(e.atlasIndex);
  if (!src) {
    src = PNG.sync.read(readFileSync(`${dir}/atlas${e.atlasIndex}.png`));
    pngs.set(e.atlasIndex, src);
  }
  // bbox of non-transparent pixels inside the entry rect (y already normalised to top)
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9, opaque = 0;
  for (let yy = 0; yy < e.h; yy++) {
    for (let xx = 0; xx < e.w; xx++) {
      const p = ((e.y + yy) * src.width + (e.x + xx)) * 4;
      if (src.data[p + 3]! > 8) {
        opaque++;
        if (xx < minX) minX = xx;
        if (yy < minY) minY = yy;
        if (xx > maxX) maxX = xx;
        if (yy > maxY) maxY = yy;
      }
    }
  }
  // write the crop for visual confirmation
  const out = new PNG({ width: e.w, height: e.h });
  for (let yy = 0; yy < e.h; yy++)
    for (let xx = 0; xx < e.w; xx++) {
      const s = ((e.y + yy) * src.width + (e.x + xx)) * 4;
      const d = (yy * e.w + xx) * 4;
      out.data[d] = src.data[s]!;
      out.data[d + 1] = src.data[s + 1]!;
      out.data[d + 2] = src.data[s + 2]!;
      out.data[d + 3] = src.data[s + 3]!;
    }
  writeFileSync(`C:/Users/rafal/AppData/Local/Temp/opencode/baked/${v.uniqueId}.png`, PNG.sync.write(out));
  console.log(
    `frame ${String(keys[i]).padStart(3)} ${v.uniqueId.padEnd(22)} rect=(${e.x},${e.y},${e.w},${e.h}) ` +
      `bboxInRect=(${minX},${minY})..(${maxX},${maxY}) size=${maxX - minX + 1}x${maxY - minY + 1} opaque=${opaque} ` +
      `storedXY=(${v.x},${v.y}) absTopLeft=(${e.x + v.x},${e.y + v.y})`,
  );
}
