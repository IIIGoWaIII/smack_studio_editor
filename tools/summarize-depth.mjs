// Summarise the depth-related parts of a character.txt: bone depth fields, layer
// config depth fields, canvas settings, and unit ranges. Evidence for the docs.
import { readFileSync } from 'node:fs';

const path = process.argv[2];
const doc = JSON.parse(readFileSync(path, 'utf8'));

const out = {};
out.topLevelKeys = Object.keys(doc);
out.versionNumber = doc.versionNumber;
out.globalCanvas = {
  scale: doc.globalCanvasScale,
  offsetX: doc.globalCanvasOffsetX,
  offsetY: doc.globalCanvasOffsetY,
  offsetZ: doc.globalCanvasOffsetZ,
};
out.physical = {
  scale: doc.scale,
  xSize: doc.xSize,
  ySize: doc.ySize,
  shieldScale: doc.shieldScale,
};

const rig = doc.animationRigs[0];
out.rigCount = doc.animationRigs.length;
out.rigs = doc.animationRigs.map((r) => ({
  name: r.name,
  uniqueId: r.uniqueId,
  boneCount: r.bones.length,
  layerCount: r.animationRigLayers.length,
  bindTransformCount: r.bindTransformList.length,
  previewTransformCount: r.previewTransformList?.length ?? null,
  outlineEnabled: r.outlineEnabled,
}));

out.bones = rig.bones.map((b) => ({
  name: b.name,
  boneIndex: b.boneIndex,
  parentIndex: b.parentIndex,
  depth: b.depth,
  x: b.x,
  y: b.y,
  rotation: b.rotation,
  length: b.length,
  scaleX: b.scaleX,
  scaleY: b.scaleY,
}));

out.bindTransforms = rig.bindTransformList.map((t) => ({
  boneIndex: t.boneIndex,
  z: t.z,
  depthOffset: t.depthOffset,
  parentBoneIndex: t.parentBoneIndex,
}));

out.layers = rig.animationRigLayers.map((l) => ({
  name: l.name,
  uniqueId: l.uniqueId,
  enabled: l.enabled,
  configs: l.configurationList.map((c) => ({
    name: c.name,
    uniqueId: c.uniqueId,
    boundState: c.boundState,
    boneIndices: c.boneIndices,
    boneCenterOfRotationFractionXs: c.boneCenterOfRotationFractionXs,
    boneCenterOfRotationFractionYs: c.boneCenterOfRotationFractionYs,
    backSideBoneCenterOfRotationFractionXs: c.backSideBoneCenterOfRotationFractionXs,
    backSideBoneCenterOfRotationFractionYs: c.backSideBoneCenterOfRotationFractionYs,
    boneZOffsets: c.boneZOffsets,
    boneRotations: c.boneRotations,
    boneTilts: c.boneTilts,
    boneSpins: c.boneSpins,
    maxDepthFront: c.maxDepthFront,
    maxDepthBack: c.maxDepthBack,
    bindRotationMatrices: c.bindRotationMatrices,
    keys: Object.keys(c),
  })),
  keys: Object.keys(l),
}));

// Animation rig keyframe: distinct depth fields present in every bone transform.
const anims = doc.animations;
out.animationCount = anims.length;
out.animationNames = anims.map((a) => ({ name: a.name, numFrames: a.numFrames, group: a.animationGroupUniqueId }));

let boneTransformKeys = new Set();
let rigKeyValueKeys = new Set();
let contentKeys = new Set();
let depthOffsets = [];
let zs = [];
for (const a of anims) {
  for (const v of a.animationRigKeyframesDict_values ?? []) {
    for (const k of Object.keys(v)) rigKeyValueKeys.add(k);
    for (const c of v.contentList ?? []) {
      for (const k of Object.keys(c)) contentKeys.add(k);
      for (const bt of c.boneTransformList ?? []) {
        for (const k of Object.keys(bt)) boneTransformKeys.add(k);
        if (typeof bt.depthOffset === 'number') depthOffsets.push(bt.depthOffset);
        if (typeof bt.z === 'number') zs.push(bt.z);
      }
    }
  }
}
const stat = (arr) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return {
    count: s.length,
    min: s[0],
    max: s[s.length - 1],
    distinct: new Set(s).size,
    sample: s.slice(0, 8),
  };
};
out.boneTransformKeys = [...boneTransformKeys].sort();
out.rigKeyValueKeys = [...rigKeyValueKeys].sort();
out.rigContentKeys = [...contentKeys].sort();
out.depthOffsetStats = stat(depthOffsets);
out.zStats = stat(zs);

out.timelineTypes = [...new Set(anims.flatMap((a) => (a.animationTimelines ?? []).map((t) => t.timelineType)))];
out.timelineKeys = [...new Set(anims.flatMap((a) => (a.animationTimelines ?? []).flatMap((t) => Object.keys(t))))].sort();
out.animationKeys = [...new Set(anims.flatMap((a) => Object.keys(a)))].sort();

console.log(JSON.stringify(out, null, 2));
