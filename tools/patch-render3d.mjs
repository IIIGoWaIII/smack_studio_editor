import { readFileSync, writeFileSync } from 'node:fs';

const p = 'tools/render-3d.ts';
let t = readFileSync(p, 'utf8');

const start = t.indexOf('for (const sprite of draw.sprites) {');
const end = t.indexOf('// 1px outline on the alpha channel');
if (start < 0 || end < 0) {
  console.error('markers not found');
  process.exit(1);
}

const replacement = `for (const sprite of draw.sprites) {
  const png = atlas(sprite.atlasIndex);
  const pivotLocalX = ((sprite.pivotX - CELL / 2) / CELL) * UNITS;
  const pivotLocalY = ((CELL / 2 - sprite.pivotY) / CELL) * UNITS;
  const q = sprite.quat;
  const pivotWorld = rotate(q, { x: pivotLocalX, y: pivotLocalY, z: 0 });
  const origin = { x: sprite.centerX + pivotWorld.x, y: sprite.centerY + pivotWorld.y, z: sprite.depth + pivotWorld.z };

  // Four cell corners in pivot-local space, then world, then view, then screen.
  const halfW = sprite.width / 2;
  const halfH = sprite.height / 2;
  const cornersLocal = [
    { x: -halfW - pivotLocalX, y: halfH - pivotLocalY, u: 0, v: 0 },
    { x: halfW - pivotLocalX, y: halfH - pivotLocalY, u: CELL, v: 0 },
    { x: -halfW - pivotLocalX, y: -halfH - pivotLocalY, u: 0, v: CELL },
    { x: halfW - pivotLocalX, y: -halfH - pivotLocalY, u: CELL, v: CELL },
  ];
  const corners = cornersLocal.map((c) => {
    const w = rotate(q, { x: c.x, y: c.y, z: 0 });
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
        const z = w0 * a.z + w1 * b.z + w2 * c.z;
        const u = Math.round(uu);
        const v = Math.round(vv);
        if (u < 0 || v < 0 || u >= CELL || v >= CELL) continue;
        const sxp = sprite.texture.x + u;
        const syp = sprite.texture.y + v;
        if (sxp < 0 || syp < 0 || sxp >= png.width || syp >= png.height) continue;
        const s = (syp * png.width + sxp) * 4;
        if (png.data[s + 3]! < 128) continue;
        const di = py * CELL + pxx;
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

`;

t = t.slice(0, start) + replacement + t.slice(end);
writeFileSync(p, t);
console.log('rasterizer replaced');
