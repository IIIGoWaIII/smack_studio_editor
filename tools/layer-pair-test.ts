// Per-layer pairing test for the y-origin: a layer's albedo, scaledUp, depth and
// boneWeight all describe the same silhouette, and each sits at a different rect.
// Cropping all four with the correct origin must give matching silhouettes.
// Usage: npx tsx tools/layer-pair-test.ts <dir>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { readBinaryIndex, type RawEntry } from './textureIndexRaw';

const dir = process.argv[2]!;
const entries = readBinaryIndex(readFileSync(join(dir, 'texturesDataBinary.txt'))).entries;
const cache = new Map<number, PNG>();
const atlas = (i: number) => {
  let p = cache.get(i);
  if (!p) {
    p = PNG.sync.read(readFileSync(join(dir, `atlas${i}.png`)));
    cache.set(i, p);
  }
  return p;
};

function cropAlpha(e: RawEntry, bottomOrigin: boolean): Uint8Array {
  const src = atlas(e.atlasIndex);
  const y = bottomOrigin ? src.height - e.y - e.h : e.y;
  const m = new Uint8Array(e.w * e.h);
  for (let yy = 0; yy < e.h; yy++)
    for (let xx = 0; xx < e.w; xx++) m[yy * e.w + xx] = src.data[((y + yy) * src.width + e.x + xx) * 4 + 3]!;
  return m;
}
function iou(a: Uint8Array, b: Uint8Array): number {
  let i = 0;
  let u = 0;
  for (let k = 0; k < a.length; k++) {
    const x = a[k]! > 8;
    const y = b[k]! > 8;
    if (x && y) i++;
    if (x || y) u++;
  }
  return u ? i / u : 1;
}
const byName = new Map(entries.map((e) => [e.name, e]));
const pairs: Array<{ layer: string; albedo: RawEntry; depth: RawEntry; scaledUp?: RawEntry; boneWeight?: RawEntry }> = [];
for (const e of entries) {
  const m = /^(.*_\d+)_0$/.exec(e.name);
  if (!m) continue;
  const base = m[1]!;
  const depth = byName.get(`${base}_depth_0`);
  if (!depth) continue;
  pairs.push({
    layer: base,
    albedo: e,
    depth,
    scaledUp: byName.get(`${base}_scaledUp_0`),
    boneWeight: byName.get(`${base}_boneWeight_0`),
  });
}
console.log(`layer pairs with albedo+depth: ${pairs.length}`);
let bottomWins = 0;
let topWins = 0;
const rows: string[] = [];
for (const p of pairs) {
  const aB = cropAlpha(p.albedo, true);
  const dB = cropAlpha(p.depth, true);
  const aT = cropAlpha(p.albedo, false);
  const dT = cropAlpha(p.depth, false);
  const bottom = iou(aB, dB);
  const top = iou(aT, dT);
  if (bottom > top) bottomWins++;
  else topWins++;
  rows.push(
    `${p.layer.padEnd(18)} albedo(a${p.albedo.atlasIndex},${p.albedo.x},${p.albedo.y}) depth(a${p.depth.atlasIndex},${p.depth.x},${p.depth.y}) IoU bottom=${bottom.toFixed(3)} top=${top.toFixed(3)} ${bottom > top ? 'BOTTOM' : 'TOP'}`,
  );
}
for (const r of rows) console.log(r);
console.log(`bottom-origin wins ${bottomWins}/${pairs.length}, top-origin wins ${topWins}`);

// albedo vs scaledUp: is scaledUp the same silhouette, and how do colours differ?
let sumIou = 0;
let n = 0;
const examples: string[] = [];
for (const p of pairs) {
  if (!p.scaledUp) continue;
  const i = iou(cropAlpha(p.albedo, true), cropAlpha(p.scaledUp, true));
  sumIou += i;
  n++;
  if (examples.length < 6)
    examples.push(
      `${p.layer} alphaIoU(albedo,scaledUp)=${i.toFixed(3)} albedo(a${p.albedo.atlasIndex},${p.albedo.x},${p.albedo.y}) scaledUp(a${p.scaledUp.atlasIndex},${p.scaledUp.x},${p.scaledUp.y})`,
    );
}
console.log(`\nalbedo vs scaledUp alpha IoU mean=${(sumIou / n).toFixed(3)} over ${n} pairs`);
for (const e of examples) console.log(`  ${e}`);
