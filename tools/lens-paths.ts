// Show full paths + stats for selected field names from the digest.
import { readFileSync } from 'node:fs';
const digest = JSON.parse(readFileSync('tools/lens-coverage-digest.json', 'utf8'));
const names = process.argv.slice(2);
for (const [field, v] of Object.entries<any>(digest.schema)) {
  if (!names.includes(field)) continue;
  console.log(`\n== ${field}  n=${v.n} docs=${v.docs} min=${v.min} max=${v.max} t=${v.t} f=${v.f}`);
  console.log('   paths:', v.paths.join(' | '));
  if (v.samples?.length) console.log('   samples:', v.samples.join(' § ').slice(0, 300));
}
