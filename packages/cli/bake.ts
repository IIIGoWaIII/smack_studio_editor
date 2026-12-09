// Bake one animation headlessly and write the result as a small atlas + index, so the
// bake pipeline can be inspected without the editor.
//
//   npx tsx packages/cli/bake.ts "D:/.../Characters/Ari" 11
//   npx tsx packages/cli/bake.ts "D:/.../Characters/Ari" 11 512 --out packages/cli/out/ari-bake
//
// Output: atlasN.png pages (tag Battle), texturesDataBinary.txt, bakedKeyframes.json.

import fs from 'node:fs';
import path from 'node:path';
import { toBottomOrigin } from '../app/src/io/atlasIndex';
import { encodeTextureIndexBinary } from '../app/src/io/atlasIndex';
import { bakeAnimation } from '../app/src/io/bake';
import { packIntoAtlas, type PackCell } from '../app/src/io/atlasPack';
import { bytes, deflateBlock, fail, loadFolder, writePng } from './lib';

function argValue(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dir = args[0];
  const animIndex = Number(args[1]);
  if (!dir || !Number.isInteger(animIndex)) {
    fail('usage: npx tsx packages/cli/bake.ts <character-folder> <animIndex> [cellSize] [--out dir]');
  }
  const cellSize = Number(argValue(args, '--cell') ?? args[2] ?? 256) === 512 ? 512 : 256;
  const outDir =
    argValue(args, '--out') ??
    path.join('packages', 'cli', 'out', `${path.basename(path.resolve(dir))}-bake-${animIndex}`);

  const loaded = await loadFolder(dir);
  const anim = loaded.project.animations[animIndex];
  if (!anim) fail(`${dir}: no animation at index ${animIndex} (0..${loaded.project.animations.length - 1})`);

  console.log(`baking        ${anim.name} (animations[${animIndex}], ${anim.numFrames} frames) at ${cellSize} px`);
  const result = bakeAnimation(loaded.project, loaded.index, loaded.atlases, anim, {
    cellSize,
    kind: 'albedo',
    animIndex,
  });
  for (const warning of result.warnings) console.log(`warning:      ${warning}`);

  const cells: PackCell[] = result.sprites.map((sprite) => ({
    key: sprite.name,
    width: sprite.bitmap.width,
    height: sprite.bitmap.height,
    bitmap: sprite.bitmap,
    tag: 'Battle',
  }));
  const packed = packIntoAtlas(cells, { pageSize: 4096, cellSize, tag: 'Battle' });

  fs.mkdirSync(outDir, { recursive: true });
  for (let i = 0; i < packed.pages.length; i++) {
    writePng(path.join(outDir, `atlas${i}.png`), packed.pages[i]!);
  }
  const heights = packed.pages.map((page) => page.height);
  const bottom = toBottomOrigin(packed.entries, heights);
  fs.writeFileSync(
    path.join(outDir, 'texturesDataBinary.txt'),
    encodeTextureIndexBinary(bottom, packed.pages.length, ['Battle'], { compress: deflateBlock }),
  );
  const keyframes = {
    bakedSpriteKeyframesDict_keys: result.sprites.map((sprite) => sprite.frame),
    bakedSpriteKeyframesDict_values: result.bakedKeyframes,
    uniqueIds: result.sprites.length,
    skippedFrames: result.skipped,
  };
  fs.writeFileSync(path.join(outDir, 'bakedKeyframes.json'), JSON.stringify(keyframes, null, '\t'));

  const painted = result.cells.reduce((sum, cell) => sum + cell.width * cell.height, 0);
  console.log(`baked         ${result.cells.length} frames (${result.skipped.length} empty, skipped)`);
  console.log(`pixels        ${painted.toLocaleString('en-US')} across ${packed.pages.length} page(s)`);
  console.log(`first keys    ${JSON.stringify(result.bakedKeyframes.slice(0, 4))}`);
  console.log(`atlas bytes   ${bytes(packed.pages.reduce((sum, page) => sum + page.data.length, 0))}`);
  console.log(`wrote         ${path.resolve(outDir)}`);
}

void main();
