// Does RELIEF_GRID=128 bind? The grid is nx = min(128, bboxWidthPx), so the cap only reduces
// resolution when a layer's art bbox is wider/taller than 128 px. If it rarely binds, the default is
// already ~texel scale and gpt-6-luna's tessellation concern is moot for this cast.
//
// Run: npx tsx tools/relief-grid-census.ts
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

let total = 0;
let bindsW = 0;
let bindsH = 0;
let sumSpacing = 0;
let maxSpacing = 0;
const worst: string[] = [];

for (const c of readdirSync(ROOT).sort()) {
  const dir = join(ROOT, c);
  let raw;
  try {
    raw = await parseTextureIndexBinary(new Uint8Array(readFileSync(join(dir, 'texturesDataBinary.txt'))));
  } catch {
    continue;
  }
  const pages = new Map<number, PNG>();
  for (const p of [0, 1, 2, 3]) {
    try {
      pages.set(p, PNG.sync.read(readFileSync(join(dir, `atlas${p}.png`))));
    } catch {
      /* absent */
    }
  }
  const index = toTopLeftOrigin(raw, [...pages.values()].map((p) => p.height));
  for (const e of index.entries) {
    if (!/_\d+_0$/.test(e.name) || /scaledUp|depth|boneWeight|staticSprite|Baked/.test(e.name)) continue;
    const png = pages.get(e.atlasIndex);
    if (!png) continue;
    let x0 = e.w;
    let y0 = e.h;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < e.h; y++) {
      for (let x = 0; x < e.w; x++) {
        if (png.data[((e.y + y) * png.width + e.x + x) * 4 + 3]! < 8) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (x1 < x0) continue;
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    total++;
    if (w > 128) bindsW++;
    if (h > 128) bindsH++;
    const spacing = Math.max(w, h) / Math.min(128, Math.max(w, h));
    sumSpacing += spacing;
    if (spacing > maxSpacing) {
      maxSpacing = spacing;
      worst.push(`${c}/${e.name} ${w}x${h} -> spacing ${spacing.toFixed(2)}px`);
    }
  }
}

console.log(`front albedo cells: ${total}`);
console.log(`bbox wider than 128: ${bindsW} (${((100 * bindsW) / total).toFixed(1)}%), taller than 128: ${bindsH} (${((100 * bindsH) / total).toFixed(1)}%)`);
console.log(`mean vertex spacing ${(sumSpacing / total).toFixed(3)} px, worst ${maxSpacing.toFixed(2)} px`);
console.log('worst cells:', worst.slice(-5).reverse().join(' | '));
