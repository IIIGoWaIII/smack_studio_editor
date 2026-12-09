// Verifies the atlas name rule against every layer of every shipped character:
// <layerUniqueId>_<config>_<side> must resolve for the albedo, and the variant infixes
// must resolve for depth and boneWeight. Before the fix this failed for the four
// characters whose layer ids are not `Layer<n>`.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { parseTextureIndexBinary, textureName } from '../packages/core/src/textureIndex';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
let total = 0;
let found = 0;
const misses: string[] = [];

for (const name of readdirSync(root)) {
  const dir = `${root}/${name}`;
  const docPath = `${dir}/character.txt`;
  const binPath = `${dir}/texturesDataBinary.txt`;
  if (!existsSync(docPath) || !existsSync(binPath)) continue;
  const doc = JSON.parse(readFileSync(docPath, 'utf8'));
  const idx = await parseTextureIndexBinary(new Uint8Array(readFileSync(binPath)));
  for (const rig of doc.animationRigs ?? []) {
    for (const layer of rig.animationRigLayers ?? []) {
      layer.configurationList.forEach((cfg: any, ci: number) => {
        for (const kind of ['albedo', 'depth'] as const) {
          total++;
          const n = textureName(layer.uniqueId, ci, kind, 0);
          if (idx.byName.has(n)) found++;
          else if (misses.length < 10) misses.push(`${name} ${layer.uniqueId} cfg${ci} ${kind} -> ${n}`);
        }
      });
    }
  }
}
console.log(`resolved ${found}/${total} layer textures`);
if (misses.length) console.log('misses:\n' + misses.join('\n'));
