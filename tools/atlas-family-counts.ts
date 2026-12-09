// Count atlas index families across all 16 characters, and confirm which index forms
// ship. Evidence for the atlas document.
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { parseTextureIndexBinary, parseTextureIndexJson } from '../packages/core/src/textureIndex';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';
const fam = (n: string) =>
  /^Layer\d+_\d+_scaledUp_[01]$/.test(n)
    ? 'layer.scaledUp'
    : /^Layer\d+_\d+_depth_[01]$/.test(n)
      ? 'layer.depth'
      : /^Layer\d+_\d+_boneWeight_[01]$/.test(n)
        ? 'layer.boneWeight'
        : /^Layer\d+_\d+_[01]$/.test(n)
          ? 'layer.albedo'
          : /^staticSprite_/.test(n)
            ? 'staticSprite'
            : /^Baked_Animation_/.test(n)
              ? 'baked'
              : n.startsWith('Layer')
                ? 'layer.other'
                : 'other';

const totals = new Map<string, number>();
const rows: string[] = [];
for (const name of readdirSync(root)) {
  const dir = `${root}/${name}`;
  const bin = `${dir}/texturesDataBinary.txt`;
  const json = `${dir}/texturesData.txt`;
  if (!existsSync(bin)) {
    rows.push(`${name.padEnd(12)} no binary index`);
    continue;
  }
  const idx = await parseTextureIndexBinary(new Uint8Array(readFileSync(bin)));
  const counts = new Map<string, number>();
  for (const e of idx.entries) {
    const f = fam(e.name);
    counts.set(f, (counts.get(f) ?? 0) + 1);
    totals.set(f, (totals.get(f) ?? 0) + 1);
  }
  const atlases = new Set(idx.entries.map((e) => e.atlasIndex));
  rows.push(
    `${name.padEnd(12)} total=${String(idx.entries.length).padStart(6)} atlases=${[...atlases].sort().join('/')} json=${existsSync(json) ? 'yes' : 'no'} ` +
      [...counts.entries()].sort().map(([k, v]) => `${k}=${v}`).join(' '),
  );
}
console.log(rows.join('\n'));
console.log('\ntotals:', [...totals.entries()].sort().map(([k, v]) => `${k}=${v}`).join(' '));

// JSON vs binary disagreement on one character that ships both.
for (const name of readdirSync(root)) {
  const dir = `${root}/${name}`;
  if (!existsSync(`${dir}/texturesData.txt`)) continue;
  const j = parseTextureIndexJson(readFileSync(`${dir}/texturesData.txt`, 'utf8'));
  const b = await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`)));
  let same = 0;
  let diff = 0;
  for (const [n, e] of j.byName) {
    const o = b.byName.get(n);
    if (!o) continue;
    if (o.x === e.x && o.y === e.y && o.w === e.w && o.h === e.h) same++;
    else diff++;
  }
  console.log(`\n${name}: json=${j.entries.length} binary=${b.entries.length} sameRect=${same} diffRect=${diff}`);
  break;
}
