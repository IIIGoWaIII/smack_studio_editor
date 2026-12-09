// Deep-dive: layer-level animation dicts, bindRotationMatrices values, timeline types, hitbox census.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = readdirSync(ROOT).filter((d) => existsSync(join(ROOT, d, 'character.txt')));

const layerDictCensus: Record<string, number> = {};
const timelineTypes: Record<string, { n: number; effect: number }> = {};
const bindRotStats = { total: 0, identity: 0, nonIdentity: 0, min: Infinity, max: -Infinity };
const spriteKf = { chars: [] as string[], anims: 0, keys: 0 };
const hitboxCensus: Record<string, number> = {};
const staticSheets: string[] = [];
const bakedCounts: number[] = [];

function sum(dict: any): number {
  return (dict?.values?.length ?? 0);
}

for (const c of chars) {
  const doc = JSON.parse(readFileSync(join(ROOT, c, 'character.txt'), 'utf8'));
  let layerKeys = 0;
  for (const rig of doc.animationRigs ?? []) {
    for (const key of ['animationRigKeyframesDict', 'spriteKeyframesDict', 'bakedSpriteKeyframesDict', 'playerHitboxKeyframesDict', 'attackHitboxKeyframesDict', 'triggerHitboxKeyframesDict', 'grabLocatorKeyframesDict', 'actionKeyframesDict', 'stageObjectTransformKeyframesDict']) {
      const n = sum(rig[key] ?? (rig as any)[`${key}_values`]?.length ? rig[key] : null);
      layerDictCensus[`rigLevel.${key}`] = (layerDictCensus[`rigLevel.${key}`] ?? 0) + (rig[`${key}_values`]?.length ?? 0);
    }
    for (const layer of rig.animationRigLayers ?? []) {
      for (const key of ['animationRigKeyframesDict', 'spriteKeyframesDict', 'bakedSpriteKeyframesDict', 'playerHitboxKeyframesDict', 'attackHitboxKeyframesDict', 'triggerHitboxKeyframesDict', 'grabLocatorKeyframesDict', 'actionKeyframesDict', 'stageObjectTransformKeyframesDict']) {
        const n = layer[`${key}_values`]?.length ?? 0;
        if (n > 0) layerDictCensus[`layer.${key}`] = (layerDictCensus[`layer.${key}`] ?? 0) + n;
      }
      if (layer.spriteKeyframesDict_keys?.length) layerKeys++;
      if (layer.staticSpriteSheets?.length) staticSheets.push(`${c}:${layer.name}:${layer.staticSpriteSheets.length}`);
    }
    for (const cfg of (rig.animationRigLayers ?? []).flatMap((l: any) => l.configurationList ?? [])) {
      for (const m of cfg.bindRotationMatrices ?? []) {
        bindRotStats.total++;
        const { wPlane, xPlane, yPlane, zPlane } = m;
        const ident = wPlane === 1 && xPlane === 0 && yPlane === 0 && zPlane === 0;
        if (ident) bindRotStats.identity++; else bindRotStats.nonIdentity++;
        for (const v of [wPlane, xPlane, yPlane, zPlane]) { if (v < bindRotStats.min) bindRotStats.min = v; if (v > bindRotStats.max) bindRotStats.max = v; }
      }
    }
    for (const layer of rig.animationRigLayers ?? []) {
      for (const cfg of layer.configurationList ?? []) {
        for (const m of cfg.bindRotationMatrices ?? []) {
          bindRotStats.total++;
          const { wPlane, xPlane, yPlane, zPlane } = m;
          const ident = wPlane === 1 && xPlane === 0 && yPlane === 0 && zPlane === 0;
          if (ident) bindRotStats.identity++; else bindRotStats.nonIdentity++;
          for (const v of [wPlane, xPlane, yPlane, zPlane]) { if (v < bindRotStats.min) bindRotStats.min = v; if (v > bindRotStats.max) bindRotStats.max = v; }
        }
      }
    }
  }
  for (const anim of doc.animations ?? []) {
    bakedCounts.push(anim.bakedSpriteKeyframesDict_values?.length ?? 0);
    for (const tl of anim.animationTimelines ?? []) {
      const k = tl.timelineType;
      const e = timelineTypes[k] ?? { n: 0, effect: 0 };
      e.n++;
      if (tl.isEffectLayer) e.effect++;
      timelineTypes[k] = e;
    }
    const sn = anim.spriteKeyframesDict_values?.length ?? 0;
    if (sn) { spriteKf.chars.push(`${c}(${sn})`); spriteKf.anims++; spriteKf.keys += sn; }
    for (const h of ['playerHitbox', 'attackHitbox', 'triggerHitbox', 'grabLocator']) {
      const n = anim[`${h}KeyframesDict_values`]?.length ?? 0;
      if (n) hitboxCensus[h] = (hitboxCensus[h] ?? 0) + n;
    }
  }
  console.log(`${c}: layerSpriteKeyframeLayers=${layerKeys} bakedAnims=${bakedCounts.filter((n) => n > 0).length}`);
}

console.log('\nlayer-vs-rig dict census (non-zero):', JSON.stringify(layerDictCensus));
console.log('timelineTypes:', JSON.stringify(timelineTypes));
console.log('bindRotationMatrices:', JSON.stringify(bindRotStats));
console.log('spriteKeyframes anims:', spriteKf.anims, 'keys:', spriteKf.keys, 'chars:', spriteKf.chars.join(' '));
console.log('hitbox census:', JSON.stringify(hitboxCensus));
console.log('layers with staticSpriteSheets:', staticSheets.slice(0, 20).join(' | '));
console.log('baked counts: nonzero=', bakedCounts.filter((n) => n > 0).length, 'max=', Math.max(...bakedCounts), 'total=', bakedCounts.reduce((a, b) => a + b, 0));
