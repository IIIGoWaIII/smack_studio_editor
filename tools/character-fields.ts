// Inspect character.txt: sprite keyframe shape, sheet fields, canvas fields.
// Usage: npx tsx tools/character-fields.ts <character.txt> [dumpSpriteKeyframe]
import { readFileSync } from 'node:fs';

const file = process.argv[2]!;
const doc = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
console.log('top-level keys:', Object.keys(doc).join(', '));

function walk(node: unknown, path: string, seen: Set<string>, out: string[]) {
  if (Array.isArray(node)) {
    for (const v of node.slice(0, 3)) walk(v, `${path}[]`, seen, out);
    return;
  }
  if (node && typeof node === 'object') {
    const o = node as Record<string, unknown>;
    for (const [k, v] of Object.entries(o)) {
      const p = path ? `${path}.${k}` : k;
      if (typeof v === 'object' && v !== null) {
        walk(v, p, seen, out);
        continue;
      }
      const leaf = `${k}:${typeof v}`;
      if (!seen.has(leaf)) {
        seen.add(leaf);
        out.push(`${leaf}  <${p}>`);
      }
    }
  }
}
const keys = new Set<string>();
const leaves: string[] = [];
walk(doc, '', keys, leaves);

const interesting = leaves.filter((l) =>
  /uniqueId|timelineId|packed|atlas|cellIndex|overrideCanvas|tweenDisabled|effect|spriteSheet|SpriteSheet|canvas|Canvas|frameRate|image|texture|Texture/i.test(
    l,
  ),
);
console.log('\ninteresting leaf fields:');
for (const l of interesting.slice(0, 120)) console.log(' ', l);

const str = readFileSync(file, 'utf8');
for (const probe of [
  'spriteSheets',
  'staticSpriteSheets',
  'spritesheetScale',
  'packedWidth',
  'cellIndex',
  'bakedSpriteKeyframesDict',
  'overrideCanvasScale',
]) {
  const at = str.indexOf(`"${probe}"`);
  console.log(`\n--- ${probe} at ${at} ---`);
  if (at >= 0) console.log(str.slice(Math.max(0, at - 120), at + 420).replace(/\s+/g, ' '));
}
