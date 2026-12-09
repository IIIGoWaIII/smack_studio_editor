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
  let nearestFrames = 0;
  let selectedFrames = 0;
  let distinctFrames = 0;
  let nearestNonZero = 0;
  let nearestNonZeroDistinct = 0;
  let selectedIsArgmin = 0;
  let selectedIsArgminDistinct = 0;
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
              }
              if (angles[chosen]! > min + 10) {
                selectedFar++;
                cSelFar++;
              }
              if (distinct) cSel++;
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
      `chosen >10deg from nearest ${selectedFar}`,
  );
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
  const u = 26 / 256;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of draw.sprites) {
    const rad = 2 * Math.atan2(s.quat.z, s.quat.w);
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const rx = (s.width / 2) * cos + (s.height / 2) * sin;
    const ry = (s.width / 2) * sin + (s.height / 2) * cos;
    minX = Math.min(minX, s.centerX - rx);
    maxX = Math.max(maxX, s.centerX + rx);
    minY = Math.min(minY, s.centerY - ry);
    maxY = Math.max(maxY, s.centerY + ry);
  }
  const our = { x0: minX / u + 128, x1: maxX / u + 128, y0: 128 - maxY / u, y1: 128 - minY / u };
  console.log(
    `  our composite in 256-cell px (top-left origin): ${our.x0.toFixed(1)},${our.y0.toFixed(1)}..${our.x1.toFixed(1)},${our.y1.toFixed(1)} (${(our.x1 - our.x0).toFixed(1)}x${(our.y1 - our.y0).toFixed(1)})`,
  );
  if (bb) {
    const bw = bb.x1 - bb.x0 + 1;
    const bh = bb.y1 - bb.y0 + 1;
    const hypotheses: Array<[string, number, number]> = [
      ['origin=canvasTL yDown', bv.x + bb.x0, bv.y + bb.y0],
      ['origin=center yUp', 128 + bv.x + bb.x0, 128 - bv.y - bb.y1 - 1],
      ['origin=center yDown', 128 + bv.x + bb.x0, 128 + bv.y + bb.y0],
      ['origin=canvasTL yUp', bv.x + bb.x0, 256 - bv.y - bb.y1 - 1],
    ];
    for (const [label, x, y] of hypotheses) {
      console.log(
        `    ${label.padEnd(22)} baked at ${x},${y}  delta to ours dx=${(x - our.x0).toFixed(1)} dy=${(y - our.y0).toFixed(1)} size ${bw}x${bh} vs ${(our.x1 - our.x0).toFixed(1)}x${(our.y1 - our.y0).toFixed(1)}`,
      );
    }
  }
  for (const s of draw.sprites) {
    const rad = 2 * Math.atan2(s.quat.z, s.quat.w);
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const rx = (s.width / 2) * cos + (s.height / 2) * sin;
    const ry = (s.width / 2) * sin + (s.height / 2) * cos;
    console.log(
      `    ${s.layerName.padEnd(8)} cfg${String(s.configIndex).padEnd(2)} tex ${s.texture.name.padEnd(22)} centre ${(s.centerX / u + 128).toFixed(1)},${(128 - s.centerY / u).toFixed(1)} bbox ${((s.centerX - rx) / u + 128).toFixed(1)},${(128 - (s.centerY + ry) / u).toFixed(1)}..${((s.centerX + rx) / u + 128).toFixed(1)},${(128 - (s.centerY - ry) / u).toFixed(1)}`,
    );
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
  case 'depthcell':
    await depthcell(process.argv[3]!, process.argv[4]!, Number(process.argv[5] ?? 0));
    break;
  case 'baked':
    await baked(process.argv[3]!, process.argv[4]!, Number(process.argv[5] ?? 0));
    break;
  default:
    throw new Error(`unknown mode ${mode}`);
}
