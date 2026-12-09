// Atlas packing: cells into pages, and the 256 <-> 512 canvas repack.
//
// The reader convention is what everything here writes: entry rects are top-origin
// (x, y = top-left of the rect in the page), `atlasIndex` is the page number, and the
// packer never overlaps rects. A page is only created once a cell lands on it, so a
// small character spends one page.

import { buildIndex, type CharacterProject, type TextureEntry, type TextureIndex } from '@smack/core';
import type { AtlasSource, PixelInput } from './pixels';
import { createImage, cropPixels, scalePixels, toPixels } from './pixels';

/** Shipped page sizes: 512, 1024, 2048 and 4096 all occur. */
export type PageSize = 256 | 512 | 1024 | 2048 | 4096;

/** Canvas cell size in pixels. 256 is the shipped format, 512 the authoring target. */
export type CellSize = 256 | 512;

/** One cell to place on a page. `key` becomes the index record's name. */
export interface PackCell {
  key: string;
  width: number;
  height: number;
  bitmap: PixelInput;
  /** Per-cell tag; defaults to `options.tag`. */
  tag?: string;
}

export interface PackOptions {
  pageSize: PageSize;
  cellSize: CellSize;
  /** Gutter to the right and below each rect, in pixels. 0 or 1. */
  padding?: 0 | 1;
  /** Tag for cells that do not carry one. `Editor` for layer art, `Battle` for bakes. */
  tag?: string;
}

export interface PackResult {
  pages: AtlasSource[];
  entries: TextureEntry[];
}

/**
 * Shelf-pack cells into pages, deterministically.
 *
 * Cells are placed in key order left to right, wrapping at the page edge and starting a
 * new page when the shelf is full. Cell order and rect order are therefore stable for a
 * given input set, which is what makes the byte output reproducible. Rects are recorded
 * top-origin like the reader's `TextureIndex`.
 */
export function packIntoAtlas(cells: readonly PackCell[], options: PackOptions): PackResult {
  const padding = options.padding ?? 0;
  const defaultTag = options.tag ?? 'Editor';
  const { pageSize, cellSize } = options;
  if (pageSize < cellSize) {
    throw new Error(`page size ${pageSize} cannot hold a ${cellSize}px cell`);
  }

  const order = cells.map((cell, index) => ({ cell, index }));
  order.sort((a, b) => (a.cell.key < b.cell.key ? -1 : a.cell.key > b.cell.key ? 1 : a.index - b.index));

  const pages: AtlasSource[] = [];
  const entries: TextureEntry[] = [];
  let page = createImage(pageSize, pageSize);
  pages.push(page);
  let cursorX = 0;
  let cursorY = 0;
  let shelfHeight = 0;

  const newPage = (): AtlasSource => {
    const created = createImage(pageSize, pageSize);
    pages.push(created);
    cursorX = 0;
    cursorY = 0;
    shelfHeight = 0;
    return created;
  };

  for (const { cell } of order) {
    if (cell.width <= 0 || cell.height <= 0) {
      throw new Error(`cell "${cell.key}" is ${cell.width}x${cell.height}; an index record cannot be written`);
    }
    if (cell.width > cellSize || cell.height > cellSize) {
      throw new Error(
        `cell "${cell.key}" is ${cell.width}x${cell.height}, larger than the ${cellSize}px cell size`,
      );
    }
    const outerW = cell.width + padding;
    const outerH = cell.height + padding;
    if (outerW > pageSize || outerH > pageSize) {
      throw new Error(`cell "${cell.key}" does not fit a ${pageSize}px page`);
    }
    if (cursorX + outerW > pageSize) {
      cursorX = 0;
      cursorY += shelfHeight;
      shelfHeight = 0;
    }
    if (cursorY + outerH > pageSize) {
      page = newPage();
    }

    const pixels = toPixels(cell.bitmap);
    const placeX = cursorX;
    const placeY = cursorY;
    for (let y = 0; y < cell.height; y++) {
      const srcStart = y * cell.width * 4;
      const dstStart = ((placeY + y) * pageSize + placeX) * 4;
      page.data.set(pixels.data.subarray(srcStart, srcStart + cell.width * 4), dstStart);
    }
    entries.push({
      name: cell.key,
      atlasIndex: pages.length - 1,
      x: placeX,
      y: placeY,
      w: cell.width,
      h: cell.height,
      tag: cell.tag ?? defaultTag,
    });

    cursorX += outerW;
    shelfHeight = Math.max(shelfHeight, outerH);
  }

  return { pages, entries };
}

/**
 * Pack cells grouped by tag, one logical atlas per tag.
 *
 * The shipped folder keeps `Editor` art and `Battle` bakes on separate pages, so this
 * runs {@link packIntoAtlas} once per tag (tags in sorted order for reproducibility) and
 * rewrites `atlasIndex` to the concatenated page list.
 */
export function packByTag(cells: readonly PackCell[], options: PackOptions): PackResult {
  const defaultTag = options.tag ?? 'Editor';
  const groups = new Map<string, PackCell[]>();
  for (const cell of cells) {
    const tag = cell.tag ?? defaultTag;
    const group = groups.get(tag);
    if (group) group.push(cell);
    else groups.set(tag, [cell]);
  }

  const pages: AtlasSource[] = [];
  const entries: TextureEntry[] = [];
  for (const tag of [...groups.keys()].sort()) {
    const group = groups.get(tag)!;
    const packed = packIntoAtlas(group, { ...options, tag });
    const offset = pages.length;
    pages.push(...packed.pages);
    for (const entry of packed.entries) {
      entries.push({ ...entry, atlasIndex: entry.atlasIndex + offset });
    }
  }
  if (pages.length === 0) pages.push(createImage(options.pageSize, options.pageSize));
  return { pages, entries };
}

/**
 * The canvas-pixel rescale factors for a 256 <-> 512 change.
 *
 * `canvasPixels` multiplies everything the document stores in canvas pixels:
 * `depthOffset`, `maxDepthFront`/`maxDepthBack`, the `globalCanvas*` /
 * `overrideCanvas*` offsets and the sprite `packedTopLeft*` / `effectOffset*` fields.
 * `canvasScale` multiplies the dimensionless `globalCanvasScale` /
 * `overrideCanvasScale` (inverse, because a 512 canvas exported at 256 has half-size
 * pixels and needs twice the zoom for the same screen size). Rig-space quantities (`z`,
 * bone transforms, `scale`) do not change.
 *
 * Baked keyframe `x`/`y` are deliberately excluded: they are draw offsets in the
 * shipped 256 px frame space and stay in that space at every cell size, because the
 * game reads them against a 256 px canvas.
 */
export function canvasScaleFactors(from: CellSize, to: CellSize): {
  canvasPixels: number;
  canvasScale: number;
  rigUnits: number;
} {
  return { canvasPixels: to / from, canvasScale: from / to, rigUnits: 1 };
}

/** A loaded character: the index plus the page pixels it addresses. */
export interface RepackSource {
  index: TextureIndex;
  atlases: readonly AtlasSource[];
}

export interface RepackOptions {
  pageSize?: PageSize;
  padding?: 0 | 1;
}

export interface RepackResult {
  project: CharacterProject;
  entries: TextureEntry[];
  pages: AtlasSource[];
  index: TextureIndex;
  factors: ReturnType<typeof canvasScaleFactors>;
  /** Cell keys that were resampled (empty when `from === to`). */
  resampled: string[];
  warnings: string[];
}

const CANVAS_PIXEL_KEYS = new Set([
  'depthOffset',
  'maxDepthFront',
  'maxDepthBack',
  'globalCanvasOffsetX',
  'globalCanvasOffsetY',
  'globalCanvasOffsetZ',
  'overrideCanvasOffsetX',
  'overrideCanvasOffsetY',
  'overrideCanvasOffsetZ',
  'packedTopLeftXOffset',
  'packedTopLeftYOffset',
  'effectOffsetX',
  'effectOffsetY',
  'effectOffsetZ',
]);
const CANVAS_SCALE_KEYS = new Set(['globalCanvasScale', 'overrideCanvasScale']);

function rescaleCanvasQuantities(
  value: unknown,
  factors: { canvasPixels: number; canvasScale: number },
): number {
  let changed = 0;
  if (Array.isArray(value)) {
    for (const item of value) changed += rescaleCanvasQuantities(item, factors);
    return changed;
  }
  if (typeof value !== 'object' || value === null) return 0;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const child = record[key];
    if (typeof child === 'number') {
      if (CANVAS_PIXEL_KEYS.has(key)) {
        record[key] = child * factors.canvasPixels;
        changed++;
      } else if (CANVAS_SCALE_KEYS.has(key)) {
        record[key] = child * factors.canvasScale;
        changed++;
      }
    } else if (typeof child === 'object' && child !== null) {
      changed += rescaleCanvasQuantities(child, factors);
    }
  }
  return changed;
}

/** True when an index entry is a full-canvas layer texture rather than a trimmed sprite. */
function isCanvasEntry(entry: TextureEntry, size: CellSize): boolean {
  if (entry.w !== size || entry.h !== size) return false;
  return !entry.name.startsWith('Baked_') && !entry.name.startsWith('staticSprite_');
}

export interface ExtractOptions {
  /** Skip an entry entirely (its pixels are dropped and it is not repacked). */
  skip?: (entry: TextureEntry) => boolean;
}

export interface ExtractedCells {
  cells: PackCell[];
  /** Entry names that were pixel-resampled because the canvas size changed. */
  resampled: string[];
  warnings: string[];
}

/**
 * Crop every index rect out of its page as a packable cell.
 *
 * When `from !== to`, canvas-sized layer textures are resampled to exactly `to` px (box
 * filter when shrinking so a 512 -> 256 export matches the shipped filtered
 * plain/scaledUp pair, nearest when growing so no detail is invented). Trimmed sprites
 * are resampled by the same ratio and rounded to at least 1 px.
 */
export function extractCells(
  source: RepackSource,
  from: CellSize,
  to: CellSize,
  options: ExtractOptions = {},
): ExtractedCells {
  const cells: PackCell[] = [];
  const resampled: string[] = [];
  const warnings: string[] = [];

  for (const entry of source.index.entries) {
    if (options.skip?.(entry)) continue;
    const page = source.atlases[entry.atlasIndex];
    if (!page) {
      warnings.push(`dropping "${entry.name}": atlas ${entry.atlasIndex} is missing`);
      continue;
    }
    let bitmap: AtlasSource = cropPixels(page, entry.x, entry.y, entry.w, entry.h);
    if (from !== to) {
      let width: number = to;
      let height: number = to;
      if (!isCanvasEntry(entry, from)) {
        const ratio = to / from;
        width = Math.max(1, Math.round(entry.w * ratio));
        height = Math.max(1, Math.round(entry.h * ratio));
      }
      bitmap = scalePixels(bitmap, width, height, to < from ? 'box' : 'nearest');
      resampled.push(entry.name);
    }
    cells.push({ key: entry.name, width: bitmap.width, height: bitmap.height, bitmap, tag: entry.tag });
  }

  return { cells, resampled, warnings };
}

/**
 * Rescale a character from one canvas size to the other.
 *
 * Every page is cropped into cells by {@link extractCells}, the document's canvas-pixel
 * quantities are multiplied by {@link canvasScaleFactors}, and the cells are packed per
 * tag by {@link packByTag}, which is why the returned rects are all new.
 */
export function repackForCanvasSize(
  source: RepackSource,
  project: CharacterProject,
  from: CellSize,
  to: CellSize,
  options: RepackOptions = {},
): RepackResult {
  const extracted = extractCells(source, from, to);
  const warnings = [...extracted.warnings];
  if (source.index.entries.length === 0) warnings.push('source index has no entries');

  const packed = packByTag(extracted.cells, {
    pageSize: options.pageSize ?? 4096,
    cellSize: to,
    padding: options.padding ?? 0,
  });
  const atlasTags = [...new Set(packed.entries.map((e) => e.tag))];

  const rescaled = rescaleProject(project, from, to);
  warnings.push(...rescaled.warnings);

  return {
    project: rescaled.project,
    entries: packed.entries,
    pages: packed.pages,
    index: buildIndex(packed.entries, packed.pages.length, atlasTags, false),
    factors: canvasScaleFactors(from, to),
    resampled: extracted.resampled,
    warnings,
  };
}

/**
 * Clone `project` and multiply its canvas-pixel quantities for a 256 <-> 512 change.
 *
 * Keep this separate from the pixel repack so callers that already own their cells (the
 * export panel, which mixes freshly baked frames into the editor cells) can rescale the
 * document once and pack once.
 */
export function rescaleProject(
  project: CharacterProject,
  from: CellSize,
  to: CellSize,
): { project: CharacterProject; factors: ReturnType<typeof canvasScaleFactors>; warnings: string[] } {
  const factors = canvasScaleFactors(from, to);
  const warnings: string[] = [];
  const cloned = structuredClone(project);
  const changed = rescaleCanvasQuantities(cloned, factors);
  if (changed === 0) warnings.push('no canvas pixel fields (depthOffset/maxDepth/offsets) were rescaled');
  return { project: cloned, factors, warnings };
}
