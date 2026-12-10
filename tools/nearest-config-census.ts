// NearestConfig census: does "nearest authored bind orientation" explain the configs the author
// selected explicitly? Reports agreement on the frames that actually discriminate (layers whose
// configs differ by more than 5 degrees), for six candidate metrics.
// Run: npx tsx tools/nearest-config-census.ts
import { readFileSync, readdirSync } from 'node:fs';
import { computeSkeleton, normalizeQuat, quatAngleDeg, rotate, toRenderQuat, transformToPose } from '../packages/core/src/rig';
import type { CharacterProject, LayerConfig } from '../packages/core/src/format';
import type { Quat } from '../packages/core/src/rig';

const base = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

function quatFromMatrix(m: number[][]): Quat {
  const m00 = m[0]![0]!, m01 = m[0]![1]!, m02 = m[0]![2]!;
  const m10 = m[1]![0]!, m11 = m[1]![1]!, m12 = m[1]![2]!;
  const m20 = m[2]![0]!, m21 = m[2]![1]!, m22 = m[2]![2]!;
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

function cfgQuat(cfg: LayerConfig, convert: boolean): Quat | null {
  const b = cfg.bindRotationMatrices?.[0];
  if (!b) return null;
  const m = [
    [b.xPlane.x, b.yPlane.x, b.zPlane.x],
    [b.xPlane.y, b.yPlane.y, b.zPlane.y],
    [b.xPlane.z, b.yPlane.z, b.zPlane.z],
  ];
  const q = quatFromMatrix(m);
  return convert ? toRenderQuat(q) : q;
}

const norm = (v: { x: number; y: number; z: number }) => Math.hypot(v.x, v.y, v.z) || 1;
function angleBetween(a: Quat, b: Quat): number {
  const va = rotate(a, { x: 0, y: 0, z: 1 });
  const vb = rotate(b, { x: 0, y: 0, z: 1 });
  const dot = (va.x * vb.x + va.y * vb.y + va.z * vb.z) / (norm(va) * norm(vb));
  return (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
}
function azimuth(q: Quat): number {
  const v = rotate(q, { x: 1, y: 0, z: 0 });
  return (Math.atan2(v.y, v.x) * 180) / Math.PI;
}
const azDist = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

const metrics = ['q-conv', 'q-raw', 'normal-conv', 'normal-raw', 'az-conv', 'az-raw'] as const;
const agreed: Record<string, number> = {};
const total: Record<string, number> = {};
for (const m of metrics) {
  agreed[m] = 0;
  total[m] = 0;
}
let distinctFrames = 0;

for (const name of readdirSync(base)) {
  let d: CharacterProject;
  try {
    d = JSON.parse(readFileSync(`${base}/${name}/character.txt`, 'utf8')) as CharacterProject;
  } catch {
    continue;
  }
  for (const rig of d.animationRigs ?? []) {
    const layers = new Map(rig.animationRigLayers.map((l) => [l.uniqueId, l]));
    for (const anim of d.animations ?? []) {
      for (const value of anim.animationRigKeyframesDict_values ?? []) {
        const content = value.contentList?.[0];
        if (!content?.boneTransformList) continue;
        const skel = computeSkeleton(rig, content.boneTransformList.map(transformToPose), { parentTip: false });
        for (const fd of content.layerFrameDatas ?? []) {
          if (fd.layerConfigState !== 'LAYERCONFIGSTATE_SelectedConfig') continue;
          const layer = layers.get(fd.layerUniqueId);
          if (!layer || layer.configurationList.length < 2) continue;
          const bone = skel.get(layer.configurationList[0]!.boneIndices[0]!);
          if (!bone) continue;
          const chosen = layer.configurationList.findIndex((c) => c.uniqueId === fd.activeConfigUniqueId);
          if (chosen < 0) continue;
          const converted = layer.configurationList.map((c) => cfgQuat(c, true));
          const raw = layer.configurationList.map((c) => cfgQuat(c, false));
          if (converted.some((q) => !q) || raw.some((q) => !q)) continue;
          // discriminating only: at least two configs differ by >5 degrees in the raw metric
          let distinct = false;
          for (let i = 0; i < raw.length && !distinct; i++)
            for (let j = i + 1; j < raw.length; j++) if (quatAngleDeg(raw[i]!, raw[j]!) > 5) distinct = true;
          if (!distinct) continue;
          distinctFrames++;
          const table: Record<string, number[]> = {
            'q-conv': converted.map((q) => quatAngleDeg(bone.worldQuat, q!)),
            'q-raw': raw.map((q) => quatAngleDeg(bone.worldQuat, q!)),
            'normal-conv': converted.map((q) => angleBetween(bone.worldQuat, q!)),
            'normal-raw': raw.map((q) => angleBetween(bone.worldQuat, q!)),
            'az-conv': converted.map((q) => azDist(azimuth(bone.worldQuat), azimuth(q!))),
            'az-raw': raw.map((q) => azDist(azimuth(bone.worldQuat), azimuth(q!))),
          };
          for (const m of metrics) {
            const a = table[m]!;
            const min = Math.min(...a);
            total[m]!++;
            if (a[chosen]! <= min + 1e-3) agreed[m]!++;
          }
        }
      }
    }
  }
}

console.log(`discriminating SelectedConfig layer-frames: ${distinctFrames}`);
for (const m of metrics) {
  console.log(`  ${m.padEnd(12)} chosen is argmin (ties count) ${agreed[m]}/${total[m]} (${((100 * agreed[m]!) / Math.max(1, total[m]!)).toFixed(1)}%)`);
}
