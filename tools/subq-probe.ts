// Throwaway analysis probe for the "not 1:1" investigation. One script, several modes:
//   npx tsx tools/subq-probe.ts nearest
//   npx tsx tools/subq-probe.ts canvas
//   npx tsx tools/subq-probe.ts content
//   npx tsx tools/subq-probe.ts rotation
//   npx tsx tools/subq-probe.ts maxdepth
//   npx tsx tools/subq-probe.ts pivots
//   npx tsx tools/subq-probe.ts depthcell <character> <layer> <config>
//   npx tsx tools/subq-probe.ts baked <character> <animName> <frame>
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import {
  parseTextureIndexBinary,
  toTopLeftOrigin,
  textureName,
  type TextureEntry,
  type TextureIndex,
} from '../packages/core/src/textureIndex';
import {
  computeSkeleton,
  conjQuat,
  mulQuat,
  normalizeQuat,
  toRenderQuat,
  transformToPose,
  type Quat,
} from '../packages/core/src/rig';
import { buildFrameDraw } from '../packages/core/src/scene';
import { compareLayerDrawOrder } from '../packages/core/src/depth';

const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const mode = process.argv[2] ?? 'nearest';

interface Doc {
  name: string;
  globalCanvasScale: number;
  globalCanvasOffsetX: number;
  globalCanvasOffsetY: number;
  globalCanvasOffsetZ: number;
  animationRigs: any[];
  animations: any[];
}
const docCache = new Map<string, Doc>();
function characters(): string[] {
  return readdirSync(ROOT).filter((d) => {
    try {
      readFileSync(join(ROOT, d, 'character.txt'));
      return true;
    } catch {
      return false;
    }
  });
}
function load(name: string): Doc {
  const cached = docCache.get(name);
  if (cached) return cached;
  const doc = JSON.parse(readFileSync(join(ROOT, name, 'character.txt'), 'utf8')) as Doc;
  doc.name = name;
  docCache.set(name, doc);
  return doc;
}

// ---------- quaternion helpers ----------
function quatFromMatrix(m: number[][]): Quat {
  const [m00, m01, m02] = [m[0]![0]!, m[0]![1]!, m[0]![2]!];
  const [m10, m11, m12] = [m[1]![0]!, m[1]![1]!, m[1]![2]!];
  const [m20, m21, m22] = [m[2]![0]!, m[2]![1]!, m[2]![2]!];
  const trace = m00 + m11 + m22;
  let q: Quat;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    q = { w: 0.25 * s, x: (m21 - m12) / s, y: (m02 - m20) / s, z: (m10 - m01) / s };
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = { w: (m21 - m12) / s, x: 0.25 * s, y: (m01 + m10) / s, z: (m02 + m20) / s };
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = { w: (m02 - m20) / s, x: (m01 + m10) / s, y: 0.25 * s, z: (m12 + m21) / s };
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = { w: (m10 - m01) / s, x: (m02 + m20) / s, y: (m12 + m21) / s, z: 0.25 * s };
  }
  return normalizeQuat(q);
}
/** bindRotationMatrices[0] is the bone's world bind rotation, stored column-major
 *  (xPlane/yPlane/zPlane/wPlane are the four columns). Convert to render axes. */
function configBindQuat(config: any): Quat | null {
  const b = config.bindRotationMatrices?.[0];
  if (!b) return null;
  const m = [
    [b.xPlane.x, b.yPlane.x, b.zPlane.x],
    [b.xPlane.y, b.yPlane.y, b.zPlane.y],
    [b.xPlane.z, b.yPlane.z, b.zPlane.z],
  ];
  return toRenderQuat(quatFromMatrix(m));
}
function quatAngle(a: Quat, b: Quat): number {
  const dot = Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w);
  return (2 * Math.acos(Math.min(1, dot)) * 180) / Math.PI;
}
function planeNormalAngle(a: Quat, b: Quat): number {
  // angle between the images of +Z (the card normal) under each rotation
  const v = (q: Quat): number[] => {
    const tx = 2 * q.y * 1;
    const ty = 2 * -q.x * 1;
    const tz = 2 * (q.x * 0 - q.y * 0);
    return [0 + q.w * tx + (q.y * tz - q.z * ty), 0 + q.w * ty + (q.z * tx - q.x * tz), 1 + q.w * tz + (q.x * ty - q.y * tx)];
  };
  const va = v(a);
  const vb = v(b);
  const dot = va[0]! * vb[0]! + va[1]! * vb[1]! + va[2]! * vb[2]!;
  return (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
}

// ---------- modes ----------
function nearest(): void {
  const worst: Array<{ margin: number; where: string }> = [];
  let nearestFrames = 0;
  let selectedFrames = 0;
  let distinctFrames = 0;
  let nearestNonZero = 0;
  let nearestNonZeroDistinct = 0;
  let selectedIsArgmin = 0;
  let selectedIsArgminDistinct = 0;
  let selectedTies = 0;
  let selectedDistinct = 0;
  let confidentNonZero = 0;
  let selectedFar = 0;
  let selectedFarDistinct = 0;
  let localIsArgmin = 0;
  let normalIsArgmin = 0;
  let maxDistinctConfigs = 0;
  const perChar: string[] = [];
  for (const name of characters()) {
    const doc = load(name);
    const rig = doc.animationRigs[0];
    if (!rig) continue;
    const layers = new Map<string, any>(rig.animationRigLayers.map((l: any) => [l.uniqueId, l]));
    let cNearest = 0;
    let cNonZero = 0;
    let cSel = 0;
    let cSelArgmin = 0;
    let cSelFar = 0;
    let cDistinct = 0;
    let cConfident = 0;
    for (const anim of doc.animations) {
      const values = anim.animationRigKeyframesDict_values ?? [];
      for (const value of values) {
        const content = value.contentList?.[0];
        if (!content?.boneTransformList) continue;
        const skel = computeSkeleton(rig, content.boneTransformList.map(transformToPose), { parentTip: false });
        for (const fd of content.layerFrameDatas ?? []) {
          const layer = layers.get(fd.layerUniqueId);
          if (!layer || layer.configurationList.length < 2) continue;
          const configs = layer.configurationList;
          const quats: Array<Quat | null> = configs.map((c: any) => {
            const q = configBindQuat(c);
            const bone = skel.get(c.boneIndices[0]);
            return q && bone ? q : null;
          });
          // distinct orientations within this layer
          let distinct = false;
          for (let i = 0; i < quats.length && !distinct; i++)
            for (let j = i + 1; j < quats.length; j++)
              if (quats[i] && quats[j] && quatAngle(quats[i]!, quats[j]!) > 5) distinct = true;
          if (distinct) cDistinct++;
          if (fd.layerConfigState === 'LAYERCONFIGSTATE_NearestConfig') {
            cNearest++;
            const angles = configs.map((c: any, i: number) => {
              const bone = skel.get(c.boneIndices[0]);
              return quats[i] && bone ? quatAngle(bone.worldQuat, quats[i]!) : 1e9;
            });
            let best = 0;
            for (let i = 1; i < angles.length; i++) if (angles[i]! < angles[best]!) best = i;
            if (best !== 0) {
              cNonZero++;
              nearestNonZero++;
              if (distinct) nearestNonZeroDistinct++;
            }
            if (best !== 0 && angles[0]! - angles[best]! > 5) cConfident++;
            if (best !== 0 && angles[0]! - angles[best]! > 5) confidentNonZero++;
            if (best !== 0 && angles[0]! - angles[best]! > 20)
              worst.push({
                margin: angles[0]! - angles[best]!,
                where: `${name} ${anim.name} f${anim.animationRigKeyframesDict_keys[values.indexOf(value)]} ${layer.name} cfg0 vs ${configs[best].uniqueId} (${configs[best].name}) a0=${angles[0]!.toFixed(0)} aBest=${angles[best]!.toFixed(0)}`,
              });
            nearestFrames++;
            if (distinct) distinctFrames++;
          } else if (fd.layerConfigState === 'LAYERCONFIGSTATE_SelectedConfig') {
            cSel++;
            selectedFrames++;
            const chosen = configs.findIndex((c: any) => c.uniqueId === fd.activeConfigUniqueId);
            if (chosen >= 0) {
              const angles = configs.map((c: any, i: number) => {
                const bone = skel.get(c.boneIndices[0]);
                return quats[i] && bone ? quatAngle(bone.worldQuat, quats[i]!) : 1e9;
              });
              const min = Math.min(...angles);
              if (angles[chosen]! <= min + 1e-3) {
                selectedIsArgmin++;
                cSelArgmin++;
                if (distinct) selectedIsArgminDistinct++;
                if (angles[chosen]! >= min - 1e-3 && angles.filter((a) => a <= min + 1e-3).length > 1) selectedTies++;
              }
              if (angles[chosen]! > min + 10) {
                selectedFar++;
                cSelFar++;
                worst.push({
                  margin: -(angles[chosen]! - min),
                  where: `SELECTED ${name} ${anim.name} ${layer.name} chose ${configs[chosen].uniqueId} (${configs[chosen].name}) a=${angles[chosen]!.toFixed(0)} min=${min.toFixed(0)}`,
                });
              }
              if (distinct) cSel++;
              if (distinct) selectedDistinct++;
            }
          }
        }
      }
    }
    perChar.push(
      `${name.padEnd(10)} nearest=${String(cNearest).padStart(5)} pickNonZero=${String(cNonZero).padStart(4)} pickNonZeroBy>5deg=${String(cConfident).padStart(4)} selected=${String(cSel).padStart(4)} selArgmin=${String(cSelArgmin).padStart(4)} selFar=${String(cSelFar).padStart(3)} distinctFrames=${cDistinct}`,
    );
  }
  console.log(perChar.join('\n'));
  console.log(
    `\nTOTAL nearest layer-frames ${nearestFrames}, argmin != 0 ${nearestNonZero} (${((100 * nearestNonZero) / nearestFrames).toFixed(1)}%), by >5deg margin ${confidentNonZero} (${((100 * confidentNonZero) / nearestFrames).toFixed(1)}%); ` +
      `nearest != 0 on layers with distinct orientations ${nearestNonZeroDistinct} of ${distinctFrames}`,
  );
  console.log(
    `TOTAL selected layer-frames ${selectedFrames}, chosen == argmin ${selectedIsArgmin} (${((100 * selectedIsArgmin) / selectedFrames).toFixed(1)}%), ` +
      `on layers with distinct orientations ${selectedIsArgminDistinct} of ${selectedDistinct}, ties ${selectedTies}, chosen >10deg from nearest ${selectedFar}`,
  );
  worst.sort((a, b) => b.margin - a.margin);
  console.log(`worst NearestConfig cases:\n  ${worst.slice(0, 12).map((w) => `${w.margin.toFixed(0).padStart(3)}deg ${w.where}`).join('\n  ')}`);
  void localIsArgmin;
  void normalIsArgmin;
  void maxDistinctConfigs;
}

function canvas(): void {
  let flaggedAnims = 0;
  let affectedAnims = 0;
  let effectiveKeys = 0;
  let maxOffsetUnits = 0;
  const lines: string[] = [];
  for (const name of characters()) {
    const doc = load(name);
    let charFlagged = 0;
    let charAffected = 0;
    let charKeys = 0;
    let charMax = 0;
    for (const anim of doc.animations) {
      const flagged = (anim.animationTimelines ?? []).some(
        (t: any) => t.overrideGlobalCanvasSettings && t.timelineType === 'AnimationRig',
      );
      const nonIdentity = (anim.animationRigKeyframesDict_values ?? []).filter(
        (v: any) => v.overrideCanvasScale !== 1 || v.overrideCanvasOffsetX || v.overrideCanvasOffsetY || v.overrideCanvasOffsetZ,
      );
      if (flagged) {
        charFlagged++;
        if (nonIdentity.length) {
          charAffected++;
          charKeys += nonIdentity.length;
          for (const v of nonIdentity) {
            const mag = Math.hypot(v.overrideCanvasOffsetX, v.overrideCanvasOffsetY, v.overrideCanvasOffsetZ);
            charMax = Math.max(charMax, mag);
          }
        }
      }
    }
    flaggedAnims += charFlagged;
    affectedAnims += charAffected;
    effectiveKeys += charKeys;
    maxOffsetUnits = Math.max(maxOffsetUnits, charMax);
    lines.push(
      `${name.padEnd(10)} flaggedRigTimelines=${String(charFlagged).padStart(3)} withNonIdentityKeys=${String(charAffected).padStart(3)} keys=${String(charKeys).padStart(3)} maxOffsetCanvasPx=${charMax.toFixed(0)} (=${(charMax * 0.1).toFixed(1)} rig units at 0.1/px)`,
    );
  }
  console.log(lines.join('\n'));
  console.log(
    `\nTOTAL flagged rig timelines ${flaggedAnims}, timelines with non-identity keys ${affectedAnims}, keys ${effectiveKeys}, max offset ${maxOffsetUnits.toFixed(0)} canvas px = ${(maxOffsetUnits * 0.1).toFixed(1)} rig units`,
  );
}

function content(): void {
  let valuesWithMany = 0;
  let entries = 0;
  let differingBones = 0;
  let differingLayers = 0;
  let maxBoneDiff = 0;
  let maxLayerDiff = 0;
  for (const name of characters()) {
    const doc = load(name);
    let many = 0;
    let maxLen = 0;
    for (const anim of doc.animations)
      for (const v of anim.animationRigKeyframesDict_values ?? []) {
        if ((v.contentList?.length ?? 0) > 1) {
          many++;
          maxLen = Math.max(maxLen, v.contentList.length);
          const first = v.contentList[0];
          for (const c of v.contentList.slice(1)) {
            entries++;
            if (c.boneTransformList?.length !== first.boneTransformList.length) differingBones++;
            else {
              for (let i = 0; i < c.boneTransformList.length; i++) {
                const a = c.boneTransformList[i];
                const b = first.boneTransformList[i];
                for (const k of ['x', 'y', 'z', 'rotation', 'tilt', 'spin', 'scaleX', 'scaleY', 'scaleZ', 'depthOffset']) {
                  const d = Math.abs((a[k] ?? 0) - (b[k] ?? 0));
                  if (d > maxBoneDiff) maxBoneDiff = d;
                  if (d > 0.01) differingBones++;
                }
              }
            }
            if (JSON.stringify(c.layerFrameDatas) !== JSON.stringify(first.layerFrameDatas)) differingLayers++;
          }
        }
      }
    if (many) console.log(`${name.padEnd(10)} keys with contentList>1: ${many}, max len ${maxLen}`);
    valuesWithMany += many;
  }
  console.log(
    `TOTAL keys with contentList>1: ${valuesWithMany}; extra entries ${entries}; bone-transform field diffs >0.01: ${differingBones} (max ${maxBoneDiff.toExponential(2)}); layerFrameData diffs: ${differingLayers}`,
  );
}

function rotation(): void {
  const states = new Map<string, number>();
  const modes = new Map<string, number>();
  for (const name of characters()) {
    const doc = load(name);
    for (const anim of doc.animations)
      for (const v of anim.animationRigKeyframesDict_values ?? [])
        for (const c of v.contentList ?? [])
          for (const fd of c.layerFrameDatas ?? []) {
            states.set(fd.layerConfigState, (states.get(fd.layerConfigState) ?? 0) + 1);
            modes.set(fd.layerRotationMode, (modes.get(fd.layerRotationMode) ?? 0) + 1);
          }
  }
  console.log('layerConfigState:', [...states.entries()].sort((a, b) => b[1] - a[1]));
  console.log('layerRotationMode:', [...modes.entries()].sort((a, b) => b[1] - a[1]));
  // Which layers use None, and in what config state?
  const noneLayers = new Map<string, number>();
  for (const name of characters()) {
    const doc = load(name);
    for (const anim of doc.animations)
      for (const v of anim.animationRigKeyframesDict_values ?? [])
        for (const c of v.contentList ?? [])
          for (const fd of c.layerFrameDatas ?? [])
            if (fd.layerRotationMode !== 'LAYERCONFIGROTATION_Full') {
              const key = `${name}/${fd.layerUniqueId}/${fd.layerRotationMode}/${fd.layerConfigState}`;
              noneLayers.set(key, (noneLayers.get(key) ?? 0) + 1);
            }
  }
  console.log('non-Full rotationMode by layer:');
  for (const [k, n] of [...noneLayers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${n.toString().padStart(4)} ${k}`);
}

function maxdepth(): void {
  const vals: number[] = [];
  let zeros = 0;
  let equal = 0;
  let configs = 0;
  const perChar: string[] = [];
  for (const name of characters()) {
    const doc = load(name);
    for (const rig of doc.animationRigs) {
      for (const layer of rig.animationRigLayers) {
        for (const c of layer.configurationList) {
          configs++;
          const f = c.maxDepthFront ?? 0;
          const b = c.maxDepthBack ?? 0;
          vals.push(Math.max(f, b));
          if (f === 0 && b === 0) zeros++;
          if (Math.abs(f - b) < 1e-6) equal++;
        }
      }
    }
    const m = Math.max(...vals);
    perChar.push(`${name.padEnd(10)} runningMax ${m.toFixed(2)}`);
  }
  vals.sort((a, b) => a - b);
  const q = (p: number): number => vals[Math.min(vals.length - 1, Math.floor(p * vals.length))]!;
  console.log(perChar.slice(-3).join('\n'));
  console.log(
    `TOTAL configs ${configs}, both-zero ${zeros}, front==back ${equal}; maxDepth percentiles p50 ${q(0.5).toFixed(2)} p90 ${q(0.9).toFixed(2)} p99 ${q(0.99).toFixed(2)} max ${vals[vals.length - 1]!.toFixed(2)} canvas px = ${(vals[vals.length - 1]! * (26 / 256)).toFixed(2)} rig units`,
  );
  // where are the big ones?
  const big: string[] = [];
  for (const name of characters()) {
    const doc = load(name);
    for (const rig of doc.animationRigs)
      for (const layer of rig.animationRigLayers)
        for (const c of layer.configurationList)
          if ((c.maxDepthFront ?? 0) > 20) big.push(`${name}/${layer.uniqueId}/${c.uniqueId}:${c.maxDepthFront.toFixed(1)}`);
  }
  console.log(`configs with maxDepthFront > 20 canvas px (${big.length}): ${big.slice(0, 12).join(', ')}${big.length > 12 ? ' ...' : ''}`);
}

function pivots(): void {
  let configs = 0;
  let differ = 0;
  let layersOneSide = 0;
  let layersBoth = 0;
  for (const name of characters()) {
    const doc = load(name);
    for (const rig of doc.animationRigs)
      for (const layer of rig.animationRigLayers) {
        let any = false;
        let both = false;
        for (const c of layer.configurationList) {
          configs++;
          const fx = c.boneCenterOfRotationFractionXs?.[0];
          const fy = c.boneCenterOfRotationFractionYs?.[0];
          const bx = c.backSideBoneCenterOfRotationFractionXs?.[0];
          const by = c.backSideBoneCenterOfRotationFractionYs?.[0];
          if (Math.abs((fx ?? 0) - (bx ?? 0)) > 1e-4 || Math.abs((fy ?? 0) - (by ?? 0)) > 1e-4) {
            differ++;
            any = true;
          }
          if (bx !== undefined) both = true;
        }
        if (any) layersOneSide++;
        if (both) layersBoth++;
      }
  }
  console.log(`configs ${configs}, back-side pivot differs in ${differ}, layers affected ${layersOneSide}, layers carrying back-side values ${layersBoth}`);
}

/** Compare the in-plane quaternion component (what we rotate the 2D quad by) with the
 *  screen-space angle of the bone's rotated X axis (what a projection would give). */
function projangle(): void {
  const diffs: number[] = [];
  const perLayer = new Map<string, { n: number; sum: number; max: number }>();
  let frames = 0;
  for (const name of characters()) {
    const doc = load(name);
    const rig = doc.animationRigs[0];
    if (!rig) continue;
    const bind = computeSkeleton(rig, rig.bindTransformList.map(transformToPose), { parentTip: false });
    const layers = new Map<string, any>(rig.animationRigLayers.map((l: any) => [l.uniqueId, l]));
    for (const anim of doc.animations)
      for (const value of anim.animationRigKeyframesDict_values ?? []) {
        const content = value.contentList?.[0];
        if (!content?.boneTransformList) continue;
        const skel = computeSkeleton(rig, content.boneTransformList.map(transformToPose), { parentTip: false });
        const done = new Set<string>();
        for (const fd of content.layerFrameDatas ?? []) {
          if (done.has(fd.layerUniqueId)) continue;
          done.add(fd.layerUniqueId);
          const layer = layers.get(fd.layerUniqueId);
          if (!layer) continue;
          const cfg = layer.configurationList[0];
          const bone = skel.get(cfg.boneIndices[0]);
          const bb = bind.get(cfg.boneIndices[0]);
          if (!bone || !bb) continue;
          const delta = normalizeQuat(mulQuat(bone.worldQuat, conjQuat(bb.worldQuat)));
          const a = (2 * Math.atan2(delta.z, delta.w) * 180) / Math.PI;
          const vx = 1 - 2 * (delta.y * delta.y + delta.z * delta.z);
          const vy = 2 * (delta.x * delta.y + delta.w * delta.z);
          const b = (Math.atan2(vy, vx) * 180) / Math.PI;
          let d = Math.abs(a - b) % 360;
          if (d > 180) d = 360 - d;
          diffs.push(d);
          frames++;
          const k = `${name}/${layer.name}`;
          const cur = perLayer.get(k) ?? { n: 0, sum: 0, max: 0 };
          cur.n++;
          cur.sum += d;
          cur.max = Math.max(cur.max, d);
          perLayer.set(k, cur);
        }
      }
  }
  diffs.sort((a, b) => a - b);
  const q = (p: number): number => diffs[Math.min(diffs.length - 1, Math.floor(p * diffs.length))]!;
  console.log(`layer-frames ${frames}; |in-plane quat angle - projected X angle| p50 ${q(0.5).toFixed(1)} p90 ${q(0.9).toFixed(1)} p99 ${q(0.99).toFixed(1)} max ${diffs[diffs.length - 1]!.toFixed(1)} deg`);
  console.log(`frames with diff > 5deg: ${diffs.filter((d) => d > 5).length} (${((100 * diffs.filter((d) => d > 5).length) / diffs.length).toFixed(1)}%), > 15deg: ${diffs.filter((d) => d > 15).length}`);
  const worst = [...perLayer.entries()].sort((a, b) => b[1].sum / b[1].n - a[1].sum / a[1].n);
  console.log('worst layers by mean diff:');
  for (const [k, v] of worst.slice(0, 12)) console.log(`  ${(v.sum / v.n).toFixed(1).padStart(6)} mean ${String(v.max.toFixed(0)).padStart(4)} max  ${k}`);
}

async function texindex(charName: string): Promise<void> {
  const idx = await indexOf(charName);
  const names = new Map<string, number>();
  for (const e of idx.entries) names.set(e.name, (names.get(e.name) ?? 0) + 1);
  const dups = [...names.entries()].filter(([, n]) => n > 1);
  console.log(`${charName}: entries ${idx.entries.length} unique names ${names.size} duplicates ${dups.length}`);
  if (dups.length) console.log(`  dup examples: ${dups.slice(0, 8).map(([n, c]) => `${n}x${c}`).join(' ')}`);
  const fam = (n: string): string => {
    if (/_scaledUp_[01]$/.test(n)) return 'scaledUp';
    if (/_depth_[01]$/.test(n)) return 'depth';
    if (/_boneWeight_[01]$/.test(n)) return 'boneWeight';
    if (/_[01]$/.test(n)) return 'albedo';
    if (/^Baked_Animation_/.test(n)) return 'baked';
    if (/^staticSprite/.test(n)) return 'staticSprite';
    return 'other';
  };
  const groups = new Map<string, TextureEntry[]>();
  for (const e of idx.entries) {
    const k = fam(e.name);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(e);
  }
  for (const [k, list] of groups) {
    const sizes = new Map<string, number>();
    for (const e of list) sizes.set(`${e.w}x${e.h}`, (sizes.get(`${e.w}x${e.h}`) ?? 0) + 1);
    const atlases = [...new Set(list.map((e) => e.atlasIndex))].sort();
    const tags = [...new Set(list.map((e) => e.tag))];
    console.log(
      `  ${k.padEnd(12)} n=${String(list.length).padStart(5)} atlas=${atlases.join('/')} tags=${tags.join('/')} sizes=${[...sizes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([s, n]) => `${s}x${n}`).join(' ')}`,
    );
  }
}

// ---------- pixel modes ----------
const atlasCache = new Map<string, Map<number, PNG>>();
function atlas(charName: string, i: number): PNG {
  let m = atlasCache.get(charName);
  if (!m) atlasCache.set(charName, (m = new Map()));
  let p = m.get(i);
  if (!p) {
    p = PNG.sync.read(readFileSync(join(ROOT, charName, `atlas${i}.png`)));
    m.set(i, p);
  }
  return p;
}
const indexCache = new Map<string, Promise<TextureIndex>>();
function indexOf(charName: string): Promise<TextureIndex> {
  let p = indexCache.get(charName);
  if (!p) {
    p = (async () => {
      const raw = await parseTextureIndexBinary(new Uint8Array(readFileSync(join(ROOT, charName, 'texturesDataBinary.txt'))));
      const heights = Array.from({ length: raw.numAtlases }, (_, i) => atlas(charName, i).height);
      return toTopLeftOrigin(raw, heights);
    })();
    indexCache.set(charName, p);
  }
  return p;
}
interface Cell {
  w: number;
  h: number;
  data: Uint8Array;
  entry: TextureEntry;
}
function cell(charName: string, entry: TextureEntry): Cell {
  const src = atlas(charName, entry.atlasIndex);
  const data = new Uint8Array(entry.w * entry.h * 4);
  for (let y = 0; y < entry.h; y++) {
    const s = ((entry.y + y) * src.width + entry.x) * 4;
    data.set(src.data.subarray(s, s + entry.w * 4), y * entry.w * 4);
  }
  return { w: entry.w, h: entry.h, data, entry };
}
function alphaBox(c: Cell, threshold = 8): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = c.w, y0 = c.h, x1 = -1, y1 = -1;
  for (let y = 0; y < c.h; y++)
    for (let x = 0; x < c.w; x++) {
      if (c.data[(y * c.w + x) * 4 + 3]! <= threshold) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  return x1 < x0 ? null : { x0, y0, x1, y1 };
}

async function depthcell(charName: string, layerId: string, config: number): Promise<void> {
  const idx = await indexOf(charName);
  const get = (kind: 'albedo' | 'scaledUp' | 'depth' | 'boneWeight', side: 0 | 1): Cell | null => {
    const e = idx.byName.get(textureName(layerId, config, kind, side));
    return e ? cell(charName, e) : null;
  };
  const alb = get('albedo', 0);
  const up = get('scaledUp', 0);
  const d0 = get('depth', 0);
  const d1 = get('depth', 1);
  console.log(`${charName} ${layerId} config ${config}`);
  for (const [label, c] of [
    ['albedo_0', alb],
    ['scaledUp_0', up],
    ['depth_0', d0],
    ['depth_1', d1],
  ] as Array<[string, Cell | null]>) {
    if (!c) {
      console.log(`  ${label}: missing`);
      continue;
    }
    const box = alphaBox(c);
    console.log(`  ${label}: ${c.w}x${c.h} cell=${c.entry.x},${c.entry.y} @a${c.entry.atlasIndex} alphaBBox=${box ? `${box.x0},${box.y0}..${box.x1},${box.y1} (${box.x1 - box.x0 + 1}x${box.y1 - box.y0 + 1})` : 'none'}`);
  }
  if (d0) {
    const vals = new Map<number, number>();
    let min = 255, max = 0, sum = 0, nz = 0;
    for (let i = 0; i < d0.w * d0.h; i++) {
      const v = d0.data[i * 4]!;
      vals.set(v, (vals.get(v) ?? 0) + 1);
      if (v < min) min = v;
      if (v > max) max = v;
      sum += v;
      if (v > 0) nz++;
    }
    console.log(`  depth_0: min ${min} max ${max} mean ${(sum / (d0.w * d0.h)).toFixed(1)} distinct ${vals.size} nonzero ${nz}/${d0.w * d0.h}`);
    const top = [...vals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    console.log(`  depth_0 top values: ${top.map(([v, n]) => `${v}x${n}`).join(' ')}`);
    const rowMean: number[] = [];
    for (let y = 0; y < d0.h; y++) {
      let s = 0;
      for (let x = 0; x < d0.w; x++) s += d0.data[(y * d0.w + x) * 4]!;
      rowMean.push(s / d0.w);
    }
    let rowJumps = 0;
    for (let y = 1; y < rowMean.length; y++) if (Math.abs(rowMean[y]! - rowMean[y - 1]!) > 4) rowJumps++;
    console.log(`  depth_0 row means every 16: ${rowMean.filter((_, i) => i % 16 === 0).map((v) => v.toFixed(1)).join(' ')}`);
    console.log(`  depth_0 rows with |mean jump| > 4: ${rowJumps} of ${d0.h - 1}`);
    // unique per row: banding would show as few distinct values per row
    const distinctPerRow: number[] = [];
    for (let y = 0; y < d0.h; y++) {
      const s = new Set<number>();
      for (let x = 0; x < d0.w; x++) s.add(d0.data[(y * d0.w + x) * 4]!);
      distinctPerRow.push(s.size);
    }
    console.log(`  depth_0 distinct values per row (every 16): ${distinctPerRow.filter((_, i) => i % 16 === 0).join(' ')}`);
  }
  if (d0 && d1) {
    let diff = 0, max = 0, same = 0;
    for (let i = 0; i < d0.w * d0.h; i++) {
      const a = d0.data[i * 4]!;
      const b = d1.data[i * 4]!;
      diff += Math.abs(a - b);
      max = Math.max(max, Math.abs(a - b));
      if (a === b) same++;
    }
    console.log(`  depth_0 vs depth_1: mean |d| ${(diff / (d0.w * d0.h)).toFixed(1)} max ${max} identical ${((100 * same) / (d0.w * d0.h)).toFixed(1)}%`);
  }
}

async function baked(charName: string, animName: string, frame: number): Promise<void> {
  const doc = load(charName);
  const idx = await indexOf(charName);
  const anim = doc.animations.find((a) => a.name === animName);
  if (!anim) throw new Error(`no animation ${animName}`);
  if (process.env.CONTENT) {
    const keys: number[] = anim.animationRigKeyframesDict_keys;
    let ki = keys.indexOf(frame);
    if (ki < 0) for (let i = 0; i < keys.length; i++) if (keys[i]! <= frame) ki = i;
    const list = anim.animationRigKeyframesDict_values[ki].contentList;
    const n = Number(process.env.CONTENT);
    list.unshift(list.splice(Math.min(n, list.length - 1), 1)[0]);
    console.log(`  CONTENT experiment: using contentList entry ${n} as entry 0 (of ${list.length})`);
  }
  if (process.env.NEAREST === '1' || process.env.FORCE0 === '1') {
    // Experiment: resolve NearestConfig the way the SelectedConfig labels say the game does
    // (nearest bind orientation), by rewriting the content this frame samples.
    const rig = doc.animationRigs[0];
    const layers = new Map<string, any>(rig.animationRigLayers.map((l: any) => [l.uniqueId, l]));
    const keys: number[] = anim.animationRigKeyframesDict_keys;
    let ki = keys.indexOf(frame);
    if (ki < 0) for (let i = 0; i < keys.length; i++) if (keys[i]! <= frame) ki = i;
    const content = anim.animationRigKeyframesDict_values[ki].contentList[0];
    if (process.env.FORCE0 === '1') {
      let forced = 0;
      for (const fd of content.layerFrameDatas) {
        const layer = layers.get(fd.layerUniqueId);
        if (!layer || layer.configurationList.length < 2) continue;
        if (fd.layerConfigState === 'LAYERCONFIGSTATE_SelectedConfig') {
          fd.activeConfigUniqueId = layer.configurationList[0].uniqueId;
          forced++;
        }
      }
      console.log(`  FORCE0 experiment: ${forced} SelectedConfig layer(s) forced to config 0`);
    }
    const skel = computeSkeleton(rig, content.boneTransformList.map(transformToPose), { parentTip: false });
    let changed = 0;
    for (const fd of content.layerFrameDatas) {
      if (process.env.NEAREST !== '1') break;
      if (fd.layerConfigState !== 'LAYERCONFIGSTATE_NearestConfig') continue;
      const layer = layers.get(fd.layerUniqueId);
      if (!layer || layer.configurationList.length < 2) continue;
      let best = 0;
      let bestAngle = Infinity;
      layer.configurationList.forEach((c: any, i: number) => {
        const q = configBindQuat(c);
        const bone = skel.get(c.boneIndices[0]);
        if (!q || !bone) return;
        const ang = quatAngle(bone.worldQuat, q);
        if (ang < bestAngle) {
          bestAngle = ang;
          best = i;
        }
      });
      if (best !== 0) {
        const angles = layer.configurationList.map((c: any) => {
          const q = configBindQuat(c);
          const bone = skel.get(c.boneIndices[0]);
          return q && bone ? quatAngle(bone.worldQuat, q).toFixed(0) : '-';
        });
        console.log(`    switch ${layer.name}: best ${best} angles [${angles.join(',')}]`);
        fd.layerConfigState = 'LAYERCONFIGSTATE_SelectedConfig';
        fd.activeConfigUniqueId = layer.configurationList[best].uniqueId;
        changed++;
      }
    }
    console.log(`  NEAREST experiment: ${changed} layer(s) switched from config 0`);
  }
  const at = anim.bakedSpriteKeyframesDict_keys.indexOf(frame);
  if (at < 0) throw new Error(`frame ${frame} not baked (keys ${anim.bakedSpriteKeyframesDict_keys[0]}..${anim.bakedSpriteKeyframesDict_keys.at(-1)})`);
  const bv = anim.bakedSpriteKeyframesDict_values[at];
  const be = idx.byName.get(bv.uniqueId);
  console.log(`baked ${bv.uniqueId} storedXY=(${bv.x},${bv.y}) entry=${be ? `${be.x},${be.y} ${be.w}x${be.h} @a${be.atlasIndex}` : 'MISSING'}`);
  if (!be) return;
  const bc = cell(charName, be);
  const bb = alphaBox(bc);
  console.log(`  baked opaque bbox in cell: ${bb ? `${bb.x0},${bb.y0}..${bb.x1},${bb.y1} (${bb.x1 - bb.x0 + 1}x${bb.y1 - bb.y0 + 1})` : 'none'}`);

  const project = doc as any;
  const draw = buildFrameDraw(project, idx, anim, frame, {
    canvasSize: 26,
    side: 0,
    kind: 'albedo',
    measure: (atlasIndex: number, rect: TextureEntry) => {
      const c = cell(charName, { ...rect, atlasIndex });
      const b = alphaBox(c);
      return b ? { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 } : null;
    },
  });
  if (!draw) {
    console.log('  our draw: null');
    return;
  }
  // Rasterise our composite at 1 px per art px in a 384x384 scratch canvas. Coordinates are the
  // 256-cell px space (top-left origin) shifted by OFF.
  const W = 384;
  const H = 384;
  const OFF = 64;
  const mask = new Uint8Array(W * H);
  const col = new Uint8Array(W * H * 3);
  const u = 26 / 256;
  if (process.env.ANGLE === 'projected' || process.env.ANGLE === 'projy') {
    // A/B test: rotate the quad by the projected screen-space angle of the bone's X (or Y)
    // axis instead of the in-plane quaternion component.
    const rig = doc.animationRigs[0];
    const bindSkel = computeSkeleton(rig, rig.bindTransformList.map(transformToPose), { parentTip: false });
    const keys: number[] = anim.animationRigKeyframesDict_keys;
    let ki = keys.indexOf(frame);
    if (ki < 0) for (let i = 0; i < keys.length; i++) if (keys[i]! <= frame) ki = i;
    const content = anim.animationRigKeyframesDict_values[ki].contentList[0];
    const skel = computeSkeleton(rig, content.boneTransformList.map(transformToPose), { parentTip: false });
    let changed = 0;
    for (const s of draw.sprites) {
      const layer = rig.animationRigLayers.find((l: any) => l.uniqueId === s.layerId);
      const cfg = layer?.configurationList[s.configIndex];
      if (!cfg) continue;
      const bone = skel.get(cfg.boneIndices[0]);
      const bb = bindSkel.get(cfg.boneIndices[0]);
      if (!bone || !bb) continue;
      const delta = normalizeQuat(mulQuat(bone.worldQuat, conjQuat(bb.worldQuat)));
      const src = process.env.ANGLE === 'projy' ? [0, 1, 0] : [1, 0, 0];
      const tx = 2 * (delta.y * src[2]! - delta.z * src[1]!);
      const ty = 2 * (delta.z * src[0]! - delta.x * src[2]!);
      const tz = 2 * (delta.x * src[1]! - delta.y * src[0]!);
      const vx = src[0]! + delta.w * tx + (delta.y * tz - delta.z * ty);
      const vy = src[1]! + delta.w * ty + (delta.z * tx - delta.x * tz);
      const angle = (Math.atan2(vy, vx) * 180) / Math.PI - (process.env.ANGLE === 'projy' ? 90 : 0);
      const rad = (angle * Math.PI) / 180 / 2;
      s.quat = { x: 0, y: 0, z: Math.sin(rad), w: Math.cos(rad) };
      changed++;
    }
    console.log(`  ANGLE experiment (${process.env.ANGLE}): ${changed} sprite rotations replaced`);
  }
  const orderMode = process.env.ORDER ?? 'reversed';
  const ordered = [...draw.sprites];
  if (orderMode === 'authored') ordered.sort((a, b) => a.order - b.order);
  else if (orderMode === 'depth') ordered.sort((a, b) => compareLayerDrawOrder(a, b) || b.order - a.order);
  else if (orderMode === 'depthneg') ordered.sort((a, b) => compareLayerDrawOrder(b, a) || b.order - a.order);
  const owner = new Int16Array(W * H).fill(-1);
  for (let oi = 0; oi < ordered.length; oi++) {
    const s = ordered[oi]!;
    const tex = idx.byName.get(s.texture.name);
    if (!tex) continue;
    const c = cell(charName, tex);
    const cx = s.centerX / u + 128 + OFF;
    const cy = 128 - s.centerY / u + OFF;
    const wPx = s.width / u;
    const hPx = s.height / u;
    // The pose quat is a rig-space (y up) rotation; in px space (y down) it is its mirror,
    // so the inverse map to quad-local uses +theta.
    const theta = 2 * Math.atan2(s.quat.z, s.quat.w);
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const reach = Math.ceil(Math.hypot(wPx, hPx) / 2) + 2;
    for (let py = Math.floor(cy - reach); py <= Math.ceil(cy + reach); py++) {
      if (py < 0 || py >= H) continue;
      for (let px = Math.floor(cx - reach); px <= Math.ceil(cx + reach); px++) {
        if (px < 0 || px >= W) continue;
        const dx = px + 0.5 - cx;
        const dy = py + 0.5 - cy;
        const lx = cos * dx - sin * dy;
        const ly = sin * dx + cos * dy;
        const uu = (lx / wPx + 0.5) * 256;
        const vv = (ly / hPx + 0.5) * 256;
        if (uu < 0 || vv < 0 || uu >= 256 || vv >= 256) continue;
        const ix = Math.min(c.w - 1, Math.floor(uu * (c.w / 256)));
        const iy = Math.min(c.h - 1, Math.floor(vv * (c.h / 256)));
        const si = (iy * c.w + ix) * 4;
        if (c.data[si + 3]! < 128) continue;
        mask[py * W + px] = 1;
        owner[py * W + px] = oi;
        col[(py * W + px) * 3] = c.data[si]!;
        col[(py * W + px) * 3 + 1] = c.data[si + 1]!;
        col[(py * W + px) * 3 + 2] = c.data[si + 2]!;
      }
    }
  }
  let ox0 = W, oy0 = H, ox1 = -1, oy1 = -1;
  const ourPts: number[] = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (mask[y * W + x]) {
        ourPts.push(y * W + x);
        if (x < ox0) ox0 = x;
        if (x > ox1) ox1 = x;
        if (y < oy0) oy0 = y;
        if (y > oy1) oy1 = y;
      }
  console.log(
    `  ours rasterised: ${ox1 - ox0 + 1}x${oy1 - oy0 + 1} at cell px ${ox0 - OFF},${oy0 - OFF}..${ox1 - OFF},${oy1 - OFF} (${ourPts.length} px)`,
  );
  if (!bb) return;
  // Baked mask at base position OFF,OFF (cell px 0,0), then searched.
  const bm = new Uint8Array(W * H);
  const bw = bb.x1 - bb.x0 + 1;
  const bh = bb.y1 - bb.y0 + 1;
  const bakedAt = (x: number, y: number): number[] => {
    bm.fill(0);
    const pts: number[] = [];
    for (let yy = 0; yy < bh; yy++)
      for (let xx = 0; xx < bw; xx++) {
        const bx = x + xx;
        const by = y + yy;
        if (bx < 0 || by < 0 || bx >= W || by >= H) continue;
        const a = bc.data[((bb.y0 + yy) * bc.w + bb.x0 + xx) * 4 + 3]!;
        if (a > 127) {
          bm[by * W + bx] = 1;
          pts.push(by * W + bx);
        }
      }
    return pts;
  };
  const score = (dx: number, dy: number): { both: number; iou: number } => {
    // overlap of our points with the baked mask shifted by (dx,dy)
    let both = 0;
    for (const p of ourPts) {
      const x = (p % W) - dx;
      const y = Math.floor(p / W) - dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      if (bm[y * W + x]) both++;
    }
    const iou = both / Math.max(1, ourPts.length + bakedCount - both);
    return { both, iou };
  };
  let bakedCount = 0;
  {
    bm.fill(0);
    for (let yy = 0; yy < bh; yy++)
      for (let xx = 0; xx < bw; xx++) {
        const a = bc.data[((bb.y0 + yy) * bc.w + bb.x0 + xx) * 4 + 3]!;
        if (a > 127) {
          bm[(yy + OFF) * W + xx + OFF] = 1;
          bakedCount++;
        }
      }
  }
  // centroid of the baked mask at base position
  let bcx = 0, bcy = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (bm[y * W + x]) {
        bcx += x;
        bcy += y;
      }
  bcx /= bakedCount;
  bcy /= bakedCount;
  let ocx = 0, ocy = 0;
  for (const p of ourPts) {
    ocx += p % W;
    ocy += Math.floor(p / W);
  }
  ocx /= ourPts.length;
  ocy /= ourPts.length;
  const guess = { dx: Math.round(ocx - bcx), dy: Math.round(ocy - bcy) };
  let best = { dx: 0, dy: 0, iou: -1, both: 0 };
  for (let dy = guess.dy - 12; dy <= guess.dy + 12; dy++)
    for (let dx = guess.dx - 12; dx <= guess.dx + 12; dx++) {
      const s = score(dx, dy);
      if (s.iou > best.iou) best = { dx, dy, iou: s.iou, both: s.both };
    }
  // baked base top-left is (OFF,OFF); best shifts it by (best.dx,best.dy)
  const bestX = best.dx;
  const bestY = best.dy;
  console.log(
    `  best baked placement: top-left cell px ${bestX},${bestY} IoU ${(100 * best.iou).toFixed(1)}% both ${best.both} oursOnly ${ourPts.length - best.both} bakedOnly ${bakedCount - best.both} (baked ${bw}x${bh}, ours ${ox1 - ox0 + 1}x${oy1 - oy0 + 1})`,
  );
  // Colour agreement at the best placement: interior pixels are where a wrong config
  // (front face vs back of head) shows up while the silhouette stays identical.
  {
    const bcol = new Uint8Array(W * H * 3);
    for (let yy = 0; yy < bh; yy++)
      for (let xx = 0; xx < bw; xx++) {
        const si = ((bb.y0 + yy) * bc.w + bb.x0 + xx) * 4;
        if (bc.data[si + 3]! <= 127) continue;
        const dx = xx + OFF + best.dx;
        const dy = yy + OFF + best.dy;
        if (dx < 0 || dy < 0 || dx >= W || dy >= H) continue;
        bcol[(dy * W + dx) * 3] = bc.data[si]!;
        bcol[(dy * W + dx) * 3 + 1] = bc.data[si + 1]!;
        bcol[(dy * W + dx) * 3 + 2] = bc.data[si + 2]!;
      }
    let n = 0;
    let sum = 0;
    let big = 0;
    let ni = 0;
    let sumi = 0;
    let bigi = 0;
    let darkBaked = 0;
    let darkOurs = 0;
    const signed = [0, 0, 0];
    const oursMean = [0, 0, 0];
    const bakedMean = [0, 0, 0];
    const samples: string[] = [];
    const ownN = new Array(ordered.length).fill(0);
    const ownBig = new Array(ordered.length).fill(0);
    const ownSum = new Array(ordered.length).fill(0);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const bx = x - best.dx;
        const by = y - best.dy;
        if (!mask[i] || bx < 0 || by < 0 || bx >= W || by >= H) continue;
        if (!bm[by * W + bx]) continue;
        const d =
          Math.abs(col[i * 3]! - bcol[i * 3]!) +
          Math.abs(col[i * 3 + 1]! - bcol[i * 3 + 1]!) +
          Math.abs(col[i * 3 + 2]! - bcol[i * 3 + 2]!);
        n++;
        sum += d;
        if (d > 90) big++;
        const lumB = (bcol[i * 3]! + bcol[i * 3 + 1]! + bcol[i * 3 + 2]!) / 3;
        const lumO = (col[i * 3]! + col[i * 3 + 1]! + col[i * 3 + 2]!) / 3;
        if (lumB < 50) darkBaked++;
        if (lumO < 50) darkOurs++;
        const interior =
          mask[i - 1] && mask[i + 1] && mask[i - W] && mask[i + W] &&
          bm[by * W + bx - 1] && bm[by * W + bx + 1] && bm[(by - 1) * W + bx] && bm[(by + 1) * W + bx];
        if (interior) {
          ni++;
          sumi += d;
          if (d > 90) bigi++;
        }
        const o = owner[i]!;
        if (o >= 0) {
          ownN[o]++;
          ownSum[o] += d;
          if (d > 90) ownBig[o]++;
        }
        for (let c = 0; c < 3; c++) {
          signed[c]! += col[i * 3 + c]! - bcol[i * 3 + c]!;
          oursMean[c]! += col[i * 3 + c]!;
          bakedMean[c]! += bcol[i * 3 + c]!;
        }
        if (samples.length < 8 && n % 97 === 0)
          samples.push(`(${col[i * 3]},${col[i * 3 + 1]},${col[i * 3 + 2]}) vs (${bcol[i * 3]},${bcol[i * 3 + 1]},${bcol[i * 3 + 2]})`);
      }
    console.log(
      `  colour on ${n} overlapping px: mean |dRGB| ${(sum / Math.max(1, n) / 3).toFixed(1)} of 255, ${((100 * big) / Math.max(1, n)).toFixed(1)}% differ >30 per channel`,
    );
    console.log(
      `  signed mean dRGB [${signed.map((v) => (v / Math.max(1, n)).toFixed(0)).join(', ')}]  ours mean [${oursMean.map((v) => (v / Math.max(1, n)).toFixed(0)).join(', ')}]  baked mean [${bakedMean.map((v) => (v / Math.max(1, n)).toFixed(0)).join(', ')}]`,
    );
    console.log(
      `  interior (1px eroded) ${ni} px: mean |dRGB| ${(sumi / Math.max(1, ni) / 3).toFixed(1)}, ${((100 * bigi) / Math.max(1, ni)).toFixed(1)}% differ >30; dark pixels baked ${((100 * darkBaked) / Math.max(1, n)).toFixed(1)}% ours ${((100 * darkOurs) / Math.max(1, n)).toFixed(1)}%`,
    );
    console.log(`  samples ours vs baked: ${samples.join(' ')}`);
    console.log(`  per drawn layer (only its visible pixels):`);
    for (let o = 0; o < ordered.length; o++) {
      const s = ordered[o]!;
      if (!ownN[o]) continue;
      console.log(
        `    ${s.layerName.padEnd(8)} cfg${String(s.configIndex).padEnd(2)} visible ${String(ownN[o]).padStart(4)} px  mean |dRGB| ${(ownSum[o] / ownN[o] / 3).toFixed(0).padStart(3)}  ${((100 * ownBig[o]) / ownN[o]).toFixed(0).padStart(3)}% >30`,
      );
    }
  }
  console.log(
    `  stored xy (${bv.x},${bv.y}) vs best baked top-left (${bestX},${bestY}) -> implied origin (${bestX - bv.x},${bestY - bv.y})`,
  );
  for (const [label, x, y] of [
    ['canvasTL yDown', bv.x, bv.y],
    ['center yUp', 128 + bv.x, 128 - bv.y - bh],
    ['center yDown', 128 + bv.x, 128 + bv.y],
    ['canvasTL yUp', bv.x, 256 - bv.y - bh],
  ] as Array<[string, number, number]>) {
    const s = score(x, y);
    console.log(`    ${label.padEnd(14)} baked at ${x},${y} IoU ${(100 * s.iou).toFixed(1)}%`);
  }
  console.log(`  our layers:`);
  for (const s of draw.sprites) {
    console.log(
      `    ${s.layerName.padEnd(8)} cfg${String(s.configIndex).padEnd(2)} tex ${s.texture.name.padEnd(22)} centre ${(s.centerX / u + 128).toFixed(1)},${(128 - s.centerY / u).toFixed(1)}`,
    );
  }
  // Where the mismatch lives: distance of mismatched pixels from the other mask, and rows.
  {
    bm.fill(0);
    for (let yy = 0; yy < bh; yy++)
      for (let xx = 0; xx < bw; xx++) {
        const a = bc.data[((bb.y0 + yy) * bc.w + bb.x0 + xx) * 4 + 3]!;
        if (a > 127) bm[(yy + OFF) * W + xx + OFF] = 1;
      }
    const shifted = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const bxp = x - best.dx;
        const byp = y - best.dy;
        if (bxp < 0 || byp < 0 || bxp >= W || byp >= H) continue;
        if (bm[byp * W + bxp]) shifted[y * W + x] = 1;
      }
    const near = (m: Uint8Array, x: number, y: number, r: number): boolean => {
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          if (m[ny * W + nx]) return true;
        }
      return false;
    };
    const hist = (m: Uint8Array, other: Uint8Array): number[] => {
      const h = [0, 0, 0, 0, 0];
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          if (!m[y * W + x] || other[y * W + x]) continue;
          let r = 0;
          while (r < 4 && !near(other, x, y, r)) r++;
          h[r]!++;
        }
      return h;
    };
    console.log(`  mismatch distance (1..4 px, 4=far): oursOnly ${hist(mask, shifted).join('/')}  bakedOnly ${hist(shifted, mask).join('/')}`);
    const band = 8;
    const rows: string[] = [];
    for (let by = 0; by * band < H; by++) {
      let oo = 0, bo = 0, bb = 0;
      for (let y = by * band; y < Math.min(H, (by + 1) * band); y++)
        for (let x = 0; x < W; x++) {
          const o = mask[y * W + x];
          const b = shifted[y * W + x];
          if (o && b) bb++;
          else if (o) oo++;
          else if (b) bo++;
        }
      if (oo + bo + bb) rows.push(`row${String(by * band - OFF).padStart(4)}+${band}: both ${bb} oursOnly ${oo} bakedOnly ${bo}`);
    }
    console.log(`  ${rows.join('\n  ')}`);
  }
}

switch (mode) {
  case 'nearest':
    nearest();
    break;
  case 'canvas':
    canvas();
    break;
  case 'content':
    content();
    break;
  case 'rotation':
    rotation();
    break;
  case 'maxdepth':
    maxdepth();
    break;
  case 'pivots':
    pivots();
    break;
  case 'projangle':
    projangle();
    break;
  case 'texindex':
    await texindex(process.argv[3] ?? 'Ari');
    break;
  case 'depthcell':
    await depthcell(process.argv[3]!, process.argv[4]!, Number(process.argv[5] ?? 0));
    break;
  case 'baked':
    await baked(process.argv[3]!, process.argv[4]!, Number(process.argv[5] ?? 0));
    break;
  default:
    throw new Error(`unknown mode ${mode}`);
}
