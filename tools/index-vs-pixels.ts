// Which index actually matches the pixels? Score every rect against the content
// signature its name implies, for JSON (both y origins) and binary (both y origins).
// Signature: albedo = small alpha coverage, scaledUp = larger coverage,
// depth = opaque grayscale, boneWeight = opaque with R=G=0 and B>32.
// Usage: npx tsx tools/index-vs-pixels.ts <character dir>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { readBinaryIndex, type RawEntry } from './textureIndexRaw';

const dir = process.argv[2]!;
const cache = new Map<number, PNG>();
const atlas = (i: number) => {
  let p = cache.get(i);
  if (!p) {
    p = PNG.sync.read(readFileSync(join(dir, `atlas${i}.png`)));
    cache.set(i, p);
  }
  return p;
};
function measure(e: RawEntry, bottom: boolean) {
  const src = atlas(e.atlasIndex);
  const y = bottom ? src.height - e.y - e.h : e.y;
  if (y < 0 || y + e.h > src.height) return null;
  let n = 0;
  let opaque = 0;
  let gray = 0;
  let blue = 0;
  for (let yy = 0; yy < e.h; yy++)
    for (let xx = 0; xx < e.w; xx++) {
      const p = ((y + yy) * src.width + e.x + xx) * 4;
      const a = src.data[p + 3]!;
      n++;
      if (a < 9) continue;
      opaque++;
      const r = src.data[p]!;
      const g = src.data[p + 1]!;
      const b = src.data[p + 2]!;
      if (r === g && g === b) gray++;
      if (r === 0 && g === 0 && b > 32) blue++;
    }
  return { cov: opaque / n, grayFrac: opaque ? gray / opaque : 0, blueFrac: opaque ? blue / opaque : 0 };
}
const kindOf = (n: string) =>
  /_scaledUp_/.test(n) ? 'scaledUp' : /_depth_/.test(n) ? 'depth' : /_boneWeight_/.test(n) ? 'boneWeight' : /^Baked|^static/.test(n) ? 'sprite' : 'albedo';
function matches(kind: string, m: { cov: number; grayFrac: number; blueFrac: number }): boolean {
  if (kind === 'albedo') return m.cov > 0 && m.cov < 0.05;
  if (kind === 'scaledUp') return m.cov > 0.05;
  if (kind === 'depth') return m.cov > 0.99 && m.grayFrac > 0.99 && Math.abs(m.grayFrac - 1) < 0.01;
  if (kind === 'boneWeight') return m.cov > 0.99 && m.blueFrac > 0.01;
  return m.cov > 0;
}
function score(list: Array<{ name: string; atlasIndex: number; x: number; y: number; w: number; h: number }>, bottom: boolean) {
  let ok = 0;
  let total = 0;
  const byKind = new Map<string, [number, number]>();
  for (const e of list) {
    const kind = kindOf(e.name);
    const m = measure(e as RawEntry, bottom);
    if (!m) continue;
    total++;
    const pass = matches(kind, m);
    if (pass) ok++;
    const rec = byKind.get(kind) ?? [0, 0];
    rec[1]++;
    if (pass) rec[0]++;
    byKind.set(kind, rec);
  }
  return { ok, total, byKind };
}

const jf = join(dir, 'texturesData.txt');
if (jf && readFileSync && (() => { try { readFileSync(jf); return true; } catch { return false; } })()) {
  const raw = JSON.parse(readFileSync(jf, 'utf8'));
  const jl = raw.textureEntryList.map((e: any) => ({
    name: e.name,
    atlasIndex: e.atlasIndex,
    x: e.textureX,
    y: e.textureY,
    w: e.textureWidth,
    h: e.textureHeight,
  }));
  for (const bottom of [true, false]) {
    const s = score(jl, bottom);
    console.log(
      `JSON ${bottom ? 'y-from-bottom' : 'y-as-top'}: ${s.ok}/${s.total} match  ` +
        [...s.byKind.entries()].map(([k, v]) => `${k} ${v[0]}/${v[1]}`).join(', '),
    );
  }
}
const bl = readBinaryIndex(readFileSync(join(dir, 'texturesDataBinary.txt'))).entries;
for (const bottom of [true, false]) {
  const s = score(bl, bottom);
  console.log(
    `BINARY ${bottom ? 'y-from-bottom' : 'y-as-top'}: ${s.ok}/${s.total} match  ` +
      [...s.byKind.entries()].map(([k, v]) => `${k} ${v[0]}/${v[1]}`).join(', '),
  );
}
