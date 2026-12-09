// Per-folder atlas detail: families by atlas/tag/size, grid alignment, packing density,
// and overlap check. Usage: npx tsx tools/atlas-detail.ts <folder> [<folder>...]
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { readBinaryIndex, type RawEntry } from './textureIndexRaw';

const folders = process.argv.slice(2);
const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data';

function load(dir: string): RawEntry[] {
  const bf = join(dir, 'texturesDataBinary.txt');
  if (existsSync(bf)) return readBinaryIndex(readFileSync(bf)).entries;
  const jf = join(dir, 'texturesData.txt');
  const raw = JSON.parse(readFileSync(jf, 'utf8'));
  return raw.textureEntryList.map((e: any) => ({
    name: e.name,
    atlasIndex: e.atlasIndex,
    x: e.textureX,
    y: e.textureY,
    w: e.textureWidth,
    h: e.textureHeight,
    tag: e.tag,
  }));
}

for (const f of folders) {
  const dir = f.includes(':') ? f : join(root, 'Characters', f);
  const entries = load(dir);
  console.log(`\n### ${f} entries=${entries.length}`);

  const famOf = (n: string): string => {
    if (/_scaledUp_[01]$/.test(n)) return 'scaledUp';
    if (/_depth_[01]$/.test(n)) return 'depth';
    if (/_boneWeight_[01]$/.test(n)) return 'boneWeight';
    if (/_[01]$/.test(n)) return 'albedo';
    if (/^Baked_Animation_/.test(n)) return 'baked';
    if (/^staticSprite/.test(n)) return 'staticSprite';
    return 'other';
  };

  const fam: Record<string, RawEntry[]> = {};
  for (const e of entries) (fam[famOf(e.name)] ??= []).push(e);

  for (const [k, list] of Object.entries(fam)) {
    const atlases = [...new Set(list.map((e) => e.atlasIndex))].sort();
    const sizes = [...new Set(list.map((e) => `${e.w}x${e.h}`))];
    const tags = [...new Set(list.map((e) => e.tag))];
    const area = list.reduce((a, e) => a + e.w * e.h, 0);
    console.log(
      `  ${k}: n=${list.length} atlases=${atlases.join('/')} tags=${tags.join('/')} sizes=${sizes.slice(0, 6).join(',')}${sizes.length > 6 ? ` (+${sizes.length - 6})` : ''} area=${area}`,
    );
    console.log(`     names: ${list.slice(0, 3).map((e) => e.name).join(', ')}`);
    if (list.length > 3) console.log(`     also: ${list.slice(-2).map((e) => e.name).join(', ')}`);
  }

  // 256-grid alignment and extents per atlas
  for (const a of [...new Set(entries.map((e) => e.atlasIndex))].sort()) {
    const list = entries.filter((e) => e.atlasIndex === a);
    const gx = list.filter((e) => e.x % 256 === 0).length;
    const gy = list.filter((e) => e.y % 256 === 0).length;
    const maxX = Math.max(...list.map((e) => e.x + e.w));
    const maxY = Math.max(...list.map((e) => e.y + e.h));
    console.log(
      `  atlas${a}: n=${list.length} x%256=0:${gx} y%256=0:${gy} extent=${maxX}x${maxY} (binary y is bottom-origin)`,
    );
  }

  // overlap among 256x256 entries only, per atlas
  for (const a of [...new Set(entries.map((e) => e.atlasIndex))].sort()) {
    const big = entries.filter((e) => e.atlasIndex === a && e.w === 256 && e.h === 256);
    let overlaps = 0;
    for (let i = 0; i < big.length; i++)
      for (let j = i + 1; j < big.length; j++) {
        const p = big[i]!, q = big[j]!;
        if (p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h) overlaps++;
      }
    console.log(`  atlas${a}: 256x256 entries=${big.length} pairwiseOverlaps=${overlaps}`);
  }

  // distinct layer ids and config counts
  const layerIds = new Map<string, Set<number>>();
  for (const e of entries) {
    const m = /^(.*?)_(\d+)_(scaledUp_|depth_|boneWeight_)?([01])$/.exec(e.name);
    if (!m) continue;
    const id = m[1]!;
    const cfg = Number(m[2]);
    if (!layerIds.has(id)) layerIds.set(id, new Set());
    layerIds.get(id)!.add(cfg);
  }
  console.log(`  layer ids=${layerIds.size} configsPerLayer=${[...layerIds.values()].map((s) => s.size).join(',')}`);
  console.log(`  sprite keyframe sample names: ${entries.filter((e) => /^staticSprite/.test(e.name)).slice(0, 4).map((e) => `${e.name}@a${e.atlasIndex}(${e.x},${e.y},${e.w}x${e.h})`).join(' ')}`);
}
void readdirSync;
