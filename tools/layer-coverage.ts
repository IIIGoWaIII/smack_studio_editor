// Alpha coverage of every 256x256 entry under bottom-origin, grouped per layer config.
// Usage: npx tsx tools/layer-coverage.ts <dir>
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
const bottomOrigin = process.argv[3] !== '--top';

function stats(e: RawEntry, useBottom = bottomOrigin) {
  const bottomOrigin = useBottom;
  const src = atlas(e.atlasIndex);
  const y = bottomOrigin ? src.height - e.y - e.h : e.y;
  let opaque = 0;
  let gray = 0;
  let colour = 0;
  let sum = 0;
  let sum2 = 0;
  for (let yy = 0; yy < e.h; yy++)
    for (let xx = 0; xx < e.w; xx++) {
      const p = ((y + yy) * src.width + e.x + xx) * 4;
      const a = src.data[p + 3]!;
      if (a < 9) continue;
      opaque++;
      const r = src.data[p]!;
      const g = src.data[p + 1]!;
      const b = src.data[p + 2]!;
      if (r === g && g === b) {
        gray++;
        sum += r;
        sum2 += r * r;
      } else colour++;
      void b;
    }
  const n = e.w * e.h;
  const mean = gray ? sum / gray : 0;
  const sd = gray ? Math.sqrt(Math.max(0, sum2 / gray - mean * mean)) : 0;
  return { cov: opaque / n, gray: gray / n, colour: colour / n, mean, sd };
}

const groups = new Map<string, RawEntry[]>();
for (const e of entries) {
  if (e.w !== 256) continue;
  const m = /^(.*_\d+)_(scaledUp_|depth_|boneWeight_)?([01])$/.exec(e.name);
  if (!m) continue;
  const key = `${m[1]}_${m[3]}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key)!.push(e);
}
console.log('config_side | albedo cov | scaledUp cov | depth cov(gray,mean,sd) | boneWeight cov(colour)');
for (const [key, list] of groups) {
  const get = (suffix: string) => list.find((e) => e.name === `${key.replace(/_[01]$/, suffix + key.slice(-2))}`) ?? list.find((e) => e.name.replace(key, suffix) !== e.name && e.name === key.replace(/_[01]$/, suffix) + key.slice(-2));
  const albedo = list.find((e) => e.name === key);
  const sU = list.find((e) => e.name === key.replace(/(_[01])$/, '_scaledUp$1'));
  const dp = list.find((e) => e.name === key.replace(/(_[01])$/, '_depth$1'));
  const bw = list.find((e) => e.name === key.replace(/(_[01])$/, '_boneWeight$1'));
  const f = (e?: RawEntry) => {
    if (!e) return 'missing';
    const s = stats(e);
    return `cov=${s.cov.toFixed(2)} gray=${s.gray.toFixed(2)} col=${s.colour.toFixed(2)} mean=${s.mean.toFixed(0)} sd=${s.sd.toFixed(0)}`;
  };
  console.log(`${key} | A ${f(albedo)} | S ${f(sU)} | D ${f(dp)} | B ${f(bw)}`);
  void get;
}
