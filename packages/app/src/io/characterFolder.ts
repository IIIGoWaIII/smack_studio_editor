import { zipSync, strToU8 } from 'fflate';
// Writing a loadable character folder.
//
// Order is the contract (`docs/features/12-import-export-baking.md`): pixels first, then
// the index that addresses them, then the document that references the index by name,
// then derived previews. `buildCharacterFolder` assembles exactly that set:
//
//   character.txt            exportCharacter(project, doc)
//   atlasN.png               one per page, encoded by `encodePng`
//   texturesDataBinary.txt   encodeTextureIndexBinary (bottom-origin y, zlib blocks)
//   texturesData.txt         only when the source folder shipped one
//   preview.png              caller image, or an empty placeholder the game regenerates
//   stockIcon.png            caller image, or an empty placeholder the game regenerates
//
// Everything is validated before a single byte is produced, so a half-written folder
// never reaches the file system.

import {
  exportCharacter,
  textureName,
  type CharacterProject,
  type JsonDoc,
  type TextureEntry,
  type TextureIndex,
} from '@smack/core';
import {
  encodeTextureIndexBinary,
  encodeTextureIndexJson,
  toBottomOrigin,
  type BlockCompressor,
} from './atlasIndex';
import type { AtlasSource, PixelInput } from './pixels';
import { createImage, toPixels } from './pixels';
import { encodePng } from './png';

export interface CharacterFolderInput {
  project: CharacterProject;
  /** Index rects must be top-origin (`yFromBottom === false`). */
  index: TextureIndex;
  /** Page pixels, in `atlasIndex` order. */
  atlases: readonly PixelInput[];
  /** True when the source folder shipped a `texturesData.txt`; the writer then regenerates it. */
  hadJsonIndex?: boolean;
  /** Source document, so number lexemes and key order survive the export. */
  doc?: JsonDoc<CharacterProject>;
  /** Compressor for each <=128 KiB index block. Node passes `deflateSync`. */
  compress?: BlockCompressor;
  /** Preview image; omit to write an empty placeholder. */
  preview?: PixelInput;
  /** Stock icon image; omit to write an empty placeholder. */
  stockIcon?: PixelInput;
}

export interface FolderValidationReport {
  /** Problems that would produce an unloadable folder. */
  errors: string[];
  /** Suspicious but loadable states, each with the measured reason. */
  warnings: string[];
}

/** A folder ready to write: file name -> bytes (images/index) or text (character.txt). */
export type CharacterFolder = Map<string, Uint8Array | string>;

const LAYER_KINDS = ['albedo', 'scaledUp', 'depth', 'boneWeight'] as const;
const FRAME_KEY_RE = /Keyframes?Dict_keys$/;

function pageOf(atlases: readonly AtlasSource[], index: number): AtlasSource | undefined {
  return atlases[index];
}

/** True when any pixel in a rect has non-zero RGB; depth maps are black outside the art. */
function hasNonZeroRgb(page: AtlasSource, entry: TextureEntry): boolean {
  for (let y = 0; y < entry.h; y++) {
    const row = ((entry.y + y) * page.width + entry.x) * 4;
    for (let x = 0; x < entry.w; x++) {
      const p = row + x * 4;
      if (page.data[p]! > 8 || page.data[p + 1]! > 8 || page.data[p + 2]! > 8) return true;
    }
  }
  return false;
}

/**
 * Validate a folder before writing it.
 *
 * Errors: top-origin index required, no entries, zero/negative sizes, rects outside their
 * page, missing atlas pages, and a layer texture missing for any `(layer, config, kind,
 * side)`. Warnings: `maxDepth*` = 0 while the matching depth map has content, a 512 px
 * canvas (the shipped game caps at 256), and any keyframe frame outside `numFrames`.
 */
export function validateCharacterFolder(input: CharacterFolderInput): FolderValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const { project, index } = input;
  const atlases = input.atlases.map((page) => toPixels(page));

  if (index.yFromBottom) {
    errors.push(
      'index y is bottom-origin; convert with toTopLeftOrigin() before writing so the JSON and PNG agree',
    );
  }
  if (index.entries.length === 0) {
    errors.push('index has no records; a character folder needs at least one texture');
  }
  if (atlases.length === 0) {
    errors.push('no atlas pages supplied');
  }

  for (const entry of index.entries) {
    if (!entry.name) errors.push(`a record at atlas ${entry.atlasIndex} has no name`);
    if (entry.w <= 0 || entry.h <= 0) {
      errors.push(`"${entry.name}" is ${entry.w}x${entry.h}; records must have positive size`);
      continue;
    }
    if (!entry.tag) errors.push(`"${entry.name}" has no tag (Editor / Battle)`);
    const page = pageOf(atlases, entry.atlasIndex);
    if (!page) {
      errors.push(`"${entry.name}" is on atlas ${entry.atlasIndex}, which was not supplied`);
      continue;
    }
    if (entry.x < 0 || entry.y < 0 || entry.x + entry.w > page.width || entry.y + entry.h > page.height) {
      errors.push(
        `"${entry.name}" rect ${entry.w}x${entry.h} at ${entry.x},${entry.y} is outside ` +
          `atlas ${entry.atlasIndex} (${page.width}x${page.height})`,
      );
    }
  }

  // Every layer/config/kind/side the renderer can ask for must exist in the index.
  const missing: string[] = [];
  for (const rig of project.animationRigs) {
    for (const layer of rig.animationRigLayers) {
      for (let configIndex = 0; configIndex < layer.configurationList.length; configIndex++) {
        for (const kind of LAYER_KINDS) {
          for (const side of [0, 1] as const) {
            const name = textureName(layer.uniqueId, configIndex, kind, side);
            if (!index.byName.has(name)) missing.push(name);
          }
        }
      }
    }
  }
  if (missing.length > 0) {
    const sample = missing.slice(0, 6).join(', ');
    const more = missing.length > 6 ? ` (+${missing.length - 6} more)` : '';
    errors.push(
      `${missing.length} layer texture(s) are referenced by the rig but absent from the index: ${sample}${more}`,
    );
  }

  // Keyframe frames must stay inside the animation.
  for (const anim of project.animations) {
    const dict = anim as unknown as Record<string, unknown>;
    const bad: Array<{ key: string; frame: number }> = [];
    for (const key of Object.keys(dict)) {
      if (!FRAME_KEY_RE.test(key)) continue;
      const frames = dict[key];
      if (!Array.isArray(frames)) continue;
      for (const frame of frames) {
        if (typeof frame !== 'number') continue;
        if (!Number.isInteger(frame) || frame < 0 || frame >= anim.numFrames) {
          bad.push({ key, frame });
        }
      }
    }
    if (bad.length > 0) {
      const sample = bad.slice(0, 4).map((b) => `${b.key}=${b.frame}`).join(', ');
      warnings.push(
        `"${anim.name}" has ${bad.length} keyframe(s) outside 0..${anim.numFrames - 1}: ${sample}`,
      );
    }
  }

  // maxDepth = 0 with a non-empty depth map means the depth pass silently does nothing.
  for (const rig of project.animationRigs) {
    for (const layer of rig.animationRigLayers) {
      layer.configurationList.forEach((config, configIndex) => {
        for (const side of [0, 1] as const) {
          const maxDepth = side === 0 ? config.maxDepthFront : config.maxDepthBack;
          if (maxDepth !== 0) continue;
          const name = textureName(layer.uniqueId, configIndex, 'depth', side);
          const entry = index.byName.get(name);
          if (!entry) continue;
          const page = pageOf(atlases, entry.atlasIndex);
          if (!page || !hasNonZeroRgb(page, entry)) continue;
          warnings.push(
            `${name} carries depth data but ${side === 0 ? 'maxDepthFront' : 'maxDepthBack'} is 0`,
          );
        }
      });
    }
  }

  if (index.entries.some((entry) => entry.w === 512 && entry.h === 512)) {
    warnings.push(
      'canvas is 512x512: the shipped game caps layer canvases at 256, so this folder will ' +
        'not load unmodified (see docs/features/14-canvas-settings.md)',
    );
  }

  return { errors, warnings };
}

function assemble(
  input: CharacterFolderInput,
  report: FolderValidationReport,
): CharacterFolder {
  const atlases = input.atlases.map((page) => toPixels(page));
  const files: CharacterFolder = new Map();

  for (let i = 0; i < atlases.length; i++) {
    files.set(`atlas${i}.png`, encodePng(atlases[i]!));
  }

  const heights = atlases.map((page) => page.height);
  const bottomOrigin = toBottomOrigin(input.index.entries, heights);
  files.set(
    'texturesDataBinary.txt',
    encodeTextureIndexBinary(bottomOrigin, atlases.length, input.index.atlasTags, {
      compress: input.compress,
    }),
  );

  if (input.hadJsonIndex) {
    files.set(
      'texturesData.txt',
      encodeTextureIndexJson(input.index.entries, atlases.length, input.index.atlasTags),
    );
  }

  files.set('character.txt', exportCharacter(input.project, input.doc));

  const preview = input.preview ? toPixels(input.preview) : createImage(256, 256);
  const stockIcon = input.stockIcon ? toPixels(input.stockIcon) : createImage(256, 256);
  if (!input.preview) report.warnings.push('preview.png written empty; the game regenerates it at load');
  if (!input.stockIcon) report.warnings.push('stockIcon.png written empty; the game regenerates it at load');
  files.set('preview.png', encodePng(preview));
  files.set('stockIcon.png', encodePng(stockIcon));

  return files;
}

/**
 * Build the complete character folder in memory.
 *
 * Throws (with every validation error listed) rather than returning a partial folder.
 * Use {@link exportCharacterFolder} when you also need the warnings.
 */
export function buildCharacterFolder(input: CharacterFolderInput): CharacterFolder {
  const report = validateCharacterFolder(input);
  if (report.errors.length > 0) {
    throw new Error(`character folder validation failed:\n - ${report.errors.join('\n - ')}`);
  }
  return assemble(input, report);
}

/**
 * Build the folder and return the validation report alongside it.
 *
 * `report.errors` is always empty here: errors throw before anything is encoded.
 */
export function exportCharacterFolder(input: CharacterFolderInput): {
  files: CharacterFolder;
  report: FolderValidationReport;
} {
  const report = validateCharacterFolder(input);
  if (report.errors.length > 0) {
    throw new Error(`character folder validation failed:\n - ${report.errors.join('\n - ')}`);
  }
  return { files: assemble(input, report), report };
}

interface WritableFileHandle {
  createWritable(): Promise<{
    write(data: BufferSource | string): Promise<void>;
    close(): Promise<void>;
  }>;
}

interface DirectoryHandle {
  getDirectoryHandle(name: string, options: { create: boolean }): Promise<DirectoryHandle>;
  values(): AsyncIterable<unknown>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<WritableFileHandle>;
}

interface DirectoryPickerGlobal {
  showDirectoryPicker?: (options?: { mode?: 'readwrite' }) => Promise<DirectoryHandle>;
}

/**
 * Write a built folder to disk from the browser.
 *
 * Uses the File System Access API (`showDirectoryPicker`) when available, otherwise
 * downloads a single ZIP preserving filenames and subdirectories. Returns which path ran
 * so the UI can tell the user what happened.
 */
export async function writeFolderWithFilePicker(
  files: CharacterFolder,
  folderName = 'ExportedCharacter',
): Promise<'picker' | 'download'> {
  const picker = (globalThis as unknown as DirectoryPickerGlobal).showDirectoryPicker;
  if (typeof picker === 'function') {
    const directory = await picker.call(globalThis, { mode: 'readwrite' });
    for await (const _entry of directory.values()) {
      throw new Error('Choose an empty directory to avoid overwriting an existing character.');
    }
    for (const [name, data] of files) {
      const parts = name.split('/');
      const filename = parts.pop()!;
      let parent = directory;
      for (const part of parts) parent = await parent.getDirectoryHandle(part, { create: true });
      const handle = await parent.getFileHandle(filename, { create: true });
      const writable = await handle.createWritable();
      await writable.write(typeof data === 'string' ? data : toBufferSource(data));
      await writable.close();
    }
    return 'picker';
  }

  const entries = Object.fromEntries([...files].map(([name, data]) =>
    [name, typeof data === 'string' ? strToU8(data) : data]));
  const zip = zipSync(entries, { level: 0 });
  const url = URL.createObjectURL(new Blob([toBufferSource(zip)], { type: 'application/zip' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = folderName + '.zip';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'download';
}

function toBufferSource(data: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(data.length);
  copy.set(data);
  return copy.buffer;
}
