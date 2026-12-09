// ASCII silhouette dump: our composite vs the bake, aligned, to see WHAT differs structurally.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

async function load(dir: string) {
  const idx = toTopLeftOrigin(
    await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(path.join(dir, 'texturesDataBinary.txt')))),
    [4096, 4096],
  );
  return idx;
}

function ascii(buf: Uint8ClampedArray | null, w: number, h: number, step: number, ox: number, oy: number): string[] {
  const rows: string[] = [];
  for (let y = 0; y < h; y += step) {
    let line = '';
    for (let x = 0; x < w; x += step) {
      let on = 0;
      for (let dy = 0; dy < step; dy++)
        for (let dx = 0; dx < step; dx++) {
          const px = x + dx - ox, py = y + dy - oy;
          if (px < 0 || py < 0 || px >= w || py >= h) continue;
          if (buf && buf[(py * w + px) * 4 + 3]! > 0) on++;
        }
      line += on > (step * step) / 2 ? '#' : on > 0 ? '.' : ' ';
    }
    rows.push(line.replace(/\s+$/, ''));
  }
  return rows;
}

async function show(charName: string, animName: string, frame: number, oursPngPath: string) {
  const dir = `${ROOT}/${charName}`;
  const doc = JSON.parse(fs.readFileSync(`${dir}/character.txt`, 'utf8')) as any;
  const idx = await load(dir);
  const ai = doc.animations.findIndex((a: any) => a.name === animName);
  const e = idx.byName.get(`Baked_Animation_${ai}_${frame}`);
  if (!e) { console.log(`${charName} ${animName}@${frame}: no bake`); return; }
  const atlas = PNG.sync.read(fs.readFileSync(path.join(dir, `atlas${e.atlasIndex}.png`)));
  const bake = new Uint8ClampedArray(e.w * e.h * 4);
  for (let y = 0; y < e.h; y++)
    for (let x = 0; x < e.w; x++) {
      const s = ((e.y + y) * atlas.width + (e.x + x)) * 4;
      const d = (y * e.w + x) * 4;
      bake[d] = atlas.data[s]!; bake[d + 1] = atlas.data[s + 1]!; bake[d + 2] = atlas.data[s + 2]!; bake[d + 3] = atlas.data[s + 3]!;
    }
  const oursPng = PNG.sync.read(fs.readFileSync(oursPngPath));
  const ours = new Uint8ClampedArray(256 * 256 * 4);
  const S = oursPng.width / 256;
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const s = (Math.floor(y * S) * oursPng.width + Math.floor(x * S)) * 4;
      const d = (y * 256 + x) * 4;
      ours[d] = oursPng.data[s]!; ours[d + 1] = oursPng.data[s + 1]!; ours[d + 2] = oursPng.data[s + 2]!; ours[d + 3] = oursPng.data[s + 3]!;
    }
  const step = 2;
  const a = ascii(ours, 256, 256, step, 0, 0);
  const b = ascii(bake, e.w, e.h, step, 0, 0);
  console.log(`\n### ${charName} ${animName}@${frame}  bake ${e.w}x${e.h}  (ours left, bake right; 2px/char)`);
  const rows = Math.max(a.length, b.length);
  for (let i = 0; i < rows; i++) {
    const l = (a[i] ?? '').padEnd(128);
    const r = b[i] ?? '';
    if (l.trim() || r.trim()) console.log(`${l}|${r}`);
  }
}

await show('Katsuro', 'Walk', 99, 'C:/Users/rafal/AppData/Local/Temp/opencode/Katsuro-Walk-99-baseline-ours.png');
await show('Eben & Flo', 'Side strong', 10, 'C:/Users/rafal/AppData/Local/Temp/opencode/Eben & Flo-Side strong-10-content-first-ours.png');
await show('Ari', 'Idle', 0, 'C:/Users/rafal/AppData/Local/Temp/opencode/Ari-Idle-0-nearest=cfg0-ours.png');
