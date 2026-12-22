// Repack a character between the 256 and 512 canvases and write the result as a folder.
//
//   npx tsx packages/cli/repack.ts "D:/.../Characters/Ari" 256 512 --out packages/cli/out/ari-512
//
// The document's canvas-pixel fields are rescaled together with the pixels; 256 -> 512
// uses nearest neighbour (no invented detail), 512 -> 256 uses a box filter (matching the
// shipped plain/scaledUp pair).

import fs from 'node:fs';
import path from 'node:path';
import { repackForCanvasSize, type CellSize } from '../app/src/io/atlasPack';
import { buildCharacterFolder } from '../app/src/io/characterFolder';
import { deflateBlock, fail, loadFolder, readIfExists } from './lib';

function argValue(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

function cellSize(value: string | undefined, fallback: CellSize): CellSize {
  if (value === undefined) return fallback;
  if (value === '256' || value === '512') return Number(value) as CellSize;
  fail(`canvas size must be 256 or 512, got "${value}"`);
}

function writeFiles(dir: string, files: Map<string, Uint8Array | string>): void {
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, data] of files) {
    fs.writeFileSync(path.join(dir, name), typeof data === 'string' ? data : Buffer.from(data));
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dir = args[0];
  if (!dir) fail('usage: npx tsx packages/cli/repack.ts <character-folder> <from> <to> [--out dir]');
  const from = cellSize(args[1], 256);
  const to = cellSize(args[2], 512);
  const outDir =
    argValue(args, '--out') ?? path.join('packages', 'cli', 'out', `${path.basename(path.resolve(dir))}-${to}`);

  const loaded = await loadFolder(dir);
  console.log(`source        ${loaded.dir} (${loaded.index.entries.length} records, ${loaded.atlases.length} page(s))`);
  console.log(`canvas        ${from} -> ${to}`);

  const repacked = repackForCanvasSize(
    { index: loaded.index, atlases: loaded.atlases },
    loaded.project,
    from,
    to,
  );
  for (const warning of repacked.warnings) console.log(`warning:      ${warning}`);
  console.log(`resampled     ${repacked.resampled.length} cell(s)`);
  console.log(`packed        ${repacked.entries.length} records on ${repacked.pages.length} page(s)`);
  console.log(
    `canvas fields ${JSON.stringify(repacked.factors)} (canvasPixels ${repacked.factors.canvasPixels}x)`,
  );

  const files = buildCharacterFolder({
    project: repacked.project,
    index: repacked.index,
    atlases: repacked.pages,
    hadJsonIndex: loaded.hadJsonIndex,
    compress: deflateBlock,
    preview: readIfExists(path.join(loaded.dir, 'preview.png')),
    stockIcon: readIfExists(path.join(loaded.dir, 'stockIcon.png')),
  });
  for (const dir of ['CustomSounds', 'Projectiles', 'Spritesheets']) {
    const source = path.join(loaded.dir, dir);
    if (fs.existsSync(source)) fs.cpSync(source, path.join(outDir, dir), { recursive: true });
  }
  writeFiles(outDir, files);
  console.log(`files         ${[...files.keys()].join(', ')}`);
  console.log(`wrote         ${path.resolve(outDir)}`);
}

void main();
