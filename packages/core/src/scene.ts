import type { Animation, CharacterProject } from './format';
import {
  DEG,
  computeSkeleton,
  conjQuat,
  inPlaneDegrees,
  mulQuat,
  normalizeQuat,
  rotate as rotateVec,
  resolveLayerSprite,
  sampleRig,
  transformToPose,
  type SampleOptions,
  type Quat,
  type WorldBone,
} from './rig';
import { textureName, type TextureEntry, type TextureIndex } from './textureIndex';
import { layerSortDepth } from './depth';

/** Pixel bounds of a texture's opaque content, in atlas pixels. */
export interface PxBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Reads the alpha bbox of an atlas rect. Used for pivot anchoring. */
export type ContentMeasure = (atlasIndex: number, rect: TextureEntry) => PxBounds | null;

export interface FrameDrawOptions extends SampleOptions {
  /** Canvas size in rig units (256 px maps to this). Default 26. */
  canvasSize: number;
  side: 0 | 1;
  kind: 'albedo' | 'scaledUp';
  /** Show the bind pose (artwork as drawn). */
  restPose?: boolean;
  /** Read the alpha bbox of an atlas rect (plain albedo cell) for pivot anchoring. */
  measure?: (atlasIndex: number, rect: TextureEntry) => { x0: number; y0: number; x1: number; y1: number } | null;
  // Legacy fields accepted so existing app/calibrate compile; ignored by the corrected renderer.
  canvasCenterX: number;
  canvasCenterY: number;
  parentTip: boolean;
  extraRotationDeg: number;
  depthScale: number;
}

/** Accepts legacy callers that omit calibration-only fields. */
export type FrameDrawBuildOptions = Omit<FrameDrawOptions, 'canvasCenterX' | 'canvasCenterY' | 'parentTip' | 'extraRotationDeg' | 'depthScale'> &
  Partial<Pick<FrameDrawOptions, 'canvasCenterX' | 'canvasCenterY' | 'parentTip' | 'extraRotationDeg' | 'depthScale'>>;

export interface SpriteDraw {
  layerId: string;
  layerName: string;
  texture: TextureEntry;
  atlasIndex: number;
  centerX: number;
  centerY: number;
  /** Cell centre in the rig plane once the character's placement rotation is applied, plus the extra
   *  depth that rotation gives it. The tilted views place the card with these, so a bone that turns
   *  the character carries the card with it instead of leaving the art face-on. */
  centerX3d: number;
  centerY3d: number;
  offsetZ3d: number;
  /** Index of the layer in `animationRigLayers`. That list is authored front-to-back, which is the
   *  2D paint order: the shipped editor stacks layers exactly as the Sprite Layers pane lists them.
   *  Depth (bone z + depthOffset) only decides parallax in the tilted views. */
  order: number;
  /** World-space sort key in rig units. */
  depth: number;
  /** Full 256-cell quad size in world units. */
  width: number;
  height: number;
  /** In-plane rotation delta (bind -> pose) as a quaternion, for the flat 2D composite. */
  quat: Quat;
  /** Card orientation for the tilted views: the character's placement rotation (the root bone's
   *  bind -> pose delta) composed with this layer's in-plane roll. */
  quat3d: Quat;
  /** Pivot position in cell pixels, origin top-left. */
  pivotX: number;
  pivotY: number;
  side: 0 | 1;
  configIndex: number;
  /** Per-config depth range from the shipped document (canvas units). */
  maxDepthFront: number;
  maxDepthBack: number;
}

export interface FrameDraw {
  frame: number;
  bones: WorldBone[];
  bindBones: WorldBone[];
  sprites: SpriteDraw[];
  skipped: string[];
}

interface Pivot {
  x: number;
  y: number;
}

function quatFromDegreesZ(deg: number): Quat {
  const rad = (deg * DEG) / 2;
  return { x: 0, y: 0, z: Math.sin(rad), w: Math.cos(rad) };
}

/** Pivot in cell pixels (origin top-left) from the layer albedo bbox + config fractions. */
function pivotPx(
  bbox: { x0: number; y0: number; x1: number; y1: number },
  fx: number,
  fy: number,
): Pivot {
  const w = Math.max(1, bbox.x1 - bbox.x0 + 1);
  const h = Math.max(1, bbox.y1 - bbox.y0 + 1);
  return { x: bbox.x0 + fx * w, y: bbox.y0 + (1 - fy) * h };
}

function cellPxToRig(px: number, py: number, unitsPerPx: number): { x: number; y: number } {
  // Canvas centre is the character origin: 256 px = canvasSize units.
  return { x: (px - 128) * unitsPerPx, y: (128 - py) * unitsPerPx };
}

export function buildFrameDraw(
  project: CharacterProject,
  index: TextureIndex,
  anim: Animation,
  frame: number,
  opts: FrameDrawBuildOptions,
): FrameDraw | null {
  const rig = project.animationRigs[0];
  if (!rig) return null;
  const sample = sampleRig(anim, frame, opts);
  if (!sample) return null;

  const canvasSize = opts.canvasSize ?? 26;
  const unitsPerPx = canvasSize / 256;

  // Bind chain: parentTip is false everywhere; walk parentIndex topologically.
  const bindPoses = rig.bindTransformList.map(transformToPose);
  const bindSkeleton = computeSkeleton(rig, bindPoses, { parentTip: false });
  const posedSkeleton = opts.restPose ? bindSkeleton : computeSkeleton(rig, sample.bones, { parentTip: false });

  // The character's placement rotation: what the root bone's bind -> pose delta does to the whole
  // rig. The tilted views tip every card by it, so spinning or tilting the hips turns the layer
  // planes along with the skeleton (Ari's Jump 2 spins a full 360 degrees about the vertical this
  // way). Each joint's own rotation stays in-plane - see the note at `delta` below.
  const rootIndex = rig.bones.find((b) => b.parentIndex < 0)?.boneIndex;
  const rootPosed = rootIndex === undefined ? undefined : posedSkeleton.get(rootIndex);
  const rootBind = rootIndex === undefined ? undefined : bindSkeleton.get(rootIndex);
  const placement =
    rootPosed && rootBind
      ? normalizeQuat(mulQuat(rootPosed.worldQuat, conjQuat(rootBind.worldQuat)))
      : { x: 0, y: 0, z: 0, w: 1 };
  const bindPlacement = conjQuat(placement);

  const sprites: SpriteDraw[] = [];
  const skipped: string[] = [];
  const pivotCache = new Map<string, Pivot>();

  for (let layerOrder = 0; layerOrder < rig.animationRigLayers.length; layerOrder++) {
    const layer = rig.animationRigLayers[layerOrder]!;
    const view = sample.layers.get(layer.uniqueId);
    if (view && !view.enabled) continue;
    // Which configuration the frame selects. The keyframe's layerFrameData names a config when the
    // layer is in SelectedConfig state, and the choice is not cosmetic: Ari's Idle selects the "front
    // on" leg art, so drawing configuration 0 there shows different artwork at the hip and legs.
    const resolved = resolveLayerSprite(layer, view);
    if (!resolved) {
      skipped.push(`${layer.uniqueId}: no configuration`);
      continue;
    }
    const config = resolved.config;
    const configIndex = resolved.configIndex;
    const boneIndex = resolved.boneIndex;
    const bone = posedSkeleton.get(boneIndex);
    const bindBone = bindSkeleton.get(boneIndex);
    if (!bone || !bindBone) {
      skipped.push(`${layer.uniqueId}: no bound bone`);
      continue;
    }
    const texture = index.byName.get(textureName(layer.uniqueId, configIndex, opts.kind, opts.side));
    if (!texture) {
      skipped.push(`${layer.uniqueId}: texture not in atlas index`);
      continue;
    }

    // Pivot from albedo bbox (plain framing). Cache per layer/config/texture rect.
    const pivotKey = `${layer.uniqueId}:${configIndex}:${texture.atlasIndex}:${texture.x},${texture.y},${texture.w},${texture.h}`;
    let pivot = pivotCache.get(pivotKey);
    if (!pivot) {
      const albedo = opts.kind === 'albedo' ? texture : index.byName.get(textureName(layer.uniqueId, configIndex, 'albedo', opts.side)) ?? texture;
      const bbox = opts.measure?.(albedo.atlasIndex, albedo) ?? { x0: 0, y0: 0, x1: albedo.w - 1, y1: albedo.h - 1 };
      // Shipped files contain sentinel pivot fractions (Katsuro "diabolo" 127, Spry "Blaster" 117,
      // Nimbi "3d Rim" 182) that are not fractions at all. Treat only those as centred. Values
      // slightly outside the art bbox are legitimate (Tate's tail 1.045, Lucille's thigh 1.636,
      // Dagen's hand -0.111): clamping those to 0.5 moved the pivot to the cell centre and made the
      // layer swing off the body in poses with big rotations.
      const clampFraction = (v: number | undefined): number =>
        typeof v === 'number' && Number.isFinite(v) && v >= -1 && v <= 2 ? v : 0.5;
      const fx = clampFraction(config.boneCenterOfRotationFractionXs?.[0]);
      const fy = clampFraction(config.boneCenterOfRotationFractionYs?.[0]);
      pivot = pivotPx(bbox, fx, fy);
      pivotCache.set(pivotKey, pivot);
    }

    const pivotCell = cellPxToRig(pivot.x, pivot.y, unitsPerPx);
    const bindPivotCell = { x: bindBone.world.x, y: bindBone.world.y };

    // In-plane rotation for the 2D composite. The authored quaternion carries out-of-plane
    // components, and the flat frames only ever show the projected rotation: Ari's left leg sits
    // 93 degrees out of plane against its bind, which is joint data and not a request to turn the
    // drawing edge-on. The tilted views get the card's real orientation from `quat3d` below.
    const delta = normalizeQuat(mulQuat(bone.worldQuat, conjQuat(bindBone.worldQuat)));
    const planarQ = quatFromDegreesZ(inPlaneDegrees(delta));

    // Scale the quad by the bone's scaleX/scaleY about the pivot.
    const sx = bone.scale.x;
    const sy = bone.scale.y;
    // Cell center (128,128) in rig units relative to pivot, scaled about pivot, rotated with the
    // quad so a layer never detaches from its bone.
    // bindPivotCell is kept for clarity/documentation of the contract (equals bindBone.world).
    void bindPivotCell;
    const centerOffset = { x: (0 - pivotCell.x) * sx, y: (0 - pivotCell.y) * sy, z: 0 };
    const rotated = rotateVec(planarQ, centerOffset);

    // worldCell = bone.world + R(planar) * ((cellCenter - pivotCell) * scale)
    const centerX = bone.world.x + rotated.x;
    const centerY = bone.world.y + rotated.y;

    // Tilted views: the card takes the character's placement rotation plus this layer's *own*
    // in-plane roll. The roll is measured against the placement so the root bone's rotation is not
    // applied twice, and a joint pivots its art in-plane rather than tipping the card.
    const ownRoll = quatFromDegreesZ(inPlaneDegrees(mulQuat(bindPlacement, delta)));
    const card3dQ = normalizeQuat(mulQuat(placement, ownRoll));
    const offset3d = rotateVec(card3dQ, centerOffset);

    // Depth sort key: bone z plus the depthOffset bias, in rig units. See depth.ts.
    const depth = layerSortDepth(bone.world.z, bone.depthOffset, 0);

    sprites.push({
      layerId: layer.uniqueId,
      layerName: layer.name,
      texture,
      atlasIndex: texture.atlasIndex,
      centerX,
      centerY,
      centerX3d: bone.world.x + offset3d.x,
      centerY3d: bone.world.y + offset3d.y,
      offsetZ3d: offset3d.z,
      order: layerOrder,
      depth,
      quat: planarQ,
      quat3d: card3dQ,
      width: canvasSize * sx,
      height: canvasSize * sy,
      pivotX: pivot.x,
      pivotY: pivot.y,
      side: opts.side,
      configIndex,
      maxDepthFront: config.maxDepthFront ?? 0,
      maxDepthBack: config.maxDepthBack ?? 0,
    });
  }

  // Back to front. The authored layer list is front-to-back, so the highest index paints first.
  sprites.sort((a, b) => b.order - a.order || a.depth - b.depth);

  return {
    frame,
    bones: [...posedSkeleton.values()],
    bindBones: [...bindSkeleton.values()],
    sprites,
    skipped,
  };
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Bounding box of the drawn sprites, used to frame the viewport. */
export function drawBounds(draw: FrameDraw): Bounds | null {
  if (!draw.sprites.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const sprite of draw.sprites) {
    const halfW = sprite.width / 2;
    const halfH = sprite.height / 2;
    const rad = 2 * Math.atan2(sprite.quat.z, sprite.quat.w);
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const reachX = halfW * cos + halfH * sin;
    const reachY = halfW * sin + halfH * cos;
    minX = Math.min(minX, sprite.centerX - reachX);
    maxX = Math.max(maxX, sprite.centerX + reachX);
    minY = Math.min(minY, sprite.centerY - reachY);
    maxY = Math.max(maxY, sprite.centerY + reachY);
  }
  return { minX, minY, maxX, maxY };
}
