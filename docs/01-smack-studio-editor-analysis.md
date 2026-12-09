# What the shipped Smack Studio editor actually does

Analysis of the installed game at `D:\Games\SteamLibrary\steamapps\common\Smack Studio`.
Date: 2026-12-08.

## How this was established

Three evidence sources, kept separate because they differ in reliability:

1. Shipped project data. `SmackStudio/Data/Characters/*/character.txt` parses as JSON and contains the
   editor's whole document model. All 16 shipped characters use the same schema, so this is the format
   the editor writes. I read it directly and summarised every field path.
2. Shipped binary. `Binaries/Win64/SmackStudio-Win64-Shipping.exe` (88.6 MB, UE4 shipping build)
   retains its reflection name table in plain ASCII. Extracting strings yields the editor's C++
   class names, undo entry structs, Blueprint-callable function names, and serialized field names.
   This is static evidence: it proves classes and functions exist, not what they do internally.
3. Visual check. I cropped sprite rectangles from `Ari/atlas0.png` using the `atlasX/atlasY/
   packedTopLeft*` fields and confirmed the atlas layout is a 16x16 grid of 256x256 cells holding
   paired sprite sets.

No runtime instrumentation was used. Anything below marked as inference is an inference.

## The engine and the editor's code

UE4 (engine paths reference `++UE4/Sync`, content ships as `Content/Paks/SmackStudio-WindowsNoEditor.pak`,
8.8 GB). The editor is a full in-game tool, `ACharacterEditorGameMode`, with these classes in the binary:

- `UCharacterEditorScreenWidget`, `UCharacterEditorAddContentWidget`
- `UTimelineWidget`, `UTimelineFrameWidget`, `UTimelineParentPaneWidget`, `UTimelineTitleOptionWidget`
- `UTweenSettingsWidget`
- `UCharacterEditorAnimationRigLib` (rig manipulation), `UCharacterEditorUndoLib`,
  `UCharacterEditorDirtyHandlingLib`

Undo is a hand-rolled stack architecture, not the engine's transaction system:
`FAddAnimationTimeline_UndoEntry`, `FRemoveAnimationTimeline_UndoEntry`,
`FRevertAnimationTimeline_UndoEntry`, plus stacks named `UndoEntryStack_addTimeline`,
`UndoEntryStack_removeTimeline`, `UndoEntryStack_revertTimeline`,
`UndoEntryStack_revertGlobalCanvasSettings`, `UndoEntryStack_animRigDetails_bindSprite`,
`UndoEntryStack_animRigDetails_unbindSprite`. In practice only a few operation types are undoable.

## Project layout on disk

A character is a folder, and this folder is exactly what "baked into the game character" means:

```
Data/Characters/Ari/
  character.txt          10.7 MB of JSON: rig, sprites, 60 animations, actions, variables
  atlas0.png             4096x4096
  atlas1.png             4096x4096
  Spritesheets/Ari.png   500x500 source sheet the user painted/imported
  CustomSounds/*.ogg     one file per sound, named by animation
  Projectiles/<name>/    per-projectile atlas
  preview.png, stockIcon.png
  texturesDataBinary.txt UE4 package blob, magic 0xC1832A9E, 26 KB
```

The game reads this folder at startup. There is no database and no binary save format for characters,
which makes a third-party editor practical. Stages use the same idea: `StageData.txt`, `Objects.txt`,
`Backdrop2D.png`.

## character.txt schema

`versionNumber` is `"0.42"`. 33 top-level keys, identical across all shipped characters:

```
uniqueId, name, versionNumber, stringIsCleaned, globalVariables,
walkSpeed, runSpeed, accel, friction, airSpeed, airFriction, airAccel,
fallSpeed, fastFallSpeed, accelY, jumpSpeed, jump2Speed, maxJumps,
defenseMultiplier, ySize, xSize, scale, shieldScale,
gltfNodeIndexToBoneIndexMap,
animationRigs, localVariables, animationGroups, animations,
globalCanvasScale, globalCanvasOffsetX/Y/Z,
eventActionLists
```

Three structures matter for the rewrite.

### 1. Keyframes are dictionaries serialized as three parallel arrays

Every keyframe category is written as:

```
<category>KeyframesDict_keys        frames, ascending
<category>KeyframesDict_timelineIds  timeline id per entry
<category>KeyframesDict_values       value objects, same order
```

There are nine categories: `bakedSprite`, `sprite`, `action`, `playerHitbox`, `attackHitbox`,
`triggerHitbox`, `animationRig`, `grabLocator`, `stageObjectTransform`. An animation also carries
`animationTimelines[]` where each entry has `timelineId`, `timelineType`
(`AnimationRig`, `Sprite`, `Action`, `PlayerHitbox`, `AttackHitbox`, `GrabLocator`), `name`,
visibility/enablement, optional per-timeline canvas overrides, and effect-layer settings.

The dictionary key is the frame number. That is the root of the first requested improvement:
a keyframe's identity is its frame. Moving a keyframe means renumbering a dictionary entry, and the
editor never exposes that. The binary has `AddEmpty*Keyframe`, `Delete*`, copy/paste structs
(`FCopiedKeyframesForTimeline`, `FCopiedTimelineData`) and `ToggleTweenForPreviousOrCurrentKeyframe`,
but no move operation at all.

### 2. One rig keyframe holds every bone at once

`animationRigKeyframesDict_values[i]` is:

```
{ contentList: [ { animationRigUniqueId, layerFrameDatas[], boneTransformList[] } ],
  overrideCanvasScale, overrideCanvasOffsetX/Y/Z, tweenDisabled }
```

`boneTransformList` is one 14-field transform per bone:

```
boneIndex, x, y, z, rotation, tilt, spin, rotationQuat{x,y,z,w},
scaleX, scaleY, scaleZ, applyScaleToChildren, depthOffset, parentBoneIndex
```

`layerFrameDatas` holds per sprite-layer state: `enabled`, `layerUniqueId`, `layerConfigState`
(`NearestConfig` | `SelectedConfig`), `layerRotationMode` (`Full` | `None`), `activeConfigUniqueId`.

That is the second requested improvement confirmed: a frame is a snapshot of the entire rig. To reuse
one arm pose you copy the whole keyframe. In Ari's Idle, 12 frames carry 4814 bone transforms.

The rig itself is `animationRigs[0]`:

- `bones[12]`: `name, depth, color, length, x, y, rotation, scaleX, scaleY, boneIndex, parentIndex`
- `bindTransformList`, `previewTransformList`: full transform structs, plus `rotationQuat`
- `animationRigLayers[12]`: one sprite binding per bone. Each layer has `configurationList`, and each
  configuration has `boundState`, `boneIndices[]`, front and back center-of-rotation fractions,
  `boneRotations/Tilts/Spins`, and `bindRotationMatrices`. This is how a flat drawing becomes a rig:
  a sprite is bound to a bone, pivoted by fractions of the sprite box, with per-state variants.

The binary confirms the layer pipeline is render-target based: `AnimationRigLayerFrontTexture*`,
`...BackTexture*`, `...FrontDepthTexture*`, `...BoneWeightTexture*`, plus
`StaticSpriteSheetRenderTarget1..4` and `BaseTextureAtlasMaterial`. Inference: each layer config
bakes front/back/depth/bone-weight textures from the drawn sprites, and the material composites them
at runtime. The solid blue and grayscale patches visible in the atlas are those companion textures.

**Correction (later pak pass):** the shipped materials were extracted and do not consume depth.
`M_Character` and `M_Character_MultiAtlas` are flat unlit alpha-composite sprite materials, no
character-editor depth material exists, and `BaseTextureAtlasMaterial` is not a cooked asset
name (0 hits in the 8.8 GB pak). Depth feeds the editor-side derived textures and the 3D
rig-detail mesh. See `docs/06-binary-evidence.md` and
`docs/features/02-depth-3d-pipeline.md` §"What the pak actually contains".

### 3. Only linear-or-step tweening exists

There is no curve, easing, or tangent data anywhere in the format. The complete interpolation control is:

- `tweenDisabled` (bool) on a keyframe
- `tweenEnabled` (bool) and `tweenStepSize` (number) inside rig keyframe content
- `ToggleAllTweensOnTimeline` per timeline
- `tweenEnabledForTimeline`, `tweenEnabledForPreviousKeyframe`

In Ari, `tweenStepSize` is 1 on all 639 entries. So interpolation is linear between keys, or stepped
by a whole number of frames. Everything else has to be keyed frame by frame, which is the third
requested improvement confirmed.

### Percentages

Animation frames are integer-indexed. The exe has `EFixedFrameRate` with
`FIXEDFRAMERATE_20FPS`, `FIXEDFRAMERATE_40FPS`, `FIXEDFRAMERATE_60FPS` and
`GetTargetFrameRateForCharacterEditor`. The editor UI in the screenshots reads 40 FPS. The value is
not in `character.txt`, so it is an editor/global setting, not a per-character one. Inference, worth
confirming at runtime, since our export needs the right rate to resample curves.

## Content the editor manages

60 animations per character, in 8 fixed groups. A character is only playable if it covers this set:

```
Basic Movement      Idle, Walk, Dash, Jump, Jump 2, Air Idle, Land, Crouch
Attacks             A, Side A, Up A, Down A, Running A, Side strong, Up strong, Down strong,
                    Neutral air, Forward air, Backward air, Up air, Down air, B, Side B, Up B, Down B
Grab and Throw      Grab, Grab holding, Forward throw, Backward throw, Up throw, Down throw
Defense / Injury    Block, Forward dodge, Backward dodge, Tech, Forward Tech, Backward Tech,
                    Injured weak, Injured strong, Shield broken, Midair dodge, Sidestep dodge,
                    Parry, Locked in shield
Knocked Down        Ground impact, Lying on ground, Get up, Get up attack,
                    Forward roll up, Backward roll up
Stage Interaction   Edge, Edge up, Edge attack, Edge jump, Edge dodge, Grab edge
Ultra               Ultra
Cinematics          Match entrance, Victory, Taunt
```

Frame counts range from 2 (Parry) to 309 (Victory).

### Hitboxes

A player hitbox entry is `{x, y, width, height, dontRegisterHitToPlayer, actionContent}`, and
`actionContent` is a full action script. Hitboxes, not global events, are where most attack behaviour
lives. Hitbox editing is drag-based (`ACharacterEditorGameMode::UpdateHitboxDrag`).

### Action scripting

48 `FRAMEACTIONTYPE_*` types. The most used in the shipped cast: `If2`, `PlaySound`, `MovePlayerX`,
`GoToAndPlay`, `SetPropertyBool`, `Comment`, `SetMoveSpeedH`, `EndAnim`, `Else`, `CreateEffect`,
`StartInputDetection`, `SetTemporaryAirControlSettings`, `AddToVariable`, `ElseIf`, `FlipX`,
`CreateProjectile`, `PlaySoundFromList`, `StartChargingSmashAttack`, `SetPropertyInt`, `SetMoveSpeedV`,
`BeginJump`, `SetPropertyFloat`, `SetMovementVelocityFromInputDirection`, `EditSpeedH`,
`LaunchHeldPlayers`, `StartGrabHoldingAnimation`, `StartUltraPause`, `HealSelf`, `DamageSelf`, and more.

The list is nested: each action has `uniqueId` and `parentActionUniqueId`, and parameters are typed
arrays (`boolParams`, `intParams`, `floatParams`, `vector2DParams`, `stringParams`, plus
`*ActionParams` wrappers that can be either a literal or a variable reference, `entryType`
`PARAMENTRYTYPE_value` | `PARAMENTRYTYPE_variable`). Conditions use `inequalityActionParams` with
`dataType` (`Boolean`, `Integer`, `Float`) and an operator enum. Custom variables are
`CUSTOMVARIABLE_Boolean|Integer|Float|String` with `resetOnDeath` and `resetOnReturnToIdle`.

13 event hooks (`EPP_BeginPlay`, `EPP_Update`, `EPP_Death`, `EPP_AttackHitOther`, `EPP_HitByAttack`,
`EPP_LandOnGround`, `EPP_LedgeGrab`, `EPP_MoveIntoWall`, `EPP_WalkOffEdge`, `EPP_GotShielded`,
`EPP_GotParried`, `EPP_EndDash`, `EPP_EndOrInterruptAnimation`), each holding an action list.

This is a visual scripting language with its own interpreter inside the shipped binary. Reproducing
its runtime semantics is the single largest unknown in the whole project. Displaying and editing the
data is easy. Executing it faithfully is reverse engineering.

### Sprites and atlases

A sprite keyframe is `{uniqueId, timelineId, packedWidth, packedHeight, packedTopLeftXOffset,
packedTopLeftYOffset, atlasX, atlasY, cellIndex, effect*}`. The atlas is divided into 256x256 cells.
Page size is per page, not fixed: shipped characters use 4096, 2048, 1024 and 512 px pages, so a
reader must take each page's height from the PNG and must not assume 4096
(`docs/features/04-sprite-atlas.md`). A sprite occupies `packedTopLeft*` within cell
`atlasX/atlasY` at `packedWidth x packedHeight`. The exe also carries `SpritesheetPane*` operations
(drag to select, auto remove background, reverse direction, center at origin, scale) and per-layer
sprite painting (`Fill sprite layer`, `Erase sprite layer`, `Move sprite layer`, `Draw on sprite layer`).

`staticSpriteSheets` in one animation contained `Texture2D'/Engine/Transient.Texture2D_57771'`,
a dangling reference to a runtime texture. That is a serialization bug in the shipped editor and a
reminder that the format needs a sanitiser on import.

### Baking

`BakeAnimationRigIntoSprites`, `ANIMATIONBAKINGMODE_SaveToBakedSprites`, `bakedSpriteKeyframesDict`
(one `{uniqueId, x, y}` per frame), `ExportAllAnimationsToSpriteSheets`,
`ExportCurrentAnimationToSpriteSheet`, and a preview written to
`Data/Temp/CharacterEditor/SpriteExportPreview.png`. So "bake the rig into flat sprites" already
exists in a narrow form. It is also the safest path for our editor's first export target, because it
needs no understanding of the gameplay interpreter.

## The four requested improvements, restated against the format

1. Movable keyframes. Keys are dictionary entries keyed by frame; the editor only adds, deletes,
   copies and pastes. Nothing blocks moving them in our own model, we just have to rebuild the dict
   on export.
2. Per-bone keys. The format groups all bones into one keyframe value. Our document model can be
   per-track; export merges tracks back into per-frame full-rig snapshots. That increases the key
   count in the game file, so the exporter should collapse frames where nothing changed.
3. Curves. Nothing in the format stores easing, so curves live in our format and get baked to integer
   frames at the project frame rate on export.
4. Larger canvas. Atlas cells are 256x256 and the binary has render-target sprite sheets. The only
   literal 256 tied to a limit is `"Limit of 256 sprites per animation has been reached!"`, which
   counts sprites, not pixels; no canvas-size constant exists in the string table
   (`docs/features/04-sprite-atlas.md`). So the cap is a data/pipeline convention, and the test is
   still to build a character with 512 cells and see if the game renders it. If the runtime
   hardcodes 256, our editor can still render and bake at 512 and downsample for in-game use.

## Unknowns worth resolving before the design is frozen

- Does the game need `texturesDataBinary.txt` to load a character? Test: copy a character, delete it,
  launch the game.
- Is the 256 sprite cap enforced by the runtime material or only by the editor's import? Test with a
  512-cell character.
- Exact render math: how `depthOffset` and per-bone `z` map to the 2.5D camera, and how canvas scale,
  offset and layer scale compose. Recoverable by rendering a rig and comparing with in-game
  screenshots.
- Which atlas sub-image is the albedo for a given layer config, and how front/back/depth/weight
  textures are addressed. Partly inferred from the exe's texture dictionaries.
- The action interpreter's evaluation order, especially `If2`/`ElseIf`/`Else` nesting, `GoToAndPlay`,
  and input detection windows.
- Where the editor stores per-project frame rate and other editor settings.

## Addendum: the atlas index and the sprite canvases

Investigated after the first pass, because importing existing characters depends on it.

There are two atlas index files, `texturesData.txt` (plain JSON) and
`texturesDataBinary.txt`. Newer characters ship only the binary one; older ones ship both.
The JSON shape is:

```
{ textureEntryList: [ { name, texture, atlasIndex, textureX, textureY,
                        textureWidth, textureHeight, tag } ],
  numAtlases, atlasTags: ["Editor","Battle"] }
```

The binary file decodes as follows. Magic `C1 83 2A 9E`, then a zlib payload cut into blocks of up
to 128 KB (each block is followed by a little padding). The inflated stream starts with
`[totalBytes:int32][recordCount:int32]` and then `recordCount` records, each written with no field
padding:

```
FString name            int32 length including the null, then chars, then 0
int32   atlasIndex      x, y, w, h follow as int32
int32   x, int32 y, int32 w, int32 h
FString tag
```

Two quirks matter. The binary form measures `y` from the bottom of the atlas, the JSON form measures
it from the top, so the reader has to normalise. And the two files for the same character do not
always agree, which means the older JSON index can go stale relative to a repacked atlas. Comparing
both for Antagon is how the y-origin difference surfaced.

Entry names carry the meaning:

```
Layer<bone>_<configIndex>_0            albedo, one side
Layer<bone>_<configIndex>_1            albedo, other side
Layer<bone>_<configIndex>_scaledUp_0   higher resolution variant
Layer<bone>_<configIndex>_depth_0      depth map
Layer<bone>_<configIndex>_boneWeight_0 per-pixel bone weight, so layers deform rather than rotate rigidly
staticSprite*                          separately added sprite layers
Baked_Animation_<anim>_<frame>         the game's own bake of that frame
```

Each rig layer contributes eight 256x256 textures per configuration, confirmed by counting entries
per layer against the layer's configuration count (hair, 3 configs, 24 entries; head, 6 configs, 48).

Rendering the twelve layer canvases of Ari on one rect reproduces the character artwork, so the
layers share a single character-space canvas of 256x256 (`docs/img/layers-stacked-bind.png`). The
canvas is then moved by the delta between each bone's current and bind transform. Ari's Idle frame 0
renders in the same pose as the game's own baked frame for that frame
(`docs/img/game-baked-frames.png`), which validates the rig maths.

Two corrections came out of that work. Rotations must be composed as quaternions, not as a scalar
angle: the game stores X as tilt and Z as spin on top of the in-plane Y rotation, and characters that
use them (Antagon, for one) produce chain errors of thousands of degrees when the angle is collapsed
to 2D. And the quaternion has to be moved into render axes by swapping Y and Z and negating the
in-plane sign.

The atlas cache is not always trustworthy. Antagon ships `atlas0.png` through `atlas3.png` while its
index addresses only pages 0 and 1; `atlas2.png` holds baked frames that the index never lists, and
several distinct layer names resolve to the same image. The index files were rewritten by the game at
runtime (their timestamps are minutes later than the atlases), so for some characters they describe
an atlas that was never written back to disk. Artwork for those characters has to be rebuilt from the
packaged assets, or taken from the baked sprites, which do carry every frame the creator baked.

