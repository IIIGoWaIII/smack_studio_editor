// Fit the relationship between bone transform z and depthOffset across every shipped
// keyframe, and print a few concrete per-bone rows. If z is just depthOffset scaled,
// the fit is clean; if not, they are independent depth channels.
import { readFileSync } from 'node:fs';

const doc = JSON.parse(readFileSync('Ari-character_ref/character.txt', 'utf8'));
const pairs: Array<{ z: number; d: number; bone: number }> = [];
for (const a of doc.animations)
  for (const v of a.animationRigKeyframesDict_values ?? [])
    for (const c of v.contentList ?? [])
      for (const bt of c.boneTransformList ?? [])
        pairs.push({ z: bt.z, d: bt.depthOffset, bone: bt.boneIndex });

const n = pairs.length;
const sx = pairs.reduce((s, p) => s + p.d, 0);
const sy = pairs.reduce((s, p) => s + p.z, 0);
const sxx = pairs.reduce((s, p) => s + p.d * p.d, 0);
const sxy = pairs.reduce((s, p) => s + p.d * p.z, 0);
const syy = pairs.reduce((s, p) => s + p.z * p.z, 0);
const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
const intercept = (sy - slope * sx) / n;
const r = (n * sxy - sx * sy) / Math.sqrt((n * sxx - sx * sx) * (n * syy - sy * sy));
let maxErr = 0;
for (const p of pairs) maxErr = Math.max(maxErr, Math.abs(p.z - (slope * p.d + intercept)));
console.log(`pairs=${n} slope=${slope.toFixed(6)} intercept=${intercept.toFixed(6)} r=${r.toFixed(4)} maxErr=${maxErr.toFixed(4)}`);
console.log(`z/depthOffset ratios at extremes: ${(pairs.reduce((m, p) => Math.min(m, p.z), 0) / pairs.reduce((m, p) => Math.min(m, p.d), 0)).toFixed(6)}`);
console.log('z range', Math.min(...pairs.map((p) => p.z)), Math.max(...pairs.map((p) => p.z)));
console.log('depth range', Math.min(...pairs.map((p) => p.d)), Math.max(...pairs.map((p) => p.d)));

// per-animation frames where depth changes
const anim = doc.animations.find((a: any) => a.name === 'Idle') ?? doc.animations[0];
console.log(`\nanimation "${anim.name}" first rig keyframe:`);
const v0 = anim.animationRigKeyframesDict_values[0];
for (const bt of v0.contentList[0].boneTransformList)
  console.log(`bone ${String(bt.boneIndex).padStart(2)} z=${bt.z.toFixed(4)} depthOffset=${bt.depthOffset.toFixed(2)} scaleZ=${bt.scaleZ}`);
console.log('frame canvas:', {
  scale: v0.overrideCanvasScale,
  ox: v0.overrideCanvasOffsetX,
  oy: v0.overrideCanvasOffsetY,
  oz: v0.overrideCanvasOffsetZ,
});
