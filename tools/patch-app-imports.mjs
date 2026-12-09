import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/app/src/App.tsx';
let t = readFileSync(p, 'utf8');
t = t.replace(
  "import { mulQuat, normalizeQuat } from '@smack/core';",
  "import { conjQuat, mulQuat, normalizeQuat, rotate } from '@smack/core';",
);
writeFileSync(p, t);
console.log('imports:', t.includes('conjQuat'));
