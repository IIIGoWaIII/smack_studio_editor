// Is the depth axis inverted?
//
// The authored layer list (`animationRigLayers`) is front-to-back: index 0 paints on top, which is
// what both the shipped Sprite Layers pane and our 2D composite do. A layer's depth key should
// therefore *decrease* as the authored index grows. This counts the pairs that violate that under
// each candidate sign convention, over every installed character, so a sign error in one channel of
// the key is visible on its own.
//
// Ties are excluded rather than scored as agreement: bone `z` is exactly 0 on ~half of all
// transforms, so counting ties would flatter whichever convention the data does not constrain.
//
// usage: npx tsx tools/depth-sign-order.ts [charactersDir]
import fs from 'node:fs';
import path from 'node:path';
import {
  buildFrameDraw,
  parseTextureIndexBinary,
  toTopLeftOrigin,
  type CharacterProject,
} from '../packages/core/src/index';

const root = process.argv[2] ?? 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

/** Candidate depth keys. `layerSortDepth` is z + depthOffset * 0.01 (depth.ts). */
const keys: Record<string, (z: number, d: number) => number> = {
  'z + d*.01 (current)': (z, d) => z + d * 0.01,
  '-z - d*.01 (flipped)': (z, d) => -z - d * 0.01,
  'z only': (z) => z,
  '-z only': (z) => -z,
  'd only': (_z, d) => d,
  '-d only': (_z, d) => -d,
};

interface Totals {
  pairs: number;
  inversions: number;
}
const totals = new Map<string, Totals>();
const perChar = new Map<string, Map<string, Totals>>();
const add = (map: Map<string, Totals>, k: string, pairs: number, inv: number): void => {
  const t = map.get(k) ?? { pairs: 0, inversions: 0 };
  t.pairs += pairs;
  t.inversions += inv;
  map.set(k, t);
};

const names = fs
  .readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

for (const name of names) {
  const dir = path.join(root, name);
  if (!fs.existsSync(path.join(dir, 'character.txt'))) continue;
  let project: CharacterProject;
  try {
    project = JSON.parse(fs.readFileSync(path.join(dir, 'character.txt'), 'utf8')) as CharacterProject;
  } catch {
    continue;
  }
  const bin = path.join(dir, 'texturesDataBinary.txt');
  const rig = project.animationRigs[0];
  if (!rig || !fs.existsSync(bin)) continue;
  let index;
  try {
    const raw = await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(bin)));
    index = toTopLeftOrigin(raw, [4096, 4096, 4096, 4096]);
  } catch {
    continue;
  }

  const local = new Map<string, Totals>();
  // A handful of animations, one mid frame each: enough frames to average out per-pose noise.
  for (const anim of project.animations.slice(0, 8)) {
    const frames = [...new Set(anim.animationRigKeyframesDict_keys)].sort((a, b) => a - b);
    if (!frames.length) continue;
    const frame = frames[Math.floor(frames.length / 2)]!;
    const draw = buildFrameDraw(project, index, anim, frame, { canvasSize: 26, side: 0, kind: 'albedo' });
    if (!draw) continue;
    const boneByIndex = new Map(draw.bones.map((b) => [b.boneIndex, b]));
    const order = rig.animationRigLayers
      .map((layer) => {
        const bi = layer.configurationList[0]?.boneIndices[0];
        const bone = bi === undefined ? undefined : boneByIndex.get(bi);
        return bone ? { z: bone.world.z, d: bone.depthOffset } : null;
      })
      .filter((v): v is { z: number; d: number } => !!v);

    for (const [label, fn] of Object.entries(keys)) {
      let pairs = 0;
      let inv = 0;
      for (let i = 0; i < order.length; i++) {
        for (let j = i + 1; j < order.length; j++) {
          const ka = fn(order[i]!.z, order[i]!.d);
          const kb = fn(order[j]!.z, order[j]!.d);
          if (Math.abs(ka - kb) < 1e-6) continue;
          // order[i] is in front of order[j] in the authored stack: its depth key must be larger.
          pairs++;
          if (ka < kb) inv++;
        }
      }
      add(local, label, pairs, inv);
      add(totals, label, pairs, inv);
    }
  }
  perChar.set(name, local);
}

const pct = (t: Totals | undefined): string => (t ? `${((100 * t.inversions) / Math.max(1, t.pairs)).toFixed(1)}%` : '-');
const chars = [...perChar.keys()];
console.log('Inversions of the authored front-to-back layer stack against each depth key.');
console.log('Lower is better: it means the depth key agrees with which layer paints on top.\n');
console.log(['key'.padEnd(22), ...chars.map((c) => c.slice(0, 9).padStart(9))].join(' '));
for (const label of Object.keys(keys)) {
  console.log([label.padEnd(22), ...chars.map((c) => pct(perChar.get(c)?.get(label)).padStart(9))].join(' '));
}
console.log('');
for (const label of Object.keys(keys)) {
  const t = totals.get(label)!;
  console.log(`${label.padEnd(22)} overall ${pct(t)} of ${t.pairs} pairs`);
}
