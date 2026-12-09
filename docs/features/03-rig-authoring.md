# Rig authoring

How the shipped editor models bones, bind and preview poses and rig layers, measured on the 16
characters under `SmackStudio/Data/Characters`, plus what our rebuild must implement. Every number
came from a script over those files or the reflection strings; inference is labelled as such.

## What the shipped editor has

One rig per character (`character.txt → animationRigs[]`), and every shipped character has
exactly one, with keys `uniqueId, name, bones[], bindTransformList[], temporaryBindTransformList[],
previewTransformList[], animationRigLayers[], outlineEnabled, meshes, gltfBoneToMeshKeys/Values[],
fbxAssetName`. `bones[]` defines the skeleton, the transform lists are poses of it,
`animationRigLayers[]` binds drawings to bones. `outlineEnabled` is true on all 16; `meshes`,
`gltfBoneToMesh*` and `fbxAssetName` are empty (unused 3D import path).

Per-character totals as `bones / layers / configurations / keyframe bone transforms`:
Antagon 21/20/30/17,976 · Ari 12/12/22/7,668 · Buster 17/15/22/99,858 · Cora 20/17/17/13,480 ·
Dagen 21/19/26/73,668 · Eben & Flo 27/27/38/20,358 · Fintail 6/6/8/5,430 ·
Galvan 14/14/21/11,886 · Granite 17/13/13/20,961 · Kaien 18/16/23/70,722 ·
Katsuro 28/27/33/39,900 · Lotus 20/20/26/20,280 · Lucille 30/30/38/26,070 ·
Nimbi 17/17/23/11,764 · Spry 20/19/21/14,940 · Tate 15/15/15/16,905. Totals: 303 bones, 287
layers, 376 configurations, 471,866 transforms, 25,095 rig snapshots.

## Bone schema and invariants

`bones[i] = { name, depth, color, length, x, y, rotation, scaleX, scaleY, boneIndex, parentIndex }`

| field | observed | invariant |
| --- | --- | --- |
| `name`, `color` | free text; `"r,g,b"` with components 0..1 | name not unique; colour distinct in 13 of 16 |
| `depth` | 0 in 10 characters; −7..5 in 6 | **front/back value, not hierarchy level** |
| `length` | 0.367 .. 7.0 units | never zero; **not** the child offset |
| `x`,`y`,`rotation` | 0/0/0 in 10 characters; \|x\|,\|y\| ≤ 3.80 and 17–21 distinct rotations in 6 | rest pose, unused by pose lists |
| `scaleX`,`scaleY` | 1 on all 303 bones | always 1 |
| `boneIndex` | sparse small ints or 32-bit ids, see below | **opaque identity, not array position** |
| `parentIndex` | another bone's `boneIndex`, or −1 | exactly one root per rig |

Bone counts run 6 (Fintail) to 30 (Lucille). `boneIndex` is a stable handle, never renumbered on
delete: Ari is `0,1,2,4..9,11,12,13` (holes at 3 and 10), Antagon has holes at 1 and 16, Eben & Flo
at 6 and 16, Lucille at 8, Tate runs `1,2,5..13,16..19` (holes at 3, 4, 14, 15), the other ten are
contiguous. A hole means a bone was deleted and its id retired; renumbering would break every
keyframe's `boneTransformList` and every `configurationList[].boneIndices`.

Six characters (Buster, Cora, Dagen, Granite, Kaien, Spry) use 32-bit ids spanning
−1,873,210,368 .. 1,859,311,936, shared across all six with the same names for 22 of 24 ids
(`-1747525376`=Root, `-888828160`=Torso, `1859191936`=Head, …). It is one built-in humanoid
template; Cora adds `Jets`/`L Wing`, Spry wings, Dagen `Blade`+`Cape1..3` under the small ids 0..3,
so one rig can mix both conventions. Bone lookup must be a map keyed by `boneIndex`.

`depth` is the second trap: 0 for every bone in 10 characters, and in the six template rigs
real but not topological — Buster's `R shoulder` is −1 while its child `R arm` is −2. Sorting by
`depth` puts a child before its parent for 6–10 bones in each of those rigs, so
`computeSkeleton`'s `sort((a,b) => a.depth - b.depth)` is not a valid evaluation order; walk
`parentIndex` instead.

## Pose lists

All three lists hold `{ boneIndex, x, y, z, rotation, tilt, spin, rotationQuat, scaleX,
scaleY, scaleZ, applyScaleToChildren, depthOffset, parentBoneIndex }`.

| list | length | contents |
| --- | --- | --- |
| `bindTransformList` | == bone count, all 16 | the pose the artwork was drawn in; local offset + local rotation per bone |
| `previewTransformList` | == bone count, all 16 | a second saved pose, restored by Preview mode. Equal to bind in 10 of 16 characters, genuinely different in Cora (16/20 bones), Eben & Flo (27/27), Galvan (14/14), Granite (15/17), Kaien (15/18), Lotus (20/20) |
| `temporaryBindTransformList` | **0 in all 16** | scratch copy for a bind-edit session, never shipped non-empty |
| keyframe `contentList[].boneTransformList` | == bone count, every keyframe | one full-rig snapshot per keyframe (7,668 in Ari, 99,858 in Buster) |

Detail modes (`ANIMATIONRIGDETAILSMODE_*`): `_Bind` edits the bind pose and re-derives layer pivots,
`_Preview` holds the second pose that `ApplyBindPoseToAnimationRig` promotes to bind, `_Bones` shows
the skeleton alone, `_Sprites` shows layers and configurations, `_3D` is the free camera.
`AcceptChangesToAnimationRig` commits; `RevertAnimationRigChanges_UndoEntry` plus
`AnimationRigLayerUniqueIdsToRevert` reverts per layer. **(inference** from names, not runtime.**)**

### `rotationQuat` versus `rotation`/`tilt`/`spin`
The euler triple is dead weight and partly uninitialised memory; the quaternion is the only
field a renderer can trust.

- Ari's `bindTransformList` gives every bone `tilt = 6.4739989051806549e-43` (a denormal)
  while `rotationQuat.y = -0.7071`, i.e. −90°. Both cannot be true.
- Across keyframes the triple is exactly `0,0,0` in only 1.5% (Cora) to 36.3% (Dagen) of
  transforms; per character 1,672 (Lotus) to 56,953 (Buster) values exceed 1e5 in magnitude and
  4,669 (Fintail) to 43,780 (Buster) are denormals below 1e-20. Ari's preview list stores
  `spin = -1900713869312` on bone 0.
- No euler order reproduces the quaternion: six candidate orders (including UE's `Rz·Ry·Rx`) peak
  at 51% agreement and that 51% is the all-zero records; matrix-based extraction matches the local
  euler for 10.3–50.9% and the accumulated world euler for 2.6–18.0% — again the zeros. Quats are
  unit to 1e-4: 0 of 471,866 keyframe quats fail, 0 in bind/preview.

Renderer rule: use `rotationQuat`, derive euler numerals for the UI, write the quaternion on save.
It is a local rotation in UE axes (Y in-plane, X tilt, Z spin); in-plane angle is
`-2·atan2(q.y, q.w)`, and Ari's hip `q.y = -0.7071` → +90°, which puts the torso (local
`(0.711, 0)` child) above the hip. Tilt and spin are used — 5,967 of 7,668 Ari keyframe quats have
absolute x above 1e-3 and 6,005 have absolute z above 1e-3, so a 2D scalar angle cannot represent
the rig.

Global versus local bone settings: `SetGlobalBoneSetting`, `SetGlobalBoneSettingForCurrentFrame`,
`SetLocalBoneSettingForCurrentFrame` and `SetLocalBoneSettings` are four separate entry points, and
no bone setting is stored anywhere except inside frame snapshots. **(inference:** a "global" edit
rewrites the bone's value in every keyframe (optionally from the current frame on), a "local" edit
writes only this frame's snapshot.**)

## Layer bindings and pivots

`animationRigLayers[]` entries are `Animation`-shaped objects (own empty keyframe dicts,
`uniqueId` like `"Layer6"`, `name`, `enabled`) holding a `configurationList[]`:

| field | observed across 376 configs |
| --- | --- |
| `name`, `uniqueId`, `boundState` | `uniqueId` is what `activeConfigUniqueId` points at while texture names use the **index**; `boundState` true in 374, false in 2 (one Antagon, one Katsuro), and both unbound configs also have empty `boneIndices` and no matrix — a static layer |
| `boneIndices` | length **1** in 374, length 0 in 2, **never > 1** |
| `boneCenterOfRotationFractionXs/Ys`, `backSideBoneCenterOfRotationFractionXs/Ys` | 365/376 inside [0,2] and 11 poisoned (up to 190.0, −107.0); back-side values identical to the front in 341/376 |
| `boneRotations`, `boneTilts`, `boneSpins`, `boneScaleXs/Ys/Zs` | rotations non-zero in 363/376 and equal to −(bone's local bind angle); tilts 0, spins 0, scales 1, in all 376. `maxDepthFront`/`maxDepthBack` span 0.0 .. 22.95 |

`bindRotationMatrices[i]` is a 4×4 matrix serialised as four planes,
`{ xPlane:{w,x,y,z}, yPlane:{…}, zPlane:{…}, wPlane:{…} }`. Rows 0..2 hold the rotation, the `w` slot
is the UE plane distance (0), row 3 is `(0,0,0,1)`, determinant +1.000 on every config. The 3×3
column angle equals the bound bone's **accumulated world bind angle** for all 22 Ari configs
(hip −90°, torso −85°, head −75°, hair −140°, larm −220°, lhand −320°, lfoot +80°). **(inference:** a
per-layer cache of `bindTransformList`, to be invalidated on reparent or bind re-apply.**)

### The pivot-fraction convention
`boneCenterOfRotationFractionXs/Ys[i]` is a fraction of **the layer's own drawn bounding box**,
not of the 256 px cell. Measured on Ari:

| layer / config | fraction | content bbox | fraction × bbox |
| --- | --- | --- | --- |
| hair / Default | 0.94444, 0.58333 | 36×36 | 34.00, 21.00 |
| hair / Flap | 0.95833, 0.50000 | 48×30 | 46.00, 15.00 |
| head / Default | 0.46154, 0.09375 | 26×32 | 12.00, 3.00 |
| lfoot / Default | 0.40000, 0.83333 | 20×24 | 8.00, 20.00 |

Every product is an exact integer across all 22 configs, so each fraction is a pixel offset
over the bbox extent. `x` counts from the left, `y` from the **bottom** (a head pivot at `3/32`
lands on the chin, a foot pivot at `20/24` on the ankle). Converting pivots to cell
coordinates gives one point per layer across its variants (hair: (125,56), (125,56), (125,57))
and that point is the bound bone's bind position.

### Transform chain (validated, step 5 inferred)
Let `S = 256/26 = 9.8462` px per rig unit; the 256×256 cell maps character space with its
origin at cell centre `(128,128)`, `x` right, `y` up in rig space and down in cell space.

1. **Bind skeleton** (observed). Local `(x,y)` and local angle `a = −2·atan2(q.y,q.w)` come from
   `bindTransformList`; child world position = `parent.world + R(parent.worldAngle)·(child.x, child.y)`,
   world angle = `parent.worldAngle + child.a`, cell position `px = 128 + S·x`, `py = 128 − S·y`.
   **No parent-tip offset**: Ari's hip is 0.424 long but its torso sits at local x 0.711.
2. **Layer anchor**: `pivotCell = bbox.min + (fx·bbox.w, (1−fy)·bbox.h)`. Against step 1, all 376
   configs at `S = 9.8462` give mean error **0.74 px**, 78% within 1 px, worst mean 1.37 px
   (Buster). The contract: pivot == bone bind position.
3. **Frame pose**: the same recursion over the keyframe's `boneTransformList`.
4. **Layer deform**: `p' = animPos + R(−Δθ)·(p − bindPos)` with
   `Δθ = frameWorldAngle − bindWorldAngle` (negated because cell space is y-down), then scale about
   the pivot by `scaleX/scaleY`. The quad is the whole 256 cell; the bbox only locates the pivot.
5. **Depth**: `bone.z + depthOffset` orders quads, and `side` 0/1 plus the `backSide…` pivots
   pick the flipped drawing. **(inference:** the back-side pivots let a mirrored drawing
   anchor elsewhere; 35 configs differ, Kaien 7/23 and Dagen 6/26 the most.**)

Per-frame config choice lives in `layerFrameDatas[]`: 435,262 entries, of which
`LAYERCONFIGSTATE_NearestConfig` 427,322 (98.2%), `_SelectedConfig` 7,940, `LAYERCONFIGROTATION_Full`
434,358, `_None` 904, `enabled: false` 24,722 (5.7%).

## The bind-pose defect and how to fix it

The earlier hypothesis — that the shipped bind pose does not match the pose the artwork was
drawn in — is **wrong**. It matches to under a pixel; our reconstruction was the problem:

| model | mean pivot error over 376 configs | configs within 1 px |
| --- | --- | --- |
| correct chain (no parent tip, pivot anchor, `S = 9.8462`) | 0.74 px | 78% |
| `parentTip = true`, what `packages/app/src/App.tsx` passes | 10.1 px (Ari) .. 42.6 px (Eben & Flo) | 1–2 per character |

- `computeSkeleton` adds `parentLength` when `parentTip` is true, and the app passes
  `parentTip: true`. The data has no parent-tip offsets, so every bone lands tens of pixels
  from its layer's pivot and each layer swings around the wrong point.
- `buildFrameDraw` rotates all layers about one shared `canvasCenter (0.63, 1.44)` with
  `canvasSize 24.8`. The real anchor is the per-layer pivot, the real constants are centre
  `(0,0)` and 26 units across; the shipped values are a hand-fit.
- `computeSkeleton` orders bones by `depth`, which is 0 for 10 characters (harmless only
  because those arrays happen to be topological) and wrong for the six template rigs.

Validation against the game's own bakes (`Baked_Animation_<anim>_<frame>`, tag `Battle`, bboxes
such as 58×66):

- Compositing Ari's 12 layer cells at the **bind** pose gives an alpha bbox of 60×88 at (91,41); the
  game's `Baked_Animation_7_0` (Crouch frame 0, a bind-like pose) is 60×88. Exact.
- 12 tested keyframes reproduce the baked **width** within 1 px on 10 of them and 2 px on all 12,
  height within 0–8 px (Idle 0: 61×90 vs 61×87; Walk 3: 62×88 vs 58×88; Jump 0: 59×67 vs 58×67).
  The residual fits this test using only the in-plane quaternion term while the game bakes with
  tilt/spin foreshortening. Regression recipe: composite all cells for a frame into one 256 buffer
  with the chain above, threshold alpha > 8, compare the bbox with the matching
  `Baked_Animation_*` entry.

## What our editor needs

- **Bone identity**: `boneIndex` as an opaque stable id (sparse small ints and 32-bit template ids
  coexist inside one rig). Delete retires an id, never renumbers; parents resolve through a map, and
  the array stays topological for display, not evaluation.
- **Bone tree editing**: create at mouse, delete, reparent, rename, per-bone colour and length,
  resize, drag modes for 2D move/rotate, 3D rotate, scale, spin, tilt, z-position and depth offset,
  multi-select with child-selection visuals. Reparenting rewrites `parentIndex` and invalidates
  every config's `bindRotationMatrices`/`boneRotations`.
- **Bind and preview**: two independent editable poses plus a scratch copy, apply-bind-from-
  preview, accept, per-layer undo scoped by `AnimationRigLayerUniqueIdsToRevert`; a bind edit
  must move and rescale layer pivots.
- **Pivots, bind matrices and deform**: store each fraction with the bbox it was measured against,
  draw the pivot on the layer, recompute `bindRotationMatrices` from the pose, treat out-of-range
  fractions as unset; then apply the chain above in rig units, sort by 2.5D depth, bake at 512 and
  check against `Baked_Animation_*`.
- **Configurations**: add/delete/rename per layer, per-config pivots, per-frame
  `NearestConfig`/`SelectedConfig`; deleting a config must remap texture indices, since
  `Layer<id>_<index>_<side>` uses the index and no id→index table is stored.

## Open questions

- Why do six characters ship 32-bit bone ids that look like a template hash? Are they recomputed on
  rig import, and is renumbering 2D-rig characters safe on export? And is `S = 256/26` exact or a lucky
  fit — per-character fits span 9.596..10.466 yet the global 9.8462 wins on mean error, and no document
  field states a canvas extent. `bindRotationMatrices` and `boneRotations` are both derivable from the
  pose: which wins on a hand-edited file, and does `AcceptChangesToAnimationRig` recompute either?
- `boneIndices` never holds more than one entry: shipped-but-unused multi-bone binding (the
  `boneWeight`/`_scaledUp` textures hint at weights), or dead schema? Do tilt and spin affect a flat
  layer's projection (the pivot fit validates the in-plane term only, so the 2–8 px height residual is
  where the 3D term hides), and are the 11 out-of-range pivot fractions (−107..190) unwritten memory?

## Evidence

| claim | source | field / path | number |
| --- | --- | --- | --- |
| 16 characters, 303 bones, 287 layers, 376 configs, 471,866 keyframe transforms | all 16 `character.txt` | `animationRigs[0]`, `animations[].animationRigKeyframesDict_values` | 303 / 287 / 376 / 471,866 |
| `boneIndex` is sparse and never renumbered; six rigs share 32-bit template ids, 22/24 names agree | Ari, Tate, Lucille, Antagon, Eben & Flo, Buster, Cora, Dagen, Granite, Kaien, Spry | `bones[].boneIndex`, `.name` | Ari 0,1,2,4..9,11..13; Tate 1,2,5..13,16..19; −1,873,210,368 .. 1,859,311,936 |
| `depth` sorts children before parents, and is 0 in 10 rigs | six template rigs, plus 10 files | `bones[].depth` vs `.parentIndex` | 6–10 inversions per rig; only value 0 elsewhere |
| `temporaryBindTransformList` never shipped; preview differs from bind in 6 rigs | all 16 | `temporaryBindTransformList`, `previewTransformList` vs `bindTransformList` | length 0; 27/27 Eben & Flo, 20/20 Lotus |
| euler fields are partly uninitialised memory, no order matches the quat; quats are unit | all 16 | `rotation`, `tilt`, `spin`, `rotationQuat` | Ari tilt 6.474e-43 on 12/12; 56,953 values > 1e5 in Buster; best order 50.9%; 0 of 471,866 non-unit |
| `boneIndices` never exceeds length 1; quats are unit | 376 configs, all 16 | `configurationList[].boneIndices`, `rotationQuat` | 374×1, 2×0, 0×>1; 0 of 471,866 non-unit |
| `bindRotationMatrices` caches the world bind rotation, `boneRotations` is −(local bind angle) | Ari, 22 configs | `bindRotationMatrices[0].xPlane/yPlane/zPlane`, `boneRotations[0]` | det 1.000, angle == chained bind angle; 90, −5, −10, 65, 135, 100, −160, −10 |
| pivots are fractions of the drawn bbox, land on the bone bind position at 9.8462 px/unit, and a parent-tip model breaks it | Ari 22 configs, 376 configs | `boneCenterOfRotationFractionXs/Ys` vs chained `bindTransformList` | 22/22 products integral; mean 0.74 px / 78% < 1 px; 10.1–42.6 px with parent length |
| rig composite matches the game bake at bind; animated frames within 2 px | Ari | `Baked_Animation_7_0`, `Baked_Animation_<a>_<f>` w,h | 60×88 vs 60×88; 61/61, 62/58, 59/58, 68/68 |
| per-frame config state | all 16 | `layerFrameDatas[].layerConfigState`, `.layerRotationMode` | 427,322 Nearest / 7,940 Selected; 434,358 Full / 904 None |
| five detail modes | exe strings | `ANIMATIONRIGDETAILSMODE_*` | 3D, Bind, Bones, Preview, Sprites |
| bone editing ops, bind/preview ops, global vs local bone setting entry points | exe strings | `CreateBoneAtCurrentMouseLocation`, `DeleteBone`, `ReparentBone`, `SetNameForBone`, `SetBoneColorForSelectedBones`, `ShowBoneColors`, `SetBoneLengthForSelectedBones`, `ResizeSelectedBone`, `SetBoneDragMode`, `StartBoneDrag`, `DeselectAnimationRigBones`, `SelectBoneByClickingOption`, `SetChildBoneSelectionVisuals`, `RegenerateBoneVisualObjects`, `RemoveBoneVisuals`, `ApplyBindPoseToAnimationRig`, `AcceptChangesToAnimationRig`, `LoadBoneSettingsIntoBindUI/PreviewUI/UI`, `RevertAnimationRigChanges_UndoEntry`, `RevertAnimationRigLayers`, `AnimationRigLayerUniqueIdsToRevert`, `forceBindTransforms`, `AnimationRigCopy`, `AddAnimationRig`, `LoadAnimationRig`, `ReloadAnimationRigs`, `animationRigName`, `SetGlobalBoneSetting`, `SetGlobalBoneSettingForCurrentFrame`, `SetLocalBoneSettingForCurrentFrame`, `SetLocalBoneSettings` | 31 matched |
| layer ops | exe strings | `AddAnimationRigLayer`, `DeleteAnimationRigLayer`, `MoveAnimationRigLayer`, `AddConfigurationToAnimationRigLayer`, `DeleteSelectedConfiguration`, `SetNameForAnimationRigLayer`, `SetNameForAnimationRigLayerConfiguration`, `SetActiveConfigurationForCurrentAnimationRigLayer`, `BindSprite`, `UnbindSprite`, `DeletedAnimationRigLayerUniqueIds`, `DeletedConfigurationUniqueIds`, `AnyDirtySpritesRequireFullRebind`, `RebindAllDirtySprites`, `CopyBoneDeltaMode` | 15 matched |
