// Crop named texture entries out of the atlas into PNG files so they can be inspected
// visually. Usage: npx tsx tools/crop-textures.ts <outDir> <name> [name...]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary } from '../packages/core/src/textureIndex';

const [outDir, ...names] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const dir = 'Ari-character_ref';
const idx = await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`)));
const pngs = new Map<number, PNG>();

for (const name of names) {
  const e = idx.byName.get(name);
  if (!e) {
    console.log(`${name}: NOT FOUND`);
    continue;
  }
  let src = pngs.get(e.atlasIndex);
  if (!src) {
    src = PNG.sync.read(readFileSync(`${dir}/atlas${e.atlasIndex}.png`));
    pngs.set(e.atlasIndex, src);
  }
  // Try both origin conventions and keep whichever has more colour variance, which
  // is the art rather than the flat companion patches.
  const variants: Array<{ tag: string; y: number }> = [
    { tag: 'asis', y: e.y },
    { tag: 'flip', y: 4096 - e.y - e.h },
  ];
  for (const v of variants) {
    if (v.y < 0 || v.y + e.h > src.height) continue;
    const out = new PNG({ width: e.w, height: e.h });
    let variance = 0;
    let alpha = 0;
    for (let yy = 0; yy < e.h; yy++) {
      for (let xx = 0; xx < e.w; xx++) {
        const s = ((v.y + yy) * src.width + (e.x + xx)) * 4;
        const d = (yy * e.w + xx) * 4;
        out.data[d] = src.data[s]!;
        out.data[d + 1] = src.data[s + 1]!;
        out.data[d + 2] = src.data[s + 2]!;
        out.data[d + 3] = src.data[s + 3]!;
        variance += Math.abs(src.data[s]! - src.data[s + 1]!);
        if (src.data[s + 3]! > 8) alpha++;
      }
    }
    const file = `${outDir}/${name}_${v.tag}.png`;
    writeFileSync(file, PNG.sync.write(out));
    console.log(`${name} ${v.tag} y=${v.y} colourVar=${(variance / (e.w * e.h)).toFixed(2)} alphaCov=${((alpha / (e.w * e.h)) * 100).toFixed(1)}% -> ${file}`);
  }
}
