// How much does a frame's authored depth spread move, and what does normalising it per frame do?
//
// `rebuildSprites` used to rescale every frame's whole depth stack to 0.8 rig units. That makes the
// body accordion whenever one limb extends forward: the widest frame in an animation and the
// tightest frame end up with the same spread, so the torso shrinks while the punch reaches. This
// prints, per animation, the per-frame spread range and the constant scale a per-animation
// reference would give, so the two framings can be compared directly.
//
// usage: npx tsx tools/depth-spread-probe.ts [character] [charactersDir]
import fs from 'node:fs';
import path from 'node:path';
import {
  computeSkeleton,
  sampleRig,
  type CharacterProject,
} from '../packages/core/src/index';

const character = process.argv[2] ?? 'Ari';
const root =
  process.argv[3] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const TARGET = 0.8;

const project = JSON.parse(
  fs.readFileSync(path.join(root, character, 'character.txt'), 'utf8'),
) as CharacterProject;
const rig = project.animationRigs[0];
if (!rig) throw new Error('no rig');

const rows: { name: string; frames: number; min: number; max: number; mean: number; scale: number }[] = [];
for (const anim of project.animations) {
  const frames = [...new Set(anim.animationRigKeyframesDict_keys)].sort((a, b) => a - b);
  if (!frames.length) continue;
  const spreads: number[] = [];
  for (const frame of frames) {
    const sample = sampleRig(anim, frame, {});
    if (!sample) continue;
    const skeleton = computeSkeleton(rig, sample.bones, { parentTip: false });
    let min = Infinity;
    let max = -Infinity;
    for (const bone of skeleton.values()) {
      if (bone.world.z < min) min = bone.world.z;
      if (bone.world.z > max) max = bone.world.z;
    }
    if (max >= min) spreads.push(max - min);
  }
  if (!spreads.length) continue;
  const max = Math.max(...spreads);
  const min = Math.min(...spreads);
  const mean = spreads.reduce((a, b) => a + b, 0) / spreads.length;
  rows.push({ name: anim.name, frames: spreads.length, min, max, mean, scale: Math.min(1, TARGET / Math.max(1e-6, max)) });
}

rows.sort((a, b) => b.max - a.max);
console.log(`${character}: per-frame z spread, rig units (target ${TARGET}), ${rows.length} animations`);
console.log(['animation'.padEnd(24), 'frames'.padStart(7), 'min'.padStart(7), 'mean'.padStart(7), 'max'.padStart(7), 'per-anim scale'.padStart(14)]);
for (const r of rows.slice(0, 12)) {
  console.log([
    r.name.slice(0, 23).padEnd(24),
    String(r.frames).padStart(7),
    r.min.toFixed(3).padStart(7),
    r.mean.toFixed(3).padStart(7),
    r.max.toFixed(3).padStart(7),
    r.scale.toFixed(3).padStart(14),
  ].join(' '));
}
const widest = rows[0];
const tightest = rows.reduce((a, b) => (b.max < a.max ? b : a));
console.log('');
console.log(`widest animation: ${widest.name} max ${widest.max.toFixed(2)} units`);
console.log(`tightest animation: ${tightest.name} max ${tightest.max.toFixed(2)} units`);
console.log(
  'A per-frame normaliser gives every frame the same 0.80 spread. A per-animation reference scales a',
);
console.log('frame by 0.80 / (that animation\'s widest frame), so the scale never changes while scrubbing.');
