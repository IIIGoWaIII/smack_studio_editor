# The shipped character editor: complete feature inventory

Reverse-engineering pass over the installed game at
`D:\Games\SteamLibrary\steamapps\common\Smack Studio`, 2026-12-08.
This document is the master map. Each feature area gets its own document under
`docs/features/`, written against the evidence listed here.

## Evidence sources

| # | Source | What it proves | Reliability |
| --- | --- | --- | --- |
| 1 | `SmackStudio/Binaries/Win64/SmackStudio-Win64-Shipping.exe` (92,910,592 bytes) | Reflection name table in plain ASCII: class, struct, enum and BlueprintCallable names. Proves a capability exists and what it is called. Does **not** prove semantics. | Observed (names) |
| 2 | `SmackStudio/Data/Characters/*/character.txt` (16 characters, JSON) | The editor's serialized document model. Every field the editor writes. | Observed |
| 3 | `SmackStudio/Data/Characters/*/atlas0.png`, `atlas1.png`, `texturesDataBinary.txt` | The pixels the editor bakes and the atlas index that addresses them. | Observed |
| 4 | `SmackStudio/Data/Characters_template`, `Characters_special`, `Testing` | Unshipped-scenario fixtures, useful for edge cases. | Observed |
| 5 | Headless repro tools in `tools/` | Renders, crops, statistics that confirm 2 and 3 mechanically. | Derived |
| 6 | Targeted disassembly (`docs/06-binary-evidence.md`) | Code addresses behind menu strings, plus the in-memory 80-byte transform record | Observed / derived |

The string dump is at
`C:\Users\rafal\AppData\Local\Temp\opencode\smack-strings.txt` (121,923 unique
strings, >=5 chars, ASCII + UTF-16LE). Regenerate with
`node tools/extract-strings.mjs <exe> <out>`. No runtime instrumentation was used
in this pass; every claim below is either a shipped-data observation or an
explicit inference.

The editor's menu and button labels recovered from the same table are collected in
`docs/features/ui-labels.txt` (120 labels, regenerate with
`node tools/extract-ui-labels.mjs`). They are the closest thing to a screenshot of the
shipped UI and they name the actual commands the editor exposes.

### Limitation of this pass

Function-body analysis of the 92.9 MB shipping executable was first attempted through the
MCP Ghidra provider and hit its 330 s startup deadline. It later succeeded by running the
REA CLI out of process with `REA_GHIDRA_STARTUP_TIMEOUT_MS=2000000`, `GHIDRA_INSTALL_DIR`
and `JAVA_HOME` set. The inventory came back complete (182,080 procedures, 95,441 strings),
but the import is ephemeral and the image has no symbols, so follow-up work uses a PE
xref scanner plus targeted Capstone disassembly instead. Results, addresses and limits are
recorded in `docs/06-binary-evidence.md`. The composition maths lives in materials inside
the 8.8 GB pak, not in the exe, so the depth mapping stays labelled inference until that is
extracted.

## 1. The editor's class surface

`ACharacterEditorGameMode` hosts the editor. Its widget classes, all present in
the binary:

```
CharacterEditorScreenWidget          root screen
  CharacterAnimationPane             animation list / groups
  AnimationRigDetailsPane            rig authoring, the biggest one
    AnimationRigFrameConfigPane      per-frame layer config state
  BoneSettingsPane                   bone scalars
  BoneListPane                       bone tree
  BindBoneSettingsPane               bind-mode bone settings
  PreviewBoneSettingsPane            preview-mode bone settings
  BindingBoneListPane                which bone a layer binds to
  BindingBoneTransformPane           pivot fractions / bind matrices
  SpriteListPane                     sprite layers
  SpriteViewsPane                    per-config sprite variants
  SpriteLayerPropertiesPane          layer settings
  SpriteDetailsPane                  (active flag; sprite sheet detail view)
  ActionsPane                        action script list
  PointActionsPane                   per-action parameter editor
  HitboxEditWidget                   hitbox dragger
  GrabLocatorEditWidget              grab point dragger
  TweenSettingsPane                  tween controls
  TweenSettingsWidget
  TimelineWidget / TimelineFrameWidget / TimelineParentPaneWidget /
  TimelineTitleOptionWidget          the timeline itself
  CameraModePane                     2D / 2.5D / 3D camera switch
  DrawingPane                        sprite painting surface
  GlobalSettingsPane                 canvas, grid, music
  AddContentPane / AddTimelinesPane  new timeline / content pickers
  OptionListPane, SelectedObjectPane
```

Enums that define the editor's modes, verbatim from the binary:

```
EEditorCameraMode            EDITORCAMERAMODE_2D | _25D | _3D
EAnimationRigDetailsMode     ANIMATIONRIGDETAILSMODE_3D | _Bind | _Bones | _Preview | _Sprites
EAnimationRigFrontOrBack     ANIMATIONRIGFRONTORBACK_None | _Front | _Back
EBoneDragMode                BONEDRAG_None | _2DMovement | _2DRotation | _3DRotation |
                             _Scale | _Resize | _Spin | _Tilt | _ZPosition | _DepthOffset | _Add
ESpriteDrawingMode           SPRITEDRAWING_Paint | _Erase | _Fill | _Eyedropper | _Move |
                             _Selection | _SelectionMove | _SelectionResize | _SelectionRotate |
                             _SelectionFinished
EHitboxDragMode              (hitbox move/resize)
EAnimationRigLayerConfigState  NearestConfig | SelectedConfig
EAnimationRigLayerRotationMode Full | None
EAnimationRigLayerLayerFrame  (per-frame enable/config/rotation)
ESpriteDrawingMode, ESpritePivotMode, ESpriteCollisionMode (paper2d, engine side)
EAnimationBakingMode         DontSave | SaveToBakedSprites | SaveToNewSpriteLayer
EAnimationImportMode         RegularKeyframes | UseKeyframeGuide
```

## 2. The depth / 2.5D / 3D subsystem (the core of the request)

This is the part the request calls out. It is **five cooperating mechanisms**, not
one field.

### 2.1 Three editor camera modes

- `EDITORCAMERAMODE_2D`: flat orthographic front view.
- `EDITORCAMERAMODE_25D`: orthographic view at an angle, so authored depth is
  visible as offset/parallax but the character still renders as billboards.
- `EDITORCAMERAMODE_3D`: free camera. `EditorCameraPawn_Turn/TurnRate/LookUp/
  LookUpRate/MoveRight/MoveForwardOrUp/MoveUp`, `CameraOrbitDistance`,
  `CameraOrthoWidth`, `CamOrthoZoom`, `bIsOrthographic`, `CameraFOV`,
  `DefaultCameraPosition`.
- Camera state panes: `CameraModePane`, `AnimationRigDetailsCamera`, `SavedCameraMode`.
- `3DBoneObject`, `3DBoneSphere`, `AnimCameraActor`: bone visuals are real 3D
  objects/spheres, not 2D overlays.

### 2.2 Per-bone depth, two independent channels

Every keyframe bone transform carries `z` **and** `depthOffset` **and**
`scaleZ` **and** `applyScaleToChildren`:

```json
{ "boneIndex": 2, "x": 0, "y": 0, "z": 0, "rotation": 0, "tilt": 0, "spin": 0,
  "rotationQuat": {"x":0,"y":0,"z":0,"w":1},
  "scaleX": 1, "scaleY": 1, "scaleZ": 1, "applyScaleToChildren": true,
  "depthOffset": -96.30000305175781, "parentBoneIndex": 1 }
```

Measured over Ari's 7,668 shipped bone transforms:

| field | range | distinct | note |
| --- | --- | --- | --- |
| `z` | -0.7443 .. 0.9677 | 443 | rig/world units, sparse (most bones 0) |
| `depthOffset` | -207.854 .. 203.400 | 706 | **canvas depth units**, dense, unclamped (cast range -406 .. 409) |
| `scaleZ` | 1 | 1 | always 1 in Ari; still a real field |
| bone `depth` (rig authoring) | 0 for all 12 Ari bones | 1 | sort key for the bone list, not render depth |

Linear fit of `z` against `depthOffset` over all 7,668 pairs:
`slope=0.000058, intercept=0.001636, r=0.0215, maxErr=0.9668`. **They are
independent channels.** `z` moves the whole bone (and its layer) forward/back;
`depthOffset` shifts the layer's *slice inside its own depth field*, in canvas
pixels. `BONEDRAG_ZPosition` and `BONEDRAG_DepthOffset` are separate drag modes,
which confirms the split.

Idle frame 0 is a good example: `head` has `depthOffset=-96.30`, `lleg` has
`+32.64`, `lfoot` has `z=-0.2951`; every other bone is at zero. So depth is
authored per bone, sparsely, and only where the artist needed it.

Authoring helpers in the binary: `ApplyDefaultDepthOffsetsToAnimationRig`,
`ApplyZeroDepthOffsetsToAnimationRig`, `CopyBoneDepthsToAnimationTriggered`,
`CopyBoneDepthsToAllAnimationsTriggered`,
`ConvertPositionToDepthOffsetForAnimationTriggered`,
`ConvertPositionToDepthOffsetForAllAnimationsTriggered`.

### 2.3 Per-pixel depth maps

Each rig layer configuration owns two 256x256 **depth textures**, one per side:

```
AnimationRigLayerFrontDepthTextureKeys / Values
AnimationRigLayerBackDepthTextureKeys / Values
```

On disk they are atlas entries named `Layer<id>_<config>_depth_0` and
`..._depth_1`, 256x256, grayscale, RGBA with alpha. Cropping them confirms a soft
grayscale gradient shaped exactly like the layer's albedo (`tools/crop-textures.ts`,
`tools/depth-texture-report.ts`). Values are 0..255, black outside the silhouette.

Each configuration stores the depth range it uses:

```json
{ "maxDepthFront": 17.5128, "maxDepthBack": 13.0341 }   // head, Default
{ "maxDepthFront":  8.9364, "maxDepthBack":  8.9364 }   // hair, Default
{ "maxDepthFront":  3.9088, "maxDepthBack":  3.9088 }   // rarm, Default
```

So the depth texture's 0..255 is remapped through `maxDepthFront`/`maxDepthBack`
to a per-pixel depth in rig units. Ranges measured across Ari's 21 configurations:
3.9088 .. 17.5128.

### 2.4 The per-pixel depth painting tool

A full painting tool exists for authoring those maps:

```
DepthDrawingToolActive              DepthDrawingToolColor
DepthDrawingToolSize                DepthDrawingToolOpacity
DepthDrawingToolFalloff             DepthDrawingToolRetainClosedOutline
DepthDrawingToolClosedOutlineSlope  DepthDrawingToolCurrentLocation
DepthDrawingToolPreviousTexture     DepthDrawingToolCurrentTextureWithoutClosedEdges
DepthDrawingToolPrevLocation        DepthDrawingToolDistancesToEdge
InitializeDepthDrawing              UpdateDepthTextureDrawing
UpdateDepthTexturePreview           EndDepthTextureDrawing
DepthTexturePaneOpened / Closed     StartDepthTextureDrawing
DepthTextureEditingFrontSide        DepthTexturePaneClosed
RevertDepthTexture                  RestoreDefaultDepthTexture
Restore default depth               Set depth
Undo isn't available while editing a depth texture
CopyAllTexturesFrontToBack          CopyCurrentTextureFrontToBack
CopyCurrentTextureBackToFront       CopyCurrentTextureFrontToBack
```

Behaviour read from the names: paint a grayscale value with a soft falloff brush,
optionally retaining the silhouette's closed outline and using distance-to-edge as
a slope input; edit front and back sides; copy one side to the other; revert to the
last saved texture. Depth painting is explicitly **outside the undo stack** — the
editor tells the user so. That is a real limitation to beat.

### 2.5 Depth-driven sprite deformation

Two more per-pixel maps ride along with depth and decide *how* the flat drawing
deforms under the rig:

```
Layer<id>_<config>_boneWeight_0 / _1     per-pixel bone weight
DynamicSpriteBoneWeightTextures / _array
DynamicSpriteHeightTextures / _array
DynamicSpriteNormalTextures / _array
DynamicSpriteInitialTextures / _array
DynamicSpriteScaledUpTextures / _array
BoneWeightTextures / BoneWeights
```

`boneWeight` is flat in every Ari layer that is bound to a single bone (measured:
`min=0,max=0` or `min=255,max=0` over the silhouette, i.e. constant), which is
consistent: one bone = constant weight. The `*Textures_array` families and
`DynamicSpriteHeightTextures` show the editor also derives height and normal maps
at runtime from depth, so the 2.5D shading follows the painted depth.

### 2.6 Compositing

```
BaseTextureAtlasMaterial, BaseTextureAtlasMaterial_effectLayers
BaseSpriteLayerMaterial
StaticSpriteSheetRenderTarget1..4
AnimationRigLayerFront/BackTexture, ...ScaledUp..., ...Depth..., ...BoneWeight...
```

So the layer is baked into render targets (front/back albedo, scaled-up albedo,
depth, bone weight) and composited by a material.

**Correction from the pak pass:** the shipped materials were extracted and do not take depth
as an input. `M_CharacterSprite` and `M_CharacterSprite_MultiAtlas` are flat unlit alpha-composite sprite
materials (`BLEND_AlphaComposite`, `SM_Unlit`, `SamplingScale`, `alphaMultiplier`, `Offset`),
and the character editor owns no depth material. So depth and bone weight feed the editor-side
derived textures and the 3D rig-detail mesh, not the battle renderer, and draw order is
per-actor at the layer's world Z rather than a material sort. See §2.7 and
`docs/features/02-depth-3d-pipeline.md` §"What the pak actually contains".

### 2.7 Cross-area constants (resolved and open)

Two pixel spaces exist and they are **not** the same scale. Conflating them is the
single easiest way to get the rebuild wrong.

**Layer canvas space, and the rig binding contract.** The canvas is **26 rig units across
256 px**, i.e. **9.84 px per rig unit** (0.1017 units per px). This is not an estimate: the
layer pivot fractions and the bone bind positions agree to **0.46 px mean, 1.0 px worst**
across all 12 Ari layers when the bind chain is walked **without** a parent-tip offset and
the cell is `px = 128 + S·x, py = 128 - S·y` with `S = 9.8378` (least-squares fit).
Reproduce with `npx tsx tools/pivot-contract-fit.ts`. The same fit rejects the
parent-tip model (4.24 px mean, 9.2 px worst) and rejects the 24.8-unit constant
(5% error, about 6 px at the character's edges). This is the highest-confidence geometric
fact in the whole pass: a layer's pivot fraction *is* its bone's bind position.

A height-based estimate (`87 px` character in the layer canvas over an `8.349 unit`
tip-connected skeleton, giving 10.42 px/unit) was tried first with
`npx tsx tools/px-per-unit.ts` and is **wrong**: bone `length` is the visual bone length,
not the joint-to-child distance, so skeleton extent is not silhouette height. The pivot
fit above is the authoritative measurement.

**Grab locator space.** Grab `position` is in pixels too, but on a per-character fitted
canvas, not the 26-unit layer canvas. Measured `grab.y / hurtboxTopY` medians across
all 16 characters range from 22.56 (Nimbi) to 41.59 (Buster), so no single constant
exists; each character's grab canvas is scaled to its own body
(`npx tsx tools/grab-scale-all.ts`). Ari's median is 30.37, and a head-height grab lands
at y=261 px, just past the 256 cell edge. hitboxes themselves are in rig units
(`08-hitboxes.md`), so a hitbox and a grab point in the same frame are in different
units and must be converted at the character's fitted scale.

**Contact shadow projection with depth.** `depthOffset` sits in layer canvas depth space(unclamped: Ari -207.85..203.40, whole cast -406.08..409.46, so a layer can be biased more
than one canvas width); bone `z` sits in rig units as a true view-axis translation
(cast range -17.84..19.05, and 21.5% of transforms are exactly zero while another 30.2%
are float dust); per-pixel depth is `(value / 255) * maxDepth_side`, front positive and
back negative, in canvas units. That last mapping is an inference, but a well-supported
one: `maxDepth / maxSpriteExtent` is 0.018..0.072, and if `maxDepth` were rig units the
head's 17.51 would be 13.6x its own 1.2813 bone length. The composition order recorded in
`14-canvas-settings.md` is canvas, then bone `z`, then `depthOffset`, then per-pixel
depth. The exact sign and axis convention is still open and needs a render-versus-baked
comparison; see `docs/features/02-depth-3d-pipeline.md` §Open questions.

**The depth map and the drawn art are in different framings of the same 256 cell.** The
plain `<layer>_<cfg>_0` cell is what the pivot contract is defined against (0.46 px mean),
but the `_depth_` and `_boneWeight_` cells are authored on the `_scaledUp_` framing, which
is a 2x-32x zoom clipped to 256. Support IoU of the depth map is 0.948..0.979 against
scaled-up and 0.000..0.055 against plain; fitting the pivot contract to scaled-up instead of
plain raises the error from 0.46 px to 84.37 px mean
(`tools/depth-support-frame.ts`, `tools/pivot-which-texture.ts`). Any consumer must remap
depth/weight UVs into the plain framing, or author all three on one grid.

**Per-pixel depth does not reach the battle renderer (observed from the pak).** The 8.8 GB
`SmackStudio-WindowsNoEditor.pak` has an AES-encrypted index, but its package data is
plaintext, so the material vocabulary was read directly. The character materials
(`/Game/SharedAssets/Materials/SpriteRendering/M_CharacterSprite` and
`M_CharacterSprite_MultiAtlas`) are flat unlit alpha-composite sprite materials with no depth,
height, normal or bone-weight texture parameter, and the character editor owns no depth
material at all. `BaseTextureAtlasMaterial` is not a cooked asset name (0 hits in 8.8 GB).
So depth feeds the editor-side derived textures (`DynamicSpriteHeightTextures`,
`DynamicSpriteNormalTextures`, `DynamicSpriteBoneWeightTextures`, `AnimationRigMeshData`)
and the 3D rig-detail preview, not the battle render path. Details and tooling:
`docs/features/02-depth-3d-pipeline.md` §"What the pak actually contains",
`docs/06-binary-evidence.md`.

**Runtime confirmation (Frida).** The same conclusion was re-checked in the running game:
a UTF-16 scan over 8.7 GB of readable memory returned the engine FName pool, with the real
asset names (`M_CharacterSprite`, `M_CharacterSprite_MultiAtlas`, `M_EffectSprite`), their
parameter blocks (`RenderTarget`, `NumCharacterTilesSquare`, `CharacterTileX/Y`,
`ColorTransformRow1..3`), and the editor mesh path (`BaseMeshMaterial`, `MeshMaterialInstances`,
`CameraMesh`, `HeightTextures`, `NormalTextures`, `BoneWeightTextures`). No character material
parameter is a depth map. The 256-sprite message was also traced: its guard compares a
content index against -1 and a flag at `[singleton+0x3b6e8]` that has 50 readers and zero
writers in `.text`, and the containing function has no `cmp ..., 0x100` — so 256 is a UI
label, not an enforced cap.

### 2.8 Canvas transforms

`globalCanvasScale/OffsetX/Y/Z` in the document, and each keyframe may override
them (`overrideCanvasScale`, `overrideCanvasOffsetX/Y/Z`), and each timeline may
override again (`overrideGlobalCanvasSettings`). The binary has
`RevertGlobalCanvasSettings_UndoEntry` and the user-facing warning
`"otherTimelineAlreadyOverridesGlobalCanvasSettings"`.

## 3. Every other feature area, by name

### 3.1 Timeline and keyframes
`TimelineWidget`, `TimelineFrameWidget`, `TimelineParentPaneWidget`,
`TimelineTitleOptionWidget`. Operations: `AddNewTimelineToCurrentAnimation`,
`DeleteTimelineFromCurrentAnimation`, `DeleteSelectedTimelines`,
`RepositionTimelineInCurrentAnimation`, `GetAnimationTimeline`, `SetTimelineName`,
`SetTimelineEnabled`, `SetTimelineVisibleInEditor`, `SetTimelineLength`,
`SetTimelineLengthMode`, `LoadSettingsForCurrentTimeline`,
`GetSpriteAndAnimRigTimelinesForCurrentAnimation`, `SelectFirstTimelineOfType`,
`SetIconBasedOnTimelineType`. Guard rails: `"Position timelines cannot be deleted"`,
`"Tried to paste frames, but only one timeline of this type is allowed"`.
Keyframes: `AddEmpty<Category>Keyframe` for sprite, action, player hitbox, attack
hitbox, trigger hitbox, animation rig, grab locator, stage object transform, plus
`bakedSprite`. `LockKeyframesToGrid`, `bLockKeyframesToGridBool`,
`ToggleTweenForPreviousOrCurrentKeyframe`, `ToggleAllTweensOnTimeline`,
`SetAnimationRigTweenEnabledForCurrentFrame`,
`SetAnimationRigTweenStepSizeForCurrentFrame`,
`SetAnimationRigTweenSmoothingForCurrentFrame` (a smoothing control exists; no
smoothing field is serialized, so it is an evaluator-only setting — inference).
`keyframeGuideTimelineId` + `ANIMATIONIMPORT_UseKeyframeGuide` = guided import.
**There is no move/reorder operation anywhere.** That is improvement 1.

### 3.2 Rig authoring
Bones: `CreateBoneAtCurrentMouseLocation`, `DeleteBone`, `ReparentBone`,
`SetNameForBone`, `SetBoneColorForSelectedBones`, `ShowBoneColors`,
`SetBoneLengthForSelectedBones`, `ResizeSelectedBone`, `SetBoneDragMode`,
`StartBoneDrag`, `DeselectAnimationRigBones`, `SelectBoneByClickingOption`,
`SetChildBoneSelectionVisuals`, `RegenerateBoneVisualObjects`,
`RemoveBoneVisuals`. Bind/preview: `ApplyBindPoseToAnimationRig`,
`LoadBoneSettingsIntoBindUI/PreviewUI`, `AcceptChangesToAnimationRig`,
`RevertAnimationRigChanges_UndoEntry`, `RevertAnimationRigLayers`.
Global vs local bone settings: `SetGlobalBoneSetting`,
`SetGlobalBoneSettingForCurrentFrame`, `SetLocalBoneSettingForCurrentFrame`,
`SetLocalBoneSettings`. Layers:
`AddAnimationRigLayer`, `DeleteAnimationRigLayer`, `MoveAnimationRigLayer`,
`AddConfigurationToAnimationRigLayer`, `DeleteSelectedConfiguration`,
`SetNameForAnimationRigLayer`, `SetNameForAnimationRigLayerConfiguration`,
`SetActiveConfigurationForCurrentAnimationRigLayer`, `BindSprite`, `UnbindSprite`,
`GetBoundBonesForSprite`, `AnyDirtySpritesRequireFullRebind`,
`RebindAllDirtySprites`, `CopyBoneDeltaMode`.

### 3.3 Sprite layers, atlas, spritesheet
`AddSpriteSheet`, `RemoveSpriteSheet`, `ReloadSpriteSheets`,
`ImportSpritesToCurrentAnimation`, `AddSpriteToCurrentFrame`,
`AddSpriteToCurrentFrameAsSelection`, `ClearSpriteSelectionRegion`,
`FlipSelectedSpriteX/Y`, `ShowSpriteSelectionRegionHandles`,
`ShowReverseSideSpriteGuide`, `GetSpriteRegionFromClick`, `GetSpriteAtFrame`,
`GetSpriteAtTime`, `SetBrushFromAtlasInterface`, `SetSpriteAndUV`,
`staticSprite_`, `StaticSpriteSheetRenderTarget1..4`,
`SpriteViewsPane`, `SpriteListPane`, `SpriteLayerPropertiesPane`.
Spritesheet pane: `SpritesheetPaneDragToSelect`,
`SpritesheetPaneAutoRemoveBackground`, `SpritesheetPaneCenterAtOrigin`,
`SpritesheetPaneReverseDirection`, `SpritesheetPaneClearCurrentContent`,
`SpritesheetPaneKeepPaneOpen`, `SpritesheetScale`.
Sprite keyframe: `{uniqueId, timelineId, packedWidth, packedHeight,
packedTopLeftXOffset, packedTopLeftYOffset, atlasX, atlasY, cellIndex,
effectGlowMultiplier, effectOpacity, effectScale, effectOffsetX/Y/Z}`.
Index entry names: `Layer<layer>_<config>_<side>`, `..._scaledUp_<side>`,
`..._depth_<side>`, `..._boneWeight_<side>`, `staticSprite*`,
`Baked_Animation_<anim>_<frame>`. 256x256 per layer canvas; the request wants 512.

### 3.4 Sprite painting
`DrawingPane`, `StartSpriteDrawing`, `UpdateSpriteDrawing`, `EndSpriteDrawing`,
`SpriteDrawingToolActive`, `CurrentSpriteDrawingMode`,
`SPRITEDRAWING_Paint|Erase|Fill|Eyedropper|Move|Selection|SelectionMove|SelectionResize|SelectionRotate|SelectionFinished`,
`SpriteDrawingColor`, `SpriteDrawingRadius`, `SpriteDrawingEraseOnAllLayers`,
`SpriteDrawingFillWithTransparent`, `SpriteDrawingMoveAllSpritesInLayer`,
`SpriteDrawingPreviousBrushLocation`, `SpriteDrawingPreviousTexture`,
`SpriteSelectionBox`, `SpriteSelectionRegionTexture`,
`SpriteSelectionScaledUpTexture`, `SpriteSelectionStartedTransform`,
`SpriteLayerDragInitialTextures`, `RebindAllDirtySprites`.

### 3.5 Hitboxes
Four categories: player hitbox (hurtbox), attack hitbox, trigger hitbox, grab
locator. Drag-based: `AddHitBox`, `AddNewHurtbox`, `RemoveSelectedHitbox`,
`UpdateHitboxDrag`, `HitboxStartDragThreshhold`, `DeselectHitboxes`,
`SetSelectedHitboxStats`, `GetSelectedHitboxStats`, `forceUpdateHitboxes`,
`CleanUpAllUnusedHitboxes`.
Attack hitbox fields (observed in data): `x, y, width, height, damage, initPower,
powerMultiplier, launchAngle, stun, hitStunOverrideSeconds,
extraEnemyHitstunSeconds, impactSoundName, impactSoundVolume, impactSoundPitch,
impactEffectName, statusEffectName, onlyHitGrounded, onlyHitAir, ignoreShield,
reflectProjectiles, grabPlayer, limitToOneTarget, dontPlayActionsIfBlocked,
preventDI, actionContent`. Player hitbox: `x,y,width,height,
dontRegisterHitToPlayer, actionContent`. Grab locator: `{position{x,y,z}, rotation,
flipDirection}`. Detailed stat helpers: `GetHitboxBKB/KBS/Damage/Hitpause/
HitEffectName/HitSoundName/StatusEffectName/Transform/Angle`.

### 3.6 Action scripting
61 `FRAMEACTIONTYPE_*` values (list in `docs/features/09-action-scripting.md`), 56
`EPP_*` event hooks. Node shape: `{actionString, uniqueId, parentActionUniqueId,
hidden, enabled, actionType, boolParams, intParams, floatParams, vector2DParams,
stringParams, boolActionParams, intActionParams, floatActionParams,
vector2DActionParams, stringActionParams, inequalityActionParams}`. Param entries
are `{enabled, entryType: PARAMENTRYTYPE_value|_variable, <typed>Value,
variableName}`. Conditions: `inequalityActionParams` with `dataType` Boolean/
Integer/Float and an operator enum. Variables: `CUSTOMVARIABLE_Boolean|Integer|
Float|String` with `resetOnDeath`, `resetOnReturnToIdle`, default values and a
description. Nesting is by `parentActionUniqueId` and `If/If2/ElseIf/Else`.
Categories: `FRAMEACTIONFUNCCAT_Projectile` and siblings.

### 3.7 Projectiles
`CreateProjectile`, `AddProjectile`, `RemoveProjectile`, `RenameProjectile`,
`LoadProjectileDataIntoEditor`, `SetProjectilePropertiesVisible`,
`SetProjectilePropertyBool/Float`, `ProjectileLookupDict`,
`ProjectileIndex`, `PROJECTILE_Inactive|Ground|Falling|Destruction`,
`ProjectileGravityScale`, `ProjectileRadius`, `ProjectileUpwardDistance`,
`ProjectileDownwardDistance`, `ProjectileUseFrequency`,
`ProjectileReactDistance`, `ProjectileNearReactDistance`,
`SafeProjectileDistance`, `SharedProjectileStaticRenderTarget`,
`SharedProjectileStaticNormalMapRenderTarget`, `BASE_PROJECTILE_ACTOR_SCALE_EDITOR`,
`Data/Temp/CharacterEditor/Projectiles/`. Undo stacks for add/remove/rename/
properties.

### 3.8 Baking and export
`BakeAnimationRigIntoSprites`, `bakeSprites`, `bakeButtonEnabled`,
`ANIMATIONBAKINGMODE_DontSave|SaveToBakedSprites|SaveToNewSpriteLayer`,
`bakedSpriteKeyframesDict` (`{uniqueId, x, y}`, 2,776 entries in Ari),
`ExportAllAnimationsToSpriteSheets`, `ExportCurrentAnimationToSpriteSheet`,
`/Data/Temp/CharacterEditor/SpriteExportPreview.png`,
`GetCurrentAnimationSpriteSheetPreview`, `BakedDataPath`.

### 3.9 Undo and clipboard
Hand-rolled typed stacks, one per operation family:
`UndoEntryStack_addTimeline|removeTimeline|revertTimeline|
revertGlobalCanvasSettings|animRigDetails_bindSprite|animRigDetails_unbindSprite|
revertAnimationRigChanges|revertCharacterProperties|revertEventActions|
revertVariables|addProjectile|removeProjectile|renameProjectile|
revertProjectileProperties`. `CopyActionTriggered`, `PasteActionTriggered`,
`DeleteActionTriggered`, `UndoActionTriggered`, `RedoActionTriggered`,
`SelectAllActionTriggered`, `undoCount`, `redoCount`, `COPYANDPASTE_Animation`,
`COPYANDPASTE_Object`, `CopiedKeyframes`, `CopiedTimelineData`,
`CopiedSpriteTextures`, `CopiedValuesForTimeline`.
Not covered by undo: depth texture painting (explicit message), and there is no
notion of a timeline edit transaction beyond these entry types.

### 3.10 Character document, physics, settings
Top-level keys (all 16 characters agree): `uniqueId, name, versionNumber,
stringIsCleaned, globalVariables, walkSpeed, runSpeed, accel, friction, airSpeed,
airFriction, airAccel, fallSpeed, fastFallSpeed, accelY, jumpSpeed, jump2Speed,
maxJumps, defenseMultiplier, ySize, xSize, scale, shieldScale,
gltfNodeIndexToBoneIndexMap, animationRigs, localVariables, animationGroups,
animations, globalCanvasScale, globalCanvasOffsetX/Y/Z, eventActionLists`.
Editor settings (saved separately, per the binary):
`CharacterEditorBackspaceWorksAsDelete`, `CharacterEditorCreateTweensByDefault`,
`CharacterEditorCycleHueAutomatically`, `CharacterEditorGridBrightnessMultiplier`,
`CharacterEditorGridHueShift`, `CharacterEditorGridSaturationMultiplier`,
`CharacterEditorHideFloor`, `CharacterEditorMusicEnabled`,
`CharacterEditorMusicVolume`, `EditorKeyBindings`, `EditorLayout`,
`Full3DBackgroundsEnabled`, `ignore3DBackgroundSetting`.

### 3.11 Animations and groups
60 animations in 8 fixed groups (`Basic Movement`, `Attacks`, `Grab and Throw`,
`Defense / Injury`, `Knocked Down`, `Stage Interaction`, `Ultra`, `Cinematics`).
`AnimationGroup` entries have `name` + `uniqueId`; per-animation
`animationGroupUniqueId`. Frame rate is an editor/global setting, not per
character: `EFixedFrameRate` = 20/40/60, `GetTargetFrameRateForCharacterEditor`;
the UI reads 40 FPS. Per-timeline effect settings:
`effectGlowMultiplier, effectOpacity, effectScale, effectOffsetX/Y/Z,
isEffectLayer`.

## 4. What our editor must have

Parity (to open and edit a shipped character without losing data):

1. Load `character.txt` + both atlas index forms, render the rig in 2D/2.5D/3D.
2. Edit and save all nine keyframe categories plus timelines, and round-trip
   every field we do not touch byte-for-byte.
3. Depth authoring that is at least as capable as the shipped tool: per-pixel
   depth painting with falloff/outline, front and back sides, per-bone `z` and
   `depthOffset`, `maxDepthFront/Back`, `scaleZ`, front/back config states.
4. Bone and layer authoring: add/delete/reparent bones, add/delete/reorder layers,
   configurations, bind/unbind with pivots and bind matrices.
5. Hitbox, grab locator and projectile editing.
6. Action script display and editing with the 61 types and typed params.
7. Bake rig to sprites and export a loadable character folder.

The four requested improvements, restated as requirements:

1. **Movable keyframes** — the game models a key as `dict[frame]` with a parallel
   `timelineIds` array; nothing prevents renumbering. Our model keeps keys as
   objects with a frame and rebuilds the three arrays on export, collapsing frames
   where nothing changed.
2. **Per-bone keyframe tracks** — the game stores one full-rig snapshot per frame.
   Our model stores per-bone, per-channel keys and merges to snapshots on export,
   with delta collapse so the file does not inflate.
3. **Curves** — the game has only `tweenDisabled`, `tweenEnabled`,
   `tweenStepSize`, plus a non-serialized smoothing control. Our model stores
   bezier/easing per segment and bakes to integer frames at the project frame rate.
4. **Canvas above 256** — the 256 limit is the atlas cell and render-target size
   in the shipped pipeline. Our editor renders and bakes at 512+ and downsamples
   for in-game use unless a 512 test character loads.

## 5. How to reproduce and verify

These commands are the executable part of the pass. All of them are in the repo.

| Command | What it proves |
| --- | --- |
| `npm test` | pivot contract (0.46 px mean over 12 layers) and the layer-texture naming rule, both against the real shipped index and atlas |
| `npm run test:load` | all 16 installed characters parse, build a frame and draw (16/16, 0 failed) |
| `node tools/verify-docs.mjs` | all 14 feature documents exist and carry the required sections and evidence tables |
| `npx tsx tools/pivot-contract-fit.ts` | the px-per-unit fit and the parent-tip rejection (§2.7) |
| `npx tsx tools/depth-channel-fit.ts` | `z` and `depthOffset` are independent |
| `npx tsx tools/depth-corpus.ts` | depth-map value distribution over 13.9 M silhouette pixels |
| `npx tsx tools/atlas-family-counts.ts` | texture family counts across all 16 characters |
| `npx tsx tools/verify-texture-names.ts` | 750/752 layer textures resolve; the two misses have no depth entry at all |
| `npx tsx tools/grab-scale-all.ts` | grab locator px-per-unit varies per character |
| `npx tsx tools/extract-ui-labels.mjs` | the 120 editor menu labels in `features/ui-labels.txt` |
| `node tools/pe-string-xrefs.mjs <exe> "<string>"` | RIP-relative code references to a shipped string (see `06-binary-evidence.md`) |
| `python tools/disasm.py 0x<va>` | Capstone disassembly of a located site, with data annotations |
| `python tools/pak_footer_dump.py` | pak footer parse: version, index offset/size, layout |
| `python tools/pak_index_scan.py` | proves the index is encrypted (entropy, no plaintext) |
| `python tools/pak_key_search.py` | tests 42.9 M exe windows for the pak AES key (none found) |
| `python tools/pak_paths.py <filter>` | enumerates readable `/Game/...` asset paths from plaintext package data |
| `python tools/pak_list_assets.py <prefix>` | lists assets under a directory prefix |
| `python tools/pak_nametable_dump.py 0x<off>` | dumps identifier runs (material/parameter names) around an offset |
| `python tools/frida_scan_pattern.py <pid> <hex> <label>` | scans a running process for a byte pattern and dumps context |
| `python tools/frida_dump.py <pid> <addr> <size> <out>` | dumps a memory range from a running process |
| `python tools/pe_disp_refs.py 0x<disp>` | finds all instructions referencing a struct displacement |
| `python tools/pe_limit_scan.py` | sweeps `.text` for `cmp ..., 0x100` followed by a -1/0 store |

## 6. Feature documents

| Doc | Area | Key evidence |
| --- | --- | --- |
| `features/01-editor-shell-camera.md` | shell, panes, camera 2D/2.5D/3D, grid, settings | binary strings, `CameraModePane`, `EEditorCameraMode` |
| `features/02-depth-3d-pipeline.md` | depth textures, painting, z vs depthOffset, sorting | atlas crops, data stats, `tools/depth-channel-fit.ts` |
| `features/03-rig-authoring.md` | bones, hierarchy, bind/preview, layers | `character.txt` rig, `AnimationRigDetailsPane` |
| `features/04-sprite-atlas.md` | layers, configs, texture index, 512 canvas | `texturesDataBinary.txt`, atlas crops |
| `features/05-sprite-painting.md` | paint/erase/fill/select tools | `ESpriteDrawingMode`, `DrawingPane` |
| `features/06-timeline-keyframes.md` | tracks, keys, tween, drag/move | keyframe dict arrays, timeline ops |
| `features/07-animation-playback.md` | groups, frame rate, preview, effects | 60 animations, `EFixedFrameRate` |
| `features/08-hitboxes.md` | hurt/attack/trigger/grab | keyframe value shapes |
| `features/09-action-scripting.md` | 61 action types, params, variables | data + `FRAMEACTIONTYPE_*` |
| `features/10-projectiles.md` | projectile document and editor | `Projectile*` strings, `/Projectiles` |
| `features/11-character-document.md` | physics, variables, glTF map, validation | top-level schema |
| `features/12-import-export-baking.md` | bake, sheet export, import, folder write | bake ops, `Baked_Animation_*` |
| `features/13-undo-clipboard.md` | undo stacks, copy/paste | `UndoEntryStack_*` |
| `features/14-canvas-settings.md` | global + timeline canvas overrides | canvas fields and undo entry |
