import { readFileSync, writeFileSync } from 'node:fs';

// --- sprites.ts cleanup ---
let p = 'packages/app/src/viewport/sprites.ts';
let t = readFileSync(p, 'utf8');
t = t.replace('const mat = entry.mesh.material as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;', 'const mat = entry.mesh.material as THREE.MeshBasicMaterial;');
t = t.replace(
  `      mat.map = null;
      mat.color.setHSL(Math.max(0, Math.min(1, (sprite.depth + 3) / 6)), 0.85, 0.55);
      mat.alphaTest = 0;
      mat.opacity = 0.85;`,
  `      mat.map = null;
      mat.transparent = true;
      mat.color.setHSL(Math.max(0, Math.min(1, (sprite.depth + 3) / 6)), 0.85, 0.55);
      mat.alphaTest = 0;
      mat.opacity = 0.85;`,
);
t = t.replace(
  `      if (mat.map !== atlas) mat.map = atlas;
      mat.color.setRGB(1, 1, 1);
      mat.alphaTest = 0.5;
      mat.opacity = 1;`,
  `      if (mat.map !== atlas) mat.map = atlas;
      mat.transparent = false;
      mat.color.setRGB(1, 1, 1);
      mat.alphaTest = 0.5;
      mat.opacity = 1;`,
);
writeFileSync(p, t);

// --- stageCore.ts: apply the quad model matrix so the aspect fit works ---
p = 'packages/app/src/viewport/stageCore.ts';
t = readFileSync(p, 'utf8');
t = t.replace(
  `      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
  `      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
);
writeFileSync(p, t);
console.log('cleanup done');
