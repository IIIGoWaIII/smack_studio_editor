import { readFileSync, writeFileSync } from 'node:fs';

const p = 'tools/render-3d.ts';
let t = readFileSync(p, 'utf8');

// Add depth lookup + slice support imports (textureName).
t = t.replace(
  '  toTopLeftOrigin,',
  '  toTopLeftOrigin,\n  textureName,',
);

// Build a depth-cell reader once after the index is loaded.
if (!t.includes('function depthCell')) {
  t = t.replace(
    'function measure(atlasIndex: number, rect: TextureEntry)',
    `function depthCell(sprite: { layerId: string; configIndex: number; side: 0 | 1 }): PNG | null {
  const entry = index.byName.get(textureName(sprite.layerId, sprite.configIndex, 'depth', sprite.side));
  if (!entry) return null;
  const png = atlas(entry.atlasIndex);
  const cellPng = new PNG({ width: entry.w, height: entry.h });
  for (let y = 0; y < entry.h; y++)
    for (let x = 0; x < entry.w; x++) {
      const s = ((entry.y + y) * png.width + (entry.x + x)) * 4;
      const d = (y * entry.w + x) * 4;
      cellPng.data[d] = png.data[s]!;
      cellPng.data[d + 1] = png.data[s + 1]!;
      cellPng.data[d + 2] = png.data[s + 2]!;
      cellPng.data[d + 3] = png.data[s + 3]!;
    }
  return cellPng;
}

function measure(atlasIndex: number, rect: TextureEntry)`,
  );
}

// Replace the per-sprite raster with a sliced raster: K copies along Z, each masked by the
// depth value, which is what produces solid pixel art at any angle.
const start = t.indexOf('for (const sprite of draw.sprites) {');
const end = t.indexOf('// 1px outline on the alpha channel');
const replacement = `const SLICES = 48;
for (const sprite of draw.sprites) {
  const png = atlas(sprite.atlasIndex);
  const depthPng = depthCell(sprite);
  const maxDepth = (sprite.side === 0 ? sprite.maxDepthFront : sprite.maxDepthBack) || 8;
  const cells = depthPng ? sprite.texture.w : 0;
  const pivotLocalX = ((sprite.pivotX - CELL / 2) / CELL) * UNITS;
  const pivotLocalY = ((CELL / 2 - sprite.pivotY) / CELL) * UNITS;
  const q = sprite.quat;
  const pivotWorld = rotate(q, { x: pivotLocalX, y: pivotLocalY, z: 0 });
  const origin = { x: sprite.centerX + pivotWorld.x, y: sprite.centerY + pivotWorld.y, z: sprite.depth + pivotWorld.z };
  const halfW = sprite.width / 2;
  const halfH = sprite.height / 2;
  const cornersLocal = [
    { x: -halfW - pivotLocalX, y: halfH - pivotLocalY, u: 0, v: 0 },
    { x: halfW - pivotLocalX, y: halfH - pivotLocalY, u: CELL, v: 0 },
    { x: -halfW - pivotLocalX, y: -halfH - pivotLocalY, u: 0, v: CELL },
    { x: halfW - pivotLocalX, y: -halfH - pivotLocalY, u: CELL, v: CELL },
  ];

  for (let si = 0; si < SLICES; si++) {
    const tSlice = (si + 0.5) / SLICES;
    const zOff = tSlice * maxDepth * (26 / 256);
    const corners = cornersLocal.map((c) => {
      const w = rotate(q, { x: c.x, y: c.y, z: zOff });
      const world = { x: origin.x + w.x, y: origin.y + w.y, z: origin.z + w.z };
      const view = toView(world);
      return { x: CELL / 2 + view.x * pxPerUnit, y: CELL / 2 - view.y * pxPerUnit, z: view.z, u: c.u, v: c.v };
    });
    const tris = [
      [corners[0]!, corners[1]!, corners[2]!],
      [corners[1]!, corners[3]!, corners[2]!],
    ];
    for (const [a, b, c] of tris) {
      const minX = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
      const maxX = Math.min(CELL - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
      const minY = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
      const maxY = Math.min(CELL - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
      const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      if (Math.abs(area) < 1e-9) continue;
      for (let py = minY; py <= maxY; py++) {
        for (let pxx = minX; pxx <= maxX; pxx++) {
          const px = pxx + 0.5;
          const pyc = py + 0.5;
          const w0 = ((b.x - px) * (c.y - pyc) - (b.y - pyc) * (c.x - px)) / area;
          const w1 = ((c.x - px) * (a.y - pyc) - (c.y - pyc) * (a.x - px)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < -0.001 || w1 < -0.001 || w2 < -0.001) continue;
          const uu = w0 * a.u + w1 * b.u + w2 * c.u;
          const vv = w0 * a.v + w1 * b.v + w2 * c.v;
          const u = Math.round(uu);
          const v = Math.round(vv);
          if (u < 0 || v < 0 || u >= CELL || v >= CELL) continue;
          if (depthPng) {
            const dv = depthPng.data[(v * cells + u) * 4]! / 255;
            if (dv < tSlice) continue;
          }
          const sxp = sprite.texture.x + u;
          const syp = sprite.texture.y + v;
          if (sxp < 0 || syp < 0 || sxp >= png.width || syp >= png.height) continue;
          const s = (syp * png.width + sxp) * 4;
          if (png.data[s + 3]! < 128) continue;
          const di = py * CELL + pxx;
          const z = w0 * a.z + w1 * b.z + w2 * c.z;
          if (z <= depth[di]!) continue;
          depth[di] = z;
          const d = di * 4;
          color[d] = png.data[s]!;
          color[d + 1] = png.data[s + 1]!;
          color[d + 2] = png.data[s + 2]!;
          color[d + 3] = 255;
        }
      }
    }
  }
}

`;

t = t.slice(0, start) + replacement + t.slice(end);
writeFileSync(p, t);
console.log('slices:', t.includes('SLICES = 48'));
