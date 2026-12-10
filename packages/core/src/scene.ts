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
import { compareLayerDrawOrder, layerDepth } from './depth';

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
   *  Depth only decides parallax and draw order in the tilted views. */
  order: number;
  /** Rig units along the view axis. Bone z only: `depthOffset` never moves geometry. */
  spatialDepth: number;
  /** Authored `depthOffset`, draw-order bias only. Smaller draws further forward. */
  depthBias: number;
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

/**
 * Cell-space origin: the canvas centre in the 256 px cell.
 *
 * subq measured the game's bake implying x=127 rather than 128 and asked for this to be settled.
 * Measured directly, the residual offset between our rasterised composite and the bake's best
 * placement is +1, -1 or 0 with equal frequency across frames (mean 0.0 / -0.2 px over 9 frames), so
 * there is no systematic bias to remove: the residual is -1, 0 or +1 px, and the +1 is
 * quantisation, not an origin error. Kept at 128 =
 * the canvas centre the shipped cells are authored on.
 */
export const CANVAS_CENTER_PX = 128;

function cellPxToRig(px: number, py: number, unitsPerPx: number): { x: number; y: number } {
  // Canvas centre is the character origin: 256 px = canvasSize units.
  return { x: (px - CANVAS_CENTER_PX) * unitsPerPx, y: (CANVAS_CENTER_PX - py) * unitsPerPx };
}

/**
 * Where the flat composite reads a layer's rotation from.
 *
 * A layer's pose delta is a 3D quaternion. The 2D composite needs one angle, and there are two
 * defensible readings: the quaternion's in-plane (Z) component, or the screen angle of the bone's
 * X axis after projection. They disagree by more than 5 degrees on 78,366 of 247,628 layer-frames
 * (p90 70.8 degrees), so this is not a detail, but the game's own bakes rank them clearly:
 * `'quat'` (this default) gives Ari Idle@0 mask IoU 86.7% and mean colour error 33.1, while
 * `'projected'` gives 70.3% and 29.6. Higher IoU wins because the projected variant rotates the
 * limb art away from the silhouette the game drew; the colour gain is the artwork sliding inside
 * that wrong silhouette. Keep `'quat'` unless a runtime capture says otherwise.
 */
export const LAYER_ROTATION_SOURCE: 'quat' | 'projected' | 'jacobian' = 'quat';

/**
 * The card's basis after the full pose rotation, projected onto the screen plane.
 *
 * A layer is a plane; rotating it out of the screen plane foreshortens it, it does not just spin it.
 * `degrees` is where the projected card X axis points, and `sx`/`sy` are how much of the card's own
 * width and height survive the projection (1 = facing the camera, 0 = edge-on). Rotating about a
 * single axis - the common case, and the one that covers the 43.7% of transforms carrying >0.05 rad
 * of out-of-plane delta - this is exact; a general rotation also shears the quad, which this
 * approximates rather than models.
 */
export function projectedBasis(delta: Quat): { degrees: number; sx: number; sy: number } {
  const u = rotateVec(delta, { x: 1, y: 0, z: 0 });
  const v = rotateVec(delta, { x: 0, y: 1, z: 0 });
  return {
    degrees: Math.atan2(u.y, u.x) / DEG,
    // A floor keeps a card visible past edge-on; the shipped 3D view swaps surfaces instead of
    // letting a layer vanish, and a zero-width quad reads as the art being deleted.
    sx: Math.max(Math.hypot(u.x, u.y), 0.05),
    sy: Math.max(Math.hypot(v.x, v.y), 0.05),
  };
}

export function layerPlanarDegrees(
  delta: Quat,
  source: 'quat' | 'projected' | 'jacobian' = LAYER_ROTATION_SOURCE,
): number {
  if (source === 'quat') return inPlaneDegrees(delta);
  if (source === 'jacobian') return projectedBasis(delta).degrees;
  const x = rotateVec(delta, { x: 1, y: 0, z: 0 });
  return Math.atan2(x.y, x.x) / DEG;
}

/** How a static sprite cell's `packedTopLeftYOffset` maps into the 256 canvas. */
export type SpritePlacement = 'auto' | 'flip' | 'top' | 'center' | 'feet';

/** The shipped rule; see `spriteAnchorY`. */
export const SPRITE_PLACEMENT: SpritePlacement = 'auto';

/**
 * The y at which a sprite cell's centre is drawn, in cell pixels (top-left origin).
 *
 * `auto` exists because every fixed convention broke one character: `top` left Eben & Flo
 * `Side strong`@10 at 17.9 IoU (34.6 before the sprite path existed) while `flip` drops Katsuro
 * `Up strong`@0 from 91.2 to 35.1. The discriminator is in the geometry: every sprite cell in the
 * shipped cast is upper-body art (wings, swooshes, a katana swing), so a top-down reading that puts
 * the cell's centre *below the canvas centre* means that animation authored the offset bottom-up.
 * That is exactly `topPy > 128`, and it picks `top` for Katsuro (-0.1..9.6 rig) and Lotus
 * (2.5..4.2), the flip for Eben (-11.9..0.5). Scored on 12 baked frames: 11 improve, one -0.5,
 * mean IoU 68.85 -> 75.42. See docs/research/IMPLEMENTED.md.
 */
export function spriteAnchorY(
  cell: { packedTopLeftYOffset: number },
  height: number,
  mode: SpritePlacement = SPRITE_PLACEMENT,
): number {
  const topPy = cell.packedTopLeftYOffset + height / 2;
  const flipPy = 256 - cell.packedTopLeftYOffset - height / 2;
  if (mode === 'center') return 128;
  if (mode === 'feet') return 128 - cell.packedTopLeftYOffset;
  if (mode === 'top') return topPy;
  if (mode === 'flip') return flipPy;
  return topPy > 128 ? flipPy : topPy;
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
    // NearestConfig matches the pose against each config's authored bind orientation; without it
    // Buster's head can only ever draw config 0, up to 133 degrees away from the right drawing.
    const boneHint = posedSkeleton.get(layer.configurationList[0]?.boneIndices[0] ?? -1);
    const resolved = resolveLayerSprite(layer, view, boneHint?.worldQuat);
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
      // Side 1 is the reverse drawing, and 35 of the 376 shipped configs pivot it differently
      // (Ari's head 0.0968 front vs 0.1111 back, Kaien's belt 0.375 vs a sentinel). The sentinel
      // rule is the same on both sides.
      const frontX = config.boneCenterOfRotationFractionXs?.[0];
      const frontY = config.boneCenterOfRotationFractionYs?.[0];
      const backX = config.backSideBoneCenterOfRotationFractionXs?.[0] ?? frontX;
      const backY = config.backSideBoneCenterOfRotationFractionYs?.[0] ?? frontY;
      const fx = clampFraction(opts.side === 1 ? backX : frontX);
      const fy = clampFraction(opts.side === 1 ? backY : frontY);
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
    // `LAYERCONFIGROTATION_None` (904 layer-frames, mostly Nimbi's 6/7, Buster's 7/10, Katsuro's
    // 18/19) means the art keeps its authored orientation while the bone still carries it: honouring
    // it moves Ari Walk@3 from IoU 0.781 to 0.792 and cuts the head-layer disagreement 355 -> 306 px.
    const rotNone = resolved.rotationMode === 'LAYERCONFIGROTATION_None';
    // `jacobian` also foreshortens the card by the full pose rotation; the other seams only pick an
    // angle. Kept behind LAYER_ROTATION_SOURCE until the bake says it wins.
    const jac = !rotNone && LAYER_ROTATION_SOURCE === 'jacobian' ? projectedBasis(delta) : null;
    const squeezeX = jac ? jac.sx : 1;
    const squeezeY = jac ? jac.sy : 1;
    const planarQ = rotNone ? { x: 0, y: 0, z: 0, w: 1 } : quatFromDegreesZ(layerPlanarDegrees(delta));

    // Scale the quad by the bone's scaleX/scaleY about the pivot.
    const sx = bone.scale.x;
    const sy = bone.scale.y;
    // Cell center (128,128) in rig units relative to pivot, scaled about pivot, rotated with the
    // quad so a layer never detaches from its bone.
    // bindPivotCell is kept for clarity/documentation of the contract (equals bindBone.world).
    void bindPivotCell;
    const centerOffset = {
      x: (0 - pivotCell.x) * sx * squeezeX,
      y: (0 - pivotCell.y) * sy * squeezeY,
      z: 0,
    };
    const rotated = rotateVec(planarQ, centerOffset);

    // worldCell = bone.world + R(planar) * ((cellCenter - pivotCell) * scale)
    const centerX = bone.world.x + rotated.x;
    const centerY = bone.world.y + rotated.y;

    // Tilted views: the card takes the character's placement rotation plus this layer's *own*
    // in-plane roll. The roll is measured against the placement so the root bone's rotation is not
    // applied twice, and a joint pivots its art in-plane rather than tipping the card.
    const ownRoll = rotNone
      ? { x: 0, y: 0, z: 0, w: 1 }
      : quatFromDegreesZ(inPlaneDegrees(mulQuat(bindPlacement, delta)));
    const card3dQ = normalizeQuat(mulQuat(placement, ownRoll));
    const offset3d = rotateVec(card3dQ, centerOffset);

    // Depth: bone z is the only term that moves the card; depthOffset only orders the draws.
    const depth = layerDepth(bone.world.z, bone.depthOffset);

    // Per-frame canvas transform, tilted views only. The flat composite deliberately ignores it:
    // its bake does not move when these animate. Applied about the character origin, with the
    // offsets converted from canvas pixels at the same 26/256 the cells use.
    const canvas = sample.canvas;
    const canvasScale = canvas.active ? canvas.scale : 1;
    const canvasOff = canvas.active
      ? { x: canvas.x * unitsPerPx, y: canvas.y * unitsPerPx, z: canvas.z * unitsPerPx }
      : { x: 0, y: 0, z: 0 };
    const center3dX = (bone.world.x + offset3d.x) * canvasScale + canvasOff.x;
    const center3dY = (bone.world.y + offset3d.y) * canvasScale + canvasOff.y;

    sprites.push({
      layerId: layer.uniqueId,
      layerName: layer.name,
      texture,
      atlasIndex: texture.atlasIndex,
      centerX,
      centerY,
      centerX3d: center3dX,
      centerY3d: center3dY,
      offsetZ3d: offset3d.z * canvasScale + canvasOff.z,
      order: layerOrder,
      spatialDepth: depth.spatial,
      depthBias: depth.bias,
      quat: planarQ,
      quat3d: card3dQ,
      width: canvasSize * sx * squeezeX,
      height: canvasSize * sy * squeezeY,
      pivotX: pivot.x,
      pivotY: pivot.y,
      side: opts.side,
      configIndex,
      maxDepthFront: config.maxDepthFront ?? 0,
      maxDepthBack: config.maxDepthBack ?? 0,
    });
  }

  // Static sprite sheets: animation-level overlay cells that are not rig layers at all. They live in
  // the animation's sprite timeline, reference a packed cell by `cellIndex`, and are self-positioned
  // inside the 256 canvas by `packedTopLeft*`. Skipping them loses whole effects: Eben & Flo
  // `Side strong` frames 6-13 carry 122 px tall swooshes, and the game's bake holds 2.3x our opaque
  // pixels on frame 10 without them.
  const spriteKeys = anim.spriteKeyframesDict_keys ?? [];
  if (spriteKeys.length) {
    let keyIndex = -1;
    let keyFrame = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < spriteKeys.length; i++) {
      const f = spriteKeys[i]!;
      if (f <= frame && f > keyFrame) {
        keyFrame = f;
        keyIndex = i;
      }
    }
    const cells = keyIndex >= 0 ? (anim.spriteKeyframesDict_values?.[keyIndex]?.contentList ?? []) : [];
    const spriteTimelines = new Map((anim.animationTimelines ?? []).map((t) => [t.timelineId, t]));
    for (let ci = 0; ci < cells.length; ci++) {
      const cell = cells[ci];
      if (!cell) continue;
      // Effect timelines are glow/impact layers with their own blending and opacity rules, not
      // opaque art. Buster's `Down strong` carries three of them, and compositing them as albedo
      // cost 6.3 points of silhouette IoU. They stay skipped until the effect pass exists.
      if (spriteTimelines.get(cell.timelineId)?.isEffectLayer) continue;
      const texture = index.byName.get(`staticSprite_${anim.uniqueId}_${cell.cellIndex}`);
      if (!texture) {
        skipped.push(`sprite ${cell.cellIndex}: not in atlas index`);
        continue;
      }
      const effectScale = Number.isFinite(cell.effectScale) && cell.effectScale > 0 ? cell.effectScale : 1;
      // `packedTopLeft*` and the effect offsets are canvas pixels, the same space as a layer cell.
      // The Y offset is authored from the bottom of the 256 canvas (UE's Y-up), so it flips.
      const px = cell.packedTopLeftXOffset + texture.w / 2 + (Number.isFinite(cell.effectOffsetX) ? cell.effectOffsetX : 0);
      const pyOffset = Number.isFinite(cell.effectOffsetY) ? cell.effectOffsetY : 0;
      const py = spriteAnchorY(cell, texture.h) + pyOffset;
      const center = cellPxToRig(px, py + pyOffset, unitsPerPx);
      sprites.push({
        layerId: `sprite:${anim.uniqueId}:${cell.timelineId}:${cell.cellIndex}`,
        layerName: `sprite ${cell.cellIndex}`,
        texture,
        atlasIndex: texture.atlasIndex,
        centerX: center.x,
        centerY: center.y,
        centerX3d: center.x,
        centerY3d: center.y,
        offsetZ3d: 0,
        // Painted last, so it sorts below every layer: the sort is descending order, then draw order.
        order: -1 - ci,
        spatialDepth: 0,
        depthBias: 0,
        width: texture.w * unitsPerPx * effectScale,
        height: texture.h * unitsPerPx * effectScale,
        quat: { x: 0, y: 0, z: 0, w: 1 },
        quat3d: { x: 0, y: 0, z: 0, w: 1 },
        pivotX: 0,
        pivotY: 0,
        side: 0,
        configIndex: cell.cellIndex,
        maxDepthFront: 0,
        maxDepthBack: 0,
      });
    }
  }

  // Back to front. The authored layer list is front-to-back, so the highest index paints first.
  sprites.sort(
    (a, b) =>
      b.order - a.order ||
      compareLayerDrawOrder(
        { spatial: a.spatialDepth, bias: a.depthBias },
        { spatial: b.spatialDepth, bias: b.depthBias },
      ),
  );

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

/**
 * Widest bone-z spread over one animation, in rig units.
 *
 * The tilted views scale the layer stack so it reads as depth without pulling parts off each other.
 * Scaling each *frame* to the same spread is what makes the body accordion: within Ari's
 * `Down strong` the authored spread runs 0.98..4.63 rig units (`tools/depth-spread-probe.ts`), so a
 * per-frame normaliser rescales the stack 4.7x between two frames of one animation. This reference
 * is the animation's own maximum, so the scale holds still while scrubbing and the widest pose lands
 * on the tested budget.
 */
export function animationDepthSpread(project: CharacterProject, anim: Animation, opts: SampleOptions = {}): number {
  const rig = project.animationRigs[0];
  if (!rig) return 0;
  const frames = [...new Set(anim.animationRigKeyframesDict_keys)].sort((a, b) => a - b);
  let lo = Infinity;
  let hi = -Infinity;
  for (const frame of frames) {
    const sample = sampleRig(anim, frame, opts);
    if (!sample) continue;
    const skeleton = computeSkeleton(rig, sample.bones, { parentTip: false });
    for (const bone of skeleton.values()) {
      if (bone.world.z < lo) lo = bone.world.z;
      if (bone.world.z > hi) hi = bone.world.z;
    }
  }
  return hi > lo ? hi - lo : 0;
}
