// Is the depth axis inverted, and how much does `depthOffset` weigh against bone `z`?
//
// The authored layer list (`animationRigLayers`) is front-to-back: index 0 paints on top, which is
// what both the shipped Sprite Layers pane and our 2D composite do. A layer's draw-order key should
// therefore *decrease* as the authored index grows. This counts the pairs that violate that under
// each candidate rule, over every installed character.
//
// Two families are scored:
//  - additive  `z + depthOffset * k`: the rule our depth model used before the split.
//  - tiered    `depthOffset` decides, `z` breaks ties: the in-app tooltip says depthOffset "only
//              changes the ordering in which sprites are drawn ... regardless of the bone's
//              rotation", which is a priority, not a displacement.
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

interface Layer {
  z: number;
  d: number;
}

/** Positive means `a` should draw in front of `b`. */
type Cmp = (a: Layer, b: Layer) => number;

const EPS = 1e-6;

/** `-(z + d*k)`: larger k lets the bias outweigh bone z. k = 0 is z only. */
function additive(k: number): Cmp {
  return (a, b) => -((b.z + b.d * k) - (a.z + a.d * k));
}

/** Bias first, z as the tie-break: what "changes the ordering" reads like when taken literally. */
const tiered: Cmp = (a, b) => {
  const bias = a.d - b.d;
  return Math.abs(bias) > EPS ? -bias : b.z - a.z;
};

const keys: Record<string, Cmp> = {
  'z + d*.01 (old)': additive(0.01),
  '-z - d*.01 (shipped)': (a, b) => -(a.z + a.d * 0.01 - (b.z + b.d * 0.01)),
  'z only': (a, b) => a.z - b.z,
  '-z only': (a, b) => -(a.z - b.z),
  'd only': (a, b) => a.d - b.d,
  '-d only': (a, b) => -(a.d - b.d),
  'tier: -d then -z': tiered,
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

/** Every layer pair, per animation, in one place so both tables score identical data. */
interface Pair {
  char: string;
  a: Layer;
  b: Layer;
}
const pairs: Pair[] = [];
const perCharLayers = new Map<string, Layer[]>();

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

  // A handful of animations, one mid frame each: enough frames to average out per-pose noise.
  for (const anim of project.animations.slice(0, 8)) {
    const frames = [...new Set(anim.animationRigKeyframesDict_keys)].sort((a, b) => a - b);
    if (!frames.length) continue;
    const frame = frames[Math.floor(frames.length / 2)]!;
    const draw = buildFrameDraw(project, index, anim, frame, { canvasSize: 26, side: 0, kind: 'albedo' });
    if (!draw) continue;
    const boneByIndex = new Map(draw.bones.map((b) => [b.boneIndex, b]));
    const layers: Layer[] = [];
    for (const layer of rig.animationRigLayers) {
      const bi = layer.configurationList[0]?.boneIndices[0];
      const bone = bi === undefined ? undefined : boneByIndex.get(bi);
      if (bone) layers.push({ z: bone.world.z, d: bone.depthOffset });
    }
    perCharLayers.set(name, [...(perCharLayers.get(name) ?? []), ...layers]);
    for (let i = 0; i < layers.length; i++) {
      for (let j = i + 1; j < layers.length; j++) pairs.push({ char: name, a: layers[i]!, b: layers[j]! });
    }
  }
}

function score(cmp: Cmp, filter: (p: Pair) => boolean = () => true): Totals {
  const t: Totals = { pairs: 0, inversions: 0 };
  for (const p of pairs) {
    if (!filter(p)) continue;
    const c = cmp(p.a, p.b);
    if (Math.abs(c) < EPS) continue;
    t.pairs++;
    if (c < 0) t.inversions++;
  }
  return t;
}

for (const name of perCharLayers.keys()) {
  const local = new Map<string, Totals>();
  for (const [label, cmp] of Object.entries(keys)) {
    const t = score(cmp, (p) => p.char === name);
    local.set(label, t);
    add(totals, label, t.pairs, t.inversions);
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

// How the additive rule behaves as the bias is allowed to outweigh bone z, under the sign the data
// picks (negated: a smaller key draws further forward). The family's limit as k grows is the tier,
// so a minimum at k=10 means "depthOffset decides, z breaks ties" is the best reading available.
const scales = [0, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 10];
console.log('\nBias weight sweep, negated additive key `-(z + d*k)` (lower is better):');
for (const k of scales) {
  const t = score((a, b) => -additive(k)(a, b));
  console.log(`  k=${String(k).padEnd(5)} ${pct(t).padStart(6)} of ${t.pairs} pairs`);
}
console.log(`  tier    ${pct(totals.get('tier: -d then -z')).padStart(6)} of ${totals.get('tier: -d then -z')!.pairs} pairs  (k -> infinity)`);
