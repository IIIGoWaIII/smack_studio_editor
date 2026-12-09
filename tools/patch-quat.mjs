import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/core/src/scene.ts';
let t = readFileSync(p, 'utf8');
t = t.replace('      quat: deltaZ,', '      quat: delta,');
writeFileSync(p, t);
console.log('full delta quat:', t.includes('quat: delta,'));
