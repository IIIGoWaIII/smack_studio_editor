// Baking: render an animation's rig frames into trimmed 256/512 px sprite cells, and
// emit the `Baked_Animation_<animIndex>_<frame>` keyframe record the game stores beside
// each cell.
//
// This module never imports three. Rendering goes through an injected {@link FrameRenderer};
// the default {@link renderFrameDraw} is a dependency-free software rasteriser over raw
// RGBA pages, which is what the Node CLI uses. A browser caller can inject a WebGL or
// Canvas2D renderer instead and keep its pages as GPU textures.
//
// Measured facts this mirrors (`Ari-character_ref`, `docs/features/12-import-export-baking.md`):
// - one `Baked_Animation_<a>_<f>` index record per frame, tag `Battle`;
// - the name uses the index into `animations[]`, not the animation's `uniqueId`;
// - the keyframe value is exactly `{uniqueId, x, y}` and has no `_timelineIds` array;
// - `x`/`y` are draw offsets in 256 px frame space, so a trimmed rect draws at
//   `128 + x, 128 - y` measured from the frame centre (y is bottom-origin like the game's
//   flipped canvases). They stay in 256-space at every cell size.

import {
  buildFrameDraw,
  type Animation,
  type CharacterProject,
  type ContentMeasure,
  type FrameDraw,
  type SpriteDraw,
  type TextureEntry,
  type TextureIndex,
} from '@smack/core';
import type { CellSize } from './atlasPack';
import { makeAtlasMeasure, type AtlasSource, type CellBitmap, type PixelInput } from './pixels';
import { createImage, opaqueBBox, toPixels } from './pixels';

/** The cell the bake renders into before trimming; 256 is the shipped format. */
export type BakeCellSize = CellSize;

/** Rig units across the 256 px layer canvas (the game's `cellPxToRig` constant). */
const CANVAS_UNITS = 26;

/** Padding of the game's baked frame canvas, so keyframe offsets are 256-space. */
const CANVAS_PX = 256;

/** Name the game gives a baked cell: `animations[]` index, then frame. */
export function bakedSpriteName(animIndex: number, frame: number): string {
  return `Baked_Animation_${animIndex}_${frame}`;
}

/** Everything a {@link FrameRenderer} may read besides the draw list itself. */
export interface FrameRenderContext {
  /** Output cell size in pixels. */
  cellSize: BakeCellSize;
  /** Rig units across the cell; 26 for the shipped layer canvas. */
  canvasSize: number;
  /** Page pixels the draw list addresses. */
  atlases: readonly AtlasSource[];
}

/**
 * Draw a frame, back to front, into a fresh `cellSize` x `cellSize` RGBA cell.
 *
 * The default implementation is exported so callers can compose it (for example render
 * a background first) and so the CLI can use it directly.
 */
export type FrameRenderer = (draw: FrameDraw, context: FrameRenderContext) => AtlasSource;

export interface BakeOptions {
  /** Output cell size. 256 is the shipped format, 512 the authoring target. */
  cellSize: BakeCellSize;
  /** Layer texture set to draw: plain albedo or the scaled-up variant. */
  kind: 'albedo' | 'scaledUp';
  /** Which side of the character to draw. Default 0. */
  side?: 0 | 1;
  /** Index into `project.animations`; derived from `anim` when omitted. */
  animIndex?: number;
  /** Frames to bake. Defaults to every frame in `0..numFrames-1`. */
  frames?: readonly number[];
  /** Draw the bind pose instead of the sampled animation. */
  restPose?: boolean;
  /** Rig units across the cell. Default 26 (256 px = 26 units). */
  canvasSize?: number;
  /** Alpha bbox provider for pivot anchoring; derived from `atlases` when omitted. */
  measure?: ContentMeasure;
  /** Renderer override. Must not mutate its inputs. */
  drawFrame?: FrameRenderer;
}

/** One baked cell plus the record that places it. */
export interface BakedSprite {
  frame: number;
  name: string;
  /** Draw offset `x`, 256 px frame space (`left = 128 + x`). */
  x: number;
  /** Draw offset `y`, 256 px frame space, bottom-origin (`bottom = 128 - y`). */
  y: number;
  /** Trimmed cell pixels. */
  bitmap: AtlasSource;
}

/** A baked keyframe as written to `bakedSpriteKeyframesDict_values`. */
export interface BakedKeyframe {
  uniqueId: string;
  x: number;
  y: number;
}

export interface BakeResult {
  /** Trimmed cells in frame order; `cells[i] === sprites[i].bitmap`. */
  cells: CellBitmap[];
  /** One record per cell, in frame order. */
  bakedKeyframes: BakedKeyframe[];
  /** Frame, name and offset for each cell, so callers can build `Battle` index records. */
  sprites: BakedSprite[];
  /** Frames that rendered fully transparent and were not baked. */
  skipped: number[];
  warnings: string[];
  /** Index into `project.animations` the names were built from. */
  animIndex: number;
}

/**
 * Render one frame into a cell and trim it.
 *
 * Returns `null` when every pixel is transparent. Offsets are rounded to integer 256 px
 * frame space, matching the shipped integer `{x, y}` records.
 */
export function bakeFrame(
  project: CharacterProject,
  index: TextureIndex,
  atlases: readonly PixelInput[],
  anim: Animation,
  frame: number,
  options: BakeOptions,
): BakedSprite | null {
  const result = bakeAnimation(project, index, atlases, anim, { ...options, frames: [frame] });
  return result.sprites[0] ?? null;
}

/**
 * Bake an animation's frames into sprite cells.
 *
 * `atlases` are the page pixels addressed by `index`; pass an empty array when
 * `options.drawFrame` and `options.measure` both come from a renderer that owns its own
 * textures.
 */
export function bakeAnimation(
  project: CharacterProject,
  index: TextureIndex,
  atlases: readonly PixelInput[],
  anim: Animation,
  options: BakeOptions,
): BakeResult {
  const animIndex = options.animIndex ?? project.animations.indexOf(anim);
  if (animIndex < 0) {
    throw new Error(
      `bakeAnimation: "${anim.name}" is not in project.animations; pass options.animIndex`,
    );
  }

  const warnings: string[] = [];
  const needsPages = options.drawFrame === undefined || options.measure === undefined;
  const pages: AtlasSource[] = needsPages ? atlases.map((page) => toPixels(page)) : [];
  const renderer = options.drawFrame ?? renderFrameDraw;
  const canvasSize = options.canvasSize ?? CANVAS_UNITS;
  const context: FrameRenderContext = { cellSize: options.cellSize, canvasSize, atlases: pages };

  const baseMeasure: ContentMeasure =
    options.measure ??
    (pages.length > 0
      ? makeAtlasMeasure(pages)
      : () => ({ x0: 0, y0: 0, x1: options.cellSize - 1, y1: options.cellSize - 1 }));
  // `buildFrameDraw` reasons in 256 px cell space, so scale any odd-sized albedo bbox
  // back to 256 space (a 512 layer cell reports a 512 px bbox).
  const measure: ContentMeasure = (atlasIndex, rect) => {
    const box = baseMeasure(atlasIndex, rect);
    if (!box) return null;
    const scale = CANVAS_PX / Math.max(1, rect.w);
    if (scale === 1) return box;
    return {
      x0: box.x0 * scale,
      y0: box.y0 * scale,
      x1: (box.x1 + 1) * scale - 1,
      y1: (box.y1 + 1) * scale - 1,
    };
  };

  const frameList =
    options.frames ?? Array.from({ length: Math.max(0, anim.numFrames) }, (_, i) => i);
  const cells: CellBitmap[] = [];
  const sprites: BakedSprite[] = [];
  const bakedKeyframes: BakedKeyframe[] = [];
  const skipped: number[] = [];

  for (const frame of frameList) {
    if (!Number.isInteger(frame) || frame < 0 || frame >= anim.numFrames) {
      warnings.push(`frame ${frame} is outside ${anim.name} (0..${anim.numFrames - 1}); skipped`);
      continue;
    }
    const draw = buildFrameDraw(project, index, anim, frame, {
      side: options.side ?? 0,
      kind: options.kind,
      canvasSize,
      restPose: options.restPose,
      measure,
    });
    if (!draw) {
      skipped.push(frame);
      continue;
    }
    const cell = renderer(draw, context);
    if (cell.width !== options.cellSize || cell.height !== options.cellSize) {
      throw new Error(
        `drawFrame returned ${cell.width}x${cell.height}; a bake cell must be ` +
          `${options.cellSize}x${options.cellSize}`,
      );
    }
    const box = opaqueBBox(cell);
    if (!box) {
      skipped.push(frame);
      continue;
    }

    const width = box.x1 - box.x0 + 1;
    const height = box.y1 - box.y0 + 1;
    const bitmap = createImage(width, height);
    for (let y = 0; y < height; y++) {
      const src = ((box.y0 + y) * cell.width + box.x0) * 4;
      bitmap.data.set(cell.data.subarray(src, src + width * 4), y * width * 4);
    }

    const scale = CANVAS_PX / options.cellSize;
    const left = box.x0 * scale;
    const bottom = (box.y1 + 1) * scale;
    const x = Math.round(left - CANVAS_PX / 2);
    const y = Math.round(CANVAS_PX / 2 - bottom);
    const name = bakedSpriteName(animIndex, frame);

    cells.push(bitmap);
    sprites.push({ frame, name, x, y, bitmap });
    bakedKeyframes.push({ uniqueId: name, x, y });
  }

  if (skipped.length > 0) {
    warnings.push(`${skipped.length} frame(s) of "${anim.name}" rendered empty and were not baked`);
  }
  return { cells, bakedKeyframes, sprites, skipped, warnings, animIndex };
}

/** Affine map from texture pixels to cell pixels for one sprite quad. */
interface Affine {
  px0: number;
  py0: number;
  a1: number;
  b1: number;
  a2: number;
  b2: number;
}

function spriteAffine(sprite: SpriteDraw, cellSize: number, canvasSize: number): Affine {
  const ppu = cellSize / canvasSize;
  const cellCenter = cellSize / 2;
  const cos = Math.cos(2 * Math.atan2(sprite.quat.z, sprite.quat.w));
  const sin = Math.sin(2 * Math.atan2(sprite.quat.z, sprite.quat.w));
  const width = sprite.width;
  const height = sprite.height;
  const tw = Math.max(1, sprite.texture.w);
  const th = Math.max(1, sprite.texture.h);

  // Texture pixel (0,0) is the top-left of the quad, so local offset from centre is
  // (-width/2, +height/2) with y up.
  const lx0 = -width / 2;
  const ly0 = height / 2;
  const cx = cellCenter + sprite.centerX * ppu;
  const cy = cellCenter - sprite.centerY * ppu;
  const px0 = cx + (lx0 * cos - ly0 * sin) * ppu;
  const py0 = cy - (lx0 * sin + ly0 * cos) * ppu;

  const dlx = width / tw;
  const dly = -height / th;
  return {
    px0,
    py0,
    a1: dlx * cos * ppu,
    b1: -dlx * sin * ppu,
    a2: -dly * sin * ppu,
    b2: -(dly * cos * ppu),
  };
}

function drawSprite(
  target: AtlasSource,
  sprite: SpriteDraw,
  page: AtlasSource,
  cellSize: number,
  canvasSize: number,
): void {
  const { px0, py0, a1, b1, a2, b2 } = spriteAffine(sprite, cellSize, canvasSize);
  const tw = sprite.texture.w;
  const th = sprite.texture.h;
  if (tw <= 0 || th <= 0) return;

  const xs = [px0, px0 + a1 * tw, px0 + a2 * th, px0 + a1 * tw + a2 * th];
  const ys = [py0, py0 + b1 * tw, py0 + b2 * th, py0 + b1 * tw + b2 * th];
  const minX = Math.max(0, Math.floor(Math.min(...xs)));
  const maxX = Math.min(target.width - 1, Math.ceil(Math.max(...xs)));
  const minY = Math.max(0, Math.floor(Math.min(...ys)));
  const maxY = Math.min(target.height - 1, Math.ceil(Math.max(...ys)));
  const det = a1 * b2 - a2 * b1;
  if (det === 0) return;

  const rect = sprite.texture;
  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const dx = px + 0.5 - px0;
      const dy = py + 0.5 - py0;
      const tx = (dx * b2 - dy * a2) / det;
      const ty = (dy * a1 - dx * b1) / det;
      if (tx < 0 || ty < 0 || tx >= tw || ty >= th) continue;
      const sx = rect.x + Math.min(tw - 1, Math.floor(tx));
      const sy = rect.y + Math.min(th - 1, Math.floor(ty));
      const src = (sy * page.width + sx) * 4;
      const sa = page.data[src + 3]!;
      if (sa === 0) continue;
      const dst = (py * target.width + px) * 4;
      if (sa === 255) {
        target.data[dst] = page.data[src]!;
        target.data[dst + 1] = page.data[src + 1]!;
        target.data[dst + 2] = page.data[src + 2]!;
        target.data[dst + 3] = 255;
        continue;
      }
      const srcA = sa / 255;
      const dstA = target.data[dst + 3]! / 255;
      const outA = srcA + dstA * (1 - srcA);
      if (outA <= 0) continue;
      target.data[dst] = Math.round(
        (page.data[src]! * srcA + target.data[dst]! * dstA * (1 - srcA)) / outA,
      );
      target.data[dst + 1] = Math.round(
        (page.data[src + 1]! * srcA + target.data[dst + 1]! * dstA * (1 - srcA)) / outA,
      );
      target.data[dst + 2] = Math.round(
        (page.data[src + 2]! * srcA + target.data[dst + 2]! * dstA * (1 - srcA)) / outA,
      );
      target.data[dst + 3] = Math.round(outA * 255);
    }
  }
}

/**
 * Default renderer: composite every sprite back to front into a transparent cell.
 *
 * Sprites arrive sorted by depth (ascending, back to front) from `buildFrameDraw`, so a
 * plain source-over pass is the correct 2.5D composite. Texture sampling is nearest
 * neighbour, which keeps pixel art crisp and avoids inventing intermediate colours.
 */
export function renderFrameDraw(draw: FrameDraw, context: FrameRenderContext): AtlasSource {
  const cell = createImage(context.cellSize, context.cellSize);
  for (const sprite of draw.sprites) {
    const page = context.atlases[sprite.atlasIndex];
    if (!page) continue;
    if (!(sprite.width > 0) || !(sprite.height > 0)) continue;
    drawSprite(cell, sprite, page, context.cellSize, context.canvasSize);
  }
  return cell;
}

/** Test/CLI helper: does an entry rect hold any non-transparent pixel? */
export function entryHasAlpha(page: AtlasSource, entry: TextureEntry): boolean {
  return opaqueBBox(page, entry.x, entry.y, entry.w, entry.h) !== null;
}
