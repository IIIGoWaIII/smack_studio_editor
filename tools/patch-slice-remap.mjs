import { readFileSync, writeFileSync } from 'node:fs';

const p = 'tools/render-3d.ts';
let t = readFileSync(p, 'utf8');

// compute plain/scaledUp boxes per sprite
t = t.replace(
  `  const depthPng = depthCell(sprite);
  const maxDepth = (sprite.side === 0 ? sprite.maxDepthFront : sprite.maxDepthBack) || 8;`,
  `  const depthPng = depthCell(sprite);
  const maxDepth = (sprite.side === 0 ? sprite.maxDepthFront : sprite.maxDepthBack) || 8;
  const plainBox = measure(sprite.atlasIndex, sprite.texture);
  const upEntry = index.byName.get(textureName(sprite.layerId, sprite.configIndex, 'scaledUp', 0));
  const upBox = upEntry ? measure(upEntry.atlasIndex, upEntry) : null;`,
);

// remap the depth sample from plain cell coords into the scaledUp framing
t = t.replace(
  `          if (depthPng) {
            const dv = depthPng.data[(v * cells + u) * 4]! / 255;
            if (dv < tSlice) continue;
          }`,
  `          if (depthPng) {
            let du = u;
            let dvp = v;
            if (plainBox && upBox) {
              const pw = plainBox.x1 - plainBox.x0 + 1;
              const ph = plainBox.y1 - plainBox.y0 + 1;
              const uw = upBox.x1 - upBox.x0 + 1;
              const uh = upBox.y1 - upBox.y0 + 1;
              du = Math.round(upBox.x0 + ((u - plainBox.x0) / pw) * uw);
              dvp = Math.round(upBox.y0 + ((v - plainBox.y0) / ph) * uh);
            }
            if (du < 0 || dvp < 0 || du >= cells || dvp >= cells) continue;
            const dv = depthPng.data[(dvp * cells + du) * 4]! / 255;
            if (dv < tSlice) continue;
          }`,
);

writeFileSync(p, t);
console.log('remap in slices:', t.includes('upBox.x0 + ((u - plainBox.x0)'));
