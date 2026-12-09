// Which frames does the bake cover, and does the hole match empty-content spans or loop points?
import { readFileSync } from 'node:fs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

async function analyse(c: string, animName: string) {
  const dir = `${root}/${c}`;
  const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8')) as any;
  const idx = toTopLeftOrigin(await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))), [4096, 4096]);
  const ai = doc.animations.findIndex((a: any) => a.name === animName);
  const a = doc.animations[ai];
  const keys: number[] = a.animationRigKeyframesDict_keys;
  const values: any[] = a.animationRigKeyframesDict_values;
  const empties = keys.filter((k, i) => !(values[i].contentList?.length));
  const baked: number[] = [];
  for (let f = 0; f < a.numFrames; f++) if (idx.byName.has(`Baked_Animation_${ai}_${f}`)) baked.push(f);
  // holes in the bake
  const holes: string[] = [];
  let run: number[] = [];
  for (let f = 0; f < a.numFrames; f++) {
    if (!baked.includes(f)) run.push(f);
    else if (run.length) { holes.push(run[0] === run[run.length - 1] ? `${run[0]}` : `${run[0]}..${run[run.length - 1]}`); run = []; }
  }
  if (run.length) holes.push(run[0] === run[run.length - 1] ? `${run[0]}` : `${run[0]}..${run[run.length - 1]}`);
  // loop actions
  const loops: string[] = [];
  const ak: number[] = a.actionKeyframesDict_keys ?? [];
  const av: any[] = a.actionKeyframesDict_values ?? [];
  for (let i = 0; i < ak.length; i++) {
    const v = av[i];
    const s = JSON.stringify(v);
    if (/GoToAndPlay/i.test(s)) {
      const content = v.contentList?.[0] ?? {};
      loops.push(`f${ak[i]}: ${s.slice(0, 220)}`);
    }
  }
  console.log(`\n### ${c} ${animName} numFrames=${a.numFrames}`);
  console.log(` rig keys: ${keys.join(',')}`);
  console.log(` empty-content keys: ${empties.join(',') || 'none'}`);
  console.log(` baked frames: ${baked.length} ${baked.length > 40 ? baked.slice(0, 20).join(',') + ' ... ' + baked.slice(-10).join(',') : baked.join(',')}`);
  console.log(` bake holes: ${holes.join(' | ') || 'none'}`);
  console.log(` GoToAndPlay actions: ${loops.join('  ') || 'none'}`);
}

await analyse('Antagon', 'Idle');
await analyse('Katsuro', 'Walk');
await analyse('Nimbi', 'Idle');
await analyse('Ari', 'Idle');
