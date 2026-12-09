// Probe 4: which baked frames exist per character, the bakedSprite dict, and
// whether the baked frame list covers frames our sampler blanks (empty contentList).
import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';
import { PNG } from 'pngjs';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

async function indexOf(dir: string) {
  const raw = await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`)));
  const heights = [0, 1].map(() => 4096);
  return toTopLeftOrigin(raw, heights);
}

for (const c of ['Ari', 'Antagon', 'Nimbi', 'Katsuro']) {
  const dir = `${root}/${c}`;
  const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8')) as any;
  const idx = await indexOf(dir);
  const baked = idx.entries.filter((e) => e.name.startsWith('Baked_Animation_'));
  // group by animation number
  const byAnim = new Map<number, number[]>();
  for (const e of baked) {
    const m = /^Baked_Animation_(\d+)_(\d+)$/.exec(e.name);
    if (!m) continue;
    const a = Number(m[1]);
    if (!byAnim.has(a)) byAnim.set(a, []);
    byAnim.get(a)!.push(Number(m[2]));
  }
  // map anim index -> name. The baked index likely matches animations[] order.
  const order = doc.animations.map((a: any, i: number) => `${i}:${a.name}`);
  console.log(`\n${c}: ${baked.length} baked cells, ${byAnim.size} animations with bakes`);
  const interesting = c === 'Ari' ? ['Walk', 'Idle'] : c === 'Antagon' ? ['Idle'] : c === 'Katsuro' ? ['Walk'] : ['Idle'];
  for (const nm of interesting) {
    const i = doc.animations.findIndex((a: any) => a.name === nm);
    const frames = byAnim.get(i) ?? [];
    const sorted = frames.sort((a, b) => a - b);
    console.log(` ${nm} (index ${i}): ${sorted.length} baked frames ${sorted.length > 60 ? sorted.slice(0, 30).join(',') + '...' : sorted.join(',')}`);
    // rig keys and empty contents for this anim
    const anim = doc.animations[i];
    const keys = anim.animationRigKeyframesDict_keys as number[];
    const values = anim.animationRigKeyframesDict_values as any[];
    const empties = keys.filter((k, i2) => !values[i2].contentList?.length);
    console.log(`   rig keys: ${keys.length}, empty-content keys: ${empties.join(',') || 'none'}, numFrames=${anim.numFrames}`);
    // bakedSprite dict for this anim
    const bsKeys = anim.bakedSpriteKeyframesDict_keys as number[] | undefined;
    if (bsKeys) {
      console.log(`   bakedSprite keys: ${bsKeys.length}, range ${Math.min(...bsKeys)}..${Math.max(...bsKeys)}`);
      const i0 = anim.bakedSpriteKeyframesDict_values[0];
      console.log(`   bakedSprite value[0]: ${JSON.stringify(i0).slice(0, 260)}`);
    }
  }
}
