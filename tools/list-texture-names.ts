import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary } from '../packages/core/src/textureIndex';

const idx = await parseTextureIndexBinary(
  new Uint8Array(readFileSync('Ari-character_ref/texturesDataBinary.txt')),
);
const names = idx.entries.map((e) => e.name);
console.log('entries', names.length);
console.log(names.slice(0, 40).join('\n'));
console.log('--- layer entries', names.filter((n) => n.startsWith('Layer')).length);
console.log(names.filter((n) => n.startsWith('Layer')).slice(0, 24).join('\n'));
