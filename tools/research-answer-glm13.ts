// GoToAndPlay loop targets for the four animations, and whether the bake at an empty-key
// frame equals the previous frame's bake (hold) or something else.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

async function loops(c: string, animName: string) {
  const dir = `${root}/${c}`;
  const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8')) as any;
  const a = doc.animations.find((x: any) => x.name === animName);
  const ak: number[] = a.actionKeyframesDict_keys ?? [];
  const av: any[] = a.actionKeyframesDict_values ?? [];
  console.log(`\n${c} ${animName}:`);
  for (let i = 0; i < ak.length; i++) {
    const v = av[i];
    const s = JSON.stringify(v);
    if (!/GoToAndPlay/i.test(s)) continue;
    const c0 = v.contentList?.[0] ?? {};
    console.log(`  f${ak[i]}: int=${JSON.stringify(c0.intParams)} str=${JSON.stringify(c0.stringParams)} bool=${JSON.stringify(c0.boolParams)} enabled=${c0.enabled}`);
  }
}
await loops('Antagon', 'Idle');
await loops('Katsuro', 'Walk');
await loops('Nimbi', 'Idle');
await loops('Ari', 'Idle');

// pixel-diff bakes around the empty keys: Antagon 100 vs 101 vs 102; 215 vs 216; Katsuro 30 vs 31 vs 32; 76 vs 77 vs 78; Nimbi 67 vs 68 vs 69
async function diff(c: string, animName: string, frames: number[]) {
  const dir = `${root}/${c}`;
  const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8')) as any;
  const idx = toTopLeftOrigin(await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))), [4096, 4096]);
  const ai = doc.animations.findIndex((a: any) => a.name === animName);
  const cells: Array<[number, Uint8Array, number, number]> = [];
  for (const f of frames) {
    const e = idx.byName.get(`Baked_Animation_${ai}_${f}`);
    if (!e) { console.log(`  f${f}: no bake`); continue; }
    const png = PNG.sync.read(readFileSync(`${dir}/atlas${e.atlasIndex}.png`));
    const buf = new Uint8Array(e.w * e.h * 4);
    for (let y = 0; y < e.h; y++)
      for (let x = 0; x < e.w; x++) {
        const s = ((e.y + y) * png.width + (e.x + x)) * 4;
        buf.set([png.data[s]!, png.data[s + 1]!, png.data[s + 2]!, png.data[s + 3]!], (y * e.w + x) * 4);
      }
    cells.push([f, buf, e.w, e.h]);
  }
  for (let i = 1; i < cells.length; i++) {
    const [f1, b1, w1, h1] = cells[i - 1]!;
    const [f2, b2, w2, h2] = cells[i]!;
    if (w1 !== w2 || h1 !== h2) { console.log(`  f${f1} vs f${f2}: different dims ${w1}x${h1} vs ${w2}x${h2}`); continue; }
    let diffPx = 0;
    for (let j = 0; j < b1.length; j += 4) {
      if (b1[j] !== b2[j] || b1[j + 1] !== b2[j + 1] || b1[j + 2] !== b2[j + 2] || b1[j + 3] !== b2[j + 3]) diffPx++;
    }
    console.log(`  f${f1} vs f${f2}: ${diffPx} differing px of ${b1.length / 4}`);
  }
}
console.log('\nAntagon Idle bake diffs around empty key 101 and tail 216:');
await diff('Antagon', 'Idle', [100, 101, 102, 134, 215, 216]);
console.log('\nKatsuro Walk bake diffs around empty keys 31 and 77:');
await diff('Katsuro', 'Walk', [30, 31, 32, 39, 76, 77, 78, 99]);
console.log('\nNimbi Idle bake diffs around empty key 68:');
await diff('Nimbi', 'Idle', [67, 68, 69]);
