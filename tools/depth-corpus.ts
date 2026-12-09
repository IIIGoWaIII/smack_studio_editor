// Whole-corpus depth measurements across all 16 shipped characters:
//  - depth texture count, silhouette value range, outside-silhouette value
//  - whether the front and back depth maps are byte-identical (hash)
//  - maxDepthFront/Back distribution and configs with no depth texture
//  - boneWeight channel usage (are they constant / which channels carry data)
// Usage: tsx tools/depth-corpus.ts [root]
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const root = process.argv[2] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(`${root}/${d.name}/character.txt`))
  .map((d) => d.name);

const agg = {
  depthTex: 0, identicalSides: 0, outsideNonZero: 0, nonGray: 0, alphaNot255: 0,
  min: 255, max: 0, meanSum: 0, meanN: 0, silPx: 0, silZeroPx: 0, silSatPx: 0,
  albedoSame: 0, albedoPairs: 0,
  configs: 0, configsNoDepth: 0, cfgMaxFmin: 1e9, cfgMaxFmax: -1e9, cfgMaxBmin: 1e9, cfgMaxBmax: -1e9,
  frontGTback: 0, backGTfront: 0, equalFB: 0, zeroFB: 0,
};
const bw = { cells: 0, allSamePixel: 0, uniq: new Set<number>(), aMin: 255, aMax: 0, rMin: 255, rMax: 0, gMin: 255, gMax: 0, bMin: 255, bMax: 0 };
const perChar: string[] = [];

for (const c of chars) {
  const dir = `${root}/${c}`;
  const idx = toTopLeftOrigin(
    await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
    [4096, 4096, 4096, 4096],
  );
  const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
  const pngs = new Map<number, PNG>();
  const atlas = (n: number) => {
    let p = pngs.get(n);
    if (!p) { p = PNG.sync.read(readFileSync(`${dir}/atlas${n}.png`)); pngs.set(n, p); }
    return p;
  };
  const hash = (n: string) => {
    const e = idx.byName.get(n);
    if (!e) return '';
    const p = atlas(e.atlasIndex);
    const h = createHash('sha1');
    for (let y = 0; y < e.h; y++) {
      const off = ((e.y + y) * p.width + e.x) * 4;
      h.update(p.data.subarray(off, off + e.w * 4));
    }
    return h.digest('hex');
  };
  let nDepth = 0, same = 0, charMaxF = 0, charMinF = 1e9;
  for (const rig of doc.animationRigs)
    for (const layer of rig.animationRigLayers)
      layer.configurationList.forEach((cfg: any, ci: number) => {
        agg.configs++;
        agg.cfgMaxFmin = Math.min(agg.cfgMaxFmin, cfg.maxDepthFront);
        agg.cfgMaxFmax = Math.max(agg.cfgMaxFmax, cfg.maxDepthFront);
        agg.cfgMaxBmin = Math.min(agg.cfgBmin ?? Infinity, cfg.maxDepthBack);
        agg.cfgMaxBmax = Math.max(agg.cfgMaxBmax, cfg.maxDepthBack);
        charMaxF = Math.max(charMaxF, cfg.maxDepthFront);
        charMinF = Math.min(charMinF, cfg.maxDepthFront);
        if (cfg.maxDepthFront === cfg.maxDepthBack) agg.equalFB++;
        else if (cfg.maxDepthFront > cfg.maxDepthBack) agg.frontGTback++;
        else agg.backGTfront++;
        if (cfg.maxDepthFront === 0 && cfg.maxDepthBack === 0) agg.zeroFB++;
        const base = `${layer.uniqueId}_${ci}`;
        const d0 = idx.byName.get(`${base}_depth_0`);
        if (!d0) { agg.configsNoDepth++; return; }
        const h0 = hash(`${base}_depth_0`);
        const h1 = hash(`${base}_depth_1`);
        if (h0 && h0 === h1) same++;
        agg.albedoPairs++;
        if (hash(`${base}_0`) === hash(`${base}_1`)) agg.albedoSame++;
        for (const side of [0, 1]) {
          const d = idx.byName.get(`${base}_depth_${side}`);
          const mask = idx.byName.get(`${base}_scaledUp_${side}`);
          if (!d) continue;
          nDepth++;
          agg.depthTex++;
          const p = atlas(d.atlasIndex);
          const mk = mask ? atlas(mask.atlasIndex) : null;
          let inSum = 0, inN = 0, zero = 0, sat = 0;
          for (let y = 0; y < d.h; y++)
            for (let x = 0; x < d.w; x++) {
              const px = ((d.y + y) * p.width + d.x + x) * 4;
              const r = p.data[px]!, g = p.data[px + 1]!, b = p.data[px + 2]!, a = p.data[px + 3]!;
              if (r !== g || g !== b) agg.nonGray++;
              if (a !== 255) agg.alphaNot255++;
              let inside = false;
              if (mk) {
                const mp = ((mask!.y + y) * mk.width + mask!.x + x) * 4;
                inside = mk.data[mp + 3]! > 8;
              }
              if (inside) {
                inN++; inSum += r;
                if (r === 0) zero++;
                if (r === 255) sat++;
                agg.min = Math.min(agg.min, r); agg.max = Math.max(agg.max, r);
              } else if (r !== 0) agg.outsideNonZero++;
            }
          agg.silPx += inN; agg.silZeroPx += zero; agg.silSatPx += sat;
          agg.meanSum += inSum; agg.meanN += inN;
        }
      });
  agg.identicalSides += same;
  perChar.push(`${c}: chars depthTex=${nDepth} front==back=${same} maxDepthFront ${charMinF.toFixed(3)}..${charMaxF.toFixed(3)}`);
  // boneWeight channel survey (first few cells)
  for (const e of idx.entries.filter((x) => x.name.includes('_boneWeight_')).slice(0, 4)) {
    const p = atlas(e.atlasIndex);
    bw.cells++;
    const px = ((e.y + 8) * p.width + e.x + 8) * 4;
    const r = p.data[px]!, g = p.data[px + 1]!, b = p.data[px + 2]!, a = p.data[px + 3]!;
    bw.uniq.add((r << 24) | (g << 16) | (b << 8) | a);
    bw.rMin = Math.min(bw.rMin, r); bw.rMax = Math.max(bw.rMax, r);
    bw.gMin = Math.min(bw.gMin, g); bw.gMax = Math.max(bw.gMax, g);
    bw.bMin = Math.min(bw.bMin, b); bw.bMax = Math.max(bw.bMax, b);
    bw.aMin = Math.min(bw.aMin, a); bw.aMax = Math.max(bw.aMax, a);
  }
}
console.log(perChar.join('\n'));
console.log(JSON.stringify({
  ...agg,
  silZeroPct: +((agg.silZeroPx / agg.silPx) * 100).toFixed(2),
  silSatPct: +((agg.silSatPx / agg.silPx) * 100).toFixed(2),
  mean: +(agg.meanSum / agg.meanN).toFixed(1),
  sameSidePct: +((agg.identicalSides / (agg.configs - agg.configsNoDepth)) * 100).toFixed(1),
  albedoSamePct: +((agg.albedoSame / agg.albedoPairs) * 100).toFixed(1),
  bw: { cells: bw.cells, distinctPixels: bw.uniq.size, r: [bw.rMin, bw.rMax], g: [bw.gMin, bw.gMax], b: [bw.bMin, bw.bMax], a: [bw.aMin, bw.aMax] },
}, null, 1));
