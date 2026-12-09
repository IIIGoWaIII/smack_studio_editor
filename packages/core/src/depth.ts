/**
 * Depth model for Smack Studio's 2.5D pipeline.
 *
 * Measured evidence (tools/depth-support-frame.ts, docs/features/02-depth-3d-pipeline.md):
 * - Layer canvas is 256 px = 26 rig units, so 1 canvas px = 26/256 rig units.
 * - depthOffset is stored in canvas depth units (range ~ -406..409 across the cast) and
 *   sits in the same pixel space as the layer canvas (tools/pivot-contract-fit.ts gives
 *   26 rig units across 256 px).
 * - Per-pixel depth maps are 256x256 grayscale, RGB=0 outside the silhouette, values 0..255.
 *   maxDepthFront/maxDepthBack remap that range to a per-pixel depth in canvas units:
 *   depth_px = (value / 255) * maxDepth_side (front positive toward camera, back negative).
 *   maxDepth/maxSpriteExtent is 0.018..0.072, so maxDepth is canvas-space, not rig units.
 * - Depth/boneWeight maps are authored on the _scaledUp_ framing (support IoU 0.948..0.979
 *   vs 0.000..0.055 against plain albedo). Consumers must remap UVs from scaledUp bbox to
 *   plain bbox before compositing (tools/depth-support-frame.ts, tools/pivot-which-texture.ts).
 */

/** Rig units per canvas pixel (256 px canvas = 26 rig units). */
export const DEPTH_UNITS_PER_PX = 26 / 256;

/**
 * Rig units per `depthOffset` unit. `depthOffset` is NOT in canvas pixels: the shipped range
 * is about -406..409 across the cast, and at 26/256 per unit that would place a head nearly ten
 * units behind an eight-unit-tall character. Measured across five characters (Ari, Lotus, Tate,
 * Spry, Granite) the canvas-pixel reading puts stacks 6.5 to 33.8 units deep, which is excluded.
 *
 * 0.01 ("hundredths of a rig unit") keeps every shipped stack inside about 4 units, and the sign
 * is confirmed by ordering: `z + depthOffset*0.01` agrees with the authored paint order far better
 * than the negated sign (Ari 166 vs 416 inversions across 792 layer pairs, Lotus 1149 vs 1954,
 * Tate 541 vs 873, Spry 1231 vs 1707). The magnitude itself is still not pinned down by the data
 * (ordering is scale-free and the 2D bake is flat by construction); anything in roughly
 * 0.002..0.02 is consistent. Closing it needs the shipped exe's
 * ConvertPositionToDepthOffsetForAnimationTriggered implementation or one screenshot of the game's
 * 3D view at a known zoom.
 */
export const DEPTH_OFFSET_UNITS = 0.01;

export type DepthSide = 0 | 1 | 'front' | 'back';

function isFront(side: DepthSide): boolean {
  return side === 0 || side === 'front';
}

/**
 * Convert a bone depthOffset to rig units.
 * depthOffset is independent from bone z (r ~ 0.0215, tools/depth-channel-fit.ts).
 */
export function depthBias(depthOffset: number): number {
  return depthOffset * DEPTH_OFFSET_UNITS;
}

/**
 * Sort key for a rendered layer. All inputs/outputs in rig units except depthOffset and
 * canvasOffsetZ, which are on-disk depth units converted by DEPTH_OFFSET_UNITS.
 *
 * Composition order (docs/features/14-canvas-settings): canvas, then bone z, then
 * depthOffset, then per-pixel depth.
 */
export function layerSortDepth(boneZ: number, depthOffset: number, canvasOffsetZ: number): number {
  return boneZ + (depthOffset + canvasOffsetZ) * DEPTH_OFFSET_UNITS;
}

/**
 * Map a depth-map pixel value (0..255) to a depth displacement in rig units.
 *
 * value/255 normalises the map; maxDepth scales to canvas units (per config side);
 * front is positive toward camera, back negative; converted to rig units by 26/256.
 */
export function perPixelDepth(
  value: number,
  maxDepthFront: number,
  maxDepthBack: number,
  side: DepthSide,
): number {
  const clamped = Math.max(0, Math.min(255, value));
  const front = isFront(side);
  const maxDepth = front ? maxDepthFront : maxDepthBack;
  const signed = (clamped / 255) * maxDepth * (front ? 1 : -1);
  return signed * DEPTH_UNITS_PER_PX;
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Uv {
  u: number;
  v: number;
}

/**
 * Remap a UV sampled in the _scaledUp_ framing to the plain albedo framing.
 *
 * Depth/boneWeight maps live on the _scaledUp_ cell framing (2x-32x zoom clipped to 256),
 * while geometry/pivot is defined against the plain albedo cell (IoU(depth,scaledUp) 0.948..0.979
 * vs IoU(depth,plain) 0.000..0.055; tools/depth-support-frame.ts). A consumer sampling a depth
 * texture at a plain-cell UV must remap through the two bboxes.
 *
 * Boxes are in cell pixels (top-left origin, max exclusive). When boxes are equal this is identity.
 */
export function remapScaledUpToPlain(u: number, v: number, plainBox: Box, upBox: Box): Uv {
  const upW = Math.max(1e-6, upBox.maxX - upBox.minX);
  const upH = Math.max(1e-6, upBox.maxY - upBox.minY);
  const plainW = Math.max(1e-6, plainBox.maxX - plainBox.minX);
  const plainH = Math.max(1e-6, plainBox.maxY - plainBox.minY);
  // point in scaledUp cell pixels
  const px = upBox.minX + u * upW;
  const py = upBox.minY + v * upH;
  // same point expressed as UV in plain bbox
  return {
    u: (px - plainBox.minX) / plainW,
    v: (py - plainBox.minY) / plainH,
  };
}