// Dump one AnimationRigLayerConfiguration object and the layer object shape.
// Usage: npx tsx tools/config-shape.ts <character.txt> [layerIndex] [configIndex]
import { readFileSync } from 'node:fs';

const file = process.argv[2]!;
const li = Number(process.argv[3] ?? 0);
const ci = Number(process.argv[4] ?? 0);
const doc = JSON.parse(readFileSync(file, 'utf8')) as any;
const rig = doc.animationRigs?.[0];
console.log('rigs:', doc.animationRigs?.length, 'rig0 keys:', Object.keys(rig ?? {}).join(', '));
const layer = rig?.animationRigLayers?.[li];
if (!layer) {
  console.log('no layer', li, 'count', rig?.animationRigLayers?.length);
  process.exit(0);
}
console.log(`\nlayer[${li}] keys:`, Object.keys(layer).join(', '));
console.log(`name=${layer.name} uniqueId=${layer.uniqueId} numFrames=${layer.numFrames}`);
const cfg = layer.configurationList?.[ci];
console.log(`\nconfigurationList[${ci}] keys:`, Object.keys(cfg ?? {}).join(', '));
console.log(JSON.stringify(cfg, null, 1).slice(0, 2500));
console.log('\nall configurations of this layer:');
for (const c of layer.configurationList ?? [])
  console.log(
    ` id=${c.uniqueId} name=${c.name} hasFront=${Object.keys(c).filter((k) => /Texture|texture/.test(k)).join('+')}`,
  );
