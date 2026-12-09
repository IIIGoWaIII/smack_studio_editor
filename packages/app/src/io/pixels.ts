// RGBA pixel containers shared by the packer, the baker and the folder writer.
//
// Everything here is renderer agnostic: a page or a cell is raw RGBA at 4 bytes per
// pixel, top-left origin. `ImageBitmap`/`ImageData` inputs are accepted and converted,
// and `ImageData` outputs are produced with the same data, so a caller can hand the
// result straight to `putImageData` or to `pngjs`.

import type { ContentMeasure, PxBounds, TextureEntry } from '@smack/core';

/** A raw RGBA image: 4 bytes per pixel, row-major, top-left origin. */
export interface AtlasSource {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** One packed or baked cell; same layout as an atlas page, just smaller. */
export type CellBitmap = AtlasSource;

/** Anything the io layer can read pixels from. */
export type PixelInput = AtlasSource | ImageData | ImageBitmap;

interface ImageDataCtor {
  new (data: Uint8ClampedArray, sw: number, sh?: number): ImageData;
}

interface DrawContext2D {
  drawImage(image: CanvasImageSource, dx: number, dy: number): void;
  getImageData(sx: number, sy: number, sw: number, sh: number): ImageData;
}

/** Allocate a transparent RGBA image. */
export function createImage(width: number, height: number): AtlasSource {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/** Wrap raw pixels as an `ImageData`, with a plain-object fallback outside the DOM (Node). */
export function toImageData(source: AtlasSource): ImageData {
  const ctor = (globalThis as unknown as { ImageData?: ImageDataCtor }).ImageData;
  if (ctor) return new ctor(source.data, source.width, source.height);
  return {
    width: source.width,
    height: source.height,
    data: source.data,
    colorSpace: 'srgb',
  } as unknown as ImageData;
}

/** Read an `ImageBitmap` into pixels. Browser only; it draws through a 2D context. */
export function imageBitmapToPixels(bitmap: ImageBitmap): AtlasSource {
  const canvas =
    typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(bitmap.width, bitmap.height)
      : document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d') as unknown as DrawContext2D | null;
  if (!ctx) throw new Error('cannot read an ImageBitmap: no 2D canvas context');
  ctx.drawImage(bitmap, 0, 0);
  const image = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  return { width: image.width, height: image.height, data: image.data };
}

/** Normalise any accepted pixel input to an {@link AtlasSource}. */
export function toPixels(input: PixelInput): AtlasSource {
  if ('data' in input) {
    return { width: input.width, height: input.height, data: input.data };
  }
  return imageBitmapToPixels(input);
}

/**
 * Opaque bounding box of a sub-rectangle of `source`, or null when nothing reaches
 * `threshold` alpha. Bounds are inclusive and local to the sub-rectangle.
 */
export function opaqueBBox(
  source: AtlasSource,
  x = 0,
  y = 0,
  w = source.width,
  h = source.height,
  threshold = 8,
): PxBounds | null {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  const xMax = Math.min(w, source.width - x);
  const yMax = Math.min(h, source.height - y);
  for (let py = 0; py < yMax; py++) {
    const row = ((y + py) * source.width + x) * 4;
    for (let px = 0; px < xMax; px++) {
      if (source.data[row + px * 4 + 3]! <= threshold) continue;
      if (px < x0) x0 = px;
      if (px > x1) x1 = px;
      if (py < y0) y0 = py;
      if (py > y1) y1 = py;
    }
  }
  return x1 < x0 ? null : { x0, y0, x1, y1 };
}

/** Copy a sub-rectangle out of a page. Out-of-bounds pixels stay transparent. */
export function cropPixels(source: AtlasSource, x: number, y: number, w: number, h: number): AtlasSource {
  const out = createImage(w, h);
  const sx0 = Math.max(0, x);
  const sy0 = Math.max(0, y);
  const sx1 = Math.min(source.width, x + w);
  const sy1 = Math.min(source.height, y + h);
  for (let py = sy0; py < sy1; py++) {
    const srcRow = (py * source.width + sx0) * 4;
    const dstRow = ((py - y) * w + (sx0 - x)) * 4;
    out.data.set(source.data.subarray(srcRow, srcRow + (sx1 - sx0) * 4), dstRow);
  }
  return out;
}

/** Draw `source` onto `target` at (x, y), replacing (not blending) the pixels. */
export function blitPixels(target: AtlasSource, source: AtlasSource, x: number, y: number): void {
  const dx0 = Math.max(0, x);
  const dy0 = Math.max(0, y);
  const dx1 = Math.min(target.width, x + source.width);
  const dy1 = Math.min(target.height, y + source.height);
  if (dx1 <= dx0 || dy1 <= dy0) return;
  const rowBytes = (dx1 - dx0) * 4;
  for (let py = dy0; py < dy1; py++) {
    const srcStart = ((py - y) * source.width + (dx0 - x)) * 4;
    const dstStart = (py * target.width + dx0) * 4;
    target.data.set(source.data.subarray(srcStart, srcStart + rowBytes), dstStart);
  }
}

/**
 * Trim a cell to its opaque bbox.
 *
 * Returns the cropped pixels plus the bbox origin. A fully transparent cell becomes a
 * 1x1 transparent placeholder, the same convention the shipped atlas uses for vacant
 * frames (Ari carries 44 such 1x1 records).
 */
export function trimPixels(
  source: AtlasSource,
  threshold = 8,
): { bitmap: AtlasSource; x: number; y: number; w: number; h: number } {
  const box = opaqueBBox(source, 0, 0, source.width, source.height, threshold);
  if (!box) return { bitmap: createImage(1, 1), x: 0, y: 0, w: 1, h: 1 };
  const w = box.x1 - box.x0 + 1;
  const h = box.y1 - box.y0 + 1;
  return { bitmap: cropPixels(source, box.x0, box.y0, w, h), x: box.x0, y: box.y0, w, h };
}

/**
 * Resample a cell.
 *
 * `box` is an alpha-weighted area average, which is what a 512 -> 256 compat export
 * needs: the shipped plain/scaledUp pair is a filtered resample, not a nearest one.
 * `nearest` duplicates pixels, used for 256 -> 512 so pixel art gains no invented detail.
 */
export function scalePixels(
  source: AtlasSource,
  width: number,
  height: number,
  filter: 'box' | 'nearest' = 'box',
): AtlasSource {
  if (width === source.width && height === source.height) {
    return { width, height, data: new Uint8ClampedArray(source.data) };
  }
  const out = createImage(width, height);
  const sx = source.width / width;
  const sy = source.height / height;
  for (let dy = 0; dy < height; dy++) {
    const sy0 = dy * sy;
    const sy1 = (dy + 1) * sy;
    for (let dx = 0; dx < width; dx++) {
      const sx0 = dx * sx;
      const sx1 = (dx + 1) * sx;
      const dst = (dy * width + dx) * 4;
      if (filter === 'nearest') {
        const px = Math.min(source.width - 1, Math.floor((dx + 0.5) * sx));
        const py = Math.min(source.height - 1, Math.floor((dy + 0.5) * sy));
        const src = (py * source.width + px) * 4;
        out.data[dst] = source.data[src]!;
        out.data[dst + 1] = source.data[src + 1]!;
        out.data[dst + 2] = source.data[src + 2]!;
        out.data[dst + 3] = source.data[src + 3]!;
        continue;
      }
      let sumA = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumW = 0;
      const px0 = Math.floor(sx0);
      const px1 = Math.min(source.width, Math.ceil(sx1));
      const py0 = Math.floor(sy0);
      const py1 = Math.min(source.height, Math.ceil(sy1));
      for (let py = py0; py < py1; py++) {
        const wy = Math.min(py + 1, sy1) - Math.max(py, sy0);
        if (wy <= 0) continue;
        for (let px = px0; px < px1; px++) {
          const wx = Math.min(px + 1, sx1) - Math.max(px, sx0);
          if (wx <= 0) continue;
          const weight = wx * wy;
          const src = (py * source.width + px) * 4;
          const a = source.data[src + 3]!;
          sumA += a * weight;
          sumR += source.data[src]! * a * weight;
          sumG += source.data[src + 1]! * a * weight;
          sumB += source.data[src + 2]! * a * weight;
          sumW += weight;
        }
      }
      if (sumA > 0) {
        out.data[dst] = Math.round(sumR / sumA);
        out.data[dst + 1] = Math.round(sumG / sumA);
        out.data[dst + 2] = Math.round(sumB / sumA);
        out.data[dst + 3] = Math.round(sumA / sumW);
      }
    }
  }
  return out;
}

/**
 * Build the `measure` callback `buildFrameDraw` wants: the opaque bbox of an atlas
 * rect, in rect-local pixels. Cached per rect.
 */
export function makeAtlasMeasure(atlases: readonly AtlasSource[], threshold = 8): ContentMeasure {
  const cache = new Map<string, PxBounds | null>();
  return (atlasIndex: number, rect: TextureEntry) => {
    const key = `${atlasIndex}:${rect.x},${rect.y},${rect.w},${rect.h}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const page = atlases[atlasIndex];
    const box = page ? opaqueBBox(page, rect.x, rect.y, rect.w, rect.h, threshold) : null;
    cache.set(key, box);
    return box;
  };
}
