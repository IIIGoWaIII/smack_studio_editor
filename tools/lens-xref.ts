// Cross-reference leaf field names against what packages actually reference.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const digest = JSON.parse(readFileSync('tools/lens-coverage-digest.json', 'utf8'));

function collectSource(dir: string, out: string[] = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) collectSource(p, out);
    else if (/\.(ts|tsx)$/.test(e)) out.push(readFileSync(p, 'utf8'));
  }
  return out;
}
const src = collectSource('packages').join('\n');

const rows: string[] = [];
for (const [field, v] of Object.entries<any>(digest.schema)) {
  if (field.endsWith('#len')) continue;
  const used = src.includes(`'${field}'`) || src.includes(`"${field}"`) || src.includes(`.${field}`);
  if (used) continue;
  const { n, docs, min, max, samples } = v;
  if (n < 1) continue;
  // interesting if varies
  const varies = (min !== undefined && min !== max) || (samples && samples.length > 1);
  rows.push(`${field}\tn=${n}\tdocs=${docs}\tmin=${min}\tmax=${max}\tvaries=${varies}\t${JSON.stringify(samples ?? []).slice(0, 90)}`);
}
rows.sort((a, b) => Number(b.split('\t')[1].slice(2)) - Number(a.split('\t')[1].slice(2)));
console.log(rows.join('\n'));
console.log(`\ntotal unused field names: ${rows.length}`);
