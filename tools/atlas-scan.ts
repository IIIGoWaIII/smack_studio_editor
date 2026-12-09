// Survey every character folder: index forms, atlas sizes, entry counts, family counts,
// size histogram, JSON-vs-binary rect agreement. Usage: npx tsx tools/atlas-scan.ts
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readBinaryIndex, type RawEntry } from './textureIndexRaw';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data';

function pngSize(file: string): string {
  const b = readFileSync(file);
  if (b.readUInt32BE(0) !== 0x89504e47) return '?';
  return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
}

interface Folder {
  id: string;
  json: RawEntry[] | null;
  bin: RawEntry[] | null;
  blocks: number;
  atlases: string;
  tags: string;
}

const folders: Folder[] = [];
for (const group of ['Characters', 'Characters_special', 'Characters_template']) {
  const gdir = join(root, group);
  if (!existsSync(gdir)) continue;
  for (const name of readdirSync(gdir)) {
    const dir = join(gdir, name);
    if (!statSync(dir).isDirectory()) continue;
    const atlases = readdirSync(dir)
      .filter((f) => /^atlas\d+\.png$/.test(f))
      .sort()
      .map((f) => `${f}:${pngSize(join(dir, f))}`)
      .join(' ');
    let json: RawEntry[] | null = null;
    let bin: RawEntry[] | null = null;
    let blocks = 0;
    let tags = '';
    const jf = join(dir, 'texturesData.txt');
    const bf = join(dir, 'texturesDataBinary.txt');
    if (existsSync(jf)) {
      const raw = JSON.parse(readFileSync(jf, 'utf8')) as {
        textureEntryList: Array<Record<string, number | string>>;
        atlasTags?: string[];
      };
      json = raw.textureEntryList.map((e) => ({
        name: String(e.name),
        atlasIndex: Number(e.atlasIndex),
        x: Number(e.textureX),
        y: Number(e.textureY),
        w: Number(e.textureWidth),
        h: Number(e.textureHeight),
        tag: String(e.tag),
      }));
      tags = (raw.atlasTags ?? []).join(',');
    }
    if (existsSync(bf)) {
      try {
        const r = readBinaryIndex(readFileSync(bf));
        bin = r.entries;
        blocks = r.blocks;
      } catch (e) {
        console.log(`BIN FAIL ${group}/${name}: ${(e as Error).message}`);
      }
    }
    folders.push({ id: `${group}/${name}`, json, bin, blocks, atlases, tags });
  }
}

console.log('=== folders (json | bin | blocks | atlases | tags) ===');
for (const f of folders) {
  console.log(
    `${f.id} | ${f.json ? f.json.length : '-'} | ${f.bin ? f.bin.length : '-'} | ${f.blocks} | ${f.atlases} | ${f.tags}`,
  );
}

const fam: Record<string, number> = {};
const famFolders: Record<string, Set<string>> = {};
const sizes: Record<string, number> = {};
const sizeFam: Record<string, Set<string>> = {};
let total = 0;
const distinctNames = new Map<string, Set<string>>();
for (const f of folders) {
  const entries = f.bin ?? f.json;
  if (!entries) continue;
  for (const e of entries) {
    total++;
    let k = 'other';
    if (/_scaledUp_[01]$/.test(e.name)) k = 'Layer*_scaledUp_<side>';
    else if (/_depth_[01]$/.test(e.name)) k = 'Layer*_depth_<side>';
    else if (/_boneWeight_[01]$/.test(e.name)) k = 'Layer*_boneWeight_<side>';
    else if (/^Baked_Animation_/.test(e.name)) k = 'Baked_Animation_<anim>_<frame>';
    else if (/^staticSprite/.test(e.name)) k = 'staticSprite*';
    else if (/^(Layer|AnimRig)/.test(e.name) && /_[01]$/.test(e.name)) k = 'Layer*_<config>_<side>';
    else if (/^Sprite/.test(e.name)) k = 'Sprite*';
    fam[k] = (fam[k] ?? 0) + 1;
    (famFolders[k] ??= new Set()).add(f.id);
    const s = `${e.w}x${e.h}`;
    sizes[s] = (sizes[s] ?? 0) + 1;
    (sizeFam[s] ??= new Set()).add(k);
    if (!distinctNames.has(k)) distinctNames.set(k, new Set());
    distinctNames.get(k)!.add(e.name);
  }
}
console.log(`\n=== totals: ${folders.length} folders, ${total} entries ===`);
console.log('\n=== families ===');
for (const [k, v] of Object.entries(fam).sort((a, b) => b[1] - a[1]))
  console.log(`${k}=${v} in ${famFolders[k]!.size} folders, ${distinctNames.get(k)!.size} distinct names`);
console.log('\n=== sizes top 20 ===');
for (const [k, v] of Object.entries(sizes).sort((a, b) => b[1] - a[1]).slice(0, 20))
  console.log(`${k}=${v} [${[...sizeFam[k]!].join(' ')}]`);
console.log(`distinct sizes=${Object.keys(sizes).length} 256x256=${sizes['256x256'] ?? 0} 512x512=${sizes['512x512'] ?? 0} 128x128=${sizes['128x128'] ?? 0} 256x512=${sizes['256x512'] ?? 0}`);
let maxW = 0;
let maxH = 0;
let over256 = 0;
let widest = '';
for (const f of folders) {
  const entries = f.bin ?? f.json;
  if (!entries) continue;
  for (const e of entries) {
    if (e.w > maxW) {
      maxW = e.w;
      widest = `${f.id}:${e.name} ${e.w}x${e.h}`;
    }
    if (e.h > maxH) maxH = e.h;
    if (e.w > 256 || e.h > 256) over256++;
  }
}
console.log(`maxW=${maxW} maxH=${maxH} entries wider or taller than 256: ${over256} (widest ${widest})`);
console.log(
  `layer-canvas 256x256 by family: ${Object.entries(sizes).length ? '' : ''}`,
);
const cell256: Record<string, number> = {};
for (const f of folders) {
  const entries = f.bin ?? f.json;
  if (!entries) continue;
  for (const e of entries) {
    if (e.w !== 256 || e.h !== 256) continue;
    const k = /_scaledUp_/.test(e.name) ? 'scaledUp' : /_depth_/.test(e.name) ? 'depth' : /_boneWeight_/.test(e.name) ? 'boneWeight' : 'albedo';
    cell256[k] = (cell256[k] ?? 0) + 1;
  }
}
console.log(`256x256 by family: ${JSON.stringify(cell256)}`);

// atlasIndex distribution
const perAtlas: Record<string, number> = {};
for (const f of folders) {
  const entries = f.bin ?? f.json;
  if (!entries) continue;
  for (const e of entries) perAtlas[String(e.atlasIndex)] = (perAtlas[String(e.atlasIndex)] ?? 0) + 1;
}
console.log(`atlasIndex distribution: ${JSON.stringify(perAtlas)}`);

console.log('\n=== json vs bin ===');
for (const f of folders) {
  if (!f.json || !f.bin) continue;
  const jm = new Map(f.json.map((e) => [e.name, e]));
  let same = 0;
  let diff = 0;
  const ex: string[] = [];
  for (const b of f.bin) {
    const j = jm.get(b.name);
    if (!j) continue;
    // binary y is from the bottom of a 4096 atlas
    const top = 4096 - b.y - b.h;
    const ok = j.x === b.x && j.w === b.w && j.h === b.h && j.atlasIndex === b.atlasIndex;
    if (ok) same++;
    else {
      diff++;
      if (ex.length < 5) ex.push(`${b.name} json=(a${j.atlasIndex},${j.x},${j.y},${j.w},${j.h}) bin=(a${b.atlasIndex},${b.x},${b.y},${b.w},${b.h}) binTop=${top}`);
    }
  }
  console.log(`${f.id}: json=${f.json.length} bin=${f.bin.length} rectSame=${same} rectDiff=${diff}`);
  for (const s of ex) console.log(`   ${s}`);
}
