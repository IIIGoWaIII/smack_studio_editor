// FString length sign + duplicate-name check across all binary indexes.
// Usage: npx tsx tools/fstring-stats.ts
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync, constants } from 'node:zlib';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data';
let ansii = 0;
let utf16 = 0;
let empty = 0;
let dup = 0;
let files = 0;
for (const group of ['Characters', 'Characters_special', 'Characters_template']) {
  const gdir = join(root, group);
  if (!existsSync(gdir)) continue;
  for (const name of readdirSync(gdir)) {
    const dir = join(gdir, name);
    if (!statSync(dir).isDirectory()) continue;
    const bf = join(dir, 'texturesDataBinary.txt');
    if (!existsSync(bf)) continue;
    const buf = readFileSync(bf);
    const parts: Buffer[] = [];
    for (let i = 4; i < buf.length - 1; i++) {
      const cmf = buf[i]!;
      if ((cmf & 0x0f) !== 8) continue;
      const flg = buf[i + 1]!;
      if (((cmf << 8) | flg) % 31 !== 0) continue;
      if ((flg & 0x20) !== 0) continue;
      try {
        parts.push(inflateSync(buf.subarray(i), { finishFlush: constants.Z_SYNC_FLUSH }));
        i += 2;
      } catch {
        /* not a stream */
      }
    }
    const p = Buffer.concat(parts);
    const count = p.readInt32LE(4);
    let q = 8;
    const names = new Set<string>();
    for (let r = 0; r < count; r++) {
      let len = p.readInt32LE(q);
      if (len === 0) empty++;
      else if (len < 0) utf16++;
      else ansii++;
      const units = Math.abs(len);
      const nameStr = len < 0 ? p.subarray(q + 4, q + 4 + units * 2).toString('utf16le') : p.subarray(q + 4, q + 4 + units).toString('latin1');
      if (names.has(nameStr.replace(/\0+$/, ''))) dup++;
      names.add(nameStr.replace(/\0+$/, ''));
      q += 4 + (len < 0 ? units * 2 : units) + 20;
      const tl = p.readInt32LE(q);
      q += 4 + (tl < 0 ? -tl * 2 : tl);
    }
    files++;
  }
}
console.log(`files=${files} names: ansi=${ansii} utf16=${utf16} empty=${empty} duplicateNames=${dup}`);
