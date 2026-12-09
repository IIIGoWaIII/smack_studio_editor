import { readFileSync, writeFileSync } from 'node:fs';

// Pixel art wants raw atlas bytes end to end: no sRGB decode on sampling, no encode on
// output, no tone mapping. Otherwise the 256/512 target double-converts and the palette
// drifts dark.
let p = 'packages/app/src/viewport/stageCore.ts';
let t = readFileSync(p, 'utf8');
if (!t.includes('ColorManagement.enabled')) {
  t = t.replace('export function createStage(host: HTMLDivElement): StageState {', 'export function createStage(host: HTMLDivElement): StageState {\n  THREE.ColorManagement.enabled = false;');
  t = t.replace('  renderer.setPixelRatio(1);', '  renderer.setPixelRatio(1);\n  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;');
}
writeFileSync(p, t);

p = 'packages/app/src/loader.ts';
t = readFileSync(p, 'utf8');
t = t.replace('    texture.colorSpace = THREE.SRGBColorSpace;', '    texture.colorSpace = THREE.NoColorSpace;');
writeFileSync(p, t);
console.log('passthrough:', t.includes('NoColorSpace'));
