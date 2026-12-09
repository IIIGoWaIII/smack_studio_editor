// Locate every non-empty staticSpriteSheets array by document path.
// Usage: npx tsx tools/find-sheets.ts <character.txt>
import { readFileSync } from 'node:fs';

const doc = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as any;
const hits: Array<{ path: string; value: string }> = [];
function walk(node: any, path: string) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((v, i) => walk(v, `${path}[${i}]`));
    return;
  }
  for (const [k, v] of Object.entries(node)) {
    const p = path ? `${path}.${k}` : k;
    if (k === 'staticSpriteSheets' && Array.isArray(v) && v.length) hits.push({ path: p, value: JSON.stringify(v).slice(0, 120) });
    walk(v, p);
  }
}
walk(doc, '');
console.log(`non-empty staticSpriteSheets arrays: ${hits.length}`);
for (const h of hits.slice(0, 12)) console.log(`  ${h.path} = ${h.value}`);
const keys = new Map<string, number>();
for (const h of hits) keys.set(h.path.replace(/\[\d+\]/g, '[]'), (keys.get(h.path.replace(/\[\d+\]/g, '[]')) ?? 0) + 1);
console.log('by path shape:', JSON.stringify([...keys.entries()]));
