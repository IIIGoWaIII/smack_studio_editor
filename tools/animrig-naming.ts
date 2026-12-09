// Decode the AnimRig_* naming scheme: print every distinct entry name for one character
// that uses it, and compare the numbers with the rig's layer list.
import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary } from '../packages/core/src/textureIndex';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const name = 'Buster';
const doc = JSON.parse(readFileSync(`${root}/${name}/character.txt`, 'utf8'));
const rig = doc.animationRigs[0];
console.log(`rig uniqueId=${rig.uniqueId} layers=${rig.animationRigLayers.length}`);
console.log('layers:', rig.animationRigLayers.map((l: any) => `${l.uniqueId}:${l.name}(cfgs=${l.configurationList.length})`).join(' '));

const idx = await parseTextureIndexBinary(new Uint8Array(readFileSync(`${root}/${name}/texturesDataBinary.txt`)));
const names = idx.entries.map((e) => e.name).filter((n) => n.startsWith('AnimRig_'));
console.log(`\nAnimRig entries: ${names.length}`);
console.log(names.slice(0, 40).join('\n'));
