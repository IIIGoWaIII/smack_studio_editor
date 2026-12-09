// Dump distinct key-sets (schema shapes) for objects at selected paths across all characters.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

const shapes = new Map<string, { shapes: Map<string, Set<string>> }>();
function recordShape(path: string, obj: Record<string, unknown>, doc: string) {
  let s = shapes.get(path);
  if (!s) { s = { shapes: new Map() }; shapes.set(path, s); }
  const sig = Object.keys(obj).sort().join(',');
  let d = s.shapes.get(sig);
  if (!d) { d = new Set(); s.shapes.set(sig, d); }
  d.add(doc);
}

function walk(node: unknown, path: string, doc: string, depth: number) {
  if (depth > 8) return;
  if (Array.isArray(node)) { for (const v of node.slice(0, 2)) walk(v, path + '[]', doc, depth + 1); return; }
  if (node && typeof node === 'object') {
    recordShape(path, node as Record<string, unknown>, doc);
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (v !== null && typeof v === 'object') walk(v, `${path}.${k}`, doc, depth + 1);
    }
  }
}

const chars = readdirSync(ROOT).filter((d) => existsSync(join(ROOT, d, 'character.txt')));
for (const c of chars) {
  const doc = JSON.parse(readFileSync(join(ROOT, c, 'character.txt'), 'utf8'));
  walk(doc, '', c, 0);
}

// print only shapes that differ across docs (structural variety) for interesting paths
const interesting = [...shapes.keys()].filter((p) =>
  /rig|Layer|config|Keyframes|contentList|boneTransform|hitbox|Hitbox|eventAction|variables|timeline|Sprite|sheet/i.test(p));
for (const p of interesting.sort()) {
  const s = shapes.get(p)!;
  const variants = [...s.shapes.entries()];
  console.log(`\n== ${p} (${variants.length} variant${variants.length > 1 ? 's' : ''})`);
  for (const [sig, docs] of variants.slice(0, 4)) {
    console.log(`   [${[...docs].slice(0, 6).join(' ')}${docs.size > 6 ? ' …' : ''}]`);
    console.log(`   ${sig}`);
  }
}
