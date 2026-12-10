/**
 * Depth model for Smack Studio's 2.5D pipeline.
 *
 * Measured evidence (tools/depth-support-frame.ts, docs/features/02-depth-3d-pipeline.md):
 * - Layer canvas is 256 px = 26 rig units, so 1 canvas px = 26/256 rig units.
 * - Per-pixel depth maps are 256x256 grayscale, RGB=0 outside the silhouette, values 0..255.
 *   maxDepthFront/maxDepthBack remap that range to a per-pixel depth in canvas units:
 *   depth_px = (value / 255) * maxDepth_side (front positive toward camera, back negative).
 *   maxDepth/maxSpriteExtent is 0.018..0.072, so maxDepth is canvas-space, not rig units.
 * - Depth/boneWeight maps are authored on the _scaledUp_ framing (support IoU 0.948..0.979
 *   vs 0.000..0.055 against plain albedo). Consumers must remap UVs from scaledUp bbox to
 *   plain bbox before compositing (tools/depth-support-frame.ts, tools/pivot-which-texture.ts).
 *
 * `depthOffset` is a draw-order bias, not a position. The shipped in-app tooltip reads
 * "this setting only changes the ordering in which sprites are drawn, and doesn't change the
 * actual position of the bone ... regardless of the bone's rotation" (docs/research/IMPLEMENTED.md,
 * the note.com Part 4 tutorial quoting it). That is why its magnitude could never be fitted
 * against the data: an ordering key has no physical scale to solve for.
 *
 * Consequence for the renderer: a layer moves along the view axis by bone `z` only. `depthOffset`
 * only decides who draws in front (`compareLayerDrawOrder`).
 */

/** Rig units per canvas pixel (256 px canvas = 26 rig units). */
export const DEPTH_UNITS_PER_PX = 26 / 256;

/**
 * A layer's place in depth. Both terms come from the layer's bone transform.
 *
 * `spatial` is the only one that moves geometry. `bias` is the authored `depthOffset`, kept in its
 * on-disk units because it is compared, never converted.
 */
export interface LayerDepth {
  /** Rig units along the view axis. Bone z. */
  spatial: number;
  /** Raw `depthOffset`. Smaller draws further forward. */
  bias: number;
}

export function layerDepth(boneZ: number, depthOffset: number): LayerDepth {
  return { spatial: boneZ, bias: depthOffset };
}

/**
 * Draw order between two layers: positive means `a` draws later, i.e. closer to the viewer.
 *
 * `depthOffset` decides first, bone z breaks ties. That is the literal reading of the tooltip
 * ("regardless of the bone's rotation"), and it is also the best available fit to the authored
 * front-to-back layer stack: `tools/depth-sign-order.ts` reports 37.0% stack inversions over 18,823
 * pairs for this rule, against 39.8% for the old additive key `-(z + depthOffset*0.01)` and 43.1%
 * for `-z` alone. The additive family approaches this rule's score as the bias weight grows, which is
 * why the tier is the honest form of the same finding rather than a new constant.
 *
 * The direction is the one `depthsign` already picked: a smaller `z` and a smaller `depthOffset` both
 * draw further forward. Ari's head (`depthOffset` -96.30) is in front of its legs (+32.64) at layer
 * index 0 while the legs sit at index 10, and `-z` alone beats `z` on the same oracle, 43.1% to
 * 56.9%.
 */
export function compareLayerDrawOrder(a: LayerDepth, b: LayerDepth): number {
  const bias = a.bias - b.bias;
  if (Math.abs(bias) > 1e-6) return -bias;
  return b.spatial - a.spatial;
}

export type DepthSide = 0 | 1 | 'front' | 'back';

function isFront(side: DepthSide): boolean {
  return side === 0 || side === 'front';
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
