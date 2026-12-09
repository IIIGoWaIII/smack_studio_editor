// Test: does bindRotationMatrices[i] equal the rotation matrix of bindTransformList[boneIndices[i]].rotationQuat?
import { readFileSync } from 'node:fs';
const ROOT = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const chars = process.argv.slice(2).length ? process.argv.slice(2) : ['Ari', 'Granite'];

function quatToMatrixRows(q: any) {
  const { x, y, z, w } = q;
  return {
    xPlane: { w: 0, x: 1 - 2 * (y * y + z * z), y: 2 * (x * y - z * w), z: 2 * (x * z + y * w) },
    yPlane: { w: 0, x: 2 * (x * y + z * w), y: 1 - 2 * (x * x + z * z), z: 2 * (y * z - x * w) },
    zPlane: { w: 0, x: 2 * (x * z - y * w), y: 2 * (y * z + x * w), z: 1 - 2 * (x * x + y * y) },
  };
}
function close(a: number, b: number) { return Math.abs(a - b) < 1e-3; }

for (const c of chars) {
  const doc = JSON.parse(readFileSync(join(ROOT, c, 'character.txt'), 'utf8'));
  const rig = doc.animationRigs[0];
  const bind = new Map(rig.bindTransformList.map((t: any) => [t.boneIndex, t]));
  let tested = 0, matched = 0, matchedTransposed = 0, mismatched = 0;
  for (const layer of rig.animationRigLayers) {
    for (const cfg of layer.configurationList) {
      (cfg.bindRotationMatrices ?? []).forEach((m: any, i: number) => {
        const bi = cfg.boneIndices[i];
        const bt = bind.get(bi);
        if (!bt) return;
        tested++;
        const ref = quatToMatrixRows(bt.rotationQuat);
        const eq = (a: any, b: any) => close(a.x, b.x) && close(a.y, b.y) && close(a.z, b.z);
        if (eq(m.xPlane, ref.xPlane) && eq(m.yPlane, ref.yPlane)) matched++;
        else if (eq(m.xPlane, ref.yPlane) && eq(m.yPlane, ref.xPlane)) matchedTransposed++;
        else {
          mismatched++;
          if (mismatched <= 4) {
            console.log(`${c} bone=${bi} cfg="${cfg.name}"`);
            console.log('  data xPlane:', JSON.stringify(m.xPlane), 'yPlane:', JSON.stringify(m.yPlane));
            console.log('  quat xPlane:', JSON.stringify(ref.xPlane), 'yPlane:', JSON.stringify(ref.yPlane));
            console.log('  bind quat:', JSON.stringify(bt.rotationQuat));
          }
        }
      });
    }
  }
  console.log(`${c}: tested=${tested} matched=${matched} transposed=${matchedTransposed} mismatched=${mismatched}`);
}
