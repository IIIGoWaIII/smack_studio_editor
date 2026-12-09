import { readFileSync, writeFileSync } from 'node:fs';

const p = 'packages/app/src/viewport/sprites.ts';
let t = readFileSync(p, 'utf8');

// Unlit materials, matching SM_Unlit on the shipped rig material. Opaque inside the alpha
// cut so the offscreen target carries a clean alpha channel for the 1px outline pass.
t = t.replace(
  `function makeLitMaterial(atlas: THREE.Texture): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: atlas,
    transparent: true,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    roughness: 0.85,
    metalness: 0,
    flatShading: false,
  });
}`,
  `function makeLitMaterial(atlas: THREE.Texture): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    map: atlas,
    transparent: false,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
    toneMapped: false,
  });
}`,
);

t = t.replace(
  `function makeFlatMaterial(atlas: THREE.Texture): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    map: atlas,
    transparent: true,
    alphaTest: 0.5,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
}`,
  `function makeFlatMaterial(atlas: THREE.Texture): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    map: atlas,
    transparent: false,
    alphaTest: 0.5,
    depthTest: true,
    depthWrite: true,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
}`,
);

writeFileSync(p, t);
console.log('unlit:', t.includes('MeshBasicMaterial') && !t.includes('MeshStandardMaterial'));
