// Dump bake rects, bakedSprite x/y motion, and sprite-timeline content for the failing frames.
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/textureIndex';

const root = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

async function go(charName: string, animName: string, frames: number[]) {
  const dir = `${root}/${charName}`;
  const doc = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8')) as any;
  const idx = toTopLeftOrigin(await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))), [4096, 4096]);
  const a = doc.animations.find((x: any) => x.name === animName);
  const ai = doc.animations.indexOf(a);
  const bsK = a.bakedSpriteKeyframesDict_keys as number[];
  const bsV = a.bakedSpriteKeyframesDict_values as any[];
  console.log(`\n### ${charName} ${animName} (index ${ai})`);
  // bakedSprite x/y over a window
  const win = bsK.filter((k) => frames.length && k >= Math.min(...frames) - 4 && k <= Math.max(...frames) + 4);
  for (const k of win) {
    const i = bsK.indexOf(k);
    console.log(`  bakedSprite f${k}: x=${bsV[i].x} y=${bsV[i].y}`);
  }
  for (const f of frames) {
    const e = idx.byName.get(`Baked_Animation_${ai}_${f}`);
    if (!e) { console.log(`  f${f}: no bake cell`); continue; }
    const png = PNG.sync.read(readFileSync(`${dir}/atlas${e.atlasIndex}.png`));
    let n = 0;
    for (let y = 0; y < e.h; y++)
      for (let x = 0; x < e.w; x++)
        if (png.data[((e.y + y) * png.width + (e.x + x)) * 4 + 3]! > 8) n++;
    console.log(`  bake f${f}: rect ${e.w}x${e.h} opaque=${n}`);
  }
  // sprite timelines content at those frames
  const spriteTls = a.animationTimelines.filter((t: any) => t.timelineType === 'Sprite');
  const sk: number[] = a.spriteKeyframesDict_keys;
  const st: number[] = a.spriteKeyframesDict_timelineIds;
  const sv: any[] = a.spriteKeyframesDict_values;
  console.log(`  sprite timelines: ${spriteTls.map((t: any) => `${t.timelineId}:${t.name}${t.isEffectLayer ? '(effect)' : ''}`).join(' ')}`);
  for (const f of frames) {
    for (let i = 0; i < sk.length; i++) {
      if (sk[i] !== f) continue;
      const v = sv[i];
      const tl = spriteTls.find((t: any) => t.timelineId === st[i]);
      const sum = (v.contentList ?? []).map((c: any) => Object.keys(c).join('+')).join(' | ');
      console.log(`   sprite f${f} tid=${st[i]} (${tl?.name}): tweenDisabled=${v.tweenDisabled} contents=[${sum}]`);
      for (const c of v.contentList ?? []) {
        const keys2 = Object.keys(c);
        const texFields = keys2.filter((k) => /uniqueId|staticSprite|texture|sprite/i.test(k));
        console.log(`     ${texFields.map((k) => `${k}=${JSON.stringify(c[k]).slice(0, 80)}`).join(' ')}`);
      }
    }
  }
}

await go('Katsuro', 'Walk', [96, 98, 99, 100, 102, 105, 110]);
await go('Eben & Flo', 'Side strong', [8, 10, 12]);
await go('Ari', 'Idle', [0]);
