import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/app/src/viewport/stageCore.ts';
let t = readFileSync(p, 'utf8');
if (!t.includes('boneDirection')) {
  t = t.replace('  bonePick: THREE.Mesh[];', '  bonePick: THREE.Mesh[];\n  boneDirection: THREE.Group;');
  t = t.replace(
    '  const boneLines = new THREE.LineSegments(',
    '  const boneDirection = new THREE.Group();\n  boneRoot.add(boneDirection);\n  const boneLines = new THREE.LineSegments(',
  );
  t = t.replace('    bonePick,', '    bonePick,\n    boneDirection,');
}
writeFileSync(p, t);
console.log('boneDirection state:', t.includes('boneDirection'));
