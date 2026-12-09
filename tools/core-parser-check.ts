// Does the repo's shipped parser read every binary index? Reports pass/fail per folder.
// Usage: npx tsx tools/core-parser-check.ts
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseTextureIndexBinary } from '../packages/core/src/textureIndex';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data';
let pass = 0;
let fail = 0;
for (const group of ['Characters', 'Characters_special', 'Characters_template']) {
  const gdir = join(root, group);
  if (!existsSync(gdir)) continue;
  for (const name of readdirSync(gdir)) {
    const dir = join(gdir, name);
    if (!statSync(dir).isDirectory()) continue;
    const bf = join(dir, 'texturesDataBinary.txt');
    if (!existsSync(bf)) continue;
    try {
      const idx = await parseTextureIndexBinary(new Uint8Array(readFileSync(bf)));
      console.log(`PASS ${group}/${name}: ${idx.entries.length} entries`);
      pass++;
    } catch (e) {
      console.log(`FAIL ${group}/${name}: ${(e as Error).message}`);
      fail++;
    }
  }
}
console.log(`pass=${pass} fail=${fail}`);
