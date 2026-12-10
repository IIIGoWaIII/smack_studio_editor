// Geometry comparison for the Eben overlay case vs a frame where `top` wins (Katsuro Up strong@0).
// Prints each sprite cell's authored rect inside the 256 canvas under both origins, alongside the
// rig art's own bbox, so a discriminator can be read off the numbers instead of guessed.
//
// Run: npx tsx tools/sprite-anchor-probe.ts
import { readFileSync } from 'node:fs';
import { buildFrameDraw, parseTextureIndexBinary, toTopLeftOrigin } from '../packages/core/src/index';
import type { CharacterProject } from '../packages/core/src/format';

const base = 'D:/Games/SteamLibrary/steamapps/common/Smack Studio/SmackStudio/Data/Characters';

async function probe(char: string, animName: string, frames: number[]) {
  const dir = `${base}/${char}`;
  const project = JSON.parse(readFileSync(`${dir}/character.txt`, 'utf8')) as CharacterProject;
  const index = toTopLeftOrigin(
    await parseTextureIndexBinary(new Uint8Array(readFileSync(`${dir}/texturesDataBinary.txt`))),
    [4096, 4096, 4096, 4096],
  );
  const anim = project.animations.find((a) => a.name === animName)!;
  console.log(`\n${char} ${animName}: numFrames ${anim.numFrames}, staticSpriteSheets ${anim.staticSpriteSheets?.length ?? 0}, spriteTimelines ${anim.animationTimelines.filter((t) => t.timelineType === 'Sprite').map((t) => `${t.timelineId}${t.isEffectLayer ? ':effect' : ''}${t.enabledInGame ? '' : ':off'}`).join(',')}`);
  for (const frame of frames) {
    const keys = anim.spriteKeyframesDict_keys ?? [];
    let ki = -1;
    for (let i = 0; i < keys.length; i++) if (keys[i]! <= frame) ki = i;
    if (ki < 0) {
      console.log(`  f${frame}: no sprite key`);
      continue;
    }
    const draw = buildFrameDraw(project, index, anim, frame, { side: 0, kind: 'albedo', canvasSize: 26, restPose: false } as any);
    const sprites = draw?.sprites ?? [];
    const layers = sprites.filter((s) => !s.layerId.startsWith('sprite:'));
    const rigY0 = layers.length ? Math.min(...layers.map((s) => s.centerY - s.height / 2)) : NaN;
    const rigY1 = layers.length ? Math.max(...layers.map((s) => s.centerY + s.height / 2)) : NaN;
    const cells = (anim.spriteKeyframesDict_values?.[ki]?.contentList ?? []).filter(Boolean) as any[];
    for (const c of cells) {
      const h = c.packedHeight as number;
      const top0 = c.packedTopLeftYOffset as number;
      const flip0 = 256 - c.packedTopLeftYOffset - h;
      // cell-space y -> rig y: (128 - y) * 26/256
      const toRig = (y: number) => ((128 - y) * 26) / 256;
      console.log(
        `  f${frame} cell${c.cellIndex} h${h} offY${c.packedTopLeftYOffset} ` +
          `top ${top0}..${top0 + h} (rig ${toRig(top0 + h).toFixed(1)}..${toRig(top0).toFixed(1)}) ` +
          `flip ${flip0}..${flip0 + h} (rig ${toRig(flip0 + h).toFixed(1)}..${toRig(flip0).toFixed(1)}) ` +
          `rig ${Number.isFinite(rigY0) ? rigY0.toFixed(1) + '..' + rigY1.toFixed(1) : 'none'}`,
      );
    }
  }
}

await probe('Eben & Flo', 'Side strong', [6, 7, 8, 9, 10, 11, 12, 13]);
await probe('Katsuro', 'Up strong', [0]);
await probe('Lotus', 'Idle', [0]);
