// Probe the depth-related JSON shape: rig/layer/configuration fields, and every
// maxDepthFront/maxDepthBack in the shipped character folder.
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const dirs = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

const ari = JSON.parse(readFileSync('Ari-character_ref/character.txt', 'utf8'));
const rig = ari.animationRigs[0];
const layer = rig.animationRigLayers[0];
console.log('layer name', layer.name, 'configs', layer.configurationList?.length);
const cfg = layer.configurationList?.[0];
console.log('config keys:', Object.keys(cfg ?? {}).join(','));
console.log('config sample:', JSON.stringify(cfg).slice(0, 1600));
console.log('bone keys:', Object.keys(rig.bones[0]).join(','));

const all: Array<{ c: string; layer: string; cfg: string; f: number; b: number; texF: number; texB: number }> = [];
for (const d of dirs) {
  const p = `${root}/${d}/character.txt`;
  if (!existsSync(p)) continue;
  let doc: any;
  try {
    doc = JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    continue;
  }
  for (const r of doc.animationRigs ?? [])
    for (const l of r.animationRigLayers ?? [])
      for (const c of l.configurationList ?? [])
        if (typeof c.maxDepthFront === 'number')
          all.push({
            c: d,
            layer: l.name,
            cfg: c.name,
            f: c.maxDepthFront,
            b: c.maxDepthBack,
            texF: (c.frontDepthTextureKeys ?? []).length,
            texB: (c.backDepthTextureKeys ?? []).length,
          });
}
const fs = all.map((a) => a.f);
const bs = all.map((a) => a.b);
console.log(`configs with maxDepth: ${all.length} across ${new Set(all.map((a) => a.c)).size} chars`);
console.log(`maxDepthFront min=${Math.min(...fs)} max=${Math.max(...fs)} distinct=${new Set(fs).size}`);
console.log(`maxDepthBack  min=${Math.min(...bs)} max=${Math.max(...bs)} distinct=${new Set(bs).size}`);
console.log(`front==back: ${all.filter((a) => a.f === a.b).length}/${all.length}`);
console.log(`both zero: ${all.filter((a) => a.f === 0 && a.b === 0).length}`);
console.log(`f>b: ${all.filter((a) => a.f > a.b).length}, b>f: ${all.filter((a) => a.b > a.f).length}`);
const perChar = new Map<string, number[]>();
for (const a of all) perChar.set(a.c, [...(perChar.get(a.c) ?? []), a.f]);
for (const [k, v] of perChar) console.log(k, 'n=' + v.length, 'front', Math.min(...v).toFixed(3), Math.max(...v).toFixed(3));
console.log('depth texture bytes referenced total', all.reduce((s, a) => s + a.texF + a.texB, 0));
for (const a of all.slice(0, 8)) console.log(a.c, a.layer, a.cfg, a.f, a.b);
