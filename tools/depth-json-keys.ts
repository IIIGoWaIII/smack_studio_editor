// Every JSON key anywhere in the character document that mentions depth/z/scale:
// the complete serialized surface of the depth model (no invented names).
import { readFileSync } from 'node:fs';

const doc = JSON.parse(readFileSync(process.argv[2] ?? 'Ari-character_ref/character.txt', 'utf8'));
const hits = new Map<string, { n: number; sample: unknown }>();
function walk(v: any, path: string) {
  if (Array.isArray(v)) { v.slice(0, 40).forEach((x, i) => walk(x, `${path}[]`)); return; }
  if (v && typeof v === 'object') {
    for (const [k, val] of Object.entries(v)) {
      if (/depth|scalez|applyscale|frontorback|^z$/i.test(k)) {
        const e = hits.get(k) ?? { n: 0, sample: val };
        e.n++;
        hits.set(k, e);
      }
      if (typeof val === 'object') walk(val, `${path}.${k}`);
    }
  }
}
walk(doc, '$');
for (const [k, v] of [...hits].sort((a, b) => b[1].n - a[1].n)) console.log(k.padEnd(28), 'occurrences', String(v.n).padStart(6), 'sample', JSON.stringify(v.sample).slice(0, 40));
