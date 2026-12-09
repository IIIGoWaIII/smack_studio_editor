// Probe the units of the rig vs canvas: document scale, bone geometry, sprite keyframe
// pixel fields, canvas settings. Used to interpret maxDepthFront/Back in pixels.
import { readFileSync } from 'node:fs';

const dir = process.argv[2] ?? 'Ari-character_ref';
const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8'));
console.log('scale', doc.scale, 'xSize', doc.xSize, 'ySize', doc.ySize, 'shieldScale', doc.shieldScale);
console.log('canvas', doc.globalCanvasScale, doc.globalCanvasOffsetX, doc.globalCanvasOffsetY, doc.globalCanvasOffsetZ);
const rig = doc.animationRigs[0];
for (const b of rig.bones)
  console.log('bone', b.boneIndex, b.name, 'x', b.x, 'y', b.y, 'len', b.length, 'rot', b.rotation, 'parent', b.parentIndex, 'depth', b.depth);
const anim = doc.animations.find((a: any) => a.name === 'Idle');
const sk = anim?.spriteKeyframesDict_values?.[0];
console.log('sprite keyframe sample:', JSON.stringify(sk).slice(0, 900));
const rk = anim?.animationRigKeyframesDict_values?.[0]?.contentList?.[0];
console.log('rig content keys:', Object.keys(rk).join(','));
console.log('rig content sample:', JSON.stringify(rk).slice(0, 700));
