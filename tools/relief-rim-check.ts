// Does a displaced relief shell need a side wall (hy4 #4's "closed rim")?
//
// The depth cells are grayscale with RGB=0 outside the silhouette (docs/features/02), so the step
// height at the rim is directly readable: the value just inside the map's own nonzero boundary.
// If that is ~0 the front and back surfaces already meet at the edge and a skirt would only add
// geometry; a large value means a real open step.
//
// Run: npx tsx tools/relief-rim-check.ts
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const base = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

function grey(png: PNG, x: number, y: number): number {
  const i = (y * png.width + x) * 4;
  return png.data[i] ?? 0;
}

for (const char of ['Ari', 'Lotus', 'Granite', 'Kaien', 'Lucille', 'Tate']) {
  const dir = `${base}/${char}`;
  const index = toTopLeftOrigin(
    await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
    [4096, 4096, 4096, 4096],
  );
  const pages = new Map<number, PNG>();
  for (const page of [0, 1, 2, 3]) {
    try {
      pages.set(page, PNG.sync.read(readFileSync(`${dir}/atlas${page}.png`)));
    } catch {
      /* page absent */
    }
  }
  let n = 0;
  let sum = 0;
  let max = 0;
  let cells = 0;
  const worst: string[] = [];
  for (const entry of index.entries) {
    if (!/_depth_0$/.test(entry.name)) continue;
    const page = pages.get(entry.atlasIndex);
    if (!page) continue;
    let inner = 0;
    let s = 0;
    let mx = 0;
    for (let y = 1; y < entry.h - 1; y++) {
      for (let x = 1; x < entry.w - 1; x++) {
        const v = grey(page, entry.x + x, entry.y + y);
        if (v === 0) continue;
        const edge =
          grey(page, entry.x + x + 1, entry.y + y) === 0 ||
          grey(page, entry.x + x - 1, entry.y + y) === 0 ||
          grey(page, entry.x + x, entry.y + y + 1) === 0 ||
          grey(page, entry.x + x, entry.y + y - 1) === 0;
        if (!edge) continue;
        inner++;
        s += v;
        if (v > mx) mx = v;
      }
    }
    if (!inner) continue;
    cells++;
    n += inner;
    sum += s;
    if (mx > max) max = mx;
    const mean = s / inner;
    if (mean > 30) worst.push(`${entry.name}=${mean.toFixed(0)}`);
  }
  if (!n) continue;
  console.log(
    `${char.padEnd(8)} cells ${String(cells).padStart(3)}  rim px ${String(n).padStart(6)}  ` +
      `mean rim depth ${(sum / n).toFixed(1)}/255  max ${String(max).padStart(3)}  ` +
      `cells with mean>30: ${worst.length}${worst.length ? ' (' + worst.slice(0, 3).join(' ') + ')' : ''}`,
  );
}
