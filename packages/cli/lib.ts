// Shared helpers for the headless io CLI. Node only: pngjs for decoding, node:zlib for
// the binary index compressor, and the same core reader the browser uses.

import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { deflateSync } from 'node:zlib';
import {
  parseCharacterText,
  parseTextureIndexBinary,
  parseTextureIndexJson,
  toTopLeftOrigin,
  type CharacterProject,
  type TextureEntry,
  type TextureIndex,
} from '@smack/core';
import type { AtlasSource } from '../app/src/io/pixels';
import { encodePng } from '../app/src/io/png';

/** A character folder as the io layer consumes it. */
export interface LoadedFolder {
  dir: string;
  project: CharacterProject;
  /** Top-origin index; the folder's bottom-origin form has been converted. */
  index: TextureIndex;
  atlases: AtlasSource[];
  hadJsonIndex: boolean;
}

/** Compress one index block with real zlib, the way the shipped files do. */
export function deflateBlock(block: Uint8Array): Uint8Array {
  return new Uint8Array(deflateSync(block));
}

function readPng(file: string): AtlasSource {
  const png = PNG.sync.read(fs.readFileSync(file));
  return {
    width: png.width,
    height: png.height,
    data: new Uint8ClampedArray(png.data),
  };
}

/**
 * Load `<dir>` as a character: character.txt, the binary index (JSON fallback) and every
 * `atlasN.png` the index addresses. The index is converted to top-origin.
 */
export async function loadFolder(dir: string): Promise<LoadedFolder> {
  const projectText = fs.readFileSync(path.join(dir, 'character.txt'), 'utf8');
  const project = parseCharacterText(projectText).value;

  const binPath = path.join(dir, 'texturesDataBinary.txt');
  const jsonPath = path.join(dir, 'texturesData.txt');
  const hadJsonIndex = fs.existsSync(jsonPath);
  let index: TextureIndex;
  if (fs.existsSync(binPath)) {
    index = await parseTextureIndexBinary(new Uint8Array(fs.readFileSync(binPath)));
  } else if (hadJsonIndex) {
    index = parseTextureIndexJson(fs.readFileSync(jsonPath, 'utf8'));
  } else {
    throw new Error(`${dir}: no texturesDataBinary.txt or texturesData.txt`);
  }

  const atlases: AtlasSource[] = [];
  for (let i = 0; i < Math.max(1, index.numAtlases, 8); i++) {
    const file = path.join(dir, `atlas${i}.png`);
    if (!fs.existsSync(file)) {
      if (i < index.numAtlases) throw new Error(`${dir}: atlas${i}.png is missing but the index uses it`);
      break;
    }
    atlases.push(readPng(file));
  }
  const topOrigin = toTopLeftOrigin(
    index,
    atlases.map((page) => page.height),
  );
  return { dir, project, index: topOrigin, atlases, hadJsonIndex };
}

/** Write RGBA pixels as a PNG. */
export function writePng(file: string, source: AtlasSource): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encodePng(source));
}

/** Write an optional `preview.png` / `stockIcon.png` from the source folder, if present. */
export function readIfExists(file: string): AtlasSource | undefined {
  return fs.existsSync(file) ? readPng(file) : undefined;
}

/** Compare two entry lists after normalising both to top-origin integer rects. */
export function entryKey(entry: TextureEntry): string {
  return `${entry.name}|${entry.atlasIndex}|${entry.x}|${entry.y}|${entry.w}x${entry.h}|${entry.tag}`;
}

/** A compact, stable summary of an index for diffs. */
export function indexSummary(entries: readonly TextureEntry[]): string[] {
  return [...entries].map(entryKey).sort();
}

/** Human-readable byte count. */
export function bytes(n: number): string {
  return `${n.toLocaleString('en-US')} B`;
}

/** Exit with a message and code 1 without a stack trace. */
export function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
