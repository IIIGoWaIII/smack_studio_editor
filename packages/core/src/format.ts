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

export interface Timeline {
  timelineId: number;
  timelineType: string;
  name: string;
  enabledInGame: boolean;
  visibleInEditor: boolean;
  animationRigUniqueId: string;
  isEffectLayer: boolean;
}

export interface Animation {
  uniqueId: string;
  name: string;
  numFrames: number;
  animationGroupUniqueId: number;
  enabled: boolean;
  animationTimelines: Timeline[];
  animationRigKeyframesDict_keys: number[];
  animationRigKeyframesDict_timelineIds: number[];
  animationRigKeyframesDict_values: RigKeyValue[];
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
