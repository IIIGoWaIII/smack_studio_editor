import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/app/src/viewport/sprites.ts';
let t = readFileSync(p, 'utf8');

// 1. bbox helper + cache, inserted before buildSurface
if (!t.includes('function alphaBox')) {
  t = t.replace(
    '/** One displaced surface of the slab.',
    `interface CellBox {
  x0: number;
  y0: number;
  w: number;
  h: number;
}

const boxCache = new Map<string, CellBox | null>();

/** Opaque bbox of an atlas cell in cell pixels, cached. The depth cell is authored on the
 *  _scaledUp_ framing (IoU 0.95 vs 0.05), so relief has to be remapped through these boxes. */
function alphaBox(atlases: THREE.Texture[], entry: TextureEntry): CellBox | null {
  const key = \`\${entry.atlasIndex}:\${entry.x},\${entry.y},\${entry.w},\${entry.h}\`;
  if (boxCache.has(key)) return boxCache.get(key) ?? null;
  const bitmap = atlases[entry.atlasIndex]?.source.data as ImageBitmap | undefined;
  if (!bitmap) {
    boxCache.set(key, null);
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = entry.w;
  canvas.height = entry.h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    boxCache.set(key, null);
    return null;
  }
  ctx.drawImage(bitmap, entry.x, entry.y, entry.w, entry.h, 0, 0, entry.w, entry.h);
  const data = ctx.getImageData(0, 0, entry.w, entry.h).data;
  let x0 = entry.w;
  let y0 = entry.h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < entry.h; y++) {
    for (let x = 0; x < entry.w; x++) {
      if (data[(y * entry.w + x) * 4 + 3]! < 8) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const box = x1 < x0 ? null : { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  boxCache.set(key, box);
  return box;
}

/** One displaced surface of the slab.`,
  );
}

// 2. buildSurface signature + sampling
t = t.replace(
  `  maxDepth: number,
  sign: number,
  relief: number,
): THREE.BufferGeometry {`,
  `  maxDepth: number,
  sign: number,
  relief: number,
  boxes?: { plain: CellBox; up: CellBox },
): THREE.BufferGeometry {`,
);

t = t.replace(
  `    const px = Math.min(depth.width - 1, Math.max(0, Math.round(u * cellW)));
    const py = Math.min(depth.height - 1, Math.max(0, Math.round(v * cellH)));
    const value = depth.data[(py * depth.width + px) * 4] ?? 0;`,
  `    // Map the drawn (plain) cell position into the scaledUp framing the depth cell uses.
    let sx = u * cellW;
    let sy = v * cellH;
    if (boxes) {
      sx = boxes.up.x0 + ((u * cellW - boxes.plain.x0) / boxes.plain.w) * boxes.up.w;
      sy = boxes.up.y0 + ((v * cellH - boxes.plain.y0) / boxes.plain.h) * boxes.up.h;
    }
    const px = Math.min(depth.width - 1, Math.max(0, Math.round(sx)));
    const py = Math.min(depth.height - 1, Math.max(0, Math.round(sy)));
    const value = depth.data[(py * depth.width + px) * 4] ?? 0;`,
);

// 3. compute boxes in rebuildSprites and pass them
t = t.replace(
  `    const wantedExtrude = !!(frontEntry || backEntry);`,
  `    const wantedExtrude = !!(frontEntry || backEntry);
    const plainBox = alphaBox(atlases, sprite.texture);
    const upEntry =
      options.index?.byName.get(textureName(sprite.layerId, sprite.configIndex, 'scaledUp', 0)) ?? null;
    const upBox = upEntry ? alphaBox(atlases, upEntry) : null;
    const boxes = plainBox && upBox ? { plain: plainBox, up: upBox } : undefined;`,
);

t = t.replace(
  `          sprite.maxDepthFront || 10,
          1,
          options.relief,
        );`,
  `          sprite.maxDepthFront || 10,
          1,
          options.relief,
          boxes,
        );`,
);

t = t.replace(
  `            sprite.maxDepthBack || 10,
            -1,
            options.relief,
          ),`,
  `            sprite.maxDepthBack || 10,
            -1,
            options.relief,
            boxes,
          ),`,
);

// 4. geometry key must include the boxes so a framing change rebuilds
t = t.replace(
  "const keyForGeom = `${tKey}|${frontEntry?.x ?? 'f'},${backEntry?.x ?? 'b'}|${options.relief}`;",
  "const keyForGeom = `${tKey}|${frontEntry?.x ?? 'f'},${backEntry?.x ?? 'b'}|${options.relief}|${boxes ? 'remap' : 'raw'}`;",
);

writeFileSync(p, t);
console.log('remap patched:', t.includes('boxes.plain') && t.includes('function alphaBox'));
