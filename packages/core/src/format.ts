// Shapes of the shipped character.txt document. Only the parts we read today are
// typed strictly; the file also carries action scripts, hitboxes and variables that
// the editor will grow into later.

export interface Vec4 {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface BoneTransform {
  boneIndex: number;
  x: number;
  y: number;
  z: number;
  rotation: number;
  tilt: number;
  spin: number;
  rotationQuat: Vec4;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  applyScaleToChildren: boolean;
  depthOffset: number;
  parentBoneIndex: number;
}

export interface Bone {
  name: string;
  depth: number;
  color: string;
  length: number;
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  boneIndex: number;
  parentIndex: number;
}

/** A 4x4 rotation serialized as four columns. The rotation part is xPlane/yPlane/zPlane
 *  (each a (w,x,y,z) vector); wPlane is the identity row. */
export interface SerializedMatrix {
  xPlane: Vec4;
  yPlane: Vec4;
  zPlane: Vec4;
  wPlane: Vec4;
}

export interface LayerConfig {
  name: string;
  uniqueId: number;
  boundState: boolean;
  boneIndices: number[];
  boneCenterOfRotationFractionXs: number[];
  boneCenterOfRotationFractionYs: number[];
  backSideBoneCenterOfRotationFractionXs?: number[];
  backSideBoneCenterOfRotationFractionYs?: number[];
  boneRotations: number[];
  boneTilts: number[];
  boneSpins: number[];
  /**
   * The bound bone's world bind rotation for this config. A multi-config layer holds the same
   * layer drawn at different angles, and this is the only per-config field that says which one:
   * Buster's head is authored as "", "65", "Straight on", "135", "back", "side", 45 degrees apart.
   * `LAYERCONFIGSTATE_NearestConfig` matches the posed bone against these, so without it a
   * turning head can only ever draw config 0 (off by up to 133 degrees).
   */
  bindRotationMatrices?: SerializedMatrix[];
  boneScaleXs?: number[];
  boneScaleYs?: number[];
  boneScaleZs?: number[];
  maxDepthFront: number;
  maxDepthBack: number;
}

export interface RigLayer {
  uniqueId: string;
  name: string;
  enabled: boolean;
  configurationList: LayerConfig[];
}

export interface AnimationRig {
  uniqueId: string;
  name: string;
  outlineEnabled: boolean;
  bones: Bone[];
  bindTransformList: BoneTransform[];
  animationRigLayers: RigLayer[];
}

export interface LayerFrameData {
  enabled: boolean;
  layerUniqueId: string;
  layerConfigState: string;
  layerRotationMode: string;
  activeConfigUniqueId: number;
}

export interface RigKeyContent {
  animationRigUniqueId: string;
  layerFrameDatas: LayerFrameData[];
  boneTransformList: BoneTransform[];
}

export interface RigKeyValue {
  contentList: RigKeyContent[];
  overrideCanvasScale: number;
  overrideCanvasOffsetX: number;
  overrideCanvasOffsetY: number;
  overrideCanvasOffsetZ: number;
  tweenDisabled: boolean;
}

/**
 * One cell of a static sprite sheet, drawn as an overlay on the character canvas.
 *
 * These are not rig layers: they live in the animation's `spriteKeyframesDict_*` streams (timeline
 * type `Sprite`) and reference a packed cell by `cellIndex`, whose atlas entry is named
 * `staticSprite_<animationUniqueId>_<cellIndex>`. `packedTopLeft*` place the art inside the 256
 * canvas, so a sprite is self-positioned like a layer is not.
 *
 * Ignoring them loses whole effects: Eben & Flo `Side strong` frames 6-13 carry 122 px tall swooshes
 * and the game's bake holds 2.3x our opaque pixels without them.
 */
export interface SpriteKeyContent {
  uniqueId: string;
  timelineId: number;
  packedWidth: number;
  packedHeight: number;
  packedTopLeftXOffset: number;
  packedTopLeftYOffset: number;
  atlasX: number;
  atlasY: number;
  cellIndex: number;
  effectGlowMultiplier: number;
  effectOpacity: number;
  effectScale: number;
  effectOffsetX: number;
  effectOffsetY: number;
  effectOffsetZ: number;
}

export interface SpriteKeyValue {
  contentList?: Array<SpriteKeyContent | undefined>;
  tweenDisabled?: boolean;
}

export interface Timeline {
  timelineId: number;
  timelineType: string;
  name: string;
  enabledInGame: boolean;
  visibleInEditor: boolean;
  animationRigUniqueId: string;
  isEffectLayer: boolean;
  /** When true, this timeline's keyframes carry `overrideCanvasScale/Offset*` that replace the
   *  document-level canvas settings for the whole frame. 67 of the 962 shipped rig timelines set it. */
  overrideGlobalCanvasSettings?: boolean;
}

export interface Animation {
  bakedSpriteKeyframesDict_keys?: number[];
  bakedSpriteKeyframesDict_values?: { uniqueId: string; x: number; y: number }[];
  uniqueId: string;
  name: string;
  numFrames: number;
  animationGroupUniqueId: number;
  enabled: boolean;
  animationTimelines: Timeline[];
  animationRigKeyframesDict_keys: number[];
  animationRigKeyframesDict_timelineIds: number[];
  animationRigKeyframesDict_values: RigKeyValue[];
  /** Runtime texture names for the packed sprite sheets; the atlas entries are named
   *  `staticSprite_<animationUniqueId>_<cellIndex>`, so the names here are not needed to draw. */
  staticSpriteSheets?: string[];
  spriteKeyframesDict_keys?: number[];
  spriteKeyframesDict_timelineIds?: number[];
  spriteKeyframesDict_values?: SpriteKeyValue[];
}

export interface AnimationGroup {
  name: string;
  uniqueId: number;
}

export interface CharacterProject {
  name: string;
  versionNumber: string;
  scale: number;
  shieldScale: number;
  globalCanvasScale: number;
  globalCanvasOffsetX: number;
  globalCanvasOffsetY: number;
  globalCanvasOffsetZ: number;
  animationRigs: AnimationRig[];
  animationGroups: AnimationGroup[];
  animations: Animation[];
}
