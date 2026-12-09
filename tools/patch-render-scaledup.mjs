import { readFileSync, writeFileSync } from 'node:fs';

const p = 'tools/render-frame.ts';
let t = readFileSync(p, 'utf8');

if (!t.includes('textureName')) {
  t = t.replace('  toTopLeftOrigin,', '  toTopLeftOrigin,\n  textureName,');
}

// Per sprite: find the scaledUp cell and its bbox, then remap the sample coordinate so the
// higher-resolution art is drawn in exactly the same framing as the plain cell.
t = t.replace(
  'for (const sprite of draw.sprites) {\n  const png = atlas(sprite.atlasIndex);',
  `for (const sprite of draw.sprites) {
  const png = atlas(sprite.atlasIndex);
  const upEntry = index.byName.get(textureName(sprite.layerId, sprite.configIndex, 'scaledUp', 0));
  const upPng = upEntry ? atlas(upEntry.atlasIndex) : null;
  const plainBox = measure(sprite.atlasIndex, sprite.texture);
  const upBox = upEntry ? measure(upEntry.atlasIndex, upEntry) : null;`,
);

t = t.replace(
  `      const sx = sprite.texture.x + u;
      const sy = sprite.texture.y + v;
      if (sx < 0 || sy < 0 || sx >= png.width || sy >= png.height) continue;
      const s = (sy * png.width + sx) * 4;
      const a = png.data[s + 3]!;
      if (a < 128) continue;
      const d = (py * CELL + px) * 4;
      cell[d] = png.data[s]!;
      cell[d + 1] = png.data[s + 1]!;
      cell[d + 2] = png.data[s + 2]!;
      cell[d + 3] = 255;`,
  `      let sx = sprite.texture.x + u;
      let sy = sprite.texture.y + v;
      let src = png;
      if (upEntry && upPng && plainBox && upBox) {
        const uw = upBox.x1 - upBox.x0 + 1;
        const uh = upBox.y1 - upBox.y0 + 1;
        const uwx = Math.round(upBox.x0 + ((u - plainBox.x0) / (plainBox.x1 - plainBox.x0 + 1)) * uw);
        const uwy = Math.round(upBox.y0 + ((v - plainBox.y0) / (plainBox.y1 - plainBox.y0 + 1)) * uh);
        sx = upEntry.x + uwx;
        sy = upEntry.y + uwy;
        src = upPng;
      }
      if (sx < 0 || sy < 0 || sx >= src.width || sy >= src.height) continue;
      const s = (sy * src.width + sx) * 4;
      const a = src.data[s + 3]!;
      if (a < 128) continue;
      const d = (py * CELL + px) * 4;
      cell[d] = src.data[s]!;
      cell[d + 1] = src.data[s + 1]!;
      cell[d + 2] = src.data[s + 2]!;
      cell[d + 3] = 255;`,
);

writeFileSync(p, t);
console.log('scaledUp sampling:', t.includes('upEntry.x + uwx'));
