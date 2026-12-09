// Find sprite-sheet and sprite-keyframe structures in a character document.
// Usage: npx tsx tools/sprite-fields.ts <character.txt>
import { readFileSync } from 'node:fs';

const file = process.argv[2]!;
const doc = JSON.parse(readFileSync(file, 'utf8')) as any;
const str = readFileSync(file, 'utf8');

const counts: Record<string, number> = {};
function walk(node: any, path: string) {
  if (Array.isArray(node)) {
    counts[path] = (counts[path] ?? 0) + node.length;
    for (const v of node) walk(v, path + '[]');
    return;
  }
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      const p = path ? `${path}.${k}` : k;
      if (Array.isArray(v)) counts[p] = (counts[p] ?? 0) + v.length;
      if (v && typeof v === 'object') walk(v, p);
    }
  }
}
walk(doc, '');
for (const [k, v] of Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 25))
  console.log(`${v}\t${k}`);

for (const probe of ['spriteSheets', 'staticSpriteSheets', 'spriteSheet', 'SpritesheetScale', 'spriteKeyframesDict_values', 'bakedSpriteKeyframesDict']) {
  const idx = str.toLowerCase().indexOf(probe.toLowerCase());
  console.log(`\nprobe ${probe}: firstAt=${idx}`);
  if (idx >= 0) console.log(str.slice(Math.max(0, idx - 100), idx + 300).replace(/\s+/g, ' '));
}

// non-empty staticSpriteSheets
let nonEmpty = 0;
const sheets = new Set<string>();
for (const rig of doc.animationRigs ?? []) {
  for (const layer of rig.animationRigLayers ?? []) {
    if (Array.isArray(layer.staticSpriteSheets) && layer.staticSpriteSheets.length) {
      nonEmpty++;
      for (const s of layer.staticSpriteSheets) sheets.add(JSON.stringify(s).slice(0, 200));
    }
  }
}
console.log(`\nlayers with non-empty staticSpriteSheets: ${nonEmpty}`);
for (const s of [...sheets].slice(0, 5)) console.log(`  ${s}`);

const anims = doc.animations ?? [];
console.log(`animations=${anims.length}`);
const first = anims[0];
console.log('animation keys:', Object.keys(first ?? {}).join(', '));
